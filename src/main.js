// @ts-check
// FEAT-01 / FEAT-10: app boot. Scaffold only: map, engine worker wiring and one live zone check.
// The panels, drawing tools and 3D layer arrive after the visual prototype is approved.
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { createMap, DEMO_CENTRE } from './scene/map.js';
import { engineClient } from './worker/client.js';
import { zoneAt } from './data/bma.js';
import { CLASS } from './data/provenance.js';

const map = createMap(/** @type {HTMLElement} */ (document.getElementById('map')));
const status = /** @type {HTMLElement} */ (document.getElementById('status'));

const engine = engineClient(new Worker(new URL('./worker/engine.worker.js', import.meta.url), { type: 'module' }),
  (reply) => { if (!reply.ok) console.info('engine:', reply.error); });
engine.compute(/** @type {any} */ ({ version: 1 }));

zoneAt(DEMO_CENTRE).then((r) => {
  const far = r.ok ? r.data.features[0]?.properties.far : null;
  status.textContent = far?.value != null
    ? `Zone check: floor area ratio (FAR) ${far.value} · ${CLASS[far.quality]} from the Bangkok city plan map`
    : `Zone check unavailable right now (${r.ok ? 'no zone at this point' : r.error.message}). You can still enter the zone yourself.`;
});

Object.assign(window, { __app: { map, engine } }); // for e2e tests
