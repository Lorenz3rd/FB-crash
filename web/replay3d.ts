/**
 * 3D replay of a simulated play, drawn with Three.js.
 *
 * This file only *reads* a finished PlayResult (its recorded frames and events).
 * It never calls into the simulation, so src/sim can change freely: as long as
 * frames keep their { t, players: { id, slot, side, x, y, engaged }, ball: { x, y, z } }
 * shape, the 3D view keeps working.
 *
 * Camera views match the 2D page: offense attacks left to right, y = 0 is the far sideline.
 *
 * Coordinates: sim x (yards toward the far goal line) -> three.js x,
 * sim y (yards across, 0-40) -> three.js z, height -> three.js y.
 */
import * as THREE from 'three';
import type { Frame, FramePlayer, PlayResult } from '../src/sim';
import { BODY, FIELD } from '../src/sim';

// ---------------------------------------------------------------- look & feel

const COLORS = {
  off: { jersey: 0xffc928, trim: 0x2b5bd7, helmet: 0x2b5bd7 },
  def: { jersey: 0xe8413c, trim: 0xffffff, helmet: 0x8a1c1c },
  skin: [0xf2c9a0, 0xc68a5a, 0x8d5a3b, 0xffe0c2],
  grassA: 0x4cb84c,
  grassB: 0x43a843,
  endZoneOff: 0x2b5bd7,
  endZoneDef: 0xc8322e,
  sky: 0x8fd3ff,
};

const toon = (color: number) => new THREE.MeshToonMaterial({ color });

// ---------------------------------------------------------------- field

function buildField(scene: THREE.Scene) {
  const { length, width, endZone } = FIELD;
  // Grass stripes every 5 yards, plus end zones.
  for (let x = 0; x < length; x += 5) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(5, width), toon(x % 10 === 0 ? COLORS.grassA : COLORS.grassB));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x + 2.5, 0, width / 2);
    m.receiveShadow = true;
    scene.add(m);
  }
  for (const [x, c] of [[-endZone / 2, COLORS.endZoneOff], [length + endZone / 2, COLORS.endZoneDef]] as const) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(endZone, width), toon(c));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0, width / 2);
    m.receiveShadow = true;
    scene.add(m);
  }
  // Surrounding turf.
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(length + endZone * 2 + 40, width + 40), toon(0x2f7d34));
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(length / 2, -0.02, width / 2);
  apron.receiveShadow = true;
  scene.add(apron);

  // Yard lines and sidelines.
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const line = (x: number, z: number, w: number, d: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), white);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.01, z);
    scene.add(m);
  };
  for (let x = 0; x <= length; x += 5) line(x, width / 2, x % 10 === 0 ? 0.25 : 0.15, width);
  line(length / 2, 0, length + endZone * 2, 0.3);
  line(length / 2, width, length + endZone * 2, 0.3);
  line(-endZone, width / 2, 0.3, width);
  line(length + endZone, width / 2, 0.3, width);

  // Yard numbers (distance from the nearer goal line).
  for (let x = 10; x < length; x += 10) {
    const n = String(Math.min(x, length - x));
    for (const [z, flip] of [[5, true], [width - 5, false]] as const) {
      const tex = textTexture(n, 128, 64, 'rgba(255,255,255,0.9)', 54);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = flip ? Math.PI : 0;
      m.position.set(x, 0.02, z);
      scene.add(m);
    }
  }

  // Goal posts at the back of each end zone.
  const postMat = toon(0xffe14d);
  for (const gx of [-endZone, length + endZone]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3.3), postMat);
    post.position.set(gx, 1.65, width / 2);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 6.2), postMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(gx, 3.3, width / 2);
    scene.add(post, bar);
    for (const dz of [-3, 3]) {
      const up = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 6), postMat);
      up.position.set(gx, 6.3, width / 2 + dz);
      scene.add(up);
    }
  }

  // Simple bright stands along the far sideline (the broadcast camera sits on the near one).
  const standColors = [0xff6b6b, 0xffd93d, 0x6bcb77, 0x4d96ff, 0xc77dff];
  for (let i = 0; i < 5; i++) {
    const row = new THREE.Mesh(new THREE.BoxGeometry(length + endZone * 2 + 10, 1.2, 2.5), toon(standColors[i]));
    row.position.set(length / 2, 0.6 + i * 1.2, -8 - i * 2.5);
    scene.add(row);
  }
}

function textTexture(text: string, w: number, h: number, color: string, size: number, bg?: string) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  if (bg) {
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(0, 0, w, h, h / 3);
    g.fill();
  }
  g.fillStyle = color;
  g.font = `bold ${size}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------- characters

/** A generic chunky humanoid. Placeholder until the real roster has models. */
interface Character {
  root: THREE.Group;
  body: THREE.Group;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  ring: THREE.Mesh;
  phase: number;
  heading: number;
}

function buildCharacter(p: FramePlayer, index: number): Character {
  const team = COLORS[p.side];
  const H = BODY.height; // 2 yards tall
  const W = BODY.width; // 1 yard wide
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const jersey = toon(team.jersey);
  const trim = toon(team.trim);
  const skin = toon(COLORS.skin[index % COLORS.skin.length]);

  // Legs pivot at the hip.
  const leg = (dz: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, H * 0.42, dz);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(W * 0.13, H * 0.26, 4, 8), trim);
    m.position.y = -H * 0.2;
    m.castShadow = true;
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(W * 0.32, W * 0.14, W * 0.22), toon(0x222222));
    shoe.position.set(W * 0.07, -H * 0.4, 0);
    pivot.add(m, shoe);
    body.add(pivot);
    return pivot;
  };
  const legL = leg(-W * 0.17);
  const legR = leg(W * 0.17);

  // Torso: a rounded barrel with shoulder pads.
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(W * 0.34, H * 0.16, 6, 12), jersey);
  torso.position.y = H * 0.58;
  torso.scale.set(0.8, 1, 1);
  torso.castShadow = true;
  const pads = new THREE.Mesh(new THREE.BoxGeometry(W * 0.55, W * 0.18, W * 0.95), jersey);
  pads.position.y = H * 0.7;
  pads.castShadow = true;
  body.add(torso, pads);

  // Jersey label on the back and chest.
  const label = textTexture(p.slot, 128, 64, '#ffffff', 46);
  for (const sx of [-1, 1]) {
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.6, W * 0.3), new THREE.MeshBasicMaterial({ map: label, transparent: true }));
    tag.position.set(sx * W * 0.28, H * 0.6, 0);
    tag.rotation.y = (sx * Math.PI) / 2;
    body.add(tag);
  }

  // Arms pivot at the shoulder.
  const arm = (dz: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, H * 0.7, dz);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(W * 0.1, H * 0.2, 4, 8), jersey);
    m.position.y = -H * 0.13;
    m.castShadow = true;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(W * 0.11, 10, 8), skin);
    hand.position.y = -H * 0.26;
    pivot.add(m, hand);
    body.add(pivot);
    return pivot;
  };
  const armL = arm(-W * 0.5);
  const armR = arm(W * 0.5);

  // Big cartoon head with a helmet and face.
  const head = new THREE.Group();
  head.position.y = H * 0.86;
  // Helmet shell all round, with the face peeking out the front (+x).
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(W * 0.33, 18, 14), toon(team.helmet));
  helmet.scale.set(1, 0.95, 0.95);
  const face = new THREE.Mesh(new THREE.SphereGeometry(W * 0.24, 16, 12), skin);
  face.position.set(W * 0.14, -W * 0.03, 0);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, W * 0.07, W * 0.09), toon(team.jersey));
  stripe.position.set(-W * 0.02, W * 0.29, 0);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  for (const dz of [-W * 0.1, W * 0.1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(W * 0.05, 8, 6), eyeMat);
    eye.position.set(W * 0.36, W * 0.02, dz);
    eye.scale.set(0.6, 1.4, 1);
    head.add(eye);
  }
  const mask = new THREE.Mesh(new THREE.TorusGeometry(W * 0.22, W * 0.025, 6, 16, Math.PI), toon(0xdddddd));
  mask.position.set(W * 0.36, -W * 0.06, 0);
  mask.rotation.set(0, Math.PI / 2, Math.PI);
  face.castShadow = true;
  helmet.castShadow = true;
  head.add(face, helmet, stripe, mask);
  body.add(head);

  // Ring on the ground: white while blocking or being blocked.
  const ring = new THREE.Mesh(new THREE.RingGeometry(W * 0.5, W * 0.62, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  root.add(ring);

  const heading = p.side === 'off' ? 0 : Math.PI;
  root.rotation.y = heading;
  return { root, body, legL, legR, armL, armR, ring, phase: Math.random() * Math.PI * 2, heading };
}

function buildBall() {
  const g = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), toon(0x8b4a1c));
  ball.scale.set(1.6, 1, 1);
  ball.castShadow = true;
  const lace = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.03, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  lace.position.y = 0.27;
  g.add(ball, lace);
  return g;
}

// ---------------------------------------------------------------- viewer

type CameraMode = 'broadcast' | 'behind' | 'follow' | 'overhead';

export interface Replay3D {
  close(): void;
}

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const angleLerp = (a: number, b: number, f: number) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * f;
};

/**
 * Opens a full-window 3D replay of a recorded play. `describe` turns the result
 * into the text shown when the play ends.
 */
export function open3DReplay(result: PlayResult, describe: (r: PlayResult) => string): Replay3D {
  const frames: Frame[] = result.frames ?? [];
  if (frames.length === 0) throw new Error('This play has no recorded frames.');
  const dt = frames.length > 1 ? frames[1].t - frames[0].t : 0.05;
  const duration = frames[frames.length - 1].t;

  // ---- DOM overlay
  const overlay = document.createElement('div');
  overlay.className = 'replay3d';
  overlay.innerHTML = `
    <div class="r3-bar">
      <button data-a="play">⏸ Pause</button>
      <button data-a="restart">⟲ Restart</button>
      <label>Speed <select data-a="speed"><option>0.25</option><option>0.5</option><option selected>1</option><option>2</option></select></label>
      <label>Camera <select data-a="camera">
        <option value="broadcast">Broadcast</option>
        <option value="behind">Behind offense</option>
        <option value="follow">Follow ball</option>
        <option value="overhead">Overhead</option>
      </select></label>
      <input data-a="scrub" type="range" min="0" max="${duration}" step="0.01" value="0">
      <span class="r3-clock"></span>
      <span class="r3-result"></span>
      <button data-a="close" class="r3-close" title="Close (Esc)">✕ Close</button>
    </div>
    <div class="r3-stage"></div>
    <div class="r3-log"></div>`;
  document.body.append(overlay);
  const q = <T extends HTMLElement>(sel: string) => overlay.querySelector(sel) as T;
  const stage = q<HTMLDivElement>('.r3-stage');
  const playBtn = q<HTMLButtonElement>('[data-a=play]');
  const speedSel = q<HTMLSelectElement>('[data-a=speed]');
  const camSel = q<HTMLSelectElement>('[data-a=camera]');
  const scrub = q<HTMLInputElement>('[data-a=scrub]');
  const clock = q<HTMLSpanElement>('.r3-clock');
  const resultEl = q<HTMLSpanElement>('.r3-result');
  const logEl = q<HTMLDivElement>('.r3-log');

  // ---- three.js scene
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  stage.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.sky);
  scene.fog = new THREE.Fog(COLORS.sky, 90, 200);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a6b3a, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 150 });
  scene.add(sun, sun.target);
  buildField(scene);

  // Line of scrimmage and first-down-style marker from the snap.
  const snapC = frames[0].players.find((p) => p.slot === 'C');
  const los = (snapC ? snapC.x : frames[0].ball.x) + 0.6;
  const losLine = new THREE.Mesh(new THREE.PlaneGeometry(0.3, FIELD.width), new THREE.MeshBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.85 }));
  losLine.rotation.x = -Math.PI / 2;
  losLine.position.set(los, 0.025, FIELD.width / 2);
  scene.add(losLine);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);

  const ids = frames[0].players.map((p) => p.id);
  const chars = new Map<string, Character>();
  frames[0].players.forEach((p, i) => {
    const c = buildCharacter(p, i);
    chars.set(p.id, c);
    scene.add(c.root);
  });
  const ball = buildBall();
  scene.add(ball);
  const ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.3, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25 }));
  ballShadow.rotation.x = -Math.PI / 2;
  ballShadow.scale.set(1.5, 1, 1);
  scene.add(ballShadow);

  // ---- playback state
  let t = 0;
  let playing = true;
  let last = performance.now();
  let raf = 0;
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  let camInit = false;

  const byId = (f: Frame) => new Map(f.players.map((p) => [p.id, p]));
  const frameMaps = frames.map(byId);

  function sample(time: number) {
    const i = Math.max(0, Math.min(frames.length - 2, Math.floor(time / dt)));
    const f = frames.length > 1 ? Math.max(0, Math.min(1, (time - frames[i].t) / dt)) : 0;
    return { i, f, a: frames[i], b: frames[Math.min(i + 1, frames.length - 1)] };
  }

  /** Who holds the ball: the sim puts a held ball at the carrier's spot, 1 yard up. */
  function carrierAt(fr: Frame): FramePlayer | undefined {
    if (Math.abs(fr.ball.z - 1) > 0.01) return undefined;
    return fr.players.find((p) => Math.abs(p.x - fr.ball.x) < 0.02 && Math.abs(p.y - fr.ball.y) < 0.02);
  }

  function update(time: number, realDt: number) {
    const { i, f, a, b } = sample(time);
    const ma = frameMaps[i];
    const mb = frameMaps[Math.min(i + 1, frames.length - 1)];
    const ahead = frameMaps[Math.min(i + 3, frames.length - 1)];
    const behind = frameMaps[Math.max(i - 1, 0)];
    const carrier = carrierAt(f < 0.5 ? a : b);

    for (const id of ids) {
      const c = chars.get(id)!;
      const pa = ma.get(id)!;
      const pb = mb.get(id) ?? pa;
      const x = lerp(pa.x, pb.x, f);
      const y = lerp(pa.y, pb.y, f);
      c.root.position.set(x, 0, y);

      // Velocity from neighbouring frames, for facing and the run cycle.
      const pn = ahead.get(id) ?? pb;
      const pp = behind.get(id) ?? pa;
      const span = Math.max(dt, (Math.min(i + 3, frames.length - 1) - Math.max(i - 1, 0)) * dt);
      const vx = (pn.x - pp.x) / span;
      const vy = (pn.y - pp.y) / span;
      const speed = Math.hypot(vx, vy);
      if (speed > 0.8) c.heading = Math.atan2(-vy, vx);
      else if (pa.engaged) c.heading = pa.side === 'off' ? 0 : Math.PI;
      c.root.rotation.y = angleLerp(c.root.rotation.y, c.heading, Math.min(1, realDt * 12));

      // Run cycle: stride rate grows with speed.
      c.phase += realDt * (4 + speed * 1.1) * (speed > 0.4 ? 1 : 0);
      const swing = Math.min(1, speed / 7) * 0.9;
      c.legL.rotation.z = Math.sin(c.phase) * swing;
      c.legR.rotation.z = -Math.sin(c.phase) * swing;
      c.armL.rotation.z = -Math.sin(c.phase) * swing * 0.9;
      c.armR.rotation.z = Math.sin(c.phase) * swing * 0.9;
      c.body.position.y = Math.abs(Math.sin(c.phase)) * 0.08 * Math.min(1, speed / 4);
      // Lean into blocks and sprints.
      const lean = pa.engaged ? -0.35 : -Math.min(0.25, speed * 0.025);
      c.body.rotation.z = lerp(c.body.rotation.z, lean, Math.min(1, realDt * 8));
      if (pa.engaged) {
        c.armL.rotation.z = c.armR.rotation.z = 1.3;
      }
      // Ball carrier tucks the ball under the right arm.
      if (carrier && carrier.id === id) c.armR.rotation.z = 0.6;

      const ringMat = c.ring.material as THREE.MeshBasicMaterial;
      ringMat.opacity = pa.engaged ? 0.9 : carrier?.id === id ? 0.0 : 0;
    }

    // Ball: tucked with the carrier, otherwise the recorded flight.
    if (carrier) {
      const c = chars.get(carrier.id)!;
      const h = c.root.rotation.y;
      const side = 0.45;
      ball.position.set(c.root.position.x + Math.cos(h) * 0.2 + Math.sin(h) * side, 1.05, c.root.position.z - Math.sin(h) * 0.2 + Math.cos(h) * side);
      ball.rotation.set(0, h, 0.4);
    } else {
      const bx = lerp(a.ball.x, b.ball.x, f);
      const by = lerp(a.ball.y, b.ball.y, f);
      const bz = lerp(a.ball.z, b.ball.z, f);
      ball.position.set(bx, Math.max(0.17, bz), by);
      const dx = b.ball.x - a.ball.x;
      const dy = b.ball.y - a.ball.y;
      if (Math.hypot(dx, dy) > 0.01) ball.rotation.set(time * 25, Math.atan2(-dy, dx), 0, 'YXZ');
    }
    ballShadow.position.set(ball.position.x, 0.02, ball.position.z);

    // HUD.
    const cur = frames[Math.min(frames.length - 1, Math.round(time / dt))];
    clock.textContent = `t = ${cur.t.toFixed(2)}s`;
    scrub.value = String(time);
    const done = time >= duration - 1e-6;
    resultEl.textContent = done ? describe(result) : '';
    playBtn.textContent = playing ? '⏸ Pause' : '▶ Play';
    const lines = result.events.filter((e) => e.t <= time + 1e-6).slice(-4);
    logEl.textContent = lines.map((e) => `${e.t.toFixed(2)}s  ${e.text}`).join('\n');
  }

  function updateCamera(realDt: number, snap: boolean) {
    const focus = ball.position;
    const mode = camSel.value as CameraMode;
    const pos = new THREE.Vector3();
    const look = new THREE.Vector3();
    switch (mode) {
      case 'broadcast':
        look.set(focus.x + 3, 0, FIELD.width / 2 + (focus.z - FIELD.width / 2) * 0.5);
        pos.set(look.x - 2, 16, FIELD.width + 22);
        break;
      case 'behind':
        look.set(focus.x + 10, 1, focus.z * 0.6 + (FIELD.width / 2) * 0.4);
        pos.set(focus.x - 16, 9, look.z);
        break;
      case 'follow':
        look.set(focus.x + 2, 1, focus.z);
        pos.set(focus.x - 9, 5, focus.z + 6);
        break;
      case 'overhead':
        look.set(focus.x + 4, 0, FIELD.width / 2);
        pos.set(focus.x + 4, 52, FIELD.width / 2 + 0.01);
        break;
    }
    const k = snap || !camInit ? 1 : Math.min(1, realDt * 3);
    camPos.lerp(pos, k);
    camLook.lerp(look, k);
    if (!camInit) {
      camPos.copy(pos);
      camLook.copy(look);
      camInit = true;
    }
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    // Keep the shadow box centred on the action.
    sun.position.set(camLook.x - 15, 40, camLook.z - 20);
    sun.target.position.copy(camLook);
  }

  function resize() {
    const w = stage.clientWidth || window.innerWidth;
    const h = stage.clientHeight || window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function render(realDt: number, snapCam = false) {
    update(t, realDt);
    updateCamera(realDt, snapCam);
    renderer.render(scene, camera);
  }

  function loop(now: number) {
    const realDt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing) {
      t += realDt * Number(speedSel.value);
      if (t >= duration) {
        t = duration;
        playing = false;
      }
    }
    render(playing ? realDt : realDt * 0.5);
    raf = requestAnimationFrame(loop);
  }

  // ---- controls
  playBtn.onclick = () => {
    if (!playing && t >= duration) t = 0;
    playing = !playing;
  };
  q<HTMLButtonElement>('[data-a=restart]').onclick = () => {
    t = 0;
    playing = true;
  };
  scrub.oninput = () => {
    t = Number(scrub.value);
    playing = false;
  };
  camSel.onchange = () => render(0, true);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') api.close();
    if (e.key === ' ' && e.target === document.body) {
      e.preventDefault();
      playBtn.click();
    }
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', resize);
  q<HTMLButtonElement>('[data-a=close]').onclick = () => api.close();

  const api: Replay3D = {
    close() {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', resize);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            (m as THREE.MeshBasicMaterial).map?.dispose();
            m.dispose();
          }
        }
      });
      renderer.dispose();
      overlay.remove();
      document.body.classList.remove('r3-open');
    },
  };

  document.body.classList.add('r3-open');
  resize();
  render(0, true);
  last = performance.now();
  raf = requestAnimationFrame(loop);
  // Exposed for automated screenshots: jump to a time and draw once.
  (overlay as unknown as { seek: (s: number) => void }).seek = (s: number) => {
    t = Math.min(duration, Math.max(0, s));
    playing = false;
    render(0.05, true);
  };
  return api;
}
