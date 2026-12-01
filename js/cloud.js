/* Procedural point cloud: a Go2-style quadruped on a LiDAR ring floor, with humanoids and drones around it. Canvas 2D, no dependencies. */
(function () {
  'use strict';

  function rnd(seed) { let s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  // structured sampling of a box surface on a regular grid (looks like a scan, not like noise)
  function boxGrid(r, c, d, step, faces, tag) {
    const pts = [], j = step * .12;
    const want = faces || 'xXyYzZ';
    function face(ax, sign) {
      const u = (ax + 1) % 3, v = (ax + 2) % 3;
      const nu = Math.max(2, Math.round(d[u] / step)), nv = Math.max(2, Math.round(d[v] / step));
      for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) {
        const p = [0, 0, 0];
        p[ax] = c[ax] + sign * d[ax] / 2;
        p[u] = c[u] - d[u] / 2 + d[u] * i / nu + (r() - .5) * j;
        p[v] = c[v] - d[v] / 2 + d[v] * k / nv + (r() - .5) * j;
        pts.push([p[0], p[1], p[2], tag || 0]);
      }
    }
    if (want.indexOf('x') >= 0) face(0, -1); if (want.indexOf('X') >= 0) face(0, 1);
    if (want.indexOf('y') >= 0) face(1, -1); if (want.indexOf('Y') >= 0) face(1, 1);
    if (want.indexOf('z') >= 0) face(2, -1); if (want.indexOf('Z') >= 0) face(2, 1);
    return pts;
  }

  function Cloud(canvas, opts) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    this.o = Object.assign({ yaw: -0.75, pitch: 0.30, dist: 2.6, scale: 1, offsetX: 0.18, offsetY: 0.06, interactive: true, density: 1 }, opts || {});
    this.mx = 0; this.my = 0; this.tmx = 0; this.tmy = 0; this.t = 0; this.running = false; this.visible = true;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.build(); this.resize(); this.readColors();
    const self = this;
    window.addEventListener('resize', function () { self.resize(); });
    if (this.o.interactive) window.addEventListener('pointermove', function (e) { self.tmx = e.clientX / window.innerWidth - .5; self.tmy = e.clientY / window.innerHeight - .5; }, { passive: true });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { self.visible = en[0].isIntersecting; if (self.visible) self.start(); }, { rootMargin: '80px' }).observe(canvas);
    const mq = window.matchMedia('(prefers-color-scheme: dark)'), onScheme = function () { self.readColors(); if (self.reduced) self.frame(); };
    if (mq.addEventListener) mq.addEventListener('change', onScheme); else if (mq.addListener) mq.addListener(onScheme); // older Safari
  }

  Cloud.prototype.readColors = function () {
    const cs = getComputedStyle(document.documentElement);
    this.ink = cs.getPropertyValue('--ink').trim() || '#141412';
    this.accent = cs.getPropertyValue('--accent').trim() || '#ff5a1f';
    this.muted = cs.getPropertyValue('--ink-3').trim() || '#8b877f';
  };

  Cloud.prototype.build = function () {
    const r = rnd(11), D = this.o.density, s = 1 / Math.sqrt(D);
    // robot frame: x forward, y up, z left; metres, roughly Go2 proportions
    const HIP_Y = .33;
    this.hipY = HIP_Y;
    let rigid = [];
    rigid = rigid.concat(boxGrid(r, [-.02, .365, 0], [.50, .105, .22], .017 * s, 'xyYzZ'));        // trunk
    rigid = rigid.concat(boxGrid(r, [.04, .425, 0], [.26, .018, .15], .017 * s, 'Y'));             // top plate
    rigid = rigid.concat(boxGrid(r, [.275, .36, 0], [.07, .085, .19], .014 * s, 'yYzZ'));          // head block
    rigid = rigid.concat(boxGrid(r, [.31, .36, 0], [.01, .07, .15], .012 * s, 'X', 1));            // sensor face (accent)
    for (let i = 0; i < 70 / s; i++) {                                                               // chin LiDAR dome
      const a = r() * Math.PI * 2, b = r() * Math.PI / 2;
      rigid.push([.305 + Math.cos(b) * .03, .305 - Math.sin(b) * .03 * .6, Math.sin(a) * .035 * Math.cos(b) + (r() - .5) * .01, 1]);
    }
    this.hips = [[.19, HIP_Y, .155], [.19, HIP_Y, -.155], [-.21, HIP_Y, .155], [-.21, HIP_Y, -.155]];
    for (let l = 0; l < 4; l++) {                                                                    // round hip motors
      const h = this.hips[l], side = Math.sign(h[2]);
      for (let k = 0; k < 120 / s; k++) {
        const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * .048;
        rigid.push([h[0] + Math.cos(a) * rr, h[1] + .03 + Math.sin(a) * rr, h[2] + side * .012, 0]);
      }
    }
    this.rigid = rigid;
    this.phase = [0, Math.PI, Math.PI, 0];
    // per-leg parametric samples: [segment, t, u, v]
    this.legPts = [];
    for (let l = 0; l < 4; l++) {
      const a = [];
      for (let i = 0; i < 260 / s; i++) a.push([0, r(), r() * 2 - 1, r() < .5 ? -1 : 1]);       // thigh: flat plate
      for (let i = 0; i < 120 / s; i++) a.push([1, r(), r() * Math.PI * 2, 0]);                   // calf: thin rod
      for (let i = 0; i < 40 / s; i++) a.push([2, r(), r() * Math.PI * 2, r() * Math.PI]);         // foot: sphere
      this.legPts.push(a);
    }
    // LiDAR rings on the floor
    this.rings = [];
    for (let rad = .42; rad < 2.7; rad += .15) {
      const n = Math.round(Math.PI * 2 * rad / (.045 * s));
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + (r() - .5) * .01; this.rings.push([Math.cos(a) * rad, Math.sin(a) * rad, rad]); }
    }
    // crates passing by
    this.crates = [];
    const defs = [[1.0, 1.35, [.34, .34, .34]], [2.4, -1.45, [.46, .26, .40]], [3.9, 1.25, [.28, .55, .28]]];
    for (const d of defs) this.crates.push({ x: d[0], z: d[1], pts: boxGrid(r, [0, d[2][1] / 2, 0], d[2], .035 * s, 'xXYzZ') });

    // humanoids walking past (G1-like proportions, about 1.25 m tall). Local frame: x forward, y up, z left
    const hb = [];
    [].push.apply(hb, boxGrid(r, [0, .87, 0], [.13, .34, .25], .024 * s, 'xXyYzZ'));                  // torso
    [].push.apply(hb, boxGrid(r, [0, .69, 0], [.11, .09, .21], .024 * s, 'xXyzZ'));                   // pelvis
    for (let i = 0; i < 160 / s; i++) {                                                               // head
      const u = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - u * u);
      const x = q * Math.cos(a) * .075, y = 1.17 + u * .095, z = q * Math.sin(a) * .07;
      hb.push([x, y, z, x > .045 && Math.abs(y - 1.18) < .022 ? 1 : 0]);                              // visor (accent)
    }
    for (let i = 0; i < 24 / s; i++) hb.push([(r() - .5) * .05, 1.04 + r() * .04, (r() - .5) * .05, 0]); // neck
    this.humBody = hb;
    this.humFoot = boxGrid(r, [.045, -.02, 0], [.19, .04, .08], .024 * s, 'xXyYzZ');
    this.humLimb = [];
    for (let i = 0; i < 70 / s; i++) this.humLimb.push([r(), r() * Math.PI * 2]);
    // two humanoids walking with the quadruped, at its same depth so the real scale shows (about 1.27 m vs 0.4 m).
    // s = sideways offset across the view (metres), lane = offset along the view axis
    this.humans = [{ s: .64, lane: .1, ph: 0 }, { s: -.62, lane: .1, ph: 2.1 }];

    // drones: one scouting around the quadruped, one crossing higher up
    const db = boxGrid(r, [0, 0, 0], [.15, .05, .15], .02 * s, 'xXyYzZ');
    this.rotors = [[.13, .13], [.13, -.13], [-.13, .13], [-.13, -.13]];
    for (const ro of this.rotors) {
      for (let i = 0; i < 36 / s; i++) { const k = r(); db.push([ro[0] * k, .01, ro[1] * k, 0]); }          // arm
      for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2; db.push([ro[0] + Math.cos(a) * .075, .035, ro[1] + Math.sin(a) * .075, 2]); } // rotor guard
    }
    for (let i = 0; i < 10; i++) db.push([.076, -.012 + (r() - .5) * .01, (r() - .5) * .05, 1]);       // camera LED (accent)
    for (const sz of [-1, 1]) for (let i = 0; i < 30 / s; i++) db.push([(r() - .5) * .16, -.075, sz * .06, 0]); // skids
    this.droneBody = db;
  };

  Cloud.prototype.resize = function () {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.c.clientWidth, h = this.c.clientHeight;
    this.c.width = Math.max(1, w * dpr); this.c.height = Math.max(1, h * dpr);
    this.w = this.c.width; this.h = this.c.height; this.dpr = dpr;
    this.f = Math.min(this.w, this.h * 1.6) * .62 * this.o.scale;
    if (this.reduced) this.frame();
  };

  Cloud.prototype.start = function () {
    if (this.reduced) { this.frame(); return; }
    if (this.running) return;
    this.running = true;
    const self = this; let last = performance.now();
    function loop(now) {
      if (!self.visible || document.hidden) { self.running = false; return; }
      self.t += Math.min(.05, (now - last) / 1000); last = now;
      self.frame(); requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  };

  Cloud.prototype.frame = function () {
    const ctx = this.ctx, w = this.w, h = this.h, t = this.t, o = this.o;
    ctx.clearRect(0, 0, w, h);
    this.mx += (this.tmx - this.mx) * .05; this.my += (this.tmy - this.my) * .05;
    const yaw = o.yaw + Math.sin(t * .1) * .3 + this.mx * .8, pitch = o.pitch + this.my * .2;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cxp = w * (.5 + o.offsetX), cyp = h * (.5 + o.offsetY), f = this.f, dist = o.dist;
    const ink = this.ink, accent = this.accent, muted = this.muted;
    const sz = Math.max(1, 1.25 * this.dpr), sz2 = sz * 1.35;
    const W0 = 6.0, travel = t * .22; // ground speed = stance foot speed, so the feet do not slide
    const bob = Math.sin(t * W0 * 2) * .006;
    const sweep = (t * 1.2) % (Math.PI * 2);

    function proj(x, y, z) {
      y -= .24;
      const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
      const y2 = y * cp - z1 * sp, zc = y * sp + z1 * cp + dist;
      if (zc < .6) return null;
      const k = f / zc; return [cxp + x1 * k, cyp - y2 * k, zc];
    }
    function fade(zc) { return Math.max(.15, Math.min(1, 1.25 - (zc - dist) * .45)); }
    function put(p, a, col, s) { if (!p) return; ctx.globalAlpha = a; ctx.fillStyle = col; ctx.fillRect(p[0], p[1], s || sz, s || sz); }

    // floor rings, the sweep lights up a wedge
    const rings = this.rings;
    for (let i = 0; i < rings.length; i++) {
      const q = rings[i], p = proj(q[0], 0, q[1]); if (!p) continue;
      let a = Math.atan2(q[1], q[0]) - sweep; a = Math.atan2(Math.sin(a), Math.cos(a));
      const lit = a > -.35 && a < 0 ? 1 + a / .35 : 0;
      const base = (1 - q[2] / 2.8) * .75;
      put(p, Math.min(1, base + lit * .55), lit > .2 ? accent : muted);
    }
    // crates
    for (let c = 0; c < this.crates.length; c++) {
      const cr = this.crates[c], x = ((cr.x - travel) % 5.4 + 5.4) % 5.4 - 2.7, edge = Math.min(1, (2.7 - Math.abs(x)) * 1.5);
      for (let i = 0; i < cr.pts.length; i++) { const q = cr.pts[i], p = proj(q[0] + x, q[1], q[2] + cr.z); if (!p) continue; const near = Math.max(0, Math.min(1, (p[2] - dist + 1.1) / .7)); if (near > 0) put(p, fade(p[2]) * .35 * edge * near, ink); }
    }
    // shared fade for things that pass by: vanish near the screen edges and right in front of the camera
    function nearFade(p) { return Math.max(0, Math.min(1, (p[2] - dist + 1.1) / .7)); }
    function wrapX(x) { return ((x + 2.7) % 5.4 + 5.4) % 5.4 - 2.7; }

    // humanoids: two-link legs with ground contact, arms swinging against the legs
    const limb = this.humLimb;
    for (let n = 0; n < this.humans.length; n++) {
      const hu = this.humans[n], al = .85;
      const bx = hu.s * Math.cos(o.yaw) + hu.lane * Math.sin(o.yaw), bz = -hu.s * Math.sin(o.yaw) + hu.lane * Math.cos(o.yaw);
      const ph = t * .22 / .134 + hu.ph;   // same ground speed as the quadruped
      const legs = [], arms = [];
      for (const sd of [1, -1]) {
        const p = ph + (sd > 0 ? 0 : Math.PI), sn = Math.sin(p), cs = Math.cos(p);
        const a = .34 * sn, k = .1 + .8 * Math.max(0, cs);              // knee bends while the leg swings forward
        const hip = [0, .66, sd * .09];
        const knee = [hip[0] + Math.sin(a) * .31, hip[1] - Math.cos(a) * .31, hip[2]];
        const ank = [knee[0] + Math.sin(a - k) * .31, knee[1] - Math.cos(a - k) * .31, hip[2]];
        legs.push([hip, knee, ank]);
        const b = -.28 * sn, sh = [0, 1.0, sd * .165];
        const el = [sh[0] + Math.sin(b) * .25, sh[1] - Math.cos(b) * .25, sh[2] * 1.05];
        const wr = [el[0] + Math.sin(b + .45) * .22, el[1] - Math.cos(b + .45) * .22, el[2]];
        arms.push([sh, el, wr]);
      }
      const dy = .04 - Math.min(legs[0][2][1], legs[1][2][1]);           // keep the stance foot on the floor
      const draw = function (x, y, z, acc) {
        const p = proj(bx + x, y + dy, bz + z); if (!p) return;
        const nf = nearFade(p); if (nf > 0) put(p, fade(p[2]) * al * nf * (acc ? 1.4 : 1), acc ? accent : ink, acc ? sz2 : sz);
      };
      const rod = function (p0, p1, rad) {
        const ex = p1[0] - p0[0], ey = p1[1] - p0[1], ln = Math.hypot(ex, ey) || 1, nx = -ey / ln, ny = ex / ln;
        for (let i = 0; i < limb.length; i++) {
          const q = limb[i], c = Math.cos(q[1]) * rad, s2 = Math.sin(q[1]) * rad;
          draw(p0[0] + ex * q[0] + nx * c, p0[1] + ey * q[0] + ny * c, p0[2] + (p1[2] - p0[2]) * q[0] + s2, 0);
        }
      };
      const hb = this.humBody;
      for (let i = 0; i < hb.length; i++) draw(hb[i][0], hb[i][1], hb[i][2], hb[i][3]);
      for (let l = 0; l < 2; l++) {
        rod(legs[l][0], legs[l][1], .045); rod(legs[l][1], legs[l][2], .035);
        rod(arms[l][0], arms[l][1], .032); rod(arms[l][1], arms[l][2], .026);
        const an = legs[l][2], ft = this.humFoot;
        for (let i = 0; i < ft.length; i++) draw(an[0] + ft[i][0], an[1] + ft[i][1], an[2] + ft[i][2], 0);
      }
    }

    // drones: body, arms and rotor guards, plus blades spinning inside the guards
    const db = this.droneBody, rotors = this.rotors;
    const drones = [
      [.1 + Math.cos(t * .32) * .7, .85 + Math.sin(t * 1.7) * .03, .4 + Math.sin(t * .32) * .45, .85],
      [wrapX(2.2 - travel - t * .3), 1.3 + Math.sin(t * 1.3 + 1) * .03, 2.0, .7]
    ];
    for (let n = 0; n < drones.length; n++) {
      const d = drones[n], edge = n ? Math.min(1, (2.7 - Math.abs(d[0])) * 1.5) : 1, al = d[3] * edge;
      if (al <= 0) continue;
      const dp = function (x, y, z, kind) {
        const p = proj(d[0] + x, d[1] + y, d[2] + z); if (!p) return;
        const nf = nearFade(p); if (nf <= 0) return;
        put(p, fade(p[2]) * al * nf * (kind === 2 ? .45 : 1), kind === 1 ? accent : ink, kind === 1 ? sz2 : sz);
      };
      for (let i = 0; i < db.length; i++) dp(db[i][0], db[i][1], db[i][2], db[i][3]);
      for (let k = 0; k < 4; k++) {
        const ro = rotors[k], th = t * 26 * (k === 0 || k === 3 ? 1 : -1) + k;
        for (let i = -7; i <= 7; i++) { const u = i / 7 * .068; dp(ro[0] + Math.cos(th) * u, .04, ro[1] + Math.sin(th) * u, 0); }
      }
    }

    // rigid body
    const rg = this.rigid;
    for (let i = 0; i < rg.length; i++) { const q = rg[i], p = proj(q[0], q[1] + bob, q[2]); if (p) put(p, fade(p[2]) * (q[3] ? 1 : .7), q[3] ? accent : ink, q[3] ? sz2 : sz); }

    // legs: two-link kinematics, trot gait, knees pointing backwards like a Go2
    const L1 = .2, L2 = .2;
    for (let l = 0; l < 4; l++) {
      const hp = this.hips[l], side = Math.sign(hp[2]);
      const ph = t * W0 + this.phase[l], s = Math.sin(ph), c = Math.cos(ph), lift = c > 0 ? c : 0;
      // stance (lift = 0): the foot pushes backwards under the body; swing: it lifts and comes forward
      const a = .72 - .2 * s - lift * .12;     // thigh angle from vertical (towards the back)
      const b = .78 + .2 * s + lift * .75;     // calf angle (towards the front)
      const hx = hp[0], hy = hp[1] + bob + .03, hz = hp[2] + side * .03;
      const kx = hx - Math.sin(a) * L1, ky = hy - Math.cos(a) * L1;
      const fx = kx + Math.sin(b) * L2, fy = ky - Math.cos(b) * L2;
      const tx = -Math.sin(a), ty = -Math.cos(a), nx = -ty, ny = tx;       // thigh direction and in-plane normal
      const pts = this.legPts[l];
      for (let i = 0; i < pts.length; i++) {
        const q = pts[i]; let x, y, z;
        if (q[0] === 0) {
          const hw = .032 - .012 * q[1];
          x = hx + tx * L1 * q[1] + nx * hw * q[2]; y = hy + ty * L1 * q[1] + ny * hw * q[2]; z = hz + side * .014 * q[3];
        } else if (q[0] === 1) {
          const rr = .011 + (1 - q[1]) * .006;
          x = kx + (fx - kx) * q[1] + Math.cos(q[2]) * rr; y = ky + (fy - ky) * q[1] + Math.sin(q[2]) * rr * .3; z = hz + Math.sin(q[2]) * rr;
        } else {
          const rr = .016; x = fx + Math.cos(q[2]) * Math.sin(q[3]) * rr; y = fy + .014 + Math.cos(q[3]) * rr; z = hz + Math.sin(q[2]) * Math.sin(q[3]) * rr;
        }
        const p = proj(x, y, z); if (p) put(p, fade(p[2]) * .9, ink);
      }
    }
    ctx.globalAlpha = 1;
  };

  window.PointCloudRobot = Cloud;
})();
