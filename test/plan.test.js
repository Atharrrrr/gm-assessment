// FEAT-20: indicative floor plan layout (pure data) and a render smoke test with a stub DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, toInputs } from '../src/state/store.js';
import { toViewModel } from '../src/state/viewmodel.js';
import { compute } from '../src/engine/index.js';
import { layoutPlate, sequence } from '../src/ui/render/plan2d.js';
import { area, bbox, inside } from '../src/ui/geom.js';
import { segDist } from '../src/engine/geo/polygon.js';

const MIX = { studio: 20, one: 50, two: 30 };
const lay = (poly, o = {}) => layoutPlate(poly, { type: 'condo', mix: MIX, ground: false, tall: true, ...o });
const box = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const demo = () => { const st = createStore().get(), r = compute(toInputs(st)), c = toViewModel(r, { ...st, result: r }); return c.opts.A.rows[1].poly; };
const near = (p, q) => inside(p, q[0], q[1]) || p.some((a, i) => segDist(q, a, p[(i + 1) % p.length]) < 0.005);

function sound(L, P) {
  assert.ok(L.ok);
  const sum = L.homes + L.coreA + L.corridorA + L.lobbyA + L.residual;
  assert.ok(Math.abs(sum - area(P)) < 0.005 * area(P), 'areas add up');
  assert.ok(L.residual > -0.005 * area(P), 'no overlap: the residual is not negative');
  for (const u of L.units) for (const q of u.poly) assert.ok(near(P, q), 'unit corner inside the plate');
  assert.ok(Math.abs(L.homes - L.units.reduce((s, u) => s + u.area, 0)) < 1e-6);
}

test('FEAT-20: demo-like plate gets homes on the floor, double-loaded, and the mix is followed', () => {
  const P = demo(); let L, ms = 1e9;
  for (let i = 0; i < 5; i++) { const t0 = performance.now(); L = lay(P); ms = Math.min(ms, performance.now() - t0); } // best of 5: other tests run in parallel
  sound(L, P);
  assert.equal(L.single, false);
  assert.ok(L.units.length >= 10, 'homes are drawn');
  assert.ok(L.coreA >= 60 && L.coreA <= 0.125 * area(P) + 1);
  const n = (k) => L.units.filter((u) => u.type === k).length / L.units.length;
  for (const k of Object.keys(MIX)) assert.ok(Math.abs(n(k) * 100 - MIX[k]) <= 20, k + ' share follows the mix');
  assert.ok(ms < 30, `layout took ${ms.toFixed(1)} ms`);
});

test('FEAT-20: thin plate uses a single-loaded layout', () => {
  const P = box(40, 12), L = lay(P);
  sound(L, P);
  assert.equal(L.single, true);
  assert.ok(L.units.length >= 4 && L.corridorA > 40);
});

test('FEAT-20: tall plate is cut along its long side', () => {
  const P = box(12, 40), L = lay(P);
  sound(L, P);
  assert.equal(L.ax, 'y');
});

test('FEAT-20: L-shaped plate keeps every unit inside', () => {
  const P = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]], L = lay(P);
  sound(L, P);
  assert.ok(L.units.length >= 6);
});

test('FEAT-20: office suites and hotel rooms follow the use; the ground floor shows a lobby', () => {
  const P = box(40, 20);
  assert.ok(lay(P, { type: 'office' }).units.every((u) => u.type === 'suite'));
  assert.ok(lay(P, { type: 'hotel' }).units.every((u) => u.type === 'room'));
  const G = lay(P, { ground: true });
  sound(G, P);
  assert.ok(G.units.length === 0 && G.lobbyA > 0 && G.coreA > 0);
  assert.deepEqual(sequence({ intent: { type: 'condo', mix: MIX } }, 10).filter((k) => k === 'one').length, 5);
});

test('FEAT-20: tiny, triangle and broken plates never throw and fall back to the outline', () => {
  assert.equal(lay(box(10, 10)).ok, false);
  const tri = layoutPlate([[0, 0], [30, 0], [15, 26]], { type: 'condo', mix: MIX, ground: false, tall: false });
  if (tri.ok) sound(tri, [[0, 0], [30, 0], [15, 26]]);
  for (const bad of [[], [[0, 0]], [[0, 0], [1, 1], [2, 2]], [[0, 0], [NaN, 5], [9, 9]], [[0, 0], [50, 50], [50, 0], [0, 50]]]) assert.doesNotThrow(() => lay(bad));
});

test('FEAT-20: the plan view draws homes for floors 2 to 24 (stub DOM)', async () => {
  class El { constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.style = { setProperty() {} }; } setAttribute(k, v) { this.attrs[k] = v; } append(...k) { this.kids.push(...k); } replaceChildren(...k) { this.kids = k; } addEventListener() {} get clientWidth() { return 800; } get clientHeight() { return 500; } }
  Object.assign(globalThis, { Node: El, document: { createElementNS: (_n, tag) => new El(tag), createTextNode: (x) => new El('#' + x) } });
  const { render } = await import('../src/ui/render/plan2d.js');
  const st = { ...createStore().get(), step: 5, view: 'plan', floor: null }, r = compute(toInputs(st)), c = toViewModel(r, { ...st, result: r }), svg = new El('svg');
  render(svg, st, c); const t0 = performance.now(); render(svg, st, c); const ms = performance.now() - t0;
  const count = (e, tag) => (e.tag === tag ? 1 : 0) + (e.kids || []).reduce((n, k) => n + count(k, tag), 0);
  assert.ok(count(svg, 'polygon') >= 16, 'unit outlines are drawn');
  assert.ok(ms < 100, `render took ${ms.toFixed(1)} ms`);
});

test('FEAT-20: a 200-vertex circle plate lays out in under 30 ms (best of 15, limit x3 unless PERF=1)', () => {
  const P = Array.from({ length: 200 }, (_, i) => [25 * Math.cos(i * Math.PI / 100), 25 * Math.sin(i * Math.PI / 100)]);
  const ms = [];
  for (let i = 0; i < 15; i++) { const t0 = performance.now(); lay(P); ms.push(performance.now() - t0); }
  ms.sort((a, b) => a - b);
  assert.ok(lay(P).ok);
  assert.ok(ms[0] < 30 * (process.env.PERF === "1" ? 1 : 3), `best ${ms[0].toFixed(1)} ms`);
});

test('FEAT-20: an all-zero mix falls back to one-bedroom homes with finite areas', () => {
  const L = lay(box(40, 20), { mix: { studio: 0, one: 0, two: 0 } });
  assert.ok(L.ok && L.units.length > 0 && L.units.every((u) => Number.isFinite(u.area) && u.type));
});
