/**
 * Moves a highlight between the buttons on a screen with a controller's D-pad or stick, so
 * every menu works without a mouse. `A` presses the highlighted button.
 */
import type { PadButton } from './gamepad';

export type Dir = 'up' | 'down' | 'left' | 'right';
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Which box to highlight next when moving in `dir` from box `from`: the closest box that lies
 * that way, preferring ones straight ahead over ones off to the side. Returns `from` if none.
 */
export function moveFocus(boxes: Box[], from: number, dir: Dir): number {
  const c = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  const o = c(boxes[from]);
  let best = from;
  let bestScore = Infinity;
  boxes.forEach((b, i) => {
    if (i === from) return;
    const p = c(b);
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    const along = dir === 'right' ? dx : dir === 'left' ? -dx : dir === 'down' ? dy : -dy;
    const across = dir === 'left' || dir === 'right' ? dy : dx;
    if (along <= 1) return;
    const score = along + 2.5 * Math.abs(across);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

const CANDIDATES = 'button:not([disabled]), a[href], select:not([disabled])';
let current: HTMLElement | null = null;

const visible = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const candidates = (scope: HTMLElement) => [...scope.querySelectorAll<HTMLElement>(CANDIDATES)].filter(visible);

export function clearFocus() {
  current?.classList.remove('pad-focus');
  current = null;
}

function setFocus(el: HTMLElement) {
  current?.classList.remove('pad-focus');
  current = el;
  el.classList.add('pad-focus');
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Put the highlight on a button, for a screen that shouldn't start on its main one. */
export const focusOn = setFocus;

/** Handle one press inside `scope`. Returns true if it did something. */
export function padNavigate(scope: HTMLElement, button: PadButton): boolean {
  const list = candidates(scope);
  if (!list.length) return false;
  // (A screen that redraws its buttons can carry the highlight over by keeping the class.)
  const marked = !current || !list.includes(current) ? list.find((el) => el.classList.contains('pad-focus')) : undefined;
  if (marked) setFocus(marked);
  const cur = current && list.includes(current) ? current : null;
  if (button === 'a' && cur) {
    if (cur instanceof HTMLSelectElement) {
      cur.selectedIndex = (cur.selectedIndex + 1) % cur.options.length;
      cur.dispatchEvent(new Event('change', { bubbles: true }));
    } else cur.click();
    return true;
  }
  if (button !== 'up' && button !== 'down' && button !== 'left' && button !== 'right' && button !== 'a') return false;
  if (!cur) {
    // First press: land on the main button, or the first one on the screen.
    setFocus(list.find((b) => b.classList.contains('primary')) ?? list[0]);
    return true;
  }
  if (button === 'a') return false;
  // A dropdown changes value left and right instead of moving away.
  if (cur instanceof HTMLSelectElement && (button === 'left' || button === 'right')) {
    const n = cur.options.length;
    cur.selectedIndex = (cur.selectedIndex + (button === 'right' ? 1 : n - 1)) % n;
    cur.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  const boxes = list.map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  setFocus(list[moveFocus(boxes, list.indexOf(cur), button)]);
  return true;
}
