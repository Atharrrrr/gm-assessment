// @ts-check
// FEAT-08: helpers shared by the two design generators (erosion fit, fire lane, open-space check).
import { clip } from '../geo/clip.js';
import { capsule, erode, opening } from '../geo/capsule.js';
import { multiArea } from '../geo/polygon.js';
import { openSpace } from '../rules/applicable.js';

/** @typedef {import('../types').MultiPoly} MultiPoly */

/** @param {MultiPoly} mp @returns {[number, number, number, number]} minx, miny, maxx, maxy */
export function bbox(mp) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of mp) for (const [x, y] of poly[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}

/** Edge length of the outer rings. @param {MultiPoly} mp */
export const outline = (mp) => mp.reduce((s, p) => s + p[0].reduce((q, a, i) => q + Math.hypot(a[0] - p[0][(i + 1) % p[0].length][0], a[1] - p[0][(i + 1) % p[0].length][1]), 0), 0);

/** Erode uniformly until the area is at most maxA, and within 0.2% of it where possible.
 * Newton steps: the area drops by about (outline length) per metre, so a few erosions are enough (bisection needs 15).
 * @param {MultiPoly} mp @param {number} maxA @returns {MultiPoly} */
export function shrinkTo(mp, maxA) {
  let a = multiArea(mp);
  if (a <= maxA || !mp.length) return mp;
  const tol = Math.max(0.5, 0.002 * maxA); // stop inside (maxA - tol, maxA]
  // First guess: area ~ a (1 - d/R)^2 with R = 2a / outline (exact for a disc), then Newton steps.
  let d = Math.max(0, (2 * a / outline(mp)) * (1 - Math.sqrt((maxA - tol / 2) / a))), cur = mp, best = /** @type {MultiPoly} */ ([]);
  if (d > 0) { cur = erode(mp, d); a = multiArea(cur); }
  for (let i = 0; i < 12 && cur.length; i++) {
    const f = a - maxA;
    if (f <= 0) { best = cur; if (f > -tol) break; }
    d = Math.max(0, d + (f + tol / 2) / outline(cur)); // aim at the middle of the window
    cur = erode(mp, d); a = multiArea(cur);
  }
  return multiArea(cur) <= maxA ? cur : best;
}

/** Drop vertices closer than 3 mm to the one before (the shift is under 2 mm). Erosion and opening leave such vertices on
 * rounded corners, and polygon-clipping then fails (empty result) or is slow.
 * @param {MultiPoly} mp @returns {MultiPoly} */
export function dedupe(mp) {
  const near = (/** @type {import('../types').XY} */ a, /** @type {import('../types').XY} */ b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.003;
  return mp.map((p) => p.map((r) => {
    const o = /** @type {import('../types').Ring} */ ([]);
    for (const q of r) if (!o.length || !near(q, o[o.length - 1])) o.push(q);
    while (o.length > 3 && near(o[0], o[o.length - 1])) o.pop();
    return o;
  }));
}

/** Fire lane (MR33): area of the 6 m ring round the building, inside the plot. It is not pervious (D-29).
 * Lane = plot - F - (plot points farther than 6 m from F). One difference is faster than dilate, clip and subtract.
 * If polygon-clipping fails on the one big difference (empty result, so the lane looks like the whole open space),
 * subtract the capsules in small groups instead.
 * @param {MultiPoly} F @param {MultiPoly} plot */
export function fireLane(F, plot) {
  if (!F.length) return 0;
  const f = dedupe(F), ring = multiArea(plot) - multiArea(f);
  const caps = f.flatMap((p) => p.flatMap((r) => r.map((a, i) => /** @type {MultiPoly} */ ([[capsule(a, r[(i + 1) % r.length], 6)]]))));
  let far = clip('difference', plot, f, ...caps);
  if (!far.length && ring > 1 && caps.length > 1) { // empty: either the ring covers the whole plot, or clipping failed
    far = clip('difference', plot, f);
    for (let i = 0; i < caps.length && far.length; i += 8) far = clip('difference', far, ...caps.slice(i, i + 8));
  }
  return Math.max(0, ring - multiArea(far));
}

/** Open space and pervious test for one candidate (04 section 9).
 * @param {import('../p3').BuildingTypeId} type @param {number} A @param {number} gfa @param {number} cover @param {number} lane @param {number} [osrPct] zone OSR (FEAT-17), default ย.10 */
export function openTest(type, A, gfa, cover, lane, osrPct) {
  const required = openSpace(type, A, gfa, osrPct).requiredM2, open = A - cover;
  return { required, open, pervious: open - lane, enough: open >= required, pass: open >= required && open - lane >= 0.5 * open };
}

/** Opening (drop parts under 6 m wide). The rounded corners that erosion leaves have vertices a few mm apart, and
 * polygon-clipping then fails (empty result) or is slow. So drop vertices closer than 3 mm first (the shift is under 2 mm).
 * @param {MultiPoly} mp @returns {MultiPoly} */
export function open6(mp) {
  const clean = dedupe(mp);
  // polygon-clipping sometimes fails (empty result) when a capsule edge lies exactly on a plate edge: retry with a slightly wider opening
  for (const w of [6, 6.004, 6.01]) { const r = opening(clean, w); if (r.length || multiArea(mp) < 1) return r; }
  return [];
}

// Shared with the checker (FEAT-09): the same unit sizes, net-to-gross ratio and hotel room size as the generators use.
export const UNIT_M2 = { studio: 28, one: 38, two: 62 };
export const NET_RATIO = 0.75;
export const HOTEL_ROOM_M2 = 34;
