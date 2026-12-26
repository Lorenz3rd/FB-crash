import { describe, expect, it } from 'vitest';
import { DEFENSIVE_PLAYS, makeDefense, makeOffense, OFFENSIVE_PLAYS, simulatePlay } from '../src/sim';
import { choreograph, ragdollAt, strideLength } from '../web/anim';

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

  it('celebrates sacks and interceptions, with time after the whistle to see it', () => {
    const more = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((seed) =>
      OFFENSIVE_PLAYS.flatMap((off) => DEFENSIVE_PLAYS.map((def) => simulatePlay(makeOffense('HOME'), makeDefense('AWAY'), off, def, { seed, record: true }))),
    );
    let sacks = 0;
    let picks = 0;
    for (const r of more) {
      const plan = choreograph(r);
      const end = r.frames![r.frames!.length - 1].t;
      if (r.kind === 'sack' && plan.ragdolls.size) {
        sacks++;
        expect(plan.actions.some((a) => a.kind === 'sackDance')).toBe(true);
        expect(plan.total - end).toBeGreaterThan(4);
      }
      if (r.kind === 'interception') {
        picks++;
        const ip = plan.carriers[plan.carriers.length - 1];
        expect(ip?.endsWith(r.credits.interceptor!)).toBe(true);
        expect(plan.actions.some((a) => a.kind === 'celebrate' && a.id === ip)).toBe(true);
        // Every teammate still on his feet runs over and jumps around him.
        const mates = r.frames![0].players.filter((p) => p.side === 'def' && p.id !== ip && !plan.ragdolls.has(p.id));
        for (const m of mates) {
          expect(plan.paths.has(m.id)).toBe(true);
          expect(plan.actions.some((a) => a.kind === 'mob' && a.id === m.id)).toBe(true);
        }
      }
    }
    expect(sacks).toBeGreaterThan(0);
    expect(picks).toBeGreaterThan(0);
  });

  it('gives short legs quick short steps and long legs slower long ones', () => {
    const cadence = (speed: number, leg: number) => speed / strideLength(speed, leg);
    // Same speed: the shorter-legged runner takes more steps a second and covers less per stride.
    expect(cadence(9, 0.7)).toBeGreaterThan(cadence(9, 1.0));
    expect(strideLength(9, 0.7)).toBeLessThan(strideLength(9, 1.0));
    // Faster means a longer stride and quicker steps.
    expect(strideLength(10, 0.85)).toBeGreaterThan(strideLength(5, 0.85));
    expect(cadence(10, 0.85)).toBeGreaterThan(cadence(5, 0.85));
    // A sprint stride is a few leg lengths, never absurd.
    expect(strideLength(12, 0.7) / 0.7).toBeLessThanOrEqual(5.2);
    expect(strideLength(0, 0.8)).toBe(0);
  });
});
