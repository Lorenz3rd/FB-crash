import { Attributes, AttributeKey, Stats } from './types';

/**
 * How each simulation attribute is made from the nine stats. Weights in each row add to 1.
 * Awareness (reaction time) is half the better of the two Insight stats (reading the play)
 * and half agility (quickness).
 */
export const ATTRIBUTE_MIX: Record<Exclude<AttributeKey, 'awareness'>, Partial<Stats>> = {
  speed: { speed: 1 },
  acceleration: { speed: 0.6, agility: 0.4 },
  agility: { agility: 1 },
  strength: { strength: 1 },
  offensiveInsight: { offensiveInsight: 1 },
  defensiveInsight: { defensiveInsight: 1 },
  throwPower: { throw: 1 },
  throwAccuracy: { throw: 1 },
  catching: { catch: 1 },
  routeRunning: { agility: 0.6, catch: 0.4 },
  carrying: { strength: 0.4, catch: 0.3, agility: 0.3 },
  blocking: { block: 1 },
  blockShedding: { strength: 0.5, block: 0.5 },
  tackling: { tackle: 1 },
  coverage: { agility: 0.6, catch: 0.4 },
};

export function deriveAttributes(s: Stats): Attributes {
  const a = { awareness: 0.5 * Math.max(s.offensiveInsight, s.defensiveInsight) + 0.5 * s.agility } as Attributes;
  for (const [key, mix] of Object.entries(ATTRIBUTE_MIX) as [keyof typeof ATTRIBUTE_MIX, Partial<Stats>][]) {
    let v = 0;
    for (const [stat, w] of Object.entries(mix) as [keyof Stats, number][]) v += s[stat] * w;
    a[key] = v;
  }
  return a;
}
