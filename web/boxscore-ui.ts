/** Draws the box score tables (see src/game/boxscore.ts) into an element. */
import { BoxScore, CharacterLine, emptyLine, teamTotals } from '../src/game/boxscore';
import { Team } from '../src/game/team';
import { kindOf, HUMAN } from '../src/game/characters';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => Object.assign(document.createElement(tag), text === undefined ? {} : { textContent: text });
const n = (v: number) => String(Math.round(v * 10) / 10);

type Col = { h: string; v: (l: CharacterLine) => string };
const OFFENSE: Col[] = [
  { h: 'Cmp/Att', v: (l) => `${l.passComp}/${l.passAtt}` },
  { h: 'Pass Yds', v: (l) => n(l.passYds) },
  { h: 'Pass TD', v: (l) => n(l.passTD) },
  { h: 'INT', v: (l) => n(l.passInt) },
  { h: 'Rush', v: (l) => n(l.rushAtt) },
  { h: 'Rush Yds', v: (l) => n(l.rushYds) },
  { h: 'Rush TD', v: (l) => n(l.rushTD) },
  { h: 'Rec/Tgt', v: (l) => `${l.rec}/${l.targets}` },
  { h: 'Rec Yds', v: (l) => n(l.recYds) },
  { h: 'Rec TD', v: (l) => n(l.recTD) },
  { h: 'Fum', v: (l) => n(l.fumbles) },
];
const DEFENSE: Col[] = [
  { h: 'Tackles', v: (l) => n(l.tackles) },
  { h: 'Sacks', v: (l) => n(l.sacks) },
  { h: 'Sack Yds', v: (l) => n(l.sackYds) },
  { h: 'INT', v: (l) => n(l.ints) },
  { h: 'Pass Def', v: (l) => n(l.passDefended) },
  { h: 'Forced Fum', v: (l) => n(l.forcedFumbles) },
];
const KICKING: Col[] = [
  { h: 'FG', v: (l) => `${l.fgMade}/${l.fgAtt}` },
  { h: 'Punts', v: (l) => n(l.punts) },
  { h: 'Punt Yds', v: (l) => n(l.puntYds) },
  { h: 'Ret', v: (l) => n(l.returns) },
  { h: 'Ret Yds', v: (l) => n(l.retYds) },
  { h: 'Ret TD', v: (l) => n(l.retTD) },
];

function table(caption: string, cols: Col[], team: Team, lines: Record<string, CharacterLine>, slotOf: (c: Team[number]) => string) {
  const t = el('table');
  t.append(el('caption', caption));
  const head = t.insertRow();
  for (const h of ['Player', 'Pos', ...cols.map((c) => c.h)]) head.append(el('th', h));
  for (const c of team) {
    const row = t.insertRow();
    row.insertCell().textContent = c.kind && c.kind !== HUMAN ? kindOf(c.kind).name : c.name.split(' / ')[0];
    row.insertCell().textContent = slotOf(c);
    const l = lines[c.id] ?? emptyLine();
    for (const col of cols) row.insertCell().textContent = col.v(l);
  }
  const tot = teamTotals(lines);
  const row = t.insertRow();
  row.className = 'total';
  row.insertCell().textContent = 'Team';
  row.insertCell();
  for (const col of cols) row.insertCell().textContent = col.v(tot);
  return t;
}

/** Fill `into` with the offensive and defensive tables for one team. */
export function renderBoxScore(into: HTMLElement, box: BoxScore, which: 'home' | 'away', team: Team) {
  into.innerHTML = '';
  into.append(
    table('Offense', OFFENSE, team, box[which], (c) => c.off),
    table('Defense', DEFENSE, team, box[which], (c) => c.def),
  );
  // Only games with kicking have anything to show here, and only for the players who did it.
  const kicked = team.filter((c) => {
    const l = box[which][c.id];
    return l && l.fgAtt + l.punts + l.returns > 0;
  });
  if (kicked.length) into.append(table('Kicking and returns', KICKING, kicked, box[which], (c) => c.off));
}
