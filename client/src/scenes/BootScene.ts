import Phaser from 'phaser';
import { DIR_COL, STEPS, VARIANTS, buildPeopleSheet, frameName } from '../chars';
import type { Dir } from '../../../shared/protocol';
import { me } from '../game/profile';
import { charSelect, setSheet } from '../ui/panels';

/** if the character art can't load: simple coloured figures in the same 64×64 layout, so the game still works */
function placeholderAtlas() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 1024; const g = c.getContext('2d')!;
  for (let row = 0; row < 16; row++) for (let col = 0; col < 4; col++) {
    const x = col * 64, y = row * 64; g.fillStyle = `hsl(${row * 22}, 70%, 55%)`;
    g.fillRect(x + 22, y + 24, 20, 24); g.fillStyle = '#f1c9a5'; g.fillRect(x + 24, y + 8, 16, 16); g.fillStyle = '#2b3548'; g.fillRect(x + 23, y + 48, 8, 12); g.fillRect(x + 33, y + 48, 8, 12);
  }
  return c;
}
/** loads the character pack, builds walking frames + outfits, then starts the office (after the welcome screen on first visit) */
export class BootScene extends Phaser.Scene {
  constructor() { super('boot'); }
  preload() {
    this.load.image('atlas', 'chars/office-characters.png');
    this.load.on('loaderror', () => console.warn('character art failed to load: using placeholders'));
  }
  async create() {
    await document.fonts?.load('8px "Press Start 2P"').catch(() => undefined);
    const sheet = buildPeopleSheet(this.textures.exists('atlas') ? this.textures.get('atlas').getSourceImage() as HTMLImageElement : placeholderAtlas());
    setSheet(sheet);
    const tex = this.textures.addCanvas('people', sheet)!;
    VARIANTS.forEach((v, vi) => (Object.keys(DIR_COL) as Dir[]).forEach(d => { for (let s = 0; s < STEPS; s++) tex.add(frameName(v, d, s), 0, (DIR_COL[d] * STEPS + s) * 64, vi * 64, 64, 64); }));
    // small props, drawn once
    const prop = (key: string, draw: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = 12; c.height = 12; draw(c.getContext('2d')!); this.textures.addCanvas(key, c); };
    prop('mug', g => { g.fillStyle = '#060b16'; g.fillRect(1, 2, 8, 9); g.fillRect(8, 4, 3, 5); g.fillStyle = '#e8f4ff'; g.fillRect(2, 3, 6, 7); g.fillStyle = '#6b431f'; g.fillRect(2, 3, 6, 2); });
    prop('food', g => { g.fillStyle = '#060b16'; g.fillRect(0, 4, 12, 7); g.fillStyle = '#e8f4ff'; g.fillRect(1, 5, 10, 5); g.fillStyle = '#ffc400'; g.fillRect(3, 5, 6, 2); g.fillStyle = '#2ee6a6'; g.fillRect(4, 3, 2, 3); g.fillStyle = '#ff2e4c'; g.fillRect(7, 6, 2, 2); });
    const start = () => this.scene.start('office');
    if (me.name) start(); else charSelect(true, start);
  }
}
