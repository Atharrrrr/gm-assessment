// @ts-check
// FEAT-29/33: layout engine entry. layoutFloor for one floor, layoutDesign for all floors of one design (equal floors share one result).
import { layoutFloor, planCore, specsOn } from './floor.js';
import { multiArea } from '../geo/polygon.js';
export { layoutFloor, specsOn, planCore };
export { applyEdits } from './edits.js';

/** Area of the plate not covered by rooms (walls, odd corners). @param {import('../p3.d.ts').FloorLayout} L @param {import('../types').MultiPoly} plate */
export const residual = (L, plate) => multiArea(plate) - L.rooms.reduce((s, r) => s + r.area, 0);

/** One core per tower, placed on the highest floor that is still at least 60% of the floor below, so it fits every full floor.
 * @param {import('../types').MultiPoly[]} plates ground first @param {{ type: string, gfa: number, heightM: number, roadDir: number|[number, number] }} o */
export function buildingCores(plates, o) {
  const big = (/** @type {import('../types').MultiPoly} */ p) => p.slice().sort((a, b) => multiArea([b]) - multiArea([a]));
  let k = plates.length - 1;
  while (k > 0 && multiArea(plates[k]) < 0.6 * multiArea(plates[k - 1])) k--; // a small top floor does not decide
  return big(plates[k] ?? []).map((p) => planCore(/** @type {any} */ (p[0]), { ...o, floors: plates.length }));
}

/** A core that stands inside the small top floors and as deep as possible in the typical floor below, so the dark middle holds the lifts and not a store. One tower only. @param {import('../types').MultiPoly[]} plates ground first @param {{ type: string, gfa: number, heightM: number, roadDir: number|[number, number] }} o */
function deepCore(plates, o) {
  const top = plates.at(-1), typ = plates[Math.floor(plates.length / 3)];
  if (!top || !typ || plates.some((p) => p.length !== 1) || multiArea(top) > 0.97 * multiArea(typ)) return null;
  const c = planCore(/** @type {any} */ (top[0][0]), { ...o, floors: plates.length, deepIn: /** @type {any} */ (typ[0][0]) });
  return c ? [c] : null;
}

const HOME_REFS = ['studio', 'one', 'two', 'room', 'ksuite'];
/** Every home or hotel room of a design (offices and shops when it has none of them), one entry each. @param {import('../p3.d.ts').DesignLayout} lay @param {number} [floors] count only the first floors */
export function unitsIn(lay, floors = lay.map.length) {
  const all = lay.map.slice(0, floors).flatMap((k) => lay.floors[k].rooms.filter((r) => r.kind === 'unit').map((r) => ({ ref: r.ref ?? 'one', area: r.area })));
  const homes = all.filter((x) => HOME_REFS.includes(x.ref));
  return homes.length ? homes : all;
}

/** Totals over all floors. @param {import('../p3.d.ts').FloorLayout[]} floors every floor @param {number[]} areas plate areas @returns {import('../p3.d.ts').LayoutTotals} */
export function totalsOf(floors, areas) {
  /** @type {import('../p3.d.ts').LayoutTotals} */ const t = { units: {}, unitArea: {}, sellableM2: 0, usableM2: 0, coreM2: 0, corridorM2: 0, freeM2: 0, spacesM2: 0, efficiency: 0, daylitPct: 0, darkM2: 0 };
  let day = 0, use = 0;
  for (const L of floors) for (const r of L.rooms) {
    if (r.kind === 'unit') { const k = r.ref ?? 'one'; t.units[k] = (t.units[k] ?? 0) + 1; t.unitArea[k] = (t.unitArea[k] ?? 0) + r.area; t.sellableM2 += r.area; }
    else if (r.kind === 'space' || r.kind === 'lobby') t.spacesM2 += r.area;
    else if (r.kind === 'core') t.coreM2 += r.area; else if (r.kind === 'corridor') t.corridorM2 += r.area; else if (r.kind === 'free') t.freeM2 += r.area; else t.darkM2 += r.area;
    if (r.kind === 'unit' || r.kind === 'space' || r.kind === 'lobby') { use++; if (r.daylight) day++; }
  }
  t.usableM2 = t.sellableM2 + t.spacesM2 + t.freeM2;
  t.efficiency = t.usableM2 / Math.max(1, areas.reduce((s, a) => s + a, 0)); t.daylitPct = use ? Math.round(100 * day / use) : 0;
  return t;
}

/**
 * @param {{ design: 'A'|'B'|'C', plates: { plate: import('../types').MultiPoly, parking?: boolean }[], type: string, program?: import('../p3.d.ts').Program|null, mix?: Record<string, number>, sizes?: Record<string, number>, podium?: number, roadDir: number|[number, number], f2f?: number, edits?: Record<number, import('../p3.d.ts').Edit[]>, cache?: Map<string, import('../p3.d.ts').FloorLayout> }} o
 * plates[i] is floor i (0 = ground). edits: key = the first floor of a group of equal floors. @returns {import('../p3.d.ts').DesignLayout}
 */
export function layoutDesign(o) {
  const n = o.plates.length, up = o.plates.filter((p) => !p.parking).map((p) => p.plate), areas = o.plates.map((p) => multiArea(p.plate));
  const gfa = areas.reduce((s, a) => s + a, 0), co = { type: o.type, gfa, heightM: (o.f2f ?? 3) * n, roadDir: o.roadDir };
  let cores = buildingCores(up, co), tag = ''; const deep = deepCore(up, co);
  if (deep) { // the place of the core that gives more usable space on the typical floor, if the top floor works too
    const use = (/** @type {typeof cores} */ c, /** @type {import('../types').MultiPoly} */ plate) => { const L = layoutFloor({ plate, floor: 1, floors: n, type: o.type, mix: o.mix, sizes: o.sizes, podium: o.podium, roadDir: o.roadDir, f2f: o.f2f, gfa, cores: c }); return L.ok ? totalsOf([L], [1]).usableM2 : 0; };
    const typ = up[Math.floor(up.length / 3)], top = up[up.length - 1];
    if (use(deep, typ) > 1.02 * use(cores, typ) && use(deep, top) > 0.85 * use(cores, top)) { cores = deep; tag = 'm'; }
  }
  return withCores(o, cores, gfa, areas, tag);
}
/** @param {Parameters<typeof layoutDesign>[0]} o @param {ReturnType<typeof buildingCores>} cores @param {number} gfa @param {number[]} areas @param {string} tag @returns {import('../p3.d.ts').DesignLayout} */
function withCores(o, cores, gfa, areas, tag) {
  const n = o.plates.length;
  /** @type {Map<string, number>} */ const memo = new Map(); /** @type {import('../p3.d.ts').FloorLayout[]} */ const floors = [];
  /** @type {Map<import('../types').MultiPoly, string>} */ const ids = new Map();
  const pid = (/** @type {import('../types').MultiPoly} */ p) => { let s = ids.get(p); if (!s) ids.set(p, s = p.map((q) => q[0].map((v) => v[0].toFixed(1) + ',' + v[1].toFixed(1)).join(' ')).join('|')); return s; };
  const map = o.plates.map((f, i) => {
    const key = f.parking ? 'parking' : JSON.stringify([pid(f.plate), i === 0, i < Math.max(1, o.podium ?? 1), specsOn(o.program, i).map((s) => s.id)]);
    let k = memo.get(key);
    if (k === undefined) {
      k = floors.length; memo.set(key, k);
      const ck = o.cache && !f.parking ? o.design + tag + key + i + '|' + n + '|' + gfa.toFixed(1) + JSON.stringify(specsOn(o.program, i)) : '', hit = ck ? o.cache?.get(ck) : undefined;
      floors.push(hit ? hit : f.parking ? { floor: i, ok: true, reason: 'parking', angle: 0, rooms: [], score: { daylitPct: 0, adjacencyMet: 0, adjacencyTotal: 0, efficiency: 0, freeM2: 0, coreM2: 0, corridorM2: 0 }, unmet: [], fit: [] }
        : layoutFloor({ plate: f.plate, floor: i, floors: n, type: o.type, program: o.program, mix: o.mix, sizes: o.sizes, podium: o.podium, roadDir: o.roadDir, f2f: o.f2f, gfa, cores, edits: (o.edits ?? {})[i] }));
      if (ck && !hit) o.cache?.set(ck, floors[k]);
    }
    return k;
  });
  return { design: o.design, floors, map, totals: totalsOf(map.map((k) => floors[k]), areas) };
}
