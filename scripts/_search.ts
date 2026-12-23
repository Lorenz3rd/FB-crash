import { CHARACTER_KINDS } from '../src/game/characters';
import { Character, lineups } from '../src/game/team';
import * as ex from '../src/game/exhibition';
import { playbookFor } from '../src/game/playbook';
import { ALL_DEF_SLOTS, ALL_OFF_SLOTS, AnyDefSlot, AnyOffSlot, fieldGoalChance, positionRating, Rng, simulateKick, simulatePlay, SLOT_POSITION, Stats, pickKicker } from '../src/sim';
const pool = CHARACTER_KINDS.filter((k) => !['human', 'levon', 'lil-shawty'].includes(k.id));
function assign<S extends string>(chars: typeof pool, slots: readonly S[]): S[] {
  const n = slots.length;
  const r = chars.map((c) => slots.map((s) => positionRating(c.stats!, SLOT_POSITION[s as AnyOffSlot & AnyDefSlot])));
  const dp = new Map<number, [number, number[]]>();
  const go = (i: number, used: number): [number, number[]] => {
    if (i === n) return [0, []];
    const key = i * 4096 + used; const hit = dp.get(key); if (hit) return hit;
    let best: [number, number[]] = [-1, []];
    for (let j = 0; j < n; j++) if (!(used & (1 << j))) { const [v, rest] = go(i + 1, used | (1 << j)); if (v + r[i][j] > best[0]) best = [v + r[i][j], [j, ...rest]]; }
    dp.set(key, best); return best;
  };
  return go(0, 0)[1].map((j) => slots[j]);
}
const mk = (tag: string, t: typeof pool): Character[] => { const o = assign(t, ALL_OFF_SLOTS), d = assign(t, ALL_DEF_SLOTS); return t.map((k, i) => ({ id: `${tag}-${k.id}`, name: k.name, kind: k.id, stats: { ...k.stats! } as Stats, off: o[i], def: d[i] })); };
const book = playbookFor('11v11');
function margin(A: typeof pool, B: typeof pool, seed: number): number {
  const R = { home: lineups(mk('HOME', A)), away: lineups(mk('AWAY', B)) };
  const rng = new Rng(seed); const pick = <T,>(l: T[]) => l[Math.floor(rng.next() * l.length)];
  let state = ex.newGame(seed % 2 ? 'home' : 'away', '11v11', 2); let n = 0;
  while (!state.over && n++ < 2000) {
    const b = state, sd = 1 + Math.floor(rng.next() * 999999), off = R[b.offense].off, def = R[ex.other(b.offense)].def;
    let kt: any = null;
    if (b.phase === 'kickoff') kt = 'kickoff'; else { const y = ex.fieldGoalLength(b); const k = pickKicker('fieldgoal', off, y); kt = ex.cpuKick(b, fieldGoalChance({ strength: off[k]!.stats.strength, agility: off[k]!.stats.agility }, y)); }
    if (kt) { state = ex.applyKick(b, simulateKick(kt, off, def, { seed: sd, lineOfScrimmage: b.ballOn, mode: '11v11' })).state; continue; }
    const toGo = b.lineToGain - b.ballOn, runP = toGo <= 3 ? 0.6 : toGo >= 8 ? 0.2 : 0.4, set = pick(book.offenseSets);
    const op = rng.next() < runP ? set[0] : rng.next() < 0.6 ? set[1] : set[2];
    state = ex.applyPlay(b, simulatePlay(off, def, op, pick(book.defense), { seed: sd, lineOfScrimmage: b.ballOn, mode: '11v11' })).state;
  }
  return state.score.home - state.score.away;
}
const G = 6;
const avg = (A: typeof pool, B: typeof pool) => { let t = 0; for (let s = 1; s <= G; s++) t += margin(A, B, s * 11); return t / G; };
let A = pool.slice(0, 11), B = pool.slice(11);
// use the same split as the first run
const names = ['Sheik','Peach','Samus','Donkey Kong','Wario','Kirby','Daisy','Bowser','King K. Rool','Meta Knight','Bowser Jr.'];
A = pool.filter((k) => names.includes(k.name)); B = pool.filter((k) => !names.includes(k.name));
let m = avg(A, B); console.log('start', m);
for (let round = 0; round < 6 && Math.abs(m) > 3; round++) {
  let bestSwap: [number, number] | null = null, bestM = m;
  for (let i = 0; i < 11; i++) for (let j = 0; j < 11; j++) {
    if (Math.random() < 0.65) continue; // sample ~35% of swaps
    const a2 = [...A], b2 = [...B]; [a2[i], b2[j]] = [b2[j], a2[i]];
    const mm = avg(a2, b2);
    if (Math.abs(mm) < Math.abs(bestM)) { bestM = mm; bestSwap = [i, j]; }
  }
  if (!bestSwap) break;
  [A[bestSwap[0]], B[bestSwap[1]]] = [B[bestSwap[1]], A[bestSwap[0]]]; m = bestM;
  console.log('round', round, m.toFixed(1), 'HOME:', A.map((k) => k.name).join(','));
}
console.log(JSON.stringify(A.map((k) => k.id)), m);
