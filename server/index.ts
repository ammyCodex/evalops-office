import { DurableObject } from 'cloudflare:workers';
import { ROOM_CAP, cleanRoom, ownerChallenge, parseClientMsg, type RoomSummary, type ServerMsg } from '../shared/protocol';
import { OWNER_PUBLIC_JWK } from '../shared/owner-key';
import { GRACE_MS, RoomState, type Effect } from './room';

interface Env { ROOMS: DurableObjectNamespace<OfficeRoom>; REGISTRY: DurableObjectNamespace<Registry>; GRACE_MS?: string; HEARTBEAT_MS?: string }
/** per socket, survives hibernation */
interface Tag { conn: string; nonce: string; room: string; owner: boolean; since: number }

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const room = (prefix: string) => cleanRoom(decodeURIComponent(url.pathname.slice(prefix.length).split('/')[0]));
    const stub = (name: string) => env.ROOMS.get(env.ROOMS.idFromName(name));
    if (url.pathname.startsWith('/ws/')) {
      const name = room('/ws/'), target = new URL(req.url); target.searchParams.set('room', name);
      return stub(name).fetch(new Request(target, req));
    }
    if (url.pathname.startsWith('/api/rooms/')) return Response.json(await stub(room('/api/rooms/')).stats());   // counts only, for monitoring/tests
    if (url.pathname === '/api/health') return Response.json({ ok: true });
    return new Response('not found', { status: 404 });
  },
};

let ownerKey: Promise<CryptoKey> | null = null;
async function verifyOwner(nonce: string, sig: string): Promise<boolean> {
  try {
    ownerKey ??= crypto.subtle.importKey('jwk', OWNER_PUBLIC_JWK, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const bytes = Uint8Array.from(atob(sig), c => c.charCodeAt(0));
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await ownerKey, bytes, new TextEncoder().encode(ownerChallenge(nonce)));
  } catch { return false; }
}

/** one office room. All rules live in RoomState; this class delivers its effects, stores it, and runs the grace-period timer. */
export class OfficeRoom extends DurableObject<Env> {
  private state!: RoomState;
  private roomName = '';
  private lastSave = 0;
  private readonly grace: number;
  private readonly heartbeat: number;                                        // a socket silent this long is treated as gone (sleeping laptop)

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.grace = Number(env.GRACE_MS) > 0 ? Number(env.GRACE_MS) : GRACE_MS;
    this.heartbeat = Number(env.HEARTBEAT_MS) > 0 ? Number(env.HEARTBEAT_MS) : 45_000;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));   // answered at the edge, without waking the room
    ctx.blockConcurrencyWhile(async () => {                                   // woke up (or restarted): rebuild from storage + live sockets
      const saved = await ctx.storage.get<ReturnType<RoomState['toJSON']>>('state');
      const tags = ctx.getWebSockets().map(ws => ws.deserializeAttachment() as Tag | null).filter((t): t is Tag => !!t);
      this.roomName = tags[0]?.room ?? (await ctx.storage.get<string>('room')) ?? '';
      this.state = saved ? RoomState.fromJSON(saved, new Set(tags.map(t => t.conn)), Date.now(), ROOM_CAP, this.grace) : new RoomState(ROOM_CAP, this.grace);
    });
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426 });
    const room = cleanRoom(new URL(req.url).searchParams.get('room') ?? 'lobby');
    if (room !== this.roomName) { this.roomName = room; await this.ctx.storage.put('room', room); }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const tag: Tag = { conn: crypto.randomUUID(), nonce: crypto.randomUUID(), room, owner: false, since: Date.now() };
    server.serializeAttachment(tag);
    await this.schedule();
    server.send(JSON.stringify({ t: 'welcome', nonce: tag.nonce, room, cap: ROOM_CAP, graceMs: this.grace, heartbeatMs: this.heartbeat } satisfies ServerMsg));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const tag = ws.deserializeAttachment() as Tag, now = Date.now();
    if (now - tag.since > 5000) { tag.since = now; ws.serializeAttachment(tag); }   // any message counts as a sign of life
    const m = typeof data === 'string' ? parseClientMsg(data) : null;          // binary or oversized/malformed: ignored
    if (!m) return;
    const st = this.state;
    switch (m.t) {
      case 'hello': return this.apply(st.join(tag.conn, m.token, tag.owner, m.profile, now), true);
      case 'move': { await this.apply(st.move(tag.conn, m.motion, m.seq, now)); if (now - this.lastSave > 5000) await this.save(); return; }
      case 'claim': return this.apply(st.claim(tag.conn, m.res, m.req, now), true);
      case 'release': return this.apply(st.release(tag.conn, m.res), true);
      case 'leave': return this.apply(st.leave(tag.conn, now), true);
      case 'profile': return this.apply(st.profile(tag.conn, m.profile), true);
      case 'chat': return this.apply(st.chat(tag.conn, m.text, now));
      case 'owner': {
        const ok = typeof m.sig === 'string' && m.sig.length < 200 && await verifyOwner(tag.nonce, m.sig);
        if (ok) { tag.owner = true; ws.serializeAttachment(tag); }
        return this.apply([{ to: tag.conn, msg: { t: 'owner', ok } }, ...(ok ? st.promoteOwner(tag.conn) : [])], ok);
      }
      case 'admin': {
        if (!tag.owner) return this.apply([{ to: tag.conn, msg: { t: 'error', message: 'admin is for the owner only' } }]);
        const rooms = await this.env.REGISTRY.get(this.env.REGISTRY.idFromName('all')).list();
        return this.apply([{ to: tag.conn, msg: { t: 'admin', rooms } }]);
      }
    }
  }
  async webSocketClose(ws: WebSocket): Promise<void> { await this.dropped(ws); }
  async webSocketError(ws: WebSocket): Promise<void> { await this.dropped(ws); }
  private async dropped(ws: WebSocket) {
    const tag = ws.deserializeAttachment() as Tag | null;
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
    if (tag) await this.apply(this.state.disconnect(tag.conn, Date.now()), true);
  }
  /** grace periods ending + heartbeat sweep: sockets that went silent (no ping, no message) are closed and start their grace period */
  async alarm(): Promise<void> {
    const now = Date.now(), fx: Effect[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const tag = ws.deserializeAttachment() as Tag | null; if (!tag) continue;
      const seen = Math.max(tag.since, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0);
      if (now - seen > this.heartbeat) { try { ws.close(4003, 'heartbeat timeout'); } catch { /* gone */ } fx.push(...this.state.disconnect(tag.conn, now)); }
    }
    await this.apply([...fx, ...this.state.expire(now)], true);
  }
  private async schedule() {
    const deadline = this.state.nextDeadline(), sweep = this.ctx.getWebSockets().length ? Date.now() + Math.min(30_000, this.heartbeat / 2) : null;
    const next = [deadline, sweep].filter((v): v is number => v !== null);
    if (next.length) await this.ctx.storage.setAlarm(Math.min(...next)); else await this.ctx.storage.deleteAlarm();
  }
  async stats() { return { room: this.roomName, cap: ROOM_CAP, graceMs: this.grace, ...this.state.stats(), sockets: this.ctx.getWebSockets().length }; }

  /** deliver effects; after anything that changes who holds what, persist + reschedule the grace timer + update the admin registry */
  private async apply(fx: Effect[], structural = false) {
    if (fx.length) {
      const sockets = new Map(this.ctx.getWebSockets().map(ws => [(ws.deserializeAttachment() as Tag | null)?.conn, ws] as const));
      const admitted = new Set(this.state.connected().map(s => s.conn));
      const send = (conn: string, msg: ServerMsg) => { try { sockets.get(conn)?.send(JSON.stringify(msg)); } catch { /* socket gone */ } };
      for (const e of fx) {
        if ('close' in e) { try { sockets.get(e.close)?.close(e.code, e.reason); } catch { /* gone */ } }
        else if ('to' in e) send(e.to, e.msg);
        else for (const c of admitted) if (c && c !== e.except) send(c, e.msg);
      }
    }
    if (!structural) return;
    await this.save();
    await this.schedule();
    await this.report();
  }
  private async save() { this.lastSave = Date.now(); await this.ctx.storage.put('state', this.state.toJSON()); }
  private async report() {
    if (!this.roomName) return;
    const ss = [...this.state.sessions.values()];
    const summary: RoomSummary = { room: this.roomName, count: ss.length, updated: Date.now(),
      players: ss.map(s => ({ name: s.profile.name, char: s.profile.char, pose: s.conn ? s.motion.pose : 'stand', owner: s.owner })) };
    await this.env.REGISTRY.get(this.env.REGISTRY.idFromName('all')).update(summary);
  }
}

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
