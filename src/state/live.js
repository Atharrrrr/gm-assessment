// @ts-check
// FEAT-10 (live pipeline): recompute when an input changes, store the reply. `engine` is the worker client
// (or a fake in tests): compute(inputs), and a settable onResult(reply).
import { toInputs } from './store.js';
import { hashInputs } from './hash.js';

/** Key of everything the engine output depends on. The display toggles are left out: they only show or hide layers. */
const keyOf = (/** @type {import('./store.js').State} */ s) => { const { toggles, ...i } = toInputs(s); return JSON.stringify(i); };

/**
 * @param {ReturnType<typeof import('./store.js').createStore>} store
 * @param {{ compute(i: import('../engine/types').Inputs): void, onResult?: (r: import('../engine/types').ComputeReply) => void }} engine
 * @returns {() => void} stop function
 */
export function startLive(store, engine) {
  // A reply for older inputs is dropped; the last good result stays until the matching reply arrives.
  // A reply with no hash (a crash report from the worker client) is shown.
  engine.onResult = (result) => {
    if (result.inputsHash && result.inputsHash !== hashInputs(toInputs(store.get()))) return;
    store.set({ result });
  };
  let last = '';
  const run = (/** @type {import('./store.js').State} */ s) => {
    const k = keyOf(s);
    if (k === last) return;
    last = k;
    engine.compute(toInputs(s));
  };
  run(store.get());
  const off = store.subscribe((s, patch) => { if (patch?.reset || patch?.retry) last = ''; run(s); }); // reset() drops the result, retry asks again: compute again
  return () => { off(); engine.onResult = undefined; };
}
