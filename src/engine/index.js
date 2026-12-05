// @ts-check
// FEAT-10 (live pipeline): engine entry point. Pure: no DOM, no network. Runs in the worker and in tests.
// Scaffold only: the stages (geo → rules → envelope → designs → checks) arrive in milestones M1–M3.

/**
 * @param {import('./types').Inputs} inputs
 * @returns {import('./types').ComputeReply}
 */
export function compute(inputs) {
  if (inputs?.version !== 1) return { ok: false, error: 'unsupported inputs version' };
  return { ok: false, error: 'engine not implemented yet' };
}
