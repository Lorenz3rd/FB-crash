/**
 * The exhibition game's playbook: 12 offensive plays and 12 defensive calls.
 *
 * Offense is 4 runs, 4 short passes and 4 long passes, grouped into 4 sets of three
 * (one run, one short pass, one long pass, always in that order) for the play-call sheet.
 * Defense is every coverage (Cover 1, Cover 2, Cover 3, Blitz) in every formation
 * (Press, Base, Prevent), grouped into one set of three per coverage.
 *
 * These live here rather than in src/sim/plays.ts so the developer test page keeps its
 * own lists unchanged.
 */
import {
  DEFENSIVE_FORMATIONS,
  DEFENSIVE_PLAYS,
  DefensivePlay,
  COVERAGES_11,
  DEFENSIVE_FORMATIONS_11,
  emptyDiagram,
  findOffense11,
  GameMode,
  inFormation11,
  inFormation,
  OFFENSIVE_PLAYS,
  OffensivePlay,
  toPlay,
} from '../sim';

function jetSweep(): OffensivePlay {
  const d = emptyDiagram('Jet Sweep');
  d.id = 'jet-sweep';
  d.formation.QB = { dx: -1.3, y: 20 };
  d.formation.RB = { dx: -5.5, y: 20 };
  d.motion = { slot: 'Z', pts: [{ dx: -1.5, y: 28 }, { dx: -1.8, y: 24 }] };
  d.lines.Z = { kind: 'run', pts: [{ dx: -1.8, y: 14 }, { dx: 0, y: 9 }, { dx: 4, y: 8 }] };
  return {
    ...toPlay(d),
    description: 'Z goes in motion across the formation, takes the handoff at full speed and races around the left edge. Everyone else blocks.',
  };
}

function qbPower(): OffensivePlay {
  const d = emptyDiagram('QB Power');
  d.id = 'qb-power';
  d.lines.QB = { kind: 'run', pts: [{ dx: -3.5, y: 22 }, { dx: 0, y: 24 }, { dx: 4, y: 24.5 }] };
  return {
    ...toPlay(d),
    description: 'The QB keeps it from the shotgun and runs off the right side, with the back and the line blocking for him.',
  };
}

const VERTICALS: OffensivePlay = {
  id: 'verticals',
  name: 'Verticals',
  description: 'Everybody goes deep. X and Z run go routes down the sidelines and the back runs up the seam. QB reads X, then Z, then the back.',
  type: 'pass',
  formation: {
    C: { dx: -0.6, y: 20 },
    LG: { dx: -0.6, y: 17.6 },
    RG: { dx: -0.6, y: 22.4 },
    X: { dx: -0.6, y: 6 },
    Z: { dx: -0.6, y: 34 },
    QB: { dx: -4.5, y: 20 },
    RB: { dx: -5, y: 21.8 },
  },
  routes: {
    X: [{ dx: 45, in: 0 }],
    Z: [{ dx: 45, in: 0 }],
    RB: [{ dx: -1, in: -3 }, { dx: 4, in: -1 }, { dx: 30, in: -1 }],
  },
  reads: { X: 1, Z: 2, RB: 3 },
  dropDx: -7,
  readStart: 1.5,
};

const QUICK_OUTS: OffensivePlay = {
  id: 'quick-outs',
  name: 'Quick Outs',
  description: 'Short and safe. X and Z push 5 yards and snap out to the sideline. The back sits down over the middle. QB reads X, then Z, then the back.',
  type: 'pass',
  formation: {
    C: { dx: -0.6, y: 20 },
    LG: { dx: -0.6, y: 17.6 },
    RG: { dx: -0.6, y: 22.4 },
    X: { dx: -0.6, y: 6 },
    Z: { dx: -0.6, y: 34 },
    QB: { dx: -4.5, y: 20 },
    RB: { dx: -5, y: 21.8 },
  },
  routes: {
    X: [{ dx: 5, in: 1 }, { dx: 5, in: -4 }],
    Z: [{ dx: 5, in: 1 }, { dx: 5, in: -4 }],
    RB: [{ dx: -1, in: 2 }, { dx: 3, in: 3 }, { dx: 4, in: 3 }],
  },
  reads: { X: 1, Z: 2, RB: 3 },
  dropDx: -5.5,
  readStart: 0.7,
};

const DOUBLE_POSTS: OffensivePlay = {
  id: 'double-posts',
  name: 'Double Posts',
  description: 'Both receivers run 12 yards and break deep toward the goal posts, splitting the safety. The back checks down in the flat. QB reads X, then Z, then the back.',
  type: 'pass',
  formation: QUICK_OUTS.formation,
  routes: {
    X: [{ dx: 12, in: 0 }, { dx: 35, in: 9 }],
    Z: [{ dx: 12, in: 0 }, { dx: 35, in: 9 }],
    RB: [{ dx: -2, in: -6 }, { dx: 2, in: -14 }, { dx: 4, in: -16 }],
  },
  reads: { X: 1, Z: 2, RB: 3 },
  dropDx: -7.5,
  readStart: 1.8,
};

export type OffenseKind = 'run' | 'short' | 'long';
export const OFFENSE_KIND_LABEL: Record<OffenseKind, string> = { run: 'Run', short: 'Short pass', long: 'Long pass' };

const base = (id: string) => OFFENSIVE_PLAYS.find((p) => p.id === id)!;

/** Four sets of [run, short pass, long pass], in the order the play-call sheet shows them. */
export const GAME_OFFENSE_SETS: [OffensivePlay, OffensivePlay, OffensivePlay][] = [
  [base('inside-run'), base('quick-slants'), base('deep-shot')],
  [base('counter'), base('mesh'), base('flood')],
  [jetSweep(), base('curls'), VERTICALS],
  [qbPower(), QUICK_OUTS, DOUBLE_POSTS],
];
export const GAME_OFFENSE: OffensivePlay[] = GAME_OFFENSE_SETS.flat();

/** The 11v11 playbook: the same four sets of [run, short pass, long pass]. */
export const GAME_OFFENSE_SETS_11: [OffensivePlay, OffensivePlay, OffensivePlay][] = [
  ['inside-run', 'quick-slants', 'deep-shot'],
  ['counter', 'mesh', 'flood'],
  ['toss-right', 'curls', 'verticals'],
  ['outside-run', 'quick-outs', 'double-posts'],
].map((ids) => ids.map(findOffense11) as [OffensivePlay, OffensivePlay, OffensivePlay]);

/** Run, short pass or long pass, from the play's place in its set. */
export function offenseKind(play: OffensivePlay): OffenseKind {
  for (const set of [...GAME_OFFENSE_SETS, ...GAME_OFFENSE_SETS_11]) {
    const i = set.indexOf(play);
    if (i >= 0) return (['run', 'short', 'long'] as const)[i];
  }
  return play.type === 'run' ? 'run' : 'short';
}

const COVER_2: DefensivePlay = {
  id: 'cover-2',
  name: 'Cover 2 Zone',
  description: 'Two deep defenders split the field in halves. The corners sit in the flats and a linebacker takes the short middle.',
  alignment: findCoverage('cover-3').alignment,
  assignments: {
    DL1: { kind: 'rush' },
    DL2: { kind: 'rush' },
    LB1: { kind: 'zone', dx: 6, y: 20, radius: 7 },
    LB2: { kind: 'zone', dx: 15, y: 28, radius: 10, deep: true },
    CB1: { kind: 'zone', dx: 4, y: 8, radius: 7 },
    CB2: { kind: 'zone', dx: 4, y: 32, radius: 7 },
    S: { kind: 'zone', dx: 15, y: 12, radius: 10, deep: true },
  },
};

function findCoverage(id: string) {
  return DEFENSIVE_PLAYS.find((p) => p.id === id)!;
}

const COVERAGES: DefensivePlay[] = [findCoverage('cover-1'), COVER_2, findCoverage('cover-3'), findCoverage('blitz')];

/** One set per coverage: that coverage in the Press, Base and Prevent formations. */
export const GAME_DEFENSE_SETS: { coverage: string; plays: DefensivePlay[] }[] = COVERAGES.map((c) => ({
  coverage: c.name,
  plays: DEFENSIVE_FORMATIONS.map((f) => ({ ...inFormation(c, f), description: `${c.description} ${f.description}` })),
}));

/** Every formation with every coverage, e.g. "Press Cover 1 Man". */
export const GAME_DEFENSE: DefensivePlay[] = GAME_DEFENSE_SETS.flatMap((s) => s.plays);

/** The formation part of a defensive call's name ("Press", "Base" or "Prevent"). */
export const defenseFormation = (play: DefensivePlay) => [...DEFENSIVE_FORMATIONS, ...DEFENSIVE_FORMATIONS_11].find((f) => play.name.startsWith(f.name))?.name ?? '';


/** One set per coverage: that coverage in the Press, Base and Prevent formations (11v11). */
export const GAME_DEFENSE_SETS_11: { coverage: string; plays: DefensivePlay[] }[] = COVERAGES_11.map((c) => ({
  coverage: c.name,
  plays: DEFENSIVE_FORMATIONS_11.map((f) => inFormation11(c, f)),
}));

export interface Playbook {
  offenseSets: [OffensivePlay, OffensivePlay, OffensivePlay][];
  offense: OffensivePlay[];
  defenseSets: { coverage: string; plays: DefensivePlay[] }[];
  defense: DefensivePlay[];
}

const PLAYBOOK_11: Playbook = {
  offenseSets: GAME_OFFENSE_SETS_11,
  offense: GAME_OFFENSE_SETS_11.flat(),
  defenseSets: GAME_DEFENSE_SETS_11,
  defense: GAME_DEFENSE_SETS_11.flatMap((s) => s.plays),
};

/** The exhibition playbook for a game mode. */
export function playbookFor(mode: GameMode): Playbook {
  if (mode === '11v11') return PLAYBOOK_11;
  return { offenseSets: GAME_OFFENSE_SETS, offense: GAME_OFFENSE, defenseSets: GAME_DEFENSE_SETS, defense: GAME_DEFENSE };
}
