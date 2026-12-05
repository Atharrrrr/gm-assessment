// @ts-check
// FEAT-06: area, perimeter, snap and distance helpers for rings and multipolygons.

/** Shoelace area. Positive for a counter-clockwise ring.
 * @param {import('../types').Ring} r */
export function signedArea(r) {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const [x1, y1] = r[i];
    const [x2, y2] = r[(i + 1) % r.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

/** @param {import('../types').Ring} r */
export const ringArea = (r) => Math.abs(signedArea(r));

/** Outer ring minus holes. @param {import('../types').MultiPoly} mp */
export function multiArea(mp) {
  let s = 0;
  for (const [outer, ...holes] of mp) {
    s += ringArea(outer);
    for (const h of holes) s -= ringArea(h);
  }
  return s;
}

/** @param {import('../types').Ring} r */
export function perimeter(r) {
  let s = 0;
  for (let i = 0; i < r.length; i++) s += Math.hypot(r[(i + 1) % r.length][0] - r[i][0], r[(i + 1) % r.length][1] - r[i][1]);
  return s;
}

/** Snap to the 1 mm grid. @param {import('../types').XY} p @returns {import('../types').XY} */
export const snap = (p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000];

/** Distance from point p to segment ab.
 * @param {import('../types').XY} p @param {import('../types').XY} a @param {import('../types').XY} b */
export function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Minimum distance from any edge of mp to segment ab. 0 when they cross.
 * @param {import('../types').MultiPoly} mp @param {import('../types').XY} a @param {import('../types').XY} b */
export function minDistToSegment(mp, a, b) {
  let best = Infinity;
  for (const poly of mp) for (const r of poly) for (let i = 0; i < r.length; i++) {
    const c = r[i], d = r[(i + 1) % r.length];
    if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0;
    best = Math.min(best, segDist(c, a, b), segDist(d, a, b), segDist(a, c, d), segDist(b, c, d));
  }
  return best;
}
