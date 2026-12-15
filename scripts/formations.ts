/**
 * Every offensive play against every defensive formation + coverage.
 *   npm run formations           (1000 plays per row)
 * Fail = incomplete pass, interception, or gain under 2 yards. Boom = gain over 10 yards.
 * Writes out/formations.md.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  DEFENSIVE_FORMATIONS,
  DEFENSIVE_PLAYS,
  inFormation,
  makeDefense,
  makeOffense,
  OFFENSIVE_PLAYS,
  PlayResult,
  runMatchup,
} from '../src/sim';

const N = Number(process.argv[2] ?? 1000);
const offense = makeOffense('HOME');
const defense = makeDefense('AWAY');
const fail = (r: PlayResult) => r.kind === 'incomplete' || r.kind === 'interception' || r.yards < 2;
const boom = (r: PlayResult) => r.yards > 10;
const pct = (x: number) => `${Math.round(x * 100)}%`;

const lines: string[] = [`# Defensive formations (${N} plays per row, average players)`, '', 'Fail = incomplete pass, interception, or a gain under 2 yards. Boom = a gain over 10 yards.', ''];
for (const f of DEFENSIVE_FORMATIONS) {
  lines.push(`## ${f.name}`, '', f.description, '');
  lines.push('| Offense | Coverage | Avg yds | Fail % | Boom % |', '| --- | --- | --- | --- | --- |');
  const overall: Record<string, PlayResult[]> = {};
  for (const o of OFFENSIVE_PLAYS) {
    for (const c of DEFENSIVE_PLAYS) {
      const { results, summary } = runMatchup(offense, defense, o, inFormation(c, f), N, 21);
      (overall[o.name] ??= []).push(...results);
      lines.push(`| ${o.name} | ${c.name} | ${summary.avgYards.toFixed(1)} | ${pct(results.filter(fail).length / N)} | ${pct(results.filter(boom).length / N)} |`);
    }
  }
  lines.push('', `**${f.name}, all three coverages combined**`, '', '| Offense | Avg yds | Fail % | Boom % |', '| --- | --- | --- | --- |');
  for (const [name, rs] of Object.entries(overall)) {
    const avg = rs.reduce((a, r) => a + r.yards, 0) / rs.length;
    lines.push(`| ${name} | ${avg.toFixed(1)} | ${pct(rs.filter(fail).length / rs.length)} | ${pct(rs.filter(boom).length / rs.length)} |`);
  }
  lines.push('');
}
const md = lines.join('\n');
console.log(md);
mkdirSync('out', { recursive: true });
writeFileSync('out/formations.md', md);
