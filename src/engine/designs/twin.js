// @ts-check
// FEAT-17: design C, twin towers. Two slender towers side by side with a gap. Same floor rules as design B (tower.js).
import { clip } from '../geo/clip.js';
import { multiArea } from '../geo/polygon.js';
import { MAX_FLOORS, stack } from './plates.js';
import { bbox, fireLane, openTest } from './shared.js';

/** @typedef {import('../types').MultiPoly} MultiPoly @typedef {import('../types').Envelope} Envelope @typedef {import('../types').XY} XY */
// GAP: Inferred. No rule for the space between two buildings on one plot was found. The fire lane is 6 m (MR33);
// the clear space of 2 m per building above 15 m (art. 55) cannot be shared, so 4 m is the legal minimum. 6 m is safe for both.
export const GAP = 6;
const MIN_PLATE = 300, MAX_TOTAL = 1600, STEPS = 12, LANE_TRIES = 4;

/** @param {XY[]} rect @param {MultiPoly} mp True when rect is inside mp. */
const inMp = (rect, mp) => multiArea(clip('difference', [[rect]], mp)) < 1e-3;

/** Two rectangles in the (u, v) frame: one at each end of the long side of the bbox, GAP apart.
 * shortcut: the pairs are axis-aligned in the road frame and anchored at the bbox ends; an odd plot shape may lose a fit. Upgrade if needed.
 * @param {MultiPoly} region @param {XY} u @param {number} maxT max total plate area @returns {Generator<[XY[], XY[]]>} best pair first */
function* pairs(region, u, maxT) {
  const v = /** @type {XY} */ ([-u[1], u[0]]);
  const loc = /** @type {MultiPoly} */ (region.map((p) => p.map((r) => r.map((q) => [q[0] * u[0] + q[1] * u[1], q[0] * v[0] + q[1] * v[1]]))));
  const [x0, y0, x1, y1] = bbox(loc), glob = (/** @type {number} */ x, /** @type {number} */ y) => /** @type {XY} */ ([x * u[0] + y * v[0], x * u[1] + y * v[1]]);
  const R = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c, /** @type {number} */ d) => [glob(a, b), glob(c, b), glob(c, d), glob(a, d)];
  for (const along of [0, 1]) {   // 0: towers side by side along u; 1: along v
    const m = 0.01, [a0, a1, b0, b1] = (along ? [y0, y1, x0, x1] : [x0, x1, y0, y1]).map((x, i) => x + (i % 2 ? -m : m)); // 1 cm inside the box: no edge noise
    const L = a1 - a0 - GAP, D = b1 - b0;
    if (L <= 0) continue;
    for (let k = 0; k < STEPS; k++) {
      const s = 1 - 0.05 * k;
      let w = (L / 2) * s, d = Math.min(D * s, w * 1.6);
      const f = Math.min(1, Math.sqrt(maxT / (2 * w * d))); // keep both plates under the cover limit
      w *= f; d *= f;
      if (w * d < MIN_PLATE) break;
      for (const c of [0.5, 0.25, 0.75]) {
        const b = b0 + (D - d) * c, rb = (/** @type {number} */ p, /** @type {number} */ q) => (along ? R(b, p, b + d, q) : R(p, b, q, b + d));
        yield [rb(a0, a0 + w), rb(a1 - w, a1)];
      }
    }
  }
}

/** @param {Envelope} env @param {import('../types').Ring} ring @param {XY} u direction of the long side
 * @param {import('../p3').BuildingTypeId} type @param {number} cap floor limit @param {ReturnType<typeof stack>} st
 * @param {number} [osr] zone OSR in % of floor area (default: the ย.10 value)
 * @returns {{ floors: {index:number,z0:number,z1:number,plate:MultiPoly,area:number}[], footprint: MultiPoly, fireLane: number, cover: number } | null} */
export function twin(env, ring, u, type, cap, st, osr) {
  if (!env.slices.length) return null;
  const plot = /** @type {MultiPoly} */ ([[ring]]), A = multiArea(plot), high = env.regime === 'high';
  let laneFails = 0; // shortcut: stop after LANE_TRIES failed fire lane tests (each takes about 1 ms); a smaller pair later in the list may still fit. Search smarter if C often falls back to low-rise.
  for (const slice of [env.slices[env.slices.length - 1], env.slices[0]]) {
    for (const [r1, r2] of pairs(slice.plate, u, Math.min(MAX_TOTAL, 0.35 * A))) {
      const plate = /** @type {MultiPoly} */ ([[r1], [r2]]), T = multiArea(plate);
      if (T / 2 < MIN_PLATE - 1e-6 || T > 0.35 * A + 1e-6) continue;
      const top = st.planeTop(st.minD(plate)), most = Math.min(Math.floor(env.gfaMax / T), cap, MAX_FLOORS);
      /** @type {{index:number,z0:number,z1:number,plate:MultiPoly,area:number}[]} */ const floors = [];
      /** @type {Map<string, boolean>} */ const fit = new Map();
      for (let k = 0; k < most; k++) {
        const { index, z0, z1 } = st.level(k);
        if (!st.ok(z1) || z1 > top) break;
        const { key, mp } = st.region(z0, z1);
        if (!fit.has(key)) fit.set(key, inMp(r1, mp) && inMp(r2, mp));
        if (!fit.get(key)) break;
        floors.push({ index, z0, z1, plate, area: T });
      }
      if (!floors.length || !openTest(type, A, floors.length * T, T, 0, osr).pass) continue; // the lane is slow: skip it when open space already fails
      const lane = high ? fireLane(plate, plot) : 0;
      if (openTest(type, A, floors.length * T, T, lane, osr).pass) return { floors, footprint: plate, fireLane: lane, cover: T };
      if (++laneFails >= LANE_TRIES) return null;
    }
  }
  return null;
}
