/**
 * Home screen and the two single-player games. Bundled by `npm run build:web` into site/index.html.
 *
 * Flow: Home -> Exhibition (timed, four quarters) or Quick Crash (four drives) -> (Customize
 * rosters) -> Coin toss -> play calling and 3D replays -> Final score. The rules live in
 * src/game/exhibition.ts and src/game/quickcrash.ts; this file is only the screens.
 */
import {
  ALL_DEF_SLOTS,
  ALL_OFF_SLOTS,
  DefensivePlay,
  fieldGoalChance,
  GameMode,
  KickResult,
  KickType,
  LivePlay,
  LiveSide,
  OffensivePlay,
  pickKicker,
  PlayResult,
  simulateKick,
  simulatePlay,
  startLiveKick,
  startLivePlay,
  STAT_KEYS,
  toDiagram,
  StatKey,
} from '../src/sim';
import { playbookFor } from '../src/game/playbook';
import { flipPlay, fieldFor } from '../src/sim';
import { callSets, CallSet, describe, drawDefense, drawOffense, setCardMode } from './playcards';
import { applyPlay, downAndDistance, GameState, newGame, other, PlayOutcome, TeamId, winner } from '../src/game/quickcrash';
import * as ex from '../src/game/exhibition';
import { defaultTeam, lineups, swapPositions, Team } from '../src/game/team';
import { makePicker, renderPositions } from './positions-ui';
import { addKick, addPlay, BoxScore, newBoxScore } from '../src/game/boxscore';
import { renderBoxScore } from './boxscore-ui';
import { lookOf, renderCharacterSelect } from './charselect';
import type { Recorded } from './anim';
import { HUMAN, kindOf, statsFor } from '../src/game/characters';
import { GAME_THEME, initDesigner } from './designer';
import { initDefDesigner } from './defdesigner';
import type { GameView, HuddleSpec, LiveSession, TeamColors } from './replay3d';
import { GamepadInput, PadButton, startGamepads } from './gamepad';
import type { Scoreboard } from './scoreboard';
import { clearFocus, focusOn, padNavigate } from './padnav';
import { PadPlayer, passButtons, PassButton } from './padplay';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------- screens

type Screen = 'home' | 'couch' | 'gamemenu' | 'rosters' | 'characters' | 'toss' | 'game' | 'final';
function show(screen: Screen) {
  for (const el of document.querySelectorAll<HTMLElement>('.screen')) el.hidden = el.id !== screen;
  window.scrollTo(0, 0);
}
for (const b of document.querySelectorAll<HTMLElement>('[data-go]')) b.onclick = () => show(b.dataset.go as Screen);

// ---------------------------------------------------------------- which game

/** Exhibition is the timed four-quarter game, Quick Crash the short four-drive one. */
type Kind = 'exhibition' | 'quick';
let kind: Kind = 'exhibition';
let quarterMinutes = ex.DEFAULT_QUARTER_MINUTES;
const qlen = $<HTMLSelectElement>('qlen');
for (const m of ex.QUARTER_MINUTES_CHOICES) qlen.append(new Option(`${m} minute${m === 1 ? '' : 's'}`, String(m), m === quarterMinutes, m === quarterMinutes));
qlen.onchange = () => (quarterMinutes = Number(qlen.value));
function setKind(k: Kind) {
  kind = k;
  $('menu-title').textContent = k === 'exhibition' ? 'Exhibition' : 'Quick Crash';
  $('menu-blurb').textContent =
    k === 'exhibition'
      ? 'A full game: four quarters, kickoffs, punts, and the clock stops after every play.'
      : 'Two drives each, every drive from your own 20. Most points wins.';
  $('qlen-row').hidden = k !== 'exhibition';
}
for (const b of document.querySelectorAll<HTMLElement>('[data-type]')) b.addEventListener('click', () => (setCouch(0), setKind(b.dataset.type as Kind)));
setKind('exhibition');

// ---------------------------------------------------------------- teams

const TEAM_NAME: Record<TeamId, string> = { home: 'You', away: 'CPU' };
/** Couch mode: 0 = not Couch mode, 1 = one player with a controller vs the CPU, 2 = two players with a controller each. */
let couchPlayers: 0 | 1 | 2 = 0;
/** Two people share the screen: no CPU, so both teams are called by a person. */
const twoPlayer = () => couchPlayers === 2;
/** Who is calling plays for `team` (the CPU calls for the away team unless it's a two-player game). */
const isHuman = (team: TeamId) => team === user || twoPlayer();
/** "your" / "the CPU's" in a one-player game, "Player 1's" / "Player 2's" in a two-player one. */
const possessive = (team: TeamId) => (twoPlayer() ? `${TEAM_NAME[team]}'s` : team === user ? 'your' : "the CPU's");
const TEAM_COLORS: Record<TeamId, TeamColors> = {
  home: { jersey: 0xffc928, trim: 0x2b5bd7, helmet: 0x2b5bd7 },
  away: { jersey: 0xe8413c, trim: 0xffffff, helmet: 0x8a1c1c },
};
const user: TeamId = 'home';

/** Each team is seven characters who play both offense and defense (see src/game/team.ts). */
/** 7v7 or 11v11, picked on the game menu. Changing it resets both rosters to that mode's defaults. */
let mode: GameMode = '7v7';
const newTeam = (team: TeamId) => defaultTeam(team.toUpperCase(), mode);
const teams: Record<TeamId, Team> = { home: newTeam('home'), away: newTeam('away') };
const pb = () => playbookFor(mode);
const rosters = {
  get home() {
    return lineups(teams.home);
  },
  get away() {
    return lineups(teams.away);
  },
};
let defaults = defaultTeam('X', mode);

function setMode(m: GameMode) {
  mode = m;
  defaults = defaultTeam('X', m);
  teams.home = newTeam('home');
  teams.away = newTeam('away');
  setCardMode(m);
  for (const b of document.querySelectorAll<HTMLElement>('#mode-tabs [data-mode]')) b.classList.toggle('active', b.dataset.mode === m);
  $('mode-blurb').textContent = m === '11v11' ? '11 v 11 on a 100 x 55 yard field.' : '7 v 7 on an 80 x 40 yard field.';
}
for (const b of document.querySelectorAll<HTMLElement>('#mode-tabs [data-mode]')) b.onclick = () => setMode(b.dataset.mode as GameMode);

// ---------------------------------------------------------------- roster editor

const STAT_LABELS: Record<StatKey, string> = {
  offensiveInsight: 'Off Insight',
  defensiveInsight: 'Def Insight',
  strength: 'Strength',
  speed: 'Speed',
  agility: 'Agility',
  catch: 'Catch',
  throw: 'Throw',
  tackle: 'Tackle',
  block: 'Block',
};

let rosterTeam: TeamId = 'home';

function statTable(table: HTMLTableElement, team: Team) {
  table.innerHTML = '';
  const head = table.insertRow();
  for (const t of ['Character', 'Offense', 'Defense']) head.append(Object.assign(document.createElement('th'), { textContent: t }));
  for (const k of STAT_KEYS) head.append(Object.assign(document.createElement('th'), { textContent: STAT_LABELS[k] }));
  team.forEach((c, i) => {
    const base = statsFor(c.kind ?? HUMAN, defaults[i].stats);
    const row = table.insertRow();
    row.insertCell().textContent = c.kind && c.kind !== HUMAN ? `${kindOf(c.kind).name} (${c.name})` : c.name;
    row.insertCell().textContent = c.off;
    row.insertCell().textContent = c.def;
    for (const k of STAT_KEYS) {
      const input = Object.assign(document.createElement('input'), { type: 'number', min: '0', max: '100', value: String(c.stats[k]) });
      const mark = () => input.classList.toggle('changed', Number(input.value) !== base[k]);
      mark();
      input.oninput = () => {
        c.stats[k] = Math.max(0, Math.min(100, Number(input.value) || 0));
        mark();
      };
      input.onchange = () => (input.value = String(c.stats[k]));
      row.insertCell().append(input);
    }
  });
}

function renderRosters() {
  for (const b of document.querySelectorAll<HTMLElement>('#roster-tabs [data-team]')) b.classList.toggle('active', b.dataset.team === rosterTeam);
  statTable($('roster-team'), teams[rosterTeam]);
}
for (const b of document.querySelectorAll<HTMLElement>('#roster-tabs [data-team]')) {
  b.onclick = () => {
    rosterTeam = b.dataset.team as TeamId;
    renderRosters();
  };
}
$('roster-reset').onclick = () => {
  teams[rosterTeam] = newTeam(rosterTeam);
  renderRosters();
};
document.querySelector<HTMLElement>('[data-go=rosters]')!.addEventListener('click', renderRosters);
$('confirm-rosters').onclick = showCharacters;
$('play-game').onclick = showCharacters;

// ---------------------------------------------------------------- character select

const cssColor = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
function showCharacters() {
  const side = (t: TeamId) => ({ label: twoPlayer() ? TEAM_NAME[t] : TEAM_NAME[t] === 'You' ? 'Your team' : 'CPU team', team: teams[t], color: cssColor(TEAM_COLORS[t].jersey), ink: cssColor(TEAM_COLORS[t].helmet) });
  renderCharacterSelect($('chs-select'), { home: side('home'), away: side('away'), mode });
  // Couch mode skips the game menu, so Back goes to its own setup screen.
  $('chs-back').dataset.go = couchPlayers ? 'couch' : 'gamemenu';
  show('characters');
  const first = document.querySelector<HTMLElement>('#chs-select .chs-pick');
  if (padSeen && first) {
    focusOn(first);
    window.scrollTo(0, 0);
  }
}
$('chs-continue').onclick = startToss;

// ---------------------------------------------------------------- coin toss

function startToss() {
  tossWinner = 'home';
  $('coin').className = 'coin';
  $('toss-text').textContent = 'Call it in the air.';
  $('toss-call').hidden = false;
  $('toss-choose').hidden = true;
  $('toss-cpu').hidden = true;
  show('toss');
}

let cpuFirst: TeamId = 'away';
for (const b of document.querySelectorAll<HTMLElement>('[data-call]')) {
  b.onclick = () => {
    const call = b.dataset.call as 'heads' | 'tails';
    const side: 'heads' | 'tails' = Math.random() < 0.5 ? 'heads' : 'tails';
    $('toss-call').hidden = true;
    $('toss-text').textContent = `${twoPlayer() ? TEAM_NAME.home : 'You'} called ${call}…`;
    const coin = $('coin');
    coin.className = 'coin';
    void coin.offsetWidth; // restart the flip animation
    coin.classList.add(side === 'heads' ? 'flip-heads' : 'flip-tails');
    setTimeout(() => {
      const label = side[0].toUpperCase() + side.slice(1);
      if (side === call || twoPlayer()) {
        // In a two-player game the winner picks on their own controller, whoever it is.
        tossWinner = side === call ? 'home' : 'away';
        $('toss-text').textContent = `It's ${label}! ${twoPlayer() ? TEAM_NAME[tossWinner] : 'You'} win${twoPlayer() ? 's' : ''} the toss. What would you like to do?`;
        $('toss-choose').hidden = false;
      } else {
        const receive = Math.random() < 0.5;
        cpuFirst = receive ? 'away' : 'home';
        $('toss-text').textContent = `It's ${label}. The CPU wins the toss and elects to ${receive ? 'receive. You start on defense.' : 'defer. You get the ball first.'}`;
        $('toss-cpu').hidden = false;
      }
    }, 1700);
  };
}
let tossWinner: TeamId = 'home';
for (const b of document.querySelectorAll<HTMLElement>('[data-choose]')) b.onclick = () => startGame(b.dataset.choose === 'receive' ? tossWinner : other(tossWinner));
$('toss-start').onclick = () => startGame(cpuFirst);

// ---------------------------------------------------------------- game

type Game = GameState | ex.ExState;
const isEx = (g: Game): g is ex.ExState => 'quarter' in g;
let game: Game = newGame('home');
let busy = false;
/** Per-character stats for the game in progress. */
let box: BoxScore = newBoxScore();

function startGame(first: TeamId) {
  if (kind === 'exhibition') {
    game = ex.newGame(first, mode, quarterMinutes); // `first` receives the opening kickoff
  } else game = newGame(first, mode);
  box = newBoxScore();
  if (view && viewMode !== mode) view.close();
  pending = null;
  held = null;
  busy = false;
  show('game');
  // The game is played in the 3D view: both teams start in their huddles with the play-call sheet up.
  openView()
    .then((v) => {
      v.huddle(huddleSpec(game, false), true);
      showSheet(null);
    })
    .catch((err) => {
      alert(`Could not open the 3D view: ${(err as Error).message}`);
      show('home');
    });
}

// ---------------------------------------------------------------- running a play

const seedNow = () => 1 + Math.floor(Math.random() * 999999);
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];


/** `off` and `def` are the lineups it was run with (positions can be changed while it's on screen). */
type Snap = { result: Recorded; before: Game; off: ReturnType<typeof lineups>['off']; def: ReturnType<typeof lineups>['def'] };
/** The play on the field that hasn't been added to the game yet. */
let pending: Snap | null = null;

// ---- the live 3D view, open for the whole game

let view: GameView | null = null;
let viewMode: GameMode = '7v7';
let viewLoading: Promise<GameView> | null = null;

function openView(): Promise<GameView> {
  if (view) return Promise.resolve(view);
  if (viewLoading) return viewLoading;
  $('busy').hidden = false;
  viewLoading = import('./replay3d')
    .then(({ openGameView }) => {
      viewMode = mode;
      view = openGameView({ closeLabel: '✕ Quit game', confirmClose: () => confirm('Quit this game and go back to the home screen?'), closeOnEsc: false, onClose: onViewClosed, onPause: () => openBox('paused'), mode, looks: (id) => lookOf([teams.home, teams.away], id) });
      return view;
    })
    .finally(() => {
      $('busy').hidden = true;
      viewLoading = null;
    });
  return viewLoading;
}

/**
 * The 3D view is the whole game. It closes when the user quits (back to the home screen, the
 * play in progress doesn't count) or when the game is over (the final score screen takes over).
 */
function onViewClosed() {
  view = null;
  hideSheet();
  if (coachDialog.open) coachDialog.close();
  pending = null;
  held = null;
  busy = false;
  clearFocus();
  if (!game.over) show('home');
}

const lineupFor = (state: Game) => {
  const off = rosters[state.offense].off;
  const def = rosters[other(state.offense)].def;
  return [
    ...ALL_OFF_SLOTS.filter((slot) => off[slot]).map((slot) => ({ id: off[slot]!.id, slot, side: 'off' as const })),
    ...ALL_DEF_SLOTS.filter((slot) => def[slot]).map((slot) => ({ id: def[slot]!.id, slot, side: 'def' as const })),
  ];
};

const scoreLine = (state: Game) =>
  `${isEx(state) ? `${ex.clockLine(state)}  ·  ` : ''}${TEAM_NAME.home.toUpperCase()} ${state.score.home}  ·  ${TEAM_NAME.away.toUpperCase()} ${state.score.away}`;

/** The TV-style score graphic over the field. `down` replaces the down and distance, for kicks. */
const scoreboard = (state: Game, down = isEx(state) && state.phase === 'kickoff' ? 'Kickoff' : downAndDistance(state)): Scoreboard => {
  const team = (t: TeamId) => ({ name: TEAM_NAME[t], score: state.score[t], color: TEAM_COLORS[t].jersey });
  return { home: team('home'), away: team('away'), ...(isEx(state) ? { quarter: `Q${state.quarter}`, time: ex.clockText(state.clock) } : {}), down, offense: state.offense };
};

function huddleSpec(state: Game, flip: boolean): HuddleSpec {
  return {
    ballX: state.ballOn,
    players: lineupFor(state),
    colors: { off: TEAM_COLORS[state.offense], def: TEAM_COLORS[other(state.offense)] },
    flip,
    firstDownX: isEx(state) && state.phase === 'kickoff' ? undefined : state.lineToGain,
    hud: scoreboard(state),
  };
}

/** Two players: the first call of a snap, kept secret until the other player has called too. */
let held: { team: TeamId; play: OffensivePlay | DefensivePlay } | null = null;
/** Whose play-call sheet is up: the user's, or in a two-player game the offense first and then the defense. */
const callerTeam = (): TeamId => (!twoPlayer() ? user : held ? other(held.team) : game.offense);

async function callPlay(userPlay: OffensivePlay | DefensivePlay) {
  if (busy || game.over || dueKick()) return;
  busy = true;
  setFlip(false);
  hideSheet();
  // Two players: the first call is held (hidden) while the other player picks; the snap runs on the second.
  if (twoPlayer() && !held) {
    held = { team: callerTeam(), play: userPlay };
    showSheet(null);
    busy = false;
    return;
  }
  const mine = callerTeam();
  const onOffense = mine === game.offense;
  const heldPlay = held?.play;
  held = null;
  const offPlay = (twoPlayer() ? (onOffense ? userPlay : heldPlay) : onOffense ? userPlay : pick(pb().offense)) as OffensivePlay;
  const defPlay = (twoPlayer() ? (onOffense ? heldPlay : userPlay) : onOffense ? pick(pb().defense) : userPlay) as DefensivePlay;
  const off = rosters[game.offense].off;
  const def = rosters[other(game.offense)].def;
  const seed = 1 + Math.floor(Math.random() * 999999);
  const opts = { seed, record: true, lineOfScrimmage: game.ballOn, mode: game.mode };
  const result = couchPlayers ? startLivePlay(off, def, offPlay, defPlay, { ...opts, live: steeredSides() }) : simulatePlay(off, def, offPlay, defPlay, opts);
  await showPlay(result, scoreboard(game));
}

/** Run a play or kick in the 3D view (already finished, or in Couch mode live with people steering), then count it. */
async function showPlay(source: Recorded | LivePlay<Recorded>, hud: Scoreboard) {
  const before = game;
  const live = 'tick' in source ? source : null;
  const snap: Snap = { result: live ? live.snapshot() : (source as Recorded), before, off: rosters[before.offense].off, def: rosters[other(before.offense)].def };
  pending = snap;
  let v: GameView;
  try {
    const fresh = !view;
    v = await openView();
    if (fresh) v.huddle(huddleSpec(before, false), true);
  } catch (err) {
    alert(`Could not open the 3D view: ${(err as Error).message}`);
    pending = null;
    busy = false;
    show('home');
    return;
  }
  const kick = 'kickT' in snap.result;
  const opts = {
    colors: { off: TEAM_COLORS[before.offense], def: TEAM_COLORS[other(before.offense)] },
    firstDownX: kick ? undefined : before.lineToGain,
    hud,
    onDone: () => afterPlay(snap),
  };
  if (live) v.runLive(couchSession(live, before, snap), describe, opts);
  else v.run(snap.result, describe, opts);
}

// ---- kicks (Exhibition only)

const nameOf = (team: TeamId, slot: string) => {
  const c = teams[team].find((p) => p.off === slot)!;
  if (c.kind && c.kind !== HUMAN) return kindOf(c.kind).name;
  return `${twoPlayer() ? possessive(team) : team === user ? 'your' : 'their'} ${slot}`;
};

/** Who would kick for the team with the ball, and for a field goal how long it is and the chance it's good. */
function kickInfo(state: ex.ExState, type: KickType) {
  const off = rosters[state.offense].off;
  const yards = ex.fieldGoalLength(state);
  const slot = pickKicker(type, off, yards);
  const { strength, agility } = off[slot]!.stats;
  return { yards, chance: fieldGoalChance({ strength, agility }, yards), who: `${nameOf(state.offense, slot)} (Strength ${strength}, Agility ${agility})` };
}

/** A kick that happens next whatever the user picks: a kickoff, or the CPU kicking on its own drive. */
function dueKick(): KickType | null {
  if (!isEx(game) || game.over) return null;
  if (game.phase === 'kickoff') return 'kickoff';
  return isHuman(game.offense) ? null : ex.cpuKick(game, kickInfo(game, 'fieldgoal').chance);
}

async function runKick(type: KickType) {
  if (busy || !isEx(game) || game.over || (type === 'kickoff') !== (game.phase === 'kickoff')) return;
  busy = true;
  hideSheet();
  const off = rosters[game.offense].off;
  const def = rosters[other(game.offense)].def;
  const opts = { seed: seedNow(), record: true, lineOfScrimmage: game.ballOn, mode: game.mode };
  // (Nobody steers the defense on a field goal, so the CPU's are just shown.)
  const live = couchPlayers > 0 && (type !== 'fieldgoal' || isHuman(game.offense));
  const result: KickResult | LivePlay<KickResult> = live ? startLiveKick(type, off, def, { ...opts, live: steeredSides() }) : simulateKick(type, off, def, opts);
  await showPlay(result, scoreboard(game, { kickoff: 'Kickoff', punt: 'Punt', fieldgoal: 'Field goal' }[type]));
}
$('cs-punt').onclick = () => runKick('punt');
$('cs-fg').onclick = () => runKick('fieldgoal');
$('cs-kick-go').onclick = () => {
  const k = dueKick();
  if (k) runKick(k);
};

/** The play is over on screen: count it, send everyone to the huddle and bring up the play-call sheet. */
function afterPlay(snap: Snap) {
  if (pending !== snap) return;
  pending = null;
  const outcome = finishPlay(snap);
  if (!view) return;
  if (game.over) {
    showSheet(outcome);
    return;
  }
  view.huddle(huddleSpec(game, game.offense !== snap.before.offense));
  showSheet(outcome);
}

function finishPlay({ before, result, off, def }: Snap): PlayOutcome | ex.ExOutcome {
  busy = false;
  if (!isEx(before)) {
    const { state, outcome } = applyPlay(before, result as PlayResult);
    box = addPlay(box, before.offense, off, def, result as PlayResult);
    game = state;
    return outcome;
  }
  const kick = 'kickT' in result;
  const { state, outcome } = kick ? ex.applyKick(before, result) : ex.applyPlay(before, result);
  box = kick ? addKick(box, before.offense, off, def, result) : addPlay(box, before.offense, off, def, result);
  game = state;
  return outcome;
}

// ---------------------------------------------------------------- play-call sheet
// Pops up from the bottom of the 3D view while the teams huddle. Plays come in sets of
// three; swipe, scroll or use the arrows to see the other sets.


const sheet = $('call-sheet');
const track = $('cs-track');
let sheetPage = 0;
let sheetPages = 0;

/** Just the play cards: the score and situation stay in the pill at the top of the 3D view. */
function showSheet(_outcome: PlayOutcome | ex.ExOutcome | null) {
  const over = game.over;
  $('cs-over').hidden = !over;
  const due = dueKick();
  $('cs-calls').hidden = over || due !== null;
  $('cs-kick').hidden = due === null;
  if (due && isEx(game)) {
    const mine = game.offense === user;
    const { who, yards } = kickInfo(game, due);
    const kicker = TEAM_NAME[game.offense];
    $('cs-kick-text').textContent = twoPlayer()
      ? `${kicker} kicks off. Kicking: ${who}.`
      : due === 'kickoff'
        ? mine ? `You kick off. Kicking: ${who}.` : `The CPU kicks off to you. Kicking: ${who}.`
        : due === 'punt' ? `The CPU is punting. Kicking: ${who}.` : `The CPU is trying a ${yards}-yard field goal. Kicking: ${who}.`;
    $('cs-kick-go').textContent = due === 'kickoff' ? (twoPlayer() ? '🦶 Kick off' : mine ? '🦶 Kick off' : '▶ Receive the kick') : '▶ Line up';
  }
  sheet.hidden = false;
  const myBall = !over && !due && isEx(game) && callerTeam() === game.offense && isHuman(game.offense);
  $('cs-punt').hidden = !myBall || game.down < 4;
  $('cs-fg').hidden = true;
  if (myBall && isEx(game)) {
    // On any down, so you can take the points before a half runs out.
    const { chance, yards, who } = kickInfo(game, 'fieldgoal');
    $('cs-fg').hidden = chance < 0.05;
    $('cs-fg').textContent = `🥅 Field goal: ${yards} yds, ${Math.round(chance * 100)}%`;
    $('cs-fg').title = `Kicking: ${who}`;
    $('cs-punt').title = `Kicking: ${kickInfo(game, 'punt').who}`;
  }
  const who = $('cs-who');
  who.hidden = !twoPlayer() || over || due !== null;
  who.textContent = `${TEAM_NAME[callerTeam()]}: pick your ${callerTeam() === game.offense ? 'play' : 'defense'}${held ? '' : `  (${TEAM_NAME[other(callerTeam())]}, look away)`}`;
  $('cs-coach').hidden = couchPlayers > 0;
  $('cs-legend').hidden = !padSeen;
  if (!over && !due) buildPages(callSets(callerTeam() === game.offense));
  sheet.classList.remove('up');
  void sheet.offsetWidth; // restart the slide-up
  sheet.classList.add('up');
}

function hideSheet() {
  sheet.classList.remove('up');
  sheet.hidden = true;
}

/** Flip toggle: mirrors every play card (and the play that gets run) to the other side of the field. */
let flipped = false;
let lastSets: CallSet[] = [];
function setFlip(on: boolean) {
  flipped = on;
  const b = $('cs-flip');
  b.setAttribute('aria-pressed', String(on));
  b.textContent = on ? '↔ Flipped' : '↔ Flip play';
}
$('cs-flip').onclick = () => {
  setFlip(!flipped);
  const keep = sheetPage;
  buildPages(lastSets);
  sheetPage = keep;
  track.scrollLeft = keep * track.clientWidth;
};

function buildPages(sets: CallSet[]) {
  lastSets = sets;
  const width = fieldFor(game.mode).width;
  track.innerHTML = '';
  sheetPages = sets.length;
  sets.forEach((set) => {
    const page = document.createElement('div');
    page.className = 'cs-page';
    for (const { play: base, tag, tagClass } of set.plays) {
      const play = flipped ? flipPlay(base, width) : base;
      const btn = document.createElement('button');
      btn.className = 'cs-card';
      const cv = document.createElement('canvas');
      cv.width = 200;
      cv.height = 120;
      if ('type' in play) drawOffense(cv, play);
      else drawDefense(cv, play);
      const head = document.createElement('div');
      head.className = 'cs-card-head';
      head.innerHTML = `<i class="kind ${tagClass}"></i><b></b>`;
      head.querySelector('i')!.textContent = tag;
      head.querySelector('b')!.textContent = play.name;
      btn.title = play.description;
      btn.append(head, cv);
      btn.onclick = () => callPlay(play);
      page.append(btn);
    }
    track.append(page);
  });
  sheetPage = 0;
  track.scrollLeft = 0;
  markCard();
}

function goToPage(i: number) {
  sheetPage = (i + sheetPages) % sheetPages;
  track.scrollTo({ left: sheetPage * track.clientWidth, behavior: 'smooth' });
  markCard();
}

track.addEventListener('scroll', () => {
  const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  if (i >= 0 && i < sheetPages) sheetPage = i;
});
// A mouse wheel scrolls through the sets too, one set per notch.
let wheelLock = 0;
track.addEventListener(
  'wheel',
  (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // trackpads already scroll sideways
    e.preventDefault();
    const now = performance.now();
    if (now < wheelLock || Math.abs(e.deltaY) < 4) return;
    wheelLock = now + 350;
    goToPage(sheetPage + Math.sign(e.deltaY));
  },
  { passive: false },
);
$('cs-prev').onclick = () => goToPage(sheetPage - 1);
$('cs-next').onclick = () => goToPage(sheetPage + 1);
window.addEventListener('keydown', (e) => {
  if (sheet.hidden || game.over || coachDialog.open || dueKick()) return;
  if (e.key === 'ArrowRight') goToPage(sheetPage + 1);
  else if (e.key === 'ArrowLeft') goToPage(sheetPage - 1);
  else if (['1', '2', '3'].includes(e.key)) (track.children[sheetPage]?.children[Number(e.key) - 1] as HTMLElement | undefined)?.click();
});
$('cs-final').onclick = () => {
  view?.close();
  showFinal();
};

// ---------------------------------------------------------------- box score
// The pause menu (top-left button in the 3D view) and the end-of-game viewer share one overlay.

const boxEl = $('boxscore');
let boxTeam: TeamId = 'home';
let boxMode: 'paused' | 'final' = 'paused';

let boxView: 'box' | 'positions' = 'box';
/** Whose positions are being changed: the user's, or in a two-player game either player's. */
let posTeam: TeamId = user;
/** Positions changed since the pause menu opened. */
let posChanged = false;
const posPicker = makePicker(
  (side, a, b) => {
    if (swapPositions(teams[posTeam], side, a, b)) posChanged = true;
  },
  () => renderBox(),
);

function renderBox() {
  const showPos = boxView === 'positions' && boxMode === 'paused';
  if (boxMode === 'paused') $('bx-title').textContent = !showPos ? 'Paused · Box score' : busy ? 'Positions for the next play' : 'Paused · Positions';
  $('bx-body').hidden = showPos;
  $('bx-positions').hidden = !showPos;
  $('bx-pos').textContent = showPos ? '📊 Box score' : '🔀 Positions';
  if (showPos) {
    $('bx-home').classList.toggle('active', twoPlayer() && posTeam === 'home');
    $('bx-away').classList.toggle('active', twoPlayer() && posTeam === 'away');
    $('bx-score').textContent = scoreLine(game);
    renderPositions($('bx-positions'), teams[posTeam], posPicker.pending, posPicker.pick);
    return;
  }
  $('bx-home').classList.toggle('active', boxTeam === 'home');
  $('bx-away').classList.toggle('active', boxTeam === 'away');
  $('bx-score').textContent = scoreLine(game);
  renderBoxScore($('bx-body'), box, boxTeam, teams[boxTeam]);
}

function openBox(m: 'paused' | 'final') {
  boxMode = m;
  if (m === 'final') $('bx-title').textContent = 'Final box score';
  $('bx-close').textContent = m === 'paused' ? '▶ Resume' : '✕ Close';
  $('bx-quit').hidden = m !== 'paused';
  $('bx-pos').hidden = m !== 'paused';
  $('bx-crowd').hidden = m !== 'paused' || !view;
  renderCrowd();
  // A play already on screen was run with the current lineups, so positions change between plays only.
  // (Couch mode allows it any time, and the change counts from the next play.)
  $<HTMLButtonElement>('bx-pos').disabled = busy && !couchPlayers;
  $('bx-pos').title = !busy ? '' : couchPlayers ? 'Changes start with the next play' : 'Positions can be changed between plays';
  boxView = 'box';
  posChanged = false;
  posPicker.reset();
  boxEl.hidden = false;
  renderBox();
}

function renderCrowd() {
  const on = view?.crowdOn ?? true;
  $('bx-crowd').textContent = on ? '🔊 Crowd: On' : '🔇 Crowd: Off';
}
$('bx-crowd').onclick = () => {
  view?.setCrowd(!view.crowdOn);
  renderCrowd();
};

function closeBox() {
  boxEl.hidden = true;
  if (boxMode !== 'paused') return;
  view?.setPaused(false);
  if (posChanged && view && !busy && !game.over) {
    // Between plays: line the huddle and the kicker's name up with the new positions.
    view.huddle(huddleSpec(game, false));
    showSheet(null);
  }
  posChanged = false;
}
/** The two team buttons: that team's box score, or in a two-player game on the positions screen, its positions. */
function boxTab(team: TeamId) {
  if (boxView === 'positions' && twoPlayer()) {
    posTeam = team;
    posPicker.reset();
  } else {
    boxTeam = team;
    boxView = 'box';
  }
  renderBox();
}
$('bx-home').onclick = () => boxTab('home');
$('bx-away').onclick = () => boxTab('away');
function togglePositions() {
  boxView = boxView === 'box' ? 'positions' : 'box';
  // Two players: whoever opened it starts on their own team.
  posTeam = twoPlayer() && padSeat === 1 ? 'away' : user;
  posPicker.reset();
  renderBox();
  const first = boxEl.querySelector<HTMLElement>('.pos-btn');
  if (padSeen && boxView === 'positions' && first) focusOn(first);
}
$('bx-pos').onclick = togglePositions;
$('bx-close').onclick = closeBox;
$('bx-quit').onclick = () => {
  if (!confirm('Quit this game and go back to the home screen?')) return;
  boxEl.hidden = true;
  view?.close();
};
$('cs-box').onclick = () => openBox('final');
$('final-box').onclick = () => openBox('final');
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !boxEl.hidden) closeBox();
});

function showFinal() {
  const w = (isEx(game) ? ex.winner(game) : winner(game));
  $('final-title').textContent = w === 'tie' ? "It's a tie!" : twoPlayer() ? `${TEAM_NAME[w as TeamId]} wins! 🏆` : w === user ? 'You win! 🏆' : 'The CPU wins';
  $('final-score').textContent = `${TEAM_NAME.home} ${game.score.home}  ·  ${TEAM_NAME.away} ${game.score.away}`;
  const t = $<HTMLTableElement>('final-drives');
  if (isEx(game)) {
    t.innerHTML = '<tr><th>Quarter</th><th>Team</th><th>Score</th><th>Points</th></tr>';
    for (const sp of game.scoring) {
      const r = t.insertRow();
      for (const v of [`Q${sp.quarter}`, TEAM_NAME[sp.team], sp.text, String(sp.points)]) r.insertCell().textContent = v;
    }
    show('final');
    return;
  }
  t.innerHTML = '<tr><th>Drive</th><th>Team</th><th>Plays</th><th>Yards</th><th>Result</th><th>Points</th></tr>';
  const how = { touchdown: 'Touchdown', interception: 'Interception', fumble: 'Fumble', downs: 'Turnover on downs', safety: 'Safety' };
  (game as GameState).drives.forEach((d, i) => {
    const r = t.insertRow();
    for (const v of [String(i + 1), TEAM_NAME[d.offense], String(d.plays), String(Math.round(d.yards)), how[d.end], String(d.points)]) r.insertCell().textContent = v;
  });
  show('final');
}
$('again').onclick = startToss;

// ---------------------------------------------------------------- Coach's Call
// Draw your own play (offense) or defensive call (defense) and run it right away.

const coachDialog = $<HTMLDialogElement>('coach-call');
let coachTools: { off: ReturnType<typeof initDesigner>; def: ReturnType<typeof initDefDesigner> } | null = null;

function openCoachCall() {
  if (busy || game.over || dueKick()) return;
  const onOffense = game.offense === user;
  $('cc-title').textContent = onOffense ? "Coach's Call: draw your offense" : "Coach's Call: draw your defense";
  $('cc-off').hidden = !onOffense;
  $('cc-def').hidden = onOffense;
  coachDialog.showModal();
  if (!coachTools) {
    coachTools = {
      off: initDesigner({
        playbook: pb().offense as OffensivePlay[],
        defense: () => pb().defense[0],
        run: (play) => callCoach(play),
        savedChanged: () => {},
        theme: GAME_THEME,
      }),
      def: initDefDesigner({ calls: pb().defense, offense: pb().offense, run: (play) => callCoach(play) }),
    };
  }
  coachTools.off.setMode(game.mode, pb().offense);
  coachTools.def.setBook(pb().defense, pb().offense);
  // Opens on whatever was drawn last in this mode; the first time, on the basic Inside Run formation.
  const saved = loadCoachDraft();
  if (saved.off) coachTools.off.diagram = saved.off;
  else {
    const base = pb().offense.find((p) => p.id === 'inside-run') ?? pb().offense[0];
    const d = toDiagram(base as OffensivePlay);
    d.lines = {};
    d.reads = [];
    delete d.motion;
    delete d.id;
    d.name = "Coach's Call";
    coachTools.off.diagram = d;
  }
  if (saved.def) coachTools.def.diagram = saved.def;
  window.dispatchEvent(new Event('resize')); // the canvases had no size while hidden
  coachTools.def.show();
  coachTools.off.redraw();
}

const COACH_KEY = 'fbcrash.coachCall';
function loadCoachDraft(): { off?: ReturnType<typeof initDesigner>['diagram']; def?: ReturnType<typeof initDefDesigner>['diagram'] } {
  try {
    return JSON.parse(localStorage.getItem(`${COACH_KEY}.${game.mode}`) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
/** Remember both drawings so Coach's Call reopens on the last one (also after a reload). */
function saveCoachDraft() {
  if (coachTools) localStorage.setItem(`${COACH_KEY}.${game.mode}`, JSON.stringify({ off: coachTools.off.diagram, def: coachTools.def.diagram }));
}
coachDialog.addEventListener('close', saveCoachDraft);

function callCoach(play: OffensivePlay | DefensivePlay) {
  coachDialog.close();
  callPlay(play);
}

for (const b of document.querySelectorAll<HTMLElement>('[data-coach]')) b.onclick = openCoachCall;
$('cc-close').onclick = () => coachDialog.close();


// ---------------------------------------------------------------- Couch mode
// Xbox controllers on the PC, no phones. It is the Exhibition game with the play sheet and every
// menu driven by controllers (web/gamepad.ts reads them, web/padnav.ts moves the highlight).
// One player: controller vs the CPU. Two players: Player 1 is the home team, Player 2 the away
// team, and each calls on their own controller (the offense first, hidden from the defense).

function setCouch(n: 0 | 1 | 2) {
  couchPlayers = n;
  TEAM_NAME.home = n === 2 ? 'Player 1' : 'You';
  TEAM_NAME.away = n === 2 ? 'Player 2' : 'CPU';
  $('bx-home').textContent = TEAM_NAME.home;
  $('bx-away').textContent = TEAM_NAME.away;
}

let couchChoice: 1 | 2 = 1;
const couchQlen = $<HTMLSelectElement>('couch-qlen');
for (const m of ex.QUARTER_MINUTES_CHOICES) couchQlen.append(new Option(`${m} minute${m === 1 ? '' : 's'}`, String(m), m === quarterMinutes, m === quarterMinutes));
for (const b of document.querySelectorAll<HTMLElement>('#couch-players [data-players]')) {
  b.onclick = () => {
    couchChoice = Number(b.dataset.players) as 1 | 2;
    renderCouch();
  };
}
for (const b of document.querySelectorAll<HTMLElement>('#couch-mode [data-mode]')) {
  b.onclick = () => {
    setMode(b.dataset.mode as GameMode);
    renderCouch();
  };
}
document.querySelector<HTMLElement>('[data-go=couch]')!.addEventListener('click', renderCouch);
$('couch-start').onclick = () => {
  if (padsMissing()) return renderCouch();
  setKind('exhibition');
  quarterMinutes = Number(couchQlen.value);
  qlen.value = couchQlen.value;
  setCouch(couchChoice);
  showCharacters();
};

/** Controller index in each seat: seat 0 is Player 1 (home), seat 1 is Player 2 (away). */
const seatPads: (number | null)[] = [null, null];
/** A controller has been used, so show the button hints. */
let padSeen = false;
/** The seat of the controller that was pressed last. */
let padSeat = 0;
let pads: GamepadInput | null = null;

function renderCouch() {
  for (const b of document.querySelectorAll<HTMLElement>('#couch-players [data-players]')) b.classList.toggle('active', Number(b.dataset.players) === couchChoice);
  for (const b of document.querySelectorAll<HTMLElement>('#couch-mode [data-mode]')) b.classList.toggle('active', b.dataset.mode === mode);
  const seat = (id: string, label: string, i: number) => {
    const el = $(id);
    el.hidden = i === 1 && couchChoice === 1;
    el.classList.toggle('ready', seatPads[i] !== null);
    el.textContent = seatPads[i] !== null ? `🎮 ${label}: controller ready` : `🎮 ${label}: press any button`;
  };
  seat('couch-p1', couchChoice === 2 ? 'Player 1' : 'Player', 0);
  seat('couch-p2', 'Player 2', 1);
  $('couch-warn').textContent = !padsMissing() ? '' : couchChoice === 2 ? 'Two players need two controllers. Press a button on each one.' : 'You steer the players, so you need a controller. Press a button on it.';
}
const padsMissing = () => seatPads.slice(0, couchChoice).some((p) => p === null);

/** A controller was unplugged: its seat is free for it (or another one) to take again. */
function padsChanged() {
  const live = pads?.connected() ?? [];
  seatPads.forEach((p, i) => {
    if (p === null || live.includes(p)) return;
    seatPads[i] = null;
    // Somebody lost their controller in the middle of a game: wait for them.
    if (i < couchPlayers) padPause();
  });
  renderCouch();
}

// ---- steering players during a play (web/padplay.ts has the buttons, src/sim/live.ts the moves)

const PAD_COLOR: Record<PassButton, string> = { a: '#2e9e3e', b: '#d32f2f', x: '#1976d2', y: '#d99a00', rb: '#4a5568' };
/** Ring around the controlled player, for Player 1 and Player 2. */
const SEAT_COLOR = ['#0a5cff', '#ff1f8f'];
/** Pulled-back camera, switched with D-pad down during a play. */
let zoomedOut = false;
/** Which sides of this snap a person plays. */
const steeredSides = (): Record<LiveSide, boolean> => ({ off: isHuman(game.offense), def: isHuman(other(game.offense)) });

/** Hooks the controllers up to one live play. */
function couchSession(play: LivePlay<Recorded>, before: Game, snap: Snap): LiveSession {
  const people = (['off', 'def'] as const)
    .map((side) => ({ side, team: side === 'off' ? before.offense : other(before.offense) }))
    .filter(({ team }) => isHuman(team))
    .map(({ side, team }) => {
      const seat = team === 'home' ? 0 : 1;
      const player = new PadPlayer(side);
      const sticks = () => (seatPads[seat] === null ? null : (pads?.sticks(seatPads[seat]!) ?? null));
      player.prime(sticks());
      return { side, seat, player, sticks, zoom: true };
    });
  const offense = people.find((p) => p.side === 'off');
  return {
    play,
    rings: Object.fromEntries(people.map((p) => [p.side, SEAT_COLOR[p.seat]])),
    poll(info, facing) {
      for (const p of people) {
        const s = p.sticks();
        p.player.poll(s, info.control[p.side]?.context, info.receivers.map((r) => r.slot), performance.now() / 1000, facing);
        const zoom = !!s?.held.has('down');
        if (zoom && !p.zoom) zoomedOut = !zoomedOut;
        p.zoom = zoom;
      }
    },
    inputs: (info, facing) => Object.fromEntries(people.map((p) => [p.side, p.player.take(info.control[p.side]?.context, facing)])),
    buttons(info) {
      const context = info.control.off?.context;
      // Before the snap only with the play art up when two people share the screen, so the offense can keep it quiet.
      if (!offense || !(context === 'passer' || (context === 'presnap' && (!twoPlayer() || offense.player.showArt)))) return [];
      return passButtons(info.receivers).map(({ receiver, button }) => ({ id: receiver.id, label: button.toUpperCase(), color: PAD_COLOR[button] }));
    },
    showArt: () => !!offense?.player.showArt,
    wide: () => zoomedOut,
    onResult(result) {
      // (The wait for the snap isn't part of the play: it doesn't come off the game clock.)
      snap.result = 'snapT' in result ? { ...result, snapT: 0 } : result;
    },
  };
}

function padPause() {
  if (!view || !boxEl.hidden) return;
  view.setPaused(true);
  openBox('paused');
}

/** Which of the three cards on the current page the controller has highlighted. */
let padCard = 0;
function markCard() {
  const cards = [...(track.children[sheetPage]?.children ?? [])] as HTMLElement[];
  padCard = Math.min(padCard, Math.max(0, cards.length - 1));
  cards.forEach((c, i) => c.classList.toggle('pad-on', padSeen && i === padCard));
}

/** Buttons on the play-call sheet. Left and right pick a card, up and down (or LB and RB) change the set. */
function sheetPad(seat: number, btn: PadButton) {
  if (btn === 'start') return padPause();
  const turn = callerTeam() === 'home' ? 0 : 1;
  if (twoPlayer() && seat !== turn) return; // the other player's turn
  const click = (id: string) => {
    const el = $(id);
    if (!el.hidden) el.click();
  };
  if (btn === 'left' || btn === 'right') padCard = Math.max(0, Math.min(2, padCard + (btn === 'right' ? 1 : -1)));
  else if (btn === 'up' || btn === 'lb') goToPage(sheetPage - 1);
  else if (btn === 'down' || btn === 'rb') goToPage(sheetPage + 1);
  else if (btn === 'a') (track.children[sheetPage]?.children[padCard] as HTMLElement | undefined)?.click();
  else if (btn === 'y') click('cs-flip');
  else if (btn === 'x') click('cs-punt');
  else if (btn === 'b') click('cs-fg');
  markCard();
}

function onPad(pad: number, btn: PadButton) {
  if (!padSeen) {
    padSeen = true;
    document.body.classList.add('has-pad');
    if (!sheet.hidden) {
      $('cs-legend').hidden = false;
      markCard();
    }
  }
  let seat = seatPads.indexOf(pad);
  if (seat < 0) {
    // The first press on a controller gives it the first free seat.
    seat = seatPads.indexOf(null);
    if (seat < 0) return;
    seatPads[seat] = pad;
    renderCouch();
  }
  padSeat = seat;
  if (!boxEl.hidden) {
    if (btn === 'b' && boxView === 'positions') {
      // One step back: drop the picked spot, then leave the positions screen.
      if (posPicker.pending) {
        posPicker.reset();
        renderBox();
      } else {
        togglePositions();
        focusOn($('bx-pos'));
      }
    } else if (btn === 'b' || (btn === 'start' && boxMode === 'paused')) closeBox();
    else padNavigate(boxEl, btn);
    return;
  }
  if (coachDialog.open) return;
  if (!sheet.hidden && !$('cs-calls').hidden) return sheetPad(seat, btn);
  if (!sheet.hidden) {
    // Kickoff and end-of-game prompts: A goes straight to the main button.
    if (btn === 'a' && !sheet.querySelector('.pad-focus')) sheet.querySelector<HTMLElement>('button.primary:not([hidden])')?.click();
    else padNavigate(sheet, btn);
    return;
  }
  if (view) return btn === 'start' ? padPause() : undefined; // a play is running
  const scope = document.querySelector<HTMLElement>('.screen:not([hidden])');
  if (!scope) return;
  if (scope.id === 'characters' && (btn === 'start' || btn === 'x')) {
    // Start moves on; X puts a Human back on the highlighted spot.
    if (btn === 'start') $('chs-continue').click();
    else scope.querySelector('.chs-spot.pad-focus')?.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true }));
    return;
  }
  if (btn === 'b') scope.querySelector<HTMLElement>('.back')?.click();
  else padNavigate(scope, btn);
}
if ('getGamepads' in navigator) pads = startGamepads(onPad, padsChanged);
renderCouch();

// Exposed for automated checks.
(window as unknown as { fbGame: unknown }).fbGame = {
  state: () => game,
  callPlay: (i: number) => callPlay(callerTeam() === game.offense ? pb().offense[i] : pb().defense[i]),
  pad: (pad: number, btn: PadButton) => onPad(pad, btn),
  startGame,
  dueKick,
  runKick,
  view: () => view,
};
