// @ts-check
// FEAT-10 (live pipeline): adapter from the engine Result to the view model `c` that the prototype views read
// (same shape as the prototype mock-calc compute() output). Pure: no DOM.
// Coordinates are local metres in the site.ring frame (x east, y north), not the prototype screen frame.
//
// Fields with no real engine data (placeholder, and what fills them):
//   opts.X.avgUnit   net sellable area / units (0 when there are no units)
//   opts.X.units     office: net area / 120 m² (the prototype's own assumption); condo and hotel: engine value
//   opts.X.unitLabel the prototype English word per building type (Homes, Suites, Rooms); the UI may translate it
//   opts.X.name/shape  engine name, and 'Terraced' / 'Slender'; the UI may replace them with translated text
//   opts.X.color     the prototype CSS variables
//   opts.X.podium    always 0 (podium parking is not modelled; the basement is in basementRows)
//   opts.X.F         largest floor plate (m²) of the schedule
//   rows[].typical   the row with the most floors (above the ground floor)
//   env.cap          23 for the low-rise envelope, null for the high-rise one
//   env.setback/law  road side and neighbour side setback of the lowest band (m)
//   env.poly/z       ground plate of the shown envelope; z = lower of the height cap and the road plane at each corner
// c.fe is the LOCAL ring edge index; c.inputEdge is the input (state.plot) index of the same edge. c.toSvg(pt) flips y for the prototype renderers.
//   c.env.z is [] and c.env.blocked holds the reason when the envelope is not allowed.
// Extra fields (not in the prototype): plot (the local ring the views draw), rules, warnings, ruleSetVersion,
//   missing {A,B} (reason text when a design is null), opts.X.basementRows, opts.X.notes, checks[].info.
import { floorTable } from '../engine/designs/table.js';
import { toInputs } from './store.js';
import { multiArea, ringArea } from '../engine/geo/polygon.js';

/** @typedef {import('../engine/types').Result & { rowM: number, buildingType: string }} FullResult */
const COLOR = { A: 'var(--scene-design-a)', B: 'var(--scene-design-b)' };
const SHAPE = { A: 'Terraced', B: 'Slender' };
const UNIT_LABEL = { condo: 'Homes', office: 'Suites', hotel: 'Rooms' };
const OFFICE_UNIT_M2 = 120;
const NET = 0.75; // shortcut: the engine uses NET_RATIO 0.75; wire netToGross through when the UI exposes it.

/** Local metres (y north) to the prototype screen frame (y down): use for every point the prototype renderers draw. */
export const frame = (/** @type {[number, number]} */ p) => /** @type {[number, number]} */ ([p[0], -p[1]]);

const num = (/** @type {number} */ v) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en') : String(Math.round(v * 10) / 10));
/** Largest outer ring of a multi-polygon. @param {import('../engine/types').MultiPoly} mp */
const outer = (mp) => (mp.length ? mp.reduce((b, p) => (ringArea(p[0]) > ringArea(b[0]) ? p : b))[0] : []);

/** @param {import('../engine/types').Design} d @param {string} type @param {number} A @param {number} ntg net-to-gross ratio */
function option(d, type, A, ntg) {
  const t = floorTable(d), up = d.floors.filter((f) => f.index >= 0);
  const plate = (/** @type {number} */ i) => outer(d.floors.find((f) => f.index === i)?.plate ?? []);
  const rows = t.rows.filter((x) => x.inFar).map((x) => ({ label: x.label, short: x.short, floors: x.count, per: Math.round(x.areaEach),
    poly: plate(x.from), z0: x.z0, z1: x.z1, total: x.total, typical: false, parking: false }));
  const mostFloors = rows.filter((x) => x.short !== 'G').reduce((b, x) => (!b || x.floors > b.floors ? x : b), /** @type {any} */ (null));
  if (mostFloors) mostFloors.typical = true;
  const net = ntg * up.filter((f) => f.index > 0).reduce((s, f) => s + f.area, 0);
  const units = type === 'office' ? Math.floor(net / OFFICE_UNIT_M2) : d.units;
  const checks = d.checks.map((c) => ({ id: c.ruleId, label: c.label, info: c.pass === 'info', pass: c.pass !== false,
    text: c.pass === 'info' ? '' : `${num(c.measured)} ${c.unit} (limit ${c.op} ${num(c.limit)} ${c.unit})${c.where ? `, ${c.where}` : ''}` }));
  const scored = checks.filter((c) => !c.info);
  return { key: d.key, name: d.name, shape: SHAPE[d.key], color: COLOR[d.key], floors: up.length, height: d.heightRoofDeck, GFA: d.gfa, FAR: d.far,
    units, unitLabel: UNIT_LABEL[/** @type {keyof typeof UNIT_LABEL} */ (type)] ?? 'units', avgUnit: units ? net / units : 0,
    parkReq: d.parkingRequired, parkProv: d.parkingProvided, open: 100 * d.openSpace / A, openReq: 100 * d.openRequired / A,
    rows, checks, pass: scored.filter((c) => c.pass).length, total: scored.length,
    F: Math.max(0, ...rows.map((x) => x.per)), cover: d.groundCover, podium: 0,
    basementRows: t.rows.filter((x) => !x.inFar), notes: d.notes };
}

/**
 * @param {import('../engine/types').ComputeReply|null} result
 * @param {import('./store.js').State} state
 * @returns {ReturnType<typeof build>|null} null when there is no usable result (the views show their "nothing to draw" text)
 */
export function toViewModel(result, state) {
  return result && result.ok ? build(/** @type {FullResult} */ (result), state) : null;
}

/** @param {FullResult} r @param {import('./store.js').State} s */
function build(r, s) {
  const ring = r.site.ring, A = r.site.area, W = r.rowM, fe = r.site.roadEdges[0] ?? 0, n = ring.length;
  const e = (!s.env.highrise ? r.envelopes[0] : r.envelopes[1].allowed ? r.envelopes[1] : r.envelopes[0]);
  const ground = e.slices[0]?.plate ?? [];
  const lawP = e.allowed && ground.length ? outer(ground) : [], lawArea = multiArea(ground);
  const poly = s.env.setbacks && lawP.length ? lawP : ring;
  const top = s.env.far && e.farLineZ !== undefined ? Math.min(e.farLineZ, e.hDisplay) : e.hDisplay;
  const pl = e.plane;
  const z = !e.allowed ? [] : poly.map((p) => Math.max(0, Math.min(top, s.env.roadPlane && pl ? 2 * (pl.nx * p[0] + pl.ny * p[1] + pl.c) : Infinity)));
  const sb = e.bands[0]?.setbacks ?? [], side = sb.filter((_, i) => !r.site.roadEdges.includes(i));
  const setback = { front: sb[fe] ?? 0, side: side.length ? Math.min(...side) : 0 };
  const ng = toInputs(s).assumptions.netToGross, ntg = ng > 0 && ng <= 1 ? ng : NET;
  const type = /** @type {string} */ (r.buildingType), why = (/** @type {'A'|'B'} */ k) =>
    r.warnings.find((w) => w.code === `NO_DESIGN_${k}`)?.text ?? r.warnings.find((w) => ['NOT_ALLOWED', 'NO_ENVELOPE', 'BAD_RING'].includes(w.code))?.text ?? 'No design fits this plot with these settings.';
  const of = (/** @type {'A'|'B'} */ k) => { const d = r.designs.find((x) => x.key === k); return d ? option(d, type, A, ntg) : null; };
  const opts = { A: of('A'), B: of('B') };
  return {
    A, W, fe, inputEdge: r.site.edges[fe]?.src ?? 0, toSvg: frame, a: ring[fe], b: ring[(fe + 1) % n], lengths: r.site.edges.map((x) => x.length), rai: r.site.areaRai, hr: W >= 10,
    env: { poly, z, area: s.env.setbacks ? lawArea : A, setback, law: setback, lawP, lawArea, hMax: Math.max(0, ...z), blocked: e.allowed ? null : (e.reason ?? 'No building is allowed here.'), cap: e.regime === 'low' ? 23 : null,
      allowed: e.allowed, reason: e.reason },
    opts, missing: { A: opts.A ? null : why('A'), B: opts.B ? null : why('B') },
    plot: ring, rules: r.rules, warnings: r.warnings, ruleSetVersion: r.ruleSetVersion,
  };
}
