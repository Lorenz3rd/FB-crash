import { describe, expect, it } from 'vitest';
import { simulatePlay } from '../src/sim';
import { defaultTeam, lineups } from '../src/game/team';
import { GAME_DEFENSE, GAME_OFFENSE } from '../src/game/playbook';
import { addPlay, newBoxScore, teamTotals } from '../src/game/boxscore';

describe('box score', () => {
  it('credits every play to characters on the right team and adds up', () => {
    const home = lineups(defaultTeam('HOME'));
    const away = lineups(defaultTeam('AWAY'));
    let box = newBoxScore();
    let plays = 0;
    let completions = 0;
    let interceptions = 0;
    let sacks = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const o = GAME_OFFENSE[seed % GAME_OFFENSE.length];
      const d = GAME_DEFENSE[seed % GAME_DEFENSE.length];
      const r = simulatePlay(home.off, away.def, o, d, { seed });
      box = addPlay(box, 'home', home.off, away.def, r);
      plays++;
      if (r.kind === 'complete') completions++;
      if (r.kind === 'interception') interceptions++;
      if (r.kind === 'sack') sacks++;
    }
    const off = teamTotals(box.home);
    const def = teamTotals(box.away);
    expect(Object.keys(box.home).every((id) => id.startsWith('HOME-'))).toBe(true);
    expect(Object.keys(box.away).every((id) => id.startsWith('AWAY-'))).toBe(true);
    expect(off.passAtt).toBeGreaterThan(0);
    expect(off.passInt).toBe(interceptions);
    expect(def.ints).toBe(interceptions);
    expect(def.sacks).toBe(sacks);
    expect(off.rec).toBe(off.passComp);
    expect(off.passYds).toBeCloseTo(off.recYds, 5);
    expect(off.passComp).toBeGreaterThanOrEqual(completions - 1);
    expect(off.rushAtt + off.passAtt + sacks).toBeLessThanOrEqual(plays + 5);
    expect(def.tackles).toBeGreaterThan(plays / 2);
    // Offense never gets defensive stats and vice versa for this one-way matchup.
    expect(off.tackles + off.sacks + off.ints).toBe(0);
    expect(def.passAtt + def.rushAtt + def.rec).toBe(0);
  });
});
