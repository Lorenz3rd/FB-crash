/**
 * The characters a team can pick on the character select screen.
 *
 * "Human" is the default: a plain humanoid with the position's default stats
 * (src/game/team.ts). Every other character is a stat adjustment on top of the
 * spot's default stats, so a stone golem is a great lineman and a poor receiver
 * but still a better lineman than receiver wherever you put him. Each character's
 * adjustments add up to zero, so picking one is a trade-off rather than an upgrade.
 *
 * Faces are emoji on a colored disc for now; real portraits can replace them later.
 */
import { Stats, STAT_KEYS } from '../sim';

export interface CharacterKind {
  id: string;
  name: string;
  /** The world they come from. */
  world: string;
  /** One line about how they play. */
  blurb: string;
  /** Face shown on the select screen and the roster. */
  face: string;
  /** Background color of the face disc (CSS). */
  color: string;
  /** Added to the spot's default stats. */
  mods: Partial<Stats>;
}

export const HUMAN = 'human';

export const CHARACTER_KINDS: readonly CharacterKind[] = [
  { id: HUMAN, name: 'Human', world: 'Hometown', blurb: 'The standard player for every spot.', face: '🧑', color: '#ffd9a8', mods: {} },
  { id: 'brick', name: 'Brick', world: 'Rockfall Canyon', blurb: 'A stone golem. Immovable on the line, slow in space.', face: '🗿', color: '#b7a58c', mods: { strength: 16, block: 12, tackle: 8, speed: -14, agility: -14, catch: -8 } },
  { id: 'big-mo', name: 'Big Mo', world: 'Frost Peaks', blurb: 'A friendly yeti who hits like an avalanche.', face: '🐻‍❄️', color: '#cfeefe', mods: { strength: 18, tackle: 12, speed: -10, catch: -10, agility: -10 } },
  { id: 'sir-roar', name: 'Sir Roar', world: 'Castle Kingdom', blurb: 'A lion knight. Strong blocker and sure tackler.', face: '🦁', color: '#ffcf5a', mods: { block: 10, strength: 8, tackle: 6, speed: -8, agility: -8, catch: -8 } },
  { id: 'blaze', name: 'Blaze', world: 'Volcano Isle', blurb: 'A fire dragon. Fast and fierce, not much of a thinker.', face: '🐲', color: '#ff8a5c', mods: { speed: 8, strength: 6, tackle: 6, offensiveInsight: -10, defensiveInsight: -10 } },
  { id: 'professor-hoot', name: 'Professor Hoot', world: 'Moonlit Woods', blurb: 'An owl wizard who reads every play before the snap.', face: '🦉', color: '#b49be8', mods: { offensiveInsight: 14, defensiveInsight: 14, throw: 6, strength: -12, speed: -12, agility: -10 } },
  { id: 'astra', name: 'Astra', world: 'Star Station', blurb: 'A space explorer with a laser-guided arm.', face: '👩‍🚀', color: '#9fc3ff', mods: { throw: 14, offensiveInsight: 8, catch: 6, tackle: -10, strength: -10, block: -8 } },
  { id: 'captain-gill', name: 'Captain Gill', world: 'Coral Cove', blurb: 'A pirate fish with the stickiest fins on the sea.', face: '🐠', color: '#7fe0d8', mods: { catch: 14, throw: 6, agility: 4, tackle: -10, strength: -8, defensiveInsight: -6 } },
  { id: 'zip', name: 'Zip', world: 'Neon City', blurb: 'A speedy robot. Fast hands, light frame.', face: '🤖', color: '#c4d0dc', mods: { speed: 12, agility: 8, catch: 4, strength: -12, block: -8, tackle: -4 } },
  { id: 'bolt', name: 'Bolt', world: 'Carrot Fields', blurb: 'The fastest bunny alive. Hard to catch, easy to knock over.', face: '🐰', color: '#ffd1e6', mods: { speed: 14, agility: 10, strength: -12, tackle: -6, block: -6 } },
  { id: 'mimi', name: 'Mimi', world: 'Bamboo Valley', blurb: 'A ninja cat who always lands on her feet.', face: '🐱', color: '#ffe08a', mods: { agility: 14, speed: 6, defensiveInsight: 6, strength: -12, block: -8, throw: -6 } },
  { id: 'sprout', name: 'Sprout', world: 'Mushroom Meadow', blurb: 'A nimble mushroom kid with soft hands.', face: '🍄', color: '#ff9e9e', mods: { agility: 10, catch: 8, defensiveInsight: 4, strength: -10, block: -6, throw: -6 } },
];

const BY_ID = new Map(CHARACTER_KINDS.map((k) => [k.id, k]));

/** The character with this id, or Human if there is none. */
export const kindOf = (id: string | undefined): CharacterKind => BY_ID.get(id ?? HUMAN) ?? BY_ID.get(HUMAN)!;

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

/** A spot's default stats with the character's adjustments, kept within 0 to 100. */
export function statsFor(kindId: string, spotDefaults: Stats): Stats {
  const mods = kindOf(kindId).mods;
  const out = {} as Stats;
  for (const k of STAT_KEYS) out[k] = clamp(spotDefaults[k] + (mods[k] ?? 0));
  return out;
}
