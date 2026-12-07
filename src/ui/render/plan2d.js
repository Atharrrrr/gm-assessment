// @ts-check
// FEAT-01 (plan view) + FEAT-29/36: the floor plan in SVG (1 unit = 1 m): walls, windows, doors, rooms and furniture from the engine layout (concept, sizes approximate).
// The plan is turned so that the road side is at the top. Input is the view model `c`; `c.toSvg` flips y for the screen frame.
import { s, fmt } from '../dom.js';
import { t } from '../i18n.js';
import { rowLabel } from '../checks.js';
import { centroid, bbox, distLine, pole, inside } from '../geom.js';
import { applyEdits, pairOf } from '../../engine/layout/edits.js';
import { furnish, windows, doorOf } from './furnish.js';

/** @typedef {[number, number]} XY */
/** @typedef {import('../../engine/p3.d.ts').FloorLayout} FloorLayout */
/** @typedef {import('../../engine/p3.d.ts').Room} Room */
let u = 0.1; // metres per screen pixel, set on every render so text keeps a fixed pixel size
const T = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ px, /** @type {string} */ txt, /** @type {Record<string, any>} */ o = {}) =>
  s('text', { x, y, 'font-size': px * u, 'stroke-width': 3 * u, class: 'plan-t' + (o.c ? ' ' + o.c : ''), 'text-anchor': o.a || 'middle', 'font-weight': o.b ? 700 : null, transform: o.rot || null, text: txt });
const tw = (/** @type {string} */ txt, /** @type {number} */ px) => txt.length * px * 0.6 * u; // rough text width in metres (Thai needs the same room)
const pts = (/** @type {number[][]} */ p) => p.map((v) => v[0].toFixed(2) + ',' + v[1].toFixed(2)).join(' ');
const line = (/** @type {number[][]} */ r) => 'M' + pts(r).replace(/ /g, 'L'), path = (/** @type {number[][]} */ r) => line(r) + 'Z';

/** Floor name as the app shows it: G, then 2, 3 ... (floor index 0 = G, index n = floor n + 1). @param {number} i */
export const floorName = (i) => (i === 0 ? 'G' : String(i + 1));
/** Name of a room. @param {Room} r @param {Record<string, string>} names names of the programme spaces */
export const roomName = (r, names) => r.name || (r.kind === 'unit' ? t('unit.' + r.ref) : r.kind === 'space' ? names[r.ref || ''] || t('f28.sp.' + r.ref) : r.kind === 'corridor' ? t('plan.corr18') : r.kind === 'lobby' ? t('plan.lobby')
  : r.kind === 'free' ? t('f36.free') : r.kind === 'service' ? t('f36.store') : r.ref === 'stair' ? t('plan.stair') : t('plan.core'));

/** Name and area of a room, at the widest point of its living room or of the whole room. A name that does not fit is turned; then the area only. */
function label(/** @type {SVGElement} */ g, /** @type {XY[][]} */ polys, /** @type {string} */ name, /** @type {string} */ sub, /** @type {boolean} */ dim) {
  const px = 11, c = dim ? 'plan-dim' : undefined;
  const tries = /** @type {[string, string, boolean][]} */ ([[name, sub, false], [name, sub, true], [name, '', false], [name, '', true], [sub, '', false], [sub, '', true]]);
  for (const [a, b, turned] of tries) for (const poly of polys) for (const mid of [true, false]) { // the middle of the room first, then its widest point
    if (!a) continue;
    const bb = bbox(poly), W = bb.x1 - bb.x0, H = bb.y1 - bb.y0, len = Math.max(tw(a, px), tw(b, px)) + 4 * u, tall = (b ? 28 : 14) * u, [tx, ty] = turned ? [tall, len] : [len, tall];
    if (tx > W || ty > H) continue;
    const q = mid ? [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2] : pole(poly), clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi, /** @type {number} */ k) => Math.max(lo + k / 2, Math.min(hi - k / 2, v)); // the whole text stays inside the room
    const x = clamp(q[0], bb.x0, bb.x1, tx), y = clamp(q[1], bb.y0, bb.y1, ty), rot = turned ? `rotate(-90 ${x.toFixed(2)} ${y.toFixed(2)})` : null;
    if (![[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0], [0, 1], [0, -1]].every(([i, j]) => inside(poly, x + i * tx * 0.42, y + j * ty * 0.42))) continue;
    g.append(T(x, y + (b ? -2 : 4) * u, px, a, { b: a === name, c, rot })); if (b) g.append(T(x, y + 12 * u, px - 1, b, { c: 'mono' + (c ? ' ' + c : ''), rot }));
    return;
  }
}
/** Split the floor groups of an option wherever the floor plan differs, so each different plan can be picked. @param {any[]} rows @param {import('../../engine/p3.d.ts').DesignLayout|null} [lay] */
export function planRows(rows, lay) {
  const out = /** @type {any[]} */ ([]);
  for (const r of rows) {
    if (!lay || r.parking || r.from === undefined || r.from < 0) { out.push(r); continue; }
    const first = out.length; let f0 = r.from;
    for (let f = r.from; f <= r.to; f++) if (f === r.to || lay.map[f + 1] !== lay.map[f]) { out.push({ ...r, from: f0, to: f, floors: f - f0 + 1, short: f0 === f ? floorName(f0) : `${f0 + 1}–${f + 1}`, typical: false }); f0 = f + 1; }
    if (r.typical) out.slice(first).reduce((b, x) => (x.floors > b.floors ? x : b)).typical = true;
  }
  return out;
}
/** What the last render drew. The edit controls read it. floor = the floor that holds the edits of this plan (equal floors share one plan).
 * @type {{ design: string, floor: number, edits: any[], L: FloorLayout, plate: any, specs: any[], names: Record<string, string>, rows: any[], idx: number, toPlan: (p: number[]) => XY, toLocal: (p: number[]) => XY }|null} */
let ctx = null;
export const planCtx = () => ctx;

/** Zoom of the plan: a factor, and the middle of the view (0..1 of the full view). */
const zoom = { k: 1, x: 0.5, y: 0.5, key: '' };
let full = [0, 0, 1, 1];
const viewBox = () => { const [x, y, w, h] = full, W = w / zoom.k, H = h / zoom.k; return `${x + w * zoom.x - W / 2} ${y + h * zoom.y - H / 2} ${W} ${H}`; };
/** Change the zoom by a factor (0 = show all) and move the view by a share of the window. @param {SVGElement} svg @param {number} f @param {number} [dx] @param {number} [dy] */
export function zoomPlan(svg, f, dx = 0, dy = 0) {
  zoom.k = f === 0 ? 1 : Math.max(1, Math.min(6, zoom.k * f));
  const m = 0.5 / zoom.k, lim = (/** @type {number} */ v) => Math.max(m, Math.min(1 - m, v));
  zoom.x = f === 0 ? 0.5 : lim(zoom.x + dx / zoom.k); zoom.y = f === 0 ? 0.5 : lim(zoom.y + dy / zoom.k);
  svg.setAttribute('viewBox', viewBox());
}
const area0 = (/** @type {number[][]} */ p) => Math.abs(p.reduce((a, v, i) => { const q = p[(i + 1) % p.length]; return a + v[0] * q[1] - q[0] * v[1]; }, 0) / 2);
/** The part of a home that holds its name: the living room, or the whole home. @param {Room} r @returns {XY[]} */
const namePart = (r) => /** @type {XY[]} */ ((r.parts ?? []).find((p) => ['living', 'work', 'sales', 'sleep'].includes(p.k) && p.poly.length > 2 && area0(p.poly) > 9)?.poly ?? r.poly);
/** Middle of the wall between two neighbours on one façade (left, right). @param {Room} l @param {Room} r @returns {XY} */
export function wallMid(l, r) {
  const [ax, ay, ux, uy] = /** @type {number[]} */ (l.fr), x = /** @type {number[]} */ (r.x)[0];
  const at = (/** @type {number[][]} */ p) => p.map((v) => [(v[0] - ax) * ux + (v[1] - ay) * uy, -(v[0] - ax) * uy + (v[1] - ay) * ux]).filter((v) => Math.abs(v[0] - x) < 0.06).map((v) => v[1]);
  const ys = [...at(l.poly), ...at(r.poly)], y = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 2;
  return [ax + ux * x - uy * y, ay + uy * x + ux * y];
}

/**
 * @param {SVGElement} svg
 * @param {import('../../state/store.js').State} st
 * @param {NonNullable<ReturnType<typeof import('../../state/viewmodel.js').toViewModel>>} c
 * @param {{ preview?: any }} [o2] preview: one more edit to show (a wall that is being dragged)
 * @returns {{ label: string, per: number, floors: number }|null} the level shown
 */
export function render(svg, st, c, o2 = {}) {
  const o = c.opts[/** @type {'A'} */ (st.opt)];
  if (!o || !o.rows.length) { svg.replaceChildren(); ctx = null; return null; }
  const rows = planRows(o.rows, o.layout), idx = Math.min(st.floor === null ? Math.max(0, rows.findIndex((r) => r.typical)) : st.floor, rows.length - 1), lv = rows[idx];
  if (lv.poly.length < 3) { svg.replaceChildren(); ctx = null; return null; }
  const polys = /** @type {XY[][]} */ (lv.polys?.length ? [...lv.polys].sort((p, q) => area0(q) - area0(p)) : [lv.poly]);
  const a = c.toSvg(c.a), b = c.toSvg(c.b), plot = c.plot.map((v) => c.toSvg(/** @type {XY} */ (v))), cen = centroid(polys[0].map((v) => c.toSvg(v)));
  let th = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  const rt = (/** @type {number[]} */ v, /** @type {number} */ k) => /** @type {XY} */ ([(v[0] - cen[0]) * Math.cos(k) - (v[1] - cen[1]) * Math.sin(k), (v[0] - cen[0]) * Math.sin(k) + (v[1] - cen[1]) * Math.cos(k)]);
  if (rt(centroid(plot), th)[1] < rt(a, th)[1]) th += Math.PI;
  const bb = bbox(polys.flat().map((v) => rt(c.toSvg(v), th)));
  const X = (/** @type {number[]} */ p) => { const q = rt(c.toSvg(/** @type {XY} */ (p)), th); return /** @type {XY} */ ([q[0] - bb.x0, q[1] - bb.y0]); };
  const toLocal = (/** @type {number[]} */ q) => { const x = q[0] + bb.x0, y = q[1] + bb.y0, k = -th; return /** @type {XY} */ ([x * Math.cos(k) - y * Math.sin(k) + cen[0], -(x * Math.sin(k) + y * Math.cos(k) + cen[1])]); }; // toSvg flips y
  const P = polys.map((r) => r.map(X)), poly = P[0], Wd = bb.x1 - bb.x0, D = bb.y1 - bb.y0;
  const cw = svg.clientWidth || 600, ch = svg.clientHeight || 400, ppu = Math.max(Math.min(cw / (Wd + 12), (ch - 96) / (D + 9.5)), 1), vw = cw / ppu, vh = ch / ppu; // 96 px for the texts above and below
  const zk = st.opt + idx + vw.toFixed(0) + vh.toFixed(0); if (zoom.key !== zk) Object.assign(zoom, { k: 1, x: 0.5, y: 0.5, key: zk });
  u = 1 / (ppu * zoom.k);
  const L0 = o.layout, home = L0 ? L0.map.indexOf(L0.map[lv.from]) : lv.from, eds = /** @type {any[]} */ (/** @type {any} */ (st).edits?.[st.opt]?.[home] ?? []);
  const base = lv.parking || !L0 ? null : L0.floors[L0.map[lv.from]], specs = c.program?.spaces ?? [], names = /** @type {Record<string, string>} */ (Object.create(null)); // ids come from the URL: no prototype keys
  for (const sp of specs) names[sp.id] = sp.custom ? sp.name : t(sp.name);
  const plate = polys.map((r) => [r]), tail = [...eds.slice(base?.applied ?? 0), ...(o2.preview ? [o2.preview] : [])];
  const lay = base && tail.length ? applyEdits(base, /** @type {any} */ (plate), tail, specs) : base; // edits the engine has not answered yet show at once
  ctx = base && lay ? { design: st.opt, floor: home, edits: eds, L: lay, plate, specs, names, rows, idx, toPlan: X, toLocal } : null;
  const w = (/** @type {number} */ m, /** @type {number} */ px) => Math.max(m, px * u); // a line width in metres, never thinner than px on screen
  const outline = () => P.map((p) => s('polygon', { points: pts(p), class: 'pl-ext', 'stroke-width': w(0.35, 2.4) }));
  /** @type {SVGElement[]} */ const out = P.map((p) => s('polygon', { points: pts(p), class: 'pl-plate' }));
  if (lv.parking) {
    const g = s('g', {});
    for (let y = 1; y + 5 < D; y += 16) for (let x = 1; x + 2.5 < Wd; x += 2.5) [y, y + 11.5].forEach((yy) => g.append(s('rect', { x, y: yy, width: 2.5, height: 5, fill: 'none', stroke: 'var(--muted)', 'stroke-width': .1 })));
    g.append(T(Wd / 2, D / 2 - 5.5, 13, t('plan.parking'), { b: 1 })); out.push(g, ...outline());
  } else if (!lay || !lay.ok) out.push(...outline(), T(Wd / 2, D / 2, 12, t('plan.small'), { b: 1 })); // odd or tiny plate: outline only
  else {
    const fills = s('g', {}), parts = s('g', { class: 'pl-parts' }), fur = s('g', { class: 'pl-fur' }), walls = s('g', {}), doors = s('g', {}), wins = s('g', {}), labels = s('g', {});
    const order = ['corridor', 'free', 'service', 'lobby', 'space', 'unit', 'core'];
    for (const r of [...lay.rooms].sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind))) {
      const q = r.poly.map(X), rings = [r.poly, ...(r.holes ?? [])].map((z) => path(z.map(X))).join('');
      fills.append(s('path', { d: rings, class: `pl-${r.kind} pl-u-${r.ref ?? ''}`, 'fill-rule': 'evenodd', 'data-room': r.id, 'data-kind': r.kind }));
      for (const p of r.parts ?? []) if (!['living', 'work', 'sales'].includes(p.k)) parts.append(s('path', { d: path(p.poly.map(X)), class: 'pl-p-' + p.k, 'stroke-width': w(0.08, 0.8) }));
      const F = furnish(r), dd = F.filter((x) => !x.c).map((x) => (x.open ? line(x.p.map(X)) : path(x.p.map(X)))).join('');
      for (const x of F) if (x.c) fur.append(s('path', { d: path(x.p.map(X)), class: 'pl-f-' + x.c, 'stroke-width': w(0.04, 0.6) }));
      if (dd) fur.append(s('path', { d: dd, 'stroke-width': w(0.04, 0.6) }));
      if (r.kind !== 'corridor') walls.append(s('path', { d: path(q), class: 'pl-wall', 'stroke-width': r.kind === 'core' ? w(0.25, 1.6) : w(0.16, 1.2) }));
      const dr = doorOf(r);
      if (dr) doors.append(s('path', { d: line(dr.gap.map(X)), class: 'pl-gap', 'stroke-width': w(0.3, 2) }), s('path', { d: line(dr.leaf.map(X)), class: 'pl-door', 'stroke-width': w(0.05, 0.7) }));
      for (const ring of polys) for (const ab of windows(r, ring)) { const d = line(ab.map(X)); wins.append(s('path', { d, class: 'pl-win0', 'stroke-width': w(0.35, 2.4) }), s('path', { d, class: 'pl-win', 'stroke-width': w(0.1, 1) })); }
      const quiet = ['corridor', 'service', 'core'].includes(r.kind);
      if (r.kind !== 'corridor' || (r.area > 30 && !r.holes)) label(labels, r.kind === 'unit' ? [namePart(r).map(X), q] : [q], roomName(r, names), r.kind === 'corridor' || r.kind === 'core' ? '' : `${Math.round(r.area)} m²`, quiet);
    }
    out.push(fills, parts, fur, walls, doors, ...outline(), wins, labels);
    const r = (/** @type {number} */ x) => fmt(x), sum = (/** @type {string[]} */ ks) => lay.rooms.filter((x) => ks.includes(x.kind)).reduce((n, x) => n + x.area, 0), units = lay.rooms.filter((x) => x.kind === 'unit');
    const A0 = polys.reduce((n, p) => n + area0(p), 0), word = t('layout.w.' + (units.length && units.every((x) => x.ref === 'shop') ? 'retail' : st.intent.type)), hm = sum(['unit']), sp = sum(['space', 'lobby', 'free']), cr = sum(['core']), ci = sum(['corridor']), sv = sum(['service']);
    const bits = [...(hm ? [`${word} ${r(hm)}`] : []), ...(sp ? [`${t('layout.spaces')} ${r(sp)}`] : []), `${t('layout.core')} ${r(cr)}`, `${t('layout.corr')} ${r(ci)}`, ...(sv ? [`${t('f36.store')} ${r(sv)}`] : []), ...(A0 - hm - sp - cr - ci - sv >= 0.5 ? [`${t('layout.walls')} ${r(A0 - hm - sp - cr - ci - sv)}`] : [])];
    out.push(T(0, D + 6.5 + 34 * u, 10, `${bits.join(' + ')} = ${r(A0)} m²`, { a: 'start', c: 'plan-room' }));
    const sc = lay.score, lines = /** @type {[string, boolean][]} */ ([...(sc.adjacencyTotal ? [[t('layout.adj', { m: sc.adjacencyMet, n: sc.adjacencyTotal }), false]] : []),
      ...(lay.unmet.length ? [[t('layout.unmet', { f: floorName(lv.from), l: lay.unmet.map((i) => names[i] || i).join(', ') }), true]] : [])]);
    lines.forEach(([x, warn], i) => out.push(T(0, D + 6.5 + (48 + 12 * i) * u, 10, x, { a: 'start', c: 'plan-room' + (warn ? ' plan-warn' : '') })));
    const selId = /** @type {any} */ (st).planEdit?.sel, sel = selId ? lay.rooms.find((x) => x.id === selId) : null;
    if (sel) {
      out.push(s('path', { d: path(sel.poly.map(X)), class: 'pl-sel', 'stroke-width': w(0.4, 3), 'pointer-events': 'none' }));
      for (const n of lay.rooms) { // a round handle on each wall the room shares along the façade: drag it to move the wall
        const pr = pairOf(sel, n); if (!pr || ['core', 'corridor'].includes(n.kind) || ['core', 'corridor'].includes(sel.kind)) continue;
        const m = X(wallMid(pr[0], pr[1])); out.push(s('g', { class: 'plan-h', 'data-wall': n.id }, s('circle', { cx: m[0], cy: m[1], r: 16 * u, fill: 'transparent' }), s('circle', { cx: m[0], cy: m[1], r: 7 * u, class: 'pl-knob', 'stroke-width': 2.5 * u })));
      }
    }
  }
  { // the road side is the polygon side nearest to the turned road line: charcoal and heavy
    const ra = X(c.a), rb = X(c.b);
    const k = poly.map((v, i) => /** @type {[number, number]} */ ([distLine([(v[0] + poly[(i + 1) % poly.length][0]) / 2, (v[1] + poly[(i + 1) % poly.length][1]) / 2], ra, rb), i])).sort((x, y) => x[0] - y[0])[0][1], q = poly[(k + 1) % poly.length];
    out.push(s('line', { x1: poly[k][0], y1: poly[k][1] - 5 * u, x2: q[0], y2: q[1] - 5 * u, stroke: 'var(--scene-road-facing)', 'stroke-width': 3 * u, 'stroke-linecap': 'butt' }));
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
  out.push(T(Wd / 2, -12 * u, 11, t('plan.road', { w: fmt(st.roadWidth) }), { b: 1 }),
    s('line', { x1: 0, y1: D + 6.5, x2: 10, y2: D + 6.5, stroke: 'var(--text)', 'stroke-width': .35 }),
    T(11, D + 6.5 + 4 * u, 11.5, '10 m', { a: 'start', c: 'mono' }), T(0, D + 6.5 + 20 * u, 10, t('plan.approx'), { a: 'start', c: 'plan-room' }));
  full = [(Wd + 2 - vw) / 2, -1.5 - 22 / ppu - Math.max(0, vh - D - 9.5 - 96 / ppu) / 2, vw, vh]; svg.setAttribute('viewBox', viewBox());
  svg.replaceChildren(...out);
  svg.setAttribute('aria-label', t('plan.aria', { k: t('pp.name.' + o.key), l: rowLabel(lv), a: fmt(lv.per) }));
  return lv;
}
