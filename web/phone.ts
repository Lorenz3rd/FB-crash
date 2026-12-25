/**
 * Head-To-Head, the phone side: join a room, pick a team name and colors, edit the roster,
 * call the coin toss and call (or draw) plays. Bundled into site/phone.html. Every screen is
 * drawn from the PhoneView the PC sends after each change (web/h2h.ts runs the game).
 */
import { DefensivePlay, fieldFor, flipPlay, OffensivePlay, STAT_KEYS, toDiagram } from '../src/sim';
import { playbookFor } from '../src/game/playbook';
import { callSets, drawDefense, drawOffense, setCardMode } from './playcards';
import { QUARTER_MINUTES_CHOICES } from '../src/game/exhibition';
import { face, STAT_SHORT } from './charselect';
import { CHARACTER_KINDS, heightText, HUMAN, kindOf } from '../src/game/characters';
import { CallChoice, GameConfig, PhoneToHost, PhoneView, TEAM_PALETTE } from './h2h-protocol';
import { openRelay } from './relay';
import { makePicker, renderPositions } from './positions-ui';
import { GAME_THEME, initDesigner } from './designer';
import { initDefDesigner } from './defdesigner';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type Screen = 'ph-msg' | 'ph-setup' | 'ph-wait' | 'ph-select' | 'ph-toss' | 'ph-game' | 'ph-over';
let screen: Screen = 'ph-msg';
function show(s: Screen) {
  if (s !== screen) window.scrollTo(0, 0);
  screen = s;
  for (const el of document.querySelectorAll<HTMLElement>('.screen')) el.hidden = el.id !== s;
}
function message(text: string) {
  $('ph-msg-text').textContent = text;
  show('ph-msg');
}

/** The playbook for the field size Player 1 picked. */
const pb = () => playbookFor(view?.config.mode ?? '7v7');
const room = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase();

/** Kept for this tab so a reload or dropped connection gets the same spot back. */
const clientId = (() => {
  const key = `fbcrash-h2h-${room}`;
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessionStorage.setItem(key, id);
  }
  return id;
})();

let view: PhoneView | null = null;
const send = (data: PhoneToHost) => relay?.send({ t: 'send', data });

let relay: ReturnType<typeof openRelay> | null = null;
if (!room) message('Scan the code on the TV to join a game.');
else {
  relay = openRelay({
    hello: () => ({ t: 'join', room, clientId }),
    stopOn: ['host-left', 'error'],
    onStatus: (up) => {
      $('ph-conn').hidden = up || !view;
    },
    onMessage: (m) => {
      if (m.t === 'joined') send({ k: 'hello' });
      else if (m.t === 'error') message(String(m.message));
      else if (m.t === 'host-left') {
        $('ph-conn').hidden = true;
        message('The game on the TV was closed. Scan the new code to join again.');
      } else if (m.t === 'msg') render(m.data as PhoneView);
    },
  });
}

// ---------------------------------------------------------------- rendering

function render(v: PhoneView) {
  const prev = view;
  view = v;
  if (v.phase === 'full') return message('This game already has two players.');
  setCardMode(v.config.mode);
  document.documentElement.style.setProperty('--team', TEAM_PALETTE[v.color].css);
  document.documentElement.style.setProperty('--team-ink', TEAM_PALETTE[v.color].ink);
  if (v.phase === 'lobby') {
    if (v.stage === 'setup') return renderSetup(v, prev?.stage !== 'setup' || prev.phase !== 'lobby');
    return renderWait(v);
  }
  if (v.phase === 'select') return renderSelect(v);
  closePreview();
  if (v.phase === 'toss') return renderToss(v);
  if (v.phase === 'over') return renderOver(v);
  renderGame(v, prev);
}

function teamBadge(el: HTMLElement, name: string, color: number) {
  const pal = TEAM_PALETTE[color];
  el.innerHTML = '<i></i><b></b>';
  const dot = el.querySelector('i')!;
  dot.style.background = pal.css;
  dot.style.borderColor = pal.ink;
  el.querySelector('b')!.textContent = name;
}

// ---- step 1: name and colors

let pickedColor = 0;
function renderSetup(v: PhoneView, fresh: boolean) {
  $('ph-seat').textContent = `Player ${v.seat}${v.seat === 1 ? ' · you call the coin toss' : ''}`;
  if (fresh) {
    $<HTMLInputElement>('ph-name').value = v.name.startsWith('Player ') ? '' : v.name;
    pickedColor = v.color;
  }
  renderGameSettings(v);
  if (v.taken.includes(pickedColor)) pickedColor = TEAM_PALETTE.findIndex((_, i) => !v.taken.includes(i));
  const box = $('ph-colors');
  box.innerHTML = '';
  TEAM_PALETTE.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'ph-swatch';
    b.style.background = `linear-gradient(135deg, ${c.css} 0 62%, ${c.ink} 62% 100%)`;
    b.title = c.name;
    b.setAttribute('aria-label', c.name);
    b.disabled = v.taken.includes(i);
    b.classList.toggle('active', i === pickedColor);
    b.onclick = () => {
      pickedColor = i;
      renderSetup(view!, false);
    };
    box.append(b);
  });
  show('ph-setup');
}
/** Player 1 picks the game here: Exhibition or Quick Crash, 7 v 7 or 11 v 11, quarter length. Player 2 sees what was picked. */
let picked: GameConfig = { kind: 'exhibition', mode: '7v7', quarterMinutes: 2 };
function renderGameSettings(v: PhoneView) {
  const mine = v.seat === 1;
  $('ph-game-pick').hidden = !mine;
  $('ph-game-info').hidden = mine;
  if (!mine) {
    const c = v.config;
    $('ph-game-info').textContent = `${c.kind === 'exhibition' ? `Exhibition, ${c.quarterMinutes} minute quarters` : 'Quick Crash'} · ${c.mode === '11v11' ? '11 v 11' : '7 v 7'} (Player 1 picked)`;
    return;
  }
  for (const b of document.querySelectorAll<HTMLElement>('[data-kind]')) b.classList.toggle('active', b.dataset.kind === picked.kind);
  for (const b of document.querySelectorAll<HTMLElement>('[data-fmode]')) b.classList.toggle('active', b.dataset.fmode === picked.mode);
  $('ph-qlen-row').hidden = picked.kind !== 'exhibition';
  $('ph-game-blurb').textContent =
    picked.kind === 'exhibition'
      ? 'A full game: four quarters, kickoffs, punts and field goals. The clock stops after every play.'
      : 'Two drives each, every drive from your own 20. Most points wins.';
}
const qlen = $<HTMLSelectElement>('ph-qlen');
for (const m of QUARTER_MINUTES_CHOICES) qlen.append(new Option(`${m} minute${m === 1 ? '' : 's'}`, String(m), m === picked.quarterMinutes, m === picked.quarterMinutes));
qlen.onchange = () => (picked.quarterMinutes = Number(qlen.value));
for (const b of document.querySelectorAll<HTMLElement>('[data-kind]')) b.onclick = () => ((picked.kind = b.dataset.kind as GameConfig['kind']), view && renderGameSettings(view));
for (const b of document.querySelectorAll<HTMLElement>('[data-fmode]')) b.onclick = () => ((picked.mode = b.dataset.fmode as GameConfig['mode']), view && renderGameSettings(view));

$('ph-join').onclick = () => {
  const name = $<HTMLInputElement>('ph-name').value.trim() || `Player ${view?.seat ?? 1}`;
  send({ k: 'team', name, color: pickedColor, config: view?.seat === 1 ? { ...picked } : undefined });
};
$<HTMLInputElement>('ph-name').onkeydown = (e) => {
  if (e.key === 'Enter') $('ph-join').click();
};

// ---- waiting for the other player

function renderWait(v: PhoneView) {
  teamBadge($('ph-wait-team'), v.name, v.color);
  const o = v.opponent;
  $('ph-wait-text').textContent = !o ? 'You’re in! Waiting for the other player to scan the code…' : `Waiting for ${o.stage === 'setup' ? 'the other player' : o.name} to pick a team…`;
  show('ph-wait');
}

// ---- character select
// The picked character's stats and a turning 3D preview on top, your roster on the left,
// every character on the right. Tap a character, then a roster spot. Picks made on the TV
// show up here too: the roster is redrawn from every state the PC sends.

let selKind: string | null = null;
let preview: { show(kind: string): void; dispose(): void } | null = null;
let previewLoading = false;
let previewColor = -1;

function closePreview() {
  preview?.dispose();
  preview = null;
  previewColor = -1;
}

function renderSelect(v: PhoneView) {
  const ready = v.picksReady;
  $('ph-select').classList.toggle('done', ready);
  // Roster (left)
  const roster = $('ph-sel-roster');
  roster.innerHTML = '';
  const head = Object.assign(document.createElement('div'), { className: 'ph-sel-team' });
  teamBadge(head, v.name, v.color);
  roster.append(head);
  v.roster.forEach((row, i) => {
    const kind = kindOf(row.kind);
    const b = document.createElement('button');
    b.className = 'chs-spot ph-sel-spot';
    const text = document.createElement('span');
    text.className = 'chs-spot-text';
    text.append(Object.assign(document.createElement('b'), { textContent: kind.name }), Object.assign(document.createElement('small'), { textContent: `${row.off} / ${row.def}` }));
    b.append(face(kind, 'small'), text);
    b.onclick = () => {
      if (ready) return;
      if (selKind) send({ k: 'kind', index: i, kind: selKind });
      else pickKind(row.kind); // nothing picked: show who's in this spot
    };
    roster.append(b);
  });
  // Characters (right)
  const grid = $('ph-sel-grid');
  if (!grid.childElementCount) {
    for (const kind of CHARACTER_KINDS) {
      const b = document.createElement('button');
      b.className = 'chs-pick';
      b.dataset.kind = kind.id;
      b.append(face(kind, 'big'), Object.assign(document.createElement('span'), { className: 'chs-pick-name', textContent: kind.name }));
      b.onclick = () => !view?.picksReady && pickKind(kind.id);
      grid.append(b);
    }
  }
  if (previewColor !== v.color) closePreview();
  if (!selKind) pickKind(v.roster[0]?.kind ?? HUMAN, false);
  else syncPicked();
  const btn = $<HTMLButtonElement>('ph-picks-ready');
  btn.textContent = ready ? '✏️ Change picks' : '✔ Ready';
  btn.classList.toggle('primary', !ready);
  $('ph-sel-hint').textContent = ready
    ? v.oppPicksReady
      ? 'Both teams are ready!'
      : `Waiting for ${v.opponent?.name ?? 'the other player'}…`
    : 'Tap a character, then tap a spot on your roster.';
  show('ph-select');
}

/** Show a character on top. `chosen` marks it as the one the next roster tap places. */
function pickKind(id: string, chosen = true) {
  selKind = chosen ? id : null;
  const kind = kindOf(id);
  syncPicked();
  $('ph-sel-name').textContent = kind.name;
  $('ph-sel-height').textContent = `Height ${heightText(kind.height)}`;
  const chips = $('ph-sel-chips');
  chips.innerHTML = '';
  if (!kind.stats) chips.append(Object.assign(document.createElement('span'), { className: 'ph-sel-blurb', textContent: "Plays with each spot's default stats." }));
  else
    for (const k of STAT_KEYS) {
      const val = kind.stats[k];
      chips.append(Object.assign(document.createElement('span'), { className: `chs-chip ${val >= 85 ? 'up' : val < 50 ? 'down' : ''}`, textContent: `${STAT_SHORT[k]} ${val}` }));
    }
  showPreview(kind.id);
}

function syncPicked() {
  for (const p of $('ph-sel-grid').querySelectorAll<HTMLElement>('.chs-pick')) p.classList.toggle('picked', p.dataset.kind === selKind);
  $('ph-select').classList.toggle('placing', !!selKind);
}

/** The 3D preview loads with the 3D view's code the first time it's needed. */
function showPreview(kind: string) {
  if (preview) return preview.show(kind);
  if (previewLoading || !view) return;
  previewLoading = true;
  const color = view.color;
  import('./replay3d')
    .then(({ openCharacterPreview }) => {
      const pal = TEAM_PALETTE[color];
      preview = openCharacterPreview($<HTMLCanvasElement>('ph-sel-3d'), { jersey: pal.jersey, trim: pal.trim, helmet: pal.helmet });
      previewColor = color;
      preview.show(selKind ?? kind);
    })
    .catch((e) => console.warn('3D preview unavailable', e))
    .finally(() => (previewLoading = false));
}

$('ph-picks-ready').onclick = () => {
  if (!view) return;
  selKind = null;
  send({ k: 'picks-ready', ready: !view.picksReady });
};

// ---- coin toss

function renderToss(v: PhoneView) {
  const t = v.toss!;
  const opp = v.opponent?.name ?? 'The other player';
  const call = $('ph-toss-call');
  const choose = $('ph-toss-choose');
  call.hidden = true;
  choose.hidden = true;
  let text: string;
  if (!t.call) {
    text = t.caller ? 'Call it in the air!' : `${opp} is calling the toss…`;
    call.hidden = !t.caller;
  } else if (!t.result) {
    text = `${t.caller ? 'You' : opp} called ${t.call}… watch the TV!`;
  } else if (!t.choice) {
    const side = t.result[0].toUpperCase() + t.result.slice(1);
    text = t.youWon ? `It's ${side}! You win the toss. What would you like to do?` : `It's ${side}. ${opp} won the toss and is choosing…`;
    choose.hidden = !t.youWon;
  } else {
    text = `${t.youWon ? 'You' : opp} chose to ${t.choice}. Get ready!`;
  }
  $('ph-toss-text').textContent = text;
  show('ph-toss');
}
for (const b of document.querySelectorAll<HTMLElement>('[data-call]')) b.onclick = () => send({ k: 'toss-call', call: b.dataset.call as 'heads' | 'tails' });
for (const b of document.querySelectorAll<HTMLElement>('[data-choose]')) b.onclick = () => send({ k: 'toss-choose', choice: b.dataset.choose as 'receive' | 'defer' });

// ---- play calling

let tab: 'sheet' | 'positions' | 'tactics' = 'sheet';
for (const b of document.querySelectorAll<HTMLElement>('[data-tab]')) {
  b.onclick = () => {
    tab = b.dataset.tab as typeof tab;
    for (const t of document.querySelectorAll<HTMLElement>('[data-tab]')) t.classList.toggle('active', t === b);
    $('ph-sheet').hidden = tab !== 'sheet';
    $('ph-positions').hidden = tab !== 'positions';
    $('ph-tactics').hidden = tab !== 'tactics';
    if (tab === 'positions') renderPositionsTab();
  };
}

const posPicker = makePicker(
  (side, a, b) => send({ k: 'swap', side, a, b }),
  () => renderPositionsTab(),
);
function renderPositionsTab() {
  if (!view) return;
  const locked = view.phase === 'running';
  renderPositions($('ph-positions'), view.roster, posPicker.pending, posPicker.pick);
  for (const b of $('ph-positions').querySelectorAll<HTMLButtonElement>('.pos-btn')) b.disabled = b.disabled || locked;
  if (locked) $('ph-positions').querySelector('.pos-hint')!.textContent = '📺 Play in progress. Swap positions between plays.';
}

const list = $('ph-list');
/** Which side the cards were last built for, so a new state only rebuilds them when it changes. */
let builtFor: string | null = null;
let page = 0;
let pages = 0;

function renderGame(v: PhoneView, prev: PhoneView | null) {
  const g = v.game!;
  const oppName = v.opponent?.name ?? 'Them';
  $('ph-score').innerHTML = '';
  const mine = Object.assign(document.createElement('span'), { className: 'ph-sc' });
  const theirs = Object.assign(document.createElement('span'), { className: 'ph-sc' });
  mine.textContent = `${v.name} ${g.you}`;
  theirs.textContent = `${oppName} ${g.them}`;
  mine.style.background = TEAM_PALETTE[v.color].css;
  mine.style.color = TEAM_PALETTE[v.color].ink;
  if (v.opponent) {
    theirs.style.background = TEAM_PALETTE[v.opponent.color].css;
    theirs.style.color = TEAM_PALETTE[v.opponent.color].ink;
  }
  $('ph-score').append(mine, theirs);
  const kickoff = g.kickoff && v.phase === 'call';
  $('ph-sit').textContent = `${g.drive} · ${kickoff ? (g.kickoff === 'kick' ? '🦶 You kick off' : '🏈 Kickoff coming') : `${g.onOffense ? '🏈 Offense' : '🛡 Defense'} · ${g.situation}`}${g.last ? ` · Last: ${g.last}` : ''}`;
  const key = `${v.config.mode}:${g.onOffense}`;
  if (builtFor !== key || prev?.phase === 'lobby' || prev?.phase === 'toss') buildList(g.onOffense);
  // Kickoff: the kicking phone taps to kick, the other waits. Otherwise punt and field goal ride next to Coach's Call.
  $('ph-kickoff').hidden = !kickoff;
  $('ph-kickoff-go').hidden = g.kickoff !== 'kick';
  $('ph-kickoff-text').textContent = g.kickoff === 'kick' ? 'Your team kicks off.' : `${oppName} kicks off to you. Watch the TV!`;
  $('ph-list-wrap').hidden = !!kickoff;
  $('ph-punt').hidden = !g.kicks?.punt;
  const fgBtn = $('ph-fg');
  fgBtn.hidden = !g.kicks?.fieldGoal;
  if (g.kicks?.fieldGoal) fgBtn.textContent = `🥅 Field goal: ${g.kicks.fieldGoal.yards} yds, ${Math.round(g.kicks.fieldGoal.chance * 100)}%`;

  const running = v.phase === 'running';
  $('ph-sheet').classList.toggle('locked', running);
  for (const c of list.querySelectorAll<HTMLElement>('.ph-card')) c.classList.toggle('picked', !running && !!g.called && c.dataset.name === g.called);
  const coach = document.querySelector<HTMLElement>('.ph-coach')!;
  coach.classList.toggle('picked', !running && !!g.called && !list.querySelector('.ph-card.picked'));
  coach.hidden = !!kickoff;
  $('ph-note').textContent = running
    ? '📺 Play in progress. Watch the TV!'
    : kickoff
      ? ''
      : g.called
      ? `✔ ${g.called} called. ${g.oppCalled ? 'Snapping…' : `Waiting for ${oppName}…`}`
      : g.oppCalled
        ? `${oppName} has called a play. Your call!`
        : `Pick your ${g.onOffense ? 'play' : 'defense'}.`;
  if (running && coachDialog.open) coachDialog.close();
  if (tab === 'positions') renderPositionsTab();
  show('ph-game');
}

/** Flip toggle: mirrors every play card (and the play that gets called) to the other side of the field. */
let flipped = false;
function setFlip(on: boolean) {
  flipped = on;
  const b = $('ph-flip');
  b.setAttribute('aria-pressed', String(on));
  b.textContent = on ? '↔ Flipped' : '↔ Flip play';
}
$('ph-flip').onclick = () => {
  const keep = page;
  setFlip(!flipped);
  buildList(builtFor ? builtFor.endsWith(':true') : true);
  goToPage(keep);
};

function buildList(onOffense: boolean) {
  builtFor = `${view?.config.mode}:${onOffense}`;
  const width = fieldFor(view?.config.mode ?? '7v7').width;
  list.innerHTML = '';
  const book = onOffense ? pb().offense : pb().defense;
  const sets = callSets(onOffense);
  pages = sets.length;
  sets.forEach((set) => {
    const pg = document.createElement('div');
    pg.className = 'ph-page';
    for (const { play: base, tag, tagClass } of set.plays) {
      const play = flipped ? flipPlay(base, width) : base;
      const btn = document.createElement('button');
      btn.className = 'cs-card ph-card';
      btn.dataset.name = play.name;
      const cv = document.createElement('canvas');
      cv.width = 200;
      cv.height = 120;
      if ('type' in play) drawOffense(cv, play);
      else drawDefense(cv, play);
      const info = document.createElement('div');
      info.className = 'ph-card-info';
      info.innerHTML = '<i class="kind"></i><b></b>';
      const i = info.querySelector('i')!;
      i.classList.add(tagClass);
      i.textContent = tag;
      info.querySelector('b')!.textContent = play.name;
      btn.append(cv, info);
      const index = (book as (OffensivePlay | DefensivePlay)[]).indexOf(base);
      btn.onclick = () => call(flipped ? { custom: play } : { book: index });
      pg.append(btn);
    }
    list.append(pg);
  });
  page = 0;
  list.scrollTop = 0;
  syncArrows();
}

function call(choice: CallChoice) {
  if (!view || view.phase !== 'call') return;
  send({ k: 'call', play: choice });
  if (flipped) {
    setFlip(false);
    buildList(builtFor ? builtFor.endsWith(':true') : true);
  }
}

$('ph-kickoff-go').onclick = () => call({ kick: 'kickoff' });
$('ph-punt').onclick = () => call({ kick: 'punt' });
$('ph-fg').onclick = () => call({ kick: 'fieldgoal' });

function goToPage(i: number) {
  page = Math.max(0, Math.min(pages - 1, i));
  list.scrollTo({ top: page * list.clientHeight, behavior: 'smooth' });
  syncArrows();
}
function syncArrows() {
  $<HTMLButtonElement>('ph-up').disabled = page <= 0;
  $<HTMLButtonElement>('ph-down').disabled = page >= pages - 1;
}
list.addEventListener('scroll', () => {
  const i = Math.round(list.scrollTop / Math.max(1, list.clientHeight));
  if (i !== page && i >= 0 && i < pages) {
    page = i;
    syncArrows();
  }
});
$('ph-up').onclick = () => goToPage(page - 1);
$('ph-down').onclick = () => goToPage(page + 1);

// ---- game over

function renderOver(v: PhoneView) {
  const f = v.final!;
  $('ph-over-title').textContent = f.result === 'win' ? 'You win! 🏆' : f.result === 'tie' ? "It's a tie!" : `${v.opponent?.name ?? 'They'} win`;
  $('ph-over-score').textContent = `${v.name} ${f.you}  ·  ${v.opponent?.name ?? 'Them'} ${f.them}`;
  show('ph-over');
}

// ---------------------------------------------------------------- Coach's Call
// Draw your own play (offense) or defensive call and send it to the PC.

const coachDialog = $<HTMLDialogElement>('coach-call');
let coachTools: { off: ReturnType<typeof initDesigner>; def: ReturnType<typeof initDefDesigner> } | null = null;

function openCoachCall() {
  if (!view?.game || view.phase !== 'call') return;
  const onOffense = view.game.onOffense;
  $('cc-title').textContent = onOffense ? 'Draw your offense' : 'Draw your defense';
  $('cc-off').hidden = !onOffense;
  $('cc-def').hidden = onOffense;
  coachDialog.showModal();
  if (!coachTools) {
    coachTools = {
      off: initDesigner({ playbook: pb().offense, defense: () => pb().defense[0], run: (play) => callCoach(play), savedChanged: () => {}, theme: GAME_THEME }),
      def: initDefDesigner({ calls: pb().defense, offense: pb().offense, run: (play) => callCoach(play) }),
    };
  }
  coachTools.off.setMode(view.config.mode, pb().offense);
  coachTools.def.setBook(pb().defense, pb().offense);
  const base = pb().offense.find((p) => p.id === 'inside-run') ?? pb().offense[0];
  const d = toDiagram(base);
  d.lines = {};
  d.reads = [];
  delete d.motion;
  delete d.id;
  d.name = "Coach's Call";
  coachTools.off.diagram = d;
  window.dispatchEvent(new Event('resize')); // the canvases had no size while hidden
  coachTools.def.show();
  coachTools.off.redraw();
}

function callCoach(play: OffensivePlay | DefensivePlay) {
  coachDialog.close();
  call({ custom: JSON.parse(JSON.stringify(play)) });
}

for (const b of document.querySelectorAll<HTMLElement>('[data-coach]')) b.onclick = openCoachCall;
$('cc-close').onclick = () => coachDialog.close();
