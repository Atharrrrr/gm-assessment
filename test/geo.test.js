// FEAT-06: geometry core, hand-computed cases (planning file 04 section 11).
// Rotation tolerance is 2e-5, not 1e-6: the 1 mm snap grid limits repeatability.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeProjection, centroidLngLat } from '../src/engine/geo/project.js';
import { multiArea, ringArea, signedArea, perimeter, snap, segDist, minDistToSegment } from '../src/engine/geo/polygon.js';
import { validatePlot } from '../src/engine/geo/validate.js';
import { capsule, insetPerEdge, erode, opening } from '../src/engine/geo/capsule.js';
import { roadLine, clipByDistance } from '../src/engine/geo/plane.js';

const near = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg ?? ''} got ${a}, want ${b}`);
const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const L = [[0, 0], [60, 0], [60, 20], [20, 20], [20, 60], [0, 60]];
const U = [[0, 0], [60, 0], [60, 60], [40, 60], [40, 20], [20, 20], [20, 60], [0, 60]];
const DUMBBELL = [[0, 0], [30, 0], [30, 10], [50, 10], [50, 0], [80, 0], [80, 30], [50, 30], [50, 20], [30, 20], [30, 30], [0, 30]];
const inset = (r, d) => insetPerEdge(r, r.map(() => d));
const rot = (r, deg, dx, dy) => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return r.map(([x, y]) => [x * c - y * s + dx, x * s + y * c + dy]);
};
const DEMO = [100.5851, 13.7197];

describe('FEAT-06 geometry projection and polygon helpers', () => {
  it('round trip and scale', () => {
    const p = makeProjection(DEMO);
    const q = [DEMO[0] + 0.004, DEMO[1] - 0.003];
    const back = p.toLngLat(p.toXY(q));
    assert.ok(Math.abs(back[0] - q[0]) < 1e-12 && Math.abs(back[1] - q[1]) < 1e-12);
    const xy = [300, -400];
    const rt = p.toXY(p.toLngLat(xy));
    assert.ok(Math.hypot(rt[0] - 300, rt[1] + 400) < 1e-3);
    const east = p.toLngLat([100, 0]);
    near(p.toXY(east)[0], 100, 1e-9);
    // 100 m east is 100 m on the ground: length of 1 degree of longitude at 13.7197 N is 108,2xx m
    assert.ok(Math.abs(p.toXY([DEMO[0] + 1, DEMO[1]])[0] - 108220) < 100);
  });
  it('centroid, areas, perimeter, snap, distances', () => {
    assert.deepEqual(centroidLngLat([[0, 0], [2, 0], [2, 2], [0, 2]]), [1, 1]);
    assert.equal(signedArea(rect(40, 50)), 2000);
    assert.equal(signedArea(rect(40, 50).reverse()), -2000);
    assert.equal(ringArea(rect(40, 50).reverse()), 2000);
    assert.equal(perimeter(rect(40, 50)), 180);
    assert.equal(multiArea([[rect(10, 10), [[2, 2], [2, 4], [4, 4], [4, 2]]]]), 96);
    assert.deepEqual(snap([1.00049, 2.0005]), [1, 2.001]);
    assert.equal(segDist([5, 3], [0, 0], [10, 0]), 3);
    assert.equal(segDist([-3, 4], [0, 0], [10, 0]), 5);
    assert.equal(minDistToSegment([[rect(10, 10)]], [20, 0], [20, 10]), 10);
    assert.equal(minDistToSegment([[rect(10, 10)]], [5, -5], [5, 5]), 0);
    assert.equal(minDistToSegment([[rect(10, 10)]], [12, 12], [14, 12]), Math.hypot(2, 2));
  });
});

describe('FEAT-06 geometry setbacks (capsule method)', () => {
  it('capsule contains the true capsule and has straight sides at r', () => {
    const c = capsule([0, 0], [10, 0], 6);
    assert.equal(c.length, 32);
    assert.ok(signedArea(c) > 0);
    near(ringArea(c), 10 * 12 + Math.PI * 36, 0.01);
    assert.ok(ringArea(c) >= 10 * 12 + Math.PI * 36);
    assert.deepEqual(capsule([0, 0], [1, 0], 0), []);
  });
  it('rectangle 40 x 50 inset 6 m = 28 x 38', () => {
    near(multiArea(inset(rect(40, 50), 6)), 1064, 0.001);
  });
  it('per-edge distances: road 2 m, others 6 m', () => {
    near(multiArea(insetPerEdge(rect(40, 50), [2, 6, 6, 6])), 28 * 42, 0.001);
  });
  it('L-shape keeps the far arm (half-plane method would lose it)', () => {
    const b = inset(L, 6);
    // corner square [6,20]^2 minus a quarter disc (r 6) at the reflex corner, plus two 34 x 8 arms
    near(multiArea(b), 196 - 9 * Math.PI + 2 * 272, 0.002);
    assert.equal(b.length, 1);
    const xs = b[0][0].map((p) => p[0]), ys = b[0][0].map((p) => p[1]);
    assert.ok(Math.max(...xs) > 53 && Math.max(...ys) > 53, 'both far arms survive');
  });
  it('U-shape', () => near(multiArea(inset(U, 6)), 2 * (196 - 9 * Math.PI) + 160 + 2 * 272, 0.002));
  it('right triangle 60-80-100', () => near(multiArea(inset([[0, 0], [60, 0], [0, 80]], 6)), 1176, 0.001));
  it('neck splits B into 2 polygons', () => {
    const b = inset(DUMBBELL, 6);
    assert.equal(b.length, 2);
    // two 18 x 18 squares plus a lobe of 7.953 m2 each where the neck opens (60 - quarter discs, lens 9.003/2)
    near(multiArea(b), 648 + 2 * 7.953, 0.002);
  });
  it('setbacks that remove everything give []', () => {
    assert.deepEqual(inset(rect(10, 10), 6), []);
    assert.deepEqual(insetPerEdge([[0, 0], [1, 1]], [1, 1]), []);
    assert.deepEqual(insetPerEdge(rect(40, 50), [6]), []);
    assert.deepEqual(insetPerEdge(rect(40, 50), [6, 6, NaN, 6]), []);
    near(multiArea(insetPerEdge(rect(40, 50), [0, 0, -1, 0])), 2000, 1e-9);
  });
  it('a hole appears when the plot has a courtyard-like inset ring', () => {
    const b = erode([[rect(100, 100), rect(100, 100).map(([x, y]) => [x * 0.2 + 40, y * 0.2 + 40]).reverse()]], 5);
    assert.equal(b.length, 1);
    assert.equal(b[0].length, 2);
    assert.ok(signedArea(b[0][0]) > 0 && signedArea(b[0][1]) < 0);
  });
  it('result is never closer to an edge than dist (no tolerance)', () => {
    let seed = 11;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let k = 0; k < 100; k++) {
      const n = 5 + Math.floor(rnd() * 8);
      const ring = Array.from({ length: n }, (_, i) => {
        const t = (2 * Math.PI * (i + 0.8 * rnd())) / n, r = 25 + 55 * rnd();
        return [r * Math.cos(t), r * Math.sin(t)];
      });
      const dist = ring.map(() => 1 + 7 * rnd());
      const res = insetPerEdge(ring, dist);
      ring.forEach((a, i) => assert.ok(minDistToSegment(res, a, ring[(i + 1) % n]) >= dist[i], `plot ${k} edge ${i}`));
    }
  });
  it('invariant under rotation, translation and start vertex', () => {
    const base = multiArea(inset(L, 6));
    for (const deg of [37, 90, 211]) {
      const r = rot(L, deg, 1234.5, -987.6);
      near(multiArea(inset(r.slice(2).concat(r.slice(0, 2)), 6)), base, 2e-5, `deg ${deg}`);
    }
  });
});

describe('FEAT-06 geometry validation', () => {
  const proj = makeProjection(DEMO);
  const ll = (xy) => xy.map((p) => proj.toLngLat(p));
  const circle = (n, r) => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);

  it('accepts a rectangle: area, origin, ring', () => {
    const v = validatePlot(ll(rect(40, 50)));
    assert.equal(v.ok, true);
    near(v.area, 2000, 1e-6);
    assert.equal(v.ring.length, 4);
    assert.deepEqual(v.edgeSrc, [0, 1, 2, 3]);
  });
  it('error codes', () => {
    assert.equal(validatePlot(ll([[0, 0], [10, 0], [0, 10], [10, 10]])).code, 'SELF_INTERSECTION');
    assert.equal(validatePlot(ll([[0, 0], [10, 0]])).code, 'TOO_FEW_VERTICES');
    assert.equal(validatePlot(ll(circle(61, 100))).code, 'TOO_MANY_VERTICES');
    assert.equal(validatePlot(ll(rect(5, 5))).code, 'AREA_TOO_SMALL');
    assert.equal(validatePlot(ll(rect(300, 300))).code, 'AREA_TOO_LARGE');
    assert.equal(validatePlot([[100, 13], [NaN, 13.1], [100.1, 13]]).code, 'BAD_COORDINATE');
    assert.equal(validatePlot(null).ok, false);
    assert.equal(validatePlot(ll(circle(60, 100))).ok, true);
  });
  it('merges duplicates and a closing vertex', () => {
    const a = ll(rect(40, 50));
    const v = validatePlot([a[0], a[1], a[1], a[2], a[3], a[0]]);
    assert.equal(v.ok, true);
    assert.equal(v.ring.length, 4);
    assert.deepEqual(v.edgeSrc.length, 4);
  });
  it('short edge merged with a warning', () => {
    const v = validatePlot(ll([[0, 0], [40, 0], [40, 0.3], [40, 50], [0, 50]].map(([x, y]) => [x, y])));
    assert.equal(v.ok, true);
    assert.equal(v.ring.length, 4);
    assert.equal(v.warnings[0].code, 'SHORT_EDGE');
  });
  it('collinear vertex merged only when both edges have the same kind', () => {
    const pts = ll([[0, 0], [20, 0], [40, 0], [40, 30], [0, 30]]);
    assert.equal(validatePlot(pts).ring.length, 4);
    assert.equal(validatePlot(pts, ['road', 'neighbour', 'neighbour', 'neighbour', 'neighbour']).ring.length, 5);
    assert.equal(validatePlot(pts, ['road', 'road', 'neighbour', 'neighbour', 'neighbour']).ring.length, 4);
  });
  it('clockwise input becomes CCW and edgeSrc maps the old edges', () => {
    const v = validatePlot(ll([[0, 0], [0, 30], [40, 30], [40, 0]]));
    assert.equal(v.ok, true);
    assert.ok(signedArea(v.ring) > 0);
    assert.deepEqual(v.edgeSrc, [2, 1, 0, 3]);
    // new edge 0 is the old edge 2 (right side, x = 40)
    near(v.ring[0][0] - v.ring[1][0], 0, 1);
    assert.ok(Math.abs(v.ring[0][0] - v.ring[1][0]) < 1e-6);
    near(validatePlot(ll([[0, 0], [40, 0], [40, 30], [0, 30]])).area, v.area, 1e-9);
  });
  it('area limits at the border', () => {
    const sq = (a) => ll(rect(Math.sqrt(a), Math.sqrt(a)));
    assert.equal(validatePlot(sq(99.9)).code, 'AREA_TOO_SMALL');
    assert.equal(validatePlot(sq(100.1)).ok, true);
    assert.equal(validatePlot(sq(49999)).ok, true);
    assert.equal(validatePlot(sq(50001)).code, 'AREA_TOO_LARGE');
  });
  it('same area when rotated 37 and 90 degrees', () => {
    for (const deg of [37, 90]) near(validatePlot(ll(rot(L, deg, 50, -20))).area, 2000, 1e-4);
  });
  it('concave star is accepted', () => {
    const star = Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 ? 20 : 50, t = (Math.PI * i) / 5;
      return [r * Math.cos(t), r * Math.sin(t)];
    });
    assert.equal(validatePlot(ll(star)).ok, true);
  });
  it('sparse arrays, long input and odd kinds do not throw', () => {
    assert.equal(validatePlot(new Array(3)).code, 'BAD_COORDINATE');
    assert.equal(validatePlot([[100, 13], , [100.1, 13.1]]).code, 'BAD_COORDINATE');
    assert.equal(validatePlot(new Array(501).fill([100, 13])).code, 'TOO_MANY_VERTICES');
    for (const k of ['abc', 5, null, {}, []]) assert.equal(typeof validatePlot(ll(rect(40, 30)), k).ok, 'boolean');
  });
  it('a small turn on long edges is not merged as collinear', () => {
    const v = validatePlot(ll([[0, 0], [100, 0.4], [200, 0], [200, 100], [0, 100]]));
    assert.equal(v.ring.length, 5);
  });
  it('never throws on 200 junk inputs', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const junk = [NaN, new Array(2), Infinity, null, undefined, 'x', 1e308, -500];
    for (let k = 0; k < 200; k++) {
      const n = Math.floor(rnd() * 70);
      const pts = Array.from({ length: n }, () =>
        rnd() < 0.05 ? junk[Math.floor(rnd() * junk.length)] : [100.58 + rnd() * 0.002, 13.72 + rnd() * 0.002]);
      const kinds = rnd() < 0.5 ? Array.from({ length: n }, () => (rnd() < 0.5 ? 'road' : 'neighbour')) : undefined;
      const v = validatePlot(pts, kinds);
      assert.equal(typeof v.ok, 'boolean');
    }
  });
});

describe('FEAT-06 geometry road line and distance strips', () => {
  const sq = rect(40, 40);
  it('d at the road edge = ROW, d at the far side = ROW + depth', () => {
    const line = roadLine(sq, 0, 10);
    const d = ([x, y]) => line.nx * x + line.ny * y + line.c;
    near(d([20, 0]), 10, 1e-12);
    near(d([20, 40]), 50, 1e-12);
    near(d([0, 17]), 27, 1e-12);
  });
  it('works for a non-axis road edge and the closing edge', () => {
    const line = roadLine(sq, 3, 8); // left edge (0,40)->(0,0), outward is -x
    near(line.nx * 40 + line.ny * 5 + line.c, 48, 1e-12);
  });
  it('clipByDistance areas', () => {
    const line = roadLine(sq, 0, 10);
    near(multiArea(clipByDistance([[sq]], line, 30)), 40 * 20, 1e-9);
    near(multiArea(clipByDistance([[sq]], line, 20, 30)), 40 * 10, 1e-9);
    near(multiArea(clipByDistance([[sq]], line, 0)), 1600, 1e-9);
    assert.deepEqual(clipByDistance([[sq]], line, 60), []);
    assert.deepEqual(clipByDistance([[sq]], line, 30, 20), []);
  });
});

describe('FEAT-06 geometry erode and opening', () => {
  it('8 m sliver vanishes under opening(10)', () => assert.deepEqual(opening([[rect(8, 200)]], 10), []));
  it('20 m wide strip stays within 0.5 %', () => {
    const o = opening([[rect(20, 400)]], 10);
    near(multiArea(o), 8000, 0.005);
    assert.ok(multiArea(o) <= 8000 + 1e-6);
  });
  it('erode a rectangle', () => near(multiArea(erode([[rect(40, 50)]], 6)), 28 * 38, 0.001));
  it('erode of an empty input is []', () => assert.deepEqual(erode([], 3), []));
});

describe('FEAT-06 geometry performance', () => {
  it('insetPerEdge on a 60-vertex near-circle, median of 20 runs', () => {
    const ring = Array.from({ length: 60 }, (_, i) => [80 * Math.cos((2 * Math.PI * i) / 60), 80 * Math.sin((2 * Math.PI * i) / 60)]);
    const d = ring.map(() => 6);
    insetPerEdge(ring, d);
    const t = [];
    for (let i = 0; i < 20; i++) { const s = performance.now(); insetPerEdge(ring, d); t.push(performance.now() - s); }
    t.sort((a, b) => a - b);
    console.log(`insetPerEdge 60-gon median ${t[10].toFixed(2)} ms`);
    assert.ok(t[10] < 40);
    near(multiArea(insetPerEdge(ring, d)), Math.PI * 74 * 74, 0.01);
  });
});
