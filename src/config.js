// @ts-check
// FEAT-01 / FEAT-19: the only external hosts the running app may contact, and the credits it must show.
// Keep public/_headers (CSP connect-src) in step: test/restrictions.test.js checks both.
import { BMA_ROOT, BMA_ATTRIBUTION } from './data/bma.js';

export const OFM_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'; // map display only (OpenFreeMap terms)

export const RUNTIME_HOSTS = Object.freeze([
  new URL(OFM_STYLE_URL).host, // style, tiles, glyphs, sprites: loaded by MapLibre for display
  new URL(BMA_ROOT).host,      // BMA GIS: live queries from the user's browser; never bundled (licence unknown)
  'tiles.maps.eox.at',         // FEAT-26: satellite tiles (EOX Sentinel-2 cloudless, CC BY-NC-SA 4.0); same as SAT_HOST in scene/basemap.js
]);

// Shown in the map's attribution control. OpenFreeMap's own credit (OpenFreeMap, OpenMapTiles, OpenStreetMap)
// comes from the style's sources; the two below are always added so they show even if the style changes.
export const ATTRIBUTION = Object.freeze({
  osm: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
  ofm: '<a href="https://openfreemap.org">OpenFreeMap</a>',
  bma: BMA_ATTRIBUTION,
});
