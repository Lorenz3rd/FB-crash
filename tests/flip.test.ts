import { playbookFor } from '../src/game/playbook';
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
  it('keeps players on their sides: a Z jet sweep becomes an X jet sweep', () => {
    const p = playbookFor('7v7').offense.find((x) => x.id === 'jet-sweep')!;
    const f = flipPlay(p, FIELD.width);
    expect(p.carrier).toBe('Z');
    expect(f.carrier).toBe('X');
    expect(f.formation.X.y).toBe(p.formation.X.y);
    expect(f.formation.LG.y).toBe(p.formation.LG.y);
  });
  it('keeps defenders on their sides', () => {
    for (const p of DEFENSIVE_PLAYS) {
      const f = flipPlay(p, FIELD.width);
      for (const g of [['CB1', 'CB2'], ['DL1', 'DL2'], ['LB1', 'LB2']] as const) {
        const [a, b] = g;
        if (p.alignment[a]?.y === undefined || p.alignment[b]?.y === undefined) continue;
        expect(Math.sign(f.alignment[a].y! - f.alignment[b].y!)).toBe(Math.sign(p.alignment[a].y! - p.alignment[b].y!));
      }
    }
  });
});
