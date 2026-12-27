// Game rules, kept free of any database code so they can be tested on their own.

/**
 * Settle one question.
 * alive: players still in the game when the question opened [{id, name, lastMs?}]
 * answers: answer docs for this question [{uid, choice, at}]
 * Returns who is out, who stays, per-option counts, and each survivor's response time.
 */
export function settle({ alive, answers, correct, openedAt, nOpts }) {
  const aliveIds = new Set(alive.map(p => p.id));
  const byUid = new Map();
  answers.forEach(a => { if (aliveIds.has(a.uid) && !byUid.has(a.uid)) byUid.set(a.uid, a); });
  const counts = Array.from({ length: nOpts }, () => 0);
  byUid.forEach(a => { if (a.choice >= 0 && a.choice < nOpts) counts[a.choice]++; });
  const stay = [], out = [];
  alive.forEach(p => {
    const a = byUid.get(p.id);
    if (a && a.choice === correct) stay.push({ ...p, ms: Math.max(0, a.at - openedAt) });
    else out.push(a ? { ...p, ansMs: Math.max(0, a.at - openedAt) } : p);
  });
  return { stay, out, counts, answered: byUid.size };
}

/**
 * Winners, best first.
 * Correct finishers qualify first, without filling vacant places from earlier rounds.
 * If everyone is eliminated, use the furthest last correct round and its answer times.
 * On a first-question wipeout, use submitted answer times instead. No answer means no time.
 * Equal millisecond times have a stable ID order.
 */
export function rankWinners({ stay = [], out = [] }) {
  let candidates = stay;
  if (!stay.length) {
    const solved = out.filter(p => Number.isInteger(p.lastQ) && p.lastQ >= 0 && Number.isFinite(p.lastMs));
    const furthest = solved.reduce((q, p) => Math.max(q, p.lastQ), -1);
    candidates = solved.length
      ? solved.filter(p => p.lastQ === furthest).map(p => ({ ...p, ms: p.lastMs }))
      : out.map(p => ({ ...p, ms: p.ansMs }));
  }
  return candidates.filter(p => Number.isFinite(p.ms)).slice()
    .sort((a, b) => a.ms - b.ms || a.id.localeCompare(b.id))
    .slice(0, 3).map(p => ({ id: p.id, name: p.name, ms: p.ms }));
}

// Player and game snapshots may arrive in either order. Do not treat stale
// `alive: true` as a successful answer to a newly revealed question.
export function roundOutcome(game, player, confirmedChoice) {
  if (!player || !["reveal", "end"].includes(game?.phase)) return null;
  if (player.outQ === game.qn) return false;
  if (player.lastQ === game.qn) return true;
  if (player.alive && Number.isInteger(confirmedChoice) && Number.isInteger(game.answer)) return confirmedChoice === game.answer;
  return null;
}

export const LETTERS = ["א", "ב", "ג", "ד"];
export const PLACES = ["מקום ראשון", "מקום שני", "מקום שלישי"];
// Answering window, started by the organizer after reading the question.
export const QUESTION_SECONDS = 15;
export const fmtSec = ms => ms == null ? "" : (ms / 1000).toFixed(3) + " שנ׳";

/** Default question set: examples only, replace them in the control panel. */
export const SAMPLE_QUESTIONS = [
  { pct: 90, seconds: QUESTION_SECONDS, q: "גלילאו מת באותה שנה שבה נולד...", opts: ["ניוטון", "לייבניץ", "פסקל", "הוק"], answer: 0 },
  { pct: 70, seconds: QUESTION_SECONDS, q: "איזה מתמטיקאי הצטרף למשלחת של נפוליאון למצרים?", opts: ["פורייה", "לפלס", "קושי", "גאוס"], answer: 0 },
  { pct: 50, seconds: QUESTION_SECONDS, q: "איזה אסטרונום איבד את אפו בדו־קרב?", opts: ["טיכו ברהה", "קפלר", "גלילאו", "קופרניקוס"], answer: 0 },
  { pct: 30, seconds: QUESTION_SECONDS, q: "מה הוכח קודם: ש־e אי־רציונלי או ש־π אי־רציונלי?", opts: ["e קודם", "π קודם", "באותה שנה"], answer: 0 },
  { pct: 10, seconds: QUESTION_SECONDS, q: "איזה מדען ניהל הגנה משפטית על אמו, שהואשמה בכישוף?", opts: ["קפלר", "גלילאו", "טיכו ברהה", "ניוטון"], answer: 0 },
  { pct: 5, seconds: QUESTION_SECONDS, q: "מי מהבאים חי הכי מוקדם?", opts: ["פיבונאצ׳י", "עומר כיאם", "אל־ח׳וואריזמי", "ברהמגופטה"], answer: 3 },
  { pct: 1, seconds: QUESTION_SECONDS, q: "כמה ילדים היו ללאונרד אוילר?", opts: ["0", "3", "7", "13"], answer: 3 },
  { reserve: true, pct: 0, seconds: QUESTION_SECONDS, q: "מי השתמש לראשונה בסימן \"=\"?", opts: ["רוברט רקורד", "רנה דקארט", "לאונרד אוילר", "פרנסואה וייט"], answer: 0 },
  { reserve: true, pct: 0, seconds: QUESTION_SECONDS, q: "מי השתמש לראשונה באות π ליחס בין היקף המעגל לקוטרו?", opts: ["ויליאם ג׳ונס", "לאונרד אוילר", "ארכימדס", "ניוטון"], answer: 0 }
];
