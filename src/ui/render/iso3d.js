// @ts-check
// FEAT-01 (3D view until FEAT-11 adds the 3D layer on the map): isometric 3D in SVG. Extruded polygons, painter's sort, flat shading.
// Light comes from the left of the screen. Input is the view model `c` (local metres, y north); `c.toSvg` flips y for the screen frame.
import { s, fmt } from '../dom.js';
import { t } from '../i18n.js';
import { resolveFacade, windowBands, PRESETS } from '../../scene/mesh.js';
import { centroid, signedArea, edgeLengths } from '../geom.js';

const mix = (/** @type {string} */ base, /** @type {number} */ pct) => (pct === 100 ? base : `color-mix(in srgb, ${base} ${pct}%, var(--shade))`);

/**
 * @param {SVGElement} svg
 * @param {import('../../state/store.js').State} st
 * @param {NonNullable<ReturnType<typeof import('../../state/viewmodel.js').toViewModel>>|null} c
 * @param {{ zoom?: number, bare?: boolean }} [o2] zoom: closer view. bare: only the design, for small previews
 */
export function render(svg, st, c, o2 = {}) {
  const W = svg.clientWidth || 800, H = svg.clientHeight || 600, step = st.step;
  /** @type {(p: number[][]) => [number, number][]} */
  const fr = (p) => /** @type {any} */ (p.map((v) => (c ? c.toSvg(/** @type {[number, number]} */ (v)) : v)));
  const plot = c ? fr(c.plot) : [], R = 190 / (o2.zoom || 1);
  const [cx, cy] = plot.length ? centroid(plot) : [0, 0];
  const rot = st.rot * Math.PI / 180, cs = Math.cos(rot), sn = Math.sin(rot);
  const opt = c && step >= 5 ? c.opts[st.opt] : null;
  const fx = opt ? resolveFacade(/** @type {any} */ (st).facade, st.opt, opt.color) : null; // FEAT-30: wall colour and window share of the selected design
  // FEAT-17: a row may hold several masses (r.polys, e.g. twin towers). One mass keeps using r.poly.
  const rows = opt ? opt.rows.filter((r) => r.poly.length >= 3) : [], polysOf = (/** @type {any} */ r) => (/** @type {number[][][]} */ (r.polys?.length ? r.polys : [r.poly])).filter((p) => p.length >= 3);
  const rotv = (/** @type {number} */ x, /** @type {number} */ y) => [(x - cx) * cs - (y - cy) * sn, (x - cx) * sn + (y - cy) * cs];
  // Fit: the farthest corner from the plot centre and the tallest shape give a box that holds at any turn angle, so the scale does not pulse while you rotate.
  const hasEnv = !!c && step >= 3 && !c.env.blocked, top = Math.max(40, opt ? opt.height : 0, hasEnv ? c.env.hMax : 0); // 40 m floor: a flat design is not blown up
  const corners = [...plot, ...(hasEnv ? fr(c.env.poly) : []), ...rows.flatMap((r) => polysOf(r).map(fr).flat())];
  const rad = Math.max(plot.length ? 0 : R, ...corners.map((v) => Math.hypot(v[0] - cx, v[1] - cy))) || 1;
  const y0 = -0.707 * rad - 0.85 * top, y1 = 0.707 * rad;
  const mx = o2.bare ? 14 : 52, mt = o2.bare ? 14 : 60, mb = o2.bare ? 14 : 76; // pills sit above the top, side labels at the sides; the bottom label must clear the caption and the turn buttons
  const sc = Math.max(0.01, Math.min((W - 2 * mx) / (2.45 * rad), (H - mt - mb) / (y1 - y0), 12)) * (o2.zoom || 1), ox = W / 2;
  const oy = mt + (H - mt - mb - (y1 - y0) * sc) / 2 - y0 * sc;
  const P = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => { const [a, b] = rotv(x, y); return [(ox + (a - b) * 0.866 * sc).toFixed(1), (oy + (a + b) * 0.5 * sc - z * 0.85 * sc).toFixed(1)]; };
  const pp = (/** @type {number[][]} */ poly, /** @type {number} */ z) => poly.map((v) => P(v[0], v[1], z).join(',')).join(' ');

  /** One <g> with the visible side faces (far to near) and the top face. z1: one height, or one per corner. */
  function prism(/** @type {[number, number][]} */ poly, /** @type {number} */ z0, /** @type {number|number[]} */ z1, /** @type {string} */ fill, /** @type {Record<string, any>} */ o = {}) {
    const S = signedArea(poly) > 0 ? 1 : -1, n = poly.length, zt = (/** @type {number} */ i) => (Array.isArray(z1) ? z1[i] : z1), faces = [];
    const look = `fill-opacity:${o.op || 1};stroke:${o.stroke || 'var(--scene-context-line)'};stroke-width:${o.sw || .6}`;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n], nx = (b[1] - a[1]) * S, ny = -(b[0] - a[0]) * S;
      const rx = nx * cs - ny * sn, ry = nx * sn + ny * cs;
      if (rx + ry <= 0) continue;
      const mid = rotv((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      faces.push({ a, b, d: mid[0] + mid[1], pts: [P(a[0], a[1], z0), P(b[0], b[1], z0), P(b[0], b[1], zt((i + 1) % n)), P(a[0], a[1], zt(i))].join(' '), pct: (o.sh || [80, 91])[rx > ry ? 0 : 1] });
    }
    faces.sort((p, q) => p.d - q.d);
    const g = s('g');
    faces.forEach((f) => {
      g.append(s('polygon', { points: f.pts, style: `fill:${mix(fill, f.pct)};${look}` }));
      if (o.win) g.append(s('path', { class: 'win-band', d: o.win.map(([lo, hi]) => 'M' + [P(f.a[0] + (f.b[0] - f.a[0]) * .05, f.a[1] + (f.b[1] - f.a[1]) * .05, lo), P(f.a[0] + (f.b[0] - f.a[0]) * .95, f.a[1] + (f.b[1] - f.a[1]) * .95, lo),
        P(f.a[0] + (f.b[0] - f.a[0]) * .95, f.a[1] + (f.b[1] - f.a[1]) * .95, hi), P(f.a[0] + (f.b[0] - f.a[0]) * .05, f.a[1] + (f.b[1] - f.a[1]) * .05, hi)].map((q) => q.join(',')).join('L') + 'Z').join(''),
        style: `fill:color-mix(in srgb, ${mix(fill, f.pct)} 35%, ${PRESETS[fx?.material ?? 'concrete'].win});stroke:none` })); // window bands: one per floor, FEAT-30
    });
    g.append(s('polygon', { points: poly.map((v, i) => P(v[0], v[1], zt(i)).join(',')).join(' '), style: `fill:${fill};${look}` }));
    return g;
  }
  /** A small pill with a leader line, drawn above the point (x, y). It stays inside the view. */
  const tag = (/** @type {string} */ txt, /** @type {string} */ x, /** @type {string} */ y) => {
    const w = txt.length * 8 + 22, hh = 24, px0 = Math.max(w / 2 + 8, Math.min(W - w / 2 - 8, +x)), py = Math.max(hh + 8, +y - 26);
    return s('g', { class: 'pill' }, s('line', { x1: x, y1: py + hh / 2, x2: x, y2: +y + 2, class: 'leader' }), s('circle', { cx: x, cy: +y + 2, r: 2.5, class: 'leader-dot' }),
      s('rect', { x: px0 - w / 2, y: py - hh / 2, width: w, height: hh, rx: hh / 2, class: 'pill-bg' }), s('text', { x: px0, y: py + 4.5, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 600, class: 'pill-t mono', text: txt }));
  };
  const flat = (/** @type {number[][]} */ poly, /** @type {string} */ style) => s('polygon', { points: pp(poly, 0), style });
  const flat2 = (/** @type {number[][]} */ poly, /** @type {number} */ z, /** @type {string} */ style) => s('polygon', { points: pp(poly, z), style });
  const out = [];
  out.push(flat([[cx - 900, cy - 900], [cx + 900, cy - 900], [cx + 900, cy + 900], [cx - 900, cy + 900]], 'fill:var(--scene-land)'));
  const gr = []; for (let g = -400; g <= 400; g += 20) gr.push('M' + P(cx + g, cy - 400, 0).join(',') + 'L' + P(cx + g, cy + 400, 0).join(','), 'M' + P(cx - 400, cy + g, 0).join(',') + 'L' + P(cx + 400, cy + g, 0).join(','));
  out.push(s('path', { d: gr.join(''), class: 'dim-grid' })); // faint 20 m site grid under the model
  if (c) {
    out.push(flat(plot, 'fill:var(--scene-plot);fill-opacity:.18;stroke:var(--scene-plot);stroke-width:3'));
    out.push(s('polyline', { points: pp(fr([c.a, c.b]), 0), style: 'fill:none;stroke:var(--scene-road-facing);stroke-width:5;stroke-linecap:butt' }));
    const env = fr(c.env.poly);
    if (step >= 3 && !o2.bare) out.push(flat(env, 'fill:none;stroke:var(--scene-setback);stroke-width:1.5;stroke-dasharray:5 3'));
    if (step >= 3 && !o2.bare && !c.env.blocked && env.length >= 3) out.push(prism(env, 0, c.env.z, 'var(--scene-envelope)', { op: .16, stroke: 'var(--scene-envelope)', sw: 1 }));
    // The FAR line is a capacity line, not a limit: a dashed outline at the height where the floor-area limit is reached.
    if (step >= 3 && !o2.bare && !c.env.blocked && env.length >= 3 && c.env.farZ != null) out.push(flat2(env, c.env.farZ, 'fill:none;stroke:var(--scene-setback);stroke-width:1.5;stroke-dasharray:2 4'));
  }
  if (opt) { // each mass is stacked on its own, far mass first (painter's order)
    const nm = Math.max(1, ...rows.map((r) => polysOf(r).length)), depth = (/** @type {number} */ i) => { const q = rotv(...centroid(fr(polysOf(rows[0])[i] ?? polysOf(rows[0])[0]))); return q[0] + q[1]; };
    [...Array(nm).keys()].sort((p, q) => depth(p) - depth(q)).forEach((i) => rows.forEach((r) => { const m = polysOf(r)[i]; if (m) out.push(prism(fr(m), r.z0, r.z1, fx ? fx.colour : opt.color, { win: !o2.bare && fx ? windowBands(r.z0, r.z1, r.floors, fx.windowPct) : null, op: PRESETS[fx?.material ?? 'concrete'].opacity === 1 ? .97 : .85, stroke: 'color-mix(in srgb, var(--shade) 30%, transparent)', sw: .8 })); }));
  }
  if (!o2.bare && c) {
    if (opt && rows.length) {
      const q = centroid(fr(polysOf(rows[rows.length - 1])[0])), [tx, ty] = P(q[0], q[1], opt.height + 4);
      out.push(tag(t('iso.opt', { h: fmt(opt.height), n: opt.floors }), tx, ty));
    } else if (step >= 3 && !c.env.blocked && c.env.poly.length >= 3) {
      const q = centroid(fr(c.env.poly)), [tx, ty] = P(q[0], q[1], c.env.hMax + 4);
      const cut = !isFinite(c.env.hLaw) ? 'iso.env.none' : c.env.hLaw > c.env.hMax + 0.5 ? 'iso.env.cut' : 'iso.env';
      out.push(tag(t(cut, { h: fmt(c.env.hLaw), d: fmt(c.env.hMax) }), tx, ty));
      if (c.env.farZ != null) { const [fx, fy] = P(q[0], q[1], c.env.farZ); out.push(tag(t('iso.far', { h: fmt(c.env.farZ) }), fx, fy)); }
    }
    if (step >= 2) { // measured sides: dimension line with end ticks, label 16 px further out and clear of the model
      const n = plot.length, cen = centroid(plot), ls = edgeLengths(plot), sc0 = P(cen[0], cen[1], 0);
      plot.forEach((p, i) => {
        const q = plot[(i + 1) % n], ux = q[0] - p[0], uy = q[1] - p[1], l = Math.hypot(ux, uy) || 1; let nx = -uy / l, ny = ux / l;
        if (nx * ((p[0] + q[0]) / 2 - cen[0]) + ny * ((p[1] + q[1]) / 2 - cen[1]) < 0) { nx = -nx; ny = -ny; }
        const A = [p[0] + nx * 9, p[1] + ny * 9], B = [q[0] + nx * 9, q[1] + ny * 9], a = P(A[0], A[1], 0), b = P(B[0], B[1], 0);
        if (Math.hypot(+a[0] - +b[0], +a[1] - +b[1]) < 70) return; // skip short sides on screen
        const mx = (+a[0] + +b[0]) / 2, my = (+a[1] + +b[1]) / 2, dx = mx - +sc0[0], dy = my - +sc0[1], dl = Math.hypot(dx, dy) || 1;
        if (step >= 3 && dy / dl < -0.15) return; // far sides lie behind the tower: no line, no label
        out.push(s('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'dim' }));
        [a, b].forEach((e) => out.push(s('line', { x1: +e[0] - 4, y1: +e[1] + 4, x2: +e[0] + 4, y2: +e[1] - 4, class: 'dim', style: 'stroke-width:1.6' })));
        out.push(s('text', { x: mx + dx / dl * 16, y: my + dy / dl * 16 + 4, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 500, class: 'map-label mono', 'stroke-width': 4, text: fmt(ls[i], 1) + ' m' }));
      });
    }
  }
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.replaceChildren(...out);
  svg.setAttribute('aria-label', opt ? t('iso.aria.opt', { k: opt.key, shape: opt.shape, n: opt.floors, h: Math.round(opt.height) }) : t('iso.aria'));
}
