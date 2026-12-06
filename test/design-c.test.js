// FEAT-17: design C, twin towers.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnvelopes } from '../src/engine/envelope.js';
import { buildDesigns } from '../src/engine/designs/index.js';
import { checkAll } from '../src/engine/designs/check.js';
import { clip } from '../src/engine/geo/clip.js';
import { multiArea } from '../src/engine/geo/polygon.js';
import { GAP } from '../src/engine/designs/twin.js';

const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const base = (o = {}) => ({ ring: rect(40, 60), roadEdges: [0], rowM: 30, continuous: true, bonusPct: 0, f2f: 3, groundF2f: 4.5, parapet: 1.2, ...o });
const run = (o = {}, type = 'condo') => { const c = base(o), env = buildEnvelopes(c), ctx = { ...c, type, intent: {} }; return { env, ctx, r: buildDesigns(env, ctx) }; };
const dist = (a, b) => { // smallest distance between two convex rect vertex sets (rect gap is edge to edge)
  let m = Infinity;
  for (const p of a) for (let i = 0; i < b.length; i++) {
    const q = b[i], s = b[(i + 1) % b.length], dx = s[0] - q[0], dy = s[1] - q[1], t = Math.max(0, Math.min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / (dx * dx + dy * dy)));
    m = Math.min(m, Math.hypot(p[0] - q[0] - t * dx, p[1] - q[1] - t * dy));
  }
  return m;
};

describe('FEAT-17 design C (twin towers)', () => {
  it('demo plot: C exists, has two masses on every tower floor, and the gap is at least the legal gap', () => {
    const { r } = run(), c = r.designs.find((d) => d.key === 'C');
    assert.deepEqual(r.designs.map((d) => d.key), ['A', 'B', 'C']);
    assert.equal(c.name, 'Twin towers');
    assert.equal(c.footprint.length, 2);
    for (const f of c.floors.filter((x) => x.index >= 0)) assert.equal(f.plate.length, 2);
    assert.ok(dist(c.footprint[0][0], c.footprint[1][0]) >= GAP - 1e-6 && dist(c.footprint[1][0], c.footprint[0][0]) >= GAP - 1e-6);
    assert.equal(multiArea(clip('intersection', [c.footprint[0]], [c.footprint[1]])), 0);
    assert.ok(c.notes.some((n) => n.code === 'C_TWIN'));
  });
  it('demo plot, all building types: every check passes', () => {
    for (const type of ['condo', 'office', 'hotel']) {
      const { r, env, ctx } = run({}, type), c = r.designs.find((d) => d.key === 'C');
      if (!c) continue;
      const [d] = checkAll([c], env, ctx);
      assert.ok(d.checks.every((x) => x.pass !== false), `${type}: ${d.checks.filter((x) => x.pass === false).map((x) => x.ruleId)}`);
    }
    const { r, env, ctx } = run(), [d] = checkAll([r.designs.find((x) => x.key === 'C')], env, ctx);
    assert.ok(d.checks.length > 0 && d.checks.every((x) => x.pass !== false));
  });
  it('rotated plot: C still passes the checks', () => {
    const { r, env, ctx } = run({ ring: rect(60, 40) }), c = r.designs.find((d) => d.key === 'C');
    assert.ok(c);
    assert.ok(checkAll([c], env, ctx)[0].checks.every((x) => x.pass !== false));
  });
  it('tiny plot: C is missing and the reason is a warning', () => {
    const { r } = run({ ring: rect(14, 20), rowM: 12 });
    assert.ok(!r.designs.some((d) => d.key === 'C'));
    assert.ok(r.warnings.some((w) => w.code === 'NO_DESIGN_C' && /Two towers/.test(w.text)));
  });
});
