/**
 * Xbox (or any "standard mapping") controller input for Couch mode, read with the browser
 * Gamepad API. Controllers connect by USB or Bluetooth; the browser lists them once a button
 * is pressed. This file turns raw button and stick state into a small set of named presses.
 * It knows nothing about football (see web/padnav.ts and web/game.ts).
 */

export type PadButton = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'start' | 'back';
export const DIRECTIONS: readonly PadButton[] = ['up', 'down', 'left', 'right'];

/** Button numbers of the standard gamepad layout (Xbox naming). */
const BUTTON_INDEX: Record<Exclude<PadButton, 'up' | 'down' | 'left' | 'right'>, number> & Record<'up' | 'down' | 'left' | 'right', number> = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  back: 8,
  start: 9,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
};

/** How far the left stick has to move before it counts as a direction. */
export const STICK_THRESHOLD = 0.6;

/** The parts of a Gamepad this file reads (so tests can pass plain objects). */
export interface PadState {
  buttons: ReadonlyArray<{ pressed: boolean; value?: number }>;
  axes: ReadonlyArray<number>;
}

/** Every button that is down right now: face buttons, shoulders, the D-pad, and the left stick as a D-pad. */
export function heldButtons(pad: PadState): Set<PadButton> {
  const held = new Set<PadButton>();
  for (const [name, i] of Object.entries(BUTTON_INDEX) as [PadButton, number][]) if (pad.buttons[i]?.pressed) held.add(name);
  const [x = 0, y = 0] = pad.axes;
  if (Math.abs(x) > Math.abs(y)) {
    if (x > STICK_THRESHOLD) held.add('right');
    else if (x < -STICK_THRESHOLD) held.add('left');
  } else if (Math.abs(y) > STICK_THRESHOLD) held.add(y > 0 ? 'down' : 'up');
  return held;
}

/**
 * Buttons that went down since `previous`. Held directions repeat: the first repeat after
 * `delay` ms and then every `every` ms, so the stick can scroll through a list.
 * `repeatAt` remembers when each held direction fires next; pass the same map every call.
 */
export function newPresses(held: Set<PadButton>, previous: Set<PadButton>, now: number, repeatAt: Map<PadButton, number>, delay = 400, every = 130): PadButton[] {
  const out: PadButton[] = [];
  for (const b of held) {
    if (!previous.has(b)) {
      out.push(b);
      if (DIRECTIONS.includes(b)) repeatAt.set(b, now + delay);
    } else if (DIRECTIONS.includes(b) && now >= (repeatAt.get(b) ?? Infinity)) {
      out.push(b);
      repeatAt.set(b, now + every);
    }
  }
  for (const b of [...repeatAt.keys()]) if (!held.has(b)) repeatAt.delete(b);
  return out;
}

/** A controller's raw state, for steering a player (web/padplay.ts). Sticks are -1 to 1, right and down positive. */
export interface PadSticks {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  /** Everything held down, including the triggers and stick clicks the menus don't use. */
  held: Set<PlayButton>;
}
export type PlayButton = 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt' | 'rs' | 'start' | 'down';
const PLAY_INDEX: Record<PlayButton, number> = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, rs: 11, start: 9, down: 13 };

export function readSticks(pad: PadState): PadSticks {
  const held = new Set<PlayButton>();
  // (Triggers are analog: a light pull counts.)
  for (const [name, i] of Object.entries(PLAY_INDEX) as [PlayButton, number][]) if (pad.buttons[i]?.pressed || (pad.buttons[i]?.value ?? 0) > 0.3) held.add(name);
  const [lx = 0, ly = 0, rx = 0, ry = 0] = pad.axes;
  return { lx, ly, rx, ry, held };
}

export interface GamepadInput {
  /** Raw sticks and buttons of one controller right now, or null if it's gone. */
  sticks(index: number): PadSticks | null;
  /** Indexes (as the browser numbers them) of the controllers connected now. */
  connected(): number[];
  stop(): void;
}

interface Tracker {
  held: Set<PadButton>;
  repeatAt: Map<PadButton, number>;
}

/**
 * Starts reading controllers. `onPress(padIndex, button)` fires for every new press.
 * `onChange` fires when a controller connects or disconnects.
 */
export function startGamepads(onPress: (pad: number, button: PadButton) => void, onChange: () => void = () => {}): GamepadInput {
  const trackers = new Map<number, Tracker>();
  let raf = 0;
  const poll = () => {
    raf = requestAnimationFrame(poll);
    const now = performance.now();
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad || !pad.connected) continue;
      let t = trackers.get(pad.index);
      if (!t) trackers.set(pad.index, (t = { held: new Set(), repeatAt: new Map() }));
      const held = heldButtons(pad);
      const presses = newPresses(held, t.held, now, t.repeatAt);
      t.held = held;
      for (const b of presses) onPress(pad.index, b);
    }
  };
  const disconnected = (e: GamepadEvent) => {
    trackers.delete(e.gamepad.index);
    onChange();
  };
  window.addEventListener('gamepadconnected', onChange);
  window.addEventListener('gamepaddisconnected', disconnected);
  raf = requestAnimationFrame(poll);
  return {
    sticks(index) {
      const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.index === index);
      return pad?.connected ? readSticks(pad) : null;
    },
    connected: () => [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected).map((p) => p.index),
    stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener('gamepadconnected', onChange);
      window.removeEventListener('gamepaddisconnected', disconnected);
    },
  };
}
