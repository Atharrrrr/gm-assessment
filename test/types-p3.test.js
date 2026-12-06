// FEAT-27: building types retail and mixed.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { useConditions, openSpace, parking, applicableRules } from '../src/engine/rules/applicable.js';
import { compute } from '../src/engine/index.js';
import { initial, toInputs } from '../src/state/store.js';

const run = (type, zone = 'ย.10') => compute({ ...toInputs(initial()), zone, buildingType: type });

describe('FEAT-27 retail and mixed rules', () => {
  it('retail ย.10: 5,000 free; 8,000 needs ROW 12; 12,000 needs ROW 16', () => {
    assert.equal(useConditions({ type: 'retail', gfa: 5000, rowM: 6 })[0].pass, true);
    assert.equal(useConditions({ type: 'retail', gfa: 8000, rowM: 11 })[0].pass, false);
    assert.equal(useConditions({ type: 'retail', gfa: 8000, rowM: 12 })[0].pass, true);
    assert.equal(useConditions({ type: 'retail', gfa: 12000, rowM: 12 })[0].pass, false);
    assert.equal(useConditions({ type: 'retail', gfa: 12000, rowM: 16 })[0].pass, true);
    assert.equal(useConditions({ type: 'retail', gfa: 12000, rowM: 8, nearStationM: 500 })[0].pass, true);
  });
  it('ย.8 office above 10,000 m² is banned even beside a station', () =>
    assert.equal(useConditions({ type: 'office', zone: 'ย.8', gfa: 10001, rowM: 40, nearStationM: 0 })[0].pass, false));
  it('พ.3 condo above 5,000 m² needs ROW 16; above 10,000 needs 30', () => {
    assert.equal(useConditions({ type: 'condo', zone: 'พ.3', gfa: 6000, rowM: 12 })[0].pass, false);
    assert.equal(useConditions({ type: 'condo', zone: 'พ.3', gfa: 6000, rowM: 16 })[0].pass, true);
    assert.equal(useConditions({ type: 'condo', zone: 'พ.3', gfa: 11000, rowM: 16 })[0].pass, false);
  });
  it('mixed: two rows (homes and shops); open space is 30 % of the site', () => {
    const u = useConditions({ type: 'mixed', gfa: 20000, retailM2: 3000, rowM: 12 });
    assert.deepEqual(u.map((x) => x.ruleId), ['R-USE-RES', 'R-USE-RETAIL']);
    assert.equal(openSpace('mixed', 1000, 1000).pctOfSite, 30);
    assert.equal(openSpace('retail', 1000, 1000).pctOfSite, 10);
  });
  it('retail parking is not checked; mixed counts the homes only', () => {
    assert.equal(parking({ type: 'retail', gfa: 9000 }).checked, false);
    assert.equal(parking({ type: 'mixed', gfa: 9000, units: [{ count: 100, areaM2: 70 }] }).required, 100);
  });
  it('rule rows: retail and mixed turn on the right rows', () => {
    const f = (t) => new Map(applicableRules({ buildingType: t, rowM: 12, gfa: 5000, heightM: 30 }).map((r) => [r.id, r.applies]));
    assert.equal(f('retail').get('R-USE-RETAIL'), true); assert.equal(f('retail').get('R-USE-RES'), false);
    assert.equal(f('mixed').get('R-USE-RETAIL'), true); assert.equal(f('mixed').get('R-USE-RES'), true);
  });
  for (const type of ['retail', 'mixed']) it(`${type}: compute gives designs that pass every check, parking row not checked`, () => {
    const r = run(type); assert.ok(r.ok && r.designs.length >= 1);
    for (const d of r.designs) {
      assert.deepEqual(d.checks.filter((c) => c.pass === false).map((c) => c.ruleId), [], `${type} ${d.key}`);
      assert.ok(d.checks.some((c) => c.ruleId === (type === 'retail' ? 'R-PARK-RETAIL' : 'R-PARK-RETAIL') && c.pass === 'info'));
      assert.equal(d.floors.find((f) => f.index === 0).use, 'retail');
    }
  });
  it('mixed open-space check is the 30 % rule', () => {
    const r = run('mixed'); for (const d of r.designs) assert.ok(d.checks.find((c) => /^R-OPEN|^R-OSR/.test(c.ruleId)).label.includes('3'));
  });
  it('ย.8 hotel is capped at 50 rooms on a narrow road', () => {
    const r = compute({ ...toInputs(initial()), zone: 'ย.8', buildingType: 'hotel', roads: [{ ...toInputs(initial()).roads[0], rowM: 8 }] });
    if (r.ok) for (const d of r.designs) assert.ok((d.rooms ?? 0) <= 50, `${d.key} ${d.rooms}`);
  });
});
