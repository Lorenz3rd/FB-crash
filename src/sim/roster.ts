import { Rng } from './rng';
import {
  AnyDefSlot,
  AnyOffSlot,
  DEF_SLOTS,
  DEF_SLOTS_11,
  GameMode,
  OFF_SLOTS_11,
  DefenseLineup,
  DefSlot,
  OFF_SLOTS,
  OffenseLineup,
  OffSlot,
  PlayerDef,
  Position,
  StatKey,
  Stats,
} from './types';

/** Average stats for a generic humanoid at each position. */
export const POSITION_TEMPLATES: Record<Position, Stats> = {
  QB: { offensiveInsight: 75, defensiveInsight: 35, strength: 55, speed: 62, agility: 62, catch: 40, throw: 79, tackle: 25, block: 30 },
  RB: { offensiveInsight: 65, defensiveInsight: 35, strength: 65, speed: 82, agility: 82, catch: 62, throw: 30, tackle: 35, block: 50 },
  WR: { offensiveInsight: 65, defensiveInsight: 35, strength: 50, speed: 86, agility: 80, catch: 78, throw: 30, tackle: 30, block: 40 },
  TE: { offensiveInsight: 62, defensiveInsight: 35, strength: 72, speed: 66, agility: 60, catch: 66, throw: 20, tackle: 40, block: 68 },
  OL: { offensiveInsight: 60, defensiveInsight: 35, strength: 82, speed: 45, agility: 45, catch: 25, throw: 20, tackle: 40, block: 78 },
  DL: { offensiveInsight: 35, defensiveInsight: 60, strength: 82, speed: 62, agility: 60, catch: 30, throw: 20, tackle: 72, block: 70 },
  LB: { offensiveInsight: 35, defensiveInsight: 70, strength: 70, speed: 74, agility: 70, catch: 50, throw: 20, tackle: 76, block: 58 },
  CB: { offensiveInsight: 35, defensiveInsight: 65, strength: 52, speed: 86, agility: 84, catch: 66, throw: 20, tackle: 60, block: 38 },
  S: { offensiveInsight: 35, defensiveInsight: 72, strength: 62, speed: 82, agility: 76, catch: 66, throw: 20, tackle: 70, block: 40 },
};

export const OFF_POSITIONS: Record<AnyOffSlot, Position> = { QB: 'QB', RB: 'RB', C: 'OL', LG: 'OL', RG: 'OL', LT: 'OL', RT: 'OL', TE: 'TE', X: 'WR', Z: 'WR', Y: 'WR' };
export const DEF_POSITIONS: Record<AnyDefSlot, Position> = { DL1: 'DL', DL2: 'DL', DL3: 'DL', DL4: 'DL', LB1: 'LB', LB2: 'LB', LB3: 'LB', CB1: 'CB', CB2: 'CB', S: 'S', S2: 'S' };

const clampStat = (v: number) => Math.max(1, Math.min(99, Math.round(v)));

/**
 * Make a generic humanoid. `quality` shifts every stat up or down (e.g. +10 for
 * a star), `spread` is how much each stat randomly varies around the template.
 */
export function makeHumanoid(id: string, position: Position, rng?: Rng, quality = 0, spread = 6): PlayerDef {
  const base = POSITION_TEMPLATES[position];
  const stats = {} as Stats;
  for (const key of Object.keys(base) as StatKey[]) {
    const noise = rng ? rng.normal(0, spread) : 0;
    stats[key] = clampStat(base[key] + quality + noise);
  }
  return { id, name: `${id} (${position})`, position, stats };
}

export function makeOffense(team: string, rng?: Rng, quality = 0, spread = 6, mode: GameMode = '7v7'): OffenseLineup {
  const lineup = {} as OffenseLineup;
  for (const slot of mode === '11v11' ? OFF_SLOTS_11 : OFF_SLOTS) lineup[slot] = makeHumanoid(`${team}-${slot}`, OFF_POSITIONS[slot], rng, quality, spread);
  return lineup;
}

export function makeDefense(team: string, rng?: Rng, quality = 0, spread = 6, mode: GameMode = '7v7'): DefenseLineup {
  const lineup = {} as DefenseLineup;
  for (const slot of mode === '11v11' ? DEF_SLOTS_11 : DEF_SLOTS) lineup[slot] = makeHumanoid(`${team}-${slot}`, DEF_POSITIONS[slot], rng, quality, spread);
  return lineup;
}

/** Return a copy of the lineup with some stats overridden on the given slots. */
export function withStats<L extends Record<string, PlayerDef>>(
  lineup: L,
  slots: (keyof L)[],
  changes: Partial<Stats>,
): L {
  const copy = { ...lineup };
  for (const slot of slots) {
    const p = copy[slot];
    copy[slot] = { ...p, stats: { ...p.stats, ...changes } } as L[keyof L];
  }
  return copy;
}
