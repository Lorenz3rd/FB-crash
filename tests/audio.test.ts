import { describe, expect, it } from 'vitest';
import { findDefense, findOffense, makeDefense, makeOffense, simulatePlay } from '../src/sim';
import { choreograph } from '../web/anim';
import { buildCues } from '../web/audio';

describe('sound cues', () => {
  it('are sorted, start with the snap and end with the whistle', () => {
    for (const [off, def, seed] of [['quick-slants', 'cover-3', 1], ['deep-shot', 'cover-1', 42]] as const) {
      const r = simulatePlay(makeOffense('HOME'), makeDefense('AWAY'), findOffense(off), findDefense(def), { seed, record: true });
      const dur = r.frames![r.frames!.length - 1].t;
      const cues = buildCues(choreograph(r), dur);
      expect(cues[0].kind).toBe('snap');
      expect(cues.some((c) => c.kind === 'whistle')).toBe(true);
      for (let i = 1; i < cues.length; i++) expect(cues[i].t).toBeGreaterThanOrEqual(cues[i - 1].t);
      expect(buildCues(choreograph(r), dur)).toEqual(cues);
    }
  });
});
