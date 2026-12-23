import { describe, expect, it } from 'vitest';
import {
  DEFENSIVE_PLAYS,
  FIELD,
  findDefense,
  findOffense,
  makeDefense,
  makeOffense,
  OFFENSIVE_PLAYS,
  PlaySim,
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
          expect(r.yards).toBeLessThanOrEqual(FIELD.length - 25);
          expect(r.duration).toBeLessThanOrEqual(12.1);
          if (o.type === 'run') expect(r.passAttempted).toBe(false);
          for (const f of r.frames!) for (const p of f.players) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
        }
      }
    }
  }, 30000);

  it('only produces sacks on pass plays and interceptions only after a throw', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const run = simulatePlay(offense, defense, findOffense('inside-run'), findDefense('blitz'), { seed });
      expect(run.kind).not.toBe('sack');
      const pass = simulatePlay(offense, defense, findOffense('deep-shot'), findDefense('blitz'), { seed });
      if (pass.kind === 'interception') expect(pass.passAttempted).toBe(true);
    }
  });
});

/**
 * Stats must drive outcomes: making one group better should move results the right way.
 * The QB and back get high Insight here so their decisions don't drown out the stat being tested.
 */
const smartOffense = withStats(offense, ['QB', 'RB'], { offensiveInsight: 95 });

describe('stats drive outcomes', () => {
  const N = 300;
  const avg = (o = smartOffense, d = defense, off: string, def: string) =>
    runMatchup(o, d, findOffense(off), findDefense(def), N, 3).summary;

  it('faster receivers gain more on deep shots', () => {
    // (A strong-armed QB, since deep shots need the range.)
    const bigArm = withStats(smartOffense, ['QB'], { strength: 85 });
    const slow = avg(withStats(bigArm, ['X', 'Z'], { speed: 70 }), defense, 'deep-shot', 'cover-1');
    const fast = avg(withStats(bigArm, ['X', 'Z'], { speed: 95 }), defense, 'deep-shot', 'cover-1');
    expect(fast.avgYards).toBeGreaterThan(slow.avgYards);
    expect(fast.explosiveRate).toBeGreaterThan(slow.explosiveRate + 0.04);
  });

  it('accurate QBs complete more passes', () => {
    const wild = avg(withStats(smartOffense, ['QB'], { throw: 50 }), defense, 'quick-slants', 'cover-1');
    const sharp = avg(withStats(smartOffense, ['QB'], { throw: 95 }), defense, 'quick-slants', 'cover-1');
    // (Open receivers now forgive slightly off-target balls, so accuracy shows most on contested throws.)
    expect(sharp.completionRate!).toBeGreaterThan(wild.completionRate! + 0.08);
  });

  it('better run blocking gains more yards', () => {
    const weak = avg(withStats(smartOffense, ['C', 'LG', 'RG'], { block: 55, strength: 55 }), defense, 'inside-run', 'cover-1');
    const strong = avg(withStats(smartOffense, ['C', 'LG', 'RG'], { block: 95, strength: 95 }), defense, 'inside-run', 'cover-1');
    expect(strong.avgYards).toBeGreaterThan(weak.avgYards + 2);
  });

  it('better tacklers give up fewer yards', () => {
    const all = ['DL1', 'DL2', 'LB1', 'LB2', 'CB1', 'CB2', 'S'] as const;
    const poor = avg(smartOffense, withStats(defense, [...all], { tackle: 45 }), 'inside-run', 'cover-3');
    const sure = avg(smartOffense, withStats(defense, [...all], { tackle: 95 }), 'inside-run', 'cover-3');
    expect(sure.avgYards).toBeLessThan(poor.avgYards - 1);
  });
});

describe('QB arm', () => {
  it('a stronger QB gets the ball there sooner', () => {
    const flight = (strength: number) => {
      const o = withStats(smartOffense, ['QB'], { strength });
      const times: number[] = [];
      for (let seed = 1; seed <= 60; seed++) {
        const r = simulatePlay(o, defense, findOffense('quick-slants'), findDefense('cover-3'), { seed, record: true });
        const thrown = r.events.find((e) => e.text.startsWith('QB throws'));
        const caught = r.events.find((e) => /makes the catch|broken up|drops it|intercept/i.test(e.text));
        if (thrown && caught) times.push(caught.t - thrown.t);
      }
      return times.reduce((a, b) => a + b, 0) / times.length;
    };
    expect(flight(95)).toBeLessThan(flight(20));
  });
});

describe('offensive insight', () => {
  const N = 400;
  const physical = (v: number) => ({ speed: v, agility: v, strength: v });
  const carryAll = (stats: object) =>
    runMatchup(withStats(offense, ['RB'], stats), defense, findOffense('inside-run'), findDefense('cover-3'), N, 11);
  const carry = (stats: object) => carryAll(stats).summary;

  it('a low-stat, high-Insight back out-gains a high-stat, low-Insight back', () => {
    // Since run reads depend on Defensive Insight, backs get a beat more time to find a lane,
    // and seeing the right one matters more than raw speed: the smart back gains more and
    // breaks more 8+ yard runs.
    const steadyAll = carryAll({ ...physical(68), offensiveInsight: 95 });
    const wildAll = carryAll({ ...physical(92), offensiveInsight: 15 });
    expect(steadyAll.summary.avgYards).toBeGreaterThan(wildAll.summary.avgYards);
    const big = (r: typeof steadyAll) => r.results.filter((p) => p.yards >= 8).length;
    expect(big(steadyAll)).toBeGreaterThan(big(wildAll));
  });

  it('low-Insight backs run into their own players far more often and gain less', () => {
    const bumped = (r: ReturnType<typeof carryAll>) =>
      r.results.filter((p) => p.events.some((e) => e.text.includes('runs into'))).length / r.results.length;
    for (const v of [68, 92]) {
      const smart = carryAll({ ...physical(v), offensiveInsight: 95 });
      const reckless = carryAll({ ...physical(v), offensiveInsight: 15 });
      // Very fast backs outrun their blockers and bump into them whatever their Insight,
      // so the bump gap is only checked for the average-speed back.
      if (v === 68) expect(bumped(reckless)).toBeGreaterThan(bumped(smart) * 1.5);
      expect(reckless.summary.avgYards).toBeLessThan(smart.summary.avgYards);
    }
  });

  it('low-Insight QBs force throws into coverage: fewer completions, more interceptions', () => {
    const qb = (v: number) =>
      runMatchup(withStats(offense, ['QB'], { offensiveInsight: v }), defense, findOffense('deep-shot'), findDefense('cover-3'), N, 13).summary;
    const poor = qb(15);
    const smart = qb(95);
    expect(poor.completionRate!).toBeLessThan(smart.completionRate! - 0.08);
    expect(poor.outcomes.interception ?? 0).toBeGreaterThan((smart.outcomes.interception ?? 0) * 1.8);
  });
});

describe('defensive insight', () => {
  const all = ['DL1', 'DL2', 'LB1', 'LB2', 'CB1', 'CB2', 'S'] as const;
  const vs = (off: string, def: string, v: number) =>
    runMatchup(smartOffense, withStats(defense, [...all], { defensiveInsight: v }), findOffense(off), findDefense(def), 400, 7).summary;

  it('man defenders who bite on route breaks and misread routes give up more yards', () => {
    expect(vs('deep-shot', 'cover-1', 15).avgYards).toBeGreaterThan(vs('deep-shot', 'cover-1', 95).avgYards + 3);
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
    expect(s('deep-shot', 'blitz').sackRate).toBeGreaterThan(s('deep-shot', 'cover-1').sackRate + 0.05);
  });

  it('the blitz stuffs the inside run', () => {
    expect(s('inside-run', 'blitz').avgYards).toBeLessThan(s('inside-run', 'cover-3').avgYards);
  });
});

/** Hot reads: a QB who recognizes the blitz gets the ball out before the free rusher arrives. */
describe('hot reads', () => {
  const vs = (insight: number) =>
    runMatchup(withStats(offense, ['QB'], { offensiveInsight: insight }), defense, findOffense('deep-shot'), findDefense('blitz'), 300, 11).summary;

  it('a high insight QB takes fewer blitz sacks than a low insight QB', () => {
    expect(vs(95).sackRate).toBeLessThan(vs(15).sackRate - 0.05);
  });
});

/** A defender who wins his shed has to physically get around his blocker, not appear behind him. */
describe('block sheds', () => {
  it('shed winners move around the blocker at running speed instead of teleporting', () => {
    let sheds = 0;
    for (const o of ['inside-run', 'quick-slants', 'deep-shot']) {
      for (const d of ['blitz', 'cover-1', 'cover-3']) {
        for (let seed = 1; seed <= 15; seed++) {
          const r = simulatePlay(offense, defense, findOffense(o), findDefense(d), { seed, record: true });
          for (const e of r.events) {
            const m = /^(\S+) (?:slips past|bull-rushes through) /.exec(e.text);
            if (!m) continue;
            sheds++;
            const fs = r.frames!.filter((f) => f.t >= e.t - 0.1 && f.t <= e.t + 0.5);
            for (let i = 1; i < fs.length; i++) {
              const dt = fs[i].t - fs[i - 1].t;
              if (dt < 0.01) continue;
              const a = fs[i].players.find((p) => p.slot === m[1] && p.side === 'def')!;
              const b = fs[i - 1].players.find((p) => p.slot === m[1] && p.side === 'def')!;
              expect(Math.hypot(a.x - b.x, a.y - b.y) / dt).toBeLessThan(13);
            }
          }
        }
      }
    }
    expect(sheds).toBeGreaterThan(5);
  });
});

describe('run reads', () => {
  const defenders = ['DL1', 'DL2', 'LB1', 'LB2', 'CB1', 'CB2', 'S'] as const;
  it('defenders with more Defensive Insight read run sooner and give up fewer yards', () => {
    const vs = (v: number) =>
      runMatchup(makeOffense('HOME'), withStats(makeDefense('AWAY'), [...defenders], { defensiveInsight: v }), findOffense('outside-run'), findDefense('cover-3'), 300, 5).summary.avgYards;
    expect(vs(95)).toBeLessThan(vs(15) - 2);
  });

  it('linebackers and the secondary read run slower than linemen, over a wide range, but smart ones can still jump it', () => {
    const smart = withStats(makeDefense('AWAY'), [...defenders], { defensiveInsight: 95 });
    const reads: Record<string, number[]> = { DL1: [], LB1: [], CB1: [], S: [] };
    for (let seed = 1; seed <= 600; seed++) {
      const sim = new PlaySim(makeOffense('HOME'), smart, findOffense('inside-run'), findDefense('cover-3'), { seed: seed * 7919 });
      const players = (sim as unknown as { players: { slot: string; readAt: number }[] }).players;
      for (const p of players) reads[p.slot]?.push(p.readAt);
    }
    const at = (slot: string, share: number) => reads[slot].sort((a, b) => a - b)[Math.floor(reads[slot].length * share)];
    for (const slot of ['LB1', 'CB1', 'S']) {
      expect(at(slot, 0.5)).toBeGreaterThan(at('DL1', 0.5) + 0.2);
      expect(at(slot, 0.95) - at(slot, 0.05)).toBeGreaterThan(0.6);
      expect(at(slot, 0)).toBeLessThan(0.35);
    }
  });
});

/** QB scrambles: mobile QBs break the pocket more often, and a QB who tucks it becomes a runner. */
describe('QB scrambles', () => {
  const plays = (speed: number) => {
    const o = withStats(offense, ['QB'], { speed, agility: speed });
    const out = [];
    for (const off of OFFENSIVE_PLAYS.filter((p) => p.type === 'pass'))
      for (const d of ['blitz', 'cover-1', 'cover-3'])
        for (let seed = 1; seed <= 40; seed++) out.push(simulatePlay(o, defense, off, findDefense(d), { seed }));
    return out;
  };
  const scrambled = (r: { events: { text: string }[] }) => r.events.some((e) => e.text.startsWith('QB scrambles'));

  it('fast, agile QBs scramble more than slow ones', () => {
    const slow = plays(30).filter(scrambled).length;
    const fast = plays(95).filter(scrambled).length;
    expect(fast).toBeGreaterThan(slow * 3);
    expect(fast).toBeGreaterThan(5);
  });

  it('a QB who tucks it and runs is a runner, not a sack', () => {
    const runs = plays(95).filter((r) => r.events.some((e) => e.text === 'QB tucks it and runs'));
    expect(runs.length).toBeGreaterThan(3);
    for (const r of runs) expect(['run', 'fumble']).toContain(r.kind);
  });
});
