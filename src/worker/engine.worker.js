// @ts-check
// FEAT-10 (live pipeline): engine worker. One message in { id, inputs } → one message out { id, reply }.
import { compute } from '../engine/index.js';

self.onmessage = (e) => {
  const { id, inputs } = e.data;
  let reply;
  try { reply = compute(inputs); } catch (err) { reply = { ok: false, error: err instanceof Error ? err.message : String(err) }; } // keep the worker alive
  self.postMessage({ id, reply });
};
