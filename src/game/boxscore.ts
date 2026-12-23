/**
 * Box score: per-character offensive and defensive stats for a game, built play by play
 * from the credits the simulation records (see PlayCredits in src/sim/engine.ts).
 * Pure data, no UI, so it can be tested on its own.
 *
 * Characters are keyed by id (e.g. "HOME-QB"). The same character plays both ways, so one
 * row holds both the offensive and defensive lines.
 */
import { DefenseLineup, KickResult, OffenseLineup, PlayResult } from '../sim';
import { TeamId } from './quickcrash';

export interface CharacterLine {
  // Passing
  passAtt: number;
  passComp: number;
  passYds: number;
  passTD: number;
  passInt: number;
  // Rushing
  rushAtt: number;
  rushYds: number;
  rushTD: number;
  // Receiving
  targets: number;
  rec: number;
  recYds: number;
  recTD: number;
  // Ball security
  fumbles: number;
  // Defense
  tackles: number;
  sacks: number;
  sackYds: number;
  ints: number;
  passDefended: number;
  forcedFumbles: number;
  // Kicking and returns
  fgMade: number;
  fgAtt: number;
  punts: number;
  puntYds: number;
  returns: number;
  retYds: number;
  retTD: number;
}

export type BoxScore = Record<TeamId, Record<string, CharacterLine>>;

export const emptyLine = (): CharacterLine => ({
  passAtt: 0, passComp: 0, passYds: 0, passTD: 0, passInt: 0,
  rushAtt: 0, rushYds: 0, rushTD: 0,
  targets: 0, rec: 0, recYds: 0, recTD: 0,
  fumbles: 0,
  tackles: 0, sacks: 0, sackYds: 0, ints: 0, passDefended: 0, forcedFumbles: 0,
  fgMade: 0, fgAtt: 0, punts: 0, puntYds: 0, returns: 0, retYds: 0, retTD: 0,
});

export const newBoxScore = (): BoxScore => ({ home: {}, away: {} });

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Add one play to the box score. `offense` is the team that had the ball; `off` and `def` are
 * the lineups that were on the field. Returns a new box score (the input is not changed).
 */
export function addPlay(box: BoxScore, offense: TeamId, off: OffenseLineup, def: DefenseLineup, r: PlayResult): BoxScore {
  const next: BoxScore = { home: { ...box.home }, away: { ...box.away } };
  const defense: TeamId = offense === 'home' ? 'away' : 'home';
  const line = (team: TeamId, id: string): CharacterLine => (next[team][id] = { ...(next[team][id] ?? emptyLine()) });
  const offId = (slot?: string) => (slot ? (off as Record<string, { id: string } | undefined>)[slot]?.id : undefined);
  const defId = (slot?: string) => (slot ? (def as Record<string, { id: string } | undefined>)[slot]?.id : undefined);
  const c = r.credits ?? {};
  const O = (slot: string | undefined, f: (l: CharacterLine) => void) => {
    const id = offId(slot);
    if (id) f(line(offense, id));
  };
  const D = (slot: string | undefined, f: (l: CharacterLine) => void) => {
    const id = defId(slot);
    if (id) f(line(defense, id));
  };

  const yds = r.yards;
  const td = r.touchdown;

  if (r.passAttempted && c.passer) {
    O(c.passer, (l) => {
      l.passAtt++;
      if (c.receiver) {
        l.passComp++;
        l.passYds += yds;
        if (td) l.passTD++;
      }
      if (r.kind === 'interception') l.passInt++;
    });
    O(r.target, (l) => l.targets++);
    if (c.receiver) {
      O(c.receiver, (l) => {
        l.rec++;
        l.recYds += yds;
        if (td) l.recTD++;
      });
    }
  } else if ((r.kind === 'run' || r.kind === 'fumble') && c.carrier) {
    // A rush: handoff, pitch, QB keeper or scramble. Sacks and incompletions are not carries.
    O(c.carrier, (l) => {
      l.rushAtt++;
      l.rushYds += yds;
      if (td) l.rushTD++;
    });
  }

  if (r.kind === 'fumble' && c.fumbler) O(c.fumbler, (l) => l.fumbles++);
  if (c.forcedBy) D(c.forcedBy, (l) => l.forcedFumbles++);
  if (c.tackler) D(c.tackler, (l) => l.tackles++);
  if (c.sacker) {
    D(c.sacker, (l) => {
      l.sacks++;
      l.sackYds += round1(Math.abs(Math.min(0, yds)));
      l.tackles++;
    });
  }
  if (c.interceptor) D(c.interceptor, (l) => l.ints++);
  if (c.passDefended) D(c.passDefended, (l) => l.passDefended++);
  return next;
}

/** Add one kick. `kicking` is the team that kicked; the lineups are the ones that were on the field. */
export function addKick(box: BoxScore, kicking: TeamId, off: OffenseLineup, def: DefenseLineup, r: KickResult): BoxScore {
  const next: BoxScore = { home: { ...box.home }, away: { ...box.away } };
  const line = (team: TeamId, id: string): CharacterLine => (next[team][id] = { ...(next[team][id] ?? emptyLine()) });
  const { kicker, returner, tackler } = r.credits;
  const k = line(kicking, off[kicker]!.id);
  if (r.kind === 'fieldgoal') {
    k.fgAtt++;
    if (r.outcome === 'good') k.fgMade++;
  } else if (r.kind === 'punt') {
    k.punts++;
    k.puntYds += r.distance;
  }
  if (returner && r.outcome === 'returned') {
    const l = line(kicking === 'home' ? 'away' : 'home', def[returner]!.id);
    l.returns++;
    l.retYds += r.returnYards;
    if (r.touchdown) l.retTD++;
  }
  if (tackler) line(kicking, off[tackler]!.id).tackles++;
  return next;
}

/** Total tackles + stats rolled up for a team, handy for the footer row. */
export function teamTotals(lines: Record<string, CharacterLine>): CharacterLine {
  const t = emptyLine();
  for (const l of Object.values(lines)) for (const k of Object.keys(t) as (keyof CharacterLine)[]) t[k] += l[k];
  t.passYds = round1(t.passYds);
  t.rushYds = round1(t.rushYds);
  t.recYds = round1(t.recYds);
  return t;
}
