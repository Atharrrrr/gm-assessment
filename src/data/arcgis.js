// @ts-check
// FEAT-19 (zone check): ArcGIS REST query helper for the BMA GIS.
// Generic ArcGIS REST "query" client (GeoJSON output, WGS84, paging). Used by bma.js.
import { fetchJson } from './http.js';

/** ArcGIS returns HTTP 200 with { error: { code, message } } on failure. */
const arcgisCheck = (j) => (j?.error ? `ArcGIS ${j.error.code}: ${j.error.message}` : j?.type !== 'FeatureCollection' ? 'not a FeatureCollection' : null);

/**
 * @param {string} layerUrl e.g. https://…/MapServer/1
 * @param {{ point?: [number, number], bbox?: [number, number, number, number], where?: string,
 *           outFields?: string[], geometry?: boolean, maxFeatures?: number }} q
 * @param {Parameters<typeof fetchJson>[1] & { pageSize?: number }} opts
 */
export async function queryLayer(layerUrl, q, opts) {
  const pageSize = opts.pageSize ?? 1000; // server maxRecordCount = 1000 on the BMA layers (verified)
  const maxFeatures = q.maxFeatures ?? 5000;
  const p = new URLSearchParams({
    f: 'geojson', inSR: '4326', outSR: '4326', spatialRel: 'esriSpatialRelIntersects',
    outFields: (q.outFields ?? ['*']).join(','), returnGeometry: String(q.geometry ?? true),
    where: q.where ?? '1=1', resultRecordCount: String(pageSize),
  });
  if (q.point) { p.set('geometry', q.point.join(',')); p.set('geometryType', 'esriGeometryPoint'); }
  else if (q.bbox) { p.set('geometry', q.bbox.join(',')); p.set('geometryType', 'esriGeometryEnvelope'); }

  /** @type {any[]} */
  const features = [];
  let last;
  for (let offset = 0; offset < maxFeatures; offset += pageSize) {
    p.set('resultOffset', String(offset));
    last = await fetchJson(`${layerUrl}/query?${p}`, { ...opts, check: arcgisCheck });
    if (!last.ok) return features.length ? { ...last, ok: false, partial: features } : last;
    features.push(...last.data.features);
    if (!last.data.exceededTransferLimit) break;
  }
  const truncated = Boolean(last?.data?.exceededTransferLimit);
  return { ok: true, data: { type: 'FeatureCollection', features, truncated }, meta: last.meta };
}
