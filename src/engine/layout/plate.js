// @ts-check
// FEAT-33: plate geometry for the layout engine. A floor plate of any shape is read as a ring of façade sides. Each side gets a band
// of rooms, cut at right angles to the façade; the corridor follows the shape one room-depth inside (a triangle gets a triangular ring
// or a Y, a slab gets a straight corridor). Sharp corners get a corridor spur, so the point of a triangle becomes one good corner room.
import { segDist, signedArea } from '../geo/polygon.js';
import { erode, capsule } from '../geo/capsule.js';

/** @typedef {[number, number]} XY */
/** @typedef {import('../types').MultiPoly} MP */
/** @typedef {{ i: number, a: XY, b: XY, u: XY, n: XY, L: number }} Side one façade side: a → b, u along it, n into the plate */

const cross = (/** @type {XY} */ p, /** @type {XY} */ q) => p[0] * q[1] - p[1] * q[0];
const sub = (/** @type {XY} */ p, /** @type {XY} */ q) => /** @type {XY} */ ([p[0] - q[0], p[1] - q[1]]);
export const ringA = (/** @type {XY[]} */ r) => (r.length < 3 ? 0 : Math.abs(signedArea(r)));
/** Keep nx*x + ny*y >= c (Sutherland-Hodgman, exact on convex rings). @param {XY[]} r @param {number} nx @param {number} ny @param {number} c @returns {XY[]} */
export function half(r, nx, ny, c) {
  /** @type {XY[]} */ const out = [];
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length], dp = nx * p[0] + ny * p[1] - c, dq = nx * q[0] + ny * q[1] - c;
    if (dp >= -1e-9) out.push(p);
    if ((dp > 1e-9 && dq < -1e-9) || (dp < -1e-9 && dq > 1e-9)) { const t = dp / (dp - dq); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
  }
  return out.length >= 3 ? out : [];
}
/** Intersection of a ring with a convex CCW ring. @param {XY[]} r @param {XY[]} convex */
export function inConvex(r, convex) {
  for (let i = 0; i < convex.length && r.length; i++) {
    const a = convex[i], b = convex[(i + 1) % convex.length], nx = -(b[1] - a[1]), ny = b[0] - a[0], l = Math.hypot(nx, ny);
    if (l > 1e-9) r = half(r, nx / l, ny / l, (nx * a[0] + ny * a[1]) / l);
  }
  return r;
}
export const isConvex = (/** @type {XY[]} */ r) => r.every((a, i) => { const b = r[(i + 1) % r.length], c = r[(i + 2) % r.length], x = cross(sub(b, a), sub(c, b)); return x >= -0.02 * Math.hypot(...sub(b, a)) * Math.hypot(...sub(c, b)); });
/** Point in ring. @param {XY[]} r @param {XY} p */
export function inRing(r, p) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}
/** Distance to the outline: positive inside, negative outside. @param {XY[]} r @param {XY} p */
export function depthIn(r, p) {
  let d = Infinity;
  for (let i = 0; i < r.length; i++) d = Math.min(d, segDist(p, r[i], r[(i + 1) % r.length]));
  return inRing(r, p) ? d : -d;
}
/** The point deepest inside the ring and its depth. @param {XY[]} r @returns {{ p: XY, d: number }} */
export function deepest(r) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  let best = { p: /** @type {XY} */ ([(x0 + x1) / 2, (y0 + y1) / 2]), d: -Infinity }, hx = (x1 - x0) / 2, hy = (y1 - y0) / 2;
  best.d = depthIn(r, best.p);
  for (let k = 0; k < 4; k++) {
    const [cx, cy] = best.p;
    for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) { const p = /** @type {XY} */ ([cx + hx * i / 5, cy + hy * j / 5]), d = depthIn(r, p); if (d > best.d + 1e-6) best = { p, d }; }
    hx /= 3.5; hy /= 3.5;
  }
  return best;
}
/** @param {XY[]} r @returns {XY[]} a CCW ring with no repeated or straight-through corners */
export function cleanRing(r) {
  let p = r.filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]));
  if (p.length < 3) return [];
  if (signedArea(p) < 0) p = p.slice().reverse();
  for (let again = true; again && p.length > 3;) {
    again = false;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length], ab = sub(b, a), bc = sub(c, b), la = Math.hypot(...ab), lb = Math.hypot(...bc);
      if (la < 0.05 || (la > 1e-9 && lb > 1e-9 && Math.abs(cross(ab, bc)) < 0.012 * la * lb && segDist(b, a, c) < 0.12)) { p = p.filter((_, k) => k !== i); again = true; break; }
    }
  }
  return p;
}
/** Where two lines meet (point + direction). @param {XY} p @param {XY} u @param {XY} q @param {XY} v @returns {XY|null} */
function meet(p, u, q, v) { const d = cross(u, v); if (Math.abs(d) < 1e-6) return null; const t = cross(sub(q, p), v) / d; return [p[0] + t * u[0], p[1] + t * u[1]]; }
/** The main sides of the plate: short sides (cut or rounded corners) give way to the sides next to them. The result can stand a little outside the plate at a cut corner: rooms are clipped to the real plate.
 * @param {XY[]} ring clean CCW ring @param {number} min shortest side kept (m) @returns {XY[]} */
export function mainSides(ring, min) {
  let p = ring.slice();
  for (let guard = 0; guard < 200 && p.length > 3; guard++) {
    let k = -1, kl = min;
    p.forEach((a, i) => { const b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < kl) { kl = l; k = i; } });
    if (k < 0) break;
    const n = p.length, z = p[(k + n - 1) % n], a = p[k], b = p[(k + 1) % n], c = p[(k + 2) % n];
    const x = meet(a, sub(a, z), b, sub(c, b)), za = sub(a, z), ab = sub(b, a), bc = sub(c, b);
    const ok = x && cross(za, ab) > 0 && cross(ab, bc) > 0 && Math.hypot(...sub(x, a)) < 14 && Math.hypot(...sub(x, b)) < 14 && (sub(x, a)[0] * za[0] + sub(x, a)[1] * za[1]) > 0;
    const v = ok ? /** @type {XY} */ (x) : /** @type {XY} */ ([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    const q = p.slice(); q[k] = v; q.splice((k + 1) % n, 1); p = q;
  }
  return cleanRing(p);
}
/** @param {XY[]} r @returns {Side[]} */
export const sidesOf = (r) => r.map((a, i) => { const b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = /** @type {XY} */ ([(b[0] - a[0]) / L, (b[1] - a[1]) / L]); return { i, a, b, u, n: /** @type {XY} */ ([-u[1], u[0]]), L }; });
/** Inside angle at corner j (between side j-1 and side j), radians. @param {Side[]} s @param {number} j */
export function angleAt(s, j) { const p = s[(j + s.length - 1) % s.length].u, q = s[j].u; return Math.PI - Math.atan2(cross(p, q), p[0] * q[0] + p[1] * q[1]); }
/** Every side moved d inward. A convex ring uses half-planes (fast, sharp corners); any other ring uses the general erosion.
 * @param {XY[]} r @param {number} d @param {boolean} convex @returns {MP} */
export function inset(r, d, convex) {
  if (!convex) return erode([[r]], d);
  /** @type {XY[]} */ let q = r;
  for (const e of sidesOf(r)) { q = half(q, e.n[0], e.n[1], e.n[0] * e.a[0] + e.n[1] * e.a[1] + d); if (!q.length) return []; }
  return ringA(q) > 0.05 ? [[q]] : [];
}
/** Rectangle w × h around c, w along u. @param {XY} c @param {XY} u @param {number} w @param {number} h @returns {XY[]} */
export function box(c, u, w, h) {
  const n = [-u[1], u[0]];
  return /** @type {XY[]} */ ([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [c[0] + p * w / 2 * u[0] + q * h / 2 * n[0], c[1] + p * w / 2 * u[1] + q * h / 2 * n[1]]));
}
/** A path of width w from p to q (a thin rectangle). @param {XY} p @param {XY} q @param {number} w @returns {XY[]} */
export function path(p, q, w) { const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return box([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], [(q[0] - p[0]) / L, (q[1] - p[1]) / L], L, w); }
export { capsule };
/** World → side frame (x along the side, y into the plate) and back. @param {{ a: XY, u: XY, n: XY }} s */
export const frameOf = (s) => ({
  to: (/** @type {XY} */ p) => /** @type {XY} */ ([(p[0] - s.a[0]) * s.u[0] + (p[1] - s.a[1]) * s.u[1], (p[0] - s.a[0]) * s.n[0] + (p[1] - s.a[1]) * s.n[1]]),
  from: (/** @type {XY} */ p) => /** @type {XY} */ ([s.a[0] + p[0] * s.u[0] + p[1] * s.n[0], s.a[1] + p[0] * s.u[1] + p[1] * s.n[1]]),
});
