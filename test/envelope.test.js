// FEAT-07: envelope and floor-area capacity, hand-computed cases (planning file 04 sections 5-8).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnvelopes, envelopeVolume } from '../src/engine/envelope.js';
import { multiArea, minDistToSegment } from '../src/engine/geo/polygon.js';

const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const base = (o = {}) => ({ ring: rect(40, 60), roadEdges: [0], rowM: 30, continuous: true,
  bonusPct: 0, f2f: 3, groundF2f: 4.5, parapet: 1.2, ...o });
const rel = (a, b, r, m) => assert.ok(Math.abs(a - b) <= r * Math.abs(b), `${m ?? ''} got ${a}, want ${b}`);
const codes = (e) => e.warnings.map((w) => w.code);

describe('FEAT-07 envelope and capacity', () => {
  it('ROW 30: high allowed, 28 x 48 ground region, FAR line', () => {
    const { high } = buildEnvelopes(base());
    assert.equal(high.allowed, true);
    rel(high.slices[0].area, 1344, 0.002, 'ground plate');
    assert.equal(high.gfaMax, 19200);
    const cum = high.slices.reduce((s, x) => s + x.area, 0);
    assert.ok(cum >= 19200);
    const want = 4.5 + 3 * (Math.ceil(19200 / 1344) - 1);
    assert.ok(Math.abs(high.farLineZ - want) <= 3, `farLineZ ${high.farLineZ} vs ${want}`);
    assert.equal(high.hDisplay, Math.max(60, 1.25 * high.farLineZ));
    assert.ok(!codes(high).includes('ENVELOPE_LIMITS'));
  });

  it('ROW 8: high blocked but drawn, low allowed with art 50 setbacks', () => {
    const { low, high } = buildEnvelopes(base({ rowM: 8 }));
    assert.equal(high.allowed, false);
    assert.match(high.reason, /road/);
    assert.ok(high.solids.length > 0 && high.slices.length > 0);
    assert.equal(low.allowed, true);
    assert.deepEqual(low.bands[0].setbacks, [2, 2, 2, 2]);   // art 50: 6 - 8/2 = 2 m road, 2 m neighbour
    rel(low.slices[0].area, 36 * 56, 0.002, 'low ground plate');
    assert.ok(low.slices.every((s) => s.z1 < 23));
    assert.equal(low.hDisplay, 23);
  });

  it('frontage 11 m blocks high-rise', () => {
    const { high } = buildEnvelopes(base({ ring: rect(11, 60) }));
    assert.equal(high.allowed, false);
    assert.match(high.reason, /11 m/);
  });

  it('each toggle makes the volume larger (ROW 12)', () => {
    const full = envelopeVolume(buildEnvelopes(base({ rowM: 12 })).high);
    const noSb = envelopeVolume(buildEnvelopes(base({ rowM: 12 }), { setbacks: false, plane: true }).high);
    const noPl = envelopeVolume(buildEnvelopes(base({ rowM: 12 }), { setbacks: true, plane: false }).high);
    assert.ok(noSb > full && noPl > full, `${noSb} ${noPl} ${full}`);
  });

  it('volume: flat and sloped parts match a hand calculation', () => {
    const { high } = buildEnvelopes(base({ rowM: 12 }));
    const sloped = high.solids.filter((s) => s.top === 'plane');
    assert.ok(sloped.length > 0);
    const v = envelopeVolume({ ...high, solids: sloped });
    assert.ok(v > 0);
    // whole-envelope check: flat boxes + plane wedge, integrate numerically over y in 6..54
    let num = 0;
    const H = high.hDisplay;
    for (let i = 0; i < 4800; i++) { const y = 6 + (i + 0.5) * 0.01; num += 28 * 0.01 * Math.min(H, 2 * (12 + y)); }
    rel(envelopeVolume(high), num, 0.002, 'volume');
  });

  it('plane law and setback law hold for every slice', () => {
    const ctx = base({ rowM: 12 });
    const { high, low } = buildEnvelopes(ctx);
    const pl = high.plane;
    for (const s of high.slices) for (const poly of s.plate) for (const r of poly) for (const p of r)
      assert.ok(2 * (pl.nx * p[0] + pl.ny * p[1] + pl.c) >= s.z1 + 1.2 - 1e-6, `floor ${s.index}`);
    for (const e of [low, high]) for (const s of e.slices) {
      const band = e.bands.find((b) => b.z0 <= s.z0 + 1e-9 && s.z0 < b.z1);
      const top = e.bands.filter((b) => b.z0 < s.z1 && b.z1 > s.z0);
      for (const b of top) ctx.ring.forEach((a, i) => {
        const d = minDistToSegment(s.plate, a, ctx.ring[(i + 1) % 4]);
        assert.ok(d >= b.setbacks[i] - 1e-6, `edge ${i} band ${b.z0}: ${d} < ${b.setbacks[i]}`);
      });
      assert.ok(band);
    }
  });

  it('L-shaped plot keeps both arms', () => {
    const L = [[0, 0], [60, 0], [60, 20], [20, 20], [20, 60], [0, 60]];
    const { high } = buildEnvelopes(base({ ring: L }));
    const p = high.slices[0].plate;
    assert.ok(multiArea(p) > 300);
    const xs = p.flat(2).map((q) => q[0]), ys = p.flat(2).map((q) => q[1]);
    assert.ok(Math.max(...xs) > 50 && Math.max(...ys) > 50, 'both arms present');
  });

  it('no road edge: NO_ROAD, no plane, no throw', () => {
    const { low, high } = buildEnvelopes(base({ roadEdges: [] }));
    assert.equal(high.plane, null);
    assert.ok(codes(high).includes('NO_ROAD') && codes(low).includes('NO_ROAD'));
    assert.equal(high.allowed, false);
  });

  it('tiny plot: EMPTY_REGION, no throw', () => {
    const { high } = buildEnvelopes(base({ ring: rect(12, 12), rowM: 30 }));
    assert.ok(codes(high).includes('EMPTY_REGION'));
    assert.equal(high.slices.length, 0);
  });

  it('bad input: ROW, floor heights, ring, null ctx', () => {
    for (const r of [0, -3, NaN]) {
      const { low, high } = buildEnvelopes(base({ rowM: r }));
      assert.ok(!low.allowed && !high.allowed && codes(low).includes('BAD_ROW') && high.plane === null);
      assert.equal(high.reason, 'Enter the width of the road.');
    }
    for (const o of [{ f2f: 0 }, { f2f: -1 }, { groundF2f: NaN }, { parapet: -1 }]) {
      const { high } = buildEnvelopes(base(o));
      assert.ok(codes(high).includes('BAD_ASSUMPTION') && high.slices.every((s) => s.z1 > s.z0));
    }
    const cw = buildEnvelopes(base({ ring: rect(40, 60).reverse() }));
    assert.ok(codes(cw.high).includes('BAD_RING') && !cw.high.allowed);
    for (const [c, s] of [[null, null], [undefined, undefined], [{}, {}]]) assert.ok(!buildEnvelopes(c, s).high.allowed);
  });

  it('frontage is the longest road edge, not the sum', () => {
    const { high } = buildEnvelopes(base({ ring: rect(8, 8), roadEdges: [0, 1] }));
    assert.match(high.reason, /8 m/);
  });

  it('empty high ground region gives the no-room reason', () => {
    const { high } = buildEnvelopes(base({ ring: rect(12, 12) }));
    assert.equal(high.reason, 'The setbacks leave no room for a tall building on this plot.');
  });

  it('low plate over 10,000 m2 is kept and counted below the limit', () => {
    const { low } = buildEnvelopes(base({ ring: rect(200, 200), rowM: 8 }));
    assert.ok(low.slices.length > 0 && low.slices[0].area >= 10000 && low.slices[0].counted < 10000);
    assert.ok(codes(low).includes('LOW_PLATE_CAP') && low.allowed);
  });

  it('zero-length road edge is dropped; no road gives the mark-the-road reason', () => {
    const ring = [[0, 0], [10, 0], [10, 0], [10, 40], [0, 40]];
    const { high } = buildEnvelopes(base({ ring, roadEdges: [1], rowM: 10 }));
    assert.equal(high.plane, null);
    assert.ok(codes(high).includes('NO_ROAD'));
    assert.equal(high.reason, 'Mark the side of the plot that faces the road.');
  });

  it('speed: both regimes under 60 ms', () => {
    const times = [];
    for (let i = 0; i < 20; i++) { const t = performance.now(); buildEnvelopes(base({ rowM: 12 })); times.push(performance.now() - t); }
    times.sort((a, b) => a - b);
    console.log(`  envelope median ${times[10].toFixed(1)} ms, max ${times[19].toFixed(1)} ms`);
    assert.ok(times[10] < 60);
  });
});
