import { describe, expect, it } from 'vitest';
import { STAT_KEYS } from '../src/sim';
import { CATEGORIES, categoryOf, CHARACTER_KINDS, HUMAN, HUMAN_HEIGHT, heightText, initials, kindOf, statsFor } from '../src/game/characters';
import { DEFAULT_CHARACTERS, DEFAULT_CHARACTERS_11, defaultTeam, lineups, setKind } from '../src/game/team';

describe('characters', () => {
  it('has unique ids, Human first with no stats of its own', () => {
    expect(new Set(CHARACTER_KINDS.map((k) => k.id)).size).toBe(CHARACTER_KINDS.length);
    expect(CHARACTER_KINDS[0].id).toBe(HUMAN);
    expect(kindOf(HUMAN).stats).toBeUndefined();
    expect(kindOf(HUMAN).height).toBe(HUMAN_HEIGHT);
  });

  it('every other character has all nine stats within 0 to 100', () => {
    for (const k of CHARACTER_KINDS.slice(1)) {
      for (const s of STAT_KEYS) {
        expect(k.stats?.[s], `${k.name} ${s}`).toBeGreaterThanOrEqual(0);
        expect(k.stats![s]).toBeLessThanOrEqual(100);
      }
      expect(k.height).toBeGreaterThan(24);
    }
  });

  it('characters in a category have a best position on both sides of the ball', () => {
    const sorted = CHARACTER_KINDS.filter((k) => k.category);
    for (const c of CATEGORIES) expect(sorted.some((k) => k.category === c.id), c.label).toBe(true);
    for (const k of CHARACTER_KINDS) expect(!!k.best, k.name).toBe(!!k.category);
    expect(kindOf('peach')).toMatchObject({ category: 'intellect', best: { off: 'RB', def: 'CB' } });
    expect(categoryOf(kindOf('bowser'))?.label).toBe('Strength');
    expect(categoryOf(kindOf(HUMAN))).toBeUndefined();
  });

  it('unknown ids fall back to Human', () => {
    expect(kindOf('nobody').id).toBe(HUMAN);
    expect(kindOf(undefined).id).toBe(HUMAN);
  });

  it('a character plays with their own stats; Human with the spot defaults', () => {
    const base = DEFAULT_CHARACTERS[0].stats;
    expect(statsFor('mario', base)).toEqual(kindOf('mario').stats);
    expect(statsFor(HUMAN, base)).toEqual(base);
  });

  it('setKind puts a character in a spot and Human resets it', () => {
    const team = defaultTeam('HOME');
    expect(team.every((c) => c.kind === HUMAN)).toBe(true);
    team[3].stats.throw = 10; // a custom edit
    setKind(team, 3, 'zelda');
    expect(team[3].kind).toBe('zelda');
    expect(team[3].stats.throw).toBe(65);
    expect(lineups(team).off.QB.stats.throw).toBe(65);
    team[3].stats.throw = 1; // editing the team must not change the character
    expect(kindOf('zelda').stats!.throw).toBe(65);
    setKind(team, 3, HUMAN);
    expect(team[3].stats).toEqual(DEFAULT_CHARACTERS[3].stats);
  });

  it('works for 11v11 spots', () => {
    const team = defaultTeam('AWAY', '11v11');
    setKind(team, 10, 'sonic', '11v11');
    expect(team[10].stats.speed).toBe(100);
    setKind(team, 10, HUMAN, '11v11');
    expect(team[10].stats).toEqual(DEFAULT_CHARACTERS_11[10].stats);
  });

  it('formats heights and initials', () => {
    expect(heightText(71)).toBe(`5' 11"`);
    expect(initials('Donkey Kong')).toBe('DK');
    expect(initials('Bowser Jr.')).toBe('BJ');
    expect(initials('King K. Rool')).toBe('KK');
    expect(initials('Mario')).toBe('M');
  });
});

it('every character has a head drawing', async () => {
  const { portraitSvg } = await import('../web/portraits');
  for (const k of CHARACTER_KINDS) expect(portraitSvg(k.id), k.name).toContain('<svg');
});
