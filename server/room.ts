// The authoritative state of one office room, as a pure state machine. No I/O and no clock: the caller passes `now` and gets back
// a list of effects (messages to send, sockets to close). The Durable Object (index.ts) only delivers them, so every rule here is
// unit-testable with exact times.
//
// Lifecycle of a player:  queued → admitted (connected) ⇄ away (grace period) → gone
// Lifecycle of a desk:    free → owned (from admission until the player is gone; breaks, lunch and naps don't release it)
// Lifecycle of a seat:    free → occupied (claim) → free (release, or the occupant disconnects / takes another seat)
// Invariants (checked by the property tests): admitted + away ≤ cap · one desk per player · one player per desk ·
// one occupant per seat · one seat per player · only connected players occupy seats · a stale connection changes nothing.
import { EXCLUSIVE, NPC_DESKS, NAMED_DESKS, PLAYER_DESKS, SPAWNS, blockedAt, safeSpot } from '../shared/map';
import { OWNER_DESK, ROOM_CAP, cleanText, parseMotion, parseProfile, validToken, type Motion, type PlayerView, type Profile, type ServerMsg } from '../shared/protocol';

export const GRACE_MS = 60_000;
const MAX_SPEED = 260;                                       // px/s; players walk at 175 (200 with coffee)
const MOVE_SLACK = 40;                                       // px of jitter allowed per update
const SEATED = new Set(['sit', 'desk', 'eat', 'sleep']);
const RATE = { msgs: 40, claims: 6 };                        // per second, per connection

export interface Session {
  token: string; id: string; conn: string | null; owner: boolean; desk: number; profile: Profile; motion: Motion;
  seq: number; lastMoveAt: number; awayUntil: number | null; seat: string | null; lastChat: number;
}
interface Waiting { conn: string; token: string; owner: boolean; profile: Profile; since: number }
export type Effect =
  | { to: string; msg: ServerMsg }                           // one connection
  | { all: true; except?: string; msg: ServerMsg }           // every admitted, connected player (except one)
  | { close: string; code: number; reason: string };

export class RoomState {
  readonly sessions = new Map<string, Session>();             // by token
  readonly queue: Waiting[] = [];
  readonly claims = new Map<string, string>();               // resource id → token
  private rate = new Map<string, { t: number; msgs: number; claims: number }>();

  constructor(readonly cap = ROOM_CAP, readonly graceMs = GRACE_MS, private newId: () => string = () => crypto.randomUUID().slice(0, 8)) {}

  // ───────────────────────── admission
  /** a connection says hello with its session token. Idempotent: the same token always maps to the same player. */
  join(conn: string, token: unknown, isOwner: boolean, rawProfile: unknown, now: number): Effect[] {
    if (!validToken(token)) return [{ to: conn, msg: { t: 'error', message: 'bad session token' } }];
    const fx = this.expire(now), bound = this.byConn(conn);
    if (bound && bound.token !== token) return [...fx, { to: conn, msg: { t: 'error', message: 'this connection already joined as another player' } }];
    const existing = this.sessions.get(token);
    const profile = parseProfile(rawProfile, isOwner || !!existing?.owner) ?? { name: 'Engineer', char: 'avatar-01', outfit: 'hoodie' };
    if (existing) {                                           // reconnect, refresh, second tab, or a repeated hello
      if (existing.conn && existing.conn !== conn) fx.push({ to: existing.conn, msg: { t: 'replaced' } }, { close: existing.conn, code: 4002, reason: 'replaced' });
      existing.conn = conn; existing.awayUntil = null; existing.profile = profile;
      if (isOwner && !existing.owner) { existing.owner = true; existing.desk = OWNER_DESK; }   // desks are derived from sessions: the hot desk is free again
      fx.push({ to: conn, msg: { t: 'admitted', you: view(existing), players: this.views(token), resumed: true } });
      fx.push({ all: true, except: conn, msg: { t: 'join', player: view(existing) } });
      return fx;
    }
    const waiting = this.queue.find(w => w.token === token);
    if (waiting) {                                            // already in line: keep the place, follow the newest connection
      if (waiting.conn !== conn) fx.push({ close: waiting.conn, code: 4002, reason: 'replaced' });
      Object.assign(waiting, { conn, profile, owner: waiting.owner || isOwner });
      return [...fx, { to: conn, msg: { t: 'queued', position: this.queue.indexOf(waiting) + 1, cap: this.cap } }];
    }
    if (this.sessions.size >= this.cap) {                     // full (away players still hold their place): wait in line, first come first served
      this.queue.push({ conn, token, owner: isOwner, profile, since: now });
      return [...fx, { to: conn, msg: { t: 'queued', position: this.queue.length, cap: this.cap } }];
    }
    return [...fx, ...this.admit(conn, token, isOwner, profile, now)];
  }

  private admit(conn: string, token: string, owner: boolean, profile: Profile, now: number): Effect[] {
    const spawn = SPAWNS[this.sessions.size % SPAWNS.length];
    const s: Session = { token, id: this.uniqueId(), conn, owner, desk: owner ? OWNER_DESK : this.freeDesk(), profile,
      motion: { x: spawn.x, y: spawn.y, dir: 'down', pose: 'stand', mug: false, food: false }, seq: 0, lastMoveAt: now, awayUntil: null, seat: null, lastChat: 0 };
    this.sessions.set(token, s);
    return [{ to: conn, msg: { t: 'admitted', you: view(s), players: this.views(token), resumed: false } },
      { all: true, except: conn, msg: { t: 'join', player: view(s) } }];
  }
  private uniqueId() { let id = this.newId(); while ([...this.sessions.values()].some(s => s.id === id)) id = this.newId(); return id; }
  private freeDesk() {
    const used = new Set([...this.sessions.values()].map(s => s.desk));
    for (let i = 0; i < this.cap; i++) if (!used.has(i)) return i;
    throw new Error('no free desk although under capacity');   // unreachable while sessions.size < cap
  }

  // ───────────────────────── leaving
  /** the socket closed. A stale connection (already replaced by a newer one) changes nothing. */
  disconnect(conn: string, now: number): Effect[] {
    this.rate.delete(conn);
    const qi = this.queue.findIndex(w => w.conn === conn);
    if (qi >= 0) { this.queue.splice(qi, 1); return this.queuePositions(); }
    const s = this.byConn(conn);
    if (!s) return [];
    s.conn = null; s.awayUntil = now + this.graceMs;
    const fx = this.releaseSeat(s);
    fx.push({ all: true, msg: { t: 'away', id: s.id, until: s.awayUntil } });
    return fx;
  }
  /** leaving for good (elevator / closing the game): the desk is freed now, exactly once */
  leave(conn: string, now: number): Effect[] {
    const s = this.byConn(conn);
    if (!s) return this.disconnect(conn, now);
    return [...this.remove(s), ...this.fillFromQueue(now)];
  }
  /** grace periods that ended. Deterministic: expired exactly when now ≥ awayUntil. */
  expire(now: number): Effect[] {
    const fx: Effect[] = [];
    for (const s of [...this.sessions.values()]) if (s.awayUntil !== null && now >= s.awayUntil) fx.push(...this.remove(s));
    return fx.length ? [...fx, ...this.fillFromQueue(now)] : fx;
  }
  nextDeadline(): number | null {
    const d = [...this.sessions.values()].map(s => s.awayUntil).filter((v): v is number => v !== null);
    return d.length ? Math.min(...d) : null;
  }
  private remove(s: Session): Effect[] {
    const fx = this.releaseSeat(s);
    this.sessions.delete(s.token);
    fx.push({ all: true, msg: { t: 'leave', id: s.id } });
    return fx;
  }
  private fillFromQueue(now: number): Effect[] {
    const fx: Effect[] = [];
    while (this.sessions.size < this.cap && this.queue.length) {
      const w = this.queue.shift()!;
      fx.push(...this.admit(w.conn, w.token, w.owner, w.profile, now));
    }
    return [...fx, ...this.queuePositions()];
  }
  private queuePositions(): Effect[] { return this.queue.map((w, i) => ({ to: w.conn, msg: { t: 'queued', position: i + 1, cap: this.cap } as ServerMsg })); }

  // ───────────────────────── seats, beds, arcade machines
  claim(conn: string, res: unknown, req: unknown, now: number): Effect[] {
    const s = this.byConn(conn), r = typeof req === 'number' && Number.isFinite(req) ? req : 0;
    const deny = (reason: string): Effect[] => [{ to: conn, msg: { t: 'claimed', req: r, res: String(res).slice(0, 40), ok: false, reason } }];
    if (!s) return deny('not in the room');
    if (!this.allow(conn, 'claims', now)) return deny('too fast');
    if (typeof res !== 'string' || !EXCLUSIVE.has(res)) return deny('unknown');
    if (NPC_DESKS.has(res)) return deny('npc');
    if (res === NAMED_DESKS.amisha && !s.owner) return deny('not yours');
    const deskIdx = PLAYER_DESKS.indexOf(res);
    if (deskIdx >= 0 && deskIdx !== s.desk) return deny('not yours');
    const at = EXCLUSIVE.get(res)!;
    if (Math.hypot(s.motion.x - at.x, s.motion.y - at.y) > 96) return deny('too far');
    const holder = this.claims.get(res);
    if (holder === s.token) return [{ to: conn, msg: { t: 'claimed', req: r, res, ok: true } }];     // repeated E: same seat, no new session
    if (holder) return deny('taken');
    const fx = this.releaseSeat(s);                           // one seat at a time (desk → laptop keeps the desk, frees the chair)
    this.claims.set(res, s.token); s.seat = res;
    return [...fx, { to: conn, msg: { t: 'claimed', req: r, res, ok: true } }, { all: true, msg: { t: 'claim', res, by: s.id } }];
  }
  release(conn: string, res: unknown): Effect[] {
    const s = this.byConn(conn);
    if (!s || typeof res !== 'string' || this.claims.get(res) !== s.token) return [];      // not yours (or already free): ignored
    return this.releaseSeat(s);
  }
  private releaseSeat(s: Session): Effect[] {
    if (!s.seat) return [];
    const res = s.seat; s.seat = null;
    if (this.claims.get(res) === s.token) this.claims.delete(res);
    return [{ all: true, msg: { t: 'claim', res, by: null } }];
  }

  // ───────────────────────── movement
  move(conn: string, rawMotion: unknown, seq: unknown, now: number): Effect[] {
    const s = this.byConn(conn);
    if (!s || typeof seq !== 'number' || !Number.isInteger(seq) || seq <= s.seq) return [];   // duplicate or out of order: drop
    if (!this.allow(conn, 'msgs', now)) return [];
    const m = parseMotion(rawMotion);
    s.seq = seq;
    const correct = (): Effect[] => [{ to: conn, msg: { t: 'correct', motion: s.motion, seq } }];
    if (!m) return correct();
    const seat = s.seat ? EXCLUSIVE.get(s.seat) : undefined;
    const atSeat = seat && Math.hypot(m.x - seat.x, m.y - seat.y) <= 96;                  // sitting / getting up: snaps between seat and its front
    if (!atSeat) {
      if (blockedAt(m.x, m.y)) return correct();                                          // inside a wall or furniture
      const dt = Math.max(.05, (now - s.lastMoveAt) / 1000);
      if (Math.hypot(m.x - s.motion.x, m.y - s.motion.y) > MAX_SPEED * dt + MOVE_SLACK) return correct();   // teleport / speed hack
    }
    if (SEATED.has(m.pose) && !s.seat) m.pose = 'stand';                                  // can't sit without holding a seat
    s.motion = m; s.lastMoveAt = now;
    return [{ all: true, except: conn, msg: { t: 'move', id: s.id, motion: m, seq } }];
  }

  // ───────────────────────── profile + chat
  profile(conn: string, raw: unknown): Effect[] {
    const s = this.byConn(conn), p = s && parseProfile(raw, s.owner);
    if (!s || !p) return [];
    s.profile = p;
    return [{ all: true, msg: { t: 'profile', id: s.id, profile: p, owner: s.owner, desk: s.desk } }];
  }
  chat(conn: string, raw: unknown, now: number): Effect[] {
    const s = this.byConn(conn), text = cleanText(raw, 80);
    if (!s || !text || now - s.lastChat < 700) return [];
    s.lastChat = now;
    return [{ all: true, msg: { t: 'chat', id: s.id, name: s.profile.name, text, at: now } }];
  }
  /** the owner verified mid-session: Amisha's desk instead of a hot desk */
  promoteOwner(conn: string): Effect[] {
    const s = this.byConn(conn);
    if (!s || s.owner) return [];
    s.owner = true; s.desk = OWNER_DESK;
    return [{ all: true, msg: { t: 'profile', id: s.id, profile: s.profile, owner: true, desk: s.desk } }];
  }

  // ───────────────────────── helpers
  byConn(conn: string) { for (const s of this.sessions.values()) if (s.conn === conn) return s; return undefined; }
  connected() { return [...this.sessions.values()].filter(s => s.conn); }
  views(exceptToken?: string) { return [...this.sessions.values()].filter(s => s.token !== exceptToken).map(view); }
  private allow(conn: string, kind: 'msgs' | 'claims', now: number) {
    let b = this.rate.get(conn);
    if (!b || now - b.t >= 1000) { b = { t: now, msgs: 0, claims: 0 }; this.rate.set(conn, b); }
    return ++b[kind] <= RATE[kind];
  }
  stats() { return { admitted: this.connected().length, away: this.sessions.size - this.connected().length, queued: this.queue.length, claims: this.claims.size, desks: [...this.sessions.values()].map(s => s.desk) }; }

  // persistence (Durable Object storage), so a restart keeps desks and reservations
  toJSON() { return { sessions: [...this.sessions.values()], queue: this.queue, claims: [...this.claims] }; }
  static fromJSON(data: ReturnType<RoomState['toJSON']>, liveConns: Set<string>, now: number, cap = ROOM_CAP, graceMs = GRACE_MS) {
    const r = new RoomState(cap, graceMs);
    for (const s of data.sessions) {
      if (s.conn && !liveConns.has(s.conn)) { s.conn = null; s.awayUntil = now + graceMs; s.seat = null; }   // its socket is gone (restart): start grace
      s.motion = { ...s.motion, ...safeSpot(s.motion.x, s.motion.y) };
      r.sessions.set(s.token, s);
    }
    for (const w of data.queue) if (liveConns.has(w.conn)) r.queue.push(w);
    for (const [res, tok] of data.claims) { const s = r.sessions.get(tok); if (s?.conn && s.seat === res) r.claims.set(res, tok); }
    return r;
  }
}

const view = (s: Session): PlayerView => ({ id: s.id, desk: s.desk, owner: s.owner, away: s.awayUntil !== null, seat: s.seat, ...s.profile, ...s.motion });
