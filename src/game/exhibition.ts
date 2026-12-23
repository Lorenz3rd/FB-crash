/**
 * Exhibition rules: a normal timed football game, kept free of any UI so it can be tested on its own.
 * (The short four-drive game is Quick Crash, src/game/quickcrash.ts.)
 *
 * - Four quarters, length picked before the game (default 2 minutes).
 * - The clock only runs during a play and stops after every play, pass or run. One simulated
 *   second is one game second. A quarter ends on the first play that uses up the clock (the play
 *   is always finished).
 * - The toss winner receives the opening kickoff; the other team receives the second-half kickoff.
 * - Four downs to gain 10 yards. Touchdown 7 points (extra point automatic), field goal 3, safety 2.
 * - Kickoffs start the game and the second half, and follow every score.
 * - Interception, fumble, punt and turnover on downs all hand the ball to the other team where
 *   the play ended (after a kick, where the return ends). A missed field goal gives it to them
 *   where it was kicked, or at their 20 if that is better for them.
 * - No overtime yet: a tie after four quarters stays a tie.
 *
 * Ball spots are yards from the offense's own goal line (0) toward the opponent's goal line,
 * like quickcrash.ts. Before a kickoff the "offense" is the kicking team. Kicks are simulated in
 * src/sim/kick.ts; applyKick() here only applies the result.
 */
import { fieldFor, fieldGoalDistance, GameMode, KickResult, kickoffSpot, PlayResult } from '../sim';
import { FIRST_DOWN_YARDS, SAFETY_POINTS, TOUCHDOWN_POINTS, other, TeamId } from './quickcrash';

export { other };
export type { TeamId };

export const QUARTERS = 4;
export const DEFAULT_QUARTER_MINUTES = 2;
/** Quarter lengths offered on the menu, in minutes. */
export const QUARTER_MINUTES_CHOICES = [1, 2, 3, 5, 8, 10];
export const FIELD_GOAL_POINTS = 3;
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
  /** 'kickoff': `offense` kicks off next. 'scrimmage': normal play. */
  phase: 'kickoff' | 'scrimmage';
  /** The team with the ball, or the team kicking off. */
  offense: TeamId;
  ballOn: number;
  down: number;
  lineToGain: number;
  scoring: ScoringPlay[];
  over: boolean;
}

export function newGame(firstReceiver: TeamId, mode: GameMode = '7v7', quarterMinutes = DEFAULT_QUARTER_MINUTES): ExState {
  const quarterSeconds = Math.max(1, Math.round(quarterMinutes * 60));
  const s: ExState = {
    mode,
    score: { home: 0, away: 0 },
    quarterSeconds,
    quarter: 1,
    clock: quarterSeconds,
    firstReceiver,
    phase: 'kickoff',
    offense: other(firstReceiver),
    ballOn: 0,
    down: 1,
    lineToGain: 0,
    scoring: [],
    over: false,
  };
  setKickoff(s, other(firstReceiver));
  return s;
}

/** Line up `kicking` for a kickoff. */
function setKickoff(s: ExState, kicking: TeamId): void {
  s.phase = 'kickoff';
  s.offense = kicking;
  s.ballOn = kickoffSpot(s.mode);
  s.down = 1;
  s.lineToGain = fieldFor(s.mode).length;
}

export interface ExOutcome {
  text: string;
  firstDown: boolean;
  points: { team: TeamId; points: number } | null;
  /** 'turnover' covers interceptions, fumbles, downs and missed field goals, 'kick' kickoffs and punts; null means the same team keeps the ball. */
  change: 'turnover' | 'kick' | 'score' | null;
  /** Set when this play ended a quarter. */
  quarterEnded: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const yd = (n: number) => `${Math.round(n)} yd${Math.abs(Math.round(n)) === 1 ? '' : 's'}`;

/** Game seconds a play takes off the clock. */
export function playClockSeconds(r: Pick<PlayResult, 'duration' | 'snapT'>): number {
  return Math.max(1, Math.round(r.duration - (r.snapT ?? 0)));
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
    setKickoff(s, s.firstReceiver);
  }
  return q;
}

/** Add points and set up the kickoff that follows. */
function score(s: ExState, team: TeamId, points: number, text: string, kicksNext: TeamId): { team: TeamId; points: number } {
  s.score[team] += points;
  s.scoring.push({ quarter: s.quarter, team, points, text });
  setKickoff(s, kicksNext);
  return { team, points };
}

/** Run the clock for a finished play. Returns the quarter that ended, if one did. */
function runClock(s: ExState, seconds: number): number | null {
  s.clock = Math.max(0, s.clock - seconds);
  return s.clock <= 0 ? endQuarter(s) : null;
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
    const at = r.endX ?? (r.kind === 'interception' ? s.ballOn : spot);
    if (at <= 0) {
      // Taken away in the offense's own end zone.
      text = `${text} TOUCHDOWN, defense!`;
      points = score(s, def, TOUCHDOWN_POINTS, text, def);
      change = 'score';
    } else {
      turnover(s, at);
      change = 'turnover';
    }
  } else if (r.touchdown || spot >= FIELD.length) {
    text = `${text}. TOUCHDOWN!`;
    points = score(s, off, TOUCHDOWN_POINTS, text, off);
    change = 'score';
  } else if (spot <= 0) {
    // The team that gave up the safety kicks the ball away too.
    text = `${text}. SAFETY!`;
    points = score(s, def, SAFETY_POINTS, text, off);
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

  const quarterEnded = runClock(s, playClockSeconds(r));
  return { state: s, outcome: { text, firstDown, points, change, quarterEnded } };
}

/** Apply a simulated kick (src/sim/kick.ts): a kickoff in the kickoff phase, a punt or field goal otherwise. */
export function applyKick(state: ExState, r: KickResult): { state: ExState; outcome: ExOutcome } {
  if (state.over) throw new Error('The game is over.');
  if ((r.kind === 'kickoff') !== (state.phase === 'kickoff')) throw new Error(`A ${r.kind} is not allowed now.`);
  const s: ExState = { ...state, score: { ...state.score }, scoring: [...state.scoring] };
  const off = s.offense;
  const FIELD = fieldFor(s.mode);
  const name = r.kind === 'kickoff' ? 'Kickoff' : 'Punt';
  let points: ExOutcome['points'] = null;
  let change: ExOutcome['change'] = 'kick';
  let text: string;
  s.phase = 'scrimmage';

  if (r.kind === 'fieldgoal') {
    if (r.outcome === 'good') {
      text = `${r.distance}-yard field goal is GOOD!`;
      points = score(s, off, FIELD_GOAL_POINTS, text, off);
      change = 'score';
    } else {
      text = `${r.distance}-yard field goal ${r.outcome === 'blocked' ? 'BLOCKED!' : 'missed.'}`;
      turnover(s, Math.min(r.endX, FIELD.length - TOUCHBACK_SPOT));
      change = 'turnover';
    }
  } else if (r.touchdown) {
    text = `${name} returned ${yd(r.returnYards)}. TOUCHDOWN!`;
    points = score(s, other(off), TOUCHDOWN_POINTS, text, other(off));
    change = 'score';
  } else if (r.outcome === 'touchback') {
    text = `${name}: touchback.`;
    turnover(s, FIELD.length);
  } else if (r.outcome === 'outOfBounds') {
    text = `${name} out of bounds.`;
    // A kickoff out of bounds is a penalty: at least 35% of the field for the receiving team.
    turnover(s, r.kind === 'kickoff' ? Math.min(r.endX, FIELD.length * 0.65) : r.endX);
  } else {
    text =
      r.outcome === 'fairCatch'
        ? `${name} ${yd(r.distance)}, fair catch.`
        : r.outcome === 'downed'
          ? `${name} ${yd(r.distance)}, downed.`
          : `${name} ${yd(r.distance)}, returned ${yd(r.returnYards)}.`;
    turnover(s, r.endX);
  }
  const quarterEnded = runClock(s, r.clock);
  return { state: s, outcome: { text, firstDown: false, points, change, quarterEnded } };
}

/** How long a field goal from here would be, in yards, for the play-call sheet and the CPU. */
export const fieldGoalLength = (s: Pick<ExState, 'ballOn' | 'mode'>) => Math.round(fieldGoalDistance(s.ballOn, s.mode));

/**
 * Whether the computer kicks instead of running a play. `chance` is its kicker's chance of making
 * a field goal from here (fieldGoalChance in src/sim/kick.ts).
 */
export function cpuKick(s: ExState, chance: number): 'punt' | 'fieldgoal' | null {
  if (s.over || s.phase !== 'scrimmage') return null;
  const FIELD = fieldFor(s.mode);
  const behind = s.score[other(s.offense)] - s.score[s.offense];
  // Last play of a half: take the points if they help.
  if (s.clock <= 6 && ((s.quarter === 2 && chance >= 0.25) || (s.quarter === 4 && behind >= 0 && behind <= FIELD_GOAL_POINTS && chance > 0.05))) return 'fieldgoal';
  if (s.down < 4) return null;
  // Late and losing: punting gives the game away.
  if (s.quarter === 4 && s.clock <= 40 && behind > 0) return behind <= FIELD_GOAL_POINTS && chance >= 0.3 ? 'fieldgoal' : null;
  const toGo = s.lineToGain - s.ballOn;
  if (toGo <= 1.5 && s.ballOn >= FIELD.length * 0.45) return null;
  if (chance >= 0.5) return 'fieldgoal';
  if (s.ballOn >= FIELD.length * 0.62) return chance >= 0.35 ? 'fieldgoal' : null;
  return 'punt';
}

export function winner(s: ExState): TeamId | 'tie' | null {
  if (!s.over) return null;
  return s.score.home === s.score.away ? 'tie' : s.score.home > s.score.away ? 'home' : 'away';
}

/** "1:23" for a number of seconds. */
export const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.max(0, Math.floor(seconds % 60))).padStart(2, '0')}`;
/** "Q2 1:23". */
export const clockLine = (s: Pick<ExState, 'quarter' | 'clock'>) => `Q${s.quarter} ${clockText(s.clock)}`;
