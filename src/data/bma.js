// @ts-check
// FEAT-19 (zone check), FEAT-01 (context storeys): BMA GIS client, live browser queries only.
// Bangkok Metropolitan Administration (BMA) City Planning Dept GIS — official, no key, CORS open (verified 2026-12-06).
// Licence / terms of use: NOT stated by the service (copyrightText empty). Query live; do not bulk-redistribute.
import { queryLayer } from './arcgis.js';
import { checkBBox } from './geo.js';
import { Q, fact, missing, isBmaNoData, thaiDigits } from './provenance.js';

export const BMA_ROOT = 'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform';
const PLAN = `${BMA_ROOT}/BMAGI_Planing/MapServer`;
const BASE = `${BMA_ROOT}/BMAGI_Basemap/MapServer`;
export const BMA_ATTRIBUTION = 'สำนักผังเมือง กรุงเทพมหานคร (BMA City Planning Dept) GIS';

export const LAYERS = Object.freeze({
  zone: `${PLAN}/1`,          // land-use zones of the 2556 plan
  plannedRoads: `${PLAN}/4`,  // planned road projects (lines) with legal ROW
  stations: `${BASE}/2`,      // mass-transit stations (points)
  buildings: `${BASE}/3`,     // building footprints with storeys
  roadEdges: `${BASE}/4`,     // carriageway / shoulder edge lines
  roadCentrelines: `${BASE}/6`,
  railLines: `${BASE}/10`,    // mass-transit lines
  roadAreas: `${BASE}/15`,    // carriageway polygons
});

const STOREY_M = 3.2; // assumption: average storey height for context massing (not a legal value)
const SRC = 'bma-gis';

/** Map each feature's properties; keep geometry. */
const mapProps = (res, fn) => (res.ok
  ? { ...res, data: { ...res.data, features: res.data.features.map((f) => ({ type: 'Feature', geometry: f.geometry, properties: fn(f.properties ?? {}) })) } }
  : res);

const inputError = (message) => Promise.resolve({ ok: false, error: { kind: 'input', message }, meta: { source: SRC, url: '', fetchedAt: new Date().toISOString(), ms: 0, cached: false, stale: false, attempts: 0 } });

const zoneProps = (p) => {
  const zone = thaiDigits(p.LUP_ZONE).replace(/\s/g, '');
  return {
    zone: zone ? fact(zone, Q.OFFICIAL, 'LUP_ZONE') : missing('LUP_ZONE empty'),
    subzone: p.LUP_SUBZON ? fact(thaiDigits(p.LUP_SUBZON), Q.OFFICIAL, 'LUP_SUBZON') : missing('LUP_SUBZON empty'),
    far: p.LUP_FAR > 0 ? fact(p.LUP_FAR, Q.OFFICIAL, 'LUP_FAR') : missing('LUP_FAR empty'),
    osrPct: p.LUP_OSR > 0 ? fact(p.LUP_OSR, Q.OFFICIAL, 'LUP_OSR (% of floor area)') : missing('LUP_OSR empty'),
    colour: p.LUP_COLOUR ?? null,
    purpose: p.LUP_DEST ?? null,
    note: 'GIS view of the plan annex; the Gazette map is the legal reference',
  };
};

/** Zone at a point (plot centroid). Returns the zone polygon too (to check the plot stays in one zone). */
export function zoneAt(/** @type {[number, number]} */ lngLat, opts = {}) {
  if (!lngLat?.every(Number.isFinite)) return inputError('lngLat must be two numbers');
  return queryLayer(LAYERS.zone, { point: lngLat, outFields: ['LUP_ZONE', 'LUP_SUBZON', 'LUP_FAR', 'LUP_OSR', 'LUP_COLOUR', 'LUP_DEST'] },
    { source: `${SRC}:zone`, ttlMs: 24 * 3600e3, ...opts }).then((r) => mapProps(r, zoneProps));
}

export function zonesInBBox(bbox, opts = {}) {
  const e = checkBBox(bbox); if (e) return inputError(e);
  return queryLayer(LAYERS.zone, { bbox, outFields: ['LUP_ZONE', 'LUP_SUBZON', 'LUP_FAR', 'LUP_OSR', 'LUP_COLOUR', 'LUP_DEST'] },
    { source: `${SRC}:zone`, ttlMs: 24 * 3600e3, ...opts }).then((r) => mapProps(r, zoneProps));
}

export function stations(bbox, opts = {}) {
  const e = checkBBox(bbox, 5000); if (e) return inputError(e);
  return queryLayer(LAYERS.stations, { bbox, outFields: ['MS_NAME', 'MS_ROUTE', 'MS_COLOUR', 'MS_OWNER', 'UPDATE_YEAR'] },
    { source: `${SRC}:stations`, ttlMs: 24 * 3600e3, ...opts }).then((r) => mapProps(r, (p) => ({
    name: p.MS_NAME?.trim() || null, line: p.MS_ROUTE?.trim() || null, colour: p.MS_COLOUR?.trim() || null,
    surveyYearBE: p.UPDATE_YEAR ?? null, quality: Q.OFFICIAL, source: 'bma',
  })));
}

export function railLines(bbox, opts = {}) {
  const e = checkBBox(bbox, 5000); if (e) return inputError(e);
  return queryLayer(LAYERS.railLines, { bbox }, { source: `${SRC}:rail`, ttlMs: 24 * 3600e3, ...opts })
    .then((r) => mapProps(r, (p) => ({ ...p, quality: Q.OFFICIAL })));
}

const FUNC = { P: 'principal', M: 'main', C: 'collector', L: 'local' };
export function roadCentrelines(bbox, opts = {}) {
  const e = checkBBox(bbox, 1500); if (e) return inputError(e);
  return queryLayer(LAYERS.roadCentrelines, { bbox, outFields: ['RC_LNAME', 'RC_LANE', 'RC_RWIDTH', 'RC_FUNC', 'RC_LOWNER', 'RC_LTYPE', 'UPDATE_YEAR'] },
    { source: `${SRC}:roads`, ttlMs: 24 * 3600e3, ...opts }).then((r) => mapProps(r, (p) => ({
    name: p.RC_LNAME?.trim() || null,
    lanes: isBmaNoData(p.RC_LANE) ? missing('RC_LANE empty') : fact(p.RC_LANE, Q.OFFICIAL, 'RC_LANE'),
    // RC_RWIDTH is the legal right-of-way field; it was 0 (empty) on every road tested.
    rowM: isBmaNoData(p.RC_RWIDTH) ? missing('RC_RWIDTH empty in BMA data') : fact(p.RC_RWIDTH, Q.OFFICIAL, 'RC_RWIDTH'),
    roadClass: FUNC[p.RC_FUNC] ?? null, owner: p.RC_LOWNER ?? null, surface: p.RC_LTYPE ?? null,
    surveyYearBE: p.UPDATE_YEAR ?? null,
  })));
}

export function roadAreas(bbox, opts = {}) {
  const e = checkBBox(bbox, 1000); if (e) return inputError(e);
  return queryLayer(LAYERS.roadAreas, { bbox, outFields: ['RDE_USE', 'UPDATE_YEAR'] }, { source: `${SRC}:roadAreas`, ttlMs: 24 * 3600e3, ...opts })
    .then((r) => mapProps(r, (p) => ({ kind: 'carriageway', surveyYearBE: p.UPDATE_YEAR ?? null, quality: Q.OFFICIAL })));
}

const EDGE = { 1: 'carriageway-edge', 2: 'shoulder-edge' };
export function roadEdges(bbox, opts = {}) {
  const e = checkBBox(bbox, 1000); if (e) return inputError(e);
  return queryLayer(LAYERS.roadEdges, { bbox, outFields: ['RDE_LEDGE', 'RDE_LTYPE', 'UPDATE_YEAR'] }, { source: `${SRC}:roadEdges`, ttlMs: 24 * 3600e3, ...opts })
    .then((r) => mapProps(r, (p) => ({ edge: EDGE[p.RDE_LEDGE] ?? null, surface: p.RDE_LTYPE ?? null, surveyYearBE: p.UPDATE_YEAR ?? null, quality: Q.OFFICIAL })));
}

export function plannedRoads(bbox, opts = {}) {
  const e = checkBBox(bbox, 5000); if (e) return inputError(e);
  return queryLayer(LAYERS.plannedRoads, { bbox, outFields: ['TPL_CODE', 'TPL_NAME', 'TPL_WIDTH'] }, { source: `${SRC}:plannedRoads`, ttlMs: 24 * 3600e3, ...opts })
    .then((r) => mapProps(r, (p) => ({
      code: thaiDigits(p.TPL_NAME?.trim() || '') || null, type: p.TPL_CODE?.trim() || null,
      rowM: p.TPL_WIDTH > 0 ? fact(p.TPL_WIDTH, Q.OFFICIAL, 'TPL_WIDTH (planned ROW)') : missing('TPL_WIDTH empty'),
    })));
}

export function buildings(bbox, opts = {}) {
  const e = checkBBox(bbox, 1500); if (e) return inputError(e);
  return queryLayer(LAYERS.buildings, { bbox, outFields: ['BLDG_ID', 'BL_NSTOREY', 'BL_HEIGHT', 'UPDATE_YEAR'] }, { source: `${SRC}:buildings`, ttlMs: 24 * 3600e3, ...opts })
    .then((r) => mapProps(r, (p) => {
      const n = p.BL_NSTOREY;
      const storeys = !isBmaNoData(n) && n > 0 && n < 150 ? fact(n, Q.OFFICIAL, 'BL_NSTOREY') : missing('BL_NSTOREY empty or no-data code');
      const height = !isBmaNoData(p.BL_HEIGHT) ? fact(p.BL_HEIGHT, Q.OFFICIAL, 'BL_HEIGHT')
        : storeys.value ? fact(Math.round(storeys.value * STOREY_M * 10) / 10, Q.ESTIMATED, `storeys × ${STOREY_M} m`)
          : missing('no height or storeys');
      return { id: p.BLDG_ID ?? null, storeys, height, surveyYearBE: p.UPDATE_YEAR ?? null };
    }));
}
