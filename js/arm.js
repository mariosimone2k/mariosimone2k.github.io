/* Three-link planar manipulator, joint-space move q(0)=[0,0,0] -> q(5)=[pi/2, pi/4, -pi/4] (from the robust-control project).
   Links are 1 m long, angles measured from the vertical axis, clockwise positive. */
(function () {
  'use strict';
  const QF = [Math.PI / 2, Math.PI / 4, -Math.PI / 4], T = 5, HOLD = 1.6;

  function quintic(s) { s = Math.max(0, Math.min(1, s)); return s * s * s * (10 - 15 * s + 6 * s * s); }
  function fk(q) {
    const pts = [[0, 0]]; let a = 0, x = 0, y = 0;
    for (let i = 0; i < 3; i++) { a += q[i]; x += Math.sin(a); y += Math.cos(a); pts.push([x, y]); }
    return pts;
  }

  function Arm(canvas, readout) {
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.r = readout;
    this.t = 0; this.visible = false; this.running = false;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // precompute the end-effector path
    this.path = [];
    for (let i = 0; i <= 120; i++) { const s = quintic(i / 120); this.path.push(fk(QF.map(v => v * s))[3]); }
    const self = this;
    this.resize(); window.addEventListener('resize', function () { self.resize(); });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { self.visible = en[0].isIntersecting; if (self.visible) self.start(); }, { rootMargin: '60px' }).observe(canvas);
    else { this.visible = true; this.start(); }
  }

  Arm.prototype.resize = function () {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.c.width = this.c.clientWidth * dpr; this.c.height = this.c.clientHeight * dpr; this.dpr = dpr;
    if (this.reduced) { this.t = T; this.draw(); }
  };

  Arm.prototype.start = function () {
    if (this.reduced) { this.t = T; this.draw(); return; }
    if (this.running) return; this.running = true;
    const self = this; let last = performance.now();
    function loop(now) {
      if (!self.visible) { self.running = false; return; }
      self.t = (self.t + Math.min(.05, (now - last) / 1000)) % (T + HOLD); last = now;
      self.draw(); requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  };

  Arm.prototype.draw = function () {
    const ctx = this.ctx, w = this.c.width, h = this.c.height, d = this.dpr;
    const cs = getComputedStyle(document.documentElement);
    const ink = cs.getPropertyValue('--ink').trim(), muted = cs.getPropertyValue('--ink-3').trim(), line = cs.getPropertyValue('--line').trim(), accent = cs.getPropertyValue('--accent').trim();
    ctx.clearRect(0, 0, w, h);
    // world window: x in [-1.3, 3.3], y in [-1.2, 3.3]
    const sc = Math.min(w / 5.0, h / 5.4), ox = w / 2 - 1.0 * sc, oy = h / 2 + 0.85 * sc;
    const X = x => ox + x * sc, Y = y => oy - y * sc;

    // grid
    ctx.strokeStyle = line; ctx.lineWidth = 1 * d;
    for (let g = -1; g <= 3; g++) {
      ctx.beginPath(); ctx.moveTo(X(g), Y(-1.1)); ctx.lineTo(X(g), Y(3.2)); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(X(-1.2), Y(g)); ctx.lineTo(X(3.2), Y(g)); ctx.stroke();
    }
    // reference path (dashed) and travelled path (accent)
    const s = quintic(Math.min(this.t, T) / T), n = Math.round(s * 120);
    ctx.setLineDash([4 * d, 5 * d]); ctx.strokeStyle = muted; ctx.lineWidth = 1.2 * d; ctx.beginPath();
    this.path.forEach((p, i) => i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = accent; ctx.lineWidth = 2.2 * d; ctx.beginPath();
    for (let i = 0; i <= n; i++) { const p = this.path[i]; i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])); }
    ctx.stroke();

    // base
    ctx.fillStyle = ink; ctx.fillRect(X(0) - 14 * d, Y(0) + 6 * d, 28 * d, 5 * d);
    for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(X(0) + k * 6 * d, Y(0) + 11 * d); ctx.lineTo(X(0) + k * 6 * d - 5 * d, Y(0) + 17 * d); ctx.strokeStyle = ink; ctx.lineWidth = 1 * d; ctx.stroke(); }

    // links
    const q = QF.map(v => v * s), pts = fk(q);
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = ink; ctx.lineWidth = (10 - i * 2) * d; ctx.beginPath();
      ctx.moveTo(X(pts[i][0]), Y(pts[i][1])); ctx.lineTo(X(pts[i + 1][0]), Y(pts[i + 1][1])); ctx.stroke();
    }
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.arc(X(pts[i][0]), Y(pts[i][1]), (7 - i) * d, 0, Math.PI * 2);
      ctx.fillStyle = cs.getPropertyValue('--card').trim() || '#fff'; ctx.fill(); ctx.lineWidth = 2 * d; ctx.strokeStyle = ink; ctx.stroke();
    }
    const e = pts[3]; ctx.beginPath(); ctx.arc(X(e[0]), Y(e[1]), 5 * d, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill();

    if (this.r) {
      const deg = v => (v * 180 / Math.PI).toFixed(0).padStart(4, ' ');
      this.r.textContent = 't ' + Math.min(this.t, T).toFixed(1) + ' s   q ' + q.map(deg).join(' ') + '°';
    }
  };

  window.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('canvas[data-arm]').forEach(function (c) { new Arm(c, c.parentNode.querySelector('.arm__readout')); });
  });
})();
