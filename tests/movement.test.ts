import { describe, expect, it } from 'vitest';
import { FURN, MAP_H, MAP_W, SPAWNS, TILE, blockedAt, moveWithCollision, safeSpot } from '../shared/map';

const walk = (x: number, y: number, vx: number, vy: number, secs: number, dt = 1 / 60) => {
  for (let t = 0; t < secs; t += dt) ({ x, y } = moveWithCollision(x, y, vx, vy, 175, dt));
  return { x, y };
};
const start = SPAWNS[0];

describe('movement + collision', () => {
  it('M01 walking into a wall stops at the wall', () => {
    const p = walk(start.x, start.y, 0, -1, 3);                        // lobby → its top wall
    expect(blockedAt(p.x, p.y)).toBe(false); expect(p.y).toBeGreaterThan(32 * TILE);
  });
  it('M02 walking into a desk stops at the desk', () => {
    const desk = FURN.find(f => f.kind === 'reception')!, x = (desk.x + 1) * TILE;
    const p = walk(x, (desk.y + desk.h) * TILE + 30, 0, -1, 2);
    expect(p.y).toBeGreaterThanOrEqual((desk.y + desk.h) * TILE); expect(blockedAt(p.x, p.y)).toBe(false);
  });
  it('M04 diagonal speed equals straight speed', () => {
    const s = moveWithCollision(1500, 950, 1, 0, 175, .05), d = moveWithCollision(1500, 950, 1, 1, 175, .05);
    expect(Math.hypot(d.x - 1500, d.y - 950)).toBeCloseTo(Math.hypot(s.x - 1500, s.y - 950), 5);
  });
  it('M05 opposite keys together cancel out', () => { expect(moveWithCollision(1500, 950, 0, 0, 175, .05)).toEqual({ x: 1500, y: 950 }); });
  it('M09 never leaves the map', () => {
    for (const [vx, vy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const p = walk(1500, 950, vx, vy, 30);
      expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(MAP_W); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(MAP_H);
    }
  });
  it('M11 a spawn inside furniture moves to the nearest free floor', () => {
    const desk = FURN.find(f => f.kind === 'reception')!, inside = { x: (desk.x + 2) * TILE, y: (desk.y + 1) * TILE };
    expect(blockedAt(inside.x, inside.y)).toBe(true);
    const s = safeSpot(inside.x, inside.y); expect(blockedAt(s.x, s.y)).toBe(false); expect(Math.hypot(s.x - inside.x, s.y - inside.y)).toBeLessThan(4 * TILE);
  });
  it('M12 a huge frame gap (suspended tab, 2 FPS) never skips through a wall', () => {
    const p = walk(start.x, start.y, 0, -1, 10, 2);                    // dt = 2 s per frame
    expect(blockedAt(p.x, p.y)).toBe(false); expect(p.y).toBeGreaterThan(32 * TILE);
    expect(moveWithCollision(1500, 950, 1, 0, 175, 5).x - 1500).toBeLessThanOrEqual(175 * .25 + 1e-9);          // frozen tab: capped
    expect(moveWithCollision(1500, 950, 1, 0, 175, .2).x - 1500).toBeCloseTo(175 * .2, 6);                       // 5 FPS: still full speed
  });
  it('M03 two players in one doorway: players don\'t block each other, so neither can get stuck', () => {
    const door = { x: 84 * TILE + 16, y: 32 * TILE + 20 };            // lobby door to hall B
    const a = walk(door.x, door.y + 40, 0, -1, 1), b = walk(door.x, door.y + 40, 0, -1, 1);
    expect(a.y).toBeLessThan(door.y); expect(b.y).toBeLessThan(door.y);
  });
});
