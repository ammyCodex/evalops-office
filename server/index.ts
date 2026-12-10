import { DurableObject } from 'cloudflare:workers';
import {
  OWNER_DESK, ROOM_CAP, cleanRoom, cleanText, ownerChallenge, parseClientMsg, parseMotion, parseProfile,
  type Motion, type PlayerView, type Profile, type RoomSummary, type ServerMsg,
} from '../shared/protocol';

interface Env { ROOMS: DurableObjectNamespace<OfficeRoom>; REGISTRY: DurableObjectNamespace<Registry>; OWNER_PUBLIC_KEY: string }

// what the room remembers about each socket (survives hibernation)
interface Seat { id: string; nonce: string; room: string; owner: boolean; ready: boolean; desk: number; profile: Profile | null; motion: Motion | null; lastChat: number }

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/ws/')) {
      const room = cleanRoom(decodeURIComponent(url.pathname.slice(4)));
      const target = new URL(req.url); target.searchParams.set('room', room);
      return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(new Request(target, req));
    }
    if (url.pathname === '/api/health') return Response.json({ ok: true });
    return new Response('not found', { status: 404 });
  },
};

let ownerKey: Promise<CryptoKey> | null = null;
async function verifyOwner(env: Env, nonce: string, sig: string): Promise<boolean> {
  try {
    ownerKey ??= crypto.subtle.importKey('jwk', JSON.parse(env.OWNER_PUBLIC_KEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const bytes = Uint8Array.from(atob(sig), c => c.charCodeAt(0));
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await ownerKey, bytes, new TextEncoder().encode(ownerChallenge(nonce)));
  } catch { return false; }
}

export class OfficeRoom extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426 });
    const room = cleanRoom(new URL(req.url).searchParams.get('room') ?? 'lobby');
    const { 0: client, 1: server } = new WebSocketPair();
    const others = this.ctx.getWebSockets();
    this.ctx.acceptWebSocket(server);
    if (others.length >= ROOM_CAP) {                                           // the cap is enforced here, not in the browser
      this.send(server, { t: 'full', room, cap: ROOM_CAP }); server.close(4001, 'room full');
      return new Response(null, { status: 101, webSocket: client });
    }
    const seat: Seat = { id: crypto.randomUUID().slice(0, 8), nonce: crypto.randomUUID(), room, owner: false, ready: false, desk: -1, profile: null, motion: null, lastChat: 0 };
    server.serializeAttachment(seat);
    this.send(server, { t: 'welcome', id: seat.id, nonce: seat.nonce, room, cap: ROOM_CAP, players: this.players() });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const seat = ws.deserializeAttachment() as Seat;
    const m = parseClientMsg(typeof data === 'string' ? data : '');
    if (!m) return;
    switch (m.t) {
      case 'hello': {
        const profile = parseProfile(m.profile, seat.owner), motion = parseMotion(m.motion);
        if (!profile || !motion || seat.ready) return;
        Object.assign(seat, { profile, motion, ready: true, desk: seat.owner ? OWNER_DESK : this.freeDesk() });
        ws.serializeAttachment(seat);
        this.send(ws, { t: 'profile', id: seat.id, profile, owner: seat.owner, desk: seat.desk });
        this.broadcast({ t: 'join', player: view(seat) }, ws);
        await this.report();
        return;
      }
      case 'move': {
        const motion = parseMotion(m.motion);
        if (!motion || !seat.ready) return;
        seat.motion = motion; ws.serializeAttachment(seat);
        this.broadcast({ t: 'move', id: seat.id, motion }, ws);
        return;
      }
      case 'profile': {
        const profile = parseProfile(m.profile, seat.owner);
        if (!profile || !seat.ready) return;
        seat.profile = profile; ws.serializeAttachment(seat);
        this.broadcast({ t: 'profile', id: seat.id, profile, owner: seat.owner, desk: seat.desk });
        await this.report();
        return;
      }
      case 'chat': {
        const text = cleanText(m.text, 80), now = Date.now();
        if (!text || !seat.ready || now - seat.lastChat < 700) return;          // rate limit
        seat.lastChat = now; ws.serializeAttachment(seat);
        this.broadcast({ t: 'chat', id: seat.id, name: seat.profile?.name ?? '?', text, at: now });
        return;
      }
      case 'owner': {
        const ok = typeof m.sig === 'string' && m.sig.length < 200 && await verifyOwner(this.env, seat.nonce, m.sig);
        if (ok) { seat.owner = true; seat.desk = OWNER_DESK; ws.serializeAttachment(seat); }
        this.send(ws, { t: 'owner', ok });
        if (ok && seat.ready && seat.profile) this.broadcast({ t: 'profile', id: seat.id, profile: seat.profile, owner: true, desk: seat.desk });
        return;
      }
      case 'admin': {
        if (!seat.owner) return this.send(ws, { t: 'error', message: 'admin is for the owner only' });
        const reg = this.env.REGISTRY.get(this.env.REGISTRY.idFromName('all'));
        this.send(ws, { t: 'admin', rooms: await reg.list() });
        return;
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> { await this.drop(ws); }
  async webSocketError(ws: WebSocket): Promise<void> { await this.drop(ws); }

  private async drop(ws: WebSocket) {
    const seat = ws.deserializeAttachment() as Seat | null;
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
    if (seat?.ready) { this.broadcast({ t: 'leave', id: seat.id }, ws); await this.report(ws); }
  }
  private seats(except?: WebSocket) {
    return this.ctx.getWebSockets().filter(s => s !== except).map(s => s.deserializeAttachment() as Seat).filter(s => s?.ready);
  }
  private players(): PlayerView[] { return this.seats().map(view); }
  private freeDesk() {
    const used = new Set(this.seats().map(s => s.desk));
    for (let i = 0; i < ROOM_CAP; i++) if (!used.has(i)) return i;
    return -1;
  }
  private send(ws: WebSocket, msg: ServerMsg) { try { ws.send(JSON.stringify(msg)); } catch { /* socket gone */ } }
  private broadcast(msg: ServerMsg, except?: WebSocket) {
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) try { ws.send(s); } catch { /* socket gone */ }
  }
  private async report(leaving?: WebSocket) {                                    // keep the registry's view of this room fresh
    const seats = this.seats(leaving);
    const room = seats[0]?.room ?? (leaving?.deserializeAttachment() as Seat | null)?.room;
    if (!room) return;
    const summary: RoomSummary = { room, count: seats.length, updated: Date.now(),
      players: seats.map(s => ({ name: s.profile?.name ?? '?', char: s.profile?.char ?? '?', pose: s.motion?.pose ?? 'stand', owner: s.owner })) };
    await this.env.REGISTRY.get(this.env.REGISTRY.idFromName('all')).update(summary);
  }
}

const view = (s: Seat): PlayerView => ({ id: s.id, desk: s.desk, owner: s.owner, ...(s.profile as Profile), ...(s.motion as Motion) });

/** one instance ('all'): which rooms are alive and who is in them, for the owner's admin panel */
export class Registry extends DurableObject<Env> {
  async update(summary: RoomSummary): Promise<void> {
    if (summary.count === 0) await this.ctx.storage.delete('room:' + summary.room);
    else await this.ctx.storage.put('room:' + summary.room, summary);
  }
  async list(): Promise<RoomSummary[]> {
    const all = await this.ctx.storage.list<RoomSummary>({ prefix: 'room:' }), stale = Date.now() - 6 * 3600e3;
    return [...all.values()].filter(r => r.updated > stale).sort((a, b) => b.count - a.count);
  }
}
