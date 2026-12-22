import { describe, expect, it } from 'vitest';
import { BODY, makeDefense, makeOffense, OFFENSIVE_PLAYS, DEFENSIVE_PLAYS, simulatePlay } from '../src/sim';
import { buildOf, HUMAN, widthOf } from '../src/game/characters';

describe('character widths', () => {
  it('Human is the standard width; builds and height widen or narrow it', () => {
    expect(widthOf(HUMAN)).toBe(BODY.width);
    expect(buildOf(HUMAN)).toBe(1);
    expect(widthOf('bowser')).toBeGreaterThan(1.5);
    expect(widthOf('peach')).toBeLessThan(0.8);
  });

  it('a player without a width plays exactly like one with the standard width', () => {
    const off = makeOffense('A');
    const def = makeDefense('B');
    const std = Object.fromEntries(Object.entries(def).map(([k, p]) => [k, { ...p, width: BODY.width }])) as typeof def;
    const a = simulatePlay(off, def, OFFENSIVE_PLAYS[0], DEFENSIVE_PLAYS[0], { seed: 7 });
    const b = simulatePlay(off, std, OFFENSIVE_PLAYS[0], DEFENSIVE_PLAYS[0], { seed: 7 });
    expect(b.events).toEqual(a.events);
  });

  it('wide players line up further off the ball', () => {
    const off = makeOffense('A');
    const def = makeDefense('B');
    const wide = Object.fromEntries(Object.entries(def).map(([k, p]) => [k, { ...p, width: 1.6 }])) as typeof def;
    const first = (r: ReturnType<typeof simulatePlay>, id: string) => r.frames![0].players.find((p) => p.id === id)!.x;
    const a = simulatePlay(off, def, OFFENSIVE_PLAYS[0], DEFENSIVE_PLAYS[0], { seed: 3, record: true });
    const b = simulatePlay(off, wide, OFFENSIVE_PLAYS[0], DEFENSIVE_PLAYS[0], { seed: 3, record: true });
    expect(first(b, def.DL1.id)).toBeGreaterThan(first(a, def.DL1.id));
  });
});
