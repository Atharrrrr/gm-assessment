// @ts-check
// FEAT-10 (live pipeline): main-thread side of the engine worker. Latest wins: at most one job runs and
// one waits; a newer input replaces the waiting one, so a fast drag never builds a backlog.

/**
 * @param {{ postMessage(m: any): void, onmessage: any }} worker a Worker, or a stand-in in tests
 * @param {(reply: import('../engine/types').ComputeReply) => void} onResult
 */
export function engineClient(worker, onResult) {
  let id = 0, running = false;
  /** @type {any} */ let waiting = null;
  const start = (inputs) => { running = true; worker.postMessage({ id: ++id, inputs }); };
  worker.onmessage = (e) => {
    running = false;
    onResult(e.data.reply);
    if (waiting) { const w = waiting; waiting = null; start(w); }
  };
  return {
    /** @param {import('../engine/types').Inputs} inputs */
    compute(inputs) { if (running) waiting = inputs; else start(inputs); },
  };
}
