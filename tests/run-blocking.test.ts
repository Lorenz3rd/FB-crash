import { describe, expect, it } from 'vitest';
import { kindOf, widthOf } from '../src/game/characters';
import { GAME_DEFENSE, GAME_OFFENSE } from '../src/game/playbook';
import { Frame, makeDefense, makeOffense, simulatePlay, Stats } from '../src/sim';
import { deriveAttributes } from '../src/sim/attributes';
import { armTackleChance } from '../src/sim/engine';

const play = (id: string) => GAME_OFFENSE.find((p) => p.id === id)!;
const at = (f: Frame, slot: string) => f.players.find((p) => p.slot === slot)!;

/** The left guard blocks the left defensive tackle on inside runs: how far he moves him, and how often he loses him. */
function duel(blocker: Partial<Stats>, defender: Partial<Stats>, widths?: [number, number]) {
  const offense = makeOffense('HOME');
  const defense = makeDefense('AWAY');
  offense.LG = { ...offense.LG, stats: { ...offense.LG.stats, ...blocker }, ...(widths && { width: widths[0] }) };
  defense.DL1 = { ...defense.DL1, stats: { ...defense.DL1.stats, ...defender }, ...(widths && { width: widths[1] }) };
  let blocks = 0;
  let pushed = 0;
  let shed = 0;
  for (const call of GAME_DEFENSE) {
    for (let i = 0; i < 25; i++) {
      const frames = simulatePlay(offense, defense, play('inside-run'), call, { seed: 77 + i * 7919, record: true }).frames!;
      const start = frames.findIndex((f) => at(f, 'DL1').engaged && at(f, 'LG').engaged);
      if (start < 0) continue;
      let end = start;
      while (end + 1 < frames.length && at(frames[end + 1], 'DL1').engaged) end++;
      blocks++;
      pushed += at(frames[end], 'DL1').x - at(frames[start], 'DL1').x;
      if (frames.slice(start, end + 2).some((f) => at(f, 'DL1').shed?.won)) shed++;
    }
  }
  return { pushed: pushed / blocks, shed: shed / blocks };
}

describe('run blocking', () => {
  it('Block decides whether the defender gets past; Strength decides who gets pushed', () => {
    const highBlock = duel({ block: 95, strength: 65 }, {});
    const highStrength = duel({ block: 65, strength: 95 }, {});
    expect(highBlock.shed).toBeLessThan(highStrength.shed - 0.15);
    expect(highStrength.pushed).toBeGreaterThan(highBlock.pushed + 0.4);
  });

  it('Bowser drives Sheik well off the ball, and Sheik cannot move Bowser', () => {
    const [bowser, sheik] = ['bowser', 'sheik'].map((id) => ({ stats: kindOf(id).stats!, width: widthOf(id) }));
    expect(duel(bowser.stats, sheik.stats, [bowser.width, sheik.width]).pushed).toBeGreaterThan(2);
    expect(duel(sheik.stats, bowser.stats, [sheik.width, bowser.width]).pushed).toBeLessThan(0);
  });

  it('receivers block their corner, and nobody blocking starts slower than the back', () => {
    const offense = makeOffense('HOME');
    const defense = makeDefense('AWAY');
    const moved: Record<string, number> = { RB: 0, C: 0, X: 0, Z: 0 };
    let corner = 0;
    let chances = 0;
    for (const call of GAME_DEFENSE) {
      for (let i = 0; i < 25; i++) {
        const { frames, snapT } = simulatePlay(offense, defense, play('inside-run'), call, { seed: 5 + i * 7919, record: true });
        const later = frames!.find((f) => f.t >= snapT + 0.3)!;
        for (const slot of Object.keys(moved)) moved[slot] += Math.hypot(at(later, slot).x - at(frames![0], slot).x, at(later, slot).y - at(frames![0], slot).y);
        for (const [wr, cb] of [['X', 'CB1'], ['Z', 'CB2']]) {
          chances++;
          if (frames!.some((f) => at(f, wr).engaged && at(f, cb).engaged && Math.hypot(at(f, wr).x - at(f, cb).x, at(f, wr).y - at(f, cb).y) < 2)) corner++;
        }
      }
    }
    expect(corner / chances).toBeGreaterThan(0.75);
    for (const slot of ['C', 'X', 'Z']) expect(moved[slot]).toBeGreaterThanOrEqual(moved.RB);
  });
});

describe('arm tackles by blocked defenders', () => {
  const attrs = (stats: Partial<Stats>, side: 'off' | 'def') =>
    deriveAttributes({ ...(side === 'off' ? makeOffense('H').RB : makeDefense('A').DL1).stats, ...stats }, side);
  const runner = attrs({}, 'off');

  it('take both strength and good tackling, and stay rare even then', () => {
    expect(armTackleChance(attrs({ tackle: 100, strength: 60 }, 'def'), runner)).toBe(0);
    expect(armTackleChance(attrs({ tackle: 70, strength: 100 }, 'def'), runner)).toBe(0);
    expect(armTackleChance(attrs({}, 'def'), runner)).toBeLessThan(0.01);
    const best = armTackleChance(attrs({ tackle: 100, strength: 100 }, 'def'), runner);
    expect(best).toBeGreaterThan(0.04);
    expect(best).toBeLessThan(0.14);
  });
});

describe('trucking', () => {
  /** Broken tackles per inside run with every player on each side the same character. */
  const broken = (offId: string, defId: string) => {
    const team = <L extends object>(lineup: L, id: string) =>
      Object.fromEntries(Object.entries(lineup).map(([slot, p]) => [slot, { ...p, stats: kindOf(id).stats!, width: widthOf(id) }])) as L;
    const offense = team(makeOffense('HOME'), offId);
    const defense = team(makeDefense('AWAY'), defId);
    let total = 0;
    const n = 300;
    for (let i = 0; i < n; i++) total += simulatePlay(offense, defense, play('inside-run'), GAME_DEFENSE[i % GAME_DEFENSE.length], { seed: 9 + i * 7919 }).brokenTackles;
    return total / n;
  };

  it('a strong runner trucks weak defenders, but not strong ones', () => {
    const vsLink = broken('bowser', 'link');
    expect(vsLink).toBeGreaterThan(1.2);
    expect(vsLink).toBeLessThan(1.9);
    expect(broken('bowser', 'bowser')).toBeLessThan(0.4);
  });
});
