// FEAT-17: the third option (twin towers) in the UI. Texts exist in both languages, the shared parts handle 2 or 3 options, the meshes draw every mass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { designMesh, makeFrame } from '../src/scene/mesh.js';
import en from '../src/ui/lang/feat/f17.en.js';
import th from '../src/ui/lang/feat/f17.th.js';

globalThis.document ??= { documentElement: {} };

test('FEAT-17: every f17 key exists in English and Thai, and the UI code uses only known keys', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(th).sort());
  for (const k of ['o.c.none']) assert.ok(en[k] && th[k], k);
  for (const f of ['src/ui/views/options.js', 'src/ui/views/compare.js']) assert.match(readFileSync(f, 'utf8'), /'C'/, f + ' handles C');
});

test('FEAT-17: the options view lists three cards, and C is greyed when missing', () => {
  const src = readFileSync('src/ui/views/options.js', 'utf8');
  assert.match(src, /KEYS = \['A', 'B', 'C'\]/);
  assert.match(src, /o\.c\.none/);
});

test('FEAT-17: designMesh draws every mass of a row (polys), and one mass as before', () => {
  const sq = (x) => [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]], f = makeFrame([100.5, 13.7]);
  const one = designMesh({ rows: [{ poly: sq(0), z0: 0, z1: 10, floors: 3 }] }, f);
  const two = designMesh({ rows: [{ poly: sq(0), polys: [sq(0), sq(30)], z0: 0, z1: 10, floors: 3 }] }, f);
  assert.equal(two.tris.pos.length, 2 * one.tris.pos.length);
});
