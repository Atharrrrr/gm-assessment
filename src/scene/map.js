// @ts-check
// FEAT-01 (map): MapLibre map on the OpenFreeMap style, with every required credit visible.
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { OFM_STYLE_URL, ATTRIBUTION } from '../config.js';

export const DEMO_CENTRE = /** @type {[number, number]} */ ([100.5851, 13.7197]); // Ekkamai demo plot

// MapLibre finds its worker next to its own file, which a bundle moves; point it at the shipped copy instead.
maplibregl.setWorkerUrl(workerUrl);

/** @param {HTMLElement} container */
export function createMap(container) {
  const map = new maplibregl.Map({
    container,
    style: OFM_STYLE_URL,
    center: DEMO_CENTRE,
    zoom: 15.5,
    pitch: 0, // flat for drawing; the 3D layer (FEAT-11) tilts it later
    // compact: false keeps the credits readable on load; the style adds the OpenMapTiles credit itself
    attributionControl: { compact: false, customAttribution: Object.values(ATTRIBUTION) },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }));
  return map;
}

/** Fly to a point at street level. `reduce` skips the animation. @param {maplibregl.Map} map @param {[number, number]} at @param {boolean} reduce */
export const flyTo = (map, at, reduce) => map.flyTo({ center: at, zoom: 18, duration: reduce ? 0 : 900 });

/** Fit the map to a plot (lng/lat corners). @param {maplibregl.Map} map @param {[number, number][]} plot @param {boolean} reduce */
export function fitPlot(map, plot, reduce) {
  if (plot.length < 3) return;
  const b = plot.reduce((a, p) => [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])], [180, 90, -180, -90]);
  if (map.getPitch() > 0) map.jumpTo({ pitch: 0 }); // the bounds fit is computed at the current pitch; a tilted camera left the plot off-centre
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: map.getContainer().clientWidth > 800 ? { top: 90, bottom: 90, right: 90, left: 330 } : 90, maxZoom: 19, // the zone list covers the left side of a wide map
    duration: reduce ? 0 : 700 });
}

/** Index of the plot side nearest to a screen point, if within `px` pixels (and not on a corner). Used to mark the road side.
 * @param {maplibregl.Map} map @param {[number, number][]} plot @param {{ x: number, y: number }} pt @param {number} [px] */
export function edgeAt(map, plot, pt, px = 14) {
  const q = plot.map((p) => map.project(p)), n = q.length;
  let best = -1, bd = px;
  for (let i = 0; i < n; i++) {
    const a = q[i], b = q[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    const u = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l2));
    const d = Math.hypot(pt.x - a.x - u * dx, pt.y - a.y - u * dy);
    if (d < bd) { bd = d; best = i; }
  }
  return q.some((a) => Math.hypot(pt.x - a.x, pt.y - a.y) < 9) ? -1 : best; // a click on a corner is for the draw tool
}
