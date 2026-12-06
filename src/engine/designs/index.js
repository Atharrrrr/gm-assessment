// @ts-check
// FEAT-08: design generators. buildDesigns(env, ctx) gives design A (terraced) and design B (slender tower).
// Never throws: bad input falls back to defaults and adds a warning.
import { erode } from '../geo/capsule.js';
import { multiArea } from '../geo/polygon.js';
import { parking, openSpace } from '../rules/applicable.js';
import { terraced } from './terraced.js';
import { tower } from './tower.js';
import { stack } from './plates.js';

/** @typedef {import('../types').Design} Design @typedef {import('../types').MultiPoly} MultiPoly @typedef {import('../types').Envelope} Envelope */
const NET = 0.75, SIZE = { studio: 28, one: 38, two: 62 }, ROOM = 34, CAR = 30, MAX_LEVELS = 5, TYPES = ['condo', 'office', 'hotel'];
const MIX = { studio: 20, one: 50, two: 30 };
const USE = /** @type {const} */ ({ condo: 'residential', office: 'office', hotel: 'hotel' });

/** @param {Envelope|undefined} e */
const usable = (e) => !!e && Array.isArray(e.slices) && e.slices.length > 0;

/**
 * @param {{ low: Envelope, high: Envelope }} env
 * @param {{ ring: import('../types').Ring, roadEdges?: number[], rowM?: number, type?: string,
 *   intent?: { floors?: number, mix?: {studio:number,one:number,two:number}, parking?: string },
 *   f2f?: number, groundF2f?: number, parapet?: number }} ctx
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
    /** @type {'condo'|'office'|'hotel'} */
    let type = 'condo';
    if (TYPES.includes(/** @type {string} */ (c.type))) type = /** @type {'condo'|'office'|'hotel'} */ (c.type); else warn('BAD_TYPE', 'The building type is not valid. A condo is used.');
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

    /** @param {'A'|'B'} key @param {string} name @param {NonNullable<ReturnType<typeof terraced>>} r */
    const finish = (key, name, r, /** @type {Envelope} */ e, /** @type {boolean} */ fellBack) => {
      const groundA = multiArea(e.slices[0].plate);
      const gfa = r.floors.reduce((s, f) => s + f.area, 0), top = r.floors[r.floors.length - 1].z1;
      const net = NET * r.floors.filter((f) => f.index > 0).reduce((s, f) => s + f.area, 0);
      const counts = { studio: 0, one: 0, two: 0 };
      let units = 0, rooms;
      if (type === 'condo') {
        for (const k of /** @type {const} */ (['studio', 'one', 'two'])) counts[k] = Math.floor((net * mix[k] / 100) / SIZE[k]);
        units = counts.studio + counts.one + counts.two;
      } else if (type === 'hotel') units = rooms = Math.floor(net / ROOM);
      const required = parking({ type, gfa, heightM: top, rooms, units: [
        { count: counts.studio, areaM2: SIZE.studio }, { count: counts.one, areaM2: SIZE.one }, { count: counts.two, areaM2: SIZE.two }] }).required;
      const perLevel = Math.floor(plotLevel / CAR);
      const levels = basement && required > 0 && perLevel > 0 ? Math.min(MAX_LEVELS, Math.ceil(required / perLevel)) : 0;
      const bPlate = /** @type {MultiPoly} */ (erode([[ring]], 1));
      const floors = [...r.floors.map((f) => ({ ...f, use: /** @type {'lobby'|'residential'|'office'|'hotel'} */ (f.index === 0 ? 'lobby' : USE[type]), inFar: true })),
        ...Array.from({ length: levels }, (_, i) => ({ index: -(i + 1), z0: -(i + 1) * f2f, z1: -i * f2f, plate: bPlate, area: plotLevel, use: /** @type {'basement'} */ ('basement'), inFar: false }))];
      const t = r.cover, open = A - t, req = Math.max(0, required);
      /** @type {{code:string,text:string}[]} */
      const notes = [
        { code: 'NET_TO_GROSS', text: 'Net sellable area is 75% of the floor area above the ground floor.' },
        { code: 'UNIT_SIZES', text: `Unit sizes: studio ${SIZE.studio} m², one-bed ${SIZE.one} m², two-bed ${SIZE.two} m²; a hotel room is ${ROOM} m².` },
        { code: 'CAR_AREA', text: `Each car needs ${CAR} m² of basement floor.` },
        { code: 'BASEMENT_NOT_IN_FAR', text: 'Assumption: basement parking is not counted in floor area (FAR).' }];
      if (r.fireLane > 0) notes.push({ code: 'FIRE_LANE', text: 'The 6 m fire lane round the building is not counted as planted (pervious) area.' });
      if (basement && perLevel === 0) notes.push({ code: 'NO_BASEMENT', text: 'The plot is too small for a basement car park.' });
      else if (basement && levels === MAX_LEVELS && levels * perLevel < req) notes.push({ code: 'PARKING_SHORT', text: `Five basement levels give ${levels * perLevel} cars. ${req} are needed.` });
      if (fellBack) notes.push({ code: 'HIGH_RISE_DOES_NOT_FIT', text: 'A tall building does not fit here: its 6 m fire lane leaves too little planted space. This design is low-rise (under 23 m).' });
      if (key === 'A' && r.fireLane > 0 && t < 0.5 * groundA) notes.push({ code: 'FIRE_LANE_BINDS', text: 'The 6 m fire lane must stay unplanted, so the building footprint is smaller to keep half the open space planted.' });
      /** @type {Design} */
      const d = { key, name, regime: e.regime, floors, gfa, far: gfa / A, heightRoofDeck: top, heightTop: top + parapet,
        groundCover: t, openSpace: open, pervious: open - r.fireLane, units, parkingRequired: required,
        parkingProvided: Math.min(required, levels * perLevel), basementLevels: levels, checks: [], plans: [],
        footprint: r.footprint, fireLane: r.fireLane, openRequired: 0, notes };
      d.openRequired = openSpace(type, A, gfa).requiredM2;
      if (type === 'condo') d.mix = counts;
      if (rooms !== undefined) d.rooms = rooms;
      return d;
    };
    /** @param {'A'|'B'} key @param {string} name @param {(e: Envelope, st: ReturnType<typeof stack>) => ReturnType<typeof terraced>} make */
    const build = (key, name, make) => {
      for (const [i, e] of regimes.entries()) {
        const r = make(e, stack(e, groundF2f, f2f, parapet));
        if (r) return designs.push(finish(key, name, r, e, i > 0 && e.regime === 'low' && regimes[0].regime === 'high'));
      }
      return warn(`NO_DESIGN_${key}`, key === 'A' ? 'No terraced design fits the open space and planted area rules on this plot.'
        : 'A slender tower of at least 300 m² per floor does not fit this plot with the open space and planted area rules.');
    };
    build('A', 'Higher floor area (terraced)', (e, st) => terraced(e, ring, type, cap, st));
    build('B', 'Conservative (slender tower)', (e, st) => tower(e, ring, u, type, cap, st));
  } catch {
    warn('DESIGN_ERROR', 'The designs could not be computed for this plot.');
    designs.length = 0;
  }
  return { designs, warnings };
}
