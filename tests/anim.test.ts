import { describe, expect, it } from 'vitest';
import { DEFENSIVE_PLAYS, makeDefense, makeOffense, OFFENSIVE_PLAYS, simulatePlay } from '../src/sim';
import { choreograph, ragdollAt } from '../web/anim';

const plays = [1, 2, 3].flatMap((seed) =>
  OFFENSIVE_PLAYS.map((off, i) => simulatePlay(makeOffense('HOME'), makeDefense('AWAY'), off, DEFENSIVE_PLAYS[(i + seed) % DEFENSIVE_PLAYS.length], { seed, record: true })),
);

describe('3D choreography', () => {
  it('never bends a falling player’s knees or elbows the wrong way', () => {
    let falls = 0;
    for (const r of plays) {
      const plan = choreograph(r);
      for (const rag of plan.ragdolls.values()) {
        falls++;
        for (let t = rag.t0; t < plan.total; t += 0.05) {
          const s = ragdollAt(rag, t);
          for (const bend of [s.kneeL, s.kneeR, s.elbowL, s.elbowR]) {
            expect(bend).toBeGreaterThanOrEqual(0);
            expect(bend).toBeLessThan(2.6); // a joint folded flat on itself
          }
        }
      }
    }
    expect(falls).toBeGreaterThan(0);
  });

  it('opens the tackler’s arms right up to the moment he dives', () => {
    let dives = 0;
    for (const r of plays) {
      const plan = choreograph(r);
      for (const rag of plan.ragdolls.values()) {
        if (rag.role !== 'dive') continue;
        dives++;
        const wrap = plan.actions.find((a) => a.kind === 'tackle' && a.id === rag.id);
        expect(wrap?.t1).toBe(rag.t0);
      }
    }
    expect(dives).toBeGreaterThan(0);
  });

  it('takes handoffs into the belly and reaches for passes at the ball’s height', () => {
    const actions = plays.flatMap((r) => choreograph(r).actions);
    const count = (kind: string) => actions.filter((a) => a.kind === kind).length;
    expect(count('take')).toBe(count('handoff'));
    expect(count('take')).toBeGreaterThan(0);
    const catches = actions.filter((a) => a.kind === 'catch');
    expect(catches.length).toBeGreaterThan(0);
    for (const c of catches) expect(c.ballZ).toBeGreaterThan(0);
  });
});
