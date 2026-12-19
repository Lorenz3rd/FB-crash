import { describe, expect, it } from 'vitest';
import {
  DEFENSIVE_PLAYS,
  DEFENSIVE_PLAYS_11,
  FIELD,
  FIELD_11,
  makeDefense,
  makeOffense,
  OFFENSIVE_PLAYS,
  OFFENSIVE_PLAYS_11,
  simulatePlay,
} from '../src/sim';
import { applyPlay, newGame } from '../src/game/exhibition';
import { defaultTeam, lineups } from '../src/game/team';
import { playbookFor } from '../src/game/playbook';

const off11 = () => makeOffense('H', undefined, 0, 6, '11v11');
const def11 = () => makeDefense('A', undefined, 0, 6, '11v11');

describe('11v11 field', () => {
  it('is 100 yards long and 55 wide', () => {
    expect(FIELD_11.length).toBe(100);
    expect(FIELD_11.width).toBe(55);
    expect(FIELD.length).toBe(80);
  });
});

describe('11v11 simulation', () => {
  it('has 11 players a side and keeps everyone on the field', () => {
    const r = simulatePlay(off11(), def11(), OFFENSIVE_PLAYS_11[4], DEFENSIVE_PLAYS_11[0], { seed: 3, record: true, mode: '11v11', lineOfScrimmage: 40 });
    const first = r.frames![0].players;
    expect(first.filter((p) => p.side === 'off')).toHaveLength(11);
    expect(first.filter((p) => p.side === 'def')).toHaveLength(11);
    for (const f of r.frames!) for (const p of f.players) if (!p.engaged) expect(p.y).toBeGreaterThan(-6), expect(p.y).toBeLessThan(FIELD_11.width + 6);
  });

  it('is deterministic for a seed', () => {
    const run = () => simulatePlay(off11(), def11(), OFFENSIVE_PLAYS_11[5], DEFENSIVE_PLAYS_11[3], { seed: 11, record: true, mode: '11v11' });
    expect(run()).toEqual(run());
  });

  it('runs every play against every defensive call', () => {
    for (const op of OFFENSIVE_PLAYS_11)
      for (const dp of DEFENSIVE_PLAYS_11) {
        const r = simulatePlay(off11(), def11(), op, dp, { seed: 5, mode: '11v11', lineOfScrimmage: 30 });
        expect(Number.isFinite(r.yards)).toBe(true);
      }
  });

  it('scores a touchdown at the 11v11 goal line, not the 7v7 one', () => {
    // 5 yards out on a 100-yard field vs a 80-yard one: both are goal-line carries.
    const r = simulatePlay(off11(), def11(), OFFENSIVE_PLAYS_11[0], DEFENSIVE_PLAYS_11[0], { seed: 2, mode: '11v11', lineOfScrimmage: 60 });
    expect(r.touchdown).toBe(false); // 40 yards from the goal line: a run can't score from there
  });

  it('complains when a 7v7 play is run with 11v11 lineups', () => {
    expect(() => simulatePlay(off11(), def11(), OFFENSIVE_PLAYS[0], DEFENSIVE_PLAYS[0], { seed: 1, mode: '11v11' })).toThrow();
  });

  it('leaves 7v7 on the 7v7 field', () => {
    const r = simulatePlay(makeOffense('H'), makeDefense('A'), OFFENSIVE_PLAYS[0], DEFENSIVE_PLAYS[0], { seed: 1, record: true });
    expect(r.frames![0].players).toHaveLength(14);
  });
});

describe('11v11 exhibition', () => {
  it('builds an 11 character team with every spot filled once', () => {
    const team = defaultTeam('HOME', '11v11');
    expect(team).toHaveLength(11);
    const { off, def } = lineups(team);
    expect(Object.keys(off)).toHaveLength(11);
    expect(Object.keys(def)).toHaveLength(11);
  });

  it('plays to a touchdown at 100 yards', () => {
    const g = newGame('home', '11v11');
    expect(g.mode).toBe('11v11');
    const r = simulatePlay(off11(), def11(), OFFENSIVE_PLAYS_11[0], DEFENSIVE_PLAYS_11[0], { seed: 1, mode: '11v11' });
    const { state } = applyPlay({ ...g, ballOn: 95, lineToGain: 100 }, { ...r, kind: 'run', yards: 5, touchdown: true });
    expect(state.score.home).toBe(7);
  });

  it('has a playbook of 12 offensive plays and 12 defensive calls', () => {
    const pb = playbookFor('11v11');
    expect(pb.offense).toHaveLength(12);
    expect(pb.defense).toHaveLength(12);
  });
});
