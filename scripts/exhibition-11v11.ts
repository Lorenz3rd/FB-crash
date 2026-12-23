/** One-off: balanced 11v11 teams from the character roster, one full Exhibition game, box score. */
import { writeFileSync } from 'node:fs';
import { CHARACTER_KINDS } from '../src/game/characters';
import { Character, lineups } from '../src/game/team';
import * as ex from '../src/game/exhibition';
import { addKick, addPlay, newBoxScore, teamTotals } from '../src/game/boxscore';
import { playbookFor } from '../src/game/playbook';
import { ALL_DEF_SLOTS, ALL_OFF_SLOTS, AnyDefSlot, AnyOffSlot, fieldGoalChance, Position, positionRating, Rng, simulateKick, simulatePlay, SLOT_POSITION, Stats, pickKicker, KickType } from '../src/sim';

const seed = Number(process.argv[2] ?? 2026);
const pool = CHARACTER_KINDS.filter((k) => !['human', 'levon', 'lil-shawty'].includes(k.id));
if (pool.length !== 22) throw new Error('pool ' + pool.length);

/** Best one-to-one assignment of characters to slots (bitmask DP). */
function assign<S extends string>(chars: typeof pool, slots: readonly S[]): { total: number; map: S[] } {
  const n = slots.length;
  const r = chars.map((c) => slots.map((s) => positionRating(c.stats!, SLOT_POSITION[s as AnyOffSlot & AnyDefSlot])));
  const dp = new Map<number, [number, number[]]>();
  const go = (i: number, used: number): [number, number[]] => {
    if (i === n) return [0, []];
    const key = i * 4096 + used;
    const hit = dp.get(key);
    if (hit) return hit;
    let best: [number, number[]] = [-1, []];
    for (let j = 0; j < n; j++) if (!(used & (1 << j))) {
      const [v, rest] = go(i + 1, used | (1 << j));
      if (v + r[i][j] > best[0]) best = [v + r[i][j], [j, ...rest]];
    }
    dp.set(key, best);
    return best;
  };
  const [total, js] = go(0, 0);
  return { total, map: js.map((j) => slots[j]) };
}
// Balanced split found by simulating games (scripts/_search.ts): ratings alone left one side a ~30 point favorite.
const HOME_IDS = ['peach','daisy','donkey-kong','wario','sonic','bowser-jr','king-k-rool','kirby','meta-knight','sheik','samus'];
const A = pool.filter((k) => HOME_IDS.includes(k.id));
const B = pool.filter((k) => !HOME_IDS.includes(k.id));
const score = (t: typeof pool) => ({ off: assign(t, ALL_OFF_SLOTS), def: assign(t, ALL_DEF_SLOTS) });

const mk = (tag: string, t: typeof pool): Character[] => {
  const s = score(t);
  return t.map((k, i) => ({ id: `${tag}-${k.id}`, name: k.name, kind: k.id, stats: { ...k.stats! } as Stats, off: s.off.map[i] as AnyOffSlot, def: s.def.map[i] as AnyDefSlot }));
};
const teams = { home: mk('HOME', A), away: mk('AWAY', B) };
const rosters = { home: lineups(teams.home), away: lineups(teams.away) };
const nameOf = new Map<string, string>();
for (const t of [teams.home, teams.away]) for (const c of t) nameOf.set(c.id, c.name);

// --- game
const rng = new Rng(seed);
const book = playbookFor('11v11');
const pick = <T>(l: T[]) => l[Math.floor(rng.next() * l.length)];
let state = ex.newGame(rng.next() < 0.5 ? 'home' : 'away', '11v11', 2);
let box = newBoxScore();
const log: string[] = [];
const qs: Record<'home' | 'away', number[]> = { home: [0, 0, 0, 0], away: [0, 0, 0, 0] };
const stats = { home: { plays: 0, yds: 0, to: 0 }, away: { plays: 0, yds: 0, to: 0 } };
let n = 0;
const apply = (o: ex.ExOutcome, before: ex.ExState, tag: string) => {
  if (o.points) qs[o.points.team][before.quarter - 1] += o.points.points;
  log.push(`Q${before.quarter} ${ex.clockText(before.clock)} ${before.offense.toUpperCase()} ${tag}: ${o.text}`);
};
while (!state.over && n++ < 2000) {
  const before = state;
  const sd = 1 + Math.floor(rng.next() * 999999);
  const off = rosters[before.offense].off, def = rosters[ex.other(before.offense)].def;
  let kt: KickType | null = null;
  if (before.phase === 'kickoff') kt = 'kickoff';
  else {
    const yards = ex.fieldGoalLength(before);
    const k = pickKicker('fieldgoal', off, yards);
    kt = ex.cpuKick(before, fieldGoalChance({ strength: off[k]!.stats.strength, agility: off[k]!.stats.agility }, yards));
  }
  if (kt) {
    const r = simulateKick(kt, off, def, { seed: sd, lineOfScrimmage: before.ballOn, mode: '11v11' });
    const { state: s, outcome } = ex.applyKick(before, r);
    box = addKick(box, before.offense, off, def, r);
    state = s; apply(outcome, before, kt);
    continue;
  }
  const toGo = before.lineToGain - before.ballOn;
  const runP = toGo <= 3 ? 0.6 : toGo >= 8 ? 0.2 : 0.4;
  const set = pick(book.offenseSets);
  const op = rng.next() < runP ? set[0] : rng.next() < 0.6 ? set[1] : set[2];
  const dp = pick(book.defense);
  const r = simulatePlay(off, def, op, dp, { seed: sd, lineOfScrimmage: before.ballOn, mode: '11v11' });
  const { state: s, outcome } = ex.applyPlay(before, r);
  box = addPlay(box, before.offense, off, def, r);
  const st = stats[before.offense]; st.plays++; st.yds += r.kind === 'incomplete' || r.kind === 'interception' ? 0 : r.yards; if (r.turnover) st.to++;
  state = s; apply(outcome, before, `${op.name} vs ${dp.name}`);
}

// --- markdown
const T = { home: 'Home', away: 'Away' } as const;
const f = (x: number) => (Math.round(x * 10) / 10).toString();
const out: string[] = [];
const w = ex.winner(state);
out.push(`# 11v11 Exhibition: box score\n`);
out.push(`2-minute quarters, seed ${seed}. ${w === 'tie' ? 'Final: tie' : `**${T[w as 'home']} wins**`}\n`);
out.push(`| | Q1 | Q2 | Q3 | Q4 | Final |\n|---|---|---|---|---|---|`);
for (const t of ['home', 'away'] as const) out.push(`| ${T[t]} | ${qs[t].join(' | ')} | **${state.score[t]}** |`);
out.push('');
for (const t of ['home', 'away'] as const) {
  const tt = teams[t];
  out.push(`## ${T[t]} lineup\n\n| Character | Offense | Defense |\n|---|---|---|`);
  for (const c of [...tt].sort((a, b) => ALL_OFF_SLOTS.indexOf(a.off) - ALL_OFF_SLOTS.indexOf(b.off))) out.push(`| ${c.name} | ${c.off} | ${c.def} |`);
  out.push('');
}
for (const t of ['home', 'away'] as const) {
  const lines = box[t]; const nm = (id: string) => nameOf.get(id)!;
  const tt = teamTotals(lines);
  out.push(`## ${T[t]} stats\n`);
  out.push(`Team: ${stats[t].plays} plays, ${f(stats[t].yds)} yds (${f(tt.passYds)} pass, ${f(tt.rushYds)} rush), ${stats[t].to} turnovers, ${teamTotals(box[t === 'home' ? 'away' : 'home']).sacks} sacks taken\n`);
  const sect = (title: string, head: string, rows: string[]) => rows.length && out.push(`**${title}**\n\n${head}\n${head.replace(/[^|]/g, '-')}\n${rows.join('\n')}\n`);
  const ents = Object.entries(lines);
  sect('Passing', '| Player | C/A | Yds | TD | INT |', ents.filter(([, l]) => l.passAtt).map(([id, l]) => `| ${nm(id)} | ${l.passComp}/${l.passAtt} | ${f(l.passYds)} | ${l.passTD} | ${l.passInt} |`));
  sect('Rushing', '| Player | Att | Yds | TD | Fum |', ents.filter(([, l]) => l.rushAtt).map(([id, l]) => `| ${nm(id)} | ${l.rushAtt} | ${f(l.rushYds)} | ${l.rushTD} | ${l.fumbles} |`));
  sect('Receiving', '| Player | Tgt | Rec | Yds | TD |', ents.filter(([, l]) => l.targets).map(([id, l]) => `| ${nm(id)} | ${l.targets} | ${l.rec} | ${f(l.recYds)} | ${l.recTD} |`));
  sect('Defense', '| Player | Tkl | Sacks | INT | PD | FF |', ents.filter(([, l]) => l.tackles || l.sacks || l.ints || l.passDefended || l.forcedFumbles).sort((a, b) => b[1].tackles - a[1].tackles).map(([id, l]) => `| ${nm(id)} | ${l.tackles} | ${l.sacks} | ${l.ints} | ${l.passDefended} | ${l.forcedFumbles} |`));
  sect('Kicking & returns', '| Player | FG | Punts | Ret | Ret yds |', ents.filter(([, l]) => l.fgAtt || l.punts || l.returns).map(([id, l]) => `| ${nm(id)} | ${l.fgMade}/${l.fgAtt} | ${l.punts} | ${l.returns} | ${f(l.retYds)} |`));
}
out.push(`## Scoring plays\n`);
for (const s of state.scoring) out.push(`- Q${s.quarter} ${T[s.team]} +${s.points}: ${s.text}`);
out.push('');
writeFileSync(process.argv[3] ?? '/tmp/boxscore.md', out.join('\n'));
writeFileSync('/tmp/playbyplay.txt', log.join('\n'));
console.log(out.join('\n'));
