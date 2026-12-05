// @ts-check
// FEAT-05 (V/I tags): data-quality labels for every value.
// Data-quality labels. Every normalised value carries one, so the UI never shows an estimate as a fact.

export const Q = Object.freeze({
  OFFICIAL: 'official',   // from a government source (BMA GIS), value present and plausible
  OSM: 'osm',             // community data (OpenStreetMap), value present
  ESTIMATED: 'estimated', // derived by a stated formula from other data
  INFERRED: 'inferred',   // a judgement or match (e.g. which road a plot edge faces); the user should confirm it
  MISSING: 'missing',     // source has no usable value (empty, 0, or a no-data code)
});

/** The four classes the UI shows. Official and OSM values are both "verified" (read from a named source). */
export const CLASS = Object.freeze({
  official: 'verified', osm: 'verified', estimated: 'estimated', inferred: 'inferred', missing: 'missing',
});

/** BMA no-data codes seen in real responses: 0 and 9998 / 9999. */
export const isBmaNoData = (v) => v == null || v === 0 || v === 9998 || v === 9999 || v === ' ' || v === '';

/** @returns {{ value: any, quality: string, basis: string }} */
export const fact = (value, quality, basis) => ({ value, quality, basis });
export const missing = (basis) => fact(null, Q.MISSING, basis);

/** Thai digits → Arabic digits ("ย.๑๐-๑๐" → "ย.10-10"). */
export const thaiDigits = (s) => (s ?? '').replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));
