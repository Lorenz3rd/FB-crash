import { describe, expect, it } from 'vitest';
import type { PadSticks, PlayButton } from '../web/gamepad';
import { PadPlayer, passButtons } from '../web/padplay';

const pad = (held: PlayButton[] = [], axes: [number, number, number, number] = [0, 0, 0, 0]): PadSticks => ({ lx: axes[0], ly: axes[1], rx: axes[2], ry: axes[3], held: new Set(held) });
const SLOTS = ['X', 'Y', 'Z', 'RB'];

describe('Madden controls', () => {
  it('gives each receiver a button, left to right', () => {
    expect(passButtons(SLOTS).map((p) => p.button)).toEqual(['x', 'a', 'y', 'b']);
    expect(passButtons(['a', 'b', 'c', 'd', 'e', 'f'])).toHaveLength(5);
    expect(passButtons([])).toEqual([]);
  });

  it('snaps with A, but not with the A that called the play', () => {
    const p = new PadPlayer('off');
    p.prime(pad(['a']));
    p.poll(pad(['a']), 'presnap', SLOTS, 0, 1);
    expect(p.take('presnap', 1).commands).toEqual([]);
    p.poll(pad(), 'presnap', SLOTS, 0.1, 1);
    p.poll(pad(['a']), 'presnap', SLOTS, 0.2, 1);
    expect(p.take('presnap', 1).commands).toEqual([{ k: 'snap' }]);
    expect(p.take('presnap', 1).commands).toEqual([]);
  });

  it('throws to the receiver whose button goes down, on release', () => {
    const p = new PadPlayer('off');
    p.poll(pad(['y']), 'passer', SLOTS, 0, 1);
    expect(p.take('passer', 1).commands).toEqual([{ k: 'passDown', slot: 'Z' }]);
    p.poll(pad(['y', 'b']), 'passer', SLOTS, 0.1, 1); // a second button doesn't change his mind
    expect(p.take('passer', 1).commands).toEqual([]);
    p.poll(pad(), 'passer', SLOTS, 0.3, 1);
    expect(p.take('passer', 1).commands).toEqual([{ k: 'passUp' }]);
  });

  it('slides on a tap of X and dives on a hold', () => {
    const run = (held: number) => {
      const p = new PadPlayer('off');
      p.poll(pad(['x']), 'runner', [], 0, 1);
      p.poll(pad(['x']), 'runner', [], held, 1);
      p.poll(pad(), 'runner', [], held + 0.01, 1);
      return p.take('runner', 1).commands;
    };
    expect(run(0.1)).toEqual([{ k: 'slide' }]);
    expect(run(0.3)).toEqual([{ k: 'dive' }]);
  });

  it('flicks the right stick once for a move, and has to come back to do it again', () => {
    const p = new PadPlayer('off');
    for (const t of [0, 0.02, 0.04]) p.poll(pad([], [0, 0, 1, 0]), 'runner', [], t, 1);
    expect(p.take('runner', 1).commands).toEqual([{ k: 'run', move: 'juke', dir: 1 }]);
    p.poll(pad(), 'runner', [], 0.1, 1);
    p.poll(pad([], [0, 0, 0, -1]), 'runner', [], 0.2, 1);
    expect(p.take('runner', 1).commands).toEqual([{ k: 'run', move: 'truck' }]);
  });

  it('moves the way the stick points on screen, whichever way the camera looks', () => {
    const p = new PadPlayer('def');
    p.poll(pad(['rt'], [0, -1, 0, 0]), 'pursuit', [], 0, 1);
    const ahead = p.take('pursuit', 1);
    expect(ahead.move.x).toBeCloseTo(1);
    expect(ahead.sprint).toBe(true);
    expect(p.take('pursuit', -1).move.x).toBeCloseTo(-1);
    p.poll(pad([], [0.1, 0.1, 0, 0]), 'pursuit', [], 0, 1); // dead zone
    const still = p.take('pursuit', 1).move;
    expect(Math.hypot(still.x, still.y)).toBe(0);
  });

  it('lets go of everything when the controller is unplugged', () => {
    const p = new PadPlayer('off');
    p.poll(pad(['a', 'rt'], [1, 0, 0, 0]), 'passer', SLOTS, 0, 1);
    p.take('passer', 1);
    p.poll(null, 'passer', SLOTS, 0.1, 1);
    const i = p.take('passer', 1);
    expect(i.commands).toEqual([{ k: 'passUp' }]);
    expect(i.sprint).toBe(false);
    expect(Math.hypot(i.move.x, i.move.y)).toBe(0);
  });
});
