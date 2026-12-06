// @ts-check
// FEAT-10 (live pipeline): main-thread side of the engine worker. Latest wins: at most one job runs and
// one waits; a newer input replaces the waiting one, so a fast drag never builds a backlog.

/**
 * @param {{ postMessage(m: any): void, onmessage: any, onerror?: any, onmessageerror?: any }} worker a Worker, or a stand-in in tests
 * @param {(reply: import('../engine/types').ComputeReply) => void} [onResult] can be set later: `client.onResult = fn`
 */
export function engineClient(worker, onResult) {
  let id = 0, running = false, dead = false;
  /** @type {any} */ let waiting = null;
  const start = (inputs) => { running = true; worker.postMessage({ id: ++id, inputs }); };
  // Every way a job can end comes here: the waiting job always starts, even if onResult throws.
  const done = (/** @type {any} */ reply) => {
    running = false;
    try { api.onResult?.(reply); } finally { if (waiting) { const w = waiting; waiting = null; start(w); } }
  };
  const crash = () => ({ ok: /** @type {false} */ (false), error: 'The calculator stopped. Reload the page to restart it.', crashed: true });
  // A crashed worker is not restarted (the client has no way to make a new one): later jobs get the crash reply at once, so the message stays.
  const crashed = () => { if (running) { dead = true; done(crash()); } };
  worker.onmessage = (e) => done(e.data.reply);
  worker.onerror = crashed;
  worker.onmessageerror = crashed;
  const api = {
    onResult,
    /** @param {import('../engine/types').Inputs} inputs */
    compute(inputs) { if (dead) api.onResult?.(crash()); else if (running) waiting = inputs; else start(inputs); },
  };
  return api;
}
