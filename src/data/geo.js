// @ts-check
// FEAT-03 / FEAT-19: lng/lat helpers for the data layer (the engine has its own projection).
// Small geometry helpers shared by the integrations (lon/lat in, metres out). No dependencies.

/** @typedef {[number, number]} LngLat */
/** @typedef {[number, number, number, number]} BBox  west, south, east, north */

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversine(/** @type {LngLat} */ a, /** @type {LngLat} */ b) {
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Square bbox of half-size `m` metres around a point. */
export function bboxAround(/** @type {LngLat} */ p, /** @type {number} */ m) {
  const dLat = m / 111320, dLon = m / (111320 * Math.cos(rad(p[1])));
  return /** @type {BBox} */ ([p[0] - dLon, p[1] - dLat, p[0] + dLon, p[1] + dLat]);
}

/** Validate a bbox inside a sane Bangkok-region window; returns an error message or null. */
export function checkBBox(/** @type {BBox} */ b, maxSideM = 3000) {
  if (!Array.isArray(b) || b.length !== 4 || b.some((v) => !Number.isFinite(v))) return 'bbox must be 4 finite numbers';
  const [w, s, e, n] = b;
  if (w >= e || s >= n) return 'bbox must be west < east and south < north';
  if (w < 99 || e > 102 || s < 12.5 || n > 15) return 'bbox outside the Bangkok region';
  if (haversine([w, s], [e, s]) > maxSideM || haversine([w, s], [w, n]) > maxSideM) return `bbox side > ${maxSideM} m`;
  return null;
}

/** Local equirectangular projection about an origin: lon/lat → metres. Good to < 0.01 % within 1 km. */
export function localProjector(/** @type {LngLat} */ o) {
  const kx = (Math.PI / 180) * R * Math.cos(rad(o[1])), ky = (Math.PI / 180) * R;
  return {
    toXY: (/** @type {LngLat} */ p) => /** @type {[number, number]} */ ([(p[0] - o[0]) * kx, (p[1] - o[1]) * ky]),
    toLngLat: (/** @type {[number, number]} */ q) => /** @type {LngLat} */ ([o[0] + q[0] / kx, o[1] + q[1] / ky]),
  };
}

/** Ray-casting point-in-ring test (ring in any consistent coordinates). */
export function inRing(/** @type {number[]} */ p, /** @type {number[][]} */ ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance in metres from a point to a polyline (lon/lat), via a local projection. */
export function distanceToLine(/** @type {LngLat} */ p, /** @type {LngLat[]} */ line) {
  const { toXY } = localProjector(p);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = toXY(line[i - 1]), [bx, by] = toXY(line[i]);
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, (-ax * dx - ay * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
