import { DefAlignment, DefAssignment, DefensiveFormation, DefensivePlay, OffensivePlay, RoutePoint, Spot } from './plays';
import { FIELD_11 } from './types';

/**
 * 11v11 plays, on the 100 x 55 yard field (middle of the field is y = 27.5). Same data
 * format as the 7v7 plays in plays.ts; the engine doesn't care how many players a play has.
 *
 * Offense: QB, RB, five linemen (LT LG C RG RT), a tight end (TE, right side) and three
 * receivers: X wide left, Z wide right, Y in the slot on the left.
 * Defense: four linemen (DL3 and DL4 are the ends), three linebackers, two corners and
 * two safeties (S is the free safety, S2 the strong safety).
 */
const C = FIELD_11.center;
const W = FIELD_11.width;

const LINE = {
  C: { dx: -0.5, y: C },
  LG: { dx: -0.75, y: C - 2.4 },
  RG: { dx: -0.75, y: C + 2.4 },
  LT: { dx: -0.75, y: C - 4.8 },
  RT: { dx: -0.75, y: C + 4.8 },
  TE: { dx: -0.75, y: C + 7.2 },
};
const WIDE = { X: { dx: -0.75, y: 6 }, Z: { dx: -0.75, y: W - 6 }, Y: { dx: -1.8, y: 16 } };

/** Under center (runs). */
const RUN_SET = { ...LINE, ...WIDE, QB: { dx: -1.3, y: C }, RB: { dx: -5.5, y: C } };
/** Shotgun (passes). */
const PASS_SET = { ...LINE, ...WIDE, QB: { dx: -4.5, y: C }, RB: { dx: -5, y: C + 1.8 } };

const r = (dx: number, inn: number): RoutePoint => ({ dx, in: inn });
const FLAT_RB = [r(-2, -6), r(2, -14), r(4, -16)];
const TE_CHECK = [r(2, -3), r(5, -6)];

export const OFFENSIVE_PLAYS_11: OffensivePlay[] = [
  {
    id: 'inside-run',
    name: 'Inside Run',
    description: 'QB hands off to the back, who hits the gap just right of the center. The line drive-blocks, the tight end and receivers block the edges.',
    type: 'run',
    formation: RUN_SET,
    runLaneY: C + 1,
  },
  {
    id: 'outside-run',
    name: 'Outside Run',
    description: 'Sweep to the right. The back takes the handoff wide and gets outside the tight end. The line reach-blocks and the tight end seals the edge.',
    type: 'run',
    formation: RUN_SET,
    runLaneY: C + 14,
  },
  {
    id: 'toss-right',
    name: 'Toss Right',
    description: 'The QB pitches to the back right after the snap, so he gets to the edge with a head start. The line reach-blocks and the tight end and Z seal the edge.',
    type: 'run',
    formation: RUN_SET,
    runLaneY: C + 14,
    toss: true,
  },
  {
    id: 'counter',
    name: 'Counter',
    description: 'The back takes the handoff and cuts left. The right guard pulls and kicks out the first defender at the hole while the left side blocks down.',
    type: 'run',
    formation: RUN_SET,
    runLaneY: C - 7,
    pullers: ['RG'],
    angleBlocks: { LT: 'left', LG: 'left', C: 'left' },
  },
  {
    id: 'quick-slants',
    name: 'Quick Slants',
    description: 'Short, fast pass. X, Z and Y run slants, the tight end and back check down. QB reads X, then Z, then Y.',
    type: 'pass',
    formation: PASS_SET,
    routes: {
      X: [r(2.5, 0), r(6, 5), r(9, 10)],
      Z: [r(2.5, 0), r(6, 5), r(9, 10)],
      Y: [r(2, 0), r(5, 5), r(8, 9)],
      TE: TE_CHECK,
      RB: FLAT_RB,
    },
    reads: { X: 1, Z: 2, Y: 3 },
    dropDx: -5.5,
    readStart: 0.5,
  },
  {
    id: 'mesh',
    name: 'Mesh',
    description: 'Y and the tight end run shallow crossers that pass each other over the middle, rubbing off man defenders. X and Z run curls. QB reads Y, then the tight end, then X.',
    type: 'pass',
    formation: PASS_SET,
    routes: {
      Y: [r(2, 0), r(3, 8), r(3.5, 20), r(4, 28)],
      TE: [r(4, 0), r(5, 8), r(5.5, 20), r(6, 28)],
      X: [r(10, 1), r(8, 3)],
      Z: [r(10, 1), r(8, 3)],
      RB: FLAT_RB,
    },
    reads: { Y: 1, TE: 2, X: 3 },
    dropDx: -5.5,
    readStart: 0.9,
  },
  {
    id: 'curls',
    name: 'Curl-Flat',
    description: 'X, Z and Y push 10 yards and turn back to the QB, sitting under deep zones. The back releases to the flat. QB reads X, then Z, then Y.',
    type: 'pass',
    formation: PASS_SET,
    routes: {
      X: [r(10, 1), r(8, 3)],
      Z: [r(10, 1), r(8, 3)],
      Y: [r(10, 1), r(8, 3)],
      TE: TE_CHECK,
      RB: FLAT_RB,
    },
    reads: { X: 1, Z: 2, Y: 3 },
    dropDx: -6.5,
    readStart: 1.8,
  },
  {
    id: 'quick-outs',
    name: 'Quick Outs',
    description: 'Short and safe. X and Z push 5 yards and snap out to the sideline, Y sits down over the middle. The tight end and back check down. QB reads X, then Z, then Y.',
    type: 'pass',
    formation: PASS_SET,
    routes: {
      X: [r(5, 1), r(5, -4)],
      Z: [r(5, 1), r(5, -4)],
      Y: [r(5, 1), r(6, 4)],
      TE: TE_CHECK,
      RB: FLAT_RB,
    },
    reads: { X: 1, Z: 2, Y: 3 },
    dropDx: -5.5,
    readStart: 0.7,
  },
  {
    id: 'deep-shot',
    name: 'Deep Shot',
    description: 'Shot downfield. X runs a go route, Z a post and Y a deep seam, with the back and tight end checking down. QB looks Z, then X, then Y.',
    type: 'pass',
    formation: PASS_SET,
    routes: {
      X: [r(55, 1)],
      Z: [r(11, 0), r(40, 11)],
      Y: [r(8, 3), r(40, 5)],
      TE: TE_CHECK,
      RB: [r(-1, 2), r(3, 3), r(4, 3)],
    },
    reads: { Z: 1, X: 2, Y: 3 },
    dropDx: -7.5,
    readStart: 1.9,
  },
  {
    id: 'flood',
    name: 'Flood',
    description: 'Three levels to the right. Y crosses and settles at 12 yards, Z runs deep down the sideline, and the tight end and back work the flat. QB reads Y, then Z, then the tight end.',
    type: 'pass',
    formation: PASS_SET,
    routes: {
      Y: [r(3, 0), r(8, 13), r(12, 22), r(13, 25)],
      Z: [r(45, 0)],
      X: [r(12, 1), r(14, 6)],
      TE: [r(1, -4), r(3, -10), r(4, -12)],
      RB: FLAT_RB,
    },
    reads: { Y: 1, Z: 2, TE: 3 },
    dropDx: -7,
    readStart: 1.4,
  },
  {
    id: 'verticals',
    name: 'Verticals',
    description: 'Everybody goes deep. X, Z, Y and the tight end run go routes and the back checks down. QB reads X, then Z, then Y.',
    type: 'pass',
    formation: PASS_SET,
    routes: {
      X: [r(55, 0)],
      Z: [r(55, 0)],
      Y: [r(50, 1)],
      TE: [r(40, -1)],
      RB: [r(-1, 2), r(3, 3), r(4, 3)],
    },
    reads: { X: 1, Z: 2, Y: 3 },
    dropDx: -7,
    readStart: 1.5,
  },
  {
    id: 'double-posts',
    name: 'Double Posts',
    description: 'X and Z run 12 yards and break deep toward the goal posts, splitting the safeties. Y runs a dig and the back checks down. QB reads X, then Z, then Y.',
    type: 'pass',
    formation: PASS_SET,
    routes: {
      X: [r(12, 0), r(40, 11)],
      Z: [r(12, 0), r(40, 11)],
      Y: [r(9, 0), r(9, 12)],
      TE: TE_CHECK,
      RB: FLAT_RB,
    },
    reads: { X: 1, Z: 2, Y: 3 },
    dropDx: -7.5,
    readStart: 1.8,
  },
];

export const findOffense11 = (id: string) => {
  const p = OFFENSIVE_PLAYS_11.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown 11v11 offensive play "${id}". Options: ${OFFENSIVE_PLAYS_11.map((x) => x.id).join(', ')}`);
  return p;
};

// ---------------------------------------------------------------- defense

type Alignment11 = Record<'DL1' | 'DL2' | 'DL3' | 'DL4' | 'LB1' | 'LB2' | 'LB3' | 'CB1' | 'CB2' | 'S' | 'S2', DefAlignment>;
type Assignments11 = Record<keyof Alignment11, DefAssignment>;

const rush: DefAssignment = { kind: 'rush' };
const zone = (dx: number, y: number, radius: number, deep = false): DefAssignment => ({ kind: 'zone', dx, y, radius, ...(deep ? { deep } : {}) });

const DL_Y = { DL1: C - 1.6, DL2: C + 1.6, DL3: C - 5.2, DL4: C + 5.2 };
const onLine = (dx = 0.8): Pick<Alignment11, 'DL1' | 'DL2' | 'DL3' | 'DL4'> => ({
  DL1: { dx, y: DL_Y.DL1 },
  DL2: { dx, y: DL_Y.DL2 },
  DL3: { dx, y: DL_Y.DL3 },
  DL4: { dx, y: DL_Y.DL4 },
});

interface Coverage11 {
  id: string;
  name: string;
  description: string;
  assignments: Assignments11;
}

export const COVERAGES_11: Coverage11[] = [
  {
    id: 'cover-1',
    name: 'Cover 1 Man',
    description: 'Corners lock onto X and Z, the strong safety takes Y, a linebacker takes the tight end and another the back. The free safety guards deep.',
    assignments: {
      DL1: rush, DL2: rush, DL3: rush, DL4: rush,
      LB1: zone(6, C - 6, 7),
      LB2: { kind: 'man', target: 'RB' },
      LB3: { kind: 'man', target: 'TE' },
      CB1: { kind: 'man', target: 'X' },
      CB2: { kind: 'man', target: 'Z' },
      S: zone(16, C, 22, true),
      S2: { kind: 'man', target: 'Y' },
    },
  },
  {
    id: 'cover-2',
    name: 'Cover 2 Zone',
    description: 'Two deep safeties split the field in halves. The corners sit in the flats and the linebackers cover the underneath zones.',
    assignments: {
      DL1: rush, DL2: rush, DL3: rush, DL4: rush,
      LB1: zone(6, C - 8, 7),
      LB2: zone(7, C, 8),
      LB3: zone(6, C + 8, 7),
      CB1: zone(4, 8, 7),
      CB2: zone(4, W - 8, 7),
      S: zone(15, C - 13, 12, true),
      S2: zone(15, C + 13, 12, true),
    },
  },
  {
    id: 'cover-3',
    name: 'Cover 3 Zone',
    description: 'Corners and the free safety each guard a deep third. The strong safety and linebackers cover the short middle and flats. Gives up short throws, takes away the deep ball.',
    assignments: {
      DL1: rush, DL2: rush, DL3: rush, DL4: rush,
      LB1: zone(6, C - 9, 7),
      LB2: zone(6, C, 7),
      LB3: zone(6, C + 9, 7),
      CB1: zone(15, 9, 11, true),
      CB2: zone(15, W - 9, 11, true),
      S: zone(17, C, 11, true),
      S2: zone(5, 12, 8),
    },
  },
  {
    id: 'blitz',
    name: 'Linebacker Blitz',
    description: 'Two linebackers rush with the four linemen (6 rushers vs 5 blockers). Corners and the strong safety play man, the free safety covers the tight end. No deep help.',
    assignments: {
      DL1: rush, DL2: rush, DL3: rush, DL4: rush,
      LB1: rush,
      LB2: { kind: 'man', target: 'RB' },
      LB3: rush,
      CB1: { kind: 'man', target: 'X' },
      CB2: { kind: 'man', target: 'Z' },
      S: { kind: 'man', target: 'TE' },
      S2: { kind: 'man', target: 'Y' },
    },
  },
];

export const DEFENSIVE_FORMATIONS_11: DefensiveFormation[] = [
  {
    id: 'press',
    name: 'Press',
    description: 'Corners right on the receivers. Four linemen on the line, the strong safety up on the slot receiver, linebackers close and the free safety 7 yards back.',
    alignment: {
      ...onLine(),
      LB1: { dx: 3, y: C - 7 }, LB2: { dx: 3.5, y: C }, LB3: { dx: 3, y: C + 7 },
      CB1: { dx: 1, over: 'X' }, CB2: { dx: 1, over: 'Z' },
      S: { dx: 7, y: C - 4 },
      S2: { dx: 1.5, over: 'Y' },
    } as Alignment11,
  },
  {
    id: 'base',
    name: 'Base',
    description: 'Corners 3 yards off the receivers, linebackers 4 yards back, free safety 10 yards back, strong safety 4 yards off the slot receiver.',
    alignment: {
      ...onLine(),
      LB1: { dx: 4.5, y: C - 7 }, LB2: { dx: 4.5, y: C }, LB3: { dx: 4.5, y: C + 7 },
      CB1: { dx: 3, over: 'X' }, CB2: { dx: 3, over: 'Z' },
      S: { dx: 10, y: C - 3 },
      S2: { dx: 4, over: 'Y' },
    } as Alignment11,
  },
  {
    id: 'prevent',
    name: 'Prevent',
    description: 'Corners 7 yards off, linemen on the line, linebackers back to 6 yards, both safeties 12 yards deep.',
    alignment: {
      ...onLine(),
      LB1: { dx: 6, y: C - 7 }, LB2: { dx: 6, y: C }, LB3: { dx: 6, y: C + 7 },
      CB1: { dx: 7, over: 'X' }, CB2: { dx: 7, over: 'Z' },
      S: { dx: 12, y: C - 9 },
      S2: { dx: 12, y: C + 9 },
    } as Alignment11,
  },
];

export function inFormation11(coverage: Coverage11, formation: DefensiveFormation): DefensivePlay {
  return {
    id: `${formation.id}-${coverage.id}`,
    name: `${formation.name} ${coverage.name}`,
    description: `${coverage.description} ${formation.description}`,
    alignment: formation.alignment,
    assignments: coverage.assignments,
  };
}

/** Every coverage out of every formation, e.g. "Press Cover 1 Man". */
export const DEFENSIVE_PLAYS_11: DefensivePlay[] = COVERAGES_11.flatMap((c) => DEFENSIVE_FORMATIONS_11.map((f) => inFormation11(c, f)));

export const findDefense11 = (id: string) => {
  const p = DEFENSIVE_PLAYS_11.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown 11v11 defensive play "${id}". Options: ${DEFENSIVE_PLAYS_11.map((x) => x.id).join(', ')}`);
  return p;
};

export type { Spot };
