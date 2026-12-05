// @ts-check
// FEAT-06: internal wrapper around polygon-clipping (not part of the public geo API).
// It snaps to 1 mm, closes and opens rings, and returns [] on any failure.
import pc from 'polygon-clipping';
import { snap } from './polygon.js';

const toPc = (/** @type {import('../types').MultiPoly} */ mp) =>
  mp.map((poly) => poly.map((r) => { const s = r.map(snap); return [...s, s[0]]; }));
const fromPc = (/** @type {import('polygon-clipping').MultiPolygon} */ mp) =>
  mp.map((poly) => poly.map((r) => r.slice(0, -1)));

// shortcut: any clipping failure returns [], the caller must flag an empty result
/** @param {'difference'|'union'|'intersection'} op
 * @param {import('../types').MultiPoly} subject @param {import('../types').MultiPoly[]} clips
 * @returns {import('../types').MultiPoly} */
export function clip(op, subject, ...clips) {
  if (!subject.length) return [];
  try {
    return fromPc(pc[op](toPc(subject), ...clips.map(toPc)));
  } catch {
    return [];
  }
}
