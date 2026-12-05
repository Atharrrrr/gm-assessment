// FEAT-03 / FEAT-04 / FEAT-05 / FEAT-19: the app data layer against recorded real responses.
// The recordings hold BMA data (licence unknown), so they stay outside this repo: by default in
// ../integrations/test/fixtures, or set GM_FIXTURES. Tests skip when they are absent (e.g. a public clone).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { RUNTIME_HOSTS } from '../src/config.js';
import { Q, CLASS } from '../src/data/provenance.js';
import { clearCache } from '../src/data/http.js';
import * as bma from '../src/data/bma.js';
import { bboxAround } from '../src/data/geo.js';
import { roadEvidence } from '../src/data/roads.js';
import { nearestStations } from '../src/data/transport.js';
import { compute } from '../src/engine/index.js';
import { engineClient } from '../src/worker/client.js';

const FIX = process.env.GM_FIXTURES ?? new URL('../../integrations/test/fixtures/', import.meta.url).pathname;
const skip = existsSync(FIX) ? false : `no recorded fixtures at ${FIX}`;
const DEMO = [100.5851, 13.7197];

/** Replays recorded bodies by URL and records every host asked for. */
function replay(prefix, hosts) {
  const files = readdirSync(FIX).filter((f) => f.startsWith(`${prefix}.`)).map((f) => JSON.parse(readFileSync(FIX + f, 'utf8')));
  return async (url, init) => {
    hosts.add(new URL(url).host);
    const hit = files.find((f) => f.url === url && (f.req == null || f.req === (init?.body ?? null)));
    return hit ? new Response(typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body), { status: 200 }) : new Response('no fixture', { status: 404 });
  };
}

test('provenance: every quality label maps to verified / estimated / inferred / missing', () => {
  assert.deepEqual(Object.values(Q).map((q) => CLASS[q]).sort(), ['estimated', 'inferred', 'missing', 'verified', 'verified']);
});

test('roads (recorded): edge→road match is inferred, ROW never verified, user must confirm; BMA host only', { skip }, async () => {
  clearCache(); const hosts = new Set();
  const r = await roadEvidence(DEMO, { fetchImpl: replay('road-evidence', hosts) });
  assert.equal(r.road.name, 'ถนนสุขุมวิท');
  assert.equal(r.road.match.quality, Q.INFERRED);
  assert.equal(r.road.rowOfficial.quality, Q.MISSING);
  assert.ok(r.rowCandidates.length > 0 && r.rowCandidates.every((c) => CLASS[c.quality] === 'estimated'));
  assert.equal(r.requiresUserConfirmation, true);
  assert.ok([...hosts].every((h) => RUNTIME_HOSTS.includes(h)), [...hosts].join());
});

test('stations (recorded): BMA only, no OSM source, 500 m flag set', { skip }, async () => {
  clearCache(); const hosts = new Set();
  const r = await nearestStations(DEMO, { fetchImpl: replay('transport', hosts) });
  assert.equal(r.nearest.source, 'bma');
  assert.equal(r.within500m, true);
  assert.deepEqual(Object.keys(r.sources), ['bma']);
  assert.ok(r.stations.every((s) => s.quality === Q.OFFICIAL));
  assert.deepEqual([...hosts], [new URL(bma.BMA_ROOT).host]);
});

test('buildings (recorded): storeys verified or missing; heights estimated, never verified', { skip }, async () => {
  clearCache();
  const r = await bma.buildings(bboxAround(DEMO, 300), { fetchImpl: replay('bma-buildings', new Set()) });
  for (const { properties: p } of r.data.features) {
    assert.ok(['verified', 'missing'].includes(CLASS[p.storeys.quality]));
    assert.ok(['estimated', 'missing'].includes(CLASS[p.height.quality]));
  }
});

test('engine stub: answers without throwing', () => {
  assert.deepEqual(compute(/** @type {any} */ ({ version: 1 })).ok, false);
  assert.equal(compute(/** @type {any} */ (null)).error, 'unsupported inputs version');
});

test('engine client: latest wins — one job runs, only the newest waiting job follows', () => {
  const sent = [], got = [];
  const w = { onmessage: null, postMessage: (m) => sent.push(m) };
  const c = engineClient(w, (r) => got.push(r));
  c.compute({ n: 1 }); c.compute({ n: 2 }); c.compute({ n: 3 });
  assert.deepEqual(sent.map((m) => m.inputs.n), [1]);
  w.onmessage({ data: { id: 1, reply: 'r1' } });
  assert.deepEqual(sent.map((m) => m.inputs.n), [1, 3]);
  w.onmessage({ data: { id: 2, reply: 'r3' } });
  assert.deepEqual(got, ['r1', 'r3']);
});
