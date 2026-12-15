/**
 * Every stat is 0-100. The simulation reads these directly, so changing a
 * player's numbers changes how their plays turn out.
 */
export const STAT_KEYS = [
  'speed', // top speed
  'acceleration', // how fast they reach top speed
  'agility', // cutting, changing direction, making tacklers miss
  'strength', // blocking/shedding power, breaking tackles, falling forward
  'awareness', // reaction speed: get-off, reading run vs pass, noticing pressure and the ball
  'offensiveInsight', // offensive decision quality: running paths and gaps, QB reads
  'defensiveInsight', // defensive decision quality: chase angles, which receiver to cover in a zone
  'throwPower', // ball speed and max throw distance
  'throwAccuracy', // how close throws land to the aim point
  'catching', // catch chance, interceptions for defenders
  'routeRunning', // how much speed is kept through route cuts
  'carrying', // ball security (fumbles), helps break tackles
  'blocking', // holding/driving defenders
  'blockShedding', // getting off blocks
  'tackling', // tackle success
  'coverage', // reacting to receivers and contesting catches
] as const;

export type StatKey = (typeof STAT_KEYS)[number];
export type Stats = Record<StatKey, number>;

export type Position = 'QB' | 'RB' | 'WR' | 'OL' | 'DL' | 'LB' | 'CB' | 'S';

export interface PlayerDef {
  id: string;
  name: string;
  position: Position;
  stats: Stats;
}

/** 7 offensive spots: quarterback, running back, 3 linemen, 2 wide receivers. */
export const OFF_SLOTS = ['QB', 'RB', 'C', 'LG', 'RG', 'X', 'Z'] as const;
export type OffSlot = (typeof OFF_SLOTS)[number];

/** 7 defensive spots: 2 linemen, 2 linebackers, 2 cornerbacks, 1 safety. */
export const DEF_SLOTS = ['DL1', 'DL2', 'LB1', 'LB2', 'CB1', 'CB2', 'S'] as const;
export type DefSlot = (typeof DEF_SLOTS)[number];

export type OffenseLineup = Record<OffSlot, PlayerDef>;
export type DefenseLineup = Record<DefSlot, PlayerDef>;

/** Field size in yards: 80 yards goal line to goal line, 40 wide, 10-yard end zones. */
export const FIELD = {
  length: 80,
  width: 40,
  center: 20,
  endZone: 10,
} as const;

/** Every character's body: about one yard wide and two yards tall. Bodies can't overlap. */
export const BODY = {
  width: 1,
  height: 2,
} as const;
