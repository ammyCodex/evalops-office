// The character pack (public/chars/office-characters.png): 64×64 cells, columns down/left/right/up, one row per character,
// anchor (32, 60). The art is used as-is. The pack has one frame per direction, so walking frames are made from the same
// pixels: the legs (rows LEG_Y..63) are split at the centre and moved in turn, and the upper body bobs.
import charactersJson from '../public/chars/characters.json';
import { OUTFIT_IDS, type Dir } from '../../shared/protocol';

export interface CharDef { id: string; name: string; role: string; hair: string; outfit: string; atlasRow: number }
export const CHARS: CharDef[] = (charactersJson as { characters: CharDef[] }).characters;
export const CHAR_BY_ID: Record<string, CharDef> = Object.fromEntries(CHARS.map(c => [c.id, c]));
export const DIR_COL: Record<Dir, number> = { down: 0, left: 1, right: 2, up: 3 };
export const LEG_Y = 46, STEPS = 5;                                   // step 0 idle · 1 left leg · 2 pass · 3 right leg · 4 pass
export const SCALE = 1.5;

// Amisha's outfits: only her clothes are recoloured; each pixel keeps its own shading. [hue, saturation, lightness multiplier]
export const OUTFITS: Record<string, { label: string; top?: [number, number, number]; bottom?: [number, number, number] }> = {
  hoodie: { label: 'Blue hoodie + jeans' },
  suit: { label: 'Black suit', top: [230, .12, .34], bottom: [230, .08, .45] },
  sweater: { label: 'Maroon sweater + black skirt', top: [350, .62, .7], bottom: [260, .06, .42] },
};
if (Object.keys(OUTFITS).join() !== OUTFIT_IDS.join()) throw new Error('OUTFITS must match OUTFIT_IDS in shared/protocol.ts');

/** sprite variants: one per character, plus Amisha's extra outfits ('amisha@suit') */
export const VARIANTS: string[] = [...CHARS.map(c => c.id), ...OUTFIT_IDS.filter(o => OUTFITS[o].top).map(o => 'amisha@' + o)];
export const variantOf = (char: string, outfit: string) => (char === 'amisha' && outfit !== 'hoodie' && VARIANTS.includes('amisha@' + outfit) ? 'amisha@' + outfit : CHAR_BY_ID[char] ? char : 'avatar-01');
export const frameName = (variant: string, dir: Dir, step: number) => `${variant}:${dir}:${step}`;

function rgb2hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn), h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hsl2rgb(h: number, s: number, l: number) {
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map(v => Math.round(v * 255));
}
function recolour(row: HTMLCanvasElement, o: (typeof OUTFITS)[string]) {
  const x = row.getContext('2d')!, im = x.getImageData(0, 0, row.width, row.height), p = im.data;
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    const [h, s, l] = rgb2hsl(p[i], p[i + 1], p[i + 2]), y = (i >> 2) / row.width | 0;
    const t = h >= 175 && h <= 225 && s >= .7 && l > .1 ? o.top : h >= 195 && h <= 235 && s >= .12 && s < .7 && l > .1 && y >= 42 ? o.bottom : undefined;   // hoodie / jeans pixels
    if (t) [p[i], p[i + 1], p[i + 2]] = hsl2rgb(t[0], t[1], Math.min(1, l * t[2]));
  }
  x.putImageData(im, 0, 0);
}

/** builds one canvas holding every variant × direction × step, laid out as 64×64 cells */
export function buildPeopleSheet(atlas: CanvasImageSource): HTMLCanvasElement {
  const cv = document.createElement('canvas'); cv.width = 4 * STEPS * 64; cv.height = VARIANTS.length * 64;
  const g = cv.getContext('2d')!; g.imageSmoothingEnabled = false;
  VARIANTS.forEach((v, vi) => {
    const [cid, outfit] = v.split('@');
    const row = document.createElement('canvas'); row.width = 256; row.height = 64;
    row.getContext('2d')!.drawImage(atlas, 0, CHAR_BY_ID[cid].atlasRow * 64, 256, 64, 0, 0, 256, 64);
    if (outfit) recolour(row, OUTFITS[outfit]);
    (Object.keys(DIR_COL) as Dir[]).forEach(dir => {
      const sx = DIR_COL[dir] * 64;
      for (let step = 0; step < STEPS; step++) {
        const ox = (DIR_COL[dir] * STEPS + step) * 64, oy = vi * 64;
        const part = (x: number, y: number, w: number, h: number, dx: number, dy: number) => g.drawImage(row, sx + x, y, w, h, ox + dx, oy + dy, w, h);
        if (!step) { part(0, 0, 64, 64, 0, 0); continue; }
        const lift = step === 1 ? 1 : step === 3 ? -1 : 0, legH = 64 - LEG_Y;
        if (dir === 'down' || dir === 'up') {                       // facing us / away: one leg lifts
          part(0, LEG_Y, 32, legH, 0, LEG_Y - (lift === 1 ? 2 : 0)); part(32, LEG_Y, 32, legH, 32, LEG_Y - (lift === -1 ? 2 : 0));
        } else {                                                     // side view: legs swing apart
          part(0, LEG_Y, 32, legH, -2 * lift, LEG_Y); part(32, LEG_Y, 32, legH, 32 + 2 * lift, LEG_Y);
        }
        part(0, 0, 64, LEG_Y, 0, lift ? -1 : 0);                     // upper body, bobbing with each step
      }
    });
  });
  return cv;
}
/** cell (x, y) of a frame inside the people sheet */
export const frameCell = (variant: string, dir: Dir, step: number) => ({ x: (DIR_COL[dir] * STEPS + step) * 64, y: VARIANTS.indexOf(variant) * 64 });
