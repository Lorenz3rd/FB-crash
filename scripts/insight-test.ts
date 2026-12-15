/**
 * Insight tests: running backs and quarterbacks with different Offensive Insight.
 *   npm run insight-test            (1000 plays per row)
 */
import { findDefense, findOffense, makeDefense, makeOffense, runMatchup, Stats, withStats } from '../src/sim';

const N = Number(process.argv[2] ?? 1000);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const physical = (v: number): Partial<Stats> => ({ speed: v, acceleration: v, agility: v, strength: v, carrying: v });

const backs: { name: string; stats: Partial<Stats> }[] = [
  { name: 'Low stats (68), high Offensive Insight (95)', stats: { ...physical(68), offensiveInsight: 95 } },
  { name: 'Low stats (68), low Offensive Insight (15)', stats: { ...physical(68), offensiveInsight: 15 } },
  { name: 'Average stats (82), average Offensive Insight (65)', stats: { ...physical(82), offensiveInsight: 65 } },
  { name: 'High stats (92), high Offensive Insight (95)', stats: { ...physical(92), offensiveInsight: 95 } },
  { name: 'High stats (92), low Offensive Insight (15)', stats: { ...physical(92), offensiveInsight: 15 } },
];

console.log(`\n## Running backs: Inside Run vs Cover 3 Zone, ${N} carries each\n`);
console.log('| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds | Runs into a teammate | Defenders hit/missed per carry |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const b of backs) {
  const offense = withStats(makeOffense('HOME'), ['RB'], b.stats);
  const { summary: s, results } = runMatchup(offense, makeDefense('AWAY'), findOffense('inside-run'), findDefense('cover-3'), N, 11);
  const bumped = results.filter((r) => r.events.some((e) => e.text.includes('runs into'))).length / N;
  const contacts = results.reduce((a, r) => a + r.brokenTackles + (r.kind === 'run' ? 1 : 0), 0) / N;
  console.log(
    `| ${b.name} | ${s.avgYards.toFixed(1)} | ${s.medianYards} | ${s.p25Yards} to ${s.p75Yards} | ${s.stdDevYards.toFixed(1)} | ${pct(s.stuffRate)} | ${pct(s.successRate)} | ${pct(s.explosiveRate)} | ${pct(bumped)} | ${contacts.toFixed(2)} |`,
  );
}

console.log(`\n## Quarterbacks, ${N} plays each\n`);
console.log('| QB Offensive Insight | Matchup | Forced into coverage | Completion % | Interception % | Avg yds |');
console.log('| --- | --- | --- | --- | --- | --- |');
for (const [off, def] of [
  ['quick-slants', 'cover-1'],
  ['quick-slants', 'cover-3'],
  ['deep-shot', 'cover-1'],
  ['deep-shot', 'cover-3'],
]) {
  for (const v of [15, 50, 95]) {
    const offense = withStats(makeOffense('HOME'), ['QB'], { offensiveInsight: v });
    const { summary: s, results } = runMatchup(offense, makeDefense('AWAY'), findOffense(off), findDefense(def), N, 13);
    const forced = results.filter((r) => r.events.some((e) => e.text.includes('forces it'))).length / N;
    const ints = (s.outcomes.interception ?? 0) / N;
    console.log(`| ${v} | ${off} vs ${def} | ${pct(forced)} | ${pct(s.completionRate ?? 0)} | ${pct(ints)} | ${s.avgYards.toFixed(1)} |`);
  }
}
console.log('');
