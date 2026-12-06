// FEAT-24 / FEAT-26: zoning map helpers, colours, map cells, basemap modes, key parity.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { zoneColour, useKey, mapTile } from '../src/data/search.js';
import { cellsFor, labelPoint } from '../src/scene/zonemap.js';
import { toMode, hiddenBy, PROVIDERS, firstProvider, esriCredit } from '../src/scene/basemap.js';
import en from '../src/ui/lang/feat/f24.en.js';
import th from '../src/ui/lang/feat/f24.th.js';

describe('FEAT-24 zoning map', () => {
  test('colour: plan colour names, hex pass-through, group fallback', () => {
    assert.equal(zoneColour('เขตสีน้ำตาล', 'ย.10'), '#8B5A2B');
    assert.equal(zoneColour('#aabbcc', 'ย.1'), '#aabbcc');
    assert.equal(zoneColour('', 'พ.3'), '#D6342C');
    assert.equal(zoneColour(null, 'ย.2'), '#F2D33C');
    assert.equal(zoneColour('unknown', 'zzz'), '#9AA5A0');
  });
  test('use groups follow the BMA use text', () => {
    assert.deepEqual(['ก.2', 'ก.4', 'ย.4', 'ย.5', 'ย.10', 'พ.1', 'อ.2', 'อ.3', 'ศ.1', 'ส.', 'ขาว'].map(useKey),
      ['rural-cons', 'rural', 'res-low', 'res-mid', 'res-high', 'commercial', 'industry', 'warehouse', 'culture', 'public', 'other']);
  });
  test('tile mapping: Thai digits, colour, drops empty geometry', () => {
    const f = mapTile({ features: [
      { geometry: { type: 'Polygon', coordinates: [] }, properties: { OBJECTID: 5, LUP_ZONE: 'ย.๑๐', LUP_SUBZON: 'ย.๑๐-๑๐', LUP_COLOUR: 'เขตสีน้ำตาล', LUP_FAR: 8 } },
      { geometry: null, properties: {} }] });
    assert.equal(f.length, 1);
    assert.deepEqual(f[0].properties, { oid: 5, zone: 'ย.10', sub: 'ย.10-10', c: '#8B5A2B', use: 'res-high', far: 8 });
  });
  test('cells: bigger cells at low zoom, at most 16, cover the view', () => {
    const v = [100.55, 13.70, 100.62, 13.75];
    const hi = cellsFor(v, 15.4), lo = cellsFor(v, 12.2);
    assert.ok(hi.cells.length > lo.cells.length && hi.cells.length <= 16 && lo.cells.length >= 1);
    assert.ok(lo.size > hi.size && lo.offset > hi.offset);
    assert.ok(hi.cells.every((c) => c.bbox[0] < c.bbox[2]));
    assert.equal(cellsFor(v, 5).zb, 12);
  });
  test('label point lies inside a square', () => {
    const p = labelPoint({ type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]] });
    assert.deepEqual(p.map((x) => Math.round(x)), [1, 1]);
    assert.equal(labelPoint({ type: 'Point' }), null);
  });
  test('f24 key parity en / th', () => {
    assert.deepEqual(Object.keys(en).sort(), Object.keys(th).sort());
    assert.ok(Object.values(th).every((v) => v.length));
  });
  test('every t() key used by the FEAT-24..26 files exists', () => {
    for (const f of ['src/scene/zonemap.js', 'src/scene/basemap.js', 'src/ui/views/discover.js']) {
      const src = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
      for (const m of src.matchAll(/\bt\('((?:zm|bm|sr)\.[\w.-]+)'/g)) assert.ok(m[1].endsWith('.') || m[1] in en, m[1]); // a key ending in a dot is a dynamic prefix, checked below
    }
    for (const u of ['rural-cons', 'rural', 'res-low', 'res-mid', 'res-high', 'commercial', 'industry', 'warehouse', 'culture', 'public', 'other']) assert.ok('zm.use.' + u in en, u);
    for (const m of ['streets', 'satellite', 'hybrid']) assert.ok('bm.' + m in en);
  });
});

describe('FEAT-26 basemap', () => {
  test('mode: unknown value falls back to streets', () => {
    assert.equal(toMode('hybrid'), 'hybrid'); assert.equal(toMode('x'), 'streets'); assert.equal(toMode(null), 'streets');
  });
  test('layers hidden per mode keep our layers and custom layers', () => {
    const ls = [{ id: 'bg', type: 'background' }, { id: 'water', type: 'fill' }, { id: 'road', type: 'line' }, { id: 'label', type: 'symbol' }, { id: 'dina-plot', type: 'fill' }, { id: 'x', type: 'custom' }];
    assert.deepEqual(hiddenBy('streets', ls), []);
    assert.deepEqual(hiddenBy('hybrid', ls), ['bg', 'water']);
    assert.deepEqual(hiddenBy('satellite', ls), ['bg', 'water', 'road', 'label']);
  });
  test('providers: EOX always on as the fallback; Esri only with a key, and its credit says Powered by Esri', () => {
    assert.ok(PROVIDERS.eox.enabled && /EOX IT Services GmbH/.test(PROVIDERS.eox.attribution) && /Copernicus/.test(PROVIDERS.eox.attribution));
    assert.deepEqual(Object.keys(PROVIDERS), ['esri', 'eox']);
    assert.equal(PROVIDERS.esri.enabled, false, 'no key in tests'); assert.equal(firstProvider(), 'eox');
    assert.match(esriCredit({ copyrightText: 'Source: Esri, Maxar <b>x</b>' }), /^Powered by .*Esri.* \| Source: Esri, Maxar bx\/b$/);
    assert.match(esriCredit({}), /\| Esri World Imagery$/);
  });
});
