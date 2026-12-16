// Organizer-side actions shared by the control panel and the projector screen.
import { settle, rankWinners } from "./game.js?v=20261118-auto15";

// Presentation delay only; the server rejects any answer sent after the deadline, so a short wait is enough
// for answers already in flight to land.
export const GRACE_MS = 1000;
// The clock starts when every active phone has the question, or after this wait at most,
// so one phone that went to sleep can no longer hold up the whole hall.
export const READY_WAIT_MS = 2500;
// The control panel does the organizer work. The projector only steps in this much later,
// as a backup, so two screens no longer compete for the same database writes.
export const BACKUP_DELAY_MS = 2500;

const seatJobs = new Map();
export function assignMissingSeats(db, gid, players, onError = console.error, { delay = 0 } = {}) {
  if (!gid) return;
  const pending = players.filter(p => !Number.isInteger(p.seat));
  const existing = seatJobs.get(gid);
  if (existing) { existing.pending = pending; return; }
  if (!pending.length) return;
  const job = { pending }; seatJobs.set(gid, job);
  const run = async () => {
    try {
      // The backup screen gives the primary one a head start, then re-checks who still has no seat.
      if (delay) { await new Promise(r => setTimeout(r, delay)); job.pending = job.latest ? job.latest() : job.pending; }
      while (job.pending.length) {
        const batch = job.pending.slice(0, 400); job.pending = job.pending.slice(400);
        await db.assignSeats(gid, batch);
        const done = new Set(batch.map(p => p.id));
        job.pending = job.pending.filter(p => !done.has(p.id));
      }
    } catch (e) { onError(e); }
    finally { seatJobs.delete(gid); }
  };
  run();
  return job;
}

/** Start the clock when every active phone has the question, or after READY_WAIT_MS, whichever comes first. */
export function autoPrepare(db, gid, game, onError, { delay = 0 } = {}) {
  if (game?.phase !== "preparing") return () => {};
  let cancelled = false, running = false, ready = 0, timer, waitTimer, unsubscribe = () => {};
  if (!(game.aliveBefore > 0)) {
    const count = async () => {
      if (cancelled) return;
      try { await db.prepareRoster(gid, game.qn); }
      catch (e) { (onError || console.error)(e); if (!cancelled) timer = setTimeout(count, 3000); }
    };
    timer = setTimeout(count, delay);
    return () => { cancelled = true; clearTimeout(timer); };
  }
  const start = async () => {
    if (cancelled || running) return;
    running = true;
    try { await db.startPreparedQuestion(gid, game.qn); }
    catch (e) { (onError || console.error)(e); if (!cancelled) timer = setTimeout(start, 3000); }
    finally { running = false; }
  };
  waitTimer = setTimeout(start, READY_WAIT_MS + delay);
  unsubscribe = db.watchReadyCount(gid, game.qn, count => {
    ready = count;
    if (!cancelled && ready >= game.aliveBefore) { clearTimeout(timer); timer = setTimeout(start, delay); }
  });
  return () => { cancelled = true; clearTimeout(timer); clearTimeout(waitTimer); unsubscribe(); };
}

/** Settle the open question: eliminate, record times, publish the result. Safe to call from several screens. */
// One reveal at a time per question on this page, even after the phase changes to "settling".
const revealing = new Map();
export function revealNow(db, gid, qn) {
  const key = gid + ":" + qn;
  if (!revealing.has(key)) revealing.set(key, revealOnce(db, gid, qn).finally(() => revealing.delete(key)));
  return revealing.get(key);
}
async function revealOnce(db, gid, qn) {
  const game = await db.claimReveal(gid, qn);
  if (!game) return false;
  // Read the private state, the roster and the answers together, not one after another.
  const [state, roster, answers] = await Promise.all([db.loadState(), db.getPlayers(gid), db.getAnswers(gid, game.qn)]);
  const cur = state?.current;
  if (!cur || cur.qn !== game.qn || (state.gameId && state.gameId !== gid)) throw new Error("לא נמצאה התשובה הנכונה לשאלה הזו.");
  const before = roster.filter(p => p.alive);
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
export function autoReveal(db, gid, game, onError, { delay = 0 } = {}) {
  if (!["question", "settling"].includes(game?.phase) || !game.openedAt) return () => {};
  const due = (game.phase === "settling" ? 3000 : game.openedAt + game.seconds * 1000 + GRACE_MS - (db.now || Date.now)()) + delay;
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
      timer = setTimeout(run, delay);
    });
  }
  return () => { cancelled = true; clearTimeout(timer); unsubscribe(); };
}
