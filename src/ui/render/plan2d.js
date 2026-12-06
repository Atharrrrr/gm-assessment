// @ts-check
// FEAT-01 (plan view) + FEAT-29: schematic floor plan in SVG (1 unit = 1 m). The rooms come from engine/layout (concept sketch, sizes approximate).
// The plan is turned so that the road side is at the top. Input is the view model `c`; `c.toSvg` flips y for the screen frame.
import { s } from '../dom.js';
import { t } from '../i18n.js';
import { rowLabel } from '../checks.js';
import { fmt } from '../dom.js';
import { centroid, bbox, distLine, pole } from '../geom.js';
import { layoutFloor, specsOn } from '../../engine/layout/index.js';
import { effective } from '../../engine/program/program.js';
import { seqOf } from '../../engine/layout/units.js';

/** @typedef {[number, number]} XY */
let u = 0.1; // metres per screen pixel, set on every render so text keeps a fixed pixel size
const T = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ px, /** @type {string} */ txt, /** @type {Record<string, any>} */ o = {}) =>
  s('text', { x, y, 'font-size': px * u, 'stroke-width': 3 * u, class: 'plan-t' + (o.c ? ' ' + o.c : ''), 'text-anchor': o.a || 'middle', 'font-weight': o.b ? 700 : null, transform: o.rot || null, text: txt });
const tw = (/** @type {string} */ txt, /** @type {number} */ px) => txt.length * px * 0.6 * u; // rough text width in metres (Thai needs the same room)
const pts = (/** @type {number[][]} */ p) => p.map((v) => v[0].toFixed(2) + ',' + v[1].toFixed(2)).join(' ');
/** Unit types, mixed in the ratio of the unit mix (largest deficit first). @param {import('../../state/store.js').State} st @param {number} n */
export function sequence(st, n) { return seqOf(st.intent.type, /** @type {Record<string, number>} */ (st.intent.mix), n); }
/** @typedef {import('../../engine/p3.d.ts').FloorLayout} FloorLayout */
/** @typedef {import('../../engine/p3.d.ts').Room} Room */
const path = (/** @type {XY[]} */ r) => 'M' + pts(r).replace(/ /g, 'L') + 'Z';
const FILL = /** @type {Record<string, string>} */ ({ core: 'var(--accent-soft)', corridor: 'var(--surface-2)', lobby: 'var(--surface-2)', space: 'var(--accent-soft)', unit: 'none' });

/** Floor name as the app shows it: G, then 2, 3 ... (floor index 0 = G, index n = floor n + 1). @param {number} i */
export const floorName = (i) => (i === 0 ? 'G' : String(i + 1));
/** Draw one room: outline, then name and area at its widest point. A name that does not fit gives way to the area, a turned name or a short label. */
function room(/** @type {SVGElement} */ g, /** @type {Room} */ r, /** @type {string} */ name, /** @type {string} */ sub, /** @type {string} */ short = '') {
  const k = r.kind;
  g.append(s('path', { d: path(/** @type {XY[]} */ (r.poly)), fill: FILL[k], stroke: k === 'core' ? 'var(--accent)' : k === 'unit' ? 'var(--muted)' : 'var(--border-strong)', 'stroke-width': k === 'core' ? .25 : .16, 'data-room': r.id, 'data-kind': k }));
  if (!name && !sub) return;
  const [cx, cy] = pole(/** @type {XY[]} */ (r.poly)), bb = bbox(/** @type {XY[]} */ (r.poly)), lw = bb.x1 - bb.x0, h = bb.y1 - bb.y0, px = k === 'corridor' ? 10 : 11.5, rot = `rotate(-90 ${cx.toFixed(2)} ${cy.toFixed(2)})`;
  const fit = (/** @type {string} */ x, /** @type {boolean} */ turned) => !!x && (turned ? tw(x, px) + 4 * u <= h && 14 * u <= lw : tw(x, px) + 4 * u <= lw && 14 * u <= h);
  const two = fit(name, false) && !!sub && tw(sub, px) + 2 * u <= lw && 28 * u <= h;
  if (two) { g.append(T(cx, cy - 2 * u, px, name, { b: 1 }), T(cx, cy + 15 * u, px, sub, { b: 1, c: 'mono' })); return; }
  /** @type {[string, boolean, boolean][]} */ const tries = [[name, false, true], [sub, false, false], [name, true, true], [short, false, true], [sub, true, false], [short, true, true]];
  const w = tries.find(([x, turned]) => fit(x, turned));
  if (w) g.append(T(cx, cy + 4 * u, px, w[0], { b: w[2], c: w[2] ? undefined : 'mono', rot: w[1] ? rot : null }));
}
/** Split the floor groups of an option wherever the programme spaces differ, so each floor with its own spaces can be picked. @param {any[]} rows @param {import('../../state/store.js').State} st */
export function planRows(rows, st) {
  const tot = Math.max(1, ...rows.map((r) => r.to + 1)), prog = effective(/** @type {any} */ (st).program, /** @type {any} */ (st.intent.type), tot);
  const sig = (/** @type {number} */ f) => specsOn(prog, f).map((x) => x.id).join('|'), out = /** @type {any[]} */ ([]);
  for (const r of rows) {
    if (r.parking || r.from < 0 || r.from === undefined) { out.push(r); continue; }
    const first = out.length; let f0 = r.from;
    for (let f = r.from; f <= r.to; f++) if (f === r.to || sig(f + 1) !== sig(f)) { out.push({ ...r, from: f0, to: f, floors: f - f0 + 1, short: f0 === f ? floorName(f0) : `${f0 + 1}–${f + 1}`, typical: false }); f0 = f + 1; }
    if (r.typical) out.slice(first).reduce((b, x) => (x.floors > b.floors ? x : b)).typical = true;
  }
  return out;
}
/** What the last render drew: the inputs of the layout, the edits and the result. The edit controls read it. @type {{ opts: any, design: string, floor: number, edits: any[], L: FloorLayout, names: Record<string, string>, rows: any[], idx: number }|null} */
let ctx = null;
export const planCtx = () => ctx;
/** @type {{ k: string, v: FloorLayout }|null} */ let memo = null; // the layout is kept while the plate, the use, the mix, the programme and the edits stay the same
function layout(/** @type {any} */ o, /** @type {any[]} */ edits) {
  const k = JSON.stringify([o.plate[0][0].map((/** @type {number[]} */ v) => [Math.round(v[0] * 100), Math.round(v[1] * 100)]), o.type, o.mix, o.floors, o.floor, o.program, o.f2f, edits]);
  return (memo && memo.k === k ? memo : (memo = { k, v: layoutFloor({ ...o, edits }) })).v;
}

/** Outline, dashed box and eight handles of the selected room (edit mode). */
function selection(/** @type {Room} */ r) {
  const [x0, y0, x1, y1] = r.rect, hs = 9 * u, xs = [x0, (x0 + x1) / 2, x1], ys = [y0, (y0 + y1) / 2, y1], names = ['nw', 'n', 'ne', 'w', '', 'e', 'sw', 's', 'se'];
  return [s('path', { d: path(/** @type {XY[]} */ (r.poly)), fill: 'none', stroke: 'var(--accent)', 'stroke-width': .5, 'pointer-events': 'none' }),
    s('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: 'none', stroke: 'var(--accent)', 'stroke-width': .15, 'stroke-dasharray': '1 .8', 'pointer-events': 'none' }),
    ...names.map((n, i) => (n ? s('rect', { x: xs[i % 3] - hs / 2, y: ys[Math.floor(i / 3)] - hs / 2, width: hs, height: hs, class: 'plan-h', 'data-h': n, fill: 'var(--surface)', stroke: 'var(--accent)', 'stroke-width': .2 }) : null)).filter((x) => x)];
}
const area0 = (/** @type {XY[]} */ p) => Math.abs(p.reduce((a, v, i) => { const q = p[(i + 1) % p.length]; return a + v[0] * q[1] - q[0] * v[1]; }, 0) / 2);
/**
 * @param {SVGElement} svg
 * @param {import('../../state/store.js').State} st
 * @param {NonNullable<ReturnType<typeof import('../../state/viewmodel.js').toViewModel>>} c
 * @returns {{ label: string, per: number, floors: number }|null} the level shown
 */
export function render(svg, st, c) {
  const o = c.opts[st.opt];
  if (!o || !o.rows.length) { svg.replaceChildren(); ctx = null; return null; }
  const rows = planRows(o.rows, st), idx = Math.min(st.floor === null ? Math.max(0, rows.findIndex((r) => r.typical)) : st.floor, rows.length - 1), lv = rows[idx];
  if (lv.poly.length < 3) { svg.replaceChildren(); ctx = null; return null; }
  const fr = (/** @type {number[][]} */ p) => /** @type {XY[]} */ (p.map((v) => c.toSvg(/** @type {XY} */ (v))));
  const plot = fr(c.plot), a = c.toSvg(c.a), b = c.toSvg(c.b), cen = centroid(fr(lv.poly));
  let th = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  const rt = (/** @type {number[]} */ v, /** @type {number} */ k) => /** @type {XY} */ ([(v[0] - cen[0]) * Math.cos(k) - (v[1] - cen[1]) * Math.sin(k), (v[0] - cen[0]) * Math.sin(k) + (v[1] - cen[1]) * Math.cos(k)]);
  if (rt(centroid(plot), th)[1] < rt(a, th)[1]) th += Math.PI;
  let poly = fr(lv.poly).map((v) => rt(v, th));
  const bb = bbox(poly), sh = (/** @type {number[]} */ v) => /** @type {XY} */ ([v[0] - bb.x0, v[1] - bb.y0]);
  poly = poly.map(sh);
  const Wd = bb.x1 - bb.x0, D = bb.y1 - bb.y0, g = s('g', { 'clip-path': 'url(#plan-clip)' });
  const defs = s('defs', {}, s('clipPath', { id: 'plan-clip' }, s('polygon', { points: pts(poly) })));
  /** @type {SVGElement[]} */ const out = [defs, s('polygon', { points: pts(poly), fill: 'var(--surface)', stroke: 'var(--scene-plot)', 'stroke-width': .35 })];
  const vw = Wd + 14, vh = D + 26, ppu = Math.min((svg.clientWidth || 600) / vw, (svg.clientHeight || 400) / vh) || 1; u = 1 / ppu;
  const eds = /** @type {any[]} */ ((((/** @type {any} */ (st).edits || {})[st.opt]) || {})[lv.from] || []);
  const lo = { plate: /** @type {any} */ ([[poly]]), floor: lv.from, floors: Math.max(1, o.floors), type: st.intent.type, program: effective(/** @type {any} */ (st).program, /** @type {any} */ (st.intent.type), Math.max(1, o.floors)), mix: /** @type {Record<string, number>} */ (st.intent.mix), roadDir: /** @type {[number, number]} */ ([0, -1]), f2f: /** @type {any} */ (st).assumptions?.f2f || 3 }; // the plan frame has the road at the top (low y)
  const lay = lv.parking ? null : layout(lo, eds), names = /** @type {Record<string, string>} */ (Object.create(null)); // ids come from the URL: no prototype keys
  for (const sp of lo.program.spaces) names[sp.id] = sp.custom ? sp.name : t(sp.name);
  ctx = lay ? { opts: lo, design: st.opt, floor: lv.from, edits: eds, L: lay, names, rows, idx } : null;
  if (lv.parking) {
    for (let y = 1; y + 5 < D; y += 16) for (let x = 1; x + 2.5 < Wd; x += 2.5) [y, y + 11.5].forEach((yy) => g.append(s('rect', { x, y: yy, width: 2.5, height: 5, fill: 'none', stroke: 'var(--muted)', 'stroke-width': .1 })));
    g.append(T(Wd / 2, D / 2 - 5.5, 13, t('plan.parking'), { b: 1 }));
  } else if (!lay || !lay.ok) g.append(T(Wd / 2, D / 2, 12, t('plan.small'), { b: 1 })); // odd or tiny plate: outline only
  else {
    const order = ['corridor', 'lobby', 'unit', 'space', 'core'], lab = (/** @type {Room} */ r) => r.kind === 'unit' ? t('unit.' + r.ref) : r.kind === 'space' ? names[r.ref || ''] || r.ref || '' : r.kind === 'corridor' ? t('plan.corr18') : r.kind === 'lobby' ? t('plan.lobby') : r.id === 'core' ? t('plan.core') : t('plan.stair');
    const short = (/** @type {Room} */ r) => r.kind === 'core' && r.id !== 'core' ? t('plan.stairS') : r.kind === 'space' ? (names[r.ref || ''] || '').slice(0, 3) : '';
    [...lay.rooms].sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind)).forEach((r) => room(g, r, lab(r), r.kind === 'unit' || r.kind === 'space' ? `${Math.round(r.area)} m²` : r.id === 'core' ? t('plan.core2') : '', short(r)));
    const r = (/** @type {number} */ x) => fmt(x), sum = (/** @type {string[]} */ ks) => lay.rooms.filter((x) => ks.includes(x.kind)).reduce((n, x) => n + x.area, 0), units = lay.rooms.filter((x) => x.kind === 'unit');
    const hm = sum(['unit']), sp = sum(['space']), cr = sum(['core']), ci = sum(['corridor', 'lobby']), A0 = area0(poly), word = t('layout.w.' + (units.length && units.every((x) => x.ref === 'shop') ? 'retail' : st.intent.type));
    const rest = A0 - hm - sp - cr - ci;
    const parts = [...(hm ? [`${word} ${r(hm)}`] : []), ...(sp ? [`${t('layout.spaces')} ${r(sp)}`] : []), `${t('layout.core')} ${r(cr)}`, `${t('layout.corr')} ${r(ci)}`, `${t('layout.walls')} ${r(rest > -1 ? Math.max(0, rest) : rest)}`]; // a negative rest (rooms overlap) shows as it is
    out.push(T(0, D + 6.5 + 36 * u, 10, `${parts.join(' + ')} = ${r(A0)} m²`, { a: 'start', c: 'plan-room' }));
    const sc = lay.score, fl = floorName(lv.from), line = /** @type {[string, boolean][]} */ ([[t('layout.daylit', { p: fmt(sc.daylitPct) }), false], ...(sc.adjacencyTotal ? [[t('layout.adj', { m: sc.adjacencyMet, n: sc.adjacencyTotal }), false]] : []), ...(lay.unmet.length ? [[t('layout.unmet', { f: fl, l: lay.unmet.map((i) => names[i] || i).join(', ') }), true]] : [])]);
    line.forEach(([x, warn], i) => out.push(T(Wd, D + 6.5 + (20 + 12 * i) * u, 10, x, { a: 'end', c: 'plan-room' + (warn ? ' plan-warn' : '') })));
  }
  out.push(g, s('polygon', { points: pts(poly), fill: 'none', stroke: 'var(--scene-plot)', 'stroke-width': .35 })); // outline on top hides any unit edge
  const sel = /** @type {any} */ (st).planEdit?.on && lay ? lay.rooms.find((x) => x.id === /** @type {any} */ (st).planEdit.sel) : null;
  if (sel) out.push(...selection(sel));
  { // the road side is the polygon side nearest to the turned road line: charcoal and heavy
    const ra = sh(rt(a, th)), rb = sh(rt(b, th));
    const k = poly.map((v, i) => /** @type {[number, number]} */ ([distLine([(v[0] + poly[(i + 1) % poly.length][0]) / 2, (v[1] + poly[(i + 1) % poly.length][1]) / 2], ra, rb), i])).sort((x, y) => x[0] - y[0])[0][1], q = poly[(k + 1) % poly.length];
    out.push(s('line', { x1: poly[k][0], y1: poly[k][1], x2: q[0], y2: q[1], stroke: 'var(--scene-road-facing)', 'stroke-width': .9, 'stroke-linecap': 'butt' }));
  }
  const tk = .8, dim = (/** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ x2, /** @type {number} */ y2, /** @type {string} */ txt, /** @type {boolean} [rot] */ rot = false) => [s('line', { x1, y1, x2, y2, stroke: 'var(--dim)', 'stroke-width': .15 }),
    ...[[x1, y1], [x2, y2]].map(([x, y]) => s('line', { x1: x - tk / 2, y1: y + tk / 2, x2: x + tk / 2, y2: y - tk / 2, stroke: 'var(--dim)', 'stroke-width': .25 })), // end ticks
    T((x1 + x2) / 2, (y1 + y2) / 2 - (rot ? 8 : 4) * u, 11.5, txt, { c: 'mono', rot: rot ? `rotate(90 ${(x1 + x2) / 2} ${(y1 + y2) / 2})` : null })];
  out.push(...dim(0, D + 3, Wd, D + 3, fmt(Wd, 1) + ' m'), ...dim(Wd + 3, 0, Wd + 3, D, fmt(D, 1) + ' m', true));
  const ce = centroid(poly); // long slanted sides get their own length, just outside the outline (the bounding box covers the straight ones)
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy), mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    if (len < 8 || Math.min(Math.abs(dx), Math.abs(dy)) < 0.08 * len) return;
    const k = 2.2 * ((mx - ce[0]) * dy - (my - ce[1]) * dx > 0 ? 1 : -1) / len, ang = Math.atan2(dy, dx) * 180 / Math.PI, a2 = ang > 90 || ang <= -90 ? ang + 180 : ang;
    out.push(T(mx + dy * k, my - dx * k + 3 * u, 10, fmt(len, 1) + ' m', { c: 'mono', rot: `rotate(${a2.toFixed(1)} ${(mx + dy * k).toFixed(2)} ${(my - dx * k).toFixed(2)})` }));
  });
  out.push(T(Wd / 2, -7 * u, 11, t('plan.road', { w: fmt(st.roadWidth) }), { b: 1 }),
    s('line', { x1: 0, y1: D + 6.5, x2: 10, y2: D + 6.5, stroke: 'var(--text)', 'stroke-width': .35 }),
    T(11, D + 6.5 + 4 * u, 11.5, '10 m', { a: 'start', c: 'mono' }), T(0, D + 6.5 + 20 * u, 10, t('plan.approx'), { a: 'start', c: 'plan-room' }));
  svg.setAttribute('viewBox', `-5 -7 ${vw} ${vh}`);
  svg.replaceChildren(...out);
  svg.setAttribute('aria-label', t('plan.aria', { k: o.key, l: rowLabel(lv), a: fmt(lv.per) }));
  return lv;
}
