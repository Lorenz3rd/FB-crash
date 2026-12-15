import { Rng } from './rng';
import {
  DEF_SLOTS,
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
  QB: { speed: 62, acceleration: 65, agility: 62, strength: 55, awareness: 75, offensiveInsight: 75, defensiveInsight: 35, throwPower: 80, throwAccuracy: 78, catching: 40, routeRunning: 30, carrying: 60, blocking: 30, blockShedding: 25, tackling: 25, coverage: 20 },
  RB: { speed: 82, acceleration: 84, agility: 82, strength: 65, awareness: 65, offensiveInsight: 65, defensiveInsight: 35, throwPower: 35, throwAccuracy: 30, catching: 62, routeRunning: 58, carrying: 78, blocking: 50, blockShedding: 35, tackling: 35, coverage: 30 },
  WR: { speed: 86, acceleration: 84, agility: 80, strength: 50, awareness: 65, offensiveInsight: 65, defensiveInsight: 35, throwPower: 35, throwAccuracy: 30, catching: 78, routeRunning: 76, carrying: 65, blocking: 40, blockShedding: 30, tackling: 30, coverage: 35 },
  OL: { speed: 45, acceleration: 55, agility: 45, strength: 82, awareness: 65, offensiveInsight: 60, defensiveInsight: 35, throwPower: 20, throwAccuracy: 20, catching: 25, routeRunning: 15, carrying: 40, blocking: 78, blockShedding: 45, tackling: 40, coverage: 15 },
  DL: { speed: 62, acceleration: 70, agility: 58, strength: 82, awareness: 62, offensiveInsight: 35, defensiveInsight: 60, throwPower: 20, throwAccuracy: 20, catching: 30, routeRunning: 15, carrying: 40, blocking: 40, blockShedding: 76, tackling: 72, coverage: 25 },
  LB: { speed: 74, acceleration: 76, agility: 70, strength: 70, awareness: 68, offensiveInsight: 35, defensiveInsight: 70, throwPower: 20, throwAccuracy: 20, catching: 50, routeRunning: 30, carrying: 50, blocking: 40, blockShedding: 64, tackling: 76, coverage: 60 },
  CB: { speed: 86, acceleration: 86, agility: 84, strength: 52, awareness: 65, offensiveInsight: 35, defensiveInsight: 65, throwPower: 20, throwAccuracy: 20, catching: 62, routeRunning: 40, carrying: 55, blocking: 30, blockShedding: 45, tackling: 60, coverage: 78 },
  S: { speed: 82, acceleration: 80, agility: 76, strength: 62, awareness: 72, offensiveInsight: 35, defensiveInsight: 72, throwPower: 20, throwAccuracy: 20, catching: 64, routeRunning: 35, carrying: 55, blocking: 35, blockShedding: 50, tackling: 70, coverage: 72 },
};

const OFF_POSITIONS: Record<OffSlot, Position> = { QB: 'QB', RB: 'RB', C: 'OL', LG: 'OL', RG: 'OL', X: 'WR', Z: 'WR' };
const DEF_POSITIONS: Record<DefSlot, Position> = { DL1: 'DL', DL2: 'DL', LB1: 'LB', LB2: 'LB', CB1: 'CB', CB2: 'CB', S: 'S' };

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

export function makeOffense(team: string, rng?: Rng, quality = 0, spread = 6): OffenseLineup {
  const lineup = {} as OffenseLineup;
  for (const slot of OFF_SLOTS) lineup[slot] = makeHumanoid(`${team}-${slot}`, OFF_POSITIONS[slot], rng, quality, spread);
  return lineup;
}

export function makeDefense(team: string, rng?: Rng, quality = 0, spread = 6): DefenseLineup {
  const lineup = {} as DefenseLineup;
  for (const slot of DEF_SLOTS) lineup[slot] = makeHumanoid(`${team}-${slot}`, DEF_POSITIONS[slot], rng, quality, spread);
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
