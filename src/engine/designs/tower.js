// @ts-check
// FEAT-08: design B, conservative (slender tower). Spec: planning file 04 section 10 B.
import { clip } from '../geo/clip.js';
import { multiArea } from '../geo/polygon.js';
import { MAX_FLOORS, stack } from './plates.js';
import { bbox, fireLane, openTest } from './shared.js';

/** @typedef {import('../types').MultiPoly} MultiPoly @typedef {import('../types').Envelope} Envelope @typedef {import('../types').XY} XY */
const ASPECT = 1.6, MIN_PLATE = 300, MAX_CELLS = 2500;

/** @param {XY[]} r @param {XY} p */
const inRing = (r, p) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
};
/** @param {MultiPoly} mp @param {XY} p */
const inside = (mp, p) => mp.some(([o, ...h]) => inRing(o, p) && !h.some((r) => inRing(r, p)));
/** True when a corner of mp lies more than 5 cm inside rect (CCW). A rect inside mp has none, so this rejects most failing
 * rects without a clip. shortcut: a thin crack that ends inside the rect (outside area under 1e-3 m2) is rejected too, and so is a rect over a hole under 1e-3 m2 or across a seam of two touching polygons (only valid rects are lost, never an invalid one kept); upgrade if that matters.
 * @param {XY[]} rect @param {MultiPoly} mp */
const poked = (rect, mp) => mp.some((poly) => poly.some((r) => r.some((w) => rect.every((p, i) => {
  const q = rect[(i + 1) % 4];
  return ((q[0] - p[0]) * (w[1] - p[1]) - (q[1] - p[1]) * (w[0] - p[0])) > 0.05 * Math.hypot(q[0] - p[0], q[1] - p[1]);
}))));
/** True when rect is inside mp (area of the part outside is under 1e-3 m2). @param {XY[]} rect @param {MultiPoly} mp */
const contains = (rect, mp) => !poked(rect, mp) && multiArea(clip('difference', [[rect]], mp)) < 1e-3;

/** Best rectangle of area T and aspect 1:1.6: long side along u (or across it), farthest from the road line.
 * The grid runs in the road frame (u along the road edge, v into the plot), so a rotated plot gives the same result.
 * The grid step is 1 m, widened on huge plots so the grid stays under 2,500 cells (the brief allows 1 m).
 * @param {MultiPoly} region @param {number} T @param {XY} u @param {Envelope['plane']} plane @returns {XY[] | null} */
function place(region, T, u, plane) {
  const a = Math.sqrt(T / ASPECT), b = a * ASPECT, v = /** @type {XY} */ ([-u[1], u[0]]);
  const loc = /** @type {MultiPoly} */ (region.map((poly) => poly.map((r) => r.map((p) => [p[0] * u[0] + p[1] * u[1], p[0] * v[0] + p[1] * v[1]]))));
  const [x0, y0, x1, y1] = bbox(loc), step = Math.max(1, Math.sqrt(((x1 - x0) * (y1 - y0)) / MAX_CELLS));
  const glob = (/** @type {number} */ x, /** @type {number} */ y) => /** @type {XY} */ ([x * u[0] + y * v[0], x * u[1] + y * v[1]]);
  /** @type {{rect: XY[], score: number}[]} */ const found = [];
  for (const [hl, hw] of [[b / 2, a / 2], [a / 2, b / 2]]) {
    const off = /** @type {XY[]} */ ([[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]); // CCW in the (u, v) frame, which is right-handed
    for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) {
      if (!off.every((o) => inside(loc, [x + o[0], y + o[1]]))) continue;
      const rect = off.map((o) => glob(x + o[0], y + o[1]));
      const score = plane ? Math.min(...rect.map((p) => plane.nx * p[0] + plane.ny * p[1] + plane.c)) : -Math.hypot(x - (x0 + x1) / 2, y - (y0 + y1) / 2);
      found.push({ rect, score });
    }
  }
  found.sort((p, q) => q.score - p.score);
  return found.slice(0, 200).find((f) => contains(f.rect, region))?.rect ?? null;
}

/** @param {Envelope} env @param {import('../types').Ring} ring @param {XY} u direction of the long side
 * @param {import('../p3').BuildingTypeId} type @param {number} cap floor limit @param {ReturnType<typeof stack>} st
 * @param {number} [typicalA] most common above-ground plate of design A: B is slimmer (60% of it) @param {number} [osr] zone OSR in % of floor area (default: the ย.10 value)
 * @returns {{ floors: {index:number,z0:number,z1:number,plate:MultiPoly,area:number}[], footprint: MultiPoly, fireLane: number, cover: number } | null} */
export function tower(env, ring, u, type, cap, st, typicalA, osr) {
  if (!env.slices.length) return null;
  const plot = /** @type {MultiPoly} */ ([[ring]]), A = multiArea(plot), high = env.regime === 'high';
  for (const slice of env.slices.length > 1 ? [env.slices[env.slices.length - 1], env.slices[0]] : [env.slices[0]]) for (let T = Math.max(MIN_PLATE, Math.min(1200, 0.35 * A, typicalA ? 0.6 * typicalA : Infinity)); ; T = Math.max(MIN_PLATE, T * 0.9)) {
    // Place in the top slice first: upper bands can need larger setbacks (low-rise above 9 m), so a rect that only fits the ground stops early.
    // Every size is tried there before the ground slice.
    const rect = place(slice.plate, T, u, env.plane);
    if (rect) {
      // Floors = min(GFA_max / plate, plane limit at the corners, band regions, regime height, intent). d is linear: corners are enough.
      const plate = /** @type {MultiPoly} */ ([[rect]]), top = st.planeTop(st.minD(plate));
      /** @type {{index:number,z0:number,z1:number,plate:MultiPoly,area:number}[]} */ const floors = [];
      /** @type {Map<string, boolean>} */ const fit = new Map();
      const most = Math.min(Math.floor(env.gfaMax / T), cap, MAX_FLOORS);
      for (let k = 0; k < most; k++) {
        const { index, z0, z1 } = st.level(k);
        if (!st.ok(z1) || z1 > top) break;
        const { key, mp } = st.region(z0, z1);
        if (!fit.has(key)) fit.set(key, contains(rect, mp));
        if (!fit.get(key)) break;
        floors.push({ index, z0, z1, plate, area: T });
      }
      const lane = high ? fireLane(plate, plot) : 0;
      if (floors.length && openTest(type, A, floors.length * T, T, lane, osr).pass) return { floors, footprint: plate, fireLane: lane, cover: T };
    }
    if (T <= MIN_PLATE) break;
  }
  return null;
}
