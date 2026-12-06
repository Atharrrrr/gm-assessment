// @ts-check
// FEAT-28: typical spaces per building type. These are design assumptions (tag 'A'), not legal rules.
// Areas are net m² of ONE space. 'top' = the top floor, set when the program is built.

/** @typedef {{ id: string, key: string, qty: number, areaM2: number, shape: 'any'|'rect'|'square'|'long', floors: { mode: 'one'|'some'|'all', list: number[] },
 *   top?: boolean, daylight: boolean, frontage: boolean, adjacent: string[], on: boolean, tag: 'A' }} CatEntry */

/** @typedef {CatEntry['floors']} Fl */
/** @type {Fl} */ const GROUND = { mode: 'one', list: [0] };
/** @type {Fl} */ const ALL = { mode: 'all', list: [] };
const one = (/** @type {number} */ n) => /** @type {Fl} */ ({ mode: 'one', list: [n] });
const some = (/** @type {number[]} */ ...l) => /** @type {Fl} */ ({ mode: 'some', list: l });
/** @param {string} id @param {number} qty @param {number} areaM2 @param {Partial<CatEntry>} [o] @returns {CatEntry} */
const e = (id, qty, areaM2, o = {}) => /** @type {CatEntry} */ ({ id, key: 'f28.sp.' + id, qty, areaM2, shape: 'any', floors: GROUND, daylight: false, frontage: false, adjacent: [], on: true, tag: 'A', ...o });

/** @type {Record<import('../p3.d.ts').BuildingTypeId, CatEntry[]>} */
export const CATALOGUE = {
  condo: [
    e('lobby', 1, 120, { frontage: true, adjacent: ['mail', 'mgmt'] }), e('mail', 1, 20, { adjacent: ['lobby'] }), e('mgmt', 1, 40, { adjacent: ['lobby'] }),
    e('refuse', 1, 8, { floors: ALL }), e('gym', 1, 100, { floors: one(1), daylight: true }), e('pool', 1, 180, { floors: one(1), daylight: true }),
    e('cowork', 1, 80, { floors: one(1), daylight: true }), e('kids', 1, 50, { floors: one(1), daylight: true, on: false }), e('roof', 1, 250, { top: true, daylight: true, on: false }),
  ],
  office: [
    e('lobby', 1, 200, { frontage: true }), e('cafe', 1, 100, { frontage: true, daylight: true, adjacent: ['lobby'] }),
    e('meeting', 4, 25, { floors: some(1, 2), daylight: true }), e('pantry', 1, 12, { floors: ALL }), e('server', 1, 30, { floors: one(1) }),
    e('toilets', 2, 20, { floors: ALL, on: false }), e('bike', 1, 40, { on: false }),
  ],
  hotel: [
    e('reception', 1, 180, { frontage: true }), e('restaurant', 1, 250, { daylight: true, adjacent: ['reception', 'kitchen'] }), e('kitchen', 1, 120, { adjacent: ['restaurant'] }),
    e('ballroom', 1, 400, { floors: one(1) }), e('meeting', 3, 40, { floors: one(1) }), e('gym', 1, 100, { floors: one(2), daylight: true }),
    e('pool', 1, 150, { floors: one(2), daylight: true }), e('boh', 1, 250), e('laundry', 1, 120, { adjacent: ['boh'] }), e('spa', 1, 150, { floors: one(2), on: false }),
  ],
  retail: [
    e('shops', 8, 60, { frontage: true, daylight: true }), e('anchor', 1, 1200, { frontage: true, daylight: true }), e('food', 1, 500, { floors: one(1) }),
    e('toilets', 2, 30, { floors: some(0, 1) }), e('loading', 1, 150, { adjacent: ['anchor'] }), e('mgmt', 1, 40),
  ],
  mixed: [
    e('lobby', 1, 100, { frontage: true, adjacent: ['mail', 'mgmt'] }), e('mail', 1, 15, { adjacent: ['lobby'] }), e('mgmt', 1, 40, { adjacent: ['lobby'] }),
    e('shops', 6, 50, { frontage: true, daylight: true }), e('cafe', 1, 80, { frontage: true, daylight: true, on: false }),
    e('gym', 1, 80, { floors: one(1), daylight: true }), e('pool', 1, 150, { floors: one(1), daylight: true }), e('refuse', 1, 8, { floors: ALL }), e('loading', 1, 100, { on: false }),
  ],
};
export const TYPES = /** @type {import('../p3.d.ts').BuildingTypeId[]} */ (Object.keys(CATALOGUE));
/** Every catalogue id in any type (for decode and the key-parity test). */
export const ALL_IDS = [...new Set(Object.values(CATALOGUE).flat().map((x) => x.id))];
