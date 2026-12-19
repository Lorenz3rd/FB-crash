import { AnyDefSlot, AnyOffSlot, DefSlot, OffSlot } from './types';

/**
 * Plays are plain data so new ones can be added without touching the engine.
 * Offsets are in yards. `dx` is distance from the line of scrimmage
 * (negative = offense's backfield, positive = downfield). `y` is the absolute
 * spot across the 40-yard-wide field (20 = middle).
 */
export interface Spot {
  dx: number;
  y: number;
}

/**
 * A route is a list of points relative to where the receiver lines up.
 * `in` is measured toward the middle of the field, so the same route works
 * for a receiver on either side.
 */
export interface RoutePoint {
  dx: number;
  in: number;
}

export interface OffensivePlay {
  id: string;
  name: string;
  description: string;
  type: 'run' | 'pass';
  formation: Record<OffSlot, Spot> & Partial<Record<Exclude<AnyOffSlot, OffSlot>, Spot>>;
  /** Pass plays: who runs which route. Slots without a route block. */
  routes?: Partial<Record<AnyOffSlot, RoutePoint[]>>;
  /** Pass plays: which read each receiver is for the QB (1 = first look, 2 = second, 3 = checkdown). */
  reads?: Partial<Record<AnyOffSlot, number>>;
  /** Pass plays: QB's drop spot (dx from line of scrimmage). */
  dropDx?: number;
  /** Pass plays: seconds after the snap the QB starts reading. */
  readStart?: number;
  /** Run plays: where across the field the back aims to hit the line. */
  runLaneY?: number;
  /** Run plays: spots the back runs through before the handoff (e.g. a counter step), in order. */
  rbPath?: Spot[];
  /** Run plays: who takes the handoff (default the RB; a receiver makes it a jet sweep or end-around). */
  carrier?: AnyOffSlot;
  /** Run plays: the QB pitches the ball to the carrier a moment after the snap instead of handing it off. */
  toss?: boolean;
  /**
   * Pre-snap motion: one player moves through these spots (dx from the line, y across) before
   * the snap. The ball is snapped as he nears the last spot, so he is still moving at the snap.
   * His route is measured from the last spot.
   */
  motion?: { slot: AnyOffSlot; path: Spot[] };
  /** Run plays: where the QB hands the ball to the back. Default: just behind the line in the run lane. */
  handoff?: Spot;
  /** Run plays: linemen who pull behind the line to the hole and kick out the first defender there. */
  pullers?: AnyOffSlot[];
  /**
   * Drawn block paths (spots, dx from the line and y across the field). The blocker runs the
   * path, taking on anyone standing in his way; at its end he finds the nearest free defender
   * (on passes, a rusher) and drives him the way the last leg points.
   * Overrides pullers and angleBlocks for that player.
   */
  blockPaths?: Partial<Record<AnyOffSlot, Spot[]>>;
  /** Run plays: linemen who only block defenders on that side of them ('left' = toward X). */
  angleBlocks?: Partial<Record<AnyOffSlot, 'left' | 'right'>>;
}

export type DefAssignment =
  | { kind: 'rush' }
  | { kind: 'man'; target: AnyOffSlot }
  | { kind: 'zone'; dx: number; y: number; radius: number; deep?: boolean };

export interface DefAlignment {
  dx: number;
  /** Absolute spot across the field, or line up over an offensive player. */
  y?: number;
  over?: AnyOffSlot;
}

export interface DefensivePlay {
  id: string;
  name: string;
  description: string;
  alignment: Record<DefSlot, DefAlignment> & Partial<Record<Exclude<AnyDefSlot, DefSlot>, DefAlignment>>;
  assignments: Record<DefSlot, DefAssignment> & Partial<Record<Exclude<AnyDefSlot, DefSlot>, DefAssignment>>;
}

// Line splits leave about a yard of space between linemen (bodies are one yard wide).
const LINE = { C: { dx: -0.5, y: 20 }, LG: { dx: -0.75, y: 17.6 }, RG: { dx: -0.75, y: 22.4 } };
const WIDE = { X: { dx: -0.75, y: 6 }, Z: { dx: -0.75, y: 34 } };

export const OFFENSIVE_PLAYS: OffensivePlay[] = [
  {
    id: 'inside-run',
    name: 'Inside Run',
    description: 'QB hands off to the running back, who hits the gap between the center and right guard. Linemen drive-block, receivers block the corners.',
    type: 'run',
    formation: { ...LINE, ...WIDE, QB: { dx: -1.3, y: 20 }, RB: { dx: -5.5, y: 20 } },
    runLaneY: 21
  },
  {
    id: 'quick-slants',
    name: 'Quick Slants',
    description: 'Short, fast pass. Both receivers run slants and the back leaks to the flat. QB reads X, then Z, then the back.',
    type: 'pass',
    formation: { ...LINE, ...WIDE, QB: { dx: -4.5, y: 20 }, RB: { dx: -5, y: 21.8 } },
    routes: {
      X: [{ dx: 2.5, in: 0 }, { dx: 6, in: 5 }, { dx: 9, in: 10 }],
      Z: [{ dx: 2.5, in: 0 }, { dx: 6, in: 5 }, { dx: 9, in: 10 }],
      RB: [{ dx: -2, in: -6 }, { dx: 2, in: -14 }, { dx: 5, in: -16 }],
    },
    reads: { X: 1, Z: 2, RB: 3 },
    dropDx: -5.5,
    readStart: 0.5,
  },
  {
    id: 'deep-shot',
    name: 'Deep Shot',
    description: 'Shot downfield. X runs a go route, Z runs a post, the back runs a short checkdown. QB looks post, then go, then checkdown.',
    type: 'pass',
    formation: { ...LINE, ...WIDE, QB: { dx: -4.5, y: 20 }, RB: { dx: -5, y: 21.8 } },
    routes: {
      X: [{ dx: 45, in: 1 }],
      Z: [{ dx: 11, in: 0 }, { dx: 35, in: 11 }],
      RB: [{ dx: -1, in: 2 }, { dx: 3, in: 3 }, { dx: 4, in: 3 }],
    },
    reads: { Z: 1, X: 2, RB: 3 },
    dropDx: -7.5,
    readStart: 1.9,
  },
  {
    id: 'outside-run',
    name: 'Outside Run',
    description: 'Sweep to the right. The back takes the handoff wide and gets outside the right guard. Linemen reach-block, Z cracks down on the nearest defender.',
    type: 'run',
    formation: { ...LINE, ...WIDE, QB: { dx: -1.3, y: 20 }, RB: { dx: -5.5, y: 20 } },
    runLaneY: 29,
  },
  {
    id: 'toss-right',
    name: 'Toss Right',
    description: 'The QB pitches the ball to the back right after the snap, so he gets to the edge with a head start. He runs wide and turns up outside the right guard. Linemen reach-block, Z cracks down on the nearest defender.',
    type: 'run',
    formation: { ...LINE, ...WIDE, QB: { dx: -1.3, y: 20 }, RB: { dx: -5.5, y: 20 } },
    runLaneY: 29,
    toss: true,
  },
  {
    id: 'counter',
    name: 'Counter',
    description: 'QB drops back and hands off to the back, who cuts left outside the left guard. The right guard pulls behind the line and kicks out the first defender at the hole. The left guard and center block defenders to their left, and both receivers block forward.',
    type: 'run',
    formation: { ...LINE, ...WIDE, QB: { dx: -1.3, y: 20 }, RB: { dx: -5.5, y: 20 } },
    runLaneY: 14,
    pullers: ['RG'],
    angleBlocks: { LG: 'left', C: 'left' },
  },
  {
    id: 'mesh',
    name: 'Mesh',
    description: 'Both receivers run shallow crossers that pass each other just past the line, so man defenders get rubbed off. The back runs to the flat. QB reads X, then Z, then the back.',
    type: 'pass',
    formation: { ...LINE, ...WIDE, QB: { dx: -4.5, y: 20 }, RB: { dx: -5, y: 21.8 } },
    routes: {
      X: [{ dx: 2, in: 0 }, { dx: 3, in: 8 }, { dx: 3.5, in: 20 }, { dx: 4, in: 28 }],
      Z: [{ dx: 4, in: 0 }, { dx: 5, in: 8 }, { dx: 5.5, in: 20 }, { dx: 6, in: 28 }],
      RB: [{ dx: -2, in: -6 }, { dx: 2, in: -14 }, { dx: 5, in: -16 }],
    },
    reads: { X: 1, Z: 2, RB: 3 },
    dropDx: -5.5,
    readStart: 0.9,
  },
  {
    id: 'curls',
    name: 'Curl-Flat',
    description: 'Both receivers push 10 yards and turn back to the QB, sitting under deep zones. The back releases to the flat. QB reads X, then Z, then the back.',
    type: 'pass',
    formation: { ...LINE, ...WIDE, QB: { dx: -4.5, y: 20 }, RB: { dx: -5, y: 21.8 } },
    routes: {
      X: [{ dx: 10, in: 1 }, { dx: 8, in: 3 }],
      Z: [{ dx: 10, in: 1 }, { dx: 8, in: 3 }],
      RB: [{ dx: -2, in: -6 }, { dx: 2, in: -14 }, { dx: 4, in: -16 }],
    },
    reads: { X: 1, Z: 2, RB: 3 },
    dropDx: -6.5,
    readStart: 1.8,
  },
  {
    id: 'flood',
    name: 'Flood',
    description: 'Three levels to the right side. X crosses flat, climbs to 12 yards and settles inside Z on the right side (read 1). Z runs deep down the right sideline (read 2). The back runs to the flat as the checkdown (read 3).',
    type: 'pass',
    formation: { ...LINE, ...WIDE, QB: { dx: -4.5, y: 20 }, RB: { dx: -5, y: 21.8 } },
    routes: {
      X: [{ dx: 3, in: 0 }, { dx: 8, in: 13 }, { dx: 12, in: 22 }, { dx: 13, in: 25 }],
      Z: [{ dx: 40, in: 0 }],
      RB: [{ dx: -2, in: -6 }, { dx: 2, in: -12 }, { dx: 4, in: -14 }],
    },
    reads: { X: 1, Z: 2, RB: 3 },
    dropDx: -7,
    readStart: 1.4,
  },
];

export const DEFENSIVE_PLAYS: DefensivePlay[] = [
  {
    id: 'cover-1',
    name: 'Cover 1 Man',
    description: 'Corners lock onto the receivers, one linebacker covers the back, the other sits in the middle, and the safety guards deep.',
    alignment: {
      DL1: { dx: 0.8, y: 17.8 }, DL2: { dx: 0.8, y: 22.2 },
      LB1: { dx: 4.5, y: 15 }, LB2: { dx: 4.5, y: 25 },
      CB1: { dx: 2.5, over: 'X' }, CB2: { dx: 2.5, over: 'Z' },
      S: { dx: 12, y: 20 },
    },
    assignments: {
      DL1: { kind: 'rush' }, DL2: { kind: 'rush' },
      LB1: { kind: 'zone', dx: 6, y: 20, radius: 7 },
      LB2: { kind: 'man', target: 'RB' },
      CB1: { kind: 'man', target: 'X' }, CB2: { kind: 'man', target: 'Z' },
      S: { kind: 'zone', dx: 15, y: 20, radius: 16, deep: true },
    },
  },
  {
    id: 'cover-3',
    name: 'Cover 3 Zone',
    description: 'Corners and safety each guard a deep third of the field. Linebackers cover the short middle and flats. Gives up short throws, takes away the deep ball.',
    alignment: {
      DL1: { dx: 0.8, y: 17.8 }, DL2: { dx: 0.8, y: 22.2 },
      LB1: { dx: 4.5, y: 15 }, LB2: { dx: 4.5, y: 25 },
      CB1: { dx: 7, over: 'X' }, CB2: { dx: 7, over: 'Z' },
      S: { dx: 12, y: 20 },
    },
    assignments: {
      DL1: { kind: 'rush' }, DL2: { kind: 'rush' },
      LB1: { kind: 'zone', dx: 6, y: 13, radius: 7 },
      LB2: { kind: 'zone', dx: 6, y: 27, radius: 7 },
      CB1: { kind: 'zone', dx: 15, y: 7, radius: 9, deep: true },
      CB2: { kind: 'zone', dx: 15, y: 33, radius: 9, deep: true },
      S: { kind: 'zone', dx: 17, y: 20, radius: 8, deep: true },
    },
  },
  {
    id: 'blitz',
    name: 'Linebacker Blitz',
    description: 'Both linebackers rush with the linemen (4 rushers vs 3 blockers). Corners press the receivers man-to-man and the safety covers the back. No deep help.',
    alignment: {
      DL1: { dx: 0.8, y: 17.8 }, DL2: { dx: 0.8, y: 22.2 },
      LB1: { dx: 3, y: 16.5 }, LB2: { dx: 3, y: 23.5 },
      CB1: { dx: 1.5, over: 'X' }, CB2: { dx: 1.5, over: 'Z' },
      S: { dx: 8, y: 21 },
    },
    assignments: {
      DL1: { kind: 'rush' }, DL2: { kind: 'rush' },
      LB1: { kind: 'rush' }, LB2: { kind: 'rush' },
      CB1: { kind: 'man', target: 'X' }, CB2: { kind: 'man', target: 'Z' },
      S: { kind: 'man', target: 'RB' },
    },
  },
];

/** Receivers in the order the QB reads them (read 1 first). */
export const readOrder = (play: OffensivePlay): AnyOffSlot[] =>
  (Object.entries(play.reads ?? {}) as [AnyOffSlot, number][]).sort((a, b) => a[1] - b[1]).map(([slot]) => slot);

export const findOffense = (id: string) => {
  const p = OFFENSIVE_PLAYS.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown offensive play "${id}". Options: ${OFFENSIVE_PLAYS.map((x) => x.id).join(', ')}`);
  return p;
};
export const findDefense = (id: string) => {
  const p = DEFENSIVE_PLAYS.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown defensive play "${id}". Options: ${DEFENSIVE_PLAYS.map((x) => x.id).join(', ')}`);
  return p;
};

/**
 * Defensive formations: where the defense lines up before the snap. A full
 * defensive call is a formation plus a coverage (who rushes, who covers whom).
 */
export interface DefensiveFormation {
  id: string;
  name: string;
  description: string;
  alignment: Record<DefSlot, DefAlignment> & Partial<Record<Exclude<AnyDefSlot, DefSlot>, DefAlignment>>;
}

const ON_LINE = { DL1: { dx: 0.8, y: 17.8 }, DL2: { dx: 0.8, y: 22.2 } };

export const DEFENSIVE_FORMATIONS: DefensiveFormation[] = [
  {
    id: 'press',
    name: 'Press',
    description: 'Corners right on the receivers. Both linemen and one linebacker on the line. The other linebacker 4 yards back and the safety 7 yards back.',
    alignment: {
      ...ON_LINE,
      LB1: { dx: 0.8, y: 15.4 },
      LB2: { dx: 4, y: 23 },
      S: { dx: 7, y: 17 },
      CB1: { dx: 1, over: 'X' },
      CB2: { dx: 1, over: 'Z' },
    },
  },
  {
    id: 'base',
    name: 'Base',
    description: 'Corners 3 yards off the receivers, linemen on the line, linebackers 4 yards back, safety 10 yards back.',
    alignment: {
      ...ON_LINE,
      LB1: { dx: 4, y: 15 },
      LB2: { dx: 4, y: 25 },
      S: { dx: 10, y: 20 },
      CB1: { dx: 3, over: 'X' },
      CB2: { dx: 3, over: 'Z' },
    },
  },
  {
    id: 'prevent',
    name: 'Prevent',
    description: 'Corners 7 yards off, linemen on the line, one linebacker 4 yards back, the other linebacker and the safety 10 yards back.',
    alignment: {
      ...ON_LINE,
      LB1: { dx: 4, y: 20 },
      LB2: { dx: 10, y: 13 },
      S: { dx: 10, y: 27 },
      CB1: { dx: 7, over: 'X' },
      CB2: { dx: 7, over: 'Z' },
    },
  },
];

export const findFormation = (id: string) => {
  const f = DEFENSIVE_FORMATIONS.find((x) => x.id === id);
  if (!f) throw new Error(`Unknown formation "${id}". Options: ${DEFENSIVE_FORMATIONS.map((x) => x.id).join(', ')}`);
  return f;
};

/** Run a coverage out of a different formation, e.g. Cover 3 from Prevent. */
export function inFormation(coverage: DefensivePlay, formation: DefensiveFormation): DefensivePlay {
  return {
    ...coverage,
    id: `${formation.id}-${coverage.id}`,
    name: `${formation.name} ${coverage.name}`,
    alignment: formation.alignment,
  };
}
