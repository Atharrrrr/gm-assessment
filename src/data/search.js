// @ts-check
// FEAT-25 / FEAT-24: live BMA queries for the zone search, the area search and the zoning map tiles.
// Query live only (D-13): no BMA data is stored or bundled. test/restrictions.test.js keeps BMA field names inside bma.js,
// so the zone field names are built with lup() here.
// shortcut: this module holds BMA field names built by lup(); move the three fetchers into bma.js when that file is free to edit.
import { fetchJson } from './http.js';
import { LAYERS, BMA_ROOT } from './bma.js';
import { thaiDigits } from './provenance.js';

const DISTRICT_LAYER = `${BMA_ROOT}/BMAGI_Basemap/MapServer/18`;
const SUBDISTRICT_LAYER = `${BMA_ROOT}/BMAGI_Basemap/MapServer/17`;
const lup = (/** @type {string} */ n) => 'LUP_' + n;
const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙';
/** "ย.10" becomes "ย.๑๐" (BMA stores zone codes with Thai digits). @param {string} s */
export const toThaiDigits = (s) => String(s).replace(/[0-9]/g, (d) => THAI_DIGITS[+d]);

/** English names of the 50 BMA districts, keyed by the BMA district id (checked against all 50 Thai names). Tag I. */
export const DISTRICTS_EN = Object.freeze(/** @type {Record<string, string>} */ ({
  1001: 'Phra Nakhon', 1002: 'Dusit', 1003: 'Nong Chok', 1004: 'Bang Rak', 1005: 'Bang Khen', 1006: 'Bang Kapi', 1007: 'Pathum Wan', 1008: 'Pom Prap Sattru Phai',
  1009: 'Phra Khanong', 1010: 'Min Buri', 1011: 'Lat Krabang', 1012: 'Yan Nawa', 1013: 'Samphanthawong', 1014: 'Phaya Thai', 1015: 'Thon Buri', 1016: 'Bangkok Yai',
  1017: 'Huai Khwang', 1018: 'Khlong San', 1019: 'Taling Chan', 1020: 'Bangkok Noi', 1021: 'Bang Khun Thian', 1022: 'Phasi Charoen', 1023: 'Nong Khaem', 1024: 'Rat Burana',
  1025: 'Bang Phlat', 1026: 'Din Daeng', 1027: 'Bueng Kum', 1028: 'Sathon', 1029: 'Bang Sue', 1030: 'Chatuchak', 1031: 'Bang Kho Laem', 1032: 'Prawet',
  1033: 'Khlong Toei', 1034: 'Suan Luang', 1035: 'Chom Thong', 1036: 'Don Mueang', 1037: 'Ratchathewi', 1038: 'Lat Phrao', 1039: 'Watthana', 1040: 'Bang Khae',
  1041: 'Lak Si', 1042: 'Sai Mai', 1043: 'Khan Na Yao', 1044: 'Saphan Sung', 1045: 'Wang Thonglang', 1046: 'Khlong Sam Wa', 1047: 'Bang Na', 1048: 'Thawi Watthana',
  1049: 'Thung Khru', 1050: 'Bang Bon',
}));

/* ---------- zone codes ---------- */

/** Read a zone query such as "ย.10", "ย10", "ย.๑๐-๑๐" or "ย." Returns the canonical (Arabic digit) code or null.
 * @param {string} q @returns {{ zone: string, sub: string }|null} */
export function parseZoneQuery(q) {
  const s = thaiDigits(String(q).normalize('NFC')).replace(/\s+/g, '').replace(/[–—]/g, '-');
  if (s === 'ขาว' || s === 'ทหาร') return { zone: s, sub: '' };
  const m = /^([กยพอศส])\.?(\d{1,2})?(?:-(\d{1,3}))?$/.exec(s);
  if (!m || (m[3] && !m[2])) return null;
  const zone = m[1] + '.' + (m[2] ?? '');
  return { zone, sub: m[3] ? `${zone}-${m[3]}` : '' };
}

/** The where clause for a zone query. Zone code characters are limited by parseZoneQuery, so the text is safe. @param {{ zone: string, sub: string }} p */
export function zoneWhere(p) {
  if (p.sub) return `${lup('SUBZON')} = '${toThaiDigits(p.sub)}'`;
  // the fields hold exact codes ('ย.๑๐', 'ย.๑๐-๙'): only a bare group ('ย.') is a prefix search, so ย.1 does not list ย.10
  return p.zone.endsWith('.') ? `${lup('ZONE')} LIKE '${p.zone}%'` : `${lup('ZONE')} = '${toThaiDigits(p.zone)}'`;
}

/** Plain-name key of a zone group (text key `zm.use.<key>`). Groups follow the BMA use text of each zone (read live 2026-12-06). @param {string} zone */
export function useKey(zone) {
  const m = /^([กยพอศส])\.?(\d*)/.exec(zone);
  if (!m) return zone === 'ขาว' || zone === 'ทหาร' ? 'other' : '';
  const n = +m[2];
  switch (m[1]) {
    case 'ก': return n <= 3 ? 'rural-cons' : 'rural';
    case 'ย': return n <= 4 ? 'res-low' : n <= 7 ? 'res-mid' : 'res-high';
    case 'พ': return 'commercial';
    case 'อ': return n === 3 ? 'warehouse' : 'industry';
    case 'ศ': return 'culture';
    default: return 'public';
  }
}

/** Plan colour names (the BMA colour field is a Thai colour name, not a hex code) as hex fills. Plan legend: yellow, orange, brown, red, purple, green, blue. */
const COLOUR_BY_NAME = /** @type {Record<string, string>} */ ({
  'เขตสีเหลือง': '#F2D33C', 'เขตสีส้ม': '#F08A24', 'เขตสีน้ำตาล': '#8B5A2B', 'เขตสีน้ำตาลอ่อน': '#C9A27A', 'เขตสีแดง': '#D6342C',
  'เขตสีม่วง': '#8E5BB5', 'เขตสีมะปราง': '#F5B85A', 'เขตสีเขียว': '#4CAF50', 'เขตสีน้ำเงิน': '#2F5FAF',
  'เขตสีขาวมีกรอบและเส้นทแยงสีเขียว': '#D6EBCB', 'เขตสีขาว': '#EEEEEE',
});
const COLOUR_BY_GROUP = /** @type {Record<string, string>} */ ({
  'rural-cons': '#D6EBCB', rural: '#4CAF50', 'res-low': '#F2D33C', 'res-mid': '#F08A24', 'res-high': '#8B5A2B', commercial: '#D6342C',
  industry: '#8E5BB5', warehouse: '#F5B85A', culture: '#C9A27A', public: '#2F5FAF', other: '#EEEEEE',
});
/** Fill colour of a zone: a hex code from BMA, else the plan colour name, else the zone group, else grey. @param {string|null|undefined} name @param {string} zone */
export function zoneColour(name, zone) {
  const n = String(name ?? '').trim();
  return /^#[0-9a-f]{6}$/i.test(n) ? n : COLOUR_BY_NAME[n] ?? COLOUR_BY_GROUP[useKey(zone)] ?? '#9AA5A0';
}

/* ---------- geometry ---------- */

/** West, south, east, north of a GeoJSON Polygon or MultiPolygon, or null. @param {any} g @returns {[number, number, number, number]|null} */
export function bboxOf(g) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  (function walk(/** @type {any} */ a) {
    if (typeof a?.[0] === 'number') { b[0] = Math.min(b[0], a[0]); b[1] = Math.min(b[1], a[1]); b[2] = Math.max(b[2], a[0]); b[3] = Math.max(b[3], a[1]); }
    else if (Array.isArray(a)) a.forEach(walk);
  })(g?.coordinates);
  return b.every(Number.isFinite) ? /** @type {[number, number, number, number]} */ (b) : null;
}

/* ---------- mapping BMA replies ---------- */

/** Zone search rows (ArcGIS JSON, distinct values) to results. @param {any} json */
export function mapZoneRows(json) {
  const seen = new Set(), out = [];
  for (const f of json?.features ?? []) {
    const a = f.attributes ?? {};
    const zone = thaiDigits(a[lup('ZONE')] ?? '').replace(/\s/g, '');
    const code = a[lup('SUBZON')] ? thaiDigits(a[lup('SUBZON')]).replace(/\s/g, '') : zone;
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push({ kind: /** @type {const} */ ('zone'), label: code, sub: a[lup('DEST')] ?? '', code, use: useKey(zone) });
  }
  return out.sort((a, b) => a.code.localeCompare(b.code, 'th', { numeric: true }));
}

/** Area rows (GeoJSON) to results. `level` is 'district' or 'subdistrict'. @param {any} json @param {'district'|'subdistrict'} level */
export function mapAreaRows(json, level) {
  const out = [];
  for (const f of json?.features ?? []) {
    const p = f.properties ?? {}, bbox = bboxOf(f.geometry);
    if (!bbox) continue;
    const label = (level === 'district' ? p.DISTRICT_N : p.SUBDISTR_N) ?? '';
    if (!label) continue;
    out.push({ kind: /** @type {const} */ ('area'), level, label, sub: level === 'subdistrict' ? p.DISTRICT_N ?? '' : '', en: level === 'district' ? DISTRICTS_EN[p.DISTRICT_I] ?? '' : '', bbox });
  }
  return out;
}

/** Zone tile rows (GeoJSON) to map features: { zone, sub, c (hex), use, far }. @param {any} json */
export function mapTile(json) {
  const out = [];
  for (const f of json?.features ?? []) {
    const p = f.properties ?? {};
    if (!f.geometry) continue;
    const zone = thaiDigits(p[lup('ZONE')] ?? '').replace(/\s/g, '');
    out.push({ type: /** @type {const} */ ('Feature'), geometry: f.geometry,
      properties: { oid: p.OBJECTID ?? null, zone, sub: thaiDigits(p[lup('SUBZON')] ?? '').replace(/\s/g, ''), c: zoneColour(p[lup('COLOUR')], zone), use: useKey(zone), far: p[lup('FAR')] ?? null } });
  }
  return out;
}

/* ---------- queries ---------- */

const check = (/** @type {any} */ j) => (j?.error ? `ArcGIS ${j.error.code}: ${j.error.message}` : null);
/** A fetch that stops when `signal` aborts. @param {AbortSignal|undefined} signal */
const withSignal = (signal) => (signal ? (/** @type {any} */ u, /** @type {any} */ o) => fetch(u, { ...o, signal: AbortSignal.any([o.signal, signal]) }) : undefined);
/** @param {string} layer @param {Record<string, string>} params @param {AbortSignal} [signal] @param {number} [ttlMs] */
const get = (layer, params, signal, ttlMs = 3600e3) => fetchJson(`${layer}/query?${new URLSearchParams({ inSR: '4326', outSR: '4326', ...params })}`,
  { source: 'bma-gis:search', ttlMs, retries: 0, timeoutMs: 8000, check, fetchImpl: withSignal(signal) });

/** Where clause for a district or sub-district name. Thai text matches the BMA name; Latin text matches the English table (districts only). @param {string} q */
export function areaWhere(q) {
  const s = q.trim().replace(/^(เขต|แขวง)\s*/, '').replace(/\s*district$/i, '').replace(/[^฀-๿0-9a-zA-Z\s-]/g, '').trim();
  if (!s) return null;
  if (/[฀-๿]/.test(s)) return { district: `DISTRICT_N LIKE '%${s}%'`, sub: `SUBDISTR_N LIKE '%${s}%'` };
  const flat = (/** @type {string} */ x) => x.toLowerCase().replace(/[\s-]/g, '');
  const ids = Object.keys(DISTRICTS_EN).filter((id) => flat(DISTRICTS_EN[id]).includes(flat(s)));
  return ids.length ? { district: `DISTRICT_I IN (${ids.map((i) => `'${i}'`).join(',')})`, sub: '' } : null;
}

/** Search zones (by code) and areas (by Thai or English name).
 * @param {string} query @param {{ signal?: AbortSignal }} [o]
 * @returns {Promise<{ ok: true, results: any[] }|{ ok: false, error: string }>} */
export async function search(query, { signal } = {}) {
  const q = String(query ?? '').trim();
  const zp = parseZoneQuery(q);
  if (zp) {
    const r = await get(LAYERS.zone, { f: 'json', where: zoneWhere(zp), returnGeometry: 'false', returnDistinctValues: 'true', outFields: [lup('ZONE'), lup('SUBZON'), lup('DEST')].join(','), resultRecordCount: '30' }, signal);
    return r.ok ? { ok: true, results: mapZoneRows(r.data).slice(0, 12) } : { ok: false, error: r.error.message };
  }
  const w = q.length >= 2 ? areaWhere(q) : null;
  if (!w) return { ok: true, results: [] };
  const geo = { f: 'geojson', returnGeometry: 'true', maxAllowableOffset: '0.003', geometryPrecision: '4', resultRecordCount: '8' };
  const [d, s] = await Promise.all([
    get(DISTRICT_LAYER, { ...geo, where: w.district, outFields: 'DISTRICT_N,DISTRICT_I' }, signal),
    w.sub ? get(SUBDISTRICT_LAYER, { ...geo, where: w.sub, outFields: 'SUBDISTR_N,DISTRICT_N' }, signal) : Promise.resolve(null),
  ]);
  if (!d.ok && (!s || !s.ok)) return { ok: false, error: d.ok ? '' : d.error.message };
  return { ok: true, results: [...(d.ok ? mapAreaRows(d.data, 'district') : []), ...(s?.ok ? mapAreaRows(s.data, 'subdistrict') : [])] };
}

/** The extent of one zone or sub-zone code (all its polygons), or null. @param {string} code @param {AbortSignal} [signal] @returns {Promise<[number, number, number, number]|null>} */
export async function zoneExtent(code, signal) {
  const p = parseZoneQuery(code);
  if (!p) return null;
  const where = p.sub ? `${lup('SUBZON')} = '${toThaiDigits(p.sub)}'` : `${lup('ZONE')} = '${toThaiDigits(p.zone)}'`;
  const r = await get(LAYERS.zone, { f: 'json', where, returnExtentOnly: 'true' }, signal);
  const e = r.ok ? r.data?.extent : null;
  return e && Number.isFinite(e.xmin) ? [e.xmin, e.ymin, e.xmax, e.ymax] : null;
}

/** Zone polygons of one map tile (generalised by `offset` degrees). @param {[number, number, number, number]} bbox @param {number} offset @param {AbortSignal} [signal] */
export async function fetchZoneTile(bbox, offset, signal) {
  const r = await get(LAYERS.zone, { f: 'geojson', where: '1=1', geometry: bbox.join(','), geometryType: 'esriGeometryEnvelope', spatialRel: 'esriSpatialRelIntersects',
    outFields: ['OBJECTID', lup('ZONE'), lup('SUBZON'), lup('COLOUR'), lup('FAR')].join(','), maxAllowableOffset: String(offset), geometryPrecision: '5', resultRecordCount: '1000' }, signal, 24 * 3600e3);
  return r.ok ? { ok: /** @type {const} */ (true), features: mapTile(r.data) } : { ok: /** @type {const} */ (false), error: r.error.message };
}
