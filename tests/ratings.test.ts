import { describe, expect, it } from 'vitest';
import { POSITIONS, POSITION_WEIGHTS, STAT_KEYS, Stats, allPositionRatings, bestPosition, positionRating } from '../src/sim';

const flat = (v: number): Stats => Object.fromEntries(STAT_KEYS.map((k) => [k, v])) as Stats;

describe('position ratings', () => {
  it('weights add to 1 for every position', () => {
    for (const p of POSITIONS) {
      const sum = Object.values(POSITION_WEIGHTS[p]).reduce((a, b) => a + (b ?? 0), 0);
      expect(sum).toBeCloseTo(1, 9);
    }
  });

  it('rates 0 to 100', () => {
    for (const p of POSITIONS) {
      expect(positionRating(flat(0), p)).toBe(0);
      expect(positionRating(flat(100), p)).toBeCloseTo(100, 9);
    }
  });

  it('QB cares most about throw and offensive insight', () => {
    const arm: Stats = { ...flat(30), throw: 95, offensiveInsight: 90 };
    expect(bestPosition(arm)).toBe('QB');
    expect(positionRating(arm, 'QB')).toBeGreaterThan(positionRating({ ...arm, speed: 100, strength: 100 }, 'QB') - 15);
    expect(positionRating({ ...arm, throw: 30 }, 'QB')).toBeLessThan(positionRating(arm, 'QB') - 20);
  });

  it('archetypes land at their own position', () => {
    expect(bestPosition({ ...flat(30), block: 95, strength: 90 })).toBe('OL');
    expect(bestPosition({ ...flat(30), speed: 95, agility: 90, defensiveInsight: 80 })).toBe('CB');
    expect(bestPosition({ ...flat(30), catch: 95, speed: 90, agility: 80 })).toBe('WR');
    expect(allPositionRatings(flat(50)).LB).toBe(50);
  });
});
