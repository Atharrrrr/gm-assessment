// @ts-check
// FEAT-10 (live pipeline): app state. ES-module port of the prototype store (same step, view, opt, floor,
// undo/redo and subscribe API), with no window globals. The plot is LngLat[]; the engine result sits in `result`.
import { makeProjection } from '../engine/geo/project.js';
import { zone, onZone } from '../ui/zone.js';
import { zoneDef, ZONE_DEFS } from '../engine/rules/zones.js'; // FEAT-23
import { encode, decode } from '../engine/program/program.js'; // FEAT-28

// Same point as DEMO_CENTRE in scene/map.js. That file loads MapLibre, which tests cannot import.
const DEMO_CENTRE = /** @type {import('../engine/types').LngLat} */ ([100.5851, 13.7197]);
export const VIEWS = ['map', '3d', 'plan'];
const MAX_UNDO = 100;
const TYPES = ['condo', 'office', 'hotel', 'retail', 'mixed']; // FEAT-27
export const OPTS = ['A', 'B', 'C'];
/** FEAT-23: zones the picker offers: every rule checked first, then the zones with floor area and open space only. */
export const ZONES = ZONE_DEFS.filter((z) => z.status === 'supported').map((z) => z.code);
export const PREVIEW_ZONES = ZONE_DEFS.filter((z) => z.status === 'preview').map((z) => z.code);

/** Demo plot: 60 m x 40 m (2,400 m²). Edge 0 is the long side on the road (south). */
export function demoPlot() {
  const { toLngLat } = makeProjection(DEMO_CENTRE);
  return [[-30, -20], [30, -20], [30, 20], [-30, 20]].map((p) => /** @type {import('../engine/types').LngLat} */ (toLngLat(/** @type {[number, number]} */ (p))));
}

export const initial = () => ({
  step: 1, maxStep: 1, view: 'map', opt: 'A', optPicked: false, // optPicked: the user chose another shape; until then the proposed one shows
  floor: /** @type {number|null} */ (null), rot: 180,
  site: false, query: '', pick: null,
  plot: demoPlot(), roadEdge: 0, roadConfirmed: false,
  roadWidth: 30, roadWidthEdited: false,
  roadEdge2: -1, roadWidth2: 12, roadWidth2Edited: false, // FEAT-16b: second road side of a corner plot (-1 = none)
  zone: /** @type {string} */ ('auto'), bmaZone: '', // FEAT-17: the picker, and the supported zone found on the city map
  tool: /** @type {''|'draw'|'edit'} */ (''), draft: /** @type {any[]} */ ([]), plotError: '', undoN: 0, redoN: 0,
  env: { setbacks: true, roadPlane: true, highrise: true, far: true }, // display toggles only
  intent: { type: 'condo', floors: 24, mix: { studio: 20, one: 50, two: 30 }, parking: 'basement', priority: 'area', nearStationM: /** @type {number|undefined} */ (undefined),
    size: /** @type {'s'|'m'|'l'} */ ('m'), target: 0, podium: 1, slim: 0 }, // FEAT-34: unit size, homes or rooms wanted (0 = as many as fit), shop floors (mixed use), metres taken off every side
  result: /** @type {import('../engine/types').ComputeReply|null} */ (null),
  program: /** @type {import('../engine/p3').Program|null} */ (null), // FEAT-28: null = the typical spaces of the type
  edits: /** @type {Record<string, Record<string, import('../engine/p3').Edit[]>>} */ ({}), // FEAT-30: room edits per design and floor ; the worker lays the floors out with them
  planEdit: { sel: /** @type {string|null} */ (null) },
  facade: /** @type {Partial<Record<'A'|'B'|'C', Partial<import('../engine/p3').Facade>>>} */ ({}), // FEAT-30: looks only, not in the URL
});
/** @typedef {ReturnType<typeof initial>} State */

/** State -> engine inputs. The road edge is kind 'road', every other edge 'neighbour'.
 * @param {State} s @returns {import('../engine/types').Inputs} */
export function toInputs(s) {
  const i = s.intent, r2 = second(s);
  return /** @type {any} */ ({
    version: 1, plot: s.plot,
    edges: s.plot.map((_, k) => (k === s.roadEdge ? { kind: 'road', roadId: 'r0' } : k === r2 ? { kind: 'road', roadId: 'r1' } : { kind: 'neighbour' })),
    roads: [{ id: 'r0', rowM: s.roadWidth, rowAssumed: !s.roadWidthEdited, continuousToWideRoad: true },
      ...(r2 >= 0 ? [{ id: 'r1', rowM: s.roadWidth2, rowAssumed: !s.roadWidth2Edited, continuousToWideRoad: true }] : [])],
    zone: s.zone === 'auto' ? (s.bmaZone || 'ย.10') : s.zone,
    buildingType: /** @type {any} */ (i.type),
    bonus: {},
    intent: { targetFloors: i.floors, unitMix: i.mix, parking: /** @type {any} */ (i.parking), size: i.size, target: i.target, podium: i.podium, slim: i.slim, ...(i.nearStationM !== undefined && { nearStationM: i.nearStationM }) },
    program: s.program, edits: s.edits, // FEAT-34 / FEAT-36
    assumptions: { f2f: 3, groundF2f: 4.5, parapet: 1.2, netToGross: 0.75, basementInFar: false },
    toggles: { setbacks: s.env.setbacks, plane: s.env.roadPlane, regime: s.env.highrise, far: s.env.far },
  });
}

/** The second road side, or -1 when it is not set, out of range or the same as the first. @param {Pick<State, 'plot'|'roadEdge'|'roadEdge2'>} s */
export const second = (s) => (Number.isInteger(s.roadEdge2) && s.roadEdge2 >= 0 && s.roadEdge2 < s.plot.length && s.roadEdge2 !== s.roadEdge ? s.roadEdge2 : -1);

/** Parse a hash. Defensive: a bad or partial hash gives fewer keys, never an error.
 * @param {string} hash @param {State['intent']} [intent] the intent to keep when only `t` is in the hash @returns {Partial<State>} */
export function fromHash(hash, intent = initial().intent) {
  /** @type {Partial<State>} */ const o = {};
  let p;
  try { p = new URLSearchParams(String(hash).replace(/^#/, '')); } catch { return o; }
  const st = Math.trunc(+(p.get('step') ?? 0));
  if (st >= 1 && st <= 6) o.step = st;
  const v = p.get('view') ?? '';
  if (VIEWS.includes(v)) o.view = v; else if (o.step) o.view = o.step >= 3 ? '3d' : 'map';
  if (OPTS.includes(p.get('opt') ?? '')) { o.opt = /** @type {string} */ (p.get('opt')); o.optPicked = true; }
  const fl = p.get('floor');
  if (fl !== null && fl !== '' && Number.isFinite(+fl)) o.floor = Math.max(0, Math.trunc(+fl));
  const pts = (p.get('p') ?? '').split(';').map((s) => s.split(',').map((x) => (x.trim() === '' ? NaN : +x)));
  if (pts.length >= 3 && pts.length <= 60 && pts.every((q) => q.length === 2 && Math.abs(q[0]) <= 180 && Math.abs(q[1]) <= 90)) {
    o.plot = /** @type {any} */ (pts);
    const r = p.get('r');
    if (r !== null && r !== '' && Number.isInteger(+r) && +r >= 0 && +r < pts.length) o.roadEdge = +r;
    const r2 = p.get('r2');
    if (r2 !== null && r2 !== '' && Number.isInteger(+r2) && +r2 >= 0 && +r2 < pts.length && +r2 !== (o.roadEdge ?? 0)) o.roadEdge2 = +r2;
  }
  const w = p.get('w');
  if (w !== null && w !== '' && +w > 0 && +w <= 200) { o.roadWidth = +w; o.roadWidthEdited = true; }
  const w2 = p.get('w2');
  if (w2 !== null && w2 !== '' && +w2 > 0 && +w2 <= 200) { o.roadWidth2 = +w2; o.roadWidth2Edited = true; }
  const z = p.get('z');
  if (z && (ZONES.includes(z) || PREVIEW_ZONES.includes(z))) o.zone = z;
  const pg = p.get('pg');
  if (pg) o.program = decode(pg);
  const t = p.get('t');
  if (t && TYPES.includes(t)) o.intent = { ...intent, type: t };
  const g = goalsFrom(p.get('g'));
  if (g) o.intent = { ...(o.intent ?? intent), ...g };
  const ed = editsFrom(p.get('e'));
  if (ed) o.edits = ed;
  return o;
}

/** FEAT-34: goals in the link: floors.size.target.podium.slim.studio.one.two */
const goalsTo = (/** @type {State['intent']} */ i) => [i.floors, i.size, i.target, i.podium, i.slim, i.mix.studio, i.mix.one, i.mix.two].join('.');
/** @param {string|null} g @returns {Partial<State['intent']>|null} */
function goalsFrom(g) {
  const m = /^(\d{1,2})\.([sml])\.(\d{1,5})\.(\d)\.(\d{1,2})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(g ?? '');
  if (!m) return null;
  const n = m.slice(1).map(Number), floors = n[0], podium = n[3], slim = n[4], [studio, one, two] = n.slice(5);
  if (floors < 1 || floors > 45 || podium < 1 || podium > 5 || slim > 10 || studio + one + two !== 100) return null;
  return { floors, size: /** @type {'s'} */ (m[2]), target: n[2], podium, slim, mix: { studio, one, two } };
}

/** FEAT-36: room edits in the link, as a JSON list of [design, floor, op, room, with or kind, metres or use, name]. @param {State['edits']} e */
export const editsTo = (e) => JSON.stringify(Object.entries(e).flatMap(([d, fs]) => Object.entries(fs).flatMap(([f, l]) => l.map((/** @type {any} */ x) => [d, +f, x.op, x.id, x.with ?? x.kind ?? '', x.by ?? x.ref ?? '', x.name ?? '']))));
const MAX_EDITS = 6000; // characters: a longer link breaks in some apps, so the edits then stay in this tab only
/** Never throws; anything odd gives null. @param {string|null} str @returns {State['edits']|null} */
export function editsFrom(str) {
  if (!str || str.length > MAX_EDITS) return null;
  try {
    /** @type {State['edits']} */ const out = {};
    for (const [d, f, op, id, a, b, name] of JSON.parse(str)) {
      const txt = (/** @type {any} */ x) => typeof x === 'string' && x.length <= 60;
      if (!OPTS.includes(d) || !Number.isInteger(f) || f < 0 || f > 60 || !txt(id) || !txt(a) || !txt(name)) return null;
      const e = op === 'split' ? { op, id } : (op === 'merge' || op === 'swap') ? { op, id, with: a } : op === 'wall' && Number.isFinite(b) && Math.abs(b) <= 100 ? { op, id, with: a, by: b }
        : op === 'use' && ['unit', 'space', 'free', 'service', 'lobby'].includes(a) && txt(b) ? { op, id, kind: a, ...(b ? { ref: b } : {}), ...(name ? { name } : {}) } : null;
      if (!e) return null;
      ((out[d] ??= {})[f] ??= []).push(/** @type {any} */ (e));
    }
    return out;
  } catch { return null; }
}

/** @param {State} s */
export function toHash(s) {
  const p = new URLSearchParams({ step: String(s.step), view: s.view });
  if (s.step >= 5) { if (s.optPicked) p.set('opt', s.opt); if (s.floor !== null) p.set('floor', String(s.floor)); }
  p.set('p', s.plot.map((q) => `${q[0].toFixed(7)},${q[1].toFixed(7)}`).join(';'));
  p.set('r', String(s.roadEdge));
  if (s.roadWidthEdited) p.set('w', String(s.roadWidth));
  if (second(s) >= 0) { p.set('r2', String(s.roadEdge2)); if (s.roadWidth2Edited) p.set('w2', String(s.roadWidth2)); }
  if (s.zone !== 'auto') p.set('z', s.zone);
  p.set('t', s.intent.type);
  { const g = goalsTo(s.intent); if (g !== goalsTo(initial().intent)) p.set('g', g); }
  if (s.program) p.set('pg', encode(s.program));
  if (Object.keys(s.edits).length) { const e = editsTo(s.edits); if (e !== '[]' && e.length <= MAX_EDITS) p.set('e', e); }
  return '#' + p.toString().replace(/%2C/g, ',').replace(/%3B/g, ';');
}

/** @param {{ location?: { hash: string }, history?: { replaceState(a: any, b: string, c: string): void },
 *   addEventListener?: (t: string, f: () => void) => void }} [win] browser objects; omit them in tests */
export function createStore(win = /** @type {any} */ (globalThis.window)) {
  const loc = win?.location, hist = win?.history;
  let state = initial(), past = /** @type {any[]} */ ([]), future = /** @type {any[]} */ ([]);
  /** @type {Set<(s: State, patch: any) => void>} */ const subs = new Set();
  const snap = () => ({ plot: state.plot, roadEdge: state.roadEdge, roadEdge2: state.roadEdge2 });
  const counts = () => ({ undoN: past.length, redoN: future.length });
  // The address bar write is throttled (at most every 250 ms, with a trailing write) and never throws: subscribers always run.
  let lastWrite = 0, timer = /** @type {any} */ (0), pending = '';
  function flush() {
    clearTimeout(timer); timer = 0; lastWrite = Date.now();
    const h = pending; pending = '';
    try { if (h && loc && loc.hash !== h) hist?.replaceState(null, '', h); } catch { /* the address bar is not essential */ }
  }
  /** @param {string} h @param {boolean} stepChanged a step change flushes at once and adds a history entry */
  function writeHash(h, stepChanged) {
    pending = h;
    if (stepChanged) { clearTimeout(timer); timer = 0; pending = ''; lastWrite = Date.now(); try { if (loc && loc.hash !== h) loc.hash = h; } catch { /* ignore */ } return; }
    const wait = 250 - (Date.now() - lastWrite);
    if (wait <= 0) flush(); else if (!timer) timer = setTimeout(flush, wait);
  }
  /** @param {Partial<State>} patch */
  function set(patch) {
    if (!Object.keys(patch).some((k) => state[/** @type {keyof State} */ (k)] !== /** @type {any} */ (patch)[k])) return;
    const stepChanged = 'step' in patch && patch.step !== state.step;
    state = { ...state, ...patch };
    if (state.step > state.maxStep) state = { ...state, maxStep: state.step }; // the stepper allows up to the next step
    const h = toHash(state);
    if (loc) writeHash(h, stepChanged);
    subs.forEach((f) => f(state, patch));
  }
  const api = {
    get: () => state, set,
    /** @param {(s: State, patch: any) => void} f */
    subscribe: (f) => { subs.add(f); return () => subs.delete(f); },
    checkpoint() { past.push(snap()); if (past.length > MAX_UNDO) past.shift(); future = []; set(counts()); },
    undo() { if (!past.length) return; future.push(snap()); if (future.length > MAX_UNDO) future.shift(); set({ ...past.pop(), draft: [], plotError: '', ...counts() }); },
    redo() { if (!future.length) return; past.push(snap()); if (past.length > MAX_UNDO) past.shift(); set({ ...future.pop(), draft: [], plotError: '', ...counts() }); },
    /** Forget the undo and redo history (a new site starts a new history). */
    clearHistory() { past = []; future = []; set(counts()); },
    reset() { past = []; future = []; state = initial(); pending = toHash(state); flush(); subs.forEach((f) => f(state, { reset: true })); },
  };
  // The city map answer (FEAT-17): 'auto' uses it. A busy check keeps the last answer, so the result does not flicker.
  onZone(() => { if (zone.status !== 'busy') set({ bmaZone: zone.status === 'ok' ? zoneDef(zone.code)?.code ?? '' : '' }); });
  const h0 = fromHash(loc?.hash ?? '');
  const own = h0.plot && (h0.plot.length !== state.plot.length || h0.plot.some((q, i) => Math.hypot(q[0] - state.plot[i][0], q[1] - state.plot[i][1]) > 1e-6)); // FEAT-37: a plot in the link that is not the demo plot is a picked site, so a map click asks first
  state = { ...state, ...h0, site: (h0.step || 1) > 1 || !!own, maxStep: h0.step || 1 };
  win?.addEventListener?.('hashchange', () => {
    // Change only what the hash holds. A plot equal to the current one (within 1e-6 degrees) is not replaced: no extra compute.
    const full = /[#&]p=/.test(loc?.hash ?? ''), d = initial().intent; // a full link with no goals means the default goals
    const o = fromHash(loc?.hash ?? '', full && !/[#&]g=/.test(loc?.hash ?? '') ? { ...state.intent, floors: d.floors, size: d.size, target: d.target, podium: d.podium, slim: d.slim, mix: d.mix } : state.intent), same = o.plot && o.plot.length === state.plot.length
      && o.plot.every((q, i) => Math.abs(q[0] - state.plot[i][0]) < 1e-6 && Math.abs(q[1] - state.plot[i][1]) < 1e-6);
    if (same) delete o.plot;
    if (o.program && state.program && encode(o.program) === encode(state.program)) o.program = state.program; // same object: no recompute, and not reset below
    if (o.intent && o.intent.type === state.intent.type && goalsTo(o.intent) === goalsTo(state.intent)) delete o.intent; // keep the same object: no false "recalculated"
    if ((o.edits ? editsTo(o.edits) : '[]') === editsTo(state.edits) || (!o.edits && editsTo(state.edits).length > MAX_EDITS)) o.edits = state.edits;
    // A full link (with p) without r2, z or pg means no second road, the auto zone and the default programme.
    set(full ? { roadEdge2: -1, zone: 'auto', program: null, edits: {}, ...o } : o);
  });
  return api;
}
