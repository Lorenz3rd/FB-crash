/**
 * Head-To-Head, the PC side. Bundled by `npm run build:web` into site/h2h.html and served by
 * the game server (`npm run h2h`, server/h2h.ts), which relays messages to the phones.
 *
 * This page runs the whole game: it keeps both rosters, the coin toss and the game state
 * (src/game/exhibition.ts), simulates each snap once both phones have called a play, and
 * shows it in the 3D view. All menus live on the phones (web/phone.ts); the PC only shows
 * the join screen, the coin toss, the 3D game and the final score.
 *
 * Player 1 (first to join) is the home team and calls the coin toss.
 */
import { ALL_DEF_SLOTS, ALL_OFF_SLOTS, DefensivePlay, fieldGoalChance, KickResult, KickType, OffensivePlay, pickKicker, PlayResult, simulateKick, simulatePlay } from '../src/sim';
import { applyPlay, downAndDistance, GameState, newGame, other, spotName, TeamId, teamDriveNumber, DRIVES_PER_TEAM, winner } from '../src/game/quickcrash';
import * as ex from '../src/game/exhibition';
import { addKick, addPlay, BoxScore, newBoxScore } from '../src/game/boxscore';
import { renderBoxScore } from './boxscore-ui';
import { setCardMode } from './playcards';
import { playbookFor } from '../src/game/playbook';
import { defaultTeam, lineups, setKind, swapPositions, Team } from '../src/game/team';
import { HUMAN } from '../src/game/characters';
import { describe } from './playcards';
import type { Recorded } from './anim';
import { CallChoice, GameConfig, JoinStage, MAX_TEAM_NAME, PhoneToHost, PhoneView, RosterRow, TEAM_PALETTE } from './h2h-protocol';
import QRCode from 'qrcode';
import { openRelay } from './relay';
import { lookOf, renderCharacterSelect } from './charselect';
import type { GameView, HuddleSpec, TeamColors } from './replay3d';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type Screen = 'lobby' | 'offline' | 'characters' | 'toss' | 'game' | 'final';
function show(screen: Screen) {
  for (const el of document.querySelectorAll<HTMLElement>('.screen')) el.hidden = el.id !== screen;
}

/** What Player 1 picked on their phone: Exhibition or Quick Crash, 7 v 7 or 11 v 11. */
let config: GameConfig = { kind: 'exhibition', mode: '7v7', quarterMinutes: ex.DEFAULT_QUARTER_MINUTES };
const pb = () => playbookFor(config.mode);
const QUARTER_CHOICES = ex.QUARTER_MINUTES_CHOICES;

/** Check a config sent from a phone. */
function cleanConfig(c: unknown): GameConfig | null {
  const m = c as Partial<GameConfig> | undefined;
  if (!m || (m.kind !== 'exhibition' && m.kind !== 'quick') || (m.mode !== '7v7' && m.mode !== '11v11')) return null;
  const minutes = QUARTER_CHOICES.includes(Number(m.quarterMinutes)) ? Number(m.quarterMinutes) : ex.DEFAULT_QUARTER_MINUTES;
  return { kind: m.kind, mode: m.mode, quarterMinutes: minutes };
}

// ---------------------------------------------------------------- players

interface Player {
  clientId: string;
  team: TeamId;
  name: string;
  color: number;
  stage: JoinStage;
  roster: Team;
  /** Done picking characters. */
  picksReady: boolean;
  connected: boolean;
}

const players: Player[] = [];
const seatOf = (p: Player): 1 | 2 => (p.team === 'home' ? 1 : 2);
const byTeam = (t: TeamId) => players.find((p) => p.team === t)!;
const opponentOf = (p: Player) => players.find((q) => q !== p) ?? null;
const colorsOf = (p: Player): TeamColors => {
  const c = TEAM_PALETTE[p.color];
  return { jersey: c.jersey, trim: c.trim, helmet: c.helmet };
};
const asRows = (team: Team): RosterRow[] => team.map((c) => ({ name: c.name, off: c.off, def: c.def, stats: { ...c.stats }, kind: c.kind ?? HUMAN }));

type Phase = 'lobby' | 'select' | 'toss' | 'game' | 'over';
let phase: Phase = 'lobby';

interface Toss {
  call?: 'heads' | 'tails';
  result?: 'heads' | 'tails';
  winner?: TeamId;
  choice?: 'receive' | 'defer';
}
let toss: Toss = {};

type Game = GameState | ex.ExState;
const isEx = (g: Game): g is ex.ExState => 'quarter' in g;
let game: Game = newGame('home', config.mode);
/** Per-character stats for the game in progress. */
let box: BoxScore = newBoxScore();
/** The last big thing that happened (score, kick, turnover, end of a quarter), shown in the 3D view's score pill. */
let note = '';
/** Plays called for the next snap, by team. */
let calls: Partial<Record<TeamId, OffensivePlay | DefensivePlay>> = {};
let running = false;
let lastText: string | undefined;

// ---------------------------------------------------------------- relay

let roomCode = '';
const relay = openRelay({
  hello: () => ({ t: 'host' }),
  onStatus: (up) => {
    if (!up && !roomCode) show('offline');
  },
  onMessage: (m) => {
    if (m.t === 'room') {
      // A new room (first connect, or the server restarted): everyone has to join again.
      const fresh = !!roomCode;
      roomCode = String(m.code);
      $('room-code').textContent = roomCode;
      showJoinLinks((m.joinUrls as string[] | undefined) ?? [String(m.joinUrl)]);
      if (fresh) resetToLobby();
      else show('lobby');
      renderLobby();
    } else if (m.t === 'phone') {
      onPhone(String(m.clientId));
    } else if (m.t === 'left') {
      onLeft(String(m.clientId));
    } else if (m.t === 'from') {
      onPhoneMessage(String(m.clientId), m.data as PhoneToHost);
    }
  },
});

/**
 * The QR code and link for phones. A PC can have several network addresses (Wi-Fi, wired,
 * virtual adapters); the server lists its best guess first, and the others are buttons here
 * in case phones time out on the first one.
 */
function showJoinLinks(urls: string[]) {
  const pickLink = (i: number) => {
    $('join-url').textContent = urls[i];
    QRCode.toString(urls[i], { type: 'svg', margin: 1, color: { dark: '#17336b', light: '#ffffff' } }).then((svg) => ($('qr').innerHTML = svg));
    for (const [j, b] of [...$('join-alts').querySelectorAll('button')].entries()) b.classList.toggle('active', j === i);
  };
  const alts = $('join-alts');
  alts.innerHTML = '';
  alts.hidden = urls.length < 2;
  if (urls.length > 1) {
    alts.append(Object.assign(document.createElement('span'), { textContent: "Phones can't connect? Try:" }));
    urls.forEach((u, i) => {
      const b = Object.assign(document.createElement('button'), { textContent: new URL(u).hostname });
      b.onclick = () => pickLink(i);
      alts.append(b);
    });
  }
  pickLink(0);
}

const sendTo = (clientId: string, data: unknown) => relay.send({ t: 'send', to: clientId, data });

function onPhone(clientId: string) {
  let p = players.find((q) => q.clientId === clientId);
  if (!p) {
    if (players.length >= 2 || phase !== 'lobby') {
      sendTo(clientId, fullView());
      return;
    }
    const team: TeamId = players.some((q) => q.team === 'home') ? 'away' : 'home';
    const taken = players.map((q) => q.color);
    const color = TEAM_PALETTE.findIndex((_, i) => !taken.includes(i));
    p = { clientId, team, name: team === 'home' ? 'Player 1' : 'Player 2', color: Math.max(0, color), stage: 'setup', roster: defaultTeam(team.toUpperCase(), config.mode), picksReady: false, connected: true };
    players.push(p);
  }
  p.connected = true;
  broadcast();
}

function onLeft(clientId: string) {
  const p = players.find((q) => q.clientId === clientId);
  if (!p) return;
  p.connected = false;
  // Someone who left before picking a team gives up the spot.
  if (phase === 'lobby' && p.stage === 'setup') players.splice(players.indexOf(p), 1);
  broadcast();
}

function onPhoneMessage(clientId: string, msg: PhoneToHost) {
  const p = players.find((q) => q.clientId === clientId);
  if (!msg || typeof msg !== 'object') return;
  if (msg.k === 'hello') {
    if (p) sendTo(clientId, viewFor(p));
    else onPhone(clientId);
    return;
  }
  if (!p) return;
  switch (msg.k) {
    case 'team': {
      if (phase !== 'lobby') return;
      const name = String(msg.name ?? '').trim().slice(0, MAX_TEAM_NAME);
      const color = Number(msg.color);
      const opp = opponentOf(p);
      if (!(color >= 0 && color < TEAM_PALETTE.length) || (opp && opp.stage !== 'setup' && opp.color === color)) return;
      p.name = name || (p.team === 'home' ? 'Player 1' : 'Player 2');
      p.color = color;
      // Player 1's phone also picks the game. A different field size means new default rosters for both teams.
      const cfg = p.team === 'home' ? cleanConfig(msg.config) : null;
      if (cfg) {
        const modeChanged = cfg.mode !== config.mode;
        config = cfg;
        if (modeChanged) for (const q of players) q.roster = defaultTeam(q.team.toUpperCase(), config.mode);
      }
      p.stage = 'ready';
      if (players.length === 2 && players.every((q) => q.stage === 'ready')) setTimeout(startSelect, 1200);
      break;
    }
    case 'kind': {
      const i = Number(msg.index);
      if (phase !== 'select' || p.picksReady || !(i >= 0 && i < p.roster.length) || typeof msg.kind !== 'string') return;
      setKind(p.roster, i, msg.kind, config.mode);
      select?.refresh();
      break;
    }
    case 'swap':
      if ((phase === 'select' && !p.picksReady) || (phase === 'game' && !running)) {
        if (msg.side === 'off' || msg.side === 'def') swapPositions(p.roster, msg.side, String(msg.a), String(msg.b));
        if (phase === 'select') select?.refresh();
      }
      break;
    case 'picks-ready':
      if (phase !== 'select') return;
      p.picksReady = !!msg.ready;
      if (players.length === 2 && players.every((q) => q.picksReady)) setTimeout(startToss, 800);
      break;
    case 'toss-call':
      if (phase === 'toss' && p.team === 'home' && !toss.call && (msg.call === 'heads' || msg.call === 'tails')) flipCoin(msg.call);
      break;
    case 'toss-choose':
      if (phase === 'toss' && toss.winner === p.team && !toss.choice && (msg.choice === 'receive' || msg.choice === 'defer')) chooseToss(msg.choice);
      break;
    case 'call':
      if (phase === 'game' && !running) takeCall(p, msg.play);
      break;
  }
  broadcast();
}

// ---------------------------------------------------------------- what each phone sees

function fullView(): PhoneView {
  return { k: 'state', phase: 'full', stage: 'setup', seat: 2, name: '', color: 0, taken: [], roster: [], picksReady: false, oppPicksReady: false, config, opponent: null };
}

function viewFor(p: Player): PhoneView {
  const opp = opponentOf(p);
  const v: PhoneView = {
    k: 'state',
    phase: phase === 'lobby' ? 'lobby' : phase === 'select' ? 'select' : phase === 'toss' ? 'toss' : phase === 'over' ? 'over' : running ? 'running' : 'call',
    stage: p.stage,
    seat: seatOf(p),
    name: p.name,
    color: p.color,
    taken: opp && opp.stage !== 'setup' ? [opp.color] : [],
    roster: asRows(p.roster),
    picksReady: p.picksReady,
    oppPicksReady: !!opp?.picksReady,
    config,
    opponent: opp ? { name: opp.name, color: opp.color, stage: opp.stage, connected: opp.connected } : null,
  };
  if (phase === 'toss') {
    v.toss = { caller: p.team === 'home', call: toss.call, result: toss.result, youWon: toss.winner ? toss.winner === p.team : undefined, choice: toss.choice };
  }
  if (phase === 'game' || phase === 'over') {
    const them = other(p.team);
    const mine = game.offense === p.team;
    const kickoffNext = isEx(game) && game.phase === 'kickoff' && !game.over;
    v.game = {
      onOffense: mine,
      you: game.score[p.team],
      them: game.score[them],
      situation: kickoffNext ? 'Kickoff' : `${downAndDistance(game)} at ${spotFor(game.ballOn, game.offense, p.team)}`,
      drive: isEx(game) ? ex.clockLine(game) : `${mine ? 'Your' : 'Their'} drive ${teamDriveNumber(game)} of ${DRIVES_PER_TEAM}`,
      last: lastText,
      called: calls[p.team]?.name,
      oppCalled: !!calls[them],
    };
    if (kickoffNext) v.game.kickoff = mine ? 'kick' : 'receive';
    else if (isEx(game) && mine && !game.over) {
      const fg = kickInfo(game, 'fieldgoal');
      v.game.kicks = { punt: game.down >= 4, fieldGoal: fg.chance >= 0.05 ? { yards: fg.yards, chance: fg.chance } : undefined };
    }
  }
  if (phase === 'over') {
    const w = isEx(game) ? ex.winner(game) : winner(game);
    v.final = { you: game.score[p.team], them: game.score[other(p.team)], result: w === 'tie' ? 'tie' : w === p.team ? 'win' : 'loss' };
  }
  return v;
}

function broadcast() {
  for (const p of players) if (p.connected) sendTo(p.clientId, viewFor(p));
  renderLobby();
}

// ---------------------------------------------------------------- lobby screen

const STAGE_TEXT: Record<JoinStage, string> = { setup: 'Picking a team name…', ready: 'Ready!' };

function renderLobby() {
  for (const seat of [1, 2] as const) {
    const el = $(`slot-${seat}`);
    const p = players.find((q) => seatOf(q) === seat);
    el.innerHTML = '';
    el.classList.toggle('filled', !!p);
    el.classList.toggle('ready', p?.stage === 'ready');
    const label = Object.assign(document.createElement('div'), { className: 'h2h-seat', textContent: `Player ${seat}` });
    if (!p) {
      el.append(label, Object.assign(document.createElement('div'), { className: 'h2h-wait', textContent: 'Scan to join' }));
      continue;
    }
    const pal = TEAM_PALETTE[p.color];
    const badge = Object.assign(document.createElement('div'), { className: 'h2h-badge' });
    badge.style.background = pal.css;
    badge.style.borderColor = pal.ink;
    const name = Object.assign(document.createElement('div'), { className: 'h2h-name', textContent: p.stage === 'setup' ? 'Joined' : p.name });
    const st = Object.assign(document.createElement('div'), { className: 'h2h-stage', textContent: p.connected ? STAGE_TEXT[p.stage] : 'Reconnecting…' });
    el.append(label, badge, name, st);
  }
  const n = players.length;
  $('lobby-status').textContent =
    n < 2 ? (n ? 'Waiting for Player 2…' : 'Waiting for players…') : players.every((p) => p.stage === 'ready') ? 'Both teams are ready. Starting!' : 'Set up your teams on your phones.';
}

// ---------------------------------------------------------------- character select

/** Both teams have joined: pick characters on the phones or the TV, then the coin toss. */
let select: { refresh(): void } | null = null;
function startSelect() {
  if (phase !== 'lobby' || players.length < 2 || !players.every((p) => p.stage === 'ready')) return;
  phase = 'select';
  const side = (t: TeamId) => {
    const p = byTeam(t);
    const pal = TEAM_PALETTE[p.color];
    return { label: p.name, team: p.roster, color: pal.css, ink: pal.ink };
  };
  for (const p of players) p.picksReady = false;
  // Picks made on the TV go to the phones; picks made on a phone redraw the TV (select.refresh()).
  select = renderCharacterSelect($('chs-select'), { home: side('home'), away: side('away'), mode: config.mode, onChange: broadcast });
  show('characters');
  broadcast();
}
$('chs-continue').onclick = startToss;

// ---------------------------------------------------------------- coin toss

function startToss() {
  if (phase !== 'select' || players.length < 2) return;
  phase = 'toss';
  toss = {};
  $('coin').className = 'coin';
  $('toss-text').textContent = `${byTeam('home').name}, call it on your phone!`;
  show('toss');
  broadcast();
}

function flipCoin(call: 'heads' | 'tails') {
  toss.call = call;
  const side: 'heads' | 'tails' = Math.random() < 0.5 ? 'heads' : 'tails';
  $('toss-text').textContent = `${byTeam('home').name} calls ${call}…`;
  const coin = $('coin');
  coin.className = 'coin';
  void coin.offsetWidth; // restart the flip animation
  coin.classList.add(side === 'heads' ? 'flip-heads' : 'flip-tails');
  setTimeout(() => {
    toss.result = side;
    toss.winner = side === call ? 'home' : 'away';
    $('toss-text').textContent = `It's ${side[0].toUpperCase() + side.slice(1)}! ${byTeam(toss.winner).name} wins the toss.`;
    broadcast();
  }, 1700);
}

function chooseToss(choice: 'receive' | 'defer') {
  toss.choice = choice;
  const w = byTeam(toss.winner!);
  $('toss-text').textContent = `${w.name} elects to ${choice}.`;
  const first = choice === 'receive' ? w.team : other(w.team);
  setTimeout(() => startGame(first), 2200);
}

// ---------------------------------------------------------------- game

function startGame(first: TeamId) {
  // `first` receives the opening kickoff (Exhibition) or gets the ball first (Quick Crash).
  game = config.kind === 'exhibition' ? ex.newGame(first, config.mode, config.quarterMinutes) : newGame(first, config.mode);
  box = newBoxScore();
  note = '';
  calls = {};
  running = false;
  lastText = undefined;
  phase = 'game';
  setCardMode(config.mode);
  // A 3D view left open for the other field size can't be reused.
  if (view && viewMode !== config.mode) view.close();
  show('game');
  openView()
    .then((v) => v.huddle(huddleSpec(game, false), true))
    .catch((err) => alert(`Could not open the 3D view: ${(err as Error).message}`));
  broadcast();
}

/** "HOME's 20" or "midfield"; `viewer` turns it into "your 20" / "their 35". */
function spotFor(ballOn: number, offense: TeamId, viewer?: TeamId) {
  const n = spotName(ballOn, game.mode);
  if (n === 'Midfield') return 'midfield';
  const own = n.startsWith('Own');
  const side = own ? offense : other(offense);
  const yard = n.split(' ')[1];
  if (viewer) return `${side === viewer ? 'your' : 'their'} ${yard}`;
  return `${byTeam(side).name}'s ${yard}`;
}

function resolveCall(p: Player, choice: CallChoice): OffensivePlay | DefensivePlay | null {
  const onOffense = game.offense === p.team;
  if (choice && 'book' in choice) {
    const list = onOffense ? pb().offense : pb().defense;
    return list[Number(choice.book)] ?? null;
  }
  const play = choice && 'custom' in choice ? choice.custom : null;
  if (!play || typeof play !== 'object') return null;
  // A drawn offense has a play type and formation; a drawn defense has assignments.
  if (onOffense) return 'type' in play && 'formation' in play ? play : null;
  return 'assignments' in play && 'alignment' in play ? play : null;
}

function takeCall(p: Player, choice: CallChoice) {
  if (game.over || (isEx(game) && game.phase === 'kickoff' && !(choice && 'kick' in choice))) return;
  if (choice && 'kick' in choice) return takeKick(p, choice.kick);
  const play = resolveCall(p, choice);
  if (!play) return;
  calls[p.team] = play;
  if (calls.home && calls.away) setTimeout(runSnap, 300);
}

let view: GameView | null = null;
let viewMode: GameConfig['mode'] = '7v7';
let viewLoading: Promise<GameView> | null = null;

function openView(): Promise<GameView> {
  if (view) return Promise.resolve(view);
  if (viewLoading) return viewLoading;
  $('busy').hidden = false;
  viewLoading = import('./replay3d')
    .then(({ openGameView }) => {
      viewMode = config.mode;
      view = openGameView({
        closeLabel: '✕ Quit game',
        confirmClose: () => confirm('Quit this game? Both phones go back to the join screen.'),
        closeOnEsc: false,
        onClose: onViewClosed,
        onPause: () => openBox(),
        mode: config.mode,
        looks: (id) => lookOf(players.map((p) => p.roster), id),
      });
      return view;
    })
    .finally(() => {
      $('busy').hidden = true;
      viewLoading = null;
    });
  return viewLoading;
}

function onViewClosed() {
  view = null;
  boxEl.hidden = true;
  if (phase === 'game') resetToLobby(true);
}

/** Back to the join screen. `keepPlayers` keeps both teams and goes back to character select. */
function resetToLobby(keepPlayers = false) {
  phase = 'lobby';
  running = false;
  calls = {};
  toss = {};
  if (!keepPlayers) players.length = 0;
  show('lobby');
  broadcast();
  // Quitting a game keeps both teams: straight back to character select.
  if (keepPlayers && players.length === 2) startSelect();
}

const lineupFor = (state: Game) => {
  const off = lineups(byTeam(state.offense).roster).off;
  const def = lineups(byTeam(other(state.offense)).roster).def;
  return [
    ...ALL_OFF_SLOTS.filter((slot) => off[slot]).map((slot) => ({ id: off[slot]!.id, slot, side: 'off' as const })),
    ...ALL_DEF_SLOTS.filter((slot) => def[slot]).map((slot) => ({ id: def[slot]!.id, slot, side: 'def' as const })),
  ];
};

const scoreLine = (s: Game) => `${isEx(s) ? `${ex.clockLine(s)}  ·  ` : ''}${byTeam('home').name.toUpperCase()} ${s.score.home}  ·  ${byTeam('away').name.toUpperCase()} ${s.score.away}`;
const sideColors = (s: Game) => ({ off: colorsOf(byTeam(s.offense)), def: colorsOf(byTeam(other(s.offense))) });

const kickoffDue = (s: Game) => isEx(s) && s.phase === 'kickoff' && !s.over;

function huddleSpec(state: Game, flip: boolean): HuddleSpec {
  return {
    ballX: state.ballOn,
    players: lineupFor(state),
    colors: sideColors(state),
    flip,
    firstDownX: kickoffDue(state) ? undefined : state.lineToGain,
    hud: `${note ? `${note}   ·   ` : ''}${scoreLine(state)}   ·   ${kickoffDue(state) ? 'Kickoff' : `${downAndDistance(state)} at ${spotFor(state.ballOn, state.offense)}`}`,
  };
}

// ---- kicks (Exhibition only)

/** Who would kick for the team with the ball, how long a field goal is and its chance. */
function kickInfo(state: ex.ExState, type: KickType) {
  const off = lineups(byTeam(state.offense).roster).off;
  const yards = ex.fieldGoalLength(state);
  const slot = pickKicker(type, off, yards);
  const { strength, agility } = off[slot]!.stats;
  return { yards, chance: fieldGoalChance({ strength, agility }, yards) };
}

/** The kicking team's phone asked for a kickoff, punt or field goal. */
function takeKick(p: Player, type: KickType) {
  if (!isEx(game) || game.over || running || game.offense !== p.team) return;
  if (type === 'kickoff' ? game.phase !== 'kickoff' : game.phase !== 'scrimmage') return;
  if (type === 'punt' && game.down < 4) return;
  if (type === 'fieldgoal' && kickInfo(game, 'fieldgoal').chance < 0.05) return;
  calls = {};
  void runKick(type);
}

async function runKick(type: KickType) {
  if (running || phase !== 'game' || !isEx(game)) return;
  running = true;
  const before = game;
  const kicker = byTeam(before.offense);
  const receiver = byTeam(other(before.offense));
  let result: KickResult;
  try {
    result = simulateKick(type, lineups(kicker.roster).off, lineups(receiver.roster).def, { seed: 1 + Math.floor(Math.random() * 999999), record: true, lineOfScrimmage: before.ballOn, mode: before.mode });
  } catch (err) {
    console.error(err);
    running = false;
    lastText = "That kick couldn't be run. Try again.";
    broadcast();
    return;
  }
  broadcast();
  const verb = { kickoff: 'kicks off', punt: 'punts', fieldgoal: `tries a ${result.distance}-yard field goal` }[type];
  await showSnap(result, before, `${kicker.name} ${verb}`);
}

async function runSnap() {
  if (running || phase !== 'game' || !calls.home || !calls.away || game.over || (isEx(game) && game.phase === 'kickoff')) return;
  running = true;
  const before = game;
  const offTeam = byTeam(before.offense);
  const defTeam = byTeam(other(before.offense));
  const offPlay = calls[offTeam.team] as OffensivePlay;
  const defPlay = calls[defTeam.team] as DefensivePlay;
  let result: PlayResult;
  try {
    const seed = 1 + Math.floor(Math.random() * 999999);
    result = simulatePlay(lineups(offTeam.roster).off, lineups(defTeam.roster).def, offPlay, defPlay, { seed, record: true, lineOfScrimmage: before.ballOn, mode: before.mode });
  } catch (err) {
    // A drawn play the sim can't run: both teams call again.
    console.error(err);
    running = false;
    calls = {};
    lastText = "That play couldn't be run. Call another.";
    broadcast();
    return;
  }
  calls = {};
  broadcast();
  await showSnap(result, before, `${offTeam.name}: ${offPlay.name}  vs  ${defTeam.name}: ${defPlay.name}   ·   ${downAndDistance(before)}`);
}

/** Run a finished play or kick in the 3D view, then count it. */
async function showSnap(result: Recorded, before: Game, hud: string) {
  let v: GameView;
  try {
    v = await openView();
  } catch (err) {
    alert(`Could not open the 3D view: ${(err as Error).message}`);
    running = false;
    broadcast();
    return;
  }
  const kick = 'kickT' in result;
  v.run(result, describe, {
    colors: sideColors(before),
    firstDownX: kick ? undefined : before.lineToGain,
    hud,
    onDone: () => afterSnap(before, result),
  });
}

const QUARTER_END = ['', 'End of the 1st quarter.', 'Halftime.', 'End of the 3rd quarter.', 'Final.'];

function afterSnap(before: Game, result: Recorded) {
  if (phase !== 'game') return;
  const off = lineups(byTeam(before.offense).roster).off;
  const def = lineups(byTeam(other(before.offense)).roster).def;
  note = '';
  if (isEx(before)) {
    const kick = 'kickT' in result;
    const { state, outcome } = kick ? ex.applyKick(before, result as KickResult) : ex.applyPlay(before, result as PlayResult);
    box = kick ? addKick(box, before.offense, off, def, result as KickResult) : addPlay(box, before.offense, off, def, result as PlayResult);
    game = state;
    lastText = outcome.text;
    note = [outcome.change ? outcome.text : '', outcome.quarterEnded ? QUARTER_END[outcome.quarterEnded] : ''].filter(Boolean).join(' ');
  } else {
    const { state, outcome } = applyPlay(before, result as PlayResult);
    box = addPlay(box, before.offense, off, def, result as PlayResult);
    game = state;
    lastText = outcome.text;
  }
  running = false;
  if (game.over) {
    phase = 'over';
    setTimeout(() => {
      view?.close();
      showFinal();
    }, 2500);
  } else {
    view?.huddle(huddleSpec(game, game.offense !== before.offense));
  }
  broadcast();
}

function showFinal() {
  const w = isEx(game) ? ex.winner(game) : winner(game);
  $('final-title').textContent = w === 'tie' ? "It's a tie!" : `${byTeam(w as TeamId).name} wins! 🏆`;
  $('final-score').textContent = `${byTeam('home').name} ${game.score.home}  ·  ${byTeam('away').name} ${game.score.away}`;
  const t = $<HTMLTableElement>('final-drives');
  if (isEx(game)) {
    t.innerHTML = '<tr><th>Quarter</th><th>Team</th><th>Score</th><th>Points</th></tr>';
    for (const sp of game.scoring) {
      const r = t.insertRow();
      for (const val of [`Q${sp.quarter}`, byTeam(sp.team).name, sp.text, String(sp.points)]) r.insertCell().textContent = val;
    }
    show('final');
    return;
  }
  t.innerHTML = '<tr><th>Drive</th><th>Team</th><th>Plays</th><th>Yards</th><th>Result</th><th>Points</th></tr>';
  const how = { touchdown: 'Touchdown', interception: 'Interception', fumble: 'Fumble', downs: 'Turnover on downs', safety: 'Safety' };
  (game as GameState).drives.forEach((d, i) => {
    const r = t.insertRow();
    for (const val of [String(i + 1), byTeam(d.offense).name, String(d.plays), String(Math.round(d.yards)), how[d.end], String(d.points)]) r.insertCell().textContent = val;
  });
  show('final');
}

// ---------------------------------------------------------------- box score
// The pause menu in the 3D view (top-left button) and a viewer on the final screen.

const boxEl = $('boxscore');
let boxTeam: TeamId = 'home';
let boxFinal = false;

function renderBox() {
  $('bx-home').textContent = byTeam('home').name;
  $('bx-away').textContent = byTeam('away').name;
  $('bx-home').classList.toggle('active', boxTeam === 'home');
  $('bx-away').classList.toggle('active', boxTeam === 'away');
  $('bx-score').textContent = scoreLine(game);
  renderBoxScore($('bx-body'), box, boxTeam, byTeam(boxTeam).roster);
}
function openBox(final = false) {
  boxFinal = final;
  $('bx-title').textContent = final ? 'Final box score' : 'Paused · Box score';
  $('bx-close').textContent = final ? '✕ Close' : '▶ Resume';
  $('bx-quit').hidden = final;
  $('bx-crowd').hidden = final || !view;
  renderCrowd();
  boxEl.hidden = false;
  renderBox();
}
function renderCrowd() {
  $('bx-crowd').textContent = (view?.crowdOn ?? true) ? '🔊 Crowd: On' : '🔇 Crowd: Off';
}
$('bx-crowd').onclick = () => {
  view?.setCrowd(!view.crowdOn);
  renderCrowd();
};
function closeBox() {
  boxEl.hidden = true;
  if (!boxFinal) view?.setPaused(false);
}
$('bx-home').onclick = () => ((boxTeam = 'home'), renderBox());
$('bx-away').onclick = () => ((boxTeam = 'away'), renderBox());
$('bx-close').onclick = closeBox;
$('bx-quit').onclick = () => {
  if (!confirm('Quit this game? Both phones go back to character select.')) return;
  boxEl.hidden = true;
  view?.close();
};
$('final-box').onclick = () => openBox(true);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !boxEl.hidden) closeBox();
});

// Rematch: same teams and rosters, new coin toss.
$('again').onclick = () => {
  if (players.length < 2) return resetToLobby();
  phase = 'select';
  for (const p of players) p.stage = 'ready';
  startToss();
};

// Exposed for automated checks.
(window as unknown as { fbH2H: unknown }).fbH2H = { state: () => ({ phase, game, players, toss, running, calls }), view: () => view };

$('retry').onclick = () => location.reload();
