// FEAT-20: unit sequence and a render smoke test (layout tests moved to layout.test.js, FEAT-29) with a stub DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, toInputs } from '../src/state/store.js';
import { toViewModel } from '../src/state/viewmodel.js';
import { compute } from '../src/engine/index.js';
import { sequence } from '../src/ui/render/plan2d.js';

const MIX = { studio: 20, one: 50, two: 30 };

test('FEAT-20: the unit sequence follows the mix', () => {
  assert.equal(sequence({ intent: { type: 'condo', mix: MIX } }, 10).filter((k) => k === 'one').length, 5);
});

test('FEAT-20: the plan view draws homes for floors 2 to 24 (stub DOM)', async () => {
  class El { constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.style = { setProperty() {} }; } setAttribute(k, v) { this.attrs[k] = v; } append(...k) { this.kids.push(...k); } replaceChildren(...k) { this.kids = k; } addEventListener() {} get clientWidth() { return 800; } get clientHeight() { return 500; } }
  Object.assign(globalThis, { Node: El, document: { createElementNS: (_n, tag) => new El(tag), createTextNode: (x) => new El('#' + x) } });
  const { render } = await import('../src/ui/render/plan2d.js');
  const st = { ...createStore().get(), step: 5, view: 'plan', floor: null }, r = compute(toInputs(st)), c = toViewModel(r, { ...st, result: r }), svg = new El('svg');
  render(svg, st, c); const t0 = performance.now(); render(svg, st, c); const ms = performance.now() - t0;
  const count = (e, tag) => (e.tag === tag ? 1 : 0) + (e.kids || []).reduce((n, k) => n + count(k, tag), 0);
  assert.ok(count(svg, 'path') >= 16, 'unit outlines are drawn');
  assert.ok(ms < 100, `render took ${ms.toFixed(1)} ms`);
});
