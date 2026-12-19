/**
 * Defense designer data: a drawn defensive call (where each defender lines up and what he does)
 * and its conversion to the DefensivePlay the simulator runs. The UI is web/defdesigner.ts.
 *
 * A defender's job is one of three drawn things:
 *   rush  - he goes after the QB
 *   man   - a line from him to an offensive player: he covers that player
 *   zone  - a line from him to a spot with a bubble around it: he guards that area
 */
import { DefAssignment, DefensivePlay, OffensivePlay, Spot } from './plays';
import { AnyDefSlot, AnyOffSlot, DEF_MIN_DX, DEF_SLOTS as DEF_SLOTS_7, DEF_SLOTS_11, fieldFor, GameMode, OFF_SLOTS as OFF_SLOTS_7, OFF_SLOTS_11 } from './types';

type DefSlot = AnyDefSlot;

/** 7v7 or 11v11: an 11v11 defense has four linemen. */
export const defMode = (spots: Partial<Record<AnyDefSlot, unknown>>): GameMode => (spots.DL3 ? '11v11' : '7v7');
export const defSlotsFor = (mode: GameMode): readonly DefSlot[] => (mode === '11v11' ? DEF_SLOTS_11 : DEF_SLOTS_7);
const offSlots = (mode: GameMode): readonly AnyOffSlot[] => (mode === '11v11' ? OFF_SLOTS_11 : OFF_SLOTS_7);

export interface DefDiagram {
  id?: string;
  name: string;
  /** Where each defender lines up (dx from the line of scrimmage, y across the field). */
  spots: Record<DefSlot, Spot>;
  /** What each defender does. Missing means he has not been given a job yet. */
  jobs: Partial<Record<DefSlot, DefAssignment>>;
}

export const ZONE_MIN_RADIUS = 3;
export const ZONE_MAX_RADIUS = 18;
export const ZONE_DEFAULT_RADIUS = 6;
/** A zone whose center is at least this far downfield is a deep zone (safeties and corners playing over the top). */
export const DEEP_ZONE_DX = 10;
export const DEF_MAX_DX = 30;

export const clampRadius = (r: number) => Math.min(ZONE_MAX_RADIUS, Math.max(ZONE_MIN_RADIUS, r));

/** The zone assignment for a drawn bubble. Deep or underneath comes from how far downfield it is. */
export function zoneAt(dx: number, y: number, radius = ZONE_DEFAULT_RADIUS): DefAssignment {
  const z: DefAssignment = { kind: 'zone', dx, y, radius: clampRadius(radius) };
  if (dx >= DEEP_ZONE_DX) z.deep = true;
  return z;
}

/** Start a diagram from a defensive call, lined up against an offense (so "over the receiver" spots become real ones). */
export function toDefDiagram(play: DefensivePlay, offense: OffensivePlay): DefDiagram {
  const spots = {} as Record<DefSlot, Spot>;
  const jobs: DefDiagram['jobs'] = {};
  const mode = defMode(play.alignment);
  const FIELD = fieldFor(mode);
  for (const slot of defSlotsFor(mode)) {
    const a = play.alignment[slot]!;
    const y = a.over ? offense.formation[a.over]?.y ?? FIELD.center : a.y ?? FIELD.center;
    spots[slot] = { dx: Math.max(DEF_MIN_DX, a.dx), y };
    const job = play.assignments[slot];
    if (job) jobs[slot] = JSON.parse(JSON.stringify(job));
  }
  return { name: play.name, spots, jobs };
}

export function validateDef(d: DefDiagram): string[] {
  const problems: string[] = [];
  const mode = defMode(d.spots);
  const DEF_SLOTS = defSlotsFor(mode);
  for (const slot of DEF_SLOTS) {
    const job = d.jobs[slot];
    if (!job) problems.push(`${slot} has no job. Rush, or draw a line to a receiver (man) or to a spot (zone).`);
    else if (job.kind === 'man' && !offSlots(mode).includes(job.target)) problems.push(`${slot} covers ${job.target}, who is not on the field.`);
  }
  if (!DEF_SLOTS.some((s) => d.jobs[s]?.kind === 'rush')) problems.push('Nobody rushes the QB. Send at least one defender.');
  return problems;
}

const LABEL = (a: DefAssignment) =>
  a.kind === 'rush' ? 'rushes' : a.kind === 'man' ? `covers ${a.target}` : `${a.deep ? 'deep ' : ''}zone at ${Math.round(a.dx)} yds`;

export function toDefPlay(d: DefDiagram): DefensivePlay {
  const problems = validateDef(d);
  if (problems.length) throw new Error(problems.join(' '));
  const alignment = {} as DefensivePlay['alignment'];
  const assignments = {} as DefensivePlay['assignments'];
  const DEF_SLOTS = defSlotsFor(defMode(d.spots));
  for (const slot of DEF_SLOTS) {
    const s = d.spots[slot];
    alignment[slot] = { dx: Math.max(DEF_MIN_DX, s.dx), y: s.y };
    assignments[slot] = JSON.parse(JSON.stringify(d.jobs[slot]));
  }
  const rushers = DEF_SLOTS.filter((s) => d.jobs[s]!.kind === 'rush').length;
  const man = DEF_SLOTS.filter((s) => d.jobs[s]!.kind === 'man').length;
  const zone = DEF_SLOTS.filter((s) => d.jobs[s]!.kind === 'zone').length;
  const name = d.name.trim() || "Coach's Defense";
  return {
    id: d.id ?? 'coach-call-def',
    name,
    description: `Your own call: ${rushers} rush, ${man} in man coverage, ${zone} in zone. ${DEF_SLOTS.map((s) => `${s} ${LABEL(d.jobs[s]!)}`).join('; ')}.`,
    alignment,
    assignments,
  };
}
