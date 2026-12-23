import { describe, expect, it } from 'vitest';
import { DefensivePlay, OffensivePlay, simulateKick, simulatePlay } from '../src/sim';
import { playbookFor } from '../src/game/playbook';
import { defaultTeam, lineups } from '../src/game/team';
import * as ex from '../src/game/exhibition';
import * as qc from '../src/game/quickcrash';

/** Whole games, both game types on both field sizes, calling every play in the book (what two phones can do). */
describe.each(['7v7', '11v11'] as const)('full games in %s', (mode) => {
  const pb = playbookFor(mode);
  const home = lineups(defaultTeam('HOME', mode));
  const away = lineups(defaultTeam('AWAY', mode));
  const lu = (t: 'home' | 'away') => (t === 'home' ? home : away);

  it('plays a Quick Crash game to the end', () => {
    let g = qc.newGame('home', mode);
    for (let i = 0; i < 400 && !g.over; i++) {
      const off = pb.offense[i % pb.offense.length] as OffensivePlay;
      const def = pb.defense[(i * 5) % pb.defense.length] as DefensivePlay;
      const r = simulatePlay(lu(g.offense).off, lu(qc.other(g.offense)).def, off, def, { seed: i + 1, record: false, lineOfScrimmage: g.ballOn, mode });
      g = qc.applyPlay(g, r).state;
    }
    expect(g.over).toBe(true);
    expect(g.drives).toHaveLength(4);
  });

  it('plays a timed Exhibition game with kickoffs, punts and field goals to the end', () => {
    let g = ex.newGame('away', mode, 1);
    const seen = new Set<string>();
    for (let i = 0; i < 600 && !g.over; i++) {
      const o = lu(g.offense).off;
      const d = lu(ex.other(g.offense)).def;
      const common = { seed: i + 1, record: false, lineOfScrimmage: g.ballOn, mode } as const;
      if (g.phase === 'kickoff') {
        g = ex.applyKick(g, simulateKick('kickoff', o, d, common)).state;
        seen.add('kickoff');
      } else if (g.down >= 4 && i % 3 === 0) {
        g = ex.applyKick(g, simulateKick('punt', o, d, common)).state;
        seen.add('punt');
      } else if (i % 7 === 0) {
        g = ex.applyKick(g, simulateKick('fieldgoal', o, d, common)).state;
        seen.add('fieldgoal');
      } else {
        const r = simulatePlay(o, d, pb.offense[i % pb.offense.length] as OffensivePlay, pb.defense[(i * 5) % pb.defense.length] as DefensivePlay, common);
        g = ex.applyPlay(g, r).state;
      }
      expect(g.ballOn).toBeGreaterThanOrEqual(0);
      expect(g.ballOn).toBeLessThanOrEqual(g.mode === '11v11' ? 100 : 80);
    }
    expect(g.over).toBe(true);
    expect(g.quarter).toBe(4);
    expect(seen.has('kickoff')).toBe(true);
  });
});
