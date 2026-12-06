// @ts-check
// FEAT-01 / FEAT-04 (FEAT-25 removed the sample places): small pure helpers for the views (no DOM), so tests can run them.
import { zoneDef } from '../engine/rules/zones.js';
import { makeProjection } from '../engine/geo/project.js';

/** A 60 m x 40 m starting plot centred on a point, long side to the south (side 0 is the road side). @param {import('../engine/types').LngLat} at */
export function plotAt(at) {
  const { toLngLat } = makeProjection(at);
  return [[-30, -20], [30, -20], [30, 20], [-30, 20]].map((p) => toLngLat(/** @type {[number, number]} */ (p)));
}

/** Index of the longest side of a metre ring. @param {[number, number][]} ring */
export const longestSide = (ring) => ring.reduce((best, p, i) => { const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); return l > best[0] ? [l, i] : best; }, [-1, 0])[1];

/** Text for a rule value and unit. The unit may start with ":" (as in "8: 1 (max)"). @param {{ value: number|string, unit: string }} r */
export const ruleValue = (r) => `${r.value}${r.unit ? (r.unit.startsWith(':') ? r.unit : ' ' + r.unit) : ''}`;

/** Long text values go in the body of a rule card, short ones in its title row. @param {{ value: number|string }} r */
export const isShortValue = (r) => String(r.value).length <= 14;

/** Zone facts from a BMA zone reply: { code, far } or null. @param {any} r */
export function zoneFacts(r) {
  const p = r?.ok ? r.data?.features?.[0]?.properties : null;
  return p ? { code: /** @type {string} */ (p.zone?.value ?? ''), far: /** @type {number|null} */ (p.far?.value ?? null) } : null;
}

/** The supported zone (ย.8, ย.9 or ย.10) of a BMA zone code such as 'ย.9-19', or '' for any other zone. @param {string} code */
export const supportedZone = (code) => { const d = zoneDef(code); return d?.status === 'supported' ? d.code : ''; }; // FEAT-23: from the zone table

/** True when the floors above the ground floor have more than one plate size (more than 1 m² apart): the building steps back as it rises.
 * @param {{ short: string, per: number }[]} rows */
export function stepsBack(rows) {
  const per = rows.filter((r) => r.short !== 'G').map((r) => r.per);
  return per.length > 1 && Math.max(...per) - Math.min(...per) > 1;
}
