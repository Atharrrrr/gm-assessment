// @ts-check
// FEAT-07: buildable envelope (setbacks per height band + road plane) and floor-area capacity (FAR fill).
// Spec: planning file 04 sections 5-8. Pure geometry: no DOM, never throws.
import { clip } from './geo/clip.js';
import { insetPerEdge } from './geo/capsule.js';
import { roadLine, clipByDistance } from './geo/plane.js';
import { multiArea, ringArea, signedArea } from './geo/polygon.js';
import { lowRiseBands, highRiseBands, highRiseGate } from './rules/applicable.js';
import { params as P } from './rules/bkk-2556-y10.js';

/** @typedef {import('./types').Envelope} Envelope @typedef {import('./types').MultiPoly} MultiPoly @typedef {import('./types').PlaneLine} PlaneLine */
const MAX_FLOORS = 150;
const MIN_AREA = 1; // m2: a plate smaller than this ends the stack
const EPS = 1e-9;
const SNAP_MARGIN = 0.002; // m: clip results snap to a 1 mm grid, so keep 2 mm inside the plane (same idea as the capsule margin)

/** Distance to the far road line. @param {PlaneLine} l @param {import('./types').XY} p */
const dist = (l, p) => l.nx * p[0] + l.ny * p[1] + l.c;

/** Keep d >= dMin for every plane (the stricter road wins). Skip a clip when every vertex already passes (speed-up).
 * @param {MultiPoly} mp @param {PlaneLine[]} planes @param {number} dMin @returns {MultiPoly} */
function above(mp, planes, dMin) {
  for (const plane of planes) {
    if (!mp.length) return mp;
    const pass = mp.every((poly) => poly.every((r) => r.every((p) => dist(plane, p) >= dMin + 1e-6)));
    if (!pass) mp = clipByDistance(mp, plane, dMin);
  }
  return mp;
}

/** Part of mp where plane k is the lowest limit (d_k <= d_j for every other plane j).
 * @param {MultiPoly} mp @param {PlaneLine[]} planes @param {number} k @returns {MultiPoly} */
function controlled(mp, planes, k) {
  const a = planes[k];
  planes.forEach((b, j) => {
    if (j === k || !mp.length) return;
    const nx = b.nx - a.nx, ny = b.ny - a.ny, m = Math.hypot(nx, ny);
    if (m < 1e-9) { if (a.c > b.c) mp = []; return; } // same direction: one plane is always lower
    mp = clipByDistance(mp, { nx: nx / m, ny: ny / m, c: (b.c - a.c) / m }, 0); // d_j - d_k >= 0
  });
  return mp;
}

/** Build the low-rise and high-rise envelopes. Never throws: bad input gives empty, blocked envelopes with a warning.
 * The last slice can pass gfaMax (it is the floor that crosses the FAR line): designs trim it.
 * A null or undefined `show` uses the defaults (it is only a display toggle); a null `ctx` gives blocked envelopes.
 * The site area comes from the ring (CCW, local metres). Frontage is the longest edge of a road (MR33 art 2).
 * FEAT-16b: `roads` lists each road with its own width and edges; without it, `rowM` and `roadEdges` describe one road.
 * Each road edge uses its own road setback and each road has its own height plane (the stricter plane wins).
 * `far` is the zone FAR (default ย.10).
 * @param {{ ring: import('./types').Ring, roadEdges: number[], rowM: number, continuous: boolean,
 *   roads?: { id?: string, rowM: number, edges: number[], continuous?: boolean }[], far?: number,
 *   bonusPct: number, f2f: number, groundF2f: number, parapet: number }} [ctx]
 * @param {{ setbacks?: boolean, plane?: boolean }} [show]
 * @returns {{ low: Envelope, high: Envelope }} */
export function buildEnvelopes(ctx = /** @type {any} */ ({}), show = {}) {
  /** @param {'low'|'high'} regime @param {string} code @param {string} text @param {string} reason @returns {Envelope} */
  const dead = (regime, code, text, reason) => ({ regime, allowed: false, reason, bands: [], solids: [], plane: null,
    slices: [], gfaMax: 0, hDisplay: regime === 'low' ? P.hrHeight : 60, warnings: [{ code, text }] });
  const bad = (/** @type {string} */ code, /** @type {string} */ text, /** @type {string} */ reason) =>
    ({ low: dead('low', code, text, reason), high: dead('high', code, text, reason) });
  try {
    const c = ctx || {}, sh = show || {};
    const useSb = sh.setbacks !== false, usePl = sh.plane !== false;
    const ring = c.ring;
    if (!Array.isArray(ring) || ring.length < 3 || !ring.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])))
      return bad('BAD_RING', 'The plot outline is not valid.', 'The plot outline is not valid.');
    if (!(signedArea(ring) > 0)) return bad('BAD_RING', 'The plot outline must run counter-clockwise.', 'The plot outline is not valid.');
    const okRow = (/** @type {unknown} */ v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
    if (!okRow(c.rowM) || (c.roads || []).some((r) => !okRow(r?.rowM))) return bad('BAD_ROW', 'Enter the width of the road.', 'Enter the width of the road.');
    const A = multiArea([[ring]]);
    const n = ring.length;
    /** @type {{code:string,text:string}[]} */ const common = [];
    const okH = (/** @type {unknown} */ v, /** @type {number} */ d) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d);
    const f2f = okH(c.f2f, 3.0), groundF2f = okH(c.groundF2f, 4.5);
    const parapet = typeof c.parapet === 'number' && Number.isFinite(c.parapet) && c.parapet >= 0 ? c.parapet : 1.2;
    if (f2f !== c.f2f || groundF2f !== c.groundF2f || parapet !== c.parapet)
      common.push({ code: 'BAD_ASSUMPTION', text: 'A floor height was not valid; the default is used.' });
    const bonus = Number.isFinite(c.bonusPct) ? c.bonusPct : 0;

    const len = (/** @type {number} */ i) => Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]);
    const okEdge = (/** @type {number} */ i) => Number.isInteger(i) && i >= 0 && i < n && len(i) > 1e-6;
    const longestOf = (/** @type {number[]} */ es) => es.reduce((b, i) => (b < 0 || len(i) > len(b) ? i : b), -1);
    // One entry per road, widest first (the first is the main road). No road marked: one empty entry keeps the bands defined.
    const given = c.roads?.length ? c.roads : [{ rowM: c.rowM, edges: c.roadEdges || [], continuous: c.continuous }];
    const roadList = given.map((r) => ({ rowM: /** @type {number} */ (r.rowM), continuous: r.continuous === true, edges: [...new Set(r.edges || [])].filter(okEdge) }))
      .filter((r, i, all) => r.edges.length || (i === 0 && all.every((x) => !x.edges.length)))
      .map((r) => ({ ...r, longest: longestOf(r.edges) })).sort((a, b) => b.rowM - a.rowM);
    const roadEdges = [...new Set(roadList.flatMap((r) => r.edges))];
    const edgeRoad = new Map(roadList.flatMap((r, ri) => r.edges.map((i) => /** @type {[number, number]} */ ([i, ri]))));
    const planes = usePl ? roadList.flatMap((r) => (r.longest >= 0 ? [roadLine(ring, r.longest, r.rowM)] : [])) : [];
    const plane = planes[0] ?? null;
    const farCap = (Number.isFinite(c.far) && /** @type {number} */ (c.far) > 0 ? /** @type {number} */ (c.far) : P.far) * (1 + bonus / 100) * A;
    /** @type {Map<string, MultiPoly>} */ const regionCache = new Map();

    const low = run('low', roadList.map((r) => lowRiseBands(r.rowM, { groundF2f, f2f })), Math.min(farCap, P.xlArea - 0.01), P.hrHeight);
    // MR33 gate: the plot qualifies when any one road passes on its own edges. The GFA cap follows the widest road that passes.
    const gates = roadList.map((r) => {
      const cap = Math.min(farCap, P.farHr * A, r.rowM >= P.rowXl ? Infinity : P.gfaXl);
      return { cap, gate: highRiseGate({ rowM: r.rowM, frontageM: r.longest >= 0 ? len(r.longest) : 0, continuous: r.continuous, gfa: cap }) };
    });
    const pass = gates.filter((g) => g.gate.allowed), gate = pass[0]?.gate ?? gates[0].gate;
    const hiCap = pass.length ? pass[0].cap : gates[0].cap; // roads are sorted widest first
    const high = run('high', roadList.map(() => highRiseBands()), hiCap, 0);
    if (!gate.allowed) { high.allowed = false; high.reason = roadEdges.length ? gate.reasons.join(' ') : 'Mark the side of the plot that faces the road.'; }
    if (gate.allowed && !high.solids.length && !high.slices.length) { // gate reasons win when both apply
      high.allowed = false;
      high.reason = 'The setbacks leave no room for a tall building on this plot.';
    }
    return { low, high };

    /** @param {'low'|'high'} regime @param {{z0:number,z1:number,road:number,neighbour:number}[][]} bandList one band list per road
     * @param {number} gfaMax @param {number} top 23 for low, 0 for high (then hDisplay decides) */
    function run(regime, bandList, gfaMax, top) {
      const bands = bandList[0];
      /** @type {Map<string,string>} */ const warn = new Map(common.map((w) => [w.code, w.text]));
      if (!roadEdges.length) warn.set('NO_ROAD', 'Mark the side that faces the road.');
      /** @type {Envelope} */
      const env = { regime, allowed: true, bands: [], solids: [], plane, slices: [], gfaMax, hDisplay: top || 60, warnings: [] };
      if (planes.length) env.planes = planes;
      try {
        const sb = bands.map((b, bi) => ring.map((_, i) => (edgeRoad.has(i) ? bandList[/** @type {number} */ (edgeRoad.get(i))][bi].road : b.neighbour)));
        // Bands with the same setback list share one region (the inset is the slow part).
        const regions = sb.map((d) => {
          const key = useSb ? d.join() : 'all';
          let r = regionCache.get(key);
          if (!r) { r = useSb ? insetPerEdge(ring, d) : [[ring]]; regionCache.set(key, r); }
          return r;
        });
        if (A > 0 && regions.some((r) => !r.length)) warn.set('EMPTY_REGION', 'The setbacks leave no room to build at this height.');
        if (regime === 'low' && regions.every((r) => !r.length)) { env.allowed = false; env.reason = 'The setbacks leave no room to build.'; }

        // Floor capacity (04 section 8). Plate cache: floors in the same bands share one intersection.
        /** @type {Map<string,MultiPoly>} */ const cache = new Map();
        let z = 0, cum = 0;
        for (let k = 0; k < MAX_FLOORS; k++) {
          const z0 = z, z1 = z + (k === 0 ? groundF2f : f2f);
          if (regime === 'low' && z1 >= P.hrHeight) break;
          const idx = bands.flatMap((b, i) => (b.z0 < z1 - EPS && b.z1 > z0 + EPS ? [i] : []));
          const key = idx.join();
          let plate = cache.get(key);
          if (!plate) {
            plate = regions[idx[0]];
            for (const i of idx.slice(1)) plate = plate.length ? clip('intersection', plate, regions[i]) : plate;
            cache.set(key, plate);
          }
          plate = above(plate, planes, (z1 + parapet) / 2 + SNAP_MARGIN);
          const area = multiArea(plate);
          if (area < MIN_AREA) break;
          let counted = area;
          if (regime === 'low' && area >= P.xlArea) {
            counted = P.xlArea - 0.01;
            warn.set('LOW_PLATE_CAP', 'A low-rise floor must stay under 10,000 m²; the designs use part of this floor.');
          }
          env.slices.push({ index: k, z0, z1, plate: copy(plate), area, counted });
          cum += counted; z = z1;
          if (cum >= gfaMax - EPS) { env.farLineZ = z1; break; }
        }
        if (env.farLineZ === undefined) warn.set('ENVELOPE_LIMITS', 'The setbacks and road plane limit the floor area before the FAR does.');
        env.hDisplay = regime === 'low' ? top : Math.max(60, 1.25 * (env.farLineZ ?? z));

        // Solids (04 section 7). Tops are the legal limit surface: the parapet belongs to the building.
        env.bands = bands.map((b, i) => ({ z0: b.z0, z1: Math.min(b.z1, env.hDisplay), setbacks: sb[i] }));
        env.bands.forEach((b, i) => {
          const R = regions[i];
          if (!R.length) return;
          /** @param {MultiPoly} poly @param {number|'plane'} t */
          const add = (poly, t) => { if (multiArea(poly) > 1e-6) env.solids.push({ band: i, poly: copy(poly), z0: b.z0, z1: b.z1, top: t }); };
          if (!planes.length) return add(R, b.z1);
          const Q = above(R, planes, b.z0 / 2 + SNAP_MARGIN);
          add(above(Q, planes, b.z1 / 2 + SNAP_MARGIN), b.z1);
          planes.forEach((pl, k) => { // the sloped top belongs to the plane that is lowest there
            const part = clipByDistance(controlled(Q, planes, k), pl, b.z0 / 2 + SNAP_MARGIN, b.z1 / 2 + SNAP_MARGIN);
            if (multiArea(part) > 1e-6) env.solids.push({ band: i, poly: copy(part), z0: b.z0, z1: b.z1, top: 'plane', ...(k ? { plane: k } : {}) });
          });
        });
      } catch {
        warn.set('ENVELOPE_ERROR', 'The envelope could not be computed for this plot.');
        env.allowed = false; env.reason = 'The envelope could not be computed.';
      }
      env.warnings = [...warn].map(([code, text]) => ({ code, text }));
      return env;
    }
  } catch {
    return bad('ENVELOPE_ERROR', 'The envelope could not be computed for this plot.', 'The envelope could not be computed.');
  }
}

/** @param {MultiPoly} mp @returns {MultiPoly} */
const copy = (mp) => mp.map((poly) => poly.map((r) => r.map((p) => [p[0], p[1]])));

/** Volume of the solids in m3. Sloped top: integral of (2d - z0) dA, and d is linear, so use the area centroid.
 * @param {Envelope} env @param {PlaneLine|null} [plane] */
export function envelopeVolume(env, plane = env.plane) {
  let v = 0;
  for (const s of env.solids) {
    if (s.top !== 'plane') { v += multiArea(s.poly) * (s.top - s.z0); continue; }
    const pl = s.plane ? env.planes?.[s.plane] : plane; // a corner plot has one plane per road
    if (!pl) continue;
    for (const [outer, ...holes] of s.poly) {
      let sd = 0, sa = 0;
      for (const [r, sign] of /** @type {[import('./types').Ring, number][]} */ ([[outer, 1], ...holes.map((h) => [h, -1])])) {
        const [a, cx, cy] = centroid(r);
        sa += sign * a; sd += sign * a * dist(pl, [cx, cy]);
      }
      v += 2 * sd - s.z0 * sa;
    }
  }
  return v;
}

/** Absolute area and centroid of a ring. @param {import('./types').Ring} r @returns {[number, number, number]} */
function centroid(r) {
  let a2 = 0, cx = 0, cy = 0;
  for (let i = 0; i < r.length; i++) {
    const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length];
    const c = x0 * y1 - x1 * y0;
    a2 += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  return a2 === 0 ? [ringArea(r), r[0]?.[0] ?? 0, r[0]?.[1] ?? 0] : [Math.abs(a2) / 2, cx / (3 * a2), cy / (3 * a2)];
}
