import { describe, expect, it } from 'vitest';
import { defaultTeam, lineups, swapPositions } from '../src/game/team';

describe('swapPositions', () => {
  it('swaps two offensive spots and leaves the defense alone', () => {
    const t = defaultTeam('H');
    const qb = t.find((c) => c.off === 'QB')!;
    const x = t.find((c) => c.off === 'X')!;
    expect(swapPositions(t, 'off', 'QB', 'X')).toBe(true);
    expect(qb.off).toBe('X');
    expect(x.off).toBe('QB');
    expect(qb.def).toBe('LB2');
    expect(lineups(t).off.QB.id).toBe(x.id);
  });
  it('lets a QB play DL', () => {
    const t = defaultTeam('H');
    const qb = t.find((c) => c.off === 'QB')!;
    swapPositions(t, 'def', 'LB2', 'DL1');
    expect(qb.def).toBe('DL1');
    expect(lineups(t).def.DL1.id).toBe(qb.id);
    expect(new Set(t.map((c) => c.def)).size).toBe(7);
  });
  it('rejects same or unknown spots', () => {
    const t = defaultTeam('H');
    expect(swapPositions(t, 'off', 'QB', 'QB')).toBe(false);
    expect(swapPositions(t, 'off', 'QB', 'TE')).toBe(false);
  });
});
