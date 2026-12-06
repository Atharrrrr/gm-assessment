// @ts-check
// FEAT-02 (plot) and FEAT-03 (road side and road width): step 2. Draw or edit the plot, mark the road side, set the road width.
// The map tools (terra-draw) are wired in app.js; this file holds the panel and the plot rules.
import { h, s, icon, chip, fmt, announce } from '../dom.js';
import { t } from '../i18n.js';
import { roadClass, engineText } from '../checks.js';
import { area, edgeLengths, selfX, bbox, centroid, plotMetres } from '../geom.js';
import { second } from '../../state/store.js';
import { roadEvidence } from '../../data/roads.js';

/** The reason a plot is not valid, or ''. The engine checks again. @param {import('../../engine/types').LngLat[]} np */
export function check(np) {
  if (np.length < 3) return t('s.err.min3');
  const m = plotMetres(np);
  if (selfX(m)) return t('s.err.cross');
  if (area(m) < 100) return t('s.err.small');
  return '';
}

/** Road side index after corner i is removed from n corners. The side that started at i now starts at the corner before it. @param {number} re @param {number} i @param {number} n */
export function remapRoadEdge(re, i, n) { return (re > i ? re - 1 : re === i ? (i + n - 1) % n : re) % (n - 1); }

/** Both road sides after corner i is removed. The second road side is dropped (-1) when it ends on the first one. @param {number} re @param {number} re2 @param {number} i @param {number} n */
export function remapRoads(re, re2, i, n) { const a = remapRoadEdge(re, i, n), b = re2 < 0 ? -1 : remapRoadEdge(re2, i, n); return { roadEdge: a, roadEdge2: b === a ? -1 : b }; }

/** A corner field value as a number, or null when it is not a valid longitude (k 0) or latitude (k 1). @param {string} v @param {number} k */
export function parseCoord(v, k) { const x = v.trim() === '' ? NaN : +v, lim = k ? 90 : 180; return Number.isFinite(x) && Math.abs(x) <= lim ? x : null; }

/** Replace the plot when it is valid. Returns false and shows the reason when not. @param {import('../app.js').Ctx} ctx @param {import('../../engine/types').LngLat[]} np @param {Record<string, any>} [extra] */
export function applyPlot({ store }, np, extra) {
  const err = check(np);
  if (err) { store.set({ plotError: err }); announce(err); return false; }
  store.checkpoint(); const { roadEdge, roadEdge2 } = store.get();
  store.set({ plot: np, plotError: '', roadEdge: Math.min(roadEdge, np.length - 1), roadEdge2: roadEdge2 < np.length ? roadEdge2 : -1, ...extra });
  return true;
}

/** A small diagram of the plot. The road sides are dark. @param {[number, number][]} plot metres @param {number} edge @param {number} [edge2] the second road side, or -1 */
function thumb(plot, edge, edge2 = -1) {
  const bb = bbox(plot), w = bb.x1 - bb.x0 || 1, hh = bb.y1 - bb.y0 || 1, k = Math.min(150 / w, 96 / hh), ox = (180 - w * k) / 2, oy = (120 - hh * k) / 2;
  const pts = plot.map((v) => [(v[0] - bb.x0) * k + ox, (bb.y1 - v[1]) * k + oy]); // y flips: north is up
  const a = pts[edge % pts.length], b = pts[(edge + 1) % pts.length], c = centroid(/** @type {any} */ (pts));
  return s('svg', { viewBox: '0 0 180 120', class: 'thumb', 'aria-hidden': 'true' },
    s('polygon', { points: pts.map((v) => v.join(',')).join(' '), class: 'th-plot' }),
    s('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'th-road' }),
    ...(edge2 >= 0 ? [s('line', { x1: pts[edge2][0], y1: pts[edge2][1], x2: pts[(edge2 + 1) % pts.length][0], y2: pts[(edge2 + 1) % pts.length][1], class: 'th-road' })] : []),
    ...pts.map((v, i) => { const q = pts[(i + 1) % pts.length]; const nx = (v[0] + q[0]) / 2 - c[0], ny = (v[1] + q[1]) / 2 - c[1], l = Math.hypot(nx, ny) || 1;
      return s('text', { x: (v[0] + q[0]) / 2 + nx / l * 11, y: (v[1] + q[1]) / 2 + ny / l * 11 + 4, 'text-anchor': 'middle', class: 'th-n' + (i === edge % pts.length || i === edge2 ? ' on' : ''), text: i + 1 }); }));
}

/** @param {HTMLElement} el @param {import('../app.js').Ctx} ctx */
export function mount(el, ctx) {
  const { store } = ctx;
  const area$ = h('output', { class: 'kpi-num' }), rai = h('span', { class: 'kpi-sub' }), err = h('p', { class: 'err', role: 'alert', hidden: true });
  const edges = h('div', { class: 'edges' }), edgeNote = h('p', { class: 'hint' }), thumbBox = h('div', { class: 'thumb-box' });
  const setWidth = (/** @type {number} */ v) => store.set({ roadWidth: v, roadWidthEdited: true });
  const rw = h('input', { id: 'rw', type: 'number', min: 3, max: 80, step: 0.5, oninput: (/** @type {any} */ e) => { const v = +e.target.value; if (v >= 3 && v <= 80) setWidth(v); } });
  const rwChip = h('span', { class: 'chipslot' }), rwLow = h('p', { class: 'inline-warn', role: 'status' }), sugg = h('p', { class: 'hint', role: 'status' });
  const presets = h('div', { class: 'presets', role: 'group', 'aria-label': t('s.rw.presets') }, [6, 8, 12, 30].map((w) => h('button', { type: 'button', class: 'pill-btn', 'data-w': w, onclick: () => setWidth(w) }, fmt(w) + ' m')));
  const vt = h('tbody'), vtable = h('table', { class: 'vtable' }, h('caption', {}, t('s.tbl.cap')),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('s.tbl.corner')), h('th', { scope: 'col' }, t('s.tbl.e')), h('th', { scope: 'col' }, t('s.tbl.s')), h('th', { scope: 'col' }, h('span', { class: 'sr' }, t('s.remove'))))), vt);
  // FEAT-16b: the second road side (corner plot). It reuses the first road side pattern: pick a side, set a width.
  const setWidth2 = (/** @type {number} */ v) => store.set({ roadWidth2: v, roadWidth2Edited: true });
  const rw2 = h('input', { id: 'rw2', type: 'number', min: 3, max: 80, step: 0.5, oninput: (/** @type {any} */ e) => { const v = +e.target.value; if (v >= 3 && v <= 80) setWidth2(v); } });
  const edges2 = h('div', { class: 'edges', role: 'radiogroup', 'aria-label': t('c.pick') }), rw2Chip = h('span', { class: 'chipslot' });
  const presets2 = h('div', { class: 'presets', role: 'group', 'aria-label': t('s.rw.presets') }, [6, 8, 12, 30].map((w) => h('button', { type: 'button', class: 'pill-btn', 'data-w': w, onclick: () => setWidth2(w) }, fmt(w) + ' m')));
  const cornerOn = h('div', { class: 'corner-on' }, h('p', { class: 'hint' }, t('c.pick')), edges2,
    h('label', { for: 'rw2', class: 'lbl' }, t('c.w')), h('div', { class: 'unit' }, rw2, h('span', {}, 'm')), presets2, h('p', { class: 'hint' }, rw2Chip),
    h('button', { type: 'button', class: 'btn sm', onclick: () => { store.checkpoint(); store.set({ roadEdge2: -1 }); } }, t('c.remove')));
  const cornerOff = h('button', { type: 'button', class: 'btn sm', onclick: () => { // the side after the first road side is the most likely one for a corner plot
    const { roadEdge, plot } = store.get(); store.checkpoint(); store.set({ roadEdge2: (roadEdge + 1) % plot.length });
  } }, t('c.add'));
  const cornerNote = h('p', { class: 'note', role: 'status', hidden: true });
  const guide = h('ul', { class: 'keys' }, [1, 2, 3, 4, 5].map((i) => h('li', {}, t('s.how.' + i))));
  el.append(
    h('div', { class: 'card kpi-card' }, h('div', { class: 'row between' }, h('span', { class: 'lbl' }, t('s.area'))), h('div', { class: 'kpi-line' }, area$, rai)),
    err,
    h('details', { class: 'more' }, h('summary', {}, t('s.how')), guide),
    h('section', { class: 'card' }, h('h3', { class: 'card-t' }, t('s.road')), h('p', { class: 'hint' }, t('s.road.t')), h('div', { class: 'road-row' }, thumbBox, edges), edgeNote),
    h('section', { class: 'card' }, h('h3', { class: 'card-t' }, h('label', { for: 'rw' }, t('s.rw'))), h('p', { class: 'hint' }, t('s.rw.t')),
      h('div', { class: 'unit' }, rw, h('span', {}, 'm')), presets, h('p', { class: 'hint' }, rwChip), rwLow, sugg),
    h('section', { class: 'card corner-card' }, h('h3', { class: 'card-t' }, t('c.title')), h('p', { class: 'hint' }, t('c.t')), cornerOff, cornerOn, cornerNote),
    h('details', { class: 'more' }, h('summary', {}, t('s.edit')), vtable,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', onclick: () => { // add a corner in the middle of the longest side
        const p = store.get().plot, m = plotMetres(p), ls = edgeLengths(m), i = ls.indexOf(Math.max(...ls)), q = p[(i + 1) % p.length], np = p.slice();
        np.splice(i + 1, 0, [(p[i][0] + q[0]) / 2, (p[i][1] + q[1]) / 2]); const { roadEdge, roadEdge2 } = store.get(); applyPlot(ctx, np, { roadEdge: roadEdge > i ? roadEdge + 1 : roadEdge, roadEdge2: roadEdge2 > i ? roadEdge2 + 1 : roadEdge2 });
      } }, t('s.add')))));

  // FEAT-03: nearest road and an estimated width from the BMA GIS. It is a hint only: the user confirms it.
  let lastKey = '', timer = 0;
  /** @type {{ name: string, cls: string, w: number }|null|undefined} */ let road;
  const showSugg = () => sugg.replaceChildren(...(road === undefined ? [] : road ? [chip(t('chip.asm'), 'assumed'), ' ', t('s.rd.sug', { name: road.name || t('s.rd.unk'), cls: roadClass(road.cls), w: fmt(road.w, 1) }), ' ',
    h('button', { type: 'button', class: 'btn sm', onclick: () => setWidth(/** @type {any} */ (road).w) }, t('s.rd.use', { w: fmt(road.w, 1) }))] : [t('s.rd.none')]));
  function lookup(/** @type {import('../../state/store.js').State} */ st) {
    const a = st.plot[st.roadEdge], b = st.plot[(st.roadEdge + 1) % st.plot.length];
    if (!a || !b || st.step !== 2) return;
    const mid = /** @type {[number, number]} */ ([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), key = mid.map((x) => x.toFixed(5)).join();
    if (key === lastKey) return;
    lastKey = key; road = undefined; showSugg(); clearTimeout(timer);
    timer = /** @type {any} */ (setTimeout(async () => {
      try {
        const ev = await roadEvidence(mid);
        if (key !== lastKey) return;
        road = ev.road && ev.suggestedRowM?.value ? { name: ev.road.name ?? '', cls: ev.road.roadClass ?? '', w: ev.suggestedRowM.value } : null;
      } catch { road = null; }
      showSugg();
    }, 800));
  }

  let n = -1;
  return (/** @type {import('../../state/store.js').State} */ st, /** @type {any} */ c) => {
    const m = plotMetres(st.plot), a = m.length >= 3 ? area(m) : 0, ok = m.length >= 3;
    area$.textContent = ok ? fmt(a) + ' m²' : t('s.none');
    rai.textContent = ok ? t('s.rai', { r: fmt(a / 1600, 2) }) : '';
    rai.title = t('s.rai.t');
    const re = st.plot.length >= 3 && st.result && !st.result.ok ? (/** @type {any} */ (st.result).crashed ? t('err.worker') : t('err.engine', { e: engineText(st.result.error ?? '') })) : '';
    err.hidden = !(st.plotError || re); err.textContent = st.plotError || re;
    if (st.plot.length !== n) { // rebuild the lists only when the number of corners changes, so focus stays put
      n = st.plot.length;
      edges.replaceChildren(...st.plot.map((_, i) => h('label', { class: 'radio' },
        h('input', { type: 'radio', name: 'edge', value: i, onchange: () => { store.checkpoint(); store.set({ roadEdge: i, ...(store.get().roadEdge2 === i && { roadEdge2: -1 }), roadConfirmed: true }); } }), h('span', { class: 'et' }), h('span', { class: 'rtag' }))));
      edges2.replaceChildren(...st.plot.map((_, i) => h('label', { class: 'radio' },
        h('input', { type: 'radio', name: 'edge2', value: i, onchange: () => { store.checkpoint(); store.set({ roadEdge2: i }); } }), h('span', { class: 'et' }))));
      vt.replaceChildren(...st.plot.map((_, i) => h('tr', {}, h('th', { scope: 'row' }, i + 1),
        ...[0, 1].map((k) => h('td', {}, h('input', { type: 'number', step: 0.00001, 'aria-label': t(k ? 's.corner.s' : 's.corner.e', { n: i + 1 }), onchange: (/** @type {any} */ e) => {
          const np = store.get().plot.map((v) => /** @type {[number, number]} */ ([...v])); const x = parseCoord(e.target.value, k); np[i][k] = x ?? NaN; if (x === null || !applyPlot(ctx, np)) e.target.value = store.get().plot[i][k];
        } }))),
        h('td', {}, h('button', { type: 'button', class: 'btn sm', disabled: st.plot.length <= 3, 'aria-label': t('s.remove.n', { n: i + 1 }), onclick: () => { const { plot, roadEdge, roadEdge2 } = store.get(), np = plot.slice(); np.splice(i, 1); applyPlot(ctx, np, remapRoads(roadEdge, roadEdge2, i, plot.length)); } }, t('s.remove'))))));
    }
    const ls = ok ? edgeLengths(m) : [];
    edges.querySelectorAll('.radio').forEach((l, i) => { const inp = /** @type {HTMLInputElement} */ (l.querySelector('input')); inp.checked = i === st.roadEdge; l.classList.toggle('on', i === st.roadEdge); /** @type {Element} */ (l.querySelector('.et')).textContent = t('s.side', { n: i + 1, l: fmt(ls[i] ?? 0, 1) }); const rt = /** @type {HTMLElement} */ (l.querySelector('.rtag')); rt.hidden = i !== st.roadEdge; rt.textContent = i === st.roadEdge ? t('s.side.road') : ''; });
    const e2 = second(st), has2 = e2 >= 0;
    cornerOn.hidden = !has2; cornerOff.hidden = has2;
    edges2.querySelectorAll('.radio').forEach((l, i) => { const inp = /** @type {HTMLInputElement} */ (l.querySelector('input')); inp.checked = i === e2; inp.disabled = i === st.roadEdge; l.classList.toggle('on', i === e2); /** @type {Element} */ (l.querySelector('.et')).textContent = t('s.side', { n: i + 1, l: fmt(ls[i] ?? 0, 1) }); });
    if (document.activeElement !== rw2) rw2.value = String(st.roadWidth2);
    presets2.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(+(b.dataset.w ?? 0) === st.roadWidth2)));
    rw2Chip.replaceChildren(...(st.roadWidth2Edited ? [t('s.rw.set')] : [chip(t('chip.assumed'), 'assumed'), ' ', t('s.rw.assumed')]));
    cornerNote.hidden = !(has2 && c?.corner); cornerNote.textContent = t('c.note');
    thumbBox.replaceChildren(...(ok ? [thumb(m, st.roadEdge, e2)] : []));
    edgeNote.textContent = !ok ? '' : st.roadConfirmed ? t('s.road.ok') : t('s.road.sug');
    vt.querySelectorAll('tr').forEach((tr, i) => tr.querySelectorAll('input').forEach((inp, k) => { if (document.activeElement !== inp && st.plot[i]) inp.value = String(st.plot[i][k]); }));
    if (document.activeElement !== rw) rw.value = String(st.roadWidth);
    presets.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(+(b.dataset.w ?? 0) === st.roadWidth)));
    rwChip.replaceChildren(...(st.roadWidthEdited ? [t('s.rw.set')] : [chip(t('chip.assumed'), 'assumed'), ' ', t('s.rw.assumed')]));
    rwLow.hidden = st.roadWidth >= 10; rwLow.replaceChildren(icon('alert', 16), ' ', t('s.rw.low'));
    if (ok) lookup(st);
  };
}
