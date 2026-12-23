/** Kicking averages by Strength and Agility: `npm run kicks`. */
import { fieldGoalChance, GameMode, KickType, simulateKick } from '../src/sim';
import { defaultTeam, lineups } from '../src/game/team';

const N = 1000;
const avg = (a: number[]) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '-');
const pct = (n: number) => `${((n / N) * 100).toFixed(0)}%`;

function teamWith(strength: number, agility: number, mode: GameMode) {
  const t = defaultTeam('A', mode);
  for (const c of t) c.stats = { ...c.stats, strength, agility };
  return lineups(t);
}
for (const mode of ['7v7', '11v11'] as const) {
  const def = lineups(defaultTeam('B', mode)).def;
  const teams = [['default', lineups(defaultTeam('A', mode))], ...[[100, 100], [100, 20], [60, 60], [20, 100], [20, 20]].map(([s, a]) => [`STR ${s} AGI ${a}`, teamWith(s, a, mode)])] as [string, ReturnType<typeof lineups>][];
  for (const type of ['kickoff', 'punt'] as KickType[]) {
    console.log(`\n${mode} ${type}`);
    for (const [name, t] of teams) {
      const rs = Array.from({ length: N }, (_, i) => simulateKick(type, t.off, def, { seed: i + 1, lineOfScrimmage: 25, mode }));
      const n = (o: string) => pct(rs.filter((r) => r.outcome === o).length);
      const back = rs.filter((r) => r.outcome === 'returned');
      console.log(name.padEnd(17), 'dist', avg(rs.map((r) => r.distance)), 'ret', avg(back.map((r) => r.returnYards)), 'TD', pct(rs.filter((r) => r.touchdown).length), 'returned', n('returned'), 'TB', n('touchback'), 'FC', n('fairCatch'), 'down', n('downed'), 'OOB', n('outOfBounds'), 'clock', avg(rs.map((r) => r.clock)), 'sec', avg(rs.map((r) => r.duration)));
    }
  }
}
console.log('\n7v7 field goals: made (predicted before blocks)');
const def = lineups(defaultTeam('B')).def;
for (const [s, a] of [[82, 53], [100, 100], [100, 20], [60, 60], [20, 100], [20, 20]]) {
  const t = teamWith(s, a, '7v7');
  console.log(`STR ${s} AGI ${a}`.padEnd(17), [22, 30, 40, 50, 60].map((d) => {
    const made = Array.from({ length: N }, (_, i) => simulateKick('fieldgoal', t.off, def, { seed: i + 1, lineOfScrimmage: 97 - d })).filter((r) => r.outcome === 'good').length;
    return `${d}yd ${pct(made)} (${(fieldGoalChance({ strength: s, agility: a }, d) * 100).toFixed(0)}%)`;
  }).join('  '));
}
