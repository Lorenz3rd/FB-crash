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

export function flipDefense(play: DefensivePlay, width: number): DefensivePlay {
  const alignment = {} as DefensivePlay['alignment'];
  for (const [slot, a] of Object.entries(play.alignment) as [AnyDefSlot, DefAlignment][]) {
    const f: DefAlignment = { ...a };
    if (a.y !== undefined) f.y = m(width, a.y);
    if (a.over) f.over = offSlot(a.over);
    (alignment as Record<string, DefAlignment>)[slot] = f;
  }
  const assignments = {} as DefensivePlay['assignments'];
  for (const [slot, a] of Object.entries(play.assignments) as [AnyDefSlot, DefAssignment][]) {
    let f: DefAssignment = a;
    if (a.kind === 'man') f = { ...a, target: offSlot(a.target) };
    else if (a.kind === 'zone') f = { ...a, y: m(width, a.y) };
    (assignments as Record<string, DefAssignment>)[slot] = f;
  }
  return { ...play, alignment, assignments };
}

/** Flip either kind of play. */
export function flipPlay<T extends OffensivePlay | DefensivePlay>(play: T, width: number): T {
  return ('type' in play ? flipOffense(play, width) : flipDefense(play, width)) as T;
}
