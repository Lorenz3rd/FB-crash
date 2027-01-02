import { DefAssignment, DefensivePlay, OffensivePlay, readOrder } from './plays';
import { Rng } from './rng';
import { ALL_DEF_SLOTS, ALL_OFF_SLOTS, AnyDefSlot, AnyOffSlot, BODY, DEF_MIN_DX, OFF_MAX_DX, offMaxDx, DefenseLineup, GameMode, fieldFor, FieldSpec, isOffensiveLine, OffenseLineup, PlayerDef, Attributes } from './types';

type OffSlot = AnyOffSlot;
type DefSlot = AnyDefSlot;
import { ActiveMove, BallPlay, idleInput, LiveCommand, LiveContext, LiveCue, LiveInfo, LiveInput, LivePlay, LiveSide, RunMove, TackleMove } from './live';
import { deriveAttributes } from './attributes';
import { DEF_POSITIONS } from './roster';
import { add, clamp, clampLen, dist, dot, distToSegment, fromAngle, len, lerp, norm, scale, sub, Vec, vec } from './vec';

/*
 * Tick-based simulation of a single snap.
 *
 * Every tick (default 1/20 s) each player picks where they want to go based on
 * their role, then moves with limits set by their stats. Blocks, throws,
 * catches and tackles are resolved with dice rolls whose odds come from the
 * players involved. Nothing is scripted: the result falls out of the stats.
 */

export interface SimOptions {
  seed: number;
  /** Yard line the ball is snapped from (offense moves toward the far goal line). */
  lineOfScrimmage?: number;
  /** Field size: 7v7 (default) or 11v11. */
  mode?: GameMode;
  /** Store every tick's positions so the play can be replayed. */
  record?: boolean;
  dt?: number;
  maxTime?: number;
  /** Sides with a player steered by a person (see live.ts). Drive the play with startLivePlay(). */
  live?: Partial<Record<LiveSide, boolean>>;
}

export type ResultKind = 'run' | 'complete' | 'incomplete' | 'interception' | 'sack' | 'fumble';

export interface PlayEvent {
  t: number;
  text: string;
}

export interface FramePlayer {
  id: string;
  slot: string;
  side: 'off' | 'def';
  x: number;
  y: number;
  engaged: boolean;
  /** Set on the tick a blocked defender tries to shed: which move, and whether it worked. For replays only. */
  shed?: { move: 'left' | 'right' | 'bull'; won: boolean };
  /** Knocked flat for the rest of the play (trucked). For replays. */
  down?: boolean;
}

export interface Frame {
  t: number;
  players: FramePlayer[];
  ball: { x: number; y: number; z: number };
}

/** Who did what on a play, by slot, for the box score. Slots are the offense's or defense's own. */
export interface PlayCredits {
  /** The QB, when a pass was thrown. */
  passer?: OffSlot;
  /** Who caught a completed pass. */
  receiver?: OffSlot;
  /** Who had the ball when the play ended (null if it was never held, e.g. an incompletion). */
  carrier?: OffSlot;
  /** Defender who made the tackle or sack. */
  tackler?: DefSlot;
  sacker?: DefSlot;
  interceptor?: DefSlot;
  /** Defender who broke up or batted down a pass. */
  passDefended?: DefSlot;
  /** Offensive player who fumbled, and the defender who forced it (when there is one). */
  fumbler?: OffSlot;
  forcedBy?: DefSlot;
}

export interface PlayResult {
  offensePlay: string;
  defensePlay: string;
  seed: number;
  kind: ResultKind;
  yards: number;
  touchdown: boolean;
  turnover: boolean;
  /** Where the ball was when the play ended (yards from the offense's goal line). Used to spot turnovers. */
  endX: number;
  passAttempted: boolean;
  target?: OffSlot;
  airYards?: number;
  brokenTackles: number;
  duration: number;
  /** Seconds of pre-snap motion before the snap (event and frame times include it). */
  snapT: number;
  events: PlayEvent[];
  credits: PlayCredits;
  frames?: Frame[];
  /** Live plays only: moves made by the controlled players, for the 3D view. */
  cues?: LiveCue[];
}

type Side = 'off' | 'def';

/**
 * A defender who won his shed works his way past the blocker instead of appearing behind him.
 * `side` is the lateral direction he goes around on; `past` is the way he is trying to get
 * (toward the ball at the moment he won). A bull rush first drives the blocker back
 * (`driveUntil`), then tosses him aside and comes off the other way.
 */
interface ShedMove {
  blocker: SimPlayer;
  kind: 'left' | 'right' | 'bull';
  side: Vec;
  past: Vec;
  /** Seconds the beaten blocker stumbles off when he is thrown aside. */
  stagger: number;
  driveUntil: number;
  until: number;
}

interface SimPlayer {
  id: string;
  slot: OffSlot | DefSlot;
  side: Side;
  def: PlayerDef;
  s: Attributes;
  pos: Vec;
  vel: Vec;
  maxSpeed: number;
  accel: number;
  /** Absolute route waypoints for route runners. */
  route: Vec[];
  routeIdx: number;
  routeDir: Vec;
  assignment?: DefAssignment;
  engagedWith: SimPlayer | null;
  engagedAt: number;
  /** When an engaged defender makes his next move to get off the block. */
  nextShedAt: number;
  /** Shed moves tried in this block so far (each one is likelier to work than the last). */
  shedTries: number;
  /** The current surge in his block: which way the pair is being moved, how hard, and until when. */
  push: { dir: Vec; speed: number; until: number; blockerWon: boolean } | null;
  /** Run plays: the defender this blocker is assigned at the snap. */
  blockTarget: SimPlayer | null;
  /** A blocker with nobody to block: the defender he's gone looking for (so teammates pick someone else). */
  seekTarget: SimPlayer | null;
  /** Pulling lineman has reached the hole. */
  pullArrived: boolean;
  stunnedUntil: number;
  shedImmuneUntil: number;
  /** The defender who just beat this blocker: he can't get back on him until beatenUntil. */
  beatenBy: SimPlayer | null;
  beatenUntil: number;
  /** Thrown off balance by a won shed: he stumbles the way he was thrown until then. */
  staggerUntil: number;
  /** A won block shed in progress: the defender is physically working around (or driving through) his blocker. */
  shedMove: ShedMove | null;
  /** Shed attempt made since the last recorded frame (replay data only, never read by the sim). */
  shedTry: { move: 'left' | 'right' | 'bull'; won: boolean } | null;
  /** Knocked flat (trucked): out of the play, lying on the turf where he fell. */
  down: boolean;
  slowUntil: number;
  /** When a defender notices a throw / catch and reacts to it. */
  reactAt: number;
  /** When a defender has diagnosed run vs pass (aware players read it sooner). */
  readAt: number;
  start: Vec;
  tipChecked: boolean;
  armTackleTried: boolean;
  /** Committed running direction and when the runner decides again. */
  pathDir: Vec;
  pathUntil: number;
  /** Committed chase-angle error (1 = perfect angle) and when it's re-chosen. */
  chaseLead: number;
  chaseUntil: number;
  /** Zone defenders: the receiver they've chosen to cover, and when they re-decide. */
  zoneThreat: SimPlayer | null;
  zoneUntil: number;
  /** Receivers: when they last made a route break. */
  cutAt: number;
  /** Coverage defenders: last route break they reacted to, and how long they're fooled by it. */
  cutHandled: number;
  fooledUntil: number;
  /** Run plays: how long a defender flows the wrong way after reading run (0 = he doesn't). */
  runWrongFor: number;
  /** Man coverage: when the defender finished turning his hips to run with the receiver (Infinity = still backpedalling). */
  hipsTurnedAt: number;
  fooledVel: Vec;
  /** Seconds after the snap before this player moves (aware players get off faster). */
  getOff: number;
  history: Vec[];
}

interface Ball {
  state: 'held' | 'air' | 'dead';
  carrier: SimPlayer | null;
  from: Vec;
  to: Vec;
  launchT: number;
  arriveT: number;
  peak: number;
  /** How far the throw missed the spot the QB aimed for. */
  miss?: number;
  target: SimPlayer | null;
  /** A toss: a short, low pitch to the ball carrier on a run play (not a pass). */
  pitch?: boolean;
}

interface ThrowOption {
  receiver: SimPlayer;
  aim: Vec;
  flightTime: number;
  airDist: number;
  separation: number;
}

// ---- Stat → physical value conversions (all in yards and seconds) ----
/** Run-read timing in seconds (see runReadTime). */
const RUN_READ = {
  /** Chance of jumping the run right away: at 15 Insight and at 95 Insight (straight line between). */
  jumpLow: 0.1,
  jumpHigh: 0.95,
  /** Read time when he jumps it. */
  jump: 0.2,
  /**
   * Linebackers, corners and the safety are slower to see it than the line. A jump comes anywhere
   * from `backJump` (right away) to `backJumpBy` after the snap (95 Insight) or `backJumpByLow`
   * (15 Insight), and a late read takes `backLate` to `backLatest`.
   */
  backJump: 0.15,
  backJumpBy: 0.95,
  backJumpByLow: 1.4,
  backLate: 1,
  backLatest: 2.5,
  backSpread: 0.15,
  /** Read time when he doesn't: from `late` (95 Insight) up to `latest` (15 Insight), with spread. */
  late: 0.6,
  latest: 2.0,
  spread: 0.35,
  /** Chance, at 15 Insight, of flowing the wrong way first when he reads it late. */
  wrongWay: 0.5,
  secondary: 0.25,
  deep: 0.5,
  motion: 0.3,
  boxDepth: 6,
};
const topSpeed = (s: Attributes) => 7 + ((clamp(s.speed, 1, 99) - 1) / 98) * 5; // 1 speed = 7 yd/s, 99 speed = 12 yd/s
// Faster players also get going and change direction harder, so speed doesn't make them clumsy.
/** Snappier than real life on purpose: players hit top speed in well under a second. */
const ACCEL_SCALE = 1.5;
/** Planting and stopping is quicker than speeding up. */
/** Separation (yards) at which a later read is open enough to take right away. */
const WIDE_OPEN = 3.5;
/** Seconds for an average defender to flip his hips and run (agile ones are quicker). */
const HIP_TURN = 0.7;
/** Backpedal speed as a share of top speed. */
const BACKPEDAL = 0.5;
/** Extra time (s) a trailing defender needs to get around the receiver to a ball thrown in front of him. */
const TRAIL = 0.3;
const BRAKE = 1.5;
/** Fastest a blocked pair moves when one man wins a surge (yards/s). */
const PUSH_MAX = 1.8;
/** Head start in the strength contest for run blockers, who are the ones firing off the ball. */
const RUN_FIREOFF = 1.5;
/**
 * Run blocking: Strength decides who moves whom. Each RUN_PUSH_SCALE points of advantage is one
 * more step of leverage, so evenly matched men creep and a big mismatch gets driven off the ball,
 * up to RUN_PUSH_MAX (yards/s).
 */
const RUN_PUSH_SCALE = 14;
const RUN_PUSH_MAX = 4.5;
const RUN_PUSH_STRENGTH = 0.85; // the rest is Block (or shedding, for the defender)
/** Run blocking: how much of holding a block is the Block rating (the rest is Strength), against a side move and a bull rush. */
const RUN_HOLD_SIDE = 0.9;
const RUN_HOLD_BULL = 0.75;
/** Run plays: blockers fire off the ball at least as hard as the back for this long after the snap (seconds). */
const FIREOFF_TIME = 0.6;
/** Throwaways are switched off for now: a QB who would throw it away scrambles instead. */
const THROW_AWAYS = false;
/** A turn sharper than this (about 35 degrees) is a planted cut rather than a curve. */
const CUT_COS = 0.82;
/**
 * The fastest a player can be going and still plant and cut at this angle (cos of the turn):
 * a 45-degree cut keeps a lot of speed, a 90-degree cut much less, a reversal very little.
 * Agile players can cut at higher speed.
 */
const plantSpeed = (p: { maxSpeed: number; s: Attributes }, cos: number) =>
  p.maxSpeed * clamp(0.3 + 0.7 * cos, 0.15, 1) * (0.6 + 0.4 * p01(p.s.agility));
/** How mobile a QB is (0..1): speed and agility. */
const qbMobility = (s: Attributes) => p01(s.speed) * 0.6 + p01(s.agility) * 0.4;
/** Chance a QB who feels the rush breaks the pocket (checked every 0.4 s under pressure). */
const scrambleChance = (s: Attributes) => 0.04 + 0.8 * qbMobility(s) ** 3;
const accelRate = (s: Attributes) => ACCEL_SCALE * (5 + (s.acceleration / 100) * 7) * (topSpeed(s) / 9.5);
/** Ball speed (yd/s) comes from the QB's Strength: a strong arm gets it there sooner. */
const ballSpeed = (s: Attributes) => 15 + (s.strength / 100) * 11;
/** Max range is half Throw, half Strength. */
const maxThrow = (s: Attributes) => 35 + ((s.throwPower + s.strength) / 200) * 30;
const p01 = (n: number) => n / 100;

/**
 * Chance a player makes the best available decision, from their Offensive or Defensive Insight.
 * Insight 95 ≈ 93%, 65 ≈ 66%, 20 ≈ 34%.
 */
export const optimalChance = (insight: number) => 0.25 + 0.73 * Math.pow(p01(insight), 1.3);
const TACKLE_RANGE = 1.7;

/**
 * Trucking: how badly a runner overpowers a tackler, 0 to 1. Nothing until his Strength is
 * TRUCK_FROM points over the defender's tackling power (60% Tackle, 40% Strength), full
 * TRUCK_RANGE points after that.
 */
const TRUCK_FROM = 10;
const TRUCK_RANGE = 30;
/** What a full mismatch adds to the chance of running through him, and to the most that chance can be. */
const TRUCK_BONUS = 0.2;
const TRUCK_MAX = 0.03;
const truckPower = (c: Attributes, d: Attributes) =>
  clamp((c.strength - (d.tackling * 0.6 + d.strength * 0.4) - TRUCK_FROM) / TRUCK_RANGE, 0, 1);

/**
 * Chance a blocked defender brings the runner down with one arm. It takes both Tackle over 70 and
 * Strength over 60 to have any chance, and even a 100/100 defender only gets a weak runner about 1
 * time in 8. Strong, agile, sure-handed runners cut it further.
 */
export const armTackleChance = (d: Attributes, c: Attributes) => {
  const grip = clamp((d.tackling - 70) / 30, 0, 1) * clamp((d.strength - 60) / 40, 0, 1);
  const slip = c.strength * 0.5 + c.agility * 0.3 + c.carrying * 0.2;
  return 0.12 * grip * clamp(1.4 - slip / 100, 0.4, 1.1);
};

/**
 * Body widths: every contact distance (bodies touching, blocks, tackles, catches) is tuned for
 * two standard 1-yard bodies and grows or shrinks with the players' actual widths.
 */
const widthOf = (p: SimPlayer) => p.def.width ?? BODY.width;
/** Center-to-center distance at which two bodies touch. */
const touch = (a: SimPlayer, b: SimPlayer) => (widthOf(a) + widthOf(b)) / 2;
/** How much further apart two bodies touch than two standard ones (negative for small players). */
const wider = (a: SimPlayer, b: SimPlayer) => touch(a, b) - BODY.width;
/** How much further one player reaches than a standard one (half his extra width). */
const reachOfDef = (d: PlayerDef) => ((d.width ?? BODY.width) - BODY.width) / 2;
const reachOf = (p: SimPlayer) => reachOfDef(p.def);

/** Reading a blitz is a harder read than most: great QBs almost always see it, poor ones rarely do. */
const HOT_ETA = 1.0;
const PITCH_AT = 0.2; // seconds after the QB gets the snap that he pitches on a toss
const PITCH_SPEED = 12; // yards per second
const ROUTE_READ = 0.5; // how much a 100 Defensive Insight defender plays the route instead of the receiver
const CONTEST = 1.8; // yards: a defender this close to the catch point contests it
const PLACEMENT = 0.8; // yards an accurate QB leads the receiver away from his defender
const FORCED_PULL = 0.85; // how far a forced throw drifts toward the covering defender
const SHED_PASS = 0.04; // base chance per move for a rusher vs a lineman in pass pro
const SHED_RUN = 0.35; // ... vs a run blocker
const SHED_SPACE = 0.25; // ... vs a receiver blocking in space
/** How much of the way from his first-try chance to SHED_SURE each later try gets (try 1, 2, 3, 4+). */
const SHED_RAMP = [0, 0.25, 0.6, 1];
const SHED_SURE = 0.97; // chance on the fourth (and any later) try in the same block
/** Rating gap (shedding vs holding) that multiplies a move's first-try chance by e: a big mismatch sheds early. */
const SHED_EDGE = 11;
/** Quickest gap between shed moves (s), reached only by a big mismatch: an average one is about 1.25 s. */
const SHED_FASTEST = 0.5;
/** Best first-try chance of a shed move (a huge mismatch). */
const SHED_FIRST_MAX = 0.95;
/** Seconds a badly outclassed blocker (25+ points) can't re-engage the man who beat him; less for a closer matchup. */
const BEATEN_FOR = 1.5;
/** How far a blocker with nobody to block will go looking for someone (yards). */
const SEEK_RANGE = 25;
/** Extra distance a defender counts for when a teammate is already on his way to block him. */
const SEEK_TAKEN = 8;
/**
 * Seconds between shed moves, 1 to 2: about 1.25 s for an average lineman on an average D-lineman,
 * quicker when the defender's shedding and agility gain on the blocker's Block and Strength,
 * slower (up to 2 s) when the blocker is much better. On runs it's nearly all Block.
 */
const shedInterval = (d: Attributes, b: Attributes, run: boolean) =>
  clamp(1.25 + ((run ? b.blocking * RUN_HOLD_SIDE + b.strength * (1 - RUN_HOLD_SIDE) : b.blocking * 0.6 + b.strength * 0.4) - (d.blockShedding * 0.6 + d.agility * 0.4) - 10) / 40, SHED_FASTEST, 2);

// ---- Live control (a person steering a player) ----
/** Share of top speed without the sprint button, and squared up. */
const JOG = 0.82;
const STRAFE = 0.55;
/** Seconds of holding a receiver button that make a touch pass and a bullet. Quicker is a lob. */
const TOUCH_HOLD = 0.12;
const BULLET_HOLD = 0.3;
/** Shortest wind-up before the ball leaves his hand. */
const WINDUP = 0.2;
/** Ball speed and height of the arc for each kind of pass. */
const PASS_KIND = { lob: { pace: 0.74, arc: 1.9 }, touch: { pace: 0.9, arc: 1.2 }, bullet: { pace: 1.15, arc: 0.45 } } as const;
/** Seconds each ball carrier move stays "on" (contact in that window uses it), and the wait before the next. */
const MOVE_TIME: Record<RunMove, number> = { juke: 0.45, spin: 0.5, deadLeg: 0.4, truck: 0.55, stiffArm: 0.7, hurdle: 0.55 };
const MOVE_GAP = 0.45;
/** Seconds each tackle move lasts, how much faster he lunges, extra reach (yards), and how long he's out of it if he misses. */
const TACKLE_TIME: Record<TackleMove, { time: number; boost: number; reach: number; miss: number }> = {
  wrap: { time: 0.5, boost: 0.85, reach: 0.1, miss: 0 },
  strip: { time: 0.4, boost: 1, reach: 0, miss: 0.2 },
  hit: { time: 0.3, boost: 1.2, reach: 0.3, miss: 0.55 },
  cut: { time: 0.3, boost: 1.15, reach: 0.7, miss: 0.75 },
  dive: { time: 0.35, boost: 1.3, reach: 1, miss: 0.9 },
};
/** How close a defender has to get to a runner steered by a person (a bit tighter, so a well-timed move can beat him). */
const LIVE_TACKLE_RANGE = 1.45;
/** Seconds to get the ball snapped before it goes on its own. */
export const PLAY_CLOCK = 25;

/** One side's controlled player and what he's in the middle of. */
interface Controlled {
  side: LiveSide;
  player: SimPlayer;
  /** When he got control of this player. */
  since: number;
  /** The stick has been used since then (until it is, the player does his normal job). */
  touched: boolean;
  input: LiveInput;
  run: ActiveMove<RunMove> | null;
  tackle: (ActiveMove<TackleMove> & { aim: Vec }) | null;
  readyAt: number;
  ballPlay: BallPlay | null;
  pass: { slot: OffSlot; from: number; released: number | null } | null;
  dive: { dir: Vec; until: number } | null;
}

const blitzRecognition = (insight: number) => 0.03 + 0.95 * Math.pow(insight / 100, 1.8);

export class PlaySim implements LivePlay<PlayResult> {
  readonly dt: number;
  readonly maxTime: number;
  readonly los: number;
  readonly field: FieldSpec;
  t = 0;
  private rng: Rng;
  private players: SimPlayer[] = [];
  private bySlot = new Map<string, SimPlayer>();
  private ball: Ball;
  private events: PlayEvent[] = [];
  private frames: Frame[] = [];
  result: PlayResult | null = null;
  private cues: LiveCue[] = [];
  /** Players steered by a person. Empty for normal plays, which never look at any of this. */
  private live: Partial<Record<LiveSide, Controlled>> = {};
  private livePhase: 'set' | 'motion' | 'play' = 'set';
  private motionRun: Generator<void> | null = null;
  /** When an offense nobody controls snaps it. */
  private autoSnapAt = PLAY_CLOCK;
  private passAttempted = false;
  private passCompleted = false;
  private brokenTackles = 0;
  private credits: PlayCredits = {};
  private handoffT = -1;
  /** Toss plays: the QB has pitched the ball (it may still be in the air). */
  private pitched = false;
  /** Seconds of pre-snap motion (play clock starts at the snap). */
  private snapT = 0;
  /** Next time the QB looks the field over and decides whether to throw. */
  private nextDecisionAt = 0;
  /** Whether the QB is reading the defense properly this play (decided once, from Offensive Insight). */
  private qbSmart: boolean | undefined = undefined;
  private throwTarget?: OffSlot;
  private airYards?: number;
  private historyTicks = 0;
  private pressureSince = -1;
  /** undefined = no blitz recognized yet; true/false = whether the QB read it correctly. */
  private hotRead: boolean | undefined = undefined;
  private holeY: number | null = null;
  /** Run plays: when the ball carrier finished his drawn backfield path. */
  private pathDoneT = -1;
  private pressureNoticed = false;
  /** QB scramble: where he's escaping to once he breaks the pocket. */
  private scramble: { dir: -1 | 1; spot: Vec; since: number } | null = null;
  /** Next time the QB weighs breaking the pocket / tucking it and running. */
  private scrambleLookAt = 0;
  /** The QB has tucked the ball and is running with it: everyone else blocks for him. */
  private qbRun = false;

  constructor(
    readonly offense: OffenseLineup,
    readonly defense: DefenseLineup,
    readonly offPlay: OffensivePlay,
    readonly defPlay: DefensivePlay,
    readonly opts: SimOptions,
  ) {
    this.dt = opts.dt ?? 0.05;
    this.maxTime = opts.maxTime ?? (opts.live ? 40 : 12);
    this.los = opts.lineOfScrimmage ?? 25;
    this.field = fieldFor(opts.mode);
    this.rng = new Rng(opts.seed);
    this.setup();
    const qb = this.p('QB');
    this.ball = { state: 'held', carrier: qb, from: qb.pos, to: qb.pos, launchT: 0, arriveT: 0, peak: 0, target: null };
    if (opts.live) this.setupLive(opts.live);
  }

  // ------------------------------------------------------------------ setup

  private p(slot: OffSlot | DefSlot): SimPlayer {
    return this.bySlot.get(slot)!;
  }

  private makePlayer(slot: OffSlot | DefSlot, side: Side, def: PlayerDef, pos: Vec): SimPlayer {
    const attrs = deriveAttributes(def.stats, side);
    const sp: SimPlayer = {
      id: def.id,
      slot,
      side,
      def,
      s: attrs,
      pos,
      vel: vec(0, 0),
      maxSpeed: topSpeed(attrs),
      accel: accelRate(attrs),
      route: [],
      routeIdx: 0,
      routeDir: vec(1, 0),
      engagedWith: null,
      engagedAt: 0,
      nextShedAt: 0,
      shedTries: 0,
      push: null,
      blockTarget: null,
      seekTarget: null,
      pullArrived: false,
      stunnedUntil: 0,
      shedImmuneUntil: 0,
      beatenBy: null,
      beatenUntil: 0,
      staggerUntil: 0,
      shedMove: null,
      shedTry: null,
      down: false,
      slowUntil: 0,
      reactAt: Infinity,
      readAt: 0,
      start: { ...pos },
      tipChecked: false,
      armTackleTried: false,
      pathDir: vec(1, 0),
      pathUntil: -1,
      chaseLead: 1,
      chaseUntil: -1,
      zoneThreat: null,
      zoneUntil: -1,
      cutAt: -1,
      cutHandled: -1,
      fooledUntil: -1,
      runWrongFor: 0,
      hipsTurnedAt: Infinity,
      fooledVel: vec(0, 0),
      getOff: clamp(this.rng.normal(0.2 - p01(attrs.awareness) * 0.15, 0.07), 0, 0.4),
      history: [],
    };
    this.players.push(sp);
    this.bySlot.set(slot, sp);
    return sp;
  }

  /**
   * Run plays: when a defender diagnoses run and attacks the ball. Defensive Insight decides the
   * chance he jumps it: almost every time at 95, about 1 in 10 at 15. Linemen who jump it go right
   * away (about 0.2 s); linebackers, corners and the safety go anywhere from right away to about a
   * second in. Otherwise he reads it late: around 0.6 s at high Insight and 2 s at 15 for linemen,
   * 1 s and 2.5 s for everyone behind them, with more spread the lower his Insight, and a low-Insight defender who reads it late may flow the
   * wrong way for a moment first. Defenders in the secondary have pass to respect, deep zone
   * players hold their zone longer, and motion slows everyone down.
   */
  private runReadTime(d: SimPlayer, deep: boolean, los: number): number {
    const x = clamp((95 - d.s.defensiveInsight) / 80, 0, 1); // 0 at 95 Insight, 1 at 15
    // 95% at 95 Insight, 10% at 15, curved so average (60s) defenders jump about 35-40% of the time.
    const jumpChance = RUN_READ.jumpLow + (RUN_READ.jumpHigh - RUN_READ.jumpLow) * (1 - x) ** 2;
    let t: number;
    // Linebackers and the secondary read it slower than the linemen in the middle of it.
    const line = DEF_POSITIONS[d.slot as DefSlot] === 'DL';
    const jumps = this.rng.chance(jumpChance);
    if (jumps) {
      t = line
        ? RUN_READ.jump + this.rng.normal(0, 0.04)
        : this.rng.range(RUN_READ.backJump, RUN_READ.backJumpBy + (RUN_READ.backJumpByLow - RUN_READ.backJumpBy) * x);
    } else {
      const [late, latest, spread] = line ? [RUN_READ.late, RUN_READ.latest, 0.05] : [RUN_READ.backLate, RUN_READ.backLatest, RUN_READ.backSpread];
      t = late + (latest - late) * x + this.rng.normal(0, spread + RUN_READ.spread * x);
      if (this.rng.chance(RUN_READ.wrongWay * x)) d.runWrongFor = this.rng.range(0.4, 0.9);
    }
    t = Math.max(0.1, t);
    const box = d.pos.x - los < RUN_READ.boxDepth;
    // (A man who jumps it doesn't always wait on the pass first, so even a deep safety can fly up.)
    const respect = jumps && !line ? this.rng.range(0, 1) : 1;
    if (!box) t += RUN_READ.secondary * respect;
    if (deep) t += RUN_READ.deep * respect;
    if (this.offPlay.motion) t += RUN_READ.motion * (0.3 + x);
    return t;
  }

  private setup() {
    const { los } = this;
    for (const slot of ALL_OFF_SLOTS) {
      const def = this.offense[slot];
      if (!def) continue;
      const spot = this.offPlay.formation[slot];
      if (!spot) throw new Error(`Play "${this.offPlay.id}" has no formation spot for ${slot}.`);
      const sp = this.makePlayer(slot, 'off', def, vec(los + Math.min(offMaxDx(slot) - reachOfDef(def), spot.dx), spot.y));
      // Run plays: receivers can run decoy routes; the back follows rbPath instead.
      const route = this.offPlay.type === 'pass' || slot !== (this.offPlay.carrier ?? 'RB') ? this.offPlay.routes?.[slot] : undefined;
      if (route) {
        const inward = sp.pos.y <= this.field.center ? 1 : -1;
        sp.route = route.map((r) => vec(los + r.dx, clamp(sp.pos.y + inward * r.in, 4, this.field.width - 4)));
      }
    }
    for (const slot of ALL_DEF_SLOTS) {
      const defender = this.defense[slot];
      if (!defender) continue;
      const a = this.defPlay.alignment[slot];
      if (!a) throw new Error(`Defense "${this.defPlay.id}" has no alignment for ${slot}.`);
      // Corners line up head-up on their receiver.
      const y = a.over ? this.p(a.over).pos.y : a.y ?? this.field.center;
      // Defenders never line up in exactly the same spot twice.
      const jitter = vec(this.rng.normal(0, 0.4), this.rng.normal(0, 0.4));
      const sp = this.makePlayer(slot, 'def', defender, vec(los + Math.max(DEF_MIN_DX + reachOfDef(defender), a.dx + jitter.x), y + jitter.y));
      sp.assignment = this.defPlay.assignments[slot]!;
      if (sp.assignment.kind === 'man' && !this.offense[sp.assignment.target as keyof OffenseLineup]) throw new Error(`${slot} covers ${sp.assignment.target}, who is not in this offense (wrong game mode?).`);
      const deep = sp.assignment.kind === 'zone' && sp.assignment.deep;
      sp.readAt = this.offPlay.type === 'run' ? this.runReadTime(sp, !!deep, los) : 0.2 + (1 - p01(sp.s.awareness)) * 0.6 + (deep ? 0.35 : 0);
    }
    if (this.offPlay.type === 'run') {
      this.assignRunBlocks();
      // Everyone blocking knows the snap count: nobody gets off the ball later than the back.
      const back = this.p('RB');
      for (const b of this.offense_()) if (this.isBlocker(b)) b.getOff = Math.min(b.getOff, back.getOff);
    }
    else {
      // A man defender whose man stays in to block has nobody to cover, so he helps in the
      // short middle instead (staying in to block costs the offense a receiver, not the defense a man).
      for (const d of this.defenders()) {
        const a = d.assignment;
        if (a?.kind === 'man' && this.isBlocker(this.p(a.target))) {
          d.assignment = { kind: 'zone', dx: Math.max(5, d.pos.x - this.los), y: clamp(d.pos.y, 12, this.field.width - 12), radius: 7 };
        }
      }
      this.assignPassPro();
      this.pressJams();
    }
  }

  /**
   * A corner in press man gets his hands on the receiver at the snap and slows his
   * release. Strength and coverage against strength and route running decide how long.
   */
  private pressJams() {
    for (const d of this.defenders()) {
      const a = d.assignment;
      if (a?.kind !== 'man') continue;
      const r = this.p(a.target);
      if (!this.isRouteRunner(r) || dist(d.pos, r.pos) > 1.8) continue;
      const edge = (d.s.strength * 0.4 + d.s.coverage * 0.6 - (r.s.strength * 0.4 + r.s.routeRunning * 0.6)) / 100;
      const jam = clamp(this.rng.normal(0.22 + edge * 0.6, 0.08), 0.05, 0.5);
      r.getOff = Math.max(r.getOff, jam);
      d.getOff = 0;
    }
  }

  /**
   * Pass protection: the line counts the rushers and each blocker takes one man,
   * sliding to the rushers with the shortest path to the QB. With more rushers than
   * blockers, the one coming from farthest away is left for the QB's hot read. With
   * fewer, the center doubles the rusher with the shortest path to the QB.
   */
  private assignPassPro() {
    const blockers = this.linemen();
    const qb = this.p('QB');
    const rushers = this.defenders().filter((d) => this.isRusher(d));
    if (!rushers.length) return;
    // The rushers with the shortest path to the QB get blocked first.
    const inside = [...rushers].sort((a, b) => dist(a.pos, qb.pos) - dist(b.pos, qb.pos));
    const picked = inside.slice(0, blockers.length).sort((a, b) => a.pos.y - b.pos.y);
    // Backs or receivers who stay in to block pick up the rushers the line leaves free, nearest first.
    const extras = this.offense_().filter((p) => this.isBlocker(p) && !blockers.includes(p) && !this.blockPath(p));
    const leftover = inside.slice(blockers.length);
    for (const d of leftover) {
      const free = extras.filter((e) => !e.blockTarget);
      if (!free.length) break;
      const e = free.reduce((a, b) => (dist(b.pos, d.pos) < dist(a.pos, d.pos) ? b : a));
      e.blockTarget = d;
    }
    if (picked.length === blockers.length) {
      blockers.forEach((b, i) => (b.blockTarget = picked[i]));
      return;
    }
    if (blockers.length !== 3) {
      // 5-man line: each rusher is taken by the nearest lineman still free, and any
      // lineman left over helps on the rusher with the shortest path to the QB.
      const threat = [...picked].sort((a, b) => dist(a.pos, qb.pos) - dist(b.pos, qb.pos))[0];
      const free = [...blockers];
      for (const d of picked) {
        const b = free.reduce((a, c) => (Math.abs(c.pos.y - d.pos.y) < Math.abs(a.pos.y - d.pos.y) ? c : a));
        b.blockTarget = d;
        free.splice(free.indexOf(b), 1);
      }
      for (const b of free) b.blockTarget = threat;
      return;
    }
    // Fewer rushers than blockers: each guard takes the man on his side, the center helps.
    const left = blockers[0];
    const right = blockers[2];
    const center = blockers[1];
    if (picked.length === 2) {
      left.blockTarget = picked[0];
      right.blockTarget = picked[1];
    } else {
      const solo = picked[0];
      (solo.pos.y < qb.pos.y ? left : right).blockTarget = solo;
    }
    const threat = [...picked].sort((a, b) => dist(a.pos, qb.pos) - dist(b.pos, qb.pos))[0];
    center.blockTarget = threat;
    for (const b of [left, right]) if (!b.blockTarget) b.blockTarget = threat;
  }

  /**
   * Run blocking scheme: guards take the defenders closest to them, the center
   * climbs to the box defender nearest the hole. A receiver has first claim on the
   * man lined up across from him (his corner), so a lineman can't be given that man.
   */
  private assignRunBlocks() {
    const lane = vec(this.los, this.offPlay.runLaneY ?? this.field.center);
    const taken = new Set<SimPlayer>();
    const pick = (b: SimPlayer, score: (d: SimPlayer) => number) => {
      let best: SimPlayer | null = null;
      let bs = Infinity;
      for (const d of this.defenders()) {
        if (taken.has(d)) continue;
        const v = score(d);
        if (v < bs) {
          bs = v;
          best = d;
        }
      }
      if (best) {
        taken.add(best);
        b.blockTarget = best;
      }
    };
    // Drawn block paths don't take a man at the snap: they run their line and block whoever is on it.
    const pathed = new Set<OffSlot>(ALL_OFF_SLOTS.filter((slot) => this.bySlot.has(slot)).filter((slot) => this.blockPath(this.p(slot)) && this.isBlocker(this.p(slot))));
    const pullers = [...(this.offPlay.pullers ?? []), ...pathed];
    const angles = this.offPlay.angleBlocks ?? {};
    const onSide = (b: SimPlayer, d: SimPlayer) => this.onBlockSide(b, d);
    const receivers = (['X', 'Z', 'Y', 'TE'] as const).filter((slot) => this.bySlot.has(slot) && this.isBlocker(this.p(slot)) && !pathed.has(slot));
    for (const slot of receivers) {
      const b = this.p(slot);
      const outside = (d: SimPlayer) => this.linemen().every((l) => dist(d.pos, l.pos) > dist(d.pos, b.pos));
      pick(b, (d) => (onSide(b, d) && outside(d) ? dist(d.pos, b.pos) : Infinity));
    }
    for (const slot of ['LG', 'RG', 'LT', 'RT'] as const) {
      if (!this.bySlot.has(slot) || pullers.includes(slot)) continue;
      const b = this.p(slot);
      pick(b, (d) => (onSide(b, d) ? dist(d.pos, b.pos) : Infinity));
    }
    if (!pullers.includes('C')) {
      const c = this.p('C');
      pick(c, (d) => (d.pos.x - this.los < 8 && onSide(c, d) ? dist(d.pos, angles.C ? c.pos : lane) : Infinity));
    }
    for (const slot of receivers) {
      const b = this.p(slot);
      if (!b.blockTarget) pick(b, (d) => (onSide(b, d) ? dist(d.pos, b.pos) : Infinity));
    }
  }

  // ------------------------------------------------------------- main loop

  /**
   * Pre-snap motion: the motion man jogs through his spots and the ball is snapped as he
   * nears the last one. A man defender on him follows him across; everyone else holds.
   */
  private *preSnapMotion(): Generator<void> {
    const m = this.offPlay.motion;
    if (!m?.path.length) return;
    const mover = this.p(m.slot);
    const path = m.path.map((p) => vec(this.los + Math.min(OFF_MAX_DX - reachOf(mover), p.dx), p.y));
    const shadow = this.defenders().find((d) => d.assignment?.kind === 'man' && d.assignment.target === m.slot);
    const offsetX = shadow ? shadow.pos.x - mover.pos.x : 0;
    let idx = 0;
    const step = (p: SimPlayer, desired: Vec, cap: number) => {
      p.vel = clampLen(this.accelerate(p, p.vel, desired), cap);
      p.pos = add(p.pos, scale(p.vel, this.dt));
    };
    if (!this.opts.live) this.record(); // (a live play has been recording since everyone lined up)
    for (let n = 0; n < 160; n++) {
      while (idx < path.length - 1 && dist(mover.pos, path[idx]) < 0.8) idx++;
      if (idx === path.length - 1 && dist(mover.pos, path[idx]) < 1.2) break;
      const jog = mover.maxSpeed * 0.65;
      const to = sub(path[idx], mover.pos);
      step(mover, scale(norm(to), jog), jog);
      if (shadow) {
        const spot = vec(this.los + Math.max(DEF_MIN_DX + reachOf(shadow), mover.pos.x - this.los + offsetX), mover.pos.y);
        step(shadow, this.steer(shadow, spot, 0.9), shadow.maxSpeed);
      }
      for (const p of this.players) if (p !== mover && p !== shadow) p.vel = vec(0, 0);
      this.snapT += this.dt;
      this.record();
      yield;
    }
    // Already moving at the snap: no get-off delay, and his route starts from where he is.
    mover.getOff = 0;
    mover.start = { ...mover.pos };
    if (shadow) shadow.start = { ...shadow.pos };
    const route = mover.route.length ? this.offPlay.routes?.[m.slot] : undefined;
    if (route) {
      const last = path[path.length - 1];
      const inward = last.y <= this.field.center ? 1 : -1;
      mover.route = route.map((r) => vec(this.los + r.dx, clamp(last.y + inward * r.in, 4, this.field.width - 4)));
      mover.routeIdx = 0;
    }
    this.frames.pop(); // the snap frame is recorded next
  }

  run(): PlayResult {
    for (const _ of this.preSnapMotion());
    this.log('Snap');
    this.record();
    while (!this.result) this.step();
    return this.result;
  }

  private step() {
    const { dt } = this;
    this.runCommands();
    if (this.result) return;
    this.think();
    if (this.result) return;

    const desired = new Map<SimPlayer, Vec>();
    for (const p of this.players) if (!p.engagedWith) desired.set(p, this.behavior(p));
    for (const [p, d] of desired) this.move(p, d);

    this.driveBlockers();
    this.resolveEngagements();
    this.separateBodies();
    this.startEngagements();
    this.updateBall();
    if (!this.result) this.checkTackles();
    if (!this.result) this.checkBoundaries();
    if (!this.result) this.updateControlled();

    for (const p of this.players) p.history.push({ ...p.pos });
    this.historyTicks++;
    this.t += dt;
    this.record();
    if (!this.result && this.t >= this.maxTime) this.endTimeout();
  }

  // ------------------------------------------------------------- helpers

  private log(text: string) {
    this.events.push({ t: Math.round((this.t + this.snapT) * 100) / 100, text });
  }

  private label(p: SimPlayer) {
    return p.slot;
  }

  private record() {
    if (!this.opts.record) return;
    const b = this.ballPos();
    this.frames.push({
      t: Math.round((this.t + this.snapT) * 1000) / 1000,
      players: this.players.map((p) => ({
        id: p.id,
        slot: p.slot,
        side: p.side,
        x: round2(p.pos.x),
        y: round2(p.pos.y),
        engaged: !!p.engagedWith,
        ...(p.shedTry ? { shed: p.shedTry } : {}),
        ...(p.down ? { down: true } : {}),
      })),
      ball: { x: round2(b.x), y: round2(b.y), z: round2(b.z) },
    });
    for (const p of this.players) p.shedTry = null;
  }

  private ballPos(): { x: number; y: number; z: number } {
    const b = this.ball;
    if (b.state === 'air') {
      const f = clamp((this.t - b.launchT) / (b.arriveT - b.launchT), 0, 1);
      const g = lerp(b.from, b.to, f);
      return { x: g.x, y: g.y, z: this.ballHeight(f) };
    }
    if (b.carrier) return { x: b.carrier.pos.x, y: b.carrier.pos.y, z: 1 };
    return { x: b.to.x, y: b.to.y, z: 0 };
  }

  private ballHeight(f: number) {
    return 2 * (1 - f) + 1.3 * f + 4 * this.ball.peak * f * (1 - f);
  }

  private offense_(): SimPlayer[] {
    return this.players.filter((p) => p.side === 'off');
  }

  private defenders(): SimPlayer[] {
    return this.players.filter((p) => p.side === 'def');
  }

  private carrier(): SimPlayer | null {
    return this.ball.state === 'held' ? this.ball.carrier : null;
  }

  /** Run plays: the slot that takes the handoff. */
  private get runSlot(): OffSlot {
    return this.offPlay.carrier ?? 'RB';
  }

  private isRouteRunner(p: SimPlayer) {
    return p.route.length > 0;
  }

  /** QB still holding the ball as a passer on a pass play (in the pocket or scrambling to throw). */
  private qbInPocket() {
    const c = this.carrier();
    return !!c && c.slot === 'QB' && this.offPlay.type === 'pass' && !this.qbRun;
  }

  /** The QB took off with the ball on a pass play. */
  private qbRunning() {
    const c = this.carrier();
    return this.qbRun && !!c && c.slot === 'QB';
  }

  /** Blocking for a runner: a run play, or a pass play the QB turned into a run. */
  private runMode() {
    return this.offPlay.type === 'run' || this.qbRunning();
  }

  /** A QB tackled (or forced out) as a passer is sacked; once he takes off it's a run. */
  private sackable(c: SimPlayer) {
    return c.slot === 'QB' && this.offPlay.type === 'pass' && !this.passAttempted && !this.qbRun;
  }

  /** A ball carrier the whole defense should chase. */
  private liveRunner(): SimPlayer | null {
    const c = this.carrier();
    if (!c) return null;
    if (c.slot === 'QB' && !this.qbRun && !this.qbKeeps()) return null;
    return c;
  }

  /** A designed QB run: the QB is the run play's ball carrier. */
  private qbKeeps() {
    return this.offPlay.type === 'run' && this.runSlot === 'QB';
  }

  private isBlocker(p: SimPlayer) {
    // (No ball yet while the play is being set up: nobody is carrying.)
    if (p.side !== 'off' || (this.ball && p === this.carrier())) return false;
    // The QB took off: every teammate turns and blocks for him.
    if (this.ball && this.qbRunning()) return true;
    if (isOffensiveLine(p.slot)) return true;
    // Everyone else without a route blocks: receivers on run plays, and on pass plays any
    // back or receiver who stays in to protect. The QB never blocks, nor the back on a run.
    if (p.slot === 'QB' || this.isRouteRunner(p)) return false;
    return this.offPlay.type === 'pass' || p.slot !== this.runSlot;
  }

  /** The offensive line in this lineup, left to right (LG, C, RG in 7v7). */
  private linemen(): SimPlayer[] {
    return (['LT', 'LG', 'C', 'RG', 'RT'] as const).filter((s) => this.bySlot.has(s)).map((s) => this.p(s));
  }

  private isRusher(p: SimPlayer) {
    if (p.side !== 'def') return false;
    if (p.assignment?.kind === 'rush') return true;
    // A defender a person is sending at the QB is a blitzer too, whatever his call was: the line can pick him up.
    return this.live.def?.player === p && this.t > 0 && this.qbInPocket() && p.pos.x < this.los + (p.vel.x < -2 ? 7 : 2.5);
  }

  private pastAt(p: SimPlayer, seconds: number): Vec {
    const ticks = Math.round(seconds / this.dt);
    const h = p.history;
    if (h.length === 0) return p.pos;
    return h[Math.max(0, h.length - 1 - ticks)];
  }

  private velAt(p: SimPlayer, seconds: number): Vec {
    const a = this.pastAt(p, seconds);
    const b = this.pastAt(p, seconds + 0.2);
    return scale(sub(a, b), 1 / 0.2);
  }

  /** Defender reaction delay: aware, cover-skilled players react faster. */
  private reaction(d: SimPlayer) {
    return 0.42 - (p01(d.s.awareness) * 0.15 + p01(d.s.coverage) * 0.17);
  }

  // ------------------------------------------------------------- movement

  /** Desired velocity toward a point. `arrive` slows down near the point (for settling into spots). */
  private steer(p: SimPlayer, target: Vec, speedFrac = 1, arrive = true): Vec {
    return this.steerFrom(p, p.pos, target, speedFrac, arrive);
  }

  private steerFrom(p: SimPlayer, from: Vec, target: Vec, speedFrac = 1, arrive = true): Vec {
    const d = sub(target, from);
    const dl = len(d);
    if (dl < 0.05) return vec(0, 0);
    const sp = arrive ? Math.min(p.maxSpeed * speedFrac, dl * 4) : p.maxSpeed * speedFrac;
    return scale(d, sp / dl);
  }

  /** Head for a spot so as to get there right as the ball does, instead of overrunning it. */
  private timedArrival(p: SimPlayer, spot: Vec, timeLeft: number, speedFrac = 1): Vec {
    const d = sub(spot, p.pos);
    const l = len(d);
    if (l < 0.05) return vec(0, 0);
    const speed = Math.min(p.maxSpeed * speedFrac, l / Math.max(timeLeft, 0.1) + 0.5 * Math.min(1, l));
    return scale(d, speed / l);
  }

  /** Desired velocity to shadow a moving spot: match its velocity and close the gap. */
  private track(p: SimPlayer, spot: Vec, spotVel: Vec): Vec {
    return clampLen(add(spotVel, scale(sub(spot, p.pos), 3)), p.maxSpeed);
  }

  /** One tick of acceleration from vel toward desired. */
  private accelerate(p: SimPlayer, vel: Vec, desired: Vec): Vec {
    const a = this.offPlay.type === 'run' && this.t < FIREOFF_TIME && this.isBlocker(p) ? Math.max(p.accel, this.p('RB').accel) : p.accel;
    const curSpeed = len(vel);
    // (A receiver adjusting to the ball in the air works to it on the run rather than planting.)
    const adjusting = this.ball?.state === 'air' && this.ball.target === p;
    if (curSpeed > 2 && len(desired) > 0.5 && !adjusting) {
      const cos = (vel.x * desired.x + vel.y * desired.y) / (curSpeed * len(desired));
      if (cos < CUT_COS) {
        // A real change of direction is a cut, not a curve: he brakes in a straight line to a
        // speed he can plant at (sharper cuts, and less agile players, need to be slower),
        // then plants and comes out on the new line, giving up a little more speed.
        const plant = plantSpeed(p, cos);
        if (curSpeed > plant + 0.3) desired = scale(vel, plant / curSpeed);
        else {
          const out = norm(desired);
          const keep = curSpeed * (0.8 + 0.15 * p01(p.s.agility));
          return add(scale(out, keep), clampLen(sub(desired, scale(out, keep)), a * this.dt));
        }
      }
    }
    let acc = a;
    const change = sub(desired, vel);
    // Slowing down (shedding speed along the current direction) is quicker than speeding up.
    if (curSpeed > 0.5 && change.x * vel.x + change.y * vel.y < 0) acc *= BRAKE;
    return add(vel, clampLen(change, acc * this.dt));
  }

  private move(p: SimPlayer, desired: Vec) {
    if (this.t < p.getOff) desired = vec(0, 0);
    if (this.t < p.stunnedUntil) desired = scale(desired, 0.15);
    // Thrown aside: he keeps stumbling that way (slowing) and can't fight it.
    if (this.t < p.staggerUntil) desired = scale(p.vel, 0.85);
    p.vel = this.accelerate(p, p.vel, desired);
    // Carrying the ball costs a little top speed, so pursuers can run runners down.
    const ballFactor = p === this.carrier() ? 0.93 : 1;
    const cap = (this.t < p.slowUntil ? p.maxSpeed * 0.55 : p.maxSpeed) * ballFactor * this.lungeBoost(p);
    p.vel = clampLen(p.vel, cap);
    p.pos = add(p.pos, scale(p.vel, this.dt));
  }

  // ------------------------------------------------------------- decisions

  private think() {
    if (this.offPlay.type === 'run') this.thinkRun();
    else this.thinkPass();
  }

  /** Run plays: this blocker's drawn block path as field spots, or null. */
  private blockPath(b: SimPlayer): Vec[] | null {
    const path = this.offPlay.blockPaths?.[b.slot as OffSlot];
    return path?.length ? path.map((p) => vec(this.los + p.dx, p.y)) : null;
  }

  /** A drawn block that ends past the line of scrimmage: he blocks anyone, not just rushers. */
  private downfieldBlock(b: SimPlayer): boolean {
    const path = this.blockPath(b);
    return !!path && path[path.length - 1].x > this.los + 0.5;
  }

  /** Angle blocks: whether defender d is on the side this lineman is told to block (or straight over him). */
  private onBlockSide(b: SimPlayer, d: SimPlayer): boolean {
    if (this.offPlay.type !== 'run' || this.blockPath(b)) return true;
    const side = this.offPlay.angleBlocks?.[b.slot as OffSlot];
    if (!side) return true;
    return side === 'left' ? d.pos.y <= b.pos.y + 0.5 : d.pos.y >= b.pos.y - 0.5;
  }

  /**
   * Run blocking: the direction a blocker drives his man. Straight downfield by default,
   * or angled toward the side named in the play's angleBlocks.
   */
  private driveDir(b: SimPlayer): Vec {
    const path = this.blockPath(b);
    if (path) {
      // The way the last leg of the drawn block points (never back toward his own backfield).
      const from = path.length > 1 ? path[path.length - 2] : b.start;
      const leg = sub(path[path.length - 1], from);
      const v = vec(Math.max(0, leg.x), leg.y);
      return len(v) > 0.1 ? norm(v) : vec(1, 0);
    }
    const side = this.offPlay.angleBlocks?.[b.slot as OffSlot];
    if (side === 'left') return norm(vec(1, -1));
    if (side === 'right') return norm(vec(1, 1));
    // No call: drive him downfield and away from the hole.
    const d = b.engagedWith ?? b.blockTarget;
    const laneY = this.qbRunning() ? this.p('QB').pos.y : this.offPlay.runLaneY ?? this.field.center;
    if (!d || Math.abs(d.pos.y - laneY) < 0.5) return vec(1, 0);
    return norm(vec(1, Math.sign(d.pos.y - laneY)));
  }

  /** Where the QB meets the back for the handoff. On a toss he just opens up a step and pitches. */
  private meshPoint(): Vec {
    if (this.offPlay.toss) {
      const qb = this.p('QB');
      return vec(qb.start.x - 0.8, qb.start.y);
    }
    const h = this.offPlay.handoff;
    return h ? vec(this.los + h.dx, h.y) : vec(this.los - 2.1, this.offPlay.runLaneY ?? this.field.center);
  }

  private thinkRun() {
    if (this.handoffT >= 0) return;
    const qb = this.p('QB');
    const rb = this.p(this.runSlot);
    if (rb === qb) {
      // A QB run: he keeps the ball from the snap and runs his line.
      this.handoffT = this.t;
      this.log('QB keeps it');
      return;
    }
    if (this.offPlay.toss) {
      // Once he has the snap and the carrier is on his way, the QB pitches it out to him.
      if (!this.pitched && this.t >= qb.getOff + PITCH_AT) this.pitchTo(qb, rb);
      return;
    }
    if (dist(qb.pos, rb.pos) < 1.3 || this.t > (this.offPlay.rbPath || this.offPlay.handoff || this.offPlay.carrier ? 1.8 : 1.1)) {
      this.ball.carrier = rb;
      this.handoffT = this.t;
      this.log(`Handoff to ${rb.slot}`);
    }
  }

  /** Toss: a soft, low pitch led to where the carrier will be when it gets there. */
  private pitchTo(qb: SimPlayer, r: SimPlayer) {
    const next = this.carrierHeading(r);
    let aim = r.pos;
    let T = 0;
    for (let i = 0; i < 3; i++) {
      T = dist(qb.pos, aim) / PITCH_SPEED + 0.05;
      const speed = Math.min(r.maxSpeed, len(r.vel) + r.accel * T * 0.5);
      aim = add(r.pos, scale(next, speed * T));
    }
    this.ball = { state: 'air', carrier: null, from: { ...qb.pos }, to: aim, launchT: this.t, arriveT: this.t + T, peak: 0.1, target: r, pitch: true };
    this.pitched = true;
    this.log(`QB pitches to ${r.slot}`);
  }

  /** Which way the ball carrier is headed on his drawn path (or toward the hole). */
  private carrierHeading(r: SimPlayer): Vec {
    const path = this.offPlay.rbPath ?? [];
    let i = r.routeIdx;
    while (i < path.length && dist(r.pos, vec(this.los + path[i].dx, path[i].y)) <= 0.8) i++;
    const target = i < path.length ? vec(this.los + path[i].dx, path[i].y) : vec(this.los - 1, this.offPlay.runLaneY ?? this.field.center);
    const d = sub(target, r.pos);
    return len(d) > 0.05 ? norm(d) : len(r.vel) > 0.5 ? norm(r.vel) : vec(1, 0);
  }

  /** The toss arrives: the carrier gathers it in, or now and then muffs it. */
  private resolvePitch() {
    const b = this.ball;
    const r = b.target!;
    const reach = dist(r.pos, b.to);
    const muff = 0.005 + 0.02 * (1 - p01(r.s.catching)) + Math.max(0, reach - 1.5) * 0.3;
    this.ball = { ...b, state: 'held', carrier: r, pitch: false };
    this.handoffT = this.t; // he has the ball now: from here it plays like a handoff
    if (this.rng.chance(muff)) {
      const lost = this.rng.chance(0.4);
      this.credits.fumbler = r.slot as OffSlot;
      this.log(`${this.label(r)} muffs the pitch: FUMBLE, ${lost ? 'defense recovers' : `${this.label(r)} falls on it`}`);
      if (lost) return this.finish('fumble', b.to.x - this.los);
      r.vel = scale(r.vel, 0.15);
      r.slowUntil = this.t + 0.8;
      return;
    }
    this.log(`${this.label(r)} catches the pitch`);
  }

  private thinkPass() {
    const qb = this.p('QB');
    if (this.ball.state !== 'held' || this.ball.carrier !== qb || this.qbRun) return;
    if (this.live.off) return this.thinkLivePass(this.live.off, qb);
    // A QB who missed the blitz hesitates before starting his reads, the less Insight
    // the longer.
    const rattled = this.hotRead === false ? 1 - p01(qb.s.offensiveInsight) : 0;
    // Deeper drops give him longer to freeze; on quick game the ball still comes out on rhythm.
    const readStart = (this.offPlay.readStart ?? 1) * (1 + 0.2 * rattled);
    const pressure = this.pressureOn(qb);
    if (pressure >= 0.55) this.pressureSince = -1;
    else if (this.pressureSince < 0) {
      this.pressureSince = this.t;
      // Pocket presence: aware QBs feel the rush coming; others only notice when it hits them.
      // A QB who missed the blitz is locked onto his reads and doesn't see the free rusher coming.
      const feel = 0.35 + 0.5 * p01(qb.s.awareness);
      this.pressureNoticed = this.rng.chance(this.hotRead === false ? feel * 0.25 : feel);
    }
    const reactTime = 0.35 - p01(qb.s.awareness) * 0.25;
    const pressured =
      this.pressureSince >= 0 && this.pressureNoticed && this.t - this.pressureSince >= reactTime;
    // Hot read: right after the snap the QB checks for a rusher nobody is blocking.
    // High Offensive Insight QBs recognize the blitz and get the ball out at once to
    // whoever the blitz left open (often the running back).
    if (this.hotRead === undefined && this.t >= 0.3 - p01(qb.s.awareness) * 0.15 && this.freeRusher(qb)) {
      this.hotRead = this.rng.chance(blitzRecognition(qb.s.offensiveInsight));
      this.log(this.hotRead ? 'QB recognizes the blitz' : 'QB misses the free rusher');
    }
    if (this.hotRead) {
      // Hot mode: get it out on time to whoever the blitz left open, preferring a receiver
      // past the line and taking the best available option if nobody downfield is open.
      const reads = this.readOrder();
      const options = reads.map((r) => this.evaluateThrow(qb, r)).filter((o) => o.separation > -90);
      // Prefer a receiver past the line (into the space the blitzers vacated) over a dump-off behind it.
      const value = (o: ThrowOption) => 2 * Math.min(o.separation, 3) + 0.25 * Math.max(0, o.aim.x - this.los) - (o.aim.x < this.los + 1 ? 1 : 0);
      const pick = (list: ThrowOption[]) => list.reduce((a, b) => (value(b) > value(a) ? b : a));
      const downfield = options.filter((o) => o.aim.x >= this.los + 1 && o.separation > 1);
      // He only needs to get rid of it once the free rusher is about to be on him. Until
      // then he works his normal reads, knowing the hot read is there.
      const eta = this.freeRusherEta(qb);
      if (this.t >= 0.45 && eta < HOT_ETA && (downfield.length || (pressure < 0.3 && options.length))) {
        const best = downfield.length ? pick(downfield) : pick(options);
        this.log(`Hot read to ${this.label(best.receiver)}`);
        return this.throwBall(qb, best, pressure < 0.3);
      }
      // With the rusher closing, he doesn't drift back into a long progression.
      if (options.length && eta < HOT_ETA && this.t < 1.6) return;
    }
    if (this.scramble) return this.thinkScramble(qb);
    // Feeling the rush, a mobile QB may break the pocket instead of standing in and throwing.
    if ((pressured || pressure < 0.8) && this.t > 0.6 && this.t >= this.scrambleLookAt) {
      this.scrambleLookAt = this.t + 0.4;
      if (this.rng.chance(scrambleChance(qb.s))) return this.startScramble(qb);
    }
    // Before the reads start, only a free rusher in the QB's face forces an early (hot) throw.
    if (this.t < readStart && !(pressured && this.t > 0.5)) return;

    const reads = this.readOrder();
    if (!reads.length) {
      // Nobody out on a route: he holds it, then gives up on the pass.
      if (this.t > readStart + 1.5) this.giveUpOnPass(qb);
      return;
    }
    // No fixed progression: every so often the QB looks at the whole field and goes to the
    // receiver who is (or is about to be) open. Quicker eyes (Insight) look more often.
    if (this.t < this.nextDecisionAt) return;
    this.nextDecisionAt = this.t + 0.3 - p01(qb.s.awareness) * 0.15;
    // One call per play on how well he's reading the defense: a great decision or a terrible one.
    if (this.qbSmart === undefined) this.qbSmart = this.rng.chance(optimalChance(qb.s.offensiveInsight));
    const smart = this.qbSmart;
    const options = reads.map((r) => this.evaluateThrow(qb, r)).filter((o) => o.separation > -90);
    if (!options.length) {
      if (this.t > readStart + 1.8) this.giveUpOnPass(qb);
      return;
    }
    const perceived = options.map((o) => this.perceivedOpen(qb, o, smart));
    // Deeper throws need more room before the QB trusts them.
    const wanted = (o: ThrowOption) => 0.6 + Math.max(0, o.airDist - 12) * 0.02;
    // Among receivers who look open enough, he prefers the one who gains more.
    const value = (i: number) => Math.min(perceived[i], 3) + 0.2 * Math.min(20, Math.max(0, options[i].aim.x - this.los));
    let pick = -1;
    for (let i = 0; i < options.length; i++) {
      // A dump-off near the line is the outlet, not the first look: he gives the others a moment (unless he's under pressure).
      if (!pressured && options[i].aim.x - this.los < 4 && this.t < readStart + 0.5) continue;
      if (perceived[i] >= wanted(options[i]) && (pick < 0 || value(i) > value(pick))) pick = i;
    }
    if (pick < 0 && pressured) {
      // Pressured: take whoever looks best, or (smart QBs) get out of there instead of taking the sack.
      pick = perceived.reduce((bi, v, i) => (v > perceived[bi] ? i : bi), 0);
      if (perceived[pick] <= -0.6) {
        if (pressure < 0.15 && this.rng.chance(optimalChance(qb.s.offensiveInsight) * 0.15)) return this.giveUpOnPass(qb);
        return;
      }
    }
    if (pick < 0 && this.t > readStart + 1.0) {
      // Out of patience: best of what he sees.
      pick = perceived.reduce((bi, v, i) => (v > perceived[bi] ? i : bi), 0);
      if (perceived[pick] <= -1.2) {
        if (this.t > readStart + 1.8) this.giveUpOnPass(qb);
        return;
      }
    }
    if (pick < 0) return;
    const chosen = options[pick];
    // Great decision or terrible one: if he picked a receiver who is not really open, he is
    // throwing into coverage.
    if (chosen.separation < 0.3 && !smart) return this.forceIntoCoverage(qb, chosen, pressured);
    this.throwBall(qb, chosen, pressured);
  }

  /**
   * How open the QB thinks a receiver is. A smart read sees where the receiver and the
   * defenders will be when the ball arrives (so it finds receivers who are about to get open
   * and avoids ones about to be covered). A poor read goes by how open the receiver looks
   * right now, with a lot of noise and a lean toward overconfidence.
   */
  private perceivedOpen(qb: SimPlayer, o: ThrowOption, smart: boolean): number {
    if (smart) return o.separation + this.rng.normal(0, 0.3);
    let nearest = Infinity;
    for (const d of this.defenders()) {
      if (d.engagedWith || this.isRusher(d)) continue;
      nearest = Math.min(nearest, dist(d.pos, o.receiver.pos));
    }
    const now = Math.min(8, nearest - 1.5);
    return now + this.rng.normal(0.8, 2.5);
  }

  /** A bad decision: the ball goes late and behind into the defender's hands, and the defense breaks on it instantly. */
  private forceIntoCoverage(qb: SimPlayer, worst: ThrowOption, pressured: boolean) {
    this.log(`QB stares down ${this.label(worst.receiver)} and forces it into coverage`);
    const r = worst.receiver;
    const cover = this.defenders()
      .filter((d) => !d.engagedWith && !this.isRusher(d))
      .reduce((a, d) => (dist(d.pos, r.pos) < dist(a.pos, r.pos) ? d : a));
    const behind = sub(worst.aim, scale(norm(r.vel), 0.6));
    const lateAim = lerp(behind, add(cover.pos, scale(cover.vel, worst.flightTime)), FORCED_PULL);
    this.throwBall(qb, { ...worst, aim: lateAim, airDist: dist(qb.pos, lateAim) }, pressured, false);
    for (const d of this.defenders()) d.reactAt = this.t;
  }

  /** Everyone the QB can look at: all route runners, listed in the play's read order first (only used as a candidate list). */
  private readOrder(): SimPlayer[] {
    const listed = readOrder(this.offPlay).map((s) => this.p(s)).filter((p) => this.isRouteRunner(p));
    const rest = this.offense_().filter((p) => this.isRouteRunner(p) && !listed.includes(p));
    return [...listed, ...rest];
  }

  /**
   * Break the pocket: run laterally away from the defender closing on him (the one who
   * would get to him first). If that defender is straight in front of him, he goes to the
   * side with less traffic. He won't run himself into a nearby sideline.
   */
  private startScramble(qb: SimPlayer) {
    let threat: SimPlayer | null = null;
    let eta = Infinity;
    for (const d of this.defenders()) {
      if (d.engagedWith) continue;
      const t = Math.max(0, dist(d.pos, qb.pos) - TACKLE_RANGE - wider(d, qb)) / d.maxSpeed;
      if (t < eta) {
        eta = t;
        threat = d;
      }
    }
    const room = (dir: -1 | 1) => (dir < 0 ? qb.pos.y : this.field.width - qb.pos.y);
    const traffic = (dir: -1 | 1) => {
      const probe = vec(qb.pos.x, qb.pos.y + dir * 4);
      let sum = 0;
      for (const d of this.defenders()) if (!d.engagedWith) sum += Math.max(0, 6 - dist(d.pos, probe));
      return sum + Math.max(0, 8 - room(dir));
    };
    const dy = threat ? qb.pos.y - threat.pos.y : 0;
    let dir: -1 | 1 = Math.abs(dy) > 0.5 ? (dy < 0 ? -1 : 1) : traffic(-1) <= traffic(1) ? -1 : 1;
    if (room(dir) < 4) dir = -dir as -1 | 1;
    const spot = vec(clamp(qb.pos.x, this.los - 9, this.los - 1.5), clamp(qb.pos.y + dir * 11, 2.5, this.field.width - 2.5));
    this.scramble = { dir, spot, since: this.t };
    this.scrambleLookAt = this.t + 0.2;
    this.log(`QB scrambles away from ${threat ? this.label(threat) : 'the rush'}`);
  }

  /**
   * An open running lane upfield: some heading forward where no free defender can get to
   * the spots 2, 4 and 6 yards along it before the QB does (with a little to spare).
   */
  private runningLaneOpen(qb: SimPlayer): boolean {
    for (let deg = -50; deg <= 50; deg += 10) {
      const dir = fromAngle((deg * Math.PI) / 180);
      let clear = true;
      for (const k of [2, 4, 6]) {
        const pt = add(qb.pos, scale(dir, k));
        if (pt.y < 1 || pt.y > this.field.width - 1) {
          clear = false;
          break;
        }
        const mine = k / qb.maxSpeed;
        for (const d of this.defenders()) {
          if (this.t < d.stunnedUntil) continue;
          // A blocked defender can only reach out as he goes by.
          const reach = (d.engagedWith ? 1.2 : d.maxSpeed * (mine + 0.25) + TACKLE_RANGE) + wider(d, qb);
          if (dist(d.pos, pt) < reach) {
            clear = false;
            break;
          }
        }
        if (!clear) break;
      }
      if (clear) return true;
    }
    return false;
  }

  /**
   * On the move: tuck it and run when a running lane opens up in front of him, throw to
   * anyone who comes open (less accurate on the run), or get rid of it before he runs out
   * of field.
   */
  private thinkScramble(qb: SimPlayer) {
    // Across the line he can't throw any more: he's a runner.
    if (qb.pos.x > this.los - 0.3) return this.takeOff(qb);
    const mobility = qbMobility(qb.s);
    const look = this.t >= this.scrambleLookAt;
    if (look) {
      this.scrambleLookAt = this.t + 0.2;
      // A lane upfield: the more mobile he is, the more readily he takes it instead of throwing.
      if (this.runningLaneOpen(qb) && this.rng.chance(0.35 + 0.6 * mobility)) return this.takeOff(qb);
    }
    const options = this.readOrder()
      .map((r) => this.evaluateThrow(qb, r))
      .filter((o) => o.separation > -90 && o.aim.x > this.los);
    if (this.qbSmart === undefined) this.qbSmart = this.rng.chance(optimalChance(qb.s.offensiveInsight));
    const smart = this.qbSmart;
    const perceived = (o: ThrowOption) => this.perceivedOpen(qb, o, smart);
    const wanted = (o: ThrowOption) => 0.9 + Math.max(0, o.airDist - 12) * 0.03;
    const open = options.filter((o) => perceived(o) >= wanted(o));
    // He needs a moment to get his eyes back downfield after escaping.
    if (open.length && this.t > this.scramble!.since + 0.35) {
      const best = open.reduce((a, b) => (perceived(b) > perceived(a) ? b : a));
      this.log('QB throws on the run');
      return this.throwBall(qb, best, true);
    }
    if (!look) return;
    // Running out of field (or time) with nothing open and no lane: with throwaways off he
    // turns it upfield at the edge rather than stand there; otherwise smart QBs throw it away.
    const out = this.t - this.scramble!.since;
    const nearEdge = dist(qb.pos, this.scramble!.spot) < 1.5;
    if (!THROW_AWAYS) {
      if (nearEdge) return this.takeOff(qb);
      return;
    }
    if ((nearEdge || out > 2.5) && this.rng.chance(optimalChance(qb.s.offensiveInsight))) return this.throwAway(qb);
  }

  /** Tuck it and run: the QB becomes the ball carrier and everyone blocks for him. */
  private takeOff(qb: SimPlayer) {
    this.qbRun = true;
    this.scramble = null;
    this.log('QB tucks it and runs');
    qb.pathUntil = -1;
    // The defense sees it and comes up to tackle him.
    for (const d of this.defenders()) d.reactAt = Math.min(d.reactAt, this.t + this.reaction(d) + 0.1);
  }

  /** Seconds until the closest unaccounted-for rusher could reach the QB. */
  private freeRusherEta(qb: SimPlayer): number {
    let m = Infinity;
    for (const d of this.defenders()) {
      if (!this.isRusher(d) || d.engagedWith || this.players.some((b) => this.isBlocker(b) && b.blockTarget === d)) continue;
      m = Math.min(m, Math.max(0, dist(d.pos, qb.pos) - TACKLE_RANGE - wider(d, qb)) / d.maxSpeed);
    }
    return m;
  }

  /** A rusher the protection hasn't accounted for: nobody is blocking him or assigned to him. */
  private freeRusher(qb: SimPlayer): boolean {
    return this.defenders().some(
      (d) =>
        this.isRusher(d) &&
        !d.engagedWith &&
        d.pos.x > qb.pos.x &&
        !this.players.some((b) => this.isBlocker(b) && b.blockTarget === d),
    );
  }

  /** Seconds until the closest free defender could get a hand on the QB. */
  private pressureOn(qb: SimPlayer) {
    let m = Infinity;
    for (const d of this.defenders()) {
      if (d.engagedWith) continue;
      // A rusher his blocker is just about to pick up isn't pressure yet.
      if (this.players.some((b) => b.blockTarget === d && !b.engagedWith && this.isBlocker(b) && dist(b.pos, d.pos) < 1.8)) continue;
      m = Math.min(m, Math.max(0, dist(d.pos, qb.pos) - TACKLE_RANGE - wider(d, qb)) / d.maxSpeed);
    }
    return m;
  }

  /** Where a receiver will be in `t` seconds if he keeps running his route. */
  private predictOnRoute(r: SimPlayer, t: number): Vec {
    if (!this.isRouteRunner(r) || (this.ball.state === 'held' && this.ball.carrier === r)) return add(r.pos, scale(r.vel, t));
    // Step the receiver along his route with the same steering and movement rules he
    // actually runs with (braking into breaks, cut speed, turning), so the QB's timing
    // throw arrives where he will really be.
    const step = this.dt;
    const st = { pos: r.pos, vel: r.vel, idx: r.routeIdx, dir: r.routeDir };
    let tt = this.t;
    for (let el = 0; el < t - 1e-9; el += step, tt += step) {
      if (tt < r.getOff) continue;
      const desired = this.routeDesired(r, st);
      st.vel = this.accelerate(r, st.vel, desired);
      st.vel = clampLen(st.vel, r.maxSpeed);
      st.pos = add(st.pos, scale(st.vel, step));
    }
    return st.pos;
  }

  private evaluateThrow(qb: SimPlayer, r: SimPlayer, pace = 1): ThrowOption {
    const v = ballSpeed(qb.s) * pace;
    let aim = r.pos;
    let T = 0;
    for (let i = 0; i < 3; i++) {
      T = dist(qb.pos, aim) / v + 0.15;
      // Timing throw: the QB knows the route, so he throws to where the receiver will be
      // after his break, not just where he's heading right now.
      aim = this.predictOnRoute(r, T);
      aim = vec(Math.min(aim.x, this.field.length + this.field.endZone - 1), clamp(aim.y, 1, this.field.width - 1));
    }
    const airDist = dist(qb.pos, aim);
    if (airDist > maxThrow(qb.s)) return { receiver: r, aim, flightTime: T, airDist, separation: -99 };

    let sep = Infinity;
    for (const d of this.defenders()) {
      if (d.engagedWith) continue;
      if (this.isRusher(d)) {
        // A free rusher can still get a hand on a ball thrown through his lane.
        const lane = distToSegment(add(d.pos, scale(d.vel, 0.25)), qb.pos, aim);
        if (lane.t > 0.12 && lane.t < 0.6 && lane.d < 1.2) sep = Math.min(sep, lane.d - 1.6);
        continue;
      }
      // The defender keeps moving the way he's going until he reacts to the throw, then breaks on it.
      const react = this.reaction(d) + 0.1;
      const afterReact = add(d.pos, scale(d.vel, react));
      let reach = react + Math.max(0, dist(afterReact, aim) - 0.8) / d.maxSpeed;
      // A defender trailing the receiver (behind him, running the same way) has to get around
      // him to play a ball thrown out in front: the receiver is between him and the ball.
      const rDir = len(r.vel) > 3 ? norm(r.vel) : null;
      if (rDir) {
        const behind = -((d.pos.x - r.pos.x) * rDir.x + (d.pos.y - r.pos.y) * rDir.y);
        const sameWay = len(d.vel) > 3 && (d.vel.x * rDir.x + d.vel.y * rDir.y) / len(d.vel) > 0.7;
        if (behind > 0.3 && sameWay && airDist > 15) reach += TRAIL;
      }
      sep = Math.min(sep, (reach - T) * d.maxSpeed * 0.6);
      // Defenders sitting in the throwing lane.
      const seg = distToSegment(d.pos, qb.pos, aim);
      if (seg.t > 0.1 && seg.t < 0.9 && seg.d < 1.4) sep = Math.min(sep, seg.d - 1.6);
    }
    return { receiver: r, aim, flightTime: T, airDist, separation: sep };
  }

  private throwBall(qb: SimPlayer, o: ThrowOption, pressured: boolean, place = true, arc = 1) {
    const acc = p01(qb.s.throwAccuracy);
    const sigma = (0.3 + o.airDist * 0.025) * (2.1 - 1.6 * acc) * (pressured ? 1.3 : 1);
    // Ball placement: an accurate QB throws to the side away from the nearest defender.
    let aim = o.aim;
    const cover = this.defenders()
      .filter((d) => !d.engagedWith)
      .reduce<SimPlayer | null>((a, d) => (!a || dist(d.pos, o.aim) < dist(a.pos, o.aim) ? d : a), null);
    if (place && cover && dist(cover.pos, o.aim) < 3) aim = add(o.aim, scale(norm(sub(o.aim, cover.pos)), PLACEMENT * acc * acc));
    const landing = vec(aim.x + this.rng.normal(0, sigma), clamp(aim.y + this.rng.normal(0, sigma), -2, this.field.width + 2));
    this.ball = {
      state: 'air',
      carrier: null,
      from: { ...qb.pos },
      to: landing,
      launchT: this.t,
      arriveT: this.t + o.flightTime,
      peak: (0.3 + o.airDist * 0.045) * arc,
      miss: dist(landing, aim),
      target: o.receiver,
    };
    this.passAttempted = true;
    this.throwTarget = o.receiver.slot as OffSlot;
    this.credits.passer = 'QB';
    this.airYards = Math.round((landing.x - this.los) * 10) / 10;
    this.log(`QB throws to ${this.label(o.receiver)}${pressured ? ' under pressure' : ''} (${this.airYards} air yards)`);
    for (const d of this.defenders()) d.reactAt = this.t + this.reaction(d) + 0.1;
  }

  /** Nothing to throw to (or about to be sacked): throw it away, or scramble while throwaways are off. */
  private giveUpOnPass(qb: SimPlayer) {
    if (THROW_AWAYS) return this.throwAway(qb);
    if (!this.scramble) this.startScramble(qb);
  }

  private throwAway(qb: SimPlayer) {
    const side = qb.pos.y < this.field.center ? -4 : this.field.width + 4;
    this.passAttempted = true;
    this.log('QB throws it away');
    this.ball = { state: 'dead', carrier: null, from: qb.pos, to: vec(qb.pos.x + 5, side), launchT: this.t, arriveT: this.t, peak: 0, target: null };
    this.finish('incomplete', 0);
  }

  // ------------------------------------------------------------- behaviors

  private behavior(p: SimPlayer): Vec {
    const steered = this.liveBehavior(p);
    if (steered) return steered;
    const c = this.carrier();
    if (p === c) return this.carrierBehavior(p);
    return p.side === 'off' ? this.offBehavior(p) : this.defBehavior(p);
  }

  private offBehavior(p: SimPlayer): Vec {
    const runner = this.liveRunner();
    if (this.ball.state === 'air' && this.ball.target === p) {
      // Receivers keep running their route until they pick up the flight of the ball,
      // then adjust to it (so wild throws are hard to bring in).
      const pickUp = this.ball.launchT + Math.min(0.45 - p01(p.s.awareness) * 0.25, (this.ball.arriveT - this.ball.launchT) * 0.35);
      if (this.t >= pickUp) return this.timedArrival(p, this.ball.to, this.ball.arriveT - this.t);
    }
    if (this.isBlocker(p)) return this.blockerBehavior(p);
    if (p.slot === 'QB') {
      if (this.offPlay.type === 'run') {
        if (this.handoffT < 0) return this.steer(p, this.meshPoint(), 0.6);
        return this.steer(p, vec(this.los - 6, this.field.center - 3), 0.4); // carry out the fake
      }
      return vec(0, 0);
    }
    if (p.slot === this.runSlot && this.offPlay.type === 'run') {
      // With a set handoff spot the back runs through it, which also times him up with any pullers.
      const path = this.offPlay.rbPath ?? [];
      while (p.routeIdx < path.length) {
        const spot = vec(this.los + path[p.routeIdx].dx, path[p.routeIdx].y);
        // He runs through his spots at speed rather than pulling up at each one.
        if (dist(p.pos, spot) > 0.8) return this.steer(p, spot, 1, false);
        p.routeIdx++;
      }
      if (this.offPlay.handoff && this.handoffT < 0) return this.steer(p, this.meshPoint(), 1, false);
      return this.steer(p, vec(this.los - 1, this.offPlay.runLaneY ?? this.field.center));
    }
    if (runner && runner !== p && this.passCompleted) {
      // After a catch, other receivers drift toward the play.
      return this.steer(p, add(runner.pos, vec(3, 0)), 0.6);
    }
    if (this.isRouteRunner(p)) return this.routeBehavior(p);
    return vec(0, 0);
  }

  /** Speed a receiver can carry through the break at waypoint idx: sharper cuts need more braking. */
  private cutSpeed(p: SimPlayer, idx: number, inDir: Vec): number {
    if (idx >= p.route.length - 1) return p.maxSpeed;
    const out = norm(sub(p.route[idx + 1], p.route[idx]));
    const cos = inDir.x * out.x + inDir.y * out.y;
    // Crisp route runners keep more speed through the cut.
    return p.maxSpeed * clamp(0.3 + 0.7 * cos, 0.25, 1) * (0.55 + 0.45 * p01(p.s.routeRunning));
  }

  private routeBehavior(p: SimPlayer): Vec {
    const st = { pos: p.pos, vel: p.vel, idx: p.routeIdx, dir: p.routeDir };
    const desired = this.routeDesired(p, st);
    if (st.idx !== p.routeIdx && st.idx < p.route.length) p.cutAt = this.t;
    p.routeIdx = st.idx;
    p.routeDir = st.dir;
    p.vel = st.vel;
    return desired;
  }

  /** Where a route runner wants to go, given a (possibly predicted) position and velocity. Advances past reached waypoints. */
  private routeDesired(p: SimPlayer, st: { pos: Vec; vel: Vec; idx: number; dir: Vec }): Vec {
    // At the break (or already past it, so he never circles back for a spot he ran by).
    const reached = (i: number) => {
      const wp = p.route[i];
      if (dist(st.pos, wp) < 0.45) return true;
      const from = i > 0 ? p.route[i - 1] : p.start;
      return dot(sub(st.pos, wp), sub(wp, from)) > 0 && dist(st.pos, wp) < 2.5;
    };
    while (st.idx < p.route.length && reached(st.idx)) {
      const prev = p.route[st.idx];
      const inDir = len(st.vel) > 0.5 ? norm(st.vel) : st.dir;
      const keep = this.cutSpeed(p, st.idx, inDir);
      st.idx++;
      if (st.idx < p.route.length) {
        st.dir = norm(sub(p.route[st.idx], prev));
        // Plant and cut: out of the break on the new line at his cut speed, then he re-accelerates.
        st.vel = scale(st.dir, Math.min(len(st.vel), keep));
      }
    }
    if (st.idx < p.route.length) {
      const wp = p.route[st.idx];
      const d = sub(wp, st.pos);
      const dir = norm(d);
      // Brake into the break so he can make the cut (and into the last spot on short routes).
      const settleAtEnd = st.idx === p.route.length - 1 && wp.x - this.los < 6;
      const vCut = settleAtEnd ? 0.5 : this.cutSpeed(p, st.idx, dir);
      const sp = Math.min(p.maxSpeed, Math.sqrt(vCut * vCut + 2 * p.accel * BRAKE * 0.8 * Math.max(0, len(d) - 0.45)));
      return scale(this.slipBy(p, st.pos, dir), sp);
    }
    // Scramble drill: once his route is run, he works back toward the side the QB is
    // scrambling to and stays past the line, so the QB has someone to find on the run.
    if (this.scramble && this.qbInPocket()) {
      const qb = this.p('QB');
      const wantY = clamp(qb.pos.y + this.scramble.dir * 5, 3, this.field.width - 3);
      const spot = vec(Math.max(this.los + 3, st.pos.x - 1), st.pos.y + clamp(wantY - st.pos.y, -6, 6));
      return this.steerFrom(p, st.pos, spot, 0.85);
    }
    // Short routes (checkdowns, flats) settle and wait; longer routes keep running.
    const last = p.route[p.route.length - 1];
    if (last.x - this.los < 6) return this.steerFrom(p, st.pos, vec(last.x, last.y), 0.4);
    // Route finished: keep running the last direction, but stay in bounds.
    const ahead = add(st.pos, scale(st.dir, 5));
    return this.steerFrom(p, st.pos, vec(ahead.x, clamp(ahead.y, 2, this.field.width - 2)));
  }

  /**
   * A route runner doesn't run straight into a defender sitting on his line: he bends just
   * enough to slip by his shoulder (the side he's already leaning to), then gets back on it.
   */
  private slipBy(p: SimPlayer, pos: Vec, dir: Vec): Vec {
    let best: { ahead: number; side: number } | null = null;
    for (const d of this.defenders()) {
      if (d.engagedWith) continue;
      const rel = sub(d.pos, pos);
      const ahead = dot(rel, dir);
      const side = rel.x * -dir.y + rel.y * dir.x; // + = defender to his left
      if (ahead < 0.2 || ahead > 2.5 || Math.abs(side) > touch(p, d) + 0.2) continue;
      if (!best || ahead < best.ahead) best = { ahead, side };
    }
    if (!best) return dir;
    const away = best.side >= 0 ? -1 : 1; // go to the other side of him
    const perp = vec(-dir.y * away, dir.x * away);
    return norm(add(dir, scale(perp, 0.55))); // about 30 degrees: a bend, not a cut
  }

  private blockerBehavior(p: SimPlayer): Vec {
    p.seekTarget = null;
    if (this.t < p.stunnedUntil) return vec(0, 0);
    const run = this.runMode();
    if (this.blockPath(p)) return this.pathBlockerBehavior(p, this.blockPath(p)!);
    if (this.offPlay.type === 'run' && this.offPlay.pullers?.includes(p.slot as OffSlot)) return this.pullerBehavior(p);
    if (this.offPlay.type === 'run' && this.staysOnMan(p)) return this.runBlockAt(p, p.blockTarget!);
    const qb = this.p('QB');
    const free = this.defenders().filter((d) => !d.down && !d.engagedWith);
    let target: SimPlayer | null = null;
    let best = Infinity;
    const assigned = p.blockTarget;
    if (run && assigned && !assigned.down && !assigned.engagedWith && this.t >= assigned.shedImmuneUntil && dist(assigned.pos, p.pos) < 12) target = assigned;
    // A defender a person sends through the line untouched: whoever isn't already needed steps over to him.
    const blitz = this.live.def?.player;
    const needed = !!assigned && this.isRusher(assigned) && !assigned.engagedWith && assigned !== blitz;
    if (!run && blitz && !needed && free.includes(blitz) && this.isRusher(blitz) && dist(blitz.pos, p.pos) < 6 && blitz.pos.x >= qb.pos.x) {
      // Cut him off on his way to the QB rather than chase him there.
      const spot = add(blitz.pos, scale(blitz.vel, Math.min(0.6, (dist(blitz.pos, p.pos) / p.maxSpeed) * 1.5)));
      return this.steer(p, add(spot, scale(norm(sub(qb.pos, spot)), 0.8)));
    }
    if (!run && assigned && this.isRusher(assigned) && assigned.pos.x >= qb.pos.x) {
      if (!assigned.engagedWith) target = assigned;
      else {
        // Double team: someone already has him, so sit on his inside hip ready to take over,
        // unless a rusher nobody has picked up is coming through.
        const loose = free.find(
          (d) => this.isRusher(d) && dist(d.pos, p.pos) < 4 && d.pos.x >= qb.pos.x && !this.players.some((o) => o !== p && o.blockTarget === d),
        );
        if (loose) target = loose;
        else return this.steer(p, add(assigned.pos, scale(norm(sub(qb.pos, assigned.pos)), 1.4)), 0.5);
      }
    }
    for (const d of target || (!run && assigned) ? [] : free) {
      const dd = dist(d.pos, p.pos);
      if (run) {
        const maxRange = p.slot === 'X' || p.slot === 'Z' || p.slot === 'Y' ? 12 : 6;
        if (d.pos.x < p.pos.x - 1.5 || dd > maxRange || !this.onBlockSide(p, d)) continue;
      } else if (!this.isRusher(d) || dd > 7 || d.pos.x < qb.pos.x) continue;
      if (dd < best) {
        best = dd;
        target = d;
      }
    }
    if (target) {
      if (this.offPlay.type === 'run') return this.runBlockAt(p, target);
      const protect = run ? this.liveRunner()?.pos ?? qb.pos : qb.pos;
      const meet = add(target.pos, scale(norm(sub(protect, target.pos)), 0.8));
      return this.steer(p, meet);
    }
    if (run) {
      // Nobody in reach of his own block: go find the nearest defender nobody has.
      const r = this.liveRunner();
      const seek = this.seekBlock(p, r ?? this.p(this.runSlot), false);
      if (seek) return this.steer(p, add(seek.pos, scale(norm(sub((r ?? this.p(this.runSlot)).pos, seek.pos)), 0.8)));
      return r ? this.steer(p, add(r.pos, vec(4, 0)), 0.7) : this.steer(p, add(p.pos, vec(1, 0)), 0.5);
    }
    // Pass pro with nobody free to pick up: help on the nearest rusher already blocked, on his
    // inside hip, ready to take over if he gets loose.
    const help = this.nearestBlockedRusher(p);
    if (help) return this.steer(p, add(help.pos, scale(norm(sub(qb.pos, help.pos)), 1.4)), 0.6);
    if (isOffensiveLine(p.slot)) return this.steer(p, vec(this.los - 1.5, p.pos.y), 0.4);
    // A back or receiver in protection sets up beside the QB, on the side he started.
    const side = p.start.y < qb.pos.y ? -1 : 1;
    return this.steer(p, add(qb.pos, vec(1, side * 1.6)), 0.6);
  }

  /**
   * Run plays: a receiver blocks his own man (usually the corner) for the whole play. He goes
   * back to him if the man gets off the block, and only looks for other work once a teammate
   * has him or the runner has left him behind.
   */
  private staysOnMan(p: SimPlayer): boolean {
    const man = p.blockTarget;
    if (!man || isOffensiveLine(p.slot) || p.slot === 'RB' || p.slot === 'QB') return false;
    if (man.down || man.engagedWith) return false;
    const runner = this.liveRunner();
    return !(runner && runner.pos.x > this.los && man.pos.x < runner.pos.x - 2);
  }

  /**
   * Run plays: come at a defender full speed, getting between him and the runner. A receiver in
   * space heads for where his man is going; a lineman goes straight at his, since leading him
   * would take the lineman across the hole and into the back.
   */
  private runBlockAt(p: SimPlayer, d: SimPlayer): Vec {
    const runner = this.liveRunner() ?? this.p(this.runSlot);
    const spot = add(d.pos, scale(d.vel, isOffensiveLine(p.slot) ? 0 : Math.min(0.8, dist(d.pos, p.pos) / p.maxSpeed)));
    const meet = add(spot, scale(norm(sub(runner.pos, spot)), 0.8));
    // Ease in only when he can't be blocked again yet (he just got off a block).
    return this.steer(p, meet, 1, !!d.shedMove || this.t < d.shedImmuneUntil);
  }

  /**
   * Drawn block: the blocker runs his line all the way to its end, slipping past anyone on the
   * way. There he walls off his spot, takes on any defender who comes within reach, and drives
   * him the way the last leg of the line points.
   */
  private pathBlockerBehavior(p: SimPlayer, path: Vec[]): Vec {
    // Move on to the next spot once he reaches it or runs past it (a motion man arriving at
    // speed, or a body in the way, shouldn't send him circling back for a spot he overran).
    while (p.routeIdx < path.length - 1) {
      const wp = path[p.routeIdx];
      if (dist(p.pos, wp) >= 0.9 && dot(sub(p.pos, wp), this.pathLeg(p, path)) < 0) break;
      p.routeIdx++;
    }
    const end = path[path.length - 1];
    if (!p.pullArrived && p.routeIdx === path.length - 1) {
      // There, or close to it with a defender arriving at his spot: time to block.
      const meets = this.defenders().some((d) => !d.engagedWith && dist(d.pos, p.pos) < 1.8 && dist(d.pos, end) < 4);
      if (dist(p.pos, end) < 1.2 || meets || dot(sub(p.pos, end), this.pathLeg(p, path)) > 0) p.pullArrived = true;
    }
    if (!p.pullArrived) {
      const last = p.routeIdx === path.length - 1;
      return this.steer(p, path[p.routeIdx], 1, last);
    }
    // At the end of his line: go find someone to block. He never just stands on his spot:
    // the nearest defender nobody is blocking, favoring ones closer to the ball. He takes him
    // on from the side that lets him drive him the drawn way if he can, otherwise just gets
    // between him and the ball. On a pass he protects the QB and only picks up rushers.
    // A line drawn past the line of scrimmage on a pass (a screen) blocks anyone downfield.
    const protecting = this.offPlay.type === 'pass' && !this.qbRunning() && !this.downfieldBlock(p);
    const runner = this.offPlay.type === 'pass' && !this.qbRunning() ? this.liveRunner() ?? this.p('QB') : this.liveRunner() ?? this.p(this.runSlot);
    const target = this.seekBlock(p, runner, protecting);
    if (target) {
      const dd = dist(target.pos, p.pos);
      if (dd < 2.5) return this.steer(p, sub(target.pos, scale(this.driveDir(p), 0.8)));
      return this.steer(p, add(target.pos, scale(norm(sub(runner.pos, target.pos)), 0.8)));
    }
    // Nobody left to block: lead the runner downfield once he's through.
    if (!protecting && runner.pos.x > this.los) return this.steer(p, add(runner.pos, vec(4, 0)), 0.7);
    // In protection with every rusher picked up: help on the nearest one, on his inside hip, ready to take over.
    const help = protecting ? this.nearestBlockedRusher(p) : null;
    if (help) return this.steer(p, add(help.pos, scale(norm(sub(this.p('QB').pos, help.pos)), 1.4)), 0.6);
    return this.steer(p, end, 0.6);
  }

  /** Pass pro: the nearest rusher a teammate already has blocked (to help on), within 8 yards. */
  private nearestBlockedRusher(p: SimPlayer): SimPlayer | null {
    let help: SimPlayer | null = null;
    for (const d of this.defenders()) {
      if (!this.isRusher(d) || !d.engagedWith || dist(d.pos, p.pos) > 8) continue;
      if (!help || dist(d.pos, p.pos) < dist(help.pos, p.pos)) help = d;
    }
    return help;
  }

  /**
   * A blocker with nobody to block goes looking: the nearest defender who isn't already
   * blocked, weighted toward the ball, and a man a teammate is already on his way to only
   * if there's nobody else. Defenders he can no longer catch (well behind a runner who's
   * through the line) aren't worth chasing. Marks his pick so teammates spread out (apart from
   * his assignment, so it doesn't change who the QB or other blockers think is picked up).
   */
  private seekBlock(p: SimPlayer, runner: SimPlayer, protecting: boolean): SimPlayer | null {
    const through = !protecting && runner.pos.x > this.los;
    let target: SimPlayer | null = null;
    let best = Infinity;
    for (const d of this.defenders()) {
      if (d.down || d.engagedWith || d.shedMove || this.t < d.shedImmuneUntil || (protecting && !this.isRusher(d))) continue;
      if (through && d.pos.x < runner.pos.x - 2 && d.pos.x < p.pos.x - 1) continue;
      const dd = dist(d.pos, p.pos);
      if (dd > SEEK_RANGE) continue;
      // Taken: a free teammate closer to him has already gone looking for him.
      const taken = this.players.some(
        (o) => o !== p && o.seekTarget === d && this.isBlocker(o) && !o.engagedWith && this.t >= o.stunnedUntil && dist(o.pos, d.pos) < dd,
      );
      const score = dd + 0.3 * dist(d.pos, runner.pos) + (taken ? SEEK_TAKEN : 0);
      if (score < best) {
        best = score;
        target = d;
      }
    }
    p.seekTarget = target;
    return target;
  }

  /** Direction of the leg of a drawn line he's on now. */
  private pathLeg(p: SimPlayer, path: Vec[]): Vec {
    const i = Math.min(p.routeIdx, path.length - 1);
    const from = i > 0 ? path[i - 1] : p.start;
    const leg = sub(path[i], from);
    return len(leg) > 0.1 ? norm(leg) : norm(sub(path[i], p.pos));
  }


  /**
   * Pulling lineman: drops off the line, runs behind it to the hole, then kicks out
   * the first free defender near the hole (or leads up through it if nobody shows).
   */
  private pullerBehavior(p: SimPlayer): Vec {
    const laneY = this.offPlay.runLaneY ?? this.field.center;
    const hole = vec(this.los, laneY);
    if (!p.pullArrived) {
      if (Math.abs(p.pos.y - laneY) > 2.2) return this.steer(p, vec(this.los - 2, laneY));
      p.pullArrived = true;
    }
    const assigned = p.blockTarget;
    if (assigned && !assigned.down && !assigned.engagedWith && this.t >= assigned.shedImmuneUntil && dist(assigned.pos, hole) < 7) {
      return this.steer(p, add(assigned.pos, scale(norm(sub(hole, assigned.pos)), 0.8)));
    }
    let target: SimPlayer | null = null;
    let best = Infinity;
    for (const d of this.defenders()) {
      if (d.down || d.engagedWith || this.t < d.shedImmuneUntil || d.pos.x < this.los - 3) continue;
      const dd = dist(d.pos, hole);
      if (dd < 7 && dd < best) {
        best = dd;
        target = d;
      }
    }
    p.blockTarget = target;
    if (target) return this.steer(p, add(target.pos, scale(norm(sub(hole, target.pos)), 0.8)));
    const r = this.liveRunner();
    // Nobody at the hole: go find the nearest defender nobody has.
    const seek = this.seekBlock(p, r ?? this.p(this.runSlot), false);
    if (seek) return this.steer(p, add(seek.pos, scale(norm(sub((r ?? this.p(this.runSlot)).pos, seek.pos)), 0.8)));
    return this.steer(p, r ? add(r.pos, vec(3, 0)) : add(hole, vec(2, 0)), 0.8);
  }

  private carrierBehavior(p: SimPlayer): Vec {
    if (p.slot === 'QB' && this.offPlay.type === 'pass' && !this.qbRun) return this.pocketBehavior(p);
    if (p.slot === 'QB' && this.offPlay.type === 'run' && this.handoffT < 0) {
      return this.steer(p, this.meshPoint(), 0.6); // to the mesh point
    }

    // Still behind the line with drawn backfield spots left (a sweep or counter path): keep running them.
    if (this.offPlay.type === 'run' && p.slot === this.runSlot && p.pos.x < this.los - 0.5) {
      const path = this.offPlay.rbPath ?? [];
      while (p.routeIdx < path.length) {
        const spot = vec(this.los + path[p.routeIdx].dx, path[p.routeIdx].y);
        if (dist(p.pos, spot) > 0.8) return this.steer(p, spot, 1, false);
        p.routeIdx++;
        this.pathDoneT = this.t;
      }
    }

    // After a toss he catches it deep: he keeps running his line out toward the hole, as he
    // would have before a handoff, and only picks his gap once he gets up near the line.
    if (this.offPlay.toss && this.offPlay.type === 'run' && p.slot === this.runSlot && p.pos.x < this.los - 1.6 && this.holeY === null) {
      return this.steer(p, vec(this.los - 1, this.offPlay.runLaneY ?? this.field.center), 1, false);
    }

    // At the line: hit the hole picked at the handoff (or once the drawn path is run).
    if (this.offPlay.type === 'run' && p.slot === this.runSlot && p.pos.x < this.los - 0.5 && (this.offPlay.toss || this.t < Math.max(this.handoffT, this.pathDoneT) + 0.4)) {
      // (After a toss he catches it deep, so he keeps heading for his hole until he's across the line.)
      if (this.holeY === null) this.holeY = this.pickHole(p);
      return this.steer(p, vec(this.los + 3, this.holeY));
    }

    // Open field: the runner commits to a path, then re-reads the field a few times a second.
    if (this.t < p.pathUntil) return scale(p.pathDir, p.maxSpeed);
    const options = this.runningLanes(p);
    let best = options[0];
    for (const o of options) if (o.score > best.score) best = o;
    let choice = best;
    if (!this.rng.chance(optimalChance(p.s.offensiveInsight))) {
      // A poor read: the runner doesn't see the traffic. Usually he heads into one of the
      // most crowded lanes, straight at a defender or into the back of his own blocker.
      const forwardish = options.filter((o) => o !== best && o.dir.x > 0.3).sort((a, b) => a.score - b.score);
      const crowded = forwardish.slice(0, Math.max(1, Math.ceil(forwardish.length / 3)));
      choice = this.rng.pick(this.rng.chance(0.85) ? crowded : forwardish.length ? forwardish : options);
    }
    p.pathDir = choice.dir;
    // High-Insight runners re-read the field more often; bad reads take a moment to correct.
    p.pathUntil = this.t + 0.2 + (1 - p01(p.s.offensiveInsight)) * 0.3 + (choice === best ? 0 : 0.15);
    return scale(choice.dir, p.maxSpeed);
  }

  /**
   * Choose a gap: the designed hole, or a cutback/bounce one gap either side.
   * The best gap is the one with the least free traffic; Insight decides how often the back sees it.
   */
  private pickHole(p: SimPlayer): number {
    const lane = this.offPlay.runLaneY ?? this.field.center;
    const gaps = [lane, lane - 2.6, lane + 2.6];
    const score = (y: number) => {
      const spot = vec(this.los + 1, y);
      let danger = y === lane ? -0.6 : 0; // the designed hole is blocked for, so it gets a head start
      for (const d of this.defenders()) {
        const dd = dist(d.pos, spot);
        danger += Math.max(0, 4 - dd) * (d.engagedWith ? 0.35 : 1);
      }
      return -danger;
    };
    const ranked = [...gaps].sort((a, b) => score(b) - score(a));
    if (this.rng.chance(optimalChance(p.s.offensiveInsight))) return ranked[0];
    // A bad read: a worse gap, or straight into the back of one of his own linemen.
    const linemen = this.linemen().map((l) => l.pos.y);
    return this.rng.pick([...ranked.slice(1), ...linemen]);
  }

  /** Score a fan of headings by forward gain vs nearby danger (the "true" value of each path). */
  private runningLanes(p: SimPlayer): { dir: Vec; score: number }[] {
    const threats = this.defenders().filter((d) => this.t >= d.stunnedUntil);
    const out: { dir: Vec; score: number }[] = [];
    for (let deg = -80; deg <= 80; deg += 10) {
      const dir = fromAngle((deg * Math.PI) / 180);
      let score = dir.x * 1.2;
      if (this.offPlay.type === 'run' && p.slot === this.runSlot && p.pos.x < this.los + 2) {
        // Near the line, prefer the chosen gap but cut back if it's clogged.
        const laneY = this.holeY ?? this.offPlay.runLaneY ?? this.field.center;
        score -= Math.abs(p.pos.y + dir.y * 2 - laneY) * 0.08;
      }
      for (const [k, w] of [
        [1.5, 0.55],
        [3, 0.35],
        [5.5, 0.2],
      ] as const) {
        const pt = add(p.pos, scale(dir, k));
        if (pt.y < 0.8 || pt.y > this.field.width - 0.8) score -= 2 * w;
        const tc = k / p.maxSpeed;
        for (const d of threats) {
          const reach = d.maxSpeed * tc + 1.2;
          const danger = Math.max(0, reach - dist(d.pos, pt));
          score -= danger * w * (d.engagedWith ? 0.25 : 1) * 0.55;
        }
        // Teammates' bodies are in the way too (blockers locked up with a defender especially).
        for (const m of this.offense_()) {
          if (m === p) continue;
          score -= Math.max(0, 1.5 - dist(m.pos, pt)) * w * 2;
        }
      }
      out.push({ dir, score });
    }
    return out;
  }

  /** QB slides away from free rushers but stays behind the line. */
  private pocketBehavior(qb: SimPlayer): Vec {
    if (this.scramble) {
      // Escaping: sprint for the spot outside the pocket, bending away from anyone closing in.
      let desired = this.steer(qb, this.scramble.spot, 1, false);
      for (const d of this.defenders()) {
        if (d.engagedWith) continue;
        const off = sub(qb.pos, d.pos);
        const dd = len(off);
        if (dd < 3 && dd > 0.01) desired = add(desired, scale(off, ((3 - dd) / dd) * 2.5));
      }
      return clampLen(desired, qb.maxSpeed);
    }
    const drop = vec(this.los + (this.offPlay.dropDx ?? -5), qb.pos.y);
    if (this.t < (this.offPlay.readStart ?? 1) * 0.9 && qb.pos.x > drop.x + 0.3) return this.steer(qb, drop, 0.85);
    let nearest: SimPlayer | null = null;
    let nd = Infinity;
    for (const d of this.defenders()) {
      if (d.engagedWith) continue;
      const dd = dist(d.pos, qb.pos);
      if (dd < nd) {
        nd = dd;
        nearest = d;
      }
    }
    if (nearest && nd < 4) {
      const away = norm(sub(qb.pos, nearest.pos));
      const spot = add(qb.pos, scale(away, 3));
      spot.x = clamp(spot.x, this.los - 11, this.los - 1.5);
      spot.y = clamp(spot.y, 8, this.field.width - 8);
      return this.steer(qb, spot, 0.5 + 0.4 * p01(qb.s.agility));
    }
    return vec(0, 0);
  }

  private defBehavior(d: SimPlayer): Vec {
    if (this.t < d.stunnedUntil) return vec(0, 0);
    if (d.shedMove) {
      const v = this.shedBehavior(d, d.shedMove);
      if (v) return v;
    }
    const runner = this.liveRunner();
    if (this.offPlay.type === 'run') {
      // Once a defender reads run, everyone attacks the back (blockers permitting).
      if (this.t >= d.readAt || d.assignment?.kind === 'rush') {
        const back = runner ?? this.p(this.runSlot);
        // A bad read: he flows to the wrong side for a moment before he finds the ball.
        if (d.assignment?.kind !== 'rush' && this.t < d.readAt + d.runWrongFor) {
          const lane = this.offPlay.runLaneY ?? this.field.center;
          const going = Math.abs(back.vel.y) > 0.5 ? Math.sign(back.vel.y) : Math.sign(lane - back.pos.y) || 1;
          return this.steer(d, vec(Math.max(this.los + 1, d.pos.x - 1), clamp(back.pos.y - going * 6, 2, this.field.width - 2)), 1, false);
        }
        // Back still behind the line: attack downhill and fill the hole instead of waiting.
        if (back.pos.x < this.los + 1 && d.pos.x > this.los + 1.5) {
          // Where to fill: a smart defender leads the back to the spot he can actually beat him
          // to (so a slow one still gets in front of him); others aim just ahead of him.
          let lead = 0.3;
          if (this.rng.chance(optimalChance(d.s.defensiveInsight))) {
            for (let k = 0.2; k <= 2; k += 0.1) {
              lead = k;
              const spot = vec(this.los + 1, back.pos.y + back.vel.y * k);
              if (dist(d.pos, spot) <= d.maxSpeed * k * 0.85) break;
            }
          }
          const y = clamp(back.pos.y + back.vel.y * lead, 1, this.field.width - 1);
          return this.steer(d, vec(this.los + 1, y), 1, false);
        }
        return this.pursue(d, back);
      }
      if (d.assignment?.kind === 'zone') return this.steer(d, d.start, 0.3);
    }
    if (runner && this.t >= d.reactAt) return this.pursue(d, runner);
    if (this.ball.state === 'air' && this.t >= d.reactAt) {
      const timeLeft = this.ball.arriveT - this.t;
      if (dist(d.pos, this.ball.to) - 1 < d.maxSpeed * (timeLeft + 0.6)) return this.timedArrival(d, this.ball.to, timeLeft);
      const target = this.ball.target;
      if (target) return this.pursue(d, target);
    }

    const a = d.assignment!;
    if (a.kind === 'rush' || (this.qbInPocket() && this.t > 3.5 && a.kind === 'zone' && !a.deep && dist(d.pos, this.p('QB').pos) < 6)) {
      const qb = this.p('QB');
      const ballHolder = this.carrier() ?? qb;
      return this.pursue(d, ballHolder);
    }
    if (a.kind === 'man') return this.manCoverage(d, this.p(a.target));
    return this.zoneCoverage(d, a);
  }

  /**
   * Chase a player by taking an angle: find the earliest moment we could meet
   * them if they keep running the same way. Low-Insight defenders often take
   * a bad angle (under- or over-running the play) and stick with it briefly.
   */
  private pursue(d: SimPlayer, target: SimPlayer): Vec {
    const gap = dist(d.pos, target.pos);
    if (gap < 3.5) {
      // Close: break down and attack the runner's near-future spot.
      return this.steer(d, add(target.pos, scale(target.vel, 0.15 + gap * 0.05)), 1, false);
    }
    let meetT = 2.5;
    for (let t = 0; t <= 2.5; t += 0.1) {
      const future = add(target.pos, scale(target.vel, t));
      if (dist(d.pos, future) <= d.maxSpeed * t + 0.8) {
        meetT = t;
        break;
      }
    }
    if (this.t >= d.chaseUntil) {
      d.chaseLead = this.rng.chance(optimalChance(d.s.defensiveInsight)) ? 1 : this.rng.range(0, 1.6);
      d.chaseUntil = this.t + 0.4;
    }
    const lead = meetT * d.chaseLead;
    return this.steer(d, add(target.pos, scale(target.vel, lead)), 1, false);
  }

  /**
   * When a receiver breaks off their route, the defender decides whether to
   * trust it. Low Defensive Insight defenders often bite and keep running the
   * old way for a moment.
   */
  private bitOnCut(d: SimPlayer, target: SimPlayer): Vec | null {
    if (target.cutAt > d.cutHandled) {
      d.cutHandled = target.cutAt;
      if (!this.rng.chance(optimalChance(d.s.defensiveInsight))) {
        d.fooledUntil = this.t + 0.5;
        d.fooledVel = d.vel;
      }
    }
    return this.t < d.fooledUntil ? d.fooledVel : null;
  }

  private manCoverage(d: SimPlayer, target: SimPlayer): Vec {
    const fooled = this.bitOnCut(d, target);
    if (fooled) return fooled;
    const react = this.reaction(d) * 0.75;
    const seen = this.pastAt(target, react);
    const seenVel = this.velAt(target, react);
    // Stay slightly over the top and with inside leverage (take away the slant).
    const inside = target.pos.y < this.field.center ? 0.6 : -0.6;
    let spot = add(add(seen, scale(seenVel, react + 0.25)), vec(0.6, inside));
    // Reading the route: high Defensive Insight defenders recognise the route and play
    // where the receiver is going, not just where he has been.
    if (this.isRouteRunner(target)) {
      const read = add(this.predictOnRoute(target, 0.35), vec(0.6, inside));
      spot = lerp(spot, read, ROUTE_READ * p01(d.s.defensiveInsight));
    }
    // Off coverage: hold your depth rather than come up to meet the receiver, then turn
    // and run with him once he closes to within ~6 yards. Once he's deep, stay on top of him.
    const cushion = d.pos.x - seen.x;
    if (cushion > 6) spot.x = Math.max(spot.x, d.pos.x);
    else if (seen.x - this.los > 7) spot.x = Math.max(spot.x, seen.x + 1.5); // deep: stay on top
    // Shadow him a step off his body rather than run through him (that's a collision).
    const off = sub(spot, target.pos);
    const room = touch(d, target) + 0.2;
    if (len(off) < room) spot = add(target.pos, scale(len(off) > 1e-3 ? norm(off) : norm(vec(0.6, inside)), room));
    return this.hipTurn(d, target, this.track(d, spot, seenVel));
  }

  /**
   * A man defender starts facing the QB and backpedals. To run with a receiver going deep he
   * has to flip his hips, which takes a moment (quicker for agile defenders). High Defensive
   * Insight defenders see the vertical release coming and flip earlier.
   */
  private hipTurn(d: SimPlayer, target: SimPlayer, desired: Vec): Vec {
    if (this.t >= d.hipsTurnedAt) return desired;
    if (d.hipsTurnedAt === Infinity) {
      const cushion = d.pos.x - target.pos.x;
      const trigger = 0.5 + 2 * p01(d.s.defensiveInsight);
      if (cushion < trigger || target.pos.x - this.los > 8) d.hipsTurnedAt = this.t + HIP_TURN * (1.3 - 0.8 * p01(d.s.agility));
    }
    // Backpedalling (or mid-turn): he gives no ground toward the line and can't get depth at full speed yet.
    const back = d.maxSpeed * BACKPEDAL;
    return vec(clamp(desired.x, 0, back), desired.y);
  }

  private zoneCoverage(d: SimPlayer, a: Extract<DefAssignment, { kind: 'zone' }>): Vec {
    const home = vec(this.los + a.dx, a.y);
    if (this.t < d.readAt && !a.deep) return this.steer(d, d.start, 0.3); // read step before dropping
    const react = this.reaction(d);
    const threats: { r: SimPlayer; score: number }[] = [];
    for (const r of this.offense_()) {
      if (!this.isRouteRunner(r) && !(this.offPlay.type === 'run' && r.slot === this.runSlot)) continue;
      const seen = this.pastAt(r, react);
      if (dist(seen, home) > a.radius * 1.25) continue;
      threats.push({ r, score: a.deep ? seen.x : -dist(seen, home) });
    }
    // Which receiver to cover is a decision: Defensive Insight sets how often it's the right one.
    if (this.t >= d.zoneUntil || !threats.some((x) => x.r === d.zoneThreat)) {
      threats.sort((x, y) => y.score - x.score);
      d.zoneThreat = threats.length === 0 ? null : threats.length === 1 || this.rng.chance(optimalChance(d.s.defensiveInsight)) ? threats[0].r : this.rng.pick(threats.slice(1)).r;
      d.zoneUntil = this.t + 0.4;
    }
    const threat = d.zoneThreat;
    if (threat) {
      const fooled = this.bitOnCut(d, threat);
      if (fooled) return fooled;
    }
    if (!threat) return this.steer(d, home, 0.9);
    const seen = this.pastAt(threat, react);
    const seenVel = this.velAt(threat, react);
    let spot = add(seen, scale(seenVel, react + 0.3));
    if (a.deep) {
      // Deep defenders stay deeper than the deepest threat, however far they go.
      spot = vec(Math.max(spot.x + 2.5, home.x - 4), clamp(spot.y, home.y - a.radius, home.y + a.radius));
    } else {
      spot = add(home, clampLen(sub(spot, home), a.radius));
    }
    return this.track(d, spot, seenVel);
  }

  // ------------------------------------------------------------- blocking

  /** Players are solid: push apart any two bodies that overlap (except a blocker and his man). */
  private separateBodies() {
    // A few passes so a player squeezed between two others can't end up inside either.
    for (let pass = 0; pass < 4; pass++) this.separateOnce(pass === 0);
  }

  private separateOnce(first: boolean) {
    const ps = this.players;
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i];
        const b = ps[j];
        if (a.engagedWith === b) continue;
        // A player knocked flat is on the ground: others run over and around him.
        if (a.down || b.down) continue;
        const c = this.carrier();
        // QB and back are allowed to overlap for the handoff exchange.
        const exchanging = this.offPlay.type === 'run' && (this.handoffT < 0 || this.t < this.handoffT + 0.6);
        const rs = this.runSlot;
        if (exchanging && ((a.slot === 'QB' && b.slot === rs) || (a.slot === rs && b.slot === 'QB'))) continue;
        const minGap = touch(a, b);
        const d = sub(b.pos, a.pos);
        const l = len(d);
        if (l >= minGap) continue;
        const n = l > 1e-6 ? scale(d, 1 / l) : vec(0, 1);
        // Running into a teammate knocks the ball carrier off stride.
        if (first && (a === c || b === c) && a.side === b.side) {
          const runner = a === c ? a : b;
          if (this.t >= runner.slowUntil + 0.5) {
            this.log(`${this.label(runner)} runs into ${this.label(a === c ? b : a)}`);
            runner.slowUntil = this.t + 0.5;
            runner.vel = scale(runner.vel, 0.35); // loses his momentum
          }
        }
        if (first) this.bump(a, b, n);
        const push = (minGap - l) / 2;
        // Engaged players are anchored in their block, so the free player gives way.
        const wa = a.engagedWith ? 0 : b.engagedWith ? 2 : 1;
        const wb = 2 - wa;
        a.pos = sub(a.pos, scale(n, push * wa));
        b.pos = add(b.pos, scale(n, push * wb));
      }
    }
  }

  /**
   * Two bodies run into each other: they stop closing on each other (the heavier, stronger
   * one gives up less), and a real hit costs both of them speed and a stumble, so nobody
   * slides around a man at full speed. A blocker meeting a defender is a block, not a bump,
   * and someone locked in a block is anchored.
   */
  private bump(a: SimPlayer, b: SimPlayer, n: Vec) {
    if ((this.isBlocker(a) && b.side === 'def' && !b.engagedWith) || (this.isBlocker(b) && a.side === 'def' && !a.engagedWith)) return;
    // Blockers working past each other (pulls, climbs, drawn blocks) move as a unit.
    const c = this.carrier();
    if (a.side === 'off' && b.side === 'off' && a !== c && b !== c) return;
    // A pressed receiver getting off the line: the jam at the snap already covers that contact.
    const covers = (d: SimPlayer, r: SimPlayer) => d.assignment?.kind === 'man' && d.assignment.target === r.slot;
    if (this.t < 1.2 && (covers(a, b) || covers(b, a))) return;
    const closing = -dot(sub(b.vel, a.vel), n); // yards/s they're coming together
    if (closing < 0.5) return;
    const mass = (p: SimPlayer) => (p.engagedWith ? 1e6 : 0.6 + p01(p.s.strength));
    const ma = mass(a);
    const mb = mass(b);
    const j = closing / (1 / ma + 1 / mb);
    a.vel = sub(a.vel, scale(n, j / ma));
    b.vel = add(b.vel, scale(n, j / mb));
    // A hard hit knocks both off stride; the lighter man takes more of it. (Bodies meeting at
    // the catch point while the ball is in the air are a contested catch, played out there.)
    if (closing < 2) return;
    if (this.ball.state === 'air' && (a === this.ball.target || b === this.ball.target)) return;
    for (const [p, share] of [
      [a, mb / (ma + mb)],
      [b, ma / (ma + mb)],
    ] as const) {
      if (p.engagedWith) continue;
      const loss = clamp((closing - 1.5) * 0.08 * share * 2, 0, 0.5);
      p.vel = scale(p.vel, 1 - loss);
      p.slowUntil = Math.max(p.slowUntil, this.t + clamp(closing * 0.04 * share * 2, 0.1, 0.35));
    }
  }

  private startEngagements() {
    const run = this.runMode();
    for (const b of this.players) {
      if (!this.isBlocker(b) || b.engagedWith || this.t < b.stunnedUntil) continue;
      // A pulling lineman slips past the line and only blocks once he gets to the hole.
      if (this.offPlay.type === 'run' && !b.pullArrived && this.offPlay.pullers?.includes(b.slot as OffSlot)) continue;
      // A drawn block runs his whole line before he blocks anyone.
      const path = this.blockPath(b);
      for (const d of this.defenders()) {
        if (d.down || d.engagedWith || d.shedMove || this.t < d.shedImmuneUntil) continue;
        if (b.beatenBy === d && this.t < b.beatenUntil) continue;
        if (!run && !this.isRusher(d) && !(b.pullArrived && this.downfieldBlock(b))) continue;
        if (!this.onBlockSide(b, d)) continue;
        // On his way he takes on anyone standing in his path (ahead of him on the line he's
        // running) that nobody else has; at the end he takes on whoever he can reach.
        // A man a teammate is assigned to is left to him: he slips by on his way.
        if (
          path &&
          !b.pullArrived &&
          (dot(norm(sub(d.pos, b.pos)), this.pathLeg(b, path)) < 0.5 || this.players.some((o) => o !== b && o.blockTarget === d && this.isBlocker(o)))
        )
          continue;
        // In pass pro a blocker stays on his man rather than grabbing whoever is closest.
        const mine = b.blockTarget;
        if (!run && !path && mine && d !== mine && !mine.engagedWith && this.isRusher(mine)) continue;
        if (dist(b.pos, d.pos) < 1.1 + wider(b, d)) {
          if (path) b.pullArrived = true; // blocked someone in his way: that's his block now
          b.engagedWith = d;
          d.engagedWith = b;
          d.engagedAt = this.t;
          // A beat to get his hands set before his first move.
          d.shedTries = 0;
          d.push = null;
          d.nextShedAt = this.t + shedInterval(d.s, b.s, run) * 0.5;
          b.vel = vec(0, 0);
          d.vel = vec(0, 0); // stood up at contact
          break;
        }
      }
    }
  }

  private resolveEngagements() {
    const run = this.runMode();
    const c = this.carrier();
    for (const d of this.defenders()) {
      const b = d.engagedWith;
      if (!b) continue;
      // Once the ball carrier is past him, the defender just peels off and chases.
      if (c && (c !== this.p('QB') || this.qbRun || this.qbKeeps()) && c.pos.x > d.pos.x + 1 && this.rng.chance(1 - Math.exp(-3 * this.dt))) {
        this.release(d, b, 0.2);
        continue;
      }
      if (this.t >= d.nextShedAt && this.shedAttempt(d, b)) continue;
      const goal = run ? this.liveRunner() ?? this.p(this.runSlot) : c ?? this.p('QB');
      const dir = norm(sub(goal.pos, d.pos));
      // A test of strength in surges: every half second or so one of them wins the leverage
      // and moves the pair his way, the blocker driving the man where he wants him (downfield
      // or the drawn way on runs; wide of the QB and back toward the line in pass pro) and
      // the defender driving toward the ball. Ties barely move.
      if (!d.push || this.t >= d.push.until) {
        // On runs it's nearly all Strength (Block is what keeps the defender from getting off it).
        const str = run ? RUN_PUSH_STRENGTH : 0.5;
        const blockerPower = b.s.blocking * (1 - str) + b.s.strength * str;
        const defPower = d.s.blockShedding * (1 - str) + d.s.strength * str;
        // Run blockers are the ones firing off the ball, so they start with the leverage.
        const margin = (blockerPower - defPower) / (run ? RUN_PUSH_SCALE : 25) + (run ? RUN_FIREOFF : 0) + this.rng.normal(0, 0.8);
        let blockerDir: Vec;
        if (run) blockerDir = this.driveDir(b);
        else {
          const qb = this.p('QB');
          const wide = Math.sign(d.pos.y - qb.pos.y) || 1;
          blockerDir = norm(vec(0.6, 0.8 * wide));
        }
        d.push = {
          dir: margin > 0 ? blockerDir : dir,
          // (On runs a defender winning a surge is mostly holding his gap: he gains less ground.)
          speed: Math.min(run ? RUN_PUSH_MAX : PUSH_MAX, 0.3 + 0.9 * Math.abs(margin)) * (run && margin <= 0 ? 0.5 : 1),
          until: this.t + this.rng.range(0.35, 0.7),
          blockerWon: margin > 0,
        };
      }
      // The pair eases into each surge rather than jerking.
      d.vel = add(d.vel, clampLen(sub(scale(d.push.dir, d.push.speed), d.vel), (run ? 16 : 10) * this.dt));
      d.pos = add(d.pos, scale(d.vel, this.dt));
      b.vel = d.vel;
      // Pass pro: blocker sits between rusher and QB. Run blocking: blocker is square in
      // front of the defender (offense side), or behind him the way a drawn block drives him,
      // and moves with him as he drives him. He works around to that side over a few ticks
      // rather than jumping there.
      const want = run ? (this.blockPath(b) ? scale(this.driveDir(b), -1) : vec(-1, 0)) : dir;
      const cur = sub(b.pos, d.pos);
      const curDir = len(cur) > 1e-3 ? norm(cur) : want;
      let side = add(curDir, scale(sub(want, curDir), Math.min(1, 5 * this.dt)));
      if (len(side) < 0.2) side = add(curDir, vec(-curDir.y, curDir.x)); // directly opposite: go around one way
      b.pos = add(d.pos, scale(norm(side), 0.9));
    }
  }

  /**
   * An engaged defender makes a move to get off the block: slip by on his left, slip by on
   * his right, or push straight through the blocker. Defensive Insight picks the right
   * move (usually the side toward the ball, or a bull rush on a weaker blocker). The move
   * is rolled against the blocker's Block and Strength. A win puts the defender past the
   * blocker; a loss means he has to reset before trying again.
   */
  private shedAttempt(d: SimPlayer, b: SimPlayer, chosen?: 'left' | 'right' | 'bull'): boolean {
    const run = this.runMode();
    const c = this.carrier();
    const goal = run ? this.liveRunner() ?? this.p(this.runSlot) : c ?? this.p('QB');
    const toGoal = norm(sub(goal.pos, d.pos));
    // Facing the offense, "left" and "right" are the two sides of the blocker.
    const facing = vec(-1, 0);
    const leftDir = vec(0, -1);
    const lateral = goal.pos.y - d.pos.y;
    const inTrenches = isOffensiveLine(b.slot);
    const base = !run ? SHED_PASS : inTrenches ? SHED_RUN : SHED_SPACE;
    const runnerNear = !!c && !(this.offPlay.type === 'run' && c.slot === 'QB' && !this.qbKeeps()) && dist(c.pos, d.pos) < 2.5;

    const sideSkill = d.s.blockShedding * 0.6 + d.s.agility * 0.4;
    const bullSkill = d.s.blockShedding * 0.6 + d.s.strength * 0.4;
    // On runs the Block rating is what keeps him from getting past; Strength decides the push.
    const sideBlock = run ? RUN_HOLD_SIDE : 0.7;
    const bullBlock = run ? RUN_HOLD_BULL : 0.4;
    const sideHold = b.s.blocking * sideBlock + b.s.strength * (1 - sideBlock);
    const bullHold = b.s.blocking * bullBlock + b.s.strength * (1 - bullBlock);
    const towardBall = (side: -1 | 1) => (Math.abs(lateral) < 0.6 ? 1 : Math.sign(lateral) === side ? 1.3 : 0.7);
    const moves = [
      { name: 'left' as const, gap: sideSkill - sideHold, p: base * Math.exp((sideSkill - sideHold) / SHED_EDGE) * towardBall(-1) },
      { name: 'right' as const, gap: sideSkill - sideHold, p: base * Math.exp((sideSkill - sideHold) / SHED_EDGE) * towardBall(1) },
      { name: 'bull' as const, gap: bullSkill - bullHold, p: base * Math.exp((bullSkill - bullHold) / SHED_EDGE) },
    ];
    // The longer he's been held up, the likelier the next move works: by the fourth try it
    // almost always does.
    const ramp = SHED_RAMP[Math.min(d.shedTries, SHED_RAMP.length - 1)];
    d.shedTries++;
    for (const m of moves) {
      const first = clamp(m.p * (runnerNear ? 2 : 1), 0.02, SHED_FIRST_MAX);
      m.p = first + (SHED_SURE - first) * ramp;
    }
    moves.sort((x, y) => y.p - x.p);
    const mine = chosen && moves.find((m) => m.name === chosen);
    const move = mine || (this.rng.chance(optimalChance(d.s.defensiveInsight)) ? moves[0] : this.rng.pick(moves.slice(1)));

    const won = this.rng.chance(mine ? Math.min(SHED_SURE, move.p * 1.5) : move.p);
    d.shedTry = { move: move.name, won };
    if (!won) {
      // Stuffed: reset hands before the next move. Agile defenders reset faster.
      d.nextShedAt = this.t + shedInterval(d.s, b.s, run);
      return false;
    }
    // Won the rep: he still has to get past the blocker's body. He works around him on the
    // side he chose, or (bull rush) drives him backward and then throws him aside.
    const lat = move.name === 'left' ? leftDir : move.name === 'right' ? scale(leftDir, -1) : vec(0, Math.sign(lateral) || 1);
    // Go around perpendicular to where he's headed, on the chosen side.
    let side = sub(lat, scale(toGoal, lat.x * toGoal.x + lat.y * toGoal.y));
    if (len(side) < 0.2) side = vec(-toGoal.y, toGoal.x);
    side = norm(side);
    const bull = move.name === 'bull';
    // How long the beaten blocker stumbles off the way he's thrown: longer the more he's outclassed.
    const stagger = clamp(move.gap / 60, 0, 0.6);
    d.shedMove = {
      blocker: b,
      stagger,
      kind: move.name,
      side,
      past: toGoal,
      driveUntil: bull ? this.t + 0.3 + (1 - p01(d.s.strength)) * 0.15 : this.t,
      until: this.t + 1.5,
    };
    // The more he outclasses the blocker, the longer the blocker is left grabbing air (up to
    // another 0.6 s), and a beaten blocker can't just slide back in front of the man who beat him.
    this.release(d, b, (bull ? 0.6 : 0.5) + clamp(move.gap / 50, 0, 0.6));
    b.beatenBy = d;
    b.beatenUntil = this.t + BEATEN_FOR * clamp(move.gap / 25, 0, 1);
    // The first step of the move: a rip/swim to the side, or a lunge into the blocker's chest.
    d.vel = bull ? scale(toGoal, 3) : add(scale(side, 3 + p01(d.s.agility) * 2), scale(toGoal, 1));
    if (!bull) {
      // The blocker is turned the wrong way, stumbling off the way the rusher threw him.
      b.vel = scale(side, -(1.5 + clamp(move.gap / 25, 0, 1.5)));
      b.staggerUntil = this.t + stagger;
    }
    if (this.qbInPocket() || (c && dist(c.pos, d.pos) < 5)) {
      const how = move.name === 'bull' ? `bull-rushes through ${this.label(b)}` : `slips past ${this.label(b)} on the ${move.name}`;
      this.log(`${this.label(d)} ${how}`);
    }
    return true;
  }

  private release(d: SimPlayer, b: SimPlayer, stun: number) {
    d.engagedWith = null;
    b.engagedWith = null;
    d.push = null;
    b.stunnedUntil = this.t + stun;
    d.shedImmuneUntil = this.t + 0.5;
  }

  /**
   * Desired velocity for a defender working past the blocker he just beat. Returns null
   * once he's clear, so his normal behavior takes over.
   */
  private shedBehavior(d: SimPlayer, m: ShedMove): Vec | null {
    const b = m.blocker;
    const rel = sub(d.pos, b.pos);
    const along = rel.x * m.past.x + rel.y * m.past.y;
    const lat = rel.x * m.side.x + rel.y * m.side.y;
    if (along > 0.5 || this.t > m.until) {
      d.shedMove = null;
      return null;
    }
    if (this.t < m.driveUntil) return scale(m.past, 4); // walking the blocker back
    // Once the blocker is no longer between him and the ball (thrown aside, or already
    // beside him), he's through: straight on to the ball, no extra loop around the blocker.
    if (along > -0.3 || Math.abs(lat) > touch(b, d) + 0.1) {
      d.shedMove = null;
      return null;
    }
    const speed = d.maxSpeed * (0.8 + 0.2 * p01(d.s.agility));
    // First get his shoulder beside the blocker, then turn the corner past his hip.
    const target =
      lat < 0.85
        ? add(b.pos, add(scale(m.side, 1.2), scale(m.past, Math.max(-0.2, along + 0.3))))
        : add(b.pos, add(scale(m.side, 1.0), scale(m.past, 1.5)));
    return this.steer(d, target, speed / d.maxSpeed, false);
  }

  /**
   * Bull rush: while the defender drives, the beaten blocker is pushed back in front of him.
   * When the drive ends he's tossed off to the far side and the defender comes off the other way.
   */
  private driveBlockers() {
    for (const d of this.defenders()) {
      const m = d.shedMove;
      if (!m || m.kind !== 'bull') continue;
      const b = m.blocker;
      if (this.t >= m.driveUntil) continue;
      // He stays in front of the rusher, swinging around to square up with him over a few ticks.
      const cur = sub(b.pos, d.pos);
      const curDir = len(cur) > 1e-3 ? norm(cur) : m.past;
      const swing = add(curDir, scale(sub(m.past, curDir), Math.min(1, 5 * this.dt)));
      const pushed = add(d.pos, scale(len(swing) > 0.2 ? norm(swing) : curDir, touch(b, d)));
      // Driven back into someone else: the drive stalls there.
      const stalled = this.players.some((o) => o !== b && o !== d && dist(o.pos, pushed) < touch(o, b));
      if (!stalled) {
        b.pos = pushed;
        b.vel = d.vel;
        b.stunnedUntil = Math.max(b.stunnedUntil, this.t + 0.3);
      }
      if (stalled || this.t + this.dt >= m.driveUntil) {
        // Drive over: the blocker is thrown off to one side and the defender comes off the other.
        m.driveUntil = this.t;
        b.vel = add(scale(m.side, -2.5), scale(m.past, 0.5));
        b.staggerUntil = this.t + m.stagger;
      }
    }
  }

  // ------------------------------------------------------------- ball

  private updateBall() {
    const b = this.ball;
    if (b.state !== 'air') return;
    const f = (this.t - b.launchT) / (b.arriveT - b.launchT);
    if (b.pitch) {
      if (f >= 1) this.resolvePitch();
      return;
    }
    if (f >= 1) return this.resolveCatch();
    if (f < 0.12 || f > 0.92) return;
    const ground = lerp(b.from, b.to, f);
    if (this.ballHeight(f) > 2.9) return;
    for (const d of this.defenders()) {
      const up = this.controlled(d)?.ballPlay;
      if (d.tipChecked || (d.engagedWith && up !== 'swat') || dist(d.pos, ground) > (up === 'swat' || up === 'pick' ? 1.5 : 0.9)) continue;
      d.tipChecked = true;
      const roll = this.rng.next();
      const pInt = (0.06 + p01(d.s.catching) * 0.14) * (up === 'swat' ? 0 : up === 'pick' ? 2 : 1);
      const pBat = up === 'swat' ? 0.85 : 0.3 + p01(d.s.coverage) * 0.25;
      if (roll < pInt) {
        this.credits.interceptor = d.slot as DefSlot;
        this.log(`${this.label(d)} jumps the lane: INTERCEPTION`);
        return this.finish('interception', 0, d.pos);
      }
      if (roll < pInt + pBat) {
        this.credits.passDefended = d.slot as DefSlot;
        this.log(`${this.label(d)} bats the pass down`);
        return this.finish('incomplete', 0);
      }
    }
  }

  private resolveCatch() {
    const spot = this.ball.to;
    const closest = (list: SimPlayer[]) => {
      let best: SimPlayer | null = null;
      let bd = Infinity;
      for (const p of list) {
        const dd = dist(p.pos, spot);
        if (dd < bd) {
          bd = dd;
          best = p;
        }
      }
      return { p: best, d: bd };
    };
    const receivers = this.offense_().filter((p) => p.slot !== 'QB' && !this.isBlocker(p));
    const { p: r, d: rd } = closest(receivers);
    const { p: d, d: dd } = closest(this.defenders().filter((x) => !x.engagedWith));

    if (spot.y < 0 || spot.y > this.field.width || spot.x > this.field.length + this.field.endZone) {
      this.log('Pass sails out of bounds');
      return this.finish('incomplete', 0);
    }

    const defPlay = d && this.controlled(d)?.ballPlay;
    const recPlay = r && this.controlled(r)?.ballPlay;
    const intR = d ? 1.4 + reachOf(d) + (defPlay === 'pick' ? 0.3 : 0) : 0; // a wider defender gets his hands on more balls
    if (d && dd < intR) {
      const position = (intR - dd) / intR;
      const pInt = position * (0.06 + 0.3 * p01(d.s.catching)) * (dd < rd ? 1 : 0.35) * (defPlay === 'pick' ? 2 : defPlay === 'swat' ? 0 : 1);
      if (this.rng.chance(pInt)) {
        this.credits.interceptor = d.slot as DefSlot;
        this.log(`${this.label(d)} INTERCEPTS the pass`);
        return this.finish('interception', 0, spot);
      }
    }
    const contest = d ? CONTEST + reachOf(d) : CONTEST;
    if (r && rd < 1.6 + reachOf(r)) {
      // Nobody near him: a routine catch that even a poor-handed player almost always makes.
      // With a defender closing, his hands matter much more.
      const open = d ? clamp((dd - contest) / 2.5, 0, 1) : 1;
      const hands = p01(r.s.catching);
      // An off-target ball makes him adjust and reach (behind him, at his feet, over his head).
      // Longer flights give him more time to track it and adjust, and with nobody around he
      // can take his time and adjust far more easily than with a man on him.
      const flight = this.ball.arriveT - this.ball.launchT;
      const unhurried = 1 - 0.6 * open;
      let pCatch = lerp1(0.6 + 0.38 * hands, 0.92 + 0.07 * hands, open) - Math.max(0, rd - 0.5 - reachOf(r)) * 0.35 * unhurried;
      pCatch -= Math.min(0.45, (Math.max(0, (this.ball.miss ?? 0) - 0.5) * 0.4 * unhurried) / (1 + flight));
      // A defender in tight contests the catch; the closer and better in coverage, the harder it is.
      if (d && dd < contest) pCatch -= ((contest - dd) / contest) * (0.05 + 0.6 * p01(d.s.coverage)) * (dd < rd ? 1.2 : 0.85);
      const tight = !!d && dd < contest;
      if (recPlay === 'aggressive') pCatch += tight ? 0.14 : -0.04;
      else if (recPlay === 'possession') pCatch += 0.08;
      else if (recPlay === 'rac') pCatch -= tight ? 0.12 : 0.03;
      if (defPlay === 'swat' && tight) pCatch -= 0.3;
      else if (defPlay === 'pick' && tight) pCatch += 0.08; // he went for the ball and missed it
      pCatch = clamp(pCatch, 0.03, 0.97);
      if (this.rng.chance(pCatch)) {
        r.pos = vec((r.pos.x + spot.x) / 2, (r.pos.y + spot.y) / 2);
        // Securing the catch costs speed, more so in traffic.
        const contested = !!d && dd < 2.5;
        r.vel = scale(r.vel, recPlay === 'rac' ? (contested ? 0.65 : 0.92) : recPlay === 'possession' ? 0.25 : recPlay === 'aggressive' ? 0.35 : contested ? 0.4 : 0.65);
        r.slowUntil = this.t + (contested ? 0.35 : 0.2);
        this.ball = { ...this.ball, state: 'held', carrier: r };
        this.passCompleted = true;
        this.credits.receiver = r.slot as OffSlot;
        this.log(`${this.label(r)} makes the catch${d && dd < 1.6 ? ' in traffic' : ''}`);
        if (r.pos.x >= this.field.length) return this.finish('complete', this.field.length - this.los);
        for (const x of this.defenders()) x.reactAt = Math.min(x.reactAt, this.t + 0.15);
        return;
      }
      if (d && dd < 1.6) this.credits.passDefended = d.slot as DefSlot;
      this.log(d && dd < 1.6 ? `Pass broken up by ${this.label(d)}` : `${this.label(r)} drops it`);
      return this.finish('incomplete', 0);
    }
    this.log(`Pass falls incomplete, nobody there`);
    this.finish('incomplete', 0);
  }

  // ------------------------------------------------------------- tackling

  private checkTackles() {
    const c = this.carrier();
    if (!c) return;
    for (const d of this.defenders()) {
      if (this.t < d.stunnedUntil) continue;
      const gap = dist(d.pos, c.pos);
      if (d.engagedWith) {
        // A blocked defender can reach out for an arm tackle as the runner squeezes by. Only a
        // strong man who is also a good tackler has any chance; everyone else can't slow him down.
        if (gap > 1.0 + wider(d, c) || d.armTackleTried) continue;
        d.armTackleTried = true;
        const chance = armTackleChance(d.s, c.s);
        if (chance <= 0) continue;
        c.slowUntil = this.t + 0.1;
        if (this.rng.chance(chance)) return this.tackled(c, d);
        continue;
      }
      if (gap > this.tackleRange(d, c) + wider(d, c)) continue;
      this.contact(c, d, gap);
      if (this.result) return;
    }
  }

  /**
   * A free defender gets to the ball carrier. The runner either jukes (agility) or tries
   * to run through him (strength), and the defender's tackling decides if it works. The
   * angle matters: a defender flying in head-on or from the side can be juked, a runner
   * with a head of steam can run through an arm tackle, and nobody jukes a man chasing
   * from behind.
   */
  private contact(c: SimPlayer, d: SimPlayer, gap: number) {
    const speed = len(c.vel);
    const runDir = speed > 1 ? scale(c.vel, 1 / speed) : vec(1, 0);
    const toD = norm(sub(d.pos, c.pos));
    const front = runDir.x * toD.x + runDir.y * toD.y; // 1 = right in front, -1 = from behind
    const side = Math.sqrt(Math.max(0, 1 - front * front));
    const closing = clamp((d.vel.x * -toD.x + d.vel.y * -toD.y) / d.maxSpeed, 0, 1); // how hard he's flying in
    const momentum = clamp(speed / c.maxSpeed, 0, 1);

    // Juke: best against a defender closing fast from the front or side (he over-commits).
    const mirror = d.s.tackling * 0.7 + d.s.agility * 0.3;
    const jukeAngle = front < -0.3 ? 0 : 0.5 + 0.5 * Math.max(side, front);
    const pJuke = jukeAngle === 0 ? 0 : (0.08 + (c.s.agility - mirror) / 70 + 0.12 * closing) * jukeAngle * (0.6 + 0.4 * momentum);
    // Break: a strong runner with momentum runs through hits, arm tackles from the side or
    // behind are easier to shed, and a big hit head-on is the hardest to survive.
    const hit = d.s.tackling * 0.6 + d.s.strength * 0.4 + 12 * closing * Math.max(0, front);
    const pBreak = 0.03 + (c.s.strength + 8 * momentum - hit) / 110 + (front < 0 ? 0.06 : 0.04 * side);
    // A much stronger runner trucks a weak tackler: far better odds, and help counts for less.
    // (Runners only: a passer in the pocket isn't lowering his shoulder.)
    const truck = this.sackable(c) ? 0 : truckPower(c.s, d.s);

    // Help from nearby defenders and a long dive both change the odds.
    let help = 0;
    for (const o of this.defenders()) if (o !== d && !o.down && !o.engagedWith && dist(o.pos, c.pos) < 2.5) help += 0.05;
    const reach = Math.max(0, gap - 1.3) * 0.15;
    // QBs in the pocket are slippery to bring down cleanly (they can twist away and still throw).
    const pocket = this.sackable(c) && !this.scramble ? 0.15 : 0;
    const odds = (p: number) => clamp(p - help + reach + pocket, 0.02, 0.7);
    const breakOdds = clamp(pBreak + TRUCK_BONUS * truck - help * (1 - 0.5 * truck) + reach + pocket, 0.02, 0.7 + TRUCK_MAX * truck);

    if (this.controlled(c) || this.controlled(d)) return this.liveContact(c, d, { juke: odds(pJuke), break: breakOdds, truck, front, closing });

    // Picking the right move is a decision: Offensive Insight sets how often it's the better one.
    const better = odds(pJuke) >= breakOdds ? 'juke' : 'break';
    // (Lowering his shoulder on a man he overpowers takes no great read.)
    const read = optimalChance(c.s.offensiveInsight);
    const move = this.rng.chance(better === 'break' ? read + (1 - read) * 0.6 * truck : read) ? better : better === 'juke' ? 'break' : 'juke';
    const pEscape = move === 'juke' ? odds(pJuke) : breakOdds;
    if (!this.rng.chance(pEscape)) return this.tackled(c, d, move);
    this.escaped(c, d, move, truck);
  }

  /** The runner beat this tackler. */
  private escaped(c: SimPlayer, d: SimPlayer, move: 'juke' | 'break', truck: number, text?: string) {
    this.brokenTackles++;
    if (c.slot === 'QB') this.pressureNoticed = true; // he definitely feels it now
    if (move === 'juke') {
      // The defender whiffs and needs a moment to turn around; the runner barely slows.
      d.stunnedUntil = this.t + 0.6;
      d.vel = scale(d.vel, 0.3);
      c.slowUntil = this.t + 0.12;
      this.log(text ?? `${this.label(c)} jukes ${this.label(d)}`);
    } else {
      // Running through contact costs the runner some speed (less when he runs the man over), and
      // the tackler is knocked flat on his back: he's out of the rest of the play.
      d.stunnedUntil = Infinity;
      d.down = true;
      d.vel = vec(0, 0);
      c.vel = scale(c.vel, 0.7 + 0.15 * truck);
      c.slowUntil = this.t + 0.3 - 0.15 * truck;
      this.log(`${this.label(c)} runs through ${this.label(d)}'s tackle`);
    }
  }

  private tackled(c: SimPlayer, d: SimPlayer, tried?: 'juke' | 'break', looseness = 1) {
    const sack = this.sackable(c);
    if (!sack) {
      const pFumble = 0.012 * (1.8 - p01(c.s.carrying)) * (0.5 + p01(d.s.strength)) * looseness;
      if (this.rng.chance(pFumble)) {
        const lost = this.rng.chance(0.5);
        this.credits.fumbler = c.slot as OffSlot;
        if (lost) this.credits.forcedBy = d.slot as DefSlot;
        this.log(`${this.label(c)} FUMBLES, ${lost ? 'defense recovers' : 'offense falls on it'}`);
        if (lost) return this.finish('fumble', c.pos.x - this.los);
      }
    }
    // Runners moving downhill fall forward; stronger runners carry tacklers further.
    const fall = c.vel.x > 2 ? clamp(0.8 + (c.s.strength - d.s.strength) / 60, 0.2, 2) : 0;
    const endX = c.pos.x + fall;
    if (sack) {
      this.credits.sacker = d.slot as DefSlot;
      this.log(`SACK by ${this.label(d)}${tried === 'juke' ? ' (QB tried to spin away)' : ''}`);
      return this.finish('sack', endX - this.los);
    }
    const how = tried === 'juke' ? ' after a juke attempt' : tried === 'break' ? ' trying to run through him' : '';
    this.credits.tackler = d.slot as DefSlot;
    this.log(`${this.label(c)} tackled by ${this.label(d)}${how}`);
    this.finish(this.passCompleted ? 'complete' : 'run', Math.min(endX, this.field.length) - this.los);
  }

  private checkBoundaries() {
    const c = this.carrier();
    if (!c) return;
    if (c.pos.x >= this.field.length) {
      this.log(`TOUCHDOWN ${this.label(c)}!`);
      return this.finish(this.passCompleted ? 'complete' : 'run', this.field.length - this.los);
    }
    // (Only a person would run out the back of his own end zone.)
    if (c.pos.y < 0 || c.pos.y > this.field.width || (this.controlled(c) && c.pos.x < -this.field.endZone)) {
      this.log(`${this.label(c)} pushed out of bounds`);
      const kind: ResultKind = this.sackable(c) ? 'sack' : this.passCompleted ? 'complete' : 'run';
      return this.finish(kind, c.pos.x - this.los);
    }
  }

  private endTimeout() {
    const c = this.carrier();
    this.log('Whistle (play ran too long)');
    if (c && this.sackable(c)) return this.finish('sack', c.pos.x - this.los);
    if (c) return this.finish(this.passCompleted ? 'complete' : 'run', c.pos.x - this.los);
    this.finish('incomplete', 0);
  }

  private finish(kind: ResultKind, yards: number, spot?: Vec) {
    if (this.result) return;
    if (this.ball.state === 'air') this.ball = { ...this.ball, state: 'dead' };
    const holder = this.carrier();
    if (holder) this.credits.carrier = holder.slot as OffSlot;
    else if (this.credits.fumbler) this.credits.carrier = this.credits.fumbler;
    this.record();
    this.result = this.build(kind, yards, spot);
  }

  private build(kind: ResultKind, yards: number, spot?: Vec): PlayResult {
    const y = Math.round(yards * 10) / 10;
    return {
      offensePlay: this.offPlay.id,
      defensePlay: this.defPlay.id,
      seed: this.opts.seed,
      kind,
      yards: kind === 'incomplete' || kind === 'interception' ? 0 : y,
      touchdown: (kind === 'run' || kind === 'complete') && this.los + y >= this.field.length,
      turnover: kind === 'interception' || kind === 'fumble',
      endX: Math.round((kind === 'interception' && spot ? spot.x : this.los + y) * 10) / 10,
      passAttempted: this.passAttempted,
      target: this.throwTarget,
      airYards: this.airYards,
      brokenTackles: this.brokenTackles,
      duration: Math.round(this.t * 100) / 100,
      snapT: Math.round(this.snapT * 100) / 100,
      events: this.events,
      credits: this.credits,
      frames: this.opts.record ? this.frames : undefined,
      ...(this.opts.live ? { cues: this.cues } : {}),
    };
  }

  // ------------------------------------------------------------- live control

  private setupLive(sides: Partial<Record<LiveSide, boolean>>) {
    const start = (side: LiveSide, player: SimPlayer): Controlled => ({
      side, player, since: 0, touched: false, input: idleInput(), run: null, tackle: null, readyAt: 0, ballPlay: null, pass: null, dive: null,
    });
    if (sides.off) this.live.off = start('off', this.p(this.offPlay.type === 'run' ? this.runSlot : 'QB'));
    if (sides.def) this.live.def = start('def', this.p('LB1'));
    if (!sides.off) this.autoSnapAt = this.rng.range(2, 4);
    this.record();
  }

  /** The controller steering this player, if any. */
  private controlled(p: SimPlayer): Controlled | undefined {
    const h = this.live[p.side];
    return h?.player === p ? h : undefined;
  }

  private cue(p: SimPlayer, kind: LiveCue['kind'], dir = 1) {
    this.cues.push({ t: Math.round((this.t + this.snapT) * 1000) / 1000, slot: p.slot, kind, dir });
  }

  private giveControl(h: Controlled, p: SimPlayer) {
    if (h.player === p) return;
    Object.assign(h, { player: p, since: this.t, touched: false, run: null, tackle: null, ballPlay: null, dive: null, readyAt: this.t });
  }

  /** One tick of a live play: waiting for the snap, pre-snap motion, then the play itself. */
  tick(inputs: Partial<Record<LiveSide, LiveInput>>): void {
    if (this.result) return;
    for (const side of ['off', 'def'] as const) {
      const h = this.live[side];
      if (!h) continue;
      h.input = inputs[side] ?? idleInput();
      if (len(h.input.move) > 0.2 && this.livePhase === 'play') h.touched = true;
    }
    if (this.livePhase === 'play') return this.step();
    if (this.livePhase === 'motion') {
      if (this.motionRun!.next().done) this.snapIt();
      return;
    }
    const { off, def } = this.live;
    if (def) {
      if (def.input.commands.some((c) => c.k === 'switch')) this.cycleDefender(def);
      // He can shift around on his side of the ball.
      const p = def.player;
      const want = scale(def.input.move, p.maxSpeed * 0.7);
      p.vel = len(want) > 0.5 ? clampLen(this.accelerate(p, p.vel, want), p.maxSpeed * 0.7) : vec(0, 0);
      p.pos = add(p.pos, scale(p.vel, this.dt));
      p.pos = vec(Math.max(p.pos.x, this.los + DEF_MIN_DX + reachOf(p)), clamp(p.pos.y, 1, this.field.width - 1));
      p.start = { ...p.pos };
      this.separateBodies();
      p.pos.x = Math.max(p.pos.x, this.los + DEF_MIN_DX + reachOf(p));
    }
    this.snapT += this.dt;
    this.record();
    if ((off && off.input.commands.some((c) => c.k === 'snap')) || this.snapT >= this.autoSnapAt) {
      if (this.offPlay.motion?.path.length) {
        this.livePhase = 'motion';
        this.motionRun = this.preSnapMotion();
      } else this.snapIt();
    }
  }

  private snapIt() {
    const moved = this.livePhase === 'motion';
    this.livePhase = 'play';
    this.log('Snap');
    if (moved) this.record();
    for (const h of [this.live.off, this.live.def]) if (h) h.since = 0;
    if (this.live.def) this.live.def.player.getOff = 0;
  }

  /** Before the snap: the next defender across the field. */
  private cycleDefender(h: Controlled) {
    const list = this.defenders().sort((a, b) => a.pos.y - b.pos.y);
    this.giveControl(h, list[(list.indexOf(h.player) + 1) % list.length]);
  }

  /** The defender best placed to make a play: nearest the ball, or nearest where it's coming down. */
  private nearestDefender(except?: SimPlayer): SimPlayer | null {
    const spot = this.ball.state === 'air' ? this.ball.to : (this.carrier() ?? this.p('QB')).pos;
    let best: SimPlayer | null = null;
    for (const d of this.defenders()) {
      if (d === except || d.down) continue;
      if (!best || dist(d.pos, spot) + (d.engagedWith ? 4 : 0) < dist(best.pos, spot) + (best.engagedWith ? 4 : 0)) best = d;
    }
    return best;
  }

  /** Who each person steers after this tick: on offense whoever has (or is getting) the ball. */
  private updateControlled() {
    const { off, def } = this.live;
    if (off) {
      const qb = this.p('QB');
      const waiting = this.offPlay.type === 'run' && this.handoffT < 0;
      const next = this.ball.state === 'air' ? this.ball.target : waiting ? this.p(this.runSlot) : this.ball.carrier;
      this.giveControl(off, next ?? qb);
      if (off.pass && this.ball.carrier !== qb) off.pass = null;
    }
    if (def) {
      if (def.player.down) this.giveControl(def, this.nearestDefender(def.player) ?? def.player);
      // A lunge that hit nothing leaves him on the ground (or off balance) for a moment.
      if (def.tackle && this.t >= def.tackle.until) {
        const miss = TACKLE_TIME[def.tackle.kind].miss;
        if (miss > 0) {
          def.player.stunnedUntil = this.t + miss;
          def.player.vel = scale(def.player.vel, 0.4);
          this.cue(def.player, 'whiff', def.tackle.dir);
        }
        def.tackle = null;
      }
    }
  }

  private runCommands() {
    for (const h of [this.live.off, this.live.def]) if (h) for (const c of h.input.commands) if (!this.result) this.command(h, c);
    const dive = this.live.off?.dive;
    if (dive && this.t >= dive.until && !this.result) this.giveUp(this.live.off!.player, 'dives forward');
  }

  private command(h: Controlled, c: LiveCommand) {
    const p = h.player;
    const hasBall = this.carrier() === p;
    const qbThrows = h.side === 'off' && p.slot === 'QB' && this.qbInPocket();
    const running = h.side === 'off' && hasBall && !qbThrows && !(this.offPlay.type === 'run' && this.handoffT < 0) && !h.dive;
    switch (c.k) {
      case 'passDown': {
        const r = this.bySlot.get(c.slot);
        if (qbThrows && !h.pass && p.pos.x <= this.los && r && r.side === 'off' && this.isRouteRunner(r)) {
          h.pass = { slot: c.slot as OffSlot, from: this.t, released: null };
          this.cue(p, 'windup');
        }
        return;
      }
      case 'passUp':
        if (h.pass && h.pass.released === null) h.pass.released = this.t;
        return;
      case 'throwAway':
        if (qbThrows && p.pos.x <= this.los) this.throwAway(p);
        return;
      case 'pitch':
        if (running) this.livePitch(h);
        return;
      case 'run':
        if (running) this.startRunMove(h, c.move, c.dir ?? 1);
        return;
      case 'slide':
        if (running) this.giveUp(p, 'slides');
        return;
      case 'dive':
        if (running) {
          const dir = len(h.input.move) > 0.3 ? norm(h.input.move) : len(p.vel) > 1 ? norm(p.vel) : vec(1, 0);
          p.vel = scale(dir, Math.max(5, len(p.vel)));
          h.dive = { dir, until: this.t + 0.3 };
        }
        return;
      case 'switch':
        if (h.side === 'def') {
          const next = this.nearestDefender(p);
          if (next) this.giveControl(h, next);
          next!.getOff = 0;
        }
        return;
      case 'tackle':
        if (h.side === 'def') this.startTackle(h, c.move);
        return;
      case 'shed':
        if (h.side === 'def' && p.engagedWith && this.t >= h.readyAt) {
          h.readyAt = this.t + 0.45;
          this.shedAttempt(p, p.engagedWith, c.move);
        }
        return;
      case 'ball':
        h.ballPlay = c.play;
        return;
    }
  }

  /** The play ends where he is, without a tackle. */
  private giveUp(c: SimPlayer, how: string) {
    this.log(`${this.label(c)} ${how}`);
    const kind: ResultKind = this.sackable(c) ? 'sack' : this.passCompleted ? 'complete' : 'run';
    if (c.pos.x >= this.field.length) return this.checkBoundaries();
    this.finish(kind, c.pos.x - this.los);
  }

  private startRunMove(h: Controlled, move: RunMove, dir: number) {
    const p = h.player;
    if (this.t < h.readyAt || this.t < p.stunnedUntil) return;
    h.run = { kind: move, dir, from: this.t, until: this.t + MOVE_TIME[move] };
    h.readyAt = h.run.until + MOVE_GAP;
    const speed = len(p.vel);
    const fwd = speed > 1 ? scale(p.vel, 1 / speed) : vec(1, 0);
    // To the side asked for, across the way he's running.
    const across = Math.abs(fwd.x) > 0.3 ? vec(-fwd.y * Math.sign(fwd.x) * dir, Math.abs(fwd.x) * dir) : vec(0.4, dir);
    const quick = 3.5 + 2.5 * p01(p.s.agility);
    if (move === 'juke') p.vel = clampLen(add(scale(fwd, speed * 0.7), scale(norm(across), quick)), p.maxSpeed);
    else if (move === 'spin') p.vel = clampLen(add(scale(fwd, speed * 0.72), scale(norm(across), quick * 0.45)), p.maxSpeed);
    else if (move === 'deadLeg') p.vel = scale(p.vel, 0.3);
    else if (move === 'truck') p.vel = scale(p.vel, 0.95);
    else if (move === 'stiffArm') p.vel = scale(p.vel, 0.93);
    this.cue(p, move, dir);
  }

  private startTackle(h: Controlled, move: TackleMove) {
    const p = h.player;
    const c = this.carrier();
    if (!c || p.engagedWith || this.t < h.readyAt || this.t < p.stunnedUntil) return;
    // He goes at the runner if he's close, otherwise where he's pointed.
    const near = dist(c.pos, p.pos) < 5;
    const at = norm(sub(add(c.pos, scale(c.vel, 0.2)), p.pos));
    const aim = near ? at : len(h.input.move) > 0.3 ? norm(h.input.move) : len(p.vel) > 1 ? norm(p.vel) : at;
    const { time, boost, miss } = TACKLE_TIME[move];
    h.tackle = { kind: move, dir: Math.sign(aim.y) || 1, from: this.t, until: this.t + time, aim };
    h.readyAt = this.t + time + 0.35;
    if (boost > 1) p.vel = scale(aim, Math.max(len(p.vel), p.maxSpeed * 0.6) * boost);
    if (miss > 0.5) this.cue(p, 'lunge', h.tackle.dir);
  }

  /** How much faster than his top speed a lunging player can go for a moment. */
  private lungeBoost(p: SimPlayer) {
    const h = this.controlled(p);
    if (!h) return 1;
    if (h.dive) return 1.1;
    return h.tackle ? Math.max(1, TACKLE_TIME[h.tackle.kind].boost) : 1;
  }

  private tackleRange(d: SimPlayer, c: SimPlayer) {
    const h = this.controlled(d);
    if (h) return LIVE_TACKLE_RANGE + (h.tackle ? TACKLE_TIME[h.tackle.kind].reach : 0);
    return this.controlled(c) && !this.sackable(c) ? LIVE_TACKLE_RANGE : TACKLE_RANGE;
  }

  /** Pitch it back to a teammate beside or behind him (the one the stick points at, if it does). */
  private livePitch(h: Controlled) {
    const c = h.player;
    const score = (m: SimPlayer) => dist(m.pos, c.pos) - 4 * dot(norm(sub(m.pos, c.pos)), h.input.move);
    const mates = this.offense_().filter((m) => m !== c && !m.down && !m.engagedWith && !isOffensiveLine(m.slot) && m.pos.x <= c.pos.x + 0.2 && dist(m.pos, c.pos) < 10);
    if (!mates.length) return;
    const to = mates.reduce((a, b) => (score(b) < score(a) ? b : a));
    let aim = to.pos;
    let T = 0;
    for (let i = 0; i < 3; i++) {
      T = dist(c.pos, aim) / PITCH_SPEED + 0.05;
      aim = add(to.pos, scale(to.vel, T));
    }
    aim = vec(Math.min(aim.x, c.pos.x), aim.y);
    this.ball = { state: 'air', carrier: null, from: { ...c.pos }, to: aim, launchT: this.t, arriveT: this.t + T, peak: 0.1, target: to, pitch: true };
    for (const d of this.defenders()) d.reactAt = Math.min(d.reactAt, this.t + this.reaction(d));
    this.log(`${this.label(c)} pitches to ${to.slot}`);
  }

  /** The person at quarterback decides everything: when to throw, to whom, how hard, or to run. */
  private thinkLivePass(h: Controlled, qb: SimPlayer) {
    // Across the line he's a runner.
    if (qb.pos.x > this.los) {
      h.pass = null;
      return this.takeOff(qb);
    }
    // Out of the pocket: his receivers see it and come back to his side.
    const out = qb.pos.y - qb.start.y;
    if (Math.abs(out) > 5) this.scramble = { dir: out < 0 ? -1 : 1, spot: qb.pos, since: this.scramble?.since ?? this.t };
    const pass = h.pass;
    if (!pass) return;
    const heldFor = (pass.released ?? this.t) - pass.from;
    if (this.t < pass.from + WINDUP || (pass.released === null && heldFor < BULLET_HOLD - 1e-6)) return;
    h.pass = null;
    const r = this.p(pass.slot);
    const kind = heldFor < TOUCH_HOLD ? 'lob' : heldFor < BULLET_HOLD - 1e-6 ? 'touch' : 'bullet';
    const { pace, arc } = PASS_KIND[kind];
    const o = this.evaluateThrow(qb, r, pace);
    // Too far for his arm: it comes up short.
    const far = maxThrow(qb.s);
    if (o.airDist > far) o.aim = add(qb.pos, scale(norm(sub(o.aim, qb.pos)), far));
    // The stick leads the receiver: throw it ahead of him, behind him or to one side.
    const lead = len(h.input.move) > 0.3 ? scale(h.input.move, clamp(0.6 + o.airDist * 0.06, 0.8, 2.5)) : null;
    if (lead) o.aim = add(o.aim, lead);
    o.airDist = dist(qb.pos, o.aim);
    o.flightTime = o.airDist / (ballSpeed(qb.s) * pace) + 0.15;
    // A rusher in his face or throwing on the run costs accuracy.
    const hurried = this.pressureOn(qb) < 0.3 || len(qb.vel) > 0.65 * qb.maxSpeed;
    this.throwBall(qb, o, hurried, !lead, arc);
  }

  /** Where a steered player goes. Null: he does his normal job this tick. */
  private liveBehavior(p: SimPlayer): Vec | null {
    const h = this.controlled(p);
    if (!h) return null;
    const { move, sprint, strafe, assist } = h.input;
    const idle = len(move) < 0.2;
    const pace = p.maxSpeed * (sprint ? 1 : strafe ? STRAFE : JOG);
    const steer = scale(clampLen(move, 1), pace);
    if (p.side === 'off') {
      if (this.carrier() !== p) return this.ball.state === 'air' && this.ball.target === p && !this.ball.pitch && !idle ? steer : null;
      if (this.offPlay.type === 'run' && this.handoffT < 0) return null;
      if (h.dive) return scale(h.dive.dir, p.maxSpeed * 1.1);
      if (this.qbInPocket()) {
        // Until he's steered he takes his normal drop, then stands in there.
        if (!h.touched) return this.t < (this.offPlay.readStart ?? 1) * 0.9 && p.pos.x > this.los + (this.offPlay.dropDx ?? -5) + 0.3 ? null : vec(0, 0);
        return h.pass ? scale(steer, 0.6) : steer;
      }
      // The first steps of a juke or spin carry him sideways whatever the stick says.
      if (h.run && this.t < h.run.from + 0.2 && h.run.kind !== 'truck' && h.run.kind !== 'stiffArm') return p.vel;
      // A beat to take over from a handoff or catch: he keeps going on his own.
      if (!h.touched && this.t < h.since + 0.6) return null;
      return steer;
    }
    if (p.shedMove || assist) return null;
    if (this.t < p.stunnedUntil) return vec(0, 0);
    if (h.tackle && TACKLE_TIME[h.tackle.kind].boost > 1) return scale(h.tackle.aim, p.maxSpeed * TACKLE_TIME[h.tackle.kind].boost);
    if (!h.touched) return null;
    return h.tackle ? scale(steer, TACKLE_TIME[h.tackle.kind].boost) : steer;
  }

  /**
   * A tackler reaches the runner and at least one of them is steered by a person. The same stats
   * as contact() set the odds; the move each person has going at that moment shifts them.
   */
  private liveContact(c: SimPlayer, d: SimPlayer, odds: { juke: number; break: number; truck: number; front: number; closing: number }) {
    const hc = this.controlled(c);
    const hd = this.controlled(d);
    const tackle = hd?.tackle?.kind;
    const low = tackle === 'dive' || tackle === 'cut';
    let tried: 'juke' | 'break' = odds.juke >= odds.break ? 'juke' : 'break';
    let p: number;
    let loose = 1;
    let text: string | undefined;
    if (hc) {
      const m = hc.run && this.t < hc.run.until ? hc.run : null;
      const offset = d.pos.y - c.pos.y;
      const into = m && Math.abs(offset) > 0.4 ? Math.sign(offset) * m.dir : 0; // +1: he moved right into the tackler
      const who = `${this.label(c)}`;
      tried = 'break';
      p = odds.break * (this.sackable(c) ? 1 : 0.6);
      if (m?.kind === 'juke') {
        tried = 'juke';
        p = odds.juke + (into < 0 ? 0.42 : into === 0 ? 0.3 : 0.02);
      } else if (m?.kind === 'spin') {
        tried = 'juke';
        p = odds.juke + (into > 0 ? 0.08 : 0.28) + (odds.front < 0 ? 0.12 : 0);
        text = `${who} spins away from ${this.label(d)}`;
      } else if (m?.kind === 'deadLeg') {
        tried = 'juke';
        p = odds.juke + 0.08 + 0.3 * odds.closing;
      } else if (m?.kind === 'truck') p = odds.break + (odds.front > 0.2 ? 0.22 : 0.04);
      else if (m?.kind === 'stiffArm') {
        tried = 'juke'; // he's pushed off, not run over
        p = odds.break + (Math.abs(odds.front) < 0.8 ? 0.26 : 0.1);
        text = `${who} stiff-arms ${this.label(d)}`;
      } else if (m?.kind === 'hurdle') {
        tried = 'juke';
        p = low ? 0.8 : odds.juke * 0.5 + 0.12;
        loose = 2;
        text = `${who} hurdles ${this.label(d)}`;
      }
      if (hc.input.protect) {
        p -= 0.1;
        loose *= 0.25;
      }
      if (hc.input.sprint && m) p -= 0.04;
    } else {
      const read = optimalChance(c.s.offensiveInsight);
      if (!this.rng.chance(read)) tried = tried === 'juke' ? 'break' : 'juke';
      p = tried === 'juke' ? odds.juke : odds.break;
    }
    if (tackle === 'wrap') p -= 0.18;
    else if (tackle === 'hit') {
      const square = odds.closing > 0.4;
      p += square ? -0.28 : 0.12;
      if (square) loose *= 3;
    } else if (tackle === 'cut') p -= 0.15;
    else if (tackle === 'dive') p -= 0.05;
    else if (tackle === 'strip') {
      p += 0.12;
      loose *= 7;
    }
    if (hd) hd.tackle = null;
    if (!this.rng.chance(clamp(p, 0.02, 0.92))) return this.tackled(c, d, tried, loose);
    this.escaped(c, d, tried, odds.truck, text);
  }

  private contextOf(h: Controlled): LiveContext {
    const p = h.player;
    if (this.livePhase !== 'play') return 'presnap';
    if (h.side === 'off') {
      if (this.ball.state === 'air') return this.ball.pitch ? 'wait' : 'target';
      if (this.offPlay.type === 'run' && this.handoffT < 0) return 'wait';
      return this.qbInPocket() ? 'passer' : 'runner';
    }
    if (p.engagedWith) return 'engaged';
    return this.ball.state === 'air' && !this.ball.pitch ? 'ball' : 'pursuit';
  }

  info(): LiveInfo {
    const control: LiveInfo['control'] = {};
    for (const h of [this.live.off, this.live.def]) if (h) control[h.side] = { id: h.player.id, context: this.contextOf(h) };
    const before = this.livePhase !== 'play';
    const passing = this.offPlay.type === 'pass' && (before || this.qbInPocket());
    const inward = (p: SimPlayer) => p.route.map((v) => ({ ...v }));
    const run = this.offPlay.type === 'run' ? this.p(this.runSlot) : null;
    return {
      phase: this.result ? 'over' : before ? 'set' : 'play',
      control,
      receivers: passing ? this.offense_().filter((p) => this.isRouteRunner(p)).sort((a, b) => a.start.y - b.start.y).map((p) => ({ id: p.id, slot: p.slot })) : [],
      routes: !before
        ? []
        : run
          ? [{ id: run.id, points: [{ ...run.pos }, ...(this.offPlay.rbPath ?? []).map((s) => vec(this.los + s.dx, s.y)), vec(this.los + 3, this.offPlay.runLaneY ?? this.field.center)] }]
          : this.offense_().filter((p) => this.isRouteRunner(p)).map((p) => ({ id: p.id, points: [{ ...p.pos }, ...inward(p)] })),
      landing: this.ball.state === 'air' && !this.ball.pitch ? { ...this.ball.to } : undefined,
      playClock: this.livePhase === 'set' && this.live.off ? Math.max(0, PLAY_CLOCK - this.snapT) : undefined,
    };
  }

  /** The play so far. While it's going the kind and yards are only what they'd be if it stopped now. */
  snapshot(): PlayResult {
    return this.result ?? this.build(this.passCompleted ? 'complete' : 'run', (this.carrier()?.pos.x ?? this.los) - this.los);
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const lerp1 = (a: number, b: number, t: number) => a + (b - a) * t;

/** Simulate one snap. */
export function simulatePlay(
  offense: OffenseLineup,
  defense: DefenseLineup,
  offPlay: OffensivePlay,
  defPlay: DefensivePlay,
  opts: SimOptions,
): PlayResult {
  return new PlaySim(offense, defense, offPlay, defPlay, opts).run();
}

/** Start a snap that is simulated as it's watched, with people steering a player on the `live` sides. */
export function startLivePlay(
  offense: OffenseLineup,
  defense: DefenseLineup,
  offPlay: OffensivePlay,
  defPlay: DefensivePlay,
  opts: SimOptions & { live: Partial<Record<LiveSide, boolean>> },
): PlaySim {
  return new PlaySim(offense, defense, offPlay, defPlay, { ...opts, record: true });
}
