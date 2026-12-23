import { describe, expect, it } from 'vitest';
import { PlayResult } from '../src/sim';
import { applyPlay, clockText, cpuShouldPunt, ExState, kickoff, newGame, punt, winner } from '../src/game/exhibition';

const play = (kind: PlayResult['kind'], yards: number, opts: Partial<PlayResult> = {}): PlayResult =>
  ({ kind, yards, touchdown: false, turnover: kind === 'interception' || kind === 'fumble', duration: 6, snapT: 1, ...opts }) as PlayResult;

const started = (first: 'home' | 'away' = 'home', minutes = 2): ExState => kickoff(newGame(first, '7v7', minutes), 7).state;

describe('exhibition (timed game)', () => {
  it('opens with a kickoff to the toss winner', () => {
    const g = newGame('away', '7v7', 3);
    expect(g.phase).toBe('kickoff');
    expect(g.kicker).toBe('home');
    expect(g.clock).toBe(180);
    const k = kickoff(g, 1);
    expect(k.state.phase).toBe('scrimmage');
    expect(k.state.offense).toBe('away');
    expect(k.state.ballOn).toBeGreaterThanOrEqual(1);
    expect(() => applyPlay(g, play('run', 3))).toThrow();
  });

  it('kickoffs are deterministic for a seed', () => {
    expect(kickoff(newGame('home'), 5).state).toEqual(kickoff(newGame('home'), 5).state);
  });

  it('stops the clock after every play and only charges the play itself', () => {
    const g = started();
    const a = applyPlay(g, play('incomplete', 0)).state;
    const b = applyPlay(g, play('run', 5)).state;
    expect(a.clock).toBe(g.clock - 10);
    expect(b.clock).toBe(g.clock - 10);
  });

  it('ends the quarter on the play that uses up the clock, and the game after Q4', () => {
    let g = started('home', 1);
    g = { ...g, clock: 5 };
    const r = applyPlay(g, play('run', 2));
    expect(r.outcome.quarterEnded).toBe(1);
    expect(r.state.quarter).toBe(2);
    expect(r.state.clock).toBe(60);
    expect(r.state.ballOn).toBe(g.ballOn + 2);
    expect(r.state.down).toBe(2);
    const q4 = applyPlay({ ...r.state, quarter: 4, clock: 5 }, play('run', 1));
    expect(q4.state.over).toBe(true);
    expect(() => applyPlay(q4.state, play('run', 1))).toThrow();
  });

  it('kicks off the second half to the team that kicked off the game', () => {
    const g = { ...started('home'), quarter: 2, clock: 4 };
    const r = applyPlay(g, play('run', 1)).state;
    expect(r.quarter).toBe(3);
    expect(r.phase).toBe('kickoff');
    expect(r.kicker).toBe('home');
    expect(kickoff(r, 3).state.offense).toBe('away');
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
    expect(r.state.kicker).toBe(g.offense);
    expect(r.state.scoring).toHaveLength(1);
    expect(kickoff(r.state, 9).state.offense).not.toBe(g.offense);
  });

  it('gives 2 points and a free kick on a safety', () => {
    const g = { ...started(), ballOn: 3 };
    const r = applyPlay(g, play('sack', -5));
    expect(r.state.score[other(g.offense)]).toBe(2);
    expect(r.state.kicker).toBe(g.offense);
  });

  it('punts to the other team', () => {
    const g = { ...started(), ballOn: 30, down: 4, lineToGain: 40 };
    const p = punt(g, 4);
    expect(p.state.offense).toBe(other(g.offense));
    expect(p.state.down).toBe(1);
    expect(p.state.ballOn).toBeGreaterThanOrEqual(1);
    expect(p.state.clock).toBe(g.clock - 5);
    expect(punt(g, 4).state).toEqual(p.state);
  });

  it('punts into the end zone for a touchback at the 20', () => {
    const p = punt({ ...started(), ballOn: 70, down: 4 }, 2);
    expect(p.outcome.touchback).toBe(true);
    expect(p.state.ballOn).toBe(20);
  });

  it('the CPU punts on 4th and long from its own half but goes for it near the goal line', () => {
    const g = started();
    expect(cpuShouldPunt({ ...g, down: 4, ballOn: 25, lineToGain: 35 })).toBe(true);
    expect(cpuShouldPunt({ ...g, down: 4, ballOn: 60, lineToGain: 70 })).toBe(false);
    expect(cpuShouldPunt({ ...g, down: 3, ballOn: 25, lineToGain: 35 })).toBe(false);
  });

  it('reports the winner and formats the clock', () => {
    const g = { ...started(), over: true, score: { home: 7, away: 7 } };
    expect(winner(g)).toBe('tie');
    expect(winner({ ...g, score: { home: 9, away: 7 } })).toBe('home');
    expect(clockText(125)).toBe('2:05');
  });
});

import { other } from '../src/game/exhibition';
