// @ts-check
// FEAT-04 / FEAT-34: step 4. Ask what to build. Only the goals of the chosen building type show. The values feed the engine through the store.
import { h, icon, fmt } from '../dom.js';
import { t } from '../i18n.js';
import { centroid } from '../geom.js';
import { nearestStations } from '../../data/transport.js';
import { GOALS, SIZE_KEYS, sizesFor } from '../../engine/program/goals.js'; // FEAT-34
import * as program from './program.js'; // FEAT-28
import * as findings from './findings.js'; // FEAT-35

/** @param {import('../app.js').Ctx} ctx @param {Partial<import('../../state/store.js').State['intent']>} patch */
const setI = ({ store }, patch) => store.set({ intent: { ...store.get().intent, ...patch } });

/** Radio group drawn as cards or a segmented control. Each label holds a box for a small second line. @param {string} name @param {string} legend @param {string[][]} opts value, text, icon @param {(v: string) => void} on */
export function seg(name, legend, opts, on) {
  const rows = opts.map(([v, tx, ic]) => { const input = h('input', { type: 'radio', name, value: v, onchange: () => on(v) }), sub = h('small', { class: 'seg-sub' }); return { v, input, sub, el: h('label', {}, input, h('span', {}, ic ? icon(ic, 22) : null, tx, sub)) }; });
  return { rows, el: h('fieldset', { class: opts[0][2] ? 'tiles' : 'seg' }, h('legend', {}, legend), h('div', {}, rows.map((r) => r.el))), set: (/** @type {string} */ v) => rows.forEach((r) => { r.input.checked = r.v === v; }) };
}
/** Net m² of one home, room, office or shop, as text: "28–62 m²". @param {string} type @param {string} size */
export function sizeText(type, size) {
  const s = sizesFor(type, size), l = (type === 'mixed' ? ['studio', 'one', 'two'] : Object.keys(s)).map((k) => s[k]), a = Math.min(...l), b = Math.max(...l);
  return (a === b ? fmt(a) : `${fmt(a)}–${fmt(b)}`) + ' m²';
}

/** Keep the three shares at 100 in total. @param {import('../app.js').Ctx} ctx @param {string} k @param {number} v */
export function setMix(ctx, k, v) {
  const m = /** @type {Record<string, number>} */ ({ ...ctx.store.get().intent.mix }), others = Object.keys(m).filter((x) => x !== k), rest = 100 - v, sum = others.reduce((a, x) => a + m[x], 0) || 1;
  m[k] = v; let left = rest;
  others.forEach((x, i) => { m[x] = i === others.length - 1 ? left : Math.round(rest * m[x] / sum); left -= m[x]; });
  setI(ctx, { mix: /** @type {any} */ (m) });
}

/** @param {HTMLElement} el @param {import('../app.js').Ctx} ctx */
export function mount(el, ctx) {
  const { store } = ctx, TYPES = ['condo', 'office', 'hotel', 'retail', 'mixed'];
  const type = seg('type', t('i.type'), TYPES.map((k) => [k, t('i.type.' + k), k]), (v) => store.set(/** @type {any} */ (findings.typePatch(store.get(), v))));
  const fz = h('section', {}), fzUp = findings.mount(fz, ctx);
  const fl = h('input', { id: 'fl', type: 'range', min: 1, max: 45, step: 1, oninput: (/** @type {any} */ e) => setI(ctx, { floors: +e.target.value }) }), flo = h('output', { for: 'fl', class: 'kpi-num sm' }), flh = h('small', { class: 'hint' });
  const size = seg('size', t('g.size'), SIZE_KEYS.map((k) => [k, t('g.size.' + k)]), (v) => setI(ctx, { size: /** @type {'m'} */ (v) }));
  const target = h('input', { id: 'tg', type: 'number', inputmode: 'numeric', min: 0, max: 5000, step: 1, placeholder: t('g.target.ph'), oninput: (/** @type {any} */ e) => { const v = Math.trunc(+e.target.value); if (v >= 0 && v <= 5000) setI(ctx, { target: v }); } });
  const tgLab = h('label', { for: 'tg' }), tgBox = h('div', { class: 'field' }, tgLab, target, h('p', { class: 'hint' }, t('g.target.t')));
  const pod = seg('podium', t('g.podium'), ['1', '2', '3', '4'].map((k) => [k, k]), (v) => setI(ctx, { podium: +v }));
  const KEYS = ['studio', 'one', 'two'], bar = h('div', { class: 'mixbar', 'aria-hidden': 'true' }, KEYS.map((k) => h('span', { class: 'mx-' + k })));
  const mix = KEYS.map((k) => {
    const r = h('input', { id: 'mx-' + k, type: 'range', min: 0, max: 100, step: 5, oninput: (/** @type {any} */ e) => setMix(ctx, k, +e.target.value) });
    return { k, r, o: h('output', { for: 'mx-' + k }), row: h('div', { class: 'field' }, h('label', { for: 'mx-' + k }, h('i', { class: 'mxd mx-' + k }), t('unit.' + k)), h('div', { class: 'slider' }, r)) };
  });
  mix.forEach((m) => /** @type {HTMLElement} */ (m.row.lastChild).append(m.o));
  const tot = h('p', { class: 'hint' }), mixSet = h('fieldset', { class: 'plain card' }, h('legend', {}, t('i.mix')), bar, mix.map((m) => m.row), tot);
  // station distance: a hotel needs a station within 500 m (or a wide road), so the engine takes the number
  const stn = h('input', { id: 'stn', type: 'number', min: 0, max: 20000, step: 10, oninput: (/** @type {any} */ e) => setI(ctx, { nearStationM: e.target.value === '' ? undefined : Math.max(0, +e.target.value) }) });
  const stnNote = h('p', { class: 'hint', role: 'status' });
  const stnBox = h('section', { class: 'card' }, h('div', { class: 'field' }, h('label', { for: 'stn' }, t('i.stn')), h('div', { class: 'unit' }, stn, h('span', {}, 'm')), h('p', { class: 'hint' }, t('i.stn.t')),
    h('button', { type: 'button', class: 'btn sm', onclick: async () => {
      const p = ctx.store.get().plot, c = centroid(/** @type {any} */ (p));
      stnNote.textContent = t('z.busy');
      const r = await nearestStations(/** @type {[number, number]} */ (c));
      if (r.nearest) { setI(ctx, { nearStationM: r.nearest.distanceM }); stnNote.textContent = t('i.stn.res', { name: r.nearest.name ?? '', d: fmt(r.nearest.distanceM) }); }
      else stnNote.textContent = r.ok ? t('i.stn.none') : t('z.err', { e: r.sources.bma });
    } }, t('i.stn.auto')), stnNote));
  const pgBox = h('section', { class: 'card pg' }), pgUp = program.mount(pgBox, ctx), gT = h('h3', { class: 'card-t' });
  el.append(type.el, fz,
    h('section', { class: 'card' }, gT, h('div', { class: 'field' }, h('label', { for: 'fl' }, t('i.floors')), h('div', { class: 'slider' }, fl, flo), flh, h('p', { class: 'hint' }, t('i.floors.t'))), size.el, tgBox, pod.el),
    mixSet, stnBox, pgBox, h('p', { class: 'hint' }, t('g.park')));
  return (/** @type {import('../../state/store.js').State} */ st, /** @type {any} */ c) => {
    const I = st.intent, G = GOALS[I.type] ?? GOALS.condo;
    type.set(I.type); size.set(I.size); pod.set(String(I.podium));
    type.rows.forEach((r) => { const f = c?.fits?.[r.v]; r.sub.textContent = f && f !== 'ok' ? t('g.fit.' + f) : ''; r.el.dataset.fit = f ?? ''; });
    size.rows.forEach((r) => { r.sub.textContent = sizeText(I.type, r.v); });
    size.el.firstChild.textContent = t('g.size.' + I.type); gT.textContent = t('g.t', { type: t('i.type.' + I.type) });
    fl.value = String(I.floors); flo.textContent = fmt(I.floors); flh.textContent = t('i.floors.h', { n: I.floors, h: 1.5 + I.floors * 3 });
    tgBox.hidden = !G.target; tgLab.textContent = t(I.type === 'hotel' ? 'g.target.hotel' : 'g.target.homes'); if (document.activeElement !== target) target.value = I.target ? String(I.target) : '';
    pod.el.hidden = !G.podium; mixSet.hidden = !G.mix;
    mix.forEach((m) => { m.r.value = String(I.mix[/** @type {'studio'} */ (m.k)]); m.o.textContent = I.mix[/** @type {'studio'} */ (m.k)] + '%'; });
    bar.querySelectorAll('span').forEach((sp, i) => { sp.style.width = I.mix[/** @type {'studio'} */ (KEYS[i])] + '%'; });
    tot.textContent = t('i.total', { n: I.mix.studio + I.mix.one + I.mix.two });
    stnBox.hidden = I.type !== 'hotel'; // only the hotel use rule needs a station distance
    fzUp(c); pgUp(st, c);
    if (document.activeElement !== stn) stn.value = I.nearStationM === undefined ? '' : String(I.nearStationM);
  };
}
