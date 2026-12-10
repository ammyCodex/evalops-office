import Phaser from 'phaser';
import { ROOM_CAP, type Dir, type Motion, type Pose } from '../../../shared/protocol';
import { ANIMATED, TALL, drawBase, drawFurn } from '../map/art';
import { DECOR, FURN, MAP_H, MAP_W, NAMED_DESKS, PLAYER_DESKS, SEATS, SPAWNS, SPOTS, TILE, blockedAt, findPath, moveWithCollision, roomAt, seatById, standPoint, type Seat, type Spot } from '../../../shared/map';
import { NPCS, talkTo, updateNPC, type NPC } from '../npc/brain';
import { Net } from '../net/client';
import { isOwner } from '../net/owner';
import { OUTFITS, variantOf } from '../chars';
import { MISSIONS, S, clock, progressed, questLine, whenShiftDone } from '../game/state';
import { ROOM, leaveHooks, me, myVariant, profile, saveProfile } from '../game/profile';
import { allPass } from '../sim/simulate';
import { $, beep, esc, toast, ui, uiBusy } from '../ui/dom';
import { closeDesk, initEvalOS, openDesk, review } from '../ui/evalos';
import { openBoard } from '../ui/whiteboard';
import { adminPanel, charSelect, elevator, openChat, ownerBox, queuedBox, renderChatLog, replacedBox } from '../ui/panels';
import { PersonView } from './person';

const blockedAtSafe = (p: { x: number; y: number }) => (blockedAt(p.x, p.y) ? [] : [p]);   // clicked inside furniture: stop next to it
const VIEW_W = 960, VIEW_H = 540, MINI_W = 220, MINI = MINI_W / MAP_W;
const KEYMAP: Record<string, string> = { KeyW: 'ArrowUp', KeyA: 'ArrowLeft', KeyS: 'ArrowDown', KeyD: 'ArrowRight' };
const TIPS = ['Eval tip: always version your golden set. A metric without a dataset version is a rumour.', 'Book: "Designing ML Systems", chapter 6 (evaluation) has a dog-ear.',
  'Eval tip: report confidence intervals. 10 items can\'t tell 0.82 from 0.86.', 'Book: "Statistics Done Wrong". Someone highlighted the bit on p-hacking.',
  'Eval tip: read 20 failures by hand before you build any metric.', 'A sticky note: "LLM judges agree with themselves too much. Calibrate."'];

interface Me { x: number; y: number; dir: Dir; pose: Pose; step: number; mug: boolean; food: boolean; jumpT: number; seat: Seat | null; playing: Spot | null; actT: number; say: string | null; sayT: number }

export class OfficeScene extends Phaser.Scene {
  private P!: Me;
  private meView!: PersonView;
  private npcViews = new Map<string, PersonView>();
  private remoteViews = new Map<string, PersonView>();
  private net!: Net;
  private keys = new Set<string>();
  private route: { x: number; y: number }[] = [];                       // click-to-walk path
  private follow!: Phaser.GameObjects.Zone;
  private mini!: Phaser.Cameras.Scene2D.Camera;
  private miniFrame!: Phaser.GameObjects.Rectangle;
  private prompt!: Phaser.GameObjects.Text;
  private arrow!: Phaser.GameObjects.Text;
  private deskTags: Phaser.GameObjects.Text[] = [];
  private animated: { f: (typeof FURN)[number]; tex: Phaser.Textures.CanvasTexture }[] = [];
  private alarm!: Phaser.GameObjects.Rectangle;
  private T = 0; private lastCoffee = -99; private lastAnim = 0; private lastHud = 0;
  private mainOnly: Phaser.GameObjects.GameObject[] = [];
  private miniOnly: Phaser.GameObjects.GameObject[] = [];

  constructor() { super('office'); }

  create() {
    // ── world art
    this.textures.addCanvas('base', drawBase());
    this.keepMain(this.add.image(0, 0, 'base').setOrigin(0).setDepth(-10));
    FURN.forEach((f, i) => {
      const cv = drawFurn(f), tex = this.textures.addCanvas('f' + i, cv)!, top = TALL[f.kind] ?? 0, bottom = (f.y + f.h) * TILE;
      const depth = f.kind === 'rug' ? -5 : f.kind === 'chair' || f.kind === 'chair-back' ? f.y * TILE : f.kind === 'laptop-open' ? bottom + 40 : bottom;
      this.add.image(f.x * TILE, f.y * TILE - top, 'f' + i).setOrigin(0).setDepth(depth);
      if (ANIMATED.has(f.kind)) this.animated.push({ f, tex });
    });
    const alarm = DECOR.find(d => d.kind === 'alarm')!;
    this.alarm = this.add.rectangle(alarm.x * TILE + 16, alarm.y * TILE + 12, 8, 4, 0xff2e4c).setDepth(1);
    const nap = { x: 64 * TILE, y: 33 * TILE, w: 10 * TILE, h: 11 * TILE };       // dim lights in the nap room
    this.keepMain(this.add.rectangle(nap.x, nap.y, nap.w, nap.h, 0x02040c, .38).setOrigin(0).setDepth(8000));
    for (const id of PLAYER_DESKS) {                                              // who holds each hot desk
      const s = seatById(id)!;
      this.deskTags.push(this.keepMain(this.add.text(s.x, s.y - 92, '', { fontFamily: '"JetBrains Mono"', fontSize: '10px', color: '#ffc400', stroke: '#050b18', strokeThickness: 3 }).setOrigin(.5).setDepth(8500)));
    }
    this.prompt = this.keepMain(this.add.text(0, 0, '', { fontFamily: '"Press Start 2P"', fontSize: '8px', color: '#ffffff', backgroundColor: '#0a1630', padding: { x: 6, y: 5 } }).setOrigin(.5, 1).setDepth(9500).setVisible(false));
    this.arrow = this.keepMain(this.add.text(0, 0, '▼', { fontFamily: '"Press Start 2P"', fontSize: '16px', color: '#ffc400', stroke: '#050b18', strokeThickness: 4 }).setOrigin(.5).setDepth(9400));

    // ── you: out of an elevator
    const sp = SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
    this.P = { x: sp.x, y: sp.y, dir: 'down', pose: 'stand', step: 0, mug: false, food: false, jumpT: 0, seat: null, playing: null, actT: 0, say: null, sayT: 0 };
    this.meView = this.person('#ffffff', true);
    for (const n of NPCS) this.npcViews.set(n.id, this.person(n.col, false));

    // ── cameras: follow + minimap
    const cam = this.cameras.main.setBounds(0, 0, MAP_W, MAP_H).setBackgroundColor('#02060f').setRoundPixels(true);
    this.follow = this.add.zone(this.P.x, this.P.y - 40, 1, 1);
    cam.startFollow(this.follow, true, .14, .14);
    this.mini = this.cameras.add(VIEW_W - MINI_W - 10, 10, MINI_W, Math.round(MAP_H * MINI)).setZoom(MINI).setBounds(0, 0, MAP_W, MAP_H)
      .setBackgroundColor('#050b18').setName('minimap');
    this.mini.centerOn(MAP_W / 2, MAP_H / 2);
    this.miniFrame = this.add.rectangle(0, 0, VIEW_W, VIEW_H).setStrokeStyle(28, 0xffc400).setFillStyle().setOrigin(0).setDepth(9999);
    this.miniOnly.push(this.miniFrame);
    cam.ignore(this.miniOnly); this.mini.ignore(this.mainOnly);

    // ── network
    this.net = new Net(ROOM, profile, () => this.motion());
    this.net.onChat = () => { renderChatLog(this.net); beep(900, .03); };
    this.net.onQueued = pos => queuedBox(pos);
    this.net.onReplaced = () => { this.keys.clear(); replacedBox(() => this.net.reclaim()); };
    this.net.onAdmitted = (you, resumed) => {                                    // the server decides where you are
      document.getElementById('queuebox')?.remove(); document.getElementById('replacedbox')?.remove();
      if (this.P.seat) { this.P.seat = null; if (ui.desk) closeDesk(); }
      Object.assign(this.P, { x: you.x, y: you.y, dir: you.dir, pose: 'stand', playing: null });
      if (resumed) toast('🔄 Reconnected: your desk and spot were kept.');
      this.hud(true);
    };
    this.net.onCorrect = m => { const P = this.P; if (P.seat && ui.desk) closeDesk(); Object.assign(P, { x: m.x, y: m.y, seat: null, playing: null, pose: 'stand' }); };
    leaveHooks.push(() => this.net.leave());
    this.net.connect();

    // ── input + UI
    initEvalOS();
    whenShiftDone(review);
    questLine();
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('blur', () => this.keys.clear());
    document.querySelectorAll<HTMLElement>('#pad button').forEach(b => {
      b.addEventListener('pointerdown', e => { e.preventDefault(); const k = b.dataset.k!; if (k === 'KeyE') this.interact(); else if (k === 'Space') this.jump(); else this.keys.add(k); });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => this.keys.delete(b.dataset.k!));
    });
    $('newroom').onclick = e => { e.preventDefault(); elevator(); };
    $('chname').onclick = e => { e.preventDefault(); this.changeChar(); };
    $('ownlink').onclick = e => { e.preventDefault(); ownerBox(this.net, () => adminPanel(this.net, () => this.where())); };
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {               // click / tap the floor to walk there
      if (uiBusy() || this.mini.worldView.contains(p.worldX, p.worldY) && p.x > VIEW_W - MINI_W - 10 && p.y < 10 + MAP_H * MINI) return;
      this.walkTo(p.worldX, p.worldY);
    });
    this.events.once('shutdown', () => { removeEventListener('keydown', this.onKeyDown); removeEventListener('keyup', this.onKeyUp); });
    this.ding();
  }

  private keepMain<T extends Phaser.GameObjects.GameObject>(o: T) { this.mainOnly.push(o); return o; }
  private person(color: string, isMe: boolean) {
    return new PersonView(this, color, isMe, o => { this.miniOnly.push(o); this.cameras.main.ignore(o); }, os => { this.mainOnly.push(...os); this.mini?.ignore(os); });
  }
  private ding() {
    beep(1046, .12, 'sine', .05); setTimeout(() => beep(1318, .2, 'sine', .05), 140);
    toast(`🛗 Ding! Welcome to <b>EVAL OPS</b>, floor <b>${esc(ROOM)}</b>. Head to your desk (yellow ▼) and press E.`, 4200);
  }

  // ───────────────────────── input
  private onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    const k = KEYMAP[e.code] ?? e.code;
    if (!uiBusy() && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
    if (uiBusy()) return;
    if (k === 'KeyE') this.interact();
    else if (k === 'Space') this.jump();
    else if (k === 'KeyC') this.changeChar();
    else if (k === 'KeyO') this.cycleOutfit();
    else if (k === 'KeyP' && isOwner()) adminPanel(this.net, () => this.where());
    else if (k === 'Enter' || k === 'NumpadEnter') { e.preventDefault(); this.keys.clear(); openChat(this.net, t => this.say(t)); return; }
    this.keys.add(k);
  };
  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(KEYMAP[e.code] ?? e.code); };

  /** walk along an A* path to a point (click to walk; also used by the browser tests) */
  walkTo(x: number, y: number) {
    if (this.P.seat && !ui.desk) this.standUp();
    const path = findPath(this.P.x, this.P.y, x, y);
    this.route = path ? path.slice(0, -1).concat(blockedAtSafe(path[path.length - 1])) : [];
  }
  private changeChar() { charSelect(false, () => { this.net.sendProfile(); }); }
  private cycleOutfit() {
    if (me.char !== 'amisha' || !isOwner()) { toast('👗 Outfits are for Amisha. Press C to pick another character.'); return; }
    const ids = Object.keys(OUTFITS), next = ids[(ids.indexOf(me.outfit) + 1) % ids.length];
    saveProfile(me.name, me.char, next); this.net.sendProfile(); beep(660, .05); toast('👗 Outfit: ' + OUTFITS[next].label);
  }
  private say(text: string, secs = 5) { this.P.say = text; this.P.sayT = secs; }
  private jump() { const P = this.P; if (P.seat || P.pose === 'jump') return; this.stopPlaying(); P.pose = 'jump'; P.jumpT = 0; beep(520, .05, 'triangle'); }

  // ───────────────────────── workstations
  private myDeskId() { return this.net.desk === -2 || (isOwner() && this.net.status !== 'online') ? NAMED_DESKS.amisha : PLAYER_DESKS[Math.max(0, this.net.desk)]; }
  private deskOwner(seat: Seat): string | null {                                   // whose desk is this? null = free to use
    if (seat.kind === 'laptop' || seat.id === 'server-desk') return null;
    if (seat.id === this.myDeskId()) return null;
    const npc = NPCS.find(n => n.home === seat.id); if (npc) return npc.name;
    const i = PLAYER_DESKS.indexOf(seat.id);
    if (i >= 0) { const r = [...this.net.remotes.values()].find(p => p.desk === i); return r ? r.name : null; }
    if (seat.id === NAMED_DESKS.amisha) return 'Amisha';
    return null;
  }
  private taken(seat: Seat) {
    const p = standPoint(seat);
    return NPCS.some(n => n.seat?.id === seat.id || (n.tasks[0]?.seat?.id === seat.id && Math.hypot(n.x - p.x, n.y - p.y) < 60))
      || [...this.net.remotes.values()].some(r => r.seat === seat.id) || (!!this.net.holder(seat.id) && this.net.holder(seat.id) !== this.net.id);
  }
  private stopPlaying() { const P = this.P; if (!P.playing) return; this.net.release(P.playing.id); P.playing = null; if (P.pose === 'play') P.pose = 'stand'; }
  private busyClaim = false;
  /** ask the server for exclusive use; on success run `then` */
  private async claimThen(res: string, then: () => void) {
    if (this.busyClaim) return;                                                 // E spam: one request at a time
    this.busyClaim = true;
    const r = await this.net.claim(res).finally(() => { this.busyClaim = false; });
    if (r.ok) { then(); return; }
    const why: Record<string, string> = { taken: 'Someone is already using that.', 'not yours': 'That desk belongs to someone else.', npc: "That's a colleague's desk." };
    toast(why[r.reason ?? ''] ?? `Can't use that right now (${esc(r.reason ?? '?')}).`);
  }

  // ───────────────────────── interaction
  private targets() {
    const out: { id: string; x: number; y: number; label: string; run: () => void }[] = [];
    for (const s of SEATS) {
      const p = standPoint(s), owner = this.deskOwner(s);
      const label = s.kind === 'desk' || s.kind === 'laptop' ? (owner ? `${s.label} (${owner})` : s.id === this.myDeskId() ? 'Sit down & log in' : s.kind === 'laptop' ? 'Use this laptop' : 'Sit & log in')
        : s.kind === 'pod' ? 'Power nap 😴' : s.kind === 'dining' ? (this.P.food ? 'Sit & eat lunch 🍜' : 'Sit at the lunch table') : s.kind === 'stall' ? 'Use the restroom' : s.room === 'game' ? 'Sit & play console 🎮' : 'Sit down';
      out.push({ id: s.id, x: p.x, y: p.y, label, run: () => this.sitAt(s) });
    }
    for (const s of SPOTS) out.push({ id: s.id, x: s.x, y: s.y, label: s.label, run: () => this.useSpot(s) });
    for (const n of NPCS) out.push({ id: 'npc-' + n.id, x: n.seat ? standPoint(n.seat).x : n.x, y: (n.seat ? standPoint(n.seat).y : n.y) + 8, label: 'Talk to ' + n.name, run: () => this.talk(n) });
    return out;
  }
  private nearest() {
    let best: ReturnType<OfficeScene['targets']>[number] | null = null, bd = 46;
    for (const t of this.targets()) { const d = Math.hypot(this.P.x - t.x, this.P.y - t.y); if (d < bd) { bd = d; best = t; } }
    return best;
  }
  private interact() {
    const P = this.P;
    if (P.seat) return this.standUp();
    if (P.playing) { this.stopPlaying(); return; }
    this.nearest()?.run();
  }
  private talk(n: NPC) {
    const line = n.id === 'priya' ? (S.mission >= MISSIONS.length ? 'Amazing shift. Go home, you earned it!' : MISSIONS[S.mission].hint) : n.lines[n.li++ % n.lines.length];
    talkTo(n, this.P.x, this.P.y, line); beep(520, .05);
    this.info(n.name + ' · ' + n.role, line);
  }
  private info(who: string, text: string) {
    const el = $('say'); el.innerHTML = `<b>${esc(who)}</b><br>${esc(text)}`; el.style.display = 'block';
    clearTimeout((el as HTMLElement & { _t?: number })._t); (el as HTMLElement & { _t?: number })._t = window.setTimeout(() => { el.style.display = 'none'; }, 6000);
  }

  private sitAt(s: Seat) {
    const owner = this.deskOwner(s);
    if ((s.kind === 'desk' || s.kind === 'laptop') && owner) { toast(`That's ${esc(owner)}'s desk. Yours has the yellow ▼.`); return; }
    if (this.taken(s)) { toast('Someone is already sitting there.'); return; }
    this.stopPlaying();
    void this.claimThen(s.id, () => this.seat(s));
  }
  private seat(s: Seat) {
    const P = this.P;
    P.seat = s; P.x = s.x; P.y = s.y; P.dir = s.dir; P.playing = null; P.actT = 0;
    if (s.kind === 'desk' || s.kind === 'laptop') {
      P.pose = 'desk'; beep(440, .06); setTimeout(() => beep(660, .08), 80);
      this.fade(() => openDesk(s.kind === 'laptop' ? 'laptop' : 'desktop', () => this.standUp()));
    } else if (s.kind === 'pod') { P.pose = 'sleep'; this.fade(); this.info('Nap pod', 'Lights down. 😴 Stay a bit for a power nap; move to get up.'); }
    else if (s.kind === 'dining' && P.food) { P.pose = 'eat'; P.mug = false; this.info('Lunch', 'Bon appétit! 🍜'); }
    else if (s.kind === 'stall') { P.pose = 'sit'; this.fade(); }
    else { P.pose = 'sit'; if (s.room === 'game') this.info('Console', '🎮 You grab a controller. BYTE RACER, lap 1.'); }
  }
  private standUp() {
    const P = this.P, s = P.seat; if (!s) return;
    const leave = () => { const p = standPoint(s); P.x = p.x; P.y = p.y; P.seat = null; P.pose = 'stand'; P.dir = 'down'; this.net.release(s.id); };
    if (ui.desk) this.fade(() => { closeDesk(); leave(); });
    else leave();
    if (s.kind === 'stall') this.info('Restroom', '🧼 Don\'t forget to wash your hands (the basin by the door).');
  }
  private fade(then?: () => void) {
    const f = $('fade'); f.style.opacity = '1';
    setTimeout(() => { then?.(); f.style.opacity = '0'; }, 330);
  }
  private useSpot(s: Spot) {
    const P = this.P, m = S.last?.m;
    P.dir = s.dir; beep(400, .04);
    switch (s.kind) {
      case 'coffee': if (P.food) return toast('Hands full: eat your lunch first. 🍜');
        if (this.T - this.lastCoffee < 4) return toast('☕ The machine is still brewing…');
        this.lastCoffee = this.T;
        S.coffee++; S.minutes += 5; P.mug = true; beep(300, .15, 'triangle');
        return this.info('Coffee machine', S.coffee > 2 ? `Cup #${S.coffee}. Your evals will be very, very fast.` : '☕ Fresh coffee, it\'s in your hand. You walk a bit faster.');
      case 'lunch': if (P.food) return toast('You already have lunch. Sit at a lunch table (E) to eat.');
        P.food = true; P.mug = false; S.minutes += 10; beep(880, .1, 'sine');
        return this.info('Microwave', '🍜 Ding! Lunch is hot. Sit at one of the lunch tables to eat it.');
      case 'sink': if (!P.mug) return this.info('Sink', 'Nothing to wash. Grab a coffee first.');
        P.mug = false; return this.info('Sink', '🧽 Mug washed and put away. Your team thanks you.');
      case 'fridge': return this.info('Fridge', 'Someone labeled a yogurt "GOLDEN SET, DO NOT TOUCH". Respect.');
      case 'cooler': return this.info('Water cooler', '💧 Hydrated. Overheard: "our p95 is fine on my laptop".');
      case 'handwash': return this.info('Washbasin', '🧼 Clean hands. Very production-ready.');
      case 'board': return openBoard();
      case 'dashboard': return this.info('Dashboard TV', m ? `Live eval dashboard → faithfulness ${m.faith.toFixed(2)} · recall@k ${m.recall.toFixed(2)} · injection pass ${m.inj.toFixed(2)} · p95 ${m.p95.toFixed(2)} s · ${allPass(m) ? 'ALL GREEN ✓' : 'gates failing ✗'}` : 'Live eval dashboard → no eval runs yet today. Run one from your desk.');
      case 'rack': return this.info('GPU racks', 'The GPUs hum. Somewhere, an eval suite runs on every pull request.');
      case 'alarm': return this.info('Alarm light', m && allPass(m) ? 'Green-ish. No regressions in prod. 😌' : 'Blinking red: the release gates are still failing. Go fix the evals!');
      case 'shelf': case 'notice': return this.info(s.kind === 'shelf' ? 'Bookshelf' : 'Notice board', TIPS[Math.floor(Math.random() * TIPS.length)]);
      case 'arcade': case 'foosball':
        return void this.claimThen(s.id, () => { P.playing = s; P.pose = 'play'; P.actT = 0; beep(880, .05); setTimeout(() => beep(1100, .05), 80);
          this.info(s.kind === 'arcade' ? 'Arcade' : 'Foosball', s.kind === 'arcade' ? 'HIGH SCORES → 1. DEEPSEEK 99,999 · 2. AMMY 42,000 · 3. SAM 12. Playing… (move or E to stop)' : 'Spin those rods! (move or E to stop)'); });
      case 'reception': return this.info('Reception', `Welcome to floor "${ROOM}". Each floor holds ${ROOM_CAP} people. Use the elevator for a new private floor and share the link with friends.`);
      case 'elevator': return elevator();
      case 'wardrobe': return this.changeChar();
    }
  }
  private where() { const r = roomAt(this.P.x, this.P.y); return (ui.desk ? '💻 at a desk, ' : '') + (r?.name || 'hallway') + ` (${this.P.pose})`; }

  // ───────────────────────── per frame
  private motion(): Motion { const P = this.P; return { x: Math.round(P.x), y: Math.round(P.y), dir: P.dir, pose: P.pose, mug: P.mug, food: P.food }; }

  private lastNow = 0;
  update() {
    // real elapsed time: Phaser's smoothed delta under-reports it when the browser throttles frames, which made walking slow
    const now = performance.now(), dt = this.lastNow ? Math.min((now - this.lastNow) / 1000, .25) : 1 / 60, P = this.P;
    this.lastNow = now;
    this.T += dt;
    // movement
    const k = this.keys, busy = uiBusy();
    const vx = busy ? 0 : (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0), vy = busy ? 0 : (k.has('ArrowDown') ? 1 : 0) - (k.has('ArrowUp') ? 1 : 0);
    if ((vx || vy) && P.seat && !ui.desk) this.standUp();
    if (vx || vy) this.route = [];
    if (P.pose === 'jump') { P.jumpT += dt; if (P.jumpT > .45) { P.pose = 'stand'; P.jumpT = 0; } }
    if ((vx || vy) && !P.seat) {
      this.stopPlaying();
      Object.assign(P, moveWithCollision(P.x, P.y, vx, vy, P.mug ? 200 : 175, dt));
      P.dir = Math.abs(vx) > Math.abs(vy) ? (vx > 0 ? 'right' : 'left') : (vy > 0 ? 'down' : 'up');
      if (P.pose !== 'jump') P.pose = 'walk';
      P.step = 1 + Math.floor(this.T * 9) % 4;
    } else if (this.route.length && !busy && !P.seat) {                             // following a clicked path
      const wp = this.route[0], dx = wp.x - P.x, dy = wp.y - P.y;
      if (Math.hypot(dx, dy) < 4) this.route.shift();
      else {
        this.stopPlaying();
        const before = { x: P.x, y: P.y };
        const speed = Math.min(P.mug ? 200 : 175, Math.hypot(dx, dy) / Math.max(dt, 1e-3));   // never overshoot the waypoint (low FPS made it bounce forever)
        Object.assign(P, moveWithCollision(P.x, P.y, dx, dy, speed, dt));
        if (before.x === P.x && before.y === P.y) this.route = [];                 // blocked: give up instead of pushing forever
        P.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        if (P.pose !== 'jump') P.pose = 'walk';
        P.step = 1 + Math.floor(this.T * 9) % 4;
      }
      if (!this.route.length && P.pose === 'walk') { P.pose = 'stand'; P.step = 0; }
    } else if (P.pose === 'walk') { P.pose = 'stand'; P.step = 0; }
    this.activities(dt);
    if (P.sayT > 0 && (P.sayT -= dt) <= 0) P.say = null;

    // NPCs + other players
    const world = { taken: (id: string) => !!this.net.holder(id), playerNear: (x: number, y: number) => Math.hypot(P.x - x, P.y - y) < 26 || [...this.net.remotes.values()].some(r => Math.hypot(r.x - x, r.y - y) < 26) };
    for (const n of NPCS) {
      updateNPC(n, dt, this.T, world);
      this.npcViews.get(n.id)!.update({ ...n, variant: n.char, name: n.name, say: n.say?.text ?? null }, this.T);
    }
    this.syncRemotes(dt);
    this.meView.update({ ...P, variant: myVariant(), name: (me.name || 'you') + (isOwner() ? ' 👑' : ''), say: P.say }, this.T);

    // camera, prompt, arrow, minimap frame
    this.follow.setPosition(P.x, P.y - 40);
    const near = busy || P.seat ? null : this.nearest();
    this.prompt.setVisible(!!near);
    if (near) this.prompt.setText('E · ' + near.label).setPosition(near.x, near.y - 110);
    const desk = seatById(this.myDeskId())!;
    this.arrow.setVisible(S.mission === 0 && !P.seat).setPosition(desk.x, desk.y - 120 + Math.sin(this.T * 5) * 6);
    const cam = this.cameras.main; this.miniFrame.setPosition(cam.worldView.x, cam.worldView.y).setSize(cam.worldView.width, cam.worldView.height);
    this.alarm.setFillStyle(S.last && allPass(S.last.m) ? 0x2ee6a6 : Math.floor(this.T * 2) % 2 ? 0xff2e4c : 0x5a0010);
    if (this.T - this.lastAnim > .25) { this.lastAnim = this.T; for (const a of this.animated) { a.tex.context.clearRect(0, 0, a.tex.width, a.tex.height); a.tex.context.drawImage(drawFurn(a.f, this.T), 0, 0); a.tex.refresh(); } }
    this.net.tick(performance.now());
    if (this.T - this.lastHud > .5) { this.lastHud = this.T; this.hud(); }
  }

  /** eating, napping, playing: timers and their effects */
  private activities(dt: number) {
    const P = this.P; P.actT += dt;
    if (P.pose === 'eat' && P.actT > 9) { P.food = false; P.pose = 'sit'; S.meals++; S.minutes += 30; this.say('Delicious 😋', 3); toast('🍜 Lunch done: +energy'); progressed(); }
    if (P.pose === 'sleep' && P.actT > 8 && P.actT - dt <= 8) { S.naps++; S.minutes += 20; toast('😴 Power nap done: +focus. Move to get up.'); }
    if (P.pose === 'play' && P.playing && P.actT > 6) {
      P.actT = 0; const win = Math.random() < .5;
      this.say(win ? (P.playing.kind === 'arcade' ? 'NEW HIGH SCORE! 🏆' : 'GOAL! ⚽') : 'Argh, so close…', 2.5);
      beep(win ? 1200 : 200, .12, win ? 'square' : 'sawtooth');
      if (win) { const spot = P.playing; P.pose = 'jump'; P.jumpT = 0; setTimeout(() => { if (P.pose === 'stand' && Math.hypot(P.x - spot.x, P.y - spot.y) < 8) { P.playing = spot; P.pose = 'play'; } }, 500); }
    }
  }

  private syncRemotes(dt: number) {
    for (const [id, r] of this.net.remotes) {
      let v = this.remoteViews.get(id);
      if (!v) { v = this.person('#ff8fa3', false); this.remoteViews.set(id, v); }
      r.x += (r.tx - r.x) * Math.min(1, dt * 10); r.y += (r.ty - r.y) * Math.min(1, dt * 10);
      if (r.bubble && (r.bubble.t -= dt) <= 0) r.bubble = undefined;
      const moving = Math.hypot(r.tx - r.x, r.ty - r.y) > 1.5;
      v.update({ x: r.x, y: r.y, dir: r.dir, pose: r.pose, step: r.pose === 'walk' && moving ? 1 + Math.floor(this.T * 9) % 4 : 0, mug: r.mug, food: r.food,
        jumpT: r.pose === 'jump' ? (this.T * 2.2) % 1 * .45 : 0, variant: variantOf(r.char, r.outfit), name: r.name + (r.owner ? ' 👑' : '') + (r.away ? ' (away)' : ''), away: r.away, say: r.bubble?.text ?? null }, this.T);
    }
    for (const [id, v] of this.remoteViews) if (!this.net.remotes.has(id)) { v.destroy(); this.remoteViews.delete(id); }
  }

  private hud(force = false) {
    const n = this.net, here = n.remotes.size + 1;
    const status = n.status === 'online' ? `🟢 online · floor <b>${esc(ROOM)}</b> · ${here}/${ROOM_CAP}` : n.status === 'queued' ? `🟠 waiting in line (#${n.queuePos})` : n.status === 'replaced' ? '⏸ open in another tab' : n.status === 'connecting' ? '🟡 connecting…' : '⚪ offline (single player)';
    $('hud').innerHTML = `${status} · ${clock()} · <b>${esc((roomAt(this.P.x, this.P.y)?.name) || 'HALLWAY')}</b>`;
    PLAYER_DESKS.forEach((id, i) => {
      const holder = i === n.desk ? (me.name || 'you') + ' (you)' : [...n.remotes.values()].find(r => r.desk === i)?.name ?? '';
      this.deskTags[i].setText(holder ? holder : '');
    });
    if (force) renderChatLog(n);
  }
}
