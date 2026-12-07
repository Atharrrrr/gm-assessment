// @ts-check
// FEAT-29: small geometry helpers for the layout engine (pure, no DOM). Frame R = plate turned by -angle; frame Q = R with x and y swapped when the plate is deeper than wide.

/** @typedef {[number, number]} XY */
/** @typedef {import('../types').MultiPoly} MP */
export const BIG = 1e5;
export const rect = (/** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1) => /** @type {MP} */ ([[[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]]);
/** Angle of the frame from the road direction: the road side becomes the low-y side. @param {number|XY} r */
export function angleOf(r) {
  const [vx, vy] = typeof r === 'number' ? [Math.cos(r), Math.sin(r)] : r;
  return Math.atan2(vx, -vy);
}
export function bboxPts(/** @type {XY[]} */ pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1 };
}
export const bboxMP = (/** @type {MP} */ m) => bboxPts(m.flatMap((p) => p[0]));
/** Area of the part of a multipolygon left of x = c (the cut line adds no area). @param {MP} mp @param {number} c */
export function areaLeft(mp, c) {
  let a = 0;
  for (const poly of mp) poly.forEach((r, i) => {
    /** @type {XY[]} */ const out = [];
    r.forEach((p, j) => { const q = r[(j + 1) % r.length], pi = p[0] <= c, qi = q[0] <= c; if (pi) out.push(p); if (pi !== qi) out.push([c, p[1] + (q[1] - p[1]) * (c - p[0]) / (q[0] - p[0])]); });
    let s = 0; for (let j = 0; j < out.length; j++) { const q = out[(j + 1) % out.length]; s += out[j][0] * q[1] - q[0] * out[j][1]; }
    a += (i ? -1 : 1) * Math.abs(s / 2);
  });
  return a;
}
/** x where the area left of x reaches c (bisection). @param {MP} mp @param {number} c */
export function xAtArea(mp, c) {
  const b = bboxMP(mp); let lo = b.x0, hi = b.x1;
  for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (areaLeft(mp, m) < c) lo = m; else hi = m; }
  return hi;
}
export const gap = (/** @type {number[]} */ a, /** @type {number[]} */ b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
