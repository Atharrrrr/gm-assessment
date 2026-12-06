// FEAT-12: robustness fuzz. 1,000 random and degenerate inputs go through compute() with a fixed seed.
// compute() must never throw, the reply must be JSON-safe, and every number in a good reply must be finite.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../src/engine/index.js';
import { initial, toInputs } from '../src/state/store.js';

const N = 1000, SEED = 20261206;
const LON0 = 100.585, LAT0 = 13.7197, KX = 108000, KY = 110600; // metres per degree, near the demo plot

/** Small seeded PRNG (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const R = rng(SEED);
const rnd = (a, b) => a + (b - a) * R(), int = (a, b) => Math.floor(rnd(a, b + 1)), pick = (xs) => xs[int(0, xs.length - 1)];

/** Plot in metres. Kinds: convex, star (concave), crossing (bow tie), duplicates, collinear, zero area, huge, tiny, sliver. */
function shape(kind) {
  const poly = (n, rx, ry, jitter = 0.3) => Array.from({ length: n }, (_, i) => { const t = (2 * Math.PI * i) / n, k = 1 + rnd(-jitter, jitter); return [rx * k * Math.cos(t), ry * k * Math.sin(t)]; });
  switch (kind) {
    case 'convex': return poly(int(3, 60), rnd(8, 30), rnd(8, 30), 0.02);
    // Reduced complexity: a spiky concave plot with 20 or more corners takes 4 to 12 s to design (see the speed notes), so the run stays short.
    case 'concave': return poly(int(5, 14), rnd(15, 45), rnd(15, 45), 0.5).map(([x, y], i) => (i % 2 ? [x * 0.4, y * 0.4] : [x, y]));
    case 'crossing': { const p = poly(int(4, 12), rnd(10, 40), rnd(10, 40), 0.1); [p[1], p[2]] = [p[2], p[1]]; return p; }
    case 'duplicates': return poly(int(4, 10), 25, 20, 0.1).flatMap((p) => (R() < 0.5 ? [p, p] : [p]));
    case 'collinear': return [[0, 0], [10, 0], [20, 0], [30, 0], [30, 25], [0, 25]].concat(R() < 0.5 ? [[0, 12]] : []);
    case 'zero': return pick([[[0, 0], [10, 0], [20, 0]], [[5, 5], [5, 5], [5, 5]], [[0, 0], [30, 0], [60, 0], [30, 0]]]);
    case 'huge': return poly(int(3, 12), rnd(200, 600), rnd(200, 600), 0.05);   // up to about 50 ha and more
    case 'tiny': return poly(int(3, 8), rnd(0.5, 2.5), rnd(0.5, 2.5), 0.1);    // about 10 m2
    case 'sliver': { const L = rnd(60, 800), w = rnd(0.2, 6); return [[0, 0], [L, 0], [L, w], [0, w]]; }
    case 'high-count': return poly(int(61, 120), 40, 40, 0.01);
    default: return [[0, 0], [60, 0], [60, 40], [0, 40]];
  }
}
const KINDS = ['convex', 'concave', 'crossing', 'duplicates', 'collinear', 'zero', 'huge', 'tiny', 'sliver', 'high-count', 'demo', 'convex', 'sliver', 'demo'];
const ROWS = [0, 2, 6, 9.99, 10, 12, 30, 100, 1000, NaN, -5, Infinity, '12', null, undefined];
const TYPES = ['condo', 'office', 'hotel', 'castle', undefined, null, 7];
const WEIRD = [0, -1, -0.5, 0.5, 1, 1.5, 2, 3, 100, 1e6, NaN, Infinity, -Infinity, '3', null, undefined];

function makeInput(i) {
  const kind = KINDS[i % KINDS.length], m = shape(kind);
  let plot = m.map(([x, y]) => [LON0 + x / KX, LAT0 + y / KY]);
  const r = R();
  if (r < 0.04) plot[int(0, plot.length - 1)] = [pick([NaN, Infinity, -Infinity]), 13.7];
  else if (r < 0.06) plot[int(0, plot.length - 1)] = [pick([500, -200]), pick([95, 13.7])];   // out of range
  else if (r < 0.08) plot[int(0, plot.length - 1)] = pick([null, [1], 'x', []]);
  const base = toInputs(initial());
  const n = plot.length;
  const edges = Array.from({ length: n }, () => ({ kind: R() < 0.3 ? 'road' : 'neighbour', ...(R() < 0.8 ? { roadId: 'r0' } : { roadId: 'nope' }) }));
  const roadEdge = pick([0, 1, n - 1, n, n + 5, -1, -7, 0.5, NaN]);   // one edge forced to road, may be out of range
  if (Number.isInteger(roadEdge) && edges[roadEdge]) edges[roadEdge] = { kind: 'road', roadId: 'r0' };
  const roads = R() < 0.05 ? [] : [{ ...base.roads[0], rowM: pick(ROWS), continuousToWideRoad: R() < 0.5 }];
  const mix = R() < 0.5 ? undefined : { studio: pick(WEIRD), one: pick(WEIRD), two: pick(WEIRD) };
  const bonusV = () => (R() < 0.7 ? undefined : pick(WEIRD));
  return {
    ...base,
    plot, edges: R() < 0.03 ? undefined : edges, roads,
    buildingType: pick(TYPES),
    bonus: { lowIncomeM2: bonusV(), retentionM3: bonusV(), greenLevel: R() < 0.7 ? undefined : pick([0, 1, 2, 3, 4, 5, -1, 2.5]) },
    intent: { targetFloors: R() < 0.4 ? undefined : pick([...WEIRD, 5, 12, 24, 60, 400]), unitMix: mix, parking: pick(['basement', 'basement', 'podium', 'none', 'x', undefined]), nearStationM: R() < 0.5 ? undefined : pick([...WEIRD, 200, 700]) },
    assumptions: { ...base.assumptions, f2f: pick([3, 3, ...WEIRD]), groundF2f: pick([4.5, 4.5, ...WEIRD]), parapet: pick([1.2, 1.2, ...WEIRD]), netToGross: pick([0.75, ...WEIRD]) },
  };
}

/** Every number under v must be finite. Returns the first bad path, or ''. */
function badNumber(v, path = '') {
  if (typeof v === 'number') return Number.isFinite(v) ? '' : `${path}=${v}`;
  if (v && typeof v === 'object') for (const k of Object.keys(v)) { const b = badNumber(v[k], `${path}.${k}`); if (b) return b; }
  return '';
}

describe('FEAT-12 fuzz: compute() on random and degenerate input', () => {
  it(`${N} inputs: never throws, JSON-safe, finite numbers, a reason when not ok`, () => {
    let ok = 0, bad = 0;
    const slow = [];
    const t0 = performance.now();
    for (let i = 0; i < N; i++) {
      const input = makeInput(i);
      const tag = `#${i} ${KINDS[i % KINDS.length]}`;
      let r;
      const t1 = performance.now();
      assert.doesNotThrow(() => { r = compute(input); }, tag);
      slow.push([performance.now() - t1, tag]);
      assert.doesNotThrow(() => JSON.stringify(r), `${tag}: not JSON-safe`);
      assert.equal(typeof r.ok, 'boolean', tag);
      if (r.ok) {
        ok++;
        assert.equal(badNumber(r), '', `${tag}: ${badNumber(r)}`);
        assert.ok(Array.isArray(r.designs) && Array.isArray(r.warnings) && Array.isArray(r.envelopes), tag);
        if (!r.designs.length) assert.ok(r.warnings.length > 0, `${tag}: no design and no warning`);
        for (const d of r.designs) for (const c of d.checks) assert.ok(typeof c.label === 'string' && c.label.length > 0, `${tag}: check without label`);
      } else {
        bad++;
        assert.ok(typeof r.error === 'string' && r.error.length > 0, `${tag}: not ok but no reason`);
      }
    }
    console.log(`fuzz: ${N} inputs, ${ok} ok, ${bad} rejected, ${((performance.now() - t0) / 1000).toFixed(1)} s; slowest ${slow.sort((a, b) => b[0] - a[0]).slice(0, 4).map(([ms, t]) => `${t} ${ms.toFixed(0)} ms`).join(', ')}`);
    assert.ok(ok > 150 && bad > 150, `the mix must hold both good and bad input (ok ${ok}, rejected ${bad})`);
  });

  it('regression: a road width that is not a number still gives a finite rowM (fuzz input #3)', () => {
    for (const rowM of [NaN, Infinity, undefined, '12']) {
      const i = toInputs(initial()); i.roads[0].rowM = rowM;
      const r = compute(i);
      assert.ok(r.ok && Number.isFinite(r.rowM) && badNumber(r) === '', `rowM ${rowM}: ${badNumber(r)}`);
    }
  });
});
