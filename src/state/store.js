// @ts-check
// FEAT-10 (live pipeline): app state. ES-module port of the prototype store (same step, view, opt, floor,
// undo/redo and subscribe API), with no window globals. The plot is LngLat[]; the engine result sits in `result`.
import { makeProjection } from '../engine/geo/project.js';

// Same point as DEMO_CENTRE in scene/map.js. That file loads MapLibre, which tests cannot import.
const DEMO_CENTRE = /** @type {import('../engine/types').LngLat} */ ([100.5851, 13.7197]);
export const VIEWS = ['map', '3d', 'plan'];
const MAX_UNDO = 100;
const TYPES = ['condo', 'office', 'hotel'];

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
  tool: /** @type {''|'draw'|'edit'} */ (''), draft: /** @type {any[]} */ ([]), plotError: '', undoN: 0, redoN: 0,
  env: { setbacks: true, roadPlane: true, highrise: true, far: true }, // display toggles only
  intent: { type: 'condo', floors: 24, mix: { studio: 20, one: 50, two: 30 }, parking: 'basement', priority: 'area', nearStationM: /** @type {number|undefined} */ (undefined) },
  result: /** @type {import('../engine/types').ComputeReply|null} */ (null),
});
/** @typedef {ReturnType<typeof initial>} State */

/** State -> engine inputs. The road edge is kind 'road', every other edge 'neighbour'.
 * @param {State} s @returns {import('../engine/types').Inputs} */
export function toInputs(s) {
  const i = s.intent;
  return {
    version: 1, plot: s.plot,
    edges: s.plot.map((_, k) => (k === s.roadEdge ? { kind: 'road', roadId: 'r0' } : { kind: 'neighbour' })),
    roads: [{ id: 'r0', rowM: s.roadWidth, rowAssumed: !s.roadWidthEdited, continuousToWideRoad: true }],
    zone: { code: 'Y10', source: 'user' },
    buildingType: /** @type {any} */ (i.type),
    bonus: {},
    intent: { targetFloors: i.floors, unitMix: i.mix, parking: /** @type {any} */ (i.parking), ...(i.nearStationM !== undefined && { nearStationM: i.nearStationM }) },
    assumptions: { f2f: 3, groundF2f: 4.5, parapet: 1.2, netToGross: 0.75, basementInFar: false },
    toggles: { setbacks: s.env.setbacks, plane: s.env.roadPlane, regime: s.env.highrise, far: s.env.far },
  };
}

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
  if (['A', 'B'].includes(p.get('opt') ?? '')) o.opt = /** @type {string} */ (p.get('opt'));
  const fl = p.get('floor');
  if (fl !== null && fl !== '' && Number.isFinite(+fl)) o.floor = Math.max(0, Math.trunc(+fl));
  const pts = (p.get('p') ?? '').split(';').map((s) => s.split(',').map((x) => (x.trim() === '' ? NaN : +x)));
  if (pts.length >= 3 && pts.length <= 60 && pts.every((q) => q.length === 2 && Math.abs(q[0]) <= 180 && Math.abs(q[1]) <= 90)) {
    o.plot = /** @type {any} */ (pts);
    const r = p.get('r');
    if (r !== null && r !== '' && Number.isInteger(+r) && +r >= 0 && +r < pts.length) o.roadEdge = +r;
  }
  const w = p.get('w');
  if (w !== null && w !== '' && +w > 0 && +w <= 200) { o.roadWidth = +w; o.roadWidthEdited = true; }
  const t = p.get('t');
  if (t && TYPES.includes(t)) o.intent = { ...intent, type: t };
  return o;
}

/** @param {State} s */
export function toHash(s) {
  const p = new URLSearchParams({ step: String(s.step), view: s.view });
  if (s.step >= 5) { p.set('opt', s.opt); if (s.floor !== null) p.set('floor', String(s.floor)); }
  p.set('p', s.plot.map((q) => `${q[0].toFixed(6)},${q[1].toFixed(6)}`).join(';'));
  p.set('r', String(s.roadEdge));
  if (s.roadWidthEdited) p.set('w', String(s.roadWidth));
  p.set('t', s.intent.type);
  return '#' + p.toString().replace(/%2C/g, ',').replace(/%3B/g, ';');
}

/** @param {{ location?: { hash: string }, history?: { replaceState(a: any, b: string, c: string): void },
 *   addEventListener?: (t: string, f: () => void) => void }} [win] browser objects; omit them in tests */
export function createStore(win = /** @type {any} */ (globalThis.window)) {
  const loc = win?.location, hist = win?.history;
  let state = initial(), past = /** @type {any[]} */ ([]), future = /** @type {any[]} */ ([]);
  /** @type {Set<(s: State, patch: any) => void>} */ const subs = new Set();
  const snap = () => ({ plot: state.plot, roadEdge: state.roadEdge });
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
  const h0 = fromHash(loc?.hash ?? '');
  state = { ...state, ...h0, site: (h0.step || 1) > 1, maxStep: h0.step || 1 };
  win?.addEventListener?.('hashchange', () => {
    // Change only what the hash holds. A plot equal to the current one (within 1e-6 degrees) is not replaced: no extra compute.
    const o = fromHash(loc?.hash ?? '', state.intent), same = o.plot && o.plot.length === state.plot.length
      && o.plot.every((q, i) => Math.abs(q[0] - state.plot[i][0]) < 1e-6 && Math.abs(q[1] - state.plot[i][1]) < 1e-6);
    if (same) delete o.plot;
    if (o.intent && o.intent.type === state.intent.type) delete o.intent; // keep the same object: no false "recalculated"
    set(o);
  });
  return api;
}
