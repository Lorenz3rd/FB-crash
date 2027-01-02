/**
 * Live control: a person steering one player on each side of a snap (src/sim/engine.ts) or a
 * kick (src/sim/kick.ts) while it is being simulated.
 *
 * The sim stays the same tick-by-tick sim. Each tick it is handed a LiveInput for every side a
 * person controls; everyone else keeps playing on their own. Nothing here knows about
 * controllers or buttons (web/padplay.ts turns those into LiveInputs). Randomness still comes
 * from the seed, so the same seed with the same inputs gives the same play.
 */
import { Vec, vec } from './vec';

export type LiveSide = 'off' | 'def';

/** Ball carrier moves. */
export type RunMove = 'juke' | 'spin' | 'deadLeg' | 'truck' | 'stiffArm' | 'hurdle';
/** Ways a controlled defender goes after the ball carrier. */
export type TackleMove = 'wrap' | 'dive' | 'hit' | 'cut' | 'strip';
/** What to do when the ball gets there: receiver (first three) or defender (last three). */
export type BallPlay = 'aggressive' | 'rac' | 'possession' | 'pick' | 'swat' | 'receiver';

export type LiveCommand =
  | { k: 'snap' }
  | { k: 'switch' }
  /** Receiver button down, then up: a tap is a lob, a short hold a touch pass, a long hold a bullet. */
  | { k: 'passDown'; slot: string }
  | { k: 'passUp' }
  | { k: 'throwAway' }
  | { k: 'pitch' }
  /** `dir`: -1 toward y = 0, +1 toward the far sideline (jukes and spins). */
  | { k: 'run'; move: RunMove; dir?: -1 | 1 }
  | { k: 'slide' }
  | { k: 'dive' }
  | { k: 'tackle'; move: TackleMove }
  | { k: 'shed'; move: 'left' | 'right' | 'bull' }
  | { k: 'ball'; play: BallPlay }
  /** Kicking meter: start it, set the power, set the accuracy. */
  | { k: 'kick' }
  | { k: 'fairCatch' };

export interface LiveInput {
  /** Where the stick points, in field coordinates (x downfield, y across), length 0 to 1. */
  move: Vec;
  sprint: boolean;
  /** Slower, squared-up movement. */
  strafe: boolean;
  /** Let the player do his normal job for as long as this is held. */
  assist: boolean;
  /** Both arms on the ball: fewer fumbles, harder to break tackles. */
  protect: boolean;
  commands: LiveCommand[];
}

export const idleInput = (): LiveInput => ({ move: vec(0, 0), sprint: false, strafe: false, assist: false, protect: false, commands: [] });

/** What the controlled player is doing, which decides what the buttons mean. */
export type LiveContext =
  | 'presnap'
  | 'wait' // nothing to steer yet (before a handoff)
  | 'passer'
  | 'runner'
  | 'target' // the ball is on its way to him
  | 'pursuit'
  | 'engaged' // tied up with a blocker
  | 'ball' // defense, ball in the air
  | 'kicker' // working the kick meter
  | 'returner'; // waiting under a kick

export interface KickMeter {
  /** ready: aiming. power: first bar moving. accuracy: bar coming back. done: kicked. */
  phase: 'ready' | 'power' | 'accuracy' | 'done';
  /** Where the bar is, 0 to 1. */
  value: number;
  /** Set on the second press, 0 to 1. */
  power?: number;
  /** Direction of the kick in radians from straight ahead (+ is toward the far sideline). */
  aim: number;
}

/** Everything the 3D view needs to draw on top of a live play. */
export interface LiveInfo {
  phase: 'set' | 'play' | 'over';
  /** The controlled players, by side. */
  control: Partial<Record<LiveSide, { id: string; context: LiveContext }>>;
  /** Receivers the passer can throw to, left to right across the field. */
  receivers: { id: string; slot: string }[];
  /** Before the snap: the lines the offense will run, in field coordinates. */
  routes: { id: string; points: Vec[] }[];
  /** Where a ball in the air is coming down. */
  landing?: Vec;
  meter?: KickMeter;
  /** Seconds left to snap it. */
  playClock?: number;
}

/** An animation trigger that can't be worked out from the frames: when a controlled player starts a move. */
export interface LiveCue {
  t: number;
  slot: string;
  kind: 'windup' | RunMove | 'lunge' | 'whiff';
  dir: number;
}

/** A play that is being simulated as it is watched. R is its finished result. */
export interface LivePlay<R> {
  /** Advance one tick with these inputs (sides nobody controls are left out). */
  tick(inputs: Partial<Record<LiveSide, LiveInput>>): void;
  /** Set once the play is over. */
  readonly result: R | null;
  /** The play so far, in the same shape as a finished one. */
  snapshot(): R;
  info(): LiveInfo;
}

/** The controlled player's current move. */
export interface ActiveMove<K extends string> {
  kind: K;
  dir: number;
  from: number;
  until: number;
}
