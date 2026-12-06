// FEAT-30: building look. Pure logic, texture cache key, SVG sketch bands, layer build with a facade, key parity.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { defaultFacade, resolveFacade, mergeFacade, textureKey, windowBands, designMesh, makeFrame, PALETTE, PRESETS } from '../src/scene/mesh.js';
import { buildGroup, disposeGroup } from '../src/scene/layer3d.js';
import { createStore, toInputs } from '../src/state/store.js';
import { toViewModel } from '../src/state/viewmodel.js';
import { compute } from '../src/engine/index.js';
import en from '../src/ui/lang/feat/f30.en.js';
import th from '../src/ui/lang/feat/f30.th.js';

test('FEAT-30: default look per design is concrete, 40 %, the design colour', () => {
  for (const k of ['A', 'B', 'C']) { const d = defaultFacade(k); assert.equal(d.material, 'concrete'); assert.equal(d.windowPct, 40); assert.match(d.colour, /^#[0-9a-f]{6}$/i); }
  assert.deepEqual(resolveFacade(undefined, 'B', '#123456'), { material: 'concrete', colour: '#123456', windowPct: 40 });
  assert.deepEqual(resolveFacade({ A: { material: 'x', colour: 'red', windowPct: 999 } }, 'A', '#abcdef'), { material: 'concrete', colour: '#abcdef', windowPct: 80 });
  assert.equal(resolveFacade({ A: { windowPct: 1 } }, 'A', '#000000').windowPct, 10);
});

test('FEAT-30: merge keeps other designs; reset drops only the selected design', () => {
  let s = mergeFacade(undefined, 'A', { material: 'brick' });
  s = mergeFacade(s, 'A', { windowPct: 60 }); s = mergeFacade(s, 'B', { colour: '#7D8790' });
  assert.deepEqual(s, { A: { material: 'brick', windowPct: 60 }, B: { colour: '#7D8790' } });
  assert.deepEqual(mergeFacade(s, 'A', null), { B: { colour: '#7D8790' } });
});

test('FEAT-30: texture key depends on material and window share only; bands sit in the middle of each floor', () => {
  assert.equal(textureKey({ material: 'glass', windowPct: 40 }), textureKey({ material: 'glass', windowPct: 40, colour: '#fff' }));
  assert.notEqual(textureKey({ material: 'glass', windowPct: 40 }), textureKey({ material: 'brick', windowPct: 40 }));
  const b = windowBands(0, 10.5, 3, 40);
  assert.equal(b.length, 3); assert.ok(Math.abs(b[1][0] - (3.5 + 1.05)) < 1e-9 && Math.abs(b[1][1] - b[1][0] - 1.4) < 1e-9);
  assert.deepEqual(windowBands(0, 0, 3, 40), []);
  assert.equal(PALETTE.length, 6);
});

const vm = () => { const st = createStore().get(), r = compute(toInputs(st)); return { c: toViewModel(r, { ...st, step: 5, result: r }), f: makeFrame(r.site.origin) }; };

test('FEAT-30: design mesh has UVs, one pair per vertex; a layer build with a facade stays flat over 100 rebuilds', () => {
  const { c, f } = vm(), d = designMesh(c.opts.A, f);
  assert.equal(d.tris.uv.length / 2, d.tris.pos.length / 3);
  const tex = new T.Texture(), tally = { geometries: 0, materials: 0 }, cols = { env: '#52796F', far: '#3F6158', a: '#5C9EAD', b: '#B5654B', c: '#7A6AA8', line: '#1E242B' };
  const fx = { f: resolveFacade({ A: { material: 'glass', colour: '#7D8790' } }, 'A', cols.a), map: tex };
  let g = buildGroup(T, { env: null, design: d }, cols, 'A', tally, fx);
  const peak = { ...tally };
  for (let i = 0; i < 100; i++) { disposeGroup(g, tally); g = buildGroup(T, { env: null, design: d }, cols, 'A', tally, fx); }
  assert.deepEqual(tally, peak);
  const m = g.children[0].material; assert.equal(m.map, tex); assert.equal(m.transparent, true); assert.equal(m.opacity, PRESETS.glass.opacity);
  assert.ok(g.children[0].geometry.getAttribute('uv'));
});

test('FEAT-30: the SVG sketch draws window bands in the chosen colour', async () => {
  globalThis.Node = class {};
  const mk = (tag) => Object.assign(new globalThis.Node(), { tag, attrs: {}, kids: [], style: { setProperty(k, v) { this.v = (this.v ?? '') + k + ':' + v + ';'; } },
    setAttribute(k, v) { this.attrs[k] = v; }, append(...k) { this.kids.push(...k); }, addEventListener() {}, replaceChildren(...k) { this.kids = k; } });
  globalThis.document = { createElementNS: (_, t) => mk(t), createElement: mk, createTextNode: (x) => x };
  const { render } = await import('../src/ui/render/iso3d.js');
  const { c } = vm(), svg = Object.assign(mk('svg'), { clientWidth: 800, clientHeight: 600 }), st = { ...createStore().get(), step: 5, opt: 'A', facade: { A: { colour: '#7D8790', windowPct: 50 } } };
  const all = (n) => [n, ...(n.kids ?? []).flatMap((k) => (typeof k === 'object' ? all(k) : []))];
  render(svg, st, c);
  const bands = all(svg).filter((n) => n.attrs?.class === 'win-band'), polys = all(svg).filter((n) => n.tag === 'polygon');
  assert.ok(bands.length > 0 && bands[0].attrs.d.startsWith('M'));
  assert.ok(polys.some((p) => (p.style.v ?? '').includes('#7D8790')), 'wall colour used');
  render(svg, { ...st, facade: undefined }, c);
  assert.ok(all(svg).some((n) => n.attrs?.class === 'win-band'), 'default 40 % still draws bands');
});

test('FEAT-30: f30 keys match in en and th, and the panel uses only known keys', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(th).sort());
  const src = readFileSync('src/ui/views/facade.js', 'utf8'), used = [...src.matchAll(/t\('([\w.]+)'/g)].map((m) => m[1]);
  for (const k of used.filter((x) => !x.endsWith('.'))) assert.ok(en[k], k);
  for (const m of ['concrete', 'glass', 'brick', 'metal', 'stone']) assert.ok(en['fx.m.' + m] && th['fx.m.' + m]);
});
