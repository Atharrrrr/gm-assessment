// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { hideFilter, setBuildingsHidden } from '../src/scene/hide.js';

const ring = /** @type {[number, number][]} */ ([[100, 13], [100.001, 13], [100.001, 13.001]]);
const orig = ['!', ['has', 'hide_3d']];

test('FEAT-16 filter is the original combined with the plot test, ring closed', () => {
  const f = hideFilter(orig, ring);
  assert.equal(f[0], 'all'); assert.deepEqual(f[1], orig);
  assert.equal(f[2][0], '>'); assert.equal(f[2][2], 0);
  const c = f[2][1][1].coordinates[0];
  assert.equal(c.length, 4); assert.deepEqual(c[0], c[3]);
  assert.equal(hideFilter(orig, [...ring, ring[0]])[2][1][1].coordinates[0].length, 4); // closed input is not closed twice
});
test('FEAT-16 null original gives the bare plot test; a too-small plot gives the original back', () => {
  assert.equal(hideFilter(null, ring)[0], '>');
  assert.equal(hideFilter(orig, ring.slice(0, 2)), orig);
  assert.equal(hideFilter(undefined, []), null);
});
test('FEAT-16 restore gives back the exact original filter, per layer, and skips repeat work', () => {
  const layers = [{ id: 'a', type: 'fill-extrusion', 'source-layer': 'building', filter: orig }, { id: 'b', type: 'fill-extrusion', 'source-layer': 'building' },
    { id: 'c', type: 'fill', 'source-layer': 'building', filter: ['has', 'x'] }];
  /** @type {Record<string, any>} */ const set = {}; let calls = 0;
  const map = /** @type {any} */ ({ getStyle: () => ({ layers }), setFilter: (/** @type {string} */ id, /** @type {any} */ f) => { set[id] = f; calls++; } });
  setBuildingsHidden(map, ring);
  assert.equal(set.a[0], 'all'); assert.equal(set.b[0], '>'); assert.ok(!('c' in set));
  setBuildingsHidden(map, ring); assert.equal(calls, 2);
  layers[0].filter = set.a; // the layer now carries our filter; the saved original must still win
  setBuildingsHidden(map, null);
  assert.equal(set.a, orig); assert.equal(set.b, null);
});
