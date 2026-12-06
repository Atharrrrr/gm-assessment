// @ts-check
// FEAT-02: plain 2D geometry in metres (polygons are arrays of [x, y]) and lng/lat to local metres for the UI.
import { makeProjection, centroidLngLat } from '../engine/geo/project.js';
import { segDist } from '../engine/geo/polygon.js';

/** @typedef {[number, number]} XY */
export const signedArea = (/** @type {XY[]} */ p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };
export const area = (/** @type {XY[]} */ p) => Math.abs(signedArea(p));
export const edgeLengths = (/** @type {XY[]} */ p) => p.map((a, i) => { const b = p[(i + 1) % p.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); });
/** @param {XY[]} p @returns {XY} */
export function centroid(p) {
  const A = signedArea(p); if (Math.abs(A) < 1e-9) return p[0];
  let x = 0, y = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], c = a[0] * b[1] - b[0] * a[1]; x += (a[0] + b[0]) * c; y += (a[1] + b[1]) * c; }
  return [x / (6 * A), y / (6 * A)];
}
/** Point in polygon. @param {XY[]} p @param {number} x @param {number} y */
export function inside(p, x, y) {
  let r = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r;
  return r;
}
const cross = (/** @type {XY} */ o, /** @type {XY} */ a, /** @type {XY} */ b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const segX = (/** @type {XY} */ a, /** @type {XY} */ b, /** @type {XY} */ c, /** @type {XY} */ d) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
/** True when two sides cross. @param {XY[]} p */
export function selfX(p) {
  const n = p.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; if (segX(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return true; }
  return false;
}
export function bbox(/** @type {XY[]} */ p) {
  const xs = p.map((v) => v[0]), ys = p.map((v) => v[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
/** Distance from a point to the infinite line through a and b. */
export const distLine = (/** @type {XY} */ pt, /** @type {XY} */ a, /** @type {XY} */ b) => Math.abs(cross(a, b, pt)) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);

/** A drawn plot (lng/lat) as local metres, x east, y north. Used for the size and side lengths shown before the engine answers.
 * @param {import('../engine/types').LngLat[]} plot @returns {XY[]} */
export function plotMetres(plot) {
  if (!plot.length) return [];
  const { toXY } = makeProjection(centroidLngLat(plot));
  return plot.map((p) => toXY(p));
}

/** Point inside a polygon that is farthest from its edges (grid search, refined twice). FEAT-20: where the core goes.
 * @param {XY[]} p @returns {XY} */
export function pole(p) {
  if (p.length > 40) p = p.filter((_, i) => i % Math.ceil(p.length / 40) === 0); // a coarse ring is enough to place the core
  const bb = bbox(p), dist = (/** @type {number} */ x, /** @type {number} */ y) => (inside(p, x, y) ? Math.min(...p.map((a, i) => segDist([x, y], a, p[(i + 1) % p.length]))) : -1);
  /** @type {XY} */ let best = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2], bd = dist(best[0], best[1]), hx = (bb.x1 - bb.x0) / 2, hy = (bb.y1 - bb.y0) / 2;
  for (let pass = 0; pass < 3; pass++) {
    const [cx, cy] = best;
    for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) { const d = dist(cx + hx * i / 8, cy + hy * j / 8); if (d > bd) { bd = d; best = [cx + hx * i / 8, cy + hy * j / 8]; } }
    hx /= 4; hy /= 4;
  }
  return best;
}

/** Douglas-Peucker for a closed ring: drops vertices within tol metres of the line between kept ones. FEAT-20: keeps the erosion fast on round plates.
 * @param {XY[]} p @param {number} tol @returns {XY[]} */
export function simplify(p, tol) {
  if (p.length < 8) return p;
  const h = p.length >> 1, keep = new Set([0, h]);
  const rec = (/** @type {number} */ i, /** @type {number} */ j) => {
    let m = -1, md = tol;
    for (let k = i + 1; k < j; k++) { const d = segDist(p[k], p[i], p[j]); if (d > md) { md = d; m = k; } }
    if (m >= 0) { keep.add(m); rec(i, m); rec(m, j); }
  };
  rec(0, h); const q = [...p, p[0]]; p = q; rec(h, p.length - 1);
  return p.slice(0, -1).filter((_, i) => keep.has(i));
}
