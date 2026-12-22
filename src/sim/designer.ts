import { OffensivePlay, readOrder, RoutePoint, Spot } from './plays';
import { AnyOffSlot, FieldSpec, fieldFor, GameMode, OFF_SLOTS as OFF_SLOTS_7, OFF_SLOTS_11, OL_SLOTS } from './types';

type OffSlot = AnyOffSlot;

/** 7v7 or 11v11: an 11v11 formation has tackles. */
export const formationMode = (formation: Partial<Record<AnyOffSlot, Spot>>): GameMode => (formation.LT ? '11v11' : '7v7');
export const offSlotsFor = (mode: GameMode): readonly OffSlot[] => (mode === '11v11' ? OFF_SLOTS_11 : OFF_SLOTS_7);
export const diagramMode = (d: { formation: Partial<Record<AnyOffSlot, Spot>> }) => formationMode(d.formation);
const slotsOf = (d: { formation: Partial<Record<AnyOffSlot, Spot>> }) => offSlotsFor(formationMode(d.formation));
const fieldOf = (d: { formation: Partial<Record<AnyOffSlot, Spot>> }): FieldSpec => fieldFor(formationMode(d.formation));

/**
 * Play designer model: an offensive play as it is drawn on a whiteboard. Each player
 * lines up somewhere and has at most one line:
 *
 *  - `route`: a pass route (RB, X, Z)
 *  - `run`: the ball carrier's path (RB only; makes the play a run)
 *  - `block`: a blocking arrow (anyone but the QB). On run plays its direction is the
 *    block's angle; a lineman's arrow that drops behind the line and runs along it is a pull.
 *
 * The QB's reads are an ordered list of route runners. `toPlay` turns a diagram into the
 * same OffensivePlay data the playbook uses, and `toDiagram` turns any playbook play back
 * into a diagram, so drawn plays and built-in plays are interchangeable.
 *
 * All spots use the playbook's coordinates: `dx` from the line of scrimmage (negative =
 * backfield) and absolute `y` across the field (40 wide in 7v7, 55 in 11v11). Diagrams with
 * tackles (LT, RT) are 11v11 plays; the rest are 7v7.
 */

export type LineKind = 'route' | 'run' | 'block';

export interface DiagramLine {
  kind: LineKind;
  /** Points after the player's starting spot, in order. */
  pts: Spot[];
  /** Filled in from the playbook's block calls (pullers / angleBlocks), not drawn by hand. */
  auto?: boolean;
}

/** QB drop: 'auto' (set by the first read's route) or the spot he sets up at (dx from the line). */
export type DropDepth = 'auto' | number;

export interface PlayDiagram {
  /** Kept when editing a playbook play so it saves under the same id. */
  id?: string;
  name: string;
  description?: string;
  formation: Record<OffSlot, Spot>;
  lines: Partial<Record<OffSlot, DiagramLine>>;
  /** QB read order (first read first). Only route runners count. */
  reads: OffSlot[];
  drop: DropDepth;
  /** Seconds after the snap the QB starts his reads; null = worked out from the first read's route. */
  readStart: number | null;
  /** Run plays: a set handoff spot, kept from a playbook play (not drawn; the sim picks one otherwise). */
  handoff?: Spot;
  /** Run plays: QB tosses the ball instead of handing off. Left out = decided by the drawing (see isToss). */
  toss?: boolean;
  /** Pre-snap motion: one player jogs through these spots before the snap. His other line starts where it ends. */
  motion?: { slot: OffSlot; pts: Spot[] };
}

/** Where a player's route, run or block line starts: the end of his motion, or where he lines up. */
export function lineStart(d: PlayDiagram, slot: OffSlot): Spot {
  const m = d.motion;
  return m && m.slot === slot && m.pts.length ? m.pts[m.pts.length - 1] : d.formation[slot];
}

/** Run plays: who carries the ball (the player with the run line). */
export function carrierOf(d: PlayDiagram): OffSlot | null {
  return slotsOf(d).find((s) => d.lines[s]?.kind === 'run') ?? null;
}

/** How far (yards) the ball carrier's run line can pass from the QB and still be a handoff. Farther = a toss. */
export const TOSS_DISTANCE = 3.5;

/**
 * Run plays: does the QB toss it? Yes when the carrier's run line never comes within
 * TOSS_DISTANCE of where the QB lines up (behind the line), unless the diagram says otherwise.
 */
export function isToss(d: PlayDiagram): boolean {
  const c = carrierOf(d);
  if (!c || c === 'QB') return false; // a QB run: he already has it
  if (d.toss !== undefined) return d.toss;
  return closestToQb(d, c) > TOSS_DISTANCE;
}

/** Closest the carrier's run line (behind the line of scrimmage) comes to the QB's spot. */
export function closestToQb(d: PlayDiagram, c: OffSlot): number {
  const qb = d.formation.QB;
  let prev = lineStart(d, c);
  let best = Infinity;
  for (const p of d.lines[c]!.pts) {
    for (let k = 0; k <= 20; k++) {
      const q = { dx: prev.dx + ((p.dx - prev.dx) * k) / 20, y: prev.y + ((p.y - prev.y) * k) / 20 };
      if (q.dx > 0) break;
      best = Math.min(best, Math.hypot(q.dx - qb.dx, q.y - qb.y));
    }
    if (p.dx > 0) break;
    prev = p;
  }
  return best;
}

/** Players who can go in motion. */
export const canMotion = (slot: OffSlot) => slot === 'RB' || slot === 'X' || slot === 'Z' || slot === 'Y' || slot === 'TE';

export const LINEMEN: readonly OffSlot[] = OL_SLOTS;
export const isLineman = (s: OffSlot) => LINEMEN.includes(s);

/** Which kinds of line each player can have. */
export function allowedLines(slot: OffSlot): LineKind[] {
  if (slot === 'QB') return ['run']; // a QB run: he keeps it and runs
  if (isLineman(slot)) return ['block'];
  // The back and the receivers can run a route, block, or take a handoff.
  return ['route', 'run', 'block'];
}

export const DROP_DX = { quick: -5.5, medium: -6.5, deep: -7.5 } as const;

/** The starting formation for a new drawing: 3-man line, two wide receivers, QB in the gun, back offset. */
export function defaultFormation(mode: GameMode = '7v7'): Record<OffSlot, Spot> {
  if (mode === '11v11') {
    const c = fieldFor('11v11').center;
    const w = fieldFor('11v11').width;
    return {
      QB: { dx: -4.5, y: c },
      RB: { dx: -5, y: c + 1.8 },
      C: { dx: -0.5, y: c },
      LG: { dx: -0.75, y: c - 2.4 },
      RG: { dx: -0.75, y: c + 2.4 },
      LT: { dx: -0.75, y: c - 4.8 },
      RT: { dx: -0.75, y: c + 4.8 },
      TE: { dx: -0.75, y: c + 7.2 },
      X: { dx: -0.75, y: 6 },
      Z: { dx: -0.75, y: w - 6 },
      Y: { dx: -1.8, y: 16 },
    };
  }
  return {
    QB: { dx: -4.5, y: 20 },
    RB: { dx: -5, y: 21.8 },
    C: { dx: -0.5, y: 20 },
    LG: { dx: -0.75, y: 17.6 },
    RG: { dx: -0.75, y: 22.4 },
    X: { dx: -0.75, y: 6 },
    Z: { dx: -0.75, y: 34 },
  } as Record<OffSlot, Spot>;
}

export function emptyDiagram(name = 'New Play', mode: GameMode = '7v7'): PlayDiagram {
  return { name, formation: defaultFormation(mode), lines: {}, reads: [], drop: 'auto', readStart: null };
}

const r1 = (n: number) => Math.round(n * 10) / 10 + 0; // + 0 turns -0 into 0
/** Formation depth to the nearest 0.05 yd, so the quarter-yard neutral zone (-0.75) survives a round trip. */
const rDx = (n: number) => Math.round(n * 20) / 20 + 0;

/** Players who block on this diagram even without drawing an arrow. */
export function impliedBlockers(d: PlayDiagram): OffSlot[] {
  const run = playType(d) === 'run';
  return slotsOf(d).filter((s) => {
    if (s === 'QB') return false;
    const line = d.lines[s];
    if (line) return line.kind === 'block';
    if (isLineman(s)) return true;
    // Without a line, backs and receivers block (the back on a pass play stays in to protect).
    return !(run && s === carrierOf(d));
  });
}

export const playType = (d: PlayDiagram): 'run' | 'pass' => (carrierOf(d) ? 'run' : 'pass');

/** Route runners, in the order the QB will read them. */
export function diagramReadOrder(d: PlayDiagram): OffSlot[] {
  const runners = slotsOf(d).filter((s) => d.lines[s]?.kind === 'route' && s !== carrierOf(d));
  const listed = d.reads.filter((s) => runners.includes(s));
  return [...listed, ...runners.filter((s) => !listed.includes(s))];
}

/** Problems that keep the diagram from being a playable play (empty = good to go). */
export function validate(d: PlayDiagram): string[] {
  const out: string[] = [];
  const run = playType(d) === 'run';
  const OFF_SLOTS = slotsOf(d);
  const FIELD = fieldOf(d);
  for (const s of OFF_SLOTS) {
    const f = d.formation[s];
    if (f.dx > -0.5) out.push(`${s} has to line up behind the line of scrimmage.`);
    if (f.y < 1 || f.y > FIELD.width - 1) out.push(`${s} is lined up out of bounds.`);
    const line = d.lines[s];
    if (line && !allowedLines(s).includes(line.kind)) out.push(`${s} can't have a ${line.kind} line.`);
    if (line && !line.pts.length) out.push(`${s}'s ${line.kind} line has no points.`);
  }
  for (let i = 0; i < OFF_SLOTS.length; i++)
    for (let j = i + 1; j < OFF_SLOTS.length; j++) {
      const a = d.formation[OFF_SLOTS[i]];
      const b = d.formation[OFF_SLOTS[j]];
      // The QB can tuck in right behind the center (under center).
      const pair = [OFF_SLOTS[i], OFF_SLOTS[j]].sort().join();
      const min = pair === 'C,QB' ? 0.5 : 0.95;
      if (Math.hypot(a.dx - b.dx, a.y - b.y) < min) out.push(`${OFF_SLOTS[i]} and ${OFF_SLOTS[j]} are lined up on top of each other.`);
    }
  if (OFF_SLOTS.filter((s) => d.lines[s]?.kind === 'run').length > 1) out.push('Only one player can carry the ball.');
  if (d.motion) {
    const m = d.motion;
    if (!canMotion(m.slot)) out.push(`${m.slot} can't go in motion (only the back and receivers).`);
    if (!m.pts.length) out.push(`${m.slot}'s motion has no points.`);
    if (m.pts.some((p) => p.dx > -0.5)) out.push('Motion has to stay behind the line of scrimmage.');
  }
  if (run) {
    const c = carrierOf(d)!;
    if (laneCrossing(lineStart(d, c), d.lines[c]!.pts) === null) out.push(`${c === 'RB' ? 'The back' : c}'s run line has to reach the line of scrimmage.`);
  } else if (!diagramReadOrder(d).length) {
    out.push('Draw at least one pass route, or a run line for the back.');
  }
  return out;
}

/** Where the path first reaches the line of scrimmage (dx = 0), or null if it never does. */
function laneCrossing(start: Spot, pts: Spot[]): number | null {
  let prev = start;
  for (const p of pts) {
    if (p.dx >= 0) {
      if (prev.dx >= 0) return prev.y;
      const f = (0 - prev.dx) / (p.dx - prev.dx);
      return prev.y + (p.y - prev.y) * f;
    }
    prev = p;
  }
  return null;
}

/** Path length until the first real change of direction (>25 degrees), or the whole path. */
function lengthToFirstBreak(start: Spot, pts: Spot[]): number {
  let len = 0;
  let prev = start;
  let dir: [number, number] | null = null;
  for (const p of pts) {
    const v: [number, number] = [p.dx - prev.dx, p.y - prev.y];
    const l = Math.hypot(v[0], v[1]);
    if (l < 1e-6) continue;
    const u: [number, number] = [v[0] / l, v[1] / l];
    if (dir && dir[0] * u[0] + dir[1] * u[1] < Math.cos((25 * Math.PI) / 180)) return len;
    dir = u;
    len += l;
    prev = p;
  }
  return len;
}

/** Drop depth: picked, or set by how deep the first read's route goes. */
export function dropDx(d: PlayDiagram): number {
  if (d.drop !== 'auto') return d.drop;
  const first = diagramReadOrder(d)[0];
  const depth = first ? Math.max(...d.lines[first]!.pts.map((p) => p.dx)) : 0;
  return depth < 7 ? DROP_DX.quick : depth < 13 ? DROP_DX.medium : DROP_DX.deep;
}

/** When the QB starts reading: as the first read makes his break (about 7.5 yd/s off the line). */
export function readStart(d: PlayDiagram): number {
  if (d.readStart !== null) return d.readStart;
  const first = diagramReadOrder(d)[0];
  if (!first) return 1;
  const l = lengthToFirstBreak(lineStart(d, first), d.lines[first]!.pts);
  return r1(Math.min(2, Math.max(0.5, 0.2 + l / 7.5)));
}

/** Which way a block arrow drives: straight, angled left (toward X) or right (toward Z), or a pull. */
export function blockCall(start: Spot, pts: Spot[]): 'straight' | 'left' | 'right' | 'pull' {
  const end = pts[pts.length - 1];
  const deepest = Math.min(...pts.map((p) => p.dx));
  const lateral = Math.max(...pts.map((p) => Math.abs(p.y - start.y)));
  if (deepest < start.dx - 0.8 && lateral > 2.5) return 'pull';
  const dy = end.y - start.y;
  const dx = end.dx - start.dx;
  if (Math.abs(dy) >= 0.8 && Math.abs(dy) >= 0.5 * Math.abs(dx)) return dy < 0 ? 'left' : 'right';
  return 'straight';
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'designed-play';

/** Turn a drawing into playbook data the simulation runs. */
export function toPlay(d: PlayDiagram): OffensivePlay {
  const type = playType(d);
  const OFF_SLOTS = slotsOf(d);
  const FIELD = fieldOf(d);
  const formation = Object.fromEntries(OFF_SLOTS.map((s) => [s, { dx: rDx(d.formation[s].dx), y: r1(d.formation[s].y) }])) as Record<OffSlot, Spot> as OffensivePlay['formation'];
  const play: OffensivePlay = {
    id: d.id || slugify(d.name),
    name: d.name.trim() || 'Designed Play',
    description: d.description?.trim() || describe(d),
    type,
    formation,
  };

  const routes: Partial<Record<OffSlot, RoutePoint[]>> = {};
  for (const s of OFF_SLOTS) {
    const line = d.lines[s];
    if (line?.kind !== 'route') continue;
    // (A motion man's route is measured from where his motion ends.)
    const start = lineStart(d, s);
    // "in" is toward the middle of the field, so the same route mirrors for either side.
    const inward = start.y <= FIELD.center ? 1 : -1;
    routes[s] = line.pts.map((p) => ({ dx: r1(p.dx), in: r1((p.y - start.y) * inward) }));
  }
  if (Object.keys(routes).length) play.routes = routes;

  if (type === 'pass') {
    // Every route runner gets a read number: the marked ones first, in the order marked.
    play.reads = Object.fromEntries(diagramReadOrder(d).map((s, i) => [s, i + 1]));
    play.dropDx = dropDx(d);
    play.readStart = readStart(d);
  } else {
    const carrier = carrierOf(d)!;
    const rb = d.lines[carrier]!;
    const start = lineStart(d, carrier);
    if (carrier !== 'RB') play.carrier = carrier;
    play.runLaneY = r1(laneCrossing(start, rb.pts) ?? FIELD.center);
    // Spots the back runs through in the backfield before heading for the hole.
    const behind: Spot[] = [];
    for (const p of rb.pts) {
      if (p.dx > -1.5) break;
      behind.push({ dx: r1(p.dx), y: r1(p.y) });
    }
    // He runs through those, then heads for the hole; the QB meets him on the way (the
    // sim's default handoff, timed so the back hits the hole at speed).
    if (behind.length) play.rbPath = behind;
    if (isToss(d)) play.toss = true;
    else if (d.handoff) play.handoff = { ...d.handoff };
    else if (carrier !== 'RB' && carrier !== 'QB') {
      // A receiver takes it as he comes past the QB: hand off where his path passes closest to him.
      const qb = formation.QB;
      let best: Spot | null = null;
      let bd = Infinity;
      let prev = start;
      for (const p of rb.pts) {
        for (let k = 0; k <= 10; k++) {
          const q = { dx: prev.dx + ((p.dx - prev.dx) * k) / 10, y: prev.y + ((p.y - prev.y) * k) / 10 };
          if (q.dx > -0.8) continue;
          const dd = Math.hypot(q.dx - qb.dx, q.y - qb.y);
          if (dd < bd) {
            bd = dd;
            best = q;
          }
        }
        prev = p;
      }
      if (best) play.handoff = { dx: r1(best.dx), y: r1(best.y) };
    }
  }

  const angleBlocks: Partial<Record<OffSlot, 'left' | 'right'>> = {};
  const pullers: OffSlot[] = [];
  const blockPaths: Partial<Record<OffSlot, Spot[]>> = {};
  for (const s of OFF_SLOTS) {
    const line = d.lines[s];
    if (line?.kind !== 'block') continue;
    // The block is run as drawn: to the end of the line, blocking anyone in the way, then
    // finding a man there (on passes, a rusher) and driving him the way the line points.
    // (A short straight-ahead mark, the default, keeps the plain drive block on the nearest man.)
    const from = lineStart(d, s);
    const call = blockCall(from, line.pts);
    const last = line.pts[line.pts.length - 1];
    const plain = line.pts.length === 1 && call === 'straight' && last && Math.hypot(last.dx - from.dx, last.y - from.y) < 2.5;
    if (line.pts.length && !plain && !line.auto) blockPaths[s] = line.pts.map((p) => ({ dx: r1(p.dx), y: r1(p.y) }));
    if (call === 'pull') {
      if (isLineman(s) && type === 'run') pullers.push(s);
    } else if (call !== 'straight') angleBlocks[s] = call;
  }
  if (pullers.length) play.pullers = pullers;
  if (Object.keys(angleBlocks).length) play.angleBlocks = angleBlocks;
  if (Object.keys(blockPaths).length) play.blockPaths = blockPaths;
  if (d.motion?.pts.length) play.motion = { slot: d.motion.slot, path: d.motion.pts.map((p) => ({ dx: r1(p.dx), y: r1(p.y) })) };
  return play;
}

/** A plain-English summary of the drawing, used when no description is given. */
export function describe(d: PlayDiagram): string {
  const parts: string[] = [];
  if (playType(d) === 'run') {
    const c = carrierOf(d)!;
    const mid = fieldOf(d).center;
    const lane = laneCrossing(lineStart(d, c), d.lines[c]!.pts) ?? mid;
    const who = c === 'RB' ? 'the back' : c === 'QB' ? 'the QB keeps it and' : c;
    parts.push(`Run: ${isToss(d) ? `QB tosses it to ${who}, who` : who} hits the line at ${lane < mid - 2 ? 'the left side' : lane > mid + 2 ? 'the right side' : 'the middle'}.`);
  } else {
    parts.push(`Pass: QB reads ${diagramReadOrder(d).join(', then ')}.`);
  }
  const blockers = impliedBlockers(d).filter((s) => !isLineman(s));
  if (blockers.length) parts.push(`${blockers.join(' and ')} ${blockers.length > 1 ? 'block' : 'blocks'}.`);
  if (d.motion) parts.push(`${d.motion.slot} goes in motion.`);
  return parts.join(' ');
}

/** Draw any playbook play as a diagram (for editing a built-in play, or loading an exported one). */
export function toDiagram(play: OffensivePlay): PlayDiagram {
  const OFF_SLOTS = slotsOf(play);
  const FIELD = fieldOf(play);
  const formation = Object.fromEntries(OFF_SLOTS.map((s) => [s, { ...play.formation[s] }])) as Record<OffSlot, Spot>;
  const lines: Partial<Record<OffSlot, DiagramLine>> = {};
  const run = play.type === 'run';
  const carrier = (play.carrier ?? 'RB') as OffSlot;
  const motion = play.motion?.path.length ? { slot: play.motion.slot as OffSlot, pts: play.motion.path.map((p) => ({ ...p })) } : undefined;
  const startOf = (s: OffSlot) => (motion && motion.slot === s ? motion.pts[motion.pts.length - 1] : formation[s]);
  for (const s of OFF_SLOTS) {
    const route = play.routes?.[s];
    if (!route || (run && s === carrier)) continue;
    const start = startOf(s);
    const inward = start.y <= FIELD.center ? 1 : -1;
    lines[s] = { kind: 'route', pts: route.map((r) => ({ dx: r.dx, y: start.y + inward * r.in })) };
  }
  if (run) {
    const lane = play.runLaneY ?? FIELD.center;
    const pts: Spot[] = [...(play.rbPath ?? []), { dx: 0, y: lane }, { dx: 3, y: lane }].map((p) => ({ ...p }));
    lines[carrier] = { kind: 'run', pts };
  }
  const draft: PlayDiagram = { id: play.id, handoff: play.handoff, name: play.name, description: play.description, formation, lines, reads: [], drop: 'auto', readStart: null };
  if (motion) draft.motion = motion;
  if (run) draft.toss = !!play.toss;
  // A receiver's handoff spot is worked out from his path, so it isn't kept as a set spot.
  if (run && carrier !== 'RB') delete draft.handoff;
  for (const s of impliedBlockers(draft)) {
    if (lines[s]) continue;
    const st = startOf(s);
    const angle = play.angleBlocks?.[s];
    const drawn = play.blockPaths?.[s];
    if (drawn?.length) {
      lines[s] = { kind: 'block', pts: drawn.map((p) => ({ ...p })) };
    } else if (run && play.pullers?.includes(s)) {
      const lane = play.runLaneY ?? FIELD.center;
      lines[s] = { kind: 'block', auto: true, pts: [{ dx: -2, y: st.y + Math.sign(lane - st.y) * 1.5 }, { dx: -2, y: lane }, { dx: 1, y: lane }] };
    } else if (angle) {
      lines[s] = { kind: 'block', auto: true, pts: [{ dx: st.dx + 2, y: st.y + (angle === 'left' ? -2 : 2) }] };
    } else {
      lines[s] = { kind: 'block', pts: [{ dx: st.dx + 2, y: st.y }] };
    }
  }
  const out: PlayDiagram = { ...draft, lines };
  if (!run) {
    out.reads = readOrder(play) as OffSlot[];
    out.drop = play.dropDx ?? 'auto';
    out.readStart = play.readStart ?? null;
  }
  // Keep the description only if it was written by hand.
  if (out.description === describe(out)) delete out.description;
  return out;
}

/** The play as TypeScript, ready to paste into OFFENSIVE_PLAYS in src/sim/plays.ts. */
export function toTypeScript(play: OffensivePlay): string {
  const spot = (p: Spot) => `{ dx: ${p.dx}, y: ${p.y} }`;
  const rp = (p: RoutePoint) => `{ dx: ${p.dx}, in: ${p.in} }`;
  const OFF_SLOTS = slotsOf(play);
  const L: string[] = ['{'];
  L.push(`  id: ${JSON.stringify(play.id)},`);
  L.push(`  name: ${JSON.stringify(play.name)},`);
  L.push(`  description: ${JSON.stringify(play.description)},`);
  L.push(`  type: '${play.type}',`);
  L.push(`  formation: { ${OFF_SLOTS.map((s) => `${s}: ${spot(play.formation[s]!)}`).join(', ')} },`);
  if (play.routes) {
    L.push('  routes: {');
    for (const s of OFF_SLOTS) if (play.routes[s]) L.push(`    ${s}: [${play.routes[s]!.map(rp).join(', ')}],`);
    L.push('  },');
  }
  if (play.reads) L.push(`  reads: { ${Object.entries(play.reads).map(([k, v]) => `${k}: ${v}`).join(', ')} },`);
  if (play.dropDx !== undefined) L.push(`  dropDx: ${play.dropDx},`);
  if (play.readStart !== undefined) L.push(`  readStart: ${play.readStart},`);
  if (play.runLaneY !== undefined) L.push(`  runLaneY: ${play.runLaneY},`);
  if (play.rbPath) L.push(`  rbPath: [${play.rbPath.map(spot).join(', ')}],`);
  if (play.handoff) L.push(`  handoff: ${spot(play.handoff)},`);
  if (play.carrier) L.push(`  carrier: '${play.carrier}',`);
  if (play.toss) L.push('  toss: true,');
  if (play.motion) L.push(`  motion: { slot: '${play.motion.slot}', path: [${play.motion.path.map(spot).join(', ')}] },`);
  if (play.pullers) L.push(`  pullers: [${play.pullers.map((s) => `'${s}'`).join(', ')}],`);
  if (play.blockPaths) {
    L.push('  blockPaths: {');
    for (const s of OFF_SLOTS) if (play.blockPaths[s]) L.push(`    ${s}: [${play.blockPaths[s]!.map(spot).join(', ')}],`);
    L.push('  },');
  }
  if (play.angleBlocks) L.push(`  angleBlocks: { ${Object.entries(play.angleBlocks).map(([k, v]) => `${k}: '${v}'`).join(', ')} },`);
  L.push('},');
  return L.join('\n');
}

/** Check that unknown JSON (an exported or pasted play) has the shape of an OffensivePlay. */
export function parsePlay(json: unknown): OffensivePlay {
  const p = json as OffensivePlay;
  const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
  if (!p || typeof p !== 'object') throw new Error('Not a play.');
  if (p.type !== 'run' && p.type !== 'pass') throw new Error('Play type must be "run" or "pass".');
  if (typeof p.name !== 'string') throw new Error('Play needs a name.');
  const OFF_SLOTS = p.formation && typeof p.formation === 'object' ? slotsOf(p) : OFF_SLOTS_7;
  for (const s of OFF_SLOTS) {
    const f = p.formation?.[s];
    if (!f || !num(f.dx) || !num(f.y)) throw new Error(`Formation is missing ${s}.`);
  }
  for (const [s, r] of Object.entries(p.routes ?? {})) {
    if (!OFF_SLOTS.includes(s as OffSlot) || !Array.isArray(r) || !r.every((x) => num(x.dx) && num(x.in))) throw new Error(`Bad route for ${s}.`);
  }
  for (const [s, path] of Object.entries(p.blockPaths ?? {})) {
    if (!OFF_SLOTS.includes(s as OffSlot) || !Array.isArray(path) || !path.every((x) => num(x.dx) && num(x.y))) throw new Error(`Bad block path for ${s}.`);
  }
  if (p.carrier !== undefined && !(OFF_SLOTS as readonly string[]).includes(p.carrier)) throw new Error('Bad ball carrier.');
  if (p.motion !== undefined && (!(OFF_SLOTS as readonly string[]).includes(p.motion.slot) || !Array.isArray(p.motion.path) || !p.motion.path.every((x) => num(x.dx) && num(x.y)))) {
    throw new Error('Bad motion.');
  }
  const out: OffensivePlay = { ...p, id: p.id || slugify(p.name), description: p.description ?? '' };
  // Older exports listed the read order as an array.
  const legacy = (p as { progression?: OffSlot[] }).progression;
  if (Array.isArray(legacy) && !out.reads) out.reads = Object.fromEntries(legacy.map((s, i) => [s, i + 1]));
  delete (out as { progression?: unknown }).progression;
  return out;
}
