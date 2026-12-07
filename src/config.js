// @ts-check
// FEAT-01 / FEAT-19: the only external hosts the running app may contact, and the credits it must show.
// Keep public/_headers (CSP connect-src) in step: test/restrictions.test.js checks both.
import { BMA_ROOT, BMA_ATTRIBUTION } from './data/bma.js';

export const OFM_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'; // map display only (OpenFreeMap terms)

export const RUNTIME_HOSTS = Object.freeze([
  new URL(OFM_STYLE_URL).host, // style, tiles, glyphs, sprites: loaded by MapLibre for display
  new URL(BMA_ROOT).host,      // BMA GIS: live queries from the user's browser; never bundled (licence unknown)
  'gateway.umami.is',          // FEAT-39: visit counts (src/analytics.js), only while ANALYTICS.id is set
  'tiles.maps.eox.at',         // FEAT-26: satellite tiles (EOX Sentinel-2 cloudless, CC BY-NC-SA 4.0); same as SAT_HOST in scene/basemap.js
]);

// Shown in the map's attribution control. OpenFreeMap's own credit (OpenFreeMap, OpenMapTiles, OpenStreetMap)
// comes from the style's sources; the two below are always added so they show even if the style changes.
export const ATTRIBUTION = Object.freeze({
  osm: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
  ofm: '<a href="https://openfreemap.org">OpenFreeMap</a>',
  bma: BMA_ATTRIBUTION,
  // FEAT-26: the exact credit EOX requires for the 2025 layer (cloudless.eox.at/license-non-commercial, read 06 Dec 2026). A link only, never fetched.
  eox: 'EOxCloudless <a href="https://cloudless.eox.at">https://cloudless.eox.at</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025)',
});

// FEAT-39: visit counts (Umami Cloud). The website ID is public. An empty ID switches them off.
export const ANALYTICS = Object.freeze({ id: 'b7b353e7-97d6-480e-ac94-c1b478942c9a', url: 'https://gateway.umami.is/api/send', site: 'gm-assessment.pages.dev' });
