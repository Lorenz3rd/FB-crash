/**
 * Choreography for the 3D replay: works out *which* animation each player plays
 * and *when*, from a finished play's recorded frames and event log.
 *
 * Like the rest of the 3D view, this only reads a PlayResult. Most triggers come
 * from the frames themselves (ball leaves a hand = throw, ball reaches a player =
 * catch, a block ends = shed, last frame with a carrier = tackle). Jukes,
 * trucks and who made the tackle come from the event log text, matched by the
 * regexes in EVENT_PATTERNS below. If the sim's wording changes, update those
 * patterns; a missed match just means that animation is skipped.
 *
 * No three.js in here, so it is plain data and easy to test.
 */
import type { Frame, FramePlayer, KickResult, PlayResult } from '../src/sim';

/** Anything the 3D view can show: a normal snap or a kick (src/sim/kick.ts). */
export type Recorded = PlayResult | KickResult;
export const isKick = (r: Recorded): r is KickResult => r.kind === 'kickoff' || r.kind === 'punt' || r.kind === 'fieldgoal';

/** Seconds the replay keeps running after the whistle (longer after a sack or an interception, for the celebration). */
export const POST_PLAY = 2.6;
/** Seconds everyone stands set at the line before the ball is snapped. */
export const PRE_SNAP = 2;
/** How fast players pull up after the whistle (1/s). */
export const COAST = 2.2;

/** Gravity in yards per second squared. */
const G_YARDS = 10.73;

/**
 * Length of one full running stride (two steps, left foot to left foot) in yards, for a
 * character with legs `legLen` yards long (hip to sole) running at `speed` yd/s.
 * Animals and people of any size run with about the same stride for the same Froude number
 * (speed squared over gravity times leg length): stride = 2.3 x leg x Froude^0.3 (R. McN.
 * Alexander). Short legs take quick short steps, long legs slower long ones. Capped at about
 * what an elite sprinter manages for his leg length.
 */
export function strideLength(speed: number, legLen: number): number {
  if (speed <= 0 || legLen <= 0) return 0;
  const froude = (speed * speed) / (G_YARDS * legLen);
  return legLen * Math.min(5.2, 2.3 * froude ** 0.3);
}

/** Run-cycle angle (radians, 2 pi per stride) gained in `dt` seconds at `speed`. */
export function strideAdvance(speed: number, legLen: number, dt: number): number {
  const stride = strideLength(speed, legLen);
  return stride > 0 ? (2 * Math.PI * speed * dt) / stride : 0;
}

/** Where a player coasting to a stop after the whistle is, `post` seconds after it. */
export function coastAt(end: { x: number; y: number }, v: { vx: number; vy: number }, post: number) {
  const decay = Math.exp(-COAST * Math.max(0, post));
  return { x: end.x + (v.vx * (1 - decay)) / COAST, y: end.y + (v.vy * (1 - decay)) / COAST, vx: v.vx * decay, vy: v.vy * decay };
}

export type ActionKind =
  | 'throw' // QB winds up and releases
  | 'handoff' // QB hands the ball forward
  | 'take' // runner takes a handoff into the belly
  | 'catch' // hands out to take a pass
  | 'reach' // arms up for a ball that isn't caught
  | 'swat' // defender knocks the pass down
  | 'cut' // plant the outside foot, sink the hips and snap into a new direction (route breaks)
  | 'juke' // ball carrier side-steps
  | 'whiff' // defender who got juked lunges at air
  | 'truck' // ball carrier lowers the shoulder and runs through a tackle
  | 'trucked' // defender knocked backwards
  | 'swim' // pass rusher swims past a blocker
  | 'bull' // pass rusher drives straight through a blocker
  | 'beaten' // blocker who lost the rep
  | 'swimStuffed' // rusher tries to rip or swim, the blocker stops it
  | 'bullStuffed' // rusher tries to bull rush, the blocker holds
  | 'anchor' // blocker absorbing a shed attempt
  | 'tackle' // tackler gathers just before the hit, in his tackle style (the fall follows)
  | 'kick' // kicker or punter swings his leg through the ball
  | 'hold' // holder kneels with the ball on a field goal
  | 'celebrate' // touchdown, a made field goal, or the interceptor with the ball
  | 'sackDrive' // the sacker wraps the QB up and rides him down, staying on his feet
  | 'sackDance' // the sacker stands over the QB: flexes, then a stomping dance
  | 'mob' // a teammate jumping around the interceptor
  | 'windup' // a QB steered by a person has started his throw, not released yet (same motion as 'throw')
  | 'spin' // ball carrier spins all the way round
  | 'hurdle' // ball carrier jumps over a tackler
  | 'stiffArm' // free arm straight out into the tackler
  | 'dejected'; // hands on the helmet after throwing a pick

export interface Action {
  id: string;
  kind: ActionKind;
  /** Start and end of the animation, in play seconds. */
  t0: number;
  t1: number;
  /** -1 or +1: which side a juke or swim goes. */
  dir: number;
  /** Facing to hold during the action (three.js yaw), e.g. a QB squaring up to the target. */
  aim?: number;
  /** Height of the ball (yards) as it arrives, for catches, reaches and swats. */
  ballZ?: number;
  /** A cut: facing to snap to once the outside foot is planted (aim is the facing before it). */
  turnTo?: number;
  /** A tackle: how the tackler goes in. */
  style?: TackleStyle;
}

/**
 * How a tackler brings the runner down. wrap: square up and wrap the arms around him.
 * dive: a low, flat dive at the legs. hit: a lowered shoulder at full speed. drag: grab him
 * from behind and sit back, pulling him down.
 */
export type TackleStyle = 'wrap' | 'dive' | 'hit' | 'drag';
/**
 * How a tackled runner goes down. stretch: face first, reaching the ball forward. buckle: the
 * knees fold under him first. driven: knocked back off his feet. swept: legs taken out, he
 * spins as he drops. twist: wrapped up and twisted down onto his side.
 */
export type DownStyle = 'stretch' | 'buckle' | 'driven' | 'swept' | 'twist';

/** One sample of a falling body: where the feet are, and how far over it has tipped. */
export interface RagdollSample {
  x: number;
  y: number;
  /** 0 = upright, PI/2 = flat on the ground. */
  tilt: number;
  armL: number;
  armR: number;
  /** Each arm raised out to the side. */
  armLx: number;
  armRx: number;
  /** Each forearm turned in across the body. */
  turnL: number;
  turnR: number;
  legL: number;
  legR: number;
  /** Bend at the elbows and knees (0 = straight). */
  elbowL: number;
  elbowR: number;
  kneeL: number;
  kneeR: number;
  /** Bend at the waist (< 0 forward). */
  bend?: number;
  /** Height off the turf (being launched by a truck). */
  hop?: number;
  /** Extra spin around his own vertical axis while airborne. */
  yaw?: number;
}

export interface Ragdoll {
  id: string;
  /** down = tackled, dive = the tackler, knocked = trucked (blown off his feet, out for the play). */
  role: 'down' | 'dive' | 'knocked';
  t0: number;
  /** Facing (three.js yaw) for the whole fall: a tackled player keeps facing where he was running. */
  heading: number;
  /** Direction the body tips over, in the player's own frame (x = the way he faces, z = his right). */
  fallX: number;
  fallZ: number;
  /** Mostly face first (true) or mostly onto his back or side (false); sets how the arms brace. */
  forward: boolean;
  /** Tackle style (the tackler) or how he goes down (the tackled player). */
  style?: TackleStyle | DownStyle;
  samples: RagdollSample[];
}

export interface Choreography {
  /** Play length plus the after-whistle time. */
  total: number;
  actions: Action[];
  ragdolls: Map<string, Ragdoll>;
  /** Velocity at the whistle, for everyone else coasting to a stop. */
  endVel: Map<string, { vx: number; vy: number }>;
  /** Who holds the ball in each frame (index matches frames). */
  carriers: (string | undefined)[];
  /** An incomplete pass: the ball's own bounce from the moment it's dropped, batted or lands. */
  looseBall?: LooseBall;
  /** Hand-fight flashes drawn between a defender and his blocker on each shed attempt. */
  clashes: Clash[];
  /** Turf kicked up by a hard plant (cuts, jukes, trucks). */
  puffs: Puff[];
  /** After the whistle: players who run somewhere instead of coasting to a stop (teammates mobbing an interceptor). */
  paths: Map<string, PostPath>;
  /** Someone the camera should take in after the whistle as well as the ball (the sacker celebrating). */
  spotlight?: string;
}

/** A run after the whistle: from wherever he has coasted to at t0, to (x, y) at `speed`. */
export interface PostPath {
  t0: number;
  x: number;
  y: number;
  speed: number;
}

export interface Puff {
  t: number;
  id: string;
  /** Sim direction the dirt flies (the way he was going before he planted). */
  dx: number;
  dy: number;
}

export interface LooseBallSample {
  /** Sim coordinates: x downfield, y across, z up (yards). */
  x: number;
  y: number;
  z: number;
  /** Tumble angles (radians). */
  rx: number;
  ry: number;
  rz: number;
}

export interface LooseBall {
  t0: number;
  cause: 'drop' | 'batted' | 'landed';
  samples: LooseBallSample[];
}

export interface Clash {
  t: number;
  defender: string;
  blocker?: string;
  won: boolean;
  /** A big flash for a hit (trucks, big tackles) rather than a hand fight. */
  big?: boolean;
}

export const RAGDOLL_DT = 1 / 60;

const EVENT_PATTERNS = {
  juke: /^(\w+) jukes (\w+)/,
  truck: /^(\w+) runs through (\w+)'s tackle/,
  tackle: /^(\w+) tackled by (\w+)/,
  sack: /^SACK by (\w+)/,
  bull: /^(\w+) bull-rushes through (\w+)/,
  slip: /^(\w+) slips past (\w+) on the (left|right)/,
  swat: /^(?:Pass broken up by (\w+)|(\w+) bats the pass down)/,
  // Live plays (src/sim/live.ts): other ways past a tackler, and going down without being tackled.
  evade: /^(\w+) (?:spins away from|stiff-arms|hurdles) (\w+)/,
  givesUp: /^(\w+) (dives forward|slides)$/,
  touchdown: /^TOUCHDOWN/,
  outOfBounds: /pushed out of bounds/,
  fumble: /FUMBLES/,
};

/** The sim puts a held ball exactly at its carrier, 1 yard up. */
export function carrierOf(fr: Frame): FramePlayer | undefined {
  if (Math.abs(fr.ball.z - 1) > 0.01) return undefined;
  return fr.players.find((p) => Math.abs(p.x - fr.ball.x) < 0.02 && Math.abs(p.y - fr.ball.y) < 0.02);
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

export function choreograph(result: Recorded): Choreography {
  /** Moves made by players a person is steering; null for a normal play. */
  const cues = result.cues ?? null;
  const kick = isKick(result) ? result : null;
  const frames = result.frames ?? [];
  const last = frames.length - 1;
  const dt = frames.length > 1 ? frames[1].t - frames[0].t : 0.05;
  const duration = frames[last].t;
  const bySlot = new Map(frames[0].players.map((p) => [p.slot, p.id]));
  const idOf = (slot: string | undefined) => (slot ? bySlot.get(slot) : undefined);
  const maps = frames.map((f) => new Map(f.players.map((p) => [p.id, p])));
  const actions: Action[] = [];
  const add = (id: string | undefined, kind: ActionKind, t0: number, t1: number, dir = 1, extra: Pick<Action, 'aim' | 'ballZ' | 'turnTo' | 'style'> = {}) => {
    if (id) actions.push({ id, kind, t0, t1, dir, ...extra });
  };

  const velAt = (id: string, i: number) => {
    const a = maps[Math.max(0, i - 3)].get(id)!;
    const b = maps[i].get(id)!;
    const span = Math.max(dt, (i - Math.max(0, i - 3)) * dt);
    return { vx: (b.x - a.x) / span, vy: (b.y - a.y) / span };
  };

  // ---- ball: throws, handoffs, catches, incompletions (from the frames)
  const carriers = frames.map((f) => carrierOf(f)?.id);
  let inAir = false;
  const kickerId = kick ? idOf(kick.credits.kicker) : undefined;
  if (kick) {
    add(kickerId, 'kick', kick.kickT - 0.4, kick.kickT + 0.5);
    add(idOf(kick.credits.holder), 'hold', 0, kick.kickT + 0.6);
    if (kick.kind === 'punt') add(kickerId, 'catch', 0.2, 0.7, 1, { ballZ: 1 });
  }
  for (let i = 1; i <= last; i++) {
    if (kick && !inAir && frames[i].t >= kick.kickT) inAir = true;
    const prev = carriers[i - 1];
    const cur = carriers[i];
    const t = frames[i].t;
    if (kick && prev === kickerId && !cur) continue; // punted: the kick action covers it
    if (prev && !cur) {
      // Aim at where the ball ends up: the first frame it stops travelling.
      let j = i;
      while (j < last && carriers[j + 1] === undefined && (frames[j + 1].ball.x !== frames[j].ball.x || frames[j + 1].ball.y !== frames[j].ball.y)) j++;
      const from = maps[i - 1].get(prev)!;
      const to = frames[j].ball;
      add(prev, 'throw', t - 0.4, t + 0.25, 1, { aim: Math.atan2(-(to.y - from.y), to.x - from.x) });
      inAir = true;
    } else if (prev && cur && prev !== cur) {
      add(prev, 'handoff', t - 0.3, t + 0.2);
      add(cur, 'take', t - 0.25, t + 0.1);
    } else if (!prev && cur && inAir) {
      add(cur, 'catch', t - 0.45, t + 0.15, 1, { ballZ: frames[i - 1].ball.z });
      inAir = false;
    } else if (inAir && !cur) {
      const a = frames[i - 1].ball;
      const b = frames[i].ball;
      if (a.x === b.x && a.y === b.y && a.z === b.z) {
        // Ball came to rest without a catch: the target still goes up for it.
        if (!kick) add(idOf((result as PlayResult).target), 'reach', t - 0.45, t + 0.15, 1, { ballZ: a.z });
        inAir = false;
      }
    }
  }

  // ---- an interception: the sim ends the play with the ball dead at the spot, so put it in the
  // defender's hands from the moment it stops.
  const interceptor = result.kind === 'interception' ? idOf(result.credits?.interceptor) : undefined;
  if (interceptor) {
    let k = last;
    const same = (a: Frame, b: Frame) => a.ball.x === b.ball.x && a.ball.y === b.ball.y && a.ball.z === b.ball.z;
    while (k > 1 && !carriers[k - 1] && same(frames[k - 1], frames[last])) k--;
    for (let i = k; i <= last; i++) carriers[i] = interceptor;
    const tk = frames[k].t;
    add(interceptor, 'catch', tk - 0.45, tk + 0.15, 1, { ballZ: Math.max(0.8, frames[k - 1].ball.z) });
  }

  // ---- moves made by players a person is steering
  const CUE_TIME: Record<string, number> = { juke: 0.55, spin: 0.5, deadLeg: 0.5, truck: 0.6, stiffArm: 0.65, hurdle: 0.6, lunge: 0.4, whiff: 0.9 };
  for (const c of cues ?? []) {
    const id = idOf(c.slot);
    if (c.kind === 'windup') {
      // Until the ball is out. Then the throw itself takes over at the same point of the motion.
      const thrown = actions.some((a) => a.kind === 'throw' && a.id === id && a.t1 > c.t && a.t0 < c.t + 0.6);
      if (!thrown) add(id, 'windup', c.t - 0.1, c.t + 0.55);
      continue;
    }
    const t1 = c.t + CUE_TIME[c.kind];
    if (c.kind === 'lunge') add(id, 'tackle', c.t, t1, c.dir, { style: 'dive' });
    else if (c.kind === 'deadLeg') add(id, 'juke', c.t, t1, c.dir);
    else add(id, c.kind, c.t, t1, c.dir);
  }
  /** He already has an animation from a cue at about this time. */
  const cued = (id: string | undefined, t: number) => !!cues?.some((c) => idOf(c.slot) === id && c.kind !== 'windup' && t > c.t - 0.3 && t < c.t + 0.9);

  // ---- block sheds
  // Newer sims mark every shed attempt on the frame it happens (FramePlayer.shed), win or
  // lose. Older results only show a block ending, so fall back to that.
  const hasShedData = frames.some((f) => f.players.some((p) => p.shed));
  /** The offensive player a defender is tied up with: nearest engaged one (on either frame). */
  const blockerOf = (d: FramePlayer, i: number, endedNow: boolean) => {
    let blocker: FramePlayer | undefined;
    let best = Infinity;
    for (const o of frames[i].players) {
      if (o.side !== 'off') continue;
      const wasEngaged = maps[i - 1]?.get(o.id)?.engaged;
      if (endedNow ? o.engaged || !wasEngaged : !(o.engaged || wasEngaged)) continue;
      const dd = Math.hypot(o.x - d.x, o.y - d.y);
      if (dd < best && dd < 3) {
        best = dd;
        blocker = o;
      }
    }
    return blocker;
  };
  // Defender facing the offense: his right hand is on the sim's "left" (low y) side.
  const moveDir = (move: string) => (move === 'left' ? 1 : -1);
  const clashes: Clash[] = [];
  for (let i = 1; i <= last; i++) {
    for (const d of frames[i].players) {
      if (d.side !== 'def') continue;
      const before = maps[i - 1].get(d.id)!;
      const t = frames[i].t;
      if (hasShedData) {
        if (!d.shed) continue;
        const blocker = blockerOf(before, i, d.shed.won);
        // A press jam on a receiver isn't a block shed.
        if (blocker && (blocker.slot === 'X' || blocker.slot === 'Z' || blocker.slot === 'Y')) continue;
        const dir = moveDir(d.shed.move);
        clashes.push({ t, defender: d.id, blocker: blocker?.id, won: d.shed.won });
        if (d.shed.won) {
          if (d.shed.move === 'bull') {
            add(d.id, 'bull', t - 0.25, t + 0.55);
            add(blocker?.id, 'trucked', t, t + 0.9);
          } else {
            add(d.id, 'swim', t - 0.25, t + 0.55, dir);
            add(blocker?.id, 'beaten', t + 0.05, t + 0.8, -dir);
          }
        } else {
          // Stuffed: hands fight, he stays locked up and resets before trying again.
          add(d.id, d.shed.move === 'bull' ? 'bullStuffed' : 'swimStuffed', t - 0.2, t + 0.6, dir);
          add(blocker?.id, 'anchor', t - 0.05, t + 0.55, -dir);
        }
        continue;
      }
      // Fallback for results without shed data: a block that ended means the defender won.
      if (d.engaged || !before.engaged) continue;
      const ev = result.events.find((e) => Math.abs(e.t - t) < 0.08 && e.text.startsWith(d.slot + ' '));
      const bull = ev && EVENT_PATTERNS.bull.exec(ev.text);
      const slip = ev && EVENT_PATTERNS.slip.exec(ev.text);
      const blocker = blockerOf(before, i, true);
      if (blocker && (blocker.slot === 'X' || blocker.slot === 'Z' || blocker.slot === 'Y')) continue;
      if (bull) {
        add(d.id, 'bull', t - 0.25, t + 0.3);
        add(blocker?.id ?? idOf(bull[2]), 'trucked', t, t + 0.8);
      } else {
        const dir = slip ? moveDir(slip[3]) : 1;
        add(d.id, 'swim', t - 0.2, t + 0.35, dir);
        add(blocker?.id ?? idOf(slip?.[2]), 'beaten', t, t + 0.6, -dir);
      }
    }
  }

  // ---- broken tackles and pass breakups (from the event log)
  const knocked: Ragdoll[] = [];
  const puffs: Puff[] = [];
  const frameAt = (t: number) => Math.max(0, Math.min(last, Math.round(t / dt)));
  const puff = (id: string | undefined, t: number) => {
    if (!id) return;
    const v = velAt(id, frameAt(t));
    const s = Math.hypot(v.vx, v.vy) || 1;
    puffs.push({ t, id, dx: v.vx / s, dy: v.vy / s });
  };
  /** Ball carriers busy with a juke or truck, so a cut isn't stacked on top. */
  const moves: { id: string; t: number }[] = [];
  for (const e of result.events) {
    let m: RegExpExecArray | null;
    if ((m = EVENT_PATTERNS.juke.exec(e.text))) {
      // Jab one way, push off that foot and go the other; the defender bites on the jab.
      const ri = idOf(m[1]);
      // Jab away from the way he ends up going (dir > 0: jab left, step right); he faces his old line.
      const before = ri ? velAt(ri, frameAt(e.t - 0.3)) : undefined;
      const after = ri ? velAt(ri, frameAt(e.t + 0.45)) : undefined;
      const cross = before && after && !cues ? before.vx * after.vy - before.vy * after.vx : 0;
      const dir = cross !== 0 ? (cross > 0 ? 1 : -1) : hash(`${e.t}${m[1]}`) & 1 ? 1 : -1;
      const aim = before && Math.hypot(before.vx, before.vy) > 1 ? Math.atan2(-before.vy, before.vx) : undefined;
      if (!cued(ri, e.t)) add(ri, 'juke', e.t - 0.3, e.t + 0.45, dir, aim === undefined ? {} : { aim });
      add(idOf(m[2]), 'whiff', e.t - 0.15, e.t + 0.85, dir);
      puff(ri, e.t - 0.12);
      puff(ri, e.t + 0.05);
      if (ri) moves.push({ id: ri, t: e.t });
    } else if ((m = EVENT_PATTERNS.truck.exec(e.text))) {
      // Shoulder dropped, stiff arm into the tackler at the event.
      const ri = idOf(m[1]);
      // Stiff arm with the free (left) arm when the tackler comes from that side, otherwise
      // the ball-side shoulder goes into him.
      const fe = frameAt(e.t);
      const rp = ri && maps[fe].get(ri);
      const dpos = maps[fe].get(idOf(m[2]) ?? '');
      const rvel = ri ? velAt(ri, fe) : { vx: 1, vy: 0 };
      const side = rp && dpos ? Math.sign(rvel.vx * (dpos.y - rp.y) - rvel.vy * (dpos.x - rp.x)) || -1 : -1;
      if (!cued(ri, e.t)) add(ri, 'truck', e.t - 0.35, e.t + 0.45, side);
      if (ri) clashes.push({ t: e.t, defender: idOf(m[2]) ?? ri, blocker: ri, won: true, big: true });
      puff(ri, e.t);
      if (ri) moves.push({ id: ri, t: e.t });
      // The defender is blown off his feet onto his back and stays down for the play.
      const di = idOf(m[2]);
      const fi = Math.max(0, Math.min(last, Math.round(e.t / dt)));
      const dp = di && maps[fi].get(di);
      if (di && ri && dp) {
        const rv = velAt(ri, fi);
        const rs = Math.hypot(rv.vx, rv.vy) || 1;
        const blast = 4 + Math.min(4, rs * 0.5);
        knocked.push(fall(dp, velAt(di, fi), { vx: (rv.vx / rs) * blast, vy: (rv.vy / rs) * blast }, 'knocked', e.t, hash(di + e.t), { until: duration + POST_PLAY }));
      } else add(di, 'trucked', e.t, e.t + 0.85);
    } else if ((m = EVENT_PATTERNS.evade.exec(e.text))) {
      add(idOf(m[2]), 'whiff', e.t - 0.1, e.t + 0.85, hash(`${e.t}${m[1]}`) & 1 ? 1 : -1);
    } else if ((m = EVENT_PATTERNS.swat.exec(e.text))) {
      const fi = Math.max(0, Math.min(last, Math.round(e.t / dt) - 1));
      add(idOf(m[1] ?? m[2]), 'swat', e.t - 0.3, e.t + 0.25, 1, { ballZ: frames[fi].ball.z });
    }
  }

  // ---- route cuts (from the frames): a sharp change of direction at speed
  const CUT_SPAN = 4; // frames either side used for the before and after directions
  const CUT_ANGLE = 0.8; // radians, about 45 degrees
  // (A person's steering is twitchier than a route: no planted cuts for live plays.)
  for (const p0 of cues ? [] : frames[0].players) {
    const id = p0.id;
    const downAt = knocked.find((k) => k.id === id)?.t0 ?? Infinity;
    let lastCut = -Infinity;
    const turnAt = (i: number) => {
      const a = maps[i - CUT_SPAN].get(id)!;
      const b = maps[i].get(id)!;
      const c = maps[i + CUT_SPAN].get(id)!;
      const span = CUT_SPAN * dt;
      const v1 = { x: (b.x - a.x) / span, y: (b.y - a.y) / span };
      const v2 = { x: (c.x - b.x) / span, y: (c.y - b.y) / span };
      const s1 = Math.hypot(v1.x, v1.y);
      const s2 = Math.hypot(v2.x, v2.y);
      if (s1 < 4 || s2 < 2.5) return null;
      for (let k = i - CUT_SPAN; k <= i + CUT_SPAN; k++) if (maps[k].get(id)!.engaged) return null;
      const angle = Math.atan2(v1.x * v2.y - v1.y * v2.x, v1.x * v2.x + v1.y * v2.y);
      return { angle, v1, v2 };
    };
    for (let i = CUT_SPAN; i <= last - CUT_SPAN; i++) {
      const t = frames[i].t;
      if (t - lastCut < 0.7 || t > Math.min(downAt, duration - 0.3)) continue;
      const here = turnAt(i);
      if (!here || Math.abs(here.angle) < CUT_ANGLE) continue;
      // Plant at the sharpest point of the turn.
      let best = { i, ...here };
      for (let k = i + 1; k <= Math.min(last - CUT_SPAN, i + CUT_SPAN); k++) {
        const o = turnAt(k);
        if (o && Math.abs(o.angle) > Math.abs(best.angle)) best = { i: k, ...o };
      }
      const tc = frames[best.i].t;
      i = best.i;
      if (moves.some((m) => m.id === id && Math.abs(m.t - tc) < 0.6)) continue;
      lastCut = tc;
      // +1 = cutting to his right (toward +y in the sim).
      add(id, 'cut', tc - 0.24, tc + 0.3, Math.sign(best.angle), {
        aim: Math.atan2(-best.v1.y, best.v1.x),
        turnTo: Math.atan2(-best.v2.y, best.v2.x),
      });
      puff(id, tc);
    }
  }

  // ---- the end of the play
  const endVel = new Map<string, { vx: number; vy: number }>();
  for (const p of frames[last].players) endVel.set(p.id, velAt(p.id, last));
  const ragdolls = new Map<string, Ragdoll>();
  for (const k of knocked) ragdolls.set(k.id, k);
  const texts = result.events.map((e) => e.text);
  const lastCarrier = carriers[last];
  const touchdown = result.touchdown || texts.some((t) => EVENT_PATTERNS.touchdown.test(t));
  const outOfBounds = texts.some((t) => EVENT_PATTERNS.outOfBounds.test(t));
  const tackleText = [...texts].reverse().find((t) => EVENT_PATTERNS.tackle.test(t) || EVENT_PATTERNS.sack.test(t));
  const fumble = texts.some((t) => EVENT_PATTERNS.fumble.test(t));
  const gaveUp = cues ? texts.map((t) => EVENT_PATTERNS.givesUp.exec(t)).find(Boolean) : undefined;
  const sack = result.kind === 'sack' && !!lastCarrier && !gaveUp;
  // A sack or a pick gets more time after the whistle so the celebration can be seen.
  let post = sack ? 4.4 : POST_PLAY;
  const paths = new Map<string, PostPath>();
  let spotlight: string | undefined;

  if (kick?.outcome === 'good') add(kickerId, 'celebrate', duration + 0.1, duration + POST_PLAY);
  if (lastCarrier && touchdown) {
    add(lastCarrier, 'celebrate', duration + 0.15, duration + POST_PLAY);
  } else if (lastCarrier && gaveUp) {
    // Nobody brought him down: he lays out for the extra yard, or slides feet first.
    const c = maps[last].get(lastCarrier)!;
    const v = endVel.get(lastCarrier)!;
    const sp = Math.hypot(v.vx, v.vy);
    const dir = sp > 0.5 ? { x: v.vx / sp, y: v.vy / sp } : { x: c.side === 'off' ? 1 : -1, y: 0 };
    const slide = gaveUp[2] === 'slides';
    ragdolls.set(lastCarrier, fall(c, v, { vx: dir.x * Math.max(3, sp * 0.8), vy: dir.y * Math.max(3, sp * 0.8) }, 'down', duration, hash(c.id + result.seed), slide ? { style: 'driven', tip: { x: -dir.x, y: -dir.y }, until: duration + post } : { style: 'stretch', until: duration + post }));
  } else if (lastCarrier && !outOfBounds && (tackleText || fumble)) {
    const c = maps[last].get(lastCarrier)!;
    const tm = tackleText ? EVENT_PATTERNS.tackle.exec(tackleText) ?? EVENT_PATTERNS.sack.exec(tackleText) : null;
    const named = tm ? idOf(tm.length > 2 ? tm[2] : tm[1]) : undefined;
    // Fall back to the nearest defender if the text didn't name one.
    const tackler =
      (named && maps[last].get(named)) ||
      frames[last].players.filter((p) => p.side !== c.side && !ragdolls.has(p.id)).sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0];
    const cv = endVel.get(c.id)!;
    const tv = endVel.get(tackler.id)!;
    const ts = Math.hypot(tv.vx, tv.vy);
    // The hit pushes the carrier away from the tackler, on top of their own momentum.
    let nx = c.x - tackler.x;
    let ny = c.y - tackler.y;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    // Where the tackler comes from, relative to the way the runner is going.
    const cs = Math.hypot(cv.vx, cv.vy);
    const run = cs > 0.8 ? { x: cv.vx / cs, y: cv.vy / cs } : { x: c.side === 'off' ? 1 : -1, y: 0 };
    const along = nx * run.x + ny * run.y; // > 0: hit from behind, < 0: head on
    const pick = hash(c.id + tackler.id + result.seed);
    const coin = (n: number) => ((pick >>> n) & 1) === 1;
    let style: TackleStyle;
    let down: DownStyle;
    if (along > 0.45) {
      style = 'drag';
      down = coin(1) ? 'stretch' : 'buckle';
    } else if (along < -0.45) {
      // Head on: a big shoulder hit only with a run-up.
      style = ts > 3.5 && coin(2) ? 'hit' : 'wrap';
      down = style === 'hit' ? 'driven' : (['buckle', 'driven', 'twist'] as const)[(pick >>> 3) % 3];
    } else {
      // From the side: dive at the legs or wrap him up and twist him down.
      style = coin(4) ? 'dive' : 'wrap';
      down = style === 'dive' ? 'swept' : coin(5) ? 'twist' : 'buckle';
    }
    const push = (style === 'hit' ? 3.5 : style === 'drag' ? 0.8 : 2) + Math.min(4, ts * 0.35);
    const v0 = { vx: cv.vx * 0.6 + nx * push, vy: cv.vy * 0.6 + ny * push };
    const cRag = fall(c, cv, v0, 'down', duration, hash(c.id + result.seed), { style: down, until: duration + post });
    ragdolls.set(c.id, cRag);
    // Tackler goes in angled off to one side so the two bodies land next to each other
    // rather than stacked through one another.
    const tx = c.x - tackler.x;
    const ty = c.y - tackler.y;
    const tl = Math.hypot(tx, ty) || 1;
    const vl = Math.hypot(v0.vx, v0.vy) || 1;
    // Which side of the carrier's fall line the tackler is on; head-on hits pick by hash.
    const cross = (v0.vx * -ty - v0.vy * -tx) / (vl * tl);
    const side = Math.abs(cross) > 0.15 ? Math.sign(cross) : hash(tackler.id) & 1 ? 1 : -1;
    const ang = 0.6 * side; // about 35 degrees
    const ux = (tx / tl) * Math.cos(ang) - (ty / tl) * Math.sin(ang);
    const uy = (tx / tl) * Math.sin(ang) + (ty / tl) * Math.cos(ang);
    const lunge = style === 'dive' ? 3.4 : style === 'hit' ? 2.6 : style === 'drag' ? 1.2 : 2.2;
    const dv = { vx: ux * lunge + v0.vx * 0.45, vy: uy * lunge + v0.vy * 0.45 };
    // Dragging him down from behind: still facing the runner, he sits back onto the turf.
    const tip = style === 'drag' ? { x: -ux, y: -uy } : undefined;
    if (sack) {
      // The sacker stays on his feet: wraps the QB up and rides him down, steps back over him,
      // then flexes and dances, facing him the whole time.
      const qb = cRag.samples[cRag.samples.length - 1];
      const tEnd = coastAt(tackler, tv, 0.6);
      let ax = tEnd.x - qb.x;
      let ay = tEnd.y - qb.y;
      const al = Math.hypot(ax, ay);
      if (al < 0.3) [ax, ay] = [-run.x, -run.y];
      else [ax, ay] = [ax / al, ay / al];
      const stand = { x: qb.x + ax * 1.5, y: qb.y + ay * 1.5 };
      spotlight = tackler.id;
      add(tackler.id, 'tackle', duration - 0.35, duration, side, { style: 'wrap' });
      add(tackler.id, 'sackDrive', duration, duration + 0.6, side);
      paths.set(tackler.id, { t0: duration + 0.6, x: stand.x, y: stand.y, speed: 2.2 });
      add(tackler.id, 'sackDance', duration + 0.6, duration + post, side, { aim: Math.atan2(-(qb.y - stand.y), qb.x - stand.x) });
    } else {
      ragdolls.set(tackler.id, fall(tackler, style === 'drag' ? { vx: ux * 3, vy: uy * 3 } : dv, dv, 'dive', duration, hash(tackler.id + result.seed), { style, tip }));
      add(tackler.id, 'tackle', duration - 0.35, duration, side, { style });
      if (style === 'hit') clashes.push({ t: duration, defender: tackler.id, blocker: c.id, won: false, big: true });
    }
  }

  const mobbers: { id: string; arrive: number; aim: number }[] = [];
  if (interceptor) {
    // The interceptor holds the ball up and the whole defense runs over and jumps around him.
    // The QB and his target put their hands on their helmets.
    const ip = maps[last].get(interceptor)!;
    const center = coastAt(ip, endVel.get(interceptor)!, 4);
    const RUN = 6.5;
    const mates = frames[last].players
      .filter((p) => p.side === ip.side && p.id !== interceptor && !ragdolls.has(p.id))
      .map((p) => ({ p, ang: Math.atan2(p.y - center.y, p.x - center.x) }))
      .sort((a, b) => a.ang - b.ang);
    let latest = 0;
    mates.forEach(({ p, ang }, k) => {
      // Spread round him in the order they come from, so nobody runs through anyone.
      const a = mates.length > 1 ? mates[0].ang + (k * Math.PI * 2) / mates.length : ang;
      const r = 1.45 + (hash(p.id) & 3) * 0.08;
      const target = { x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r };
      const t0 = duration + 0.25 + ((hash(p.id + result.seed) >>> 2) % 5) * 0.08;
      const from = coastAt(p, endVel.get(p.id)!, t0 - duration);
      const arrive = t0 + Math.hypot(target.x - from.x, target.y - from.y) / RUN + 0.25;
      latest = Math.max(latest, arrive);
      paths.set(p.id, { t0, x: target.x, y: target.y, speed: RUN });
      mobbers.push({ id: p.id, arrive, aim: Math.atan2(-(center.y - target.y), center.x - target.x) });
    });
    post = Math.max(4.2, Math.min(6, latest - duration + 1.6));
    for (const m of mobbers) add(m.id, 'mob', m.arrive, duration + post, hash(m.id) & 1 ? 1 : -1, { aim: m.aim });
    add(interceptor, 'celebrate', duration + 0.2, duration + post);
    for (const id of [idOf('QB'), idOf('target' in result ? result.target : undefined)]) if (id && id !== interceptor && !ragdolls.has(id)) add(id, 'dejected', duration + 0.5 + (hash(id) & 3) * 0.1, duration + post);
  }

  const looseBall = !isKick(result) && result.kind === 'incomplete' ? bounceLooseBall(result, frames, carriers) : undefined;
  return { total: duration + post, actions, ragdolls, endVel, carriers, clashes, looseBall, puffs, paths, spotlight };
}

/**
 * A cheap "ragdoll": the body is an inverted pendulum pivoting on its feet that
 * tips over under gravity, slides on the turf, bounces once, and its limbs flail
 * on damped springs. Pre-computed so scrubbing back and forth is exact.
 *
 * `style` picks how he goes in (a tackler) or goes down (the tackled player); see
 * TackleStyle and DownStyle. `tip` makes him fall a different way from the way he
 * slides (a tackler sitting back while he drags the runner down).
 */
function fall(
  p: FramePlayer,
  facingVel: { vx: number; vy: number },
  v0: { vx: number; vy: number },
  role: Ragdoll['role'],
  t0: number,
  seed: number,
  opts: { until?: number; style?: TackleStyle | DownStyle; tip?: { x: number; y: number } } = {},
): Ragdoll {
  const until = opts.until ?? t0 + POST_PLAY;
  const speed0 = Math.hypot(v0.vx, v0.vy);
  const tip = opts.tip ?? (speed0 > 0.01 ? { x: v0.vx / speed0, y: v0.vy / speed0 } : { x: p.side === 'off' ? 1 : -1, y: 0 });
  const tl = Math.hypot(tip.x, tip.y) || 1;
  const fx = tip.x / tl;
  const fy = tip.y / tl;
  const fs = Math.hypot(facingVel.vx, facingVel.vy);
  const facing = fs > 0.8 ? { x: facingVel.vx / fs, y: facingVel.vy / fs } : { x: p.side === 'off' ? 1 : -1, y: 0 };
  // A tackled player keeps facing the way he was running and goes down whichever way the
  // hit takes him (forward, backward or sideways). A diving tackler faces his dive.
  const heading = role === 'dive' && !opts.tip ? Math.atan2(-fy, fx) : Math.atan2(-facing.y, facing.x);
  // Fall direction in his own frame: x along his facing, z to his right.
  const fallX = fx * Math.cos(heading) - fy * Math.sin(heading);
  const fallZ = fx * Math.sin(heading) + fy * Math.cos(heading);
  const forward = fallX >= -0.2;
  // Face first with the ball stretched out only works going forward.
  const style = opts.style === 'stretch' && !forward ? 'buckle' : opts.style;

  const rnd = (k: number) => {
    const s = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const flail = [0, 1, 2, 3].map((k) => ({ amp: 0.6 + rnd(k) * 0.8, freq: 9 + rnd(k + 4) * 8, ph: rnd(k + 8) * 6.28 }));
  const ss = (e0: number, e1: number, x: number) => {
    const k = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return k * k * (3 - 2 * k);
  };

  const G = 9; // how hard gravity tips the body over (per second squared, for a ~2 yd body)
  let x = p.x;
  let y = p.y;
  let vx = v0.vx;
  let vy = v0.vy;
  let tilt = 0.05;
  const silly = role === 'knocked';
  // How fast he starts tipping, by style.
  const tipRate: Record<string, number> = { wrap: 2.0, dive: 4.6, hit: 3.0, drag: 1.3, stretch: 2.6 + Math.min(1.5, speed0 * 0.2), buckle: 0.15, driven: 3.6, swept: 5.5, twist: 1.4 };
  let w = silly ? 5.5 : style ? tipRate[style] : role === 'dive' ? 3.2 : 1.8 + Math.min(2, speed0 * 0.25);
  let bounced = false;
  let bounces = 0;
  // Launched off the turf: trucked (up and back), driven back by a big hit, legs swept, a diving tackler.
  let hop = 0;
  const launch: Record<string, number> = { driven: 2.2, swept: 1.6, dive: 1.3 };
  let vh = silly ? 3.2 : style ? (launch[style] ?? 0) : 0;
  let yaw = 0;
  const spinRate = silly ? (rnd(12) - 0.5) * 3 : style === 'swept' ? (rnd(12) < 0.5 ? -1 : 1) * (4 + rnd(14) * 2) : 0;
  // Wrapped and twisted down: he's turned a quarter or so as he goes over.
  const twistTo = style === 'twist' ? (fallZ >= 0 ? 1 : -1) * (1.1 + rnd(15) * 0.5) : 0;
  // Knees buckle first: he sinks to them before tipping over.
  const BUCKLE = 0.32;
  let toppled = false;
  const samples: RagdollSample[] = [];
  const steps = Math.ceil((until - t0) / RAGDOLL_DT) + 2;
  for (let i = 0; i < steps; i++) {
    const t = i * RAGDOLL_DT;
    if (vh !== 0 || hop > 0) {
      vh -= 10.7 * RAGDOLL_DT;
      hop = Math.max(0, hop + vh * RAGDOLL_DT);
      if (hop === 0 && vh < 0) vh = silly && bounces < 1 && Math.abs(vh) > 2 ? -vh * 0.35 : 0;
      if (hop > 0) yaw += spinRate * RAGDOLL_DT;
    } else if (style === 'swept' && t < 0.5) yaw += spinRate * RAGDOLL_DT * (1 - t / 0.5);
    if (style === 'twist') yaw = twistTo * ss(0, 0.6, t);
    const ground = tilt > 1.1;
    // Fall: gravity tips the pendulum further the more it leans.
    const sinking = style === 'buckle' && t < BUCKLE;
    // Once he's down on his knees, he topples.
    if (style === 'buckle' && !sinking && !toppled) {
      w = 1.8;
      toppled = true;
    }
    if (!sinking && (tilt < Math.PI / 2 - 0.08 || w < 0)) {
      w += G * Math.sin(Math.max(0.05, tilt)) * RAGDOLL_DT;
      tilt += w * RAGDOLL_DT;
    }
    if (tilt >= Math.PI / 2 - 0.08) {
      if (silly && bounces < 2 && w > 1.5) {
        w = -w * 0.4; // flops off the turf, twice
        bounces++;
        tilt = Math.PI / 2 - 0.09;
      } else if (!silly && !bounced && w > 1.5) {
        w = -w * (style === 'driven' ? 0.32 : 0.22); // one small bounce off the turf
        bounced = true;
        tilt = Math.PI / 2 - 0.09;
      } else if (w >= 0) {
        tilt = Math.PI / 2 - 0.08;
        w = 0;
      }
    }
    // Slide: turf friction is much stronger once they're down.
    const sp = Math.hypot(vx, vy);
    if (sp > 0) {
      const k = Math.max(0, sp - (hop > 0 ? 0.5 : ground ? (silly ? 8 : 13) : sinking ? 9 : 5) * RAGDOLL_DT) / sp;
      vx *= k;
      vy *= k;
    }
    x += vx * RAGDOLL_DT;
    y += vy * RAGDOLL_DT;

    // Limbs: thrown toward a braced pose, with wobble that dies away.
    const fallen = Math.min(1, tilt / (Math.PI / 2));
    const fl = (k: number) => flail[k].amp * Math.sin(t * flail[k].freq + flail[k].ph) * Math.exp(-t * 2.6);
    const wob = (k: number) => Math.abs(fl(k));
    const base = { x, y, tilt, hop, yaw };
    if (silly) {
      // Windmilling arms that wind down, legs kicked up in the air, then the odd twitch.
      const spin = 14 * Math.exp(-t * 1.2);
      const twitch = Math.max(0, Math.sin(t * 2.3 + rnd(13) * 6)) ** 12 * 0.6;
      const settled = Math.max(0, Math.min(1, (t - 0.9) / 0.6));
      // Knees kick up toward the sky: ahead of him on his back, behind him if he lands face down.
      const kick = fallen * (t < 0.9 ? 1.5 : 0.7 + 0.8 * Math.exp(-(t - 0.9) * 3)) * (forward ? -0.3 : 1);
      const reach = 1.6 + (forward ? 1.0 * fallen : 0);
      samples.push({
        ...base,
        armL: reach + Math.sin(t * spin + 1) * 1.4 * Math.exp(-t * 0.8),
        armR: reach + Math.sin(t * spin + 2.5) * 1.4 * Math.exp(-t * 0.8),
        armLx: 0.9 * fallen + wob(0) * 0.4,
        armRx: 0.9 * fallen + wob(0) * 0.4,
        turnL: 0,
        turnR: 0,
        legL: kick + fl(2) * 0.8 + twitch,
        legR: kick * 0.8 + fl(3) * 0.8 - twitch,
        elbowL: 0.35 + 0.8 * Math.abs(Math.sin(t * spin + 0.4)) * Math.exp(-t * 0.8),
        elbowR: 0.35 + 0.8 * Math.abs(Math.sin(t * spin + 1.9)) * Math.exp(-t * 0.8),
        // Shins trail the kick, then he ends up with one foot flat on the turf.
        kneeL: fallen * (0.7 + 1.1 * settled) + wob(2) * 0.6 + twitch,
        kneeR: fallen * (0.9 - 0.5 * settled) + wob(3) * 0.6,
      });
      continue;
    }
    if (role === 'dive') {
      samples.push({ ...base, ...tacklerLimbs(style as TackleStyle | undefined, t, fallen, fl) });
      continue;
    }
    samples.push({ ...base, ...downLimbs(style as DownStyle | undefined, t, fallen, forward, fl, ss) });
  }
  return { id: p.id, role, t0, heading, fallX, fallZ, forward, style, samples };
}

type Limbs = Omit<RagdollSample, 'x' | 'y' | 'tilt' | 'hop' | 'yaw'>;

/** The tackler's arms and legs t seconds into his fall, by how he went in. */
function tacklerLimbs(style: TackleStyle | undefined, t: number, fallen: number, fl: (k: number) => number): Limbs {
  const wob = (k: number) => Math.abs(fl(k));
  switch (style) {
    case 'dive': {
      // Laid out flat: arms stretched past his head, then the hands clamp on the ankles.
      const clamp = Math.min(1, Math.max(0, (t - 0.12) / 0.2)) ** 2;
      return {
        bend: 0.12 * fallen,
        armL: 1.8 + 0.9 * fallen - 0.4 * clamp + fl(0) * 0.15,
        armR: 1.8 + 0.9 * fallen - 0.4 * clamp + fl(1) * 0.15,
        armLx: 0.35 - 0.3 * clamp,
        armRx: 0.35 - 0.3 * clamp,
        turnL: 0.2 + 0.8 * clamp,
        turnR: 0.2 + 0.8 * clamp,
        elbowL: 0.12 + 0.8 * clamp,
        elbowR: 0.12 + 0.8 * clamp,
        legL: -0.3 * fallen + fl(2) * 0.3,
        legR: 0.2 * (1 - fallen) - 0.1 * fallen + fl(3) * 0.3,
        kneeL: 0.15 + 0.3 * (1 - fallen) + wob(2) * 0.4,
        kneeR: 0.3 + 0.5 * (1 - fallen) + wob(3) * 0.4,
      };
    }
    case 'hit': {
      // Shoulder in, the near arm wraps round him and the other one comes through late.
      const wrap = Math.min(1, t / 0.25) ** 2;
      return {
        bend: -0.55 + 0.3 * fallen,
        armL: 1.5 + fl(0) * 0.2,
        armR: 0.5 + 0.9 * wrap + fl(1) * 0.3,
        armLx: 0.35,
        armRx: 0.5 - 0.3 * wrap,
        turnL: 1.2,
        turnR: 0.4 + 0.7 * wrap,
        elbowL: 1.5,
        elbowR: 1.8 - 0.4 * wrap,
        legL: 0.9 * (1 - fallen) + 0.1 * fallen + fl(2) * 0.4,
        legR: -0.4 * (1 - fallen) + fl(3) * 0.4,
        kneeL: 1.2 * (1 - fallen) + 0.4 * fallen + wob(2) * 0.5,
        kneeR: 0.5 + wob(3) * 0.5,
      };
    }
    case 'drag': {
      // Both hands on his shoulders, sitting back onto the turf and pulling him down on top.
      const pull = Math.min(1, t / 0.4);
      return {
        bend: -0.5 * fallen,
        armL: 2.0 - 0.6 * pull + fl(0) * 0.15,
        armR: 2.0 - 0.6 * pull + fl(1) * 0.15,
        armLx: 0.25,
        armRx: 0.25,
        turnL: 0.7,
        turnR: 0.7,
        elbowL: 0.5 + 1.0 * pull,
        elbowR: 0.5 + 1.0 * pull,
        legL: 0.4 + 0.9 * fallen + fl(2) * 0.3,
        legR: 0.2 + 0.8 * fallen + fl(3) * 0.3,
        kneeL: 0.9 + 0.5 * fallen + wob(2) * 0.4,
        kneeR: 0.7 + 0.9 * fallen + wob(3) * 0.4,
      };
    }
    default: {
      // Wrap up: arms open on the way in, then clamp shut around him. Knees drive, then trail.
      const wrap = Math.min(1, t / 0.22) ** 2;
      return {
        bend: -0.2 * (1 - fallen),
        armL: 1.4 + 0.3 * fallen + fl(0) * 0.3,
        armR: 1.4 + 0.3 * fallen + fl(1) * 0.3,
        armLx: 0.75 - 0.6 * wrap,
        armRx: 0.75 - 0.6 * wrap,
        turnL: 0.3 + 0.9 * wrap,
        turnR: 0.3 + 0.9 * wrap,
        legL: 0.5 * (1 - fallen) + 0.12 * fallen + fl(2) * 0.4,
        legR: 0.2 * fallen + fl(3) * 0.4,
        elbowL: 0.35 + 1.1 * wrap,
        elbowR: 0.35 + 1.1 * wrap,
        kneeL: 0.8 * (1 - fallen) + 0.35 * fallen + wob(2) * 0.6,
        kneeR: 0.6 * (1 - fallen) + 0.15 * fallen + wob(3) * 0.6,
      };
    }
  }
}

/**
 * The tackled player's arms and legs t seconds into his fall. The ball stays in his right
 * arm (tucked, or stretched out for the extra yard) and the left one breaks the fall.
 */
function downLimbs(
  style: DownStyle | undefined,
  t: number,
  fallen: number,
  forward: boolean,
  fl: (k: number) => number,
  ss: (e0: number, e1: number, x: number) => number,
): Limbs {
  const wob = (k: number) => Math.abs(fl(k));
  const tucked = { armR: 0.25 * fallen + fl(1) * 0.3, armRx: 0.12, turnR: 0.55, elbowR: 1.75 };
  switch (style) {
    case 'stretch': {
      // Face first with the ball reached out in front, feet kicking up behind.
      const reach = ss(0.05, 0.4, t);
      return {
        bend: 0.1 * fallen,
        armL: 2.3 * fallen + fl(0) * 0.4,
        armLx: 0.55 * fallen,
        turnL: 0,
        elbowL: 0.5 + 0.4 * fallen + wob(0) * 0.4,
        armR: lerpN(0.25, 2.75, reach) * Math.max(fallen, reach * 0.6),
        armRx: 0.12,
        turnR: lerpN(0.55, 0.1, reach),
        elbowR: lerpN(1.75, 0.2, reach),
        legL: -0.3 * fallen + fl(2) * 0.4,
        legR: -0.1 * fallen + fl(3) * 0.4,
        kneeL: 0.3 + 1.0 * fallen * ss(0.3, 0.6, t) + wob(2) * 0.5,
        kneeR: 0.3 + 0.6 * fallen + wob(3) * 0.5,
      };
    }
    case 'buckle': {
      // Knees give out and he sinks onto them, slumps, then tips over.
      const sink = ss(0, 0.32, t);
      return {
        ...tucked,
        bend: -0.45 * sink + 0.2 * fallen,
        armL: 0.6 * sink + (forward ? 1.6 : 1.0) * fallen + fl(0) * 0.3,
        armLx: 0.3 + 0.3 * fallen,
        turnL: 0.2,
        elbowL: 0.9 - 0.4 * fallen + wob(0) * 0.3,
        legL: 0.3 * sink - 0.1 * fallen + fl(2) * 0.2,
        legR: 0.5 * sink + 0.1 * fallen + fl(3) * 0.2,
        kneeL: 0.3 + 1.5 * sink - 0.4 * fallen + wob(2) * 0.3,
        kneeR: 0.3 + 1.3 * sink - 0.2 * fallen + wob(3) * 0.3,
      };
    }
    case 'driven':
      // Knocked back off his feet: free arm flung up, legs kicked out in front.
      return {
        ...tucked,
        bend: -0.35 * fallen,
        armL: 1.0 + 1.0 * fallen + fl(0) * 0.6,
        armLx: 0.8 * fallen + wob(0) * 0.3,
        turnL: 0,
        elbowL: 0.3 + wob(0) * 0.4,
        legL: 1.1 * fallen + fl(2) * 0.6,
        legR: 0.6 * fallen + fl(3) * 0.6,
        kneeL: 0.3 + 0.4 * fallen + wob(2) * 0.6,
        kneeR: 0.4 + 0.9 * fallen + wob(3) * 0.6,
      };
    case 'swept':
      // Legs taken out from under him: feet fly up, free arm out to catch himself.
      return {
        ...tucked,
        bend: -0.2 * fallen,
        armL: 0.9 + 0.8 * fallen + fl(0) * 0.5,
        armLx: 1.2 * fallen,
        turnL: 0,
        elbowL: 0.4 + wob(0) * 0.4,
        legL: 1.3 * fallen * (1 - 0.5 * ss(0.6, 1.2, t)) + fl(2) * 0.7,
        legR: 0.9 * fallen * (1 - 0.5 * ss(0.6, 1.2, t)) + fl(3) * 0.7,
        kneeL: 0.2 + 0.5 * fallen + wob(2) * 0.6,
        kneeR: 0.4 + 0.8 * fallen + wob(3) * 0.6,
      };
    case 'twist':
      // Wrapped up and spun down onto his side, the free arm reaching for the turf.
      return {
        ...tucked,
        bend: -0.25 * fallen,
        armL: 1.6 * fallen + fl(0) * 0.4,
        armLx: 0.9 * fallen,
        turnL: 0,
        elbowL: 0.35 + wob(0) * 0.4,
        legL: 0.5 * fallen + fl(2) * 0.5,
        legR: -0.3 * fallen + fl(3) * 0.5,
        kneeL: 0.4 + 0.6 * fallen + wob(2) * 0.5,
        kneeR: 0.3 + 0.3 * fallen + wob(3) * 0.5,
      };
    default:
      return {
        ...tucked,
        armL: (forward ? 2.2 : 1.4) * fallen + fl(0),
        armLx: 0.5 * fallen + wob(0) * 0.3,
        turnL: 0,
        legL: (forward ? 0.2 : -0.2) * fallen + fl(2) * 0.6,
        legR: (forward ? 0.3 : 0.6) * fallen + fl(3) * 0.6,
        elbowL: 0.3 + 0.4 * fallen + wob(0) * 0.5,
        kneeL: 0.35 + wob(2) * 0.8,
        kneeR: 0.35 + (forward ? 0.6 : 1.0) * fallen + wob(3) * 0.8,
      };
  }
}

const lerpN = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * A dead ball in the sim just appears on the turf. Here it gets a cheap physics bounce:
 * a dropped pass pops up off the receiver's hands, a batted pass is slapped into the
 * ground, and an uncaught pass keeps flying until it hits the turf. Then it bounces
 * (footballs bounce a bit unpredictably), tumbles, rolls and settles.
 */
function bounceLooseBall(result: PlayResult, frames: Frame[], carriers: (string | undefined)[]): LooseBall | undefined {
  // First frame where nobody holds the ball and it's lying dead on the ground.
  const k = frames.findIndex((f, i) => i > 0 && !carriers[i] && f.ball.z === 0);
  if (k < 1) return undefined;
  const texts = result.events.map((e) => e.text);
  const cause: LooseBall['cause'] = texts.some((t) => / drops it$/.test(t))
    ? 'drop'
    : texts.some((t) => /bats the pass down|Pass broken up by/.test(t))
      ? 'batted'
      : 'landed';
  const seed = hash(`${result.seed}${result.offensePlay}${result.defensePlay}`);
  const rnd = (n: number) => {
    const v = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  const side = rnd(1) < 0.5 ? -1 : 1;

  const prev = frames[k - 1];
  let x: number, y: number, z: number, vx: number, vy: number, vz: number;
  if (carriers[k - 1]) {
    // Thrown away straight from the QB's hand: lob it to where the sim says it landed.
    x = prev.ball.x;
    y = prev.ball.y;
    z = 1.8;
    const dx = frames[k].ball.x - x;
    const dy = frames[k].ball.y - y;
    const T = Math.max(0.6, Math.hypot(dx, dy) / 18);
    vx = dx / T;
    vy = dy / T;
    vz = (0.5 * G_BALL * T * T - z) / T;
  } else {
    // Incoming velocity from the last two frames of the flight.
    const before = frames[Math.max(0, k - 2)].ball;
    const span = Math.max(0.02, prev.t - frames[Math.max(0, k - 2)].t);
    const ix = (prev.ball.x - before.x) / span;
    const iy = (prev.ball.y - before.y) / span;
    const iz = (prev.ball.z - before.z) / span;
    const il = Math.hypot(ix, iy) || 1;
    // Sideways relative to the flight.
    const px = (-iy / il) * side;
    const py = (ix / il) * side;
    x = prev.ball.x;
    y = prev.ball.y;
    z = Math.max(0.6, prev.ball.z);
    if (cause === 'drop') {
      // Clanks off the hands: pops up and back with a random kick to one side.
      vx = -0.25 * ix + px * (1 + rnd(2) * 1.5);
      vy = -0.25 * iy + py * (1 + rnd(2) * 1.5);
      vz = 3.5 + rnd(3) * 1.5;
    } else if (cause === 'batted') {
      // Slapped down hard, carrying a little of its speed.
      vx = 0.25 * ix + px * (1 + rnd(4));
      vy = 0.25 * iy + py * (1 + rnd(4));
      vz = -7 - rnd(5) * 2;
    } else {
      vx = ix;
      vy = iy;
      vz = Math.min(iz, -1);
    }
  }

  const R = 0.17; // ball centre height when lying on the turf
  let rx = 0;
  let ry = Math.atan2(-vy, vx);
  let rz = 0;
  let wx = (cause === 'landed' ? 20 : 8) * (rnd(6) - 0.5) * 2;
  let wy = 6 * (rnd(7) - 0.5);
  let wz = 10 * (rnd(8) - 0.5);
  let bounce = 0;
  const samples: LooseBallSample[] = [];
  const t0 = prev.t;
  const steps = Math.ceil((frames[frames.length - 1].t + POST_PLAY - t0) / RAGDOLL_DT) + 2;
  for (let i = 0; i < steps; i++) {
    vz -= G_BALL * RAGDOLL_DT;
    x += vx * RAGDOLL_DT;
    y += vy * RAGDOLL_DT;
    z += vz * RAGDOLL_DT;
    if (z <= R) {
      z = R;
      if (Math.abs(vz) > 1.2) {
        // Bounce: lose height and speed, and kick off at an odd angle like a real football.
        bounce++;
        vz = -vz * 0.5;
        const kick = (rnd(10 + bounce) - 0.5) * 2.5;
        const l = Math.hypot(vx, vy) || 1;
        vx = vx * 0.65 + (-vy / l) * kick;
        vy = vy * 0.65 + (vx / l) * kick;
        wx = (rnd(20 + bounce) - 0.5) * 30;
        wz = (rnd(30 + bounce) - 0.5) * 16;
      } else {
        // Rolling: friction stops it and it settles flat on its side.
        vz = 0;
        const sp = Math.hypot(vx, vy);
        const k2 = sp > 0 ? Math.max(0, sp - 7 * RAGDOLL_DT) / sp : 0;
        vx *= k2;
        vy *= k2;
        wx *= 0.93;
        wy *= 0.9;
        wz *= 0.85;
        rz += (Math.round(rz / Math.PI) * Math.PI - rz) * 0.1;
      }
    }
    rx += wx * RAGDOLL_DT;
    ry += wy * RAGDOLL_DT;
    rz += wz * RAGDOLL_DT;
    samples.push({ x, y, z, rx, ry, rz });
  }
  return { t0, cause, samples };
}

const G_BALL = 10.7; // gravity in yards per second squared

export function looseBallAt(b: LooseBall, time: number): LooseBallSample {
  const s = (time - b.t0) / RAGDOLL_DT;
  const i = Math.max(0, Math.min(b.samples.length - 2, Math.floor(s)));
  const f = Math.max(0, Math.min(1, s - i));
  const a = b.samples[i];
  const c = b.samples[i + 1];
  const l = (k: keyof LooseBallSample) => a[k] + (c[k] - a[k]) * f;
  return { x: l('x'), y: l('y'), z: l('z'), rx: l('rx'), ry: l('ry'), rz: l('rz') };
}

/** Sample a ragdoll at a play time (clamped to its track). */
export function ragdollAt(r: Ragdoll, time: number): RagdollSample {
  const s = (time - r.t0) / RAGDOLL_DT;
  const i = Math.max(0, Math.min(r.samples.length - 2, Math.floor(s)));
  const f = Math.max(0, Math.min(1, s - i));
  const a = r.samples[i];
  const b = r.samples[i + 1];
  const l = (k: Exclude<keyof RagdollSample, 'hop' | 'yaw' | 'bend'>) => a[k] + (b[k] - a[k]) * f;
  const o = (k: 'hop' | 'yaw' | 'bend') => (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * f;
  return {
    x: l('x'),
    y: l('y'),
    tilt: l('tilt'),
    armL: l('armL'),
    armR: l('armR'),
    armLx: l('armLx'),
    armRx: l('armRx'),
    turnL: l('turnL'),
    turnR: l('turnR'),
    legL: l('legL'),
    legR: l('legR'),
    elbowL: l('elbowL'),
    elbowR: l('elbowR'),
    kneeL: l('kneeL'),
    kneeR: l('kneeR'),
    bend: o('bend'),
    hop: o('hop'),
    yaw: o('yaw'),
  };
}
