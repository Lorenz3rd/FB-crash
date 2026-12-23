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

/** Seconds the replay keeps running after the whistle. */
export const POST_PLAY = 2.6;

export type ActionKind =
  | 'throw' // QB winds up and releases
  | 'handoff' // QB hands the ball forward
  | 'take' // runner takes a handoff into the belly
  | 'catch' // hands out to take a pass
  | 'reach' // arms up for a ball that isn't caught
  | 'swat' // defender knocks the pass down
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
  | 'tackle' // tackler sinks and opens his arms just before the hit (the dive follows)
  | 'kick' // kicker or punter swings his leg through the ball
  | 'hold' // holder kneels with the ball on a field goal
  | 'celebrate'; // touchdown or a made field goal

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
}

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
  const kick = isKick(result) ? result : null;
  const frames = result.frames ?? [];
  const last = frames.length - 1;
  const dt = frames.length > 1 ? frames[1].t - frames[0].t : 0.05;
  const duration = frames[last].t;
  const bySlot = new Map(frames[0].players.map((p) => [p.slot, p.id]));
  const idOf = (slot: string | undefined) => (slot ? bySlot.get(slot) : undefined);
  const maps = frames.map((f) => new Map(f.players.map((p) => [p.id, p])));
  const actions: Action[] = [];
  const add = (id: string | undefined, kind: ActionKind, t0: number, t1: number, dir = 1, extra: Pick<Action, 'aim' | 'ballZ'> = {}) => {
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
  for (const e of result.events) {
    let m: RegExpExecArray | null;
    if ((m = EVENT_PATTERNS.juke.exec(e.text))) {
      const dir = hash(`${e.t}${m[1]}`) & 1 ? 1 : -1;
      add(idOf(m[1]), 'juke', e.t - 0.15, e.t + 0.4, dir);
      add(idOf(m[2]), 'whiff', e.t - 0.05, e.t + 0.75, dir);
    } else if ((m = EVENT_PATTERNS.truck.exec(e.text))) {
      add(idOf(m[1]), 'truck', e.t - 0.2, e.t + 0.35);
      // The defender is blown off his feet onto his back and stays down for the play.
      const di = idOf(m[2]);
      const ri = idOf(m[1]);
      const fi = Math.max(0, Math.min(last, Math.round(e.t / dt)));
      const dp = di && maps[fi].get(di);
      if (di && ri && dp) {
        const rv = velAt(ri, fi);
        const rs = Math.hypot(rv.vx, rv.vy) || 1;
        const blast = 4 + Math.min(4, rs * 0.5);
        knocked.push(fall(dp, velAt(di, fi), { vx: (rv.vx / rs) * blast, vy: (rv.vy / rs) * blast }, 'knocked', e.t, hash(di + e.t), duration + POST_PLAY));
      } else add(di, 'trucked', e.t, e.t + 0.85);
    } else if ((m = EVENT_PATTERNS.swat.exec(e.text))) {
      const fi = Math.max(0, Math.min(last, Math.round(e.t / dt) - 1));
      add(idOf(m[1] ?? m[2]), 'swat', e.t - 0.3, e.t + 0.25, 1, { ballZ: frames[fi].ball.z });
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

  if (kick?.outcome === 'good') add(kickerId, 'celebrate', duration + 0.1, duration + POST_PLAY);
  if (lastCarrier && touchdown) {
    add(lastCarrier, 'celebrate', duration + 0.15, duration + POST_PLAY);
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
    // The hit pushes the carrier away from the tackler, on top of their own momentum.
    let nx = c.x - tackler.x;
    let ny = c.y - tackler.y;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    const push = 2 + Math.min(4, Math.hypot(tv.vx, tv.vy) * 0.35);
    const v0 = { vx: cv.vx * 0.6 + nx * push, vy: cv.vy * 0.6 + ny * push };
    ragdolls.set(c.id, fall(c, cv, v0, 'down', duration, hash(c.id + result.seed)));
    // Tackler dives at the carrier, angled off to one side so the two bodies land
    // next to each other rather than stacked through one another.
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
    const dv = { vx: ux * 2.2 + v0.vx * 0.45, vy: uy * 2.2 + v0.vy * 0.45 };
    ragdolls.set(tackler.id, fall(tackler, dv, dv, 'dive', duration, hash(tackler.id + result.seed)));
    add(tackler.id, 'tackle', duration - 0.35, duration);
  }

  const looseBall = !isKick(result) && result.kind === 'incomplete' ? bounceLooseBall(result, frames, carriers) : undefined;
  return { total: duration + POST_PLAY, actions, ragdolls, endVel, carriers, clashes, looseBall };
}

/**
 * A cheap "ragdoll": the body is an inverted pendulum pivoting on its feet that
 * tips over under gravity, slides on the turf, bounces once, and its limbs flail
 * on damped springs. Pre-computed so scrubbing back and forth is exact.
 */
function fall(
  p: FramePlayer,
  facingVel: { vx: number; vy: number },
  v0: { vx: number; vy: number },
  role: Ragdoll['role'],
  t0: number,
  seed: number,
  until = t0 + POST_PLAY,
): Ragdoll {
  const speed0 = Math.hypot(v0.vx, v0.vy);
  const fx = speed0 > 0.01 ? v0.vx / speed0 : p.side === 'off' ? 1 : -1;
  const fy = speed0 > 0.01 ? v0.vy / speed0 : 0;
  const fs = Math.hypot(facingVel.vx, facingVel.vy);
  const facing = fs > 0.8 ? { x: facingVel.vx / fs, y: facingVel.vy / fs } : { x: p.side === 'off' ? 1 : -1, y: 0 };
  // A tackled player keeps facing the way he was running and goes down whichever way the
  // hit takes him (forward, backward or sideways). A diving tackler faces his dive.
  const heading = role === 'dive' ? Math.atan2(-fy, fx) : Math.atan2(-facing.y, facing.x);
  // Fall direction in his own frame: x along his facing, z to his right.
  const fallX = fx * Math.cos(heading) - fy * Math.sin(heading);
  const fallZ = fx * Math.sin(heading) + fy * Math.cos(heading);
  const forward = fallX >= -0.2;

  const rnd = (k: number) => {
    const s = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const flail = [0, 1, 2, 3].map((k) => ({ amp: 0.6 + rnd(k) * 0.8, freq: 9 + rnd(k + 4) * 8, ph: rnd(k + 8) * 6.28 }));

  const G = 9; // how hard gravity tips the body over (per second squared, for a ~2 yd body)
  let x = p.x;
  let y = p.y;
  let vx = v0.vx;
  let vy = v0.vy;
  let tilt = 0.05;
  const silly = role === 'knocked';
  let w = role === 'dive' ? 3.2 : silly ? 5.5 : 1.8 + Math.min(2, speed0 * 0.25);
  let bounced = false;
  let bounces = 0;
  // Trucked: launched up and back, spinning a little, arms windmilling.
  let hop = 0;
  let vh = silly ? 3.2 : 0;
  let yaw = 0;
  const spinRate = silly ? (rnd(12) - 0.5) * 3 : 0;
  const samples: RagdollSample[] = [];
  const steps = Math.ceil((until - t0) / RAGDOLL_DT) + 2;
  for (let i = 0; i < steps; i++) {
    const t = i * RAGDOLL_DT;
    if (silly) {
      vh -= 10.7 * RAGDOLL_DT;
      hop = Math.max(0, hop + vh * RAGDOLL_DT);
      if (hop === 0 && vh < 0) vh = bounces < 1 && Math.abs(vh) > 2 ? -vh * 0.35 : 0;
      if (hop > 0) yaw += spinRate * RAGDOLL_DT;
    }
    const ground = tilt > 1.1;
    // Fall: gravity tips the pendulum further the more it leans.
    if (tilt < Math.PI / 2 - 0.08 || w < 0) {
      w += G * Math.sin(Math.max(0.05, tilt)) * RAGDOLL_DT;
      tilt += w * RAGDOLL_DT;
    }
    if (tilt >= Math.PI / 2 - 0.08) {
      if (silly && bounces < 2 && w > 1.5) {
        w = -w * 0.4; // flops off the turf, twice
        bounces++;
        tilt = Math.PI / 2 - 0.09;
      } else if (!silly && !bounced && w > 1.5) {
        w = -w * 0.22; // one small bounce off the turf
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
      const k = Math.max(0, sp - (hop > 0 ? 0.5 : ground ? (silly ? 8 : 13) : 5) * RAGDOLL_DT) / sp;
      vx *= k;
      vy *= k;
    }
    x += vx * RAGDOLL_DT;
    y += vy * RAGDOLL_DT;

    // Limbs: thrown toward a braced pose, with wobble that dies away.
    const fallen = Math.min(1, tilt / (Math.PI / 2));
    const fl = (k: number) => flail[k].amp * Math.sin(t * flail[k].freq + flail[k].ph) * Math.exp(-t * 2.6);
    if (silly) {
      // Windmilling arms that wind down, legs kicked up in the air, then the odd twitch.
      const spin = 14 * Math.exp(-t * 1.2);
      const twitch = Math.max(0, Math.sin(t * 2.3 + rnd(13) * 6)) ** 12 * 0.6;
      const settled = Math.max(0, Math.min(1, (t - 0.9) / 0.6));
      // Knees kick up toward the sky: ahead of him on his back, behind him if he lands face down.
      const kick = fallen * (t < 0.9 ? 1.5 : 0.7 + 0.8 * Math.exp(-(t - 0.9) * 3)) * (forward ? -0.3 : 1);
      const reach = 1.6 + (forward ? 1.0 * fallen : 0);
      samples.push({
        x,
        y,
        tilt,
        armL: reach + Math.sin(t * spin + 1) * 1.4 * Math.exp(-t * 0.8),
        armR: reach + Math.sin(t * spin + 2.5) * 1.4 * Math.exp(-t * 0.8),
        armLx: 0.9 * fallen + Math.abs(fl(0)) * 0.4,
        armRx: 0.9 * fallen + Math.abs(fl(0)) * 0.4,
        turnL: 0,
        turnR: 0,
        legL: kick + fl(2) * 0.8 + twitch,
        legR: kick * 0.8 + fl(3) * 0.8 - twitch,
        elbowL: 0.35 + 0.8 * Math.abs(Math.sin(t * spin + 0.4)) * Math.exp(-t * 0.8),
        elbowR: 0.35 + 0.8 * Math.abs(Math.sin(t * spin + 1.9)) * Math.exp(-t * 0.8),
        // Shins trail the kick, then he ends up with one foot flat on the turf.
        kneeL: fallen * (0.7 + 1.1 * settled) + Math.abs(fl(2)) * 0.6 + twitch,
        kneeR: fallen * (0.9 - 0.5 * settled) + Math.abs(fl(3)) * 0.6,
        hop,
        yaw,
      });
      continue;
    }
    if (role === 'dive') {
      // Arms open on the way in, then clamp shut around the runner's legs. Knees drive, then trail.
      const wrap = Math.min(1, t / 0.22) ** 2;
      samples.push({
        x,
        y,
        tilt,
        armL: 1.4 + 0.3 * fallen + fl(0) * 0.3,
        armR: 1.4 + 0.3 * fallen + fl(1) * 0.3,
        armLx: 0.75 - 0.6 * wrap,
        armRx: 0.75 - 0.6 * wrap,
        turnL: 0.3 + 0.8 * wrap,
        turnR: 0.3 + 0.8 * wrap,
        legL: 0.5 * (1 - fallen) + 0.12 * fallen + fl(2) * 0.4,
        legR: 0.2 * fallen + fl(3) * 0.4,
        elbowL: 0.35 + 0.9 * wrap,
        elbowR: 0.35 + 0.9 * wrap,
        kneeL: 0.8 * (1 - fallen) + 0.35 * fallen + Math.abs(fl(2)) * 0.6,
        kneeR: 0.6 * (1 - fallen) + 0.15 * fallen + Math.abs(fl(3)) * 0.6,
      });
      continue;
    }
    // Tackled with the ball: it stays tucked under his right arm while the left reaches out to
    // break the fall, and the knees buckle.
    samples.push({
      x,
      y,
      tilt,
      armL: (forward ? 2.2 : 1.4) * fallen + fl(0),
      armR: 0.25 * fallen + fl(1) * 0.3,
      armLx: 0.5 * fallen + Math.abs(fl(0)) * 0.3,
      armRx: 0.12,
      turnL: 0,
      turnR: 0.55,
      legL: (forward ? 0.2 : -0.2) * fallen + fl(2) * 0.6,
      legR: (forward ? 0.3 : 0.6) * fallen + fl(3) * 0.6,
      elbowL: 0.3 + 0.4 * fallen + Math.abs(fl(0)) * 0.5,
      elbowR: 1.75,
      kneeL: 0.35 + Math.abs(fl(2)) * 0.8,
      kneeR: 0.35 + (forward ? 0.6 : 1.0) * fallen + Math.abs(fl(3)) * 0.8,
    });
  }
  return { id: p.id, role, t0, heading, fallX, fallZ, forward, samples };
}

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
  const l = (k: Exclude<keyof RagdollSample, 'hop' | 'yaw'>) => a[k] + (b[k] - a[k]) * f;
  const o = (k: 'hop' | 'yaw') => (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * f;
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
    hop: o('hop'),
    yaw: o('yaw'),
  };
}
