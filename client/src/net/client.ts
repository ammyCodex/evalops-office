// WebSocket connection to this room's server (a Cloudflare Durable Object). The game still runs offline if it can't connect.
import { cleanText, parseMotion, type Motion, type PlayerView, type Profile, type RoomSummary, type ServerMsg } from '../../../shared/protocol';
import { signNonce } from './owner';

export interface Remote extends PlayerView { tx: number; ty: number; seen: number; bubble?: { text: string; t: number } }
export type NetStatus = 'connecting' | 'online' | 'offline' | 'full';

export class Net {
  status: NetStatus = 'connecting';
  id = ''; desk = -1; owner = false;
  readonly remotes = new Map<string, Remote>();
  readonly chatLog: { name: string; text: string; at: number }[] = [];
  onChat: (id: string, name: string, text: string) => void = () => {};
  onFull: () => void = () => {};
  onSelf: () => void = () => {};
  onAdmin: (rooms: RoomSummary[]) => void = () => {};
  private ws: WebSocket | null = null;
  private lastSent = ''; private lastSentAt = 0; private retry = 0;

  constructor(readonly room: string, private profile: () => Profile, private motion: () => Motion) {}

  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let ws: WebSocket;
    try { ws = new WebSocket(`${proto}://${location.host}/ws/${encodeURIComponent(this.room)}`); } catch { this.status = 'offline'; return; }
    this.ws = ws; this.status = 'connecting';
    ws.onmessage = e => { try { void this.handle(JSON.parse(String(e.data)) as ServerMsg); } catch { /* ignore malformed */ } };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null; this.remotes.clear();
      if (this.status === 'full') return;
      this.status = 'offline';
      setTimeout(() => this.connect(), Math.min(15000, 1000 * 2 ** this.retry++));    // reconnect with backoff
    };
  }

  private async handle(m: ServerMsg) {
    switch (m.t) {
      case 'welcome': {
        this.id = m.id; this.retry = 0; this.remotes.clear();
        for (const p of m.players) this.upsert(p);
        const sig = await signNonce(m.nonce);                        // prove ownership before saying hello, so the server seats us right
        if (sig) this.send({ t: 'owner', sig });
        this.send({ t: 'hello', profile: this.profile(), motion: this.motion() });
        return;
      }
      case 'full': this.status = 'full'; this.onFull(); return;
      case 'owner': this.owner = m.ok; return;
      case 'join': this.upsert(m.player); return;
      case 'leave': this.remotes.delete(m.id); return;
      case 'move': {
        const r = this.remotes.get(m.id), mo = parseMotion(m.motion);
        if (r && mo) { Object.assign(r, { dir: mo.dir, pose: mo.pose, mug: mo.mug, food: mo.food, tx: mo.x, ty: mo.y, seen: performance.now() });
          if (Math.hypot(r.x - mo.x, r.y - mo.y) > 400) { r.x = mo.x; r.y = mo.y; } }                   // teleported (elevator, sitting): snap
        return;
      }
      case 'profile':
        if (m.id === this.id) { this.desk = m.desk; this.owner = m.owner; this.status = 'online'; this.onSelf(); return; }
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
    this.remotes.set(p.id, { ...p, tx: p.x, ty: p.y, seen: performance.now() });
  }
  private send(msg: object) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg)); }

  /** call every frame; sends at most 10 updates a second, and only when something changed */
  tick(now: number) {
    if (this.status !== 'online') return;
    const m = this.motion(), k = `${m.x},${m.y},${m.dir},${m.pose},${m.mug},${m.food}`;
    if (k !== this.lastSent && now - this.lastSentAt > 100) { this.lastSent = k; this.lastSentAt = now; this.send({ t: 'move', motion: m }); }
  }
  sendProfile() { this.send({ t: 'profile', profile: this.profile() }); }
  sendChat(text: string) { this.send({ t: 'chat', text }); }
  requestAdmin() { this.send({ t: 'admin' }); }
  /** re-prove ownership on the open connection (after logging in mid-game) */
  async reconnectAsOwner() { this.ws?.close(); }
}
