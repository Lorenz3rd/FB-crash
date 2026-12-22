/**
 * A team is seven characters who play both ways: each one has one offensive spot and
 * one defensive spot, and one set of stats used on both sides of the ball.
 *
 * Default pairing:
 *   RG = DL1, C = DL2, LG = LB1, QB = LB2, WR1 (X) = CB1, WR2 (Z) = CB2, RB = S
 */
import { HUMAN, kindOf, statsFor, widthOf } from './characters';
import { AnyDefSlot, AnyOffSlot, DEF_POSITIONS, DefenseLineup, GameMode, OFF_POSITIONS, OffenseLineup, PlayerDef, POSITION_TEMPLATES, Position, Stats } from '../sim';

export interface Character {
  /** Unique within the game, e.g. "HOME-QB". The part before the last "-" is the team. */
  id: string;
  name: string;
  off: AnyOffSlot;
  def: AnyDefSlot;
  stats: Stats;
  /** Which character plays this spot (src/game/characters.ts). Missing means Human. */
  kind?: string;
}

/** One character per offensive spot and per defensive spot: seven in 7v7, eleven in 11v11. */
export type Team = Character[];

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

/**
 * The eleven default characters for 11v11, built the same way as the seven above from
 * the position templates. Pairing:
 *   LG = DL1, C = DL2, LT = DL3, RG = DL4, RT = LB3, TE = LB1, QB = LB2,
 *   X = CB1, Z = CB2, Y (slot receiver) = S2, RB = S
 */
const PAIRS_11: readonly [string, AnyOffSlot, AnyDefSlot][] = [
  ['Left guard / D-line 1', 'LG', 'DL1'],
  ['Center / D-line 2', 'C', 'DL2'],
  ['Left tackle / D-line 3', 'LT', 'DL3'],
  ['Right guard / D-line 4', 'RG', 'DL4'],
  ['Right tackle / Linebacker 3', 'RT', 'LB3'],
  ['Tight end / Linebacker 1', 'TE', 'LB1'],
  ['Quarterback / Linebacker 2', 'QB', 'LB2'],
  ['Receiver 1 / Corner 1', 'X', 'CB1'],
  ['Receiver 2 / Corner 2', 'Z', 'CB2'],
  ['Slot receiver / Safety 2', 'Y', 'S2'],
  ['Running back / Safety', 'RB', 'S'],
];

function blend(off: Position, def: Position): Stats {
  const o = POSITION_TEMPLATES[off];
  const d = POSITION_TEMPLATES[def];
  const avg = (k: keyof Stats) => Math.round((o[k] + d[k]) / 2);
  return {
    offensiveInsight: o.offensiveInsight,
    defensiveInsight: d.defensiveInsight,
    strength: avg('strength'),
    speed: avg('speed'),
    agility: avg('agility'),
    catch: avg('catch'),
    throw: o.throw,
    tackle: d.tackle,
    block: o.block,
  };
}

export const DEFAULT_CHARACTERS_11: readonly Omit<Character, 'id'>[] = PAIRS_11.map(([name, off, def]) => ({
  name,
  off,
  def,
  stats: blend(OFF_POSITIONS[off], DEF_POSITIONS[def]),
}));

/** A fresh copy of the default team. `team` prefixes every id, e.g. "HOME". */
export function defaultTeam(team: string, mode: GameMode = '7v7'): Team {
  return (mode === '11v11' ? DEFAULT_CHARACTERS_11 : DEFAULT_CHARACTERS).map((c) => ({ ...c, id: `${team}-${c.off}`, stats: { ...c.stats }, kind: HUMAN }));
}

const asPlayer = (c: Character, position: Position): PlayerDef => ({ id: c.id, name: c.name, position, stats: c.stats, width: widthOf(c.kind ?? HUMAN) });

/** The team's offensive and defensive lineups for the simulation. */
export function lineups(team: Team): { off: OffenseLineup; def: DefenseLineup } {
  const off = {} as OffenseLineup;
  const def = {} as DefenseLineup;
  for (const c of team) {
    (off as Record<string, PlayerDef>)[c.off] = asPlayer(c, OFF_POSITIONS[c.off]);
    (def as Record<string, PlayerDef>)[c.def] = asPlayer(c, DEF_POSITIONS[c.def]);
  }
  return { off, def };
}

/**
 * Put a character in one spot of the team: the spot gets that character's stats, built
 * from the spot's default stats. Picking Human (the default) resets the spot.
 */
export function setKind(team: Team, index: number, kindId: string, mode: GameMode = '7v7'): void {
  const c = team[index];
  const base = (mode === '11v11' ? DEFAULT_CHARACTERS_11 : DEFAULT_CHARACTERS)[index];
  if (!c || !base) return;
  c.kind = kindOf(kindId).id;
  c.stats = statsFor(c.kind, base.stats);
}

/**
 * Swap who plays two spots on one side of the ball: both offensive spots (e.g. QB and X) or
 * both defensive spots (e.g. DL1 and LB2). Each character keeps their stats and their spot
 * on the other side of the ball. Returns false if either spot is missing or they are the same.
 */
export function swapPositions(team: Team, side: 'off' | 'def', a: string, b: string): boolean {
  if (a === b) return false;
  const ca = team.find((c) => c[side] === a);
  const cb = team.find((c) => c[side] === b);
  if (!ca || !cb) return false;
  (ca as { off: string; def: string })[side] = b;
  (cb as { off: string; def: string })[side] = a;
  return true;
}
