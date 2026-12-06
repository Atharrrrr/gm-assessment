// @ts-check
// FEAT-08: design generators. buildDesigns(env, ctx) gives design A (terraced), B (slender tower) and C (twin towers).
// Never throws: bad input falls back to defaults and adds a warning.
import { erode } from '../geo/capsule.js';
import { multiArea } from '../geo/polygon.js';
import { parking, openSpace } from '../rules/applicable.js';
import { terraced } from './terraced.js';
import { tower } from './tower.js';
import { twin, GAP } from './twin.js';
import { stack } from './plates.js';
import { UNIT_M2, NET_RATIO, HOTEL_ROOM_M2 } from './shared.js';
import { params as P } from '../rules/bkk-2556-y10.js';
import { zoneDef, capTier, STATION_M } from '../rules/zones.js';

/** @typedef {import('../types').Design} Design @typedef {import('../types').MultiPoly} MultiPoly @typedef {import('../types').Envelope} Envelope */
const NET = NET_RATIO, SIZE = UNIT_M2, ROOM = HOTEL_ROOM_M2, CAR = 30, MAX_LEVELS = 5, TYPES = ['condo', 'office', 'hotel', 'retail', 'mixed'];
const MIX = { studio: 20, one: 50, two: 30 };
const USE = /** @type {const} */ ({ condo: 'residential', office: 'office', hotel: 'hotel', retail: 'retail', mixed: 'residential' });

/** @param {Envelope|undefined} e */
const usable = (e) => !!e && Array.isArray(e.slices) && e.slices.length > 0;

/**
 * @param {{ low: Envelope, high: Envelope }} env
 * @param {{ ring: import('../types').Ring, roadEdges?: number[], rowM?: number, type?: string,
 *   intent?: { floors?: number, mix?: {studio:number,one:number,two:number}, parking?: string },
 *   f2f?: number, groundF2f?: number, parapet?: number, nearStationM?: number, osrPctGfa?: number, zone?: string }} ctx
 * @returns {{ designs: Design[], warnings: {code: string, text: string}[] }} */
export function buildDesigns(env, ctx) {
  /** @type {{code:string,text:string}[]} */ const warnings = [];
  /** @type {Design[]} */ const designs = [];
  const warn = (/** @type {string} */ code, /** @type {string} */ text) => warnings.push({ code, text });
  try {
    const c = ctx || /** @type {any} */ ({}), intent = c.intent || {};
    const ring = c.ring;
    if (!Array.isArray(ring) || ring.length < 3 || !ring.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) || !(multiArea([[ring]]) > 0)) {
      warn('BAD_RING', 'The plot outline is not valid, so no design was made.');
      return { designs, warnings };
    }
    if (!env || (!usable(env.low) && !usable(env.high))) {
      warn('NO_ENVELOPE', 'The setbacks leave no room to build, so no design was made.');
      return { designs, warnings };
    }
    /** @type {import('../p3').BuildingTypeId} */
    let type = 'condo';
    if (TYPES.includes(/** @type {string} */ (c.type))) type = /** @type {any} */ (c.type); else warn('BAD_TYPE', 'The building type is not valid. A condo is used.');
    let mix = MIX;
    const m = intent.mix;
    if (m && ['studio', 'one', 'two'].every((k) => Number.isFinite(m[k]) && m[k] >= 0) && Math.abs(m.studio + m.one + m.two - 100) < 0.01) mix = m;
    else if (m !== undefined) warn('BAD_MIX', 'The unit mix does not add up to 100 percent. The mix 20 / 50 / 30 is used.');
    let basement = true;
    if (intent.parking === 'none') basement = false;
    else if (intent.parking !== undefined && intent.parking !== 'basement') warn('BAD_PARKING', 'The parking choice is not valid. A basement is used.');
    let cap = Infinity;
    if (Number.isInteger(intent.floors) && /** @type {number} */ (intent.floors) > 0) cap = /** @type {number} */ (intent.floors);
    else if (intent.floors !== undefined && intent.floors !== null) warn('BAD_FLOORS', 'The number of floors is not valid. It is ignored.');

    // Each design tries the high regime first, then the low regime (legal when the tall building does not fit).
    const regimes = [env.high, env.low].filter((x) => x && x.allowed && usable(x));
    if (!regimes.length) {
      warn('NOT_ALLOWED', 'No building is allowed on this plot with these settings, so no design was made.');
      return { designs, warnings };
    }
    // Longest road edge sets the tower direction; with no road, the longest plot edge does.
    const n = ring.length, len = (/** @type {number} */ i) => Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]);
    const idx = ring.map((_, i) => i), roads = (c.roadEdges || []).filter((/** @type {number} */ i) => idx.includes(i));
    const side = (roads.length ? roads : idx).reduce((/** @type {number} */ b, /** @type {number} */ i) => (len(i) > len(b) ? i : b));
    const L = len(side) || 1, u = /** @type {[number, number]} */ ([(ring[(side + 1) % n][0] - ring[side][0]) / L, (ring[(side + 1) % n][1] - ring[side][1]) / L]);

    const plotLevel = multiArea(erode([[ring]], 1));
    // Same rules and defaults as envelope.js, so the floors match its bands.
    const okH = (/** @type {unknown} */ v, /** @type {number} */ dflt) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : dflt);
    const f2f = okH(c.f2f, 3.0), groundF2f = okH(c.groundF2f, 4.5);
    const parapet = typeof c.parapet === 'number' && Number.isFinite(c.parapet) && c.parapet >= 0 ? c.parapet : 1.2;
    if (f2f !== c.f2f || groundF2f !== c.groundF2f || parapet !== c.parapet) warn('BAD_ASSUMPTION', 'A floor height was not valid; the default is used.');
    const A = multiArea([[ring]]);
    // Plan art 17: a big office or hotel needs a wide road or a station nearby (unknown station distance counts as not near).
    // FEAT-23/27: the size limit comes from the zone use rule for this road and station (tiers in rules/zones.js).
    const capT = capTier(zoneDef(c.zone ?? 'ย.10')?.useRules[type === 'mixed' ? 'condo' : type], { rowM: c.rowM, nearStationM: c.nearStationM });
    const useCap = !!capT, capOver = capT ? capT.over : Infinity;

    /** @param {'A'|'B'|'C'} key @param {string} name @param {NonNullable<ReturnType<typeof terraced>>} r */
    const finish = (key, name, r, /** @type {Envelope} */ e, /** @type {boolean} */ fellBack, /** @type {boolean} */ capped, /** @type {boolean} */ slim) => {
      const groundA = multiArea(e.slices[0].plate);
      const gfa = r.floors.reduce((s, f) => s + f.area, 0), top = r.floors[r.floors.length - 1].z1;
      const net = NET * r.floors.filter((f) => f.index > 0).reduce((s, f) => s + f.area, 0);
      const counts = { studio: 0, one: 0, two: 0 };
      let units = 0, rooms;
      if (type === 'condo' || type === 'mixed') {
        for (const k of /** @type {const} */ (['studio', 'one', 'two'])) counts[k] = Math.floor((net * mix[k] / 100) / SIZE[k]);
        units = counts.studio + counts.one + counts.two;
      } else if (type === 'hotel') units = rooms = Math.floor(net / ROOM);
      const required = parking({ type, gfa, heightM: top, rooms, units: [
        { count: counts.studio, areaM2: SIZE.studio }, { count: counts.one, areaM2: SIZE.one }, { count: counts.two, areaM2: SIZE.two }] }).required;
      const perLevel = Math.floor(plotLevel / CAR);
      const levels = basement && required > 0 && perLevel > 0 ? Math.min(MAX_LEVELS, Math.ceil(required / perLevel)) : 0;
      const bPlate = /** @type {MultiPoly} */ (erode([[ring]], 1));
      const floors = [...r.floors.map((f) => ({ ...f, use: /** @type {'lobby'|'residential'|'office'|'hotel'|'retail'} */ (f.index === 0 ? (type === 'retail' || type === 'mixed' ? 'retail' : 'lobby') : USE[type]), inFar: true })),
        ...Array.from({ length: levels }, (_, i) => ({ index: -(i + 1), z0: -(i + 1) * f2f, z1: -i * f2f, plate: bPlate, area: plotLevel, use: /** @type {'basement'} */ ('basement'), inFar: false }))];
      const t = r.cover, open = A - t, req = Math.max(0, required);
      /** @type {{code:string,text:string,v?:Record<string,number|string>}[]} */
      const notes = [
        { code: 'NET_TO_GROSS', text: 'Net sellable area is 75% of the floor area above the ground floor.' },
        { code: 'UNIT_SIZES', text: `Unit sizes: studio ${SIZE.studio} m², one-bed ${SIZE.one} m², two-bed ${SIZE.two} m²; a hotel room is ${ROOM} m².`, v: { studio: SIZE.studio, one: SIZE.one, two: SIZE.two, room: ROOM } },
        { code: 'CAR_AREA', text: `Each car needs ${CAR} m² of basement floor.`, v: { car: CAR } },
        { code: 'BASEMENT_NOT_IN_FAR', text: 'Assumption: basement parking is not counted in floor area (FAR).' }];
      if (r.fireLane > 0) notes.push({ code: 'FIRE_LANE', text: 'The 6 m fire lane round the building is not counted as planted (pervious) area.' });
      if (basement && perLevel === 0) notes.push({ code: 'NO_BASEMENT', text: 'The plot is too small for a basement car park.' });
      else if (basement && levels === MAX_LEVELS && levels * perLevel < req) notes.push({ code: 'PARKING_SHORT', text: `Five basement levels give ${levels * perLevel} cars. ${req} are needed.`, v: { n: levels * perLevel, need: req } });
      if (slim) notes.push({ code: 'B_SLIM', text: "Option B uses a slimmer tower (about 60% of option A's floor plate), set further back from the road, to leave more open ground." });
      if (key === 'C') notes.push({ code: 'C_TWIN', text: `Option C splits the footprint into two slender towers, ${GAP} m apart. Assumption: no rule for the gap between two buildings on one plot was found. 6 m matches the fire lane and is more than the 4 m of clear space the law needs.`, v: { gap: GAP } });
      if (capped) notes.push({ code: 'USE_CAP', text: capT && capT.banned ? `In this zone a ${type === 'hotel' ? 'hotel' : 'building of this use'} can have at most ${capOver.toLocaleString('en')} ${type === 'hotel' ? 'rooms' : 'm²'}.` : `On a road narrower than ${capT?.minRowM} m with no station within ${STATION_M} m, ${type === 'hotel' ? `a hotel can have at most ${capOver} rooms.` : `this building can have at most ${capOver.toLocaleString('en')} m² of floor area.`}`, v: { road: capT?.minRowM ?? 0, stn: STATION_M, type, max: capOver } });
      if (fellBack) notes.push({ code: 'HIGH_RISE_DOES_NOT_FIT', text: 'A tall building does not fit here: its 6 m fire lane leaves too little planted space. This design is low-rise (under 23 m).' });
      if (key === 'A' && r.fireLane > 0 && t < 0.5 * groundA) notes.push({ code: 'FIRE_LANE_BINDS', text: 'The 6 m fire lane must stay unplanted, so the building footprint is smaller to keep half the open space planted.' });
      /** @type {Design} */
      const d = { key, name, regime: e.regime, floors, gfa, far: gfa / A, heightRoofDeck: top, heightTop: top + parapet,
        groundCover: t, openSpace: open, pervious: open - r.fireLane, units, parkingRequired: required,
        parkingProvided: Math.min(required, levels * perLevel), basementLevels: levels, checks: [], plans: [],
        footprint: r.footprint, fireLane: r.fireLane, openRequired: 0, notes };
      d.openRequired = openSpace(type, A, gfa, ctx.osrPctGfa).requiredM2;
      if (type === 'condo' || type === 'mixed') d.mix = counts;
      if (rooms !== undefined) d.rooms = rooms;
      return d;
    };
    /** @param {'A'|'B'|'C'} key @param {string} name @param {(e: Envelope, st: ReturnType<typeof stack>) => ReturnType<typeof terraced>} make @param {boolean} [slim] */
    const build = (key, name, make, slim = false) => {
      for (const [i, e0] of regimes.entries()) {
        const st = stack(e0, groundF2f, f2f, parapet);
        // Use cap: office GFA <= 10,000 m2; hotel rooms <= 80. Floors are trimmed from the top by lowering the floor-area limit.
        let gm = useCap && type !== 'hotel' ? capOver : Infinity, e = { ...e0, gfaMax: Math.min(e0.gfaMax, gm) };
        let r = make(e, st);
        for (let k = 0; useCap && type === 'hotel' && r && k < 6; k++) {
          const rooms = Math.floor(NET * r.floors.filter((f) => f.index > 0).reduce((t, f) => t + f.area, 0) / ROOM);
          if (rooms <= capOver) break;
          e = { ...e, gfaMax: r.floors.reduce((t, f) => t + f.area, 0) - Math.ceil(((rooms - capOver) * ROOM) / NET) - 1 }; // from the real GFA, not the limit
          r = make(e, st);
        }
        if (r) return designs.push(finish(key, name, r, e0, i > 0 && e0.regime === 'low' && regimes[0].regime === 'high', useCap, slim));
      }
      return warn(`NO_DESIGN_${key}`, key === 'A' ? 'No terraced design fits the open space and planted area rules on this plot.'
        : key === 'B' ? 'A slender tower of at least 300 m² per floor does not fit this plot with the open space and planted area rules.'
        : `Two towers of at least 300 m² per floor, ${GAP} m apart, do not fit this plot with the open space and planted area rules.`);
    };
    build('A', 'Higher floor area (terraced)', (e, st) => terraced(e, ring, type, cap, st, ctx.osrPctGfa));
    // B is the slimmer option: its plate is about 60% of A's typical (most common) above-ground plate.
    const dA = designs.find((d) => d.key === 'A'), counts = new Map();
    for (const f of dA ? dA.floors.filter((x) => x.index >= 0) : []) counts.set(Math.round(f.area), (counts.get(Math.round(f.area)) || 0) + 1);
    const typicalA = [...counts].sort((p, q) => q[1] - p[1] || q[0] - p[0])[0]?.[0];
    build('B', 'Conservative (slender tower)', (e, st) => tower(e, ring, u, type, cap, st, typicalA, ctx.osrPctGfa), !!typicalA);
    build('C', 'Twin towers', (e, st) => twin(e, ring, u, type, cap, st, ctx.osrPctGfa));
  } catch {
    warn('DESIGN_ERROR', 'The designs could not be computed for this plot.');
    designs.length = 0;
  }
  return { designs, warnings };
}
