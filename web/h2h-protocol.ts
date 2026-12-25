/**
 * Messages between the Head-To-Head host (the PC, web/h2h.ts) and the phones (web/phone.ts).
 * They travel inside the relay server's {t:'send'} envelopes (server/h2h.ts).
 */
import type { DefensivePlay, GameMode, KickType, OffensivePlay, Stats } from '../src/sim';
import type { AnyDefSlot, AnyOffSlot } from '../src/sim';

/** Team color choices. `css` is the jersey color for phone and lobby swatches. */
export const TEAM_PALETTE = [
  { name: 'Gold', jersey: 0xffc928, trim: 0x2b5bd7, helmet: 0x2b5bd7, css: '#ffc928', ink: '#2b5bd7' },
  { name: 'Red', jersey: 0xe8413c, trim: 0xffffff, helmet: 0x8a1c1c, css: '#e8413c', ink: '#8a1c1c' },
  { name: 'Blue', jersey: 0x2b6fe8, trim: 0xffffff, helmet: 0x17336b, css: '#2b6fe8', ink: '#17336b' },
  { name: 'Green', jersey: 0x2fb344, trim: 0xffe14a, helmet: 0x17602a, css: '#2fb344', ink: '#17602a' },
  { name: 'Purple', jersey: 0x8a4fd8, trim: 0xffd21f, helmet: 0x4a2380, css: '#8a4fd8', ink: '#4a2380' },
  { name: 'Orange', jersey: 0xff8a1f, trim: 0x1d1d1d, helmet: 0x1d1d1d, css: '#ff8a1f', ink: '#1d1d1d' },
  { name: 'Pink', jersey: 0xff6fb5, trim: 0xffffff, helmet: 0xa8236a, css: '#ff6fb5', ink: '#a8236a' },
  { name: 'Black', jersey: 0x2a2a2e, trim: 0xc8ccd4, helmet: 0xc8ccd4, css: '#2a2a2e', ink: '#c8ccd4' },
] as const;

export const MAX_TEAM_NAME = 16;

/** Exhibition is the timed four-quarter game, Quick Crash the short four-drive one. */
export type GameKind = 'exhibition' | 'quick';

/** What kind of game Player 1 picked. */
export interface GameConfig {
  kind: GameKind;
  mode: GameMode;
  /** Exhibition only. */
  quarterMinutes: number;
}

/**
 * A play the phone picked: one from the playbook (by its place in the list), one drawn in Coach's Call,
 * or (Exhibition, offense only) a punt, a field goal, or the kickoff when this team is kicking.
 */
export type CallChoice = { book: number } | { custom: OffensivePlay | DefensivePlay } | { kick: KickType };

export type PhoneToHost =
  | { k: 'hello' }
  /** Join step. Player 1's phone also carries the game settings. */
  | { k: 'team'; name: string; color: number; config?: GameConfig }
  /** Put a character (src/game/characters.ts id) in roster spot `index`. */
  | { k: 'kind'; index: number; kind: string }
  /** Swap who plays two spots on one side of the ball, e.g. QB and X on offense. Between plays only. */
  | { k: 'swap'; side: 'off' | 'def'; a: string; b: string }
  /** Done (or not done) picking characters. */
  | { k: 'picks-ready'; ready: boolean }
  | { k: 'toss-call'; call: 'heads' | 'tails' }
  | { k: 'toss-choose'; choice: 'receive' | 'defer' }
  | { k: 'call'; play: CallChoice };

export interface RosterRow {
  name: string;
  off: AnyOffSlot;
  def: AnyDefSlot;
  stats: Stats;
  /** Character id (src/game/characters.ts). */
  kind: string;
}

/** Where the player is in joining: picking a name and colors, or done. */
export type JoinStage = 'setup' | 'ready';

/** Everything a phone shows, sent whole after every change. */
export interface PhoneView {
  k: 'state';
  /** lobby: joining; select: picking characters (on the phone or the TV); toss; call: pick a play; running: a play is on the TV; over: final score; full: room has two players. */
  phase: 'lobby' | 'select' | 'toss' | 'call' | 'running' | 'over' | 'full';
  stage: JoinStage;
  /** Player 1 (first to join) or 2. */
  seat: 1 | 2;
  name: string;
  color: number;
  /** Colors the other player already took. */
  taken: number[];
  roster: RosterRow[];
  /** Character select: this player, and the other one, said they're done picking. */
  picksReady: boolean;
  oppPicksReady: boolean;
  /** The game being set up or played (Player 1 picks it). */
  config: GameConfig;
  opponent: { name: string; color: number; stage: JoinStage; connected: boolean } | null;
  toss?: { caller: boolean; call?: 'heads' | 'tails'; result?: 'heads' | 'tails'; youWon?: boolean; choice?: 'receive' | 'defer' };
  game?: {
    onOffense: boolean;
    you: number;
    them: number;
    /** "2nd & 6 at your 34" */
    situation: string;
    /** "Your drive 1 of 2" (Quick Crash) or "Q2 1:23" (Exhibition). */
    drive: string;
    /** Exhibition: this phone's team is kicking off (`kick`) or receiving the kickoff (`receive`). */
    kickoff?: 'kick' | 'receive';
    /** Exhibition, on offense: a punt (4th down) and a field goal are possible. */
    kicks?: { punt: boolean; fieldGoal?: { yards: number; chance: number } };
    /** What happened on the last play, e.g. "Complete, 12 yds". */
    last?: string;
    /** Name of the play this phone called for the next snap, if any. */
    called?: string;
    oppCalled: boolean;
  };
  final?: { you: number; them: number; result: 'win' | 'loss' | 'tie' };
}

export type HostToPhone = PhoneView;
