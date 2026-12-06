// FEAT-23: zones as data.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ZONE_DEFS, zoneDef, normZone, maxSize } from '../src/engine/rules/zones.js';
import { ZONES, zoneParams } from '../src/engine/rules/bkk-2556-y10.js';
import { compute } from '../src/engine/index.js';
import { initial, toInputs } from '../src/state/store.js';
import en from '../src/ui/lang/feat/f23.en.js';
import th from '../src/ui/lang/feat/f23.th.js';

const run = (zone, type = 'condo') => compute({ ...toInputs(initial()), zone, buildingType: type });

describe('FEAT-23 zone data', () => {
  it('has 26 zones with FAR and OSR from the Gazette', () => {
    assert.equal(ZONE_DEFS.length, 26);
    const pick = (c) => [zoneDef(c).far, zoneDef(c).osrPctGfa];
    assert.deepEqual(pick('ย.10'), [8, 4]); assert.deepEqual(pick('พ.5'), [10, 3]); assert.deepEqual(pick('พ.3'), [7, 4.5]); assert.deepEqual(pick('ย.6'), [4.5, 6.5]);
    assert.ok(ZONE_DEFS.filter((z) => z.status === 'supported').length >= 3);
    for (const z of ZONE_DEFS) assert.ok(z.source && z.article && z.nameEn && z.nameTh && /^#/.test(z.colour), z.code);
  });
  it('accepts full BMA codes and Thai digits', () => {
    assert.equal(normZone('ย.10-10'), 'ย.10'); assert.equal(normZone('ย. ๑๐'), 'ย.10'); assert.equal(normZone('พ.๓-๑'), 'พ.3'); assert.equal(normZone('ย.1'), 'ย.1');
    assert.equal(zoneDef('ย.10-10').code, 'ย.10'); assert.equal(zoneDef('x'), undefined); assert.equal(zoneDef(null), undefined);
    assert.equal(zoneParams('ย.9-3').far, 7);
  });
  it('ZONES stays backward compatible', () => { assert.deepEqual({ ...ZONES['ย.8'] }, { far: 6, osrPctGfa: 5 }); assert.equal(zoneParams('ย.99').known, false); });
  it('ย.8 hotel limit is 50 rooms (Gazette art 15), not 80', () => {
    assert.equal(maxSize(zoneDef('ย.8').useRules.hotel, { rowM: 10 }), 50);
    assert.equal(maxSize(zoneDef('ย.10').useRules.hotel, { rowM: 10 }), 80);
    assert.equal(maxSize(zoneDef('ย.10').useRules.hotel, { rowM: 12 }), Infinity);
  });
  it('banned tiers ignore the station', () => assert.equal(maxSize(zoneDef('ย.8').useRules.office, { rowM: 40, nearStationM: 100 }), 10000));
  it('preview zone: partial flag, use rules not checked, never a pass', () => {
    const r = run('ย.5', 'hotel');
    assert.ok(r.ok); assert.equal(r.zone.status, 'preview'); assert.equal(r.zone.useChecked, false);
    assert.ok(r.warnings.some((w) => w.code === 'ZONE_PREVIEW'));
    for (const d of r.designs) { const u = d.checks.find((c) => c.ruleId === 'R-USE-HOTEL'); assert.equal(u.pass, 'info'); assert.match(u.label, /^Not checked/); }
  });
  it('unsupported zone gives a clear reason', () => {
    const r = run('อ.1'); assert.equal(r.ok, false); assert.match(r.error, /อ\.1/);
    assert.equal(run('ส.').ok, false);
  });
  it('supported zones: every design passes every check, for each of พ.3, พ.4, พ.5', () => {
    for (const z of ['พ.3', 'พ.4', 'พ.5']) {
      const r = run(z); assert.ok(r.ok && r.designs.length, z); assert.equal(r.zone.useChecked, true);
      for (const d of r.designs) assert.deepEqual(d.checks.filter((c) => c.pass === false).map((c) => c.ruleId), [], `${z} ${d.key}`);
    }
  });
  it('พ.5 bonus FAR 12 is cut to 10 for a tall building (MR33 art 5)', () => {
    const r = run('พ.5'); assert.ok(r.rules.find((x) => x.id === 'R-FAR-HR').note.includes('cut to 10'));
  });
  it('text keys match in en and th', () => assert.deepEqual(Object.keys(en).sort(), Object.keys(th).sort()));
});
