import { describe, expect, it } from 'vitest';
import { allPass, simulate } from '../client/src/sim/simulate';
import { parseMotion, parseProfile } from '../shared/protocol';

describe('NimbusBot simulation', () => {
  it('the starting config fails every quality gate', () => {
    const { m } = simulate({ k: 2, chunk: 1024, temp: .9, guard: false });
    expect(m.faith).toBeLessThan(.85); expect(m.recall).toBeLessThan(.8); expect(m.inj).toBe(0); expect(allPass(m)).toBe(false);
  });
  it('a sensible config passes every gate', () => {
    expect(allPass(simulate({ k: 5, chunk: 512, temp: .1, guard: true }).m)).toBe(true);
  });
  it('more chunks and huge chunks blow the latency budget', () => {
    expect(simulate({ k: 10, chunk: 1024, temp: .1, guard: true }).m.p95).toBeGreaterThan(2.5);
  });
  it('a friendlier (hotter) prompt breaks faithfulness: the PR #142 case', () => {
    expect(simulate({ k: 5, chunk: 512, temp: .7, guard: true }).m.faith).toBeLessThan(.85);
  });
  it('is deterministic', () => {
    expect(simulate({ k: 3, chunk: 256, temp: .3, guard: false })).toEqual(simulate({ k: 3, chunk: 256, temp: .3, guard: false }));
  });
});

describe('protocol validation', () => {
  it('rejects motion outside the world or with unknown poses', () => {
    expect(parseMotion({ x: -1, y: 10, dir: 'down', pose: 'stand' })).toBeNull();
    expect(parseMotion({ x: 10, y: 10, dir: 'down', pose: 'fly' })).toBeNull();
    expect(parseMotion({ x: 10.4, y: 10, dir: 'up', pose: 'sit', mug: true })).toEqual({ x: 10, y: 10, dir: 'up', pose: 'sit', mug: true, food: false });
  });
  it('reserves the owner character and cleans names', () => {
    expect(parseProfile({ name: 'x', char: 'amisha', outfit: 'suit' }, false)?.char).toBe('avatar-01');
    expect(parseProfile({ name: 'x', char: 'amisha', outfit: 'suit' }, true)?.char).toBe('amisha');
    expect(parseProfile({ name: '  Riya\u0000 the very long name ', char: 'sam', outfit: 'nope' }, false)).toEqual({ name: 'Riya the very', char: 'sam', outfit: 'hoodie' });
  });
});
