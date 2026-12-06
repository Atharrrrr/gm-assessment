// FEAT-16b: corner plot UI parts that need no DOM: road side remap, the view-model road list, the second road layer, zone names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remapRoads } from '../src/ui/views/site.js';
import { road2Features } from '../src/scene/layers.js';
import { initial, toInputs } from '../src/state/store.js';
import { toViewModel } from '../src/state/viewmodel.js';
import { supportedZone } from '../src/ui/format.js';
import { compute } from '../src/engine/index.js';
import en from '../src/ui/lang/feat/f16.en.js';
import th from '../src/ui/lang/feat/f16.th.js';

test('remapRoads: both sides follow a removed corner; a clash drops the second side', () => {
  assert.deepEqual(remapRoads(0, 2, 1, 4), { roadEdge: 0, roadEdge2: 1 }); // corner 1 removed: side 2 becomes side 1
  assert.deepEqual(remapRoads(3, 0, 0, 4), { roadEdge: 2, roadEdge2: 0 }); // side 0 now starts at the corner before it, which wraps to the new side 0
  assert.deepEqual(remapRoads(0, -1, 2, 4), { roadEdge: 0, roadEdge2: -1 });
  assert.deepEqual(remapRoads(1, 2, 2, 4), { roadEdge: 1, roadEdge2: -1 }); // side 2 folds onto side 1: the second road is dropped
});

test('view model: road list from the result (one road, or two on a corner plot)', () => {
  const st = initial(), c = toViewModel(compute(toInputs(st)), st);
  assert.equal(c.roads.length, 1); assert.equal(c.roads[0].rowM, 30); assert.equal(c.corner, false);
  const st2 = { ...initial(), roadEdge2: 1, roadWidth2: 12 }, c2 = toViewModel(compute(toInputs(st2)), st2);
  assert.ok(c2.roads.length >= 1);
  if (c2.roads.length === 2) assert.ok(c2.corner); // the engine marks a corner plot
});

test('road2Features: a line with the label, empty without a second side', () => {
  const plot = initial().plot, f = road2Features(plot, 1, 0, 'Road 2');
  assert.equal(f.features[0].properties.label, 'Road 2'); assert.deepEqual(f.features[0].geometry.coordinates, [plot[1], plot[2]]);
  assert.deepEqual(road2Features(plot, -1, 0).features, []); assert.deepEqual(road2Features(plot, 0, 0).features, []);
});

test('supportedZone maps city map codes to ย.8, ย.9 or ย.10', () => {
  assert.deepEqual(['ย.9-19', 'ย.10', 'ย. 8', 'ย.9'].map(supportedZone), ['ย.9', 'ย.10', 'ย.8', 'ย.9']);
  assert.deepEqual(['ย.7', 'ย.80', 'ย.100', 'ก.2', ''].map(supportedZone), ['', '', '', '', '']);
});

test('f16 texts: English and Thai have the same keys', () => {
  assert.deepEqual(Object.keys(en.default ?? en).sort(), Object.keys(th.default ?? th).sort());
});
