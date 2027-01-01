import { describe, expect, it } from 'vitest';
import { heldButtons, newPresses, PadButton, PadState } from '../web/gamepad';
import { moveFocus } from '../web/padnav';

const pad = (down: number[] = [], axes: number[] = [0, 0]): PadState => ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) })), axes });

describe('controller buttons', () => {
  it('maps the Xbox layout', () => {
    expect([...heldButtons(pad([0, 1, 2, 3, 4, 5, 9, 12]))].sort()).toEqual(['a', 'b', 'lb', 'rb', 'start', 'up', 'x', 'y']);
  });
  it('reads the left stick as a D-pad, strongest direction only', () => {
    expect([...heldButtons(pad([], [0.9, 0.2]))]).toEqual(['right']);
    expect([...heldButtons(pad([], [-0.1, -0.8]))]).toEqual(['up']);
    expect([...heldButtons(pad([], [0.3, 0.3]))]).toEqual([]);
  });
  it('reports a press once, and repeats held directions', () => {
    const repeat = new Map<PadButton, number>();
    let prev = new Set<PadButton>();
    const step = (held: PadButton[], now: number) => {
      const h = new Set(held);
      const out = newPresses(h, prev, now, repeat);
      prev = h;
      return out;
    };
    expect(step(['a', 'right'], 0)).toEqual(['a', 'right']);
    expect(step(['a', 'right'], 100)).toEqual([]);
    expect(step(['a', 'right'], 450)).toEqual(['right']); // first repeat after 400 ms
    expect(step(['a', 'right'], 500)).toEqual([]);
    expect(step(['a', 'right'], 600)).toEqual(['right']);
    expect(step([], 700)).toEqual([]);
    expect(step(['a'], 800)).toEqual(['a']);
  });
});

describe('moving the highlight', () => {
  // Two rows of buttons: a b c / d e
  const boxes = [
    { x: 0, y: 0, w: 100, h: 40 },
    { x: 120, y: 0, w: 100, h: 40 },
    { x: 240, y: 0, w: 100, h: 40 },
    { x: 0, y: 60, w: 100, h: 40 },
    { x: 120, y: 60, w: 100, h: 40 },
  ];
  it('moves along rows and columns', () => {
    expect(moveFocus(boxes, 0, 'right')).toBe(1);
    expect(moveFocus(boxes, 1, 'down')).toBe(4);
    expect(moveFocus(boxes, 4, 'left')).toBe(3);
    expect(moveFocus(boxes, 3, 'up')).toBe(0);
  });
  it('stays put at an edge', () => {
    expect(moveFocus(boxes, 0, 'left')).toBe(0);
    expect(moveFocus(boxes, 0, 'up')).toBe(0);
  });
  it('goes to the nearest button in that direction', () => {
    expect(moveFocus(boxes, 2, 'down')).toBe(4);
  });
});
