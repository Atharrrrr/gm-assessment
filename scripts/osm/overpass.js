// @ts-check
// OpenStreetMap data through public Overpass API instances (ODbL; attribution "© OpenStreetMap contributors").
// Public instances are volunteer-run and often overloaded: use for offline baking and as an optional live source,
// never as a hard runtime dependency. Usage policy (overpass-api.de): about ≤ 10,000 requests/day per user.
import { fetchJson } from '../../src/data/http.js';
import { checkBBox } from '../../src/data/geo.js';
import { Q, fact, missing } from '../../src/data/provenance.js';

export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',              // main instance (FOSSGIS)
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter', // VK instance; answered in tests
  'https://overpass.private.coffee/api/interpreter',
];
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';
const STOREY_M = 3.2;

/** Run one Overpass QL query, trying each endpoint in order. */
export async function overpass(/** @type {string} */ ql, opts = {}) {
  /** @type {any} */
  let last;
  const errors = [];
  for (const url of opts.endpoints ?? OVERPASS_ENDPOINTS) {
    last = await fetchJson(url, {
      source: 'osm-overpass', method: 'POST', body: `data=${encodeURIComponent(ql)}`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      cacheKey: `overpass ${ql}`, timeoutMs: 35000, retries: 0, ttlMs: 6 * 3600e3,
      check: (j) => (Array.isArray(j?.elements) ? (j.remark?.includes('error') ? `Overpass: ${j.remark}` : null) : 'no elements array'),
      ...opts,
    });
    if (last.ok) return last;
    errors.push(`${new URL(url).host}: ${last.error.message.slice(0, 80)}`);
  }
  return { ...last, error: { ...last.error, message: `all Overpass endpoints failed — ${errors.join(' | ')}` } };
}

const bb = ([w, s, e, n]) => `${s},${w},${n},${e}`; // Overpass order: south,west,north,east
const ring = (geom) => geom.map((p) => [p.lon, p.lat]);
const closed = (r) => r.length >= 4 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1];
const num = (s) => { const m = /^\s*(\d+(?:\.\d+)?)\s*(m|meters?)?\s*$/i.exec(s ?? ''); return m ? Number(m[1]) : null; };

/** OSM elements (out geom) → GeoJSON features. Multipolygon relations: closed outer/inner member ways only. */
export function toGeoJSON(elements, props) {
  const features = []; let skipped = 0;
  for (const el of elements) {
    let geometry = null;
    if (el.type === 'node') geometry = { type: 'Point', coordinates: [el.lon, el.lat] };
    else if (el.center) geometry = { type: 'Point', coordinates: [el.center.lon, el.center.lat] };
    else if (el.type === 'way' && el.geometry) {
      const r = ring(el.geometry);
      geometry = closed(r) && (el.tags?.building || el.tags?.area === 'yes') ? { type: 'Polygon', coordinates: [r] } : { type: 'LineString', coordinates: r };
    } else if (el.type === 'relation' && el.members) {
      const outers = [], inners = [];
      for (const m of el.members) {
        if (m.type !== 'way' || !m.geometry) continue;
        const r = ring(m.geometry);
        // shortcut: unclosed member ways are not stitched; such relations are skipped and counted
        if (!closed(r)) { outers.length = 0; break; }
        (m.role === 'inner' ? inners : outers).push(r);
      }
      if (outers.length) geometry = { type: 'MultiPolygon', coordinates: outers.map((o) => [o, ...inners]) };
    }
    if (!geometry) { skipped++; continue; }
    features.push({ type: 'Feature', id: `${el.type}/${el.id}`, geometry, properties: props(el.tags ?? {}) });
  }
  return { type: 'FeatureCollection', features, skipped };
}

const wrap = (res, props) => (res.ok ? { ...res, data: toGeoJSON(res.data.elements, props) } : res);
const inputError = (message) => ({ ok: false, error: { kind: 'input', message }, meta: { source: 'osm-overpass', url: '', fetchedAt: new Date().toISOString(), ms: 0, cached: false, stale: false, attempts: 0 } });

export async function osmBuildings(bbox, opts = {}) {
  const e = checkBBox(bbox, 1500); if (e) return inputError(e);
  const ql = `[out:json][timeout:30];(way["building"](${bb(bbox)});relation["building"]["type"="multipolygon"](${bb(bbox)}););out geom tags;`;
  return wrap(await overpass(ql, opts), (t) => {
    const h = num(t.height), lv = num(t['building:levels']);
    return {
      name: t.name ?? null,
      height: h ? fact(h, Q.OSM, 'height tag') : lv ? fact(Math.round(lv * STOREY_M * 10) / 10, Q.ESTIMATED, `building:levels × ${STOREY_M} m`) : missing('no height or levels tag'),
      levels: lv ? fact(lv, Q.OSM, 'building:levels') : missing('no levels tag'),
    };
  });
}

const ROADS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service';
export async function osmRoads(bbox, opts = {}) {
  const e = checkBBox(bbox, 1500); if (e) return inputError(e);
  const ql = `[out:json][timeout:30];way["highway"~"^(${ROADS})(_link)?$"](${bb(bbox)});out geom tags;`;
  return wrap(await overpass(ql, opts), (t) => ({
    name: t.name ?? null, nameEn: t['name:en'] ?? null, highway: t.highway,
    widthM: num(t.width) ? fact(num(t.width), Q.OSM, 'width tag (usually carriageway, not legal ROW)') : missing('no width tag'),
    lanes: num(t.lanes) ? fact(num(t.lanes), Q.OSM, 'lanes tag') : missing('no lanes tag'),
    oneway: t.oneway === 'yes',
  }));
}

export async function osmStations(bbox, opts = {}) {
  const e = checkBBox(bbox, 5000); if (e) return inputError(e);
  const ql = `[out:json][timeout:30];(node["railway"="station"](${bb(bbox)});way["railway"="station"](${bb(bbox)}););out center tags;`;
  return wrap(await overpass(ql, opts), (t) => ({
    name: t.name ?? null, nameEn: t['name:en'] ?? null, network: t.network ?? null,
    kind: t.station ?? (t.subway === 'yes' ? 'subway' : t.light_rail === 'yes' ? 'light_rail' : t.monorail === 'yes' ? 'monorail' : 'train'),
    quality: Q.OSM, source: 'osm',
  }));
}
