// @ts-check
// FEAT-24: coloured zoning map from the live BMA zone layer, with a legend, labels, hover, and a selected zone.
// Zone polygons load per map cell (zoom 12 and up), are generalised by the server, and are never stored (D-13).
import polylabel from 'polylabel';
import { fetchZoneTile } from '../data/search.js';
import { supportedZone } from '../ui/format.js';
import { zoneDef } from '../engine/rules/zones.js';
import { h } from '../ui/dom.js';
import { t } from '../ui/i18n.js';

export const MIN_ZOOM = 12;
const KEY = 'dina.zonemap', SRC = 'dina-zones', LSRC = 'dina-zone-labels';
const LAYERS = ['dina-zone-fill', 'dina-zone-line', 'dina-zone-hover', 'dina-zone-sel-halo', 'dina-zone-sel', 'dina-zone-label', 'dina-zone-label-sel'];
const EMPTY = /** @type {const} */ ({ type: 'FeatureCollection', features: [] });
const SUBLABEL = ['case', ['==', ['get', 'sub'], ''], ['get', 'zone'], ['get', 'sub']];
const NONE = ['==', ['get', 'zone'], '\u0000'];

/** Map cells that cover the view. Low zoom uses bigger cells and coarser geometry, so one view needs few requests.
 * @param {[number, number, number, number]} b west, south, east, north @param {number} zoom */
export function cellsFor([w, s, e, n], zoom) {
  const zb = Math.max(MIN_ZOOM, Math.min(15, Math.floor(zoom))), size = 0.02 * 2 ** (15 - zb), offset = 360 / (512 * 2 ** zb);
  const cells = [];
  for (let i = Math.floor(w / size); i <= Math.floor(e / size) && cells.length < 16; i++)
    for (let j = Math.floor(s / size); j <= Math.floor(n / size) && cells.length < 16; j++)
      cells.push({ key: `${zb}:${i}:${j}`, bbox: /** @type {[number, number, number, number]} */ ([i * size, j * size, (i + 1) * size, (j + 1) * size]) });
  return { zb, size, offset, cells };
}

/** Label point of the biggest polygon of a feature (polylabel finds the visual centre). @param {any} g @returns {[number, number]|null} */
export function labelPoint(g) {
  const polys = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
  let best = null, area = -1;
  for (const p of polys) {
    const r = p[0]; if (!r || r.length < 4) continue;
    const xs = r.map((/** @type {number[]} */ c) => c[0]), ys = r.map((/** @type {number[]} */ c) => c[1]);
    const a = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
    if (a > area) { area = a; best = p; }
  }
  if (!best) return null;
  const c = polylabel(best, 0.0001);
  return [c[0], c[1]];
}

/** @param {any} v feature, or a zone or sub-zone code @returns {string} */
const codeOf = (v) => (typeof v === 'string' ? v : v?.properties?.sub || v?.properties?.zone || '');

const states = new WeakMap();

const colours = () => {
  const st = getComputedStyle(document.documentElement), v = (/** @type {string} */ n) => st.getPropertyValue(n).trim();
  return { ink: v('--text'), halo: v('--bg') };
};

/** Show or hide the zoning layers (and load the data when shown). @param {import('maplibre-gl').Map} map @param {boolean} on */
export function setZoneMapVisible(map, on) {
  const s = states.get(map); if (!s) return;
  s.visible = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
  for (const id of LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  s.sync(); if (on) s.load();
}

/** Outline one zone (every polygon of that zone or sub-zone). Pass a feature, a code such as "ย.10" or "ย.10-10", or '' to clear.
 * @param {import('maplibre-gl').Map} map @param {any} v */
export function selectZone(map, v) {
  const s = states.get(map); if (!s) return;
  s.sel = codeOf(v);
  const f = s.sel ? ['any', ['==', ['get', 'zone'], s.sel], ['==', ['get', 'sub'], s.sel]] : NONE;
  for (const id of ['dina-zone-sel-halo', 'dina-zone-sel', 'dina-zone-label-sel']) if (map.getLayer(id)) map.setFilter(id, /** @type {any} */ (f));
  s.sync();
}

/** @param {import('maplibre-gl').Map} map @param {{ onSelect?: (z: { zone: string, sub: string, use: string, far: number|null }) => void }} [o] */
export function installZoneMap(map, { onSelect } = {}) {
  if (states.has(map)) return;
  const done = new Set(), pending = new Set();
  /** @type {Map<string, any>} */ const feats = new Map();
  /** @type {Map<string, any>} */ const labels = new Map();
  const s = { visible: true, sel: '', hover: '\u0000', load: () => {}, sync: () => {} };
  try { s.visible = localStorage.getItem(KEY) !== '0'; } catch { /* storage blocked */ }
  states.set(map, s);
  let err = false, timer = 0, lastKey = '';

  /* ---------- legend card ---------- */
  const status = h('p', { class: 'zm-status', role: 'status' });
  const list = h('ul', { class: 'zm-list' });
  const toggle = h('input', { type: 'checkbox', id: 'zm-show', onchange: (/** @type {any} */ e) => setZoneMapVisible(map, e.target.checked) });
  const card = h('details', { class: 'zm-card' }, h('summary', {}, t('zm.title')),
    h('label', { class: 'zm-show', for: 'zm-show' }, toggle, ' ', t('zm.show')), status, list, h('p', { class: 'zm-src' }, t('zm.src')));
  card.open = innerWidth > 700;
  const root = h('div', { class: 'maplibregl-ctrl zm-ctrl' }, card);
  map.addControl({ onAdd: () => root, onRemove: () => root.remove() }, 'top-left'); // under the Map / 3D switch; the app legend owns the bottom-left corner

  function legend() {
    const seen = new Map();
    if (s.visible && map.getZoom() >= MIN_ZOOM && map.getLayer('dina-zone-fill'))
      for (const f of map.queryRenderedFeatures({ layers: ['dina-zone-fill'] })) { const p = f.properties; if (p.zone && !seen.has(p.zone)) seen.set(p.zone, p); }
    const zs = [...seen.values()].sort((a, b) => a.zone.localeCompare(b.zone, 'th', { numeric: true }));
    const k = zs.map((z) => z.zone).join() + '|' + s.sel;
    if (k === lastKey) return; lastKey = k;
    list.replaceChildren(...zs.map((z) => h('li', {}, h('button', { type: 'button', class: 'zm-item', 'aria-pressed': String(z.zone === s.sel || z.sub === s.sel), onclick: () => selectZone(map, z.zone === s.sel ? '' : z.zone) },
      h('span', { class: 'zm-sw', style: `background:${z.c}` }), h('span', { class: 'zm-tx' }, h('b', {}, z.zone), ' ', h('small', {}, t('zm.use.' + z.use))),
      supportedZone(z.zone) ? h('span', { class: 'zm-sup' }, t('zm.sup')) : zoneDef(z.zone)?.status === 'preview' ? h('span', { class: 'zm-sup zm-part' }, t('zm.part')) : null))));
    if (zs.length && status.textContent === t('zm.none')) status.textContent = ''; // zones drawn after the status was set (data is published with a short delay)
  }
  s.sync = () => {
    toggle.checked = s.visible; lastKey = '';
    status.textContent = !s.visible ? '' : err ? t('zm.err') : map.getZoom() < MIN_ZOOM ? t('zm.zoomin') : pending.size ? t('zm.busy') : '';
    legend();
    if (s.visible && !err && !pending.size && map.getZoom() >= MIN_ZOOM && !list.children.length) status.textContent = t('zm.none');
  };

  /* ---------- data ---------- */
  let queued = 0;
  function publish() { // tiles arrive in bursts: one setData for the burst, not one per tile
    clearTimeout(queued);
    queued = /** @type {any} */ (setTimeout(() => {
      const src = /** @type {any} */ (map.getSource(SRC)), l = /** @type {any} */ (map.getSource(LSRC));
      src?.setData({ type: 'FeatureCollection', features: [...feats.values()] });
      l?.setData({ type: 'FeatureCollection', features: [...labels.values()] });
    }, 60));
  }
  s.load = () => {
    if (!s.visible || map.getZoom() < MIN_ZOOM) { s.sync(); return; }
    const b = map.getBounds(), { cells, offset } = cellsFor([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], map.getZoom());
    // shortcut: loaded cells are kept for the session (a city is a few MB of generalised polygons); add an LRU when memory matters.
    for (const c of cells) {
      if (done.has(c.key) || pending.has(c.key)) continue;
      pending.add(c.key);
      fetchZoneTile(c.bbox, offset).then((r) => {
        pending.delete(c.key);
        if (r.ok) {
          err = false; done.add(c.key);
          for (const f of r.features) {
            const id = String(f.properties.oid ?? f.properties.sub + labels.size);
            feats.set(id, f);
            if (!labels.has(id)) { const p = labelPoint(f.geometry); if (p) labels.set(id, { type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: f.properties }); }
          }
          publish();
        } else err = true;
        s.sync();
      });
    }
    s.sync();
  };

  /* ---------- layers ---------- */
  function ensure() {
    if (!map.getStyle()?.layers?.length || map.getSource(SRC)) return; // isStyleLoaded() is false while any source loads, so it is not used here
    const c = colours(), before = map.getLayer('dina-env-fill') ? 'dina-env-fill' : undefined, vis = s.visible ? 'visible' : 'none';
    map.addSource(SRC, { type: 'geojson', data: EMPTY }); map.addSource(LSRC, { type: 'geojson', data: EMPTY });
    /** @type {any[]} */ const ls = [
      { id: 'dina-zone-fill', type: 'fill', source: SRC, paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.35 } },
      { id: 'dina-zone-line', type: 'line', source: SRC, paint: { 'line-color': ['get', 'c'], 'line-width': 1 } },
      { id: 'dina-zone-hover', type: 'fill', source: SRC, filter: ['==', ['get', 'sub'], '\u0000'], paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.3 } },
      { id: 'dina-zone-sel-halo', type: 'line', source: SRC, filter: NONE, paint: { 'line-color': c.halo, 'line-width': 7 } },
      { id: 'dina-zone-sel', type: 'line', source: SRC, filter: NONE, paint: { 'line-color': c.ink, 'line-width': 3 } },
      { id: 'dina-zone-label', type: 'symbol', source: LSRC, minzoom: 14, layout: { 'text-field': ['step', ['zoom'], ['get', 'zone'], 16.5, SUBLABEL], 'text-font': ['Noto Sans Regular'], 'text-size': 12 }, paint: { 'text-color': c.ink, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } },
      { id: 'dina-zone-label-sel', type: 'symbol', source: LSRC, filter: NONE, layout: { 'text-field': SUBLABEL, 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-allow-overlap': true }, paint: { 'text-color': c.ink, 'text-halo-color': c.halo, 'text-halo-width': 2 } },
    ];
    for (const l of ls) map.addLayer({ ...l, layout: { ...l.layout, visibility: vis } }, before);
    publish(); selectZone(map, s.sel);
  }
  function retheme() {
    if (!map.getLayer('dina-zone-sel')) return;
    const c = colours();
    map.setPaintProperty('dina-zone-sel-halo', 'line-color', c.halo); map.setPaintProperty('dina-zone-sel', 'line-color', c.ink);
    for (const id of ['dina-zone-label', 'dina-zone-label-sel']) { map.setPaintProperty(id, 'text-color', c.ink); map.setPaintProperty(id, 'text-halo-color', c.halo); }
  }
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  /* ---------- events ---------- */
  map.on('styledata', ensure); map.on('load', () => { ensure(); s.load(); });
  map.on('moveend', () => { clearTimeout(timer); timer = /** @type {any} */ (setTimeout(s.load, 400)); });
  map.on('idle', legend);
  map.on('mousemove', 'dina-zone-fill', (e) => {
    const sub = e.features?.[0]?.properties?.sub || '\u0000';
    if (sub === s.hover) return; s.hover = sub;
    map.setFilter('dina-zone-hover', ['==', ['get', 'sub'], sub]); map.getCanvas().style.cursor = 'pointer';
  });
  map.on('mouseleave', 'dina-zone-fill', () => { s.hover = '\u0000'; map.setFilter('dina-zone-hover', ['==', ['get', 'sub'], '\u0000']); map.getCanvas().style.cursor = ''; });
  map.on('click', 'dina-zone-fill', (e) => {
    const p = e.features?.[0]?.properties; if (!p) return;
    selectZone(map, { properties: p }); onSelect?.({ zone: p.zone, sub: p.sub, use: p.use, far: p.far ?? null });
  });
  ensure(); s.load();
}
