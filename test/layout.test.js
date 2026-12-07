// FEAT-29 / FEAT-33 / FEAT-36: floor layout engine and plan editor tests.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layoutFloor, layoutDesign, residual, unitsIn } from '../src/engine/layout/index.js';
import { MAX_ITEMS } from '../src/engine/layout/floor.js';
import { applyEdits, mergeable, pairOf, MIN_ROOM } from '../src/engine/layout/edits.js';
import { sidesOf, depthIn } from '../src/engine/layout/plate.js';
import { clip } from '../src/engine/geo/clip.js';
import { multiArea } from '../src/engine/geo/polygon.js';
import en from '../src/ui/lang/feat/f29.en.js';
import th from '../src/ui/lang/feat/f29.th.js';
import { tryEdit, undo, redoOne, dragWall, useValue, UNIT_KINDS } from '../src/ui/views/planedit.js';
import { planRows, floorName, wallMid } from '../src/ui/render/plan2d.js';
import enF30 from '../src/ui/lang/feat/f30.en.js';
import thF30 from '../src/ui/lang/feat/f30.th.js';
import enF34 from '../src/ui/lang/feat/f34.en.js';
import enF28 from '../src/ui/lang/feat/f28.en.js';
import enAll from '../src/ui/lang/en.js';

const MIX = { studio: 20, one: 50, two: 30 };
const box = (w, h) => [[[[0, 0], [w, 0], [w, h], [0, h]]]];
const L_ = [[[[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]]]];
const CONC = [[[[0, 0], [50, 0], [50, 18], [30, 18], [30, 30], [20, 30], [20, 18], [0, 18]]]]; // T shape
const TRI = [[[[0, 0], [60, 0], [18, 48]]]], TRAP = [[[[0, 0], [52, 0], [44, 30], [6, 24]]]], PENTA = [[[[0, 0], [40, -6], [56, 18], [30, 40], [-4, 26]]]];
const PROG = { type: 'condo', spaces: [
  { id: 'gym', name: 'Gym', custom: false, qty: 1, areaM2: 120, shape: 'any', floors: { mode: 'some', list: [0, 5] }, adjacent: ['pool'], daylight: true, frontage: false },
  { id: 'pool', name: 'Pool', custom: false, qty: 1, areaM2: 100, shape: 'any', floors: { mode: 'one', list: [0] }, adjacent: ['gym'], daylight: false, frontage: false },
  { id: 'shopx', name: 'Cafe', custom: true, qty: 2, areaM2: 60, shape: 'any', floors: { mode: 'one', list: [0] }, adjacent: [], daylight: true, frontage: true }] };
const run = (plate, o = {}) => layoutFloor({ plate, floor: 3, floors: 25, type: 'condo', program: null, mix: MIX, roadDir: [0, -1], f2f: 3, ...o });
const polyOf = (r) => [[r.poly, ...(r.holes ?? [])]];
const outside = (L, plate) => Math.max(0, ...L.rooms.map((r) => multiArea(clip('difference', polyOf(r), plate))));
const overlap = (L) => { let m = 0; for (let i = 0; i < L.rooms.length; i++) for (let j = i + 1; j < L.rooms.length; j++) m = Math.max(m, multiArea(clip('intersection', polyOf(L.rooms[i]), polyOf(L.rooms[j])))); return m; };
const usable = (L, P) => L.rooms.filter((r) => ['unit', 'space', 'lobby', 'free'].includes(r.kind)).reduce((s, r) => s + r.area, 0) / multiArea(P);

describe('FEAT-29/33 layout engine', () => {
  test('same input gives the same output', () => {
    assert.deepEqual(run(box(50, 40), { program: PROG }), run(box(50, 40), { program: PROG }));
  });
  test('every shape and type: rooms inside the plate, no overlap, the plate is filled, core present', () => {
    for (const [name, P] of Object.entries({ box: box(50, 40), L: L_, T: CONC, long: box(40, 12), tall: box(12, 40), triangle: TRI, trapezium: TRAP, pentagon: PENTA })) for (const type of ['condo', 'office', 'hotel', 'retail', 'mixed']) for (const floor of [0, 2, 7]) {
      const L = run(P, { floor, type, program: type === 'condo' ? PROG : null }), at = `${name} ${type} ${floor}`;
      assert.ok(L.ok, at + ' ' + L.reason);
      assert.ok(outside(L, P) < 0.5, `${at}: outside ${outside(L, P)}`);
      assert.ok(overlap(L) < 0.6, `${at}: overlap ${overlap(L)}`);
      assert.ok(residual(L, P) > -1 && residual(L, P) < 0.08 * multiArea(P), `${at}: left over ${residual(L, P).toFixed(1)} of ${multiArea(P).toFixed(0)}`);
      assert.ok(L.rooms.some((r) => r.kind === 'core'), at + ': core');
      assert.ok(L.rooms.every((r) => r.area > 1 && Math.abs(r.area - multiArea(polyOf(r))) < 1), at + ': areas');
    }
  });
  test('irregular plates are used well: at least 60 % of a typical home floor is usable, and homes are a practical size', () => {
    for (const [name, P] of Object.entries({ triangle: TRI, trapezium: TRAP, pentagon: PENTA, L: L_ })) {
      const L = run(P);
      assert.ok(usable(L, P) > 0.6, `${name}: ${(100 * usable(L, P)).toFixed(0)} %`);
      for (const r of L.rooms.filter((x) => x.kind === 'unit')) assert.ok(r.area >= 18 && r.daylight, `${name}: ${r.ref} ${r.area.toFixed(0)} m², daylight ${r.daylight}`);
    }
  });
  test('every home, room, office and shop can be entered: it has a wall on a corridor or lobby', () => {
    const bad = [], touch = (r, c) => [c.poly, ...(c.holes ?? [])].some((z) => sidesOf(r.poly).some((e) => { for (let x = 0.1; x < e.L; x += 0.2) if (Math.abs(depthIn(z, [e.a[0] + e.u[0] * x, e.a[1] + e.u[1] * x])) < 0.15) return true; return false; }));
    for (const [name, P] of Object.entries({ box: box(50, 40), slab: box(39.3, 19.3), L: L_, T: CONC, long: box(40, 12), triangle: TRI, trapezium: TRAP, pentagon: PENTA })) for (const type of ['condo', 'office', 'hotel', 'retail']) {
      const L = run(P, { type }), way = L.rooms.filter((r) => r.kind === 'corridor' || r.kind === 'lobby');
      for (const r of L.rooms) if (r.kind === 'unit' && !way.some((c) => touch(r, c))) bad.push(`${name} ${type} ${r.id} ${r.area.toFixed(0)}`);
    }
    assert.deepEqual(bad, []);
  });
  test('a hotel slab has one straight corridor and mostly normal rooms', () => {
    const u = run(box(39.3, 19.3), { type: 'hotel' }).rooms.filter((r) => r.kind === 'unit');
    assert.ok(u.length >= 14 && u.filter((r) => r.ref === 'room').length >= 0.8 * u.length, u.map((r) => r.ref + r.area.toFixed(0)).join(' '));
  });
  test('ground lobby sits on the road side', () => {
    const at = (roadDir) => { const r = run(box(50, 40), { floor: 0, program: PROG, roadDir }).rooms.find((x) => x.kind === 'lobby'); assert.ok(r, 'lobby'); return r.poly.map((p) => p[1]); };
    assert.ok(Math.min(...at([0, -1])) < 1);
    assert.ok(Math.max(...at([0, 1])) > 39);
  });
  test('spaces appear only on their floors; unmet is reported', () => {
    const ids = (L) => L.rooms.filter((r) => r.kind === 'space').map((r) => r.ref);
    assert.ok(ids(run(box(50, 40), { floor: 0, program: PROG })).includes('pool'));
    assert.deepEqual(ids(run(box(50, 40), { floor: 3, program: PROG })), []);
    assert.ok(ids(run(box(50, 40), { floor: 5, program: PROG })).includes('gym'));
    const big = { type: 'condo', spaces: [{ ...PROG.spaces[0], areaM2: 5000, floors: { mode: 'all', list: [] } }] };
    assert.deepEqual(run(box(50, 40), { program: big }).unmet, ['gym']);
  });
  test('type defaults: offices, hotel rooms, shops; no homes on the ground floor of a condo', () => {
    const refs = (o) => run(box(50, 40), o).rooms.filter((r) => r.kind === 'unit').map((r) => r.ref);
    assert.ok(refs({ type: 'office' }).length && refs({ type: 'office' }).every((r) => r === 'suite'));
    assert.ok(refs({ type: 'hotel' }).length && refs({ type: 'hotel' }).every((r) => r === 'room' || r === 'ksuite'));
    assert.ok(run(box(50, 40), { type: 'retail', floor: 0 }).rooms.some((r) => r.ref === 'shop'));
    assert.equal(refs({ floor: 0 }).filter((r) => ['studio', 'one', 'two'].includes(r)).length, 0);
  });
  test('tiny and broken plates never throw', () => {
    assert.equal(run(box(6, 6)).ok, false);
    for (const bad of [[], [[[]]], [[[[0, 0], [NaN, 5], [9, 9]]]]]) assert.doesNotThrow(() => run(bad));
  });
  test('a crafted programme cannot freeze the page: at most MAX_ITEMS spaces per floor, the rest unmet', () => {
    const spaces = Array.from({ length: 40 }, (_, i) => ({ id: 'custom-' + i, name: 'x' + i, custom: true, qty: 200, areaM2: 6, shape: 'any', floors: { mode: 'all', list: [] }, adjacent: [], daylight: false, frontage: false }));
    const t0 = performance.now(), L = run(box(80, 60), { program: { type: 'condo', spaces } });
    assert.ok(performance.now() - t0 < 2000, 'fast');
    assert.ok(L.rooms.filter((r) => r.kind === 'space').length <= MAX_ITEMS);
    assert.ok(L.unmet.length > 0);
  });
  test('layoutDesign: parking floors, equal floors share one plan, totals add up', () => {
    const plates = [{ plate: box(50, 40) }, ...Array.from({ length: 10 }, () => ({ plate: box(50, 40) })), { plate: box(50, 40), parking: true }];
    const D = layoutDesign({ design: 'A', plates, type: 'condo', program: PROG, mix: MIX, roadDir: [0, -1] });
    assert.equal(D.map.length, 12);
    assert.equal(D.floors[D.map[11]].reason, 'parking');
    assert.equal(D.map[3], D.map[4]);
    assert.notEqual(D.map[4], D.map[5], 'the gym floor has its own plan');
    assert.equal(unitsIn(D).length, Object.values(D.totals.units).reduce((a, b) => a + b, 0));
  });
  test('speed: 200 random plates of about 2,000 m2, 50 ms per floor', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const t = [];
    for (let i = 0; i < 200; i++) {
      const w = 40 + rnd() * 30, h = 2000 / w, P = rnd() < 0.5 ? box(w, h) : [[[[0, 0], [w, 0], [w, h * 0.6], [w * 0.6, h * 0.6], [w * 0.6, h * 1.4], [0, h * 1.4]]]];
      const t0 = performance.now(); const L = run(P, { floor: i % 8, program: PROG }); t.push(performance.now() - t0);
      assert.ok(L.ok && outside(L, P) < 0.5);
    }
    t.sort((a, b) => a - b);
    assert.ok(t[Math.floor(0.95 * t.length)] < 50 * (process.env.PERF === '1' ? 1 : 3), `p95 ${t[190].toFixed(1)} ms`);
  });
});

describe('FEAT-36 plan editor', () => {
  const P = box(50, 40), L = run(P), u = L.rooms.filter((r) => r.kind === 'unit');
  const big = u.filter((r) => r.fr).reduce((a, b) => (b.area > a.area ? b : a)); // a corner home has two window walls and is not split
  const total = (x) => x.rooms.reduce((s, r) => s + r.area, 0), whole = (x) => { assert.ok(Math.abs(total(x) - total(L)) < 0.6, 'the floor stays whole'); assert.ok(overlap(x) < 0.6 && outside(x, P) < 0.5); };
  const two = () => { for (const r of u) for (const o of u) if (pairOf(r, o)) return [r, o]; throw new Error('no pair'); };
  test('use: a home becomes a gym, and only its use changes', () => {
    const r = tryEdit(L, P, [], [], { op: 'use', id: u[0].id, kind: 'space', ref: 'gym' });
    assert.ok(r.ok); whole(r.L);
    const n = r.L.rooms.find((x) => x.id === u[0].id);
    assert.deepEqual([n.kind, n.ref, n.area], ['space', 'gym', u[0].area]); assert.equal(useValue(n), 'space:gym');
  });
  test('split, join, move a wall, swap: the floor stays whole', () => {
    const [a, b] = two();
    const sp = tryEdit(L, P, [], [], { op: 'split', id: big.id }); assert.ok(sp.ok); whole(sp.L); assert.equal(sp.L.rooms.length, L.rooms.length + 1);
    const jo = tryEdit(L, P, [], [], { op: 'merge', id: a.id, with: b.id }); assert.ok(jo.ok); whole(jo.L); assert.ok(Math.abs(jo.L.rooms.find((x) => x.id === a.id).area - a.area - b.area) < 0.6);
    const wa = tryEdit(L, P, [], [], { op: 'wall', id: a.id, with: b.id, by: 0.5 }); assert.ok(wa.ok); whole(wa.L); assert.ok(wa.L.rooms.find((x) => x.id === a.id).area > a.area);
    const sw = tryEdit(L, P, [], [], { op: 'swap', id: a.id, with: b.id }); assert.ok(sw.ok); whole(sw.L);
    assert.ok(mergeable(L.rooms, a).some((x) => x.id === b.id));
  });
  test('bad edits change nothing and say why', () => {
    const [a, b] = two(), core = L.rooms.find((r) => r.kind === 'core');
    assert.equal(tryEdit(L, P, [], [], { op: 'use', id: core.id, kind: 'space' }).key, 'pe.err.core');
    assert.equal(tryEdit(L, P, [], [], { op: 'use', id: 'nope', kind: 'space' }).key, 'pe.err.gone');
    assert.equal(tryEdit(L, P, [], [], { op: 'wall', id: a.id, with: b.id, by: 90 }).key, 'pe.err.small');
    const far = u.find((x) => !mergeable(L.rooms, a).includes(x) && x !== a);
    assert.equal(tryEdit(L, P, [], [], { op: 'merge', id: a.id, with: far.id }).key, 'pe.err.apart');
    assert.deepEqual(applyEdits(L, P, [{ op: 'wall', id: a.id, with: b.id, by: 90 }], []).rooms, L.rooms);
    for (const c of ['gone', 'core', 'split', 'small', 'apart', 'other']) assert.ok(enF30['pe.err.' + c], c);
  });
  test('one wall moved twice is one step to undo; back to the start is none', () => {
    const [a, b] = two(), e = { op: 'wall', id: a.id, with: b.id, by: 0.5 };
    const r1 = tryEdit(L, P, [], [], e), r2 = tryEdit(r1.L, P, [], r1.edits, e);
    assert.equal(r2.edits.length, 1); assert.equal(r2.edits[0].by, 1);
    assert.deepEqual(tryEdit(r2.L, P, [], r2.edits, { ...e, by: -1 }).edits, []);
    const un = undo(r1.edits, []); assert.deepEqual(un.edits, []); assert.deepEqual(redoOne(un.edits, un.redo).edits, r1.edits);
  });
  test('the engine lays out with the edits, and dragging follows the wall', () => {
    const [a, b] = two(), e = { op: 'split', id: big.id }, withE = run(P, { edits: [e] });
    assert.equal(withE.applied, 1); assert.equal(withE.rooms.length, L.rooms.length + 1);
    const pr = pairOf(a, b), m = wallMid(pr[0], pr[1]), q = [m[0] + a.fr[2], m[1] + a.fr[3]]; // 1 m along the façade
    assert.equal(dragWall(pr[0], pr[1], m, q), 1); assert.equal(dragWall(pr[1], pr[0], m, q), -1);
  });
  test('random edits never break the floor', () => {
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (l) => l[Math.floor(rnd() * l.length)];
    for (const plate of [P, TRI, L_]) {
      let cur = run(plate); const sum = total(cur);
      for (let i = 0; i < 60; i++) {
        const r = pick(cur.rooms), o = pick(cur.rooms), e = pick([{ op: 'split', id: r.id }, { op: 'merge', id: r.id, with: o.id }, { op: 'wall', id: r.id, with: o.id, by: rnd() * 6 - 3 }, { op: 'swap', id: r.id, with: o.id }, { op: 'use', id: r.id, kind: 'space', ref: 'gym' }]);
        cur = { ...applyEdits(cur, plate, [e], []), rejected: undefined };
        assert.ok(Math.abs(total(cur) - sum) < 2, `${e.op}: ${total(cur)} vs ${sum}`); assert.ok(cur.rooms.every((x) => x.area >= Math.min(MIN_ROOM.area, 1)));
      }
      assert.ok(overlap(cur) < 1, 'overlap ' + overlap(cur));
    }
  });
  test('floors: groups split where the plan differs; floor names are G, 2, 3', () => {
    const rows = [{ from: 0, to: 0, floors: 1, short: 'G', typical: false }, { from: 1, to: 22, floors: 22, short: '2–23', typical: true }];
    const out = planRows(rows, { map: [0, 1, ...Array(20).fill(2), 3], floors: [] });
    assert.deepEqual(out.map((r) => r.short), ['G', '2', '3–22', '23']);
    assert.deepEqual(out.map((r) => r.typical), [false, false, true, false]);
    assert.equal(out.reduce((n, r) => n + r.floors, 0), 23);
    assert.deepEqual([0, 1, 2].map(floorName), ['G', '2', '3']);
  });
  test('texts: f29 and pe.* keys match in en and th, and all keys used exist', () => {
    assert.deepEqual(Object.keys(en).sort(), Object.keys(th).sort());
    assert.deepEqual(Object.keys(enF30).sort(), Object.keys(thF30).sort());
    const src = readFileSync(new URL('../src/ui/views/planedit.js', import.meta.url), 'utf8');
    for (const k of new Set([...src.matchAll(/'(pe\.[A-Za-z.]+[A-Za-z])'/g)].map((m) => m[1]))) assert.ok(enF30[k] || k === 'pe.err', k);
    const all = { ...enAll, ...en, ...enF28, ...enF34 };
    for (const k of Object.values(UNIT_KINDS).flat()) assert.ok(all['unit.' + k], k);
  });
});
