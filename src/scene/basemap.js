// @ts-check
// FEAT-26: map style switcher: Streets (OpenFreeMap), Satellite and Hybrid (satellite raster under the road and label layers).
// The raster goes under the vector layers inside the same style, so the plot, envelope, zoning and 3D layers stay on top.
// Provider: EOxCloudless 2025, no key, no account, CC BY-NC-SA 4.0 (non-commercial use only). See knowledge/research-maps.md.
import { h } from '../ui/dom.js';
import { t } from '../ui/i18n.js';
import { ATTRIBUTION } from '../config.js';

export const SAT_HOST = 'tiles.maps.eox.at';
/** Providers as config. The attribution has no link, so the UI source names only hosts the app calls. */
export const PROVIDERS = Object.freeze({
  eox: { enabled: true, tiles: `https://${SAT_HOST}/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg`, maxzoom: 14,
    attribution: ATTRIBUTION.eox },
  // P21 (user, 06 Dec): free and no account. No keyless source is sharper and properly licensed, so EOX stays (10 m per pixel, non-commercial only).
  // shortcut: commercial use needs an EOX licence or another provider; change this entry then.
});
const ACTIVE = /** @type {keyof typeof PROVIDERS} */ ('eox');
export const MODES = /** @type {const} */ (['streets', 'satellite', 'hybrid']);
/** @typedef {typeof MODES[number]} Mode */
const KEY = 'dina.basemap', SRC = 'dina-sat', LAYER = 'dina-sat-raster';
/** Layer types the hybrid mode hides (areas and buildings). Roads (line) and labels (symbol) stay. */
const HYBRID_HIDE = new Set(['background', 'fill', 'fill-extrusion', 'heatmap']);

/** @param {unknown} v @returns {Mode} */
export const toMode = (v) => (MODES.includes(/** @type {any} */ (v)) && (v === 'streets' || PROVIDERS[ACTIVE].enabled) ? /** @type {Mode} */ (v) : 'streets');
/** The layer ids a mode hides, from the style's layer list. `own` ids (ours, prefix dina-) never hide. @param {Mode} mode @param {{ id: string, type: string }[]} layers */
export const hiddenBy = (mode, layers) => (mode === 'streets' ? [] : layers.filter((l) => !l.id.startsWith('dina-') && (mode === 'satellite' ? l.type !== 'custom' : HYBRID_HIDE.has(l.type))).map((l) => l.id));

/** @param {import('maplibre-gl').Map} map @param {HTMLElement} container */
export function installBasemapSwitcher(map, container) {
  let mode = toMode((() => { try { return localStorage.getItem(KEY); } catch { return null; } })());
  /** @type {Set<string>} */ let hidden = new Set();
  const note = h('p', { class: 'bm-note', role: 'status' });
  const btns = /** @type {Record<string, HTMLButtonElement>} */ ({});

  function apply() {
    if (!map.isStyleLoaded() && !map.getStyle()?.layers?.length) return;
    const layers = map.getStyle().layers;
    if (mode !== 'streets') {
      if (!map.getSource(SRC)) { const p = PROVIDERS[ACTIVE]; map.addSource(SRC, { type: 'raster', tiles: [p.tiles], tileSize: 256, maxzoom: p.maxzoom, attribution: p.attribution }); }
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
    note.textContent = mode === 'streets' ? '' : t('bm.credit');
  }
  /** @param {Mode} m */
  function set(m) {
    mode = toMode(m); try { localStorage.setItem(KEY, mode); } catch { /* storage blocked */ }
    apply(); paint();
  }
  const on = PROVIDERS[ACTIVE].enabled;
  const group = h('div', { class: 'bm', role: 'radiogroup', 'aria-label': t('bm.label') },
    MODES.map((m, i) => (btns[m] = h('button', {
      type: 'button', role: 'radio', class: 'bm-btn', disabled: m !== 'streets' && !on,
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
  map.on('error', (/** @type {any} */ e) => { if (e.sourceId === SRC && mode !== 'streets') note.textContent = t('bm.err'); });
  apply();
  return { set, mode: () => mode };
}
