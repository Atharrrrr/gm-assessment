// @ts-check
// FEAT-39: counts visits through the public API of Umami Cloud (docs.umami.is/docs/api/sending-stats). No cookie, no outside script.
// It sends a page name ("/", "/step-3", "/leave"), the language, the screen size and the site the visitor came from.
// It never sends the address hash, which holds the plot. Off when ANALYTICS.id is empty, on any other host, or if the visitor opts out.
import { ANALYTICS } from './config.js';

/** @param {{ get(): { step: number }, subscribe(f: (s: { step: number }) => void): any }} store
 * @param {any} [w] the window @param {{ id: string, url: string, site: string }} [cfg] */
export function startAnalytics(store, w = window, cfg = ANALYTICS) {
  const n = w.navigator, d = w.document;
  if (!cfg.id || w.location.hostname !== cfg.site || n.doNotTrack === '1' || n.globalPrivacyControl) return;
  let referrer = '';
  try { const o = new URL(d.referrer).origin; if (o !== w.location.origin) referrer = o; } catch { /* a direct visit */ }
  const send = (/** @type {string} */ url) => {
    const payload = { website: cfg.id, hostname: cfg.site, url, title: 'DINA', language: n.language, screen: `${w.screen.width}x${w.screen.height}`, referrer };
    w.fetch(cfg.url, { method: 'POST', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'event', payload }) }).catch(() => {}); // counting must never disturb the app
  };
  let step = store.get().step;
  send('/');
  store.subscribe((s) => { if (s.step !== step) { step = s.step; send('/step-' + step); } });
  // Umami takes the time from the first to the last page of a visit, so "/leave" marks the end.
  d.addEventListener('visibilitychange', () => { if (d.visibilityState === 'hidden') send('/leave'); });
}
