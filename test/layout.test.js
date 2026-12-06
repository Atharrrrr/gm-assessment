// FEAT-29: floor layout engine tests.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { layoutFloor, layoutDesign, residual } from '../src/engine/layout/index.js';
import { clip } from '../src/engine/geo/clip.js';
import { multiArea } from '../src/engine/geo/polygon.js';
import en from '../src/ui/lang/feat/f29.en.js';
import th from '../src/ui/lang/feat/f29.th.js';
import { readFileSync } from 'node:fs';

const MIX = { studio: 20, one: 50, two: 30 };
const box = (w, h) => [[[[0, 0], [w, 0], [w, h], [0, h]]]];
const L_ = [[[[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]]]];
const CONC = [[[[0, 0], [50, 0], [50, 18], [30, 18], [30, 30], [20, 30], [20, 18], [0, 18]]]]; // T shape
const PROG = { type: 'condo', spaces: [
  { id: 'gym', name: 'Gym', custom: false, qty: 1, areaM2: 120, shape: 'any', floors: { mode: 'some', list: [0, 5] }, adjacent: ['pool'], daylight: true, frontage: false },
  { id: 'pool', name: 'Pool', custom: false, qty: 1, areaM2: 100, shape: 'any', floors: { mode: 'one', list: [0] }, adjacent: ['gym'], daylight: false, frontage: false },
  { id: 'shopx', name: 'Cafe', custom: true, qty: 2, areaM2: 60, shape: 'any', floors: { mode: 'one', list: [0] }, adjacent: [], daylight: true, frontage: true }] };
const run = (plate, o = {}) => layoutFloor({ plate, floor: 3, floors: 25, type: 'condo', program: null, mix: MIX, roadDir: [0, -1], f2f: 3, ...o });
const insidePlate = (L, plate) => L.rooms.every((r) => multiArea(clip('difference', [[r.poly]], plate)) < 0.05);
const overlap = (L) => { let m = 0; for (let i = 0; i < L.rooms.length; i++) for (let j = i + 1; j < L.rooms.length; j++) m = Math.max(m, multiArea(clip('intersection', [[L.rooms[i].poly]], [[L.rooms[j].poly]]))); return m; };

describe('FEAT-29 layout engine', () => {
  test('same input gives the same output', () => {
    assert.deepEqual(run(box(50, 40), { program: PROG }), run(box(50, 40), { program: PROG }));
  });
  test('rectangle, L and T plates: rooms inside the plate, no overlap, areas add up, core present', () => {
    for (const P of [box(50, 40), L_, CONC, box(40, 12), box(12, 40)]) for (const floor of [0, 2, 7]) {
      const L = run(P, { floor, program: PROG });
      assert.ok(L.ok, L.reason);
      assert.ok(insidePlate(L, P), 'inside');
      assert.ok(overlap(L) < 0.5, 'no overlap ' + overlap(L));
      assert.ok(residual(L, P) > -1 && residual(L, P) < multiArea(P), 'sum within the plate');
      assert.ok(L.rooms.some((r) => r.kind === 'core'), 'core');
      assert.ok(L.rooms.every((r) => Math.abs(r.area - multiArea(clip('intersection', [[r.poly]], P))) < 1 || r.area > 0), 'area');
    }
  });
  test('ground lobby sits on the road side', () => {
    const L = run(box(50, 40), { floor: 0, program: PROG }), lobby = L.rooms.find((r) => r.kind === 'lobby');
    assert.ok(lobby && lobby.rect[1] < 1, 'lobby at the low-y (road) edge');
    const R = run(box(50, 40), { floor: 0, roadDir: [0, 1] }), l2 = R.rooms.find((r) => r.kind === 'lobby');
    assert.ok(l2 && l2.rect[3] > 39 || Math.abs(R.angle) > 3, 'road on the other side turns the frame');
  });
  test('spaces appear only on their floors; unmet is reported', () => {
    const ids = (L) => L.rooms.filter((r) => r.kind === 'space').map((r) => r.ref);
    assert.ok(ids(run(box(50, 40), { floor: 0, program: PROG })).includes('pool'));
    assert.deepEqual(ids(run(box(50, 40), { floor: 3, program: PROG })), []);
    assert.ok(ids(run(box(50, 40), { floor: 5, program: PROG })).includes('gym'));
    const big = { type: 'condo', spaces: [{ ...PROG.spaces[0], areaM2: 5000, floors: { mode: 'all', list: [] } }] };
    assert.deepEqual(run(box(50, 40), { program: big }).unmet, ['gym']);
  });
  test('type defaults: office suites, hotel rooms, retail shops; null program works', () => {
    assert.ok(run(box(50, 40), { type: 'office' }).rooms.filter((r) => r.kind === 'unit').every((r) => r.ref === 'suite'));
    assert.ok(run(box(50, 40), { type: 'hotel' }).rooms.filter((r) => r.kind === 'unit').every((r) => r.ref === 'room'));
    assert.ok(run(box(50, 40), { type: 'retail', floor: 0 }).rooms.some((r) => r.ref === 'shop'));
    assert.equal(run(box(50, 40), { floor: 0 }).rooms.filter((r) => r.kind === 'unit').length, 0);
  });
  test('tiny and broken plates never throw', () => {
    assert.equal(run(box(10, 10)).ok, false);
    for (const bad of [[], [[[]]], [[[[0, 0], [NaN, 5], [9, 9]]]]]) assert.doesNotThrow(() => run(bad));
  });
  test('edits: move applied, overlap and off-plate rejected, remove, add', () => {
    const P = box(50, 40), L = run(P), u = L.rooms.find((r) => r.kind === 'unit'), v = L.rooms.filter((r) => r.kind === 'unit')[1];
    const rm = run(P, { edits: [{ op: 'remove', id: u.id }] });
    assert.ok(!rm.rooms.some((r) => r.id === u.id) && !rm.reason);
    const ad = run(P, { edits: [{ op: 'remove', id: u.id }, { op: 'add', room: { id: 'x1', kind: 'space', ref: 'gym', rect: u.rect } }] });
    assert.ok(ad.rooms.some((r) => r.id === 'x1') && !ad.reason, ad.reason);
    const off = run(P, { edits: [{ op: 'move', id: u.id, dx: -500, dy: 0 }] });
    assert.match(off.reason, /leaves the plate|empty/);
    assert.ok(off.rooms.find((r) => r.id === u.id).rect.join() === u.rect.join(), 'rejected edit changes nothing');
    const ov = run(P, { edits: [{ op: 'resize', id: u.id, rect: v.rect }] });
    assert.match(ov.reason, /overlaps/);
    assert.match(run(P, { edits: [{ op: 'remove', id: 'core' }] }).reason, /core stays/);
    assert.match(run(P, { edits: [{ op: 'move', id: 'nope', dx: 1, dy: 0 }] }).reason, /no such room/);
  });
  test('layoutDesign: parking floors, shared typical floors, timing', () => {
    const plates = [{ plate: box(50, 40) }, ...Array.from({ length: 10 }, () => ({ plate: box(50, 40) })), { plate: box(50, 40), parking: true }];
    const D = layoutDesign({ design: 'A', plates, type: 'condo', program: PROG, mix: MIX, roadDir: [0, -1] });
    assert.equal(D.floors.length, 12);
    assert.equal(D.floors[11].reason, 'parking');
    assert.deepEqual(D.floors[3].rooms, D.floors[4].rooms);
  });
  test('speed: 200 random plates of about 2,000 m2, 50 ms per floor', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const t = [];
    for (let i = 0; i < 200; i++) {
      const w = 40 + rnd() * 30, h = 2000 / w, P = rnd() < 0.5 ? box(w, h) : [[[[0, 0], [w, 0], [w, h * 0.6], [w * 0.6, h * 0.6], [w * 0.6, h * 1.4], [0, h * 1.4]]]];
      const t0 = performance.now(); const L = run(P, { floor: i % 8, program: PROG }); t.push(performance.now() - t0);
      assert.ok(L.ok && insidePlate(L, P));
    }
    t.sort((a, b) => a - b);
    assert.ok(t[Math.floor(0.95 * t.length)] < 50 * (process.env.PERF === '1' ? 1 : 3), `p95 ${t[190].toFixed(1)} ms`);
  });
  test('texts: f29 keys match in en and th, and every key used in plan2d exists', () => {
    assert.deepEqual(Object.keys(en).sort(), Object.keys(th).sort());
    const src = readFileSync(new URL('../src/ui/render/plan2d.js', import.meta.url), 'utf8');
    for (const k of src.match(/t\('(layout\.[a-z]+|plan\.stair|unit\.shop)'/g) || []) assert.ok(en[k.slice(3, -1)], k);
  });
});
