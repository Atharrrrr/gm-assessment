// @ts-check
// FEAT-01 / FEAT-10: app boot. Scaffold only: map, engine worker wiring and one live zone check.
// The panels, drawing tools and 3D layer arrive after the visual prototype is approved.
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { createMap, DEMO_CENTRE } from './scene/map.js';
import { engineClient } from './worker/client.js';
import { createStore } from './state/store.js';
import { startLive } from './state/live.js';
import { zoneAt } from './data/bma.js';
import { CLASS } from './data/provenance.js';

const map = createMap(/** @type {HTMLElement} */ (document.getElementById('map')));
const status = /** @type {HTMLElement} */ (document.getElementById('status'));

const store = createStore();
// D-30: the engine worker starts after the first map render (or after 3 s if the map fails), so it stays out of first paint.
let started = false, zoneText = '';
const show = () => { status.textContent = started ? zoneText : 'Preparing the calculator…'; };
show();
const startEngine = () => {
  if (started) return;
  started = true;
  const engine = engineClient(new Worker(new URL('./worker/engine.worker.js', import.meta.url), { type: 'module' }));
  startLive(store, engine); // the demo plot computes here
  Object.assign(window, { __app: { map, engine, store } }); // for e2e tests
  show();
};
map.once('load', startEngine);
setTimeout(startEngine, 3000);
store.subscribe((s) => {
  const r = s.result;
  if (r && !r.ok) console.info('engine:', r.error);
  else if (r) console.info(`engine: GFA A ${Math.round(r.designs.find((d) => d.key === 'A')?.gfa ?? 0)} m², B ${Math.round(r.designs.find((d) => d.key === 'B')?.gfa ?? 0)} m² (${r.timings.designs} ms designs)`);
});

zoneAt(DEMO_CENTRE).then((r) => {
  const far = r.ok ? r.data.features[0]?.properties.far : null;
  zoneText = far?.value != null
    ? `Zone check: floor area ratio (FAR) ${far.value} · ${CLASS[far.quality]} from the Bangkok city plan map`
    : `Zone check unavailable right now (${r.ok ? 'no zone at this point' : r.error.message}). You can still enter the zone yourself.`;
  show();
});
