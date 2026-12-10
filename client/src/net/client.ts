// WebSocket connection to this room's server (a Cloudflare Durable Object). The server is the authority for who is in the room,
// desks, seats and positions; the game still runs single-player if it can't connect.
import { cleanText, parseMotion, type Motion, type PlayerView, type Profile, type RoomSummary, type ServerMsg } from '../../../shared/protocol';
import { signNonce } from './owner';

export interface Remote extends PlayerView { tx: number; ty: number; seen: number; seq: number; bubble?: { text: string; t: number } }
export type NetStatus = 'connecting' | 'online' | 'offline' | 'queued' | 'replaced';

/** a random secret per room, kept on this device: the same player across refreshes, tabs and short disconnects */
function sessionToken(room: string) {
  const key = 'evalops-session:' + room;
  try {
    let t = localStorage.getItem(key);
    if (!t || !/^[A-Za-z0-9_-]{16,64}$/.test(t)) { t = crypto.randomUUID().replace(/-/g, ''); localStorage.setItem(key, t); }
    return t;
  } catch { return crypto.randomUUID().replace(/-/g, ''); }
}

export class Net {
  status: NetStatus = 'connecting';
  id = ''; desk = -1; owner = false; queuePos = 0;
  readonly remotes = new Map<string, Remote>();
  readonly claims = new Map<string, string>();               // resource id → player id
  readonly chatLog: { name: string; text: string; at: number }[] = [];
  onChat: (id: string, name: string, text: string) => void = () => {};
  onQueued: (position: number) => void = () => {};
  onReplaced: () => void = () => {};
  onAdmitted: (you: PlayerView, resumed: boolean) => void = () => {};
  onCorrect: (m: Motion) => void = () => {};
  onAdmin: (rooms: RoomSummary[]) => void = () => {};
  private ws: WebSocket | null = null;
  private ping: ReturnType<typeof setInterval> | undefined;
  private seq = 0; private lastSent = ''; private lastSentAt = 0; private retry = 0; private req = 0;
  private pending = new Map<number, (r: { ok: boolean; reason?: string }) => void>();
  readonly token: string;

  constructor(readonly room: string, private profile: () => Profile, private motion: () => Motion) { this.token = sessionToken(room); }

  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let ws: WebSocket;
    try { ws = new WebSocket(`${proto}://${location.host}/ws/${encodeURIComponent(this.room)}`); } catch { this.status = 'offline'; return; }
    this.ws = ws; this.status = 'connecting';
    ws.onmessage = e => { try { void this.handle(JSON.parse(String(e.data)) as ServerMsg); } catch { /* ignore malformed */ } };
    ws.onclose = ev => {
      clearInterval(this.ping);
      if (this.ws !== ws) return;
      this.ws = null; this.remotes.clear(); this.claims.clear();
      for (const r of this.pending.values()) r({ ok: false, reason: 'offline' }); this.pending.clear();
      if (ev.code === 4002 || this.status === 'replaced') { this.status = 'replaced'; return; }   // another tab took over: don't fight it
      this.status = 'offline';
      setTimeout(() => this.connect(), Math.min(15000, 1000 * 2 ** this.retry++));          // reconnect with backoff
    };
  }
  /** take the session back after it moved to another tab */
  reclaim() { if (this.status === 'replaced') { this.status = 'connecting'; this.connect(); } }

  private async handle(m: ServerMsg) {
    switch (m.t) {
      case 'welcome': {
        this.retry = 0;
        clearInterval(this.ping);                                   // heartbeat: lets the server notice a sleeping laptop
        this.ping = setInterval(() => { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send('ping'); }, Math.max(1000, m.heartbeatMs / 3));
        const sig = await signNonce(m.nonce);                        // prove ownership before saying hello, so the server seats us right
        if (sig) this.send({ t: 'owner', sig });
        this.send({ t: 'hello', token: this.token, profile: this.profile() });
        return;
      }
      case 'admitted': {
        this.status = 'online'; this.id = m.you.id; this.desk = m.you.desk; this.owner = m.you.owner; this.seq = 0; this.lastSent = '';
        this.remotes.clear(); this.claims.clear();
        for (const p of m.players) this.upsert(p);
        this.onAdmitted(m.you, m.resumed);
        return;
      }
      case 'queued': this.status = 'queued'; this.queuePos = m.position; this.onQueued(m.position); return;
      case 'replaced': this.status = 'replaced'; this.onReplaced(); return;
      case 'owner': if (m.ok) this.owner = true; return;
      case 'join': this.upsert(m.player); return;
      case 'away': { const r = this.remotes.get(m.id); if (r) { r.away = true; r.pose = 'stand'; } return; }
      case 'leave': this.remotes.delete(m.id); for (const [res, by] of this.claims) if (by === m.id) this.claims.delete(res); return;
      case 'move': {
        const r = this.remotes.get(m.id), mo = parseMotion(m.motion);
        if (!r || !mo || m.seq <= r.seq) return;                     // duplicate or older update: ignore
        Object.assign(r, { dir: mo.dir, pose: mo.pose, mug: mo.mug, food: mo.food, tx: mo.x, ty: mo.y, seen: performance.now(), seq: m.seq, away: false });
        if (Math.hypot(r.x - mo.x, r.y - mo.y) > 400) { r.x = mo.x; r.y = mo.y; }
        return;
      }
      case 'correct': { const mo = parseMotion(m.motion); if (mo) { this.lastSent = ''; this.onCorrect(mo); } return; }
      case 'claim': if (m.by) this.claims.set(m.res, m.by); else this.claims.delete(m.res); return;
      case 'claimed': { const r = this.pending.get(m.req); this.pending.delete(m.req); r?.({ ok: m.ok, reason: m.reason }); return; }
      case 'profile':
        if (m.id === this.id) { this.desk = m.desk; this.owner = m.owner; return; }
        { const r = this.remotes.get(m.id); if (r) Object.assign(r, m.profile, { owner: m.owner, desk: m.desk }); }
        return;
      case 'chat': {
        const text = cleanText(m.text, 80), name = cleanText(m.name, 14);
        this.chatLog.push({ name, text, at: m.at }); if (this.chatLog.length > 60) this.chatLog.shift();
        const r = this.remotes.get(m.id); if (r) r.bubble = { text, t: 6 };
        this.onChat(m.id, name, text);
        return;
      }
      case 'admin': this.onAdmin(m.rooms); return;
      case 'error': console.warn('server:', m.message); return;
    }
  }
  private upsert(p: PlayerView) {
    if (p.id === this.id) return;
    this.remotes.set(p.id, { ...p, tx: p.x, ty: p.y, seen: performance.now(), seq: 0 });
    if (p.seat) this.claims.set(p.seat, p.id);
  }
  private send(msg: object) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg)); }

  /** call every frame; sends at most 10 updates a second, and only when something changed */
  tick(now: number) {
    if (this.status !== 'online') return;
    const m = this.motion(), k = `${m.x},${m.y},${m.dir},${m.pose},${m.mug},${m.food}`;
    if (k !== this.lastSent && now - this.lastSentAt > 100) { this.lastSent = k; this.lastSentAt = now; this.send({ t: 'move', motion: m, seq: ++this.seq }); }
  }
  /** ask the server for a seat / machine. Offline, everything is yours. */
  claim(res: string): Promise<{ ok: boolean; reason?: string }> {
    if (this.status !== 'online') return Promise.resolve({ ok: this.status === 'offline' || this.status === 'connecting' });
    if (this.claims.get(res) === this.id) return Promise.resolve({ ok: true });
    const req = ++this.req;
    this.tick(performance.now() + 1000);                              // make sure the server knows we're standing next to it
    this.send({ t: 'claim', res, req });
    return new Promise(resolve => { this.pending.set(req, resolve); setTimeout(() => { if (this.pending.delete(req)) resolve({ ok: false, reason: 'no answer' }); }, 4000); });
  }
  release(res: string) { if (this.claims.get(res) === this.id) { this.claims.delete(res); this.send({ t: 'release', res }); } }
  holder(res: string) { return this.claims.get(res); }
  sendProfile() { this.send({ t: 'profile', profile: this.profile() }); }
  sendChat(text: string) { this.send({ t: 'chat', text }); }
  requestAdmin() { this.send({ t: 'admin' }); }
  /** leaving the office for good (elevator): frees the desk right away */
  leave() { this.send({ t: 'leave' }); }
  /** after logging in as owner mid-game: reconnect so the server sees the proof (same session token = same player) */
  async reconnectAsOwner() { this.ws?.close(); }
}
