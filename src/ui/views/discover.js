// @ts-check
// FEAT-01 / FEAT-25: step 1. The map is the main way in (click where the land is). Search by zone code or area name is the second way.
import { h, icon, announce } from '../dom.js';
import { t } from '../i18n.js';
import { plotAt, supportedZone } from '../format.js';
import { search, zoneExtent } from '../../data/search.js';
import { selectZone } from '../../scene/zonemap.js';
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
  const { store, map } = ctx;
  /** @type {any[]} */ let items = [];
  let active = -1, timer = 0, ctl = /** @type {AbortController|null} */ (null);
  const q = h('input', { id: 'q', type: 'search', role: 'combobox', autocomplete: 'off', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': 'sr-list', placeholder: t('sr.ph'),
    oninput: (/** @type {any} */ e) => { store.set({ query: e.target.value }); clearTimeout(timer); timer = /** @type {any} */ (setTimeout(run, 300)); },
    onkeydown: (/** @type {KeyboardEvent} */ e) => {
      const n = items.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!n) return; e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; draw(); }
      else if (e.key === 'Home' || e.key === 'End') { if (!n || !list.isConnected || list.hidden) return; e.preventDefault(); active = e.key === 'Home' ? 0 : n - 1; draw(); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(active); }
      else if (e.key === 'Escape' && n) { e.preventDefault(); items = []; active = -1; draw(); }
    } });
  const list = h('ul', { class: 'results sr-list', id: 'sr-list', role: 'listbox', 'aria-label': t('sr.label'), hidden: true });
  const msg = h('p', { class: 'hint', role: 'status' }), found = h('div', { class: 'status' }), zoneLine = h('p', { class: 'hint', role: 'status' });
  el.append(h('div', { class: 'field' }, h('label', { for: 'q' }, t('sr.label')), h('div', { class: 'search' }, icon('search'), q)), list, msg,
    found, zoneLine, h('p', { class: 'hint' }, icon('pin', 14), ' ', t('d.tip')));

  function draw() {
    list.hidden = !items.length; q.setAttribute('aria-expanded', String(items.length > 0));
    if (active >= 0) q.setAttribute('aria-activedescendant', 'sr-o' + active); else q.removeAttribute('aria-activedescendant');
    list.replaceChildren(...items.map((r, i) => h('li', { id: 'sr-o' + i, role: 'option', 'aria-selected': String(i === active), class: 'result sr-opt', onmousedown: (/** @type {Event} */ e) => e.preventDefault(), onclick: () => choose(i) },
      h('span', { class: 'result-ic' }, icon(r.kind === 'zone' ? 'office' : 'pin')),
      h('span', { class: 'result-tx' }, h('b', {}, r.en ? `${r.label} · ${r.en}` : r.label),
        h('small', {}, r.kind === 'zone' ? `${t('sr.zone')} · ${t('zm.use.' + r.use)}` : r.level === 'district' ? t('sr.district') : t('sr.sub', { d: r.sub }))))));
  }
  async function run() {
    ctl?.abort();
    const text = store.get().query.trim();
    if (!text) { q.removeAttribute('aria-busy'); items = []; active = -1; msg.textContent = ''; draw(); return; }
    const my = ctl = new AbortController();
    msg.textContent = t('sr.busy'); q.setAttribute('aria-busy', 'true');
    const r = await search(text, { signal: my.signal });
    if (my.signal.aborted) return;
    q.removeAttribute('aria-busy');
    items = r.ok ? r.results : []; active = -1; draw();
    msg.textContent = !r.ok ? t('sr.err') : items.length ? '' : t('sr.none');
    announce(!r.ok ? t('sr.err') : t('sr.count', { n: items.length }));
  }
  /** @param {number} i */
  async function choose(i) {
    const r = items[i]; if (!r) return;
    const dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 800;
    store.set({ query: r.label }); q.value = r.label; items = []; active = -1; draw();
    let bbox = r.bbox;
    if (r.kind === 'zone') { selectZone(map, r.code); msg.textContent = t('sr.finding'); bbox = await zoneExtent(r.code); msg.textContent = bbox ? '' : t('sr.err'); }
    if (bbox) map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 60, maxZoom: r.kind === 'zone' ? 15 : 16, duration: dur });
  }

  return (/** @type {import('../../state/store.js').State} */ st) => {
    if (document.activeElement !== q && q.value !== st.query) q.value = st.query;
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
