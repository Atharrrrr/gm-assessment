// @ts-check
// FEAT-06: road line and distance strips. The road plane z <= 2d is a half-plane clip.
import { clip } from './clip.js';

const BIG = 1e5; // shortcut: strip is 200 km wide, so plots must stay under about 1 km, upgrade if sites grow

/** Far road line: edge `edge` moved outward by rowM. d(p) = nx*x + ny*y + c is the distance to it.
 * d is positive on the plot side. The ring is CCW, so the outward normal is on the right.
 * @param {import('../types').Ring} ring @param {number} edge @param {number} rowM */
export function roadLine(ring, edge, rowM) {
  const a = ring[edge], b = ring[(edge + 1) % ring.length];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
  return { nx, ny, c: rowM - (nx * a[0] + ny * a[1]) };
}

/** Keep the part of mp where dMin <= d(p) <= dMax (no upper limit if dMax is omitted).
 * @param {import('../types').MultiPoly} mp @param {{nx:number, ny:number, c:number}} line
 * @param {number} dMin @param {number} [dMax] @returns {import('../types').MultiPoly} */
export function clipByDistance(mp, { nx, ny, c }, dMin, dMax = dMin + 2 * BIG) {
  if (dMax < dMin) return [];
  const q = (/** @type {number} */ k, /** @type {number} */ s) =>
    /** @type {import('../types').XY} */ ([nx * (k - c) - ny * s, ny * (k - c) + nx * s]);
  return clip('intersection', mp, [[[q(dMin, -BIG), q(dMax, -BIG), q(dMax, BIG), q(dMin, BIG)]]]);
}
