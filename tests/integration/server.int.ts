// Integration, concurrency, stress and security tests against a REAL room server.
//   npx wrangler dev --var GRACE_MS:8000   then   npm run test:int
// Assertions check the server's authoritative state (/api/rooms/:room), not only what one client saw.
import { describe, expect, it } from 'vitest';
import { claim, connect, env, joined, sleep, stats, uniq, walkTo, type Client } from './helpers';

const many = (room: string, n: number) => Promise.all(Array.from({ length: n }, (_, i) => connect(room, { name: 'P' + i }).then(joined)));
const closeAll = (cs: Client[]) => Promise.all(cs.map(c => c.close()));

describe('admission + FCFS (real server)', () => {
  it('FC03 five simultaneous joins get five different desks', async () => {
    const room = uniq('fc03'), cs = await many(room, 5);
    const desks = cs.map(c => c.you!.desk).sort();
    expect(desks).toEqual([0, 1, 2, 3, 4]); expect(await stats(room)).toMatchObject({ admitted: 5, queued: 0 });
    await closeAll(cs);
  });
  it('20 simultaneous joins: exactly 5 admitted, 15 in line, no duplicate desks', async () => {
    const room = uniq('load20'), cs = await many(room, 20);
    expect(cs.filter(c => c.you).length).toBe(5); expect(cs.filter(c => c.inbox.some(m => m.t === 'queued')).length).toBe(15);
    const s = await stats(room); expect(s).toMatchObject({ admitted: 5, queued: 15 }); expect(new Set(s.desks).size).toBe(5);
    await closeAll(cs);
  });
  it('FC08/FC09 queue: leaving the line removes you; a freed desk goes to the first in line', async () => {
    const room = uniq('fc09'), cs = await many(room, 5);
    const q1 = await joined(await connect(room)); const q2 = await joined(await connect(room)); const q3 = await joined(await connect(room));
    await q2.close(); await sleep(200);
    expect((await stats(room)).queued).toBe(2);
    cs[2].send({ t: 'leave' });
    const adm = await q1.waitFor('admitted'); expect(adm.you.desk).toBe(cs[2].you!.desk);
    expect(await q3.waitFor('queued', m => m.position === 1)).toBeTruthy();
    await closeAll([...cs, q1, q3]);
  });
  it('FC07/FC12 repeated hello on one connection keeps one reservation', async () => {
    const room = uniq('fc07'), c = await joined(await connect(room));
    c.send({ t: 'hello', token: c.token, profile: { name: 'again', char: 'sam', outfit: 'hoodie' } });
    await c.waitFor('admitted', m => m.resumed); expect(await stats(room)).toMatchObject({ admitted: 1 });
    await c.close();
  });
});

describe('disconnect / reconnect (grace period from the server)', () => {
  it('N01/N02 reconnecting within the grace period restores the same desk', async () => {
    const room = uniq('n01'), a = await joined(await connect(room)), b = await joined(await connect(room));
    const desk = b.you!.desk; await b.close();
    await a.waitFor('away', m => m.id === b.you!.id);
    const b2 = await joined(await connect(room, { token: b.token }));
    expect(b2.you).toMatchObject({ desk, id: b.you!.id }); expect(b2.inbox.find(m => m.t === 'admitted')).toMatchObject({ resumed: true });
    await closeAll([a, b2]);
  });
  it('N04/N05 after the grace period the desk is released and the next in line gets it', async () => {
    const room = uniq('n04'), cs = await many(room, 5), q = await joined(await connect(room));
    const { graceMs } = await stats(room); expect(graceMs).toBeLessThan(10_000);      // run wrangler dev with --var GRACE_MS:8000
    const gone = cs[1]; await gone.close();
    expect((await stats(room)).away).toBe(1);
    const adm = await q.waitFor('admitted', undefined, graceMs + 5000); expect(adm.you.desk).toBe(gone.you!.desk);
    const late = await joined(await connect(room, { token: gone.token }));
    expect(late.inbox.some(m => m.t === 'queued')).toBe(true);                         // fresh admission needed: room is full again
    await closeAll([...cs, q, late]);
  });
  it('N03 a silent connection (sleeping laptop: no ping, no messages) is detected and its grace period starts', async () => {
    const room = uniq('n03'), a = await joined(await connect(room)), quiet = await joined(await connect(room, { silent: true }));
    await a.waitFor('away', m => m.id === quiet.you!.id, 20_000);                          // a keeps pinging; quiet sends nothing
    for (let i = 0; i < 50 && !quiet.closed; i++) await sleep(100);
    expect(quiet.closed?.code).toBe(4003); expect((await stats(room)).away).toBe(1);
    await a.close();
  }, 40_000);
  it('N07/N08/N09 a second tab with the same session replaces the first; the old socket closing later changes nothing', async () => {
    const room = uniq('n07'), t1 = await joined(await connect(room)), other = await joined(await connect(room));
    const t2 = await joined(await connect(room, { token: t1.token }));
    await t1.waitFor('replaced'); await sleep(300);
    expect(t1.closed?.code).toBe(4002); expect(t2.you!.desk).toBe(t1.you!.desk);
    expect(await stats(room)).toMatchObject({ admitted: 2, away: 0 });
    expect(other.inbox.filter(m => m.t === 'away')).toHaveLength(0);
    await closeAll([t2, other]);
  });
  it('N11 a flapping connection never creates duplicate players', async () => {
    const room = uniq('n11'), tok = (await joined(await connect(room))).token;
    for (let i = 0; i < 15; i++) { const c = await joined(await connect(room, { token: tok })); if (i % 2) await c.close(); }
    const s = await stats(room); expect(s.admitted + s.away).toBe(1);
  });
});

describe('seats and desks (real server)', () => {
  it('D06 two players walk to the same seat and claim it at the same moment: exactly one wins', async () => {
    const room = uniq('d06'), a = await joined(await connect(room)), b = await joined(await connect(room));
    await Promise.all([walkTo(a, 'stall-1'), walkTo(b, 'stall-1')]);
    const [ra, rb] = await Promise.all([claim(a, 'stall-1'), claim(b, 'stall-1')]);
    expect([ra.ok, rb.ok].filter(Boolean)).toHaveLength(1); expect((await stats(room)).claims).toBe(1);
    await closeAll([a, b]);
  });
  it('N12 disconnecting while seated frees the seat but keeps the desk', async () => {
    const room = uniq('n12'), a = await joined(await connect(room)), b = await joined(await connect(room));
    await walkTo(a, 'stall-2'); expect((await claim(a, 'stall-2')).ok).toBe(true);
    await a.close(); await b.waitFor('claim', m => m.res === 'stall-2' && m.by === null);
    expect(await stats(room)).toMatchObject({ claims: 0, away: 1 });
    await b.close();
  });
  it('D02/D10/D11 other players\' desks, NPC desks and made-up ids are refused', async () => {
    const room = uniq('d02'), a = await joined(await connect(room));
    expect(await claim(a, 'P2')).toMatchObject({ ok: false, reason: 'not yours' });
    expect(await claim(a, 'desk-shah')).toMatchObject({ ok: false, reason: 'npc' });
    expect(await claim(a, '__proto__')).toMatchObject({ ok: false, reason: 'unknown' });
    expect(await claim(a, 'pod-1')).toMatchObject({ ok: false, reason: 'too far' });
    await a.close();
  });
});

describe('movement + sync (real server)', () => {
  it('S01/M08 legal moves are relayed; a teleport is corrected and not relayed', async () => {
    const room = uniq('m08'), a = await joined(await connect(room)), b = await joined(await connect(room));
    const { x, y } = a.you!;
    a.send({ t: 'move', seq: 1, motion: { x: x - 20, y, dir: 'left', pose: 'walk', mug: false, food: false } });
    await b.waitFor('move', m => m.motion.x === x - 20);
    a.send({ t: 'move', seq: 2, motion: { x: 100, y: 100, dir: 'left', pose: 'walk', mug: false, food: false } });
    await a.waitFor('correct'); await sleep(200);
    expect(b.inbox.some(m => m.t === 'move' && m.motion.x === 100)).toBe(false);
    await closeAll([a, b]);
  });
  it('S03 a repeated sequence number is applied once', async () => {
    const room = uniq('s03'), a = await joined(await connect(room)), b = await joined(await connect(room));
    const mo = { x: a.you!.x - 10, y: a.you!.y, dir: 'left', pose: 'walk', mug: false, food: false };
    a.send({ t: 'move', seq: 5, motion: mo }); a.send({ t: 'move', seq: 5, motion: mo }); a.send({ t: 'move', seq: 4, motion: mo });
    await sleep(400); expect(b.inbox.filter(m => m.t === 'move')).toHaveLength(1);
    await closeAll([a, b]);
  });
  it('S08 rooms are isolated', async () => {
    const r1 = uniq('iso-a'), r2 = uniq('iso-b'), a = await joined(await connect(r1)), b = await joined(await connect(r2));
    a.send({ t: 'chat', text: 'secret' }); await sleep(400);
    expect(b.inbox.some(m => m.t === 'chat' || m.t === 'join')).toBe(false);
    await closeAll([a, b]);
  });
});

describe('security (real server)', () => {
  it('malformed, oversized and binary messages are ignored and the connection keeps working', async () => {
    const room = uniq('sec'), a = await joined(await connect(room));
    a.raw('{not json'); a.raw('x'.repeat(100_000)); a.raw(new Uint8Array([1, 2, 3]).buffer); a.raw(JSON.stringify({ t: 'move', motion: { x: 'NaN' }, seq: 'a' }));
    a.raw(JSON.stringify({ t: 'hello', token: '../../etc', profile: {} })); a.raw(JSON.stringify({ t: '__proto__' }));
    a.send({ t: 'chat', text: 'still alive' });
    await a.waitFor('chat', m => m.text === 'still alive');
    await a.close();
  });
  it('the admin view is refused without the owner key; a forged owner signature is rejected', async () => {
    const room = uniq('adm'), a = await joined(await connect(room));
    a.send({ t: 'admin' }); await a.waitFor('error');
    a.send({ t: 'owner', sig: btoa('x'.repeat(64)) }); expect(await a.waitFor('owner')).toMatchObject({ ok: false });
    await a.close();
  });
  it('chat flood is rate limited', async () => {
    const room = uniq('flood'), a = await joined(await connect(room)), b = await joined(await connect(room));
    for (let i = 0; i < 50; i++) a.send({ t: 'chat', text: 'spam ' + i });
    await sleep(600); expect(b.inbox.filter(m => m.t === 'chat').length).toBeLessThanOrEqual(2);
    await closeAll([a, b]);
  });
});

describe('stress', () => {
  it('100 concurrent joins to one room: 5 admitted, no duplicate desks; after everyone leaves nothing is orphaned', async () => {
    const room = uniq('stress100'), cs = await many(room, 100);
    const s = await stats(room); expect(s).toMatchObject({ admitted: 5, queued: 95 }); expect(new Set(s.desks).size).toBe(5);
    await closeAll(cs); await sleep(s.graceMs + 1500);
    expect(await stats(room)).toMatchObject({ admitted: 0, away: 0, queued: 0, claims: 0, sockets: 0 });
  }, 60_000);
  it(`join/leave churn (${env.CHURN ?? 300} cycles) leaves an empty room`, async () => {
    const room = uniq('churn'), n = Number(env.CHURN ?? 300);
    for (let i = 0; i < n; i += 10) await Promise.all(Array.from({ length: 10 }, async () => { const c = await joined(await connect(room)); c.send({ t: 'leave' }); await sleep(20); await c.close(); }));
    await sleep(500);
    expect(await stats(room)).toMatchObject({ admitted: 0, away: 0, queued: 0, claims: 0 });
  }, 300_000);
  it('several busy rooms at once stay independent', async () => {
    const rooms = [uniq('multi-a'), uniq('multi-b'), uniq('multi-c')];
    const all = await Promise.all(rooms.map(r => many(r, 7)));
    for (const r of rooms) expect(await stats(r)).toMatchObject({ admitted: 5, queued: 2 });
    await closeAll(all.flat());
  }, 60_000);
});
