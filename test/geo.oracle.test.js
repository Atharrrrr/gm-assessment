// @ts-check
// FEAT-06: independent oracle tests. Expected values come from Monte Carlo sampling and
// small helpers written here (no polygon-clipping, no code under test).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { insetPerEdge } from '../src/engine/geo/capsule.js';
import { multiArea, perimeter } from '../src/engine/geo/polygon.js';
import { validatePlot } from '../src/engine/geo/validate.js';

/** Seeded PRNG (mulberry32). Same seed gives the same plots and samples. */
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Own helpers (independent of src/).
const shoelace = (/** @type {number[][]} */ r) => {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
};
const inRing = (/** @type {number[]} */ p, /** @type {number[][]} */ r) => {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const segD = (/** @type {number[]} */ p, /** @type {number[]} */ a, /** @type {number[]} */ b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
/** Outer ring minus holes, per polygon. */
const inMulti = (/** @type {number[]} */ p, /** @type {any[]} */ mp) =>
  mp.some(([outer, ...holes]) => inRing(p, outer) && !holes.some((/** @type {number[][]} */ h) => inRing(p, h)));
/** Index of the first edge that is closer than dist[i] - tol, or -1. */
const firstUnsafeEdge = (/** @type {number[]} */ p, /** @type {number[][]} */ ring, /** @type {number[]} */ dist, tol = 0) => {
  for (let i = 0; i < ring.length; i++) if (segD(p, ring[i], ring[(i + 1) % ring.length]) < dist[i] - tol) return i;
  return -1;
};
const bbox = (/** @type {number[][]} */ pts) => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const rot = (/** @type {number[][]} */ r, /** @type {number} */ deg, /** @type {number} */ dx, /** @type {number} */ dy) => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return r.map(([x, y]) => [x * c - y * s + dx, x * s + y * c + dy]);
};

/** Star-shaped CCW plot: 5-12 vertices at sorted angles, radius 25-80 m, so simple and often concave.
 * @param {() => number} rnd */
function starPlot(rnd) {
  const n = 5 + Math.floor(rnd() * 8);
  const ring = [];
  for (let k = 0; k < n; k++) {
    const ang = (2 * Math.PI * k) / n + (rnd() - 0.5) * 0.7 * ((2 * Math.PI) / n);
    const r = 25 + 55 * rnd();
    ring.push([r * Math.cos(ang), r * Math.sin(ang)]);
  }
  const dist = ring.map(() => 8 * rnd());
  return { ring, dist };
}
const PLOTS = Array.from({ length: 30 }, (_, k) => starPlot(mulberry32(1000 + k)));

describe('FEAT-06 oracle Monte Carlo area of insetPerEdge', () => {
  for (let k = 0; k < PLOTS.length; k++) {
    const seed = 1000 + k;
    it(`plot ${k} (seed ${seed}): area within 2 % of plot area + 3 m2 of Monte Carlo`, (t) => {
      const { ring, dist } = PLOTS[k];
      const rnd = mulberry32(5000 + k);
      const [x0, y0, x1, y1] = bbox(ring);
      const N = 20000;
      let hits = 0;
      for (let s = 0; s < N; s++) {
        const p = [x0 + (x1 - x0) * rnd(), y0 + (y1 - y0) * rnd()];
        if (inRing(p, ring) && firstUnsafeEdge(p, ring, dist) === -1) hits++;
      }
      const expected = ((x1 - x0) * (y1 - y0) * hits) / N;
      const got = multiArea(insetPerEdge(ring, dist));
      const plotArea = Math.abs(shoelace(ring));
      const tol = 0.02 * plotArea + 3;
      t.diagnostic(`seed ${seed}: got ${got.toFixed(2)} m2, oracle ${expected.toFixed(2)} m2, error ${Math.abs(got - expected).toFixed(2)} m2, tol ${tol.toFixed(2)} m2`);
      assert.ok(Math.abs(got - expected) <= tol, `seed ${seed} plot ${k}: got ${got}, oracle ${expected}, tol ${tol}`);
    });
  }
});

describe('FEAT-06 oracle safety of insetPerEdge (CRITICAL)', () => {
  for (let k = 0; k < PLOTS.length; k++) {
    const seed = 1000 + k;
    it(`plot ${k} (seed ${seed}): 2000 sampled result points are at least dist[i] - 0.005 m from edge i`, (t) => {
      const { ring, dist } = PLOTS[k];
      const mp = insetPerEdge(ring, dist);
      const rnd = mulberry32(9000 + k);
      const [x0, y0, x1, y1] = bbox(mp.flatMap((poly) => poly.flat()).length ? mp.flatMap((poly) => poly.flat()) : ring);
      let n = 0, tries = 0;
      const violations = [];
      while (n < 2000 && tries < 400000 && mp.length) {
        tries++;
        const p = [x0 + (x1 - x0) * rnd(), y0 + (y1 - y0) * rnd()];
        if (!inMulti(p, mp)) continue;
        n++;
        const i = firstUnsafeEdge(p, ring, dist, 0.005);
        if (i !== -1) violations.push({ i, p, d: segD(p, ring[i], ring[(i + 1) % ring.length]), want: dist[i] });
      }
      t.diagnostic(`seed ${seed}: ${n} result points tested, ${violations.length} violations`);
      if (violations.length) {
        const v = violations[0];
        assert.fail(`SAFETY seed ${seed} plot ${k}: ${violations.length} violations, first edge ${v.i} at (${v.p[0].toFixed(3)}, ${v.p[1].toFixed(3)}) dist ${v.d.toFixed(4)} < ${v.want}`);
      }
    });
  }
});

describe('FEAT-06 oracle invariance of insetPerEdge', () => {
  for (let k = 0; k < PLOTS.length; k++) {
    const seed = 1000 + k;
    it(`plot ${k} (seed ${seed}): rotate 37 deg, translate, reverse order all give the same area (1 mm snap bound)`, () => {
      const { ring, dist } = PLOTS[k];
      const base = multiArea(insetPerEdge(ring, dist));
      const moved = multiArea(insetPerEdge(rot(ring, 37, 1234, -567), dist));
      // Reversed ring: new edge j runs along old edge (n - 2 - j) mod n.
      const n = ring.length;
      const revDist = dist.map((_, j) => dist[(n - 2 - j + n) % n]);
      const reversed = multiArea(insetPerEdge(ring.slice().reverse(), revDist));
      // The 1 mm snap grid follows the map axes, so the area can move by perimeter x 2 mm.
      const tol = perimeter(insetPerEdge(ring, dist).flat()[0] ?? []) * 0.002 + 1e-9;
      assert.ok(Math.abs(moved - base) <= tol, `seed ${seed} rotate+translate: got ${moved}, base ${base}`);
      assert.ok(Math.abs(reversed - base) <= tol, `seed ${seed} reverse: got ${reversed}, base ${base}`);
    });
  }
});

describe('FEAT-06 oracle fuzz of validatePlot', () => {
  it('1000 junk inputs: never throws; ok:true gives a 3-60 point CCW ring; ok:false gives a code', () => {
    const rnd = mulberry32(777);
    const pick = (/** @type {any[]} */ a) => a[Math.floor(rnd() * a.length)];
    const junk = [null, undefined, NaN, Infinity, -Infinity, 'abc', '100.5', 0, 1, -1, true, false, {}, [], [[]],
      [null, null, null], [1, 2], [[1, 2, 3]], [['a', 'b']], 1e308, -1e308, 1e18, [200, 100], [100.5, 91], [1, NaN]];
    const bangkok = () => [100.5 + (rnd() - 0.5) * 0.01, 13.7 + (rnd() - 0.5) * 0.01];
    const gen = () => {
      const kind = Math.floor(rnd() * 8);
      const count = Math.floor(rnd() * 71);
      switch (kind) {
        case 0: return pick(junk);
        case 1: return Array.from({ length: Math.floor(rnd() * 6) }, () => pick(junk));
        case 2: return Array.from({ length: count }, bangkok);
        case 3: return Array.from({ length: count }, () => (rnd() < 0.3 ? pick(junk) : bangkok()));
        case 4: { const p = bangkok(); return Array.from({ length: count }, () => (rnd() < 0.5 ? p : bangkok())); }
        case 5: return Array.from({ length: count }, () => [(rnd() - 0.5) * 2e300, (rnd() - 0.5) * 2e6]);
        case 6: { const a = bangkok(), b = bangkok(), c = bangkok(), d = bangkok(); return [a, c, b, d, bangkok()]; }
        default: { const ring = Array.from({ length: count }, bangkok); return ring.length ? [...ring, ring[0]] : ring; }
      }
    };
    const kindsOf = () => pick([undefined, null, 'x', 5, [], ['road'], ['road', 'neighbour'], [null, 1, 'x'], {}]);
    const failures = [];
    const codes = new Map();
    for (let i = 0; i < 1000; i++) {
      const input = gen();
      const kinds = kindsOf();
      let r;
      try {
        r = validatePlot(input, kinds);
      } catch (e) {
        failures.push({ i, why: `threw ${e && e.message}` });
        continue;
      }
      if (r && r.ok === true) {
        const ok = Array.isArray(r.ring) && r.ring.length >= 3 && r.ring.length <= 60 &&
          r.ring.every((/** @type {any} */ p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) &&
          shoelace(r.ring) > 0;
        if (!ok) failures.push({ i, why: `ok:true but ring invalid (len ${r.ring && r.ring.length}, area ${r.ring && shoelace(r.ring)})` });
        codes.set('OK', (codes.get('OK') || 0) + 1);
      } else if (r && r.ok === false && typeof r.code === 'string' && r.code.length > 0) {
        codes.set(r.code, (codes.get(r.code) || 0) + 1);
      } else {
        failures.push({ i, why: `bad return ${JSON.stringify(r)}` });
      }
    }
    console.log(`fuzz outcome counts: ${JSON.stringify([...codes])}`);
    assert.equal(failures.length, 0, `fuzz failures: ${failures.length}; first: ${JSON.stringify(failures[0])}`);
  });
});

describe('FEAT-06 oracle performance of insetPerEdge (log only, assert < 40 ms)', () => {
  /** Median of 50 timed runs after 3 warm-up runs. @param {() => unknown} f */
  const median = (f) => {
    for (let i = 0; i < 3; i++) f();
    const times = [];
    for (let i = 0; i < 50; i++) {
      const s = performance.now();
      f();
      times.push(performance.now() - s);
    }
    times.sort((a, b) => a - b);
    return (times[24] + times[25]) / 2;
  };
  const concave6 = [[0, 0], [80, 0], [80, 20], [30, 20], [30, 70], [0, 70]];
  const dumbbell12 = [[0, 0], [30, 0], [30, 10], [50, 10], [50, 0], [80, 0], [80, 30], [50, 30], [50, 20], [30, 20], [30, 30], [0, 30]];
  const circle60 = Array.from({ length: 60 }, (_, k) => [80 * Math.cos((2 * Math.PI * k) / 60), 80 * Math.sin((2 * Math.PI * k) / 60)]);
  const cases = [
    ['6-vertex concave L (~3100 m2), 5 m per edge', concave6, 5],
    ['12-vertex concave dumbbell (~2400 m2), 4 m per edge', dumbbell12, 4],
    ['60-vertex near-circle (r 80 m), 6 m per edge', circle60, 6],
  ];
  for (const [name, ring, d] of cases) {
    it(name, (t) => {
      const dist = ring.map(() => d);
      const ms = median(() => insetPerEdge(ring, dist));
      t.diagnostic(`${name}: plot area ${Math.abs(shoelace(ring)).toFixed(1)} m2, median ${ms.toFixed(2)} ms over 50 runs`);
      assert.ok(ms < 40, `median ${ms.toFixed(2)} ms is not below 40 ms`);
    });
  }
});
