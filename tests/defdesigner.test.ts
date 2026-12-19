import { describe, expect, it } from 'vitest';
import { DEFENSIVE_FORMATIONS, DEFENSIVE_PLAYS, DEF_SLOTS, OFFENSIVE_PLAYS, inFormation, simulatePlay, toDefDiagram, toDefPlay, validateDef, zoneAt } from '../src/sim';
import { defaultTeam, lineups } from '../src/game/team';

const base = DEFENSIVE_FORMATIONS[1];

describe('defense designer', () => {
  it('round-trips every built-in call', () => {
    for (const c of DEFENSIVE_PLAYS) {
      const call = inFormation(c, base);
      const d = toDefDiagram(call, OFFENSIVE_PLAYS[0]);
      expect(validateDef(d)).toEqual([]);
      const back = toDefPlay(d);
      for (const s of DEF_SLOTS) expect(back.assignments[s]).toEqual(call.assignments[s]);
    }
  });

  it('flags defenders without a job and calls with no rush', () => {
    const d = toDefDiagram(inFormation(DEFENSIVE_PLAYS[1], base), OFFENSIVE_PLAYS[0]);
    delete d.jobs.LB1;
    expect(validateDef(d).some((p) => p.startsWith('LB1'))).toBe(true);
    d.jobs.LB1 = { kind: 'man', target: 'RB' };
    d.jobs.DL1 = zoneAt(5, 20);
    d.jobs.DL2 = zoneAt(5, 22);
    expect(validateDef(d).some((p) => p.includes('rushes') || p.includes('rush'))).toBe(true);
    expect(() => toDefPlay(d)).toThrow();
  });

  it('marks far zones deep and clamps radius', () => {
    expect(zoneAt(15, 7, 9)).toMatchObject({ deep: true, radius: 9 });
    expect(zoneAt(5, 7, 99)).toMatchObject({ radius: 18 });
    expect((zoneAt(5, 7) as { deep?: boolean }).deep).toBeUndefined();
  });

  it('a drawn defense runs in the simulator, deterministically', () => {
    const d = toDefDiagram(inFormation(DEFENSIVE_PLAYS[0], base), OFFENSIVE_PLAYS[0]);
    d.spots.S = { dx: 14, y: 12 };
    d.jobs.S = { kind: 'man', target: 'X' };
    d.jobs.CB1 = zoneAt(14, 8, 8);
    const play = toDefPlay(d);
    const t = defaultTeam('T');
    const run = () => simulatePlay(lineups(t).off, lineups(t).def, OFFENSIVE_PLAYS[1], play, { seed: 7, lineOfScrimmage: 40 });
    expect(run().yards).toBe(run().yards);
  });
});
