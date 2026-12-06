// FEAT-21 / FEAT-22: home page demo user, tour stops and text keys.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../src/ui/lang/feat/f21.en.js';
import th from '../src/ui/lang/feat/f21.th.js';
import { validate, demoUser, saveDemoUser, forgetDemoUser } from '../src/ui/views/home.js';
import { STOPS } from '../src/ui/tour.js';

const stub = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), m }; };

describe('FEAT-21 home', () => {
  test('f21 en and th have the same keys, with no empty text', () => {
    assert.deepEqual(Object.keys(en).sort(), Object.keys(th).sort());
    for (const [k, v] of Object.entries({ ...en, ...th })) assert.ok(v.trim(), k);
  });
  test('every literal t() key in home.js and tour.js exists, and the built keys exist', () => {
    for (const f of ['../src/ui/views/home.js', '../src/ui/tour.js']) {
      for (const [, k] of readFileSync(new URL(f, import.meta.url), 'utf8').matchAll(/\bt\('([\w.]+)'/g)) assert.ok(k in en, k);
    }
    for (let i = 1; i <= 5; i++) assert.ok(`home.flow.${i}.t` in en && `home.flow.${i}.d` in en);
    for (let i = 1; i <= 6; i++) assert.ok(`tour.${i}.t` in en && `tour.${i}.d` in en);
  });
  test('validation', () => {
    assert.deepEqual(validate('Ann', 'ann@example.com'), {});
    assert.equal(validate('  ', 'ann@example.com').name, 'home.name.err');
    for (const bad of ['', 'ann', 'ann@', 'a b@c.d', 'ann@x']) assert.equal(validate('Ann', bad).email, 'home.email.err', bad);
    assert.equal(validate('x'.repeat(81), 'a@b.co').name, 'home.name.err');
  });
  test('save, read and forget use localStorage only', () => {
    const st = stub();
    assert.equal(demoUser(st), null);
    assert.equal(saveDemoUser('Ann', 'bad', st), null);
    assert.equal(st.m.size, 0);
    const u = saveDemoUser('  Ann  ', ' ann@example.com ', st);
    assert.equal(u?.name, 'Ann'); assert.equal(u?.email, 'ann@example.com'); assert.ok(!isNaN(Date.parse(u?.savedAt ?? '')));
    assert.deepEqual(demoUser(st), u);
    assert.deepEqual([...st.m.keys()], ['dina.demoUser']);
    forgetDemoUser(st);
    assert.equal(demoUser(st), null);
  });
  test('bad stored data and blocked storage do not throw', () => {
    const st = stub(); st.setItem('dina.demoUser', '{oops');
    assert.equal(demoUser(st), null);
    const blocked = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
    assert.equal(demoUser(blocked), null); assert.equal(saveDemoUser('Ann', 'a@b.co', blocked), null); forgetDemoUser(blocked);
  });
});

describe('FEAT-22 tour', () => {
  test('6 stops, each with a valid step and view', () => {
    assert.equal(STOPS.length, 6);
    for (const s of STOPS) { assert.ok(Number.isInteger(s.step) && s.step >= 1 && s.step <= 6); assert.ok(['map', '3d', 'plan'].includes(s.view)); }
    assert.ok(STOPS.every((s) => s.view !== 'plan' || s.step >= 5), 'plan view needs step 5 or 6');
    assert.ok(STOPS.every((s) => s.view === 'map' || s.step >= 3), '3D needs step 3 or more');
  });
});

test('FEAT-22: the tour sample plot is a valid 2,400 m² rectangle (the tour text says so)', async () => {
  const { TOUR_PLOT } = await import('../src/ui/tour.js');
  const { makeProjection } = await import('../src/engine/geo/project.js');
  const { toXY } = makeProjection(TOUR_PLOT[0]), q = TOUR_PLOT.map((p) => toXY(p));
  const a = Math.abs(q.reduce((s, v, i) => { const w = q[(i + 1) % q.length]; return s + v[0] * w[1] - w[0] * v[1]; }, 0) / 2);
  assert.ok(Math.abs(a - 2400) < 15, String(a));
});
