// Firestore adapter. Every page talks to the database only through the functions below.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInAnonymously, GoogleAuthProvider,
  signInWithPopup, signInWithRedirect, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, collection, getDoc, getDocFromServer, getDocs, setDoc, updateDoc, onSnapshot,
  query, where, writeBatch, serverTimestamp, runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js?v=20261112-sound4";
import { createClock, parseServerTime } from "./clock.js?v=20261216-fast4";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const clock = createClock();
export const now = clock.now;
export const alignClock = (serverTime, latency) => clock.align(serverTime, latency);
export const clockAtLeast = serverTime => clock.atLeast(serverTime);
let clockRequest = null, lastClockAttempt = -Infinity;
export function syncClock() {
  if (clockRequest) return clockRequest;
  if (clock.calibrated && performance.now() - lastClockAttempt < 60000) return Promise.resolve();
  if (!clock.calibrated && performance.now() - lastClockAttempt < 5000) return Promise.resolve();
  lastClockAttempt = performance.now();
  clockRequest = (async () => {
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const root = `projects/${firebaseConfig.projectId}/databases/(default)/documents`;
      const sent = Date.now();
      const response = await fetch(`https://firestore.googleapis.com/v1/${root}:batchGet?key=${encodeURIComponent(firebaseConfig.apiKey)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ documents: [`${root}/config/current`], mask: { fieldPaths: ["gameId"] } })
      });
      if (!response.ok) return;
      const rows = await response.json();
      clock.calibrate(parseServerTime(rows[0]?.readTime), sent, Date.now());
    } catch {} // Server rules remain authoritative if clock calibration is temporarily unavailable.
    finally { clearTimeout(timeout); }
  })().finally(() => { clockRequest = null; });
  return clockRequest;
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncClock(); });
window.addEventListener("online", syncClock);
setInterval(() => { if (document.visibilityState === "visible") syncClock(); }, 300000);

export const SERVER_TIME = "__server_time__";
const ms = v => (v && typeof v.toMillis === "function") ? v.toMillis() : (typeof v === "number" ? v : null);
const fix = data => {
  const out = { ...data };
  for (const k of ["openedAt", "joinedAt", "at", "createdAt"]) if (k in out) out[k] = ms(out[k]) ?? Date.now();
  if ("revealedAt" in out) out.revealedAt = ms(out.revealedAt);
  return out;
};
const withServerTime = patch => {
  const out = {};
  for (const [k, v] of Object.entries(patch)) out[k] = v === SERVER_TIME ? serverTimestamp() : v;
  return out;
};

// ---------- auth ----------
let readyResolve; const authReady = new Promise(r => (readyResolve = r));
onAuthStateChanged(auth, u => readyResolve(u));

/** Player identity: anonymous sign-in (kept per browser, so a refresh is the same player). */
export async function init() {
  void syncClock();
  await authReady;
  if (!auth.currentUser) await signInAnonymously(auth);
  return auth.currentUser.uid;
}
export function onAdmin(cb) {
  void syncClock();
  return onAuthStateChanged(auth, async u => {
    if (!u || u.isAnonymous) return cb(null);
    try {
      await getDoc(doc(db, "admin", "questions"));
      if (auth.currentUser?.uid === u.uid) cb({ email: u.email, uid: u.uid });
    } catch (e) { cb(null, e); }
  });
}
export async function adminSignIn() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try { await signInWithPopup(auth, provider); }
  catch (e) {
    if (e && (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment")) await signInWithRedirect(auth, provider);
    else throw e;
  }
}
export const adminSignOut = () => signOut(auth);

// ---------- reads ----------
export function watchConfig(cb) {
  let last = null;
  return onSnapshot(doc(db, "config", "current"), s => { last = s.exists() ? s.data() : null; cb(last); }, e => cb(last, e));
}
export function watchGame(gid, cb) {
  const ref = doc(db, "games", gid);
  const phases = { lobby: 0, preparing: 1, reading: 2, question: 3, settling: 4, reveal: 5, end: 6 };
  let last = null, encoded = "", stopped = false, polling = false, problem = false, timer;
  const schedulePoll = () => {
    clearTimeout(timer);
    if (stopped) return;
    const delay = last?.phase === "settling" ? 1000 : ["preparing", "question"].includes(last?.phase) ? 4000 : 15000;
    timer = setTimeout(poll, delay + Math.random() * (delay === 1000 ? 250 : 1000));
  };
  const accept = s => {
    if (stopped || s.metadata.hasPendingWrites) return;
    const value = s.exists() ? fix(s.data()) : null;
    if (last && value && (value.qn < last.qn || (value.qn === last.qn && phases[value.phase] < phases[last.phase]))) return;
    const next = JSON.stringify(value);
    const phaseChanged = value?.phase !== last?.phase || value?.qn !== last?.qn;
    if (next !== encoded || problem) { last = value; encoded = next; problem = false; cb(value); }
    // Do not carry a 15-second lobby timer into an active question or reveal.
    if (phaseChanged) schedulePoll();
  };
  const poll = async () => {
    clearTimeout(timer);
    if (stopped || polling) return;
    if (document.visibilityState === "visible" && navigator.onLine !== false) {
      polling = true;
      try { accept(await getDocFromServer(ref)); }
      catch (e) { if (!stopped) { problem = true; cb(last, e); } }
      finally { polling = false; }
    }
    // Realtime snapshots are primary. Jittered fallback reads avoid 100 phones polling together.
    schedulePoll();
  };
  const resume = () => { if (document.visibilityState === "visible") poll(); };
  // We ignore optimistic writes, so the server acknowledgement MUST also emit
  // when it changes only metadata (for example a numeric seat counter or phase).
  const unsubscribe = onSnapshot(ref, { includeMetadataChanges: true }, accept, e => { problem = true; cb(last, e); });
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  timer = setTimeout(poll, 1500);
  const stop = () => { stopped = true; clearTimeout(timer); unsubscribe(); document.removeEventListener("visibilitychange", resume); window.removeEventListener("online", resume); };
  // The player's committed result can arrive before the public game snapshot.
  // Reuse the existing read, without opening another listener or delaying any answer.
  stop.refresh = poll;
  return stop;
}
export function watchPlayers(gid, cb) {
  let last = [];
  return onSnapshot(collection(db, "games", gid, "players"),
    s => { last = s.docs.map(d => ({ id: d.id, ...fix(d.data()) })); cb(last); }, e => cb(last, e));
}
export function watchPlayer(gid, uid, cb) {
  let last = null;
  return onSnapshot(doc(db, "games", gid, "players", uid), s => { last = s.exists() ? { id: uid, ...fix(s.data()) } : null; cb(last); }, e => cb(last, e));
}
export function watchAnswerCount(gid, qn, cb) {
  return onSnapshot(query(collection(db, "games", gid, "answers"), where("q", "==", qn)), s => cb(s.size), () => cb(0));
}
export function watchReadyCount(gid, qn, cb) {
  return onSnapshot(query(collection(db, "games", gid, "ready"), where("q", "==", qn)), s => cb(s.size, s.docs.map(d => d.data().uid)), () => cb(0, []));
}
export async function markReady(gid, qn) {
  const uid = auth.currentUser.uid, ref = doc(db, "games", gid, "ready", `${qn}_${uid}`);
  try { await setDoc(ref, { uid, q: qn, at: serverTimestamp() }); }
  catch (error) {
    // A reload can acknowledge an already-received question. Rules keep it immutable.
    if (!(await getDocFromServer(ref)).exists()) throw error;
  }
}
export async function getAnswers(gid, qn) {
  const s = await getDocs(query(collection(db, "games", gid, "answers"), where("q", "==", qn)));
  return s.docs.map(d => fix(d.data()));
}

// ---------- player writes ----------
export async function join(gid, name) {
  const uid = auth.currentUser.uid;
  await setDoc(doc(db, "games", gid, "players", uid), { name, joinedAt: serverTimestamp(), alive: true });
}
export async function answer(gid, qn, choice) {
  const uid = auth.currentUser.uid;
  await setDoc(doc(db, "games", gid, "answers", `${qn}_${uid}`), { uid, q: qn, choice, at: serverTimestamp() });
}
export async function getMyAnswer(gid, qn) {
  const s = await getDoc(doc(db, "games", gid, "answers", `${qn}_${auth.currentUser.uid}`));
  return s.exists() ? fix(s.data()) : null;
}

// ---------- admin writes ----------
export async function newGame(base, state) {
  const gid = "g" + crypto.randomUUID();
  const batch = writeBatch(db);
  batch.set(doc(db, "games", gid), withServerTime({ ...base, createdAt: SERVER_TIME, seatAllocationVersion: 2 }));
  batch.set(doc(db, "admin", "seats-" + gid), { seats: {} });
  batch.set(doc(db, "config", "current"), { gameId: gid });
  if (state) batch.set(doc(db, "admin", "state"), { ...state, gameId: gid });
  await batch.commit();
  return gid;
}
export const patchGame = (gid, patch) => updateDoc(doc(db, "games", gid), withServerTime(patch));
// Only one control panel may advance a given round; private and public state move together.
export async function openQuestion(gid, expectedQn, current, patch) {
  const reading = patch.phase === "reading";
  const ref = doc(db, "games", gid), privateRef = doc(db, "admin", "state");
  const opened = await runTransaction(db, async tx => {
    const [game, config] = await Promise.all([tx.get(ref), tx.get(doc(db, "config", "current"))]);
    if (config.data()?.gameId !== gid || !game.exists() ||
        game.data().qn !== expectedQn || !["lobby", "reveal"].includes(game.data().phase)) return false;
    tx.update(privateRef, { current, gameId: gid });
    tx.update(ref, withServerTime({ ...patch, phase: reading ? "reading" : "question", acceptingAnswers: !reading, openedAt: reading ? null : SERVER_TIME, aliveBefore: 0 }));
    return true;
  });
  // Count after registration closes, in the background. The question and its
  // answer buttons are already open; this count only enables an early reveal.
  if (opened && !reading) void prepareRoster(gid, patch.qn).catch(console.error);
  return opened;
}
// Retain the export for already-open control tabs during deployment.
export const openPreparedQuestion = openQuestion;
export async function startPreparedQuestion(gid, qn) {
  const ref = doc(db, "games", gid);
  const opened = await runTransaction(db, async tx => {
    const [s, privateState, config] = await Promise.all([
      tx.get(ref), tx.get(doc(db, "admin", "state")), tx.get(doc(db, "config", "current"))
    ]);
    if (config.data()?.gameId !== gid || !s.exists() || !["preparing", "reading"].includes(s.data().phase) || s.data().qn !== qn) return false;
    const current = privateState.data()?.gameId === gid && privateState.data()?.current?.qn === qn ? privateState.data().current : null;
    const opts = current?.opts || s.data().opts;
    if (!Array.isArray(opts) || opts.length < 2) throw new Error("אפשרויות התשובה אינן זמינות. רעננו את לוח הבקרה.");
    tx.update(ref, { phase: "question", opts, acceptingAnswers: true, openedAt: serverTimestamp() });
    return true;
  });
  if (opened) void prepareRoster(gid, qn).catch(console.error);
  return opened;
}
// Count after joining has closed, so a last-moment join is included in readiness.
export async function prepareRoster(gid, qn) {
  const ref = doc(db, "games", gid);
  // Joining is already closed. Fetch the roster alongside the transaction read.
  const roster = getPlayers(gid);
  return runTransaction(db, async tx => {
    const [s, players] = await Promise.all([tx.get(ref), roster]);
    const count = players.filter(p => p.alive).length;
    if (!s.exists() || s.data().phase !== "question" || s.data().qn !== qn || s.data().aliveBefore > 0) return;
    if (count > 0) tx.update(ref, { aliveBefore: count });
  });
}
export async function updatePlayers(gid, list) {
  for (let i = 0; i < list.length; i += 400) {
    const b = writeBatch(db);
    list.slice(i, i + 400).forEach(({ id, patch }) => b.update(doc(db, "games", gid, "players", id), patch));
    await b.commit();
  }
}
export async function loadQuestions() {
  const s = await getDoc(doc(db, "admin", "questions"));
  return s.exists() ? s.data().list : null;
}
export const saveQuestions = list => setDoc(doc(db, "admin", "questions"), { list });
// the running game's private state (its question list with answers), readable by organizers only
export async function loadState() { const s = await getDoc(doc(db, "admin", "state")); return s.exists() ? s.data() : null; }
export function watchState(cb) {
  return onSnapshot(doc(db, "admin", "state"), s => cb(s.exists() ? s.data() : null), e => cb(null, e));
}
export const saveState = st => setDoc(doc(db, "admin", "state"), st);

export async function getPlayers(gid) {
  const s = await getDocs(collection(db, "games", gid, "players"));
  return s.docs.map(d => ({ id: d.id, ...fix(d.data()) }));
}
/** Allocate and publish seats atomically. The private index avoids one read per player,
 * while preserving each seat when two organizer screens act on the same stale roster. */
export async function assignSeats(gid, roster) {
  const candidates = (roster || await getPlayers(gid)).filter(p => !Number.isInteger(p.seat))
    .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id)).slice(0, 400);
  if (!candidates.length) return;
  const gameRef = doc(db, "games", gid);
  const allocationRef = doc(db, "admin", "seats-" + gid);
  return runTransaction(db, async tx => {
    const [game, allocation] = await Promise.all([tx.get(gameRef), tx.get(allocationRef)]);
    if (!game.exists()) return;
    let used = game.data().seatCount || 0;
    const refs = candidates.map(p => doc(db, "games", gid, "players", p.id));
    if (game.data().seatAllocationVersion !== 2) {
      // Existing games may still have older screens connected. Preserve their assigned seats.
      const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));
      snapshots.forEach((s, i) => { if (s.exists() && !Number.isInteger(s.data().seat)) tx.update(refs[i], { seat: ++used }); });
    } else {
      if (!allocation.exists()) throw new Error("Missing private seat allocation index");
      const seats = { ...allocation.data().seats };
      candidates.forEach((p, i) => {
        if (Number.isInteger(seats[p.id])) return;
        seats[p.id] = ++used;
        tx.update(refs[i], { seat: used });
      });
      if (used !== (game.data().seatCount || 0)) tx.set(allocationRef, { seats });
    }
    if (used !== (game.data().seatCount || 0)) tx.update(gameRef, { seatCount: used });
  });
}
/** Close submissions before reading results; a second screen can resume interrupted settlement. */
export async function claimReveal(gid, qn) {
  const ref = doc(db, "games", gid);
  return runTransaction(db, async tx => {
    const s = await tx.get(ref);
    if (!s.exists() || !["question", "settling"].includes(s.data().phase) || s.data().qn !== qn) return null;
    if (s.data().phase === "question") tx.update(ref, { phase: "settling", acceptingAnswers: false });
    return fix(s.data());
  });
}

// Commit the eliminations and public result together, exactly once for this question.
export async function finishReveal(gid, qn, players, result) {
  const ref = doc(db, "games", gid);
  return runTransaction(db, async tx => {
    const s = await tx.get(ref);
    if (!s.exists() || s.data().phase !== "settling" || s.data().qn !== qn) return false;
    players.forEach(({ id, patch }) => tx.update(doc(db, "games", gid, "players", id), patch));
    tx.update(ref, { ...result, acceptingAnswers: false, revealedAt: serverTimestamp() });
    return true;
  });
}
