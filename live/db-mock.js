// In-browser stand-in for Firestore, for rehearsals and testing (add ?mock to any live page).
// All tabs of the same browser share one store; each tab is a different player.
// It enforces the same rules as firestore.rules: join only in the lobby, one answer per question, before the deadline.
const KEY = "tau-bee-mockdb";
const bc = "BroadcastChannel" in self ? new BroadcastChannel(KEY) : null;
const listeners = new Set();
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { config: {}, games: {}, admin: {} }; } catch { return { config: {}, games: {}, admin: {} }; } };
const write = s => { localStorage.setItem(KEY, JSON.stringify(s)); bc && bc.postMessage(1); queueMicrotask(fire); };
const fire = () => listeners.forEach(f => f());
bc && (bc.onmessage = fire);
addEventListener("storage", e => { if (e.key === KEY) fire(); });
const sub = f => { listeners.add(f); f(); return () => listeners.delete(f); };

export const SERVER_TIME = "__server_time__";
import { createClock } from "./clock.js?v=20261216-fast4";
// Same correction logic as the real site. The rehearsal store itself writes with this tab's clock.
// The rehearsal "server" time is the real time, not this tab's own clock (which may be wrong).
const serverNow = () => Math.round(performance.timeOrigin + performance.now());
const clock = createClock();
export const now = clock.now;
export const alignClock = (t, latency) => clock.align(t, latency);
export const clockAtLeast = t => clock.atLeast(t);
const stamp = p => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === SERVER_TIME ? serverNow() : v]));
let uid = sessionStorage.getItem("mockuid");
if (!uid) { uid = "u" + Math.random().toString(36).slice(2, 10); sessionStorage.setItem("mockuid", uid); }
const fail = msg => { const e = new Error(msg); e.code = "permission-denied"; throw e; };

export async function init() { return uid; }
export function onAdmin(cb) { setTimeout(() => cb({ email: "rehearsal@mock", uid: "admin" }), 0); return () => {}; }
export async function adminSignIn() {}
export async function adminSignOut() {}

export const watchConfig = cb => sub(() => cb(read().config.current || null));
export const watchGame = (gid, cb) => sub(() => { const g = read().games[gid]; cb(g ? { ...g.data } : null); });
export const watchPlayers = (gid, cb) => sub(() => { const g = read().games[gid]; cb(g ? Object.entries(g.players).map(([id, p]) => ({ id, ...p })) : []); });
export const watchPlayer = (gid, id, cb) => sub(() => { const p = read().games[gid]?.players[id]; cb(p ? { id, ...p } : null); });
export const watchAnswerCount = (gid, qn, cb) => sub(() => { const g = read().games[gid]; cb(g ? Object.values(g.answers).filter(a => a.q === qn).length : 0); });
export const watchReadyCount = (gid, qn, cb) => sub(() => { const g = read().games[gid]; const list = g ? Object.values(g.ready || {}).filter(a => a.q === qn) : []; cb(list.length, list.map(a => a.uid)); });
export async function markReady(gid, qn, asUid = uid) {
  const s = read(), g = s.games[gid];
  if (!g || g.data.phase !== "preparing" || g.data.qn !== qn || !g.players[asUid]?.alive) fail("not preparing");
  g.ready ||= {};
  g.ready[`${qn}_${asUid}`] ||= { uid: asUid, q: qn, at: serverNow() };
  write(s);
}
export async function getAnswers(gid, qn) { const g = read().games[gid]; return g ? Object.values(g.answers).filter(a => a.q === qn) : []; }

export async function join(gid, name, asUid = uid) {
  const s = read(), g = s.games[gid];
  if (!g || g.data.phase !== "lobby") fail("join closed");
  if (g.players[asUid]) fail("exists");
  if (!name || name.length > 24) fail("bad name");
  g.players[asUid] = { name, joinedAt: serverNow(), alive: true };
  write(s);
}
export async function answer(gid, qn, choice, asUid = uid) {
  const s = read(), g = s.games[gid], d = g?.data;
  const id = `${qn}_${asUid}`;
  if (!d || d.phase !== "question" || d.qn !== qn) fail("not open");
  if (!d.acceptingAnswers || serverNow() >= d.openedAt + d.seconds * 1000) fail("too late");
  if (g.answers[id]) fail("already answered");
  if (!g.players[asUid]?.alive) fail("not alive");
  g.answers[id] = { uid: asUid, q: qn, choice, at: serverNow() };
  write(s);
}

export async function newGame(base, state) {
  const s = read(), gid = "g" + serverNow().toString(36);
  s.games = { [gid]: { data: stamp({ ...base, createdAt: SERVER_TIME }), players: {}, answers: {} } };
  s.config.current = { gameId: gid };
  if (state) s.admin.state = { ...state, gameId: gid };
  write(s); return gid;
}
export async function patchGame(gid, patch) { const s = read(); Object.assign(s.games[gid].data, stamp(patch)); write(s); }
export async function openQuestion(gid, expectedQn, current, patch) {
  const reading = patch.phase === "reading";
  const open = () => {
    const s = read(), game = s.games[gid]?.data;
    if (s.config.current?.gameId !== gid || !s.admin.state || !game || game.qn !== expectedQn || !["lobby", "reveal"].includes(game.phase)) return false;
    Object.assign(s.admin.state, { current, gameId: gid });
    Object.assign(game, stamp({ ...patch, phase: reading ? "reading" : "question", acceptingAnswers: !reading, openedAt: reading ? null : SERVER_TIME,
      aliveBefore: Object.values(s.games[gid].players).filter(p => p.alive).length })); write(s); return true;
  };
  return navigator.locks ? navigator.locks.request(KEY + "-open", open) : open();
}
export const openPreparedQuestion = openQuestion;
export async function startPreparedQuestion(gid, qn) {
  const start = () => {
    const s = read(), g = s.games[gid];
    if (s.config.current?.gameId !== gid || !g || !["preparing", "reading"].includes(g.data.phase) || g.data.qn !== qn) return false;
    const current = s.admin.state?.gameId === gid && s.admin.state?.current?.qn === qn ? s.admin.state.current : null;
    const opts = current?.opts || g.data.opts;
    if (!Array.isArray(opts) || opts.length < 2) throw new Error("Missing answer choices");
    Object.assign(g.data, { phase: "question", opts, acceptingAnswers: true, openedAt: serverNow(), aliveBefore: Object.values(g.players).filter(p => p.alive).length });
    write(s); return true;
  };
  return navigator.locks ? navigator.locks.request(KEY + "-start", start) : start();
}
export async function prepareRoster(gid, qn) {
  const s = read(), g = s.games[gid];
  if (!g || g.data.phase !== "question" || g.data.qn !== qn || g.data.aliveBefore > 0) return;
  g.data.aliveBefore = Object.values(g.players).filter(p => p.alive).length; write(s);
}
export async function updatePlayers(gid, list) { const s = read(); list.forEach(({ id, patch }) => Object.assign(s.games[gid].players[id], patch)); write(s); }
export async function loadQuestions() { return read().admin.questions || null; }
export async function getMyAnswer(gid, qn) { return read().games[gid]?.answers[`${qn}_${uid}`] || null; }
export async function saveQuestions(list) { const s = read(); s.admin.questions = list; write(s); }
export async function loadState() { return read().admin.state || null; }
export const watchState = cb => sub(() => cb(read().admin.state || null));
export async function saveState(st) { const s = read(); s.admin.state = st; write(s); }

// rehearsal helpers: fake players that join and answer (used by the control panel in ?mock mode)
export const mock = {
  async addBots(gid, n) {
    const s = read(), g = s.games[gid];
    for (let i = 0; i < n; i++) { const id = "bot" + Math.random().toString(36).slice(2, 9); g.players[id] = { name: "משתתף " + (Object.keys(g.players).length + 1), joinedAt: serverNow() + i, alive: true }; }
    write(s);
  },
  async botsAnswer(gid, accuracy, correct) {
    const s = read(), g = s.games[gid], d = g.data;
    Object.entries(g.players).forEach(([id, p]) => {
      if (!id.startsWith("bot") || !p.alive || g.answers[`${d.qn}_${id}`]) return;
      const right = Math.random() < accuracy;
      const choice = right ? correct : (correct + 1 + Math.floor(Math.random() * (d.opts.length - 1))) % d.opts.length;
      g.answers[`${d.qn}_${id}`] = { uid: id, q: d.qn, choice, at: d.openedAt + 1500 + Math.random() * (d.seconds - 2) * 1000 };
    });
    write(s);
  },
  async botsReady(gid, qn) {
    const s = read(), g = s.games[gid];
    if (!g || g.data.phase !== "preparing" || g.data.qn !== qn) return;
    g.ready ||= {};
    Object.entries(g.players).filter(([id, p]) => id.startsWith("bot") && p.alive).forEach(([id]) => {
      g.ready[`${qn}_${id}`] = { uid: id, q: qn, at: serverNow() };
    });
    write(s);
  },
  reset() { localStorage.removeItem(KEY); bc && bc.postMessage(1); fire(); }
};

export async function getPlayers(gid) { const g = read().games[gid]; return g ? Object.entries(g.players).map(([id, p]) => ({ id, ...p })) : []; }
export async function assignSeats(gid) {
  const assign = () => {
    const s = read(), g = s.games[gid]; if (!g) return;
    let seat = g.data.seatCount || 0;
    Object.entries(g.players).filter(([, p]) => !Number.isInteger(p.seat))
      .sort(([a, p], [b, q]) => p.joinedAt - q.joinedAt || a.localeCompare(b))
      .forEach(([, p]) => { p.seat = ++seat; });
    if (seat !== (g.data.seatCount || 0)) { g.data.seatCount = seat; write(s); }
  };
  return navigator.locks ? navigator.locks.request(KEY + "-seats", assign) : assign();
}
export async function claimReveal(gid, qn) {
  const s = read(), d = s.games[gid]?.data;
  if (!d || !["question", "settling"].includes(d.phase) || d.qn !== qn) return null;
  const before = { ...d }; d.phase = "settling"; d.acceptingAnswers = false; write(s); return before;
}

export async function finishReveal(gid, qn, players, result) {
  const finish = () => {
    const s = read(), g = s.games[gid];
    if (!g || g.data.phase !== "settling" || g.data.qn !== qn) return false;
    players.forEach(({ id, patch }) => Object.assign(g.players[id], patch));
    Object.assign(g.data, result, { acceptingAnswers: false, revealedAt: serverNow() });
    write(s); return true;
  };
  return navigator.locks ? navigator.locks.request(KEY + "-reveal", finish) : finish();
}
