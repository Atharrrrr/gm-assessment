// @ts-check
// FEAT-08: design A, higher floor area (terraced). Spec: planning file 04 section 10 A.
import { clip } from '../geo/clip.js';
import { erode } from '../geo/capsule.js';
import { multiArea } from '../geo/polygon.js';
import { MAX_FLOORS, stack } from './plates.js';
import { bbox, outline, shrinkTo, fireLane, openTest } from './shared.js';
import { keepInside, squareUp } from './shape.js';

/** @typedef {import('../types').MultiPoly} MultiPoly @typedef {import('../types').Envelope} Envelope */
const MIN_TOP = 150, MIN_FOOT = Math.PI * 9;
const MIN_HIGH = 180; // FEAT-32, A: two stairs, a fire lift and a corridor leave no useful rooms on a smaller tall-building floor
const TIER = 3; // FEAT-32: terraces step back every 3 floors (A), so floors repeat and the cores and walls line up

/** Floors for footprint F, from the band regions and the road plane. Floor 0 is the lobby.
 * The last floor is trimmed so the GFA stays within gfaMax.
 * @param {Envelope} env @param {ReturnType<typeof stack>} st @param {MultiPoly} F @param {number} cap floor limit
 * @param {boolean} open drop parts under 6 m wide */
function floorsFor(env, st, F, cap, open) {
  /** @type {{index:number,z0:number,z1:number,plate:MultiPoly,area:number}[]} */ const floors = [];
  /** @type {Map<string, MultiPoly>} */ const byKey = new Map();
  /** @type {Map<string, MultiPoly>} */ const opened = new Map(); // one opening per shared plate
  let gfa = 0, key0 = '';
  for (let k = 0; k < Math.min(cap, MAX_FLOORS); k++) {
    const { index, z0, z1 } = st.level(k);
    if (!st.ok(z1)) break;
    const { key, mp } = st.region(z0, z1);
    if (k === 0) key0 = key; // F already sits inside the ground region
    let base = byKey.get(key);
    if (!base) byKey.set(key, base = key === key0 ? F : clip('intersection', F, mp));
    let plate = st.cut(base, open ? st.level(k - (k % TIER) + TIER - 1).z1 : z1);
    let a = multiArea(plate);
    if (a < 1) break;
    const last = gfa + a > env.gfaMax;
    if (last) { // the search (open = false) only needs the area, so it skips the slow trim
      if (open) plate = shrinkTo(plate, env.gfaMax - gfa);
      a = open ? multiArea(plate) : env.gfaMax - gfa;
      if (a < MIN_TOP) break;
    }
    if (open) { // trim first (fast), then open: the area only gets smaller
      const id = key + JSON.stringify(plate);
      if (!opened.has(id)) opened.set(id, keepInside(squareUp(plate), mp));
      plate = /** @type {MultiPoly} */ (opened.get(id));
      a = multiArea(plate);
      if (a < 1) break;
    }
    floors.push({ index, z0, z1, plate, area: a });
    gfa += a;
    if (last) break;
  }
  return { floors, gfa };
}

/** @param {Envelope} env @param {import('../types').Ring} ring @param {import('../p3').BuildingTypeId} type @param {number} cap @param {ReturnType<typeof stack>} st
 * @param {number} [osr] zone OSR in % of floor area (default: the ย.10 value) @param {(F: MultiPoly) => MultiPoly|null} [shape] FEAT-32: change the footprint (an open court) @param {number} [erosion] smallest erosion (m)
 * @returns {{ floors: ReturnType<typeof floorsFor>['floors'], footprint: MultiPoly, fireLane: number, cover: number } | null} */
export function terraced(env, ring, type, cap, st, osr, shape, erosion = 0) {
  if (!env.slices.length) return null;
  const plot = /** @type {MultiPoly} */ ([[ring]]), A = multiArea(plot), ground = env.slices[0].plate;
  const high = env.regime === 'high';
  /** @type {Map<number, {F: MultiPoly, lane: number, done?: boolean}>} */ const memo = new Map();
  /** @param {number} d @param {boolean} open */
  const run = (d, open) => {
    let m = memo.get(d); // the final run reuses the footprint and fire lane of the search run
    if (!m) memo.set(d, m = { F: d > 0 ? erode(ground, d) : ground, lane: NaN });
    // polygon-clipping can fail (empty result) when edges coincide exactly, for example at 45 degrees: nudge once
    if (!m.F.length && d > 0) m.F = erode(ground, d + 0.0007);
    if (shape && !m.done) { m.done = true; m.F = shape(m.F) ?? []; }
    const F = m.F;
    if (multiArea(F) < MIN_FOOT) return null; // too small to hold a 6 m circle: the opening would remove it ("too much erosion")
    const r = floorsFor(env, st, F, cap, open);
    if (!r.floors.length) return null;
    const ps = [...new Set(r.floors.map((f) => f.plate))], fp = open ? clip('union', ps[0], ...ps.slice(1)) : F;
    const cover = multiArea(fp);
    let t = openTest(type, A, r.gfa, cover, 0, osr), lane = 0;
    if (high && t.enough) { lane = m.lane = Number.isNaN(m.lane) ? fireLane(F, plot) : m.lane; t = openTest(type, A, r.gfa, cover, lane, osr); } // the lane is slow: skip it when open space fails
    return { ...r, footprint: fp, cover, fireLane: lane, t, slope: outline(F), fa: multiArea(F), g: t.enough ? Math.min(t.open - t.required, 0.5 * t.open - lane) : t.open - t.required };
  };
  // Search for the smallest erosion distance that passes: Newton then secant steps inside a bracket, 15 steps at most,
  // stop at 1 cm. An empty footprint counts as "too much". Each step is one polygon erosion, so bisection is too slow.
  const [x0, y0, x1, y1] = bbox(ground);
  let lo = erosion, hi = Math.min(x1 - x0, y1 - y0) / 2;
  const tol = Math.max(0.5, 0.003 * A), r0 = run(lo, false); // stop when the margin is under 0.3% of the plot
  let found = !!r0 && r0.g >= 0; // a run that passed is known
  if (found) hi = lo;
  else {
    // Newton steps: the margin grows by about the outline length per metre. A step outside the bracket is bisected.
    let pd = lo, pg = r0 ? r0.g : NaN, ps = r0 ? r0.slope : outline(ground);
    for (let i = 0; i < 10 && hi - lo > 0.01; i++) {
      let d = pd + (tol / 2 - pg) / ps; // aim a little past the root so the step lands on the passing side
      if (d <= lo + 0.01) d = lo + 0.01; // a tiny step: just move past the failing distance
      if (!(d < hi - 0.002)) d = (lo + hi) / 2; // out of the bracket (or NaN): bisect
      const r = run(d, false);
      // Near the smallest footprint the margin grows at most about as fast as the area falls. If it cannot reach 0 before the footprint is gone, stop.
      if (r && r.g < 0 && r.fa < 3 * MIN_FOOT && r.g + 1.5 * (r.fa - MIN_FOOT) < 0) return null;
      pd = d; pg = r ? r.g : NaN; ps = r ? r.slope : ps;
      if (!r || r.g >= 0) { hi = d; found ||= !!r; if (r && r.g < tol) break; } else lo = d;
    }
  }
  if (!found) return null;
  // Final run with the 6 m opening. Opening can change the numbers a little, so step out in 25 cm steps if needed.
  for (let k = 0; k < 4; k++) {
    const r = run(hi + 0.25 * k, true);
    if (r?.t.pass) return high && r.floors[0].area < MIN_HIGH ? null : r;
  }
  return null;
}
