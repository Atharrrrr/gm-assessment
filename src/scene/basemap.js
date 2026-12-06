// @ts-check
// FEAT-26: map style switcher: Streets (OpenFreeMap), Satellite and Hybrid (satellite raster under the road and label layers).
// The raster goes under the vector layers inside the same style, so the plot, envelope, zoning and 3D layers stay on top.
// Providers (P21, user 06 Dec): Esri World Imagery when a key is set at build time (free ArcGIS Location Platform account,
// 2M tiles a month, no payment method), else EOxCloudless 2025 (no key, CC BY-NC-SA 4.0). EOX is also the fallback. See knowledge/research-maps.md.
import { h } from '../ui/dom.js';
import { t } from '../ui/i18n.js';
import { SAT_CREDIT } from '../config.js';

// @ts-ignore: Vite fills import.meta.env at build time; it is undefined in Node tests
const ENV = import.meta.env ?? {};
/** The Esri key comes from results/app/.env.local (never committed). It is public in the built site: restrict it to the site's referrers in the Esri dashboard. */
const ESRI_KEY = /^[\w.-]{20,}$/.test(ENV.VITE_ESRI_KEY ?? '') ? ENV.VITE_ESRI_KEY : '';
const ESRI_SVC = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer'; // full URLs in the code: the build test looks for each host
/** Providers as config. Credits with links live in config.js; Esri's data credit is read from the service (Esri requires it). */
export const PROVIDERS = Object.freeze({
  esri: { enabled: !!ESRI_KEY, tiles: `${ESRI_SVC}/tile/{z}/{y}/{x}?token=${ESRI_KEY}`, maxzoom: 19, attribution: SAT_CREDIT.esri, meta: `${ESRI_SVC}?f=json&token=${ESRI_KEY}` },
  eox: { enabled: true, tiles: `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg`, maxzoom: 14, attribution: SAT_CREDIT.eox, meta: '' },
});
/** @typedef {keyof typeof PROVIDERS} ProviderId */
/** The provider to start with. @returns {ProviderId} */
export const firstProvider = () => (PROVIDERS.esri.enabled ? 'esri' : 'eox');
/** Esri's data credit from the service metadata, as plain text (it goes into the attribution HTML). @param {any} d */
export const esriCredit = (d) => `${SAT_CREDIT.esri} | ${String(d?.copyrightText || 'Esri World Imagery').replace(/[<>&"]/g, '')}`;
export const MODES = /** @type {const} */ (['streets', 'satellite', 'hybrid']);
/** @typedef {typeof MODES[number]} Mode */
const KEY = 'dina.basemap', SRC = 'dina-sat', LAYER = 'dina-sat-raster';
/** Layer types the hybrid mode hides (areas and buildings). Roads (line) and labels (symbol) stay. */
const HYBRID_HIDE = new Set(['background', 'fill', 'fill-extrusion', 'heatmap']);

/** @param {unknown} v @returns {Mode} */
export const toMode = (v) => (MODES.includes(/** @type {any} */ (v)) ? /** @type {Mode} */ (v) : 'streets'); // EOX is always there as the fallback
/** The layer ids a mode hides, from the style's layer list. `own` ids (ours, prefix dina-) never hide. @param {Mode} mode @param {{ id: string, type: string }[]} layers */
export const hiddenBy = (mode, layers) => (mode === 'streets' ? [] : layers.filter((l) => !l.id.startsWith('dina-') && (mode === 'satellite' ? l.type !== 'custom' : HYBRID_HIDE.has(l.type))).map((l) => l.id));

/** @param {import('maplibre-gl').Map} map @param {HTMLElement} container */
export function installBasemapSwitcher(map, container) {
  let mode = toMode((() => { try { return localStorage.getItem(KEY); } catch { return null; } })());
  /** @type {Set<string>} */ let hidden = new Set();
  const note = h('p', { class: 'bm-note', role: 'status' });
  const btns = /** @type {Record<string, HTMLButtonElement>} */ ({});
  let active = firstProvider(), credit = active === 'eox' ? PROVIDERS.eox.attribution : '', asked = false, fails = 0, fellBack = false;
  /** Esri refused (no quota, bad key) or keeps failing: use EOX from now on. */
  function fallBack() {
    if (active === 'eox') return;
    if (map.getLayer(LAYER)) map.removeLayer(LAYER);
    if (map.getSource(SRC)) map.removeSource(SRC);
    active = 'eox'; credit = PROVIDERS.eox.attribution; fellBack = true; apply(); paint();
  }

  function apply() {
    if (!map.isStyleLoaded() && !map.getStyle()?.layers?.length) return;
    const layers = map.getStyle().layers;
    if (mode !== 'streets') {
      if (!credit) { // Esri: read the data credit first; an error here means the key does not work
        if (!asked) { asked = true; fetch(PROVIDERS.esri.meta).then((r) => r.json()).then((d) => { if (d?.error) fallBack(); else { credit = esriCredit(d); apply(); } }, () => fallBack()); }
        return;
      }
      if (!map.getSource(SRC)) { const p = PROVIDERS[active]; map.addSource(SRC, { type: 'raster', tiles: [p.tiles], tileSize: 256, maxzoom: p.maxzoom, attribution: credit }); }
      if (!map.getLayer(LAYER)) map.addLayer({ id: LAYER, type: 'raster', source: SRC }, layers[0]?.id);
    }
    const want = new Set(hiddenBy(mode, layers.filter((l) => l.type === 'background' || /** @type {any} */ (map.getSource(/** @type {any} */ (l).source))?.type === 'vector')));  // only the OpenFreeMap layers hide; drawing and app layers stay
    for (const id of hidden) if (!want.has(id) && map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
    for (const id of want) if (!hidden.has(id) && map.getLayoutProperty(id, 'visibility') !== 'none') map.setLayoutProperty(id, 'visibility', 'none');
    hidden = want;
    if (map.getLayer(LAYER)) map.setLayoutProperty(LAYER, 'visibility', mode === 'streets' ? 'none' : 'visible');
  }
  function paint() {
    for (const m of MODES) { btns[m].setAttribute('aria-checked', String(m === mode)); btns[m].tabIndex = m === mode ? 0 : -1; }
    note.textContent = mode === 'streets' ? '' : fellBack ? t('bm.fallback') : t(active === 'esri' ? 'bm.credit.esri' : 'bm.credit');
  }
  /** @param {Mode} m */
  function set(m) {
    mode = toMode(m); try { localStorage.setItem(KEY, mode); } catch { /* storage blocked */ }
    apply(); paint();
  }
  const group = h('div', { class: 'bm', role: 'radiogroup', 'aria-label': t('bm.label') },
    MODES.map((m, i) => (btns[m] = h('button', {
      type: 'button', role: 'radio', class: 'bm-btn',
      onclick: () => set(m),
      onkeydown: (/** @type {KeyboardEvent} */ e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        e.preventDefault(); const n = MODES[(i + d + MODES.length) % MODES.length]; set(n); btns[n].focus();
      },
    }, t('bm.' + m)))));
  container.append(group, note);
  paint();
  map.on('styledata', apply); map.on('load', apply);
  // A raster that fails to load (offline, blocked) is a message; Streets stays available.
  // Esri: three failed tiles mean the key or quota stopped working, so EOX takes over.
  map.on('error', (/** @type {any} */ e) => { if (e.sourceId !== SRC || mode === 'streets') return; if (active === 'esri' && ++fails >= 3) fallBack(); else if (active === 'eox') note.textContent = t('bm.err'); });
  apply();
  return { set, mode: () => mode };
}
