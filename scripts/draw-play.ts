/**
 * Draw an offensive play as a diagram (SVG): formation, routes, blocks and QB read numbers.
 *   npm run draw-play -- flood         (writes out/flood.svg)
 *   npm run draw-play -- all           (every offensive play)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { findOffense, OFFENSIVE_PLAYS, OffensivePlay } from '../src/sim/plays';
import { OffSlot } from '../src/sim/types';

const SCALE = 20; // px per yard
const W = 40 * SCALE;
const BACK = 9; // yards shown behind the line
const AHEAD = 22; // yards shown past the line (deeper routes are clipped with an arrow)
const H = (BACK + AHEAD) * SCALE + 60;
const LOS_PX = 40 + AHEAD * SCALE;

const px = (dx: number, y: number) => ({ x: y * SCALE, y: LOS_PX - Math.min(dx, AHEAD - 0.5) * SCALE });
const READ_COLORS = ['#d62728', '#1f77b4', '#2ca02c', '#9467bd'];

export function drawPlay(play: OffensivePlay): string {
  const el: string[] = [];
  el.push(`<rect width="${W}" height="${H}" fill="#3a7d3a"/>`);
  for (let d = -5; d <= AHEAD; d += 5) {
    const { y } = px(d, 0);
    el.push(`<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="#ffffff" stroke-opacity="${d === 0 ? 0.9 : 0.25}" stroke-width="${d === 0 ? 2 : 1}"/>`);
    if (d > 0) el.push(`<text x="6" y="${y - 4}" fill="#fff" fill-opacity="0.6" font-size="12" font-family="sans-serif">${d}</text>`);
  }
  const readOf = (s: OffSlot) => play.reads?.[s];
  const color = (s: OffSlot) => {
    const r = readOf(s);
    return r ? READ_COLORS[(r - 1) % READ_COLORS.length] : '#222';
  };
  el.push(`<defs>${READ_COLORS.concat('#222').map((c, i) => `<marker id="a${i}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${c}"/></marker>`).join('')}</defs>`);
  const markerFor = (c: string) => `url(#a${READ_COLORS.includes(c) ? READ_COLORS.indexOf(c) : READ_COLORS.length})`;

  // Routes
  for (const [slot, route] of Object.entries(play.routes ?? {}) as [OffSlot, { dx: number; in: number }[]][]) {
    const start = play.formation[slot];
    const toward = start.y <= 20 ? 1 : -1;
    const pts = [px(start.dx, start.y), ...route.map((p) => px(start.dx + p.dx, start.y + toward * p.in))];
    const c = color(slot);
    el.push(`<polyline points="${pts.map((p) => `${p.x},${p.y}`).join(' ')}" fill="none" stroke="${c}" stroke-width="3" marker-end="${markerFor(c)}"/>`);
    const r = readOf(slot);
    if (r) {
      const end = pts[pts.length - 1];
      el.push(`<circle cx="${end.x}" cy="${end.y - 16}" r="11" fill="${c}"/><text x="${end.x}" y="${end.y - 11.5}" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold" font-family="sans-serif">${r}</text>`);
    }
  }
  // Run play: the back's path to the hole
  if (play.type === 'run') {
    const rb = play.formation.RB;
    const pts = [px(rb.dx, rb.y), ...(play.rbPath ?? []).map((p) => px(p.dx, p.y))];
    if (play.handoff) pts.push(px(play.handoff.dx, play.handoff.y));
    pts.push(px(-1, play.runLaneY ?? 20), px(4, play.runLaneY ?? 20));
    el.push(`<polyline points="${pts.map((p) => `${p.x},${p.y}`).join(' ')}" fill="none" stroke="#d62728" stroke-width="3" marker-end="url(#a0)"/>`);
  }
  // Players
  for (const [slot, s] of Object.entries(play.formation) as [OffSlot, { dx: number; y: number }][]) {
    const p = px(s.dx, s.y);
    el.push(`<circle cx="${p.x}" cy="${p.y}" r="10" fill="#fff" stroke="#111" stroke-width="2"/>`);
    el.push(`<text x="${p.x}" y="${p.y + 26}" text-anchor="middle" fill="#fff" font-size="12" font-weight="bold" font-family="sans-serif">${slot}</text>`);
  }
  const legend = play.reads
    ? Object.entries(play.reads).sort((a, b) => a[1] - b[1]).map(([s, r]) => `${r}: ${s}`).join('   ')
    : play.type === 'run' ? 'Run' : '';
  el.push(`<text x="${W / 2}" y="24" text-anchor="middle" fill="#fff" font-size="18" font-weight="bold" font-family="sans-serif">${play.name}${legend ? `   (reads  ${legend})` : ''}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${el.join('')}</svg>`;
}

const arg = process.argv[2] ?? 'all';
mkdirSync('out', { recursive: true });
for (const play of arg === 'all' ? OFFENSIVE_PLAYS : [findOffense(arg)]) {
  writeFileSync(`out/${play.id}.svg`, drawPlay(play));
  console.log(`Wrote out/${play.id}.svg`);
}
