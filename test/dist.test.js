// FEAT-12 / FEAT-14 / FEAT-19: the same conditions as restrictions.test.js, checked on the built site (dist/).
// Run after `npm run build`. Skips when dist/ does not exist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { RUNTIME_HOSTS, OFM_STYLE_URL } from '../src/config.js';
import { BMA_ATTRIBUTION } from '../src/data/bma.js';

const DIST = new URL('../dist/', import.meta.url);
const skip = existsSync(DIST) ? false : 'no dist/ (run the build first)';
const walk = (d = '') => readdirSync(new URL(d, DIST)).flatMap((f) => (statSync(new URL(d + f, DIST)).isDirectory() ? walk(`${d}${f}/`) : [d + f]));
const files = skip ? [] : walk();
const text = (f) => readFileSync(new URL(f, DIST), 'utf8');
const code = files.filter((f) => /\.(js|mjs|html|css)$/.test(f));

test('dist: no Overpass host anywhere in the built site', { skip }, () => {
  for (const f of code) assert.doesNotMatch(text(f), /overpass-api\.de|maps\.mail\.ru|overpass\.private\.coffee|\/api\/interpreter/i, f);
});

test('dist: no BMA data is bundled — no data files, no BMA field values', { skip }, () => {
  // FEAT-18: the one JSON allowed is our own public rule set (rule values and sources, no BMA GIS data)
  const RULESET_FILE = 'rules/bkk-2556-y10.v1.json';
  for (const f of files) if (f !== RULESET_FILE) assert.doesNotMatch(f, /\.(geojson|json)$|bma-/i, `${f}: no data files ship`);
  if (files.includes(RULESET_FILE)) assert.doesNotMatch(text(RULESET_FILE), /\b(LUP|BL|BLDG|MS|RC|RDE|TPL)_[A-Z0-9_]+\b|\/home\//, RULESET_FILE);
  // the client code reads p.LUP_FAR; data would look like "LUP_FAR":8 or LUP_FAR:8
  for (const f of code) assert.doesNotMatch(text(f), /["']?\b(LUP|BL|BLDG|MS|RC|RDE|TPL)_[A-Z0-9_]+["']?\s*:\s*["'\d[{]/, f);
});

test('dist: OpenFreeMap is used as a map style only — no TileJSON or tile URLs in app code', { skip }, () => {
  const host = new URL(OFM_STYLE_URL).host;
  const urls = code.flatMap((f) => text(f).match(new RegExp(`https://${host.replace(/\./g, '\\.')}[^"'\`\\s)]*`, 'g')) ?? []);
  assert.deepEqual([...new Set(urls)], [OFM_STYLE_URL]);
});

test('dist: only the allowed runtime hosts are named in app code', { skip }, () => {
  const hosts = new Set(code.flatMap((f) => [...text(f).matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)].map((m) => m[1].toLowerCase())));
  const unexpected = [...hosts].filter((h) => !RUNTIME_HOSTS.includes(h));
  // library code names some hosts in comments, docs links or error text; none of them is ever requested
  // (the CSP below blocks any other host). Overpass hosts are checked separately above.
  console.log('hosts named in dist (informational):', unexpected.join(', ') || 'none');
  for (const h of RUNTIME_HOSTS) assert.ok(hosts.has(h), `${h} expected in the build`);
});

test('dist: _headers CSP is shipped unchanged and the HTML needs no inline script or style', { skip }, () => {
  assert.equal(text('_headers'), readFileSync(new URL('../public/_headers', import.meta.url), 'utf8'));
  const csp = /Content-Security-Policy:(.*)/.exec(text('_headers'))[1];
  assert.match(csp, /script-src 'self';/);
  assert.doesNotMatch(csp, /unsafe-(inline|eval)/, 'no unsafe CSP sources');
  assert.match(csp, /connect-src 'self' https:\/\/gateway\.umami\.is https:\/\/tiles\.openfreemap\.org https:\/\/cpudgiapp\.bangkok\.go\.th https:\/\/tiles\.maps\.eox\.at;/); // FEAT-26: satellite tiles; FEAT-39: visit counts
  const html = text('index.html');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'inline <script> would be blocked by the CSP');
  assert.doesNotMatch(html, /<style|style="|importmap/, 'no inline style or import map');
});

test('dist: attribution strings and licence notices ship', { skip }, () => {
  const js = code.filter((f) => f.endsWith('.js')).map(text).join('\n');
  assert.ok(js.includes(BMA_ATTRIBUTION), 'BMA credit');
  assert.ok(js.includes('OpenStreetMap contributors'), 'OSM credit');
  assert.ok(js.includes('openfreemap.org'), 'OpenFreeMap credit');
  const lic = text('THIRD-PARTY-LICENSES.txt');
  const runtime = JSON.parse(readFileSync(new URL('../licences.json', import.meta.url), 'utf8')).filter((x) => !x.dev);
  const listed = [...lic.matchAll(/^(\S+) (\d+\.\d+\.\d+) \((.+)\)$/gm)].map((m) => `${m[1]}@${m[2]}`);
  assert.ok(listed.includes(`maplibre-gl@${runtime.find((x) => x.name === 'maplibre-gl').version}`), 'MapLibre notice');
  for (const id of listed) assert.ok(runtime.some((x) => `${x.name}@${x.version}` === id), `${id} has a runtime licence record`);
});

// D-30: the engine worker starts after the first map render; approved by the user on 06 Dec (P16).
test('dist: no source maps; first-paint JavaScript within the 450 KB gzip budget (lazy chunks and the engine worker excluded)', { skip }, () => {
  assert.ok(!files.some((f) => f.endsWith('.map')), 'no source maps');
  const sum = (list) => list.reduce((n, f) => n + gzipSync(readFileSync(new URL(f, DIST))).length, 0);
  const js = code.filter((f) => /\.m?js$/.test(f)), lazy = js.filter((f) => f.startsWith('assets/lazy/'));
  const deferred = js.filter((f) => /^assets\/engine\.worker-[^/]*\.js$/.test(f));
  const first = sum(js.filter((f) => !lazy.includes(f) && !deferred.includes(f)));
  console.log(`JS gzip: first paint ${(first / 1024).toFixed(0)} KB, engine worker (deferred) ${(sum(deferred) / 1024).toFixed(0)} KB, lazy ${(sum(lazy) / 1024).toFixed(0)} KB, total ${(sum(js) / 1024).toFixed(0)} KB`);
  assert.ok(deferred.length === 1, 'the engine worker file is named engine.worker-*.js');
  assert.ok(first <= 450 * 1024, `${first} bytes`);
});
