/**
 * The exhibition game's playbook: 12 offensive plays and 12 defensive calls.
 *
 * Offense is the 9 playbook plays from src/sim/plays.ts plus three drawn here with the
 * play designer's model (Jet Sweep, QB Power, Verticals). Defense is every formation
 * (Press, Base, Prevent) with every coverage (Cover 1, Cover 2, Cover 3, Blitz).
 *
 * These live here rather than in src/sim/plays.ts so the developer test page keeps its
 * own lists unchanged.
 */
import {
  DEFENSIVE_FORMATIONS,
  DEFENSIVE_PLAYS,
  DefensivePlay,
  emptyDiagram,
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

export const GAME_OFFENSE: OffensivePlay[] = [...OFFENSIVE_PLAYS, jetSweep(), qbPower(), VERTICALS];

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

/** Every formation with every coverage, e.g. "Press Cover 1 Man". */
export const GAME_DEFENSE: DefensivePlay[] = DEFENSIVE_FORMATIONS.flatMap((f) =>
  COVERAGES.map((c) => ({ ...inFormation(c, f), description: `${c.description} ${f.description}` })),
);
