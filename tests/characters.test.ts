import { describe, expect, it } from 'vitest';
import { STAT_KEYS } from '../src/sim';
import { CHARACTER_KINDS, HUMAN, kindOf, statsFor } from '../src/game/characters';
import { DEFAULT_CHARACTERS, DEFAULT_CHARACTERS_11, defaultTeam, lineups, setKind } from '../src/game/team';

describe('characters', () => {
  it('has unique ids and Human first with no adjustments', () => {
    expect(new Set(CHARACTER_KINDS.map((k) => k.id)).size).toBe(CHARACTER_KINDS.length);
    expect(CHARACTER_KINDS[0].id).toBe(HUMAN);
    expect(Object.keys(kindOf(HUMAN).mods)).toHaveLength(0);
  });

  it('balances every character: adjustments add up to zero', () => {
    for (const k of CHARACTER_KINDS) {
      const sum = Object.values(k.mods).reduce((a, b) => a + (b ?? 0), 0);
      expect(sum, k.name).toBe(0);
    }
  });

  it('unknown ids fall back to Human', () => {
    expect(kindOf('nobody').id).toBe(HUMAN);
    expect(kindOf(undefined).id).toBe(HUMAN);
  });

  it('applies adjustments to the spot defaults, kept within 0 to 100', () => {
    const base = DEFAULT_CHARACTERS[0].stats;
    const s = statsFor('brick', base);
    expect(s.strength).toBe(Math.min(100, base.strength + 16));
    expect(s.speed).toBe(base.speed - 14);
    for (const k of STAT_KEYS) expect(s[k]).toBeGreaterThanOrEqual(0);
    expect(statsFor('brick', { ...base, strength: 95 }).strength).toBe(100);
  });

  it('setKind puts a character in a spot and Human resets it', () => {
    const team = defaultTeam('HOME');
    expect(team.every((c) => c.kind === HUMAN)).toBe(true);
    team[3].stats.throw = 10; // a custom edit
    setKind(team, 3, 'astra');
    expect(team[3].kind).toBe('astra');
    expect(team[3].stats.throw).toBe(DEFAULT_CHARACTERS[3].stats.throw + 14);
    expect(lineups(team).off.QB.stats.throw).toBe(team[3].stats.throw);
    setKind(team, 3, HUMAN);
    expect(team[3].stats).toEqual(DEFAULT_CHARACTERS[3].stats);
  });

  it('works for 11v11 spots', () => {
    const team = defaultTeam('AWAY', '11v11');
    setKind(team, 10, 'bolt', '11v11');
    expect(team[10].stats.speed).toBe(Math.min(100, DEFAULT_CHARACTERS_11[10].stats.speed + 14));
  });
});
