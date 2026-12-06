// FEAT-25: zone and area search: query parsing, query building, result mapping from canned BMA replies, search flow with a fake fetch.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseZoneQuery, zoneWhere, areaWhere, toThaiDigits, mapZoneRows, mapAreaRows, bboxOf, search, DISTRICTS_EN } from '../src/data/search.js';
import { clearCache } from '../src/data/http.js';

describe('FEAT-25 search parsing', () => {
  test('zone code: Latin digits, Thai digits, spaces, no dot', () => {
    assert.deepEqual(parseZoneQuery('ย.10'), { zone: 'ย.10', sub: '' });
    assert.deepEqual(parseZoneQuery(' ย ๑๐ '), { zone: 'ย.10', sub: '' });
    assert.deepEqual(parseZoneQuery('ย.๑๐-๑๐'), { zone: 'ย.10', sub: 'ย.10-10' });
    assert.deepEqual(parseZoneQuery('ย10–5'), { zone: 'ย.10', sub: 'ย.10-5' });
    assert.deepEqual(parseZoneQuery('ย.'), { zone: 'ย.', sub: '' });
    assert.deepEqual(parseZoneQuery('ส.'), { zone: 'ส.', sub: '' });
    assert.deepEqual(parseZoneQuery('ขาว'), { zone: 'ขาว', sub: '' });
  });
  test('area names are not zone codes', () => {
    for (const q of ['วัฒนา', 'Watthana', 'ย.10x', 'ย.-5', 'x', '']) assert.equal(parseZoneQuery(q), null, q);
  });
  test('where clauses use Thai digits and stay safe', () => {
    assert.equal(toThaiDigits('ย.10-10'), 'ย.๑๐-๑๐');
    assert.equal(zoneWhere({ zone: 'ย.10', sub: '' }), "LUP_ZONE LIKE 'ย.๑๐%'");
    assert.equal(zoneWhere({ zone: 'ย.10', sub: 'ย.10-1' }), "LUP_SUBZON LIKE 'ย.๑๐-๑%'");
    assert.equal(zoneWhere({ zone: 'ย.', sub: '' }), "LUP_ZONE LIKE 'ย.%'");
    assert.equal(zoneWhere({ zone: 'ขาว', sub: '' }), "LUP_ZONE = 'ขาว'");
  });
  test('area where: Thai name, prefix words, English table, injection removed', () => {
    assert.deepEqual(areaWhere('เขตวัฒนา'), { district: "DISTRICT_N LIKE '%วัฒนา%'", sub: "SUBDISTR_N LIKE '%วัฒนา%'" });
    assert.equal(areaWhere("x' OR 1=1 --")?.district ?? null, null);
    assert.equal(areaWhere('Watthana district').district, "DISTRICT_I IN ('1039','1048')");
    assert.equal(areaWhere('Phra Khanong').district, "DISTRICT_I IN ('1009')");
    assert.equal(areaWhere('zzzz'), null);
    assert.equal(areaWhere("'';"), null);
  });
  test('district table covers 50 ids 1001..1050', () => {
    assert.deepEqual(Object.keys(DISTRICTS_EN).map(Number), Array.from({ length: 50 }, (_, i) => 1001 + i));
  });
});

describe('FEAT-25 result mapping', () => {
  test('zone rows: Arabic code, plain group, sorted, no duplicates', () => {
    const r = mapZoneRows({ features: [
      { attributes: { LUP_ZONE: 'ย.๑๐', LUP_DEST: 'ที่ดินประเภทที่อยู่อาศัยหนาแน่นมาก' } }, { attributes: { LUP_ZONE: 'ย.๒' } },
      { attributes: { LUP_ZONE: 'ย.๑๐' } }, { attributes: { LUP_ZONE: 'ย.๙', LUP_SUBZON: 'ย.๙-๑๙' } }] });
    assert.deepEqual(r.map((x) => x.code), ['ย.2', 'ย.9-19', 'ย.10']);
    assert.equal(r[2].use, 'res-high'); assert.equal(r[2].kind, 'zone'); assert.equal(r[1].use, 'res-high');
  });
  const poly = { type: 'Polygon', coordinates: [[[100.5, 13.7], [100.6, 13.7], [100.6, 13.8], [100.5, 13.7]]] };
  test('area rows: bbox, English name for districts, parent for sub-districts', () => {
    assert.deepEqual(bboxOf(poly), [100.5, 13.7, 100.6, 13.8]);
    assert.equal(bboxOf({ type: 'Polygon', coordinates: [] }), null);
    const d = mapAreaRows({ features: [{ geometry: poly, properties: { DISTRICT_N: 'วัฒนา', DISTRICT_I: '1039' } }, { geometry: null, properties: { DISTRICT_N: 'x' } }] }, 'district');
    assert.equal(d.length, 1); assert.equal(d[0].en, 'Watthana'); assert.deepEqual(d[0].bbox, [100.5, 13.7, 100.6, 13.8]);
    const s = mapAreaRows({ features: [{ geometry: poly, properties: { SUBDISTR_N: 'คลองตันเหนือ', DISTRICT_N: 'วัฒนา' } }] }, 'subdistrict');
    assert.equal(s[0].sub, 'วัฒนา'); assert.equal(s[0].level, 'subdistrict');
  });
});

describe('FEAT-25 search flow', () => {
  const reply = (body) => async () => new Response(JSON.stringify(body), { status: 200 });
  test('zone query hits the zone layer once; an error becomes ok:false', async () => {
    clearCache();
    const urls = [], orig = globalThis.fetch;
    globalThis.fetch = async (u) => { urls.push(String(u)); return new Response(JSON.stringify({ features: [{ attributes: { LUP_ZONE: 'ย.๑๐' } }] })); };
    try {
      const r = await search('ย.10');
      assert.equal(urls.length, 1); assert.match(decodeURIComponent(urls[0].replace(/\+/g, ' ')), /MapServer\/1\/query.*LUP_ZONE LIKE 'ย\.๑๐%'/);
      assert.deepEqual(r.results.map((x) => x.code), ['ย.10']);
      clearCache(); globalThis.fetch = async () => new Response('x', { status: 500 });
      assert.equal((await search('ย.9')).ok, false);
    } finally { globalThis.fetch = orig; }
  });
  test('area query asks both layers for Thai text and one for English', async () => {
    clearCache();
    const urls = [], orig = globalThis.fetch;
    globalThis.fetch = async (u) => { urls.push(decodeURIComponent(String(u).replace(/\+/g, ' '))); return new Response(JSON.stringify({ type: 'FeatureCollection', features: [] })); };
    try {
      assert.deepEqual(await search('วัฒนา'), { ok: true, results: [] }); assert.equal(urls.length, 2);
      urls.length = 0; clearCache(); await search('Sathon'); assert.equal(urls.length, 1); assert.match(urls[0], /MapServer\/18\/query.*DISTRICT_I IN \('1028'\)/);
      urls.length = 0; assert.deepEqual(await search('a'), { ok: true, results: [] }); assert.equal(urls.length, 0);
    } finally { globalThis.fetch = orig; }
  });
});
