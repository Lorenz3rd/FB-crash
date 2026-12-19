/**
 * Defense designer for Coach's Call: line up the defenders anywhere, then give each one a job.
 *   Move      drag a defender (or a zone bubble, or the round handle on its edge to resize it)
 *   Cover     press on a defender and drag: end on an offensive player for man coverage,
 *             end anywhere else to drop a zone bubble there
 *   Rush      click a defender to send him after the QB
 * The drawing becomes a DefensivePlay (src/sim/defdesigner.ts) that the simulator runs.
 */
import { DesignerTheme, drawChip, GAME_THEME } from './designer';
import {
  BODY,
  clampRadius,
  DEF_MAX_DX,
  DEF_MIN_DX,
  AnyDefSlot,
  AnyOffSlot,
  defMode,
  defSlotsFor,
  fieldFor,
  formationMode,
  offSlotsFor,
  DefDiagram,
  DefensivePlay,
  OffensivePlay,
  Spot,
  toDefDiagram,
  toDefPlay,
  validateDef,
  zoneAt,
  ZONE_DEFAULT_RADIUS,
} from '../src/sim';

type DefSlot = AnyDefSlot;
type OffSlot = AnyOffSlot;

type Tool = 'move' | 'cover' | 'rush';

export interface DefDesignerHooks {
  /** Built-in calls to start from, already lined up in a formation. */
  calls: DefensivePlay[];
  /** Offensive plays to draw against (shown faintly). */
  offense: OffensivePlay[];
  /** Run the drawn defense. */
  run: (play: DefensivePlay) => void;
  theme?: DesignerTheme;
}

const VIEW = { back: -10, deep: 20 };
const snap = (n: number) => Math.round(n * 2) / 2;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const HINTS: Record<Tool, string> = {
  move: 'Drag defenders to line them up. Drag a bubble to move its zone, or the round handle on its edge to resize it.',
  cover: 'Press on a defender and drag. Let go on an offensive player for man coverage, or anywhere else to drop a zone bubble there.',
  rush: 'Click a defender to send him after the QB. Click him again to take it off.',
};

export function initDefDesigner(hooks: DefDesignerHooks) {
  const canvas = $<HTMLCanvasElement>('dd-field');
  const g = canvas.getContext('2d')!;
  const hintEl = $('dd-hint');
  const statusEl = $('dd-status');
  const nameInput = $<HTMLInputElement>('dd-name');
  const startSel = $<HTMLSelectElement>('dd-start');
  const vsSel = $<HTMLSelectElement>('dd-vs');
  const runBtn = $<HTMLButtonElement>('dd-run');

  let calls = hooks.calls;
  let offense = hooks.offense;
  let vs: OffensivePlay = offense[0];
  let diagram: DefDiagram = toDefDiagram(calls[0], vs);
  const F = () => fieldFor(defMode(diagram.spots));
  const DEF = () => defSlotsFor(defMode(diagram.spots));
  const OFF = () => offSlotsFor(formationMode(vs.formation));
  let tool: Tool = 'cover';
  const undo: string[] = [];
  let s = 14;
  const th = hooks.theme ?? GAME_THEME;

  function fromCall(i: number): DefDiagram {
    return toDefDiagram(calls[i], vs);
  }

  const SX = (y: number) => y * s;
  const SY = (dx: number) => (VIEW.deep - dx) * s;
  const toField = (ev: PointerEvent): Spot => {
    const r = canvas.getBoundingClientRect();
    return { dx: VIEW.deep - (((ev.clientY - r.top) / r.height) * canvas.height) / s, y: (((ev.clientX - r.left) / r.width) * canvas.width) / s };
  };

  function resize() {
    const room = canvas.parentElement!.clientWidth || 600;
    s = Math.max(7, Math.min(room / F().width, Math.max(300, window.innerHeight - 230) / (VIEW.deep - VIEW.back)));
    canvas.width = Math.round(F().width * s);
    canvas.height = Math.round((VIEW.deep - VIEW.back) * s);
    draw();
  }

  const hint = (t: string, bad = false) => {
    hintEl.textContent = t;
    hintEl.classList.toggle('bad', bad);
  };

  function commit(change: () => void) {
    undo.push(JSON.stringify(diagram));
    if (undo.length > 100) undo.shift();
    change();
    changed();
  }

  function changed() {
    nameInput.value = diagram.name;
    draw();
    const problems = validateDef(diagram);
    statusEl.className = problems.length ? 'dz-status bad' : 'dz-status';
    runBtn.disabled = problems.length > 0;
    if (problems.length) statusEl.innerHTML = problems.map((p) => `<div>⚠ ${p}</div>`).join('');
    else {
      const n = (k: string) => DEF().filter((x) => diagram.jobs[x]?.kind === k).length;
      statusEl.innerHTML = `<div><b>${n('rush')}</b> rush, <b>${n('man')}</b> man, <b>${n('zone')}</b> zone. Ready to run.</div>`;
    }
  }

  // ---------------------------------------------------------------- geometry
  /** Where a defender's job points: a spot on the field, or null for none / rush. */
  const offSpot = (slot: OffSlot): Spot => {
    const f = vs.formation[slot] ?? { dx: -1, y: F().center };
    const m = vs.motion?.slot === slot ? vs.motion.path[vs.motion.path.length - 1] : null;
    return m ?? f;
  };

  const defenderAt = (p: Spot, reach = 1.3): DefSlot | null => {
    let best: DefSlot | null = null;
    let bd = reach;
    for (const slot of DEF()) {
      const d = Math.hypot(diagram.spots[slot].dx - p.dx, diagram.spots[slot].y - p.y);
      if (d < bd) {
        bd = d;
        best = slot;
      }
    }
    return best;
  };
  const offenseAt = (p: Spot, reach = 1.8): OffSlot | null => {
    let best: OffSlot | null = null;
    let bd = reach;
    for (const slot of OFF()) {
      const f = offSpot(slot);
      const d = Math.hypot(f.dx - p.dx, f.y - p.y);
      if (d < bd) {
        bd = d;
        best = slot;
      }
    }
    return best;
  };
  /** Which zone bubble handle is under the pointer: its edge (resize) or its middle (move). */
  const handleAt = (p: Spot): { slot: DefSlot; part: 'edge' | 'center' } | null => {
    for (const slot of DEF()) {
      const j = diagram.jobs[slot];
      if (j?.kind !== 'zone') continue;
      if (Math.hypot(j.dx - p.dx, j.y + j.radius - p.y) < 1.2) return { slot, part: 'edge' };
    }
    for (const slot of DEF()) {
      const j = diagram.jobs[slot];
      if (j?.kind !== 'zone') continue;
      if (Math.hypot(j.dx - p.dx, j.y - p.y) < 1.4) return { slot, part: 'center' };
    }
    return null;
  };

  // ---------------------------------------------------------------- drawing
  function arrowHead(from: [number, number], to: [number, number], color: string, size: number) {
    const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(to[0], to[1]);
    g.lineTo(to[0] - size * Math.cos(ang - 0.45), to[1] - size * Math.sin(ang - 0.45));
    g.lineTo(to[0] - size * Math.cos(ang + 0.45), to[1] - size * Math.sin(ang + 0.45));
    g.closePath();
    g.fill();
  }

  function draw() {
    const W = canvas.width;
    const H = canvas.height;
    g.clearRect(0, 0, W, H);
    for (let dx = VIEW.back; dx < VIEW.deep; dx += 5) {
      g.fillStyle = Math.round((dx - VIEW.back) / 5) % 2 ? th.grassA : th.grassB;
      g.fillRect(0, SY(dx + 5), W, 5 * s);
    }
    g.lineWidth = 1;
    g.strokeStyle = th.lines;
    g.fillStyle = 'rgba(255,255,255,.55)';
    g.font = `${Math.max(10, Math.round(s * 0.8))}px sans-serif`;
    g.textAlign = 'left';
    for (let dx = VIEW.back + 4; dx <= VIEW.deep; dx += 5) {
      g.beginPath();
      g.moveTo(0, SY(dx));
      g.lineTo(W, SY(dx));
      g.stroke();
      if (dx > 0) g.fillText(`+${dx}`, 4, SY(dx) - 3);
    }
    g.strokeStyle = th.los;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, SY(0));
    g.lineTo(W, SY(0));
    g.stroke();

    // Zone bubbles first, under everything.
    for (const slot of DEF()) {
      const j = diagram.jobs[slot];
      if (j?.kind !== 'zone') continue;
      const cx = SX(j.y);
      const cy = SY(j.dx);
      g.fillStyle = j.deep ? 'rgba(80,150,255,.38)' : 'rgba(255,220,80,.36)';
      g.strokeStyle = j.deep ? 'rgba(170,210,255,.95)' : 'rgba(255,238,150,.95)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(cx, cy, j.radius * s, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(cx, cy, s * 0.25, 0, Math.PI * 2);
      g.fill();
      g.beginPath(); // resize handle
      g.arc(cx + j.radius * s, cy, s * 0.45, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#1b1b1b';
      g.lineWidth = 1.5;
      g.stroke();
      g.fillStyle = '#fff';
      g.font = `bold ${Math.max(9, Math.round(s * 0.55))}px sans-serif`;
      g.textAlign = 'center';
      g.fillText(`${slot}${j.deep ? ' deep' : ''}`, cx, cy - j.radius * s - 4);
    }

    // Offense for reference: routes faint, players solid.
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (const [slot, route] of Object.entries(vs.routes ?? {})) {
      if (vs.type === 'run' && slot === (vs.carrier ?? 'RB')) continue;
      const st = offSpot(slot as OffSlot);
      const inward = st.y < F().center ? 1 : -1;
      const pts: [number, number][] = [[SX(st.y), SY(st.dx)], ...route!.map((r): [number, number] => [SX(Math.max(0, Math.min(F().width, st.y + inward * r.in))), SY(Math.min(VIEW.deep, r.dx))])];
      g.strokeStyle = 'rgba(255,255,255,.5)';
      g.lineWidth = Math.max(2, s * 0.14);
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.stroke();
      arrowHead(pts[pts.length - 2], pts[pts.length - 1], 'rgba(255,255,255,.5)', s * 0.65);
    }
    if (vs.type === 'run') {
      const c = offSpot((vs.carrier ?? 'RB') as OffSlot);
      const lane = vs.runLaneY ?? F().center;
      g.strokeStyle = 'rgba(255,176,32,.6)';
      g.lineWidth = Math.max(3, s * 0.25);
      g.beginPath();
      g.moveTo(SX(c.y), SY(c.dx));
      g.lineTo(SX(lane), SY(0.5));
      g.lineTo(SX(lane), SY(5));
      g.stroke();
    }

    // Defender jobs: man lines, rush arrows, zone lines.
    for (const slot of DEF()) {
      const j = diagram.jobs[slot];
      const d = diagram.spots[slot];
      if (!j) continue;
      const from: [number, number] = [SX(d.y), SY(d.dx)];
      let to: [number, number] | null = null;
      let color = '#fff';
      let dashed = false;
      if (j.kind === 'man') {
        const t = offSpot(j.target as OffSlot);
        to = [SX(t.y), SY(t.dx)];
        color = '#ff9ea0';
      } else if (j.kind === 'rush') {
        const qb = vs.formation.QB;
        to = [SX(qb.y), SY(qb.dx + 0.8)];
        color = '#ff4d4d';
      } else {
        to = [SX(j.y), SY(j.dx)];
        dashed = true;
      }
      g.strokeStyle = color;
      g.lineWidth = j.kind === 'rush' ? Math.max(3, s * 0.26) : Math.max(2, s * 0.16);
      g.setLineDash(dashed ? [s * 0.5, s * 0.35] : []);
      g.beginPath();
      g.moveTo(from[0], from[1]);
      g.lineTo(to[0], to[1]);
      g.stroke();
      g.setLineDash([]);
      if (j.kind !== 'zone') arrowHead(from, to, color, s * 0.75);
    }
    // Line being drawn.
    if (drawing) {
      g.strokeStyle = '#fff';
      g.lineWidth = Math.max(2, s * 0.16);
      g.setLineDash([s * 0.4, s * 0.3]);
      const d = diagram.spots[drawing.slot];
      g.beginPath();
      g.moveTo(SX(d.y), SY(d.dx));
      g.lineTo(SX(drawing.to.y), SY(drawing.to.dx));
      g.stroke();
      g.setLineDash([]);
      if (drawing.man) {
        const t = offSpot(drawing.man);
        g.strokeStyle = '#ff9ea0';
        g.lineWidth = 3;
        g.beginPath();
        g.arc(SX(t.y), SY(t.dx), s * 0.9, 0, Math.PI * 2);
        g.stroke();
      }
    }

    g.textAlign = 'center';
    g.font = `bold ${Math.max(7, Math.round(s * 0.42))}px sans-serif`;
    for (const slot of OFF()) {
      const p = offSpot(slot);
      g.globalAlpha = 0.85;
      drawChip(g, SX(p.y), SY(p.dx), s, slot, th.off, !!th.chunky);
      g.globalAlpha = 1;
    }
    for (const slot of DEF()) {
      const p = diagram.spots[slot];
      const c = diagram.jobs[slot] ? th.def : { fill: '#d0d0d0', ring: '#8a8a8a', text: '#17336b' };
      drawChip(g, SX(p.y), SY(p.dx), s, slot, c, !!th.chunky);
    }
    g.textAlign = 'left';
  }

  // ---------------------------------------------------------------- pointer input
  let dragging: { kind: 'defender'; slot: DefSlot; from: Spot; orig: Spot; snapshot: string } | { kind: 'zone'; slot: DefSlot; part: 'edge' | 'center'; snapshot: string } | null = null;
  let drawing: { slot: DefSlot; to: Spot; man: OffSlot | null } | null = null;

  canvas.addEventListener('pointerdown', (ev) => {
    const at = toField(ev);
    const slot = defenderAt(at);
    if (tool === 'move') {
      const h = slot ? null : handleAt(at);
      if (h) {
        ev.preventDefault();
        dragging = { kind: 'zone', slot: h.slot, part: h.part, snapshot: JSON.stringify(diagram) };
        canvas.setPointerCapture(ev.pointerId);
        return;
      }
    }
    if (!slot) return;
    ev.preventDefault();
    if (tool === 'move') {
      dragging = { kind: 'defender', slot, from: at, orig: { ...diagram.spots[slot] }, snapshot: JSON.stringify(diagram) };
      canvas.setPointerCapture(ev.pointerId);
    } else if (tool === 'rush') {
      const on = diagram.jobs[slot]?.kind === 'rush';
      commit(() => {
        if (on) delete diagram.jobs[slot];
        else diagram.jobs[slot] = { kind: 'rush' };
      });
      hint(on ? `${slot} no longer rushes. Give him a job.` : `${slot} rushes the QB.`);
    } else {
      drawing = { slot, to: at, man: null };
      canvas.setPointerCapture(ev.pointerId);
    }
  });

  canvas.addEventListener('pointermove', (ev) => {
    const at = toField(ev);
    if (dragging?.kind === 'defender') {
      const d = diagram.spots[dragging.slot];
      const nx = Math.min(DEF_MAX_DX, Math.max(DEF_MIN_DX, snap(dragging.orig.dx + at.dx - dragging.from.dx)));
      const ny = Math.min(F().width - 1, Math.max(1, snap(dragging.orig.y + at.y - dragging.from.y)));
      if (nx === d.dx && ny === d.y) return;
      d.dx = nx;
      d.y = ny;
      draw();
      return;
    }
    if (dragging?.kind === 'zone') {
      const j = diagram.jobs[dragging.slot];
      if (j?.kind !== 'zone') return;
      if (dragging.part === 'edge') j.radius = clampRadius(Math.round(Math.hypot(at.dx - j.dx, at.y - j.y) * 2) / 2);
      else {
        const z = zoneAt(Math.min(VIEW.deep, Math.max(1, snap(at.dx))), Math.min(F().width - 0.5, Math.max(0.5, snap(at.y))), j.radius);
        Object.assign(j, z);
        if (z.kind === 'zone' && !z.deep) delete j.deep;
      }
      draw();
      return;
    }
    if (drawing) {
      drawing.to = at;
      drawing.man = offenseAt(at);
      draw();
      return;
    }
    const over = defenderAt(at) ?? (tool === 'move' ? handleAt(at) : null);
    canvas.style.cursor = over ? (tool === 'move' ? 'grab' : 'crosshair') : 'default';
  });

  const finishPointer = () => {
    if (dragging) {
      const d = dragging;
      dragging = null;
      if (d.snapshot !== JSON.stringify(diagram)) {
        undo.push(d.snapshot);
        changed();
      }
      return;
    }
    if (!drawing) return;
    const { slot, to, man } = drawing;
    drawing = null;
    const from = diagram.spots[slot];
    if (Math.hypot(to.dx - from.dx, to.y - from.y) < 1.5) {
      draw();
      return hint('Press on a defender and drag out to a receiver or to a spot.');
    }
    if (man) {
      commit(() => (diagram.jobs[slot] = { kind: 'man', target: man }));
      hint(`${slot} covers ${man} man-to-man.`);
    } else {
      const dx = Math.min(VIEW.deep, Math.max(1, snap(to.dx)));
      const y = Math.min(F().width - 0.5, Math.max(0.5, snap(to.y)));
      commit(() => (diagram.jobs[slot] = zoneAt(dx, y, ZONE_DEFAULT_RADIUS + (dx >= 10 ? 3 : 0))));
      hint(`${slot} guards a ${dx >= 10 ? 'deep ' : ''}zone. Switch to Move and drag the round handle to make the bubble bigger or smaller.`);
    }
  };
  canvas.addEventListener('pointerup', finishPointer);
  canvas.addEventListener('pointercancel', finishPointer);

  // ---------------------------------------------------------------- controls
  document.querySelectorAll<HTMLButtonElement>('[data-ddtool]').forEach((b) => {
    b.onclick = () => {
      tool = b.dataset.ddtool as Tool;
      document.querySelectorAll('[data-ddtool]').forEach((x) => x.classList.toggle('active', x === b));
      hint(HINTS[tool]);
    };
  });
  nameInput.oninput = () => {
    diagram.name = nameInput.value;
    draw();
  };
  $('dd-undo').onclick = () => {
    const prev = undo.pop();
    if (!prev) return hint('Nothing to undo.');
    diagram = JSON.parse(prev);
    changed();
  };
  $('dd-clear').onclick = () =>
    commit(() => {
      diagram.jobs = {};
    });

  function fillLists() {
    startSel.replaceChildren(new Option('Start from…', ''));
    calls.forEach((c, i) => startSel.append(new Option(c.name, String(i))));
    vsSel.replaceChildren();
    offense.forEach((p, i) => vsSel.append(new Option(p.name, String(i))));
  }
  fillLists();
  startSel.onchange = () => {
    const v = startSel.value;
    startSel.value = '';
    if (v === '') return;
    commit(() => (diagram = fromCall(Number(v))));
    hint('Loaded. Move defenders or redraw anyone’s job.');
  };
  vsSel.onchange = () => {
    vs = offense[Number(vsSel.value)];
    draw();
  };
  runBtn.onclick = () => {
    if (!validateDef(diagram).length) hooks.run(toDefPlay(diagram));
  };

  window.addEventListener('resize', resize);
  hint(HINTS[tool]);
  changed();

  return {
    /** Switch playbooks (7v7 or 11v11): starts over from the first call. */
    setBook(c: DefensivePlay[], o: OffensivePlay[]) {
      if (c === calls && o === offense) return;
      calls = c;
      offense = o;
      vs = offense[0];
      diagram = toDefDiagram(calls[0], vs);
      undo.length = 0;
      fillLists();
      resize();
      changed();
    },
    /** Call when the panel becomes visible (the canvas has no size while hidden). */
    show: () => {
      resize();
      changed();
    },
    get diagram() {
      return clone(diagram);
    },
    set diagram(d: DefDiagram) {
      diagram = clone(d);
      changed();
    },
  };
}
