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
    zoom: 17,
    pitch: 55,
    // compact: false keeps the credits readable on load; the style adds the OpenMapTiles credit itself
    attributionControl: { compact: false, customAttribution: Object.values(ATTRIBUTION) },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }));
  return map;
}
