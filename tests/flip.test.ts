import { describe, expect, it } from 'vitest';
import { FIELD, FIELD_11, flipPlay, OFFENSIVE_PLAYS, OFFENSIVE_PLAYS_11, DEFENSIVE_PLAYS } from '../src/sim';

describe('flipPlay', () => {
  const sets: [string, number, any[]][] = [
    ['7v7 offense', FIELD.width, OFFENSIVE_PLAYS],
    ['11v11 offense', FIELD_11.width, OFFENSIVE_PLAYS_11],
    ['defense', FIELD.width, DEFENSIVE_PLAYS],
  ];
  for (const [name, width, plays] of sets) {
    it(`${name}: flipping twice gives back the original`, () => {
      for (const p of plays) expect(flipPlay(flipPlay(p, width), width)).toEqual(p);
    });
  }
  it('mirrors the formation and swaps the receivers', () => {
    const p = OFFENSIVE_PLAYS.find((x) => x.id === 'deep-shot')!;
    const f = flipPlay(p, FIELD.width);
    expect(f.formation.X.y).toBe(FIELD.width - p.formation.Z.y);
    expect(f.routes!.Z).toEqual(p.routes!.X);
    expect(f.reads!.X).toBe(p.reads!.Z);
  });
});
