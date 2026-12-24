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

/** What a character is known for. Groups the character select screen; `color` is the group's border. */
export const CATEGORIES = [
  { id: 'all-around', label: 'All-Around', color: '#ffc81e' },
  { id: 'speed', label: 'Speed', color: '#2f7df0' },
  { id: 'strength', label: 'Strength', color: '#e5392f' },
  { id: 'skill', label: 'Skill', color: '#2faa4a' },
  { id: 'intellect', label: 'Intellect', color: '#8a4fd8' },
] as const;
export type Category = (typeof CATEGORIES)[number]['id'];

/** A position group, or `All` for characters who fit anywhere on that side of the ball. */
export type OffenseSpot = 'QB' | 'RB' | 'WR' | 'OL' | 'All';
export type DefenseSpot = 'DL' | 'LB' | 'CB' | 'S' | 'All';

export interface CharacterKind {
  id: string;
  name: string;
  /** Height in inches. Scales the 3D model (Human is the reference). */
  height: number;
  /** Background color of the face tile (CSS). */
  color: string;
  /** Their group on the select screen. Missing means not sorted yet (and Human). */
  category?: Category;
  /** Their best position on each side of the ball, chosen by hand. Only a hint: anyone can play anywhere. */
  best?: { off: OffenseSpot; def: DefenseSpot };
  /** One line about how they play, shown on the select screen. */
  description?: string;
  /** The character's stats. Missing (Human) means the spot's default stats. */
  stats?: Stats;
}

export const HUMAN = 'human';
/** Human height, and the height the 3D model is built at (scale 1). */
export const HUMAN_HEIGHT = 72;

export const CHARACTER_KINDS: readonly CharacterKind[] = [
  { id: HUMAN, name: 'Human', height: HUMAN_HEIGHT, color: '#ffd9a8' },
  { id: 'lil-shawty', name: 'Lil Shawty', height: 71, color: '#ff9ecb', stats: { offensiveInsight: 100, defensiveInsight: 100, strength: 100, speed: 100, agility: 100, catch: 100, throw: 100, tackle: 100, block: 100 } },
  { id: 'levon', name: 'Levon', height: 73, color: '#8fd3ff', stats: { offensiveInsight: 100, defensiveInsight: 100, strength: 100, speed: 100, agility: 100, catch: 100, throw: 100, tackle: 100, block: 100 } },
  { id: 'mario', name: 'Mario', height: 64, color: '#ff5a4e', category: 'all-around', best: { off: 'All', def: 'All' }, description: 'All around player', stats: { offensiveInsight: 60, defensiveInsight: 60, strength: 60, speed: 60, agility: 60, catch: 60, throw: 60, tackle: 60, block: 60 } },
  { id: 'luigi', name: 'Luigi', height: 69, color: '#4fd06a', category: 'all-around', best: { off: 'All', def: 'All' }, description: 'All around player who favors offensive skill', stats: { offensiveInsight: 70, defensiveInsight: 50, strength: 60, speed: 60, agility: 60, catch: 80, throw: 70, tackle: 40, block: 50 } },
  { id: 'peach', name: 'Peach', height: 71, color: '#ffb3d9', category: 'intellect', best: { off: 'RB', def: 'CB' }, description: 'A quick skill player who lacks gusto in the trenches', stats: { offensiveInsight: 85, defensiveInsight: 70, strength: 40, speed: 70, agility: 75, catch: 65, throw: 55, tackle: 50, block: 30 } },
  { id: 'daisy', name: 'Daisy', height: 71, color: '#ffb347', category: 'intellect', best: { off: 'WR', def: 'LB' }, description: 'All around player with a keen eye on defense', stats: { offensiveInsight: 50, defensiveInsight: 90, strength: 55, speed: 65, agility: 70, catch: 65, throw: 30, tackle: 70, block: 45 } },
  { id: 'yoshi', name: 'Yoshi', height: 67, color: '#7ee07e', category: 'speed', best: { off: 'WR', def: 'CB' }, description: 'Fast and good hands, but not the most intelligent', stats: { offensiveInsight: 55, defensiveInsight: 30, strength: 55, speed: 85, agility: 90, catch: 90, throw: 40, tackle: 45, block: 50 } },
  { id: 'donkey-kong', name: 'Donkey Kong', height: 85, color: '#b07a4a', category: 'strength', best: { off: 'QB', def: 'DL' }, description: 'A big body with a sneaky good arm', stats: { offensiveInsight: 60, defensiveInsight: 45, strength: 100, speed: 55, agility: 30, catch: 40, throw: 95, tackle: 65, block: 50 } },
  { id: 'diddy-kong', name: 'Diddy Kong', height: 62, color: '#e0a060', category: 'speed', best: { off: 'WR', def: 'CB' }, description: 'Quick and accurate but prone to mistakes', stats: { offensiveInsight: 30, defensiveInsight: 45, strength: 55, speed: 85, agility: 85, catch: 60, throw: 80, tackle: 55, block: 45 } },
  { id: 'wario', name: 'Wario', height: 62, color: '#ffe14a', category: 'strength', best: { off: 'OL', def: 'DL' }, description: 'Agile blocker', stats: { offensiveInsight: 50, defensiveInsight: 55, strength: 75, speed: 65, agility: 75, catch: 50, throw: 30, tackle: 45, block: 95 } },
  { id: 'bowser', name: 'Bowser', height: 88, color: '#f0a030', category: 'strength', best: { off: 'OL', def: 'DL' }, description: 'A terrifying defender who lacks finesse', stats: { offensiveInsight: 45, defensiveInsight: 65, strength: 95, speed: 50, agility: 45, catch: 30, throw: 30, tackle: 95, block: 85 } },
  { id: 'bowser-jr', name: 'Bowser Jr.', height: 61, color: '#9be060', category: 'all-around', best: { off: 'OL', def: 'LB' }, description: 'All around gadget player', stats: { offensiveInsight: 50, defensiveInsight: 70, strength: 60, speed: 60, agility: 55, catch: 50, throw: 70, tackle: 70, block: 55 } },
  { id: 'king-k-rool', name: 'King K. Rool', height: 84, color: '#7fb04a', category: 'strength', best: { off: 'OL', def: 'DL' }, description: 'A truly elite blocker and physical presence who lacks quickness on his feet', stats: { offensiveInsight: 75, defensiveInsight: 55, strength: 80, speed: 20, agility: 25, catch: 50, throw: 65, tackle: 70, block: 100 } },
  { id: 'sonic', name: 'Sonic', height: 61, color: '#4a8cff', category: 'speed', best: { off: 'RB', def: 'CB' }, description: 'Fast', stats: { offensiveInsight: 65, defensiveInsight: 65, strength: 50, speed: 100, agility: 100, catch: 40, throw: 35, tackle: 40, block: 45 } },
  { id: 'king-dedede', name: 'King Dedede', height: 80, color: '#ff6f6f', category: 'strength', best: { off: 'OL', def: 'DL' }, description: 'A strong blocker with unique catching abilities', stats: { offensiveInsight: 65, defensiveInsight: 60, strength: 80, speed: 35, agility: 40, catch: 80, throw: 45, tackle: 50, block: 85 } },
  { id: 'kirby', name: 'Kirby', height: 62, color: '#ffc0e0', category: 'all-around', best: { off: 'WR', def: 'S' }, description: 'Elite catcher', stats: { offensiveInsight: 70, defensiveInsight: 50, strength: 60, speed: 55, agility: 60, catch: 100, throw: 55, tackle: 45, block: 45 } },
  { id: 'meta-knight', name: 'Meta Knight', height: 62, color: '#6c7ad8', category: 'skill', best: { off: 'All', def: 'All' }, description: 'Toolsy odd job gadget player', stats: { offensiveInsight: 45, defensiveInsight: 45, strength: 50, speed: 50, agility: 60, catch: 65, throw: 80, tackle: 70, block: 75 } },
  { id: 'link', name: 'Link', height: 67, color: '#6fcf6f', category: 'skill', best: { off: 'QB', def: 'CB' }, description: 'All around offensive player', stats: { offensiveInsight: 80, defensiveInsight: 35, strength: 45, speed: 60, agility: 65, catch: 75, throw: 90, tackle: 40, block: 50 } },
  { id: 'zelda', name: 'Zelda', height: 67, color: '#e8c8ff', category: 'intellect', best: { off: 'QB', def: 'S' }, description: 'A brilliant mind but lacking physical tools', stats: { offensiveInsight: 100, defensiveInsight: 95, strength: 40, speed: 55, agility: 50, catch: 65, throw: 65, tackle: 35, block: 35 } },
  { id: 'sheik', name: 'Sheik', height: 67, color: '#8090b0', category: 'skill', best: { off: 'QB', def: 'All' }, description: 'Unique skills set of throwing and tackling', stats: { offensiveInsight: 60, defensiveInsight: 55, strength: 30, speed: 70, agility: 80, catch: 45, throw: 90, tackle: 90, block: 20 } },
  { id: 'ganondorf', name: 'Ganondorf', height: 86, color: '#b05050', category: 'intellect', best: { off: 'OL', def: 'DL' }, description: "A tactical and powerful defender who can't be bothered by offensive matters", stats: { offensiveInsight: 65, defensiveInsight: 100, strength: 85, speed: 35, agility: 40, catch: 25, throw: 25, tackle: 100, block: 65 } },
  { id: 'cloud', name: 'Cloud', height: 72, color: '#f2d24a', category: 'all-around', best: { off: 'All', def: 'All' }, description: 'All around aggressive attacker', stats: { offensiveInsight: 55, defensiveInsight: 55, strength: 75, speed: 75, agility: 75, catch: 40, throw: 35, tackle: 65, block: 65 } },
  { id: 'bayonetta', name: 'Bayonetta', height: 74, color: '#a878e0', category: 'speed', best: { off: 'RB', def: 'CB' }, description: 'Agile quick and smart defender', stats: { offensiveInsight: 55, defensiveInsight: 80, strength: 50, speed: 80, agility: 95, catch: 55, throw: 35, tackle: 70, block: 20 } },
  { id: 'samus', name: 'Samus', height: 75, color: '#5fc7c0', category: 'skill', best: { off: 'OL', def: 'LB' }, stats: { offensiveInsight: 45, defensiveInsight: 55, strength: 70, speed: 55, agility: 50, catch: 60, throw: 70, tackle: 65, block: 70 } },
  { id: 'rodrae', name: 'Rodrae', height: 56, color: '#e3c48a', description: "The cutest kid. He's behind but he tries.", stats: { offensiveInsight: 40, defensiveInsight: 75, strength: 85, speed: 65, agility: 75, catch: 90, throw: 90, tackle: 100, block: 95 } },
];

/**
 * How wide each character is built, relative to a Human of the same height (1). It sets the
 * 3D model's width (web/replay3d.ts) and, with height, the player's width in the simulation:
 * how close they can get to others, how far they reach to block, tackle and catch.
 * */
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
  rodrae: 1.25,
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

/** The character's group, or undefined if they aren't in one yet. */
export const categoryOf = (kind: CharacterKind) => CATEGORIES.find((c) => c.id === kind.category);

/** Up to two initials for the face tile: "DK" for Donkey Kong, "M" for Mario. */
export const initials = (name: string) =>
  name
    .split(/[\s.]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase())
    .slice(0, 2)
    .join('');
