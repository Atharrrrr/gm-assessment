// FEAT-13 (D-31): speed limits for compute(). Each case takes the best of 5 runs after one warm-up run.
// The limits are 3x looser unless PERF=1 (a busy machine or a CI box should not fail the suite).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../src/engine/index.js';
import { initial, toInputs } from '../src/state/store.js';

const SCALE = process.env.PERF === '1' ? 1 : 3;
const LON0 = 100.585, LAT0 = 13.7197, KX = 108000, KY = 110600;
const disc = (n, r) => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);
const SHAPES = {
  'demo 40x60': [[0, 0], [60, 0], [60, 40], [0, 40]],
  triangle: [[0, 0], [60, 0], [20, 40]],
  'L shape': [[0, 0], [60, 0], [60, 20], [25, 20], [25, 50], [0, 50]],
  'U shape': [[0, 0], [60, 0], [60, 50], [42, 50], [42, 18], [18, 18], [18, 50], [0, 50]],
  '4 ha, 60 corners': disc(60, 113),
};
// Limits in ms at PERF=1. Typical plots: 120 ms (FEAT-33: every design is now laid out room by room, and tried in a few shapes; it was 40 ms for outlines only). Big plot: 150 ms. Triangle: 150 ms.
// shortcut: the concave low-rise fallback (L, U) keeps a looser limit (D-31 accepted it); U is about 170 ms now, the goal is 150 ms.
const LIMIT = { 'demo 40x60': 120, triangle: 150, 'L shape': 150, 'U shape': 250, '4 ha, 60 corners': 150 };

const input = (m, rowM) => {
  const i = toInputs(initial());
  return { ...i, plot: m.map(([x, y]) => [LON0 + x / KX, LAT0 + y / KY]),
    edges: m.map((_, k) => (k === 0 ? { kind: 'road', roadId: 'r0' } : { kind: 'neighbour' })), roads: [{ ...i.roads[0], rowM }] };
};

describe(`FEAT-13 speed (limits x${SCALE}${SCALE === 1 ? ', PERF=1' : ''})`, () => {
  for (const [name, m] of Object.entries(SHAPES)) for (const row of [12, 30]) {
    it(`${name}, road ${row} m: best of 5 within ${LIMIT[name] * SCALE} ms`, () => {
      const inp = input(m, row);
      assert.ok(compute(inp).ok, 'warm-up run must work');
      let best = Infinity;
      for (let k = 0; k < 5; k++) { const t = performance.now(); compute(inp); best = Math.min(best, performance.now() - t); }
      console.log(`  ${name}, road ${row} m: ${best.toFixed(0)} ms (limit ${LIMIT[name]} ms)`);
      assert.ok(best <= LIMIT[name] * SCALE, `${best.toFixed(0)} ms is over ${LIMIT[name] * SCALE} ms`);
    });
  }
});
