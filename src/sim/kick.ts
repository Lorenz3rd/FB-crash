/**
 * Kicking plays: kickoff, punt and field goal, simulated tick by tick like a normal snap
 * (src/sim/engine.ts) and recorded in the same frame format so the 3D view can replay them.
 *
 * The kicker's Strength sets how far the ball goes and his Agility how accurate it is. Everything
 * after the ball is caught comes from the players' normal stats: Speed and Agility for the returner,
 * Tackle for the coverage team, Block for the return team.
 *
 * The kicking team is always 'off' and attacks +x; the receiving team is 'def' and returns toward 0.
 * All randomness comes from the seeded Rng: the same seed and players give the same kick.
 */
import type { Frame, FramePlayer, PlayEvent } from './engine';
import { Rng } from './rng';
import { ALL_DEF_SLOTS, ALL_OFF_SLOTS, AnyDefSlot, AnyOffSlot, DefenseLineup, fieldFor, GameMode, isOffensiveLine, OffenseLineup, PlayerDef, Stats } from './types';
import { add, clamp, clampLen, dist, len, norm, scale, sub, Vec, vec } from './vec';

export type KickType = 'kickoff' | 'punt' | 'fieldgoal';
export type KickOutcomeKind = 'returned' | 'touchback' | 'fairCatch' | 'downed' | 'outOfBounds' | 'good' | 'missed' | 'blocked';

export interface KickResult {
  kind: KickType;
  offensePlay: string;
  defensePlay: string;
  seed: number;
  outcome: KickOutcomeKind;
  /** Line of scrimmage, or the tee on a kickoff. */
  los: number;
  /** Kickoff and punt: yards from the line of scrimmage to where the ball was fielded or died. Field goal: length of the try. */
  distance: number;
  returnYards: number;
  /** Where the ball ended up, in the kicking team's coordinates. */
  endX: number;
  /** The receiving team ran it back all the way. */
  touchdown: boolean;
  /** Seconds that come off the game clock. A kickoff's clock starts when the ball is fielded. */
  clock: number;
  /** When the foot meets the ball. */
  kickT: number;
  duration: number;
  events: PlayEvent[];
  credits: { kicker: AnyOffSlot; holder?: AnyOffSlot; returner?: AnyDefSlot; tackler?: AnyOffSlot; blocker?: AnyDefSlot };
  frames?: Frame[];
}

export interface KickOptions {
  seed: number;
  /** Line of scrimmage. Ignored on kickoffs, which are always from kickoffSpot(). */
  lineOfScrimmage?: number;
  mode?: GameMode;
  record?: boolean;
}

const DT = 0.05;
const GRAVITY = 10.7; // yards/s^2
const BALL_R = 0.17;
/** A field goal is snapped back this far, and the posts stand at the back of the end zone. */
export const HOLD_DEPTH = 7;
const PUNT_DEPTH = 12;
/** Half the distance between the uprights, and the height of the crossbar (they match the posts drawn in web/replay3d.ts). */
export const POST_HALF = 3;
export const CROSSBAR = 3.3;
/** Yards of flight left when a kick at the very end of a kicker's range drops over the bar. */
const OVER_BAR = 6;
const RANGE_SD = 2.5;

export const kickoffSpot = (mode?: GameMode) => fieldFor(mode).length * 0.3;

const p01 = (n: number) => clamp(n, 0, 100) / 100;
type KickStats = Pick<Stats, 'strength' | 'agility'>;

/** How far a player kicks on average, from Strength alone (yards). */
export function kickRange(type: KickType, s: Pick<Stats, 'strength'>): number {
  const k = p01(s.strength);
  return type === 'kickoff' ? 30 + 34 * k : type === 'punt' ? 24 + 30 * k : 24 + 38 * k;
}
/** Typical direction error in radians, from Agility alone. */
export const kickSpread = (s: Pick<Stats, 'agility'>) => ((6.5 - 5 * p01(s.agility)) * Math.PI) / 180;

/** Length of a field goal try from a line of scrimmage. */
export const fieldGoalDistance = (los: number, mode?: GameMode) => fieldFor(mode).length - los + fieldFor(mode).endZone + HOLD_DEPTH;

const phi = (z: number) => {
  // Normal CDF (Abramowitz & Stegun 7.1.26).
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const e = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + e) / 2 : (1 - e) / 2;
};

/** Chance a field goal of this length is good, not counting blocks. */
export function fieldGoalChance(s: KickStats, distance: number): number {
  const reach = phi((kickRange('fieldgoal', s) - distance) / RANGE_SD);
  const straight = 2 * phi(Math.atan2(POST_HALF, distance) / kickSpread(s)) - 1;
  return reach * straight;
}

/** The team's best man for a kick. Kickoffs want distance, punts both, field goals whoever is likeliest to make it. */
export function pickKicker(type: KickType, off: OffenseLineup, distance = 0): AnyOffSlot {
  const value = (s: Stats) =>
    type === 'kickoff'
      ? s.strength * 0.7 + s.agility * 0.3
      : type === 'punt'
        ? s.strength * 0.5 + s.agility * 0.5
        : fieldGoalChance(s, distance) * 1000 + (s.strength + s.agility) * 0.001;
  return best(ALL_OFF_SLOTS.filter((k) => off[k]), (k) => value(off[k]!.stats));
}

export function pickReturner(def: DefenseLineup): AnyDefSlot {
  return best(ALL_DEF_SLOTS.filter((k) => def[k]), (k) => {
    const s = def[k]!.stats;
    return s.speed * 0.5 + s.agility * 0.3 + s.catch * 0.2;
  });
}

function best<T>(list: readonly T[], value: (v: T) => number): T {
  return list.reduce((a, b) => (value(b) > value(a) ? b : a));
}

interface Man {
  id: string;
  slot: string;
  side: 'off' | 'def';
  s: Stats;
  pos: Vec;
  vel: Vec;
  engaged: Man | null;
  engagedUntil: number;
  /** Can't be blocked again until then (just got off a block). */
  freeUntil: number;
  /** Beaten or stumbling: barely moves. */
  stunnedUntil: number;
}

const topSpeed = (s: Stats) => 7 + p01(s.speed) * 5;
const accel = (s: Stats) => 9 + p01(s.speed * 0.6 + s.agility * 0.4) * 9;

class KickSim {
  private readonly rng: Rng;
  private readonly field;
  private readonly men: Man[] = [];
  private readonly off: Man[];
  private readonly def: Man[];
  private readonly kicker: Man;
  private readonly returner: Man;
  private holder?: Man;
  private snapper?: Man;
  private readonly los: number;
  private readonly events: PlayEvent[] = [];
  private readonly frames: Frame[] = [];
  private t = 0;
  private ball = { x: 0, y: 0, z: BALL_R };
  private ballVel = { x: 0, y: 0, z: 0 };
  private carrier: Man | null = null;
  private runDir = vec(-1, 0);
  private runUntil = 0;

  constructor(
    private readonly type: KickType,
    offense: OffenseLineup,
    defense: DefenseLineup,
    private readonly opts: KickOptions,
  ) {
    this.rng = new Rng(opts.seed);
    this.field = fieldFor(opts.mode);
    this.los = type === 'kickoff' ? kickoffSpot(opts.mode) : (opts.lineOfScrimmage ?? 20);
    const man = (d: PlayerDef, slot: string, side: 'off' | 'def'): Man => ({
      id: d.id, slot, side, s: d.stats, pos: vec(0, 0), vel: vec(0, 0), engaged: null, engagedUntil: 0, freeUntil: 0, stunnedUntil: 0,
    });
    this.off = ALL_OFF_SLOTS.filter((k) => offense[k]).map((k) => man(offense[k]!, k, 'off'));
    this.def = ALL_DEF_SLOTS.filter((k) => defense[k]).map((k) => man(defense[k]!, k, 'def'));
    this.men.push(...this.off, ...this.def);
    const kickerSlot = pickKicker(type, offense, fieldGoalDistance(this.los, opts.mode));
    this.kicker = this.off.find((m) => m.slot === kickerSlot)!;
    const returnerSlot = pickReturner(defense);
    this.returner = this.def.find((m) => m.slot === returnerSlot)!;
    this.lineUp();
  }

  // ---------------------------------------------------------------- formations

  private lineUp() {
    const mid = this.field.center;
    const { los } = this;
    this.ball = { x: los, y: mid, z: BALL_R };
    /** 0, -1, 1, -2, 2...: working outward from the middle. */
    const outward = (i: number) => (i % 2 ? -1 : 1) * Math.ceil(i / 2);
    const rest = this.off.filter((m) => m !== this.kicker);
    const others = this.def.filter((m) => m !== this.returner);

    if (this.type === 'kickoff') {
      this.kicker.pos = vec(los - 6, mid - 1.5);
      const gap = (this.field.width - 8) / rest.length;
      rest.forEach((m, i) => (m.pos = vec(los - 1.2, 4 + gap * (i + 0.5) + (i >= rest.length / 2 ? 1 : -1))));
      // Return team: a front row, then a second row closer to the returner.
      const front = others.slice().sort((a, b) => b.s.block - a.s.block);
      const nFront = Math.ceil(front.length * 0.6);
      front.forEach((m, i) => {
        const row = i < nFront ? { x: los + 14, n: nFront, k: i } : { x: los + 28, n: front.length - nFront, k: i - nFront };
        m.pos = vec(row.x, (this.field.width * (row.k + 0.5)) / row.n);
      });
      this.returner.pos = vec(Math.min(this.field.length - 2, los + kickRange('kickoff', this.kicker.s)), mid);
      return;
    }

    // Punt and field goal: a snapper, a line beside him, and the kicker behind.
    const line = rest.slice().sort((a, b) => Number(isOffensiveLine(b.slot)) - Number(isOffensiveLine(a.slot)) || b.s.block - a.s.block);
    this.snapper = line.find((m) => m.slot === 'C') ?? line[0];
    line.splice(line.indexOf(this.snapper), 1);
    if (this.type === 'fieldgoal') {
      this.holder = line.find((m) => m.slot === 'QB') ?? line[line.length - 1];
      line.splice(line.indexOf(this.holder), 1);
      this.holder.pos = vec(los - HOLD_DEPTH, mid + 0.75);
      this.kicker.pos = vec(los - HOLD_DEPTH - 2.8, mid - 1.8);
    } else this.kicker.pos = vec(los - PUNT_DEPTH, mid);
    this.snapper.pos = vec(los - 0.6, mid);
    line.forEach((m, i) => {
      // On a punt the last two split wide as gunners, to beat the kick down the field.
      const gunner = this.type === 'punt' && i >= line.length - 2;
      m.pos = gunner ? vec(los - 0.8, i % 2 ? 4 : this.field.width - 4) : vec(los - 0.8, mid + outward(i + 1) * 1.5);
    });

    const rushers = others.slice().sort((a, b) => b.s.strength - a.s.strength);
    if (this.type === 'fieldgoal') rushers.push(this.returner);
    const nRush = this.type === 'fieldgoal' ? rushers.length : Math.ceil(rushers.length / 2);
    rushers.forEach((m, i) => {
      m.pos = i < nRush ? vec(los + 1 + (i > 4 ? 2.5 : 0), mid + outward(i > 4 ? i - 5 : i) * 1.6 + 0.5) : vec(los + 9, mid + outward(i - nRush + 1) * 9);
    });
    if (this.type === 'punt') this.returner.pos = vec(clamp(los + kickRange('punt', this.kicker.s) - 2, los + 15, this.field.length - 7), mid);
  }

  // ---------------------------------------------------------------- helpers

  private log(text: string) {
    this.events.push({ t: Math.round(this.t * 100) / 100, text });
  }

  private record() {
    if (this.carrier) this.ball = { x: this.carrier.pos.x, y: this.carrier.pos.y, z: 1 };
    if (!this.opts.record) return;
    const r = (n: number) => Math.round(n * 1000) / 1000;
    const players: FramePlayer[] = this.men.map((m) => ({ id: m.id, slot: m.slot, side: m.side, x: r(m.pos.x), y: r(m.pos.y), engaged: m.engaged !== null }));
    this.frames.push({ t: r(this.t), players, ball: { x: r(this.ball.x), y: r(this.ball.y), z: r(this.ball.z) } });
  }

  /** Move toward a point, slowing down to stop on it when `stop` is set. */
  private go(m: Man, to: Vec, share = 1, stop = false) {
    if (this.t < m.stunnedUntil) share *= 0.15;
    const d = sub(to, m.pos);
    const far = len(d);
    let speed = topSpeed(m.s) * share;
    if (stop) speed = Math.min(speed, far * 4);
    const want = far > 0.05 ? scale(norm(d), speed) : vec(0, 0);
    m.vel = add(m.vel, clampLen(sub(want, m.vel), accel(m.s) * DT * (stop ? 2 : 1)));
    m.pos = add(m.pos, scale(m.vel, DT));
  }

  private flyBall() {
    const b = this.ball;
    const v = this.ballVel;
    v.z -= GRAVITY * DT;
    b.x += v.x * DT;
    b.y += v.y * DT;
    b.z += v.z * DT;
    if (b.z > BALL_R) return false;
    b.z = BALL_R;
    const bounced = Math.abs(v.z) > 1.5;
    v.z = bounced ? -v.z * 0.45 : 0;
    const keep = bounced ? 0.45 : Math.max(0, 1 - 2.5 * DT);
    v.x *= keep;
    v.y *= keep;
    if (bounced) v.y += this.rng.range(-1.2, 1.2);
    if (!bounced && Math.hypot(v.x, v.y) < 0.6) v.x = v.y = 0;
    return true;
  }

  private launch(from: Vec, to: Vec, hang: number, z: number) {
    this.carrier = null;
    this.ball = { x: from.x, y: from.y, z };
    this.ballVel = { x: (to.x - from.x) / hang, y: (to.y - from.y) / hang, z: (GRAVITY * hang) / 2 - (z - BALL_R) / hang };
  }

  private step() {
    this.t += DT;
    this.separate();
    this.record();
  }

  /** Keep standing bodies from overlapping. */
  private separate() {
    for (let i = 0; i < this.men.length; i++)
      for (let j = i + 1; j < this.men.length; j++) {
        const a = this.men[i];
        const b = this.men[j];
        const d = sub(a.pos, b.pos);
        const l = len(d);
        if (l >= 0.9) continue;
        const n = l > 1e-6 ? scale(d, 1 / l) : vec(0, 1);
        const push = (0.9 - l) / 2;
        const aFixed = a === this.holder || (a === this.kicker && this.type !== 'kickoff' && !this.kicked);
        const bFixed = b === this.holder || (b === this.kicker && this.type !== 'kickoff' && !this.kicked);
        if (!aFixed) a.pos = add(a.pos, scale(n, push));
        if (!bFixed) b.pos = add(b.pos, scale(n, -push));
      }
  }
  private kicked = false;

  private finish(outcome: KickOutcomeKind, r: Partial<KickResult> & { clock: number }): KickResult {
    return {
      kind: this.type,
      offensePlay: this.type,
      defensePlay: this.type === 'fieldgoal' ? 'field goal rush' : 'return',
      seed: this.opts.seed,
      outcome,
      los: this.los,
      distance: 0,
      returnYards: 0,
      endX: Math.round(this.ball.x * 10) / 10,
      touchdown: false,
      kickT: 0,
      duration: Math.round(this.t * 100) / 100,
      events: this.events,
      frames: this.opts.record ? this.frames : undefined,
      ...r,
      credits: { kicker: this.kicker.slot as AnyOffSlot, holder: this.holder?.slot as AnyOffSlot | undefined, ...r.credits },
      clock: Math.max(0, Math.round(r.clock)),
    };
  }

  /** Let a loose ball come to rest, for the replay. The play is already over. */
  private settle(maxTime: number) {
    const until = this.t + maxTime;
    while (this.t < until && (this.ballVel.x || this.ballVel.y || this.ballVel.z || this.ball.z > BALL_R)) {
      this.flyBall();
      for (const m of this.men) this.go(m, m.pos, 0, true);
      this.step();
    }
  }

  /** Linemen and rushers lock up until the ball is away. */
  private holdLine() {
    const line = this.off.filter((m) => m !== this.kicker && m !== this.holder && Math.abs(m.pos.y - this.field.center) < 8);
    for (const d of this.def) {
      if (Math.abs(d.pos.x - this.los) > 5) continue;
      const o = best(line, (m) => -dist(m.pos, d.pos));
      const reached = dist(o.pos, d.pos) < 1.3;
      if (reached) {
        d.engaged = o;
        o.engaged = d;
        d.vel = vec(0, 0);
        d.pos = add(d.pos, vec(-0.15 * DT, 0));
      } else this.go(d, o.pos, 0.7);
    }
  }

  // ---------------------------------------------------------------- the plays

  run(): KickResult {
    this.record();
    return this.type === 'fieldgoal' ? this.fieldGoal() : this.fieldKick();
  }

  /** Snap the ball back to a spot, waiting `flight` seconds. */
  private snapTo(to: Vec, z: number, flight: number) {
    this.log(`${this.snapper!.slot} snaps it back`);
    const from = { ...this.ball };
    const steps = Math.round(flight / DT);
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      this.ball = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z: BALL_R + (z - BALL_R) * k + Math.sin(Math.PI * k) * 0.8 };
      this.holdLine();
      this.step();
    }
  }

  private fieldGoal(): KickResult {
    const mid = this.field.center;
    const distance = Math.round(fieldGoalDistance(this.los, this.opts.mode));
    const exact = fieldGoalDistance(this.los, this.opts.mode);
    const spot = vec(this.los - HOLD_DEPTH, mid);
    this.log(`${this.kicker.slot} lines up a ${distance}-yard field goal`);
    this.snapTo(spot, BALL_R, 0.45);
    const plant = vec(spot.x - 0.45, mid - 0.35);
    const start = this.kicker.pos;
    for (let i = 1; i <= 15; i++) {
      this.holdLine();
      const k = Math.max(0, (i - 4) / 11);
      this.kicker.pos = add(start, scale(sub(plant, start), k * k));
      this.step();
    }
    const kickT = this.t;
    this.kicked = true;
    this.log(`${this.kicker.slot} kicks`);

    // Strength: how far it carries. Agility: how straight it goes.
    const carry = Math.min(kickRange('fieldgoal', this.kicker.s) + this.rng.normal(0, RANGE_SD), exact * 1.25 + 4) + OVER_BAR;
    const angle = this.rng.normal(0, kickSpread(this.kicker.s));
    const hang = 1.5 + carry * 0.024;
    this.launch(spot, vec(spot.x + Math.cos(angle) * carry, mid + Math.sin(angle) * carry), hang, BALL_R);

    // A strong rush against weak blocking gets a hand on it now and then.
    const front = this.def.filter((d) => d.engaged);
    const rush = front.length ? front.reduce((n, d) => n + d.s.strength, 0) / front.length : 50;
    const wall = this.off.filter((m) => m !== this.kicker && m !== this.holder);
    const hold = wall.reduce((n, m) => n + m.s.block, 0) / wall.length;
    const blocked = front.length > 0 && this.rng.chance(clamp(0.02 + (rush - hold) / 700, 0.005, 0.08));
    const plane = this.field.length + this.field.endZone;
    let blocker: Man | undefined;
    let outcome: KickOutcomeKind = 'missed';
    let decided = 0;
    while (!decided) {
      const before = { ...this.ball };
      const landed = this.flyBall();
      this.holdLine();
      for (const m of [this.kicker, this.returner]) if (!m.engaged) this.go(m, m.pos, 0, true);
      if (blocked && this.ball.x >= this.los) {
        blocker = best(front, (d) => d.s.strength - Math.abs(d.pos.y - this.ball.y) * 20);
        this.ballVel = { x: -4, y: this.rng.range(-4, 4), z: 2 };
        this.log(`${blocker.slot} BLOCKS the kick`);
        outcome = 'blocked';
        decided = this.t + DT;
      } else if (this.ball.x >= plane) {
        const k = (plane - before.x) / (this.ball.x - before.x);
        const y = before.y + (this.ball.y - before.y) * k - mid;
        const z = before.z + (this.ball.z - before.z) * k;
        const inside = Math.abs(y) < POST_HALF - BALL_R;
        outcome = inside && z > CROSSBAR + BALL_R ? 'good' : 'missed';
        this.log(outcome === 'good' ? "The kick is GOOD" : inside ? 'No good, it falls short' : `No good, wide ${y > 0 ? 'right' : 'left'}`);
        decided = this.t + DT;
      } else if (landed) {
        this.log('No good, it falls short');
        decided = this.t + DT;
      }
      this.step();
    }
    this.settle(1.6);
    return this.finish(outcome, { clock: decided, kickT, distance, endX: Math.round(spot.x * 10) / 10, credits: { kicker: this.kicker.slot as AnyOffSlot, blocker: blocker?.slot as AnyDefSlot | undefined } });
  }

  private fieldKick(): KickResult {
    const punt = this.type === 'punt';
    const { length, width, center } = this.field;
    let from: Vec;
    if (punt) {
      this.snapTo(vec(this.kicker.pos.x, this.kicker.pos.y), 1, 0.6);
      this.carrier = this.kicker;
      const start = this.kicker.pos;
      for (let i = 1; i <= 18; i++) {
        this.holdLine();
        this.kicker.pos = add(start, vec((i / 18) ** 2 * 2, 0));
        this.step();
      }
      from = add(this.kicker.pos, vec(0.6, 0));
    } else {
      from = vec(this.los, center);
      const start = this.kicker.pos;
      const plant = add(from, vec(-0.45, -0.35));
      for (let i = 1; i <= 24; i++) {
        const k = Math.max(0, (i - 6) / 18);
        this.kicker.pos = add(start, scale(sub(plant, start), k * k));
        this.step();
      }
    }
    const kickT = this.t;
    this.kicked = true;
    for (const m of this.men) m.engaged = null;
    // Up front, the rush peels off and the kicking team gets away from its blocks.
    for (const m of this.off) m.freeUntil = this.t + this.rng.range(0.6, 1.2);

    // Strength: how far. Agility: how close to the aimed spot, both long/short and left/right.
    const range = kickRange(this.type, this.kicker.s) + (punt ? this.los - from.x : 0);
    const wanted = punt ? Math.min(range, length - 10 - from.x) : range;
    const carry = Math.max(8, wanted + this.rng.normal(0, 7 - 5 * p01(this.kicker.s.agility)));
    const side = this.rng.chance(0.5) ? 1 : -1;
    const aim = Math.atan2(side * (width / 2) * 0.45, Math.max(20, wanted));
    const angle = aim + this.rng.normal(0, kickSpread(this.kicker.s));
    const landing = add(from, scale(vec(Math.cos(angle), Math.sin(angle)), carry));
    const hang = 2.6 + 0.9 * p01(this.kicker.s.strength) + this.rng.range(-0.15, 0.15);
    this.launch(from, landing, hang, punt ? 0.8 : BALL_R);
    this.log(`${this.kicker.slot} ${punt ? 'punts' : 'kicks off'}`);

    const deep = landing.x > (punt ? length - 5 : length + 4);
    const kicker = this.kicker.slot as AnyOffSlot;
    const base = () => ({ kickT, credits: { kicker } });
    let bounced = false;

    // ---- the ball in the air, then bouncing if nobody gets to it
    while (!this.carrier) {
      const wasDown = this.flyBall();
      bounced ||= wasDown;
      const ball = vec(this.ball.x, this.ball.y);
      const reacting = this.t - kickT > 0.3;
      // Leave a deep ball alone and hope for a touchback; a bouncing punt is too risky to touch.
      const leave = deep || (punt && bounced);
      if (reacting && !leave) this.go(this.returner, bounced ? ball : landing, 1, true);
      else this.go(this.returner, this.returner.pos, 0, true);
      this.cover(bounced ? ball : landing, true);
      this.block(landing);
      this.step();

      const outside = this.ball.y < 0 || this.ball.y > width;
      if (bounced && this.ball.x >= length && (punt || deep || outside)) {
        this.log('Into the end zone: touchback');
        const clock = punt ? this.t : 0;
        this.settle(1.4);
        return this.finish('touchback', { ...base(), clock, distance: Math.round(length - this.los), endX: length });
      }
      if (outside && (bounced || this.ball.z < 3)) {
        this.log('Kick goes out of bounds');
        const x = clamp(this.ball.x, 1, length - 1);
        const clock = punt ? this.t : 0;
        this.settle(1.2);
        return this.finish('outOfBounds', { ...base(), clock, distance: Math.round(x - this.los), endX: Math.round(x * 10) / 10 });
      }
      if (!leave && this.ball.z < 1.7 && this.ballVel.z <= 0.5 && dist(this.returner.pos, ball) < 1.4) this.carrier = this.returner;
      else if (bounced && punt) {
        const downer = this.off.find((m) => dist(m.pos, ball) < 1.3 && this.ball.z < 1.6);
        if (downer || (!this.ballVel.x && !this.ballVel.y)) {
          this.log(downer ? `${downer.slot} downs the punt` : 'The punt rolls dead');
          const x = clamp(this.ball.x, 1, length - 1);
          const clock = this.t;
          this.ballVel = { x: 0, y: 0, z: Math.min(0, this.ballVel.z) };
          this.settle(0.6);
          return this.finish('downed', { ...base(), clock, distance: Math.round(x - this.los), endX: Math.round(x * 10) / 10 });
        }
      }
    }

    // ---- caught
    const ret = this.returner;
    const caughtAt = ret.pos.x;
    const caughtT = this.t;
    const distance = Math.round(Math.min(caughtAt, length) - this.los);
    const credits = { kicker, returner: ret.slot as AnyDefSlot };
    const clock = () => (punt ? this.t : this.t - caughtT);
    this.record0();
    if (punt && this.off.some((m) => dist(m.pos, ret.pos) < 4.5)) {
      this.log(`${ret.slot} calls for a fair catch`);
      return this.finish('fairCatch', { ...base(), credits, clock: clock(), distance, endX: Math.round(ret.pos.x * 10) / 10 });
    }
    this.log(`${ret.slot} fields the kick`);

    while (this.t - caughtT < 20) {
      this.carry();
      this.cover(ret.pos, false);
      this.block(ret.pos);
      this.unlock();
      this.step();
      const x = ret.pos.x;
      const done = (extra: Partial<KickResult> = {}) => {
        // Caught in his own end zone and never got out: a touchback.
        if (x >= length) return this.finish('touchback', { ...base(), credits, clock: clock(), distance, endX: length });
        return this.finish('returned', { ...base(), credits, clock: clock(), distance, returnYards: Math.round(Math.min(caughtAt, length) - Math.max(0, x)), endX: Math.round(clamp(x, 0, length - 0.5) * 10) / 10, ...extra });
      };
      if (x <= 0) {
        this.log('TOUCHDOWN on the return');
        return done({ touchdown: true, endX: 0 });
      }
      if (ret.pos.y < 0.3 || ret.pos.y > width - 0.3) {
        this.log(`${ret.slot} pushed out of bounds`);
        return done();
      }
      for (const m of this.off) {
        if (m.engaged || this.t < m.stunnedUntil || dist(m.pos, ret.pos) > 1.35) continue;
        const slip = ret.s.agility * 0.6 + ret.s.strength * 0.4;
        if (this.rng.chance(clamp(0.72 + (m.s.tackle - slip) / 180, 0.35, 0.93))) {
          this.log(`${ret.slot} tackled by ${m.slot}`);
          return done({ credits: { ...credits, tackler: m.slot as AnyOffSlot } });
        }
        this.log(`${ret.slot} jukes ${m.slot}`);
        m.stunnedUntil = this.t + 1;
        ret.vel = scale(ret.vel, 0.75);
      }
    }
    this.log('Whistle (play ran too long)');
    return this.finish('returned', { ...base(), credits, clock: clock(), distance, returnYards: Math.round(caughtAt - ret.pos.x), endX: Math.round(clamp(ret.pos.x, 1, length - 1) * 10) / 10 });
  }

  /** Redraw the current tick with the ball in the returner's hands. */
  private record0() {
    this.frames.pop();
    this.record();
  }

  // ---------------------------------------------------------------- players without the ball

  /** Coverage: stay in lanes on the way down, then close on the ball. */
  private cover(to: Vec, inAir: boolean) {
    this.off.forEach((m) => {
      if (m.engaged) return;
      if (m === this.kicker) {
        // The kicker hangs back as the last man.
        if (!inAir && dist(m.pos, to) < 14) return this.go(m, to);
        return this.go(m, vec(Math.min(to.x - 18, this.los + 12), this.field.center + (to.y - this.field.center) * 0.5), 0.8, true);
      }
      const far = Math.abs(to.x - m.pos.x);
      // Aim ahead of a moving returner so he can't just outrun the angle.
      const lead = inAir ? vec(0, 0) : scale(this.returner.vel, Math.min(0.9, dist(m.pos, to) / 18));
      const lane = far > 18 ? 0.75 : far > 9 ? 0.35 : 0;
      const target = add(to, lead);
      this.go(m, vec(target.x, target.y + (m.pos.y - target.y) * lane), 1);
    });
  }

  /** Return team: each blocker takes the nearest free coverage man between him and the returner. */
  private block(protect: Vec) {
    const taken = new Set<Man>();
    for (const b of this.def) {
      if (b === this.returner || b.engaged) continue;
      const free = this.off.filter((m) => !m.engaged && !taken.has(m) && m !== this.kicker && m.pos.x < protect.x + 1);
      if (!free.length) {
        this.go(b, vec(protect.x - 8, protect.y), 0.8, true);
        continue;
      }
      const target = best(free, (m) => -dist(m.pos, b.pos) - dist(m.pos, protect) * 0.3);
      taken.add(target);
      // Get between him and the returner rather than chasing him.
      const between = add(target.pos, scale(norm(sub(protect, target.pos)), Math.min(4, dist(target.pos, b.pos) * 0.5)));
      this.go(b, between);
      if (dist(b.pos, target.pos) < 1.3 && this.t > target.freeUntil) {
        const edge = (b.s.block - (target.s.strength * 0.5 + target.s.agility * 0.5)) / 100;
        b.engaged = target;
        target.engaged = b;
        target.engagedUntil = b.engagedUntil = this.t + clamp(this.rng.range(0.5, 2) + edge * 1.2, 0.3, 3);
        b.vel = target.vel = vec(0, 0);
      }
    }
  }

  private unlock() {
    for (const m of this.off) {
      const b = m.engaged;
      if (!b) continue;
      const push = vec((b.s.block - m.s.strength) / 100 < 0 ? 0.6 : -0.6, 0);
      m.pos = add(m.pos, scale(push, DT));
      b.pos = add(b.pos, scale(push, DT));
      if (this.t < m.engagedUntil) continue;
      m.engaged = b.engaged = null;
      m.freeUntil = this.t + 1.5;
      b.stunnedUntil = this.t + 0.5;
    }
  }

  /** The returner picks the heading with the most room, then sticks with it briefly. */
  private carry() {
    const r = this.returner;
    if (this.t >= this.runUntil) {
      let top = -Infinity;
      for (let k = -4; k <= 4; k++) {
        const a = Math.PI + (k * Math.PI) / 10;
        const dir = vec(Math.cos(a), Math.sin(a));
        let score = -dir.x * 4 + (dir.x * this.runDir.x + dir.y * this.runDir.y) * 0.8;
        for (const ahead of [2.5, 5, 8]) {
          const p = add(r.pos, scale(dir, ahead));
          if (p.y < 1.5 || p.y > this.field.width - 1.5) score -= 3;
          for (const m of this.off) {
            const d = dist(p, m.pos);
            const reach = m.engaged ? 1.8 : 4.5;
            if (d < reach) score -= (1 - d / reach) * (m.engaged ? 1.5 : 3.5);
          }
        }
        score += this.rng.range(0, 0.6);
        if (score > top) {
          top = score;
          this.runDir = dir;
        }
      }
      this.runUntil = this.t + 0.4 - 0.2 * p01(r.s.agility);
    }
    this.go(r, add(r.pos, scale(this.runDir, 5)), 0.95);
  }
}

/** Simulate one kick. `offense` is the kicking team's offensive lineup, `defense` the other team's defensive one. */
export function simulateKick(type: KickType, offense: OffenseLineup, defense: DefenseLineup, opts: KickOptions): KickResult {
  return new KickSim(type, offense, defense, opts).run();
}
