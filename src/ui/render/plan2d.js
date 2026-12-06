// @ts-check
// FEAT-01 (plan view): schematic floor plan in SVG (1 unit = 1 m). The room layout is a concept sketch and the sizes are approximate.
// The plan is turned so that the road side is at the top. Input is the view model `c`; `c.toSvg` flips y for the screen frame.
import { s } from '../dom.js';
import { t } from '../i18n.js';
import { rowLabel } from '../checks.js';
import { fmt } from '../dom.js';
import { centroid, bbox, distLine, area, pole, inside, simplify } from '../geom.js';
import { clip } from '../../engine/geo/clip.js';
import { erode } from '../../engine/geo/capsule.js';
import { multiArea, ringArea, segDist } from '../../engine/geo/polygon.js';

/** @typedef {[number, number]} XY */
let u = 0.1; // metres per screen pixel, set on every render so text keeps a fixed pixel size
const T = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ px, /** @type {string} */ txt, /** @type {Record<string, any>} */ o = {}) =>
  s('text', { x, y, 'font-size': px * u, 'stroke-width': 3 * u, class: 'plan-t' + (o.c ? ' ' + o.c : ''), 'text-anchor': o.a || 'middle', 'font-weight': o.b ? 700 : null, transform: o.rot || null, text: txt });
const tw = (/** @type {string} */ txt, /** @type {number} */ px) => txt.length * px * 0.6 * u; // rough text width in metres (Thai needs the same room)
const pts = (/** @type {number[][]} */ p) => p.map((v) => v[0].toFixed(2) + ',' + v[1].toFixed(2)).join(' ');
/** Sizes of one unit in m², for the sketch only. */
const AREA = /** @type {Record<string, number>} */ ({ studio: 28, one: 38, two: 62, suite: 120, room: 34 });
const ROOM = /** @type {Record<string, string>} */ ({ Living: 'room.living', Bedroom: 'room.bed', Kitchen: 'room.kitchen', Bath: 'room.bath', Sleep: 'room.sleep', Office: 'room.office', Meet: 'room.meet' });

/** Unit types, mixed in the ratio of the unit mix (largest deficit first). @param {import('../../state/store.js').State} st @param {number} n */
export function sequence(st, n) { return seqOf(st.intent.type, /** @type {Record<string, number>} */ (st.intent.mix), n); }
function seqOf(/** @type {string} */ type, /** @type {Record<string, number>} */ mixOf, /** @type {number} */ n) {
  if (type !== 'condo') return Array(n).fill(type === 'office' ? 'suite' : 'room');
  const out = [], cnt = /** @type {Record<string, number>} */ ({ studio: 0, one: 0, two: 0 });
  for (let i = 0; i < n; i++) {
    const k = Object.keys(cnt).sort((a, b) => (mixOf[b] * (i + 1) / 100 - cnt[b]) - (mixOf[a] * (i + 1) / 100 - cnt[a]))[0];
    cnt[k]++; out.push(k);
  }
  return out;
}

/** @typedef {import('../../engine/types').MultiPoly} MP */
/** @typedef {{ poly: XY[], type: string, area: number, outerTop: boolean }} Unit */
/** @typedef {{ ok: true, ground: boolean, ax: 'x'|'y', single: boolean, plate: number, units: Unit[], core: MP, corridor: MP, lobby: MP, homes: number, coreA: number, corridorA: number, lobbyA: number, residual: number }|{ ok: false }} Layout */
const D_UNIT = 8.5, W_COR = 1.8, MIN_UNIT = 20, BIG = 1e5; // metres and m²: unit depth, corridor width, smallest unit kept
const rect = (/** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1) => /** @type {MP} */ ([[[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]]);
const sw = (/** @type {XY[]} */ r) => r.map(([x, y]) => /** @type {XY} */ ([y, x]));
const swMP = (/** @type {MP} */ m) => m.map((p) => p.map(sw));
/** Area of the part of a multipolygon left of x = c (Sutherland-Hodgman on each ring; the cut line adds no area). @param {MP} mp @param {number} c */
function areaLeft(mp, c) {
  let a = 0;
  for (const poly of mp) poly.forEach((r, i) => {
    /** @type {XY[]} */ const out = [];
    r.forEach((p, j) => { const q = r[(j + 1) % r.length], pi = p[0] <= c, qi = q[0] <= c; if (pi) out.push(p); if (pi !== qi) out.push([c, p[1] + (q[1] - p[1]) * (c - p[0]) / (q[0] - p[0])]); });
    a += (i ? -1 : 1) * area(out);
  });
  return a;
}

/**
 * FEAT-20: the typical-floor layout as plain data (metres, any frame; the road side is the low-y side for single-loaded plates).
 * Core at the pole of the plate, a band of homes 8.5 m deep along the facade, a corridor 1.8 m wide (double-loaded), or one row of homes
 * and one corridor when the plate is thin. Homes are cut along the long side by area, in the ratio of the mix. Never throws.
 * @param {XY[]} poly @param {{ type: string, mix: Record<string, number>, ground: boolean, tall: boolean }} o @returns {Layout}
 */
export function layoutPlate(poly, o) {
  try { return lay(poly, o); } catch { return /** @type {Layout} */ ({ ok: false }); }
}
/** @returns {Layout} */
function lay(/** @type {XY[]} */ poly, /** @type {{ type: string, mix: Record<string, number>, ground: boolean, tall: boolean }} */ o) {
  const A = area(poly), b0 = bbox(poly), swap = b0.y1 - b0.y0 > b0.x1 - b0.x0; // cut along the long side
  const P = swap ? sw(poly) : poly, bb = bbox(P), H = bb.y1 - bb.y0, mp = /** @type {MP} */ ([[P]]);
  if (!(A >= 150) || H < D_UNIT + W_COR - 1) return /** @type {Layout} */ ({ ok: false });
  const [px, py] = pole(P), ca = Math.max(60, (o.tall ? 0.12 : 0.1) * A), cw = Math.sqrt(ca * 1.3), ch = ca / cw;
  const core = clip('intersection', mp, rect(px - cw / 2, py - ch / 2, px + cw / 2, py + ch / 2)), coreA = multiArea(core);
  if (!core.length || coreA > 0.4 * A) return /** @type {Layout} */ ({ ok: false });
  const out = (/** @type {Unit[]} */ units, /** @type {MP} */ corridor, /** @type {MP} */ lobby, /** @type {boolean} */ single) => {
    const f = (/** @type {MP} */ m) => (swap ? swMP(m) : m), homes = units.reduce((s, x) => s + x.area, 0), corridorA = multiArea(corridor), lobbyA = multiArea(lobby);
    return /** @type {Layout} */ ({ ok: true, ground: o.ground, ax: swap ? 'y' : 'x', single, plate: A, units: units.map((x) => ({ ...x, poly: swap ? sw(x.poly) : x.poly })),
      core: f(core), corridor: f(corridor), lobby: f(lobby), homes, coreA, corridorA, lobbyA, residual: A - homes - coreA - corridorA - lobbyA }); // residual = walls, shafts, services
  };
  if (o.ground) return out([], [], clip('difference', erode(/** @type {MP} */ ([[simplify(P, 0.2)]]), 3), core), false);
  const ms = /** @type {MP} */ ([[simplify(P, 0.2)]]), I = erode(ms, D_UNIT), double = I.length > 0 && erode(I, W_COR / 2).length > 0;
  /** @type {[MP, boolean][]} */ let regions; /** @type {MP} */ let corridor;
  if (double) {
    const I2 = erode(I, W_COR);
    corridor = clip('difference', I2.length ? clip('difference', I, I2) : I, core);
    const band = clip('difference', clip('difference', mp, I), core);
    regions = [[clip('intersection', band, rect(-BIG, -BIG, BIG, py)), true], [clip('intersection', band, rect(-BIG, py, BIG, BIG)), false]];
  } else { // thin plate: homes on the high-y side, the corridor on the road side of them
    const du = Math.min(H - W_COR, 12), yH = bb.y1;
    corridor = clip('difference', clip('intersection', mp, rect(-BIG, yH - du - W_COR, BIG, yH - du)), core);
    regions = [[clip('difference', clip('intersection', mp, rect(-BIG, yH - du, BIG, BIG)), core), false]];
  }
  const types = o.type === 'condo' ? ['studio', 'one', 'two'].filter((k) => o.mix[k] > 0) : [seqOf(o.type, o.mix, 1)[0]], seq = seqOf(o.type, o.mix, 400), units = /** @type {Unit[]} */ ([]);
  if (!types.length) types.push('one'); // all-zero mix
  let si = 0;
  for (const [R, outerTop] of regions) {
    const tot = multiArea(R), xmax = Math.max(0, ...R.flatMap((p) => p[0].map((v) => v[0])));
    let xs = -BIG;
    for (let guard = 0; guard < 200 && tot - areaLeft(R, xs) >= MIN_UNIT; guard++) {
      let ty = seq[si++ % seq.length], xe = BIG;
      const rem = tot - areaLeft(R, xs), last = rem - AREA[ty] < MIN_UNIT;
      if (!last) { let lo = xs, hi = xmax; const want = areaLeft(R, xs) + AREA[ty]; for (let k = 0; k < 22; k++) { const m = (lo + hi) / 2; if (areaLeft(R, m) < want) lo = m; else hi = m; } xe = hi; }
      const piece = clip('intersection', R, rect(xs, -BIG, xe, BIG)).reduce((b, p) => (!b || ringArea(p[0]) > ringArea(b[0]) ? p : b), /** @type {MP[number]|null} */ (null));
      xs = xe;
      if (!piece) continue;
      const a = multiArea([piece]);
      if (last) ty = types.reduce((b, k) => (Math.abs(AREA[k] - a) < Math.abs(AREA[b] - a) ? k : b), types[0]); // a leftover gets the nearest size
      if (a >= MIN_UNIT) units.push({ poly: piece[0], type: ty, area: a, outerTop });
    }
  }
  return units.length ? out(units, corridor, [], !double) : /** @type {Layout} */ ({ ok: false });
}

/** Draw one home: outline, room hints when the unit is a plain rectangle and they fit, then type and area. */
function unit(/** @type {SVGElement} */ g, /** @type {Unit} */ un, /** @type {'x'|'y'} */ ax) {
  const { type, poly, outerTop } = un, bb = bbox(poly), x = bb.x0, y = bb.y0, w = bb.x1 - bb.x0, h = bb.y1 - bb.y0, plain = un.area >= 0.88 * w * h;
  g.append(s('polygon', { points: pts(poly), fill: 'none', stroke: 'var(--muted)', 'stroke-width': .16 }));
  let cx = x + w / 2, cy = y + h / 2, lw = w;
  if (plain && ax === 'x' && w >= 6) { // one split only: facade room and the kitchen/bath/meeting band next to the corridor
    const inner = h * 0.38, o = h - inner, yo = outerTop ? y : y + inner, yi = outerTop ? y + o : y, nm = t(ROOM[type === 'suite' ? 'Meet' : type === 'room' ? 'Bath' : 'Kitchen']);
    g.append(s('rect', { x, y: yi, width: w, height: inner, fill: 'var(--surface-2)', stroke: 'var(--border-strong)', 'stroke-width': .1 }));
    if (tw(nm, 11.5) + 4 * u <= w && 12 * u <= inner) g.append(T(cx, yi + inner / 2 + 4 * u, 11.5, nm, { c: 'plan-room' }));
    cy = yo + o / 2;
  } else if (!plain) { [cx, cy] = pole(poly); lw = Math.min(w, 2 * distEdge(poly, cx, cy)); } // L-shaped piece: write at its widest point
  const tn = t('unit.' + type), ar = `${Math.round(un.area)} m²`, nameOk = tw(tn, 11.5) + 4 * u <= lw, areaOk = tw(ar, 11.5) + 2 * u <= lw; // the name has priority
  if (nameOk) g.append(T(cx, cy - 2 * u, 11.5, tn, { b: 1 }));
  if (areaOk) g.append(T(cx, nameOk ? cy + 15 * u : cy + 4 * u, 11.5, ar, { b: 1, c: 'mono' }));
}
const distEdge = (/** @type {XY[]} */ p, /** @type {number} */ x, /** @type {number} */ y) => Math.min(...p.map((a, i) => segDist([x, y], a, p[(i + 1) % p.length])));
const path = (/** @type {MP} */ m) => m.flatMap((p) => p.map((r) => 'M' + pts(r).replace(/ /g, 'L') + 'Z')).join('');
/** A filled region (core, corridor, lobby) with a label that shows only when it fits. */
function zone(/** @type {SVGElement} */ g, /** @type {MP} */ m, /** @type {Record<string, any>} */ a, /** @type {[string, number, number][]} */ labels) {
  if (!m.length) return;
  g.append(s('path', { d: path(m), 'fill-rule': 'evenodd', ...a }));
  const big = m.reduce((b, p) => (ringArea(p[0]) > ringArea(b[0]) ? p : b)), bb = bbox(big[0]), mid = /** @type {XY} */ ([(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2]), [cx, cy] = inside(big[0], mid[0], mid[1]) ? mid : pole(big[0]); // the middle of the longest piece, clear of the core
  labels.filter(([tx, , px]) => tw(tx, px) + 2 * u <= bb.x1 - bb.x0).forEach(([tx, dy, px]) => g.append(T(cx, cy + dy * u, px, tx, { b: px > 10.5 })));
}

/** @type {{ k: string, v: Layout }|null} */ let memo = null; // the layout is kept while the plate and the mix stay the same
function layout(/** @type {XY[]} */ poly, /** @type {import('../../state/store.js').State} */ st, /** @type {boolean} */ tall, /** @type {boolean} */ ground) {
  const k = JSON.stringify([poly.map((v) => [Math.round(v[0] * 100), Math.round(v[1] * 100)]), st.intent.type, st.intent.mix, tall, ground]);
  return (memo && memo.k === k ? memo : (memo = { k, v: layoutPlate(poly, { type: st.intent.type, mix: /** @type {Record<string, number>} */ (st.intent.mix), ground, tall }) })).v;
}

/**
 * @param {SVGElement} svg
 * @param {import('../../state/store.js').State} st
 * @param {NonNullable<ReturnType<typeof import('../../state/viewmodel.js').toViewModel>>} c
 * @returns {{ label: string, per: number, floors: number }|null} the level shown
 */
export function render(svg, st, c) {
  const o = c.opts[st.opt];
  if (!o || !o.rows.length) { svg.replaceChildren(); return null; }
  const idx = Math.min(st.floor === null ? Math.max(0, o.rows.findIndex((r) => r.typical)) : st.floor, o.rows.length - 1), lv = o.rows[idx];
  if (lv.poly.length < 3) { svg.replaceChildren(); return null; }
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
  const lay = lv.parking ? null : layout(poly, st, o.floors > 20, lv.short === 'G');
  if (lv.parking) {
    for (let y = 1; y + 5 < D; y += 16) for (let x = 1; x + 2.5 < Wd; x += 2.5) [y, y + 11.5].forEach((yy) => g.append(s('rect', { x, y: yy, width: 2.5, height: 5, fill: 'none', stroke: 'var(--muted)', 'stroke-width': .1 })));
    g.append(T(Wd / 2, D / 2 - 5.5, 13, t('plan.parking'), { b: 1 }));
  } else if (!lay || !lay.ok) g.append(T(Wd / 2, D / 2, 12, t('plan.small'), { b: 1 })); // odd or tiny plate: outline only
  else {
    zone(g, lay.corridor, { fill: 'var(--surface-2)' }, [[t('plan.corr18'), 3.5, 10]]);
    zone(g, lay.lobby, { fill: 'var(--surface-2)' }, [[t('plan.lobby'), 3.5, 11]]);
    lay.units.forEach((x) => unit(g, x, lay.ax));
    zone(g, lay.core, { fill: 'var(--accent-soft)', stroke: 'var(--accent)', 'stroke-width': .25 }, [[t('plan.core'), -1, 11], [t('plan.core2'), 12, 10]]);
    const r = (/** @type {number} */ x) => fmt(x);
    out.push(T(0, D + 6.5 + 36 * u, 10, t('plan.sum', { h: r(lay.homes), c: r(lay.coreA), k: r(lay.corridorA + lay.lobbyA), r: r(lay.residual), p: r(lay.plate) }), { a: 'start', c: 'plan-room' }));
  }
  out.push(g, s('polygon', { points: pts(poly), fill: 'none', stroke: 'var(--scene-plot)', 'stroke-width': .35 })); // outline on top hides any unit edge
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
