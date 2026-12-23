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
import { ALL_DEF_SLOTS, ALL_OFF_SLOTS, DefensivePlay, OffensivePlay, PlayResult, simulatePlay } from '../src/sim';
import { applyPlay, downAndDistance, GameState, newGame, other, spotName, TeamId, teamDriveNumber, DRIVES_PER_TEAM, winner } from '../src/game/quickcrash';
import { playbookFor } from '../src/game/playbook';
import { defaultTeam, lineups, setKind, swapPositions, Team } from '../src/game/team';
import { HUMAN } from '../src/game/characters';
import { describe } from './playcards';
import { CallChoice, JoinStage, MAX_TEAM_NAME, PhoneToHost, PhoneView, RosterRow, TEAM_PALETTE } from './h2h-protocol';
import QRCode from 'qrcode';
import { openRelay } from './relay';
import { lookOf, renderCharacterSelect } from './charselect';
import type { GameView, HuddleSpec, TeamColors } from './replay3d';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type Screen = 'lobby' | 'offline' | 'characters' | 'toss' | 'game' | 'final';
function show(screen: Screen) {
  for (const el of document.querySelectorAll<HTMLElement>('.screen')) el.hidden = el.id !== screen;
}

const MODE = '7v7' as const;
const pb = playbookFor(MODE);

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

let game: GameState = newGame('home', MODE);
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
    p = { clientId, team, name: team === 'home' ? 'Player 1' : 'Player 2', color: Math.max(0, color), stage: 'setup', roster: defaultTeam(team.toUpperCase(), MODE), picksReady: false, connected: true };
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
      p.stage = 'ready';
      if (players.length === 2 && players.every((q) => q.stage === 'ready')) setTimeout(startSelect, 1200);
      break;
    }
    case 'kind': {
      const i = Number(msg.index);
      if (phase !== 'select' || p.picksReady || !(i >= 0 && i < p.roster.length) || typeof msg.kind !== 'string') return;
      setKind(p.roster, i, msg.kind, MODE);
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
  return { k: 'state', phase: 'full', stage: 'setup', seat: 2, name: '', color: 0, taken: [], roster: [], picksReady: false, oppPicksReady: false, opponent: null };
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
    opponent: opp ? { name: opp.name, color: opp.color, stage: opp.stage, connected: opp.connected } : null,
  };
  if (phase === 'toss') {
    v.toss = { caller: p.team === 'home', call: toss.call, result: toss.result, youWon: toss.winner ? toss.winner === p.team : undefined, choice: toss.choice };
  }
  if (phase === 'game' || phase === 'over') {
    const them = other(p.team);
    v.game = {
      onOffense: game.offense === p.team,
      you: game.score[p.team],
      them: game.score[them],
      situation: `${downAndDistance(game)} at ${spotFor(game.ballOn, game.offense, p.team)}`,
      drive: `${game.offense === p.team ? 'Your' : 'Their'} drive ${teamDriveNumber(game)} of ${DRIVES_PER_TEAM}`,
      last: lastText,
      called: calls[p.team]?.name,
      oppCalled: !!calls[them],
    };
  }
  if (phase === 'over') {
    const w = winner(game);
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
  select = renderCharacterSelect($('chs-select'), { home: side('home'), away: side('away'), mode: MODE, onChange: broadcast });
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
  game = newGame(first, MODE);
  calls = {};
  running = false;
  lastText = undefined;
  phase = 'game';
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
    const list = onOffense ? pb.offense : pb.defense;
    return list[Number(choice.book)] ?? null;
  }
  const play = choice && 'custom' in choice ? choice.custom : null;
  if (!play || typeof play !== 'object') return null;
  // A drawn offense has a play type and formation; a drawn defense has assignments.
  if (onOffense) return 'type' in play && 'formation' in play ? play : null;
  return 'assignments' in play && 'alignment' in play ? play : null;
}

function takeCall(p: Player, choice: CallChoice) {
  const play = resolveCall(p, choice);
  if (!play) return;
  calls[p.team] = play;
  if (calls.home && calls.away) setTimeout(runSnap, 300);
}

let view: GameView | null = null;
let viewLoading: Promise<GameView> | null = null;

function openView(): Promise<GameView> {
  if (view) return Promise.resolve(view);
  if (viewLoading) return viewLoading;
  $('busy').hidden = false;
  viewLoading = import('./replay3d')
    .then(({ openGameView }) => {
      view = openGameView({
        closeLabel: '✕ Quit game',
        confirmClose: () => confirm('Quit this game? Both phones go back to the join screen.'),
        closeOnEsc: false,
        onClose: onViewClosed,
        mode: MODE,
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

const lineupFor = (state: GameState) => {
  const off = lineups(byTeam(state.offense).roster).off;
  const def = lineups(byTeam(other(state.offense)).roster).def;
  return [
    ...ALL_OFF_SLOTS.filter((slot) => off[slot]).map((slot) => ({ id: off[slot]!.id, slot, side: 'off' as const })),
    ...ALL_DEF_SLOTS.filter((slot) => def[slot]).map((slot) => ({ id: def[slot]!.id, slot, side: 'def' as const })),
  ];
};

const scoreLine = (s: GameState) => `${byTeam('home').name.toUpperCase()} ${s.score.home}  ·  ${byTeam('away').name.toUpperCase()} ${s.score.away}`;
const sideColors = (s: GameState) => ({ off: colorsOf(byTeam(s.offense)), def: colorsOf(byTeam(other(s.offense))) });

function huddleSpec(state: GameState, flip: boolean): HuddleSpec {
  return {
    ballX: state.ballOn,
    players: lineupFor(state),
    colors: sideColors(state),
    flip,
    firstDownX: state.lineToGain,
    hud: `${scoreLine(state)}   ·   ${downAndDistance(state)} at ${spotFor(state.ballOn, state.offense)}`,
  };
}

async function runSnap() {
  if (running || phase !== 'game' || !calls.home || !calls.away) return;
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
  const v = await openView();
  v.run(result, describe, {
    colors: sideColors(before),
    firstDownX: before.lineToGain,
    hud: `${offTeam.name}: ${offPlay.name}  vs  ${defTeam.name}: ${defPlay.name}   ·   ${downAndDistance(before)}`,
    onDone: () => afterSnap(before, result),
  });
}

function afterSnap(before: GameState, result: PlayResult) {
  if (phase !== 'game') return;
  const { state, outcome } = applyPlay(before, result);
  game = state;
  running = false;
  lastText = outcome.text;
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
  const w = winner(game);
  $('final-title').textContent = w === 'tie' ? "It's a tie!" : `${byTeam(w as TeamId).name} wins! 🏆`;
  $('final-score').textContent = `${byTeam('home').name} ${game.score.home}  ·  ${byTeam('away').name} ${game.score.away}`;
  const t = $<HTMLTableElement>('final-drives');
  t.innerHTML = '<tr><th>Drive</th><th>Team</th><th>Plays</th><th>Yards</th><th>Result</th><th>Points</th></tr>';
  const how = { touchdown: 'Touchdown', interception: 'Interception', fumble: 'Fumble', downs: 'Turnover on downs', safety: 'Safety' };
  game.drives.forEach((d, i) => {
    const r = t.insertRow();
    for (const val of [String(i + 1), byTeam(d.offense).name, String(d.plays), String(Math.round(d.yards)), how[d.end], String(d.points)]) r.insertCell().textContent = val;
  });
  show('final');
}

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
