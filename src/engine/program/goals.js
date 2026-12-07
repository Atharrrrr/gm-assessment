// @ts-check
// FEAT-34: the goals of one building type turned into numbers the layout engine uses. Sizes are design practice (tag A), not law.

/** Net m² of one home, hotel room, office or shop, for the size choice small / medium / large. */
const SIZES = /** @type {Record<string, Record<'s'|'m'|'l', Record<string, number>>>} */ ({
  condo: { s: { studio: 24, one: 32, two: 50 }, m: { studio: 28, one: 38, two: 62 }, l: { studio: 35, one: 50, two: 85 } },
  hotel: { s: { room: 24, ksuite: 40 }, m: { room: 34, ksuite: 60 }, l: { room: 45, ksuite: 85 } },
  office: { s: { suite: 60 }, m: { suite: 120 }, l: { suite: 300 } },
  retail: { s: { shop: 40 }, m: { shop: 80 }, l: { shop: 200 } },
});
export const SIZE_KEYS = /** @type {const} */ (['s', 'm', 'l']);
/** Which goals each type has. @type {Record<string, { mix: boolean, target: boolean, podium: boolean }>} */
export const GOALS = {
  condo: { mix: true, target: true, podium: false }, hotel: { mix: false, target: true, podium: false }, office: { mix: false, target: false, podium: false },
  retail: { mix: false, target: false, podium: false }, mixed: { mix: true, target: true, podium: true },
};
/** @param {string} type @param {string} [size] @returns {Record<string, number>} */
export function sizesFor(type, size = 'm') {
  const k = /** @type {'m'} */ (SIZE_KEYS.includes(/** @type {any} */ (size)) ? size : 'm');
  return type === 'mixed' ? { ...SIZES.condo[k], ...SIZES.retail.m } : { ...(SIZES[type] ?? SIZES.condo)[k] };
}
