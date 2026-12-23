/**
 * Measure how much each of the nine stats changes results for each position, to calibrate the
 * position rating weights in src/sim/ratings.ts.
 *   npm run position-impact [playsPerCombo]
 *
 * For a position group, one stat at a time is moved from -20 to +20 around the position's
 * template while everything else stays at template. The offense runs every offensive play
 * against three defensive calls. The score for a play is yards, minus 8 for a turnover (offense
 * view); defensive positions are scored from the defense's side (negated).
 */
import {
  DEFENSIVE_PLAYS,
  DefenseLineup,
  OFFENSIVE_PLAYS,
  OffenseLineup,
  PlayResult,
  Position,
  STAT_KEYS,
  StatKey,
  Stats,
  makeDefense,
  makeOffense,
  simulatePlay,
  withStats,
  POSITION_TEMPLATES,
} from '../src/sim';

const N = Number(process.argv[2] ?? 40);
const SWING = 20;
const DEFENSES = ['cover-1', 'cover-3', 'blitz'].map((id) => DEFENSIVE_PLAYS.find((p) => p.id === id)!);

const GROUPS: { position: Position; side: 'off' | 'def'; slots: string[] }[] = [
  { position: 'QB', side: 'off', slots: ['QB'] },
  { position: 'RB', side: 'off', slots: ['RB'] },
  { position: 'WR', side: 'off', slots: ['X', 'Z'] },
  { position: 'OL', side: 'off', slots: ['C', 'LG', 'RG'] },
  { position: 'DL', side: 'def', slots: ['DL1', 'DL2'] },
  { position: 'LB', side: 'def', slots: ['LB1', 'LB2'] },
  { position: 'CB', side: 'def', slots: ['CB1', 'CB2'] },
  { position: 'S', side: 'def', slots: ['S'] },
];

const score = (r: PlayResult) => r.yards - (r.turnover ? 8 : 0);

function mean(off: OffenseLineup, def: DefenseLineup): number {
  let total = 0;
  let n = 0;
  for (const op of OFFENSIVE_PLAYS) {
    for (const dp of DEFENSES) {
      for (let i = 0; i < N; i++) {
        total += score(simulatePlay(off, def, op, dp, { seed: 100003 + i * 7919 + n }));
        n++;
      }
    }
  }
  return total / n;
}

const clamp = (v: number) => Math.max(1, Math.min(99, v));
const result: Record<string, Record<string, number>> = {};
for (const g of GROUPS) {
  const t = POSITION_TEMPLATES[g.position];
  result[g.position] = {};
  for (const stat of STAT_KEYS) {
    const at = (v: number) => {
      const change: Partial<Stats> = { [stat]: clamp(v) };
      const off = makeOffense('H');
      const def = makeDefense('A');
      return g.side === 'off'
        ? mean(withStats(off, g.slots as never[], change), def)
        : -mean(off, withStats(def, g.slots as never[], change));
    };
    result[g.position][stat] = at(t[stat as StatKey] + SWING) - at(t[stat as StatKey] - SWING);
  }
}
console.log(JSON.stringify(result, null, 1));
