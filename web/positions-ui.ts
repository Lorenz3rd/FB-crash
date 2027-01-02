/**
 * Position swapping: lists the offensive and defensive spots with who plays each one.
 * Click a spot, then another spot on the same side, and the two characters swap
 * (a QB can play DL, a WR can play LB). Used by the pause menu (web/game.ts) and the
 * phone (web/phone.ts). The caller does the swap and calls render again.
 */
import { HUMAN, kindOf } from '../src/game/characters';

export interface PositionRow {
  name: string;
  off: string;
  def: string;
  kind?: string;
}
export type Side = 'off' | 'def';

const label = (r: PositionRow) => (r.kind && r.kind !== HUMAN ? kindOf(r.kind).name : r.name.split(' / ')[0]);

export function renderPositions(into: HTMLElement, rows: PositionRow[], pending: { side: Side; slot: string } | null, onPick: (side: Side, slot: string) => void) {
  // Keep a controller's highlight on the same row (web/padnav.ts).
  const marked = [...into.querySelectorAll('.pos-btn')].findIndex((b) => b.classList.contains('pad-focus'));
  into.innerHTML = '';
  into.classList.add('pos-swap');
  const hint = Object.assign(document.createElement('p'), { className: 'tag pos-hint' });
  hint.textContent = pending ? `Now tap who ${pending.slot} swaps with.` : 'Tap a position, then another on the same side to swap those two characters.';
  const cols = document.createElement('div');
  cols.className = 'pos-cols';
  for (const side of ['off', 'def'] as const) {
    const col = document.createElement('div');
    col.className = 'pos-col';
    col.append(Object.assign(document.createElement('h3'), { textContent: side === 'off' ? 'Offense' : 'Defense' }));
    for (const r of rows) {
      const slot = r[side];
      const b = document.createElement('button');
      b.className = 'pos-btn';
      b.dataset.side = side;
      b.dataset.slot = slot;
      const sel = pending?.side === side && pending.slot === slot;
      b.classList.toggle('selected', sel);
      b.disabled = !!pending && pending.side !== side;
      b.innerHTML = '<b></b><span></span>';
      b.querySelector('b')!.textContent = slot;
      b.querySelector('span')!.textContent = label(r);
      b.onclick = () => onPick(side, slot);
      col.append(b);
    }
    cols.append(col);
  }
  into.append(hint, cols);
  into.querySelectorAll('.pos-btn')[marked]?.classList.add('pad-focus');
}

/** Click handling shared by both screens: first tap selects, second tap on the same side swaps, same spot again cancels. */
export function makePicker(swap: (side: Side, a: string, b: string) => void, redraw: () => void) {
  let pending: { side: Side; slot: string } | null = null;
  return {
    get pending() {
      return pending;
    },
    pick(side: Side, slot: string) {
      if (!pending) pending = { side, slot };
      else if (pending.side === side && pending.slot !== slot) {
        swap(side, pending.slot, slot);
        pending = null;
      } else pending = null;
      redraw();
    },
    reset() {
      pending = null;
    },
  };
}
