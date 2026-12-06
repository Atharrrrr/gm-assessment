// @ts-check
// FEAT-01: step 1. The map is the main way in (click where the land is). Search over a short list of sample places is the second way.
import { h, icon } from '../dom.js';
import { t } from '../i18n.js';
import { findPlaces, plotAt, supportedZone } from '../format.js';
import { zone, checkZone } from '../zone.js';
import { snapToRoad } from '../../scene/snap.js';

/** Pick a site: a new 60 x 40 m plot on that point, a fresh road width assumption, a live zone check, and the map flies there.
 * @param {import('../app.js').Ctx} ctx @param {string} id @param {import('../../engine/types').LngLat} at */
export function chooseSite({ store, map, redraw }, id, at) {
  const plot = plotAt(at);
  store.clearHistory();
  store.set(/** @type {any} */ ({ pick: id, site: true, plot, roadEdge: 0, roadConfirmed: false, roadWidth: 30, roadWidthEdited: false, roadEdge2: -1, roadWidth2: 12, roadWidth2Edited: false, plotError: '', draft: [] }));
  map.flyTo({ center: at, zoom: 18, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900 });
  checkZone(at, redraw);
  snapSite({ store, map }, at, plot);
}

/** Move a starting plot next to the nearest road on the map, unless the user already changed it (`expect` is the plot we placed).
 * Needs the road tiles, so it waits for the map to settle. No road found means the plot stays. @param {Pick<import('../app.js').Ctx, 'store'|'map'>} ctx @param {import('../../engine/types').LngLat} at @param {any} expect */
export async function snapSite({ store, map }, at, expect) {
  try {
    if (map.isMoving()) await new Promise((r) => map.once('moveend', r));
    await new Promise((r) => setTimeout(r, 300));
    const r = await snapToRoad(map, at);
    if (r && store.get().plot === expect) store.set(/** @type {any} */ ({ plot: r.plot, roadEdge: r.roadEdge, roadEdge2: -1, roadConfirmed: false }));
  } catch { /* the plot keeps its place */ }
}

/** @param {HTMLElement} el @param {import('../app.js').Ctx} ctx */
export function mount(el, ctx) {
  const { store } = ctx;
  const q = h('input', { id: 'q', type: 'search', autocomplete: 'off', placeholder: t('d.search.ph'), oninput: (/** @type {any} */ e) => store.set({ query: e.target.value }) });
  const list = h('ul', { class: 'results' }), found = h('div', { class: 'status' }), zoneLine = h('p', { class: 'hint', role: 'status' });
  el.append(h('div', { class: 'field' }, h('label', { for: 'q' }, t('d.search')), h('div', { class: 'search' }, icon('search'), q)), list,
    found, zoneLine, h('p', { class: 'hint' }, icon('pin', 14), ' ', t('d.tip')));
  let key = '';
  return (/** @type {import('../../state/store.js').State} */ st) => {
    if (document.activeElement !== q && q.value !== st.query) q.value = st.query;
    const k = st.query + '|' + st.pick;
    if (k !== key) {
      key = k;
      const hit = findPlaces(st.query, (id) => t('res.' + id + '.name'));
      list.replaceChildren(...(hit.length ? hit.map((r) => h('li', {}, h('button', { type: 'button', class: 'result', 'aria-pressed': String(st.pick === r.id), onclick: () => chooseSite(ctx, r.id, [...r.at]) },
        h('span', { class: 'result-ic' }, icon('pin')), h('span', { class: 'result-tx' }, h('b', {}, t('res.' + r.id + '.name')), h('small', {}, t('res.sub')))))) : [h('li', { class: 'hint' }, t('d.none'))]));
    }
    const ok = st.site;
    found.className = 'status ' + (ok ? 'ok' : '');
    found.replaceChildren(icon(ok ? 'check' : 'info', 20), h('div', {}, h('b', {}, t(ok ? 'd.found' : 'd.nopick')), h('p', {}, t(ok ? 'd.found.t' : 'd.nopick.t'))));
    zoneLine.hidden = !ok || zone.status === 'idle';
    zoneLine.replaceChildren(...zoneParts());
  };
}

/** The zone check result in words. Also used by the rules step. */
export function zoneParts() {
  const z = zone;
  if (z.status === 'busy') return [t('z.busy')];
  if (z.status === 'ok') return [supportedZone(z.code) ? t('z.ok', { z: z.code, far: z.far ?? '–' }) : t('z.other', { z: z.code })];
  if (z.status === 'none') return [t('z.none')];
  if (z.status === 'err') return [t('z.err', { e: z.error })];
  return [];
}
