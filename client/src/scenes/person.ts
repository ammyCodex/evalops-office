// How one person (you, an NPC or another player) is drawn: sprite + pose, shadow, carried mug/food, name tag, speech, minimap dot.
import Phaser from 'phaser';
import type { Dir, Pose } from '../../../shared/protocol';
import { SCALE, frameName } from '../chars';

export interface Look { x: number; y: number; dir: Dir; pose: Pose; step: number; mug: boolean; food: boolean; jumpT: number; variant: string; name: string; say: string | null; away?: boolean }
const SEATED = new Set<Pose>(['desk', 'sit', 'eat']);

export class PersonView {
  readonly sprite: Phaser.GameObjects.Sprite;
  private shadow: Phaser.GameObjects.Ellipse;
  private tag: Phaser.GameObjects.Text;
  private bubble: Phaser.GameObjects.Text;
  private prop: Phaser.GameObjects.Image;
  private zz: Phaser.GameObjects.Text;
  readonly dot: Phaser.GameObjects.Arc;
  private lastSay: string | null = null;

  constructor(private scene: Phaser.Scene, color: string, isMe: boolean, minimapOnly: (o: Phaser.GameObjects.GameObject) => void, mainOnly: (o: Phaser.GameObjects.GameObject[]) => void) {
    this.shadow = scene.add.ellipse(0, 0, 40, 12, 0x000000, .45);
    this.sprite = scene.add.sprite(0, 0, 'people').setOrigin(.5, 60 / 64).setScale(SCALE);
    this.prop = scene.add.image(0, 0, 'mug').setVisible(false).setScale(1.5);
    this.zz = scene.add.text(0, 0, 'Z z', { fontFamily: '"Press Start 2P"', fontSize: '10px', color: '#7fd4ff' }).setVisible(false);
    this.tag = scene.add.text(0, 0, '', { fontFamily: '"Press Start 2P"', fontSize: '8px', color, stroke: '#050b18', strokeThickness: 4 }).setOrigin(.5, 1);
    this.bubble = scene.add.text(0, 0, '', { fontFamily: '"JetBrains Mono", monospace', fontSize: '12px', color: '#050b18', backgroundColor: '#e8f4ff',
      padding: { x: 6, y: 4 }, wordWrap: { width: 220 }, align: 'center' }).setOrigin(.5, 1).setVisible(false);
    this.dot = scene.add.circle(0, 0, isMe ? 46 : 34, Phaser.Display.Color.HexStringToColor(isMe ? '#ffffff' : color).color).setStrokeStyle(12, 0x050b18);
    minimapOnly(this.dot);
    mainOnly([this.shadow, this.sprite, this.prop, this.zz, this.tag, this.bubble]);
  }

  update(p: Look, t: number) {
    const seated = SEATED.has(p.pose), sleeping = p.pose === 'sleep';
    const x = p.x; let y = p.y; const step = p.pose === 'walk' ? p.step : 0;
    if (p.pose === 'jump') y -= Math.abs(Math.sin(Math.min(1, p.jumpT / .45) * Math.PI)) * 26 * (p.jumpT < .9 ? 1 : 0);
    if (p.pose === 'play') y -= Math.abs(Math.sin(t * 9)) * 2;
    if (p.pose === 'eat') y += Math.sin(t * 6) > .6 ? 2 : 0;                             // chewing bob
    this.sprite.setFrame(frameName(p.variant, sleeping ? 'down' : p.dir, step));
    if (seated) { this.sprite.setCrop(0, 0, 64, 46); y += 14; }
    else if (sleeping) { this.sprite.setCrop(0, 0, 64, 36); y += 37; }               // lying in the pod: head on the pillow, the mattress covers the rest
    else this.sprite.setCrop();
    this.sprite.setPosition(x, y).setAlpha(p.away ? .45 : 1);
    const depth = p.y + (sleeping ? 260 : 0);
    this.sprite.setDepth(depth);
    this.shadow.setPosition(p.x, p.y - 2).setDepth(depth - .5).setVisible(!sleeping && !seated).setScale(p.pose === 'jump' ? .7 : 1);
    // carried item: in the right hand, or on the table while eating
    const showProp = p.food || p.mug;
    this.prop.setVisible(showProp && !sleeping);
    if (showProp) {
      this.prop.setTexture(p.food ? 'food' : 'mug');
      const side = p.dir === 'left' ? -18 : p.dir === 'right' ? 18 : p.dir === 'up' ? -16 : 16;
      if (p.pose === 'eat') this.prop.setPosition(p.x, p.y + (p.dir === 'down' ? 24 : -40)).setDepth(depth + 120);   // on the table, above it
      else this.prop.setPosition(x + side, y - 34).setDepth(p.dir === 'up' ? depth - 1 : depth + 1);
    }
    this.zz.setVisible(sleeping).setPosition(p.x + 14 + Math.sin(t * 2) * 4, p.y - 60 - (t * 12 % 18)).setDepth(depth + 2).setAlpha(.5 + .5 * Math.sin(t * 3));
    const head = sleeping ? p.y - 30 : y - (seated ? 76 : 92);
    this.tag.setText(p.name).setPosition(p.x, head).setDepth(9000);
    if (p.say !== this.lastSay) { this.lastSay = p.say; this.bubble.setText(p.say ?? '').setVisible(!!p.say); }
    if (p.say) this.bubble.setPosition(p.x, head - 12).setDepth(9001);
    this.dot.setPosition(p.x, p.y - 20);
  }
  destroy() { [this.shadow, this.sprite, this.prop, this.zz, this.tag, this.bubble, this.dot].forEach(o => o.destroy()); void this.scene; }
}
