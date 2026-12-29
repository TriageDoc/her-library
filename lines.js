/* The line drawings. The engine below is Hairline by Lucas Marques, unchanged:
MIT License

Copyright (c) 2026 Lucas Marques

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
/* hairline kernel sha256:346b48bdef2cdfafd5343eba01494255cf75f9c078e6fcd1aafc62bab62980a1 */
/*
 * HL: everything a figure may call. Read this index; the code under it is the
 * package's src/core, unchanged, and a figure should not need to read it.
 *
 * Every figure is drawn in a 400 × 320 viewBox. World space is x/y on the
 * ground and z up. Plates are filled with the ground colour and painted back
 * to front, so a nearer one covers a farther one: append in that order. At
 * the default camera, Cam(45, 0.5, S), +x runs down to the right and +y down
 * to the left, so the corner with the largest x and y is nearest the viewer:
 * append by ascending x + y, from the far corner (smallest x and y) to it.
 *
 * Camera
 *   Cam(azDeg, k, S)                       a camera: azimuth in degrees, k = sin(elevation) (0.5 is the 2:1 view), S = scale
 *   fit(C, points, cx, cy)                 centres the box of [x, y, z] points on (cx, cy); call it once, before proj
 *                                          it only centres, it never scales: choose S by trying values, with the most extreme pose in points.
 *                                          The six figures use S 1.42 to 2.12; the boxes they fit come out 230 to 310 wide and 180 to 245 tall
 *   proj(C)                                returns P(x, y, z), which gives [sx, sy]
 *   unproj(C, sx, sy, z)                   the world [x, y] under a screen point, on the plane at height z
 *   facing(C)                              returns front(sample): whether a ring sample faces the camera
 * Rounded solids
 *   rrect(u0, v0, u1, v1, r, n)            a rounded rectangle, as a ring of samples {u, v, nu, nv}
 *   circ(R, n)                             a circle, as a ring
 *   rings(x0, y0, x1, y1, r, b)            [ring, inner]: a rounded footprint and its crease ring, inset by b
 *                                          r, the corner radius, is cut to half the shorter side. b, the crease's inset in world units
 *                                          (0.6 to 2.2 in the figures), must stay under half the shorter side or the crease turns inside out
 *   prism(P, front, ring, inner, z0, z1)   {sil, crease}: a solid standing from z0 to z1, as two path strings
 *   ringAt(P, ring, z)                     the ring's points, projected at height z
 *   run(ring, keep)                        the one cyclic run of samples that pass keep
 *   hull(points)                           the convex hull of screen points
 *   extremes(P, ring)                      [left, right, nearest] samples: where dashed drops fall from
 *   fillet(points, radii, n)               rounds every vertex of a closed polygon; returns the new points
 *                                          radii is an array, one radius per vertex, each cut to half its shorter edge; a single number gives NaN.
 *                                          n is the steps round each corner, default 4: each vertex becomes n + 1 points
 *   ghost(P, front, ring, z0, depth)       a reflection's path {d, y0, y1}; reflect() draws it for you
 * Paths and numbers
 *   poly(points)                           a closed path string
 *   open(points)                           an open polyline string
 *   seg(a, b)                              one segment between two screen points [sx, sy], as its own subpath; project world points with P first
 *   clamp(v, a, b)
 *   lerp(a, b, t)
 *   rad(deg)
 *   r2(n)                                  two decimals
 * The continuous clock: one spring per moving number
 *   spring(x, opts)                        at rest on x; write .t to retarget; opts {k, c, m, eps}, default k 100, c 18, m 1
 *   stepS(sp, dt)                          advances by dt seconds; returns whether it is still moving
 * The discrete clock: a 700ms tween on (.32, .72, 0, 1)
 *   tween(v, dur)                          at rest on v; dur defaults to 700 (ms)
 *   tset(tw, to, now, delay)               retargets from where it is, after delay ms: the stagger
 *                                          the same target again does nothing, so calling it on every pointer move is safe
 *   tval(tw, now)                          its value at now
 *   tdone(tw, now)                         whether it has landed
 *   bezier(x1, y1, x2, y2)                 a CSS cubic-bezier, as a function of progress
 *   EASE_LIFT                              the lift curve itself
 *   reducedMotion()                        true when the reader asked for less motion; springs and tweens already land at once
 *   setReducedMotion(on)                   the loop's business, not a figure's
 * Drawing
 *   mk(tag, attrs, parent)                 one svg element: the only way a figure makes a node
 *   solid(parent)                          {g, sil, cr}: a group holding a silhouette path and a crease path
 *   put(solid, paths)                      writes prism()'s {sil, crease} into solid()'s {sil, cr}: sil into sil, crease into cr
 *   flatDot(parent, C, r, cls)             a dot lying on the ground plane; cls is "dot", "dot m" or "dot off"
 *   place(el, point)                       moves a dot or a circle to [sx, sy]
 *   reflect(svg, parent, P, front, ring, z0, depth)   a fading mirror under a solid
 *   fade(svg, y0, y1, a0)                  a vertical fade, as a mask; returns the value for a mask attribute
 * Life
 *   register(stage, tick)                  joins the one frame loop; tick(dt in seconds, now in ms) returns true to ask for another frame; gives {wake, unregister}
 *   pointer(stage, handlers)               {move(point), down(point), leave()}, points in viewBox units; returns its disposer
 *   disposer()                             {add, on, dispose}: collects tear-down, so destroy is bag.dispose
 * The bench's business, not a figure's
 *   css(lightDark)
 *   inject(root)
 *   tour(stage, stops, onStop)             an unseen pointer that walks the stops, [x, y] in viewBox units or null to leave, and gives way to a real one; onStop(i) on each arrival; returns {stop}
 *   LAP                                    the default stops: a diamond around the centre, then a leave
 *
 * Classes, on path, polygon, ellipse and line. They are the whole palette; a
 * figure sets no colour, width or fill of its own.
 *     (none)   filled with the ground colour, medium stroke
 *     sil      the silhouette's stroke        hi    the bright stroke: the only highlight
 *     lo       the dim stroke                 nf    no fill        fo   fill only, no stroke
 *     dash     a dashed guide
 *     dot      a bright dot                   dot m   a medium dot     dot off   a dim dot
 */
var HL = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // packages/hairline/src/core/kernel.ts
  var kernel_exports = {};
  __export(kernel_exports, {
    Cam: () => Cam,
    EASE_LIFT: () => EASE_LIFT,
    LAP: () => LAP,
    bezier: () => bezier,
    circ: () => circ,
    clamp: () => clamp,
    css: () => css,
    disposer: () => disposer,
    extremes: () => extremes,
    facing: () => facing,
    fade: () => fade,
    fillet: () => fillet,
    fit: () => fit,
    flatDot: () => flatDot,
    ghost: () => ghost,
    hull: () => hull,
    inject: () => inject,
    lerp: () => lerp,
    mk: () => mk,
    open: () => open,
    place: () => place,
    pointer: () => pointer,
    poly: () => poly,
    prism: () => prism,
    proj: () => proj,
    put: () => put,
    r2: () => r2,
    rad: () => rad,
    reducedMotion: () => reducedMotion,
    reflect: () => reflect,
    register: () => register,
    ringAt: () => ringAt,
    rings: () => rings,
    rrect: () => rrect,
    run: () => run,
    seg: () => seg,
    setReducedMotion: () => setReducedMotion,
    solid: () => solid,
    spring: () => spring,
    stepS: () => stepS,
    tdone: () => tdone,
    tour: () => tour,
    tset: () => tset,
    tval: () => tval,
    tween: () => tween,
    unproj: () => unproj
  });

  // packages/hairline/src/core/iso.ts
  var clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  var lerp = (a, b, t) => a + (b - a) * t;
  var rad = (d) => d * Math.PI / 180;
  var r2 = (n) => Math.round(n * 100) / 100;
  var poly = (pts) => "M" + pts.map((p) => r2(p[0]) + " " + r2(p[1])).join("L") + "Z";
  var seg = (a, b) => `M${r2(a[0])} ${r2(a[1])}L${r2(b[0])} ${r2(b[1])}`;
  var open = (pts) => pts.length < 2 ? "" : "M" + pts.map((p) => r2(p[0]) + " " + r2(p[1])).join("L");
  var Cam = (azDeg, k, S) => ({ az: rad(azDeg), k, S, ox: 0, oy: 0 });
  function proj(C) {
    const c = Math.cos(C.az), s = Math.sin(C.az), zf = Math.sqrt(1 - C.k * C.k);
    return (x, y, z) => {
      const X = x * c - y * s, Y = x * s + y * c;
      return [C.ox + C.S * X, C.oy + C.S * (Y * C.k - z * zf)];
    };
  }
  function unproj(C, sx, sy, z) {
    const c = Math.cos(C.az), s = Math.sin(C.az), zf = Math.sqrt(1 - C.k * C.k);
    const X = (sx - C.ox) / C.S, Y = ((sy - C.oy) / C.S + z * zf) / C.k;
    return [X * c + Y * s, -X * s + Y * c];
  }
  function fit(C, pts, cx, cy) {
    C.ox = 0;
    C.oy = 0;
    const P = proj(C);
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (const p of pts) {
      const q = P(p[0], p[1], p[2]);
      a = Math.min(a, q[0]);
      b = Math.max(b, q[0]);
      c = Math.min(c, q[1]);
      d = Math.max(d, q[1]);
    }
    C.ox = cx - (a + b) / 2;
    C.oy = cy - (c + d) / 2;
  }
  function rrect(u0, v0, u1, v1, r, n = 4) {
    r = Math.max(0, Math.min(r, (u1 - u0) / 2, (v1 - v0) / 2));
    const out = [];
    for (const [cu, cv, a0] of [[u1 - r, v1 - r, 0], [u0 + r, v1 - r, 90], [u0 + r, v0 + r, 180], [u1 - r, v0 + r, 270]])
      for (let k = 0; k <= n; k++) {
        const a = rad(a0 + 90 * k / n), ca = Math.cos(a), sa = Math.sin(a);
        out.push({ u: cu + r * ca, v: cv + r * sa, nu: ca, nv: sa });
      }
    return out;
  }
  function circ(R, n = 96) {
    const out = [];
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      out.push({ u: R * ca, v: R * sa, nu: ca, nv: sa });
    }
    return out;
  }
  function hull(input) {
    const pts = input.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const x = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) {
      while (lo.length > 1 && x(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (up.length > 1 && x(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    lo.pop();
    up.pop();
    return lo.concat(up);
  }
  var ringAt = (P, ring, z) => ring.map((q) => P(q.u, q.v, z));
  var facing = (C) => {
    const s = Math.sin(C.az), c = Math.cos(C.az);
    return (q) => q.nu * s + q.nv * c >= -1e-6;
  };
  function run(ring, keep) {
    const n = ring.length;
    let s = -1;
    for (let i = 0; i < n; i++) if (keep(ring[i]) && !keep(ring[(i + n - 1) % n])) {
      s = i;
      break;
    }
    if (s < 0) return keep(ring[0]) ? ring.slice() : [];
    const out = [];
    for (let k = 0; k < n && keep(ring[(s + k) % n]); k++) out.push(ring[(s + k) % n]);
    return out;
  }
  function prism(P, front, ring, inner, z0, z1) {
    return {
      sil: poly(hull(ringAt(P, ring, z1).concat(ringAt(P, ring, z0)))),
      crease: inner ? open(ringAt(P, run(inner, front), z1)) : ""
    };
  }
  var rings = (x0, y0, x1, y1, r, b) => [
    rrect(x0, y0, x1, y1, r),
    rrect(x0 + b, y0 + b, x1 - b, y1 - b, Math.max(0.3, r - b))
  ];
  function extremes(P, ring) {
    const pr = ring.map((q) => P(q.u, q.v, 0));
    let a = 0, b = 0, c = 0;
    pr.forEach((p, k) => {
      if (p[0] < pr[a][0]) a = k;
      if (p[0] > pr[b][0]) b = k;
      if (p[1] > pr[c][1]) c = k;
    });
    return [ring[a], ring[b], ring[c]];
  }
  function fillet(pts, rs, n = 4) {
    const m = pts.length, out = [];
    for (let i = 0; i < m; i++) {
      const a = pts[(i + m - 1) % m], p = pts[i], b = pts[(i + 1) % m];
      const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
      const t = Math.min(rs[i], la / 2, lb / 2);
      const p1 = [p[0] + (a[0] - p[0]) / la * t, p[1] + (a[1] - p[1]) / la * t];
      const p2 = [p[0] + (b[0] - p[0]) / lb * t, p[1] + (b[1] - p[1]) / lb * t];
      for (let k = 0; k <= n; k++) {
        const s = k / n, w = 1 - s;
        out.push([w * w * p1[0] + 2 * w * s * p[0] + s * s * p2[0], w * w * p1[1] + 2 * w * s * p[1] + s * s * p2[1]]);
      }
    }
    return out;
  }
  function ghost(P, front, ring, z0, depth) {
    const f = run(ring, front), lowP = ringAt(P, f, z0 - depth);
    return {
      d: open(lowP) + [f[0], f[f.length - 1]].map((q) => seg(P(q.u, q.v, z0), P(q.u, q.v, z0 - depth))).join(""),
      y0: Math.min(...ringAt(P, f, z0).map((p) => p[1])),
      y1: Math.max(...lowP.map((p) => p[1])) + 2
    };
  }

  // packages/hairline/src/core/motion.ts
  var reduced = false;
  var setReducedMotion = (on) => {
    reduced = on;
  };
  var reducedMotion = () => reduced;
  function spring(x, o = {}) {
    return { x, v: 0, t: x, k: o.k ?? 100, c: o.c ?? 18, m: o.m ?? 1, eps: o.eps ?? 0.01 };
  }
  function stepS(sp, dt) {
    if (reduced) {
      sp.x = sp.t;
      sp.v = 0;
      return false;
    }
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = (-sp.k * (sp.x - sp.t) - sp.c * sp.v) / sp.m;
      sp.v += a * h;
      sp.x += sp.v * h;
    }
    if (Math.abs(sp.x - sp.t) < sp.eps && Math.abs(sp.v) < sp.eps * 10) {
      sp.x = sp.t;
      sp.v = 0;
      return false;
    }
    return true;
  }
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const X = (u) => ((ax * u + bx) * u + cx) * u;
    const Y = (u) => ((ay * u + by) * u + cy) * u;
    const dX = (u) => (3 * ax * u + 2 * bx) * u + cx;
    return (t) => {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      let u = t;
      for (let i = 0; i < 8; i++) {
        const e = X(u) - t;
        if (Math.abs(e) < 1e-5) break;
        const d = dX(u);
        if (Math.abs(d) < 1e-6) break;
        u -= e / d;
      }
      if (!(u >= 0 && u <= 1) || Math.abs(X(u) - t) > 1e-4) {
        let lo = 0, hi = 1;
        u = t;
        for (let i = 0; i < 24; i++) {
          if (X(u) < t) lo = u;
          else hi = u;
          u = (lo + hi) / 2;
        }
      }
      return Y(u);
    };
  }
  var EASE_LIFT = bezier(0.32, 0.72, 0, 1);
  var tween = (v, dur = 700) => ({ from: v, to: v, t0: -1e9, dur });
  var tval = (tw, now) => {
    const p = clamp((now - tw.t0) / tw.dur, 0, 1);
    return tw.from + (tw.to - tw.from) * (reduced ? 1 : EASE_LIFT(p));
  };
  var tset = (tw, to, now, delay) => {
    if (tw.to === to) return;
    tw.from = tval(tw, now);
    tw.to = to;
    tw.t0 = now + delay;
  };
  var tdone = (tw, now) => reduced || now >= tw.t0 + tw.dur;

  // packages/hairline/src/core/stage.ts
  var NS = "http://www.w3.org/2000/svg";
  function mk(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) e.setAttribute(k, String(attrs[k]));
    if (parent) parent.appendChild(e);
    return e;
  }
  function solid(parent) {
    const g = mk("g", {}, parent);
    return { g, sil: mk("path", { class: "sil" }, g), cr: mk("path", { class: "nf lo" }, g) };
  }
  var put = (el, s) => {
    el.sil.setAttribute("d", s.sil);
    el.cr.setAttribute("d", s.crease);
  };
  var flatDot = (parent, C, r, cls) => mk("ellipse", { rx: r2(r * C.S), ry: r2(r * C.S * C.k), class: cls }, parent);
  var place = (el, q) => {
    el.setAttribute("cx", String(r2(q[0])));
    el.setAttribute("cy", String(r2(q[1])));
  };
  var fid = 0;
  function fade(svg, y0, y1, a0 = 0.7) {
    const id = "hl-fd" + ++fid, defs = mk("defs", {}, svg);
    const lg = mk("linearGradient", { id: id + "g", gradientUnits: "userSpaceOnUse", x1: 0, y1: r2(y0), x2: 0, y2: r2(y1) }, defs);
    mk("stop", { offset: 0, "stop-color": "#fff", "stop-opacity": a0 }, lg);
    mk("stop", { offset: 1, "stop-color": "#fff", "stop-opacity": 0 }, lg);
    const m = mk("mask", { id, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: 400, height: 320 }, defs);
    mk("rect", { x: 0, y: 0, width: 400, height: 320, fill: `url(#${id}g)` }, m);
    return `url(#${id})`;
  }
  function reflect(svg, parent, P, front, ring, z0, depth) {
    const r = ghost(P, front, ring, z0, depth);
    const gh = mk("g", { class: "ghost", mask: fade(svg, r.y0, r.y1) }, parent);
    mk("path", { d: r.d }, gh);
  }
  var boards = [];
  var byStage = /* @__PURE__ */ new Map();
  var raf = 0;
  var last = 0;
  var io = null;
  var rm = null;
  function frame() {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1e3));
    last = now;
    let any = false;
    for (const b of boards.slice()) if (b.vis && b.awake) {
      try {
        b.awake = !!b.tick(dt, now);
      } catch (err) {
        b.awake = false;
        setTimeout(() => {
          throw err;
        });
      }
      any = any || b.awake;
    }
    raf = any ? requestAnimationFrame(frame) : 0;
  }
  function wake(b) {
    b.awake = true;
    if (!raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  var onMotion = () => {
    setReducedMotion(!!rm?.matches);
    boards.forEach(wake);
  };
  function start() {
    if (io) return;
    io = new IntersectionObserver((es) => {
      for (const e of es) {
        const set = byStage.get(e.target);
        if (!set) continue;
        for (const b of set) {
          b.vis = e.isIntersecting;
          if (b.vis) wake(b);
        }
      }
    }, { rootMargin: "80px" });
    rm = matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(rm.matches);
    rm.addEventListener("change", onMotion);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    io?.disconnect();
    io = null;
    rm?.removeEventListener("change", onMotion);
    rm = null;
  }
  function register(stage, tick) {
    start();
    const b = { stage, tick, vis: false, awake: true };
    boards.push(b);
    const peers = byStage.get(stage);
    if (peers) {
      for (const p of peers) b.vis = p.vis;
      peers.add(b);
      if (b.vis) wake(b);
    } else {
      byStage.set(stage, /* @__PURE__ */ new Set([b]));
      io.observe(stage);
    }
    tick(0, performance.now());
    let gone = false;
    return {
      wake: () => {
        if (!gone) wake(b);
      },
      unregister: () => {
        if (gone) return;
        gone = true;
        boards = boards.filter((x) => x !== b);
        const set = byStage.get(stage);
        if (set) {
          set.delete(b);
          if (!set.size) {
            byStage.delete(stage);
            io?.unobserve(stage);
          }
        }
        if (!boards.length) stop();
      }
    };
  }
  var handlers = /* @__PURE__ */ new WeakMap();
  var touring = /* @__PURE__ */ new WeakMap();
  function pointer(stage, on) {
    handlers.set(stage, on);
    let tm = 0;
    const pt = (e) => {
      const r = stage.getBoundingClientRect();
      return [(e.clientX - r.left) / r.width * 400, (e.clientY - r.top) / r.height * 320];
    };
    const move = (e) => {
      clearTimeout(tm);
      touring.get(stage)?.hold();
      on.move(pt(e), e);
    };
    const down = (e) => {
      clearTimeout(tm);
      touring.get(stage)?.hold();
      if (e.pointerType !== "mouse") stage.releasePointerCapture?.(e.pointerId);
      if (on.down) on.down(pt(e), e);
      else on.move(pt(e), e);
    };
    const leave = (e) => {
      clearTimeout(tm);
      tm = window.setTimeout(() => {
        on.leave(e);
        touring.get(stage)?.release();
      }, e.pointerType === "mouse" ? 0 : 1400);
    };
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerdown", down);
    stage.addEventListener("pointerleave", leave);
    return () => {
      clearTimeout(tm);
      if (handlers.get(stage) === on) handlers.delete(stage);
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerdown", down);
      stage.removeEventListener("pointerleave", leave);
    };
  }
  var LAP = [[128, 150], [200, 118], [272, 150], [200, 206], null];
  var TRAVEL = 900;
  var DWELL = 1200;
  var REST = 1800;
  var RESUME = 1200;
  var STAGGER = 450;
  var GHOST = { pointerType: "ghost" };
  var started = 0;
  function entry([x, y]) {
    const dx = x - 200, dy = y - 160;
    if (!dx && !dy) return [200, 320];
    const k = Math.min(dx ? (dx > 0 ? 200 : -200) / dx : Infinity, dy ? (dy > 0 ? 160 : -160) / dy : Infinity);
    return [200 + dx * k, 160 + dy * k];
  }
  function tour(stage, stops, onStop) {
    let i = 0;
    let wait = RESUME + STAGGER * (started++ % 4);
    let t = -1;
    let at = null;
    let origin = [200, 320];
    let hand = false, keys = stage.contains(stage.ownerDocument.activeElement);
    let gone = false;
    const leave = () => {
      at = null;
      t = -1;
      handlers.get(stage)?.leave(GHOST);
    };
    const tick = (dt) => {
      if (hand || keys || !stops.length) return false;
      if (reducedMotion()) {
        if (at) leave();
        return false;
      }
      if (wait > 0) {
        wait -= dt * 1e3;
        return true;
      }
      const stop2 = stops[i];
      if (stop2 === null) {
        if (at) leave();
        onStop?.(i);
        i = (i + 1) % stops.length;
        wait = REST;
        return true;
      }
      const h = handlers.get(stage);
      if (!h) return true;
      if (t < 0) {
        origin = at ?? entry(stop2);
        t = 0;
      }
      t = Math.min(TRAVEL, t + dt * 1e3);
      const k = EASE_LIFT(t / TRAVEL);
      at = [origin[0] + (stop2[0] - origin[0]) * k, origin[1] + (stop2[1] - origin[1]) * k];
      h.move(at, GHOST);
      if (t < TRAVEL) return true;
      onStop?.(i);
      i = (i + 1) % stops.length;
      t = -1;
      wait = DWELL;
      return true;
    };
    const take = () => {
      at = null;
      t = -1;
    };
    const give = () => {
      if (hand || keys) return;
      i = 0;
      t = -1;
      wait = RESUME;
      board.wake();
    };
    const me = {
      hold: () => {
        hand = true;
        take();
      },
      release: () => {
        if (!hand) return;
        hand = false;
        give();
      }
    };
    const focusIn = () => {
      keys = true;
      take();
    };
    const focusOut = (e) => {
      if (keys && !stage.contains(e.relatedTarget)) {
        keys = false;
        give();
      }
    };
    stage.addEventListener("focusin", focusIn);
    stage.addEventListener("focusout", focusOut);
    touring.set(stage, me);
    const board = register(stage, tick);
    return {
      stop: () => {
        if (gone) return;
        gone = true;
        board.unregister();
        stage.removeEventListener("focusin", focusIn);
        stage.removeEventListener("focusout", focusOut);
        if (touring.get(stage) === me) touring.delete(stage);
        if (at) leave();
      }
    };
  }
  function disposer() {
    let fns = [];
    return {
      add: (fn) => {
        fns.push(fn);
      },
      on: (target, type, fn, opts) => {
        const h = fn;
        target.addEventListener(type, h, opts);
        fns.push(() => target.removeEventListener(type, h, opts));
      },
      dispose: () => {
        const run2 = fns;
        fns = [];
        for (let i = run2.length - 1; i >= 0; i--) run2[i]();
      }
    };
  }

  // packages/hairline/src/core/styles.ts
  var LIGHT = { plate: "#ffffff", hi: "#232327", edge: "#a4a4ac", mid: "#c3c3c9", lo: "#e0e0e4" };
  var DARK = { plate: "#08090a", hi: "#d0d6e0", edge: "#5b5d64", mid: "#3e3e44", lo: "#29292d" };
  var KEYS = ["plate", "hi", "edge", "mid", "lo"];
  var vars = (p) => KEYS.map((k) => `--hl-${k}:var(--hairline-${k},${p[k]});`).join("");
  var EASE = "cubic-bezier(0.5,0,0.1,1)";
  var SVG = ":where([data-hairline]>svg)";
  function css(lightDark) {
    const both = Object.fromEntries(KEYS.map((k) => [k, `light-dark(${LIGHT[k]},${DARK[k]})`]));
    return [
      // the box, and the palette: light unless something below says otherwise
      `:where([data-hairline]){display:block;position:relative;aspect-ratio:5/4;touch-action:pan-y;user-select:none;-webkit-user-select:none;--hl-sw:var(--hairline-stroke,0.9);${vars(LIGHT)}}`,
      // the page's color-scheme
      lightDark ? `:where([data-hairline]){${vars(both)}}` : "",
      // an ancestor that says dark
      `:where(.dark,[data-theme="dark"]) :where([data-hairline]){${vars(DARK)}}`,
      // the figure's own theme option
      `:where([data-hairline][data-hairline-theme="light"]){${vars(LIGHT)}}`,
      `:where([data-hairline][data-hairline-theme="dark"]){${vars(DARK)}}`,
      `:where([data-hairline]:focus-visible){outline:1.5px solid var(--hl-hi);outline-offset:2px}`,
      `${SVG}{position:absolute;inset:0;width:100%;height:100%;display:block}`,
      // Riffle's live region: read, not seen
      `:where([data-hairline]>[data-hairline-live]){position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}`,
      // the drawing: plates are filled with the plate colour and painted back to front
      `${SVG} :where(path,polygon,ellipse,line){fill:var(--hl-plate);stroke:var(--hl-mid);stroke-width:var(--hl-sw);vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-linecap:round;transition:stroke 260ms ${EASE}}`,
      `${SVG} :where(.nf){fill:none}`,
      `${SVG} :where(.fo){stroke:none}`,
      `${SVG} :where(.sil){stroke:var(--hl-edge)}`,
      `${SVG} :where(.hi){stroke:var(--hl-hi)}`,
      `${SVG} :where(.lo){stroke:var(--hl-lo)}`,
      `${SVG} :where(.dash){stroke-dasharray:1 3}`,
      `${SVG} :where(.dot){stroke:none;fill:var(--hl-hi);transition:fill 260ms ${EASE}}`,
      `${SVG} :where(.dot.m){fill:var(--hl-edge)}`,
      `${SVG} :where(.dot.off){fill:var(--hl-lo)}`,
      `${SVG} :where(.ghost path){fill:none;stroke:var(--hl-mid)}`
    ].join("");
  }
  var done = /* @__PURE__ */ new WeakSet();
  function inject(root) {
    if (done.has(root)) return;
    done.add(root);
    const doc = root.nodeType === 9 ? root : root.ownerDocument;
    const win = doc.defaultView;
    const text = css(!!win?.CSS?.supports?.("color", "light-dark(#000,#fff)"));
    if (win && "adoptedStyleSheets" in root) {
      try {
        const sheet = new win.CSSStyleSheet();
        sheet.replaceSync(text);
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        return;
      } catch {
      }
    }
    const style = doc.createElement("style");
    style.setAttribute("data-hairline-style", "");
    style.textContent = text;
    (root.nodeType === 9 ? doc.head ?? doc.documentElement : root).appendChild(style);
  }
  return __toCommonJS(kernel_exports);
})();
/* /hairline kernel */

/* ---------- her drawings: a finished series, a suitcase, a year in stacks, an envelope, a wall of quotes ---------- */
const LINES = (() => {
  const { Cam, clamp, facing, fillet, fit, hull, open, poly, prism, proj, put, rad, ringAt, rings, rrect, run, seg, solid, unproj, spring, stepS, tdone, tset, tval, tween, disposer, mk, pointer, register } = HL;
  const wobble = (i, n) => ((i * 7 + 3) % n) / (n - 1); // books are never all one height
  const LR = (l) => l[0][0] <= l[l.length - 1][0] ? l : l.slice().reverse();
  const nearest = (xs, x) => xs.reduce((b, v, i) => Math.abs(v - x) < Math.abs(xs[b] - x) ? i : b, 0);
  /** Draws while something moves, and only what moved. items: [{tweens, draw}] */
  function clockwork(stage, items) {
    return register(stage, (_, now) => {
      let moving = false;
      for (const it of items) { const v = it.tweens.map((t) => tval(t, now)), key = v.join(); if (key !== it.key) { it.key = key; it.draw(...v); } if (!it.tweens.every((t) => tdone(t, now))) moving = true; }
      return moving;
    });
  }

  /** A finished series, standing in a row. The book under the finger rises. */
  function row({ stage, svg, say }, { titles }) {
    const bag = disposer(), N = titles.length, T = clamp(150 / N, 3, 15), L = N * T, D = 30, H = 46, UP = 20;
    const C = Cam(45, 0.5, Math.min(2.1, 330 / ((L + D + 12) * .71), 262 / ((L + D) * .36 + (H + UP + 14) * .87)));
    fit(C, [[-6, -5, -5], [L + 6, D + 5, -5], [L + 6, -5, 0], [-6, D + 5, 0], [0, 0, H + 8 + UP], [L, 0, H + 8]], 200, 164);
    const P = proj(C), front = facing(C), g = mk('g', {}, svg);
    put(solid(g), prism(P, front, ...rings(-6, -5, L + 6, D + 5, 4, 1.6), -5, 0));
    const items = titles.map((_, i) => {
      const x0 = i * T + .4, x1 = (i + 1) * T - .4, h = H + 8 * wobble(i, 5), sh = rings(x0, 0, x1, D, Math.min(1.6, T / 3), Math.min(1, T / 5)), grp = mk('g', {}, g), body = solid(grp), bands = T > 5 && mk('path', { class: 'nf lo' }, grp), z = tween(i === N - 1 ? 7 : 0);
      return { x: P((x0 + x1) / 2, D, h / 2)[0], body, tweens: [z], z, draw: (up) => { put(body, prism(P, front, ...sh, up, up + h)); if (bands) bands.setAttribute('d', [.16, .22, .8].map((k) => seg(P(x0 + 1, D, up + h * k), P(x1 - 1, D, up + h * k))).join('')); } };
    });
    const clock = clockwork(stage, items); bag.add(clock.unregister);
    let act = null;
    function pick(a) {
      if (a === act) return;
      const from = a ?? act ?? 0, now = performance.now(); act = a;
      items.forEach((it, i) => { const d = Math.abs(i - from); tset(it.z, a == null ? i === N - 1 ? 7 : 0 : [UP, 8, 3][d] || 0, now, Math.min(d, 8) * 40); it.body.sil.classList.toggle('hi', i === (a ?? N - 1)); });
      say(a == null ? '' : titles[a]); clock.wake();
    }
    pick(undefined); act = null;
    bag.add(pointer(stage, { move: (p) => pick(nearest(items.map((it) => it.x), p[0])), leave: () => pick(null) }));
    return bag.dispose;
  }

  /** An open suitcase holding the books she chose. */
  function suitcase({ stage, svg, say }, { titles }) {
    const bag = disposer(), N = titles.length, W = 108, D = 64, H = 20, LH = 58, t = rad(13), G = N ? Math.min(9, (D - 12) / N) : 9;
    const C = Cam(45, 0.5, 1.6), lid = (u, v, d) => [u, -v * Math.sin(t) - d * Math.cos(t), H + v * Math.cos(t) - d * Math.sin(t)];
    fit(C, [[0, 0, 0], [W, D, 0], [W, 0, 0], [0, D, 0], lid(0, LH, 9), lid(W, LH, 0)], 200, 166);
    const P = proj(C), front = facing(C), outer = rrect(0, 0, W, D, 9, 7), inner = rrect(3, 3, W - 3, D - 3, 6, 7), g = mk('g', {}, svg), path = (d, cls) => mk('path', { d, class: cls }, g);
    const face = (ring, d) => ring.map((q) => P(...lid(q.u, q.v, d))), big = rrect(0, 0, W, LH, 9, 7), small = rrect(3, 3, W - 3, LH - 3, 6, 7);
    path(poly(hull(face(big, 9).concat(face(big, 0)))), 'sil'); path(poly(face(big, 0)), 'nf'); path(poly(face(small, 0)), 'nf lo');
    path(seg(P(...lid(16, 5, 0)), P(...lid(W - 16, LH - 6, 0))) + seg(P(...lid(W - 16, 5, 0)), P(...lid(16, LH - 6, 0))), 'nf lo');
    path(poly(hull(ringAt(P, outer, 0).concat(ringAt(P, outer, H)))), 'sil'); path(poly(ringAt(P, inner, H)), 'nf'); path(open(ringAt(P, run(inner, (q) => !front(q)), 2.5)), 'nf lo');
    const items = titles.map((_, i) => {
      const w = 56 + 26 * wobble(i, 4), x0 = (W - w) / 2 + 8 * (wobble(i, 3) - .5), y0 = (D - G * N) / 2 + i * G, h = 32 + 11 * wobble(i, 5), sh = rings(x0, y0 + .4, x0 + w, y0 + G - .5, Math.min(1.8, G / 3), Math.min(1, G / 5)), body = solid(g), z = tween(i === N - 1 ? 7 : 0);
      return { body, z, tweens: [z], y: y0 + G / 2, draw: (up) => put(body, prism(P, front, ...sh, 3 + up, 3 + up + h)) };
    });
    const iF = LR(ringAt(P, run(inner, front), H)), oT = LR(ringAt(P, run(outer, front), H)), oB = LR(ringAt(P, run(outer, front), 0)), on = (r) => poly(r.map((q) => P(q.u, D, q.v)));
    path(poly([...iF, oT[oT.length - 1], ...oB.slice().reverse(), oT[0]]), 'fo'); path(open(oT), 'nf lo'); path(open(iF), 'nf'); path(open([oT[0], ...oB, oT[oT.length - 1]]), 'nf sil');
    path(on(rrect(W / 2 - 14, 6, W / 2 + 14, 14, 3.5, 5)), 'nf'); path(on(rrect(W / 2 - 11.5, 8, W / 2 + 11.5, 12, 1.8, 5)), 'nf lo'); for (const u of [18, W - 26]) path(on(rrect(u, 11, u + 8, 18, 1.4, 4)), 'nf lo');
    const clock = clockwork(stage, items); bag.add(clock.unregister);
    let act = null;
    function pick(a) {
      if (a === act || !N) return;
      const from = a ?? act ?? 0, now = performance.now(); act = a;
      items.forEach((it, i) => { const d = Math.abs(i - from); tset(it.z, a == null ? i === N - 1 ? 7 : 0 : i === a ? 24 : 0, now, d * 40); it.body.sil.classList.toggle('hi', i === (a ?? N - 1)); });
      say(a == null ? '' : titles[a]); clock.wake();
    }
    pick(undefined); act = null;
    // the plane of the resting tops, which never moves
    bag.add(pointer(stage, { move: (p) => { const [x, y] = unproj(C, p[0], p[1], 36); pick(x > -12 && x < W + 12 && y > -14 && y < D + 34 ? nearest(items.map((it) => it.y), y) : null); }, leave: () => pick(null) }));
    return bag.dispose;
  }

  /** Twelve stacks, as tall as the months were full. The one under the finger opens up. */
  function months({ stage, svg, say }, { counts, words }) {
    const bag = disposer(), T = 14, D = 28, most = Math.max(1, ...counts), u = Math.min(6, 58 / most), top = counts.indexOf(most), C = Cam(45, 0.5, 1.72);
    fit(C, [[-4, -4, -4], [T * 12 + 4, D + 4, -4], [T * 12 + 4, -4, 0], [-4, D + 4, 0], [0, 0, most * u + 18]], 200, 164);
    const P = proj(C), front = facing(C), g = mk('g', {}, svg);
    put(solid(g), prism(P, front, ...rings(-4, -4, T * 12 + 4, D + 4, 5, 1.6), -4, 0));
    const items = counts.map((n, i) => {
      const x0 = i * T + 1.4, x1 = (i + 1) * T - 1.4, grp = mk('g', {}, g), k = Math.min(n, 14), each = n * u / (k || 1), gap = tween(0); // past fourteen the height still tells the number
      if (!n) mk('path', { d: poly(ringAt(P, rrect(x0, 0, x1, D, 2, 4), 0)), class: 'nf lo dash' }, grp);
      const slabs = Array.from({ length: k }, (_, j) => { const s = 1.6 * (wobble(i + j, 4) - .5); return { body: solid(grp), sh: rings(x0 + .5 + s * .3, 1 + s, x1 - .5 + s * .3, D - 1 + s, 1.6, 1) }; });
      return { slabs, gap, tweens: [gap], x: P((x0 + x1) / 2, D / 2, 0)[0], draw: (o) => slabs.forEach(({ body, sh }, j) => put(body, prism(P, front, ...sh, j * each + o * (j + 1), (j + 1) * each - .5 + o * (j + 1)))) };
    });
    const clock = clockwork(stage, items); bag.add(clock.unregister);
    let act = null;
    function pick(a) {
      if (a === act) return;
      const from = a ?? act ?? 0, now = performance.now(); act = a;
      items.forEach((it, i) => { tset(it.gap, i === a ? Math.min(3.4, 16 / (it.slabs.length || 1)) : 0, now, Math.abs(i - from) * 30); it.slabs.at(-1)?.body.sil.classList.toggle('hi', i === (a ?? top)); });
      say(a == null ? '' : words[a]); clock.wake();
    }
    pick(undefined); act = null;
    bag.add(pointer(stage, { move: (p) => pick(nearest(items.map((it) => it.x), p[0])), leave: () => pick(null) }));
    return bag.dispose;
  }

  /** Her favourite quotes, pinned to a board. The note under the finger swings out from its pin. */
  function board({ stage, svg, say }, { notes }) {
    const bag = disposer(), N = notes.length, cols = N < 4 ? Math.max(N, 2) : N < 9 ? Math.ceil(N / 2) : Math.ceil(N / 3), lines = Math.ceil(N / cols) || 1, cw = 158 / cols, ch = 92 / lines, W = 170, H = 104;
    const C = Cam(45, 0.5, 1.7); fit(C, [[0, 0, 0], [W, 0, 0], [W, 0, H], [0, 0, H], [0, 24, 0], [W, 0, -6]], 200, 160);
    const P = proj(C), g = mk('g', {}, svg), flat = (r, y) => r.map((q) => P(q.u, y, q.v)), outer = rrect(0, 0, W, H, 6, 6);
    mk('path', { d: poly(hull(flat(outer, -6).concat(flat(outer, 0)))), class: 'sil' }, g); mk('path', { d: poly(flat(rrect(4, 4, W - 4, H - 4, 3, 5), 0)), class: 'nf lo' }, g);
    const items = notes.map((_, i) => {
      const w = Math.min(cw * .78, 46), h = Math.min(ch * .8, 38), cx = 6 + ((i % cols) + .5) * cw + cw * .08 * (wobble(i, 5) - .5), top = H - 6 - Math.floor(i / cols) * ch - ch * .08 - ch * .08 * wobble(i, 3), turn = rad(9 * (wobble(i, 7) - .5)), edge = rrect(-w / 2, -h, w / 2, 0, 1.6, 4);
      const grp = mk('g', {}, g), body = mk('path', { class: 'sil' }, grp), ink = mk('path', { class: 'nf lo' }, grp), pin = mk('circle', { r: 2.3, class: 'dot m' }, grp), a = tween(4 + 7 * wobble(i, 4));
      return { a, body, pin, tweens: [a], cx, mid: top - h / 2, draw: (deg) => {
        const at = (u, v) => { const x = u * Math.cos(turn) - v * Math.sin(turn), z = u * Math.sin(turn) + v * Math.cos(turn), t = rad(deg); return P(cx + x, 1 - z * Math.sin(t), top + z * Math.cos(t)); };
        body.setAttribute('d', poly(edge.map((q) => at(q.u, q.v)))); ink.setAttribute('d', [.34, .5, .66, .82].map((k, j) => seg(at(-w * .36, -h * k), at(w * (j === 3 ? .02 : .36), -h * k))).join('')); const [x, y] = at(0, -h * .12); pin.setAttribute('cx', x); pin.setAttribute('cy', y);
      } };
    });
    const clock = clockwork(stage, items); bag.add(clock.unregister);
    // the board's own plane, turned back from the screen
    const o = P(0, 1, 0), ux = P(1, 1, 0), uz = P(0, 1, 1), on = ([x, y]) => { const u = (x - o[0]) / (ux[0] - o[0]); return [u, (y - o[1] - u * (ux[1] - o[1])) / (uz[1] - o[1])]; };
    let act = null;
    function pick(a) {
      if (a === act || !N) return;
      const from = a ?? act ?? 0, now = performance.now(); act = a;
      items.forEach((it, i) => { const d = Math.hypot(i % cols - from % cols, Math.floor(i / cols) - Math.floor(from / cols)); tset(it.a, i === a ? 44 : 4 + 7 * wobble(i, 4) + (a != null && d < 1.5 ? 9 : 0), now, d * 45); it.body.classList.toggle('hi', i === (a ?? 0)); });
      say(a == null ? '' : notes[a]); clock.wake();
    }
    pick(undefined); act = null;
    bag.add(pointer(stage, { move: (p) => { const [u, v] = on(p); if (u < -8 || u > W + 8 || v < -14 || v > H + 10) return pick(null); let b = 0; items.forEach((it, i) => { if (Math.hypot(it.cx - u, it.mid - v) < Math.hypot(items[b].cx - u, items[b].mid - v)) b = i; }); pick(b); }, leave: () => pick(null) }));
    return bag.dispose;
  }

  /** A sealed envelope. Touched, its flap swings up and the letter rises. */
  function envelope({ stage, svg, done }) {
    const bag = disposer(), W = 104, H = 64, F = 36, UP = 24, C = Cam(45, 0.5, 1.85), at = (u, v, y = 0) => [u, y, v];
    fit(C, [at(0, 0, 6), at(W, 0), at(W, H), at(W / 2, H + UP), at(0, H, 6)], 200, 166);
    const P = proj(C), g = mk('g', {}, svg), pts = (l, y) => poly(l.map(([u, v]) => P(...at(u, v, y)))), ring = rrect(0, 0, W, H, 4, 5).map((q) => [q.u, q.v]);
    mk('path', { d: poly(hull(ring.flatMap(([u, v]) => [P(...at(u, v, 0)), P(...at(u, v, 6))]))), class: 'sil' }, g);
    const flapUp = mk('g', {}, g), letter = mk('g', {}, g), sheet = mk('path', { class: 'sil' }, letter), rules = mk('path', { class: 'nf lo' }, letter);
    mk('path', { d: pts(fillet([[0, 0], [W, 0], [W, H], [W / 2, H - F], [0, H]], [4, 4, 1, 5, 1]), 6), class: '' }, g); mk('path', { d: open([P(...at(3, 3, 6)), P(...at(W / 2 - 6, H - F - 3, 6))]) + open([P(...at(W - 3, 3, 6)), P(...at(W / 2 + 6, H - F - 3, 6))]), class: 'nf lo' }, g);
    const flapDown = mk('g', {}, g), flap = mk('path', { class: 'sil' }, flapDown), seal = mk('path', { class: 'nf hi' }, flapDown), o = spring(0, { k: 42, c: 13 });
    const paper = rrect(5, 3, W - 5, H - 4, 2, 4).map((q) => [q.u, q.v]);
    function draw() {
      const a = rad(8 + 172 * clamp(o.x / .62, 0, 1)), up = UP * clamp((o.x - .5) / .5, 0, 1), c = Math.cos(a), s = Math.sin(a), f = (u, d) => P(u, 6 + d * s, H - d * c), home = Math.cos(a) > 0 ? flapDown : flapUp;
      if (flap.parentNode !== home) home.append(flap, seal); // once past upright it stands behind the letter
      flap.setAttribute('d', poly(fillet([[0, 0], [W, 0], [W / 2, F + 3]], [1, 1, 6]).map(([u, d]) => f(u, d))));
      seal.setAttribute('d', poly(Array.from({ length: 20 }, (_, i) => f(W / 2 + 5 * Math.cos(i * Math.PI / 10), F - 8 + 5 * Math.sin(i * Math.PI / 10)))));
      sheet.setAttribute('d', poly(paper.map(([u, v]) => P(u, 3, v + up)))); rules.setAttribute('d', [14, 21, 28, 35].map((d) => seg(P(14, 3, H - d + up), P(W - (d === 35 ? 44 : 14), 3, H - d + up))).join(''));
    }
    let opened = false;
    const clock = register(stage, (dt) => { const more = stepS(o, dt); draw(); return more; }); bag.add(clock.unregister);
    const go = () => { if (opened) return; opened = true; o.t = 1; seal.classList.remove('hi'); sheet.classList.add('hi'); clock.wake(); done(); };
    bag.add(pointer(stage, { move: go, down: go, leave() {} })); stage.addEventListener('openup', go);
    return bag.dispose;
  }

  const live = new Map();
  /** Starts the drawings that are new on the page, and lets go of those that have left it. */
  function draw() {
    for (const [el, end] of live) if (!el.isConnected) { end(); live.delete(el); }
    for (const el of document.querySelectorAll('[data-lines]')) {
      if (live.has(el)) continue;
      const read = el.nextElementSibling, rest = read?.textContent || '';
      live.set(el, { row, suitcase, months, envelope, board }[el.dataset.lines]({ stage: el, svg: mk('svg', { viewBox: '0 0 400 320', 'aria-hidden': 'true' }, el), say: (w) => { if (read) read.textContent = w || rest; }, done: () => el.dispatchEvent(new CustomEvent('opened', { bubbles: true })) }, JSON.parse(el.dataset.set || '{}')));
    }
  }
  /** The place for a drawing, and the line under it that names what she touches. */
  const place = (name, set, rest) => `<div class="lines" data-lines="${name}" data-set="${esc(JSON.stringify(set))}"></div><p class="lineread">${esc(rest)}</p>`;
  return { draw, place };
})();
