// @ts-check
// FEAT-01 / FEAT-10: app boot. The map and the engine worker start here; the panels, tools and views load as one lazy chunk,
// so they stay out of first paint (D-30). terra-draw and the Thai text load later still, on their first use.
import './ui/prefs.js';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { createMap } from './scene/map.js';
import { engineClient } from './worker/client.js';
import { createStore } from './state/store.js';
import { startLive } from './state/live.js';

const mapEl = /** @type {HTMLElement} */ (document.getElementById('map'));
const statusEl = /** @type {HTMLElement} */ (document.getElementById('status'));
const plotFromHash = /[#&]p=/.test(location.hash); // read before the store rewrites the hash
const map = createMap(mapEl);
const store = createStore();

// D-30: the engine worker starts after the first map render (or after 3 s if the map fails), so it stays out of first paint.
let started = false;
const startEngine = () => {
  if (started) return;
  started = true;
  const engine = engineClient(new Worker(new URL('./worker/engine.worker.js', import.meta.url), { type: 'module' }));
  startLive(store, engine); // the plot on screen computes here, and again on every change
  Object.assign(window, { __app: { map, engine, store } }); // for e2e tests
};
map.once('load', startEngine);
setTimeout(startEngine, 3000);

import('./analytics.js').then((m) => m.startAnalytics(store)).catch(() => {}); // FEAT-39: the app works without it
import('./ui/app.js').then((m) => m.startApp({ store, map, mapEl, statusEl, plotFromHash })).catch((e) => {
  statusEl.textContent = 'The app could not start. Reload the page. (' + (e instanceof Error ? e.message : e) + ')';
  throw e;
});
