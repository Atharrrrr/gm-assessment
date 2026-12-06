// @ts-check
// FEAT-04: step 4. Ask what to build: type, floors, unit mix, parking and the station distance. The values feed the engine through the store.
import { h, icon, fmt } from '../dom.js';
import { t } from '../i18n.js';
import { centroid } from '../geom.js';
import { nearestStations } from '../../data/transport.js';
import * as program from './program.js'; // FEAT-28

/** @param {import('../app.js').Ctx} ctx @param {Partial<import('../../state/store.js').State['intent']>} patch */
const setI = ({ store }, patch) => store.set({ intent: { ...store.get().intent, ...patch } });

/** Radio group drawn as cards or a segmented control. ic = icon names for the tile style. */
function seg(/** @type {import('../app.js').Ctx} */ ctx, /** @type {string} */ name, /** @type {string} */ legend, /** @type {string[][]} */ opts, /** @type {string} */ key, /** @type {any} */ ic = undefined) {
  return h('fieldset', { class: ic ? 'tiles' : 'seg' }, h('legend', {}, legend), h('div', {}, opts.map(([v, tx], i) =>
    h('label', {}, h('input', { type: 'radio', name, value: v, onchange: () => setI(ctx, { [key]: v }) }), h('span', {}, ic ? icon(ic[i], 22) : null, tx)))));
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
  const fl = h('input', { id: 'fl', type: 'range', min: 4, max: 45, step: 1, oninput: (/** @type {any} */ e) => setI(ctx, { floors: +e.target.value }) }), flo = h('output', { for: 'fl', class: 'kpi-num sm' }), flh = h('small', { class: 'hint' });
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
  const stnBox = h('div', { class: 'field' }, h('label', { for: 'stn' }, t('i.stn')), h('div', { class: 'unit' }, stn, h('span', {}, 'm')), h('p', { class: 'hint' }, t('i.stn.t')),
    h('button', { type: 'button', class: 'btn sm', onclick: async () => {
      const p = ctx.store.get().plot, c = centroid(/** @type {any} */ (p));
      stnNote.textContent = t('z.busy');
      const r = await nearestStations(/** @type {[number, number]} */ (c));
      if (r.nearest) { setI(ctx, { nearStationM: r.nearest.distanceM }); stnNote.textContent = t('i.stn.res', { name: r.nearest.name ?? '', d: fmt(r.nearest.distanceM) }); }
      else stnNote.textContent = r.ok ? t('i.stn.none') : t('z.err', { e: r.sources.bma });
    } }, t('i.stn.auto')), stnNote);
  const pgBox = h('section', { class: 'card pg' }), pgUp = program.mount(pgBox, ctx);
  el.append(
    seg(ctx, 'type', t('i.type'), [['condo', t('i.type.condo')], ['office', t('i.type.office')], ['hotel', t('i.type.hotel')], ['retail', t('i.type.retail')], ['mixed', t('i.type.mixed')]], 'type', ['condo', 'office', 'hotel', 'retail', 'mixed']),
    h('section', { class: 'card' }, h('div', { class: 'field' }, h('label', { for: 'fl' }, t('i.floors')), h('div', { class: 'slider' }, fl, flo), flh, h('p', { class: 'hint' }, t('i.floors.t')))),
    mixSet,
    h('section', { class: 'card' }, seg(ctx, 'park', t('i.park'), [['basement', t('i.park.b')], ['podium', t('i.park.p')]], 'parking'), h('p', { class: 'hint' }, t('i.park.t')), stnBox),
    pgBox,
    h('details', { class: 'more later' }, h('summary', {}, t('i.later')), h('ul', {}, h('li', {}, t('i.later.1')), h('li', {}, t('i.later.2')))));
  return (/** @type {import('../../state/store.js').State} */ st) => {
    const I = st.intent, hasMix = I.type === 'condo' || I.type === 'mixed'; // the unit mix applies to condo and mixed use
    el.querySelectorAll('input[type=radio]').forEach((r) => { const x = /** @type {HTMLInputElement} */ (r); x.checked = /** @type {any} */ (I)[/** @type {any} */ ({ type: 'type', park: 'parking' })[x.name]] === x.value; });
    fl.value = String(I.floors); flo.textContent = fmt(I.floors); flh.textContent = t('i.floors.h', { n: I.floors, h: I.floors * 3 });
    mix.forEach((m) => { m.r.value = String(I.mix[/** @type {'studio'} */ (m.k)]); m.r.disabled = !hasMix; m.o.textContent = I.mix[/** @type {'studio'} */ (m.k)] + '%'; });
    bar.querySelectorAll('span').forEach((sp, i) => { sp.style.width = I.mix[/** @type {'studio'} */ (KEYS[i])] + '%'; });
    bar.hidden = !hasMix;
    tot.textContent = hasMix ? t('i.total', { n: I.mix.studio + I.mix.one + I.mix.two }) : t('i.mix.na');
    stnBox.hidden = I.type !== 'hotel'; // only the hotel use rule needs a station distance
    pgUp(st);
    if (document.activeElement !== stn) stn.value = I.nearStationM === undefined ? '' : String(I.nearStationM);
  };
}
