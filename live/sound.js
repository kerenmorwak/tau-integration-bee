// Sample-based cues for the projector. Phones remain silent.
// Source recordings and license links: audio/credits.html.
const ASSETS = {
  clock: 'quiz-countdown-15s.mp3', tension: 'cinematic-rise.mp3',
  reveal: 'cinematic-impact.mp3', victory: 'victory.mp3'
};
const CLIMAX_AT = 15;
const RISE_LENGTH = 2.4;
const RISE_LOOP_START = 2.1;
export class Sound {
  constructor() {
    this.on = false; this.ac = null; this.cur = []; this.vol = .35;
    this.buffers = {}; this.rollStart = null;
    this.generation = 0; this.abort = null;
  }
  async enable() {
    const generation = ++this.generation, controller = new AbortController();
    this.abort = controller;
    if (!this.ac || this.ac.state === 'closed') {
      this.ac = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ac.createGain(); this.master.gain.value = this.vol;
      const limiter = this.ac.createDynamicsCompressor();
      limiter.threshold.value = -12; limiter.knee.value = 12; limiter.ratio.value = 4;
      limiter.attack.value = .005; limiter.release.value = .18;
      this.master.connect(limiter); limiter.connect(this.ac.destination);
    }
    const context = this.ac;
    const [, entries] = await Promise.all([
      context.resume(),
      Promise.all(Object.entries(ASSETS).map(async ([name, file]) => {
        if (this.buffers[name]) return [name, this.buffers[name]];
        const response = await fetch(new URL(`./audio/${file}`, import.meta.url), { signal: controller.signal });
        if (!response.ok) throw new Error(`Audio ${name}: ${response.status}`);
        return [name, await context.decodeAudioData(await response.arrayBuffer())];
      }))
    ]);
    // A cancelled or timed-out attempt must never turn sound back on later.
    if (generation !== this.generation || controller.signal.aborted) return;
    this.buffers = Object.fromEntries(entries); this.on = true; this.abort = null;
  }
  disable() {
    this.on = false; this.generation++; this.abort?.abort(); this.abort = null;
    try { this.stop(); } catch { try { this.master?.disconnect(); } catch {} }
    try { this.ac?.suspend()?.catch(() => {}); } catch {}
  }
  get now() { return this.ac.currentTime; }
  setVolume(value) {
    this.vol = Math.max(0, Math.min(1, Number(value) || 0));
    this.master?.gain.setTargetAtTime(this.vol, this.now, .03);
  }
  stop(at = this.ac?.currentTime) {
    if (!this.ac) return;
    for (const { source, gain } of this.cur) {
      // Hold the instantaneous level, including a pending crescendo, before fading.
      try {
        if (gain.gain.cancelAndHoldAtTime) gain.gain.cancelAndHoldAtTime(at);
        else { gain.gain.cancelScheduledValues(at); gain.gain.setValueAtTime(gain.gain.value, at); }
        gain.gain.setTargetAtTime(0, at, .018);
      } catch { try { gain.disconnect(); } catch {} }
      try { source.stop(at + .12); } catch { try { source.disconnect(); } catch {} }
    }
    this.cur = []; this.rollStart = null; this.cdEnd = null;
  }
  sample(name, at, volume, { loop = false, loopStart = 0, loopEnd = 0, rate = 1, offset = 0 } = {}) {
    const source = this.ac.createBufferSource(), gain = this.ac.createGain();
    source.buffer = this.buffers[name]; source.loop = loop; source.playbackRate.value = rate;
    source.loopStart = loopStart; source.loopEnd = loopEnd;
    gain.gain.setValueAtTime(volume, at); source.connect(gain); gain.connect(this.master);
    source.start(at, offset);
    const cue = { source, gain }; this.cur.push(cue);
    source.onended = () => { source.disconnect(); gain.disconnect(); this.cur = this.cur.filter(x => x !== cue); };
    return cue;
  }
  // Leave room for the presenter and audience instead of playing a constant pad.
  lobby() { if (this.on) this.stop(); }
  reading() { if (this.on) this.stop(); }
  countdown(secondsLeft) {
    if (!this.on) return;
    this.stop(); const t = this.now, remaining = Math.max(0, Number(secondsLeft) || 0), end = t + remaining;
    this.cdEnd = end;
    if (remaining > 0) {
      // Seek instead of restarting if sound is enabled after the question opens.
      // The last accent, not the file's trailing reverb, meets the answer deadline.
      this.sample('clock', t + Math.max(0, remaining - CLIMAX_AT), .72,
        { offset: Math.max(0, CLIMAX_AT - remaining) });
    }
    this.rollFrom(end);
  }
  rollFrom(at, build = RISE_LENGTH, elapsed = 0) {
    this.rollStart = at - elapsed;
    const rate = RISE_LENGTH / build, position = Math.max(0, elapsed) * rate;
    const offset = position < RISE_LENGTH ? position : RISE_LOOP_START + (position - RISE_LENGTH) % (RISE_LENGTH - RISE_LOOP_START);
    this.sample('tension', at, .58, {
      loop: true, loopStart: RISE_LOOP_START, loopEnd: RISE_LENGTH, rate, offset
    });
  }
  roll(build = RISE_LENGTH, elapsed = 0) {
    if (!this.on) return;
    build = Math.max(.1, build); elapsed = Math.max(0, elapsed);
    const start = this.now - elapsed;
    // Repeated snapshots must not restart the riser; a corrected server timestamp
    // can seek it, and an early reveal cancels the scheduled 15-second cue.
    if (this.rollStart != null && Math.abs(this.rollStart - start) < .15) return;
    this.stop(); this.rollFrom(this.now, build, elapsed);
  }
  reveal(elapsed = 0) {
    if (!this.on) return;
    this.stop();
    if (elapsed < this.buffers.reveal.duration) this.sample('reveal', this.now, .9, { offset: Math.max(0, elapsed) });
  }
  fanfare() {
    if (!this.on) return;
    this.stop(); const t = this.now;
    this.sample('victory', t, 1.05);
  }
}
