import { describe, expect, it } from 'vitest';
import { MAP_H, MAP_W, PLAYER_DESKS, ROOMS, SEATS, SPAWNS, SPOTS, blockedAt, findPath, roomAt, standPoint } from '../client/src/map/layout';
import { ROOM_CAP, WORLD } from '../shared/protocol';

describe('floor plan', () => {
  it('matches the world size the server validates against', () => { expect({ w: MAP_W, h: MAP_H }).toEqual(WORLD); });
  it('has one player desk per room slot', () => { expect(PLAYER_DESKS.length).toBe(ROOM_CAP); expect(new Set(SEATS.map(s => s.id)).size).toBe(SEATS.length); });
  it('spawns players in the elevator lobby on free floor', () => {
    for (const s of SPAWNS) { expect(roomAt(s.x, s.y)?.id).toBe('lobby'); expect(blockedAt(s.x, s.y)).toBe(false); }
  });
  it('every seat and spot can be stood at and reached on foot from the elevators', () => {
    const targets = [...SEATS.map(s => ({ id: s.id, ...standPoint(s) })), ...SPOTS];
    for (const t of targets) {
      expect(blockedAt(t.x, t.y), `${t.id} is inside something`).toBe(false);
      expect(findPath(SPAWNS[0].x, SPAWNS[0].y, t.x, t.y), `no path to ${t.id}`).not.toBeNull();
    }
  });
  it('every named room is reachable', () => {
    for (const r of ROOMS.filter(r => r.name)) {
      const cx = ((r.x0 + r.x1) / 2) * 32, path = findPath(SPAWNS[0].x, SPAWNS[0].y, cx, (r.y0 + 2) * 32);
      expect(path, r.id).not.toBeNull();
    }
  });
  it('paths never cross walls or furniture', () => {
    const path = findPath(SPAWNS[0].x, SPAWNS[0].y, 3 * 32, 3 * 32)!;          // lobby → manager office, across the whole map
    expect(path.length).toBeGreaterThan(20);
    for (const p of path.slice(0, -1)) expect(blockedAt(p.x, p.y)).toBe(false);
  });
});
