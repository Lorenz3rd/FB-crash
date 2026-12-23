import { describe, expect, it } from 'vitest';
import {
  blockCall,
  DEFENSIVE_PLAYS,
  diagramReadOrder,
  emptyDiagram,
  findDefense,
  findOffense,
  makeDefense,
  makeOffense,
  OFFENSIVE_PLAYS,
  OffensivePlay,
  parsePlay,
  PlayDiagram,
  simulatePlay,
  toDiagram,
  toPlay,
  toTypeScript,
  validate,
  isToss,
} from '../src/sim';

const offense = makeOffense('HOME');
const defense = makeDefense('AWAY');
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function slantGo(): PlayDiagram {
  const d = emptyDiagram('Slant Go');
  d.lines.X = { kind: 'route', pts: [{ dx: 3, y: 6 }, { dx: 9, y: 14 }] };
  d.lines.Z = { kind: 'route', pts: [{ dx: 30, y: 34 }] };
  d.lines.RB = { kind: 'block', pts: [{ dx: -3.5, y: 23.5 }] };
  d.reads = ['Z', 'X'];
  return d;
}

function powerLeft(): PlayDiagram {
  const d = emptyDiagram('Power Left');
  d.formation.QB = { dx: -1.5, y: 20 };
  d.formation.RB = { dx: -5.5, y: 20 };
  d.lines.RB = { kind: 'run', pts: [{ dx: -4.5, y: 18 }, { dx: -1, y: 15 }, { dx: 3, y: 14 }] };
  d.lines.RG = { kind: 'block', pts: [{ dx: -2, y: 21 }, { dx: -2, y: 15 }, { dx: 0.5, y: 14.5 }] };
  d.lines.LG = { kind: 'block', pts: [{ dx: 1.5, y: 15.5 }] };
  d.lines.C = { kind: 'block', pts: [{ dx: 1.5, y: 18 }] };
  d.lines.Z = { kind: 'route', pts: [{ dx: 12, y: 34 }, { dx: 16, y: 30 }] };
  return d;
}

describe('play designer: converting drawings to playbook plays', () => {
  it('every playbook play round-trips through the designer unchanged', () => {
    for (const p of OFFENSIVE_PLAYS) {
      const d = toDiagram(p);
      expect(validate(d)).toEqual([]);
      expect(plain(toPlay(d))).toEqual(plain(p));
    }
  });

  it('a drawn pass play becomes routes, reads, drop and read timing', () => {
    const play = toPlay(slantGo());
    expect(play.type).toBe('pass');
    expect(play.id).toBe('slant-go');
    // "in" is toward the middle of the field: X (left side) moves +y, Z (right side) would move -y.
    expect(play.routes!.X).toEqual([{ dx: 3, in: 0 }, { dx: 9, in: 8 }]);
    expect(play.routes!.Z).toEqual([{ dx: 30, in: 0 }]);
    expect(play.routes!.RB).toBeUndefined();
    expect(play.reads).toEqual({ Z: 1, X: 2 });
    expect(play.dropDx).toBe(-7.5); // first read is deep
    expect(play.readStart).toBe(2); // go route: no break, so the latest read start
    expect(play.angleBlocks).toEqual({ RB: 'right' });
  });

  it('unmarked route runners are read after the marked ones', () => {
    const d = slantGo();
    d.reads = ['X'];
    expect(diagramReadOrder(d)).toEqual(['X', 'Z']);
    d.reads = [];
    expect(diagramReadOrder(d)).toEqual(['X', 'Z']);
  });

  it('a drawn run becomes a run lane, backfield path, pulls, angle blocks and decoy routes', () => {
    const play = toPlay(powerLeft());
    expect(play.type).toBe('run');
    expect(play.runLaneY).toBeCloseTo(14.8, 1);
    expect(play.rbPath).toEqual([{ dx: -4.5, y: 18 }]);
    expect(play.pullers).toEqual(['RG']);
    expect(play.angleBlocks).toEqual({ C: 'left', LG: 'left' });
    expect(Object.keys(play.routes!)).toEqual(['Z']);
    expect(play.reads).toBeUndefined();
  });

  it('designed plays round-trip too', () => {
    for (const d of [slantGo(), powerLeft()]) {
      const once = toPlay(d);
      expect(plain(toPlay(toDiagram(once)))).toEqual(plain(once));
    }
  });

  it('reads block arrows as straight, angled or pulls', () => {
    const st = { dx: -0.6, y: 20 };
    expect(blockCall(st, [{ dx: 1.4, y: 20 }])).toBe('straight');
    expect(blockCall(st, [{ dx: 1.4, y: 18 }])).toBe('left');
    expect(blockCall(st, [{ dx: 1.4, y: 22 }])).toBe('right');
    expect(blockCall(st, [{ dx: -2, y: 19 }, { dx: -2, y: 14 }, { dx: 1, y: 14 }])).toBe('pull');
  });

  it('flags drawings that cannot be run', () => {
    expect(validate(emptyDiagram())).toContain('Draw at least one pass route, or a run line for the back.');
    const behind = emptyDiagram();
    behind.lines.RB = { kind: 'run', pts: [{ dx: -3, y: 15 }] };
    expect(validate(behind)).toContain("The back's run line has to reach the line of scrimmage.");
    const stacked = slantGo();
    stacked.formation.RB = { ...stacked.formation.QB };
    expect(validate(stacked).some((m) => m.includes('on top of each other'))).toBe(true);
    const offside = slantGo();
    offside.formation.X.dx = 1;
    expect(validate(offside)).toContain('X has to line up behind the line of scrimmage.');
    const lineman = slantGo();
    lineman.lines.C = { kind: 'route', pts: [{ dx: 5, y: 20 }] };
    expect(validate(lineman)).toContain("C can't have a route line.");
  });

  it('exports as TypeScript and JSON that import back to the same play', () => {
    const play = toPlay(slantGo());
    const ts = toTypeScript(play);
    expect(ts).toContain("type: 'pass'");
    expect(ts).toContain('reads: { Z: 1, X: 2 }');
    // The TypeScript is a valid object literal.
    const evaluated = new Function(`return ${ts.replace(/,\s*$/, '')}`)() as OffensivePlay;
    expect(plain(evaluated)).toEqual(plain(play));
    expect(plain(parsePlay(JSON.parse(JSON.stringify(play))))).toEqual(plain(play));
    expect(() => parsePlay({ name: 'x', type: 'kick' })).toThrow();
    // Older exports with a progression array still load.
    const { reads: _r, ...old } = play;
    expect(parsePlay({ ...old, progression: ['Z', 'X'] }).reads).toEqual({ Z: 1, X: 2 });
  });
});

describe('play designer: drawn plays in the simulation', () => {
  it('drawn plays run against every defense to sane, deterministic results', () => {
    for (const d of [slantGo(), powerLeft()]) {
      const play = toPlay(d);
      for (const def of DEFENSIVE_PLAYS) {
        for (let seed = 1; seed <= 25; seed++) {
          const r = simulatePlay(offense, defense, play, def, { seed, record: true });
          expect(Number.isFinite(r.yards)).toBe(true);
          if (play.type === 'run') expect(r.passAttempted).toBe(false);
          if (r.target) expect(['X', 'Z']).toContain(r.target);
          expect(r).toEqual(simulatePlay(offense, defense, play, def, { seed, record: true }));
        }
      }
    }
  });

  it('the QB ignores the drawn read order and goes to whoever is open', () => {
    const d = slantGo();
    const throwsTo = (reads: PlayDiagram['reads']) => {
      const play = toPlay({ ...d, reads });
      const out: string[] = [];
      for (let seed = 1; seed <= 40; seed++) out.push(String(simulatePlay(offense, defense, play, findDefense('cover-1'), { seed }).target));
      return out;
    };
    // There is no progression any more: the order the play marks doesn't change who gets the ball.
    const share = (reads: PlayDiagram['reads']) => throwsTo(reads).filter((t) => t === 'X').length;
    expect(Math.abs(share(['X', 'Z']) - share(['Z', 'X']))).toBeLessThanOrEqual(8);
  });

  it('a back who stays in to block cuts sacks against the blitz', () => {
    const deep = findOffense('deep-shot');
    const { RB: _, ...rest } = deep.routes!;
    const maxProtect: OffensivePlay = { ...deep, routes: rest, reads: { Z: 1, X: 2 } };
    // Quick sacks (inside 3 s) are the ones an extra blocker stops. Every rusher still gets
    // home by his fourth shed try (about 4.5 s) however many blockers stay in.
    const quickSacks = (play: OffensivePlay) => {
      let n = 0;
      for (let seed = 1; seed <= 250; seed++) {
        const r = simulatePlay(offense, defense, play, findDefense('blitz'), { seed });
        if (r.kind === 'sack' && r.duration < 3) n++;
      }
      return n;
    };
    expect(quickSacks(maxProtect)).toBeLessThan(quickSacks(deep) * 0.6);
  });

  it('receivers with a route on a run play run it instead of blocking', () => {
    const play = toPlay(powerLeft());
    for (let seed = 1; seed <= 10; seed++) {
      const r = simulatePlay(offense, defense, play, findDefense('cover-3'), { seed, record: true });
      const z = r.frames!.map((f) => f.players.find((p) => p.slot === 'Z')!);
      // Z heads straight downfield on his decoy route (he starts at x = 24.4, ball on the 25)
      // and never locks onto a defender to block.
      const t = Math.min(z.length - 1, 30); // 1.5 s in
      // (5 yards by 1.5 s; on a play that's over sooner, he is still clearly on his way downfield.)
      expect(z[t].x - z[0].x).toBeGreaterThan(t >= 30 ? 5 : 1.2);
      // (He may bend a little around a defender sitting on his line.)
      expect(Math.abs(z[t].y - z[0].y)).toBeLessThan(1.5);
      expect(z.some((p) => p.engaged)).toBe(false);
      expect(r.passAttempted).toBe(false);
    }
  });

  it('a drawn block takes the defender at the end of the line and drives him that way', () => {
    // Inside Run with the left guard's block drawn up and across to the right linebacker.
    const play: OffensivePlay = { ...findOffense('inside-run'), id: 'lg-climb', blockPaths: { LG: [{ dx: 1, y: 19 }, { dx: 4, y: 25 }] } };
    let onLB2 = 0;
    let engaged = 0;
    let drift = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const r = simulatePlay(offense, defense, play, findDefense('cover-3'), { seed, record: true });
      const lg = r.frames!.map((f) => f.players.find((p) => p.slot === 'LG')!);
      const i = lg.findIndex((p) => p.engaged);
      if (i < 0) continue;
      engaged++;
      const near = r.frames![i].players
        .filter((p) => p.side === 'def')
        .reduce((a, b) => (Math.hypot(b.x - lg[i].x, b.y - lg[i].y) < Math.hypot(a.x - lg[i].x, a.y - lg[i].y) ? b : a));
      if (near.slot === 'LB2') onLB2++;
      let j = i;
      while (j + 1 < lg.length && lg[j + 1].engaged) j++;
      drift += lg[j].y - lg[i].y;
    }
    expect(onLB2).toBeGreaterThan(engaged * 0.8);
    // Driven to the right (toward Z), the way the last leg of the arrow points.
    expect(drift / engaged).toBeGreaterThan(0.3);
  });

  it('a blocker who reaches the end of his line with nobody there goes and finds someone to block', () => {
    // A pass with Z's block drawn a few yards downfield into open space (a screen-style release):
    // nobody is waiting at the end of his line, so he has to go get someone.
    const slants = findOffense('quick-slants');
    const play: OffensivePlay = {
      ...slants,
      id: 'z-release',
      routes: { X: slants.routes!.X, RB: slants.routes!.RB },
      reads: { X: 1, RB: 2 },
      blockPaths: { Z: [{ dx: 4, y: 30 }] },
    };
    let plays = 0;
    let blocked = 0;
    for (const d of ['cover-1', 'cover-3', 'blitz']) {
      for (let seed = 1; seed <= 30; seed++) {
        const r = simulatePlay(offense, defense, play, findDefense(d), { seed, record: true });
        if (r.duration < 2.2) continue; // long enough for him to get there
        plays++;
        if (r.frames!.some((f) => f.players.find((p) => p.slot === 'Z')!.engaged)) blocked++;
      }
    }
    expect(plays).toBeGreaterThan(15);
    expect(blocked).toBeGreaterThan(plays * 0.8);
  });

  it('a motion man with a drawn block runs his line, finds someone to block, and never jumps', () => {
    // X motions in behind the line, then runs a drawn block up through the edge.
    const play: OffensivePlay = {
      ...findOffense('inside-run'),
      id: 'motion-block',
      motion: { slot: 'X', path: [{ dx: -1.5, y: 10 }, { dx: -1.5, y: 15 }] },
      blockPaths: { X: [{ dx: 1.5, y: 17 }, { dx: 4, y: 19 }] },
    };
    let plays = 0;
    let blocked = 0;
    for (const d of ['cover-1', 'cover-3', 'blitz']) {
      for (let seed = 1; seed <= 20; seed++) {
        const r = simulatePlay(offense, defense, play, findDefense(d), { seed, record: true });
        const xs = r.frames!.map((f) => ({ t: f.t, p: f.players.find((p) => p.slot === 'X')! }));
        // A sharp linebacker who jumps the run can make the stop before he gets there.
        if (r.duration > 1.5) {
          plays++;
          if (xs.some((x) => x.p.engaged)) blocked++;
        }
        for (let i = 1; i < xs.length; i++) {
          const dt = xs[i].t - xs[i - 1].t;
          if (dt < 0.01) continue;
          // Getting squeezed between two or three bodies can shove him a little faster than he
          // runs for one frame; a jump to the line's end would be far faster than this.
          expect(Math.hypot(xs[i].p.x - xs[i - 1].p.x, xs[i].p.y - xs[i - 1].p.y) / dt).toBeLessThan(18);
        }
      }
    }
    expect(blocked).toBeGreaterThan(plays * 0.75);
  });

  it('motion moves a receiver before the snap, and a receiver can take the handoff', () => {
    // Jet sweep: Z motions in behind the line, takes the handoff from the QB under center and runs left.
    const d = emptyDiagram('Jet Sweep');
    d.formation.QB = { dx: -1.3, y: 20 };
    d.formation.RB = { dx: -5.5, y: 20 };
    d.motion = { slot: 'Z', pts: [{ dx: -1.5, y: 28 }, { dx: -1.8, y: 24 }] };
    d.lines.Z = { kind: 'run', pts: [{ dx: -1.8, y: 14 }, { dx: 0, y: 9 }, { dx: 4, y: 8 }] };
    expect(validate(d)).toEqual([]);
    const play = toPlay(d);
    expect(play.type).toBe('run');
    expect(play.carrier).toBe('Z');
    expect(play.motion).toEqual({ slot: 'Z', path: [{ dx: -1.5, y: 28 }, { dx: -1.8, y: 24 }] });
    expect(play.handoff!.y).toBeGreaterThan(18);
    expect(play.handoff!.y).toBeLessThan(22);
    // The RB has no line, so he blocks; the drawing round-trips.
    expect(toPlay(toDiagram(play))).toEqual(play);
    for (let seed = 1; seed <= 10; seed++) {
      const r = simulatePlay(offense, defense, play, findDefense('cover-1'), { seed, record: true });
      expect(r.snapT).toBeGreaterThan(0.5);
      expect(r.events.find((e) => e.text === 'Snap')!.t).toBeCloseTo(r.snapT, 1);
      expect(r.events.some((e) => e.text === 'Handoff to Z')).toBe(true);
      // Z moves across before the snap; his man (CB2) follows him over.
      const snapFrame = r.frames!.find((f) => f.t >= r.snapT - 1e-6)!;
      const z = snapFrame.players.find((p) => p.slot === 'Z')!;
      const cb = snapFrame.players.find((p) => p.slot === 'CB2')!;
      expect(z.y).toBeLessThan(27);
      expect(Math.abs(cb.y - z.y)).toBeLessThan(3);
    }
  });
});

describe('toss plays', () => {
  const runFrom = (pts: [number, number][]) => {
    const d = emptyDiagram('Run');
    d.formation.QB = { dx: -1.3, y: 20 };
    d.formation.RB = { dx: -5.5, y: 20 };
    d.lines.RB = { kind: 'run', pts: pts.map(([dx, y]) => ({ dx, y })) };
    return d;
  };

  it('the QB tosses when the run line stays more than 3.5 yards from him, and hands off otherwise', () => {
    // Straight up the middle, right past the QB: handoff.
    const inside = runFrom([[0, 21], [3, 21]]);
    expect(isToss(inside)).toBe(false);
    expect(toPlay(inside).toss).toBeUndefined();
    // Off tackle (Power), about 2.6 yards from the QB at its closest: still a handoff.
    expect(isToss(runFrom([[-3, 22], [0, 24.5], [4, 25]]))).toBe(false);
    // Wide to the right, never near the QB: toss.
    const wide = runFrom([[-5, 26], [-1, 29], [3, 29]]);
    expect(isToss(wide)).toBe(true);
    expect(toPlay(wide).toss).toBe(true);
    expect(toPlay(wide).handoff).toBeUndefined();
    // The designer's Ball exchange choice overrides the drawing.
    expect(toPlay({ ...wide, toss: false }).toss).toBeUndefined();
    expect(toPlay({ ...inside, toss: true }).toss).toBe(true);
    expect(toTypeScript(toPlay(wide))).toContain('toss: true');
  });

  it('a toss is pitched through the air a moment after the snap and caught by the carrier', () => {
    const play = findOffense('toss-right');
    let pitched = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = simulatePlay(offense, defense, play, findDefense('cover-3'), { seed, record: true });
      expect(r.passAttempted).toBe(false);
      expect(r.events.some((e) => e.text.startsWith('Handoff'))).toBe(false);
      const pitch = r.events.find((e) => e.text === 'QB pitches to RB');
      if (!pitch) continue;
      pitched++;
      expect(pitch.t).toBeLessThan(0.6);
      // The ball leaves the QB's hands and travels to the back.
      const mid = r.frames!.find((f) => f.t > pitch.t + 0.1)!;
      const qb = mid.players.find((p) => p.slot === 'QB')!;
      expect(Math.hypot(mid.ball.x - qb.x, mid.ball.y - qb.y)).toBeGreaterThan(0.5);
      expect(r.events.some((e) => e.text.includes('catches the pitch') || e.text.includes('muffs the pitch'))).toBe(true);
    }
    expect(pitched).toBeGreaterThan(35);
  });
});

describe('QB runs', () => {
  it('a run line drawn for the QB makes him keep the ball from the snap and run it', () => {
    const d = emptyDiagram('QB Power');
    d.lines.QB = { kind: 'run', pts: [{ dx: -3.5, y: 22 }, { dx: 0, y: 24 }, { dx: 4, y: 24.5 }] };
    expect(validate(d)).toEqual([]);
    const play = toPlay(d);
    expect(play.type).toBe('run');
    expect(play.carrier).toBe('QB');
    expect(play.handoff).toBeUndefined();
    expect(play.toss).toBeUndefined();
    expect(plain(toPlay(toDiagram(play)))).toEqual(plain(play));
    let gained = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = simulatePlay(offense, defense, play, findDefense('cover-3'), { seed, record: true });
      expect(r.kind === 'run' || r.kind === 'fumble').toBe(true);
      expect(r.passAttempted).toBe(false);
      expect(r.events.some((e) => e.text.startsWith('Handoff'))).toBe(false);
      expect(r.events[1].text).toBe('QB keeps it');
      // He carries it: the ball stays with the QB.
      const f = r.frames![Math.min(20, r.frames!.length - 1)];
      const qb = f.players.find((p) => p.slot === 'QB')!;
      expect(Math.hypot(f.ball.x - qb.x, f.ball.y - qb.y)).toBeLessThan(0.01);
      gained += r.yards;
    }
    expect(gained / 40).toBeGreaterThan(1);
  });
});
