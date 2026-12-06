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

/** FEAT-29: the layout of one floor of one design, in local metres (same frame as the engine plates). */
export interface Room {
  id: string; kind: 'unit' | 'space' | 'core' | 'corridor' | 'lobby';
  ref?: string;                       // SpaceReq id or unit type ('studio', 'one', 'two', 'room', 'suite', 'shop')
  rect: [number, number, number, number]; // x0, y0, x1, y1 in the floor's rotated frame (axis-aligned)
  poly: [number, number][];           // the room clipped to the plate, in local metres
  area: number;                       // m², of poly
  daylight: boolean;                  // touches the plate outline
}
export interface FloorLayout {
  floor: number; ok: boolean; reason?: string;
  angle: number;                      // radians; rect is in the frame rotated by -angle about origin
  rooms: Room[];
  score: { daylitPct: number; adjacencyMet: number; adjacencyTotal: number; efficiency: number }; // efficiency = sellable or usable / plate
  unmet: string[];                    // SpaceReq ids that did not fit on this floor
}
export interface DesignLayout { design: 'A' | 'B' | 'C'; floors: FloorLayout[]; ms: number }

/** FEAT-30: user edits, kept per design and floor; the layout engine applies them after generation. */
export type Edit =
  | { op: 'move'; id: string; dx: number; dy: number }
  | { op: 'resize'; id: string; rect: [number, number, number, number] }
  | { op: 'remove'; id: string }
  | { op: 'add'; room: Pick<Room, 'id' | 'kind' | 'ref' | 'rect'> };
export interface Facade { material: 'concrete' | 'glass' | 'brick' | 'metal' | 'stone'; colour: string; windowPct: number; }
