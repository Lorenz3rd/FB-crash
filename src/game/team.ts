/**
 * A team is seven characters who play both ways: each one has one offensive spot and
 * one defensive spot, and one set of stats used on both sides of the ball.
 *
 * Default pairing:
 *   RG = DL1, C = DL2, LG = LB1, QB = LB2, WR1 (X) = CB1, WR2 (Z) = CB2, RB = S
 */
import { DefenseLineup, DefSlot, OffenseLineup, OffSlot, PlayerDef, Position, Stats } from '../sim';

export interface Character {
  /** Unique within the game, e.g. "HOME-QB". The part before the last "-" is the team. */
  id: string;
  name: string;
  off: OffSlot;
  def: DefSlot;
  stats: Stats;
}

/** Seven characters, one for each offensive spot and each defensive spot. */
export type Team = Character[];

const OFF_POSITION: Record<OffSlot, Position> = { QB: 'QB', RB: 'RB', C: 'OL', LG: 'OL', RG: 'OL', X: 'WR', Z: 'WR' };
const DEF_POSITION: Record<DefSlot, Position> = { DL1: 'DL', DL2: 'DL', LB1: 'LB', LB2: 'LB', CB1: 'CB', CB2: 'CB', S: 'S' };

/**
 * The seven default characters. Insight, throw and block come from the offensive
 * position's template, defensive insight and tackle from the defensive one, and
 * strength, speed, agility and catch are the average of the two.
 */
export const DEFAULT_CHARACTERS: readonly Omit<Character, 'id'>[] = [
  { name: 'Right guard / D-line 1', off: 'RG', def: 'DL1', stats: { offensiveInsight: 60, defensiveInsight: 60, strength: 82, speed: 54, agility: 53, catch: 28, throw: 20, tackle: 72, block: 78 } },
  { name: 'Center / D-line 2', off: 'C', def: 'DL2', stats: { offensiveInsight: 60, defensiveInsight: 60, strength: 82, speed: 54, agility: 53, catch: 28, throw: 20, tackle: 72, block: 78 } },
  { name: 'Left guard / Linebacker 1', off: 'LG', def: 'LB1', stats: { offensiveInsight: 60, defensiveInsight: 70, strength: 76, speed: 60, agility: 58, catch: 38, throw: 20, tackle: 76, block: 78 } },
  { name: 'Quarterback / Linebacker 2', off: 'QB', def: 'LB2', stats: { offensiveInsight: 75, defensiveInsight: 70, strength: 63, speed: 68, agility: 66, catch: 45, throw: 79, tackle: 76, block: 30 } },
  { name: 'Receiver 1 / Corner 1', off: 'X', def: 'CB1', stats: { offensiveInsight: 65, defensiveInsight: 65, strength: 51, speed: 86, agility: 82, catch: 72, throw: 30, tackle: 60, block: 40 } },
  { name: 'Receiver 2 / Corner 2', off: 'Z', def: 'CB2', stats: { offensiveInsight: 65, defensiveInsight: 65, strength: 51, speed: 86, agility: 82, catch: 72, throw: 30, tackle: 60, block: 40 } },
  { name: 'Running back / Safety', off: 'RB', def: 'S', stats: { offensiveInsight: 65, defensiveInsight: 72, strength: 64, speed: 82, agility: 79, catch: 64, throw: 30, tackle: 70, block: 50 } },
];

/** A fresh copy of the default team. `team` prefixes every id, e.g. "HOME". */
export function defaultTeam(team: string): Team {
  return DEFAULT_CHARACTERS.map((c) => ({ ...c, id: `${team}-${c.off}`, stats: { ...c.stats } }));
}

const asPlayer = (c: Character, position: Position): PlayerDef => ({ id: c.id, name: c.name, position, stats: c.stats });

/** The team's offensive and defensive lineups for the simulation. */
export function lineups(team: Team): { off: OffenseLineup; def: DefenseLineup } {
  const off = {} as OffenseLineup;
  const def = {} as DefenseLineup;
  for (const c of team) {
    off[c.off] = asPlayer(c, OFF_POSITION[c.off]);
    def[c.def] = asPlayer(c, DEF_POSITION[c.def]);
  }
  return { off, def };
}
