// FEAT-16b: corner plots. Each road side uses its own width; the stricter height plane wins.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnvelopes } from '../src/engine/envelope.js';
import { compute } from '../src/engine/index.js';
import { art50Setback } from '../src/engine/rules/applicable.js';
import { initial, toInputs } from '../src/state/store.js';

// 40 x 60 m plot, CCW. Edge 0 (bottom, 40 m) and edge 1 (right, 60 m) face roads.
const ring = [[0, 0], [40, 0], [40, 60], [0, 60]];
const base = { ring, f2f: 3, groundF2f: 4.5, parapet: 1.2, bonusPct: 0 };
const one = (rowM, edge = 0, continuous = true) => buildEnvelopes({ ...base, roadEdges: [edge], rowM, continuous });
const two = (r0, r1, continuous = true) => buildEnvelopes({ ...base, roadEdges: [0, 1], rowM: Math.max(r0, r1), continuous,
  roads: [{ id: 'r0', rowM: r0, edges: [0], continuous }, { id: 'r1', rowM: r1, edges: [1], continuous }] });

describe('FEAT-16b corner plots (envelope)', () => {
  it('a single road gives the same result with or without the roads list', () => {
    const a = one(12), b = buildEnvelopes({ ...base, roadEdges: [0], rowM: 12, continuous: true, roads: [{ id: 'r0', rowM: 12, edges: [0], continuous: true }] });
    assert.deepEqual(a, b);
    assert.equal(a.low.planes?.length, 1);
  });

  it('each road edge gets the setback of its own road', () => {
    const { low } = two(8, 12);
    const s = low.bands[0].setbacks;
    assert.ok(Math.abs(s[0] - Math.max(art50Setback(8), 1)) < 1e-9);
    assert.ok(Math.abs(s[1] - Math.max(art50Setback(12), 1)) < 1e-9);
    assert.notEqual(s[0], s[1]);
    assert.equal(s[2], 2); // neighbour edges unchanged
  });

  it('the plane is the stricter of the two roads', () => {
    const { low } = two(8, 20);
    assert.equal(low.planes?.length, 2);
    for (const sl of low.slices) for (const [x, y] of sl.plate.flatMap((p) => p[0]))
      for (const pl of low.planes) assert.ok(pl.nx * x + pl.ny * y + pl.c >= (sl.z1 + 1.2) / 2 - 1e-6, 'floor is under both road planes');
    const off = buildEnvelopes({ ...base, roadEdges: [0, 1], rowM: 20, continuous: true, roads: [{ id: 'r0', rowM: 8, edges: [0] }, { id: 'r1', rowM: 20, edges: [1] }] }, { plane: false }).low;
    const gfa = (e) => e.slices.reduce((t, s) => t + (s.counted ?? s.area), 0);
    assert.ok(gfa(low) <= gfa(off) + 1e-6);
    assert.ok(low.solids.some((s) => s.top === 'plane' && s.plane === 1) || low.solids.some((s) => s.top === 'plane'));
  });

  it('the tall-building gate passes when either road qualifies', () => {
    assert.equal(two(8, 20).high.allowed, true);   // 20 m road side is 60 m long
    assert.equal(two(20, 8).high.allowed, true);
    assert.equal(two(8, 9).high.allowed, false);   // neither road is 10 m wide
    // Road 2 is wide but its side is too short.
    const short = buildEnvelopes({ ...base, ring: [[0, 0], [40, 0], [40, 8], [0, 8]], roadEdges: [0, 1], rowM: 20, continuous: true,
      roads: [{ id: 'r0', rowM: 8, edges: [0], continuous: true }, { id: 'r1', rowM: 20, edges: [1], continuous: true }] });
    assert.equal(short.high.allowed, false);
  });

  it('the large-building cap follows the widest road that qualifies', () => {
    const big = { ...base, ring: [[0, 0], [200, 0], [200, 200], [0, 200]], bonusPct: 0 };
    const mk = (r0, r1) => buildEnvelopes({ ...big, roadEdges: [0, 1], rowM: Math.max(r0, r1), continuous: true,
      roads: [{ id: 'r0', rowM: r0, edges: [0], continuous: true }, { id: 'r1', rowM: r1, edges: [1], continuous: true }] }).high;
    assert.equal(mk(12, 12).gfaMax, 30000);
    assert.ok(mk(12, 20).gfaMax > 30000);
  });
});

describe('FEAT-16b corner plots (compute)', () => {
  const inputs = (roadsIn, edgesIn) => {
    const i = toInputs(initial());
    return { ...i, roads: roadsIn, edges: i.edges.map((e, k) => edgesIn[k] ?? { kind: 'neighbour' }) };
  };
  const r0 = (rowM) => ({ id: 'r0', rowM, rowAssumed: false, continuousToWideRoad: true });
  const r1 = (rowM) => ({ id: 'r1', rowM, rowAssumed: false, continuousToWideRoad: true });

  it('one road: no CORNER_PLOT warning, one entry in site.roads', () => {
    const r = compute(inputs([r0(20)], [{ kind: 'road', roadId: 'r0' }]));
    assert.ok(r.ok);
    assert.equal(r.site.roads.length, 1);
    assert.equal(r.rowM, 20);
    assert.ok(!r.warnings.some((w) => w.code === 'CORNER_PLOT'));
  });

  it('two roads: CORNER_PLOT warning, rowM is the widest, site.roads lists both', () => {
    const r = compute(inputs([r0(12), r1(20)], [{ kind: 'road', roadId: 'r0' }, { kind: 'road', roadId: 'r1' }]));
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.rowM, 20);
    assert.deepEqual(r.site.roads.map((x) => [x.id, x.rowM]), [['r1', 20], ['r0', 12]]);
    assert.equal(r.site.roads.reduce((n, x) => n + x.edges.length, 0), r.site.roadEdges.length);
    assert.ok(r.site.roads.every((x) => x.frontageM > 0));
    const w = r.warnings.find((x) => x.code === 'CORNER_PLOT');
    assert.equal(w?.text, 'Corner plot: each road side uses its own width; the stricter road height limit applies.');
    assert.equal(r.envelopes[0].planes?.length, 2);
  });
});

// Lead: the design generators must obey every road plane, not only the first (found in the browser check: A failed R-PLANE).
import { initial as init0, toInputs as toIn0 } from '../src/state/store.js';
import { compute as compute0 } from '../src/engine/index.js';
describe('FEAT-16b corner plots: every design passes every check', () => {
  for (const [w, w2, r2] of [[30, 12, 1], [12, 30, 1], [12, 6, 3], [20, 10, 1]]) it(`roads ${w} m and ${w2} m (side ${r2 + 1})`, () => {
    const r = compute0(toIn0({ ...init0(), zone: 'ย.8', roadWidth: w, roadWidthEdited: true, roadEdge: 0, roadEdge2: r2, roadWidth2: w2, roadWidth2Edited: true }));
    assert.ok(r.ok && r.site.roads.length === 2 && r.designs.length >= 2);
    for (const d of r.designs) assert.deepEqual(d.checks.filter((c) => c.pass === false).map((c) => c.ruleId), [], d.key);
  });
});
