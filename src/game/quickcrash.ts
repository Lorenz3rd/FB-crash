/**
 * Quick Crash rules (the short four-drive game; the timed game is src/game/exhibition.ts), kept free of any UI so they can be tested on their own.
 *
 * - A coin toss decides who has the ball first.
 * - Each team gets two drives, alternating (A, B, A, B). Every drive starts at the
 *   offense's own 20 yard line.
 * - Four downs to gain 10 yards for a first down.
 * - A drive ends on a touchdown (7 points: there is no kicking yet, so the extra point
 *   is automatic), a turnover (interception or fumble), a safety (2 points to the
 *   defense), or failing to convert on 4th down.
 * - Whoever has more points after the four drives wins.
 *
 * Ball spots are yards from the offense's own goal line (0) toward the opponent's (80),
 * the same coordinates as the simulation's lineOfScrimmage.
 */
import { fieldFor, GameMode, PlayResult } from '../sim';

export type TeamId = 'home' | 'away';
export const other = (t: TeamId): TeamId => (t === 'home' ? 'away' : 'home');

export const DRIVES_PER_TEAM = 2;
export const DRIVE_START = 20;
export const FIRST_DOWN_YARDS = 10;
export const TOUCHDOWN_POINTS = 7;
export const SAFETY_POINTS = 2;

export type DriveEnd = 'touchdown' | 'interception' | 'fumble' | 'downs' | 'safety';

export interface DriveSummary {
  offense: TeamId;
  plays: number;
  yards: number;
  end: DriveEnd;
  points: number;
}

export interface GameState {
  /** 7v7 (80-yard field) or 11v11 (100-yard field). */
  mode: GameMode;
  score: Record<TeamId, number>;
  /** Who had the ball first (won the toss and took it, or the toss loser if the winner deferred). */
  firstOffense: TeamId;
  /** Index of the current drive, 0-3. Equal to the total number of drives when the game is over. */
  drive: number;
  offense: TeamId;
  ballOn: number;
  down: number;
  /** Ball spot needed for a first down (FIELD.length when it is goal to go). */
  lineToGain: number;
  drivePlays: number;
  driveStart: number;
  drives: DriveSummary[];
  over: boolean;
}

export const totalDrives = () => DRIVES_PER_TEAM * 2;

export function newGame(firstOffense: TeamId, mode: GameMode = '7v7'): GameState {
  return {
    mode,
    score: { home: 0, away: 0 },
    firstOffense,
    drive: 0,
    offense: firstOffense,
    ballOn: DRIVE_START,
    down: 1,
    lineToGain: DRIVE_START + FIRST_DOWN_YARDS,
    drivePlays: 0,
    driveStart: DRIVE_START,
    drives: [],
    over: false,
  };
}

/** What a play did to the game, for the play-by-play. */
export interface PlayOutcome {
  /** Headline such as "Complete, 12 yds" or "TOUCHDOWN". */
  text: string;
  firstDown: boolean;
  driveEnded: DriveEnd | null;
  points: { team: TeamId; points: number } | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Apply one simulated play to the game. Returns a new state and what happened. */
export function applyPlay(state: GameState, r: PlayResult): { state: GameState; outcome: PlayOutcome } {
  if (state.over) throw new Error('The game is over.');
  const s: GameState = { ...state, score: { ...state.score }, drives: [...state.drives], drivePlays: state.drivePlays + 1 };
  const off = s.offense;
  const def = other(off);
  const FIELD = fieldFor(s.mode);
  const gained = r.kind === 'incomplete' || r.kind === 'interception' ? 0 : r.yards;
  const spot = round1(Math.min(FIELD.length, s.ballOn + gained));
  const yd = (n: number) => `${Math.round(n)} yd${Math.abs(Math.round(n)) === 1 ? '' : 's'}`;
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

  let end: DriveEnd | null = null;
  let points: PlayOutcome['points'] = null;
  let firstDown = false;

  if (r.kind === 'interception' || r.kind === 'fumble') {
    end = r.kind;
  } else if (r.touchdown || spot >= FIELD.length) {
    end = 'touchdown';
    points = { team: off, points: TOUCHDOWN_POINTS };
    text = `${text}. TOUCHDOWN!`;
  } else if (spot <= 0) {
    end = 'safety';
    points = { team: def, points: SAFETY_POINTS };
    text = `${text}. SAFETY!`;
  } else {
    s.ballOn = spot;
    if (spot >= s.lineToGain) {
      firstDown = true;
      s.down = 1;
      s.lineToGain = Math.min(FIELD.length, spot + FIRST_DOWN_YARDS);
      text = `${text}. First down!`;
    } else if (s.down >= 4) {
      end = 'downs';
      text = `${text}. Turnover on downs.`;
    } else {
      s.down += 1;
    }
  }

  if (points) s.score[points.team] += points.points;
  if (end) {
    s.drives.push({ offense: off, plays: s.drivePlays, yards: round1((end === 'touchdown' ? FIELD.length : Math.max(0, spot)) - s.driveStart), end, points: points?.team === off ? points.points : 0 });
    s.drive += 1;
    if (s.drive >= totalDrives()) {
      s.over = true;
    } else {
      s.offense = def;
      s.ballOn = DRIVE_START;
      s.driveStart = DRIVE_START;
      s.down = 1;
      s.lineToGain = DRIVE_START + FIRST_DOWN_YARDS;
      s.drivePlays = 0;
    }
  }
  return { state: s, outcome: { text, firstDown, driveEnded: end, points } };
}

/** "Own 20", "Opp 35" or "Midfield" for a ball spot. */
export function spotName(ballOn: number, mode: GameMode = '7v7'): string {
  const FIELD = fieldFor(mode);
  const b = Math.round(ballOn);
  const half = FIELD.length / 2;
  if (b === half) return 'Midfield';
  return b < half ? `Own ${b}` : `Opp ${FIELD.length - b}`;
}

const ORD = ['', '1st', '2nd', '3rd', '4th'];
/** "3rd & 4" or "1st & Goal". */
export function downAndDistance(s: Pick<GameState, 'mode' | 'lineToGain' | 'ballOn' | 'down'>): string {
  const FIELD = fieldFor(s.mode);
  const toGo = s.lineToGain - s.ballOn;
  const dist = s.lineToGain >= FIELD.length ? 'Goal' : toGo < 1 ? 'Inches' : String(Math.round(toGo));
  return `${ORD[s.down]} & ${dist}`;
}

export function winner(s: GameState): TeamId | 'tie' | null {
  if (!s.over) return null;
  return s.score.home === s.score.away ? 'tie' : s.score.home > s.score.away ? 'home' : 'away';
}

/** Which drive of its two this is for the team on offense (1 or 2). */
export const teamDriveNumber = (s: GameState) => Math.floor(s.drive / 2) + 1;
