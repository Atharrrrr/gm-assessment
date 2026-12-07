// @ts-check
// FEAT-01 / FEAT-03: the plot, the road edge and the envelope footprint as MapLibre GeoJSON layers.
// The builders are pure (no map, no DOM) so tests can run them. Local metres convert to lng/lat with the engine projection.
import { t } from '../ui/i18n.js';
import { makeProjection } from '../engine/geo/project.js';

/** @typedef {import('../engine/types').LngLat} LngLat */
const EMPTY = /** @type {const} */ ({ type: 'FeatureCollection', features: [] });
const fc = (/** @type {any[]} */ features) => ({ type: /** @type {const} */ ('FeatureCollection'), features });

/** A closed GeoJSON ring from a local ring (metres). @param {[number, number][]} ring @param {LngLat} origin */
export function ringToLngLat(ring, origin) {
  const { toLngLat } = makeProjection(origin);
  const pts = ring.map((p) => toLngLat(p));
  return pts.length ? [...pts, pts[0]] : [];
}
/** The plot as a polygon. Needs 3 corners. @param {LngLat[]} plot */
export const plotFeatures = (plot) => (plot.length >= 3 ? fc([{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...plot, plot[0]]] } }]) : EMPTY);
/** The road side as a line. `edge` is the input (plot) index. @param {LngLat[]} plot @param {number} edge */
export const roadFeatures = (plot, edge) => (plot.length >= 3 && edge >= 0 && edge < plot.length
  ? fc([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [plot[edge], plot[(edge + 1) % plot.length]] } }]) : EMPTY);
/** The second road side as a line with the label "Road 2". Empty when there is no second road. @param {LngLat[]} plot @param {number} edge @param {number} first the first road side @param {string} [label] */
export const road2Features = (plot, edge, first, label = 'Road 2') => (edge !== first && plot.length >= 3 && edge >= 0 && edge < plot.length
  ? fc([{ type: 'Feature', properties: { label }, geometry: { type: 'LineString', coordinates: [plot[edge], plot[(edge + 1) % plot.length]] } }]) : EMPTY);
/** The ground plate of the envelope (empty when no building is allowed). `c.env.poly` is a local ring.
 * @param {{ env: { poly: [number, number][], blocked: string|null } }|null} c @param {LngLat|undefined} origin */
export const envFeatures = (c, origin) => (c && origin && !c.env.blocked && c.env.poly.length >= 3
  ? fc([{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ringToLngLat(c.env.poly, origin)] } }]) : EMPTY);

export const SRC = { plot: 'dina-plot', road: 'dina-road', road2: 'dina-road2', env: 'dina-env', pin: 'dina-pin' };
/** FEAT-37: a dot on the site. It shows only when the map is too far out to see the outline. @param {LngLat[]} plot */
export const pinFeatures = (plot) => (plot.length >= 3 ? fc([{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [0, 1].map((k) => plot.reduce((a, p) => a + p[k], 0) / plot.length) } }]) : EMPTY);

/** Theme colours come from the CSS tokens, so the map follows light and dark. */
function colours() {
  const st = getComputedStyle(document.documentElement), v = (/** @type {string} */ n) => st.getPropertyValue(n).trim();
  return { plot: v('--scene-plot'), road: v('--scene-road-facing'), env: v('--scene-envelope'), set: v('--scene-setback'), halo: v('--scene-halo') };
}
/** Add the sources and layers once the style is loaded. @param {import('maplibre-gl').Map} map */
export function installLayers(map) {
  const c = colours();
  for (const id of Object.values(SRC)) map.addSource(id, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'dina-env-fill', type: 'fill', source: SRC.env, paint: { 'fill-color': c.env, 'fill-opacity': 0.22 } });
  map.addLayer({ id: 'dina-env-line', type: 'line', source: SRC.env, paint: { 'line-color': c.set, 'line-width': 1.5, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'dina-plot-fill', type: 'fill', source: SRC.plot, paint: { 'fill-color': c.plot, 'fill-opacity': 0.18 } });
  map.addLayer({ id: 'dina-plot-line', type: 'line', source: SRC.plot, paint: { 'line-color': c.plot, 'line-width': 3 } });
  map.addLayer({ id: 'dina-road-halo', type: 'line', source: SRC.road, paint: { 'line-color': c.halo, 'line-width': 9 } });
  map.addLayer({ id: 'dina-road-line', type: 'line', source: SRC.road, paint: { 'line-color': c.road, 'line-width': 5 } });
  map.addLayer({ id: 'dina-pin-dot', type: 'circle', source: SRC.pin, maxzoom: 16, paint: { 'circle-radius': 9, 'circle-color': c.plot, 'circle-stroke-color': c.halo, 'circle-stroke-width': 4 } });
  // FEAT-16b: the second road side has the same style. Its label follows the line.
  map.addLayer({ id: 'dina-road2-halo', type: 'line', source: SRC.road2, paint: { 'line-color': c.halo, 'line-width': 9 } });
  map.addLayer({ id: 'dina-road2-line', type: 'line', source: SRC.road2, paint: { 'line-color': c.road, 'line-width': 5 } });
  map.addLayer({ id: 'dina-road2-label', type: 'symbol', source: SRC.road2, layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, -1.2] }, paint: { 'text-color': c.road, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } });
}
/** Re-read the theme colours after a light or dark switch. @param {import('maplibre-gl').Map} map */
export function retheme(map) {
  if (!map.getLayer('dina-plot-line')) return;
  const c = colours();
  for (const [id, prop, col] of /** @type {const} */ ([['dina-env-fill', 'fill-color', c.env], ['dina-env-line', 'line-color', c.set], ['dina-plot-fill', 'fill-color', c.plot],
    ['dina-plot-line', 'line-color', c.plot], ['dina-road-halo', 'line-color', c.halo], ['dina-road-line', 'line-color', c.road],
    ['dina-pin-dot', 'circle-color', c.plot], ['dina-pin-dot', 'circle-stroke-color', c.halo], ['dina-road2-halo', 'line-color', c.halo], ['dina-road2-line', 'line-color', c.road], ['dina-road2-label', 'text-color', c.road], ['dina-road2-label', 'text-halo-color', c.halo]])) map.setPaintProperty(id, prop, col);
}
/** Push the current state into the sources. `showPlot` is false while terra-draw shows the plot itself.
 * @param {import('maplibre-gl').Map} map @param {import('../state/store.js').State} st @param {ReturnType<typeof import('../state/viewmodel.js').toViewModel>} c @param {boolean} [showPlot] */
export function updateLayers(map, st, c, showPlot = true) {
  /** @type {(id: string) => any} */ const src = (id) => map.getSource(id);
  if (!src(SRC.plot)) return;
  const on = st.site; // FEAT-37: the plot shows on the map in every step once a site is picked
  src(SRC.plot).setData(on && showPlot ? plotFeatures(st.plot) : EMPTY);
  src(SRC.pin).setData(on ? pinFeatures(st.plot) : EMPTY);
  src(SRC.road).setData(on ? roadFeatures(st.plot, st.roadEdge) : EMPTY);
  src(SRC.road2).setData(on ? road2Features(st.plot, st.roadEdge2, st.roadEdge, t('c.road2')) : EMPTY);
  src(SRC.env).setData(on && st.step >= 3 ? envFeatures(c, st.result?.ok ? st.result.site.origin : undefined) : EMPTY);
}
