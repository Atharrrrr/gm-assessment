// @ts-check
// FEAT-19 (zone check, kept from the scaffold): live BMA zone lookup for the picked site. Shared by the views and the status line.
import { zoneAt } from '../data/bma.js';
import { zoneFacts } from './format.js';

/** @type {{ status: 'idle'|'busy'|'ok'|'none'|'err', code: string, far: number|null, error: string }} */
export const zone = { status: 'idle', code: '', far: null, error: '' };
let seq = 0;
/** @type {Array<() => void>} */ const subs = [];
/** Call `f` whenever a zone check ends or changes (the store uses this for the 'auto' zone). @param {() => void} f */
export const onZone = (f) => { subs.push(f); };
const tell = () => subs.forEach((f) => f());

/** @param {import('../engine/types').LngLat} at @param {() => void} done called on every change */
export async function checkZone(at, done) {
  const my = ++seq;
  Object.assign(zone, { status: 'busy', code: '', far: null, error: '' }); done();
  const r = await zoneAt(at);
  if (my !== seq) return; // a newer check started
  const f = zoneFacts(r);
  if (f?.code) Object.assign(zone, { status: 'ok', code: f.code, far: f.far });
  else Object.assign(zone, r.ok ? { status: 'none' } : { status: 'err', error: r.error.message });
  done(); tell();
}
