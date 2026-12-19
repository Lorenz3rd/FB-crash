import { simulatePlay, PlayResult } from './engine';
import { DefensivePlay, OffensivePlay } from './plays';
import { DefenseLineup, GameMode, OffenseLineup } from './types';

export interface MatchupSummary {
  offense: string;
  defense: string;
  plays: number;
  avgYards: number;
  medianYards: number;
  /** How spread out the results are (yards). Lower = more consistent. */
  stdDevYards: number;
  /** The middle 50% of plays gained between these two numbers. */
  p25Yards: number;
  p75Yards: number;
  /** Stopped for 1 yard or less. */
  stuffRate: number;
  /** Gained 4+ yards (a "successful" play). */
  successRate: number;
  /** 15+ yard gains. */
  explosiveRate: number;
  completionRate: number | null;
  sackRate: number;
  turnoverRate: number;
  touchdownRate: number;
  avgBrokenTackles: number;
  outcomes: Record<string, number>;
  targets: Record<string, number>;
}

export function runMatchup(
  offense: OffenseLineup,
  defense: DefenseLineup,
  offPlay: OffensivePlay,
  defPlay: DefensivePlay,
  plays: number,
  seedBase = 1,
  mode: GameMode = '7v7',
): { summary: MatchupSummary; results: PlayResult[] } {
  const results: PlayResult[] = [];
  for (let i = 0; i < plays; i++) {
    results.push(simulatePlay(offense, defense, offPlay, defPlay, { seed: seedBase * 100003 + i * 7919, mode }));
  }
  return { summary: summarize(offPlay.id, defPlay.id, results), results };
}

export function summarize(offense: string, defense: string, results: PlayResult[]): MatchupSummary {
  const n = results.length;
  const yards = results.map((r) => r.yards).sort((a, b) => a - b);
  const passes = results.filter((r) => r.passAttempted);
  const mean = yards.reduce((a, b) => a + b, 0) / n;
  const count = (f: (r: PlayResult) => boolean) => results.filter(f).length;
  const outcomes: Record<string, number> = {};
  const targets: Record<string, number> = {};
  for (const r of results) {
    outcomes[r.kind] = (outcomes[r.kind] ?? 0) + 1;
    if (r.target) targets[r.target] = (targets[r.target] ?? 0) + 1;
  }
  return {
    offense,
    defense,
    plays: n,
    avgYards: round(mean),
    medianYards: yards[Math.floor(n / 2)],
    stdDevYards: round(Math.sqrt(yards.reduce((a, y) => a + (y - mean) ** 2, 0) / n)),
    p25Yards: yards[Math.floor(n * 0.25)],
    p75Yards: yards[Math.floor(n * 0.75)],
    stuffRate: round(count((r) => r.yards <= 1) / n),
    successRate: round(count((r) => r.yards >= 4) / n),
    explosiveRate: round(count((r) => r.yards >= 15) / n),
    completionRate: passes.length ? round(passes.filter((r) => r.kind === 'complete').length / passes.length) : null,
    sackRate: round(count((r) => r.kind === 'sack') / n),
    turnoverRate: round(count((r) => r.turnover) / n),
    touchdownRate: round(count((r) => r.touchdown) / n),
    avgBrokenTackles: round(results.reduce((a, r) => a + r.brokenTackles, 0) / n),
    outcomes,
    targets,
  };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
