/**
 * The characters a team can pick on the character select screen.
 *
 * "Human" is the default: a plain humanoid with the position's default stats
 * (src/game/team.ts). Every other character has fixed stats that replace the
 * spot's stats wherever they play. Height (in inches) scales the 3D model.
 *
 * Faces are initials on a colored tile for now; real portraits can replace them later.
 */
import { BODY, Stats } from '../sim';

export interface CharacterKind {
  id: string;
  name: string;
  /** Height in inches. Scales the 3D model (Human is the reference). */
  height: number;
  /** Background color of the face tile (CSS). */
  color: string;
  /** The character's stats. Missing (Human) means the spot's default stats. */
  stats?: Stats;
}

export const HUMAN = 'human';
/** Human height, and the height the 3D model is built at (scale 1). */
export const HUMAN_HEIGHT = 72;

export const CHARACTER_KINDS: readonly CharacterKind[] = [
  { id: HUMAN, name: 'Human', height: HUMAN_HEIGHT, color: '#ffd9a8' },
  { id: 'lil-shawty', name: 'Lil Shawty', height: 71, color: '#ff9ecb', stats: { offensiveInsight: 70, defensiveInsight: 95, strength: 60, speed: 85, agility: 100, catch: 80, throw: 75, tackle: 85, block: 25 } },
  { id: 'levon', name: 'Levon', height: 73, color: '#8fd3ff', stats: { offensiveInsight: 90, defensiveInsight: 90, strength: 90, speed: 70, agility: 65, catch: 75, throw: 60, tackle: 65, block: 70 } },
  { id: 'mario', name: 'Mario', height: 64, color: '#ff5a4e', stats: { offensiveInsight: 80, defensiveInsight: 80, strength: 75, speed: 75, agility: 80, catch: 80, throw: 80, tackle: 65, block: 60 } },
  { id: 'luigi', name: 'Luigi', height: 69, color: '#4fd06a', stats: { offensiveInsight: 80, defensiveInsight: 80, strength: 60, speed: 80, agility: 90, catch: 80, throw: 80, tackle: 65, block: 60 } },
  { id: 'peach', name: 'Peach', height: 71, color: '#ffb3d9', stats: { offensiveInsight: 95, defensiveInsight: 85, strength: 50, speed: 75, agility: 95, catch: 95, throw: 90, tackle: 45, block: 45 } },
  { id: 'daisy', name: 'Daisy', height: 71, color: '#ffb347', stats: { offensiveInsight: 85, defensiveInsight: 90, strength: 60, speed: 80, agility: 90, catch: 90, throw: 75, tackle: 60, block: 45 } },
  { id: 'yoshi', name: 'Yoshi', height: 67, color: '#7ee07e', stats: { offensiveInsight: 75, defensiveInsight: 75, strength: 70, speed: 85, agility: 90, catch: 90, throw: 75, tackle: 65, block: 50 } },
  { id: 'donkey-kong', name: 'Donkey Kong', height: 85, color: '#b07a4a', stats: { offensiveInsight: 65, defensiveInsight: 80, strength: 100, speed: 60, agility: 50, catch: 65, throw: 65, tackle: 95, block: 95 } },
  { id: 'diddy-kong', name: 'Diddy Kong', height: 62, color: '#e0a060', stats: { offensiveInsight: 85, defensiveInsight: 80, strength: 45, speed: 100, agility: 100, catch: 90, throw: 75, tackle: 55, block: 45 } },
  { id: 'wario', name: 'Wario', height: 62, color: '#ffe14a', stats: { offensiveInsight: 70, defensiveInsight: 75, strength: 100, speed: 55, agility: 50, catch: 65, throw: 70, tackle: 95, block: 95 } },
  { id: 'bowser', name: 'Bowser', height: 88, color: '#f0a030', stats: { offensiveInsight: 80, defensiveInsight: 85, strength: 100, speed: 50, agility: 40, catch: 55, throw: 70, tackle: 100, block: 95 } },
  { id: 'bowser-jr', name: 'Bowser Jr.', height: 61, color: '#9be060', stats: { offensiveInsight: 90, defensiveInsight: 85, strength: 60, speed: 75, agility: 80, catch: 75, throw: 90, tackle: 60, block: 60 } },
  { id: 'king-k-rool', name: 'King K. Rool', height: 84, color: '#7fb04a', stats: { offensiveInsight: 70, defensiveInsight: 80, strength: 100, speed: 45, agility: 35, catch: 70, throw: 80, tackle: 100, block: 95 } },
  { id: 'sonic', name: 'Sonic', height: 61, color: '#4a8cff', stats: { offensiveInsight: 85, defensiveInsight: 80, strength: 55, speed: 100, agility: 100, catch: 85, throw: 70, tackle: 60, block: 40 } },
  { id: 'king-dedede', name: 'King Dedede', height: 80, color: '#ff6f6f', stats: { offensiveInsight: 75, defensiveInsight: 85, strength: 95, speed: 45, agility: 40, catch: 65, throw: 75, tackle: 95, block: 100 } },
  { id: 'kirby', name: 'Kirby', height: 62, color: '#ffc0e0', stats: { offensiveInsight: 80, defensiveInsight: 80, strength: 65, speed: 80, agility: 90, catch: 90, throw: 75, tackle: 65, block: 50 } },
  { id: 'meta-knight', name: 'Meta Knight', height: 62, color: '#6c7ad8', stats: { offensiveInsight: 80, defensiveInsight: 85, strength: 65, speed: 90, agility: 95, catch: 95, throw: 75, tackle: 50, block: 40 } },
  { id: 'link', name: 'Link', height: 67, color: '#6fcf6f', stats: { offensiveInsight: 80, defensiveInsight: 85, strength: 75, speed: 75, agility: 80, catch: 80, throw: 80, tackle: 70, block: 50 } },
  { id: 'zelda', name: 'Zelda', height: 67, color: '#e8c8ff', stats: { offensiveInsight: 100, defensiveInsight: 95, strength: 50, speed: 65, agility: 80, catch: 85, throw: 100, tackle: 45, block: 55 } },
  { id: 'sheik', name: 'Sheik', height: 67, color: '#8090b0', stats: { offensiveInsight: 85, defensiveInsight: 90, strength: 50, speed: 95, agility: 95, catch: 90, throw: 80, tackle: 55, block: 35 } },
  { id: 'ganondorf', name: 'Ganondorf', height: 86, color: '#b05050', stats: { offensiveInsight: 85, defensiveInsight: 90, strength: 100, speed: 35, agility: 35, catch: 55, throw: 80, tackle: 100, block: 95 } },
];

/**
 * How wide each character is built, relative to a Human of the same height (1). It sets the
 * 3D model's width (web/replay3d.ts) and, with height, the player's width in the simulation:
 * how close they can get to others, how far they reach to block, tackle and catch.
 * Some ids here aren't on the roster yet; they have 3D models ready.
 */
export const BUILDS: Readonly<Record<string, number>> = {
  mario: 1.25,
  luigi: 0.95,
  peach: 0.72,
  wario: 1.6,
  bowser: 1.55,
  'donkey-kong': 1.5,
  sonic: 0.82,
  yoshi: 1.05,
  'diddy-kong': 0.85,
  'bowser-jr': 1.1,
  'king-k-rool': 1.6,
  'king-dedede': 1.6,
  kirby: 1.25,
  'meta-knight': 1.15,
  link: 0.95,
  zelda: 0.72,
  sheik: 0.8,
  ganondorf: 1.5,
  cloud: 0.95,
  bayonetta: 0.68,
  daisy: 0.72,
};

/** A character's build (1 = Human). */
export const buildOf = (id: string): number => BUILDS[id] ?? 1;

/** A character's body width in yards: wider builds and taller characters take up more room. */
export const widthOf = (id: string): number => (BODY.width * buildOf(id) * kindOf(id).height) / HUMAN_HEIGHT;

const BY_ID = new Map(CHARACTER_KINDS.map((k) => [k.id, k]));

/** The character with this id, or Human if there is none. */
export const kindOf = (id: string | undefined): CharacterKind => BY_ID.get(id ?? HUMAN) ?? BY_ID.get(HUMAN)!;

/** The stats a character plays with in a spot: their own, or the spot's defaults for Human. */
export function statsFor(kindId: string, spotDefaults: Stats): Stats {
  return { ...(kindOf(kindId).stats ?? spotDefaults) };
}

/** 5' 11" */
export const heightText = (inches: number) => `${Math.floor(inches / 12)}' ${inches % 12}"`;

/** Up to two initials for the face tile: "DK" for Donkey Kong, "M" for Mario. */
export const initials = (name: string) =>
  name
    .split(/[\s.]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase())
    .slice(0, 2)
    .join('');
