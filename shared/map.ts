// The office floor plan as data: rooms, walls with open doorways, furniture, seats and interaction spots.
// Units: tiles of 32 px. Everything the game, the NPCs and the tests need comes from here.
import { ROOM_CAP, type Dir } from './protocol';

export const TILE = 32, COLS = 94, ROWS = 45;
export const MAP_W = COLS * TILE, MAP_H = ROWS * TILE;          // 3008 × 1440 (= WORLD in shared/protocol.ts)
const px = (t: number) => Math.round(t * TILE);

export type Floor = 'wood' | 'wood2' | 'carpet' | 'carpet2' | 'dark' | 'hall' | 'arcade' | 'rug' | 'tile' | 'tile2' | 'nap' | 'marble';
export interface Room { id: string; name: string; x0: number; y0: number; x1: number; y1: number; floor: Floor; glass?: boolean }

// interiors, inclusive tile ranges; everything not carved out is wall
export const ROOMS: Room[] = [
  { id: 'priya', name: 'PRIYA · MANAGER', x0: 1, y0: 1, x1: 22, y1: 11, floor: 'wood' },
  { id: 'meeting', name: 'MEETING ROOM', x0: 24, y0: 1, x1: 51, y1: 11, floor: 'carpet', glass: true },
  { id: 'server', name: 'SERVER ROOM', x0: 53, y0: 1, x1: 66, y1: 11, floor: 'dark' },
  { id: 'multi', name: 'MULTIPLAYER WORKSPACE', x0: 68, y0: 1, x1: 92, y1: 27, floor: 'carpet2' },
  { id: 'hallA', name: '', x0: 1, y0: 13, x1: 66, y1: 15, floor: 'hall' },
  { id: 'ai', name: 'AI TEAM', x0: 1, y0: 17, x1: 30, y1: 27, floor: 'wood2' },
  { id: 'hr', name: 'MAYA · HR', x0: 32, y0: 17, x1: 46, y1: 27, floor: 'wood' },
  { id: 'focus', name: 'FOCUS BOOTHS', x0: 48, y0: 17, x1: 66, y1: 27, floor: 'carpet' },
  { id: 'hallB', name: '', x0: 1, y0: 29, x1: 92, y1: 31, floor: 'hall' },
  { id: 'game', name: 'GAME ROOM', x0: 1, y0: 33, x1: 20, y1: 43, floor: 'arcade' },
  { id: 'lounge', name: 'LOUNGE', x0: 22, y0: 33, x1: 39, y1: 43, floor: 'rug' },
  { id: 'kitchen', name: 'KITCHEN + CAFE', x0: 41, y0: 33, x1: 62, y1: 43, floor: 'tile' },
  { id: 'nap', name: 'NAP ROOM', x0: 64, y0: 33, x1: 73, y1: 43, floor: 'nap' },
  { id: 'rest', name: 'RESTROOM', x0: 75, y0: 33, x1: 80, y1: 43, floor: 'tile2' },
  { id: 'lobby', name: 'ELEVATOR LOBBY', x0: 82, y0: 33, x1: 92, y1: 43, floor: 'marble' },
];
// open doorways (tile ranges carved out of the walls)
export const DOORS: [number, number, number, number][] = [
  [10, 12, 12, 12], [36, 12, 38, 12], [58, 12, 60, 12],                                  // top rooms ↔ hall A
  [67, 13, 67, 15],                                                                       // hall A ↔ multiplayer workspace
  [14, 16, 16, 16], [38, 16, 40, 16], [55, 16, 57, 16],                                  // hall A ↔ middle rooms
  [6, 28, 8, 28], [78, 28, 80, 28],                                                      // AI team, workspace ↔ hall B
  [9, 32, 11, 32], [33, 32, 35, 32], [56, 32, 58, 32], [67, 32, 69, 32], [76, 32, 78, 32], [83, 32, 85, 32],   // hall B ↔ bottom rooms
  [21, 37, 21, 39], [40, 37, 40, 39],                                                    // game ↔ lounge ↔ kitchen
];

// furniture: footprint in tiles (solid unless solid:false); art kinds are drawn in art.ts
export interface Furn { kind: string; x: number; y: number; w: number; h: number; solid?: boolean; label?: string }
// things painted on a wall face (the row of wall right above a room)
export interface Decor { kind: 'window' | 'notice' | 'whiteboard' | 'tv' | 'lunch' | 'elevator' | 'sign' | 'alarm' | 'clock' | 'poster' | 'wc'; x: number; y: number; w: number; label?: string }
export type SeatKind = 'desk' | 'laptop' | 'chair' | 'sofa' | 'dining' | 'pod' | 'couch' | 'stall';
export interface Seat { id: string; x: number; y: number; dir: Dir; kind: SeatKind; room: string; label: string; approach?: { x: number; y: number } }
export type SpotKind = 'coffee' | 'lunch' | 'sink' | 'fridge' | 'cooler' | 'board' | 'dashboard' | 'rack' | 'arcade' | 'foosball' | 'shelf' | 'reception' | 'elevator' | 'wardrobe' | 'notice' | 'alarm' | 'handwash';
export interface Spot { id: string; kind: SpotKind; x: number; y: number; dir: Dir; label: string }

export const FURN: Furn[] = [], DECOR: Decor[] = [], SEATS: Seat[] = [], SPOTS: Spot[] = [];
const furn = (kind: string, x: number, y: number, w: number, h: number, extra: Partial<Furn> = {}) => { FURN.push({ kind, x, y, w, h, ...extra }); };
const seat = (id: string, x: number, y: number, dir: Dir, kind: SeatKind, room: string, label: string, approach?: { x: number; y: number }) =>
  SEATS.push({ id, x: px(x), y: Math.round(y), dir, kind, room, label, approach });
const spot = (id: string, kind: SpotKind, x: number, y: number, dir: Dir, label: string) => SPOTS.push({ id, kind, x: px(x), y: px(y), dir, label });

/** a workstation: desk with monitor and/or laptop, chair and seat on the south side (sitter faces up) */
function workstation(id: string, x: number, y: number, w: number, room: string, label: string, kit: 'desktop' | 'laptop' | 'both', name?: string) {
  furn('desk-' + kit, x, y, w, 2, { label: name });
  seat(id, x + w / 2, px(y + 2) + 22, 'up', kit === 'laptop' ? 'laptop' : 'desk', room, label);
}
/** a desk you sit behind, facing down at visitors (manager, HR) */
function bossDesk(id: string, x: number, y: number, room: string, label: string) {
  furn('chair-back', x + 2, y - 1.2, 1, 1, { solid: false });
  furn('desk-both', x, y, 5, 2);
  seat(id, x + 2.5, px(y) - 2, 'down', 'desk', room, label);
}

// ── PRIYA / MANAGER
DECOR.push({ kind: 'window', x: 2, y: 0, w: 5 }, { kind: 'notice', x: 15, y: 0, w: 3, label: 'GOALS' }, { kind: 'window', x: 19, y: 0, w: 3 });
furn('bookshelf', 2, 1, 3, 1); furn('plant', 21, 1, 1, 1); furn('plant', 1, 10, 1, 1);
bossDesk('priya-desk', 9, 4, 'priya', 'Priya\'s desk');
furn('armchair', 9, 8, 1.4, 1.2); furn('armchair', 14, 8, 1.4, 1.2);
seat('priya-arm1', 9.7, px(9.2) + 4, 'up', 'chair', 'priya', 'Armchair'); seat('priya-arm2', 14.7, px(9.2) + 4, 'up', 'chair', 'priya', 'Armchair');
furn('rug', 7, 7, 10, 4, { solid: false });
spot('priya-shelf', 'shelf', 3.5, 2.4, 'up', 'Read a book');
spot('priya-notice', 'notice', 16.5, 1.6, 'up', 'Read the goals board');

// ── MEETING ROOM (glass walls, whiteboard, wall TV, long table)
DECOR.push({ kind: 'whiteboard', x: 26, y: 0, w: 6 }, { kind: 'tv', x: 42, y: 0, w: 5 }, { kind: 'clock', x: 36, y: 0, w: 1 });
furn('meeting-table', 30, 4, 14, 3);
for (let i = 0; i < 5; i++) {
  const cx = 31.4 + i * 2.8;
  furn('chair', cx - 0.5, 2.9, 1, 1, { solid: false }); seat(`meet-n${i}`, cx, px(4) - 2, 'down', 'chair', 'meeting', 'Meeting chair');
  furn('chair', cx - 0.5, 7, 1, 1, { solid: false }); seat(`meet-s${i}`, cx, px(7) + 26, 'up', 'chair', 'meeting', 'Meeting chair');
}
furn('plant', 24, 10, 1, 1); furn('plant', 50, 10, 1, 1);
spot('board', 'board', 29, 1.7, 'up', 'Open the whiteboard (30-day plan)');
spot('dashboard', 'dashboard', 44.5, 1.7, 'up', 'Live eval dashboard');

// ── SERVER ROOM
for (let i = 0; i < 4; i++) furn('rack', 54 + i * 3, 1, 2, 2);
DECOR.push({ kind: 'alarm', x: 65, y: 0, w: 1 });
workstation('server-desk', 56, 6, 5, 'server', 'Monitoring desk', 'desktop');
spot('rack', 'rack', 58, 3.6, 'up', 'Check the GPU racks');
spot('alarm', 'alarm', 65.6, 1.6, 'up', 'Check the alarm light');

// ── MULTIPLAYER WORKSPACE: one desk (P1…) per player slot (ROOM_CAP)
DECOR.push({ kind: 'window', x: 70, y: 0, w: 6 }, { kind: 'window', x: 79, y: 0, w: 6 }, { kind: 'poster', x: 88, y: 0, w: 2, label: 'SHIP ON EVALS' });
export const PLAYER_DESKS: string[] = [];
for (let i = 0; i < ROOM_CAP; i++) {
  const col = i % 2, row = Math.floor(i / 2), id = 'P' + (i + 1);
  workstation(id, 71 + col * 11, 3 + row * 5, 5, 'multi', 'Desk ' + id, 'both', id);
  PLAYER_DESKS.push(id);
}
furn('plant', 68, 1, 1, 1); furn('plant', 92, 1, 1, 1); furn('plant', 68, 26, 1, 1); furn('plant', 92, 26, 1, 1);
furn('bookshelf', 89, 8, 3, 1); spot('multi-shelf', 'shelf', 90.5, 9.6, 'up', 'Read a book');

// ── AI TEAM: named desks + a shared laptop bench (laptops anyone can use)
DECOR.push({ kind: 'poster', x: 4, y: 16, w: 3, label: 'EVALS > VIBES' }, { kind: 'clock', x: 24, y: 16, w: 1 });
export const NAMED_DESKS = { amisha: 'desk-amisha', shah: 'desk-shah', deepseek: 'desk-deepseek', sam: 'desk-sam' } as const;
/** desks that belong to NPCs: no player may claim them */
export const NPC_DESKS = new Set(['priya-desk', 'maya-desk', 'desk-shah', 'desk-deepseek', 'desk-sam']);
workstation('desk-amisha', 2, 18, 5, 'ai', 'AMISHA\'s desk', 'both', 'AMISHA');
workstation('desk-shah', 8, 18, 5, 'ai', 'SHAH\'s desk', 'both', 'SHAH');
workstation('desk-deepseek', 19, 18, 5, 'ai', 'DEEPSEEK\'s desk', 'both', 'DEEPSEEK');
workstation('desk-sam', 25, 18, 5, 'ai', 'SAM\'s desk', 'both', 'SAM');
furn('bench', 4, 23, 20, 1.5);
for (let i = 0; i < 4; i++) { furn('laptop-open', 5.6 + i * 5, 23.2, 1.2, 0.8, { solid: false }); seat('bench-' + (i + 1), 6.2 + i * 5, px(24.5) + 24, 'up', 'laptop', 'ai', 'Laptop bench'); }
furn('plant', 1, 26, 1, 1); furn('plant', 29, 26, 1, 1);

// ── MAYA / HR
bossDesk('maya-desk', 37, 20, 'hr', 'Maya\'s desk');
furn('bookshelf', 33, 17, 3, 1); furn('plant', 45, 17, 1, 1);
DECOR.push({ kind: 'notice', x: 41, y: 16, w: 3, label: 'HR' });
furn('armchair', 36, 24, 1.4, 1.2); furn('armchair', 40.6, 24, 1.4, 1.2);
seat('hr-arm1', 36.7, px(25.2) + 4, 'up', 'chair', 'hr', 'Armchair'); seat('hr-arm2', 41.3, px(25.2) + 4, 'up', 'chair', 'hr', 'Armchair');
spot('hr-shelf', 'shelf', 34.5, 18.6, 'up', 'Read a book'); spot('hr-notice', 'notice', 42.5, 17.6, 'up', 'Read the HR board');

// ── FOCUS BOOTHS: two quiet laptop booths
for (const bx of [49, 59]) {
  furn('partition', bx, 17, 0.4, 5); furn('partition', bx + 5.6, 17, 0.4, 5);
  furn('desk-laptop', bx + 1, 18, 4, 1.5); furn('lamp', bx + 1.1, 17.4, 0.8, 0.8, { solid: false });
  seat(bx === 49 ? 'booth-1' : 'booth-2', bx + 3, px(19.5) + 22, 'up', 'laptop', 'focus', 'Focus booth');
}
furn('beanbag', 51, 25, 1.4, 1.2); furn('beanbag', 61, 25, 1.4, 1.2);
seat('bean-1', 51.7, px(26.2) + 2, 'up', 'couch', 'focus', 'Bean bag'); seat('bean-2', 61.7, px(26.2) + 2, 'up', 'couch', 'focus', 'Bean bag');

// ── halls
for (const x of [5, 30, 50]) furn('plant', x, 13, 1, 1);
for (const x of [20, 45, 62, 88]) furn('plant', x, 29, 1, 1);

// ── GAME ROOM: arcade, TV with console, foosball, couch
furn('arcade', 2, 33, 2, 1.6); furn('arcade', 5, 33, 2, 1.6);
spot('arcade-1', 'arcade', 3, 35.4, 'up', 'Play NEON DODGE'); spot('arcade-2', 'arcade', 6, 35.4, 'up', 'Play BYTE RACER');
furn('tv-stand', 12, 33, 5, 1.2);
furn('couch', 12, 37, 5, 1.3);
for (let i = 0; i < 3; i++) seat('game-couch-' + i, 13 + i * 1.5, px(38.3) + 4, 'up', 'couch', 'game', 'Couch (console)');
furn('foosball', 4, 39.5, 4, 2);
spot('foos-l', 'foosball', 3.3, 41, 'right', 'Play foosball'); spot('foos-r', 'foosball', 8.7, 41, 'left', 'Play foosball');
furn('beanbag', 15, 41, 1.4, 1.2); seat('bean-3', 15.7, px(42.2) + 2, 'up', 'couch', 'game', 'Bean bag');

// ── LOUNGE
furn('sofa', 24, 34, 6, 1.5);
for (let i = 0; i < 3; i++) seat('sofa-' + i, 25 + i * 2, px(34) + 30, 'down', 'sofa', 'lounge', 'Sofa');
furn('coffee-table', 25, 37, 4, 1.2);
furn('armchair', 24.6, 40, 1.4, 1.2); furn('armchair', 28.2, 40, 1.4, 1.2);
seat('lounge-arm1', 25.3, px(41.2) + 4, 'up', 'chair', 'lounge', 'Armchair'); seat('lounge-arm2', 28.9, px(41.2) + 4, 'up', 'chair', 'lounge', 'Armchair');
furn('lamp', 31, 33, 1, 1); furn('bookshelf', 36, 33, 3, 1); furn('plant', 39, 42, 1, 1);
spot('lounge-shelf', 'shelf', 37.5, 34.6, 'up', 'Read a book');

// ── KITCHEN + CAFE: counter (coffee machine, microwave, sink), fridge, two lunch tables
DECOR.push({ kind: 'lunch', x: 48, y: 32, w: 4 });
furn('counter', 41, 33, 12, 1.3);
furn('fridge', 53, 33, 2, 1.5); furn('cooler', 61, 33, 1, 1);
spot('coffee', 'coffee', 42.3, 35, 'up', 'Make coffee'); spot('lunch', 'lunch', 44.5, 35, 'up', 'Heat up lunch');
spot('sink', 'sink', 46.6, 35, 'up', 'Wash your mug'); spot('fridge', 'fridge', 54, 35.2, 'up', 'Open the fridge'); spot('cooler', 'cooler', 61.5, 34.6, 'up', 'Water');
for (const tx of [44, 54]) {
  furn('dining-table', tx, 38, 4, 2);
  for (let i = 0; i < 2; i++) {
    const cx = tx + 1 + i * 2;
    furn('chair', cx - 0.5, 37, 1, 1, { solid: false }); seat(`dine-${tx}-n${i}`, cx, px(38) - 2, 'down', 'dining', 'kitchen', 'Lunch table');
    furn('chair', cx - 0.5, 40, 1, 1, { solid: false }); seat(`dine-${tx}-s${i}`, cx, px(40) + 26, 'up', 'dining', 'kitchen', 'Lunch table');
  }
}
furn('plant', 41, 42, 1, 1); furn('plant', 62, 42, 1, 1);

// ── NAP ROOM: two pods (lie down inside, stand up in front)
for (const [i, tx] of [[1, 65], [2, 69]] as const) {
  furn('nap-pod', tx, 36, 3, 4);
  seat('pod-' + i, px(tx + 1.5) / TILE, px(37.4), 'down', 'pod', 'nap', 'Nap pod', { x: px(tx + 1.5), y: px(40.9) });
}
furn('lamp', 72, 33, 1, 1);

// ── RESTROOM
DECOR.push({ kind: 'wc', x: 76, y: 32, w: 3 });
furn('stall', 75, 40, 2.9, 3.9); furn('stall', 78, 40, 2.9, 3.9);
seat('stall-1', 76.4, px(42.2), 'down', 'stall', 'rest', 'Restroom stall', { x: px(76.4), y: px(40) - 4 });
seat('stall-2', 79.4, px(42.2), 'down', 'stall', 'rest', 'Restroom stall', { x: px(79.4), y: px(40) - 4 });
furn('washbasin', 79, 33, 2, 1);
spot('handwash', 'handwash', 80, 34.6, 'up', 'Wash your hands');

// ── ELEVATOR LOBBY: two elevators (spawn points), reception, EVAL OPS sign
DECOR.push({ kind: 'elevator', x: 86, y: 32, w: 2 }, { kind: 'elevator', x: 89, y: 32, w: 2 }, { kind: 'sign', x: 91, y: 32, w: 1 });
furn('reception', 85, 38, 6, 1.5, { label: 'EVAL OPS' });
furn('wardrobe', 82, 39, 1, 2);
furn('plant', 82, 42, 1, 1); furn('plant', 92, 42, 1, 1);
spot('elevator-1', 'elevator', 87, 33.9, 'up', 'Take the elevator (new room)'); spot('elevator-2', 'elevator', 90, 33.9, 'up', 'Take the elevator (new room)');
spot('reception', 'reception', 88, 37.4, 'down', 'Ask reception');
spot('wardrobe', 'wardrobe', 83.6, 40.2, 'left', 'Change character');
export const SPAWNS = [{ x: px(87), y: px(34.3) }, { x: px(90), y: px(34.3) }];

// ───────────────────────── collision + navigation
export const WALL = 1;
export const grid: Uint8Array = (() => {
  const g = new Uint8Array(COLS * ROWS).fill(WALL);
  const carve = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * COLS + x] = 0; };
  for (const r of ROOMS) carve(r.x0, r.y0, r.x1, r.y1);
  for (const d of DOORS) carve(...d);
  return g;
})();
export const isWall = (tx: number, ty: number) => tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS || grid[ty * COLS + tx] === WALL;
export const SOLIDS = FURN.filter(f => f.solid !== false).map(f => ({ x: px(f.x), y: px(f.y), w: px(f.w), h: px(f.h) }));

/** can a character's feet (x, y) stand here? feet box 20×8 px */
export function blockedAt(x: number, y: number): boolean {
  const l = x - 10, r = x + 10, t = y - 8, b = y;
  for (let ty = Math.floor(t / TILE); ty <= Math.floor(b / TILE); ty++)
    for (let tx = Math.floor(l / TILE); tx <= Math.floor(r / TILE); tx++) if (isWall(tx, ty)) return true;
  return SOLIDS.some(s => r > s.x && l < s.x + s.w && b > s.y && t < s.y + s.h);
}

// nav grid for NPC paths: a tile is walkable if a character can stand at its centre
export const walkable: Uint8Array = (() => {
  const w = new Uint8Array(COLS * ROWS);
  for (let ty = 0; ty < ROWS; ty++) for (let tx = 0; tx < COLS; tx++) w[ty * COLS + tx] = blockedAt(tx * TILE + 16, ty * TILE + 20) ? 0 : 1;
  return w;
})();
const canWalk = (tx: number, ty: number) => tx >= 0 && ty >= 0 && tx < COLS && ty < ROWS && walkable[ty * COLS + tx] === 1;

/** nearest walkable tile to a pixel position (search rings outwards) */
export function nearestWalkable(x: number, y: number): [number, number] | null {
  const cx = Math.floor(x / TILE), cy = Math.floor((y - 4) / TILE);
  for (let r = 0; r < 6; r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
      if ((Math.abs(dx) === r || Math.abs(dy) === r) && canWalk(cx + dx, cy + dy)) return [cx + dx, cy + dy];
  return null;
}

/** A* over the tile grid (8 directions, no corner cutting). Returns pixel waypoints ending exactly at (x1, y1), or null. */
export function findPath(x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] | null {
  const s = nearestWalkable(x0, y0), e = nearestWalkable(x1, y1);
  if (!s || !e) return null;
  const N = COLS * ROWS, start = s[1] * COLS + s[0], goal = e[1] * COLS + e[0];
  const gs = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const open: number[] = [start], f = new Float32Array(N).fill(Infinity);
  const h = (i: number) => { const dx = Math.abs(i % COLS - e[0]), dy = Math.abs(((i / COLS) | 0) - e[1]); return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy); };
  gs[start] = 0; f[start] = h(start);
  while (open.length) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;   // shortcut: linear open list, fine for 94×45 tiles
    const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % COLS, cy = (cur / COLS) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (!canWalk(nx, ny) || (dx && dy && (!canWalk(cx + dx, cy) || !canWalk(cx, cy + dy)))) continue;
      const ni = ny * COLS + nx, ng = gs[cur] + (dx && dy ? Math.SQRT2 : 1);
      if (ng < gs[ni]) { gs[ni] = ng; from[ni] = cur; f[ni] = ng + h(ni); open.push(ni); }
    }
  }
  if (start !== goal && from[goal] < 0) return null;
  const tiles: number[] = []; for (let i = goal; i !== -1 && i !== start; i = from[i]) tiles.push(i);
  const pts = tiles.reverse().map(i => ({ x: (i % COLS) * TILE + 16, y: ((i / COLS) | 0) * TILE + 20 }));
  pts.push({ x: x1, y: y1 });
  return pts;
}

// seats on upholstery (armchair, sofa, couch, bean bag): you sit on the furniture and get up in front of it
for (const s of SEATS) {
  if (s.approach || !blockedAt(s.x, s.y)) continue;
  const r = SOLIDS.find(o => s.x >= o.x && s.x <= o.x + o.w && s.y - 6 >= o.y && s.y - 6 <= o.y + o.h);
  if (r) s.approach = { x: s.x, y: r.y + r.h + 14 };
}

export const roomAt = (x: number, y: number) => ROOMS.find(r => x >= r.x0 * TILE && x < (r.x1 + 1) * TILE && y >= r.y0 * TILE && y < (r.y1 + 1) * TILE);
export const seatById = (id: string) => SEATS.find(s => s.id === id);
export const standPoint = (s: Seat) => s.approach ?? { x: s.x, y: s.y };

/** shared things only one person can use at a time: every seat, plus the arcade machines and foosball sides */
export const EXCLUSIVE = new Map<string, { x: number; y: number }>([
  ...SEATS.map(s => [s.id, standPoint(s)] as [string, { x: number; y: number }]),
  ...SPOTS.filter(s => s.kind === 'arcade' || s.kind === 'foosball').map(s => [s.id, { x: s.x, y: s.y }] as [string, { x: number; y: number }]),
]);

/** movement with collision: each axis separately so you slide along walls; same speed diagonally. A long frame (low FPS) is split
 * into sub-steps of at most 0.05 s, so slow machines walk at normal speed but can never skip through a wall; a frozen tab
 * (dt > 0.25 s) only moves 0.25 s worth. */
export function moveWithCollision(x: number, y: number, vx: number, vy: number, speed: number, dt: number) {
  const l = Math.hypot(vx, vy);
  if (!l) return { x, y };
  for (let left = Math.min(dt, .25); left > 1e-6; left -= .05) {
    const step = speed * Math.min(left, .05);
    const nx = Math.max(0, Math.min(MAP_W, x + vx / l * step)), ny = Math.max(0, Math.min(MAP_H, y + vy / l * step));
    if (!blockedAt(nx, y)) x = nx;
    if (!blockedAt(x, ny)) y = ny;
  }
  return { x, y };
}
/** nearest free floor to (x, y): for spawns and positions that ended up inside something */
export function safeSpot(x: number, y: number) {
  if (!blockedAt(x, y)) return { x, y };
  const t = nearestWalkable(x, y);
  return t ? { x: t[0] * TILE + 16, y: t[1] * TILE + 20 } : { x: SPAWNS[0].x, y: SPAWNS[0].y };
}
