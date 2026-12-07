// @ts-check
// FEAT-35: is this plot and this brief realistic? Findings say what does not fit, why, what is realistic, and how to fix it in one click.
// kind: 'law' = a rule the app checks; 'practice' = normal design practice (no law); 'assumption' = our own choice. Plot limits are practice: no law sets a smallest plot per use.
import { multiArea } from './geo/polygon.js';
import { deepest, cleanRing } from './layout/plate.js';
import { unitsIn } from './layout/index.js';
import { onFloors } from './program/program.js';
import { CATALOGUE } from './program/catalog.js';
import { GOALS, SIZE_KEYS } from './program/goals.js';

/** @typedef {import('./p3.d.ts').Finding} Finding @typedef {import('./p3.d.ts').Fix} Fix @typedef {import('./types').Design} Design @typedef {import('./p3.d.ts').BuildingTypeId} TypeId */
/** @typedef {{ type: TypeId, area: number, env: { low: import('./types').Envelope, high: import('./types').Envelope }, designs: Design[], best: Design|null, program: import('./p3.d.ts').Program, own: boolean, intent: any, goals: any, zone?: import('./p3.d.ts').ZoneDef, rowM: number, sizes: Record<string, number> }} Ctx */

/** Practical plot limits per use (m², m). area: comfortable smallest plot; hard: under this it does not work; width: smallest usable width of the buildable area; max: one building cannot make good use of more.
 * units: the fewest homes, rooms, m² of offices or m² of shops that make sense. */
export const LIMITS = /** @type {Record<TypeId, { area: number, hard: number, width: number, max: number, units: number }>} */ ({
  condo: { area: 400, hard: 200, width: 9, max: 16000, units: 4 },
  office: { area: 400, hard: 200, width: 9, max: 16000, units: 150 },
  hotel: { area: 600, hard: 300, width: 11, max: 24000, units: 12 },
  retail: { area: 200, hard: 80, width: 6, max: 60000, units: 60 },
  mixed: { area: 800, hard: 400, width: 11, max: 40000, units: 6 },
});
const TYPE_IDS = /** @type {TypeId[]} */ (Object.keys(LIMITS));
const r5 = (/** @type {number} */ x) => Math.floor(x / 5) * 5;

/** The design the app proposes: the one that passes every check and gives the most usable, daylit space. With a number of homes or rooms to reach, the one that reaches it with the least waste.
 * Twin towers need two lobbies and two sets of lifts, so they must be clearly better. @param {Design[]} designs @param {number} [target] @returns {Design|null} */
export function pickBest(designs, target = 0) {
  const size = (/** @type {Design} */ d, /** @type {import('./p3.d.ts').LayoutTotals} */ t) => (target > 0 ? Math.min(1, d.units / target) * t.efficiency : t.usableM2);
  const val = (/** @type {Design} */ d) => (d.key === 'C' ? 0.9 : 1) * (d.layout ? size(d, d.layout.totals) * (0.75 + 0.25 * d.layout.totals.daylitPct / 100) : d.gfa) * (d.checks.some((c) => c.pass === false) ? 0.001 : 1);
  return designs.reduce((/** @type {Design|null} */ b, d) => (!b || val(d) > val(b) * 1.02 ? d : b), null);
}

/** Size of the ground that can be built on. @param {Ctx} c */
function ground(c) {
  const mp = [c.env.low, c.env.high].filter((e) => e?.allowed && e.slices?.length).map((e) => e.slices[0].plate).sort((a, b) => multiArea(b) - multiArea(a))[0] ?? [];
  const ring = mp.length ? cleanRing(/** @type {[number, number][]} */ (mp.reduce((b, p) => (multiArea([p]) > multiArea([b]) ? p : b))[0])) : [];
  return { area: multiArea(mp), width: ring.length >= 3 ? 2 * Math.max(0, deepest(ring).d) : 0 };
}
/** Plot against one use. @param {Ctx} c @param {TypeId} type @param {{ area: number, width: number }} g @returns {Omit<Finding, 'fixes'>[]} */
function plotFit(c, type, g) {
  /** @type {Omit<Finding, 'fixes'>[]} */ const out = [];
  const L = LIMITS[type], v = { type, area: Math.round(c.area), min: L.area, hard: L.hard, build: Math.round(g.area), w: Math.round(g.width * 10) / 10, minw: L.width, max: L.max };
  const add = (/** @type {string} */ id, /** @type {Finding['level']} */ level, /** @type {Finding['kind']} */ kind = 'practice') => out.push({ id, kind, level, about: 'plot', v });
  if (c.zone?.useRules?.[type]?.allowed === false) add('zoneNo', 'stop', 'law');
  if (c.area < L.hard) add('plotTiny', 'stop'); else if (g.area > 0 && g.width < 0.7 * L.width) add('plotThin', 'stop');
  else if (c.area < L.area) add('plotSmall', 'warn'); else if (g.area > 0 && g.width < L.width) add('plotNarrow', 'warn');
  if (c.area > 3 * L.max) add('plotHuge', 'stop'); else if (c.area > L.max) add('plotBig', 'warn');
  return out;
}
/** Every use on this plot, for the type tiles. @param {Ctx} c @returns {Record<string, 'ok'|'warn'|'stop'>} */
export function typeFit(c) {
  const g = ground(c);
  return Object.fromEntries(TYPE_IDS.map((t) => { const l = plotFit(c, t, g).map((f) => f.level); return [t, l.includes('stop') ? 'stop' : l.includes('warn') ? 'warn' : 'ok']; }));
}

/** @param {Ctx} c @returns {Finding[]} */
export function findings(c) {
  /** @type {Finding[]} */ const out = [];
  const d = c.best, lay = d?.layout, type = c.type, L = LIMITS[type], g = ground(c), G = GOALS[type];
  const add = (/** @type {string} */ id, /** @type {Finding['level']} */ level, /** @type {Finding['kind']} */ kind, /** @type {Finding['about']} */ about, /** @type {Record<string, string|number>} */ v = {}, /** @type {Fix[]} */ fixes = [], /** @type {string} */ space = '') => { out.push({ id, level, kind, about, v: { type, ...v }, fixes, ...(space ? { space } : {}) }); };
  /* 1. the plot against the use */
  const others = TYPE_IDS.filter((t) => t !== type && !plotFit(c, t, g).some((f) => f.level === 'stop'));
  const order = /** @type {TypeId[]} */ (['retail', 'condo', 'office', 'mixed', 'hotel']), alt = order.find((t) => others.includes(t));
  const swap = /** @type {Fix[]} */ ([...(alt ? [{ id: 'type', v: { to: alt }, intent: { type: alt } }] : []), { id: 'plot', v: {}, step: 2 }]);
  for (const f of plotFit(c, type, g)) out.push({ ...f, fixes: f.level === 'stop' ? swap : [] });
  const stopped = () => out.some((f) => f.level === 'stop');
  if (!d || !lay) { if (!stopped()) add('noDesign', 'stop', 'law', 'plot', {}, swap); return out; }
  const ok = lay.map.filter((k) => lay.floors[k].ok).length;
  const T = lay.totals, units = unitsIn(lay), n = d.floors.filter((f) => f.index >= 0).length, count = type === 'office' || type === 'retail' ? T.sellableM2 : units.length;
  if (!ok) { if (!stopped()) add('plateTiny', 'stop', 'practice', 'plot', { plate: Math.round(d.groundCover) }, swap); return out; }
  if (count < L.units && !stopped()) add(type === 'office' || type === 'retail' ? 'fewM2' : 'fewUnits', 'stop', 'practice', 'plot', { got: Math.round(count), min: L.units }, swap);
  if (d.parkingProvided < d.parkingRequired) add('parking', 'warn', 'law', 'plot', { got: d.parkingProvided, need: d.parkingRequired }, n > 2 ? [{ id: 'floors', v: { n: Math.max(1, Math.floor(n * d.parkingProvided / d.parkingRequired)) }, intent: { floors: Math.max(1, Math.floor(n * d.parkingProvided / d.parkingRequired)) } }] : []);
  if (stopped()) return out;
  /* 2. the numbers the user asked for */
  const want = Number.isFinite(+c.goals.target) ? Math.round(+c.goals.target) : 0, smaller = SIZE_KEYS[SIZE_KEYS.indexOf(c.intent.size ?? 'm') - 1];
  const tf = Number.isFinite(+c.intent.targetFloors) ? +c.intent.targetFloors : 0;
  if (G.target && want > 0) {
    if (units.length < want * 0.97) add('target', 'warn', 'practice', 'goal', { want, got: units.length }, [{ id: 'target', v: { n: units.length }, intent: { target: units.length } }, ...(smaller ? [{ id: 'smaller', v: {}, intent: { size: smaller } }] : []), ...(n >= tf && tf < 45 ? [{ id: 'taller', v: { n: Math.min(45, tf + 8) }, intent: { floors: Math.min(45, tf + 8) } }] : [])]);
    else add('targetOk', 'ok', 'practice', 'goal', { want, got: units.length });
  }
  if (tf > n && !(G.target && want > 0)) {
    const env = d.regime === 'low' ? c.env.low : c.env.high, why = d.regime === 'low' ? (c.env.high?.allowed ? 'floorsLow' : 'floorsLaw') : d.gfa >= 0.93 * env.gfaMax ? 'floorsFar' : 'floorsPlane';
    add(why, 'warn', 'law', 'goal', { want: tf, got: n }, [{ id: 'floors', v: { n }, intent: { floors: n } }]);
  }
  if (G.mix && units.length >= 8 && c.intent.unitMix) {
    const m = c.intent.unitMix, pct = (/** @type {string} */ k) => Math.round(100 * (T.units[k] ?? 0) / units.length), off = ['studio', 'one', 'two'].map((k) => ({ k, want: Number.isFinite(m[k]) ? m[k] : 0, got: pct(k) })).sort((a, b) => Math.abs(b.got - b.want) - Math.abs(a.got - a.want))[0];
    if (Math.abs(off.got - off.want) > 15) add('mix', 'info', 'practice', 'goal', { unit: off.k, want: off.want, got: off.got });
  }
  if (type === 'retail' && n > 7) add('shopsHigh', 'warn', 'practice', 'goal', { got: n, max: 5 }, [{ id: 'floors', v: { n: 5 }, intent: { floors: 5 } }]);
  /* 3. the spaces */
  const P = onFloors(c.program, n), floorsOf = (/** @type {import('./p3.d.ts').SpaceReq} */ s) => (s.floors.mode === 'all' ? lay.map.map((_, i) => i) : s.floors.list);
  for (const id of P.moved) if (c.own) add('moved', 'info', 'practice', 'space', { n, ...nameOf(c.program, id) }, [], id);
  for (const s of P.program.spaces) {
    let asked = 0, got = 0, worst = /** @type {{ i: number, free: number }|null} */ (null);
    for (const i of floorsOf(s)) { const L1 = lay.floors[lay.map[i]], f = L1?.fit.find((x) => x.id === s.id); asked += f ? f.asked : Math.max(1, s.qty); got += f ? f.got : 0; if (f && f.got < f.asked && (!worst || f.free < worst.free)) worst = { i, free: f.free }; }
    if (got >= asked) continue;
    const plate = worst ? multiArea(d.floors.find((x) => x.index === worst?.i)?.plate ?? []) : 0, free = r5(Math.min(worst?.free ?? 0, s.areaM2 * 0.95)), per = Math.floor(got / Math.max(1, floorsOf(s).length));
    /** @type {Fix[]} */ const fx = [];
    if (s.qty > 1 && per >= 1 && per < s.qty) fx.push({ id: 'qty', v: { n: per }, space: { id: s.id, qty: per } });
    if (free >= 0.3 * s.areaM2 && free >= 8 && got === 0) fx.push({ id: 'resize', v: { n: free }, space: { id: s.id, areaM2: free } });
    else if (s.areaM2 >= 20) { const a = Math.max(10, r5(s.areaM2 / 2)); fx.push({ id: 'resize', v: { n: a }, space: { id: s.id, areaM2: a } }); }
    const busy = (/** @type {number} */ i) => P.program.spaces.filter((x) => x.floors.mode !== 'all' && x.floors.list.includes(i)).reduce((t, x) => t + x.areaM2 * x.qty, 0);
    if (s.floors.mode === 'one') { const to = [1, 2, 3, 0].find((i) => i < n && i !== s.floors.list[0] && multiArea(d.floors.find((x) => x.index === i)?.plate ?? []) * 0.6 > busy(i) + s.areaM2 * s.qty); if (to !== undefined) fx.push({ id: 'move', v: { floor: to }, space: { id: s.id, floor: to } }); }
    fx.push({ id: 'drop', v: {}, space: { id: s.id, drop: true } });
    const big = s.areaM2 > 0.45 * plate;
    add(asked > 1 && got > 0 ? 'spaceMany' : big ? 'spaceBig' : 'spaceFull', 'warn', 'practice', 'space', { asked, got, area: Math.round(s.areaM2), floor: worst?.i ?? s.floors.list[0] ?? 0, plate: Math.round(plate), ...nameOf(c.program, s.id) }, fx, s.id);
  }
  const has = (/** @type {string} */ id) => c.program.spaces.find((s) => s.id === id), tot = (/** @type {string} */ id) => { const s = has(id); return s ? s.areaM2 * s.qty : 0; };
  for (const e of CATALOGUE[type]) if (e.need && !has(e.id) && c.own) add('missing', 'warn', 'practice', 'space', { name: e.key, custom: 0 }, [{ id: 'add', v: {}, space: { id: e.id, add: true } }], e.id);
  /* 4. spaces that need support space beside them */
  if (has('restaurant') && (type === 'hotel') && !has('kitchen')) add('needsKitchen', 'warn', 'practice', 'space', {}, [{ id: 'add', v: {}, space: { id: 'kitchen', add: true } }], 'kitchen');
  else if (tot('kitchen') > 0 && tot('restaurant') > 0 && tot('kitchen') < 0.25 * tot('restaurant')) add('smallKitchen', 'warn', 'practice', 'space', { need: r5(0.35 * tot('restaurant')) }, [{ id: 'resize', v: { n: r5(0.35 * tot('restaurant')) }, space: { id: 'kitchen', areaM2: r5(0.35 * tot('restaurant')) } }], 'kitchen');
  if (type === 'hotel' && has('boh')) { const need = Math.max(30, r5(1.2 * units.length)), now = tot('boh') + tot('laundry') + tot('staff') + n * tot('linen'); if (now < 0.6 * need) add('smallBoh', 'warn', 'practice', 'space', { now: Math.round(now), need, rooms: units.length }, [{ id: 'resize', v: { n: r5(tot('boh') + need - now) }, space: { id: 'boh', areaM2: r5(tot('boh') + need - now) } }], 'boh'); }
  const all = T.sellableM2 + T.spacesM2 + T.coreM2 + T.corridorM2 + T.freeM2 + T.darkM2, share = T.spacesM2 / Math.max(1, all);
  if ((type === 'condo' || type === 'mixed' || type === 'office') && share > 0.25) add('tooShared', 'warn', 'practice', 'space', { pct: Math.round(100 * share) });
  const way = (T.coreM2 + T.corridorM2) / Math.max(1, all);
  if (way > 0.34) add('muchCorridor', 'info', 'practice', 'plot', { pct: Math.round(100 * way) });
  if (T.darkM2 > 0.08 * all) add('dark', 'info', 'practice', 'plot', { pct: Math.round(100 * T.darkM2 / all) }, (+c.goals.slim || 0) < 6 ? [{ id: 'slimmer', v: {}, intent: { slim: Math.min(8, (+c.goals.slim || 0) + 2) } }] : []);
  if (!out.some((f) => f.level === 'warn' || f.level === 'stop')) add('allGood', 'ok', 'practice', 'goal', { got: units.length });
  return out;
}
/** @param {import('./p3.d.ts').Program} p @param {string} id */
const nameOf = (p, id) => { const s = p.spaces.find((x) => x.id === id); return { name: s?.name ?? '', custom: s?.custom ? 1 : 0 }; };
