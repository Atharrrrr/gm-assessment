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
  step: 1, maxStep: 1, view: 'map', opt: 'A', floor: /** @type {number|null} */ (null), rot: 180,
  site: false, query: '', pick: null,
  plot: demoPlot(), roadEdge: 0, roadConfirmed: false,
  roadWidth: 30, roadWidthEdited: false,
  roadEdge2: -1, roadWidth2: 12, roadWidth2Edited: false, // FEAT-16b: second road side of a corner plot (-1 = none)
  zone: /** @type {string} */ ('auto'), bmaZone: '', // FEAT-17: the picker, and the supported zone found on the city map
  tool: /** @type {''|'draw'|'edit'} */ (''), draft: /** @type {any[]} */ ([]), plotError: '', undoN: 0, redoN: 0,
  env: { setbacks: true, roadPlane: true, highrise: true, far: true }, // display toggles only
  intent: { type: 'condo', floors: 24, mix: { studio: 20, one: 50, two: 30 }, parking: 'basement', priority: 'area', nearStationM: /** @type {number|undefined} */ (undefined) },
  result: /** @type {import('../engine/types').ComputeReply|null} */ (null),
  program: /** @type {import('../engine/p3').Program|null} */ (null), // FEAT-28: null = the typical spaces of the type
  edits: /** @type {Record<string, Record<string, import('../engine/p3').Edit[]>>} */ ({}), // FEAT-30: room edits per design and floor (session only, not in the URL)
  planEdit: { on: false, sel: /** @type {string|null} */ (null) },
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
    intent: { targetFloors: i.floors, unitMix: i.mix, parking: /** @type {any} */ (i.parking), ...(i.nearStationM !== undefined && { nearStationM: i.nearStationM }) },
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
  if (OPTS.includes(p.get('opt') ?? '')) o.opt = /** @type {string} */ (p.get('opt'));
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
  return o;
}

/** @param {State} s */
export function toHash(s) {
  const p = new URLSearchParams({ step: String(s.step), view: s.view });
  if (s.step >= 5) { p.set('opt', s.opt); if (s.floor !== null) p.set('floor', String(s.floor)); }
  p.set('p', s.plot.map((q) => `${q[0].toFixed(7)},${q[1].toFixed(7)}`).join(';'));
  p.set('r', String(s.roadEdge));
  if (s.roadWidthEdited) p.set('w', String(s.roadWidth));
  if (second(s) >= 0) { p.set('r2', String(s.roadEdge2)); if (s.roadWidth2Edited) p.set('w2', String(s.roadWidth2)); }
  if (s.zone !== 'auto') p.set('z', s.zone);
  p.set('t', s.intent.type);
  if (s.program) p.set('pg', encode(s.program));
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
  state = { ...state, ...h0, site: (h0.step || 1) > 1, maxStep: h0.step || 1 };
  win?.addEventListener?.('hashchange', () => {
    // Change only what the hash holds. A plot equal to the current one (within 1e-6 degrees) is not replaced: no extra compute.
    const o = fromHash(loc?.hash ?? '', state.intent), same = o.plot && o.plot.length === state.plot.length
      && o.plot.every((q, i) => Math.abs(q[0] - state.plot[i][0]) < 1e-6 && Math.abs(q[1] - state.plot[i][1]) < 1e-6);
    if (same) delete o.plot;
    if (o.program && state.program && encode(o.program) === encode(state.program)) o.program = state.program; // same object: no recompute, and not reset below
    if (o.intent && o.intent.type === state.intent.type) delete o.intent; // keep the same object: no false "recalculated"
    // A full link (with p) without r2, z or pg means no second road, the auto zone and the default programme.
    set(/[#&]p=/.test(loc?.hash ?? '') ? { roadEdge2: -1, zone: 'auto', program: null, ...o } : o);
  });
  return api;
}
