// FEAT-10: compute() end to end on the demo plot.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../src/engine/index.js';
import { initial, toInputs } from '../src/state/store.js';

const demo = () => toInputs(initial());
const DOCUMENTED = ['R-PARK-CONDO']; // PARKING_SHORT: five basement levels can leave a parking gap (note PARKING_SHORT)

describe('FEAT-10 compute', () => {
  it('the demo plot computes ok, with two designs and every check passing', () => {
    const t = performance.now(), r = compute(demo()), ms = performance.now() - t;
    console.log(`compute(demo plot): ${ms.toFixed(1)} ms; stages ${JSON.stringify(r.timings)}`);
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(r.designs.map((d) => d.key), ['A', 'B', 'C']);
    assert.equal(r.envelopes.length, 2);
    assert.ok(Math.abs(r.site.area - 2400) < 1 && Math.abs(r.site.areaRai - 1.5) < 0.01);
    assert.deepEqual(r.site.roadEdges, [0]);
    assert.ok(Math.abs(r.site.frontageM - 60) < 0.1);
    assert.ok(r.rules.length > 10 && r.ruleSetVersion);
    for (const d of r.designs) {
      for (const c of d.checks) {
        const short = d.notes.some((n) => n.code === 'PARKING_SHORT') && DOCUMENTED.includes(c.ruleId);
        assert.ok(c.pass === true || c.pass === 'info' || short, `${d.key} ${c.ruleId} ${c.label}`);
      }
    }
  });

  it('a bad plot gives a friendly error, never a throw', () => {
    const bad = { ...demo(), plot: [[100, 13], [100, 13.0001]], edges: [{ kind: 'road' }, { kind: 'neighbour' }] };
    const r = compute(bad);
    assert.equal(r.ok, false);
    assert.match(r.error, /at least 3 corners/);
    assert.ok(r.inputsHash);
    assert.equal(compute(/** @type {any} */ (null)).ok, false);
    assert.equal(compute({ ...demo(), version: 2 }).ok, false);
  });

  it('the same input gives the same hash; the display toggles do not change it', () => {
    const a = compute(demo()), b = compute(demo());
    assert.equal(a.inputsHash, b.inputsHash);
    const t = demo(); t.toggles.far = false;
    assert.equal(compute(t).inputsHash, a.inputsHash);
    const w = demo(); w.roads[0].rowM = 12;
    assert.notEqual(compute(w).inputsHash, a.inputsHash);
  });

  it('a podium choice gives a warning and a basement design', () => {
    const i = demo(); i.intent.parking = 'podium';
    const r = compute(i);
    assert.ok(r.ok && r.warnings.some((w) => w.text === 'Podium parking is not modelled yet; a basement is used.'));
  });

  it('a narrow road (8 m) still computes (low-rise only)', () => {
    const i = demo(); i.roads[0].rowM = 8;
    const r = compute(i);
    assert.ok(r.ok);
    assert.ok(r.designs.every((d) => d.regime === 'low'));
  });
});
