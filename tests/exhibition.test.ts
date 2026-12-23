import { describe, expect, it } from 'vitest';
import { KickResult, PlayResult } from '../src/sim';
import { applyKick, applyPlay, clockText, cpuKick, ExState, newGame, other, winner } from '../src/game/exhibition';

const play = (kind: PlayResult['kind'], yards: number, opts: Partial<PlayResult> = {}): PlayResult =>
  ({ kind, yards, touchdown: false, turnover: kind === 'interception' || kind === 'fumble', duration: 6, snapT: 1, ...opts }) as PlayResult;

const kick = (kind: KickResult['kind'], outcome: KickResult['outcome'], endX: number, opts: Partial<KickResult> = {}): KickResult =>
  ({ kind, outcome, endX, distance: 40, returnYards: 0, touchdown: false, clock: 5, ...opts }) as KickResult;

/** After an opening kickoff touchback: 1st and 10 at the receiver's 20, clock untouched. */
const started = (first: 'home' | 'away' = 'home', minutes = 2): ExState =>
  applyKick(newGame(first, '7v7', minutes), kick('kickoff', 'touchback', 80, { clock: 0 })).state;

describe('exhibition (timed game)', () => {
  it('opens with a kickoff to the toss winner', () => {
    const g = newGame('away', '7v7', 3);
    expect(g).toMatchObject({ phase: 'kickoff', offense: 'home', ballOn: 24, clock: 180 });
    const k = applyKick(g, kick('kickoff', 'returned', 55, { returnYards: 20, clock: 4 }));
    expect(k.state).toMatchObject({ phase: 'scrimmage', offense: 'away', ballOn: 25, down: 1, lineToGain: 35, clock: 176 });
    expect(() => applyPlay(g, play('run', 3))).toThrow();
    expect(() => applyKick(g, kick('punt', 'downed', 50))).toThrow();
    expect(() => applyKick(k.state, kick('kickoff', 'touchback', 80))).toThrow();
  });

  it('stops the clock after every play and charges one game second per simulated second', () => {
    const g = started();
    const a = applyPlay(g, play('incomplete', 0)).state;
    const b = applyPlay(g, play('run', 5)).state;
    expect(a.clock).toBe(g.clock - 5);
    expect(b.clock).toBe(g.clock - 5);
  });

  it('ends the quarter on the play that uses up the clock, and the game after Q4', () => {
    let g = started('home', 1);
    g = { ...g, clock: 4 };
    const r = applyPlay(g, play('run', 2));
    expect(r.outcome.quarterEnded).toBe(1);
    expect(r.state.quarter).toBe(2);
    expect(r.state.clock).toBe(60);
    expect(r.state.ballOn).toBe(g.ballOn + 2);
    expect(r.state.down).toBe(2);
    const q4 = applyPlay({ ...r.state, quarter: 4, clock: 4 }, play('run', 1));
    expect(q4.state.over).toBe(true);
    expect(() => applyPlay(q4.state, play('run', 1))).toThrow();
  });

  it('kicks off the second half to the team that kicked off the game', () => {
    const g = { ...started('home'), quarter: 2, clock: 4 };
    const r = applyPlay(g, play('run', 1)).state;
    expect(r.quarter).toBe(3);
    expect(r.phase).toBe('kickoff');
    expect(r.offense).toBe('home'); // kicking to the team that kicked off the game
  });

  it('gives the ball to the defense where an interception ends', () => {
    const g = { ...started(), ballOn: 30 };
    const r = applyPlay(g, play('interception', 0, { endX: 50 }));
    expect(r.state.offense).toBe(other(g.offense));
    expect(r.state.ballOn).toBe(30);
    expect(r.state.phase).toBe('scrimmage');
  });

  it('spots a fumble where the play ended', () => {
    const g = { ...started(), ballOn: 40 };
    const r = applyPlay(g, play('fumble', 5, { endX: 45 }));
    expect(r.state.ballOn).toBe(35);
    expect(r.state.down).toBe(1);
  });

  it('turns it over on downs at the spot', () => {
    let g: ExState = { ...started(), ballOn: 50, down: 4, lineToGain: 60 };
    const r = applyPlay(g, play('run', 3));
    expect(r.outcome.change).toBe('turnover');
    expect(r.state.offense).toBe(other(g.offense));
    expect(r.state.ballOn).toBe(27);
  });

  it('scores 7 on a touchdown, then the scorer kicks off', () => {
    const g = { ...started(), ballOn: 75 };
    const r = applyPlay(g, play('run', 6, { touchdown: true }));
    expect(r.state.score[g.offense]).toBe(7);
    expect(r.state.phase).toBe('kickoff');
    expect(r.state.offense).toBe(g.offense);
    expect(r.state.scoring).toHaveLength(1);
  });

  it('gives 2 points and a free kick on a safety', () => {
    const g = { ...started(), ballOn: 3 };
    const r = applyPlay(g, play('sack', -5));
    expect(r.state.score[other(g.offense)]).toBe(2);
    expect(r.state).toMatchObject({ phase: 'kickoff', offense: g.offense });
  });

  it('scores a touchdown for the defense on a fumble lost in the end zone', () => {
    const g = { ...started(), ballOn: 3 };
    const r = applyPlay(g, play('fumble', -5, { endX: -2 }));
    expect(r.state.score[other(g.offense)]).toBe(7);
    expect(r.state).toMatchObject({ phase: 'kickoff', offense: other(g.offense) });
  });

  it('gives the ball away where a punt ends, or at the 20 on a touchback', () => {
    const g: ExState = { ...started(), ballOn: 30, down: 4, lineToGain: 40 };
    expect(applyKick(g, kick('punt', 'returned', 62)).state).toMatchObject({ offense: 'away', ballOn: 18, down: 1, lineToGain: 28, clock: g.clock - 5 });
    expect(applyKick(g, kick('punt', 'downed', 78)).state.ballOn).toBe(2);
    expect(applyKick(g, kick('punt', 'touchback', 80)).state.ballOn).toBe(20);
  });

  it('puts a kickoff out of bounds at the 28 (35% of the field)', () => {
    expect(applyKick(newGame('home'), kick('kickoff', 'outOfBounds', 70)).state.ballOn).toBe(28);
  });

  it('scores 7 for a return touchdown, then that team kicks off', () => {
    const r = applyKick(newGame('home'), kick('kickoff', 'returned', 0, { touchdown: true }));
    expect(r.state.score.home).toBe(7);
    expect(r.state).toMatchObject({ phase: 'kickoff', offense: 'home' });
  });

  it('scores 3 on a field goal; a miss gives the ball up at the spot of the kick', () => {
    const g = { ...started(), ballOn: 50, down: 4 };
    const good = applyKick(g, kick('fieldgoal', 'good', 43)).state;
    expect(good.score.home).toBe(3);
    expect(good).toMatchObject({ phase: 'kickoff', offense: 'home' });
    expect(applyKick(g, kick('fieldgoal', 'missed', 43)).state).toMatchObject({ offense: 'away', ballOn: 37 });
    // From close in, the other team gets at least its 20.
    expect(applyKick({ ...g, ballOn: 75 }, kick('fieldgoal', 'blocked', 68)).state.ballOn).toBe(20);
  });

  it('has the CPU kick when it makes sense', () => {
    const g: ExState = { ...started(), down: 4, ballOn: 25, lineToGain: 35 };
    expect(cpuKick(g, 0)).toBe('punt');
    expect(cpuKick({ ...g, down: 3 }, 0)).toBe(null);
    expect(cpuKick({ ...g, ballOn: 60, lineToGain: 68 }, 0.8)).toBe('fieldgoal');
    expect(cpuKick({ ...g, ballOn: 60, lineToGain: 68 }, 0.1)).toBe(null);
    expect(cpuKick({ ...g, ballOn: 60, lineToGain: 61 }, 0.8)).toBe(null);
    // Losing late, it doesn't punt; with seconds left in the half, it kicks on any down.
    expect(cpuKick({ ...g, quarter: 4, clock: 20, score: { home: 0, away: 7 } }, 0)).toBe(null);
    expect(cpuKick({ ...g, down: 1, ballOn: 60, quarter: 2, clock: 4 }, 0.8)).toBe('fieldgoal');
  });

  it('reports the winner and formats the clock', () => {
    const g = { ...started(), over: true, score: { home: 7, away: 7 } };
    expect(winner(g)).toBe('tie');
    expect(winner({ ...g, score: { home: 9, away: 7 } })).toBe('home');
    expect(clockText(125)).toBe('2:05');
  });
});
