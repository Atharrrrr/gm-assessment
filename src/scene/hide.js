// @ts-check
// FEAT-16a: hide the real map buildings that touch the plot, so the planned 3D envelope is not buried inside them.
// MapLibre's `within` only tests points and lines, never building polygons. `distance` does handle polygons and gives 0 when they
// overlap or touch, so "distance to the plot > 0" keeps exactly the buildings that stay clear of the plot.
/** @typedef {import('../engine/types').LngLat} LngLat */

/** The layer filter with the plot test added; the original is kept as is. Gives the original back when the plot has fewer than 3 corners.
 * @param {any} orig the layer's own filter (may be null or undefined) @param {LngLat[]} ring plot corners, open or closed */
export function hideFilter(orig, ring) {
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  if (pts.length < 3) return orig ?? null;
  const clear = ['>', ['distance', { type: 'Polygon', coordinates: [[...pts, pts[0]]] }], 0];
  return orig ? ['all', orig, clear] : clear;
}

/** @type {WeakMap<object, { orig: Map<string, any>, key: string }>} */
const state = new WeakMap();

/** Hide the buildings on `plot`, or restore the style's own filters when `plot` is null. Cheap: does nothing when nothing changed.
 * @param {import('maplibre-gl').Map} map @param {LngLat[]|null} plot */
export function setBuildingsHidden(map, plot) {
  const s = state.get(map) ?? { orig: new Map(), key: '' }; state.set(map, s);
  const key = plot && plot.length >= 3 ? JSON.stringify(plot) : '';
  if (key === s.key) return;
  const style = map.getStyle();
  if (!style) return;
  // the 3D building layers, found at run time (the style may change)
  for (const l of /** @type {any[]} */ (style.layers)) {
    if (l.type !== 'fill-extrusion' || l['source-layer'] !== 'building') continue;
    if (!s.orig.has(l.id)) s.orig.set(l.id, l.filter ?? null);
    map.setFilter(l.id, key ? hideFilter(s.orig.get(l.id), /** @type {LngLat[]} */ (plot)) : s.orig.get(l.id));
  }
  s.key = key;
}
