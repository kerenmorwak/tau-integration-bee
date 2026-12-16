// Restrained, sample-based cues for the projector. Phones remain silent.
// Source recordings and CC0 license links: audio/CREDITS.md.
const ASSETS = ['clock', 'tension', 'reveal', 'resolve'];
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
    if (!this.loading) this.loading = Promise.all(ASSETS.map(async name => {
      const response = await fetch(new URL(`./audio/${name}.mp3`, import.meta.url));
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
  sample(name, at, volume, { loop = false, rate = 1, offset = 0 } = {}) {
    const source = this.ac.createBufferSource(), gain = this.ac.createGain();
    source.buffer = this.buffers[name]; source.loop = loop; source.playbackRate.value = rate;
    gain.gain.setValueAtTime(volume, at); source.connect(gain); gain.connect(this.master);
    source.start(at, offset); this.cur.push({ source, gain });
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    return { source, gain };
  }
  // Leave room for the presenter and audience instead of playing a constant pad.
  lobby() { if (this.on) this.stop(); }
  reading() { if (this.on) this.stop(); }
  countdown(secondsLeft) {
    if (!this.on) return;
    this.stop(); const t = this.now, remaining = Math.max(0, secondsLeft), end = t + remaining;
    this.cdEnd = end;
    if (remaining > 0) {
      const clock = this.sample('clock', t, .34, { loop: true, offset: (2 - remaining % 2) % 2 });
      clock.gain.gain.linearRampToValueAtTime(.48, end);
      clock.gain.gain.setTargetAtTime(0, end, .012); clock.source.stop(end + .08);
      // A quiet, rounded pulse marks the final three seconds without high beeps.
      for (let left = 3; left >= 1; left--) if (end - left >= t) {
        this.sample('reveal', end - left, .10, { rate: 1.15 });
      }
    }
    this.rollFrom(end);
  }
  rollFrom(at, build = 3.2) {
    this.rollStart = at;
    const roll = this.sample('tension', at, .08, { loop: true, rate: .85 });
    roll.gain.gain.linearRampToValueAtTime(.48, at + Math.max(.1, build));
  }
  roll(build = 3.2) {
    if (!this.on || (this.rollStart != null && this.now >= this.rollStart)) return;
    this.stop(); this.rollFrom(this.now, build);
  }
  reveal() {
    if (!this.on) return;
    this.stop(); this.sample('reveal', this.now, .78);
  }
  fanfare() {
    if (!this.on) return;
    this.stop(); const t = this.now;
    this.sample('reveal', t, .32);
    this.sample('resolve', t + .16, .92);
  }
}
