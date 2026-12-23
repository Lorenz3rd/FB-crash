import { describe, expect, it } from 'vitest';
import { fieldFor, fieldGoalChance, GameMode, KickResult, KickType, pickKicker, simulateKick } from '../src/sim';
import { defaultTeam, lineups } from '../src/game/team';
import { addKick, newBoxScore } from '../src/game/boxscore';
import { choreograph } from '../web/anim';
import { buildCues } from '../web/audio';

const team = (id: string, stats: { strength?: number; agility?: number } = {}, mode: GameMode = '7v7') => {
  const t = defaultTeam(id, mode);
  for (const c of t) c.stats = { ...c.stats, ...stats };
  return lineups(t);
};
const def = team('AWAY').def;
const many = (type: KickType, stats: { strength: number; agility: number }, los = 30, n = 300): KickResult[] => {
  const off = team('HOME', stats).off;
  return Array.from({ length: n }, (_, i) => simulateKick(type, off, def, { seed: i + 1, lineOfScrimmage: los }));
};
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const share = (rs: KickResult[], outcome: string) => rs.filter((r) => r.outcome === outcome).length / rs.length;

describe('kicking', () => {
  it('is the same every time for a seed', () => {
    const off = team('HOME').off;
    for (const type of ['kickoff', 'punt', 'fieldgoal'] as const) {
      const run = () => simulateKick(type, off, def, { seed: 11, lineOfScrimmage: 45, record: true });
      expect(run()).toEqual(run());
    }
  });

  it('Strength adds distance', () => {
    for (const type of ['kickoff', 'punt'] as const) {
      const weak = mean(many(type, { strength: 20, agility: 60 }).map((r) => r.distance));
      const strong = mean(many(type, { strength: 80, agility: 60 }).map((r) => r.distance));
      expect(strong - weak).toBeGreaterThan(10);
    }
    expect(share(many('fieldgoal', { strength: 90, agility: 80 }, 50), 'good')).toBeGreaterThan(0.7); // 47 yards
    expect(share(many('fieldgoal', { strength: 30, agility: 80 }, 50), 'good')).toBeLessThan(0.05);
  });

  it('Agility adds accuracy', () => {
    const wild = share(many('fieldgoal', { strength: 90, agility: 10 }, 55), 'good');
    const straight = share(many('fieldgoal', { strength: 90, agility: 95 }, 55), 'good');
    expect(straight - wild).toBeGreaterThan(0.25);
  });

  it('shows field goal odds that match what happens', () => {
    for (const [stats, los] of [[{ strength: 82, agility: 53 }, 55], [{ strength: 60, agility: 60 }, 60], [{ strength: 100, agility: 20 }, 45]] as const) {
      const odds = fieldGoalChance(stats, 97 - los);
      expect(Math.abs(share(many('fieldgoal', stats, los, 600), 'good') - odds)).toBeLessThan(0.09);
    }
  });

  it('sends out the best kicker', () => {
    const t = defaultTeam('HOME');
    t.find((c) => c.off === 'Z')!.stats = { ...t[0].stats, strength: 100, agility: 100 };
    for (const type of ['kickoff', 'punt', 'fieldgoal'] as const) expect(pickKicker(type, lineups(t).off, 40)).toBe('Z');
  });

  it('gives sensible results in both modes, wherever the ball is', () => {
    for (const mode of ['7v7', '11v11'] as const) {
      const F = fieldFor(mode);
      const off = team('HOME', {}, mode).off;
      const d = team('AWAY', {}, mode).def;
      for (const type of ['kickoff', 'punt', 'fieldgoal'] as const)
        for (let seed = 1; seed <= 60; seed++) {
          const r = simulateKick(type, off, d, { seed, lineOfScrimmage: 1 + ((seed * 7) % (F.length - 2)), mode, record: true });
          expect(r.endX).toBeGreaterThanOrEqual(type === 'fieldgoal' ? -HOLD : 0);
          expect(r.endX).toBeLessThanOrEqual(F.length);
          expect(r.duration).toBeLessThan(25);
          expect(r.frames!.every((f) => f.players.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))).toBe(true);
          expect(r.frames!.at(-1)!.t).toBeCloseTo(r.duration, 1);
        }
    }
  });

  it('gives the 3D view a kick, a catch and a tackle to animate', () => {
    const off = team('HOME').off;
    const r = Array.from({ length: 50 }, (_, i) => simulateKick('punt', off, def, { seed: i + 1, lineOfScrimmage: 25, record: true })).find((k) => k.credits.tackler)!;
    const plan = choreograph(r);
    const kinds = plan.actions.map((a) => a.kind);
    expect(kinds).toContain('kick');
    expect(kinds).not.toContain('throw');
    expect(plan.actions.some((a) => a.kind === 'catch' && a.id === def[r.credits.returner!]!.id)).toBe(true);
    expect(plan.ragdolls.has(def[r.credits.returner!]!.id)).toBe(true);
    expect(buildCues(plan, r.duration).some((c) => c.kind === 'kick')).toBe(true);
  });

  it('records kicks and returns in the box score', () => {
    const off = team('HOME').off;
    const r = simulateKick('fieldgoal', off, def, { seed: 3, lineOfScrimmage: 70 });
    const box = addKick(newBoxScore(), 'home', off, def, r);
    expect(box.home[off[r.credits.kicker]!.id]).toMatchObject({ fgAtt: 1, fgMade: r.outcome === 'good' ? 1 : 0 });
  });
});

const HOLD = 7;
