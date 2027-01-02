/** The score graphic over the 3D view, like the one on a TV broadcast: both scores, the time, and the down. */

export interface ScoreTeam {
  name: string;
  score: number;
  /** Team color, as 0xrrggbb. */
  color: number;
}

export interface Scoreboard {
  home: ScoreTeam;
  away: ScoreTeam;
  /** Quarter and clock. Left out in games without a clock. */
  quarter?: string;
  time?: string;
  /** "3rd & 8", "Kickoff", ... */
  down: string;
  /** Who has the ball: the down is shown in their color. */
  offense: 'home' | 'away';
}

const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Dark or white lettering, whichever reads better on this color. */
export function inkOn(color: number): string {
  const lin = [16, 8, 0].map((s) => ((color >> s) & 255) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const light = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  return light > 0.3 ? '#10213f' : '#ffffff';
}

export function drawScoreboard(el: HTMLElement, s: Scoreboard) {
  const box = (cls: string, text: string, color?: number) => {
    const b = document.createElement('span');
    b.className = cls;
    b.textContent = text;
    if (color !== undefined) {
      b.style.background = css(color);
      b.style.color = inkOn(color);
    }
    return b;
  };
  const team = (t: ScoreTeam) => [box('sb-team', t.name, t.color), box('sb-score', String(t.score))];
  const clock = box('sb-time', '');
  if (s.quarter) clock.append(box('sb-quarter', s.quarter));
  if (s.time) clock.append(box('sb-clock', s.time));
  el.replaceChildren(...team(s.home), ...team(s.away), ...(s.time ? [clock] : []), box('sb-down', s.down, s[s.offense].color));
}
