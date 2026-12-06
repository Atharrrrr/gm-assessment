// @ts-check
// FEAT-29: unit sizes and the unit sequence for a mix. A = assumption (sketch sizes, no legal source).
/** A: area of one unit in m². */
export const AREA = /** @type {Record<string, number>} */ ({ studio: 28, one: 38, two: 62, suite: 120, room: 34, shop: 80 });
/** Unit types, mixed in the ratio of the unit mix (largest deficit first). @param {string} type @param {Record<string, number>} mix @param {number} n */
export function seqOf(type, mix, n) {
  if (type !== 'condo' && type !== 'mixed') return Array(n).fill(type === 'office' ? 'suite' : type === 'retail' ? 'shop' : 'room');
  const out = [], cnt = /** @type {Record<string, number>} */ ({ studio: 0, one: 0, two: 0 }), m = /** @type {Record<string, number>} */ (mix || {});
  if (!(m.studio > 0 || m.one > 0 || m.two > 0)) return Array(n).fill('one'); // all-zero mix
  for (let i = 0; i < n; i++) {
    const k = Object.keys(cnt).sort((a, b) => ((m[b] || 0) * (i + 1) / 100 - cnt[b]) - ((m[a] || 0) * (i + 1) / 100 - cnt[a]))[0];
    cnt[k]++; out.push(k);
  }
  return out;
}
