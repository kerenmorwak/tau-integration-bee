// Lev hall seat map on a canvas: amphitheatre rows with a centre aisle, stage with three boards.
// hall.update(players) maps players (in join order) to seats; seats light up, and go dark in a wave when players are out.
export class Hall {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext("2d");
    this.rows = 11; this.seats = []; // 324 seats: room for 300 players plus spare seats.
    for (let r = 0; r < this.rows; r++) {
      const n = Math.round(8 + r * 1.35);
      for (let i = 0; i < n * 2; i++) {
        const side = i < n ? -1 : 1, k = i < n ? n - 1 - i : i - n;
        this.seats.push({ r, side, k, n, st: "empty", t: 0, pid: null });
      }
    }
    // fill order: a fixed shuffle, so people spread over the hall and reloads look the same
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    this.order = this.seats.map((_, i) => i);
    for (let i = this.order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1)); [this.order[i], this.order[j]] = [this.order[j], this.order[i]];
    }
    this.byPid = new Map();
    this.motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
    this.reduce = this.motionQuery.matches;
    this.motionQuery.addEventListener?.("change", e => { this.reduce = e.matches; });
    this.sweepAt = null; this.cutAt = null; this.cutCamera = null;
    new ResizeObserver(() => this.size()).observe(canvas);
    this.size(); requestAnimationFrame(t => this.draw(t));
  }
  get capacity() { return this.seats.length; }
  sweep(startedAt = null) {
    if (startedAt != null) {
      if (this.sweepAt !== startedAt) {
        this.sweepAt = startedAt; this.cutAt = null;
        const lit = this.seats.filter(s => s.st === "lit");
        this.focusY = lit.length ? lit.reduce((n, s) => n + s.y, 0) / lit.length : this.H * .5;
      }
    } else if (this.sweepAt != null) {
      this.cutCamera = this.camera(performance.now()); this.cutAt = performance.now(); this.sweepAt = null;
    }
  }
  resetPresentation() { this.sweepAt = null; this.cutAt = null; this.cutCamera = null; }
  camera(now) {
    const { W, H } = this, wide = { x: W / 2, y: H / 2, z: 1 };
    if (this.reduce) return wide;
    const ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
    if (this.sweepAt != null) {
      const p = Math.max(0, (now - this.sweepAt) / 2400), enter = ease(p / .25);
      const travel = ease(Math.min(1, p / .95));
      return { z: 1 + .8 * enter, x: W * (.5 + (-.12 + .24 * travel) * enter),
        y: H / 2 + ((this.focusY || H * .5) - H / 2) * enter };
    }
    if (this.cutAt != null && this.cutCamera) {
      const p = ease((now - this.cutAt) / 950), from = this.cutCamera;
      return { x: from.x + (wide.x - from.x) * p, y: from.y + (wide.y - from.y) * p, z: from.z + (1 - from.z) * p };
    }
    return wide;
  }
  size() {
    const b = this.cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    this.W = b.width; this.H = b.height; this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { W, H } = this, cx = W / 2, cy = H * .97, span = 1.25, gap = .06;
    this.seats.forEach(s => {
      const f = s.r / (this.rows - 1), Rx = W * (.2 + f * .27), Ry = H * (.2 + f * .7);
      const a = gap + (s.k + .5) / s.n * (span - gap);
      s.x = cx + s.side * Math.sin(a) * Rx; s.y = cy - Math.cos(a) * Ry - H * .06;
      s.rot = -s.side * Math.atan2(Math.cos(a) * Rx, Math.sin(a) * Ry) + s.side * Math.PI / 2;
      s.sz = Math.max(7, (W / 58) * (1 - f * .3));
    });
  }
  /** players: [{id, joinedAt, alive}] */
  update(players) {
    const now = performance.now();
    const sorted = players.slice().sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0) || (a.id < b.id ? -1 : 1));
    const goingOut = [];
    const occupied = new Set();
    sorted.forEach((p, i) => {
      const index = Number.isInteger(p.seat) ? p.seat - 1 : i;
      if (index < 0 || index >= this.order.length) return;
      const s = this.seats[this.order[index]];
      occupied.add(s); s.number = p.seat || null;
      const want = p.alive ? "lit" : "out";
      if (s.pid !== p.id) { s.pid = p.id; s.st = want; s.t = this.first ? now : -1e9; return; }
      if (s.st !== want) { if (want === "out") goingOut.push(s); else { s.st = "lit"; s.t = now; } }
    });
    // empty the seats of players that left (new game)
    for (const s of this.seats) if (!occupied.has(s)) { s.pid = null; s.number = null; s.st = "empty"; }
    goingOut.sort((a, b) => a.x - b.x).forEach((s, i) => { s.st = "out"; s.t = now + (this.reduce ? 0 : i * (650 / Math.max(1, goingOut.length))); });
    this.first = true;
  }
  rr(x, y, w, h, r) { const c = this.ctx; c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
  draw(now) {
    const c = this.ctx, { W, H } = this;
    c.clearRect(0, 0, W, H);
    if (!W || !H) { requestAnimationFrame(t => this.draw(t)); return; }
    const scan = this.sweepAt != null, sinceCut = this.cutAt == null ? Infinity : now - this.cutAt;
    const cam = this.camera(now);
    c.save(); c.translate(W / 2, H / 2); c.scale(cam.z, cam.z); c.translate(-cam.x, -cam.y);
    // Architectural row lines and pools of light add depth beneath the live seats.
    c.globalAlpha = 1; c.shadowBlur = 0;
    const floor = c.createRadialGradient(W / 2, H * .65, 0, W / 2, H * .65, W * .65);
    floor.addColorStop(0, "#292d30"); floor.addColorStop(1, "#14171b"); c.fillStyle = floor;
    c.fillRect(-W, -H, W * 3, H * 3);
    for (let r = 0; r < this.rows; r++) {
      const f = r / (this.rows - 1);
      c.beginPath(); c.ellipse(W / 2, H * .91, W * (.2 + f * .27), H * (.2 + f * .7), 0, Math.PI * 1.1, Math.PI * 1.9);
      c.strokeStyle = "rgba(190,182,153,.055)"; c.lineWidth = 1; c.stroke();
    }
    if (scan && !this.reduce) {
      const p = Math.max(0, Math.min(1, (now - this.sweepAt) / 2400));
      const beamX = W * (.12 + .76 * p);
      const beam = c.createLinearGradient(beamX - W * .16, 0, beamX + W * .16, 0);
      beam.addColorStop(0, "rgba(246,199,68,0)"); beam.addColorStop(.5, "rgba(246,199,68,.14)"); beam.addColorStop(1, "rgba(246,199,68,0)");
      c.fillStyle = beam; c.fillRect(beamX - W * .16, 0, W * .32, H);
    }
    const sw = W * .42, sh = H * .09, sx = (W - sw) / 2, sy = H - sh;
    c.globalAlpha = 1; c.shadowBlur = 0;
    c.fillStyle = "#17191c"; this.rr(sx, sy, sw, sh + 20, 10); c.fill();
    for (let b = 0; b < 3; b++) {
      c.fillStyle = "#9a7650"; this.rr(sx + sw * (.08 + b * .29), sy + sh * .2, sw * .26, sh * .34, 3); c.fill();
      c.fillStyle = "#e9eae6"; this.rr(sx + sw * (.08 + b * .29) + 3, sy + sh * .2 + 3, sw * .26 - 6, sh * .34 - 6, 2); c.fill();
    }
    const g = c.createRadialGradient(W / 2, sy + sh * .78, 2, W / 2, sy + sh * .78, sh * 1.1);
    g.addColorStop(0, "rgba(246,199,68,.45)"); g.addColorStop(1, "rgba(246,199,68,0)");
    c.fillStyle = g; c.beginPath(); c.arc(W / 2, sy + sh * .78, sh * 1.1, 0, 7); c.fill();
    for (const s of this.seats) {
      const t = this.reduce ? 1 : Math.min(1, Math.max(0, (now - s.t) / 350));
      c.save(); c.translate(s.x, s.y); c.rotate(s.rot);
      const w = s.sz, h = s.sz * .8;
      if (s.st === "empty") {
        c.fillStyle = "#4b4a43"; c.globalAlpha = .46; this.rr(-w / 2, -h / 2, w, h * .38, 2); c.fill();
        c.fillStyle = "#353a3d"; c.globalAlpha = .65; this.rr(-w / 2, -h / 2 + h * .42, w, h * .58, 2); c.fill();
        c.strokeStyle = "rgba(179,159,112,.12)"; c.lineWidth = .6; c.stroke();
      } else if (s.st === "lit") {
        const scanning = this.sweepAt != null;
        // A soft travelling beam crosses every occupied seat. No full-screen strobe.
        const travel = scanning && !this.reduce ? Math.min(1, Math.max(0, (now - this.sweepAt) / 2400)) : 0;
        const position = (s.x / Math.max(1, W)) * .72 + (s.r / (this.rows - 1)) * .28;
        const distance = Math.abs(position - travel);
        const glow = scanning ? (this.reduce ? .45 : Math.exp(-Math.pow(distance / .15, 2))) : 0;
        c.shadowColor = scanning ? "#ffe99c" : "rgba(246,199,68,.9)";
        const triumph = !this.reduce && sinceCut < 1100 ? Math.sin(Math.PI * Math.max(0, sinceCut) / 1100) : 0;
        c.shadowBlur = scanning ? 8 + 24 * glow : 6 + 10 * (1 - t) + 20 * triumph;
        c.fillStyle = glow > .65 ? "#fff1b1" : "#f6c744";
        c.globalAlpha = scanning ? .62 + .38 * glow : .65 + .35 * t;
        this.rr(-w / 2, -h / 2, w, h, 3); c.fill();
        c.shadowBlur = 0; c.globalAlpha = .65; c.fillStyle = "#fff3c5";
        this.rr(-w * .4, -h * .39, w * .8, h * .15, 1); c.fill();
        if (scanning && glow > .12 && !this.reduce) {
          c.globalAlpha = glow * .2; c.strokeStyle = "#ffe7a1"; c.lineWidth = 1;
          c.beginPath(); c.arc(0, 0, w * (.9 + glow * .5), 0, Math.PI * 2); c.stroke();
        }
      } else {
        if (now < s.t) { // waiting for its turn in the wave: still lit
          c.shadowColor = "rgba(246,199,68,.9)"; c.shadowBlur = 6; c.fillStyle = "#f6c744"; this.rr(-w / 2, -h / 2, w, h, 3); c.fill();
        } else {
          if (t < 1) { c.fillStyle = "#f6c744"; c.globalAlpha = 1 - t; c.shadowColor = "#f6c744"; c.shadowBlur = 12 * (1 - t); this.rr(-w / 2, -h / 2, w, h, 3); c.fill(); c.shadowBlur = 0; }
          c.globalAlpha = .9 * t; c.fillStyle = "#24272b"; this.rr(-w / 2, -h / 2, w, h, 3); c.fill();
          c.strokeStyle = "rgba(154,118,80,.25)"; c.lineWidth = 1; c.stroke();
        }
      }
      c.restore();
      if (s.number != null) {
        c.save(); c.translate(s.x, s.y); c.shadowBlur = 0; c.globalAlpha = 1;
        const lit = s.st === "lit" || now < s.t;
        c.fillStyle = lit ? "#17191c" : "#a7a9ac";
        c.font = `700 ${Math.max(8, s.sz * (s.number >= 100 ? .45 : .52))}px Arial, sans-serif`;
        c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(String(s.number), 0, 1);
        c.restore();
      }
    }
    c.restore();
    // The vignette stays fixed while the camera travels through the hall.
    c.globalAlpha = 1; c.shadowBlur = 0;
    const vignette = c.createRadialGradient(W / 2, H * .52, H * .2, W / 2, H * .52, Math.max(W, H) * .7);
    vignette.addColorStop(0, "rgba(8,10,13,0)"); vignette.addColorStop(1, "rgba(8,10,13,.55)");
    c.fillStyle = vignette; c.fillRect(0, 0, W, H);
    requestAnimationFrame(t => this.draw(t));
  }
}
