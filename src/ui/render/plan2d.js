// @ts-check
// FEAT-01 (plan view): schematic floor plan in SVG (1 unit = 1 m). The room layout is a concept sketch and the sizes are approximate.
// The plan is turned so that the road side is at the top. Input is the view model `c`; `c.toSvg` flips y for the screen frame.
import { s } from '../dom.js';
import { t } from '../i18n.js';
import { rowLabel } from '../checks.js';
import { fmt } from '../dom.js';
import { centroid, bbox, inside, distLine } from '../geom.js';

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
export function sequence(st, n) {
  const I = st.intent;
  if (I.type !== 'condo') return Array(n).fill(I.type === 'office' ? 'suite' : 'room');
  const out = [], cnt = /** @type {Record<string, number>} */ ({ studio: 0, one: 0, two: 0 }), mixOf = /** @type {Record<string, number>} */ (I.mix);
  for (let i = 0; i < n; i++) {
    const k = Object.keys(cnt).sort((a, b) => (mixOf[b] * (i + 1) / 100 - cnt[b]) - (mixOf[a] * (i + 1) / 100 - cnt[a]))[0];
    cnt[k]++; out.push(k);
  }
  return out;
}

function unit(/** @type {SVGElement} */ g, /** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h, /** @type {boolean} */ outerTop) {
  /** @type {[string, number, number, number, number][]} */ const rooms = [];
  const inner = h * 0.38, o = h - inner; // inner = kitchen/bath band next to the corridor
  const yo = outerTop ? y : y + inner, yi = outerTop ? y + o : y;
  const outer = type === 'two' ? [['Living', .4], ['Bedroom', .3], ['Bedroom', .3]] : type === 'one' ? [['Living', .55], ['Bedroom', .45]] : [['Living', 1]];
  let xx = x;
  outer.forEach(([n, f]) => { rooms.push([/** @type {string} */ (n), xx, yo, w * /** @type {number} */ (f), o]); xx += w * /** @type {number} */ (f); });
  if (type === 'suite' || type === 'room') { rooms.length = 0; rooms.push([type === 'suite' ? 'Office' : 'Sleep', x, yo, w, o]); }
  rooms.push([type === 'suite' ? 'Meet' : 'Kitchen', x, yi, w * .6, inner], ['Bath', x + w * .6, yi, w * .4, inner]);
  rooms.forEach(([n, rx, ry, rw, rh]) => {
    g.append(s('rect', { x: rx, y: ry, width: rw, height: rh, fill: n === 'Kitchen' || n === 'Bath' || n === 'Meet' ? 'var(--surface-2)' : 'none', stroke: 'var(--border-strong)', 'stroke-width': .1 }));
    const nm = t(ROOM[n]); // a room name shows in full or not at all
    if (tw(nm, 11.5) + 4 * u <= rw && 12 * u <= rh) g.append(T(rx + rw / 2, ry + rh / 2 + 4 * u, 11.5, nm, { c: 'plan-room' }));
  });
  g.append(s('rect', { x, y, width: w, height: h, fill: 'none', stroke: 'var(--muted)', 'stroke-width': .16 }));
  // Centre the unit labels on the whole unit, so that small units still show their area.
  const r0 = rooms[0], tn = t('unit.' + type), cxr = x + w / 2, cyr = r0[2] + r0[4] / 2, ar = `${AREA[type]} m²`;
  const nameOk = tw(tn, 11.5) + 4 * u <= w, areaOk = tw(ar, 11.5) + 2 * u <= w; // the name has priority over the area
  if (nameOk) g.append(T(cxr, cyr - 2 * u, 11.5, tn, { b: 1 }));
  if (areaOk) g.append(T(cxr, nameOk ? cyr + 15 * u : cyr + 4 * u, 11.5, ar, { b: 1, c: 'mono' }));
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
  const vw = Wd + 14, vh = D + 20, ppu = Math.min((svg.clientWidth || 600) / vw, (svg.clientHeight || 400) / vh) || 1; u = 1 / ppu;
  const cw = 2.4, ud = 9, bayH = 2 * ud + cw, bays = Math.max(1, Math.floor(D / bayH)), cx = Wd / 2;
  if (lv.parking) {
    for (let y = 1; y + 5 < D; y += 16) for (let x = 1; x + 2.5 < Wd; x += 2.5) [y, y + 11.5].forEach((yy) => g.append(s('rect', { x, y: yy, width: 2.5, height: 5, fill: 'none', stroke: 'var(--muted)', 'stroke-width': .1 })));
    g.append(T(cx, D / 2 - 5.5, 13, t('plan.parking'), { b: 1 }));
  } else for (let k = 0; k < bays; k++) { // one double-loaded bay (units, corridor, units) per slot
    const y0 = (k + 0.5) * D / bays - bayH / 2, ok = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h, i = 1) => [[x - i, y - i], [x + w + i, y - i], [x - i, y + h + i], [x + w + i, y + h + i]].every((q) => inside(poly, q[0], q[1]));
    g.append(s('rect', { x: 0, y: y0 + ud, width: Wd, height: cw, fill: 'var(--surface-2)' }), ...(tw(t('plan.corridor'), 10) < cx - 5.2 ? [T(cx - 5.2, y0 + ud + cw / 2 + 3.5 * u, 10, t('plan.corridor'), { a: 'end' })] : []));
    [true, false].forEach((top) => {
      let x = 0;
      for (const ty of sequence(st, 40)) {
        const w = AREA[ty] / ud, yy = top ? y0 : y0 + ud + cw;
        while (x + w <= Wd && !(x >= cx + 4.5 || x + w <= cx - 4.5 ? ok(x, yy, w, ud) : false)) x += x < cx + 4.5 && x + w > cx - 4.5 ? cx + 4.5 - x : 1; // skip the core and slanted edges
        if (x + w > Wd) break;
        unit(g, ty, x, yy, w, ud, top); x += w;
      }
    });
    g.append(s('rect', { x: cx - 4.5, y: y0 + ud + cw / 2 - 4, width: 9, height: 8, fill: 'var(--accent-soft)', stroke: 'var(--accent)', 'stroke-width': .25 }),
      ...[[t('plan.core'), -1, 11, 1], [t('plan.core2'), 12, 10, 0]].filter(([tx, , px]) => tw(/** @type {string} */ (tx), /** @type {number} */ (px)) + 2 * u <= 9).map(([tx, dy, px, bold]) => T(cx, y0 + ud + cw / 2 + /** @type {number} */ (dy) * u, /** @type {number} */ (px), /** @type {string} */ (tx), { b: bold })));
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
  out.push(T(Wd / 2, -7 * u, 11, t('plan.road', { w: fmt(st.roadWidth) }), { b: 1 }),
    s('line', { x1: 0, y1: D + 6.5, x2: 10, y2: D + 6.5, stroke: 'var(--text)', 'stroke-width': .35 }),
    T(11, D + 6.5 + 4 * u, 11.5, '10 m', { a: 'start', c: 'mono' }), T(0, D + 6.5 + 20 * u, 10, t('plan.approx'), { a: 'start', c: 'plan-room' }));
  svg.setAttribute('viewBox', `-5 -7 ${vw} ${vh}`);
  svg.replaceChildren(...out);
  svg.setAttribute('aria-label', t('plan.aria', { k: o.key, l: rowLabel(lv), a: fmt(lv.per) }));
  return lv;
}
