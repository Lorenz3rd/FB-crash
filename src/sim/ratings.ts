import { AnyDefSlot, AnyOffSlot, Position, StatKey, Stats, STAT_KEYS } from './types';

/**
 * Position ratings: one weighted blend of the nine stats per position, giving a 0-100 score for
 * how well a character fits that position. Each row's weights add to 1, so a character with
 * every stat at 100 rates 100 and one with every stat at 0 rates 0. These are for display,
 * drafting and team-building; the simulation reads stats through attributes.ts, not these.
 *
 * Calibration: every position except TE is an even blend of (a) a role-based guess and (b) the
 * measured effect of each stat on play results in the sim (`npm run position-impact`, raw numbers
 * in docs/position-impact.json), rounded to 0.05. TE is not measured (it only exists in 11v11) and
 * stays a role-based hybrid. Re-run the script and re-blend if the engine changes a lot.
 */
export const POSITION_WEIGHTS: Record<Position, Partial<Record<StatKey, number>>> = {
  // Reads and arm first; a little legs, size and hands for scrambling and handling the snap.
  QB: { throw: 0.35, offensiveInsight: 0.35, speed: 0.1, agility: 0.1, strength: 0.05, catch: 0.05 },
  // Speed and cuts to find holes, strength to break tackles, vision, hands out of the backfield.
  RB: { speed: 0.25, agility: 0.25, offensiveInsight: 0.25, strength: 0.15, catch: 0.05, block: 0.05 },
  // Hands and speed to win downfield, agility for route breaks, insight for finding soft spots.
  WR: { speed: 0.35, catch: 0.25, agility: 0.15, offensiveInsight: 0.1, strength: 0.1, block: 0.05 },
  // Hybrid: hands, but also a blocker.
  TE: { block: 0.25, strength: 0.25, catch: 0.2, offensiveInsight: 0.1, speed: 0.1, agility: 0.1 },
  // Winning at the line: block, then strength.
  OL: { strength: 0.4, block: 0.35, offensiveInsight: 0.15, agility: 0.05, speed: 0.05 },
  // Beat blocks and finish: tackle and strength, with block (getting off blocks) and a motor.
  DL: { strength: 0.25, tackle: 0.25, defensiveInsight: 0.15, speed: 0.15, agility: 0.1, block: 0.1 },
  // Do-it-all: tackle and reads, with range and enough size to take on blockers.
  LB: { defensiveInsight: 0.3, speed: 0.25, tackle: 0.2, strength: 0.1, agility: 0.1, block: 0.05 },
  // Mirror receivers: speed and agility, then reads and hands for interceptions.
  CB: { speed: 0.3, defensiveInsight: 0.25, agility: 0.2, catch: 0.1, tackle: 0.1, strength: 0.05 },
  // Last line: reads and range, tackling and ball skills.
  S: { defensiveInsight: 0.35, speed: 0.25, catch: 0.15, agility: 0.1, tackle: 0.1, strength: 0.05 },
};

export const POSITIONS = Object.keys(POSITION_WEIGHTS) as Position[];

/** 0-100 rating of a set of stats at one position. */
export function positionRating(stats: Stats, position: Position): number {
  const w = POSITION_WEIGHTS[position];
  let total = 0;
  for (const k of STAT_KEYS) total += (stats[k] ?? 0) * (w[k] ?? 0);
  return Math.max(0, Math.min(100, total));
}

/** Every position's rating for one character, rounded to whole numbers. */
export function allPositionRatings(stats: Stats): Record<Position, number> {
  const out = {} as Record<Position, number>;
  for (const p of POSITIONS) out[p] = Math.round(positionRating(stats, p));
  return out;
}

/** The position a character rates highest at (ties go to the earlier position in POSITIONS). */
export function bestPosition(stats: Stats): Position {
  return POSITIONS.reduce((best, p) => (positionRating(stats, p) > positionRating(stats, best) ? p : best));
}

/** Lineup slot to the position whose rating applies. */
export const SLOT_POSITION: Record<AnyOffSlot | AnyDefSlot, Position> = {
  QB: 'QB', RB: 'RB', C: 'OL', LG: 'OL', RG: 'OL', LT: 'OL', RT: 'OL',
  X: 'WR', Z: 'WR', Y: 'WR', TE: 'TE',
  DL1: 'DL', DL2: 'DL', DL3: 'DL', DL4: 'DL',
  LB1: 'LB', LB2: 'LB', LB3: 'LB',
  CB1: 'CB', CB2: 'CB', S: 'S', S2: 'S',
};
