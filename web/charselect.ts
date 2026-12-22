/**
 * Character select, shown before the coin toss in Exhibition (web/game.ts) and
 * Head-To-Head (web/h2h.ts).
 *
 * Home roster on the left, away roster on the right, every character's face in the
 * middle. Click a face, then click spots on either roster to put that character there.
 * Right-click a spot to put a Human (the default) back.
 * Characters have fixed stats; Human plays with each spot's default stats.
 */
import { GameMode, STAT_KEYS, StatKey } from '../src/sim';
import { CHARACTER_KINDS, CharacterKind, heightText, HUMAN, initials, kindOf } from '../src/game/characters';
import { portraitSvg } from './portraits';
import { setKind, Team } from '../src/game/team';

export interface SelectSide {
  /** "You", "CPU" or a Head-To-Head team name. */
  label: string;
  team: Team;
  /** Jersey color and its outline (CSS), for the roster header. */
  color: string;
  ink: string;
}

export const STAT_SHORT: Record<StatKey, string> = {
  offensiveInsight: 'OFF IQ',
  defensiveInsight: 'DEF IQ',
  strength: 'STR',
  speed: 'SPD',
  agility: 'AGI',
  catch: 'CTH',
  throw: 'THR',
  tackle: 'TKL',
  block: 'BLK',
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};

export function face(kind: CharacterKind, size: 'big' | 'small') {
  const f = el('span', `chs-face chs-face-${size}`, kind.id === HUMAN ? '🧑' : initials(kind.name));
  f.style.background = kind.color;
  const svg = portraitSvg(kind.id);
  if (svg) f.innerHTML = svg;
  return f;
}

/** Draw the character select screen into `root`. Call again to redraw with new teams. */
export function renderCharacterSelect(
  root: HTMLElement,
  opts: { home: SelectSide; away: SelectSide; mode: GameMode; /** A spot changed here (not via refresh). */ onChange?: () => void },
): { refresh(): void } {
  let picked: string | null = null;
  root.innerHTML = '';
  root.classList.add('chs-root');

  const rosterEls: HTMLElement[] = [];
  const redraws: (() => void)[] = [];
  const roster = (side: SelectSide, where: 'home' | 'away') => {
    const panel = el('div', `chs-roster ${where}`);
    const head = el('div', 'chs-roster-head', side.label);
    head.style.background = side.color;
    head.style.borderColor = side.ink;
    head.style.color = side.ink;
    const list = el('div', 'chs-spots');
    panel.append(head, list);
    const draw = () => {
      list.innerHTML = '';
      side.team.forEach((c, i) => {
        const kind = kindOf(c.kind);
        const spot = el('button', 'chs-spot');
        spot.type = 'button';
        spot.title = `${c.name}\nRight-click to reset to Human`;
        const text = el('span', 'chs-spot-text');
        text.append(el('b', '', kind.name), el('small', '', `${c.off} / ${c.def}`));
        spot.append(face(kind, 'small'), text);
        spot.onclick = () => {
          if (!picked) return flashHint();
          setKind(side.team, i, picked, opts.mode);
          draw();
          opts.onChange?.();
        };
        spot.oncontextmenu = (e) => {
          e.preventDefault();
          setKind(side.team, i, HUMAN, opts.mode);
          draw();
          opts.onChange?.();
        };
        list.append(spot);
      });
    };
    draw();
    redraws.push(draw);
    rosterEls.push(panel);
    return panel;
  };

  const middle = el('div', 'chs-middle');
  const hint = el('p', 'chs-hint', 'Pick a character, then click spots on either roster. Right-click a spot to put a Human back.');
  const grid = el('div', 'chs-grid');
  const info = el('div', 'chs-info');
  for (const kind of CHARACTER_KINDS) {
    const b = el('button', 'chs-pick');
    b.type = 'button';
    b.dataset.kind = kind.id;
    b.append(face(kind, 'big'), el('span', 'chs-pick-name', kind.name));
    b.onclick = () => {
      picked = picked === kind.id ? null : kind.id;
      for (const p of grid.querySelectorAll<HTMLElement>('.chs-pick')) p.classList.toggle('picked', p.dataset.kind === picked);
      root.classList.toggle('placing', !!picked);
      drawInfo();
    };
    grid.append(b);
  }
  middle.append(hint, grid, info);

  function drawInfo() {
    info.innerHTML = '';
    if (!picked) {
      info.append(el('p', 'chs-info-empty', 'No character picked.'));
      return;
    }
    const kind = kindOf(picked);
    const head = el('div', 'chs-info-head');
    const text = el('div');
    text.append(el('h3', '', kind.name), el('div', 'chs-world', `Height ${heightText(kind.height)}`));
    head.append(face(kind, 'small'), text);
    const chips = el('div', 'chs-chips');
    if (!kind.stats) {
      info.append(head, el('p', 'chs-blurb', "Plays with each spot's default stats."));
      return;
    }
    for (const k of STAT_KEYS) {
      const v = kind.stats[k];
      chips.append(el('span', `chs-chip ${v >= 85 ? 'up' : v < 50 ? 'down' : ''}`, `${STAT_SHORT[k]} ${v}`));
    }
    info.append(head);
    if (kind.description) info.append(el('p', 'chs-blurb', kind.description));
    info.append(chips);
  }
  drawInfo();

  let hintTimer = 0;
  function flashHint() {
    hint.classList.remove('flash');
    void hint.offsetWidth;
    hint.classList.add('flash');
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => hint.classList.remove('flash'), 900);
  }

  root.append(roster(opts.home, 'home'), middle, roster(opts.away, 'away'));
  // Redraw both rosters after their teams changed somewhere else (a Head-To-Head phone).
  return { refresh: () => redraws.forEach((d) => d()) };
}

/**
 * Jersey name and height for a player id in the 3D view (web/replay3d.ts `looks`).
 * Humans keep their position on the jersey and the standard height.
 */
export function lookOf(teams: Team[], id: string): { label: string; height: number; kind: string } | undefined {
  for (const team of teams) {
    const c = team.find((p) => p.id === id);
    if (!c) continue;
    const kind = kindOf(c.kind);
    return kind.id === HUMAN ? undefined : { label: kind.name, height: kind.height, kind: kind.id };
  }
  return undefined;
}
