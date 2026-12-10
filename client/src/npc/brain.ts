// NPC life: each colleague picks an activity (weighted, per personality), walks there on an A* path, does it, and picks the next.
import type { Dir, Pose } from '../../../shared/protocol';
import { SEATS, SPOTS, findPath, seatById, standPoint, type Seat, type Spot } from '../../../shared/map';

export type Activity = 'work' | 'coffee' | 'lunch' | 'nap' | 'play' | 'console' | 'chat' | 'lounge' | 'meeting' | 'restroom' | 'jump';
export interface Actor { x: number; y: number; dir: Dir; pose: Pose; step: number; mug: boolean; food: boolean; jumpT: number }
interface Task { kind: 'walk' | 'seat' | 'spot' | 'jump' | 'face'; seat?: Seat; spot?: Spot; pose?: Pose; dur?: number; onDone?: () => void; say?: string; dir?: Dir }
export interface NPC extends Actor {
  id: string; name: string; role: string; char: string; col: string; home: string; lines: string[]; li: number;
  weights: Partial<Record<Activity, number>>;
  act: Activity; tasks: Task[]; path: { x: number; y: number }[]; timer: number; talkT: number; seat: Seat | null;
  say: { text: string; t: number } | null; last: Activity;
}

export const NPCS: NPC[] = [
  npc('priya', 'Priya', 'Eng Manager', 'priya', '#ffc400', 'priya-desk', { work: 5, meeting: 4, coffee: 2, lunch: 1, chat: 2, lounge: 1 }, []),
  npc('maya', 'Maya', 'HR', 'maya', '#b388ff', 'maya-desk', { work: 5, coffee: 2, lunch: 2, lounge: 2, chat: 2, restroom: 1 },
    ['Welcome to the team! Onboarding: laptop ✓, badge ✓, 30-day eval plan on the meeting-room whiteboard ✓.', 'Reminder: take breaks. Tired engineers write flaky evals. The nap pods are free.',
      'Performance reviews here are simple: bring numbers, not vibes.', 'Lunch is on us today. Kitchen + cafe, bottom row. 🍜']),
  npc('shah', 'Shah', 'Data Scientist', 'shah', '#7fd4ff', 'desk-shah', { work: 5, coffee: 2, lunch: 2, console: 2, chat: 2, restroom: 1, meeting: 1 },
    ['Golden set first, metrics later. Garbage references = garbage metrics.', 'Watch p95, not the average. Users feel the slow tail.',
      'Our LLM judge loves long answers. Verbosity bias is real, so check it against human labels.', 'Changed the prompt? Re-run the evals. No exceptions.']),
  npc('deepseek', 'Deepseek', 'ML Engineer', 'deepseek', '#2ee6a6', 'desk-deepseek', { work: 4, play: 4, nap: 2, lunch: 2, jump: 1, chat: 1 },
    ['Yo! Tip: if recall@k is low, blame the retriever, not the LLM.', 'I set temperature to 0.9 once. The bot invented a refund policy. Never again. 💀',
      'Chunk size 1024 = the answer gets "lost in the middle". Ask me how I know.', 'Arcade rematch after the release? I\'m still the high score. 😎']),
  npc('sam', 'Sam', 'Backend Engineer', 'sam', '#e8f4ff', 'desk-sam', { work: 4, coffee: 4, lunch: 2, nap: 2, lounge: 1, play: 1, chat: 1 },
    ['Coffee run? ☕ Evals taste better with caffeine.', 'Guardrails add ~0.3 s. A prompt injection in prod costs a LOT more.',
      'Don\'t ship on vibes. Ship on evals.', 'Re-ranker PRs look great… until you check the latency budget.']),
];
function npc(id: string, name: string, role: string, char: string, col: string, home: string, weights: NPC['weights'], lines: string[]): NPC {
  const s = seatById(home)!;
  return { id, name, role, char, col, home, weights, lines, li: 0, x: s.x, y: s.y, dir: s.dir, pose: 'desk', step: 0, mug: false, food: false, jumpT: 0,
    act: 'work', tasks: [], path: [], timer: 4 + Math.random() * 10, talkT: 0, seat: s, say: null, last: 'work' };
}

const SMALL_TALK = [['Did you see the faithfulness numbers?', 'Green across the board. Finally! 🎉'], ['Lunch later?', 'Only if it\'s not the microwave queue again.'],
  ['Who broke the golden set?', 'Not me. Probably the intern. Or the LLM.'], ['Foosball after standup?', 'You\'re on. Loser runs the evals.'],
  ['Is the judge biased again?', 'It loves long answers. Classic verbosity bias.']];
const SPEED = 120;

/** who else is using a seat or spot (NPC claims + players standing on it) */
export interface World { playerNear(x: number, y: number): boolean; taken?(resourceId: string): boolean }
const claims = new Map<string, string>();
const free = (key: string, x: number, y: number, me: string, w: World) => (!claims.has(key) || claims.get(key) === me) && !w.playerNear(x, y);
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

function freeSeat(n: NPC, w: World, ok: (s: Seat) => boolean) {
  const opts = SEATS.filter(s => ok(s) && !w.taken?.(s.id) && free('seat:' + s.id, s.x, s.y, n.id, w));
  return opts.length ? pick(opts) : null;
}
function freeSpot(n: NPC, w: World, ok: (s: Spot) => boolean) {
  const opts = SPOTS.filter(s => ok(s) && !w.taken?.(s.id) && free('spot:' + s.id, s.x, s.y, n.id, w));
  return opts.length ? pick(opts) : null;
}

function plan(n: NPC, w: World, act: Activity): Task[] | null {
  const home = seatById(n.home)!;
  const work = (dur = 25 + Math.random() * 25): Task => ({ kind: 'seat', seat: home, pose: 'desk', dur });
  switch (act) {
    case 'work': return [work()];
    case 'coffee': { const s = freeSpot(n, w, x => x.kind === 'coffee'); return s && [{ kind: 'spot', spot: s, pose: 'stand', dur: 3, say: 'Coffee time ☕', onDone: () => { n.mug = true; } }, work(18)]; }
    case 'lunch': {
      const counter = freeSpot(n, w, x => x.kind === 'lunch'), table = freeSeat(n, w, s => s.kind === 'dining');
      return counter && table && [{ kind: 'spot', spot: counter, pose: 'stand', dur: 4, say: 'Microwave: 2 minutes… 🍜', onDone: () => { n.food = true; n.mug = false; } },
        { kind: 'seat', seat: table, pose: 'eat', dur: 16, say: 'Mmm. 😋', onDone: () => { n.food = false; } }];
    }
    case 'nap': { const pod = freeSeat(n, w, s => s.kind === 'pod'); return pod && [{ kind: 'seat', seat: pod, pose: 'sleep', dur: 20, onDone: () => { n.mug = false; } }]; }
    case 'play': {
      const s = freeSpot(n, w, x => x.kind === 'arcade' || x.kind === 'foosball');
      return s && [{ kind: 'spot', spot: s, pose: 'play', dur: 12, say: s.kind === 'arcade' ? 'New high score incoming…' : 'GOAL!' }, { kind: 'jump', dur: 1.2, say: 'Yesss! 🎉' }];
    }
    case 'console': { const s = freeSeat(n, w, x => x.room === 'game'); return s && [{ kind: 'seat', seat: s, pose: 'sit', dur: 14, say: 'One more race 🎮' }]; }
    case 'lounge': { const s = freeSeat(n, w, x => (x.kind === 'sofa' || x.kind === 'chair' || x.kind === 'couch') && (x.room === 'lounge' || x.room === 'focus')); return s && [{ kind: 'seat', seat: s, pose: 'sit', dur: 12 }]; }
    case 'meeting': { const s = freeSeat(n, w, x => x.room === 'meeting'); return s && [{ kind: 'seat', seat: s, pose: 'sit', dur: 16, say: n.id === 'priya' ? 'Quick sync on the gates.' : undefined }]; }
    case 'restroom': { const s = freeSeat(n, w, x => x.kind === 'stall'); const h = freeSpot(n, w, x => x.kind === 'handwash');
      return s && [{ kind: 'seat', seat: s, pose: 'sit', dur: 5 }, ...(h ? [{ kind: 'spot', spot: h, pose: 'stand', dur: 2 } as Task] : [])]; }
    case 'jump': return [{ kind: 'jump', dur: 1.5, say: pick(['Evals passed! 🎉', 'Shipped! 🚀', 'Woo!']) }];
    case 'chat': {
      const other = NPCS.find(o => o !== n && o.act === 'work' && o.seat && o.talkT <= 0 && o.timer > 8);
      if (!other || !other.seat) return null;
      const lines = pick(SMALL_TALK), st = standPoint(other.seat), side = st.x + 34;
      const fakeSpot: Spot = { id: 'chat-' + other.id, kind: 'notice', x: side, y: st.y + 4, dir: 'left', label: '' };
      return [{ kind: 'spot', spot: fakeSpot, pose: 'stand', dur: 6, say: lines[0], onDone: () => { other.say = { text: lines[1], t: 4 }; } }];
    }
  }
}

function startTask(n: NPC) {
  const t = n.tasks[0];
  if (!t) return;
  const target = t.seat ? standPoint(t.seat) : t.spot ? { x: t.spot.x, y: t.spot.y } : null;
  if (t.kind === 'jump') { n.timer = t.dur ?? 1; n.jumpT = 0; n.pose = 'jump'; if (t.say) n.say = { text: t.say, t: 3 }; return; }
  if (target) {
    n.path = findPath(n.x, n.y, target.x, target.y) ?? [];
    if (!n.path.length && Math.hypot(n.x - target.x, n.y - target.y) > 4) { n.tasks.shift(); return; }   // unreachable: skip
    if (t.seat) claims.set('seat:' + t.seat.id, n.id); if (t.spot) claims.set('spot:' + t.spot.id, n.id);
    n.pose = 'walk'; n.timer = -1;
  }
}
function release(n: NPC, t: Task | undefined) {
  if (t?.seat && claims.get('seat:' + t.seat.id) === n.id) claims.delete('seat:' + t.seat.id);
  if (t?.spot && claims.get('spot:' + t.spot.id) === n.id) claims.delete('spot:' + t.spot.id);
}
function chooseNext(n: NPC, w: World) {
  const entries = Object.entries(n.weights) as [Activity, number][];
  for (let tries = 0; tries < 6; tries++) {
    let r = Math.random() * entries.reduce((s, [, v]) => s + v, 0), act: Activity = 'work';
    for (const [a, v] of entries) { r -= v; if (r <= 0) { act = a; break; } }
    if (act !== 'work' && act === n.last) continue;                  // don't repeat a break twice in a row
    const tasks = plan(n, w, act);
    if (tasks?.length) { n.act = act; n.last = act; n.tasks = tasks; startTask(n); return; }
  }
  n.act = 'work'; n.tasks = [{ kind: 'seat', seat: seatById(n.home)!, pose: 'desk', dur: 20 }]; startTask(n);
}

/** advance one NPC by dt seconds */
export function updateNPC(n: NPC, dt: number, t: number, w: World) {
  if (n.say && (n.say.t -= dt) <= 0) n.say = null;
  if (n.talkT > 0) { n.talkT -= dt; if (n.pose === 'walk') { n.pose = 'stand'; n.step = 0; } return; }       // stops to talk to you
  if (n.pose === 'jump') n.jumpT += dt;
  const task = n.tasks[0];
  // walking along the path
  if (n.path.length) {
    const wp = n.path[0], dx = wp.x - n.x, dy = wp.y - n.y, d = Math.hypot(dx, dy), sp = SPEED * dt;
    n.pose = 'walk'; n.step = 1 + Math.floor(t * 9) % 4;
    if (Math.abs(dx) > .5 || Math.abs(dy) > .5) n.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    if (d <= sp) { n.x = wp.x; n.y = wp.y; n.path.shift(); } else { n.x += dx / d * sp; n.y += dy / d * sp; }
    if (n.path.length) return;
    // arrived
    n.step = 0;
    if (task?.seat) { n.seat = task.seat; n.x = task.seat.x; n.y = task.seat.y; n.dir = task.seat.dir; }
    else if (task?.spot) n.dir = task.spot.dir;
    n.pose = task?.pose ?? 'stand'; n.timer = task?.dur ?? 2;
    if (task?.say) n.say = { text: task.say, t: 3.5 };
    return;
  }
  if (n.timer > 0) { n.timer -= dt; return; }
  if (!task) { chooseNext(n, w); return; }
  // task finished
  task.onDone?.();
  release(n, task);
  if (task.seat) { const p = standPoint(task.seat); n.x = p.x; n.y = p.y; n.seat = null; }
  n.pose = 'stand'; n.jumpT = 0;
  n.tasks.shift();
  if (n.tasks.length) startTask(n); else n.timer = 0;
}
/** player pressed E next to this NPC: stop, face them, say something */
export function talkTo(n: NPC, px: number, py: number, line: string) {
  n.talkT = 4; n.say = { text: line, t: 5 };
  if (!n.seat) n.dir = Math.abs(px - n.x) > Math.abs(py - n.y) ? (px > n.x ? 'right' : 'left') : (py > n.y ? 'down' : 'up');
}
export const isSeated = (pose: Pose) => pose === 'desk' || pose === 'sit' || pose === 'eat';
