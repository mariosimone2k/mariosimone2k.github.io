/* Procedural point-cloud quadruped. Plain canvas 2D, no dependencies. */
(function () {
  'use strict';

  function rnd(seed) { // deterministic PRNG so the cloud looks the same on every load
    let s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  // sample points on the surface of an axis-aligned box (centre c, size d)
  function boxSurface(r, n, c, d) {
    const pts = [];
    const faces = [
      [d[1] * d[2], 0], [d[1] * d[2], 0], [d[0] * d[2], 1], [d[0] * d[2], 1], [d[0] * d[1], 2], [d[0] * d[1], 2]
    ];
    const total = faces.reduce((a, f) => a + f[0], 0);
    for (let i = 0; i < n; i++) {
      let k = r() * total, f = 0;
      while (k > faces[f][0]) { k -= faces[f][0]; f++; }
      const ax = faces[f][1], sign = f % 2 ? 1 : -1;
      const p = [(r() - .5) * d[0], (r() - .5) * d[1], (r() - .5) * d[2]];
      p[ax] = sign * d[ax] / 2;
      pts.push([p[0] + c[0], p[1] + c[1], p[2] + c[2]]);
    }
    return pts;
  }

  function Cloud(canvas, opts) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.o = Object.assign({ yaw: -0.65, pitch: 0.32, dist: 3.1, scale: 1, offsetX: 0.18, offsetY: 0.06, interactive: true, density: 1, crates: true }, opts || {});
    this.mx = 0; this.my = 0; this.tmx = 0; this.tmy = 0;
    this.t = 0; this.running = false; this.visible = true;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.build();
    this.resize();
    const self = this;
    window.addEventListener('resize', function () { self.resize(); });
    if (this.o.interactive) {
      window.addEventListener('pointermove', function (e) {
        self.tmx = (e.clientX / window.innerWidth - .5);
        self.tmy = (e.clientY / window.innerHeight - .5);
      }, { passive: true });
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) {
        self.visible = en[0].isIntersecting;
        if (self.visible) self.start();
      }, { rootMargin: '80px' }).observe(canvas);
    }
    this.readColors();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { self.readColors(); if (self.reduced) self.frame(0); });
  }

  Cloud.prototype.readColors = function () {
    const cs = getComputedStyle(document.documentElement);
    this.ink = cs.getPropertyValue('--ink').trim() || '#141412';
    this.accent = cs.getPropertyValue('--accent').trim() || '#ff5a1f';
    this.muted = cs.getPropertyValue('--ink-3').trim() || '#8b877f';
  };

  Cloud.prototype.build = function () {
    const r = rnd(7), D = this.o.density;
    const n = function (k) { return Math.round(k * D); };
    // robot frame: x forward, y up, z left. Units ~ metres (Go2 ~0.7 m long)
    this.body = boxSurface(r, n(1100), [0, .40, 0], [.62, .15, .27])
      .concat(boxSurface(r, n(160), [.03, .49, 0], [.30, .03, .18]));            // back plate
    this.head = boxSurface(r, n(260), [.37, .42, 0], [.12, .11, .2]);          // sensor head
    this.lidar = [];
    for (let i = 0; i < n(90); i++) { const a = r() * Math.PI * 2, h = r() * .05; this.lidar.push([.30 + Math.cos(a) * .045, .515 + h, Math.sin(a) * .045]); }
    // legs: hip positions
    this.hips = [[.22, .36, .15], [.22, .36, -.15], [-.22, .36, .15], [-.22, .36, -.15]];
    this.phase = [0, Math.PI, Math.PI, 0]; // trot: FL+RR, FR+RL
    this.legPts = [];
    for (let l = 0; l < 4; l++) {
      const arr = [];
      for (let i = 0; i < n(150); i++) arr.push([r() < .5 ? 0 : 1, r(), r() * Math.PI * 2, (r() < .5 ? .028 : .022) * (.75 + r() * .25)]);
      for (let i = 0; i < n(30); i++) arr.push([2, r(), r() * Math.PI * 2, .022]); // foot sphere
      this.legPts.push(arr);
    }
    // floor grid
    this.floor = [];
    const step = .12 / Math.sqrt(D);
    for (let x = -3; x <= 3; x += step) for (let z = -2.2; z <= 2.2; z += step) this.floor.push([x + (r() - .5) * .02, 0, z + (r() - .5) * .02]);
    // crates (warehouse obstacles), positioned in world x and wrapped
    this.crates = [];
    if (this.o.crates) {
      const defs = [[1.2, .9, [.35, .35, .35]], [2.6, -1.0, [.5, .28, .4]], [4.2, .75, [.3, .6, .3]], [5.4, -.8, [.4, .4, .4]]];
      for (const d of defs) this.crates.push({ x: d[0], z: d[1], pts: boxSurface(r, n(240), [0, d[2][1] / 2, 0], d[2]) });
    }
  };

  Cloud.prototype.resize = function () {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.c.clientWidth, h = this.c.clientHeight;
    this.c.width = Math.max(1, w * dpr); this.c.height = Math.max(1, h * dpr);
    this.w = this.c.width; this.h = this.c.height; this.dpr = dpr;
    this.f = Math.min(this.w, this.h * 1.6) * .62 * this.o.scale;
    if (this.reduced) this.frame(0);
  };

  Cloud.prototype.start = function () {
    if (this.running || this.reduced) { if (this.reduced) this.frame(0); return; }
    this.running = true;
    const self = this; let last = performance.now();
    function loop(now) {
      if (!self.visible || document.hidden) { self.running = false; return; }
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      self.t += dt;
      self.frame(dt);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  };

  Cloud.prototype.frame = function () {
    const ctx = this.ctx, w = this.w, h = this.h, t = this.t, o = this.o;
    ctx.clearRect(0, 0, w, h);
    this.mx += (this.tmx - this.mx) * .05; this.my += (this.tmy - this.my) * .05;
    const yaw = o.yaw + Math.sin(t * .12) * .35 + this.mx * .9;
    const pitch = o.pitch + this.my * .25;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cxp = w * (.5 + o.offsetX), cyp = h * (.5 + o.offsetY), f = this.f, dist = o.dist;
    const speed = .55, travel = t * speed;
    const bob = Math.sin(t * 2 * 5.2) * .008;
    const sweep = (t * 1.4) % (Math.PI * 2);
    const ink = this.ink, accent = this.accent, muted = this.muted;
    const sz = Math.max(1, 1.35 * this.dpr);

    function proj(x, y, z) {
      // world -> camera (orbit around robot, target y=.3)
      y -= .3;
      const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
      const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
      const zc = z2 + dist;
      if (zc < .2) return null;
      const k = f / zc;
      return [cxp + x1 * k, cyp - y2 * k, zc];
    }
    function dot(p, a, col) {
      if (!p) return;
      ctx.globalAlpha = a;
      ctx.fillStyle = col;
      ctx.fillRect(p[0], p[1], sz, sz);
    }
    function fade(zc) { return Math.max(0, Math.min(1, 1.35 - (zc - dist) * .38)); }
    function lit(x, z) { // highlight points inside the rotating scan wedge
      let a = Math.atan2(z, x) - sweep; a = Math.atan2(Math.sin(a), Math.cos(a));
      return a > -.28 && a < 0 ? 1 + a / .28 : 0;
    }

    // floor: scroll backwards to suggest forward motion
    const fx = travel % .12;
    for (let i = 0; i < this.floor.length; i++) {
      const q = this.floor[i]; const x = q[0] - fx, z = q[2];
      const rr = x * x + z * z; if (rr > 7.5) continue;
      const p = proj(x, 0, z); if (!p) continue;
      const L = lit(x, z);
      const a = fade(p[2]) * (1 - rr / 7.5) * .55;
      dot(p, L > 0 ? Math.min(1, a + L * .6) : a, L > .15 ? accent : muted);
    }
    // crates
    for (let c = 0; c < this.crates.length; c++) {
      const cr = this.crates[c];
      let x = ((cr.x - travel) % 6 + 6) % 6 - 3;
      for (let i = 0; i < cr.pts.length; i++) {
        const q = cr.pts[i]; const px = q[0] + x, pz = q[2] + cr.z;
        const p = proj(px, q[1], pz); if (!p) continue;
        const L = lit(px, pz);
        dot(p, fade(p[2]) * (.38 + L * .6) * Math.min(1, (3 - Math.abs(x)) * 1.2), L > .15 ? accent : ink);
      }
    }
    // body + head
    const body = this.body, head = this.head, lid = this.lidar;
    for (let i = 0; i < body.length; i++) { const q = body[i]; const p = proj(q[0], q[1] + bob, q[2]); if (p) dot(p, fade(p[2]) * .9, ink); }
    for (let i = 0; i < head.length; i++) { const q = head[i]; const p = proj(q[0], q[1] + bob, q[2]); if (p) dot(p, fade(p[2]) * .95, q[0] > .42 ? accent : ink); }
    for (let i = 0; i < lid.length; i++) { const q = lid[i]; const p = proj(q[0], q[1] + bob, q[2]); if (p) dot(p, .95, accent); }

    // legs: 2-link kinematics, trot gait
    const L1 = .21, L2 = .21, w0 = 5.2;
    for (let l = 0; l < 4; l++) {
      const hp = this.hips[l], ph = t * w0 + this.phase[l];
      const s = Math.sin(ph), c = Math.cos(ph);
      const lift = c > 0 ? c * .55 : 0;
      const a = .62 + .26 * s - lift * .25;      // thigh angle from vertical (towards back)
      const b = .62 - .26 * s + lift * .9;       // calf angle (towards front)
      const hx = hp[0], hy = hp[1] + bob, hz = hp[2];
      const kx = hx - Math.sin(a) * L1, ky = hy - Math.cos(a) * L1;
      const fx2 = kx + Math.sin(b) * L2, fy = ky - Math.cos(b) * L2;
      const pts = this.legPts[l];
      for (let i = 0; i < pts.length; i++) {
        const q = pts[i]; let x, y;
        if (q[0] === 0) { x = hx + (kx - hx) * q[1]; y = hy + (ky - hy) * q[1]; }
        else if (q[0] === 1) { x = kx + (fx2 - kx) * q[1]; y = ky + (fy - ky) * q[1]; }
        else { x = fx2; y = fy + .01; }
        const rad = q[0] === 2 ? .025 * q[1] : q[3];
        const p = proj(x + Math.cos(q[2]) * rad * .6, y + Math.sin(q[2]) * rad * .6, hz + Math.sin(q[2]) * rad);
        if (p) dot(p, fade(p[2]) * .9, ink);
      }
    }
    ctx.globalAlpha = 1;
  };

  window.PointCloudRobot = Cloud;
})();
