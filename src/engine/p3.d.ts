// FEAT-23/27/28/29/30: phase 3 contract (types only, no runtime code). Written by the lead before the agents start.
// Agents build against these shapes. Change them only through the lead.

/** FEAT-27: building types. Each id needs verified rules in engine/rules before the UI offers it. */
export type BuildingTypeId = 'condo' | 'office' | 'hotel' | 'retail' | 'mixed';

/** FEAT-23: one zone of the 2556 Bangkok plan, as data. Missing values are null, never guessed. */
export interface ZoneDef {
  code: string;                       // 'ย.10', 'พ.3', ...
  group: 'ย' | 'พ' | 'อ' | 'ก' | 'ส' | 'ศ' | 'other';
  nameEn: string; nameTh: string;
  colour: string;                     // plan map colour (hex), for the zoning map legend
  far: number | null; osrPctGfa: number | null;
  article: string; source: string;    // Gazette article and URL
  tag: 'V' | 'I';                     // V = read in the Gazette text; I = secondary source
  status: 'supported' | 'preview' | 'unsupported'; // supported = every rule checked; preview = FAR/OSR only, use conditions not checked
  useRules: Partial<Record<BuildingTypeId, UseRule>>;
}
/** A plan-level use condition for one building type in one zone. */
export interface UseRule {
  allowed: boolean | 'conditional' | 'unknown';
  maxGfaM2?: number; minRowM?: number; nearStationM?: number; maxRooms?: number;
  note: string; article: string; tag: 'V' | 'I';
}

/** FEAT-28: one space in the brief (an amenity from the catalogue or a custom space). */
export interface SpaceReq {
  id: string;                         // stable id ('gym', 'custom-1', ...)
  name: string;                       // display name (catalogue key or user text)
  custom: boolean;
  qty: number;                        // how many of this space per floor it is on
  areaM2: number;                     // area of one, net
  w?: number; d?: number;             // optional dimensions in metres (w x d); areaM2 = w * d when both are set
  shape: 'any' | 'rect' | 'square' | 'long';
  floors: { mode: 'one' | 'some' | 'all'; list: number[] }; // floor indices, 0 = ground; 'all' ignores list
  adjacent: string[];                 // ids of spaces it should sit next to (soft constraint)
  daylight: boolean;                  // needs an outside wall
  frontage: boolean;                  // wants the road side (ground floor retail, lobby)
}
export interface Program { type: BuildingTypeId; spaces: SpaceReq[] }

/** FEAT-29/33: the layout of one floor of one design, in local metres (same frame as the engine plates). */
export interface Room {
  id: string; kind: 'unit' | 'space' | 'core' | 'corridor' | 'lobby' | 'service' | 'free'; // service = stores and plant; free = ground-floor space the user can still use
  ref?: string;                       // SpaceReq id or unit type ('studio', 'one', 'two', 'room', 'ksuite', 'suite', 'shop')
  name?: string;                      // the user's own name for the room (an edit)
  poly: [number, number][]; holes?: [number, number][][];  // local metres
  area: number;                       // m², of poly minus holes
  daylight: boolean;                  // has an outside wall
  fr?: [number, number, number, number]; x?: [number, number]; // façade frame (origin, direction) and the stretch it takes: rooms with the same frame share straight walls
  door?: number[];                    // x, y on the corridor wall, and the direction of that wall
  parts?: { k: string; poly: [number, number][] }[]; // the inside: bath, kitchen, bed ... (units); stair, lift, lobby, shaft (core)
  core?: { lifts: number; stairs: number };
}
/** How many copies of one programme space fit on a floor. free = the largest free stretch left on that floor (m²). */
export interface SpaceFit { id: string; asked: number; got: number; free: number }
export interface FloorLayout {
  floor: number; ok: boolean; reason?: string;
  angle: number;
  rooms: Room[];
  score: { daylitPct: number; adjacencyMet: number; adjacencyTotal: number; efficiency: number; freeM2: number; coreM2: number; corridorM2: number }; // efficiency = rooms people use / plate
  unmet: string[];                    // SpaceReq ids that did not fit on this floor
  fit: SpaceFit[];
  rejected?: { n: number; code: string }[]; // edits that no longer apply
  applied?: number;                   // how many of the user's edits are in this layout
}
/** FEAT-35: totals of one design, counted from its floor layouts. */
export interface LayoutTotals { units: Record<string, number>; unitArea: Record<string, number>; sellableM2: number; usableM2: number; coreM2: number; corridorM2: number; freeM2: number; spacesM2: number; efficiency: number; daylitPct: number; darkM2: number }
export interface DesignLayout { design: 'A' | 'B' | 'C'; floors: FloorLayout[]; map: number[]; totals: LayoutTotals } // floors holds each different floor once; map[i] = its index for floor i

/** FEAT-30/36: user edits, kept per design and floor; the layout engine applies them after generation. */
export type Edit =
  | { op: 'use'; id: string; kind: Room['kind']; ref?: string; name?: string }
  | { op: 'split'; id: string }
  | { op: 'merge'; id: string; with: string }
  | { op: 'wall'; id: string; with: string; by: number }
  | { op: 'swap'; id: string; with: string };
export interface Facade { material: 'concrete' | 'glass' | 'brick' | 'metal' | 'stone'; colour: string; windowPct: number; }

/** FEAT-35: one practical or legal finding about the plot and the goals. Text: fz.<id> (title), fz.<id>.why; v fills the text. */
export interface Finding {
  id: string; kind: 'law' | 'practice' | 'assumption'; level: 'stop' | 'warn' | 'ok' | 'info'; about: 'plot' | 'goal' | 'space';
  v: Record<string, string | number>; space?: string; fixes: Fix[];
}
export interface Fix { id: string; v: Record<string, string | number>;   // text: fz.fix.<id>
  intent?: Record<string, unknown>; space?: { id: string; areaM2?: number; qty?: number; floor?: number; drop?: boolean; add?: boolean }; step?: number }
