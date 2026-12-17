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
    this.buffers = {}; this.loading = null; this.rollStart = null;
  }
  async enable() {
    if (!this.ac) {
      this.ac = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ac.createGain(); this.master.gain.value = this.vol;
      const limiter = this.ac.createDynamicsCompressor();
      limiter.threshold.value = -12; limiter.knee.value = 12; limiter.ratio.value = 4;
      limiter.attack.value = .005; limiter.release.value = .18;
      this.master.connect(limiter); limiter.connect(this.ac.destination);
    }
    // Resume during the click gesture; load the complete cue set before enabling it.
    await this.ac.resume();
    if (!this.loading) this.loading = Promise.all(Object.entries(ASSETS).map(async ([name, file]) => {
      const response = await fetch(new URL(`./audio/${file}`, import.meta.url));
      if (!response.ok) throw new Error(`Audio ${name}: ${response.status}`);
      this.buffers[name] = await this.ac.decodeAudioData(await response.arrayBuffer());
    })).catch(error => { this.loading = null; throw error; });
    await this.loading; this.on = true;
  }
  disable() { this.stop(); this.on = false; this.ac?.suspend(); }
  get now() { return this.ac.currentTime; }
  setVolume(value) {
    this.vol = Math.max(0, Math.min(1, Number(value) || 0));
    this.master?.gain.setTargetAtTime(this.vol, this.now, .03);
  }
  stop(at = this.ac?.currentTime) {
    if (!this.ac) return;
    for (const { source, gain } of this.cur) {
      // Hold the instantaneous level, including a pending crescendo, before fading.
      if (gain.gain.cancelAndHoldAtTime) gain.gain.cancelAndHoldAtTime(at);
      else { gain.gain.cancelScheduledValues(at); gain.gain.setValueAtTime(gain.gain.value, at); }
      gain.gain.setTargetAtTime(0, at, .018);
      try { source.stop(at + .12); } catch {}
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
