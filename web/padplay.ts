/**
 * Madden's Xbox layout for Couch mode: turns what a controller is doing into what the
 * controlled player should do (src/sim/live.ts). The same button means different things
 * depending on what he's doing, so every press is read against his LiveContext.
 *
 * Plain logic with no browser or three.js in it (tests/padplay.test.ts).
 */
import type { LiveCommand, LiveContext, LiveInput } from '../src/sim';
import { vec } from '../src/sim/vec';
import type { PadSticks, PlayButton } from './gamepad';

/** Left stick travel that counts as nothing. */
const DEAD_ZONE = 0.22;
/** How far the right stick has to be pushed to count as a flick. */
const FLICK = 0.6;
/** Seconds X is held to dive instead of slide. */
const DIVE_HOLD = 0.22;

export type PassButton = 'a' | 'b' | 'x' | 'y' | 'rb';
/** Which button throws to which receiver, by how many are out, left to right across the field. */
const PASS_LAYOUT: PassButton[][] = [[], ['a'], ['x', 'b'], ['x', 'a', 'b'], ['x', 'a', 'y', 'b'], ['x', 'a', 'y', 'b', 'rb']];

/** Buttons for these receivers (listed left to right). Any past the fifth don't get one. */
export function passButtons<T>(receivers: readonly T[]): { receiver: T; button: PassButton }[] {
  const layout = PASS_LAYOUT[Math.min(receivers.length, 5)];
  return receivers.slice(0, 5).map((receiver, i) => ({ receiver, button: layout[i] }));
}

/** What the buttons do right now, for the strip along the bottom of the screen. */
export const HINTS: Record<LiveContext, [string, string][]> = {
  presnap: [],
  wait: [['Left stick', 'get ready to run']],
  passer: [['Receiver button', 'tap lob, hold bullet'], ['Left stick', 'move, lead the throw'], ['RT', 'scramble'], ['Click RS', 'throw it away']],
  runner: [['RT', 'sprint'], ['Right stick', 'juke, truck, dead leg'], ['B', 'spin'], ['A', 'stiff arm'], ['Y', 'hurdle'], ['X', 'slide, hold to dive'], ['LB', 'pitch'], ['RB', 'protect ball']],
  target: [['Left stick', 'go get it'], ['A', 'possession catch'], ['X', 'catch and run'], ['Y', 'aggressive catch']],
  pursuit: [['RT', 'sprint'], ['B', 'switch player'], ['A', 'wrap up'], ['X', 'dive'], ['RS up', 'hit stick'], ['RS down', 'cut stick'], ['RB', 'strip'], ['LB', 'assist']],
  engaged: [['Right stick', 'side: swim, up: rip, down: bull rush'], ['Y', 'hands up'], ['B', 'switch player']],
  ball: [['Y', 'intercept'], ['X', 'swat'], ['A', 'play the receiver'], ['B', 'switch player']],
  kicker: [['Left stick', 'aim'], ['A', 'start, set power, set accuracy']],
  returner: [['Left stick', 'get under it'], ['Y', 'fair catch']],
};
export const PRESNAP_HINTS = {
  off: [['A', 'snap the ball'], ['LT', 'show the play']] as [string, string][],
  def: [['B', 'switch player'], ['Left stick', 'move']] as [string, string][],
};

type Flick = 'up' | 'down' | 'left' | 'right';

/** One player's controller over a play. Call poll() every screen frame and take() every sim tick. */
export class PadPlayer {
  private held = new Set<PlayButton>();
  private flicked = false;
  private xSince: number | null = null;
  private queue: LiveCommand[] = [];
  private pass: PassButton | null = null;
  private sticks: PadSticks = { lx: 0, ly: 0, rx: 0, ry: 0, held: new Set() };

  constructor(readonly side: 'off' | 'def') {}

  /** Buttons already down when control starts (the A that picked the play) don't count until they're let go. */
  prime(sticks: PadSticks | null) {
    if (sticks) this.held = new Set(sticks.held);
    this.flicked = !!sticks && Math.hypot(sticks.rx, sticks.ry) > FLICK;
  }

  /** Whether the play art button (LT) is down. */
  get showArt() {
    return this.sticks.held.has('lt');
  }

  /**
   * Read the controller. `now` is in seconds. `facing` is +1 when the camera looks downfield
   * (toward +x), -1 when it looks the other way, so left and right come out as the player sees them.
   */
  poll(sticks: PadSticks | null, context: LiveContext | undefined, slots: readonly string[], now: number, facing: 1 | -1) {
    if (!sticks) {
      // Unplugged: let go of everything.
      if (this.pass) this.queue.push({ k: 'passUp' });
      this.pass = null;
      this.sticks = { lx: 0, ly: 0, rx: 0, ry: 0, held: new Set() };
      this.held = new Set();
      return;
    }
    this.sticks = sticks;
    const was = this.held;
    this.held = new Set(sticks.held);
    const down = [...sticks.held].filter((b) => !was.has(b));
    if (this.pass && !sticks.held.has(this.pass)) {
      this.queue.push({ k: 'passUp' });
      this.pass = null;
    }
    for (const b of down) this.press(b, context, slots, now);
    // X on a runner: let go quickly to slide, hold to dive.
    if (this.xSince !== null) {
      if (!sticks.held.has('x')) {
        this.queue.push({ k: 'slide' });
        this.xSince = null;
      } else if (now - this.xSince >= DIVE_HOLD) {
        this.queue.push({ k: 'dive' });
        this.xSince = null;
      }
    }
    const far = Math.hypot(sticks.rx, sticks.ry);
    if (far < FLICK * 0.6) this.flicked = false;
    else if (far > FLICK && !this.flicked) {
      this.flicked = true;
      const flick: Flick = Math.abs(sticks.rx) > Math.abs(sticks.ry) ? (sticks.rx > 0 ? 'right' : 'left') : sticks.ry > 0 ? 'down' : 'up';
      this.flick(flick, context, facing);
    }
  }

  private press(b: PlayButton, context: LiveContext | undefined, slots: readonly string[], now: number) {
    const send = (c: LiveCommand) => this.queue.push(c);
    switch (context) {
      case 'presnap':
        if (b === 'a' && this.side === 'off') send({ k: 'snap' });
        if (b === 'b' && this.side === 'def') send({ k: 'switch' });
        return;
      case 'passer': {
        const to = passButtons(slots).find((p) => p.button === b);
        if (to && !this.pass) {
          this.pass = to.button;
          send({ k: 'passDown', slot: to.receiver });
        } else if (b === 'rs') send({ k: 'throwAway' });
        return;
      }
      case 'runner':
        if (b === 'b') send({ k: 'run', move: 'spin', dir: this.sticks.lx < 0 ? -1 : 1 });
        else if (b === 'a') send({ k: 'run', move: 'stiffArm' });
        else if (b === 'y') send({ k: 'run', move: 'hurdle' });
        else if (b === 'lb') send({ k: 'pitch' });
        else if (b === 'x') this.xSince = now;
        return;
      case 'target':
        if (b === 'a') send({ k: 'ball', play: 'possession' });
        else if (b === 'x') send({ k: 'ball', play: 'rac' });
        else if (b === 'y') send({ k: 'ball', play: 'aggressive' });
        return;
      case 'pursuit':
        if (b === 'b') send({ k: 'switch' });
        else if (b === 'a') send({ k: 'tackle', move: 'wrap' });
        else if (b === 'x') send({ k: 'tackle', move: 'dive' });
        else if (b === 'rb') send({ k: 'tackle', move: 'strip' });
        else if (b === 'y') send({ k: 'ball', play: 'swat' }); // hands up in front of a passer
        return;
      case 'engaged':
        if (b === 'b') send({ k: 'switch' });
        else if (b === 'y') send({ k: 'ball', play: 'swat' });
        return;
      case 'ball':
        if (b === 'b') send({ k: 'switch' });
        else if (b === 'y') send({ k: 'ball', play: 'pick' });
        else if (b === 'x') send({ k: 'ball', play: 'swat' });
        else if (b === 'a') send({ k: 'ball', play: 'receiver' });
        return;
      case 'kicker':
        if (b === 'a') send({ k: 'kick' });
        return;
      case 'returner':
        if (b === 'y') send({ k: 'fairCatch' });
        return;
    }
  }

  private flick(f: Flick, context: LiveContext | undefined, facing: 1 | -1) {
    const side = ((f === 'right' ? 1 : -1) * facing) as 1 | -1;
    if (context === 'runner') {
      if (f === 'up') this.queue.push({ k: 'run', move: 'truck' });
      else if (f === 'down') this.queue.push({ k: 'run', move: 'deadLeg' });
      else this.queue.push({ k: 'run', move: 'juke', dir: side });
    } else if (context === 'pursuit') {
      if (f === 'up') this.queue.push({ k: 'tackle', move: 'hit' });
      else if (f === 'down') this.queue.push({ k: 'tackle', move: 'cut' });
    } else if (context === 'engaged') {
      // Up is a rip on whichever side he's leaning, down a bull rush.
      const lean = f === 'up' ? (this.sticks.lx * facing < 0 ? -1 : 1) : side;
      this.queue.push({ k: 'shed', move: f === 'down' ? 'bull' : lean < 0 ? 'left' : 'right' });
    }
  }

  /** What the controlled player should do this tick. Empties the presses collected since the last one. */
  take(context: LiveContext | undefined, facing: 1 | -1): LiveInput {
    const { lx, ly, held } = this.sticks;
    const far = Math.hypot(lx, ly);
    // Past the dead zone the stick ramps up from a walk, and anything near the rim is full tilt.
    const k = far < DEAD_ZONE ? 0 : Math.min(1, (far - DEAD_ZONE) / (0.85 - DEAD_ZONE)) / far;
    const commands = this.queue.map((c) => (c.k === 'run' && c.move === 'spin' ? { ...c, dir: ((c.dir ?? 1) * facing) as 1 | -1 } : c));
    this.queue = [];
    return {
      move: vec(-ly * k * facing, lx * k * facing),
      sprint: held.has('rt'),
      strafe: held.has('lt') && (context === 'pursuit' || context === 'ball'),
      assist: held.has('lb') && (context === 'pursuit' || context === 'ball' || context === 'engaged' || context === 'returner'),
      protect: held.has('rb') && context === 'runner',
      commands,
    };
  }
}
