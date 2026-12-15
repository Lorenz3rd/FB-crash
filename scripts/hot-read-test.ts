/**
 * Hot read test: Press Blitz vs QBs with high and low Offensive Insight.
 *   npm run hot-read-test -- 100
 * Fail = incomplete, interception, or gain under 2 yards (sacks included). Boom = gain over 10 yards.
 */
import { findDefense, findFormation, findOffense, inFormation, makeDefense, makeOffense, PlayResult, runMatchup, withStats } from '../src/sim';

const N = Number(process.argv[2] ?? 100);
const def = inFormation(findDefense('blitz'), findFormation('press'));
const pct = (x: number) => `${Math.round(x * 100)}%`;
const fail = (r: PlayResult) => r.kind === 'incomplete' || r.kind === 'interception' || r.yards < 2;

console.log(`\nPress Blitz, ${N} plays per row\n`);
console.log('| Play | QB Offensive Insight | Avg yds | Fail % | Boom % | Hot read thrown | Sacks | Interceptions |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const off of ['quick-slants', 'deep-shot']) {
  for (const ins of [95, 15]) {
    const offense = withStats(makeOffense('HOME'), ['QB'], { offensiveInsight: ins });
    const { results: rs, summary } = runMatchup(offense, makeDefense('AWAY'), findOffense(off), def, N, 31);
    const hot = rs.filter((r) => r.events.some((e) => e.text.includes('Hot read'))).length;
    console.log(
      `| ${findOffense(off).name} | ${ins} | ${summary.avgYards.toFixed(1)} | ${pct(rs.filter(fail).length / N)} | ${pct(rs.filter((r) => r.yards > 10).length / N)} | ${pct(hot / N)} | ${pct(summary.sackRate)} | ${pct((summary.outcomes.interception ?? 0) / N)} |`,
    );
  }
}
console.log('');
