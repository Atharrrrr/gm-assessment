// @ts-check
// FEAT-06: per-edge setbacks with capsules (concave-safe), erosion and opening.
import { clip } from './clip.js';

const STEP = Math.PI / 16;

/** Rectangle along ab plus two half-discs: a 32-gon circumscribed round the true disc.
 * The straight sides lie at r + 2 mm. The corners lie at (r + 2 mm) / cos(pi/32).
 * The 2 mm margin covers the 1 mm snap of the ring and of the capsule.
 * @param {import('../types').XY} a @param {import('../types').XY} b @param {number} r
 * @returns {import('../types').Ring} */
export function capsule(a, b, r) {
  if (!(r > 0)) return [];
  const th = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const R = (r + 0.002) / Math.cos(STEP / 2);
  /** @type {import('../types').Ring} */
  const ring = [];
  for (const [c, from] of /** @type {[import('../types').XY, number][]} */ ([[a, th + Math.PI / 2], [b, th - Math.PI / 2]]))
    for (let k = 0; k < 16; k++) {
      const t = from + STEP / 2 + k * STEP;
      ring.push([c[0] + R * Math.cos(t), c[1] + R * Math.sin(t)]);
    }
  return ring;
}

/** One capsule per edge of ring. Edges with distance <= 0 give none.
 * @param {import('../types').Ring} ring @param {(i: number) => number} dist @returns {import('../types').MultiPoly[]} */
const edgeCapsules = (ring, dist) =>
  ring.map((a, i) => capsule(a, ring[(i + 1) % ring.length], dist(i))).filter((c) => c.length).map((c) => [[c]]);

/** B = P minus the union of capsule(edge i, dist[i]). dist[i] <= 0 skips edge i.
 * @param {import('../types').Ring} ring @param {number[]} dist @returns {import('../types').MultiPoly} */
export function insetPerEdge(ring, dist) {
  // A bad dist list gives [] (nothing buildable): the safe side.
  if (ring.length < 3 || dist.length !== ring.length || !dist.every(Number.isFinite)) return [];
  return clip('difference', [[ring]], ...edgeCapsules(ring, (i) => dist[i]));
}

/** @param {import('../types').MultiPoly} mp @param {number} d */
const boundaryCapsules = (mp, d) => mp.flatMap((poly) => poly.flatMap((r) => edgeCapsules(r, () => d)));

/** Keep the points at least d from every edge, holes included.
 * @param {import('../types').MultiPoly} mp @param {number} d @returns {import('../types').MultiPoly} */
export function erode(mp, d) {
  return clip('difference', mp, ...boundaryCapsules(mp, d));
}

// shortcut: opening rounds convex corners by (1 - pi/4) r^2 each, upgrade if corner loss matters
/** Remove the parts narrower than w. The result never grows beyond mp.
 * @param {import('../types').MultiPoly} mp @param {number} w @returns {import('../types').MultiPoly} */
export function opening(mp, w) {
  const e = erode(mp, w / 2);
  if (!e.length) return [];
  return clip('intersection', clip('union', e, ...boundaryCapsules(e, w / 2)), mp);
}
