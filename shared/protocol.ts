// Messages between the game client and the room server (one Durable Object per room).
// The server is the authority: it validates everything it receives and decides desks, room capacity and who the owner is.

export const ROOM_CAP = 10;
export const WORLD = { w: 3008, h: 1440 };                      // keep in sync with client/src/map/layout.ts
export const DIRS = ['down', 'left', 'right', 'up'] as const;
export type Dir = (typeof DIRS)[number];

// character ids from client/public/chars/characters.json; 'amisha' is reserved for the verified owner
export const CHARACTER_IDS = ['amisha', 'shah', 'deepseek', 'sam', 'maya', 'priya', 'avatar-01', 'avatar-02', 'avatar-03', 'avatar-04',
  'avatar-05', 'avatar-06', 'avatar-07', 'avatar-08', 'avatar-09', 'avatar-10'] as const;
export const OWNER_CHARACTER = 'amisha';
export const FALLBACK_CHARACTER = 'avatar-01';
export const OUTFIT_IDS = ['hoodie', 'suit', 'sweater'] as const;

/** what a player is doing: drives the pose other players see */
export const POSES = ['stand', 'walk', 'sit', 'eat', 'sleep', 'play', 'jump', 'desk'] as const;
export type Pose = (typeof POSES)[number];

export interface Motion { x: number; y: number; dir: Dir; pose: Pose; mug: boolean; food: boolean }
export interface Profile { name: string; char: string; outfit: string }
export interface PlayerView extends Profile, Motion { id: string; desk: number; owner: boolean }

export type ClientMsg =
  | { t: 'hello'; profile: Profile; motion: Motion }
  | { t: 'move'; motion: Motion }
  | { t: 'profile'; profile: Profile }
  | { t: 'chat'; text: string }
  | { t: 'owner'; sig: string }                                 // ECDSA signature over ownerChallenge(nonce)
  | { t: 'admin' };                                             // owner only: list every room

export type ServerMsg =
  | { t: 'welcome'; id: string; nonce: string; room: string; cap: number; players: PlayerView[] }
  | { t: 'full'; room: string; cap: number }
  | { t: 'join'; player: PlayerView }
  | { t: 'leave'; id: string }
  | { t: 'move'; id: string; motion: Motion }
  | { t: 'profile'; id: string; profile: Profile; owner: boolean; desk: number }
  | { t: 'chat'; id: string; name: string; text: string; at: number }
  | { t: 'owner'; ok: boolean }
  | { t: 'admin'; rooms: RoomSummary[] }
  | { t: 'error'; message: string };

export interface RoomSummary { room: string; count: number; players: { name: string; char: string; pose: Pose; owner: boolean }[]; updated: number }

export const ownerChallenge = (nonce: string) => `evalops-owner|${nonce}`;
export const OWNER_DESK = -2;                                   // the AMISHA desk in the AI team room

// ── validation (server side trust boundary; also used by the client on what it receives)
const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
export const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max).trim() : '');
export const cleanRoom = (v: string) => v.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24) || 'lobby';

export function parseMotion(m: unknown): Motion | null {
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  if (!isNum(o.x, 0, WORLD.w) || !isNum(o.y, 0, WORLD.h) || !DIRS.includes(o.dir as Dir) || !POSES.includes(o.pose as Pose)) return null;
  return { x: Math.round(o.x), y: Math.round(o.y), dir: o.dir as Dir, pose: o.pose as Pose, mug: o.mug === true, food: o.food === true };
}

export function parseProfile(p: unknown, isOwner: boolean): Profile | null {
  if (!p || typeof p !== 'object') return null;
  const o = p as Record<string, unknown>;
  const name = cleanText(o.name, 14) || 'Engineer';
  let char = CHARACTER_IDS.includes(o.char as never) ? (o.char as string) : FALLBACK_CHARACTER;
  if (char === OWNER_CHARACTER && !isOwner) char = FALLBACK_CHARACTER;          // the owner's character is not for anyone else
  const outfit = OUTFIT_IDS.includes(o.outfit as never) ? (o.outfit as string) : 'hoodie';
  return { name, char, outfit };
}

export function parseClientMsg(raw: string): ClientMsg | null {
  if (raw.length > 4096) return null;
  let m: unknown;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== 'object' || typeof (m as { t?: unknown }).t !== 'string') return null;
  return m as ClientMsg;                                         // fields are validated per type by the receiver
}
