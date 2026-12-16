// Organizer-side actions shared by the control panel and the projector screen.
import { settle, rankWinners } from "./game.js?v=20261118-auto15";

export const GRACE_MS = 2500; // Presentation delay only; the server's answer deadline stays unchanged.
const seatJobs = new Map();
export function assignMissingSeats(db, gid, players, onError = console.error) {
  if (!gid || seatJobs.has(gid) || !players.some(p => !Number.isInteger(p.seat))) return;
  seatJobs.set(gid, setTimeout(async () => {
    let succeeded = false;
    try { await db.assignSeats(gid); succeeded = true; }
    catch (e) { onError(e); }
    finally {
      seatJobs.delete(gid);
      // Recheck after joins that arrived while a previous assignment was in flight.
      if (succeeded) try { assignMissingSeats(db, gid, await db.getPlayers(gid), onError); } catch (e) { onError(e); }
    }
  }, 300));
}

/** The timer starts automatically only after every active phone has received this question. */
export function autoPrepare(db, gid, game, onError) {
  if (game?.phase !== "preparing") return () => {};
  if (!(game.aliveBefore > 0)) {
    let cancelled = false, timer;
    const count = async () => {
      try { await db.prepareRoster(gid, game.qn); }
      catch (e) { (onError || console.error)(e); if (!cancelled) timer = setTimeout(count, 3000); }
    };
    count(); return () => { cancelled = true; clearTimeout(timer); };
  }
  let cancelled = false, running = false, ready = 0, timer;
  const start = async () => {
    if (cancelled || running || ready < game.aliveBefore) return;
    running = true;
    try { await db.startPreparedQuestion(gid, game.qn); }
    catch (e) { (onError || console.error)(e); if (!cancelled) timer = setTimeout(start, 3000); }
    finally { running = false; }
  };
  const unsubscribe = db.watchReadyCount(gid, game.qn, count => {
    ready = count;
    if (!cancelled && !running && ready >= game.aliveBefore) { clearTimeout(timer); timer = setTimeout(start, 0); }
  });
  return () => { cancelled = true; clearTimeout(timer); unsubscribe(); };
}

/** Settle the open question: eliminate, record times, publish the result. Safe to call from several screens. */
export async function revealNow(db, gid, qn) {
  const game = await db.claimReveal(gid, qn);
  if (!game) return false;
  const state = await db.loadState();
  const cur = state?.current;
  if (!cur || cur.qn !== game.qn || (state.gameId && state.gameId !== gid)) throw new Error("לא נמצאה התשובה הנכונה לשאלה הזו.");
  const before = (await db.getPlayers(gid)).filter(p => p.alive);
  const answers = await db.getAnswers(gid, game.qn);
  const r = settle({ alive: before, answers, correct: cur.answer, openedAt: game.openedAt, nOpts: game.opts.length });
  const updates = [
    ...r.out.map(p => ({ id: p.id, patch: { alive: false, outQ: game.qn } })),
    ...r.stay.map(p => ({ id: p.id, patch: { lastMs: p.ms, lastQ: game.qn } }))
  ];
  const mainCount = state.questions.filter(q => !q.reserve).length;
  const final = r.stay.length === 0 || (!game.isReserve && game.mainIdx >= mainCount);
  const passed = { ...(game.passed || {}) };
  if (!game.isReserve) passed[game.ladderPos] = r.stay.length;
  return db.finishReveal(gid, game.qn, updates, {
    phase: "reveal", answer: cur.answer, note: cur.note || null, counts: r.counts, remaining: r.stay.length, eliminated: r.out.length,
    final, passed, winners: final ? rankWinners({ stay: r.stay, alive: before, out: r.out }).slice(0, 5) : null
  });
}

/** Reveal when every active player has answered, or after the deadline and grace period. */
export function autoReveal(db, gid, game, onError) {
  if (!["question", "settling"].includes(game?.phase) || !game.openedAt) return () => {};
  const due = game.phase === "settling" ? 3000 : game.openedAt + game.seconds * 1000 + GRACE_MS - (db.now || Date.now)();
  let cancelled = false, running = false, allAnswered = false, timer, unsubscribe = () => {};
  const run = async () => {
    if (cancelled || running) return;
    running = true;
    try { await revealNow(db, gid, game.qn); }
    catch (error) {
      (onError || console.error)(error);
      if (!cancelled) timer = setTimeout(run, 3000);
    }
    finally { running = false; }
  };
  timer = setTimeout(run, Math.max(0, due));
  const expected = game.aliveBefore;
  if (game.phase === "question" && Number.isInteger(expected) && expected > 0) {
    unsubscribe = db.watchAnswerCount(gid, game.qn, count => {
      if (cancelled || running || allAnswered || count < expected) return;
      allAnswered = true;
      clearTimeout(timer);
      // Schedule outside the snapshot callback, including synchronous rehearsal snapshots.
      timer = setTimeout(run, 0);
    });
  }
  return () => { cancelled = true; clearTimeout(timer); unsubscribe(); };
}
