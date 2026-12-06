// @ts-check
// FEAT-10 (live pipeline): cheap stable hash (FNV-1a) of the inputs that change the result. In its own file so the
// main thread can use it without loading the engine. The display toggles are left out: compute() does not use them.

/** @param {any} inputs */
export function hashInputs(inputs) {
  const { toggles, ...rest } = inputs ?? {};
  const s = JSON.stringify(rest) ?? '';
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}
