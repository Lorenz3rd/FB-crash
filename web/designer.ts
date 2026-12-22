/**
 * Play designer: draw an offensive play on a vertical play card (offense going up),
 * then run it through the simulation. Drawings convert to the playbook's
 * OffensivePlay format (src/sim/designer.ts), so a saved play is a real playbook play.
 */
import {
  allowedLines,
  DefensivePlay,
  ALL_DEF_SLOTS,
  AnyOffSlot,
  diagramMode,
  fieldFor,
  formationMode,
  GameMode,
  offSlotsFor,
  DiagramLine,
  DROP_DX,
  dropDx,
  emptyDiagram,
  BODY,
  impliedBlockers,
  isLineman,
  LineKind,
  OffensivePlay,
  parsePlay,
  PlayDiagram,
  playType,
  diagramReadOrder,
  readStart,
  Spot,
  toDiagram,
  toPlay,
  toTypeScript,
  validate,
  blockCall,
  canMotion,
  carrierOf,
  lineStart,
  TOSS_DISTANCE,
  offMaxDx,
  DEF_MIN_DX,
} from '../src/sim';

type OffSlot = AnyOffSlot;

type Tool = 'move' | LineKind | 'motion' | 'read' | 'erase';

export interface DesignerHooks {
  /** Built-in playbook plays to start from. */
  playbook: OffensivePlay[];
  /** The defensive call currently picked on the page (shown faintly for reference). */
  defense: () => DefensivePlay;
  /** Run the drawn play in the simulator. */
  run: (play: OffensivePlay) => void;
  /** Saved plays changed (to refresh the offense dropdown). */
  savedChanged: (plays: OffensivePlay[]) => void;
  /** Colors for the field and players (default: the developer page's look). */
  theme?: Partial<DesignerTheme>;
}

export interface DesignerTheme {
  grassA: string;
  grassB: string;
  lines: string;
  los: string;
  /** Offense: body fill, ring and label. */
  off: { fill: string; ring: string; text: string };
  /** Defense (reference dots). */
  def: { fill: string; ring: string; text: string };
  /** Big glossy kid-friendly player tokens instead of true-size dots. */
  chunky?: boolean;
  /** Yards shown past the line of scrimmage (default 35). */
  deep?: number;
}

/**
 * A player token. The dev look is a plain dot; the game look (`chunky`) is a big glossy
 * button with a white rim and navy outline, like the exhibition's menus.
 */
/**
 * Height the field can use: from the top of the canvas to the bottom of the popup it sits in
 * (Coach's Call), so the field fills the window without scrolling. Outside a popup, most of the window.
 */
export function roomHeight(canvas: HTMLCanvasElement): number {
  const dlg = canvas.closest('dialog');
  const wrap = canvas.parentElement!;
  if (!dlg || !dlg.open) return Math.max(300, Math.min(640, window.innerHeight - 230));
  const pad = parseFloat(getComputedStyle(dlg).paddingBottom) || 0;
  const border = 14; // canvas border and ring
  return Math.max(220, dlg.getBoundingClientRect().bottom - wrap.getBoundingClientRect().top - pad - border - 6);
}

export function drawChip(g: CanvasRenderingContext2D, x: number, y: number, s: number, label: string, c: { fill: string; ring: string; text: string }, chunky: boolean) {
  g.textAlign = 'center';
  if (!chunky) {
    g.fillStyle = c.fill;
    g.strokeStyle = c.ring;
    g.lineWidth = Math.max(2, s * 0.14);
    g.beginPath();
    g.arc(x, y, s * 0.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = c.text;
    g.font = `bold ${Math.max(7, Math.round(s * 0.42))}px sans-serif`;
    g.fillText(label, x, y + s * 0.15);
    return;
  }
  // True size: bodies are one yard wide (BODY.width), outline included.
  const r = s * 0.5 - Math.max(1.5, s * 0.08);
  g.fillStyle = 'rgba(23,51,107,.28)'; // drop shadow
  g.beginPath();
  g.ellipse(x, y + r * 0.35, r, r * 0.9, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#17336b'; // navy outline
  g.beginPath();
  g.arc(x, y, r + Math.max(1.5, s * 0.08), 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff'; // white rim
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  const grad = g.createLinearGradient(x, y - r, x, y + r);
  grad.addColorStop(0, c.fill);
  grad.addColorStop(0.3, c.fill);
  grad.addColorStop(0.75, c.fill);
  grad.addColorStop(1, c.ring);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(x, y, r * 0.9, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,.7)'; // shine
  g.beginPath();
  g.ellipse(x - r * 0.25, y - r * 0.4, r * 0.35, r * 0.18, -0.4, 0, Math.PI * 2);
  g.fill();
  g.font = `700 ${Math.max(6, Math.round(r * (label.length > 2 ? 0.8 : 1.0)))}px Fredoka, 'Arial Rounded MT Bold', sans-serif`;
  g.textBaseline = 'middle';
  g.fillStyle = c.text;
  g.fillText(label, x, y + r * 0.08);
  g.textBaseline = 'alphabetic';
}

export const DEV_THEME: DesignerTheme = {
  grassA: '#3d8a3d',
  grassB: '#439443',
  lines: 'rgba(255,255,255,.35)',
  los: '#4af',
  off: { fill: '#f4d03f', ring: '#1b1b1b', text: '#000' },
  def: { fill: 'rgba(231,76,60,.55)', ring: 'transparent', text: 'rgba(0,0,0,.7)' },
};

/** Matches the exhibition's 3D view: its grass, line colors and team uniforms. */
export const GAME_THEME: DesignerTheme = {
  grassA: '#4cb84c',
  grassB: '#43a843',
  lines: 'rgba(255,255,255,.7)',
  los: '#3aa0ff',
  off: { fill: '#ffe14a', ring: '#ffb000', text: '#17336b' },
  def: { fill: '#ff6b5e', ring: '#c8322e', text: '#17336b' },
  chunky: true,
  deep: 20,
};

const SAVED_KEY = 'fbcrash.myPlays';
const DRAFT_KEY = 'fbcrash.designerDraft';

// Visible part of the field: 10 yards of backfield to 35 yards downfield, sideline to sideline.
const VIEW_DEFAULT = { back: -10, deep: 35 };

const COLORS = {
  route: '#ffffff',
  run: '#ffb020',
  block: '#ff7a7a',
  motion: '#c9a0ff',
  implied: 'rgba(255,255,255,.45)',
  read: '#e8443a',
};

/** Saved plays and the draft are kept apart for each game mode. */
const keyFor = (key: string, mode: GameMode) => (mode === '11v11' ? `${key}.11v11` : key);

export function loadSaved(mode: GameMode = '7v7'): OffensivePlay[] {
  try {
    const raw = JSON.parse(localStorage.getItem(keyFor(SAVED_KEY, mode)) ?? '[]');
    return Array.isArray(raw) ? raw.flatMap((p) => { try { return [parsePlay(p)]; } catch { return []; } }) : [];
  } catch {
    return [];
  }
}

function storeSaved(plays: OffensivePlay[], mode: GameMode) {
  localStorage.setItem(keyFor(SAVED_KEY, mode), JSON.stringify(plays));
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** Ramer-Douglas-Peucker: keep the corners of a freehand stroke, drop the wobble. */
function simplify(pts: Spot[], tol: number): Spot[] {
  if (pts.length < 3) return pts;
  const a = pts[0];
  const b = pts[pts.length - 1];
  let idx = -1;
  let best = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const vx = b.dx - a.dx;
    const vy = b.y - a.y;
    const l = Math.hypot(vx, vy);
    const d = l < 1e-6 ? Math.hypot(p.dx - a.dx, p.y - a.y) : Math.abs(vx * (a.y - p.y) - (a.dx - p.dx) * vy) / l;
    if (d > best) {
      best = d;
      idx = i;
    }
  }
  if (best <= tol) return [a, b];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
}

const snap = (n: number) => Math.round(n * 2) / 2;

export function initDesigner(hooks: DesignerHooks) {
  const canvas = $<HTMLCanvasElement>('dz-field');
  const g = canvas.getContext('2d')!;
  const nameInput = $<HTMLInputElement>('dz-name');
  const dropSel = $<HTMLSelectElement>('dz-drop');
  const readInput = $<HTMLInputElement>('dz-readstart');
  const exchangeSel = $<HTMLSelectElement>('dz-exchange');
  const startSel = $<HTMLSelectElement>('dz-start');
  const statusEl = $('dz-status');
  const hintEl = $('dz-hint');
  const showDef = $<HTMLInputElement>('dz-showdef');

  let playbook = hooks.playbook;
  /** The page's game mode, from its playbook. Diagrams of the other mode aren't loaded. */
  let mode: GameMode = formationMode(playbook[0].formation);
  let diagram: PlayDiagram = loadDraft() ?? toDiagram(playbook[0]);
  const F = () => fieldFor(diagramMode(diagram));
  const slots = () => offSlotsFor(diagramMode(diagram));
  let tool: Tool = 'route';
  const undo: string[] = [];
  let s = 14; // pixels per yard
  const th: DesignerTheme = { ...DEV_THEME, ...hooks.theme };
  const VIEW = { back: VIEW_DEFAULT.back, deep: th.deep ?? VIEW_DEFAULT.deep };
  let saved = loadSaved(mode);

  function loadDraft(): PlayDiagram | null {
    try {
      const d = JSON.parse(localStorage.getItem(keyFor(DRAFT_KEY, mode)) ?? 'null');
      return d && d.formation && d.lines && diagramMode(d) === mode ? d : null;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- coordinates
  const SX = (y: number) => y * s;
  const SY = (dx: number) => (VIEW.deep - dx) * s;
  const toField = (ev: PointerEvent): Spot => {
    const r = canvas.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * canvas.width;
    const py = ((ev.clientY - r.top) / r.height) * canvas.height;
    return { dx: VIEW.deep - py / s, y: px / s };
  };

  function resize() {
    const room = canvas.parentElement!.clientWidth || 600;
    s = Math.max(7, Math.min(room / F().width, roomHeight(canvas) / (VIEW.deep - VIEW.back)));
    canvas.width = Math.round(F().width * s);
    canvas.height = Math.round((VIEW.deep - VIEW.back) * s);
    draw();
  }

  // ---------------------------------------------------------------- state changes
  function commit(change: () => void) {
    undo.push(JSON.stringify(diagram));
    if (undo.length > 100) undo.shift();
    change();
    changed();
  }

  function changed() {
    localStorage.setItem(keyFor(DRAFT_KEY, mode), JSON.stringify(diagram));
    nameInput.value = diagram.name;
    dropSel.value = String(diagram.drop);
    if (![...dropSel.options].some((o) => o.value === dropSel.value)) {
      dropSel.append(new Option(`${-diagram.drop} yards`, String(diagram.drop)));
      dropSel.value = String(diagram.drop);
    }
    readInput.value = diagram.readStart === null ? '' : String(diagram.readStart);
    const pass = playType(diagram) === 'pass';
    dropSel.disabled = readInput.disabled = !pass;
    exchangeSel.disabled = pass;
    exchangeSel.value = diagram.toss === undefined ? 'auto' : diagram.toss ? 'toss' : 'handoff';
    readInput.placeholder = pass ? `auto (${readStart(diagram)}s)` : '';
    draw();
    renderStatus();
  }

  function renderStatus() {
    const problems = validate(diagram);
    const run = playType(diagram) === 'run';
    const lines: string[] = [];
    if (problems.length) {
      statusEl.className = 'dz-status bad';
      statusEl.innerHTML = problems.map((p) => `<div>⚠ ${p}</div>`).join('');
      $<HTMLButtonElement>('dz-run').disabled = true;
      $<HTMLButtonElement>('dz-save').disabled = true;
      return;
    }
    $<HTMLButtonElement>('dz-run').disabled = false;
    $<HTMLButtonElement>('dz-save').disabled = false;
    const play = toPlay(diagram);
    if (run) {
      const c = carrierOf(diagram)!;
      const take = c === 'QB' ? 'keeps the ball from the snap and' : play.toss ? "catches the QB's toss and" : 'takes the handoff and';
      lines.push(`<b>Run play.</b> ${c === 'RB' ? 'The back' : c} ${take} hits the line at ${play.runLaneY} (middle of the field is ${F().center}).`);
      if (play.toss) lines.push(`Toss: the run line stays more than ${TOSS_DISTANCE} yards from the QB, so he pitches it.`);
      if (play.pullers) lines.push(`Pulling: ${play.pullers.join(', ')}.`);
      const decoys = Object.keys(play.routes ?? {});
      if (decoys.length) lines.push(`Decoy routes: ${decoys.join(', ')}.`);
    } else {
      lines.push(`<b>Pass play.</b> Reads: ${diagramReadOrder(diagram).map((s, i) => `${i + 1}. ${s}`).join(', ')}.`);
      lines.push(`QB drops to ${-dropDx(diagram)} yards and starts reading at ${readStart(diagram)}s.`);
    }
    const blockers = impliedBlockers(diagram);
    const angled = Object.entries(play.angleBlocks ?? {}).map(([k, v]) => `${k} ${v}`);
    lines.push(`Blocking: ${blockers.join(', ')}${angled.length && run ? ` (angled: ${angled.join(', ')})` : ''}.`);
    if (diagram.motion) lines.push(`Motion: ${diagram.motion.slot} goes in motion; the ball is snapped as he gets to the end of it.`);
    statusEl.className = 'dz-status';
    statusEl.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  }

  // ---------------------------------------------------------------- drawing
  function arrowHead(from: [number, number], to: [number, number], color: string, size: number) {
    const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(to[0], to[1]);
    g.lineTo(to[0] - size * Math.cos(ang - 0.45), to[1] - size * Math.sin(ang - 0.45));
    g.lineTo(to[0] - size * Math.cos(ang + 0.45), to[1] - size * Math.sin(ang + 0.45));
    g.closePath();
    g.fill();
  }

  function blockBar(from: [number, number], to: [number, number], color: string, size: number) {
    const ang = Math.atan2(to[1] - from[1], to[0] - from[0]) + Math.PI / 2;
    g.strokeStyle = color;
    g.beginPath();
    g.moveTo(to[0] - size * Math.cos(ang), to[1] - size * Math.sin(ang));
    g.lineTo(to[0] + size * Math.cos(ang), to[1] + size * Math.sin(ang));
    g.stroke();
  }

  function drawLine(start: Spot, line: { kind: LineKind | 'motion'; pts: Spot[] }, color: string, dashed = false) {
    const pts: [number, number][] = [start, ...line.pts].map((p) => [SX(p.y), SY(p.dx)]);
    g.strokeStyle = color;
    g.lineWidth = line.kind === 'run' ? Math.max(3, s * 0.28) : Math.max(2, s * 0.16);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.setLineDash(dashed ? [s * 0.5, s * 0.35] : []);
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.stroke();
    g.setLineDash([]);
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    if (line.kind === 'block') blockBar(a, b, color, s * 0.55);
    else if (line.kind === 'motion') {
      // Where the motion ends: a faint ring, which his other line starts from.
      g.strokeStyle = color;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(b[0], b[1], s * 0.6, 0, Math.PI * 2);
      g.stroke();
    }
    else arrowHead(a, b, color, s * 0.75);
  }

  function draw() {
    const W = canvas.width;
    const H = canvas.height;
    g.clearRect(0, 0, W, H);
    // Turf stripes every 5 yards.
    for (let dx = VIEW.back; dx < VIEW.deep; dx += 5) {
      g.fillStyle = Math.round((dx - VIEW.back) / 5) % 2 ? th.grassA : th.grassB;
      g.fillRect(0, SY(dx + 5), W, 5 * s);
    }
    g.strokeStyle = th.lines;
    g.lineWidth = 1;
    g.font = `${Math.max(10, Math.round(s * 0.8))}px sans-serif`;
    g.fillStyle = 'rgba(255,255,255,.55)';
    for (let dx = VIEW.back; dx <= VIEW.deep; dx += 5) {
      g.beginPath();
      g.moveTo(0, SY(dx));
      g.lineTo(W, SY(dx));
      g.stroke();
      if (dx > 0) {
        g.fillText(`+${dx}`, 4, SY(dx) - 3);
        g.fillText(`+${dx}`, W - g.measureText(`+${dx}`).width - 4, SY(dx) - 3);
      }
    }
    // Hash marks every yard.
    for (let dx = VIEW.back; dx <= VIEW.deep; dx++) {
      for (const y of [F().center - 4, F().center + 4]) {
        g.beginPath();
        g.moveTo(SX(y) - s * 0.3, SY(dx));
        g.lineTo(SX(y) + s * 0.3, SY(dx));
        g.stroke();
      }
    }
    // Line of scrimmage.
    g.strokeStyle = th.los;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, SY(0));
    g.lineTo(W, SY(0));
    g.stroke();

    // Defense for reference.
    if (showDef.checked) {
      const def = hooks.defense();
      g.font = `bold ${Math.max(8, Math.round(s * 0.42))}px sans-serif`;
      g.textAlign = 'center';
      for (const slot of ALL_DEF_SLOTS) {
        const a = def.alignment[slot];
        if (!a) continue;
        const y = a.over ? diagram.formation[a.over]?.y ?? F().center : a.y ?? F().center;
        const p = { dx: Math.max(DEF_MIN_DX, a.dx), y };
        g.fillStyle = th.def.fill;
        g.strokeStyle = th.def.ring;
        g.lineWidth = Math.max(1.5, s * 0.12);
        g.globalAlpha = 0.75;
        g.beginPath();
        g.arc(SX(p.y), SY(p.dx), s * 0.5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.globalAlpha = 1;
        g.fillStyle = th.def.text;
        g.fillText(slot, SX(p.y), SY(p.dx) + s * 0.15);
      }
    }

    // Lines.
    const blockers = new Set(impliedBlockers(diagram));
    if (diagram.motion) drawLine(diagram.formation[diagram.motion.slot], { kind: 'motion', pts: diagram.motion.pts }, COLORS.motion, true);
    for (const slot of slots()) {
      const line = diagram.lines[slot];
      const start = lineStart(diagram, slot);
      if (line) {
        const decoy = line.kind === 'route' && playType(diagram) === 'run';
        drawLine(start, line, COLORS[line.kind], decoy);
      } else if (blockers.has(slot)) {
        // Blocks by default: a short faint block mark.
        drawLine(start, { kind: 'block', pts: [{ dx: start.dx + 1.2, y: start.y }] }, COLORS.implied);
      }
    }
    if (stroke) drawLine(stroke.raw[0], { kind: stroke.kind, pts: stroke.pts }, COLORS[stroke.kind], stroke.kind === 'motion');

    // Players.
    g.textAlign = 'center';
    for (const slot of slots()) {
      const p = diagram.formation[slot];
      drawChip(g, SX(p.y), SY(p.dx), s, slot, th.off, !!th.chunky);
    }
    // QB drop spot on pass plays.
    if (playType(diagram) === 'pass' && !validate(diagram).some((m) => m.includes('route'))) {
      const qb = diagram.formation.QB;
      const y = SY(dropDx(diagram));
      g.strokeStyle = 'rgba(255,255,255,.6)';
      g.lineWidth = 1.5;
      g.setLineDash([3, 3]);
      g.beginPath();
      g.moveTo(SX(qb.y), SY(qb.dx) + s * 0.5);
      g.lineTo(SX(qb.y), y);
      g.stroke();
      g.setLineDash([]);
      g.beginPath();
      g.moveTo(SX(qb.y) - s * 0.5, y);
      g.lineTo(SX(qb.y) + s * 0.5, y);
      g.stroke();
    }
    // Read numbers.
    if (playType(diagram) === 'pass') {
      diagramReadOrder(diagram).forEach((slot, i) => {
        const p = diagram.formation[slot];
        const cx = SX(p.y) + s * 0.7;
        const cy = SY(p.dx) - s * 0.7;
        const listed = diagram.reads.includes(slot);
        g.fillStyle = listed ? COLORS.read : 'rgba(120,120,120,.9)';
        g.beginPath();
        g.arc(cx, cy, s * 0.4, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#fff';
        g.font = `bold ${Math.max(8, Math.round(s * 0.5))}px sans-serif`;
        g.fillText(String(i + 1), cx, cy + s * 0.18);
      });
    }
    g.textAlign = 'left';
    // Play name, for screenshots.
    g.fillStyle = 'rgba(0,0,0,.45)';
    g.font = `bold ${Math.max(12, Math.round(s * 1))}px sans-serif`;
    const title = diagram.name || 'New Play';
    const tw = g.measureText(title).width;
    g.fillRect(W / 2 - tw / 2 - 8, H - s * 1.6 - 4, tw + 16, s * 1.4);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.fillText(title, W / 2, H - s * 0.65);
    g.textAlign = 'left';
  }

  // ---------------------------------------------------------------- pointer input
  let stroke: { slot: OffSlot; kind: LineKind | 'motion'; pts: Spot[]; raw: Spot[] } | null = null;
  let dragging: { slot: OffSlot; from: Spot; orig: Spot; snapshot: string } | null = null;

  const playerAt = (p: Spot, reach = 1.3): OffSlot | null => {
    let best: OffSlot | null = null;
    let bd = reach;
    for (const slot of slots()) {
      const f = diagram.formation[slot];
      const d = Math.hypot(f.dx - p.dx, f.y - p.y);
      if (d < bd) {
        bd = d;
        best = slot;
      }
    }
    return best;
  };

  const hint = (text: string, bad = false) => {
    hintEl.textContent = text;
    hintEl.classList.toggle('bad', bad);
  };

  const TOOL_HINTS: Record<Tool, string> = {
    move: 'Drag players to set the formation. Their lines move with them.',
    route: 'Press on a back or receiver and drag out his route. Corners stay sharp.',
    run: 'Press on the running back, a receiver or the QB and drag his path through the line. This makes the play a run: the back or receiver takes the handoff, the QB keeps it.',
    motion: 'Press on the back or a receiver and drag where he moves before the snap (behind the line). The ball is snapped as he gets to the end; his route, run or block starts from there.',
    block: 'Press on a blocker and drag to the defender he should block. On a run he goes to the end of the line, blocks the defender nearest it and drives him the way the arrow points. A lineman arrow that drops back and runs along the line is a pull.',
    read: 'Click receivers in the order the QB reads them: 1st, 2nd, 3rd. Click again to take a number off.',
    erase: 'Click a player to erase his line (and his motion).',
  };

  canvas.addEventListener('pointerdown', (ev) => {
    const at = toField(ev);
    // A motion man can also be picked up at the end of his motion.
    const m = diagram.motion;
    const mEnd = m ? m.pts[m.pts.length - 1] : null;
    const slot = playerAt(at) ?? (m && mEnd && Math.hypot(mEnd.dx - at.dx, mEnd.y - at.y) < 1.3 ? m.slot : null);
    if (!slot) return;
    ev.preventDefault();
    if (tool === 'move') {
      dragging = { slot, from: at, orig: { ...diagram.formation[slot] }, snapshot: JSON.stringify(diagram) };
      canvas.setPointerCapture(ev.pointerId);
      return;
    }
    if (tool === 'erase') {
      const moving = diagram.motion?.slot === slot;
      if (!diagram.lines[slot] && !moving) return hint(`${slot} has no line to erase.`);
      commit(() => {
        delete diagram.lines[slot];
        if (moving) delete diagram.motion;
        diagram.reads = diagram.reads.filter((r) => r !== slot);
      });
      return hint(`Erased ${slot}'s line.`);
    }
    if (tool === 'read') {
      if (diagram.lines[slot]?.kind !== 'route' || playType(diagram) === 'run') {
        return hint(playType(diagram) === 'run' ? 'Reads are for pass plays. Erase the run line first.' : `${slot} isn't running a route. Draw one first.`, true);
      }
      commit(() => {
        if (diagram.reads.includes(slot)) diagram.reads = diagram.reads.filter((r) => r !== slot);
        else diagram.reads = [...diagramReadOrder(diagram).filter((r) => diagram.reads.includes(r)), slot];
      });
      return hint(`Read order: ${diagramReadOrder(diagram).join(', ')}.`);
    }
    if (tool === 'motion') {
      if (!canMotion(slot)) return hint('Only the back or a receiver can go in motion.', true);
      stroke = { slot, kind: 'motion', pts: [], raw: [{ ...diagram.formation[slot] }] };
      canvas.setPointerCapture(ev.pointerId);
      return;
    }
    if (!allowedLines(slot).includes(tool)) {
      const why =
        slot === 'QB'
          ? 'The QB can only get a run line (a QB run). On pass plays set his drop with QB drop on the right.'
          : tool === 'run'
            ? 'Only the back or a receiver can carry the ball on a run.'
            : `${isLineman(slot) ? 'Linemen' : slot} can only block.`;
      return hint(why, true);
    }
    // His line starts where his motion ends, if he's in motion.
    stroke = { slot, kind: tool, pts: [], raw: [{ ...lineStart(diagram, slot) }] };
    canvas.setPointerCapture(ev.pointerId);
  });

  canvas.addEventListener('pointermove', (ev) => {
    const at = toField(ev);
    if (dragging) {
      const f = diagram.formation[dragging.slot];
      const nx = Math.min(offMaxDx(dragging.slot), snap(Math.max(VIEW.back + 1, dragging.orig.dx + at.dx - dragging.from.dx)));
      const ny = snap(Math.min(F().width - 1, Math.max(1, dragging.orig.y + at.y - dragging.from.y)));
      const ddx = nx - f.dx;
      const ddy = ny - f.y;
      if (!ddx && !ddy) return;
      f.dx = nx;
      f.y = ny;
      // The player's line comes with him.
      const line = diagram.lines[dragging.slot];
      const motionPts = diagram.motion?.slot === dragging.slot ? diagram.motion.pts : [];
      for (const p of [...(line?.pts ?? []), ...motionPts]) {
        p.dx += ddx;
        p.y = Math.min(F().width - 0.5, Math.max(0.5, p.y + ddy));
      }
      draw();
      return;
    }
    if (stroke) {
      const p = { dx: Math.min(VIEW.deep, Math.max(VIEW.back, at.dx)), y: Math.min(F().width - 0.5, Math.max(0.5, at.y)) };
      const last = stroke.raw[stroke.raw.length - 1];
      if (Math.hypot(p.dx - last.dx, p.y - last.y) < 0.25) return;
      stroke.raw.push(p);
      stroke.pts = stroke.raw.slice(1);
      draw();
      return;
    }
    const over = playerAt(at);
    canvas.style.cursor = over ? (tool === 'move' ? 'grab' : 'crosshair') : 'default';
  });

  const finishPointer = () => {
    if (dragging) {
      const d = dragging;
      dragging = null;
      if (d.snapshot !== JSON.stringify(diagram)) {
        undo.push(d.snapshot);
        changed();
      }
      return;
    }
    if (!stroke) return;
    const st = stroke;
    stroke = null;
    const total = st.raw.reduce((acc, p, i) => (i ? acc + Math.hypot(p.dx - st.raw[i - 1].dx, p.y - st.raw[i - 1].y) : 0), 0);
    if (total < 1) {
      draw();
      return hint('Press on the player and drag to draw his line.');
    }
    let pts = simplify(st.raw, 0.6).slice(1).map((p) => ({ dx: snap(p.dx), y: snap(p.y) }));
    // Drop points that snapped onto the one before.
    pts = pts.filter((p, i) => {
      const prev = i ? pts[i - 1] : st.raw[0];
      return Math.hypot(p.dx - prev.dx, p.y - prev.y) > 0.4;
    });
    if (!pts.length) return draw();
    if (st.kind === 'motion') {
      // Motion stays behind the line; it replaces anyone else's motion (one man in motion at a time).
      const mpts = pts.map((p) => ({ dx: Math.min(-1, p.dx), y: p.y }));
      commit(() => {
        const old = diagram.motion?.slot === st.slot ? diagram.motion.pts[diagram.motion.pts.length - 1] : diagram.formation[st.slot];
        diagram.motion = { slot: st.slot, pts: mpts };
        // His drawn line moves to start from the new end of his motion.
        const end = mpts[mpts.length - 1];
        const line = diagram.lines[st.slot];
        if (line) for (const p of line.pts) {
          p.dx += end.dx - old.dx;
          p.y = Math.min(F().width - 0.5, Math.max(0.5, p.y + end.y - old.y));
        }
      });
      return hint(`${st.slot} goes in motion. The ball is snapped as he gets to the end of it.`);
    }
    const kind = st.kind;
    commit(() => {
      // A new run line replaces any other ball carrier's path; drawing on anyone replaces his old line.
      if (kind === 'run') for (const o of slots()) if (o !== st.slot && diagram.lines[o]?.kind === 'run') delete diagram.lines[o];
      diagram.lines[st.slot] = { kind, pts };
      if (kind === 'run') delete diagram.toss; // a new run line: handoff or toss comes from where it goes
      if (kind !== 'route') diagram.reads = diagram.reads.filter((r) => r !== st.slot);
    });
    if (kind === 'block') {
      const call = blockCall(lineStart(diagram, st.slot), pts);
      const run = playType(diagram) === 'run';
      hint(
        call === 'pull'
          ? run && isLineman(st.slot) ? `${st.slot} pulls to the hole.` : `${st.slot} blocks (pulls only happen on run plays, by linemen).`
          : run
            ? `${st.slot} blocks the defender nearest the end of his arrow and drives him ${call === 'straight' ? 'straight ahead' : `to his ${call}`}.`
            : `${st.slot} blocks (in pass protection he picks up the nearest rusher).`,
      );
    } else if (kind === 'run') {
      const p = toPlay(diagram);
      hint(`Run play: ${st.slot} ${st.slot === 'QB' ? 'keeps it' : p.toss ? 'catches a toss' : 'takes the handoff'} and hits the line at ${p.runLaneY ?? '?'}.`);
    } else {
      hint(`${st.slot} route drawn.`);
    }
  };
  canvas.addEventListener('pointerup', finishPointer);
  canvas.addEventListener('pointercancel', finishPointer);

  // ---------------------------------------------------------------- controls
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => {
    b.onclick = () => {
      tool = b.dataset.tool as Tool;
      document.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('active', x === b));
      hint(TOOL_HINTS[tool]);
    };
  });

  nameInput.oninput = () => {
    diagram.name = nameInput.value;
    localStorage.setItem(keyFor(DRAFT_KEY, mode), JSON.stringify(diagram));
    draw();
  };
  dropSel.onchange = () => commit(() => (diagram.drop = dropSel.value === 'auto' ? 'auto' : Number(dropSel.value)));
  exchangeSel.onchange = () =>
    commit(() => {
      if (exchangeSel.value === 'auto') delete diagram.toss;
      else diagram.toss = exchangeSel.value === 'toss';
    });
  readInput.onchange = () =>
    commit(() => {
      const v = Number(readInput.value);
      diagram.readStart = readInput.value.trim() === '' || !Number.isFinite(v) ? null : Math.min(3, Math.max(0.3, v));
    });
  showDef.onchange = draw;

  $('dz-undo').onclick = () => {
    const prev = undo.pop();
    if (!prev) return hint('Nothing to undo.');
    diagram = JSON.parse(prev);
    changed();
  };
  $('dz-clear').onclick = () =>
    commit(() => {
      diagram.lines = {};
      diagram.reads = [];
      delete diagram.motion;
    });

  function refreshStartList() {
    startSel.innerHTML = '';
    startSel.append(new Option('Start from…', ''));
    startSel.append(new Option('Blank (default formation)', 'blank'));
    const book = document.createElement('optgroup');
    book.label = 'Playbook';
    for (const p of playbook) book.append(new Option(p.name, `book:${p.id}`));
    startSel.append(book);
    if (saved.length) {
      const mine = document.createElement('optgroup');
      mine.label = 'My plays';
      for (const p of saved) mine.append(new Option(p.name, `mine:${p.id}`));
      startSel.append(mine);
    }
  }
  startSel.onchange = () => {
    const v = startSel.value;
    startSel.value = '';
    if (!v) return;
    commit(() => {
      if (v === 'blank') diagram = emptyDiagram('New Play', mode);
      else {
        const [src, id] = v.split(/:(.*)/);
        const play = (src === 'book' ? playbook : saved).find((p) => p.id === id);
        if (play) {
          diagram = toDiagram(play);
          // Editing a playbook play makes a new play unless it is saved under its own name.
          if (src === 'book') {
            diagram.name = `${play.name} (edit)`;
            delete diagram.id;
          }
        }
      }
    });
    hint('Loaded. Draw over any line to change it.');
  };

  $('dz-run').onclick = () => {
    if (validate(diagram).length) return;
    hooks.run(toPlay(diagram));
  };

  $('dz-save').onclick = () => {
    if (validate(diagram).length) return;
    const play = toPlay(diagram);
    const i = saved.findIndex((p) => p.id === play.id);
    if (i >= 0 && !confirm(`Replace your saved play "${saved[i].name}"?`)) return;
    if (i >= 0) saved[i] = play;
    else saved.push(play);
    diagram.id = play.id;
    storeSaved(saved, mode);
    refreshStartList();
    hooks.savedChanged(saved);
    hint(`Saved "${play.name}" to My plays. It's in the Offense list now.`);
  };

  $('dz-delete').onclick = () => {
    const play = toPlay(diagram);
    const i = saved.findIndex((p) => p.id === play.id);
    if (i < 0) return hint("This play isn't in My plays.", true);
    if (!confirm(`Delete "${saved[i].name}" from My plays?`)) return;
    saved.splice(i, 1);
    storeSaved(saved, mode);
    refreshStartList();
    hooks.savedChanged(saved);
    hint('Deleted.');
  };

  // Export / import dialog.
  const dialog = $<HTMLDialogElement>('dz-dialog');
  const text = $<HTMLTextAreaElement>('dz-text');
  $('dz-export').onclick = () => {
    if (validate(diagram).length) return hint('Fix the problems listed before exporting.', true);
    const play = toPlay(diagram);
    $('dz-dialog-title').textContent = 'Export play';
    $('dz-dialog-help').textContent =
      'Copy this and send it along with a screenshot. It is the exact play data, ready to paste into the playbook (src/sim/plays.ts).';
    text.value = toTypeScript(play) + '\n\n// JSON (for Import):\n' + JSON.stringify(play);
    text.readOnly = true;
    $('dz-import-go').hidden = true;
    dialog.showModal();
    text.select();
  };
  $('dz-import').onclick = () => {
    $('dz-dialog-title').textContent = 'Import play';
    $('dz-dialog-help').textContent = 'Paste a play\'s JSON (the line after "// JSON" in an export).';
    text.value = '';
    text.readOnly = false;
    $('dz-import-go').hidden = false;
    dialog.showModal();
  };
  $('dz-import-go').onclick = () => {
    try {
      const raw = text.value.includes('// JSON') ? text.value.split(/\/\/ JSON[^\n]*\n/)[1] : text.value;
      const play = parsePlay(JSON.parse(raw));
      if (formationMode(play.formation) !== mode) throw new Error(`that is a ${formationMode(play.formation)} play and the designer is in ${mode}.`);
      commit(() => (diagram = toDiagram(play)));
      dialog.close();
      hint(`Imported "${play.name}".`);
    } catch (err) {
      alert(`Couldn't read that play: ${(err as Error).message}`);
    }
  };
  $('dz-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(text.value);
      $('dz-copy').textContent = 'Copied';
      setTimeout(() => ($('dz-copy').textContent = 'Copy'), 1500);
    } catch {
      text.select();
    }
  };
  $('dz-close').onclick = () => dialog.close();

  // Drop choices.
  dropSel.innerHTML = '';
  dropSel.append(new Option('Auto', 'auto'));
  for (const [k, v] of Object.entries(DROP_DX)) dropSel.append(new Option(`${k[0].toUpperCase()}${k.slice(1)} (${-v} yds)`, String(v)));

  window.addEventListener('resize', resize);
  refreshStartList();
  hooks.savedChanged(saved);
  hint(TOOL_HINTS[tool]);
  changed();
  resize();

  return {
    redraw: draw,
    /** Switch the designer to 7v7 or 11v11 with that mode's playbook (each mode keeps its own saved plays). */
    setMode(m: GameMode, book: OffensivePlay[]) {
      playbook = book;
      if (m === mode) return refreshStartList();
      mode = m;
      saved = loadSaved(mode);
      undo.length = 0;
      diagram = loadDraft() ?? toDiagram(playbook[0]);
      refreshStartList();
      hooks.savedChanged(saved);
      changed();
      resize();
    },
    /** For tests and debugging. */
    get diagram() {
      return clone(diagram);
    },
    set diagram(d: PlayDiagram) {
      diagram = clone(d);
      changed();
    },
  };
}
