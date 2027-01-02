import { describe, expect, it } from 'vitest';
import { playbookFor } from '../src/game/playbook';
import { defaultTeam, lineups } from '../src/game/team';
import { idleInput, KickResult, LiveCommand, LiveInfo, LiveInput, LivePlay, LiveSide, OffensivePlay, PlayResult, startLiveKick, startLivePlay } from '../src/sim';
import { choreograph, Recorded } from '../web/anim';

const A = lineups(defaultTeam('A', '7v7'));
const B = lineups(defaultTeam('B', '7v7'));
const pb = playbookFor('7v7');
const PASS = pb.offense.find((p) => p.type === 'pass')!;
const RUN = pb.offense.find((p) => p.type === 'run')!;
type Sides = Partial<Record<LiveSide, boolean>>;
const play = (off: OffensivePlay, live: Sides, seed = 3) => startLivePlay(A.off, B.def, off, pb.defense[0], { seed, lineOfScrimmage: 20, live });

/** Runs a live play to the end. The script sees the tick number and what's on screen. */
function run<R extends Recorded>(p: LivePlay<R>, script: (k: number, info: LiveInfo, r: R) => Partial<Record<LiveSide, LiveInput>>): R {
  for (let k = 0; !p.result; k++) {
    if (k > 3000) throw new Error('never ends');
    p.tick(script(k, p.info(), p.snapshot()));
  }
  return p.result;
}
const input = (commands: LiveCommand[] = [], move = { x: 0, y: 0 }, sprint = false): LiveInput => ({ ...idleInput(), commands, move, sprint });
const snapTime = (r: PlayResult) => r.events.find((e) => e.text === 'Snap')!.t;

describe('live plays', () => {
  it('waits for the offense to snap it', () => {
    const r = run(play(PASS, { off: true }), (k, info) => {
      if (k > 0 && k < 60) expect(info.control.off?.context).toBe('presnap');
      return { off: input(k === 60 ? [{ k: 'snap' }] : []) };
    });
    expect(snapTime(r)).toBeCloseTo(3, 0);
  });

  it('snaps it anyway when the play clock runs out, and the CPU snaps its own plays', () => {
    expect(snapTime(run(play(RUN, { off: true }), () => ({ off: input() })))).toBeCloseTo(25, 0);
    expect(snapTime(run(play(RUN, { def: true }), () => ({ def: input() })))).toBeLessThan(5);
  });

  it('throws to the receiver that was picked', () => {
    const p = play(PASS, { off: true });
    let want = '';
    const r = run(p, (k, info) => {
      const c: LiveCommand[] = [];
      if (k === 5) c.push({ k: 'snap' });
      if (k === 25) {
        want = info.receivers[0].slot;
        c.push({ k: 'passDown', slot: want });
      }
      if (k === 31) c.push({ k: 'passUp' });
      return { off: input(c) };
    });
    expect(r.passAttempted).toBe(true);
    expect(r.target).toBe(want);
  });

  it('never throws on its own', () => {
    const r = run(play(PASS, { off: true }), (k) => ({ off: input(k === 5 ? [{ k: 'snap' }] : []) }));
    expect(r.passAttempted).toBe(false);
  });

  it('steers the runner with the stick', () => {
    const drift = (y: number) => {
      const r = run(play(RUN, { off: true }), (k, info) => ({ off: input(k === 5 ? [{ k: 'snap' }] : [], info.control.off?.context === 'runner' ? { x: 0, y } : { x: 0, y: 0 }) }));
      return r.frames!.at(-1)!.ball.y;
    };
    expect(drift(1)).toBeGreaterThan(drift(-1) + 5);
  });

  it('lets a runner slide to end the play', () => {
    const r = run(play(RUN, { off: true }), (k, info) => ({ off: input(k === 5 ? [{ k: 'snap' }] : info.control.off?.context === 'runner' ? [{ k: 'slide' }] : []) }));
    expect(r.events.some((e) => e.text === 'RB slides')).toBe(true);
    expect([...choreograph(r).ragdolls.keys()]).toContain(A.off.RB.id);
  });

  it('switches defenders', () => {
    const seen = new Set<string>();
    run(play(RUN, { def: true }), (k, info) => {
      seen.add(info.control.def!.id);
      return { def: input(k % 10 === 5 && k < 40 ? [{ k: 'switch' }] : []) };
    });
    expect(seen.size).toBeGreaterThan(2);
  });

  it('gives the same play for the same seed and inputs', () => {
    const go = () =>
      run(play(PASS, { off: true, def: true }, 11), (k, info) => ({
        off: input(k === 5 ? [{ k: 'snap' }] : k === 30 && info.receivers[1] ? [{ k: 'passDown', slot: info.receivers[1].slot }] : k === 34 ? [{ k: 'passUp' }] : k % 9 === 0 ? [{ k: 'run', move: 'juke', dir: 1 }] : [], { x: Math.cos(k / 9), y: Math.sin(k / 9) }, true),
        def: input(k % 20 === 0 ? [{ k: 'tackle', move: 'hit' }] : [], { x: -1, y: 0 }, true),
      }));
    expect(JSON.stringify(go())).toBe(JSON.stringify(go()));
  });
});

describe('live kicks', () => {
  const kick = (type: 'kickoff' | 'punt' | 'fieldgoal', live: Sides, los = 30) => startLiveKick(type, A.off, B.def, { seed: 4, lineOfScrimmage: los, live });
  /** Works the meter: power at `power`, accuracy as the bar crosses `mark`. */
  const meter = (power: number, mark: number, aim = 0) => (_k: number, info: LiveInfo) => {
    const m = info.meter;
    const press = m && (m.phase === 'ready' || (m.phase === 'power' && m.value >= power) || (m.phase === 'accuracy' && m.value <= mark));
    return { off: input(press ? [{ k: 'kick' }] : [], { x: 0, y: m?.phase === 'ready' ? aim : 0 }) };
  };

  it('kicks further with more power', () => {
    const far = (power: number) => (run(kick('punt', { off: true }), meter(power, 0.12)) as KickResult).distance;
    expect(far(0.9)).toBeGreaterThan(far(0.4) + 5);
  });

  it('makes a short field goal kicked well and misses one kicked badly', () => {
    expect((run(kick('fieldgoal', { off: true }, 65), meter(0.9, 0.12)) as KickResult).outcome).toBe('good');
    expect((run(kick('fieldgoal', { off: true }, 65), meter(0.15, 0.12)) as KickResult).outcome).toBe('missed');
  });

  it('hands the returner over and runs where the stick points', () => {
    const contexts = new Set<string>();
    run(kick('kickoff', { def: true }), (_k, info) => {
      const c = info.control.def!.context;
      contexts.add(c);
      return { def: input([], c === 'runner' ? { x: -1, y: 0 } : { x: 0, y: 0 }, true) };
    });
    expect([...contexts]).toEqual(['returner', 'runner']);
  });
});
