/**
 * Browser test page for the play simulator. Bundled by `npm run build:web` into site/.
 */
import {
  COVERAGES_11,
  DEF_SLOTS,
  DEF_SLOTS_11,
  DEFENSIVE_FORMATIONS,
  DEFENSIVE_FORMATIONS_11,
  fieldFor,
  findOffense11,
  GameMode,
  inFormation11,
  OFFENSIVE_PLAYS_11,
  OFF_SLOTS_11,
  DEFENSIVE_PLAYS,
  DefenseLineup,
  findDefense,
  findFormation,
  findOffense,
  inFormation,
  makeDefense,
  makeOffense,
  OFF_SLOTS,
  OFFENSIVE_PLAYS,
  OffenseLineup,
  OffensivePlay,
  PlayResult,
  simulatePlay,
  STAT_KEYS,
  StatKey,
} from '../src/sim';
import { initDesigner } from './designer';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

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

// ---------------------------------------------------------------- controls

const offenseSel = $<HTMLSelectElement>('offense');
const formationSel = $<HTMLSelectElement>('formation');
const coverageSel = $<HTMLSelectElement>('coverage');
const seedInput = $<HTMLInputElement>('seed');

const option = (value: string, text: string) => Object.assign(document.createElement('option'), { value, textContent: text });
// Plays from the designer: the one being drawn ("draft") and the ones saved to My plays.
const DRAFT_ID = 'designer:draft';
const custom = new Map<string, OffensivePlay>();
const bookGroup = Object.assign(document.createElement('optgroup'), { label: 'Playbook' });
const mineGroup = Object.assign(document.createElement('optgroup'), { label: 'My plays' });
const draftGroup = Object.assign(document.createElement('optgroup'), { label: 'Play designer' });
for (const p of OFFENSIVE_PLAYS) bookGroup.append(option(p.id, p.name));
draftGroup.hidden = true;
offenseSel.append(bookGroup, mineGroup, draftGroup);
const getOffense = (id: string) => custom.get(id) ?? (mode === '11v11' ? findOffense11(id) : findOffense(id));

/** 7v7 or 11v11 (the mode picker at the top of the page). The play designer follows it. */
let mode: GameMode = '7v7';
const modeSel = $<HTMLSelectElement>('mode');

/** Fill the play lists for the current mode. */
function fillPlays() {
  bookGroup.replaceChildren(...(mode === '11v11' ? OFFENSIVE_PLAYS_11 : OFFENSIVE_PLAYS).map((p) => option(p.id, p.name)));
  formationSel.replaceChildren(option('', mode === '11v11' ? 'Base' : 'Coverage default'));
  for (const f of mode === '11v11' ? DEFENSIVE_FORMATIONS_11 : DEFENSIVE_FORMATIONS) formationSel.append(option(f.id, f.name));
  coverageSel.replaceChildren(...(mode === '11v11' ? COVERAGES_11 : DEFENSIVE_PLAYS).map((p) => option(p.id, p.name)));
  offenseSel.value = 'deep-shot';
  formationSel.value = 'press';
  coverageSel.value = 'blitz';
}
fillPlays();

// ---------------------------------------------------------------- player stats

let offense: OffenseLineup = makeOffense('HOME');
let defense: DefenseLineup = makeDefense('AWAY');
let defaults = { off: makeOffense('HOME'), def: makeDefense('AWAY') };

function buildTable(table: HTMLTableElement, lineup: Record<string, { stats: Record<StatKey, number>; position: string }>, base: typeof lineup, slots: readonly string[]) {
  table.innerHTML = '';
  const head = table.insertRow();
  head.append(Object.assign(document.createElement('th'), { textContent: '' }));
  for (const k of STAT_KEYS) head.append(Object.assign(document.createElement('th'), { textContent: STAT_LABELS[k] }));
  for (const slot of slots) {
    const row = table.insertRow();
    row.insertCell().textContent = slot;
    for (const k of STAT_KEYS) {
      const input = Object.assign(document.createElement('input'), { type: 'number', min: '0', max: '100', value: String(lineup[slot].stats[k]) });
      const mark = () => input.classList.toggle('changed', Number(input.value) !== base[slot].stats[k]);
      mark();
      input.oninput = () => {
        const v = Math.max(0, Math.min(100, Number(input.value) || 0));
        lineup[slot].stats[k] = v;
        mark();
      };
      row.insertCell().append(input);
    }
  }
}

function renderTables() {
  buildTable($('off-stats'), offense, defaults.off, mode === '11v11' ? OFF_SLOTS_11 : OFF_SLOTS);
  buildTable($('def-stats'), defense, defaults.def, mode === '11v11' ? DEF_SLOTS_11 : DEF_SLOTS);
}
renderTables();
const freshLineups = () => {
  offense = makeOffense('HOME', undefined, 0, 6, mode);
  defense = makeDefense('AWAY', undefined, 0, 6, mode);
  defaults = { off: makeOffense('HOME', undefined, 0, 6, mode), def: makeDefense('AWAY', undefined, 0, 6, mode) };
};
$('reset-stats').onclick = () => {
  freshLineups();
  renderTables();
};

// ---------------------------------------------------------------- simulation

function defensiveCall() {
  if (mode === '11v11') {
    const cov = COVERAGES_11.find((c) => c.id === coverageSel.value) ?? COVERAGES_11[0];
    return inFormation11(cov, DEFENSIVE_FORMATIONS_11.find((f) => f.id === (formationSel.value || 'base')) ?? DEFENSIVE_FORMATIONS_11[1]);
  }
  const coverage = findDefense(coverageSel.value);
  return formationSel.value ? inFormation(coverage, findFormation(formationSel.value)) : coverage;
}

function simulate(seed: number, record: boolean): PlayResult {
  return simulatePlay(offense, defense, getOffense(offenseSel.value), defensiveCall(), { seed, record, mode });
}

const describe = (r: PlayResult) => {
  const kind = r.kind === 'run' || r.kind === 'complete' ? `${r.kind === 'run' ? 'Run' : 'Complete'}, ${r.yards} yds` : r.kind === 'sack' ? `Sack, ${r.yards} yds` : r.kind[0].toUpperCase() + r.kind.slice(1);
  return kind + (r.touchdown ? ', TOUCHDOWN' : '');
};

// ---------------------------------------------------------------- replay

const canvas = $<HTMLCanvasElement>('field');
const g = canvas.getContext('2d')!;
let current: PlayResult | null = null;
let frame = 0;
let playing = false;
let acc = 0;
let last = 0;
let view = { minX: 0, minY: 0, s: 10 };

function load(result: PlayResult) {
  current = result;
  frame = 0;
  acc = 0;
  const xs = result.frames!.flatMap((f) => f.players.map((p) => p.x));
  const ys = result.frames!.flatMap((f) => f.players.map((p) => p.y));
  const minX = Math.floor(Math.min(...xs)) - 3;
  const maxX = Math.ceil(Math.max(...xs)) + 3;
  const minY = Math.max(0, Math.floor(Math.min(...ys)) - 3);
  const maxY = Math.min(fieldFor(mode).width, Math.ceil(Math.max(...ys)) + 3);
  const room = Math.min(1100, document.querySelector('.field-wrap')!.clientWidth || 1100);
  const s = Math.max(12, Math.min(room / (maxX - minX), 560 / (maxY - minY)));
  view = { minX, minY, s };
  canvas.width = Math.ceil((maxX - minX) * s);
  canvas.height = Math.ceil((maxY - minY) * s);
  $('result').textContent = '';
  draw();
}

function draw() {
  if (!current) return;
  const F = current.frames!;
  const f = F[Math.min(frame, F.length - 1)];
  const { minX, minY, s } = view;
  const X = (x: number) => (x - minX) * s;
  const Y = (y: number) => (y - minY) * s;
  g.clearRect(0, 0, canvas.width, canvas.height);
  // Yard lines every 5 yards.
  g.strokeStyle = 'rgba(255,255,255,.3)';
  g.lineWidth = 1;
  g.font = '11px sans-serif';
  for (let yl = Math.ceil(minX / 5) * 5; yl <= minX + canvas.width / s; yl += 5) {
    g.beginPath();
    g.moveTo(X(yl), 0);
    g.lineTo(X(yl), canvas.height);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,.6)';
    g.fillText(String(yl), X(yl) + 2, 12);
  }
  // Line of scrimmage.
  const los = F[0].players.find((p) => p.slot === 'C')!.x + 0.6;
  g.strokeStyle = '#4af';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(X(los), 0);
  g.lineTo(X(los), canvas.height);
  g.stroke();
  // Players (1 yard wide bodies).
  for (const p of f.players) {
    g.fillStyle = p.side === 'off' ? '#f4d03f' : '#e74c3c';
    g.beginPath();
    g.arc(X(p.x), Y(p.y), 0.5 * s, 0, Math.PI * 2);
    g.fill();
    if (p.engaged) {
      g.strokeStyle = '#fff';
      g.lineWidth = 2;
      g.stroke();
    }
    g.fillStyle = '#000';
    g.font = `bold ${Math.max(7, Math.round(s * 0.38))}px sans-serif`;
    g.textAlign = 'center';
    g.fillText(p.slot, X(p.x), Y(p.y) + Math.round(s * 0.14));
  }
  g.textAlign = 'left';
  // Ball, with its shadow on the ground.
  const b = f.ball;
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.beginPath();
  g.ellipse(X(b.x), Y(b.y), 5, 3, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#8b4513';
  g.beginPath();
  g.ellipse(X(b.x), Y(b.y) - b.z * 5, 6, 4, 0, 0, Math.PI * 2);
  g.fill();

  const done = frame >= F.length - 1;
  $('clock').textContent = `t = ${f.t.toFixed(2)}s`;
  $('log').textContent = current.events.filter((e) => e.t <= f.t + 1e-6).map((e) => `${e.t.toFixed(2)}s  ${e.text}`).join('\n');
  $('result').textContent = done ? describe(current) : '';
}

function tick(ts: number) {
  if (!playing || !current) return;
  acc += ((ts - last) / 1000) * Number($<HTMLSelectElement>('speed').value);
  last = ts;
  while (acc >= 0.05 && frame < current.frames!.length - 1) {
    acc -= 0.05;
    frame++;
  }
  draw();
  if (frame < current.frames!.length - 1) requestAnimationFrame(tick);
  else playing = false;
}

function play() {
  if (!current) return;
  if (frame >= current.frames!.length - 1) frame = 0;
  playing = true;
  last = performance.now();
  requestAnimationFrame(tick);
}

$('play').onclick = play;

// ---------------------------------------------------------------- 3D replay
// The 3D viewer only reads the recorded frames of the current play. It is loaded
// on first use so the 2D page stays fast.
$('view3d').onclick = async () => {
  if (!current) return;
  playing = false;
  const btn = $<HTMLButtonElement>('view3d');
  btn.disabled = true;
  try {
    const { open3DReplay } = await import('./replay3d');
    open3DReplay(current, describe, { mode });
  } catch (err) {
    alert(`Could not open the 3D view: ${(err as Error).message}`);
  } finally {
    btn.disabled = false;
  }
};
$('restart').onclick = () => {
  frame = 0;
  acc = 0;
  draw();
};

function runSeed(seed: number) {
  seedInput.value = String(seed);
  playing = false;
  load(simulate(seed, true));
  play();
}

$('run').onclick = () => runSeed(Math.max(1, Math.floor(Number(seedInput.value) || 1)));
$('dice').onclick = () => runSeed(1 + Math.floor(Math.random() * 999999));

// ---------------------------------------------------------------- 100-play batch

$('batch').onclick = () => {
  const start = 1 + Math.floor(Math.random() * 900000);
  const plays = Array.from({ length: 100 }, (_, i) => ({ seed: start + i, r: simulate(start + i, false) }));
  const n = plays.length;
  const pct = (k: number) => `${Math.round((k / n) * 100)}%`;
  const count = (f: (r: PlayResult) => boolean) => plays.filter((p) => f(p.r)).length;
  const fail = (r: PlayResult) => r.kind === 'incomplete' || r.kind === 'interception' || r.yards < 2;
  const boom = (r: PlayResult) => r.yards > 10;
  const avg = plays.reduce((a, p) => a + p.r.yards, 0) / n;
  const passes = count((r) => r.passAttempted);
  const stats: [string, string][] = [
    ['Avg yards', avg.toFixed(1)],
    ['Fail %', pct(count(fail))],
    ['Boom %', pct(count(boom))],
    ['Completion %', passes ? `${Math.round((count((r) => r.kind === 'complete') / passes) * 100)}%` : '-'],
    ['Sacks', pct(count((r) => r.kind === 'sack'))],
    ['Interceptions', pct(count((r) => r.kind === 'interception'))],
    ['Touchdowns', pct(count((r) => r.touchdown))],
  ];
  $('summary').innerHTML = stats.map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
  const list = $('plays');
  list.innerHTML = '';
  for (const p of plays) {
    const btn = document.createElement('button');
    btn.textContent = p.r.kind === 'sack' ? 'Sack' : p.r.kind === 'interception' ? 'INT' : p.r.kind === 'incomplete' ? 'Inc' : `${p.r.yards}`;
    btn.title = `Seed ${p.seed}: ${describe(p.r)}`;
    btn.className = p.r.kind === 'sack' ? 'sack' : boom(p.r) ? 'boom' : fail(p.r) ? 'fail' : '';
    btn.onclick = () => {
      list.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      runSeed(p.seed);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    list.append(btn);
  }
  $('batch-panel').hidden = false;
};

// ---------------------------------------------------------------- play designer

const designer = initDesigner({
  playbook: OFFENSIVE_PLAYS,
  defense: defensiveCall,
  run(play) {
    custom.set(DRAFT_ID, play);
    draftGroup.replaceChildren(option(DRAFT_ID, `✏ ${play.name}`));
    draftGroup.hidden = false;
    offenseSel.value = DRAFT_ID;
    runSeed(Math.max(1, Math.floor(Number(seedInput.value) || 1)));
    $('replay-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  savedChanged(plays) {
    const keep = offenseSel.value;
    for (const id of [...custom.keys()]) if (id.startsWith('mine:')) custom.delete(id);
    mineGroup.replaceChildren();
    for (const p of plays) {
      custom.set(`mine:${p.id}`, p);
      mineGroup.append(option(`mine:${p.id}`, p.name));
    }
    mineGroup.hidden = !plays.length;
    offenseSel.value = custom.has(keep) || (mode === '11v11' ? OFFENSIVE_PLAYS_11 : OFFENSIVE_PLAYS).some((p) => p.id === keep) ? keep : 'deep-shot';
  },
});
formationSel.addEventListener('change', designer.redraw);
coverageSel.addEventListener('change', designer.redraw);

modeSel.onchange = () => {
  mode = modeSel.value as GameMode;
  playing = false;
  fillPlays();
  freshLineups();
  renderTables();
  custom.delete(DRAFT_ID);
  draftGroup.replaceChildren();
  draftGroup.hidden = true;
  designer.setMode(mode, mode === '11v11' ? OFFENSIVE_PLAYS_11 : OFFENSIVE_PLAYS);
  $('batch-panel').hidden = true;
  runSeed(Math.max(1, Math.floor(Number(seedInput.value) || 1)));
};
$('dz-toggle').onclick = () => {
  const hide = !$('designer').classList.toggle('collapsed');
  $('dz-toggle').textContent = hide ? 'Hide' : 'Show';
};
(window as unknown as { fbDesigner: typeof designer }).fbDesigner = designer;

runSeed(1);
