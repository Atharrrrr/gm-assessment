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
//   env.hLaw is the legal top before the display cap (Infinity when no height rule applies).
//   env.z is the road-plane limit per corner, capped at hDisplay (23 m low-rise): the legal envelope. env.farZ is the FAR-line height (a capacity line, null when the FAR toggle is off).
// c.fe is the LOCAL ring edge index; c.inputEdge is the input (state.plot) index of the same edge. c.toSvg(pt) flips y for the prototype renderers.
//   c.env.z is [] and c.env.blocked holds the reason when the envelope is not allowed.
// Extra fields (not in the prototype): plot (the local ring the views draw), rules, warnings, ruleSetVersion,
//   missing {A,B,C}, roads (road sides), corner (CORNER_PLOT warning), zone ({code,far,osrPctGfa} or null) (reason text when a design is null), opts.X.basementRows, opts.X.notes, checks[].info.
import { floorTable } from '../engine/designs/table.js';
import { toInputs } from './store.js';
import { multiArea, ringArea } from '../engine/geo/polygon.js';
import { t } from '../ui/i18n.js';

/** @typedef {import('../engine/types').Result & { rowM: number, buildingType: string }} FullResult */
const COLOR = { A: 'var(--scene-design-a)', B: 'var(--scene-design-b)', C: 'var(--scene-design-c)' };
const SHAPE = { A: 'Terraced', B: 'Slender', C: 'Twin towers' };
const UNIT_LABEL = { condo: 'Homes', office: 'Suites', hotel: 'Rooms', retail: 'Shops', mixed: 'Homes' };
const OFFICE_UNIT_M2 = 120;
const NET = 0.75; // shortcut: the engine uses NET_RATIO 0.75; wire netToGross through when the UI exposes it.

/** Local metres (y north) to the prototype screen frame (y down): use for every point the prototype renderers draw. */
export const frame = (/** @type {[number, number]} */ p) => /** @type {[number, number]} */ ([p[0], -p[1]]);

const num = (/** @type {number} */ v) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en') : String(Math.round(v * 10) / 10));
/** Largest outer ring of a multi-polygon. @param {import('../engine/types').MultiPoly} mp */
const outer = (mp) => (mp.length ? mp.reduce((b, p) => (ringArea(p[0]) > ringArea(b[0]) ? p : b))[0] : []);

/** Plain text of one check, in the chosen language. Equal-type rows say matches or does not match; yes/no rows show only the label.
 * @param {import('../engine/types').Check} c */
export function checkText(c) {
  if (c.pass === 'info') return '';
  const where = c.where ? ', ' + c.where.replace(/floor (\d+)/, (_, n) => t('ck.w.floor', { n })).replace(/plot side (\d+)/, (_, n) => t('ck.w.side', { n })).replace('roof deck', t('ck.w.roof')).replace('whole building', t('ck.w.whole')) : '';
  const unit = c.unit === 'cars' || c.unit === 'rooms' ? t('ck.u.' + c.unit) : c.unit, val = (/** @type {number} */ v) => `${num(v)} ${unit}`.trim();
  if (c.ruleId === 'R-PLANE') return t('ck.lim.max', { m: `${num(c.limit)} m`, l: `${num(c.measured)} m` }) + where; // engine row: allowed >= top; read it as top <= allowed
  if (c.op === '==') return c.unit.trim() === '' && (c.limit === 1 || c.limit === 0) ? '' : t(c.pass ? 'ck.matches' : 'ck.nomatch') + where;
  return t(c.op === '<=' ? 'ck.lim.max' : 'ck.lim.min', { m: val(c.measured), l: val(c.limit) }) + where;
}

/** @param {import('../engine/types').Design} d @param {string} type @param {number} A @param {number} ntg net-to-gross ratio */
function option(d, type, A, ntg) {
  const t = floorTable(d), up = d.floors.filter((f) => f.index >= 0);
  const plate = (/** @type {number} */ i) => outer(d.floors.find((f) => f.index === i)?.plate ?? []);
  // FEAT-17: every outer ring of the plate, so design C shows both towers. One mass gives one ring.
  const masses = (/** @type {number} */ i) => (d.floors.find((f) => f.index === i)?.plate ?? []).map((p) => p[0]);
  const rows = t.rows.filter((x) => x.inFar).map((x) => ({ label: x.label, short: x.short, from: x.from, to: x.to, use: x.use, floors: x.count, per: Math.round(x.areaEach),
    poly: plate(x.from), polys: masses(x.from), z0: x.z0, z1: x.z1, total: x.total, typical: false, parking: false }));
  const mostFloors = rows.filter((x) => x.short !== 'G').reduce((b, x) => (!b || x.floors > b.floors ? x : b), /** @type {any} */ (null));
  if (mostFloors) mostFloors.typical = true;
  const lay = d.layout, net = lay ? lay.totals.sellableM2 : ntg * up.filter((f) => f.index > 0).reduce((s, f) => s + f.area, 0);
  const units = type === 'office' && !lay ? Math.floor(net / OFFICE_UNIT_M2) : d.units;
  // raw: the engine check, so the view can translate it when the language changes (not copied into the report JSON)
  const checks = d.checks.map((c) => Object.defineProperty({ id: c.ruleId, label: c.label, info: c.pass === 'info', pass: c.pass !== false, text: checkText(c) }, 'raw', { value: c }));
  const scored = checks.filter((c) => !c.info);
  return { key: d.key, name: d.name, shape: SHAPE[d.key], color: COLOR[d.key], floors: up.length, height: d.heightRoofDeck, GFA: d.gfa, FAR: d.far,
    units, unitLabel: UNIT_LABEL[/** @type {keyof typeof UNIT_LABEL} */ (type)] ?? 'units', avgUnit: units ? net / units : 0,
    parkReq: d.parkingRequired, parkProv: d.parkingProvided, open: 100 * d.openSpace / A, openReq: 100 * d.openRequired / A,
    rows, checks, pass: scored.filter((c) => c.pass).length, total: scored.length,
    F: Math.max(0, ...rows.map((x) => x.per)), cover: d.groundCover, podium: 0,
    basementRows: t.rows.filter((x) => !x.inFar), notes: d.notes, layout: lay ?? null, regime: d.regime };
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
  // The rule toggles are a step-3 'what if' view; from step 4 on, the drawn envelope is the legal one that the designs use.
  const tg = s.step === 3 ? s.env : { setbacks: true, roadPlane: true, highrise: true, far: true };
  const e = (!tg.highrise ? r.envelopes[0] : r.envelopes[1].allowed ? r.envelopes[1] : r.envelopes[0]);
  const ground = e.slices[0]?.plate ?? [];
  const lawP = e.allowed && ground.length ? outer(ground) : [], lawArea = multiArea(ground);
  const poly = tg.setbacks && lawP.length ? lawP : ring;
  const top = e.regime === 'low' ? e.hDisplay : Math.max(e.hDisplay, 1.25 * Math.max(0, ...r.designs.map((d) => d.heightTop))); // high-rise: no fixed limit, so the display cap is 25 % above the tallest design; the legal envelope: setbacks and road plane (23 m in the low regime); the FAR line is a capacity line, not a limit
  const pl = e.plane;
  const zLaw = !e.allowed ? [] : poly.map((p) => tg.roadPlane && pl ? 2 * (pl.nx * p[0] + pl.ny * p[1] + pl.c) : Infinity);
  const z = zLaw.map((v) => Math.max(0, Math.min(top, v)));
  // hLaw: the real legal top (plane is linear, so its max is at a corner); Infinity = no height rule. hMax is only the drawn top.
  const hLaw = Math.max(0, ...zLaw.map((v) => (e.regime === 'low' ? Math.min(top, v) : v)));
  const sb = e.bands[0]?.setbacks ?? [], side = sb.filter((_, i) => !r.site.roadEdges.includes(i));
  const setback = { front: sb[fe] ?? 0, side: side.length ? Math.min(...side) : 0 };
  const ng = toInputs(s).assumptions.netToGross, ntg = ng > 0 && ng <= 1 ? ng : NET;
  const type = /** @type {string} */ (r.buildingType), why = (/** @type {'A'|'B'|'C'} */ k) =>
    r.warnings.find((w) => w.code === `NO_DESIGN_${k}`)?.text ?? r.warnings.find((w) => ['NOT_ALLOWED', 'NO_ENVELOPE', 'BAD_RING'].includes(w.code))?.text ?? 'No design fits this plot with these settings.';
  const of = (/** @type {'A'|'B'|'C'} */ k) => { const d = r.designs.find((x) => x.key === k); return d ? option(d, type, A, ntg) : null; };
  // FEAT-16b: the road sides for the views: [{ id, rowM, edges (input indexes), frontageM }]. Old engine replies have no site.roads: one road from the first side.
  const roads = (r.site.roads ?? [{ id: 'r0', rowM: W, edges: r.site.roadEdges.map((i) => r.site.edges[i]?.src ?? i), frontageM: Math.max(0, ...r.site.roadEdges.map((i) => r.site.edges[i]?.length ?? 0)) }]).map((x) => ({ ...x }));
  // FEAT-35: a proposal that does not make sense on this plot is not shown as if it did
  const stop = r.findings?.find((f) => f.level === 'stop') ?? null;
  const opts = { A: stop ? null : of('A'), B: stop ? null : of('B'), C: stop ? null : of('C') };
  return {
    A, W, fe, inputEdge: r.site.edges[fe]?.src ?? 0, toSvg: frame, a: ring[fe], b: ring[(fe + 1) % n], lengths: r.site.edges.map((x) => x.length), rai: r.site.areaRai, hr: W >= 10,
    env: { poly, z, area: tg.setbacks ? lawArea : A, setback, law: setback, lawP, lawArea, hMax: Math.max(0, ...z), hLaw, farZ: tg.far && e.allowed && e.farLineZ !== undefined ? e.farLineZ : null, blocked: e.allowed ? null : (e.reason ?? 'No building is allowed here.'), cap: e.regime === 'low' ? 23 : null,
      allowed: e.allowed, reason: e.reason, regime: e.regime, gfaMax: e.gfaMax, volume: (e.slices ?? []).reduce((v, x) => v + x.area * (x.z1 - x.z0), 0) }, // FEAT-18: read by the JSON export
    opts, missing: { A: opts.A ? null : why('A'), B: opts.B ? null : why('B'), C: opts.C ? null : why('C') },
    roads, corner: r.warnings.some((w) => w.code === 'CORNER_PLOT'), zone: r.zone ?? null,
    best: stop ? null : r.best ?? null, findings: r.findings ?? [], stop, fits: r.fits ?? {}, program: r.program ?? null,
    plot: ring, rules: r.rules, warnings: r.warnings, ruleSetVersion: r.ruleSetVersion,
  };
}
