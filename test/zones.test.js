// FEAT-17: zone presets ย.8, ย.9, ย.10.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compute, hashInputs } from '../src/engine/index.js';
import { ZONES, zoneParams } from '../src/engine/rules/bkk-2556-y10.js';
import { openSpace } from '../src/engine/rules/applicable.js';
import { initial, toInputs } from '../src/state/store.js';

const run = (zone) => compute({ ...toInputs(initial()), zone });

describe('FEAT-17 zones', () => {
  it('the table holds the verified plan values', () => {
    assert.deepEqual({ ...ZONES['ย.8'] }, { far: 6, osrPctGfa: 5 });
    assert.deepEqual({ ...ZONES['ย.9'] }, { far: 7, osrPctGfa: 4.5 });
    assert.deepEqual({ ...ZONES['ย.10'] }, { far: 8, osrPctGfa: 4 });
    assert.equal(zoneParams('ย.9').far, 7);
    assert.equal(zoneParams('constructor').code, 'ย.10');
  });

  it('ย.8 gives 6/8 of the ย.10 floor area limit on the same plot', () => {
    const a = run('ย.8'), b = run('ย.10');
    assert.ok(a.ok && b.ok);
    assert.deepEqual(a.zone, { code: 'ย.8', far: 6, osrPctGfa: 5, status: 'supported', useChecked: true });
    const lim = (r) => r.envelopes[1].gfaMax;
    assert.ok(Math.abs(lim(a) / lim(b) - 6 / 8) < 1e-9);
    assert.ok(a.designs[0].gfa < b.designs[0].gfa && a.designs[0].far <= 7.2 + 1e-6);
    assert.ok(a.designs.every((d) => d.far <= 6 * (1 + 0.2) + 1e-6));
  });

  it('the OSR check uses the zone percentage', () => {
    assert.equal(openSpace('office', 1000, 10000, 5).requiredM2, 500);
    assert.equal(openSpace('office', 1000, 10000).requiredM2, 400);
    const r = run('ย.8');
    const rule = (id) => r.rules.find((x) => x.id === id);
    assert.equal(rule('R-FAR').value, 6);
    assert.equal(rule('R-OSR').value, 5);
    assert.equal(run('ย.10').rules.find((x) => x.id === 'R-FAR').value, 8);
  });

  it('a missing zone gives ย.10 quietly; an unknown zone gives ย.10 and ZONE_DEFAULT', () => {
    const none = compute({ ...toInputs(initial()), zone: undefined }), bad = run('ย.99');
    assert.equal(none.zone.code, 'ย.10');
    assert.ok(!none.warnings.some((w) => w.code === 'ZONE_DEFAULT'));
    assert.equal(bad.zone.code, 'ย.10');
    assert.ok(bad.warnings.some((w) => w.code === 'ZONE_DEFAULT'));
    assert.equal(bad.envelopes[1].gfaMax, run("ย.10").envelopes[1].gfaMax);
  });

  it('the zone is part of the inputs hash', () => {
    assert.notEqual(run('ย.8').inputsHash, run('ย.10').inputsHash);
    assert.notEqual(hashInputs({ zone: 'ย.9' }), hashInputs({ zone: 'ย.10' }));
  });
});

// Lead: the design generators get the zone OSR too, so a design they make never fails the zone open space check.
describe('FEAT-17 zones: generators and checker agree', () => {
  for (const zone of ['ย.8', 'ย.9', 'ย.10']) it(`${zone}: every design passes every check`, () => {
    const r = run(zone);
    assert.ok(r.ok && r.designs.length >= 2);
    for (const d of r.designs) assert.deepEqual(d.checks.filter((c) => c.pass === false).map((c) => c.ruleId), [], `${zone} ${d.key}`);
  });
});
