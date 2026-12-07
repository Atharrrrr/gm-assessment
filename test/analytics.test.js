// FEAT-39: what the visit counter sends, and when it stays silent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startAnalytics } from '../src/analytics.js';

const cfg = { id: 'test-id', url: 'https://example.com/send', site: 'dina.test' };
function run(over = {}, c = cfg) {
  const sent = [], on = {}, subs = [];
  let step = 1;
  const w = {
    location: { hostname: 'dina.test', origin: 'https://dina.test', hash: '#p=100.5,13.7' }, navigator: { language: 'th', userAgent: 'x' }, screen: { width: 1280, height: 800 },
    document: { referrer: 'https://mail.test/inbox/secret?x=1', visibilityState: 'visible', addEventListener: (k, f) => { on[k] = f; } },
    fetch: (url, o) => { sent.push({ url, ...o, body: JSON.parse(o.body) }); return Promise.reject(new Error('offline')); }, ...over,
  };
  startAnalytics({ get: () => ({ step }), subscribe: (f) => subs.push(f) }, w, c);
  return { sent, go: (n) => { step = n; subs.forEach((f) => f({ step: n })); }, hide: () => { w.document.visibilityState = 'hidden'; on.visibilitychange(); } };
}

test('analytics: counts the visit, each new step and the end, and a failed request does no harm', () => {
  const a = run();
  a.go(1); a.go(2); a.go(2); a.go(5); a.hide();
  assert.deepEqual(a.sent.map((x) => x.body.payload.url), ['/', '/step-2', '/step-5', '/leave']);
  assert.ok(a.sent.every((x) => x.credentials === 'omit' && x.keepalive && x.body.payload.website === 'test-id'));
});
test('analytics: sends no plot, and only the origin of the site the visitor came from', () => {
  const s = JSON.stringify(run().sent);
  assert.doesNotMatch(s, /100\.5|13\.7|#p=|inbox|secret/);
  assert.match(s, /"referrer":"https:\/\/mail\.test"/);
});
test('analytics: silent with no ID, on another host, or when the visitor opts out', () => {
  assert.equal(run({}, { ...cfg, id: '' }).sent.length, 0);
  assert.equal(run({ location: { hostname: 'localhost', origin: '' } }).sent.length, 0);
  assert.equal(run({ navigator: { doNotTrack: '1' } }).sent.length, 0);
  assert.equal(run({ navigator: { globalPrivacyControl: true } }).sent.length, 0);
});
