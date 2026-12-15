// Shared presentation timing. Scoring and the server's answer deadline are unchanged.
export const SWEEP_MS = 3200;
export const DARKEN_MS = 1100;

export function revealTiming(game) {
  if (!Number.isFinite(game?.revealedAt)) return null;
  const deadline = Number.isFinite(game.openedAt) ? game.openedAt + game.seconds * 1000 : game.revealedAt;
  const startAt = Math.min(game.revealedAt, deadline);
  return { startAt, cutAt: startAt + SWEEP_MS, resultAt: startAt + SWEEP_MS + DARKEN_MS };
}
export function presentationStage(game, now = Date.now()) {
  const timing = revealTiming(game);
  if (game?.phase === 'reveal' && timing) {
    if (now < timing.cutAt) return { stage: 'scan', nextAt: timing.cutAt, ...timing };
    if (now < timing.resultAt) return { stage: 'cut', nextAt: timing.resultAt, ...timing };
    return { stage: 'result', ...timing };
  }
  const deadline = game?.openedAt + game?.seconds * 1000;
  if (game?.phase === 'settling' || (game?.phase === 'question' && (!game.acceptingAnswers || now >= deadline))) return { stage: 'scan', startAt: Math.min(deadline, now) };
  return { stage: game?.phase === 'reveal' || game?.phase === 'end' ? 'result' : 'idle' };
}

export class RevealSequence {
  constructor({ scan, cut, result, now = () => performance.now(), schedule = (fn, ms) => setTimeout(fn, ms), cancel = id => clearTimeout(id) }) {
    Object.assign(this, { scan, cut, result, now, schedule, cancel });
    this.timers = []; this.key = null; this.stage = 'idle';
  }
  reset() {
    this.timers.forEach(this.cancel); this.timers = [];
    this.key = null; this.stage = 'idle'; this.queued = false;
  }
  start(key, startedAt = this.now()) {
    if (this.key === key) return;
    this.reset(); this.key = key; this.stage = 'scan'; this.startedAt = startedAt;
    this.scan(this.startedAt);
  }
  reveal(key, startedAt) {
    this.start(key, startedAt);
    if (this.queued) return;
    if (Number.isFinite(startedAt)) { this.startedAt = startedAt; this.scan(startedAt); }
    this.queued = true;
    this.timers.push(this.schedule(() => {
      if (this.key !== key) return;
      this.stage = 'cut'; this.cut();
      this.timers.push(this.schedule(() => {
        if (this.key !== key) return;
        this.stage = 'result'; this.result();
      }, Math.max(0, this.startedAt + SWEEP_MS + DARKEN_MS - this.now())));
    }, Math.max(0, SWEEP_MS - (this.now() - this.startedAt))));
  }
}
