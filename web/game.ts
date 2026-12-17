/**
 * Home screen and exhibition game. Bundled by `npm run build:web` into site/index.html.
 *
 * Flow: Home -> Exhibition -> (Customize rosters) -> Coin toss -> play calling and
 * 3D replays for four drives -> Final score. The game rules live in src/game/exhibition.ts;
 * this file is only the screens.
 */
import {
  DefenseLineup,
  DefensivePlay,
  DEF_SLOTS,
  FIELD,
  makeDefense,
  makeOffense,
  OffenseLineup,
  OffensivePlay,
  OFF_SLOTS,
  PlayResult,
  simulatePlay,
  STAT_KEYS,
  StatKey,
} from '../src/sim';
import { defenseFormation, GAME_DEFENSE, GAME_DEFENSE_SETS, GAME_OFFENSE, GAME_OFFENSE_SETS, OFFENSE_KIND_LABEL, offenseKind } from '../src/game/playbook';
import {
  applyPlay,
  downAndDistance,
  GameState,
  newGame,
  other,
  PlayOutcome,
  spotName,
  TeamId,
  teamDriveNumber,
  totalDrives,
  winner,
} from '../src/game/exhibition';
import type { GameView, HuddleSpec, TeamColors } from './replay3d';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------- screens

type Screen = 'home' | 'exhibition' | 'rosters' | 'toss' | 'game' | 'final';
function show(screen: Screen) {
  for (const el of document.querySelectorAll<HTMLElement>('.screen')) el.hidden = el.id !== screen;
  window.scrollTo(0, 0);
}
for (const b of document.querySelectorAll<HTMLElement>('[data-go]')) b.onclick = () => show(b.dataset.go as Screen);

// ---------------------------------------------------------------- teams

const TEAM_NAME: Record<TeamId, string> = { home: 'You', away: 'CPU' };
const TEAM_COLORS: Record<TeamId, TeamColors> = {
  home: { jersey: 0xffc928, trim: 0x2b5bd7, helmet: 0x2b5bd7 },
  away: { jersey: 0xe8413c, trim: 0xffffff, helmet: 0x8a1c1c },
};
const user: TeamId = 'home';

interface Roster {
  off: OffenseLineup;
  def: DefenseLineup;
}
const defaultRoster = (team: TeamId): Roster => ({ off: makeOffense(team.toUpperCase()), def: makeDefense(team.toUpperCase()) });
const rosters: Record<TeamId, Roster> = { home: defaultRoster('home'), away: defaultRoster('away') };
const defaults = { off: makeOffense('X'), def: makeDefense('X') };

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
const POSITION_NAMES: Record<string, string> = {
  QB: 'Quarterback',
  RB: 'Running back',
  C: 'Center',
  LG: 'Left guard',
  RG: 'Right guard',
  X: 'Receiver (X)',
  Z: 'Receiver (Z)',
  DL1: 'D-line 1',
  DL2: 'D-line 2',
  LB1: 'Linebacker 1',
  LB2: 'Linebacker 2',
  CB1: 'Corner 1',
  CB2: 'Corner 2',
  S: 'Safety',
};

let rosterTeam: TeamId = 'home';

function statTable(table: HTMLTableElement, lineup: Record<string, { stats: Record<StatKey, number> }>, base: typeof lineup, slots: readonly string[]) {
  table.innerHTML = '';
  const head = table.insertRow();
  head.append(Object.assign(document.createElement('th'), { textContent: 'Position' }));
  for (const k of STAT_KEYS) head.append(Object.assign(document.createElement('th'), { textContent: STAT_LABELS[k] }));
  for (const slot of slots) {
    const row = table.insertRow();
    row.insertCell().textContent = POSITION_NAMES[slot] ?? slot;
    for (const k of STAT_KEYS) {
      const input = Object.assign(document.createElement('input'), { type: 'number', min: '0', max: '100', value: String(lineup[slot].stats[k]) });
      const mark = () => input.classList.toggle('changed', Number(input.value) !== base[slot].stats[k]);
      mark();
      input.oninput = () => {
        lineup[slot].stats[k] = Math.max(0, Math.min(100, Number(input.value) || 0));
        mark();
      };
      input.onchange = () => (input.value = String(lineup[slot].stats[k]));
      row.insertCell().append(input);
    }
  }
}

function renderRosters() {
  for (const b of document.querySelectorAll<HTMLElement>('#roster-tabs [data-team]')) b.classList.toggle('active', b.dataset.team === rosterTeam);
  statTable($('roster-off'), rosters[rosterTeam].off, defaults.off, OFF_SLOTS);
  statTable($('roster-def'), rosters[rosterTeam].def, defaults.def, DEF_SLOTS);
}
for (const b of document.querySelectorAll<HTMLElement>('#roster-tabs [data-team]')) {
  b.onclick = () => {
    rosterTeam = b.dataset.team as TeamId;
    renderRosters();
  };
}
$('roster-reset').onclick = () => {
  rosters[rosterTeam] = defaultRoster(rosterTeam);
  renderRosters();
};
document.querySelector<HTMLElement>('[data-go=rosters]')!.addEventListener('click', renderRosters);
$('confirm-rosters').onclick = startToss;
$('play-game').onclick = startToss;

// ---------------------------------------------------------------- coin toss

function startToss() {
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
    $('toss-text').textContent = `You called ${call}…`;
    const coin = $('coin');
    coin.className = 'coin';
    void coin.offsetWidth; // restart the flip animation
    coin.classList.add(side === 'heads' ? 'flip-heads' : 'flip-tails');
    setTimeout(() => {
      const label = side[0].toUpperCase() + side.slice(1);
      if (side === call) {
        $('toss-text').textContent = `It's ${label}! You win the toss. What would you like to do?`;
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
for (const b of document.querySelectorAll<HTMLElement>('[data-choose]')) b.onclick = () => startGame(b.dataset.choose === 'receive' ? 'home' : 'away');
$('toss-start').onclick = () => startGame(cpuFirst);

// ---------------------------------------------------------------- game

let game: GameState = newGame('home');
let busy = false;
let lastReplay: { result: PlayResult; offPlay: OffensivePlay; defPlay: DefensivePlay; before: GameState } | null = null; // the last play run

function startGame(first: TeamId) {
  game = newGame(first);
  lastReplay = null;
  $('feed').innerHTML = '';
  $('last-play').hidden = true;
  pending = null;
  busy = false;
  feedDrive();
  render();
  show('game');
  // The game is played in the 3D view: both teams start in their huddles with the play-call sheet up.
  openView()
    .then((v) => {
      v.huddle(huddleSpec(game, false), true);
      showSheet(null);
    })
    .catch((err) => alert(`Could not open the 3D view: ${(err as Error).message}`));
}

function feedLine(html: string, cls = '') {
  const li = document.createElement('li');
  li.innerHTML = html;
  if (cls) li.className = cls;
  $('feed').prepend(li);
}

/** "your 20", "the CPU's 35" or "midfield", from the user's point of view. */
function spotFor(ballOn: number, offense: TeamId) {
  const n = spotName(ballOn);
  if (n === 'Midfield') return 'midfield';
  const own = n.startsWith('Own');
  const mine = own === (offense === user);
  return `${mine ? 'your' : "the CPU's"} ${n.split(' ')[1]}`;
}

function feedDrive() {
  const team = game.offense;
  feedLine(`<b>Drive ${game.drive + 1} of ${totalDrives()}</b>: ${team === user ? 'your' : "the CPU's"} ${teamDriveNumber(game) === 1 ? 'first' : 'second'} drive, from ${spotFor(game.ballOn, game.offense)}`, 'drive');
}

function render() {
  $('score-home').textContent = String(game.score.home);
  $('score-away').textContent = String(game.score.away);
  $('poss-home').style.visibility = game.offense === 'home' ? 'visible' : 'hidden';
  $('poss-away').style.visibility = game.offense === 'away' ? 'visible' : 'hidden';
  $('sb-drive').textContent = `Drive ${game.drive + 1} of ${totalDrives()} · ${game.offense === user ? 'Your ball' : 'CPU ball'}`;
  $('sb-down').textContent = downAndDistance(game);
  $('sb-spot').textContent = `Ball on ${spotFor(game.ballOn, game.offense)}`;
  drawStrip();
  renderCards();
}

/** A strip of the whole field showing the ball and the line to gain, from the offense's point of view. */
function drawStrip() {
  const c = $<HTMLCanvasElement>('strip');
  const g = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;
  const ez = 30;
  const X = (yd: number) => ez + (yd / FIELD.length) * (W - ez * 2);
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#3f8f3f';
  g.fillRect(ez, 0, W - ez * 2, H);
  const offColor = game.offense === 'home' ? '#2b5bd7' : '#c8322e';
  const defColor = game.offense === 'home' ? '#c8322e' : '#2b5bd7';
  g.fillStyle = offColor;
  g.fillRect(0, 0, ez, H);
  g.fillStyle = defColor;
  g.fillRect(W - ez, 0, ez, H);
  g.strokeStyle = 'rgba(255,255,255,.55)';
  g.fillStyle = 'rgba(255,255,255,.8)';
  g.font = '11px system-ui, sans-serif';
  g.textAlign = 'center';
  for (let yd = 0; yd <= FIELD.length; yd += 10) {
    g.beginPath();
    g.moveTo(X(yd), 0);
    g.lineTo(X(yd), H);
    g.stroke();
    if (yd > 0 && yd < FIELD.length) g.fillText(String(Math.min(yd, FIELD.length - yd)), X(yd), H - 6);
  }
  // Line to gain and line of scrimmage.
  if (game.lineToGain < FIELD.length) {
    g.fillStyle = '#ffe000';
    g.fillRect(X(game.lineToGain) - 2, 0, 4, H);
  }
  g.fillStyle = '#3aa0ff';
  g.fillRect(X(game.ballOn) - 2, 0, 4, H);
  g.font = '18px system-ui, sans-serif';
  g.fillText('🏈', X(game.ballOn), 24);
  g.fillStyle = '#fff';
  g.font = 'bold 11px system-ui, sans-serif';
  g.fillText('▶', W - ez - 8, 14);
}

// ---------------------------------------------------------------- play cards

function renderCards() {
  const onOffense = game.offense === user;
  $('call-title').textContent = onOffense ? 'Call your offensive play' : 'Call your defense';
  const cards = $('cards');
  cards.innerHTML = '';
  const list: (OffensivePlay | DefensivePlay)[] = onOffense ? GAME_OFFENSE : GAME_DEFENSE;
  for (const p of list) {
    const btn = document.createElement('button');
    btn.className = 'card';
    const cv = document.createElement('canvas');
    cv.width = 200;
    cv.height = 120;
    if (onOffense) drawOffense(cv, p as OffensivePlay);
    else drawDefense(cv, p as DefensivePlay);
    const k = onOffense ? offenseKind(p as OffensivePlay) : null;
    btn.innerHTML = `<b>${p.name}</b>${k ? `<i class="kind ${k}">${OFFENSE_KIND_LABEL[k]}</i>` : ''}`;
    btn.prepend(cv);
    const desc = document.createElement('span');
    desc.textContent = p.description;
    btn.append(desc);
    btn.title = p.description;
    btn.onclick = () => callPlay(p);
    cards.append(btn);
  }
}

// Mini play diagrams: offense moves up the card, the line of scrimmage is a third of the way up.
const DIAG = { w: 200, h: 120, los: 80, s: 4.6, x0: (200 - 40 * 4.6) / 2 };
const dx2y = (dx: number) => DIAG.los - dx * DIAG.s;
const y2x = (y: number) => DIAG.x0 + y * DIAG.s;

function diagBase(cv: HTMLCanvasElement) {
  const g = cv.getContext('2d')!;
  g.fillStyle = '#3f8f3f';
  g.fillRect(0, 0, DIAG.w, DIAG.h);
  g.strokeStyle = 'rgba(255,255,255,.18)';
  for (let dx = -5; dx <= 20; dx += 5) {
    g.beginPath();
    g.moveTo(0, dx2y(dx));
    g.lineTo(DIAG.w, dx2y(dx));
    g.stroke();
  }
  g.strokeStyle = '#3aa0ff';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, DIAG.los);
  g.lineTo(DIAG.w, DIAG.los);
  g.stroke();
  g.lineWidth = 1;
  return g;
}

function arrow(g: CanvasRenderingContext2D, pts: [number, number][], color: string, width = 1.6, dash: number[] = []) {
  if (pts.length < 2) return;
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = width;
  g.setLineDash(dash);
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) g.lineTo(p[0], p[1]);
  g.stroke();
  g.setLineDash([]);
  const [a, b] = [pts[pts.length - 2], pts[pts.length - 1]];
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  g.beginPath();
  g.moveTo(b[0], b[1]);
  g.lineTo(b[0] - 6 * Math.cos(ang - 0.45), b[1] - 6 * Math.sin(ang - 0.45));
  g.lineTo(b[0] - 6 * Math.cos(ang + 0.45), b[1] - 6 * Math.sin(ang + 0.45));
  g.closePath();
  g.fill();
}

const clampY = (v: number) => Math.max(2, Math.min(DIAG.h - 2, v));

function drawOffense(cv: HTMLCanvasElement, play: OffensivePlay) {
  const g = diagBase(cv);
  const start: Record<string, { dx: number; y: number }> = { ...play.formation };
  if (play.motion) {
    const from = play.formation[play.motion.slot];
    arrow(g, [from, ...play.motion.path].map((p) => [y2x(p.y), dx2y(p.dx)]), '#c9e7ff', 1.3, [3, 3]);
    start[play.motion.slot] = play.motion.path[play.motion.path.length - 1];
  }
  for (const [slot, route] of Object.entries(play.routes ?? {})) {
    if (play.type === 'run' && slot === (play.carrier ?? 'RB')) continue;
    const s = start[slot];
    const inward = s.y < 20 ? 1 : -1;
    const pts: [number, number][] = [[y2x(s.y), dx2y(s.dx)], ...route!.map((r): [number, number] => [y2x(Math.max(0, Math.min(40, s.y + inward * r.in))), clampY(dx2y(r.dx))])];
    arrow(g, pts, play.type === 'run' ? 'rgba(255,255,255,.55)' : '#fff', 1.6, play.type === 'run' ? [4, 3] : []);
  }
  if (play.type === 'run') {
    const carrier = play.carrier ?? 'RB';
    const s = start[carrier];
    const via = play.rbPath ?? [];
    const lane = play.runLaneY ?? 20;
    const pts: [number, number][] = [[y2x(s.y), dx2y(s.dx)], ...via.map((p): [number, number] => [y2x(p.y), dx2y(p.dx)]), [y2x(lane), dx2y(0.5)], [y2x(lane), dx2y(5)]];
    arrow(g, pts, '#ffb020', 2.6);
  }
  for (const slot of OFF_SLOTS) {
    const p = play.formation[slot];
    g.fillStyle = slot === 'QB' ? '#ffe680' : '#f4d03f';
    g.beginPath();
    g.arc(y2x(p.y), dx2y(p.dx), 3.6, 0, Math.PI * 2);
    g.fill();
  }
}

// Offensive spots the defense lines up over (the usual spread look).
const OVER_Y: Record<string, number> = { X: 6, Z: 34, RB: 21.8, QB: 20 };

function drawDefense(cv: HTMLCanvasElement, play: DefensivePlay) {
  const g = diagBase(cv);
  const spot = (slot: (typeof DEF_SLOTS)[number]) => {
    const a = play.alignment[slot];
    return { dx: a.dx, y: a.y ?? OVER_Y[a.over ?? 'QB'] ?? 20 };
  };
  // Zones first, underneath everything.
  for (const slot of DEF_SLOTS) {
    const a = play.assignments[slot];
    if (a.kind !== 'zone') continue;
    g.fillStyle = a.deep ? 'rgba(80,150,255,.35)' : 'rgba(255,220,80,.32)';
    g.beginPath();
    g.ellipse(y2x(a.y), clampY(dx2y(a.dx)), a.radius * DIAG.s * 0.75, Math.min(a.radius, 6) * DIAG.s * 0.55, 0, 0, Math.PI * 2);
    g.fill();
    const s = spot(slot);
    arrow(g, [[y2x(s.y), dx2y(s.dx)], [y2x(a.y), clampY(dx2y(a.dx))]], 'rgba(255,255,255,.6)', 1.1, [3, 3]);
  }
  for (const slot of DEF_SLOTS) {
    const a = play.assignments[slot];
    const s = spot(slot);
    if (a.kind === 'rush') arrow(g, [[y2x(s.y), dx2y(s.dx)], [y2x(s.y + (20 - s.y) * 0.5), dx2y(-3.5)]], '#ff6b6b', 2);
    if (a.kind === 'man') {
      const t = OVER_Y[a.target] ?? 20;
      g.strokeStyle = 'rgba(255,255,255,.85)';
      g.setLineDash([2, 2]);
      g.beginPath();
      g.moveTo(y2x(s.y), dx2y(s.dx));
      g.lineTo(y2x(t), dx2y(a.target === 'RB' ? -5 : -0.6));
      g.stroke();
      g.setLineDash([]);
    }
  }
  // Offense, faint, for reference.
  g.fillStyle = 'rgba(244,208,63,.45)';
  for (const [y, dx] of [[6, -0.6], [34, -0.6], [17.6, -0.6], [20, -0.6], [22.4, -0.6], [20, -4.5], [21.8, -5]]) {
    g.beginPath();
    g.arc(y2x(y), dx2y(dx), 3, 0, Math.PI * 2);
    g.fill();
  }
  g.font = 'bold 9px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const slot of DEF_SLOTS) {
    const s = spot(slot);
    g.fillStyle = '#e74c3c';
    g.beginPath();
    g.arc(y2x(s.y), dx2y(s.dx), 4.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(slot === 'S' ? 'S' : slot[0], y2x(s.y), dx2y(s.dx) + 0.5);
  }
}

// ---------------------------------------------------------------- running a play

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

function describe(r: PlayResult) {
  const kind = r.kind === 'run' || r.kind === 'complete' ? `${r.kind === 'run' ? 'Run' : 'Complete'}, ${r.yards} yds` : r.kind === 'sack' ? `Sack, ${r.yards} yds` : r.kind[0].toUpperCase() + r.kind.slice(1);
  return kind + (r.touchdown ? ', TOUCHDOWN' : '');
}

type Snap = { result: PlayResult; offPlay: OffensivePlay; defPlay: DefensivePlay; before: GameState };
/** The play on the field that hasn't been added to the game yet. */
let pending: Snap | null = null;

// ---- the live 3D view, open for the whole game

let view: GameView | null = null;
let viewLoading: Promise<GameView> | null = null;

function openView(): Promise<GameView> {
  if (view) return Promise.resolve(view);
  if (viewLoading) return viewLoading;
  $('busy').hidden = false;
  viewLoading = import('./replay3d')
    .then(({ openGameView }) => {
      view = openGameView({ closeLabel: '✕ Leave 3D view', onClose: onViewClosed });
      return view;
    })
    .finally(() => {
      $('busy').hidden = true;
      viewLoading = null;
    });
  return viewLoading;
}

/** Leaving the 3D view mid-game drops back to the game screen; a play in progress still counts. */
function onViewClosed() {
  view = null;
  hideSheet();
  if (pending) {
    const p = pending;
    pending = null;
    finishPlay(p);
  }
  busy = false;
  if (game.over) showFinal();
  else render();
}

const lineupFor = (state: GameState) => {
  const off = rosters[state.offense].off;
  const def = rosters[other(state.offense)].def;
  return [
    ...OFF_SLOTS.map((slot) => ({ id: off[slot].id, slot, side: 'off' as const })),
    ...DEF_SLOTS.map((slot) => ({ id: def[slot].id, slot, side: 'def' as const })),
  ];
};

const scoreLine = (state: GameState) => `YOU ${state.score.home}  ·  CPU ${state.score.away}`;

function huddleSpec(state: GameState, flip: boolean): HuddleSpec {
  return {
    ballX: state.ballOn,
    players: lineupFor(state),
    colors: { off: TEAM_COLORS[state.offense], def: TEAM_COLORS[other(state.offense)] },
    flip,
    firstDownX: state.lineToGain,
    hud: `${scoreLine(state)}   ·   ${downAndDistance(state)} at ${spotFor(state.ballOn, state.offense)}`,
  };
}

async function callPlay(userPlay: OffensivePlay | DefensivePlay) {
  if (busy || game.over) return;
  busy = true;
  hideSheet();
  const onOffense = game.offense === user;
  const offPlay = (onOffense ? userPlay : pick(GAME_OFFENSE)) as OffensivePlay;
  const defPlay = (onOffense ? pick(GAME_DEFENSE) : userPlay) as DefensivePlay;
  const off = rosters[game.offense].off;
  const def = rosters[other(game.offense)].def;
  const seed = 1 + Math.floor(Math.random() * 999999);
  const result = simulatePlay(off, def, offPlay, defPlay, { seed, record: true, lineOfScrimmage: game.ballOn });
  const before = game;
  const snap: Snap = { result, offPlay, defPlay, before };
  pending = snap;
  lastReplay = snap;
  let v: GameView;
  try {
    const fresh = !view;
    v = await openView();
    if (fresh) v.huddle(huddleSpec(before, false), true);
  } catch (err) {
    alert(`Could not open the 3D view: ${(err as Error).message}`);
    pending = null;
    finishPlay(snap);
    if (game.over) showFinal();
    else render();
    return;
  }
  const offName = before.offense === user ? 'You' : 'CPU';
  const defName = before.offense === user ? 'CPU' : 'You';
  v.run(result, describe, {
    colors: { off: TEAM_COLORS[before.offense], def: TEAM_COLORS[other(before.offense)] },
    firstDownX: before.lineToGain,
    hud: `${offName}: ${offPlay.name}  vs  ${defName}: ${defPlay.name}   ·   ${downAndDistance(before)}`,
    onDone: () => afterPlay(snap),
  });
}

/** The play is over on screen: count it, send everyone to the huddle and bring up the play-call sheet. */
function afterPlay(snap: Snap) {
  if (pending !== snap) return;
  pending = null;
  const outcome = finishPlay(snap);
  render();
  if (!view) return;
  if (game.over) {
    showSheet(outcome);
    return;
  }
  view.huddle(huddleSpec(game, game.offense !== snap.before.offense));
  showSheet(outcome);
}

/** Watch any recorded play again in its own replay window. */
async function watch(rep: Snap, onClose: () => void) {
  const { result, offPlay, defPlay, before } = rep;
  $('busy').hidden = false;
  try {
    const { open3DReplay } = await import('./replay3d');
    const offName = before.offense === user ? 'You' : 'CPU';
    const defName = before.offense === user ? 'CPU' : 'You';
    open3DReplay(result, describe, {
      onClose,
      closeLabel: '✕ Close replay',
      colors: { off: TEAM_COLORS[before.offense], def: TEAM_COLORS[other(before.offense)] },
      firstDownX: before.lineToGain,
      hud: `${offName}: ${offPlay.name}  vs  ${defName}: ${defPlay.name}   ·   ${downAndDistance(before)}`,
      camera: view?.camera,
    });
  } catch (err) {
    alert(`Could not open the 3D view: ${(err as Error).message}`);
    onClose();
  } finally {
    $('busy').hidden = true;
  }
}

function finishPlay({ before, result, offPlay, defPlay }: Snap): PlayOutcome {
  const { state, outcome } = applyPlay(before, result);
  game = state;
  busy = false;
  const offName = before.offense === user ? 'You' : 'CPU';
  const callLine = `${downAndDistance(before)} at ${spotFor(before.ballOn, before.offense)} · <b>${offPlay.name}</b> vs <b>${defPlay.name}</b>`;
  const cls = outcome.points ? 'score' : outcome.driveEnded ? 'end' : outcome.firstDown ? 'first' : '';
  feedLine(`<span class="call">${offName} on offense · ${callLine}</span>${outcome.text}`, cls);

  const last = $('last-play');
  last.hidden = false;
  last.className = `last-play ${cls}`;
  last.innerHTML = `<div class="call">Last play: ${callLine}</div><div class="what">${outcome.text}</div>`;
  const again = Object.assign(document.createElement('button'), { className: 'small', textContent: '🎥 Watch again' });
  const rep = lastReplay!;
  again.onclick = () => watch(rep, () => {});
  last.append(again);

  if (outcome.driveEnded) {
    const d = game.drives[game.drives.length - 1];
    const how = { touchdown: 'Touchdown', interception: 'Interception', fumble: 'Fumble', downs: 'Turnover on downs', safety: 'Safety' }[d.end];
    feedLine(`<b>Drive over:</b> ${how}. ${d.plays} plays, ${Math.round(d.yards)} yards. Score: You ${game.score.home}, CPU ${game.score.away}`, 'drive-end');
    if (!game.over) feedDrive();
  }
  return outcome;
}

// ---------------------------------------------------------------- play-call sheet
// Pops up from the bottom of the 3D view while the teams huddle. Plays come in sets of
// three; swipe, scroll or use the arrows to see the other sets.

interface CallSet {
  name: string;
  plays: { play: OffensivePlay | DefensivePlay; tag: string; tagClass: string }[];
}

function callSets(onOffense: boolean): CallSet[] {
  if (onOffense) {
    return GAME_OFFENSE_SETS.map((set, i) => ({
      name: `Set ${i + 1}`,
      plays: set.map((play) => {
        const k = offenseKind(play);
        return { play, tag: OFFENSE_KIND_LABEL[k], tagClass: k };
      }),
    }));
  }
  return GAME_DEFENSE_SETS.map((s) => ({ name: s.coverage, plays: s.plays.map((play) => ({ play, tag: defenseFormation(play), tagClass: 'formation' })) }));
}

const sheet = $('call-sheet');
const track = $('cs-track');
let sheetPage = 0;
let sheetPages = 0;

function showSheet(outcome: PlayOutcome | null) {
  $('cs-home').textContent = String(game.score.home);
  $('cs-away').textContent = String(game.score.away);
  const last = $('cs-last');
  last.hidden = !outcome;
  if (outcome) {
    last.textContent = outcome.text;
    last.className = `cs-last ${outcome.points ? 'score' : outcome.driveEnded ? 'end' : outcome.firstDown ? 'first' : ''}`;
  }
  $('cs-replay').hidden = !lastReplay;
  const over = game.over;
  $('cs-over').hidden = !over;
  $('cs-calls').hidden = over;
  if (over) {
    const w = winner(game);
    $('cs-situation').textContent = w === 'tie' ? 'Final: tie game' : w === user ? 'Final: you win!' : 'Final: the CPU wins';
  } else {
    const onOffense = game.offense === user;
    $('cs-situation').textContent = `${downAndDistance(game)} at ${spotFor(game.ballOn, game.offense)}  ·  Drive ${game.drive + 1} of ${totalDrives()}`;
    $('cs-title').textContent = onOffense ? 'Call your play' : 'Call your defense';
  }
  sheet.hidden = false;
  if (!over) buildPages(callSets(game.offense === user));
  sheet.classList.remove('up');
  void sheet.offsetWidth; // restart the slide-up
  sheet.classList.add('up');
}

function hideSheet() {
  sheet.classList.remove('up');
  sheet.hidden = true;
}

function buildPages(sets: CallSet[]) {
  track.innerHTML = '';
  const dots = $('cs-dots');
  dots.innerHTML = '';
  sheetPages = sets.length;
  sets.forEach((set, i) => {
    const page = document.createElement('div');
    page.className = 'cs-page';
    for (const { play, tag, tagClass } of set.plays) {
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
      const desc = document.createElement('span');
      desc.textContent = play.description;
      btn.title = play.description;
      btn.append(head, cv, desc);
      btn.onclick = () => callPlay(play);
      page.append(btn);
    }
    track.append(page);
    const dot = document.createElement('button');
    dot.className = 'cs-dot';
    dot.textContent = set.name;
    dot.onclick = () => goToPage(i);
    dots.append(dot);
  });
  sheetPage = 0;
  track.scrollLeft = 0;
  markPage();
}

function goToPage(i: number) {
  sheetPage = (i + sheetPages) % sheetPages;
  track.scrollTo({ left: sheetPage * track.clientWidth, behavior: 'smooth' });
  markPage();
}

function markPage() {
  $('cs-dots').querySelectorAll('.cs-dot').forEach((d, i) => d.classList.toggle('active', i === sheetPage));
}

track.addEventListener('scroll', () => {
  const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  if (i !== sheetPage && i >= 0 && i < sheetPages) {
    sheetPage = i;
    markPage();
  }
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
  if (sheet.hidden || game.over) return;
  if (e.key === 'ArrowRight') goToPage(sheetPage + 1);
  else if (e.key === 'ArrowLeft') goToPage(sheetPage - 1);
  else if (['1', '2', '3'].includes(e.key)) (track.children[sheetPage]?.children[Number(e.key) - 1] as HTMLElement | undefined)?.click();
});
$('cs-replay').onclick = () => {
  if (!lastReplay) return;
  sheet.hidden = true;
  watch(lastReplay, () => (sheet.hidden = false));
};
$('back-3d').onclick = () => {
  if (busy || game.over) return;
  openView()
    .then((v) => {
      v.huddle(huddleSpec(game, false), true);
      showSheet(null);
    })
    .catch((err) => alert(`Could not open the 3D view: ${(err as Error).message}`));
};
$('cs-final').onclick = () => {
  view?.close();
  showFinal();
};

function showFinal() {
  const w = winner(game);
  $('final-title').textContent = w === 'tie' ? "It's a tie!" : w === user ? 'You win! 🏆' : 'The CPU wins';
  $('final-score').textContent = `You ${game.score.home}  ·  CPU ${game.score.away}`;
  const t = $<HTMLTableElement>('final-drives');
  t.innerHTML = '<tr><th>Drive</th><th>Team</th><th>Plays</th><th>Yards</th><th>Result</th><th>Points</th></tr>';
  const how = { touchdown: 'Touchdown', interception: 'Interception', fumble: 'Fumble', downs: 'Turnover on downs', safety: 'Safety' };
  game.drives.forEach((d, i) => {
    const r = t.insertRow();
    for (const v of [String(i + 1), TEAM_NAME[d.offense], String(d.plays), String(Math.round(d.yards)), how[d.end], String(d.points)]) r.insertCell().textContent = v;
  });
  show('final');
}
$('again').onclick = startToss;

// Exposed for automated checks.
(window as unknown as { fbGame: unknown }).fbGame = {
  state: () => game,
  callPlay: (i: number) => callPlay(game.offense === user ? GAME_OFFENSE[i] : GAME_DEFENSE[i]),
  startGame,
  view: () => view,
};
