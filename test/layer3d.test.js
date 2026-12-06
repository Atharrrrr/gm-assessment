// FEAT-11: tests for the 3D map layer. The geometry is pure; the scene bookkeeping runs on real three objects without a renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { makeFrame, triangulate, prism, envelopeMesh, designMesh, triCount, mercator, metreUnit } from '../src/scene/mesh.js';
import { buildGroup, disposeGroup, createLayer3d } from '../src/scene/layer3d.js';
import { createStore, toInputs } from '../src/state/store.js';
import { compute } from '../src/engine/index.js';
import { toViewModel } from '../src/state/viewmodel.js';

const ORIGIN = [100.5851, 13.7197];
const COLS = { env: '#52796F', far: '#3F6158', a: '#5C9EAD', b: '#B5654B', line: '#1E242B' };
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];

test('frame: local metres round-trip through model metres and Mercator within 0.05 m on a 100 m plot', () => {
  const f = makeFrame(ORIGIN);
  let worst = 0;
  for (let x = -50; x <= 50; x += 12.5) for (let y = -50; y <= 50; y += 12.5) {
    const q = f.fromModel(f.toModel([x, y]));
    worst = Math.max(worst, Math.hypot(q[0] - x, q[1] - y));
  }
  assert.ok(worst <= 0.05, `worst error ${worst} m`);
  assert.deepEqual(f.toModel([0, 0]).map((v) => Math.abs(v) < 1e-6), [true, true]);
  const [x, y] = f.toModel([100, 100]);
  assert.ok(x > 99 && x < 101 && y > 99 && y < 101, 'x grows east and y grows north, like the local frame; the model matrix flips y for Mercator');
  // the model matrix: translate to the origin, then scale by one metre in Mercator units
  assert.ok(Math.abs(f.m - metreUnit(ORIGIN[1])) < 1e-15);
  assert.deepEqual(f.at, mercator(ORIGIN));
});

test('mesh: a rectangle with 4 corner heights has 10 triangles (2 top, 8 wall) and the corner heights', () => {
  const f = makeFrame(ORIGIN), z = [10, 20, 30, 40];
  const e = envelopeMesh({ env: { poly: rect(40, 30), z, farZ: 15, blocked: null } }, f);
  assert.equal(triCount(e.tris), 10);
  assert.equal(e.tris.pos.length / 3, 30, 'not indexed: 3 vertices per triangle');
  assert.equal(e.tris.shade.length, 30);
  assert.equal(e.edges.length / 6, 12, '4 bottom + 4 top + 4 vertical edges');
  assert.equal(e.far.length / 6, 4);
  const tops = new Set(); for (let i = 2; i < e.tris.pos.length; i += 3) tops.add(Math.round(e.tris.pos[i] * 1000) / 1000);
  assert.deepEqual([...tops].sort((p, q) => p - q), [0, 10, 20, 30, 40]);
  assert.equal(envelopeMesh({ env: { poly: rect(40, 30), z, farZ: null, blocked: null } }, f).far.length, 0, 'no FAR line when farZ is null');
  assert.equal(envelopeMesh({ env: { poly: rect(40, 30), z: [], farZ: null, blocked: 'No building is allowed here.' } }, f), null);
});

test('mesh: triangulate covers a concave ring exactly, in either winding', () => {
  const L = [[0, 0], [20, 0], [20, 10], [10, 10], [10, 20], [0, 20]];
  for (const ring of [L, [...L].reverse()]) {
    const tri = triangulate(ring), a = (i, j, k) => Math.abs((ring[j][0] - ring[i][0]) * (ring[k][1] - ring[i][1]) - (ring[j][1] - ring[i][1]) * (ring[k][0] - ring[i][0])) / 2;
    assert.equal(tri.length / 3, 4);
    let s = 0; for (let i = 0; i < tri.length; i += 3) s += a(tri[i], tri[i + 1], tri[i + 2]);
    assert.ok(Math.abs(s - 300) < 1e-9, `area ${s}`);
  }
  assert.deepEqual(triangulate([[0, 0], [1, 1]]), []);
  assert.equal(prism(rect(10, 10), 0, 0).pos.length, 18, 'a flat prism has a top and no walls');
});

test('mesh: a 60-floor design stays far under the triangle budget; below-ground rows are not drawn', () => {
  const f = makeFrame(ORIGIN), ring = Array.from({ length: 16 }, (_, i) => [20 * Math.cos((i / 16) * 2 * Math.PI), 20 * Math.sin((i / 16) * 2 * Math.PI)]);
  const rows = Array.from({ length: 60 }, (_, i) => ({ poly: ring, z0: 3.5 * i, z1: 3.5 * (i + 1), floors: 1 }));
  rows.unshift({ poly: ring, z0: -7, z1: 0, floors: 2 });
  const d = designMesh({ rows }, f);
  assert.ok(triCount(d.tris) < 20000 && triCount(d.tris) === 60 * (14 + 32), `tris ${triCount(d.tris)}`);
  assert.ok(Math.min(...d.tris.pos.filter((_, i) => i % 3 === 2)) >= 0);
  assert.equal(designMesh(null, f), null);
});

test('real result: the mesh uses the same numbers as the view model (envelope heights, design rows)', () => {
  const S = createStore(), st = S.get(), r = compute(toInputs(st)), c = toViewModel(r, { ...st, step: 5, result: r }), f = makeFrame(r.site.origin);
  const e = envelopeMesh(c, f);
  assert.ok(e && triCount(e.tris) > 2 && triCount(e.tris) < 2000);
  const zs = []; for (let i = 2; i < e.tris.pos.length; i += 3) zs.push(e.tris.pos[i]);
  assert.ok(Math.abs(Math.max(...zs) - Math.max(...c.env.z)) < 1e-3);
  for (const k of ['A', 'B']) {
    const d = designMesh(c.opts[k], f);
    assert.ok(d && triCount(d.tris) < 20000, `${k}: ${triCount(d?.tris)} triangles`);
    assert.ok(Math.abs(Math.max(...d.tris.pos.filter((_, i) => i % 3 === 2)) - c.opts[k].rows.at(-1).z1) < 1e-3, `${k} top`);
    // plan coordinates and the map agree: a model corner converts back to the engine's local corner
    const row = c.opts[k].rows[0], back = f.fromModel(f.toModel(row.poly[0]));
    assert.ok(Math.hypot(back[0] - row.poly[0][0], back[1] - row.poly[0][1]) < 0.05);
  }
});

test('scene: 100 rebuilds leave the geometry and material counts flat, and everything is disposed', () => {
  const S = createStore(), st = S.get(), r = compute(toInputs(st)), c = toViewModel(r, { ...st, step: 5, result: r }), f = makeFrame(r.site.origin);
  const tally = { geometries: 0, materials: 0 };
  const once = () => buildGroup(T, { env: envelopeMesh(c, f), design: designMesh(c.opts.A, f) }, COLS, 'A', tally);
  let g = once();
  const peak = { ...tally };
  assert.deepEqual(peak, { geometries: 5, materials: 5 }, 'design (mesh, lines) + envelope (mesh, edges, FAR line)');
  for (let i = 0; i < 100; i++) { disposeGroup(g, tally); g = once(); }
  assert.deepEqual(tally, peak);
  let disposed = 0; g.children[0].geometry.addEventListener('dispose', () => disposed++);
  disposeGroup(g, tally);
  assert.deepEqual(tally, { geometries: 0, materials: 0 });
  assert.equal(disposed, 1); assert.equal(g.children.length, 0);
  const colour = buildGroup(T, { env: null, design: designMesh(c.opts.B, f) }, COLS, 'B', { geometries: 0, materials: 0 }).children[0].geometry.getAttribute('color');
  assert.ok(colour.count > 0 && colour.array.every((v) => v >= 0 && v <= 1));
});

test('layer: it stays off (and loads no three) until the map view at step 3; a failed load logs one error and does not throw', async () => {
  const calls = [], map = { getPitch: () => 0, triggerRepaint() {}, easeTo() {}, fitBounds: (...a) => calls.push(a), getLayer: () => null, getCanvas: () => ({}), removeLayer() {},
    addLayer(l) { l.onAdd(map, {}); } }; // a fake context: the WebGL renderer cannot start, which is the failure path
  const layer = createLayer3d(map), S = createStore(), st = S.get(), r = compute(toInputs(st)), c = toViewModel(r, { ...st, step: 3, result: r });
  layer.sync({ ...st, step: 2, view: 'map', result: r }, c);
  layer.sync({ ...st, step: 3, view: '3d', result: r }, c);
  assert.equal(layer.stats().status, 'idle');
  const errors = [], orig = console.error; console.error = (...a) => errors.push(a);
  try {
    layer.sync({ ...st, step: 3, view: 'map', result: r }, c);
    await new Promise((res) => setTimeout(res, 300));
    layer.sync({ ...st, step: 3, view: 'map', result: r }, c);
  } finally { console.error = orig; }
  assert.equal(layer.stats().status, 'failed');
  assert.equal(errors.length, 1, 'one console.error');
  assert.equal(layer.stats().visible, false);
});
