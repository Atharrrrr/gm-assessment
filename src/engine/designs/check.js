// @ts-check
// FEAT-09: independent checker. It re-measures every number from design.floors, ctx.ring and the rules.
// It never reads the generator's own figures (far, groundCover, openSpace, pervious, fireLane) except parkingProvided.
import { clip } from '../geo/clip.js';
import { multiArea, minDistToSegment } from '../geo/polygon.js';
import { openSpace, useConditions, parking, eiaFlags } from '../rules/applicable.js';
import { params as P } from '../rules/bkk-2556-y10.js';
import { fireLane, UNIT_M2, NET_RATIO, HOTEL_ROOM_M2 } from './shared.js'; // fireLane: reuse, same lane maths as the generator, on cover re-measured here
import { floorTable } from './table.js';
import { unitsIn } from '../layout/index.js';

/** @typedef {import('../types').Check} Check @typedef {import('../types').Design} Design @typedef {import('../types').Envelope} Envelope */
const TOL = 1e-6, SB_TOL = 0.001;
const fin = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/**
 * @param {Design} design @param {{ low?: Envelope, high?: Envelope }} env
 * @param {{ ring?: import('../types').Ring, roadEdges?: number[], rowM?: number, osrPctGfa?: number, type?: string, nearStationM?: number, zone?: string, parapet?: number, intent?: { mix?: { studio: number, one: number, two: number } } }} ctx
 * @returns {Check[]}
 */
export function checkDesign(design, env, ctx) {
  /** @type {Check[]} */ const out = [];
  /** @param {string} ruleId @param {string} label @param {number} measured @param {number} limit @param {string} unit
   * @param {Check['op']} op @param {boolean|'info'} pass @param {string} [where] */
  const add = (ruleId, label, measured, limit, unit, op, pass, where) => out.push({ ruleId, label, measured: fin(measured), limit: fin(limit), unit, op, pass, ...(where ? { where } : {}) });
  const info = (/** @type {string} */ ruleId, /** @type {string} */ label, m = 0, l = 0, unit = '') => add(ruleId, label, m, l, unit, '>=', 'info');
  try {
    if (!design || !Array.isArray(design.floors)) { info('R-CHECK', 'There is no design to check.'); return out; }
    const e = env && env[design.regime], c = ctx || {}, ring = c.ring;
    const goodRing = Array.isArray(ring) && ring.length >= 3, plot = /** @type {import('../types').MultiPoly} */ (goodRing ? [[ring]] : []);
    const A = multiArea(plot), type = /** @type {import('../p3').BuildingTypeId|undefined} */ (['condo', 'office', 'hotel', 'retail', 'mixed'].includes(/** @type {string} */ (c.type)) ? c.type : undefined);
    const osrPct = typeof c.osrPctGfa === 'number' && Number.isFinite(c.osrPctGfa) && c.osrPctGfa > 0 ? c.osrPctGfa : P.osrPctGfa; // zone OSR (FEAT-17)
    const above = design.floors.filter((f) => f && f.index >= 0 && f.inFar !== false && Array.isArray(f.plate));
    const areas = above.map((f) => multiArea(f.plate)), gfa = Math.round(areas.reduce((s, a) => s + a, 0) * 1e6) / 1e6; // rounded: float noise must not tip a ceil() in the parking rule
    const fno = (/** @type {number} */ i) => `floor ${above[i].index + 1}`;
    // Heights come from the floors (z1), not from ctx.f2f and not from design.heightRoofDeck.
    const height = Math.max(0, ...above.map((f) => fin(f.z1)));

    // 1. FAR
    if (e && Number.isFinite(e.gfaMax) && A > 0) add('R-FAR', `Total floor area within the limit (FAR ${(gfa / A).toFixed(2)} : 1)`, gfa, e.gfaMax, 'm²', '<=', gfa <= e.gfaMax + TOL);
    else info('R-FAR', 'The floor area limit could not be checked because the plot outline or the building envelope is missing.', gfa, 0, 'm²');

    // 2. Regime
    if (design.regime === 'low') {
      const h = height, big = Math.max(gfa, ...areas, 0);
      add('R-HR-DEF', 'Building stays under 23 m (not a tall building)', h, P.hrHeight, 'm', '<=', h < P.hrHeight, h >= P.hrHeight ? 'roof deck' : undefined);
      add('R-XL-DEF', 'Building and every floor stay under 10,000 m² (not extra-large)', big, P.xlArea, 'm²', '<=', big < P.xlArea,
        big >= P.xlArea ? (gfa >= P.xlArea ? 'whole building' : fno(areas.indexOf(big))) : undefined);
    } else {
      const ok = !!(env && env.high && env.high.allowed);
      add('R-HR-DEF', 'A tall building is allowed on this plot', ok ? 1 : 0, 1, '', '==', ok);
    }

    // 3. Setbacks: every band the floor touches must be respected on every plot edge
    const dists = new Map(), roads = new Set(c.roadEdges || []);
    /** @param {import('../types').MultiPoly} plate */
    const edgeDists = (plate) => {
      let d = dists.get(plate);
      if (!d) { d = /** @type {number[]} */ ((/** @type {import('../types').Ring} */ (ring)).map((p, i, r) => minDistToSegment(plate, p, r[(i + 1) % r.length]))); dists.set(plate, d); }
      return d;
    };
    if (goodRing && e && Array.isArray(e.bands) && e.bands.length) {
      const last = e.bands.length - 1;
      const worst = { road: /** @type {any} */ (null), nb: /** @type {any} */ (null), all: /** @type {any} */ (null) };
      above.forEach((f, k) => {
        if (!areas[k]) return;
        const d = edgeDists(f.plate);
        e.bands.forEach((b, bi) => {
          const top = e.regime === 'high' && bi === last ? Infinity : b.z1; // the tall regime has no top
          if (!(b.z0 < f.z1 - 1e-9 && top > f.z0 + 1e-9)) return;
          d.forEach((dist, i) => {
            const s = fin(b.setbacks[i]), m = dist - s, slot = e.regime === 'high' ? 'all' : roads.has(i) ? 'road' : 'nb';
            if (!worst[slot] || m < worst[slot].m) worst[slot] = { m, dist, s, where: `${fno(k)}, plot side ${i + 1}` };
          });
        });
      });
      if (e.regime === 'high') for (const f of design.floors) if (f.index < 0 && multiArea(f.plate) > 0) edgeDists(f.plate).forEach((dist, i) => { // MR33 art 4: below ground too
        if (!worst.all || dist - P.sbHr < worst.all.m) worst.all = { m: dist - P.sbHr, dist, s: P.sbHr, where: `basement ${-f.index}, plot side ${i + 1}` };
      });
      const row = (/** @type {string} */ id, /** @type {string} */ label, /** @type {any} */ w, /** @type {string} */ none) => {
        if (!w) return info(id, none);
        const pass = w.dist >= w.s - SB_TOL;
        add(id, label, w.dist, w.s, 'm', '>=', pass, pass ? undefined : w.where);
      };
      if (e.regime === 'high') row('R-SB-HR', 'Gap between the building and every plot edge (tall building, 6 m)', worst.all, 'No floor to check for the setback.');
      else {
        row('R-SB-ROAD', 'Gap between the building and the road side of the plot', worst.road, 'No road side is marked, so the road setback was not checked.');
        row('R-CLEAR', 'Gap between the building and the neighbours', worst.nb, 'No neighbour side to check.');
      }
    } else info('R-SB-ROAD', 'The setbacks could not be checked because the plot outline or the building envelope is missing.');

    // 4. Road plane: every vertex must be low enough (the plane is linear, so vertices are enough)
    const pls = e ? (e.planes?.length ? e.planes : e.plane ? [e.plane] : []) : []; // one plane per road on a corner plot
    if (!pls.length) info('R-PLANE', 'No road height limit applies (no road side is marked).');
    else {
      const parapet = typeof c.parapet === 'number' && Number.isFinite(c.parapet) && c.parapet >= 0 ? c.parapet : 1.2;
      let w = /** @type {any} */ (null);
      above.forEach((f, k) => {
        const dmin = Math.min(...pls.flatMap((pl) => f.plate.flatMap((p) => p[0]).map(([x, y]) => pl.nx * x + pl.ny * y + pl.c))), top = f.z1 + parapet;
        if (Number.isFinite(dmin) && (!w || 2 * dmin - top < w.m)) w = { m: 2 * dmin - top, allowed: 2 * dmin, top, where: fno(k) };
      });
      if (!w) info('R-PLANE', 'No floor to check for the road height limit.');
      else add('R-PLANE', 'Building stays under the road height limit (2 × distance to the far side of the road)', w.allowed, w.top, 'm', '>=', w.m >= -TOL, w.m >= -TOL ? undefined : w.where);
    }

    // Ground cover: union of the above-ground plates (shared plate objects skip the union)
    const cover = A > 0 && above.length ? (new Set(above.map((f) => f.plate))).size === 1 ? above[0].plate : clip('union', above[0].plate, ...above.slice(1).map((f) => f.plate)) : [];
    if (A > 0 && above.length) {
      const out0 = multiArea(clip('difference', cover, plot));
      let where;
      if (out0 > 0.01) { let m = 0; above.forEach((f, k) => { const o = multiArea(clip('difference', f.plate, plot)); if (o > m) { m = o; where = fno(k); } }); }
      add('R-SITE-DEF', 'Building stays inside the plot', out0, 0.01, 'm²', '<=', out0 <= 0.01, where);
    } else info('R-SITE-DEF', 'The building position could not be checked against the plot.');

    // 5-7. Open space, planted space, fire lane
    if (A > 0 && type) {
      const cArea = multiArea(cover);
      if (above.length && !(cArea > 0)) info('R-OSR', 'The open space could not be measured.');
      else {
        const O = A - cArea, os = openSpace(type, A, gfa, osrPct), hr = design.regime === 'high';
        add(os.fromGfa ? 'R-OSR' : hr ? 'R-OPEN-HR' : 'R-OPEN-LR', `Open space is large enough (${os.pctOfSite.toFixed(0)}% of the plot)`, O, os.requiredM2, 'm²', '>=', O >= os.requiredM2 - TOL);
        const lane = hr ? fireLane(cover, plot) : 0;
        add('R-PERV', 'At least half of the open space is planted (soft ground, not fire lane)', O - lane, 0.5 * O, 'm²', '>=', O - lane >= 0.5 * O - TOL);
        if (hr) info('R-FIRELANE', `A 6 m fire-engine lane runs round the building (${Math.round(lane)} m²). It is not counted as planted.`, lane, 0, 'm²');
        else info('R-FIRELANE', 'No fire-engine lane is needed for a low-rise building.');
      }
    } else info('R-OSR', 'The open space could not be checked because the plot outline or the building type is missing.');

    // 8-10. Use, parking, EIA (information from the rules)
    // Units and rooms are re-derived from the floors, not read from design.mix or design.rooms.
    const net = NET_RATIO * above.reduce((t, f, k) => t + (f.index >= 1 && (f.use === 'residential' || f.use === 'hotel') ? areas[k] : 0), 0);
    const m = /** @type {any} */ (c).intent?.mix, mix = m && ['studio', 'one', 'two'].every((k) => Number.isFinite(m[k]) && m[k] >= 0) && Math.abs(m.studio + m.one + m.two - 100) < 0.01 ? m : { studio: 20, one: 50, two: 30 };
    // FEAT-33: with floor plans, count the rooms that are drawn.
    const drawn = design.layout ? unitsIn(design.layout) : null;
    const units = drawn && (type === 'condo' || type === 'mixed') ? drawn.map((x) => ({ count: 1, areaM2: x.area })) : type === 'condo' || type === 'mixed' ? /** @type {const} */ (['studio', 'one', 'two']).map((k) => ({ count: Math.floor((net * mix[k] / 100) / UNIT_M2[k]), areaM2: UNIT_M2[k] })) : [];
    const rooms = type === 'hotel' ? drawn ? drawn.length : Math.floor(net / HOTEL_ROOM_M2) : undefined;
    if (type) {
      // Retail podium (mixed: the ground floor, A) is measured from the floors with use 'retail'.
      const retailM2 = above.reduce((t, f, k) => t + (f.use === 'retail' ? areas[k] : 0), 0);
      for (const u of useConditions({ type, zone: c.zone, gfa, rooms, rowM: c.rowM, nearStationM: c.nearStationM, retailM2: type === 'mixed' ? retailM2 : undefined })) {
        const gate = u.pass === 'info' && !u.unchecked ? 0 : fin(u.size);
        add(u.ruleId, u.text, gate, fin(u.limit), u.unit === 'rooms' ? 'rooms' : u.unit || '', '<=', u.pass); // unchecked rows stay 'info', never a pass
      }
      const top = height, pk = parking({ type, gfa, heightM: top, rooms, units }), req = pk.required;
      if (pk.checked === false) info(`R-PARK-${type.toUpperCase()}`, pk.basis);
      else {
        if (type === 'mixed') info('R-PARK-RETAIL', 'Parking for the shop part is not checked (the shop parking class is not known).');
        add(type === 'mixed' ? 'R-PARK-CONDO' : `R-PARK-${type.toUpperCase()}`, 'Enough car parking spaces', fin(design.parkingProvided), req, 'cars', '>=', fin(design.parkingProvided) >= req);
      }
      for (const f of eiaFlags({ type, units, gfa, heightM: top, rooms })) add('R-EIA', f.text, 0, 0, '', '>=', 'info');
    } else info('R-USE', 'The use and parking rules could not be checked because the building type is missing.');

    // 11. Accounting: floors, table and the stated total must agree
    const tg = floorTable(design).gfa, g0 = fin(design.gfa);
    add('R-FA-DEF', 'Floor areas add up to the stated total', gfa, g0, 'm²', '==', Math.abs(gfa - g0) <= 0.5);
    add('R-FA-DEF', 'Floor table adds up to the stated total', tg, g0, 'm²', '==', Math.abs(tg - g0) <= 0.5);
  } catch {
    info('R-CHECK', 'The checks could not be completed.');
  }
  return out;
}

/** Set design.checks on every design.
 * @param {Design[]} designs @param {any} env @param {any} ctx @returns {Design[]} */
export function checkAll(designs, env, ctx) {
  if (!Array.isArray(designs)) return [];
  for (const d of designs) if (d) d.checks = checkDesign(d, env, ctx);
  return designs;
}
