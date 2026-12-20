/**
 * Head-To-Head, the phone side: join a room, pick a team name and colors, edit the roster,
 * call the coin toss and call (or draw) plays. Bundled into site/phone.html. Every screen is
 * drawn from the PhoneView the PC sends after each change (web/h2h.ts runs the game).
 */
import { DefensivePlay, OffensivePlay, Stats, STAT_KEYS, StatKey, toDiagram } from '../src/sim';
import { playbookFor } from '../src/game/playbook';
import { callSets, drawDefense, drawOffense } from './playcards';
import { CallChoice, PhoneToHost, PhoneView, RosterRow, TEAM_PALETTE } from './h2h-protocol';
import { openRelay } from './relay';
import { GAME_THEME, initDesigner } from './designer';
import { initDefDesigner } from './defdesigner';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type Screen = 'ph-msg' | 'ph-setup' | 'ph-roster' | 'ph-wait' | 'ph-toss' | 'ph-game' | 'ph-over';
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

const pb = playbookFor('7v7');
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
  document.documentElement.style.setProperty('--team', TEAM_PALETTE[v.color].css);
  document.documentElement.style.setProperty('--team-ink', TEAM_PALETTE[v.color].ink);
  if (v.phase === 'lobby') {
    if (v.stage === 'setup') return renderSetup(v, prev?.stage !== 'setup' || prev.phase !== 'lobby');
    if (v.stage === 'roster') {
      const fresh = prev?.stage !== 'roster' || prev.phase !== 'lobby';
      // Don't redraw the list under the player's thumb when only the other player changed.
      if (!fresh && screen === 'ph-roster') return;
      return renderRoster(v, fresh);
    }
    return renderWait(v);
  }
  if (v.phase === 'select') return message('Pick your characters on the TV.');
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
$('ph-join').onclick = () => {
  const name = $<HTMLInputElement>('ph-name').value.trim() || `Player ${view?.seat ?? 1}`;
  send({ k: 'team', name, color: pickedColor });
};
$<HTMLInputElement>('ph-name').onkeydown = (e) => {
  if (e.key === 'Enter') $('ph-join').click();
};

// ---- step 2: roster stats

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
const STEP = 5;
let roster: RosterRow[] = [];
let open = -1;

function renderRoster(v: PhoneView, fresh: boolean) {
  if (fresh) roster = v.roster.map((r) => ({ ...r, stats: { ...r.stats } }));
  teamBadge($('ph-roster-team'), v.name, v.color);
  const list = $('ph-roster-list');
  list.innerHTML = '';
  roster.forEach((row, i) => {
    const base = v.defaults[i]?.stats;
    const card = document.createElement('div');
    card.className = 'ph-player' + (i === open ? ' open' : '');
    const head = document.createElement('button');
    head.className = 'ph-player-head';
    const changed = base ? STAT_KEYS.filter((k) => row.stats[k] !== base[k]).length : 0;
    head.innerHTML = '<span class="ph-pos"></span><span class="ph-pname"></span><span class="ph-chg"></span><span class="ph-caret">▾</span>';
    head.querySelector('.ph-pos')!.textContent = `${row.off} / ${row.def}`;
    head.querySelector('.ph-pname')!.textContent = row.name;
    head.querySelector('.ph-chg')!.textContent = changed ? `${changed} changed` : '';
    head.onclick = () => {
      open = open === i ? -1 : i;
      renderRoster(view!, false);
    };
    card.append(head);
    if (i === open) {
      const grid = document.createElement('div');
      grid.className = 'ph-stats';
      for (const k of STAT_KEYS) grid.append(statRow(row.stats, k, base?.[k]));
      card.append(grid);
    }
    list.append(card);
  });
  show('ph-roster');
}

function statRow(stats: Stats, k: StatKey, base: number | undefined) {
  const line = document.createElement('div');
  line.className = 'ph-stat';
  const label = Object.assign(document.createElement('span'), { textContent: STAT_LABELS[k] });
  const minus = Object.assign(document.createElement('button'), { textContent: '−', className: 'ph-step' });
  const plus = Object.assign(document.createElement('button'), { textContent: '+', className: 'ph-step' });
  const input = Object.assign(document.createElement('input'), { type: 'number', inputMode: 'numeric', min: '0', max: '100', value: String(stats[k]) });
  const mark = () => input.classList.toggle('changed', base !== undefined && stats[k] !== base);
  const set = (n: number) => {
    stats[k] = Math.max(0, Math.min(100, Math.round(n)));
    input.value = String(stats[k]);
    mark();
  };
  minus.onclick = () => set(stats[k] - STEP);
  plus.onclick = () => set(stats[k] + STEP);
  input.onchange = () => set(Number(input.value) || 0);
  input.onblur = () => renderRoster(view!, false);
  mark();
  line.append(label, minus, input, plus);
  return line;
}

$('ph-reset').onclick = () => {
  if (!view) return;
  roster = view.defaults.map((r) => ({ ...r, stats: { ...r.stats } }));
  renderRoster(view, false);
};
$('ph-ready').onclick = () => send({ k: 'ready', stats: roster.map((r) => r.stats) });

function renderWait(v: PhoneView) {
  teamBadge($('ph-wait-team'), v.name, v.color);
  const o = v.opponent;
  $('ph-wait-text').textContent = !o
    ? 'You’re in! Waiting for the other player to scan the code…'
    : o.stage === 'ready'
      ? `${o.name} is ready too. Starting!`
      : `You’re ready! Waiting for ${o.stage === 'setup' ? 'the other player' : o.name}…`;
  show('ph-wait');
}
$('ph-unready').onclick = () => send({ k: 'unready' });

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

let tab: 'sheet' | 'tactics' = 'sheet';
for (const b of document.querySelectorAll<HTMLElement>('[data-tab]')) {
  b.onclick = () => {
    tab = b.dataset.tab as typeof tab;
    for (const t of document.querySelectorAll<HTMLElement>('[data-tab]')) t.classList.toggle('active', t === b);
    $('ph-sheet').hidden = tab !== 'sheet';
    $('ph-tactics').hidden = tab !== 'tactics';
  };
}

const list = $('ph-list');
/** Which side the cards were last built for, so a new state only rebuilds them when it changes. */
let builtFor: boolean | null = null;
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
  $('ph-sit').textContent = `${g.onOffense ? '🏈 Offense' : '🛡 Defense'} · ${g.situation}${g.last ? ` · Last: ${g.last}` : ''}`;
  if (builtFor !== g.onOffense || prev?.phase === 'lobby' || prev?.phase === 'toss') buildList(g.onOffense);

  const running = v.phase === 'running';
  $('ph-sheet').classList.toggle('locked', running);
  for (const c of list.querySelectorAll<HTMLElement>('.ph-card')) c.classList.toggle('picked', !running && !!g.called && c.dataset.name === g.called);
  const coach = document.querySelector<HTMLElement>('.ph-coach')!;
  coach.classList.toggle('picked', !running && !!g.called && !list.querySelector('.ph-card.picked'));
  $('ph-note').textContent = running
    ? '📺 Play in progress. Watch the TV!'
    : g.called
      ? `✔ ${g.called} called. ${g.oppCalled ? 'Snapping…' : `Waiting for ${oppName}…`}`
      : g.oppCalled
        ? `${oppName} has called a play. Your call!`
        : `Pick your ${g.onOffense ? 'play' : 'defense'}.`;
  if (running && coachDialog.open) coachDialog.close();
  show('ph-game');
}

function buildList(onOffense: boolean) {
  builtFor = onOffense;
  list.innerHTML = '';
  const book = onOffense ? pb.offense : pb.defense;
  const sets = callSets(onOffense);
  pages = sets.length;
  sets.forEach((set) => {
    const pg = document.createElement('div');
    pg.className = 'ph-page';
    for (const { play, tag, tagClass } of set.plays) {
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
      const index = (book as (OffensivePlay | DefensivePlay)[]).indexOf(play);
      btn.onclick = () => call({ book: index });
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
}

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
      off: initDesigner({ playbook: pb.offense, defense: () => pb.defense[0], run: (play) => callCoach(play), savedChanged: () => {}, theme: GAME_THEME }),
      def: initDefDesigner({ calls: pb.defense, offense: pb.offense, run: (play) => callCoach(play) }),
    };
  }
  const base = pb.offense.find((p) => p.id === 'inside-run') ?? pb.offense[0];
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
