/**
 * Run every offense vs defense matchup many times and print a results table.
 *   npm run matchups            (500 plays per matchup)
 *   npm run matchups -- 2000    (custom count)
 * Also writes out/matchups.json and out/matchups.md.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { DEFENSIVE_PLAYS, makeDefense, makeOffense, MatchupSummary, OFFENSIVE_PLAYS, runMatchup } from '../src/sim';

const n = Number(process.argv[2] ?? 500);
// Average generic humanoids (no random stat spread) so the play call is the only variable.
const offense = makeOffense('HOME');
const defense = makeDefense('AWAY');

const pct = (x: number | null) => (x === null ? '-' : `${Math.round(x * 100)}%`);
const rows: MatchupSummary[] = [];
for (const o of OFFENSIVE_PLAYS) for (const d of DEFENSIVE_PLAYS) rows.push(runMatchup(offense, defense, o, d, n).summary);

const header = ['Offense', 'Defense', 'Avg yds', 'Median', 'Success (4+)', 'Explosive (15+)', 'Comp %', 'Sack %', 'Turnover %', 'TD %', 'Broken tkl/play'];
const table = [
  `| ${header.join(' | ')} |`,
  `| ${header.map(() => '---').join(' | ')} |`,
  ...rows.map(
    (r) =>
      `| ${r.offense} | ${r.defense} | ${r.avgYards.toFixed(1)} | ${r.medianYards} | ${pct(r.successRate)} | ${pct(r.explosiveRate)} | ${pct(r.completionRate)} | ${pct(r.sackRate)} | ${pct(r.turnoverRate)} | ${pct(r.touchdownRate)} | ${r.avgBrokenTackles.toFixed(2)} |`,
  ),
].join('\n');

console.log(`\n${n} plays per matchup, average humanoids, ball on own 25\n`);
console.log(table);
mkdirSync('out', { recursive: true });
writeFileSync('out/matchups.json', JSON.stringify(rows, null, 2));
writeFileSync('out/matchups.md', `# Matchup results (${n} plays each)\n\n${table}\n`);
