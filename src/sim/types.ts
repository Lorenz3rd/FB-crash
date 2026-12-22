/**
 * The nine character stats, each 0-100. These are what a player has and what
 * character creation will set. The simulation turns them into the finer-grained
 * attributes below (see attributes.ts).
 */
export const STAT_KEYS = [
  'offensiveInsight', // decision quality on offense: running paths and gaps, QB reads, spotting the blitz
  'defensiveInsight', // decision quality on defense: chase angles, biting on routes, which receiver to cover
  'strength', // blocking and shedding power, breaking tackles, falling forward, arm strength
  'speed', // top speed and getting up to it
  'agility', // cutting, changing direction, route breaks, mirroring receivers
  'catch', // hands: catching, interceptions, ball security
  'throw', // throwing accuracy and arm
  'tackle', // bringing ball carriers down
  'block', // winning at the line: blocking, and getting off blocks
] as const;

export type StatKey = (typeof STAT_KEYS)[number];
export type Stats = Record<StatKey, number>;

/** Attributes the simulation reads, each derived from a mix of the nine stats. */
export const ATTRIBUTE_KEYS = [
  'speed',
  'acceleration',
  'agility',
  'strength',
  'awareness',
  'offensiveInsight',
  'defensiveInsight',
  'throwPower',
  'throwAccuracy',
  'catching',
  'routeRunning',
  'carrying',
  'blocking',
  'blockShedding',
  'tackling',
  'coverage',
] as const;

export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];
export type Attributes = Record<AttributeKey, number>;

export type Position = 'QB' | 'RB' | 'WR' | 'TE' | 'OL' | 'DL' | 'LB' | 'CB' | 'S';

export interface PlayerDef {
  id: string;
  name: string;
  position: Position;
  stats: Stats;
  /** Body width in yards (default BODY.width). Wider players take up more room and reach further to block, tackle and catch. */
  width?: number;
}

/** 7 offensive spots: quarterback, running back, 3 linemen, 2 wide receivers. */
export const OFF_SLOTS = ['QB', 'RB', 'C', 'LG', 'RG', 'X', 'Z'] as const;
export type OffSlot = (typeof OFF_SLOTS)[number];

/** 7 defensive spots: 2 linemen, 2 linebackers, 2 cornerbacks, 1 safety. */
export const DEF_SLOTS = ['DL1', 'DL2', 'LB1', 'LB2', 'CB1', 'CB2', 'S'] as const;
export type DefSlot = (typeof DEF_SLOTS)[number];

/**
 * 11v11 adds four offensive spots (left tackle, right tackle, tight end, slot receiver) and four
 * defensive ones (two more linemen, a third linebacker, a second safety) to the seven above, so
 * every 7v7 spot also exists in 11v11. The seven core slots are always present in a lineup;
 * the extras only in 11v11.
 */
export const EXTRA_OFF_SLOTS = ['LT', 'RT', 'TE', 'Y'] as const;
export type ExtraOffSlot = (typeof EXTRA_OFF_SLOTS)[number];
export const EXTRA_DEF_SLOTS = ['DL3', 'DL4', 'LB3', 'S2'] as const;
export type ExtraDefSlot = (typeof EXTRA_DEF_SLOTS)[number];
export type AnyOffSlot = OffSlot | ExtraOffSlot;
export type AnyDefSlot = DefSlot | ExtraDefSlot;

/** 11 offensive spots: QB, RB, 5 linemen, tight end, 3 wide receivers. */
export const OFF_SLOTS_11 = ['QB', 'RB', 'C', 'LG', 'RG', 'X', 'Z', ...EXTRA_OFF_SLOTS] as const;
/** 11 defensive spots: 4 linemen, 3 linebackers, 2 cornerbacks, 2 safeties. */
export const DEF_SLOTS_11 = ['DL1', 'DL2', 'LB1', 'LB2', 'CB1', 'CB2', 'S', ...EXTRA_DEF_SLOTS] as const;
export const ALL_OFF_SLOTS: readonly AnyOffSlot[] = OFF_SLOTS_11;
export const ALL_DEF_SLOTS: readonly AnyDefSlot[] = DEF_SLOTS_11;

/** Offensive linemen, left to right. */
export const OL_SLOTS: readonly AnyOffSlot[] = ['LT', 'LG', 'C', 'RG', 'RT'];
export const isOffensiveLine = (slot: string) => (OL_SLOTS as readonly string[]).includes(slot);

export type GameMode = '7v7' | '11v11';

export type OffenseLineup = Record<OffSlot, PlayerDef> & Partial<Record<ExtraOffSlot, PlayerDef>>;
export type DefenseLineup = Record<DefSlot, PlayerDef> & Partial<Record<ExtraDefSlot, PlayerDef>>;

export interface FieldSpec {
  /** Goal line to goal line. */
  length: number;
  width: number;
  /** Middle of the field across (y). */
  center: number;
  endZone: number;
}

/** 7v7 field in yards: 80 yards goal line to goal line, 40 wide, 10-yard end zones. */
export const FIELD: FieldSpec = {
  length: 80,
  width: 40,
  center: 20,
  endZone: 10,
};

/** 11v11 field: 100 yards goal line to goal line, 55 wide, 10-yard end zones. */
export const FIELD_11: FieldSpec = {
  length: 100,
  width: 55,
  center: 27.5,
  endZone: 10,
};

export const fieldFor = (mode: GameMode = '7v7'): FieldSpec => (mode === '11v11' ? FIELD_11 : FIELD);

/** Every character's body: about one yard wide and two yards tall. Bodies can't overlap. */
export const BODY = {
  width: 1,
  height: 2,
} as const;

/**
 * Neutral zone: before the snap every player's front edge sits a quarter yard off the ball
 * on his side, except the center, who is right on it. That leaves half a yard between the
 * two lines. Spots are body centres, so these are the closest a player's centre can be to
 * the line of scrimmage (offense negative, defense positive).
 */
export const NEUTRAL_ZONE = 0.25;
export const CENTER_MAX_DX = -BODY.width / 2;
export const OFF_MAX_DX = -(BODY.width / 2 + NEUTRAL_ZONE);
export const DEF_MIN_DX = BODY.width / 2 + NEUTRAL_ZONE;
/** Furthest forward an offensive player can line up (only the center is on the ball). */
export const offMaxDx = (slot: string) => (slot === 'C' ? CENTER_MAX_DX : OFF_MAX_DX);
