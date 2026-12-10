// Unit tests for the authoritative room state machine (server/room.ts). Time is passed in explicitly, so every timeout is exact.
import { describe, expect, it } from 'vitest';
import { RoomState, type Effect } from '../server/room';
import { EXCLUSIVE, PLAYER_DESKS, NAMED_DESKS } from '../shared/map';
import { OWNER_DESK, ROOM_CAP, type Motion, type ServerMsg } from '../shared/protocol';

const tok = (i: number | string) => `token-${String(i).padStart(12, '0')}`;
const prof = (name = 'P') => ({ name, char: 'sam', outfit: 'hoodie' });
let ids = 0;
const room = (grace = 60_000) => { ids = 0; return new RoomState(ROOM_CAP, grace, () => 'id' + ++ids); };
const to = (fx: Effect[], conn: string) => fx.filter((e): e is { to: string; msg: ServerMsg } => 'to' in e && e.to === conn).map(e => e.msg);
const bcast = (fx: Effect[]) => fx.filter((e): e is { all: true; except?: string; msg: ServerMsg } => 'all' in e).map(e => e.msg);
const admittedDesk = (fx: Effect[], conn: string) => { const m = to(fx, conn).find(m => m.t === 'admitted'); return m && m.t === 'admitted' ? m.you.desk : undefined; };
/** walk a player next to a resource (moves are validated, so step there in small hops) */
function goTo(r: RoomState, conn: string, x: number, y: number, t0: number) {
  const s = r.byConn(conn)!; s.motion = { ...s.motion, x, y }; s.lastMoveAt = t0;     // test shortcut: position set directly
}
const near = (res: string) => EXCLUSIVE.get(res)!;

describe('FCFS desk allocation', () => {
  it('FC01 first player gets desk 1', () => { const r = room(); expect(admittedDesk(r.join('c1', tok(1), false, prof(), 0), 'c1')).toBe(0); });
  it('FC02 players joining one after another get unique desks', () => {
    const r = room(); const d = [0, 1, 2, 3, 4].map(i => admittedDesk(r.join('c' + i, tok(i), false, prof(), i), 'c' + i));
    expect(d).toEqual([0, 1, 2, 3, 4]);
  });
  it('FC03/FC06 simultaneous joins (same timestamp): server arrival order decides, no duplicates', () => {
    const r = room(); const d = [4, 2, 0, 3, 1].map(i => admittedDesk(r.join('c' + i, tok(i), false, prof(), 1000), 'c' + i));
    expect(new Set(d).size).toBe(5); expect(d).toEqual([0, 1, 2, 3, 4]);           // first to arrive gets desk 1, whatever its id
  });
  it('FC04 sixth player is queued, not admitted', () => {
    const r = room(); for (let i = 0; i < 5; i++) r.join('c' + i, tok(i), false, prof(), 0);
    const fx = r.join('c5', tok(5), false, prof(), 0);
    expect(to(fx, 'c5')).toEqual([{ t: 'queued', position: 1, cap: 5 }]); expect(r.sessions.size).toBe(5);
  });
  it('FC05 two players want the last desk: only the earlier server request gets it', () => {
    const r = room(); for (let i = 0; i < 4; i++) r.join('c' + i, tok(i), false, prof(), 0);
    expect(admittedDesk(r.join('a', tok('a'), false, prof(), 5), 'a')).toBe(4);
    expect(to(r.join('b', tok('b'), false, prof(), 5), 'b')[0].t).toBe('queued');
  });
  it('FC07 duplicate hello from the same player reserves one seat only', () => {
    const r = room(); r.join('c1', tok(1), false, prof(), 0); const fx = r.join('c1', tok(1), false, prof(), 1);
    expect(r.sessions.size).toBe(1); expect(admittedDesk(fx, 'c1')).toBe(0);
  });
  it('FC08 a queued player who disconnects leaves the queue', () => {
    const r = room(); for (let i = 0; i < 5; i++) r.join('c' + i, tok(i), false, prof(), 0);
    r.join('q1', tok('q1'), false, prof(), 0); r.join('q2', tok('q2'), false, prof(), 0);
    const fx = r.disconnect('q1', 1);
    expect(r.queue.map(w => w.conn)).toEqual(['q2']); expect(to(fx, 'q2')).toEqual([{ t: 'queued', position: 1, cap: 5 }]);
  });
  it('FC09 a freed desk goes to the first player in line', () => {
    const r = room(); for (let i = 0; i < 5; i++) r.join('c' + i, tok(i), false, prof(), 0);
    r.join('q1', tok('q1'), false, prof(), 1); r.join('q2', tok('q2'), false, prof(), 2);
    const fx = r.leave('c2', 3);
    expect(admittedDesk(fx, 'q1')).toBe(2); expect(r.queue.map(w => w.conn)).toEqual(['q2']);
  });
  it('FC10 two desks freed at once are both reassigned without conflict', () => {
    const r = room(); for (let i = 0; i < 5; i++) r.join('c' + i, tok(i), false, prof(), 0);
    r.join('q1', tok('q1'), false, prof(), 1); r.join('q2', tok('q2'), false, prof(), 1);
    r.disconnect('c1', 10); r.disconnect('c3', 10);
    const fx = r.expire(10 + 60_000);
    expect([admittedDesk(fx, 'q1'), admittedDesk(fx, 'q2')].sort()).toEqual([1, 3]);
  });
  it('FC11 no client timestamp is accepted: ordering is server arrival only', () => {
    const r = room(); r.join('slow', tok('slow'), false, { ...prof(), sentAt: 0 } as never, 100); r.join('fast', tok('fast'), false, prof(), 100);
    expect(r.byConn('slow')!.desk).toBe(0);
  });
  it('FC12 if the answer to hello is lost, retrying returns the same desk', () => {
    const r = room(); r.join('c1', tok(1), false, prof(), 0); r.join('c2', tok(2), false, prof(), 0);
    r.disconnect('c2', 5);
    expect(admittedDesk(r.join('c2b', tok(2), false, prof(), 6), 'c2b')).toBe(1);
  });
});

describe('desk ownership and seats', () => {
  const setup = () => { const r = room(); r.join('a', tok('a'), false, prof('A'), 0); r.join('b', tok('b'), false, prof('B'), 0); return r; };
  it('D01 player sits at own desk', () => { const r = setup(); const p = near('P1'); goTo(r, 'a', p.x, p.y, 0); expect(to(r.claim('a', 'P1', 1, 10), 'a')[0]).toMatchObject({ ok: true }); });
  it('D02/D05 player cannot use another player\'s desk', () => { const r = setup(); const p = near('P1'); goTo(r, 'b', p.x, p.y, 0); expect(to(r.claim('b', 'P1', 1, 10), 'b')[0]).toMatchObject({ ok: false, reason: 'not yours' }); });
  it('D03/D04 desk stays reserved during lunch and naps', () => {
    const r = setup(); const pod = near('pod-1'); goTo(r, 'a', pod.x, pod.y, 0); r.claim('a', 'pod-1', 1, 10);
    expect(r.byConn('a')!.desk).toBe(0); const d = near('dine-44-n0'); goTo(r, 'a', d.x, d.y, 0); r.claim('a', 'dine-44-n0', 2, 2000);
    expect(r.byConn('a')!.desk).toBe(0); expect(r.claims.get('pod-1')).toBeUndefined();
  });
  it('D06 two players claim the same seat at once: exactly one wins', () => {
    const r = setup(); const s = near('sofa-0'); goTo(r, 'a', s.x, s.y, 0); goTo(r, 'b', s.x, s.y, 0);
    const a = to(r.claim('a', 'sofa-0', 1, 10), 'a')[0], b = to(r.claim('b', 'sofa-0', 1, 10), 'b')[0];
    expect([a, b].filter(m => m.t === 'claimed' && m.ok)).toHaveLength(1); expect(b).toMatchObject({ ok: false, reason: 'taken' });
  });
  it('D07 moving from desk to a laptop keeps desk ownership', () => {
    const r = setup(); let p = near('P1'); goTo(r, 'a', p.x, p.y, 0); r.claim('a', 'P1', 1, 10);
    p = near('bench-1'); goTo(r, 'a', p.x, p.y, 0); r.claim('a', 'bench-1', 2, 2000);
    expect(r.byConn('a')!.desk).toBe(0); expect(r.byConn('a')!.seat).toBe('bench-1'); expect(r.claims.has('P1')).toBe(false);
  });
  it('D09 spamming E on the same seat makes no duplicate session', () => {
    const r = setup(); const p = near('P1'); goTo(r, 'a', p.x, p.y, 0);
    for (let i = 0; i < 5; i++) r.claim('a', 'P1', i, 10 + i);
    expect([...r.claims.values()].filter(t => t === tok('a'))).toHaveLength(1);
  });
  it('D10 NPC desks are refused', () => { const r = setup(); const p = near('desk-shah'); goTo(r, 'a', p.x, p.y, 0); expect(to(r.claim('a', 'desk-shah', 1, 10), 'a')[0]).toMatchObject({ ok: false, reason: 'npc' }); });
  it('D11 forged resource ids and someone else\'s release are rejected', () => {
    const r = setup(); expect(to(r.claim('a', '../../desk', 1, 10), 'a')[0]).toMatchObject({ ok: false, reason: 'unknown' });
    const p = near('P1'); goTo(r, 'a', p.x, p.y, 0); r.claim('a', 'P1', 2, 10);
    expect(r.release('b', 'P1')).toEqual([]); expect(r.claims.get('P1')).toBe(tok('a'));
  });
  it('D12 leaving for good frees the desk exactly once', () => {
    const r = setup(); const fx = r.leave('a', 10), again = r.leave('a', 11);
    expect(bcast(fx).filter(m => m.t === 'leave')).toHaveLength(1); expect(again).toEqual([]); expect(r.sessions.size).toBe(1);
  });
  it('the owner desk is only for the verified owner', () => {
    const r = setup(); const p = near(NAMED_DESKS.amisha); goTo(r, 'a', p.x, p.y, 0);
    expect(to(r.claim('a', NAMED_DESKS.amisha, 1, 10), 'a')[0]).toMatchObject({ ok: false });
    r.join('o', tok('owner'), true, { name: 'Ammy', char: 'amisha', outfit: 'suit' }, 0); goTo(r, 'o', p.x, p.y, 0);
    expect(r.byConn('o')!.desk).toBe(OWNER_DESK); expect(to(r.claim('o', NAMED_DESKS.amisha, 1, 10), 'o')[0]).toMatchObject({ ok: true });
  });
  it('a seat can\'t be claimed from across the map', () => { const r = setup(); expect(to(r.claim('a', 'pod-1', 1, 10), 'a')[0]).toMatchObject({ ok: false, reason: 'too far' }); });
});

describe('disconnect, grace period, reconnect', () => {
  const G = 60_000;
  it('N01/N02 back within the grace period (5 s blip or refresh): same desk and position', () => {
    const r = room(); r.join('c1', tok(1), false, prof(), 0); r.join('c2', tok(2), false, prof(), 0);
    r.byConn('c2')!.motion.x = 1234;
    const away = r.disconnect('c2', 1000);
    expect(bcast(away)).toContainEqual({ t: 'away', id: 'id2', until: 1000 + G });
    const fx = r.join('c2-new', tok(2), false, prof(), 6000);
    expect(to(fx, 'c2-new')[0]).toMatchObject({ t: 'admitted', resumed: true, you: { desk: 1, x: 1234, away: false } });
  });
  it('N03/N04 laptop sleeps or browser crashes: desk released when the grace period ends', () => {
    const r = room(); r.join('c1', tok(1), false, prof(), 0); r.disconnect('c1', 0);
    expect(r.expire(G - 1)).toEqual([]); expect(bcast(r.expire(G))).toContainEqual({ t: 'leave', id: 'id1' }); expect(r.sessions.size).toBe(0);
  });
  it('N05 reconnecting after the grace period needs a fresh admission', () => {
    const r = room(); r.join('c1', tok(1), false, prof(), 0); r.disconnect('c1', 0);
    const fx = r.join('c1b', tok(1), false, prof(), G + 5);
    expect(to(fx, 'c1b').find(m => m.t === 'admitted')).toMatchObject({ resumed: false });
  });
  it('N06 exactly at the expiry boundary the decision is fixed: now ≥ deadline means expired', () => {
    const a = room(); a.join('c', tok(1), false, prof(), 0); a.disconnect('c', 0);
    const b = room(); b.join('c', tok(1), false, prof(), 0); b.disconnect('c', 0);
    expect(to(a.join('x', tok(1), false, prof(), G - 1), 'x')[0]).toMatchObject({ resumed: true });
    expect(to(b.join('x', tok(1), false, prof(), G), 'x').find(m => m.t === 'admitted')).toMatchObject({ resumed: false });
  });
  it('N07/N08/N11 a second tab or device with the same session replaces the old one: no extra desk, no duplicate avatar', () => {
    const r = room(); r.join('tab1', tok(1), false, prof(), 0);
    const fx = r.join('tab2', tok(1), false, prof(), 5);
    expect(fx).toContainEqual({ close: 'tab1', code: 4002, reason: 'replaced' }); expect(r.sessions.size).toBe(1); expect(r.byConn('tab2')!.desk).toBe(0);
    for (let i = 0; i < 20; i++) { r.disconnect('tab' + (i + 2), 10 + i); r.join('tab' + (i + 3), tok(1), false, prof(), 10 + i); }   // flapping network
    expect(r.sessions.size).toBe(1);
  });
  it('N09/S12 a late disconnect from the old connection does not touch the new session', () => {
    const r = room(); r.join('old', tok(1), false, prof(), 0); r.join('new', tok(1), false, prof(), 1);
    expect(r.disconnect('old', 2)).toEqual([]); expect(r.byConn('new')!.awayUntil).toBeNull();
    const p = near('P1'); goTo(r, 'new', p.x, p.y, 0); r.claim('new', 'P1', 1, 10);
    expect(r.release('old', 'P1')).toEqual([]); expect(r.claims.get('P1')).toBe(tok(1));
  });
  it('N10 disconnect right after admission leaves no orphan: the reservation expires normally', () => {
    const r = room(); r.join('c', tok(1), false, prof(), 0); r.disconnect('c', 0); r.expire(G);
    expect(r.stats()).toMatchObject({ admitted: 0, away: 0, claims: 0 });
  });
  it('N12 disconnecting while seated frees the seat but keeps the desk', () => {
    const r = room(); r.join('c', tok(1), false, prof(), 0); const p = near('sofa-1'); goTo(r, 'c', p.x, p.y, 0); r.claim('c', 'sofa-1', 1, 10);
    const fx = r.disconnect('c', 20);
    expect(bcast(fx)).toContainEqual({ t: 'claim', res: 'sofa-1', by: null }); expect(r.sessions.get(tok(1))!.desk).toBe(0);
  });
  it('away players still count toward the cap (their place is kept)', () => {
    const r = room(); for (let i = 0; i < 5; i++) r.join('c' + i, tok(i), false, prof(), 0);
    r.disconnect('c0', 0); expect(to(r.join('x', tok('x'), false, prof(), 10), 'x')[0].t).toBe('queued');
  });
});

describe('movement validation (server side)', () => {
  const mo = (x: number, y: number, pose: Motion['pose'] = 'walk'): Motion => ({ x, y, dir: 'down', pose, mug: false, food: false });
  const setup = () => { const r = room(); r.join('a', tok('a'), false, prof(), 0); r.join('b', tok('b'), false, prof(), 0); return r; };
  it('S01 a valid step is relayed to others', () => {
    const r = setup(), s = r.byConn('a')!.motion;
    expect(bcast(r.move('a', mo(s.x - 20, s.y), 1, 100))).toEqual([{ t: 'move', id: 'id1', motion: mo(s.x - 20, s.y), seq: 1 }]);
  });
  it('M08 teleporting across the map is rejected and corrected', () => {
    const r = setup(), s = { ...r.byConn('a')!.motion };
    expect(to(r.move('a', mo(100, 100), 1, 100), 'a')[0]).toMatchObject({ t: 'correct', motion: { x: s.x, y: s.y } });
  });
  it('M01/M02 moving into a wall or furniture is rejected', () => {
    const r = setup(); const s = r.byConn('a')!.motion; s.x = 2784; s.y = 1050;                 // just under the lobby's top wall
    expect(to(r.move('a', mo(2784, 1030), 1, 100), 'a')[0]?.t).toBe('correct');
  });
  it('M09 positions outside the map are rejected', () => { const r = setup(); expect(to(r.move('a', mo(-5, 99999), 1, 100), 'a')[0]?.t).toBe('correct'); });
  it('S03/S04 duplicate and out-of-order moves are ignored', () => {
    const r = setup(), s = r.byConn('a')!.motion;
    r.move('a', mo(s.x - 20, s.y), 2, 100);
    expect(r.move('a', mo(s.x - 40, s.y), 2, 200)).toEqual([]); expect(r.move('a', mo(s.x - 10, s.y), 1, 300)).toEqual([]);
    expect(r.byConn('a')!.motion.x).toBe(s.x - 20);
  });
  it('sitting poses need a claimed seat', () => {
    const r = setup(), s = r.byConn('a')!.motion;
    expect(bcast(r.move('a', mo(s.x, s.y, 'sleep'), 1, 100))[0]).toMatchObject({ motion: { pose: 'stand' } });
  });
  it('rate limit: a flood of moves is cut off', () => {
    const r = setup(), s = r.byConn('a')!.motion; let relayed = 0;
    for (let i = 1; i <= 200; i++) relayed += r.move('a', mo(s.x, s.y), i, 500).length;
    expect(relayed).toBeLessThanOrEqual(40);
  });
});

describe('security + sync', () => {
  it('A09 identical names still get unique player ids', () => {
    const r = room(); r.join('a', tok('a'), false, prof('Sam'), 0); r.join('b', tok('b'), false, prof('Sam'), 0);
    expect(new Set([...r.sessions.values()].map(s => s.id)).size).toBe(2);
  });
  it('A05 invalid avatar ids fall back to a safe default; the owner character is reserved', () => {
    const r = room(); r.join('a', tok('a'), false, { name: 'x', char: '<script>', outfit: 'nope' }, 0); r.join('b', tok('b'), false, { name: 'y', char: 'amisha', outfit: 'suit' }, 0);
    expect(r.byConn('a')!.profile).toMatchObject({ char: 'avatar-01', outfit: 'hoodie' }); expect(r.byConn('b')!.profile.char).toBe('avatar-01');
  });
  it('A10 names keep HTML as plain text (escaped when shown) and drop control characters', () => {
    const r = room(); r.join('a', tok('a'), false, { name: '<img src=x>\u0000', char: 'sam', outfit: 'hoodie' }, 0);
    expect(r.byConn('a')!.profile.name).toBe('<img src=x>');
  });
  it('bad or missing session tokens are refused', () => {
    const r = room(); expect(to(r.join('a', 'short', false, prof(), 0), 'a')[0]).toMatchObject({ t: 'error' }); expect(r.sessions.size).toBe(0);
  });
  it('a connection cannot switch to another player\'s session', () => {
    const r = room(); r.join('a', tok('a'), false, prof(), 0); r.join('b', tok('b'), false, prof(), 0);
    expect(to(r.join('a', tok('b'), false, prof(), 1), 'a')[0]).toMatchObject({ t: 'error' }); expect(r.byConn('b')).toBeDefined();
  });
  it('S02 a new player gets a full snapshot of the room', () => {
    const r = room(); r.join('a', tok('a'), false, prof('A'), 0); r.join('b', tok('b'), false, prof('B'), 0);
    const m = to(r.join('c', tok('c'), false, prof('C'), 0), 'c')[0]; expect(m.t === 'admitted' && m.players.map(p => p.name)).toEqual(['A', 'B']);
  });
  it('S10 restart: state is restored from storage; players whose sockets died get a grace period', () => {
    const r = room(); r.join('a', tok('a'), false, prof(), 0); r.join('b', tok('b'), false, prof(), 0);
    const back = RoomState.fromJSON(JSON.parse(JSON.stringify(r)), new Set(['b']), 1000);
    expect(back.sessions.get(tok('a'))!.awayUntil).toBe(1000 + 60_000); expect(back.byConn('b')!.desk).toBe(1);
  });
  it('chat is rate limited', () => {
    const r = room(); r.join('a', tok('a'), false, prof(), 0);
    expect(r.chat('a', 'hi', 1000)).toHaveLength(1); expect(r.chat('a', 'spam', 1100)).toEqual([]);
  });
  it('A03/A07 a profile change (avatar, outfit) reaches every player; the owner character stays reserved', () => {
    const r = room(); r.join('a', tok('a'), false, prof('A'), 0); r.join('b', tok('b'), false, prof('B'), 0);
    expect(bcast(r.profile('a', { name: 'A', char: 'avatar-07', outfit: 'hoodie' }))).toEqual([{ t: 'profile', id: 'id1', profile: { name: 'A', char: 'avatar-07', outfit: 'hoodie' }, owner: false, desk: 0 }]);
    expect(r.byConn('a')!.profile.char).toBe('avatar-07');
    r.profile('b', { name: 'B', char: 'amisha', outfit: 'suit' }); expect(r.byConn('b')!.profile.char).toBe('avatar-01');
    expect(r.profile('ghost', { name: 'x' })).toEqual([]);
  });
  it('verifying as owner mid-session moves you to the AMISHA desk and frees your hot desk', () => {
    const r = room(); r.join('a', tok('a'), false, prof(), 0); r.join('b', tok('b'), false, prof(), 0);
    const fx = r.promoteOwner('a');
    expect(r.byConn('a')!.desk).toBe(OWNER_DESK); expect(bcast(fx)[0]).toMatchObject({ t: 'profile', owner: true, desk: OWNER_DESK });
    expect(admittedDesk(r.join('c', tok('c'), false, prof(), 1), 'c')).toBe(0);           // desk P1 is free again
    expect(r.promoteOwner('a')).toEqual([]);                                             // idempotent
  });
  it('every player desk id exists in the layout', () => { expect(PLAYER_DESKS).toHaveLength(ROOM_CAP); for (const d of PLAYER_DESKS) expect(EXCLUSIVE.has(d)).toBe(true); });
});
