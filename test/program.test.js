// FEAT-28: program catalogue, checks, URL form and floor look-up.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CATALOGUE, TYPES } from '../src/engine/program/catalog.js';
import { defaultProgram, validate, normalise, addCustom, encode, decode, spacesOnFloor, parseFloors, formatFloors, switchType, buildSpace, MAX_SPACES } from '../src/engine/program/program.js';
import en from '../src/ui/lang/feat/f28.en.js';
import th from '../src/ui/lang/feat/f28.th.js';

const raw = (patch) => ({ type: 'condo', spaces: [{ ...one({}).spaces[0], ...patch }] });
const errs = (p, floors = 24) => validate(p, { floors });
const one = (patch) => normalise({ type: 'condo', spaces: [{ ...defaultProgram('condo').spaces[0], ...patch }] });

describe('FEAT-28 catalogue', () => {
  test('5 types, valid entries, defaults pass validate', () => {
    assert.deepEqual(TYPES.slice().sort(), ['condo', 'hotel', 'mixed', 'office', 'retail']);
    for (const ty of TYPES) {
      assert.ok(CATALOGUE[ty].length >= 6);
      assert.equal(new Set(CATALOGUE[ty].map((c) => c.id)).size, CATALOGUE[ty].length);
      assert.deepEqual(errs(defaultProgram(ty), 4), [], ty);
      const all = normalise({ type: ty, spaces: CATALOGUE[ty].map((c) => buildSpace(c, 4)) });
      assert.deepEqual(errs(all, 4), [], ty + ' all');
      assert.ok(CATALOGUE[ty].every((c) => c.tag === 'A' && c.key === 'f28.sp.' + c.id));
    }
  });
  test('roof space sits on the top floor', () => assert.deepEqual(buildSpace(CATALOGUE.condo.find((c) => c.id === 'roof'), 30).floors.list, [29]));
});

describe('FEAT-28 validate', () => {
  const codes = (p, f) => errs(p, f).map((e) => e.field + ':' + e.code);
  test('good program has no errors', () => assert.deepEqual(errs(one({})), []));
  test('each rule', () => {
    assert.ok(codes(one({ qty: 0 })).includes('qty:qty'));
    assert.ok(codes(one({ qty: 201 })).includes('qty:qty'));
    assert.ok(codes(one({ qty: 1.5 })).includes('qty:qty'));
    assert.ok(codes(one({ areaM2: 1 })).includes('areaM2:area'));
    assert.ok(codes(one({ areaM2: 5001 })).includes('areaM2:area'));
    assert.ok(codes(one({ w: 0, d: 10 })).includes('w:w'));
    assert.ok(codes(one({ w: 10, d: 201 })).includes('d:d'));
    assert.ok(codes({ type: 'condo', spaces: [{ ...one({}).spaces[0], w: 10, d: 10, areaM2: 50 }] }).includes('areaM2:dims'));
    assert.deepEqual(errs(one({ w: 10, d: 10, areaM2: 100 })), []);
    assert.ok(codes(one({ floors: { mode: 'one', list: [24] } })).includes('floors:floors'));
    assert.ok(codes(one({ floors: { mode: 'some', list: [] } })).includes('floors:floors'));
    assert.ok(codes(raw({ adjacent: ['nope'] })).includes('adjacent:adjacent'));
    assert.ok(codes(raw({ adjacent: ['lobby'] })).includes('adjacent:adjacent')); // itself
    assert.ok(codes(one({ name: '' })).includes('name:name'));
    assert.ok(codes(one({ name: 'x'.repeat(41) })).includes('name:name'));
    assert.deepEqual(errs(one({ floors: { mode: 'all', list: [] } })), []);
  });
  test('floor limit follows the building', () => {
    const p = one({ floors: { mode: 'one', list: [10] } });
    assert.deepEqual(errs(p, 24), []); assert.ok(errs(p, 5).length);
  });
  test('max spaces', () => {
    let p = defaultProgram('office'); for (let i = 0; i < 45; i++) p = addCustom(p, { name: 'n' + i });
    assert.equal(p.spaces.length, MAX_SPACES); assert.deepEqual(errs(p), []);
    assert.ok(codes({ ...p, spaces: [...p.spaces, p.spaces[0]] }).includes('count:count'));
  });
});

describe('FEAT-28 program', () => {
  test('addCustom gives unique ids and keeps others', () => {
    let p = addCustom(defaultProgram('hotel'), { name: 'Sky bar', areaM2: 80 }); p = addCustom(p, { name: 'Bar 2' });
    const ids = p.spaces.filter((s) => s.custom).map((s) => s.id); assert.deepEqual(ids, ['custom-1', 'custom-2']);
  });
  test('switchType keeps custom spaces and drops dead adjacency', () => {
    const p = switchType(addCustom(defaultProgram('condo'), { name: 'Mine', adjacent: ['gym'] }), 'office');
    assert.equal(p.type, 'office'); assert.ok(p.spaces.some((s) => s.custom && s.name === 'Mine')); assert.deepEqual(errs(p), []);
  });
  test('spacesOnFloor one / some / all', () => {
    const p = normalise({ type: 'office', spaces: [
      { ...buildSpace(CATALOGUE.office[0]), id: 'a', floors: { mode: 'one', list: [0] } },
      { ...buildSpace(CATALOGUE.office[0]), id: 'b', floors: { mode: 'some', list: [1, 3, 4] } },
      { ...buildSpace(CATALOGUE.office[0]), id: 'c', floors: { mode: 'all', list: [] } }] });
    const at = (f) => spacesOnFloor(p, f).map((s) => s.id).join('');
    assert.equal(at(0), 'ac'); assert.equal(at(1), 'bc'); assert.equal(at(2), 'c'); assert.equal(at(4), 'bc');
  });
  test('floor list text (G = index 0, n = index n-1)', () => {
    assert.deepEqual(parseFloors('G, 3-5'), [0, 2, 3, 4]); assert.deepEqual(parseFloors('ground 2–3;7'), [0, 1, 2, 6]);
    assert.deepEqual(parseFloors('g-4'), [0, 1, 2, 3]); assert.deepEqual(parseFloors('1, ชั้นล่าง'), [0]);
    for (const b of ['', 'a', '5-3', '1,,x', '-1', '0', '2-G']) assert.equal(parseFloors(b), null, b);
    assert.equal(formatFloors([0, 2, 3, 4]), 'G, 3–5'); assert.equal(formatFloors([3, 4]), '4, 5'); assert.equal(formatFloors([0, 1, 2]), 'G–3');
    for (const l of [[0], [1, 5, 6, 7, 20], [0, 1]]) assert.deepEqual(parseFloors(formatFloors(l)), l);
  });
});

describe('FEAT-28 encode / decode', () => {
  test('round trip for every type and a custom Thai name', () => {
    for (const ty of TYPES) { const p = defaultProgram(ty); assert.deepEqual(decode(encode(p)), p, ty); }
    const p = addCustom(defaultProgram('mixed'), { name: 'ห้องสมุด ☕', areaM2: 33.5, w: 5, d: 6.7, floors: { mode: 'some', list: [2, 5] }, adjacent: ['gym'], daylight: true, frontage: true });
    assert.deepEqual(decode(encode(p)), p);
    assert.deepEqual(decode(encode({ type: 'hotel', spaces: [] })), { type: 'hotel', spaces: [] });
  });
  test('short and URL safe', () => {
    for (const ty of TYPES) { const e = encode(defaultProgram(ty)); assert.ok(e.length <= 1500, ty + ' ' + e.length); assert.match(e, /^[A-Za-z0-9*_.-]*$/); }
    const big = addCustom(addCustom(defaultProgram('condo'), { name: 'Library' }), { name: 'ร้านหนังสือ' }); assert.ok(encode(big).length <= 1500);
  });
  test('fuzz never throws and bad input gives valid defaults', () => {
    const good = encode(defaultProgram('hotel'));
    const rnd = (n) => Array.from({ length: n }, () => String.fromCharCode(Math.floor(Math.random() * 300))).join('');
    const inputs = ['', 'zzz', 'condo*x', 'hotel*lobby', '*', '**__', undefined, null, 5, {}, 'a'.repeat(30000), good.slice(0, 40), good.replace(/_/g, '-')];
    for (let i = 0; i < 400; i++) { inputs.push(rnd(i % 80)); const j = Math.floor(Math.random() * good.length); inputs.push(good.slice(0, j) + rnd(3) + good.slice(j + 2)); }
    for (const x of inputs) { const p = decode(x); assert.deepEqual(errs(p, 999), [], String(x).slice(0, 30)); }
    assert.deepEqual(decode('junk'), defaultProgram('condo')); assert.deepEqual(decode('office*bad'), defaultProgram('office'));
  });
});

describe('FEAT-28 texts', () => {
  test('en and th have the same keys, no empty text', () => {
    assert.deepEqual(Object.keys(en).sort(), Object.keys(th).sort());
    for (const v of [...Object.values(en), ...Object.values(th)]) assert.ok(v.length);
    for (const ty of TYPES) for (const c of CATALOGUE[ty]) assert.ok(c.key in en, c.key);
  });
  test('every t() key in the view exists', () => {
    const src = fs.readFileSync(new URL('../src/ui/views/program.js', import.meta.url), 'utf8');
    for (const [, k] of src.matchAll(/t\('(f28\.[\w.]*\w)'/g)) assert.ok(k in en, k);
    for (const c of ['name', 'qty', 'area', 'w', 'd', 'dims', 'floors', 'adjacent', 'count', 'id', 'shape', 'type']) assert.ok('f28.err.' + c in en, c);
    for (const s of ['any', 'rect', 'square', 'long']) assert.ok('f28.shape.' + s in en);
  });
});
