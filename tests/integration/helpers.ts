// Test client for the real room server. BASE = http://127.0.0.1:8787 (wrangler dev) or a deployed URL.
import { EXCLUSIVE, findPath } from '../../shared/map';
import type { Motion, ServerMsg } from '../../shared/protocol';

export const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;   // Node, without @types/node
export const BASE = env.BASE ?? 'http://127.0.0.1:8787';
export const WS = BASE.replace(/^http/, 'ws');
export const uniq = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const token = () => crypto.randomUUID().replace(/-/g, '');
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface Client {
  ws: WebSocket; inbox: ServerMsg[]; token: string; closed: { code: number } | null; seq: number;
  you: Extract<ServerMsg, { t: 'admitted' }>['you'] | null;
  send(m: object): void; raw(s: string | ArrayBuffer): void;
  waitFor<T extends ServerMsg['t']>(t: T, pred?: (m: Extract<ServerMsg, { t: T }>) => boolean, ms?: number): Promise<Extract<ServerMsg, { t: T }>>;
  close(): Promise<void>;
}
/** connect + say hello; resolves once the server answered welcome (hello is sent automatically) */
export function connect(room: string, opts: { token?: string; name?: string; char?: string; hello?: boolean; silent?: boolean } = {}): Promise<Client> {
  const ws = new WebSocket(`${WS}/ws/${room}`);
  const c: Client = {
    ws, inbox: [], token: opts.token ?? token(), closed: null, seq: 0, you: null,
    send: m => ws.send(JSON.stringify(m)), raw: s => ws.send(s),
    waitFor: (t, pred = () => true, ms = 8000) => new Promise((resolve, reject) => {
      const hit = () => c.inbox.find(m => m.t === t && pred(m as never)) as never;
      const found = hit(); if (found) return resolve(found);
      const iv = setInterval(() => { const f = hit(); if (f) { clearInterval(iv); clearTimeout(to); resolve(f); } }, 10);
      const to = setTimeout(() => { clearInterval(iv); reject(new Error(`timeout waiting for ${t} (got ${c.inbox.map(m => m.t).join(',')})`)); }, ms);
    }),
    close: () => new Promise(r => { if (ws.readyState === WebSocket.CLOSED) return r(); ws.addEventListener('close', () => r(), { once: true }); ws.close(); }),
  };
  let ping: ReturnType<typeof setInterval> | undefined;                     // like the game: ping at a third of the server's heartbeat (unless silent)
  ws.onmessage = e => { if (e.data === 'pong') return; const m = JSON.parse(String(e.data)) as ServerMsg; c.inbox.push(m); if (m.t === 'admitted') c.you = m.you;
    if (m.t === 'welcome' && !opts.silent) ping = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send('ping'); }, m.heartbeatMs / 3);
    if (m.t === 'welcome' && opts.hello !== false) c.send({ t: 'hello', token: c.token, profile: { name: opts.name ?? 'Tester', char: opts.char ?? 'sam', outfit: 'hoodie' } }); };
  ws.onclose = e => { c.closed = { code: e.code }; clearInterval(ping); };
  return new Promise((resolve, reject) => { ws.onopen = () => resolve(c); ws.onerror = () => reject(new Error('ws error')); });
}
export const joined = async (c: Client) => { await Promise.race([c.waitFor('admitted'), c.waitFor('queued')]); return c; };
export async function stats(room: string) { return (await fetch(`${BASE}/api/rooms/${room}`)).json() as Promise<{ admitted: number; away: number; queued: number; claims: number; desks: number[]; sockets: number; graceMs: number }>; }

/** walk legally (A* path, small steps) from where the server thinks we are to a resource */
export async function walkTo(c: Client, res: string) {
  const at = EXCLUSIVE.get(res)!, me = c.you!;
  const path = findPath(me.x, me.y, at.x, at.y)!;
  let { x, y } = me;
  for (const p of path) {
    while (Math.hypot(p.x - x, p.y - y) > 1) {
      const d = Math.hypot(p.x - x, p.y - y), s = Math.min(36, d);
      x += (p.x - x) / d * s; y += (p.y - y) / d * s;
      c.send({ t: 'move', seq: ++c.seq, motion: { x: Math.round(x), y: Math.round(y), dir: 'down', pose: 'walk', mug: false, food: false } satisfies Motion });
      await sleep(30);
    }
  }
  await sleep(100);
  const corrected = c.inbox.find(m => m.t === 'correct');
  if (corrected) throw new Error('server rejected a legal walk: ' + JSON.stringify(corrected));
}
export async function claim(c: Client, res: string, req = Math.floor(Math.random() * 1e9)) {
  c.send({ t: 'claim', res, req });
  return c.waitFor('claimed', m => m.req === req);
}
