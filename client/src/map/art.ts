// Pixel art for the office, drawn with canvas 2D on a 2 px grid: outlines, a highlight edge and a shadow edge.
// drawBase() paints floors + walls + wall decor into one big canvas; drawFurn() paints one furniture piece into its own canvas
// (so the game can depth-sort it against people).
import { COLS, DECOR, DOORS, FURN, MAP_H, MAP_W, ROOMS, ROWS, TILE, isWall, type Floor, type Furn } from '../../../shared/map';

type Ctx = CanvasRenderingContext2D;
const C = { out: '#060b16', blue: '#00b4ff', red: '#ff2e4c', gold: '#ffc400', ok: '#2ee6a6', white: '#e8f4ff', steel: '#9aa9bf', dark: '#0b1530' };
const R = (g: Ctx, x: number, y: number, w: number, h: number, c: string) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
/** outlined block with a light top/left edge and a dark bottom/right edge */
function block(g: Ctx, x: number, y: number, w: number, h: number, fill: string, hi: string, sh: string) {
  R(g, x, y, w, h, C.out); R(g, x + 2, y + 2, w - 4, h - 4, fill); R(g, x + 2, y + 2, w - 4, 2, hi); R(g, x + 2, y + 2, 2, h - 4, hi); R(g, x + 2, y + h - 4, w - 4, 2, sh); R(g, x + w - 4, y + 2, 2, h - 4, sh);
}
const txt = (g: Ctx, s: string, x: number, y: number, c: string, size = 8, align: CanvasTextAlign = 'center') => {
  g.font = `${size}px 'Press Start 2P', monospace`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = c; g.fillText(s, Math.round(x), Math.round(y));
};
const hash = (a: number, b: number) => { let h = a * 374761393 + b * 668265263; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ───────────────────────── floors
const FLOORS: Record<Floor, [string, string, string]> = {          // base, line, accent
  wood: ['#3a2a24', '#2c1f1a', '#4a362d'], wood2: ['#2f2a3a', '#231f2d', '#3b3549'], carpet: ['#122a4a', '#0e2240', '#173560'],
  carpet2: ['#14203d', '#101a33', '#1a2a4f'], dark: ['#0a1020', '#070b16', '#0f1830'], hall: ['#1a2236', '#141b2c', '#222c45'],
  arcade: ['#1a0f2e', '#140b24', '#2a1748'], rug: ['#2a2036', '#21192b', '#352a45'], tile: ['#c9d3df', '#a9b5c4', '#dde5ee'],
  tile2: ['#b8c8d8', '#9aaabb', '#d0dce8'], nap: ['#0d1430', '#0a1028', '#141c40'], marble: ['#d7dde6', '#bcc4cf', '#eef2f7'],
};
function floorTile(g: Ctx, f: Floor, tx: number, ty: number) {
  const [base, line, acc] = FLOORS[f], x = tx * TILE, y = ty * TILE, n = hash(tx, ty);
  R(g, x, y, TILE, TILE, base);
  switch (f) {
    case 'wood': case 'wood2':                                       // planks, staggered
      R(g, x, y + 15, TILE, 2, line); R(g, x, y + 31, TILE, 1, line); R(g, x + ((ty % 2) ? 8 : 24), y, 2, 15, line); R(g, x + ((ty % 2) ? 24 : 8), y + 17, 2, 14, line);
      if (n > .7) R(g, x + 4 + n * 16, y + 6, 6, 2, acc); break;
    case 'carpet': case 'carpet2': case 'rug': case 'nap':
      for (let i = 0; i < 5; i++) R(g, x + hash(tx * 7 + i, ty) * 30, y + hash(tx, ty * 5 + i) * 30, 2, 2, i % 2 ? line : acc); break;
    case 'tile': case 'tile2': case 'marble':
      R(g, x, y, TILE, 1, line); R(g, x, y, 1, TILE, line); if ((tx + ty) % 2) R(g, x + 1, y + 1, TILE - 1, TILE - 1, acc);
      if (f === 'marble' && n > .6) { R(g, x + 6, y + 10 + n * 8, 12, 1, line); R(g, x + 18, y + 11 + n * 8, 8, 1, line); } break;
    case 'dark':                                                     // raised server floor
      R(g, x, y, TILE, 1, acc); R(g, x, y, 1, TILE, acc); R(g, x + 14, y + 14, 4, 4, line); break;
    case 'hall':
      R(g, x, y, TILE, 1, line); if (n > .8) R(g, x + 10, y + 12, 3, 3, acc); break;
    case 'arcade':                                                   // neon grid
      R(g, x, y, TILE, 1, '#3d1f6b'); R(g, x, y, 1, TILE, '#3d1f6b'); if (n > .85) R(g, x + 15, y + 15, 2, 2, C.red); break;
  }
}

// ───────────────────────── walls (3/4 view: a wall row right above floor shows its face)
const WALL_FACE = 26;
function wallTile(g: Ctx, tx: number, ty: number) {
  const x = tx * TILE, y = ty * TILE, below = !isWall(tx, ty + 1) && ty + 1 < ROWS;
  const glass = below && ROOMS.find(r => r.glass && tx >= r.x0 - 1 && tx <= r.x1 + 1 && (ty + 1 >= r.y0 && ty + 1 <= r.y1));
  R(g, x, y, TILE, TILE, '#0b1530');
  R(g, x, y, TILE, 2, '#16305e');
  if (below) {                                                       // the face, seen from the room below
    const fy = y + TILE - WALL_FACE;
    if (glass) { R(g, x, fy, TILE, WALL_FACE, '#7fd4ff40'); R(g, x, fy, TILE, 2, '#bfe9ff'); R(g, x + 30, fy, 2, WALL_FACE, '#bfe9ff88'); R(g, x + 6, fy + 5, 2, 12, '#ffffff55'); }
    else { R(g, x, fy, TILE, WALL_FACE, '#1d3566'); R(g, x, fy, TILE, 3, '#2a4a85'); R(g, x, y + TILE - 4, TILE, 2, '#0e1d3d'); R(g, x, y + TILE - 2, TILE, 2, C.blue + '99'); }
  }
  // glass side walls of the meeting room
  const side = ROOMS.find(r => r.glass && (tx === r.x0 - 1 || tx === r.x1 + 1) && ty >= r.y0 && ty <= r.y1);
  if (side) { R(g, x + 8, y, 16, TILE, '#7fd4ff33'); R(g, x + 8, y, 2, TILE, '#bfe9ff'); R(g, x + 22, y, 2, TILE, '#bfe9ff'); }
}

function decor(g: Ctx) {
  for (const d of DECOR) {
    const x = d.x * TILE, y = d.y * TILE + TILE - WALL_FACE, w = d.w * TILE, h = WALL_FACE - 4;
    switch (d.kind) {
      case 'window':
        block(g, x + 2, y - 2, w - 4, h, '#0b2a55', '#1b4a8a', '#071a38');
        for (let i = 0; i < w / 6; i++) R(g, x + 6 + i * 6, y + 6 + hash(i, d.x) * 10, 2, 2, hash(d.x, i) > .5 ? C.gold : '#7fd4ff');
        for (let i = 1; i < d.w; i++) R(g, x + i * TILE - 1, y - 2, 2, h, C.out); break;
      case 'notice':
        block(g, x + 4, y - 4, w - 8, h + 2, '#8a5a2b', '#a8733d', '#6b431f');
        [C.gold, '#ffd9de', '#c9f7e6', '#cdeeff'].forEach((c, i) => R(g, x + 10 + i * ((w - 24) / 4), y + 2 + (i % 2) * 4, 10, 8, c));
        if (d.label) txt(g, d.label, x + w / 2, y - 9, C.gold, 6); break;
      case 'whiteboard':
        block(g, x, y - 8, w, h + 6, '#f4f8fd', '#ffffff', '#c7d6e8');
        R(g, x + 12, y - 2, 40, 2, C.red); R(g, x + 12, y + 4, 60, 2, C.blue); R(g, x + 12, y + 10, 30, 2, C.ok);
        g.strokeStyle = C.blue; g.lineWidth = 2; g.strokeRect(x + 110, y - 3, 22, 12); g.strokeRect(x + 150, y - 3, 22, 12); R(g, x + 132, y + 2, 18, 2, C.blue);
        txt(g, '30-DAY PLAN', x + w - 50, y + 8, C.red, 6); break;
      case 'tv':
        block(g, x, y - 10, w, h + 8, '#05070d', '#1a2236', '#000');
        R(g, x + 6, y - 4, w - 12, h - 4, '#0b2a55');
        for (let i = 0; i < 6; i++) R(g, x + 12 + i * 22, y + 10 - i * 2 - (i % 2) * 3, 14, 4 + i * 2 + (i % 2) * 3, i > 3 ? C.ok : C.blue);
        txt(g, 'EVALS LIVE', x + w / 2, y - 1, C.white, 6); break;
      case 'clock':
        g.fillStyle = C.out; g.beginPath(); g.arc(x + 16, y + 8, 11, 0, 7); g.fill(); g.fillStyle = C.white; g.beginPath(); g.arc(x + 16, y + 8, 9, 0, 7); g.fill();
        R(g, x + 15, y + 2, 2, 7, C.out); R(g, x + 15, y + 8, 6, 2, C.red); break;
      case 'poster':
        block(g, x + 4, y - 6, w - 8, h + 4, '#1a0f2e', '#2a1748', '#100820'); txt(g, d.label ?? '', x + w / 2, y + 5, C.red, 5); break;
      case 'lunch':
        block(g, x, y - 4, w, h, '#2a1748', '#3d1f6b', '#1a0f2e'); txt(g, 'LUNCH', x + w / 2, y + 7, C.gold, 10);
        R(g, x + 8, y + 4, 4, 4, C.red); R(g, x + w - 12, y + 4, 4, 4, C.red); break;
      case 'elevator': {
        R(g, x - 4, y - 8, w + 8, h + 10, '#5b6b85'); R(g, x, y - 4, w, h + 6, '#c7d6e8');
        R(g, x + 2, y - 2, w / 2 - 3, h + 4, '#9aa9bf'); R(g, x + w / 2 + 1, y - 2, w / 2 - 3, h + 4, '#9aa9bf'); R(g, x + w / 2 - 1, y - 2, 2, h + 4, '#5b6b85');
        R(g, x + w / 2 - 8, y - 14, 16, 5, C.out); txt(g, '▲', x + w / 2, y - 11, C.ok, 5); break;
      }
      case 'sign': break;
      case 'wc':
        block(g, x + 20, y - 4, w - 40, h, '#e8f4ff', '#ffffff', '#c7d6e8');
        txt(g, '🚹', x + w / 2 - 12, y + 7, C.blue, 12); txt(g, '🚺', x + w / 2 + 12, y + 7, C.red, 12); break;
      case 'alarm': R(g, x + 10, y, 12, 8, C.out); R(g, x + 12, y + 2, 8, 4, '#7a0014'); break;   // the light itself blinks in the scene
    }
  }
  // the EVAL OPS sign on the lobby wall
  const sx = 82 * TILE + 6, sy = 32 * TILE + TILE - WALL_FACE - 6;
  block(g, sx, sy, 3 * TILE - 12, WALL_FACE, '#050b18', '#16305e', '#000'); txt(g, 'EVAL', sx + 26, sy + 13, C.white, 8); txt(g, 'OPS', sx + 64, sy + 13, C.red, 8);
}

/** floors, walls, door thresholds, wall decor and room labels */
export function drawBase(): HTMLCanvasElement {
  const cv = document.createElement('canvas'); cv.width = MAP_W; cv.height = MAP_H;
  const g = cv.getContext('2d')!; g.imageSmoothingEnabled = false;
  R(g, 0, 0, MAP_W, MAP_H, '#050b18');
  for (let ty = 0; ty < ROWS; ty++) for (let tx = 0; tx < COLS; tx++) {
    if (isWall(tx, ty)) continue;
    const room = ROOMS.find(r => tx >= r.x0 && tx <= r.x1 && ty >= r.y0 && ty <= r.y1);
    floorTile(g, room?.floor ?? 'hall', tx, ty);
  }
  for (const [x0, y0, x1, y1] of DOORS) {                            // thresholds
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { floorTile(g, 'hall', x, y); R(g, x * TILE, y * TILE, TILE, TILE, '#00b4ff14'); }
  }
  for (let ty = 0; ty < ROWS; ty++) for (let tx = 0; tx < COLS; tx++) if (isWall(tx, ty)) wallTile(g, tx, ty);
  decor(g);
  for (const r of ROOMS) if (r.name) {
    const light = r.floor === 'tile' || r.floor === 'tile2' || r.floor === 'marble';
    txt(g, r.name, r.x0 * TILE + 8, (r.y1 + 1) * TILE - 12, light ? '#5b6b85' : '#7f9cc4aa', 8, 'left');
  }
  // the lobby floor logo
  txt(g, 'EVAL OPS', 87.5 * TILE, 41.8 * TILE, '#9aa9bf', 16);
  return cv;
}

// ───────────────────────── furniture (each in its own canvas; tall pieces extend above their footprint)
export const TALL: Record<string, number> = { bookshelf: 46, rack: 52, fridge: 40, arcade: 44, plant: 22, lamp: 34, cooler: 26, 'tv-stand': 40, 'nap-pod': 10,
  stall: 30, partition: 34, wardrobe: 36, 'desk-desktop': 26, 'desk-both': 26, 'desk-laptop': 10, washbasin: 14, counter: 18, reception: 6, 'chair-back': 14 };

export function drawFurn(f: Furn, t = 0): HTMLCanvasElement {
  const w = Math.round(f.w * TILE), h = Math.round(f.h * TILE), top = TALL[f.kind] ?? 0;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h + top;
  const g = cv.getContext('2d')!; g.imageSmoothingEnabled = false;
  const y = top;                                                     // footprint starts here
  const shadow = () => R(g, 4, y + h - 6, w - 8, 6, '#0006');
  switch (f.kind) {
    case 'desk-desktop': case 'desk-both': case 'desk-laptop': {
      shadow(); block(g, 0, y + 6, w, h - 10, '#3a4660', '#4a5878', '#2b3548'); R(g, 4, y + h - 8, 4, 6, C.out); R(g, w - 8, y + h - 8, 4, 6, C.out);
      if (f.kind !== 'desk-laptop') {                                // monitor on a stand
        const mx = w / 2 - 26; R(g, w / 2 - 3, y - 2, 6, 10, C.out); R(g, w / 2 - 10, y + 6, 20, 4, C.out);
        block(g, mx, y - 26, 52, 30, '#0b1530', '#16305e', '#05070d'); R(g, mx + 4, y - 22, 44, 22, '#0b2a55');
        for (let i = 0; i < 4; i++) R(g, mx + 8, y - 18 + i * 5, 12 + hash(i, f.x) * 24, 2, i === 3 ? C.ok : '#7fd4ff');
        R(g, w / 2 - 20, y + 16, 40, 6, '#2b3548'); R(g, w / 2 - 18, y + 17, 36, 4, '#4a5878');     // keyboard
      }
      if (f.kind !== 'desk-desktop') {                               // laptop
        const lx = f.kind === 'desk-laptop' ? w / 2 - 14 : w - 40;
        R(g, lx, y + 4, 28, 16, C.out); R(g, lx + 2, y + 6, 24, 12, '#16305e'); R(g, lx + 4, y + 8, 20, 8, '#0b2a55'); R(g, lx + 6, y + 10, 10, 2, C.ok);
        R(g, lx - 2, y + 20, 32, 6, C.out); R(g, lx, y + 21, 28, 4, C.steel);
      }
      if (f.label) { R(g, 4, y + h - 18, f.label.length * 6 + 6, 10, C.out); txt(g, f.label, 7, y + h - 13, f.label.startsWith('P') ? C.gold : C.red, 5, 'left'); }
      R(g, 8, y + 12, 6, 8, '#e8f4ff'); R(g, 14, y + 14, 2, 4, '#e8f4ff');   // mug
      break;
    }
    case 'chair': case 'chair-back':
      block(g, 4, y + 6, w - 8, h - 12, '#16305e', '#2a4a85', '#0b1530'); R(g, w / 2 - 2, y + h - 8, 4, 6, C.out); break;
    case 'armchair':
      shadow(); block(g, 0, y, w, h, '#5b2a8a', '#7a43b0', '#3d1d5e'); block(g, 6, y + 6, w - 12, h - 14, '#6b35a0', '#8a55c0', '#4a2570'); break;
    case 'sofa': case 'couch':
      shadow(); block(g, 0, y, w, h, f.kind === 'sofa' ? '#1d4e89' : '#8a1d33', f.kind === 'sofa' ? '#2a68b0' : '#b02a45', f.kind === 'sofa' ? '#123866' : '#5e1222');
      for (let i = 0; i < Math.floor(w / 64); i++) block(g, 8 + i * 64, y + 8, 56, h - 18, f.kind === 'sofa' ? '#2a68b0' : '#b02a45', '#ffffff22', '#0003'); break;
    case 'beanbag':
      g.fillStyle = C.out; g.beginPath(); g.ellipse(w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7); g.fill();
      g.fillStyle = C.gold; g.beginPath(); g.ellipse(w / 2, y + h / 2, w / 2 - 2, h / 2 - 2, 0, 0, 7); g.fill(); R(g, w / 2 - 8, y + 8, 10, 4, '#ffe680'); break;
    case 'bookshelf':
      shadow(); block(g, 0, y - top, w, h + top, '#6b431f', '#8a5a2b', '#4a2d14');
      for (let s = 0; s < 3; s++) { R(g, 4, y - top + 6 + s * 22, w - 8, 18, '#2b1a0c');
        for (let b = 0; b < w / 9; b++) R(g, 6 + b * 8, y - top + 8 + s * 22 + hash(b, s) * 4, 6, 16 - hash(b, s) * 4, [C.red, C.blue, C.gold, C.ok, '#b388ff'][(b + s) % 5]); }
      break;
    case 'plant':
      R(g, 8, y + 14, 16, 16, C.out); R(g, 10, y + 16, 12, 12, '#8a5a2b'); R(g, 10, y + 16, 12, 3, '#a8733d');
      for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; R(g, 13 + Math.cos(a) * 9, y - 4 + Math.sin(a) * 9 - i, 7, 7, i % 2 ? '#2ee6a6' : '#1a9e70'); }
      R(g, 13, y - top + 4, 6, 8, '#2ee6a6'); break;
    case 'rug':
      R(g, 0, y, w, h, '#16305e'); R(g, 6, y + 6, w - 12, h - 12, '#1d3d70'); g.strokeStyle = C.gold + '88'; g.lineWidth = 2; g.strokeRect(12, y + 12, w - 24, h - 24); break;
    case 'meeting-table':
      shadow(); block(g, 0, y, w, h, '#4a362d', '#6b4e3f', '#2c1f1a');
      for (let i = 0; i < 5; i++) { R(g, 26 + i * 90, y + 14, 22, 14, C.out); R(g, 28 + i * 90, y + 16, 18, 10, '#c7d6e8'); }   // papers
      R(g, w / 2 - 20, y + h / 2 - 6, 40, 12, C.out); R(g, w / 2 - 18, y + h / 2 - 4, 36, 8, '#16305e'); break;  // conference phone
    case 'rack':
      shadow(); block(g, 0, y - top, w, h + top, '#0b1530', '#1d3566', '#05070d');
      for (let i = 0; i < 9; i++) { R(g, 6, y - top + 6 + i * 11, w - 12, 8, '#05070d'); R(g, 10, y - top + 8 + i * 11, 4, 3, (i + Math.floor(t * 3)) % 3 ? C.ok : C.blue); R(g, 18, y - top + 8 + i * 11, 4, 3, (i * 7 + Math.floor(t * 5)) % 4 ? '#145c44' : C.red); }
      break;
    case 'bench':
      shadow(); block(g, 0, y, w, h - 6, '#3a4660', '#4a5878', '#2b3548'); for (const lx of [8, w / 2, w - 12]) R(g, lx, y + h - 8, 4, 6, C.out); break;
    case 'laptop-open':
      R(g, 0, 0, 30, 18, C.out); R(g, 2, 2, 26, 14, '#16305e'); R(g, 4, 4, 22, 10, '#0b2a55'); R(g, 6, 6, 12, 2, C.ok); R(g, -2, 18, 34, 6, C.out); R(g, 0, 19, 30, 4, C.steel); break;
    case 'partition':
      R(g, 0, y - top, w, h + top, C.out); R(g, 2, y - top + 2, w - 4, h + top - 4, '#2a4a85'); break;
    case 'lamp':
      R(g, w / 2 - 1, y - top + 12, 3, top + h - 18, C.out); R(g, w / 2 - 7, y + h - 8, 14, 5, C.out);
      R(g, w / 2 - 10, y - top + 2, 20, 12, C.out); R(g, w / 2 - 8, y - top + 4, 16, 8, C.gold);
      g.fillStyle = '#ffc40018'; g.beginPath(); g.arc(w / 2, y - top + 14, 20, 0, 7); g.fill(); break;
    case 'arcade':
      shadow(); block(g, 0, y - top, w, h + top, '#2a1748', '#4a2b7a', '#140b24');
      R(g, 6, y - top + 8, w - 12, 30, C.out); R(g, 8, y - top + 10, w - 16, 26, '#05070d');
      R(g, 12 + (Math.floor(t * 4) % 3) * 8, y - top + 22, 6, 6, f.x < 4 ? C.red : C.ok); R(g, w - 22, y - top + 14, 4, 4, C.gold);
      R(g, 6, y - top + 42, w - 12, 10, '#140b24'); R(g, 14, y - top + 44, 6, 6, C.red); R(g, w - 22, y - top + 44, 6, 6, C.blue);
      txt(g, f.x < 4 ? 'DODGE' : 'RACER', w / 2, y - top + 4, C.gold, 5); break;
    case 'tv-stand':
      R(g, 6, y + 10, w - 12, h - 10, C.out); R(g, 8, y + 12, w - 16, h - 14, '#3a4660');
      block(g, 10, y - top + 2, w - 20, top + 8, '#05070d', '#1a2236', '#000'); R(g, 16, y - top + 8, w - 32, top - 4, '#0b2a55');
      R(g, 24 + (Math.floor(t * 6) % 10) * 8, y - top + 22, 10, 6, C.red); R(g, 30, y - top + 30, w - 60, 3, C.ok);   // a racing game
      R(g, w / 2 - 14, y + 16, 28, 8, C.white); R(g, w / 2 - 12, y + 18, 6, 4, C.blue); break;   // console
    case 'foosball':
      shadow(); block(g, 0, y, w, h - 6, '#1a6b3a', '#24914f', '#114a27'); R(g, w / 2 - 1, y + 4, 2, h - 14, '#ffffff88');
      for (let i = 0; i < 4; i++) { R(g, 14 + i * 30, y - 2, 3, h - 2, C.steel); R(g, 11 + i * 30, y + 14, 9, 6, i % 2 ? C.red : C.blue); R(g, 11 + i * 30, y + 34, 9, 6, i % 2 ? C.red : C.blue); }
      break;
    case 'coffee-table':
      shadow(); block(g, 0, y, w, h - 4, '#6b431f', '#8a5a2b', '#4a2d14'); R(g, 20, y + 10, 8, 10, C.white); R(g, w - 40, y + 8, 22, 14, C.red); break;
    case 'counter': {                                                // low counter; appliances stand on it, the wall (and LUNCH sign) stays visible
      shadow(); block(g, 0, y - 6, w, h + 6, '#c7d6e8', '#e8f4ff', '#9aa9bf'); R(g, 0, y - 6, w, 6, '#5b6b85');
      block(g, 24, y - top - 4, 34, 32, '#1a2236', '#3a4660', '#05070d'); R(g, 34, y - top + 14, 14, 8, C.out); R(g, 30, y - top, 6, 4, C.red);   // coffee machine
      block(g, 84, y - top - 2, 48, 26, '#e8f4ff', '#ffffff', '#9aa9bf'); R(g, 90, y - top + 4, 28, 14, '#0b1530'); R(g, 122, y - top + 6, 4, 12, C.ok);   // microwave
      R(g, 152, y - 2, 40, 12, C.out); R(g, 154, y, 36, 8, '#7fd4ff'); R(g, 168, y - 12, 4, 12, C.steel);                                               // sink
      R(g, 200, y - 8, 10, 12, '#ffd84d'); R(g, 214, y - 4, 10, 10, C.red);                                                                             // fruit
      break;
    }
    case 'fridge':
      shadow(); block(g, 0, y - top, w, h + top, '#e8f4ff', '#ffffff', '#c7d6e8'); R(g, 2, y - top + 30, w - 4, 2, '#9aa9bf'); R(g, w - 10, y - top + 8, 3, 16, '#5b6b85'); R(g, w - 10, y - top + 38, 3, 16, '#5b6b85');
      R(g, 8, y - top + 10, 10, 8, C.gold); break;
    case 'cooler':
      R(g, 4, y - top, w - 8, 18, C.out); R(g, 6, y - top + 2, w - 12, 14, '#7fd4ff'); block(g, 2, y - top + 16, w - 4, h + top - 16, C.white, '#ffffff', '#c7d6e8'); break;
    case 'dining-table':
      shadow(); block(g, 0, y, w, h - 4, '#e8f4ff', '#ffffff', '#c7d6e8');
      for (let i = 0; i < 2; i++) { g.fillStyle = C.out; g.beginPath(); g.arc(32 + i * 64, y + 22, 9, 0, 7); g.fill(); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(32 + i * 64, y + 22, 7, 0, 7); g.fill(); }
      R(g, w / 2 - 4, y + 10, 8, 14, '#2ee6a6'); break;
    case 'nap-pod':
      shadow(); block(g, 0, y - top, w, h + top, '#16305e', '#2a4a85', '#0b1530');
      R(g, 8, y - top + 8, w - 16, h + top - 20, '#0b1530'); R(g, 12, y - top + 12, w - 24, h + top - 30, '#5b2a8a'); R(g, 16, y - top + 14, w - 32, 16, '#e8f4ff');   // mattress + pillow
      R(g, w / 2 - 10, y + h - 14, 20, 4, C.blue); txt(g, 'Zz', w - 14, y - top + 6, '#7fd4ff', 6); break;
    case 'stall':
      R(g, 0, y - top, w, h + top, C.out); R(g, 2, y - top + 2, w - 4, h + top - 4, '#c7d6e8'); R(g, 6, y - top + 14, w - 12, h + top - 22, '#9aa9bf');
      R(g, w - 14, y - top + 40, 4, 8, '#5b6b85'); R(g, w / 2 - 6, y - top + 4, 12, 6, C.ok); break;
    case 'washbasin':
      block(g, 0, y - top, w, h + top - 6, C.white, '#ffffff', '#c7d6e8'); R(g, 10, y - top + 6, w - 20, 10, '#7fd4ff'); R(g, w / 2 - 2, y - top, 4, 8, C.steel); break;
    case 'reception':
      shadow(); block(g, 0, y - top, w, h + top, '#0b1530', '#16305e', '#05070d'); R(g, 0, y - top, w, 6, '#2a4a85');
      txt(g, 'EVAL', w / 2 - 22, y + 18, C.white, 10); txt(g, 'OPS', w / 2 + 28, y + 18, C.red, 10);
      R(g, w - 50, y - top - 10, 30, 16, C.out); R(g, w - 48, y - top - 8, 26, 12, '#0b2a55'); break;
    case 'wardrobe':
      shadow(); block(g, 0, y - top, w, h + top, '#6b431f', '#8a5a2b', '#4a2d14'); R(g, w / 2 - 1, y - top + 4, 2, h + top - 10, '#2b1a0c'); txt(g, '👕', w / 2, y - top + 18, C.white, 10); break;
    default:
      block(g, 0, y, w, h, '#3a4660', '#4a5878', '#2b3548');
  }
  return cv;
}
export const ANIMATED = new Set(['rack', 'arcade', 'tv-stand']);
export { FURN };
