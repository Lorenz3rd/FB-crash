import { describe, expect, it } from 'vitest';
import {
  DEFENSIVE_PLAYS,
  findDefense,
  findOffense,
  makeDefense,
  makeOffense,
  OFFENSIVE_PLAYS,
  runMatchup,
  simulatePlay,
  withStats,
} from '../src/sim';

const offense = makeOffense('HOME');
const defense = makeDefense('AWAY');

describe('simulatePlay', () => {
  it('is deterministic for a given seed', () => {
    const a = simulatePlay(offense, defense, findOffense('quick-slants'), findDefense('cover-3'), { seed: 42, record: true });
    const b = simulatePlay(offense, defense, findOffense('quick-slants'), findDefense('cover-3'), { seed: 42, record: true });
    expect(a).toEqual(b);
  });

  it('runs every matchup to a sane result', () => {
    for (const o of OFFENSIVE_PLAYS) {
      for (const d of DEFENSIVE_PLAYS) {
        for (let seed = 1; seed <= 60; seed++) {
          const r = simulatePlay(offense, defense, o, d, { seed, record: true });
          expect(Number.isFinite(r.yards)).toBe(true);
          expect(r.yards).toBeGreaterThanOrEqual(-25);
          expect(r.yards).toBeLessThanOrEqual(75);
          expect(r.duration).toBeLessThanOrEqual(12.1);
          if (o.type === 'run') expect(r.passAttempted).toBe(false);
          for (const f of r.frames!) for (const p of f.players) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
        }
      }
    }
  });

  it('only produces sacks on pass plays and interceptions only after a throw', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const run = simulatePlay(offense, defense, findOffense('inside-run'), findDefense('blitz'), { seed });
      expect(run.kind).not.toBe('sack');
      const pass = simulatePlay(offense, defense, findOffense('deep-shot'), findDefense('blitz'), { seed });
      if (pass.kind === 'interception') expect(pass.passAttempted).toBe(true);
    }
  });
});

/** Stats must drive outcomes: making one group better should move results the right way. */
describe('stats drive outcomes', () => {
  const N = 300;
  const avg = (o = offense, d = defense, off: string, def: string) =>
    runMatchup(o, d, findOffense(off), findDefense(def), N, 3).summary;

  it('faster receivers gain more on deep shots', () => {
    const slow = avg(withStats(offense, ['X', 'Z'], { speed: 70, acceleration: 70 }), defense, 'deep-shot', 'cover-1');
    const fast = avg(withStats(offense, ['X', 'Z'], { speed: 95, acceleration: 95 }), defense, 'deep-shot', 'cover-1');
    expect(fast.avgYards).toBeGreaterThan(slow.avgYards + 3);
  });

  it('accurate QBs complete more passes', () => {
    const wild = avg(withStats(offense, ['QB'], { throwAccuracy: 50 }), defense, 'quick-slants', 'cover-1');
    const sharp = avg(withStats(offense, ['QB'], { throwAccuracy: 95 }), defense, 'quick-slants', 'cover-1');
    expect(sharp.completionRate!).toBeGreaterThan(wild.completionRate! + 0.1);
  });

  it('better run blocking gains more yards', () => {
    const weak = avg(withStats(offense, ['C', 'LG', 'RG'], { blocking: 55, strength: 55 }), defense, 'inside-run', 'cover-1');
    const strong = avg(withStats(offense, ['C', 'LG', 'RG'], { blocking: 95, strength: 95 }), defense, 'inside-run', 'cover-1');
    expect(strong.avgYards).toBeGreaterThan(weak.avgYards + 2);
  });

  it('better tacklers give up fewer yards', () => {
    const all = ['DL1', 'DL2', 'LB1', 'LB2', 'CB1', 'CB2', 'S'] as const;
    const poor = avg(offense, withStats(defense, [...all], { tackling: 45 }), 'inside-run', 'cover-3');
    const sure = avg(offense, withStats(defense, [...all], { tackling: 95 }), 'inside-run', 'cover-3');
    expect(sure.avgYards).toBeLessThan(poor.avgYards - 2);
  });
});

describe('offensive insight', () => {
  const N = 400;
  const physical = (v: number) => ({ speed: v, acceleration: v, agility: v, strength: v, carrying: v });
  const carry = (stats: object) =>
    runMatchup(withStats(offense, ['RB'], stats), defense, findOffense('inside-run'), findDefense('cover-3'), N, 11).summary;

  it('a low-stat, high-Insight back is more consistent than a high-stat, low-Insight back', () => {
    const steady = carry({ ...physical(68), offensiveInsight: 95 });
    const wild = carry({ ...physical(92), offensiveInsight: 15 });
    expect(steady.stdDevYards).toBeLessThan(wild.stdDevYards / 2);
    expect(steady.p75Yards - steady.p25Yards).toBeLessThan(wild.p75Yards - wild.p25Yards);
    expect(wild.explosiveRate).toBeGreaterThan(steady.explosiveRate);
  });

  it('low-Insight backs run into defenders early more often', () => {
    for (const v of [68, 92]) {
      const smart = carry({ ...physical(v), offensiveInsight: 95 });
      const reckless = carry({ ...physical(v), offensiveInsight: 15 });
      expect(reckless.stuffRate).toBeGreaterThan(smart.stuffRate + 0.04);
    }
  });
});

describe('defensive insight', () => {
  const all = ['DL1', 'DL2', 'LB1', 'LB2', 'CB1', 'CB2', 'S'] as const;
  const vs = (off: string, def: string, v: number) =>
    runMatchup(offense, withStats(defense, [...all], { defensiveInsight: v }), findOffense(off), findDefense(def), 400, 7).summary;

  it('man defenders who bite on route breaks give up more completions', () => {
    expect(vs('quick-slants', 'cover-1', 15).completionRate!).toBeGreaterThan(vs('quick-slants', 'cover-1', 95).completionRate! + 0.05);
  });

  it('defenders with bad chase angles give up more yards on runs', () => {
    expect(vs('inside-run', 'cover-3', 15).avgYards).toBeGreaterThan(vs('inside-run', 'cover-3', 95).avgYards);
  });
});

/** Play calls should matter: each defense should be good against something and bad against something. */
describe('play calls matter', () => {
  const N = 300;
  const s = (off: string, def: string) => runMatchup(offense, defense, findOffense(off), findDefense(def), N, 5).summary;

  it('cover 3 takes away the deep shot compared to cover 1', () => {
    expect(s('deep-shot', 'cover-3').explosiveRate).toBeLessThan(s('deep-shot', 'cover-1').explosiveRate);
  });

  it('the blitz gets more sacks on deep drops than a 2-man rush', () => {
    expect(s('deep-shot', 'blitz').sackRate).toBeGreaterThan(s('deep-shot', 'cover-1').sackRate + 0.1);
  });

  it('the blitz stuffs the inside run', () => {
    expect(s('inside-run', 'blitz').avgYards).toBeLessThan(s('inside-run', 'cover-3').avgYards);
  });
});
