/**
 * Insight test for running backs: compare backs with different stat/Insight mixes.
 *   npm run insight-test            (1000 carries per back per defense)
 */
import { findDefense, findOffense, makeDefense, makeOffense, runMatchup, Stats, withStats } from '../src/sim';

const N = Number(process.argv[2] ?? 1000);
const physical = (v: number): Partial<Stats> => ({ speed: v, acceleration: v, agility: v, strength: v, carrying: v });

const backs: { name: string; stats: Partial<Stats> }[] = [
  { name: 'Low stats (68), high Offensive Insight (95)', stats: { ...physical(68), offensiveInsight: 95 } },
  { name: 'Low stats (68), low Offensive Insight (15)', stats: { ...physical(68), offensiveInsight: 15 } },
  { name: 'Average stats (82), average Offensive Insight (65)', stats: { ...physical(82), offensiveInsight: 65 } },
  { name: 'High stats (92), high Offensive Insight (95)', stats: { ...physical(92), offensiveInsight: 95 } },
  { name: 'High stats (92), low Offensive Insight (15)', stats: { ...physical(92), offensiveInsight: 15 } },
];

for (const defId of ['cover-3', 'cover-1']) {
  console.log(`\nInside Run vs ${findDefense(defId).name}, ${N} carries each\n`);
  console.log('| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds |');
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const b of backs) {
    const offense = withStats(makeOffense('HOME'), ['RB'], b.stats);
    const s = runMatchup(offense, makeDefense('AWAY'), findOffense('inside-run'), findDefense(defId), N, 11).summary;
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    console.log(
      `| ${b.name} | ${s.avgYards.toFixed(1)} | ${s.medianYards} | ${s.p25Yards} to ${s.p75Yards} | ${s.stdDevYards.toFixed(1)} | ${pct(s.stuffRate)} | ${pct(s.successRate)} | ${pct(s.explosiveRate)} |`,
    );
  }
}
console.log('');
