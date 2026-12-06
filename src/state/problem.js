// @ts-check
// FEAT-12: which blocking problem the steps 3 to 6 must tell the user about, or ''. Pure: no DOM.
// 'road': no plot side is marked as the road side. 'crash': the calculator stopped. 'engine': the calculator refused the plot.
/** @param {{ plot: unknown[], roadEdge: number, result: any }} st @returns {''|'road'|'crash'|'engine'} */
export function problemOf(st) {
  const n = st.plot.length, r = st.result;
  if (n < 3) return '';
  if (!Number.isInteger(st.roadEdge) || st.roadEdge < 0 || st.roadEdge >= n || (r?.ok && r.warnings?.some((/** @type {any} */ w) => w.code === 'NO_ROAD'))) return 'road';
  if (r && !r.ok) return r.crashed ? 'crash' : 'engine';
  return '';
}
