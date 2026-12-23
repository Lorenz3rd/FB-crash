import { describe, expect, it } from 'vitest';
import { DEF_SLOTS, OFF_SLOTS, PlayResult, simulatePlay } from '../src/sim';
import { defaultTeam, lineups } from '../src/game/team';
import { applyPlay, downAndDistance, newGame, spotName, winner, GameState } from '../src/game/quickcrash';
import { GAME_DEFENSE, GAME_OFFENSE } from '../src/game/playbook';

const play = (kind: PlayResult['kind'], yards: number, touchdown = false): PlayResult =>
  ({ kind, yards, touchdown, turnover: kind === 'interception' || kind === 'fumble' }) as PlayResult;

const run = (s: GameState, ...plays: PlayResult[]) => plays.reduce((st, p) => applyPlay(st, p).state, s);

describe('quick crash rules', () => {
  it('starts at the 20, 1st and 10, with the toss winner on offense', () => {
    const g = newGame('away');
    expect(g.offense).toBe('away');
    expect(g.ballOn).toBe(20);
    expect(downAndDistance(g)).toBe('1st & 10');
    expect(spotName(g.ballOn)).toBe('Own 20');
  });

  it('moves the chains every 10 yards and counts downs', () => {
    let g = run(newGame('home'), play('run', 4));
    expect(downAndDistance(g)).toBe('2nd & 6');
    g = run(g, play('incomplete', 0));
    expect(downAndDistance(g)).toBe('3rd & 6');
    const r = applyPlay(g, play('complete', 7));
    expect(r.outcome.firstDown).toBe(true);
    expect(downAndDistance(r.state)).toBe('1st & 10');
    expect(r.state.ballOn).toBe(31);
    expect(r.state.lineToGain).toBe(41);
  });

  it('turns it over on downs after a failed 4th down, and the other team starts at its 20', () => {
    const g = run(newGame('home'), play('run', 2), play('run', 2), play('run', 2), play('run', 2));
    expect(g.offense).toBe('away');
    expect(g.ballOn).toBe(20);
    expect(g.drive).toBe(1);
    expect(g.drives[0]).toMatchObject({ offense: 'home', end: 'downs', plays: 4, points: 0, yards: 8 });
  });

  it('scores 7 for a touchdown and ends the drive on a turnover', () => {
    let g = run(newGame('home'), play('complete', 60, true));
    expect(g.score.home).toBe(7);
    expect(g.offense).toBe('away');
    g = run(g, play('interception', 0));
    expect(g.offense).toBe('home');
    expect(g.drives.map((d) => d.end)).toEqual(['touchdown', 'interception']);
  });

  it('gives the defense 2 for a safety', () => {
    const g = run(newGame('home'), play('sack', -21));
    expect(g.score.away).toBe(2);
    expect(g.drives[0].end).toBe('safety');
  });

  it('goal to go inside the 10', () => {
    const g = run(newGame('home'), play('run', 55));
    expect(g.ballOn).toBe(75);
    expect(downAndDistance(g)).toBe('1st & Goal');
  });

  it('ends after two drives each and names the winner', () => {
    const g = run(newGame('home'), play('fumble', 0), play('complete', 60, true), play('fumble', 0), play('fumble', 0));
    expect(g.over).toBe(true);
    expect(g.drives.map((d) => d.offense)).toEqual(['home', 'away', 'home', 'away']);
    expect(winner(g)).toBe('away');
    expect(() => applyPlay(g, play('run', 1))).toThrow();
  });

  it('plays a whole game with the real simulation', () => {
    const teams = { home: lineups(defaultTeam('H')), away: lineups(defaultTeam('A')) };
    let g = newGame('home');
    let n = 0;
    while (!g.over && n < 200) {
      const offPlay = GAME_OFFENSE[n % 12];
      const defPlay = GAME_DEFENSE[(n * 5) % 12];
      const def = g.offense === 'home' ? teams.away.def : teams.home.def;
      const r = simulatePlay(teams[g.offense].off, def, offPlay, defPlay, { seed: n + 1, lineOfScrimmage: g.ballOn });
      g = applyPlay(g, r).state;
      n++;
    }
    expect(g.over).toBe(true);
    expect(g.drives).toHaveLength(4);
  });
});

describe('game playbook', () => {
  it('has 12 offensive and 12 defensive calls with unique ids', () => {
    expect(GAME_OFFENSE).toHaveLength(12);
    expect(GAME_DEFENSE).toHaveLength(12);
    expect(new Set(GAME_OFFENSE.map((p) => p.id)).size).toBe(12);
    expect(new Set(GAME_DEFENSE.map((p) => p.id)).size).toBe(12);
  });
});

describe('two-way team', () => {
  it('has seven characters who fill every offensive and defensive spot', () => {
    const team = defaultTeam('HOME');
    expect(team).toHaveLength(7);
    const { off, def } = lineups(team);
    expect(Object.keys(off).sort()).toEqual([...OFF_SLOTS].sort());
    expect(Object.keys(def).sort()).toEqual([...DEF_SLOTS].sort());
  });

  it('pairs RG-DL1, C-DL2, LG-LB1, QB-LB2, X-CB1, Z-CB2, RB-S with shared stats', () => {
    const team = defaultTeam('HOME');
    const { off, def } = lineups(team);
    const pairs = { RG: 'DL1', C: 'DL2', LG: 'LB1', QB: 'LB2', X: 'CB1', Z: 'CB2', RB: 'S' } as const;
    for (const [o, d] of Object.entries(pairs) as [keyof typeof pairs, (typeof pairs)[keyof typeof pairs]][]) {
      expect(off[o].id).toBe(def[d].id);
      expect(off[o].stats).toBe(def[d].stats);
    }
    team[3].stats.throw = 99;
    expect(lineups(team).off.QB.stats.throw).toBe(99);
    expect(defaultTeam('HOME')[3].stats.throw).toBe(79);
  });
});
