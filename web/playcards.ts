/**
 * Mini play-card diagrams and the play-call sets, shared by the exhibition game (web/game.ts)
 * and the Head-To-Head phone controller (web/phone.ts).
 */
import { ALL_DEF_SLOTS, ALL_OFF_SLOTS, AnyDefSlot, DefensivePlay, fieldFor, GameMode, KickResult, OffensivePlay, PlayResult } from '../src/sim';
import { defenseFormation, OFFENSE_KIND_LABEL, offenseKind, playbookFor } from '../src/game/playbook';

let mode: GameMode = '7v7';
const field = () => fieldFor(mode);
const pb = () => playbookFor(mode);

/** Draw cards for this game mode's field. */
export function setCardMode(m: GameMode) {
  mode = m;
  syncDiag();
}

// Mini play diagrams: offense moves up the card, the line of scrimmage is a third of the way up.
const DIAG = { w: 200, h: 120, los: 80, s: 4.6, x0: (200 - 40 * 4.6) / 2 };
/** Scale the diagrams so the full width of the current field fits the card. */
function syncDiag() {
  DIAG.s = (DIAG.w - 16) / field().width;
  DIAG.x0 = 8;
}
const dx2y = (dx: number) => DIAG.los - dx * DIAG.s;
const y2x = (y: number) => DIAG.x0 + y * DIAG.s;

function diagBase(cv: HTMLCanvasElement) {
  const g = cv.getContext('2d')!;
  g.fillStyle = '#4fbf45';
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

export function drawOffense(cv: HTMLCanvasElement, play: OffensivePlay) {
  const g = diagBase(cv);
  const start: Record<string, { dx: number; y: number }> = { ...play.formation };
  if (play.motion) {
    const from = play.formation[play.motion.slot]!;
    arrow(g, [from, ...play.motion.path].map((p) => [y2x(p.y), dx2y(p.dx)]), '#c9e7ff', 1.3, [3, 3]);
    start[play.motion.slot] = play.motion.path[play.motion.path.length - 1];
  }
  for (const [slot, route] of Object.entries(play.routes ?? {})) {
    if (play.type === 'run' && slot === (play.carrier ?? 'RB')) continue;
    const s = start[slot];
    const F = field();
    const inward = s.y < F.center ? 1 : -1;
    const pts: [number, number][] = [[y2x(s.y), dx2y(s.dx)], ...route!.map((r): [number, number] => [y2x(Math.max(0, Math.min(F.width, s.y + inward * r.in))), clampY(dx2y(r.dx))])];
    arrow(g, pts, play.type === 'run' ? 'rgba(255,255,255,.55)' : '#fff', 1.6, play.type === 'run' ? [4, 3] : []);
  }
  if (play.type === 'run') {
    const carrier = play.carrier ?? 'RB';
    const s = start[carrier];
    const via = play.rbPath ?? [];
    const lane = play.runLaneY ?? field().center;
    const pts: [number, number][] = [[y2x(s.y), dx2y(s.dx)], ...via.map((p): [number, number] => [y2x(p.y), dx2y(p.dx)]), [y2x(lane), dx2y(0.5)], [y2x(lane), dx2y(5)]];
    arrow(g, pts, '#ffb020', 2.6);
  }
  for (const slot of ALL_OFF_SLOTS) {
    const p = play.formation[slot];
    if (!p) continue;
    g.fillStyle = slot === 'QB' ? '#ffe680' : '#f4d03f';
    g.beginPath();
    g.arc(y2x(p.y), dx2y(p.dx), 3.6, 0, Math.PI * 2);
    g.fill();
  }
}

// Offensive spots the defense lines up over (the usual spread look).
const OVER_Y_7: Record<string, number> = { X: 6, Z: 34, RB: 21.8, QB: 20 };
const OVER_Y_11: Record<string, number> = { X: 6, Z: 49, Y: 16, TE: 34.7, RB: 29.3, QB: 27.5 };
/** Faint offense drawn behind a defensive call: [y, dx] for each player. */
const OFF_DOTS_7 = [[6, -0.6], [34, -0.6], [17.6, -0.6], [20, -0.6], [22.4, -0.6], [20, -4.5], [21.8, -5]];
const OFF_DOTS_11 = [[6, -0.6], [49, -0.6], [16, -1.8], [34.7, -0.6], [22.7, -0.6], [25.1, -0.6], [27.5, -0.6], [29.9, -0.6], [32.3, -0.6], [27.5, -4.5], [29.3, -5]];

export function drawDefense(cv: HTMLCanvasElement, play: DefensivePlay) {
  const g = diagBase(cv);
  const OVER_Y = mode === '11v11' ? OVER_Y_11 : OVER_Y_7;
  const center = field().center;
  const slots = ALL_DEF_SLOTS.filter((s) => play.alignment[s]);
  const spot = (slot: AnyDefSlot) => {
    const a = play.alignment[slot]!;
    return { dx: a.dx, y: a.y ?? OVER_Y[a.over ?? 'QB'] ?? center };
  };
  // Zones first, underneath everything.
  for (const slot of slots) {
    const a = play.assignments[slot]!;
    if (a.kind !== 'zone') continue;
    g.fillStyle = a.deep ? 'rgba(80,150,255,.35)' : 'rgba(255,220,80,.32)';
    g.beginPath();
    g.ellipse(y2x(a.y), clampY(dx2y(a.dx)), a.radius * DIAG.s * 0.75, Math.min(a.radius, 6) * DIAG.s * 0.55, 0, 0, Math.PI * 2);
    g.fill();
    const s = spot(slot);
    arrow(g, [[y2x(s.y), dx2y(s.dx)], [y2x(a.y), clampY(dx2y(a.dx))]], 'rgba(255,255,255,.6)', 1.1, [3, 3]);
  }
  for (const slot of slots) {
    const a = play.assignments[slot]!;
    const s = spot(slot);
    if (a.kind === 'rush') arrow(g, [[y2x(s.y), dx2y(s.dx)], [y2x(s.y + (center - s.y) * 0.5), dx2y(-3.5)]], '#ff6b6b', 2);
    if (a.kind === 'man') {
      const t = OVER_Y[a.target] ?? center;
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
  for (const [y, dx] of mode === '11v11' ? OFF_DOTS_11 : OFF_DOTS_7) {
    g.beginPath();
    g.arc(y2x(y), dx2y(dx), 3, 0, Math.PI * 2);
    g.fill();
  }
  g.font = 'bold 9px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const slot of slots) {
    const s = spot(slot);
    g.fillStyle = '#e74c3c';
    g.beginPath();
    g.arc(y2x(s.y), dx2y(s.dx), 4.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(slot === 'S' ? 'S' : slot[0], y2x(s.y), dx2y(s.dx) + 0.5);
  }
}

syncDiag();

/** One line for the end of a play, e.g. "Run, 6 yds". */
export function describe(r: PlayResult | KickResult) {
  if ('kickT' in r) return describeKick(r);
  const kind = r.kind === 'run' || r.kind === 'complete' ? `${r.kind === 'run' ? 'Run' : 'Complete'}, ${r.yards} yds` : r.kind === 'sack' ? `Sack, ${r.yards} yds` : r.kind[0].toUpperCase() + r.kind.slice(1);
  return kind + (r.touchdown ? ', TOUCHDOWN' : '');
}

/** One line for the end of a kick, e.g. "Punt, 41 yds, returned 6". */
function describeKick(r: KickResult) {
  if (r.kind === 'fieldgoal') return `${r.distance}-yard field goal: ${r.outcome === 'good' ? 'GOOD' : r.outcome}`;
  const how = { returned: `returned ${r.returnYards}`, touchback: 'touchback', fairCatch: 'fair catch', downed: 'downed', outOfBounds: 'out of bounds' }[r.outcome as string];
  return `${r.kind === 'punt' ? 'Punt' : 'Kickoff'}, ${r.distance} yds, ${how}${r.touchdown ? ', TOUCHDOWN' : ''}`;
}

export interface CallSet {
  name: string;
  plays: { play: OffensivePlay | DefensivePlay; tag: string; tagClass: string }[];
}

export function callSets(onOffense: boolean): CallSet[] {
  if (onOffense) {
    return pb().offenseSets.map((set, i) => ({
      name: `Set ${i + 1}`,
      plays: set.map((play) => {
        const k = offenseKind(play);
        return { play, tag: OFFENSE_KIND_LABEL[k], tagClass: k };
      }),
    }));
  }
  return pb().defenseSets.map((s) => ({ name: s.coverage, plays: s.plays.map((play) => ({ play, tag: defenseFormation(play), tagClass: 'formation' })) }));
}
