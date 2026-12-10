// Property-based tests: random sequences of multiplayer events, invariants checked after every step.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RoomState } from '../server/room';
import { EXCLUSIVE, PLAYER_DESKS } from '../shared/map';
import { ROOM_CAP } from '../shared/protocol';

const TOKENS = Array.from({ length: 9 }, (_, i) => `token-player-${i}-xxxxxxxx`);
const RES = ['P1', 'P2', 'P3', 'sofa-0', 'sofa-1', 'pod-1', 'pod-2', 'arcade-1', 'desk-shah', 'nope'];
type Cmd =
  | { k: 'join'; p: number; tab: number } | { k: 'drop'; p: number; tab: number } | { k: 'leave'; p: number; tab: number }
  | { k: 'claim'; p: number; tab: number; res: string } | { k: 'release'; p: number; tab: number; res: string } | { k: 'wait'; ms: number };
const p = fc.integer({ min: 0, max: TOKENS.length - 1 }), tab = fc.integer({ min: 0, max: 1 });
const cmd: fc.Arbitrary<Cmd> = fc.oneof(
  fc.record({ k: fc.constant('join' as const), p, tab }), fc.record({ k: fc.constant('drop' as const), p, tab }),
  fc.record({ k: fc.constant('leave' as const), p, tab }), fc.record({ k: fc.constant('claim' as const), p, tab, res: fc.constantFrom(...RES) }),
  fc.record({ k: fc.constant('release' as const), p, tab, res: fc.constantFrom(...RES) }), fc.record({ k: fc.constant('wait' as const), ms: fc.integer({ min: 0, max: 40_000 }) }));

function invariants(r: RoomState) {
  const sessions = [...r.sessions.values()];
  expect(sessions.length).toBeLessThanOrEqual(ROOM_CAP);                                        // cap, including away players
  const desks = sessions.map(s => s.desk);
  expect(new Set(desks).size).toBe(desks.length);                                               // one player per desk (each player has one desk field)
  for (const d of desks) expect(d === -2 || (d >= 0 && d < ROOM_CAP)).toBe(true);
  const conns = sessions.map(s => s.conn).filter(Boolean);
  expect(new Set(conns).size).toBe(conns.length);                                               // a connection is one player
  for (const [res, token] of r.claims) {                                                        // only connected players occupy seats, one seat each
    const s = r.sessions.get(token); expect(s?.conn).toBeTruthy(); expect(s!.seat).toBe(res);
  }
  expect(new Set(r.claims.values()).size).toBe(r.claims.size);
  for (const s of sessions) if (s.seat) expect(r.claims.get(s.seat)).toBe(s.token);
  const q = r.queue.map(w => w.token);
  expect(new Set(q).size).toBe(q.length);                                                       // no duplicate place in line
  for (const t of q) expect(r.sessions.has(t)).toBe(false);
  if (r.queue.length) expect(sessions.length).toBe(ROOM_CAP);                                   // nobody waits while a place is free
  expect(r.claims.has('desk-shah') || r.claims.has('nope')).toBe(false);                        // NPC desks / unknown ids never claimed
}

describe('room invariants under random event sequences', () => {
  it('hold after every step of 3,000 random runs', () => {
    fc.assert(fc.property(fc.array(cmd, { maxLength: 80 }), cmds => {
      const r = new RoomState(ROOM_CAP, 60_000);
      let now = 0;
      const conn = (c: { p: number; tab: number }) => `conn-${c.p}-${c.tab}`;
      for (const c of cmds) {
        now += 7;
        switch (c.k) {
          case 'join': r.join(conn(c), TOKENS[c.p], c.p === 0, { name: 'p' + c.p, char: 'sam', outfit: 'hoodie' }, now); break;
          case 'drop': r.disconnect(conn(c), now); break;
          case 'leave': r.leave(conn(c), now); break;
          case 'claim': { const s = r.byConn(conn(c)), at = EXCLUSIVE.get(c.res); if (s && at) { s.motion = { ...s.motion, ...at }; } r.claim(conn(c), c.res, 1, now); break; }
          case 'release': r.release(conn(c), c.res); break;
          case 'wait': now += c.ms; r.expire(now); break;
        }
        invariants(r);
      }
      r.expire(now + 10 * 60_000);                                                               // everyone gone long enough: nothing left behind
      for (const s of r.sessions.values()) expect(s.conn).toBeTruthy();
    }), { numRuns: 3000 });
  });
  it('desks only ever come from the player desk list or the owner desk', () => { expect(PLAYER_DESKS.length).toBe(ROOM_CAP); });
});
