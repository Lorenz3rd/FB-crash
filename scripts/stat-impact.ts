/**
 * Show that individual stats drive results: run the same matchup with one
 * group of players made weak, then strong, and compare.
 *   npm run stat-impact
 */
import {
  DefenseLineup,
  findDefense,
  findOffense,
  makeDefense,
  makeOffense,
  OffenseLineup,
  runMatchup,
  Stats,
  withStats,
} from '../src/sim';

const N = Number(process.argv[2] ?? 400);

interface Experiment {
  label: string;
  offense: string;
  defense: string;
  metric: 'avgYards' | 'completionRate' | 'sackRate' | 'successRate' | 'explosiveRate' | 'stuffRate' | 'turnoverRate';
  apply: (o: OffenseLineup, d: DefenseLineup, level: 'low' | 'high') => [OffenseLineup, DefenseLineup];
}

const lvl = (level: 'low' | 'high', low: number, high: number) => (level === 'low' ? low : high);
const set = (level: 'low' | 'high', keys: (keyof Stats)[], low: number, high: number): Partial<Stats> =>
  Object.fromEntries(keys.map((k) => [k, lvl(level, low, high)]));

const experiments: Experiment[] = [
  {
    label: 'Receiver speed (X, Z: 70 vs 95)',
    offense: 'deep-shot', defense: 'cover-1', metric: 'avgYards',
    apply: (o, d, l) => [withStats(o, ['X', 'Z'], set(l, ['speed'], 70, 95)), d],
  },
  {
    label: 'QB Throw (50 vs 95)',
    offense: 'quick-slants', defense: 'cover-1', metric: 'completionRate',
    apply: (o, d, l) => [withStats(o, ['QB'], set(l, ['throw'], 50, 95)), d],
  },
  {
    label: 'Corner coverage (CB1, CB2 agility, catch: 55 vs 95)',
    offense: 'quick-slants', defense: 'cover-1', metric: 'completionRate',
    apply: (o, d, l) => [o, withStats(d, ['CB1', 'CB2'], set(l, ['agility', 'catch'], 55, 95))],
  },
  {
    label: 'Running back elusiveness (speed, agility, strength: 60 vs 95)',
    offense: 'inside-run', defense: 'cover-3', metric: 'avgYards',
    apply: (o, d, l) => [withStats(o, ['RB'], set(l, ['agility', 'strength', 'speed'], 60, 95)), d],
  },
  {
    label: 'Running back Offensive Insight (15 vs 95)',
    offense: 'inside-run', defense: 'cover-3', metric: 'stuffRate',
    apply: (o, d, l) => [withStats(o, ['RB'], set(l, ['offensiveInsight'], 15, 95)), d],
  },
  {
    label: 'QB Offensive Insight (15 vs 95)',
    offense: 'quick-slants', defense: 'cover-1', metric: 'completionRate',
    apply: (o, d, l) => [withStats(o, ['QB'], set(l, ['offensiveInsight'], 15, 95)), d],
  },
  {
    label: 'Defensive Insight, all defenders (15 vs 95)',
    offense: 'quick-slants', defense: 'cover-1', metric: 'completionRate',
    apply: (o, d, l) => [o, withStats(d, ['DL1', 'DL2', 'LB1', 'LB2', 'CB1', 'CB2', 'S'], set(l, ['defensiveInsight'], 15, 95))],
  },
  {
    label: 'O-line run blocking (block, strength: 55 vs 95)',
    offense: 'inside-run', defense: 'cover-1', metric: 'avgYards',
    apply: (o, d, l) => [withStats(o, ['C', 'LG', 'RG'], set(l, ['block', 'strength'], 55, 95)), d],
  },
  {
    label: 'Blitzing linebackers (LB1, LB2 speed: 60 vs 95)',
    offense: 'deep-shot', defense: 'blitz', metric: 'sackRate',
    apply: (o, d, l) => [o, withStats(d, ['LB1', 'LB2'], set(l, ['speed'], 60, 95))],
  },
  {
    label: 'D-line vs the run (strength, agility, tackle: 55 vs 95)',
    offense: 'inside-run', defense: 'cover-3', metric: 'avgYards',
    apply: (o, d, l) => [o, withStats(d, ['DL1', 'DL2'], set(l, ['strength', 'agility', 'tackle'], 55, 95))],
  },
  {
    label: 'D-line pass rush (strength, agility, tackle: 55 vs 95)',
    offense: 'deep-shot', defense: 'cover-3', metric: 'sackRate',
    apply: (o, d, l) => [o, withStats(d, ['DL1', 'DL2'], set(l, ['strength', 'agility', 'tackle'], 55, 95))],
  },
  {
    label: 'Defensive tackling (all defenders, tackle: 45 vs 95)',
    offense: 'inside-run', defense: 'cover-3', metric: 'avgYards',
    apply: (o, d, l) => [o, withStats(d, ['DL1', 'DL2', 'LB1', 'LB2', 'CB1', 'CB2', 'S'], set(l, ['tackle'], 45, 95))],
  },
];

const fmt = (metric: Experiment['metric'], v: number | null) =>
  v === null ? '-' : metric === 'avgYards' ? `${v.toFixed(1)} yds` : `${Math.round(v * 100)}%`;

console.log(`\nStat impact (${N} plays per row)\n`);
console.log('| Stat change | Matchup | Measure | Low | High |');
console.log('| --- | --- | --- | --- | --- |');
for (const e of experiments) {
  const out: string[] = [];
  for (const level of ['low', 'high'] as const) {
    const [o, d] = e.apply(makeOffense('HOME'), makeDefense('AWAY'), level);
    const { summary } = runMatchup(o, d, findOffense(e.offense), findDefense(e.defense), N, 7);
    out.push(fmt(e.metric, summary[e.metric]));
  }
  console.log(`| ${e.label} | ${e.offense} vs ${e.defense} | ${e.metric} | ${out[0]} | ${out[1]} |`);
}
console.log('');
