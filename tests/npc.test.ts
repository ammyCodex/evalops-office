import { describe, expect, it } from 'vitest';
import { NPCS, updateNPC, type Activity } from '../client/src/npc/brain';
import { isWall, TILE } from '../client/src/map/layout';

describe('NPC life', () => {
  it('30 simulated minutes: NPCs do every kind of activity, eat, sleep, jump, and never walk through walls', () => {
    const seen = new Set<Activity>(), poses = new Set<string>(), world = { playerNear: () => false };
    let t = 0, wallHits = 0;
    const lastMove = new Map(NPCS.map(n => [n.id, 0]));
    for (let i = 0; i < 18000; i++) {
      t += .1;
      for (const n of NPCS) {
        const bx = n.x, by = n.y;
        updateNPC(n, .1, t, world);
        seen.add(n.act); poses.add(n.pose);
        if (n.pose === 'walk' && isWall(Math.floor(n.x / TILE), Math.floor((n.y - 4) / TILE))) wallHits++;
        if (bx !== n.x || by !== n.y) lastMove.set(n.id, t);
      }
    }
    for (const a of ['work', 'coffee', 'lunch', 'nap', 'play', 'chat', 'lounge', 'meeting', 'restroom', 'jump', 'console'] as Activity[]) expect(seen, a).toContain(a);
    for (const p of ['desk', 'walk', 'eat', 'sleep', 'play', 'jump', 'sit']) expect(poses, p).toContain(p);
    expect(wallHits).toBe(0);
    for (const [id, last] of lastMove) expect(t - last, `${id} stuck`).toBeLessThan(200);
  });
});
