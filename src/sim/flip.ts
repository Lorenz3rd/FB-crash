import { AnyDefSlot, AnyOffSlot } from './types';
import { DefAlignment, DefAssignment, DefensivePlay, OffensivePlay, Spot } from './plays';

/**
 * Flip a play to the other side of the field: everything is mirrored across the middle, and
 * the left/right pairs of players trade places (X and Z, LG and RG, LT and RT) so a play that
 * ran to the right now runs to the left. Routes are written "toward the middle", so they keep
 * their shape. `width` is the field width in yards (FieldSpec.width).
 */
const OFF_SWAP: Partial<Record<AnyOffSlot, AnyOffSlot>> = { X: 'Z', Z: 'X', LG: 'RG', RG: 'LG', LT: 'RT', RT: 'LT' };
/** Mirror a y across the field (rounded so flipping twice is exact). */
const m = (width: number, y: number) => Math.round((width - y) * 1000) / 1000;
const offSlot = (s: AnyOffSlot): AnyOffSlot => OFF_SWAP[s] ?? s;

/** Re-key a per-slot record under the flipped slots, mapping each value. */
function rekey<V, W = V>(rec: Partial<Record<AnyOffSlot, V>> | undefined, f: (v: V) => W = (v) => v as unknown as W): Partial<Record<AnyOffSlot, W>> | undefined {
  if (!rec) return undefined;
  const out: Partial<Record<AnyOffSlot, W>> = {};
  for (const [k, v] of Object.entries(rec) as [AnyOffSlot, V][]) out[offSlot(k)] = f(v);
  return out;
}

export function flipOffense(play: OffensivePlay, width: number): OffensivePlay {
  const spot = (s: Spot): Spot => ({ dx: s.dx, y: m(width, s.y) });
  const out: OffensivePlay = {
    ...play,
    formation: rekey(play.formation, spot) as OffensivePlay['formation'],
  };
  if (play.routes) out.routes = rekey(play.routes);
  if (play.reads) out.reads = rekey(play.reads);
  if (play.runLaneY !== undefined) out.runLaneY = m(width, play.runLaneY);
  if (play.rbPath) out.rbPath = play.rbPath.map(spot);
  if (play.carrier) out.carrier = offSlot(play.carrier);
  if (play.motion) out.motion = { slot: offSlot(play.motion.slot), path: play.motion.path.map(spot) };
  if (play.handoff) out.handoff = spot(play.handoff);
  if (play.pullers) out.pullers = play.pullers.map(offSlot);
  if (play.blockPaths) out.blockPaths = rekey(play.blockPaths, (path: Spot[]) => path.map(spot));
  if (play.angleBlocks) out.angleBlocks = rekey(play.angleBlocks, (side: 'left' | 'right') => (side === 'left' ? 'right' : 'left'));
  return out;
}

/**
 * Defenders keep their sides too: within each group (DL, LB, CB, S) the left-most defender stays
 * the left-most, so the alignments are mirrored and handed to the slot now standing on that side.
 */
function defenseSwap(play: DefensivePlay): Record<string, AnyDefSlot> {
  const slots = Object.keys(play.alignment) as AnyDefSlot[];
  const yOf = (s: AnyDefSlot) => {
    const a = play.alignment[s]!;
    return a.y ?? 20;
  };
  const groups = new Map<string, AnyDefSlot[]>();
  for (const s of slots) groups.set(s.replace(/\d+$/, ''), [...(groups.get(s.replace(/\d+$/, '')) ?? []), s]);
  const map: Record<string, AnyDefSlot> = {};
  for (const g of groups.values()) {
    const sorted = [...g].sort((x, y) => yOf(x) - yOf(y));
    // The slot that takes over `sorted[i]`'s alignment, mirrored, is the one on the opposite end.
    sorted.forEach((s, i) => (map[s] = sorted[sorted.length - 1 - i]));
  }
  return map;
}

export function flipDefense(play: DefensivePlay, width: number): DefensivePlay {
  const from = defenseSwap(play); // new slot -> slot whose alignment it takes (mirrored)
  const alignment = {} as DefensivePlay['alignment'];
  const assignments = {} as DefensivePlay['assignments'];
  for (const slot of Object.keys(play.alignment) as AnyDefSlot[]) {
    const src = from[slot];
    const a = play.alignment[src]!;
    const f: DefAlignment = { ...a };
    if (a.y !== undefined) f.y = m(width, a.y);
    if (a.over) f.over = offSlot(a.over);
    (alignment as Record<string, DefAlignment>)[slot] = f;
    const g = play.assignments[src]!;
    let h: DefAssignment = g;
    if (g.kind === 'man') h = { ...g, target: offSlot(g.target) };
    else if (g.kind === 'zone') h = { ...g, y: m(width, g.y) };
    (assignments as Record<string, DefAssignment>)[slot] = h;
  }
  return { ...play, alignment, assignments };
}

/** Flip either kind of play. */
export function flipPlay<T extends OffensivePlay | DefensivePlay>(play: T, width: number): T {
  return ('type' in play ? flipOffense(play, width) : flipDefense(play, width)) as T;
}
