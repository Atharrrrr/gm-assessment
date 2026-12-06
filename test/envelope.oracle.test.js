// FEAT-07 oracle: independent property checks for buildEnvelopes and envelopeVolume (tester T-07).
// Distances, areas and the road plane are recomputed here with own formulas, not with geo/ helpers.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnvelopes, envelopeVolume } from '../src/engine/envelope.js';

const PARAPET = 1.2, F2F = 3, GROUND = 4.5;
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

const mulberry32 = (a) => () => {
  a |= 0; a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Own shoelace area, signed (positive for CCW). */
const signedArea = (r) => {
  let s = 0;
  for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; s += x1 * y2 - x2 * y1; }
  return s / 2;
};

/** Own point-to-segment distance. */
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Own road plane distance: the road edge moved outward by rowM. Positive on the plot side. */
function myDist(ring, e, rowM, p) {
  const [ax, ay] = ring[e], [bx, by] = ring[(e + 1) % ring.length];
  const L = Math.hypot(bx - ax, by - ay);
  const ox = (by - ay) / L, oy = -(bx - ax) / L; // outward normal: right side of a CCW edge
  return rowM - ((p[0] - ax) * ox + (p[1] - ay) * oy);
}

/** Vertices plus 8 interior samples per edge, for every ring (holes included). */
function boundarySamples(mp) {
  const out = [];
  for (const poly of mp) for (const r of poly) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    for (let k = 0; k <= 8; k++) out.push([a[0] + ((b[0] - a[0]) * k) / 8, a[1] + ((b[1] - a[1]) * k) / 8]);
  }
  return out;
}

/** Own area of a multipolygon: outer minus holes. */
const ownMultiArea = (mp) => mp.reduce((s, [outer, ...holes]) =>
  s + Math.abs(signedArea(outer)) - holes.reduce((h, r) => h + Math.abs(signedArea(r)), 0), 0);

/** Star-shaped CCW plot, 5 to 10 vertices, radius 20 to 70 m, one random road edge, ROW 6 to 40 m. */
function plot(seed) {
  const rnd = mulberry32(seed);
  const n = 5 + Math.floor(rnd() * 6);
  const step = (2 * Math.PI) / n;
  const ring = [];
  for (let i = 0; i < n; i++) {
    const th = i * step + (rnd() - 0.5) * 0.6 * step; // jitter under half a step keeps angles increasing
    const r = 20 + rnd() * 50;
    ring.push([r * Math.cos(th), r * Math.sin(th)]);
  }
  const road = Math.floor(rnd() * n);
  const row = 6 + rnd() * 34;
  return { ring, road, row, area: Math.abs(signedArea(ring)) };
}

const ctxOf = (p, o = {}) => ({ ring: p.ring, roadEdges: [p.road], rowM: p.row, continuous: true,
  siteArea: p.area, bonusPct: 0, f2f: F2F, groundF2f: GROUND, parapet: PARAPET, ...o });

const report = (name, fails) =>
  assert.equal(fails.length, 0, `${name}: ${fails.length} failure(s). First: ${JSON.stringify(fails.slice(0, 20))}`);

describe('FEAT-07 oracle envelope and capacity', () => {
  it('1. plane law: 2d >= z1 + parapet, and engine plane equals own distance (40 seeds, both regimes)', () => {
    const fails = [];
    let checked = 0;
    for (const seed of SEEDS) {
      const p = plot(seed);
      const { low, high } = buildEnvelopes(ctxOf(p));
      for (const env of [low, high]) {
        assert.ok(env.plane, `seed ${seed}: plane missing`);
        for (const s of env.slices) for (const poly of s.plate) for (const r of poly) for (const v of r) {
          checked++;
          const own = myDist(p.ring, p.road, p.row, v);
          const eng = env.plane.nx * v[0] + env.plane.ny * v[1] + env.plane.c;
          if (!(2 * own >= s.z1 + PARAPET - 1e-6)) fails.push({ seed, regime: env.regime, floor: s.index, twoD: 2 * own, need: s.z1 + PARAPET });
          if (!(Math.abs(own - eng) <= 1e-6)) fails.push({ seed, regime: env.regime, floor: s.index, own, engine: eng });
        }
      }
    }
    assert.ok(checked > 1000, `too few plate vertices checked: ${checked}`);
    report('plane law', fails);
  });

  it('2. setbacks: every plate vertex and edge sample >= strictest touched band setback (tolerance 0)', () => {
    const fails = [];
    let checked = 0;
    for (const seed of SEEDS) {
      const p = plot(seed);
      const { low, high } = buildEnvelopes(ctxOf(p));
      for (const env of [low, high]) for (const s of env.slices) {
        const touched = env.bands.filter((b) => b.z0 < s.z1 && b.z1 > s.z0);
        assert.ok(touched.length > 0, `seed ${seed}: slice ${s.index} touches no band`);
        const req = p.ring.map((_, i) => Math.max(...touched.map((b) => b.setbacks[i])));
        for (const q of boundarySamples(s.plate)) for (let i = 0; i < p.ring.length; i++) {
          checked++;
          const d = segDist(q, p.ring[i], p.ring[(i + 1) % p.ring.length]);
          if (!(d >= req[i])) fails.push({ seed, regime: env.regime, floor: s.index, edge: i, dist: d, need: req[i], road: i === p.road });
        }
      }
    }
    assert.ok(checked > 1000, `too few samples checked: ${checked}`);
    report('setbacks', fails);
  });

  it('3. accounting: gfaMax oracle, own areas, FAR line, low-rise limits, contiguous floors', () => {
    const fails = [];
    for (const seed of SEEDS) {
      const p = plot(seed);
      const { low, high } = buildEnvelopes(ctxOf(p));
      const A = p.area;
      const want = { low: Math.min(8 * A, 10000 - 0.01), high: Math.min(8 * A, 10 * A, p.row >= 18 ? Infinity : 30000) };
      for (const env of [low, high]) {
        const tag = { seed, regime: env.regime };
        if (Math.abs(env.gfaMax - want[env.regime]) > 1e-9) fails.push({ ...tag, gfaMax: env.gfaMax, want: want[env.regime] });
        env.slices.forEach((s, k) => {
          if (s.index !== k) fails.push({ ...tag, kind: 'index', k, index: s.index });
          if (k === 0 ? s.z0 !== 0 : s.z0 !== env.slices[k - 1].z1) fails.push({ ...tag, kind: 'contiguous', k, z0: s.z0 });
          const own = ownMultiArea(s.plate);
          if (Math.abs(own - s.area) > 1e-6 * Math.max(1, own)) fails.push({ ...tag, kind: 'area', k, own, engine: s.area });
          if (env.regime === 'low' && !(s.z1 < 23)) fails.push({ ...tag, kind: 'low z1', k, z1: s.z1 });
          if (env.regime === 'low' && !(own < 10000)) fails.push({ ...tag, kind: 'low plate', k, own });
        });
        if (env.farLineZ !== undefined && env.slices.length) {
          const sum = env.slices.reduce((t, s) => t + s.area, 0);
          const sumButLast = sum - env.slices[env.slices.length - 1].area;
          if (!(sum >= env.gfaMax)) fails.push({ ...tag, kind: 'sum below gfaMax', sum, gfaMax: env.gfaMax });
          if (!(sumButLast < env.gfaMax)) fails.push({ ...tag, kind: 'sum before last not below gfaMax', sumButLast, gfaMax: env.gfaMax });
        }
      }
    }
    report('accounting', fails);
  });

  it('4a. monotonic: setbacks off gives volume >= full (10 plots)', () => {
    const fails = [];
    for (const seed of SEEDS.slice(0, 10)) {
      const ctx = ctxOf(plot(seed));
      const full = buildEnvelopes(ctx), off = buildEnvelopes(ctx, { setbacks: false, plane: true });
      for (const k of ['low', 'high']) {
        const vf = envelopeVolume(full[k]), vo = envelopeVolume(off[k]);
        if (!(vo >= vf - 1e-6)) fails.push({ seed, regime: k, full: vf, noSetbacks: vo });
      }
    }
    report('setbacks off', fails);
  });

  it('4b. monotonic: plane off gives volume >= full, finite (10 plots)', () => {
    const fails = [];
    for (const seed of SEEDS.slice(0, 10)) {
      const ctx = ctxOf(plot(seed));
      const full = buildEnvelopes(ctx), off = buildEnvelopes(ctx, { setbacks: true, plane: false });
      for (const k of ['low', 'high']) {
        const vf = envelopeVolume(full[k]), vo = envelopeVolume(off[k]);
        if (!(vo >= vf - 1e-6)) fails.push({ seed, regime: k, full: vf, noPlane: vo });
        if (!Number.isFinite(vo)) fails.push({ seed, regime: k, kind: 'infinite volume without plane', noPlane: vo });
      }
    }
    report('plane off', fails);
  });

  it('4c. monotonic: ROW 8 to 30 unblocks high-rise when frontage >= 12 m (10 plots)', () => {
    const fails = [];
    let transitions = 0;
    for (const seed of SEEDS.slice(0, 10)) {
      const p = plot(seed);
      const a = p.ring[p.road], b = p.ring[(p.road + 1) % p.ring.length];
      const frontage = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const at8 = buildEnvelopes(ctxOf(p, { rowM: 8 })).high, at30 = buildEnvelopes(ctxOf(p, { rowM: 30 })).high;
      if (frontage >= 12) {
        transitions++;
        if (at8.allowed !== false) fails.push({ seed, kind: 'ROW 8 should block', frontage });
        if (at30.allowed !== true) fails.push({ seed, kind: 'ROW 30 should allow', frontage, reason: at30.reason });
      } else if (at30.allowed !== false) {
        fails.push({ seed, kind: 'frontage under 12 m should block', frontage });
      }
    }
    assert.ok(transitions >= 1, 'no plot with frontage >= 12 m');
    report('ROW unblock', fails);
  });

  it('4d. monotonic: bonusPct 20 gives gfaMax x 1.2 when not capped (10 plots)', () => {
    const fails = [];
    let checked = 0;
    for (const seed of SEEDS.slice(0, 10)) {
      const p = plot(seed);
      const g0 = buildEnvelopes(ctxOf(p, { rowM: 30 })), g20 = buildEnvelopes(ctxOf(p, { rowM: 30, bonusPct: 20 }));
      for (const k of ['low', 'high']) {
        const a = g0[k].gfaMax, b = g20[k].gfaMax;
        const capped = k === 'low' ? 1.2 * 8 * p.area > 10000 - 0.01 : 1.2 * 8 * p.area > 10 * p.area;
        if (capped) continue;
        checked++;
        if (Math.abs(b - 1.2 * a) > 1e-6) fails.push({ seed, regime: k, gfa0: a, gfa20: b });
      }
    }
    assert.ok(checked >= 10, `only ${checked} uncapped cases`);
    report('bonus 20', fails);
  });

  it('5. junk input: no throw, under 500 ms, user is informed (blocked or warned)', () => {
    const p = plot(1);
    const rect = { ring: [[0, 0], [40, 0], [40, 60], [0, 60]], roadEdges: [0], rowM: 30, continuous: true,
      siteArea: 2400, bonusPct: 0, f2f: F2F, groundF2f: GROUND, parapet: PARAPET };
    const big = { ring: [[0, 0], [220, 0], [220, 220], [0, 220]], roadEdges: [0], rowM: 30, continuous: true,
      siteArea: 48400, bonusPct: 0, f2f: F2F, groundF2f: GROUND, parapet: PARAPET };
    const cases = {
      'ring []': ctxOf(p, { ring: [] }),
      'ring 2 points': ctxOf(p, { ring: [[0, 0], [10, 0]] }),
      'rowM NaN': ctxOf(p, { rowM: NaN }),
      'rowM 0': ctxOf(p, { rowM: 0 }),
      'rowM -3': ctxOf(p, { rowM: -3 }),
      'f2f 0': ctxOf(p, { f2f: 0 }),
      'f2f -1': ctxOf(p, { f2f: -1 }),
      'groundF2f NaN': ctxOf(p, { groundF2f: NaN }),
      'roadEdges [99, -1]': ctxOf(p, { roadEdges: [99, -1] }),
      'huge 220 m square': big,
      'rect 40x60 sanity': rect,
    };
    const fails = [];
    for (const [name, ctx] of Object.entries(cases)) {
      let env;
      const t0 = performance.now();
      try { env = buildEnvelopes(ctx); } catch (e) { fails.push({ name, kind: 'threw', msg: String(e) }); continue; }
      const ms = performance.now() - t0;
      if (ms >= 500) fails.push({ name, kind: 'slow', ms });
      for (const k of ['low', 'high']) {
        const e = env[k];
        // Invalid input must be blocked or warned. Valid plots may be allowed silently.
        if (name.startsWith('rowM') || name.startsWith('ring') || name.startsWith('groundF2f') || name.startsWith('roadEdges')) {
          if (e.allowed !== false && e.warnings.length === 0) fails.push({ name, regime: k, kind: 'silent: invalid input allowed with no warning', slices: e.slices.length });
        }
        // Every floor must have positive height and sit at or above ground.
        if (name.startsWith('f2f')) {
          const bad = e.slices.filter((s) => !(s.z1 > s.z0 && s.z0 >= 0));
          if (bad.length) fails.push({ name, regime: k, kind: 'floor with zero or negative height counted in GFA', count: bad.length, z0z1: [bad[0].z0, bad[0].z1], gfaFilled: e.farLineZ });
        }
        if (Number.isNaN(envelopeVolume(e))) fails.push({ name, regime: k, kind: 'NaN volume' });
      }
      if (name === 'roadEdges [99, -1]' && !env.high.warnings.some((w) => w.code === 'NO_ROAD')) fails.push({ name, kind: 'no NO_ROAD warning' });
    }
    report('junk', fails);
  });

  it('6. perf: 60-vertex near-circle r 110 m, ROW 40, median of 10 runs under 40 ms', () => {
    const N = 60, R = 110;
    const ring = Array.from({ length: N }, (_, k) => [R * Math.cos((2 * Math.PI * k) / N), R * Math.sin((2 * Math.PI * k) / N)]);
    const ctx = { ring, roadEdges: [0], rowM: 40, continuous: true, siteArea: Math.abs(signedArea(ring)),
      bonusPct: 0, f2f: F2F, groundF2f: GROUND, parapet: PARAPET };
    const times = [];
    for (let i = 0; i < 10; i++) { const t = performance.now(); buildEnvelopes(ctx); times.push(performance.now() - t); }
    const sorted = [...times].sort((a, b) => a - b);
    const median = (sorted[4] + sorted[5]) / 2;
    console.log(`  perf runs (ms): ${times.map((t) => t.toFixed(1)).join(', ')}`);
    console.log(`  perf median ${median.toFixed(1)} ms, max ${sorted[9].toFixed(1)} ms (both regimes per call)`);
    // Loose by default (3×) so a busy machine does not fail the suite; PERF=1 asserts the real limit.
    assert.ok(median < 40 * (process.env.PERF ? 1 : 3), `median ${median.toFixed(1)} ms >= 40 ms`);
  });
});
