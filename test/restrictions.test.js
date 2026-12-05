// FEAT-12 / FEAT-14 / FEAT-19: checks for the data, licence and hosting conditions set on 2026-12-06.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { RUNTIME_HOSTS, ATTRIBUTION, OFM_STYLE_URL } from '../src/config.js';

const ROOT = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const walk = (dir) => (existsSync(new URL(dir, ROOT))
  ? readdirSync(new URL(dir, ROOT)).flatMap((f) => (statSync(new URL(`${dir}/${f}`, ROOT)).isDirectory() ? walk(`${dir}/${f}`) : [`${dir}/${f}`]))
  : []);
const RUNTIME = ['index.html', ...walk('src'), ...walk('public')]; // everything that ships to the browser
const OVERPASS = /overpass-api\.de|maps\.mail\.ru|overpass\.private\.coffee|\/api\/interpreter|overpass\.js/i;
const BMA_FIELDS = /\b(LUP|BL|BLDG|MS|RC|RDE|TPL)_[A-Z0-9_]+\b/;

test('Overpass: no runtime file names an Overpass host or imports the Overpass client', () => {
  for (const f of RUNTIME) assert.doesNotMatch(read(f), OVERPASS, f);
  assert.ok(RUNTIME_HOSTS.every((h) => !OVERPASS.test(h)));
  assert.ok(existsSync(new URL('scripts/osm/overpass.js', ROOT)), 'the offline bake client stays in scripts/');
});

test('CSP: connect-src allows exactly self + RUNTIME_HOSTS', () => {
  const csp = /Content-Security-Policy:(.*)/.exec(read('public/_headers'))[1];
  const connect = /connect-src ([^;]+)/.exec(csp)[1].trim().split(/\s+/);
  assert.deepEqual(connect.sort(), ["'self'", ...RUNTIME_HOSTS.map((h) => `https://${h}`)].sort());
  assert.doesNotMatch(csp, /\*/, 'no wildcards');
});

test('OpenFreeMap: display only — its host appears only in config.js and nothing reads tiles as data', () => {
  const host = new URL(OFM_STYLE_URL).host;
  for (const f of RUNTIME) {
    if (f === 'src/config.js' || f === 'public/_headers') continue;
    assert.ok(!read(f).includes(host), `${f} names ${host}`);
  }
  for (const f of walk('src')) assert.doesNotMatch(read(f), /getTileJSON|describeTiles|\.pbf\b|querySourceFeatures/, f);
});

test('BMA GIS: no BMA data is bundled — only the client module knows the BMA field names', () => {
  for (const f of RUNTIME) {
    if (f === 'src/data/bma.js') continue;
    assert.doesNotMatch(read(f), BMA_FIELDS, f);
    assert.doesNotMatch(f, /bma-.*\.json$|\.geojson$/i, `${f}: data files must not ship until their licence is checked`);
  }
});

test('BMA fixtures: ignored by git, blocked by the pre-commit scan, and none tracked', () => {
  const git = (...a) => execFileSync('git', ['-C', ROOT.pathname, ...a], { encoding: 'utf8' });
  assert.match(git('check-ignore', 'test/fixtures/bma-zone.0.json', 'scripts/out/bma-buildings.json'), /bma-zone[\s\S]*bma-buildings/);
  assert.doesNotMatch(git('ls-files'), /bma-|test\/fixtures\//);
  const badfile = new RegExp(/BADFILE='(.*)'/.exec(read('.githooks/scan-secrets.sh'))[1]);
  assert.ok(badfile.test('test/fixtures/bma-zone.0.json') && badfile.test('public/data/bma-stations.json'));
  assert.ok(!badfile.test('src/data/bma.js'));
});

test('Attribution: OpenStreetMap, OpenFreeMap and BMA credits are set on the map', () => {
  assert.match(ATTRIBUTION.osm, /OpenStreetMap contributors/);
  assert.match(ATTRIBUTION.ofm, /OpenFreeMap/);
  assert.match(ATTRIBUTION.bma, /สำนักผังเมือง กรุงเทพมหานคร/);
  assert.match(read('src/scene/map.js'), /customAttribution: Object\.values\(ATTRIBUTION\)/);
});

test('Vendoring: every package is pinned exactly, vendored by vendor.sh and has a licence record', () => {
  const pkg = JSON.parse(read('package.json'));
  const sh = read('scripts/vendor.sh');
  const list = (k) => new RegExp(`${k}="([^"]+)"`).exec(sh)[1].split(' ');
  const pkgs = list('PKGS'), dev = list('DEV_PKGS');
  const licences = JSON.parse(read('licences.json'));
  for (const [deps, vendored] of [[pkg.dependencies, pkgs], [pkg.devDependencies, dev]]) {
    for (const [n, v] of Object.entries(deps)) {
      assert.match(v, /^\d+\.\d+\.\d+$/, `${n} must be an exact version`);
      assert.ok(vendored.includes(`${n}@${v}`), `${n}@${v} missing from vendor.sh`);
    }
  }
  assert.deepEqual(licences.map((l) => `${l.name}@${l.version}`), [...pkgs, ...dev]);
  for (const l of licences) {
    assert.match(l.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/, l.name);
    assert.equal(l.dev, dev.includes(`${l.name}@${l.version}`), `${l.name}: dev flag`);
    // shipped code: permissive licences only; build tools may also be MPL-2.0 (lightningcss), which is not distributed
    const ok = l.dev ? /^(MIT|ISC|BSD-[23]-Clause|Apache-2\.0|Unlicense|MPL-2\.0)$/ : /^(MIT|ISC|BSD-[23]-Clause|Apache-2\.0|Unlicense)$/;
    assert.match(l.license ?? '', ok, `${l.name}: licence ${l.license} not on the allow list`);
  }
});
