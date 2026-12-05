// @ts-check
// FEAT-06: local tangent-plane projection (metres) around an origin, WGS84 radii.

const A = 6378137;
const E2 = 0.00669437999014;

/** @param {import('../types').LngLat} origin */
export function makeProjection([lon0, lat0]) {
  const phi0 = (lat0 * Math.PI) / 180;
  const w = 1 - E2 * Math.sin(phi0) ** 2;
  const N = A / Math.sqrt(w);
  const M = (A * (1 - E2)) / w ** 1.5;
  const kx = N * Math.cos(phi0);
  const rad = Math.PI / 180;
  return {
    /** @param {import('../types').LngLat} p @returns {import('../types').XY} */
    toXY: (p) => [kx * (p[0] - lon0) * rad, M * (p[1] - lat0) * rad],
    /** @param {import('../types').XY} p @returns {import('../types').LngLat} */
    toLngLat: (p) => [lon0 + p[0] / kx / rad, lat0 + p[1] / M / rad],
  };
}

/** Vertex mean. It only serves as the projection origin.
 * @param {import('../types').LngLat[]} ring @returns {import('../types').LngLat} */
export function centroidLngLat(ring) {
  const n = ring.length || 1;
  return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
}
