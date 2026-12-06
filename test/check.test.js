// FEAT-09: independent checker and floor table.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnvelopes } from '../src/engine/envelope.js';
import { buildDesigns } from '../src/engine/designs/index.js';
import { checkDesign, checkAll } from '../src/engine/designs/check.js';
import { floorTable } from '../src/engine/designs/table.js';

const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const L = [[0, 0], [60, 0], [60, 25], [25, 25], [25, 70], [0, 70]];
const circle = () => Array.from({ length: 60 }, (_, i) => { const t = i === 0 ? 0 : (15 + (i - 1) * (345 / 59)) * Math.PI / 180; return [113.1 * Math.cos(t), 113.1 * Math.sin(t)]; });
const cases = [['40x60 condo', rect(40, 60), 12, 'condo'], ['80x100 office', rect(80, 100), 30, 'office'], ['L hotel', L, 12, 'hotel']];
const setup = (ring, rowM, type) => {
  const c = { ring, roadEdges: [0], rowM, continuous: true, bonusPct: 0, f2f: 3, groundF2f: 4.5, parapet: 1.2, type, intent: {} };
  const env = buildEnvelopes(c);
  return { c, env, designs: buildDesigns(env, c).designs };
};
const clone = (d) => structuredClone(d);
const failed = (cs) => cs.filter((x) => x.pass === false);

describe('FEAT-09 checker', () => {
  for (const [name, ring, row, type] of cases) {
    it(`${name}: every check passes by construction`, () => {
      const { c, env, designs } = setup(ring, row, type);
      assert.ok(designs.length >= 1);
      for (const d of designs) {
        const cs = checkDesign(d, env, c);
        assert.ok(cs.length >= 10);
        for (const x of cs) {
          // A real shortfall is allowed only when the generator itself reports it (five basement levels are not enough)
          if (x.ruleId.startsWith('R-PARK') && d.notes.some((n) => n.code === 'PARKING_SHORT')) { assert.equal(x.pass, false); continue; }
          assert.ok(x.pass === true || x.pass === 'info', `${name} ${d.key} ${x.ruleId} ${x.label} ${x.measured} vs ${x.limit}`);
          assert.ok(Number.isFinite(x.measured) && Number.isFinite(x.limit));
        }
        assert.ok(cs.some((x) => x.ruleId === 'R-FAR' && x.pass === true));
      }
    });
  }

  it('checkAll sets design.checks', () => {
    const { c, env, designs } = setup(rect(40, 60), 12, 'condo');
    assert.equal(checkAll(designs, env, c), designs);
    assert.ok(designs.every((d) => d.checks.length > 0));
  });

  const base = setup(rect(40, 60), 12, 'condo'), lo = setup(rect(40, 60), 8, 'condo'), hi = setup(rect(80, 100), 30, 'office');
  const A = base.designs[0], B = base.designs[1];
  const scaled = (d, k) => {
    // every above-ground floor: the binding floor can be any of them (low-rise B sits inside the upper-band setbacks)
    const x = clone(d);
    for (const f of x.floors.filter((q) => q.index >= 0)) {
      const pts = f.plate[0][0], cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      f.plate = f.plate.map((poly) => poly.map((r) => r.map(([px, py]) => [cx + (px - cx) * k, cy + (py - cy) * k])));
    }
    return x;
  };

  it('mutation: plate 5% too big fails a setback or plane row, with where', () => {
    for (const [s, d] of [[base, B], [lo, lo.designs[1]], [hi, hi.designs[1]]]) {
      const bad = failed(checkDesign(scaled(d, 1.05), s.env, s.c));
      const hit = bad.find((x) => /^R-(SB|PLANE|CLEAR)/.test(x.ruleId));
      assert.ok(hit && /floor \d+/.test(hit.where), `${d.key} ${d.regime}: ${JSON.stringify(bad.map((x) => x.ruleId))}`);
    }
  });
  it('low-rise B uses the upper-band setbacks, so it is not stopped after 2 floors', () => {
    const up = lo.designs[1].floors.filter((q) => q.index >= 0).length;
    assert.ok(up >= 6, `B low has ${up} floors`);
  });
  it('mutation: gfa + 1 fails accounting', () => {
    const d = clone(A); d.gfa += 1;
    const bad = failed(checkDesign(d, base.env, base.c));
    assert.ok(bad.some((x) => x.ruleId === 'R-FA-DEF'));
  });
  it('mutation: a floor above the plane fails R-PLANE', () => {
    const d = clone(A), f = clone(d.floors.find((q) => q.index > 0));
    f.index = 99; f.z0 = 150; f.z1 = 153; d.floors.push(f);
    const x = failed(checkDesign(d, base.env, base.c)).find((q) => q.ruleId === 'R-PLANE');
    assert.ok(x && x.where === 'floor 100');
  });
  it('mutation: no parking fails the parking row', () => {
    const d = clone(A); d.parkingProvided = 0;
    assert.ok(failed(checkDesign(d, base.env, base.c)).some((x) => x.ruleId === 'R-PARK-CONDO'));
  });
  it('mutation: low design with a 24 m roof deck fails the regime row', () => {
    const d = clone(lo.designs[1]); assert.equal(d.regime, 'low'); d.floors.filter((q) => q.index >= 0).at(-1).z1 = 24; // heights come from the floors
    assert.ok(failed(checkDesign(d, lo.env, lo.c)).some((x) => x.ruleId === 'R-HR-DEF'));
  });
  it('mutation: a high design needs a high envelope that is allowed', () => {
    const d = clone(hi.designs[0]); assert.equal(d.regime, 'high');
    const env = { ...hi.env, high: { ...hi.env.high, allowed: false } };
    assert.ok(failed(checkDesign(d, env, hi.c)).some((x) => x.ruleId === 'R-HR-DEF'));
  });
  it('mutation: a floor of 10,000 m2 fails R-XL-DEF', () => {
    const d = clone(lo.designs[1]); d.floors[1].plate = [[[[0, 0], [100, 0], [100, 100], [0, 100]]]];
    assert.ok(failed(checkDesign(d, lo.env, lo.c)).some((x) => x.ruleId === 'R-XL-DEF'));
  });

  it('mutation: a plate outside the plot fails R-SITE-DEF with where', () => {
    const d = clone(lo.designs[1]), f = d.floors.find((q) => q.index >= 1);
    f.plate = f.plate.map((p) => p.map((r) => r.map(([x, y]) => [x + 30, y])));
    const x = failed(checkDesign(d, lo.env, lo.c)).find((q) => q.ruleId === 'R-SITE-DEF');
    assert.ok(x && /^floor \d+$/.test(x.where));
  });
  it('mutation: a fake low heightRoofDeck does not hide a tall building', () => {
    const d = clone(lo.designs[1]); d.floors.filter((q) => q.index >= 0).at(-1).z1 = 30; d.heightRoofDeck = 5;
    assert.ok(failed(checkDesign(d, lo.env, lo.c)).some((x) => x.ruleId === 'R-HR-DEF'));
  });
  it('mutation: a fake mix does not change the parking rule', () => {
    const d = clone(base.designs[0]), ref = checkDesign(d, base.env, base.c).find((x) => x.ruleId === 'R-PARK-CONDO');
    d.mix = { studio: 999, one: 0, two: 0 }; d.units = 1;
    assert.equal(checkDesign(d, base.env, base.c).find((x) => x.ruleId === 'R-PARK-CONDO').limit, ref.limit);
    assert.ok(ref.limit > 0);
  });

  it('junk input does not throw and never gives NaN', () => {
    const empty = { ...clone(A), floors: [] };
    for (const [d, e, c] of [[null, base.env, base.c], [A, null, base.c], [A, base.env, null], [A, null, null], [empty, base.env, base.c], [{}, {}, {}], [A, base.env, { ring: 'x' }], [undefined, undefined, undefined]]) {
      const cs = checkDesign(d, e, c);
      assert.ok(Array.isArray(cs));
      for (const x of cs) assert.ok(Number.isFinite(x.measured) && Number.isFinite(x.limit) && typeof x.label === 'string');
    }
    assert.deepEqual(checkAll(null, null, null), []);
  });

  it('speed: checkAll, min of 5 runs', () => {
    const big = (() => { const c = { ring: circle(), roadEdges: [0], rowM: 20, continuous: true, bonusPct: 0, f2f: 3, groundF2f: 4.5, parapet: 1.2, type: 'condo', intent: {} }; const env = buildEnvelopes(c); return { c, env, designs: buildDesigns(env, c).designs }; })();
    for (const [name, s, limit] of [['40x60', base, 30], ['circle 4 ha', big, Infinity]]) {
      let best = Infinity;
      for (let i = 0; i < 5; i++) { const t = performance.now(); checkAll(s.designs, s.env, s.c); best = Math.min(best, performance.now() - t); }
      console.log(`checkAll ${name}: ${best.toFixed(1)} ms (${s.designs.length} designs)`);
      // Loose by default (3×) so a busy machine does not fail the suite; PERF=1 asserts the real limit.
      assert.ok(best < limit * (process.env.PERF ? 1 : 3), `${name} ${best} ms`);
    }
  });
});

describe('FEAT-09 floor table', () => {
  const A = setup(rect(40, 60), 12, 'condo').designs[0];
  for (const [name, ring, row, type] of cases) {
    it(`${name}: totals add up and basements stay out`, () => {
      const { designs } = setup(ring, row, type);
      for (const d of designs) {
        const t = floorTable(d), fa = t.rows.filter((r) => r.inFar);
        assert.ok(Math.abs(fa.reduce((s, r) => s + r.total, 0) - d.gfa) < 1e-6);
        assert.ok(Math.abs(t.gfa - d.gfa) < 1e-6);
        assert.ok(t.rows.filter((r) => !r.inFar).every((r) => r.from < 0));
        assert.equal(t.basementArea, d.floors.filter((f) => f.index < 0).reduce((s, f) => s + f.area, 0));
        assert.equal(t.rows.reduce((s, r) => s + r.count, 0), d.floors.length);
      }
    });
  }
  it('40x60 case has at least 2 rows with friendly labels', () => {
    const t = floorTable(A);
    assert.ok(t.rows.length >= 2);
    assert.equal(t.rows[0].label, 'Ground floor (lobby)');
    assert.ok(t.rows.some((r) => /^Floors? \d/.test(r.label)));
  });
  it('junk gives empty rows', () => {
    assert.deepEqual(floorTable(null), { rows: [], gfa: 0, basementArea: 0 });
    assert.deepEqual(floorTable({ floors: [] }).rows, []);
  });
});
