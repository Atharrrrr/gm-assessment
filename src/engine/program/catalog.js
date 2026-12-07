// @ts-check
// FEAT-28: typical spaces per building type. These are design assumptions (tag 'A'), not legal rules.
// Areas are net m² of ONE space. 'top' = the top floor, set when the program is built.

/** group: the heading in the picker. need: the building does not work without it (flagged when it is removed).
 * @typedef {{ id: string, key: string, group: 'basics'|'leisure'|'work'|'food'|'service', need?: boolean, qty: number, areaM2: number, shape: 'any'|'rect'|'square'|'long', floors: { mode: 'one'|'some'|'all', list: number[] },
 *   top?: boolean, daylight: boolean, frontage: boolean, adjacent: string[], on: boolean, tag: 'A' }} CatEntry */

/** @typedef {CatEntry['floors']} Fl */
/** @type {Fl} */ const GROUND = { mode: 'one', list: [0] };
/** @type {Fl} */ const ALL = { mode: 'all', list: [] };
const one = (/** @type {number} */ n) => /** @type {Fl} */ ({ mode: 'one', list: [n] });
const some = (/** @type {number[]} */ ...l) => /** @type {Fl} */ ({ mode: 'some', list: l });
export const GROUPS = /** @type {const} */ (['basics', 'leisure', 'work', 'food', 'service']);
/** @param {CatEntry['group']} g */
const group = (g) => (/** @type {string} */ id, /** @type {number} */ qty, /** @type {number} */ areaM2, /** @type {Partial<CatEntry>} */ o = {}) =>
  /** @type {CatEntry} */ ({ id, key: 'f28.sp.' + id, group: g, qty, areaM2, shape: 'any', floors: GROUND, daylight: false, frontage: false, adjacent: [], on: true, tag: 'A', ...o });
const b = group('basics'), l = group('leisure'), w = group('work'), f = group('food'), v = group('service');
const off = { on: false }, up = (/** @type {number} */ n, /** @type {Partial<CatEntry>} */ o = {}) => ({ floors: one(n), daylight: true, ...o }), street = { frontage: true, daylight: true };

/** @type {Record<import('../p3.d.ts').BuildingTypeId, CatEntry[]>} */
export const CATALOGUE = {
  condo: [
    b('lobby', 1, 120, { frontage: true, adjacent: ['mail', 'mgmt'], need: true }), b('mail', 1, 20, { adjacent: ['lobby'] }), b('mgmt', 1, 40, { adjacent: ['lobby'] }), b('security', 1, 10, { adjacent: ['lobby'], ...off }), b('bike', 1, 60, off),
    l('gym', 1, 100, up(1)), l('pool', 1, 180, up(1)), l('kids', 1, 50, up(1, off)), l('lounge', 1, 80, up(1, off)), l('sauna', 1, 40, { floors: one(1), ...off }), l('cinema', 1, 45, { floors: one(1), ...off }), l('games', 1, 50, { floors: one(1), ...off }), l('party', 1, 60, up(1, off)), l('roof', 1, 250, { top: true, daylight: true, on: false }), l('pet', 1, 60, { daylight: true, ...off }),
    w('cowork', 1, 80, up(1)), w('library', 1, 50, up(1, off)), w('meeting', 2, 18, { floors: one(1), ...off }),
    f('cafe', 1, 70, { ...street, ...off }), f('minimart', 1, 80, { frontage: true, ...off }),
    v('refuse', 1, 8, { floors: ALL, need: true }), v('plant', 1, 50, { need: true }), v('laundry', 1, 30, off), v('loading', 1, 60, off),
  ],
  office: [
    b('lobby', 1, 200, { frontage: true, need: true }), b('toilets', 2, 18, { floors: ALL, need: true }), b('security', 1, 12, { adjacent: ['lobby'], ...off }), b('bike', 1, 40, off), b('showers', 1, 25, { adjacent: ['bike'], ...off }), b('nursing', 1, 10, { floors: one(1), ...off }), b('prayer', 1, 15, { floors: one(1), ...off }),
    w('meeting', 4, 25, { floors: some(1, 2), daylight: true }), w('conference', 1, 120, { floors: one(1), ...off }), w('cowork', 1, 150, up(1, off)), w('training', 1, 60, { floors: one(1), ...off }), w('event', 1, 200, { floors: one(1), ...off }),
    f('cafe', 1, 100, { ...street, adjacent: ['lobby'] }), f('pantry', 1, 12, { floors: ALL }), f('canteen', 1, 200, { daylight: true, ...off }), f('restaurant', 1, 180, { ...street, ...off }), f('shops', 2, 60, { ...street, ...off }),
    l('gym', 1, 120, up(1, off)), l('lounge', 1, 60, up(1, off)), l('roof', 1, 150, { top: true, daylight: true, ...off }),
    v('plant', 1, 80, { need: true }), v('server', 1, 30, { floors: one(1) }), v('mgmt', 1, 40, off), v('loading', 1, 60, off), v('refuse', 1, 8, { floors: ALL, ...off }),
  ],
  hotel: [
    b('reception', 1, 180, { frontage: true, need: true }), b('luggage', 1, 20, { adjacent: ['reception'], ...off }), b('toilets', 2, 20, off), b('security', 1, 12, off), b('giftshop', 1, 30, { adjacent: ['reception'], ...off }),
    f('restaurant', 1, 200, { daylight: true, adjacent: ['reception', 'kitchen'] }), f('kitchen', 1, 90, { adjacent: ['restaurant'] }), f('bar', 1, 90, { daylight: true, adjacent: ['reception'], ...off }), f('cafe', 1, 70, { ...street, ...off }), f('skybar', 1, 180, { top: true, daylight: true, ...off }),
    l('pool', 1, 150, up(2)), l('gym', 1, 90, up(2)), l('spa', 1, 150, { floors: one(2), ...off }), l('kids', 1, 60, up(2, off)), l('lounge', 1, 100, { top: true, daylight: true, ...off }),
    w('meeting', 3, 40, { floors: one(1) }), w('ballroom', 1, 400, { floors: one(1), ...off }), w('prefunction', 1, 120, { floors: one(1), adjacent: ['ballroom'], ...off }), w('business', 1, 40, { floors: one(1), ...off }),
    v('boh', 1, 150, { need: true }), v('laundry', 1, 80, { adjacent: ['boh'] }), v('staff', 1, 80, { adjacent: ['boh'], ...off }), v('linen', 1, 10, { floors: ALL }), v('plant', 1, 80, { need: true }), v('loading', 1, 60, { adjacent: ['kitchen'], ...off }), v('refuse', 1, 15, off),
  ],
  retail: [
    b('shops', 8, 60, street), b('anchor', 1, 1200, { ...street, ...off }), b('grocer', 1, 600, { ...street, ...off }), b('toilets', 2, 30, { floors: some(0, 1), need: true }), b('nursing', 1, 12, { floors: one(1), ...off }), b('prayer', 1, 20, { floors: one(1), ...off }),
    f('food', 1, 400, { floors: one(1) }), f('cafe', 1, 80, { ...street, ...off }), f('restaurant', 2, 150, up(1, off)), f('kitchen', 1, 60, { floors: one(1), adjacent: ['food'], ...off }),
    l('cinemas', 1, 900, { floors: one(2), ...off }), l('gym', 1, 300, up(1, off)), l('kids', 1, 150, { floors: one(1), ...off }), l('event', 1, 250, off),
    w('bank', 1, 90, { ...street, ...off }), w('clinic', 1, 90, { floors: one(1), ...off }), w('salon', 1, 70, { floors: one(1), ...off }),
    v('loading', 1, 100, { adjacent: ['anchor', 'grocer'], need: true }), v('mgmt', 1, 40), v('plant', 1, 80, { need: true }), v('store', 1, 100, off), v('security', 1, 15, off), v('refuse', 1, 25, off),
  ],
  mixed: [
    b('lobby', 1, 90, { frontage: true, adjacent: ['mail', 'mgmt'], need: true }), b('mail', 1, 15, { adjacent: ['lobby'] }), b('mgmt', 1, 35, { adjacent: ['lobby'] }), b('toilets', 2, 18, off), b('security', 1, 10, off), b('bike', 1, 50, off),
    f('shops', 4, 50, street), f('cafe', 1, 80, { ...street, ...off }), f('restaurant', 1, 150, { ...street, ...off }), f('grocer', 1, 300, { frontage: true, ...off }), f('minimart', 1, 80, { frontage: true, ...off }),
    l('gym', 1, 80, up(1)), l('pool', 1, 150, up(1)), l('kids', 1, 50, up(1, off)), l('lounge', 1, 80, up(1, off)), l('roof', 1, 200, { top: true, daylight: true, ...off }),
    w('cowork', 1, 80, up(1, off)), w('meeting', 2, 20, { floors: one(1), ...off }), w('clinic', 1, 80, { ...street, ...off }), w('bank', 1, 80, { ...street, ...off }),
    v('refuse', 1, 8, { floors: ALL, need: true }), v('plant', 1, 60, { need: true }), v('loading', 1, 60, off), v('laundry', 1, 30, off),
  ],
};
export const TYPES = /** @type {import('../p3.d.ts').BuildingTypeId[]} */ (Object.keys(CATALOGUE));
/** Every catalogue id in any type (for decode and the key-parity test). */
export const ALL_IDS = [...new Set(Object.values(CATALOGUE).flat().map((x) => x.id))];
