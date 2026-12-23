/**
 * Exhibition rules: a normal timed football game, kept free of any UI so it can be tested on its own.
 * (The short four-drive game is Quick Crash, src/game/quickcrash.ts.)
 *
 * - Four quarters, length picked before the game (default 2 minutes).
 * - The clock only runs during a play and stops after every play, pass or run. Each simulated
 *   second counts CLOCK_SECONDS_PER_SIM_SECOND game seconds. A quarter ends on the first play that
 *   uses up the clock (the play is always finished).
 * - The toss winner receives the opening kickoff; the other team receives the second-half kickoff.
 * - Four downs to gain 10 yards. Touchdown 7 points (extra point automatic), safety 2.
 * - Kickoffs start the game, the second half, and follow every score. A punt is a 4th-down choice.
 * - Interception, fumble, punt and turnover on downs all hand the ball to the other team where
 *   the play ended (after a kick, where the return ends).
 * - No overtime and no field goals yet: a tie after four quarters stays a tie.
 *
 * Ball spots are yards from the offense's own goal line (0) toward the opponent's goal line,
 * like quickcrash.ts. Kicks are decided here with a seeded RNG, they are not simulated.
 */
import { fieldFor, GameMode, PlayResult, Rng } from '../sim';
import { FIRST_DOWN_YARDS, SAFETY_POINTS, TOUCHDOWN_POINTS, other, TeamId } from './quickcrash';

export { other };
export type { TeamId };

export const QUARTERS = 4;
export const DEFAULT_QUARTER_MINUTES = 2;
/** Quarter lengths offered on the menu, in minutes. */
export const QUARTER_MINUTES_CHOICES = [1, 2, 3, 5, 8, 10];
/** Game seconds that come off the clock per second of a simulated play (plays are short, so this stretches them). */
export const CLOCK_SECONDS_PER_SIM_SECOND = 2;
/** Where a team's drive starts after a touchback (kickoff or punt into the end zone). */
export const TOUCHBACK_SPOT = 20;

export interface ScoringPlay {
  quarter: number;
  team: TeamId;
  points: number;
  text: string;
}

export interface ExState {
  mode: GameMode;
  score: Record<TeamId, number>;
  quarterSeconds: number;
  /** 1-4. */
  quarter: number;
  /** Seconds left in the quarter. */
  clock: number;
  /** The toss winner's choice: who received the opening kickoff. */
  firstReceiver: TeamId;
  /** 'kickoff': the next thing to happen is a kickoff by `kicker`. 'scrimmage': normal play. */
  phase: 'kickoff' | 'scrimmage';
  kicker: TeamId;
  offense: TeamId;
  ballOn: number;
  down: number;
  lineToGain: number;
  scoring: ScoringPlay[];
  over: boolean;
}

export function newGame(firstReceiver: TeamId, mode: GameMode = '7v7', quarterMinutes = DEFAULT_QUARTER_MINUTES): ExState {
  const quarterSeconds = Math.max(1, Math.round(quarterMinutes * 60));
  return {
    mode,
    score: { home: 0, away: 0 },
    quarterSeconds,
    quarter: 1,
    clock: quarterSeconds,
    firstReceiver,
    phase: 'kickoff',
    kicker: other(firstReceiver),
    offense: firstReceiver,
    ballOn: TOUCHBACK_SPOT,
    down: 1,
    lineToGain: TOUCHBACK_SPOT + FIRST_DOWN_YARDS,
    scoring: [],
    over: false,
  };
}

export interface ExOutcome {
  text: string;
  firstDown: boolean;
  points: { team: TeamId; points: number } | null;
  /** 'turnover' covers interceptions, fumbles and downs; null means the same team keeps the ball. */
  change: 'turnover' | 'score' | null;
  /** Set when this play ended a quarter. */
  quarterEnded: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const yd = (n: number) => `${Math.round(n)} yd${Math.abs(Math.round(n)) === 1 ? '' : 's'}`;

/** Game seconds a play takes off the clock. */
export function playClockSeconds(r: Pick<PlayResult, 'duration' | 'snapT'>): number {
  return Math.max(1, Math.round((r.duration - (r.snapT ?? 0)) * CLOCK_SECONDS_PER_SIM_SECOND));
}

/** Give the ball to the other team at a spot measured from the old offense's goal line. */
function turnover(s: ExState, spotFromOldGoal: number): void {
  const FIELD = fieldFor(s.mode);
  s.offense = other(s.offense);
  // Spotted inside either end zone is a touchback.
  const mine = FIELD.length - spotFromOldGoal;
  s.ballOn = mine <= 0 || mine >= FIELD.length ? TOUCHBACK_SPOT : round1(mine);
  s.down = 1;
  s.lineToGain = Math.min(FIELD.length, s.ballOn + FIRST_DOWN_YARDS);
}

/** After a quarter's clock runs out: next quarter, halftime or the end. Returns the quarter that ended. */
function endQuarter(s: ExState): number {
  const q = s.quarter;
  if (q >= QUARTERS) {
    s.over = true;
    return q;
  }
  s.quarter += 1;
  s.clock = s.quarterSeconds;
  if (q === 2) {
    // Halftime: the team that kicked off the game receives the second-half kickoff.
    s.phase = 'kickoff';
    s.kicker = s.firstReceiver;
    s.offense = other(s.firstReceiver);
    s.ballOn = TOUCHBACK_SPOT;
    s.down = 1;
    s.lineToGain = TOUCHBACK_SPOT + FIRST_DOWN_YARDS;
  }
  return q;
}

/** Apply one simulated snap. Returns a new state and what happened. */
export function applyPlay(state: ExState, r: PlayResult): { state: ExState; outcome: ExOutcome } {
  if (state.over) throw new Error('The game is over.');
  if (state.phase !== 'scrimmage') throw new Error('The kickoff has to happen first.');
  const s: ExState = { ...state, score: { ...state.score }, scoring: [...state.scoring] };
  const off = s.offense;
  const def = other(off);
  const FIELD = fieldFor(s.mode);
  const gained = r.kind === 'incomplete' || r.kind === 'interception' ? 0 : r.yards;
  const spot = round1(Math.min(FIELD.length, s.ballOn + gained));
  let text =
    r.kind === 'incomplete'
      ? 'Incomplete'
      : r.kind === 'interception'
        ? 'Intercepted!'
        : r.kind === 'fumble'
          ? 'Fumble, recovered by the defense!'
          : r.kind === 'sack'
            ? `Sacked, ${yd(gained)}`
            : `${r.kind === 'complete' ? 'Complete' : 'Run'}, ${yd(gained)}`;

  let firstDown = false;
  let points: ExOutcome['points'] = null;
  let change: ExOutcome['change'] = null;

  if (r.kind === 'interception' || r.kind === 'fumble') {
    turnover(s, r.endX ?? (r.kind === 'interception' ? s.ballOn : spot));
    change = 'turnover';
  } else if (r.touchdown || spot >= FIELD.length) {
    points = { team: off, points: TOUCHDOWN_POINTS };
    text = `${text}. TOUCHDOWN!`;
    change = 'score';
  } else if (spot <= 0) {
    points = { team: def, points: SAFETY_POINTS };
    text = `${text}. SAFETY!`;
    change = 'score';
  } else {
    s.ballOn = spot;
    if (spot >= s.lineToGain) {
      firstDown = true;
      s.down = 1;
      s.lineToGain = Math.min(FIELD.length, spot + FIRST_DOWN_YARDS);
      text = `${text}. First down!`;
    } else if (s.down >= 4) {
      text = `${text}. Turnover on downs.`;
      turnover(s, spot);
      change = 'turnover';
    } else {
      s.down += 1;
    }
  }

  if (points) {
    s.score[points.team] += points.points;
    s.scoring.push({ quarter: s.quarter, team: points.team, points: points.points, text });
    // The team that was on offense kicks next: after its touchdown it kicks off, after its safety it
    // gives up a free kick. Either way the other team receives.
    s.phase = 'kickoff';
    s.kicker = off;
    s.offense = other(s.kicker);
  }

  s.clock = Math.max(0, s.clock - playClockSeconds(r));
  let quarterEnded: number | null = null;
  if (s.clock <= 0) quarterEnded = endQuarter(s);
  return { state: s, outcome: { text, firstDown, points, change, quarterEnded } };
}

export interface KickOutcome {
  text: string;
  touchback: boolean;
}

const KICK_SCALE = (mode: GameMode) => fieldFor(mode).length / 80;

/** Kickoff by `state.kicker`: the receiving team's offense starts where the return ends. */
export function kickoff(state: ExState, seed: number): { state: ExState; outcome: KickOutcome } {
  if (state.phase !== 'kickoff') throw new Error('No kickoff is due.');
  const FIELD = fieldFor(state.mode);
  const k = KICK_SCALE(state.mode);
  const rng = new Rng(seed);
  const s: ExState = { ...state };
  const landing = 20 * k + rng.range(30, 42) * k; // from the kicker's goal line
  const receiver = other(s.kicker);
  let spot: number;
  let text: string;
  let touchback = false;
  if (landing >= FIELD.length) {
    touchback = true;
    spot = TOUCHBACK_SPOT;
    text = 'Kickoff into the end zone. Touchback.';
  } else {
    const ret = rng.range(0, 14) * k;
    spot = Math.max(1, round1(FIELD.length - landing + ret));
    text = `Kickoff, returned ${yd(ret)}.`;
  }
  s.phase = 'scrimmage';
  s.offense = receiver;
  s.ballOn = spot;
  s.down = 1;
  s.lineToGain = Math.min(FIELD.length, spot + FIRST_DOWN_YARDS);
  return { state: s, outcome: { text, touchback } };
}

/** A punt on 4th down: the other team gets the ball where the return ends. Takes a few seconds off the clock. */
export function punt(state: ExState, seed: number): { state: ExState; outcome: KickOutcome & { quarterEnded: number | null } } {
  if (state.over || state.phase !== 'scrimmage') throw new Error('Cannot punt now.');
  const FIELD = fieldFor(state.mode);
  const k = KICK_SCALE(state.mode);
  const rng = new Rng(seed);
  const s: ExState = { ...state, score: { ...state.score } };
  const dist = rng.range(24, 42) * k;
  const landing = s.ballOn + dist;
  let text: string;
  let touchback = false;
  if (landing >= FIELD.length) {
    touchback = true;
    s.offense = other(s.offense);
    s.ballOn = TOUCHBACK_SPOT;
    text = `Punt ${yd(dist)} into the end zone. Touchback.`;
  } else {
    const ret = rng.range(0, 8) * k;
    s.offense = other(s.offense);
    s.ballOn = Math.max(1, round1(FIELD.length - landing + ret));
    text = `Punt ${yd(dist)}, returned ${yd(ret)}.`;
  }
  s.down = 1;
  s.lineToGain = Math.min(FIELD.length, s.ballOn + FIRST_DOWN_YARDS);
  s.clock = Math.max(0, s.clock - 5);
  const quarterEnded = s.clock <= 0 ? endQuarter(s) : null;
  return { state: s, outcome: { text, touchback, quarterEnded } };
}

/** The computer's 4th-down call: punt unless it is close to the goal line or 4th and short. */
export function cpuShouldPunt(s: ExState): boolean {
  const FIELD = fieldFor(s.mode);
  if (s.down < 4) return false;
  const toGo = s.lineToGain - s.ballOn;
  const nearGoal = s.ballOn >= FIELD.length * 0.65;
  return !(nearGoal || toGo <= 2);
}

export function winner(s: ExState): TeamId | 'tie' | null {
  if (!s.over) return null;
  return s.score.home === s.score.away ? 'tie' : s.score.home > s.score.away ? 'home' : 'away';
}

/** "1:23" for a number of seconds. */
export const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.max(0, Math.floor(seconds % 60))).padStart(2, '0')}`;
/** "Q2 1:23". */
export const clockLine = (s: Pick<ExState, 'quarter' | 'clock'>) => `Q${s.quarter} ${clockText(s.clock)}`;
