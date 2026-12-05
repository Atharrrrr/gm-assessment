// @ts-check
// FEAT-04 (near-station input): mass-transit stations near a point, from the BMA GIS only.
// Overpass (OSM) is not a runtime source: public instances proved unreliable (planning file 08 §4).
// The 2556 plan measures "500 m around the station"; the exact basis is an open legal question (Q-8),
// so distances here are point-to-station-point and labelled as such.
import { bboxAround, haversine } from './geo.js';
import * as bma from './bma.js';

/**
 * @param {[number, number]} lngLat
 * @param {{ radiusM?: number, fetchImpl?: typeof fetch }} [opts]
 */
export async function nearestStations(lngLat, opts = {}) {
  const { radiusM = 1500, ...http } = opts;
  const b = await bma.stations(bboxAround(lngLat, radiusM), http);
  const stations = b.ok
    ? b.data.features
      .map((f) => ({ ...f.properties, lngLat: f.geometry.coordinates, distanceM: Math.round(haversine(lngLat, f.geometry.coordinates)) }))
      .filter((s) => s.distanceM <= radiusM)
      .sort((x, y) => x.distanceM - y.distanceM)
    : [];
  return {
    ok: b.ok,
    stations,
    nearest: stations[0] ?? null,
    within500m: stations.some((s) => s.distanceM <= 500),
    basis: 'straight-line distance to the station point (not platform edge)',
    sources: { bma: b.ok ? 'ok' : b.error.message },
  };
}
