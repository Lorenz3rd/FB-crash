/**
 * 3D replay of a simulated play, drawn with Three.js.
 *
 * This file only *reads* a finished PlayResult or KickResult (its recorded frames and events).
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
import type { Frame, FramePlayer } from '../src/sim';
import { BODY, fieldFor, FieldSpec, GameMode } from '../src/sim';

/** The field being drawn: 7v7 by default, set by each open*() call from its `mode` option. */
let F: FieldSpec = fieldFor('7v7');
import { buildCues, createAudio } from './audio';
import { Action, choreograph, Choreography, isKick, looseBallAt, Ragdoll, ragdollAt, Recorded } from './anim';
import { hasModel, instantiateModel, preloadModels } from './models';
import { buildOf, widthOf } from '../src/game/characters';
import { HUMAN, kindOf } from '../src/game/characters';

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
  const { length, width, endZone } = F;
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
  /** Everything above the hips, pivoting at the waist (so blockers bend over, not tip from the ankles). */
  upper: THREE.Group;
  head: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  ring: THREE.Mesh;
  /** Point in the right hand where a carried ball sits. */
  ballAnchor: THREE.Object3D;
  /** Body width in yards (the same width the simulation gives the player). */
  width: number;
  /** The look it was built with (lookKey), to rebuild it when the roster changes. */
  look: string;
  phase: number;
  heading: number;
}

/**
 * How one player looks: the name on their jersey and their height. Players without one
 * show their position on the jersey and are built at the standard height.
 */
export interface PlayerLook {
  label: string;
  /** Height in inches; the model is built for LOOK_BASE_HEIGHT and scaled from there. */
  height: number;
  /** Character id (src/game/characters.ts); picks a custom outfit and hair if there is one. */
  kind?: string;
}

/**
 * Custom bodies for some roster characters. Only the helmet is in the team's color: the
 * clothes are the character's own. `overalls` is a stocky build in a work shirt and overalls
 * with boots; `dress` is a slim build in a long gown with gloves.
 */
interface Outfit {
  /** `creature`: no clothes; fur or scales (`top`) with a lighter face and belly (`skin`, `belly`). */
  /** `round`: a ball-shaped body (stubby limbs). `tunic`: a short belted tunic over tights. */
  style: 'overalls' | 'dress' | 'creature' | 'round' | 'tunic';
  /** Shirt (overalls) or bodice and gown (dress). */
  top: number;
  /** Overalls, or the gown's trim and puffed sleeves. */
  bottom: number;
  /** Boots or shoes. */
  shoes: number;
  /** Gloves (dress) or hands (overalls, skin when missing). */
  gloves?: number;
  hair: number;
  hairStyle: 'short' | 'long' | 'ponytail' | 'spiky' | 'bun' | 'none';
  skin: number;
  nose?: boolean;
  /** Small charms on the sides of the helmet. */
  charm?: number;
  /** Creature parts. */
  belly?: number;
  /** Spiked shell on the back: shell color, spike color. */
  shell?: [number, number];
  tail?: boolean;
  /** Swept-back quills behind the head. */
  quills?: boolean;
  muzzle?: boolean;
  ears?: boolean;
  /** Arm length multiplier (long-armed apes). */
  reach?: number;
  /** A cape down the back. */
  cape?: number;
  /** Long pointed ears (skin colored). */
  pointyEars?: boolean;
  /** A belt at the waist. */
  belt?: number;
  /** Covers the face (a mask or wrap) in this color, leaving the eyes. */
  mask?: number;
  /** One armored shoulder. */
  pauldron?: number;
  /** A sword or blade on the back. */
  sword?: number;
  /** Quill color when not the body color. */
  quillColor?: number;
}
const OUTFITS: Record<string, Outfit> = {
  mario: { style: 'overalls', top: 0xf4efe2, bottom: 0xd8312a, shoes: 0x6b3b1c, hair: 0x4a2a14, hairStyle: 'short', skin: 0xffcf9f, nose: true },
  luigi: { style: 'overalls', top: 0xf4efe2, bottom: 0x2e9a4a, shoes: 0x6b3b1c, hair: 0x3a2412, hairStyle: 'short', skin: 0xffcf9f, nose: true },
  peach: { style: 'dress', top: 0xff8fc8, bottom: 0xff5fae, shoes: 0xe0408a, gloves: 0xffffff, hair: 0xf5d24a, hairStyle: 'long', skin: 0xffe0c8, charm: 0x4aa8ff },
  wario: { style: 'overalls', top: 0xffd83a, bottom: 0x3a3a48, shoes: 0x3b6b2c, gloves: 0xffffff, hair: 0x2a1a10, hairStyle: 'short', skin: 0xffc890, nose: true },
  bowser: { style: 'creature', top: 0xe89a3a, bottom: 0xe89a3a, belly: 0xfff0b8, shoes: 0xfff0b8, hair: 0, hairStyle: 'none', skin: 0xf0b050, muzzle: true, shell: [0x6b4a2a, 0xf4efe2], tail: true },
  'donkey-kong': { style: 'creature', top: 0x6b3f22, bottom: 0x6b3f22, belly: 0xd9a878, shoes: 0x4a2a14, hair: 0, hairStyle: 'none', skin: 0xd9a878, muzzle: true, ears: true, reach: 1.3 },
  sonic: { style: 'creature', top: 0x2a6cf0, bottom: 0x2a6cf0, belly: 0xffe0b8, shoes: 0x2fb84a, gloves: 0xffffff, hair: 0, hairStyle: 'none', skin: 0xffe0b8, muzzle: true, ears: true, quills: true },
  yoshi: { style: 'creature', top: 0x5ac85a, bottom: 0x5ac85a, belly: 0xfafaf0, shoes: 0xe8642a, hair: 0, hairStyle: 'none', skin: 0x5ac85a, muzzle: true, shell: [0xd83a2a, 0xfafaf0], tail: true },
  'diddy-kong': { style: 'creature', top: 0x7a4a26, bottom: 0x7a4a26, belly: 0xe8b888, shoes: 0x7a4a26, hair: 0, hairStyle: 'none', skin: 0xe8b888, muzzle: true, ears: true, reach: 1.2, tail: true },
  'bowser-jr': { style: 'creature', top: 0xf0b040, bottom: 0xf0b040, belly: 0xfff0b8, shoes: 0xfff0b8, hair: 0, hairStyle: 'none', skin: 0xf4c060, muzzle: true, shell: [0x3a8a3a, 0xfafaf0], tail: true },
  'king-k-rool': { style: 'creature', top: 0x6fa040, bottom: 0x6fa040, belly: 0xf0d060, shoes: 0x6fa040, hair: 0, hairStyle: 'none', skin: 0x7fb04a, muzzle: true, cape: 0xc02a2a, tail: true },
  'king-dedede': { style: 'creature', top: 0x3a5cc8, bottom: 0xd83a3a, belly: 0xfafaf0, shoes: 0xe8b830, hair: 0, hairStyle: 'none', skin: 0xfafaf0, muzzle: true, cape: 0xd83a3a, belt: 0xe8b830 },
  kirby: { style: 'round', top: 0xffa8c8, bottom: 0xffa8c8, shoes: 0xd8303a, hair: 0, hairStyle: 'none', skin: 0xffc0d8 },
  'meta-knight': { style: 'round', top: 0x2a3a8a, bottom: 0x2a3a8a, shoes: 0x8a3a9a, hair: 0, hairStyle: 'none', skin: 0x1a1a2a, mask: 0xc8ccd4, cape: 0x3a2a6a, sword: 0xe8d040 },
  link: { style: 'tunic', top: 0x3a9a3a, bottom: 0xf0ead8, shoes: 0x6b3b1c, gloves: 0x8a5a2a, hair: 0xe8c860, hairStyle: 'short', skin: 0xffd8b0, pointyEars: true, belt: 0x6b3b1c, sword: 0x4a6ad8 },
  zelda: { style: 'dress', top: 0xf4eef0, bottom: 0xd860a0, shoes: 0xd860a0, gloves: 0xffffff, hair: 0x7a4a26, hairStyle: 'long', skin: 0xffe0c8, pointyEars: true, charm: 0xe8c840 },
  sheik: { style: 'creature', top: 0x34426a, bottom: 0x34426a, belly: 0xf0ead8, shoes: 0x34426a, gloves: 0xf0ead8, hair: 0xe8c860, hairStyle: 'short', skin: 0xffd8b0, mask: 0xf0ead8, pointyEars: true },
  ganondorf: { style: 'tunic', top: 0x2a2a30, bottom: 0x3a3a40, shoes: 0x2a2a30, gloves: 0x4a4a50, hair: 0xc8401e, hairStyle: 'short', skin: 0x9a8a6a, pointyEars: true, nose: true, cape: 0x5a1a2a, belt: 0xc8a040, pauldron: 0x6a6a70 },
  cloud: { style: 'creature', top: 0x2a2a4a, bottom: 0x2a2a4a, belly: 0x3a3a5a, shoes: 0x4a3020, gloves: 0x3a2a20, hair: 0xf0d860, hairStyle: 'spiky', skin: 0xffd8b0, belt: 0x6b4a2a, pauldron: 0xb8bcc4, sword: 0x9aa0a8 },
  bayonetta: { style: 'dress', top: 0x1a1a22, bottom: 0x3a3a48, shoes: 0x1a1a22, gloves: 0x1a1a22, hair: 0x1a1a22, hairStyle: 'bun', skin: 0xf0d0b8, charm: 0xd8b040 },
  daisy: { style: 'dress', top: 0xffb347, bottom: 0xff8a1f, shoes: 0xff8a1f, gloves: 0xffffff, hair: 0x9a4a1e, hairStyle: 'ponytail', skin: 0xf0c090, charm: 0x4fd06a },
};
export const LOOK_BASE_HEIGHT = 72;
// A character is built again once its model file loads (hasModel turns true).
const lookKey = (l?: PlayerLook) => (l ? `${l.label}|${l.height}|${l.kind ?? ''}|${hasModel(l.kind) ? 'file' : 'code'}` : '');

export interface TeamColors {
  jersey: number;
  trim: number;
  helmet: number;
}

/**
 * A football helmet of radius r, facing +x: a glossy shell in the team color with a face opening,
 * a center stripe, ear holes, a gray cage face mask (two bars across, one down the middle,
 * side mounts) and a white chin cup.
 */
function buildHelmet(r: number, color: number): THREE.Group {
  const g = new THREE.Group();
  const shellMat = new THREE.MeshPhongMaterial({ color, shininess: 90, specular: 0x666666, side: THREE.DoubleSide });
  const shell = (geo: THREE.BufferGeometry) => {
    const m = new THREE.Mesh(geo, shellMat);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  // Crown all round down to the brow, then the sides and back down past the ears with the face
  // left open (three.js spheres put phi = PI at +x). Slightly long front to back, like a real shell.
  const brow = 1.2;
  shell(new THREE.SphereGeometry(r, 28, 12, 0, Math.PI * 2, 0, brow));
  const open = 1.25;
  shell(new THREE.SphereGeometry(r, 28, 12, Math.PI + open / 2, Math.PI * 2 - open, brow, 2.25 - brow));
  g.scale.set(1.08, 1, 0.98);
  // Brow edge and the rim of the face opening.
  const rimMat = toon(0x222222);
  const browRim = new THREE.Mesh(new THREE.TorusGeometry(r * Math.sin(brow), r * 0.035, 6, 20, open + 0.15), rimMat);
  browRim.position.y = r * Math.cos(brow);
  browRim.rotation.set(Math.PI / 2, 0, -(open + 0.15) / 2);
  g.add(browRim);

  // Center stripe over the crown, front to back.
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(r * 1.005, r * 0.07, 6, 28, Math.PI * 0.82), toon(0xffffff));
  stripe.scale.z = 0.5;
  stripe.rotation.z = Math.PI * 0.09;
  g.add(stripe);

  // Ear holes.
  for (const sz of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.CircleGeometry(r * 0.12, 12), toon(0x1a1a1a));
    ear.position.set(-r * 0.05, -r * 0.3, sz * r * 0.985);
    if (sz < 0) ear.rotation.y = Math.PI;
    g.add(ear);
  }

  // Face mask: two curved bars across the front and a center bar down to the chin.
  const barMat = new THREE.MeshPhongMaterial({ color: 0xb8bcc2, shininess: 60 });
  const bar = (y: number, radius: number, arc: number) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(radius, r * 0.045, 6, 20, arc), barMat);
    m.position.y = y;
    m.rotation.set(Math.PI / 2, 0, -arc / 2);
    m.castShadow = true;
    g.add(m);
  };
  bar(-r * 0.12, r * 1.08, 1.9);
  bar(-r * 0.42, r * 1.02, 1.7);
  const center = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.045, r * 0.045, r * 0.42, 6), barMat);
  center.position.set(r * 1.06, -r * 0.3, 0);
  g.add(center);
  // Mounts where the bars meet the shell, beside the cheeks.
  for (const sz of [-1, 1]) {
    const mount = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.045, r * 0.045, r * 0.4, 6), barMat);
    mount.position.set(r * 0.62, -r * 0.27, sz * r * 0.84);
    g.add(mount);
  }
  // Chin cup and strap.
  const cup = new THREE.Mesh(new THREE.SphereGeometry(r * 0.2, 10, 8), toon(0xffffff));
  cup.position.set(r * 0.62, -r * 0.72, 0);
  cup.scale.set(0.7, 0.55, 1);
  g.add(cup);
  return g;
}

/**
 * A character from a model file (web/models.ts): the file's limbs on the same hip and shoulder
 * pivots the code-built body uses, so every animation works the same, plus the team helmet.
 */
function buildModelCharacter(p: FramePlayer, index: number, team: TeamColors, look: PlayerLook): Character | undefined {
  // Fitted so the top of the head (under the helmet) is where the built-in body's is.
  const m = look.kind ? instantiateModel(look.kind, BODY.height * 0.95) : undefined;
  if (!m) return undefined;
  const W = BODY.width;
  const root = new THREE.Group();
  const { body, legL, legR, armL, armR } = m;
  root.add(body);

  // Team helmet: at the "Helmet" empty (its size sets the helmet's), else fitted around "Head".
  const helmetR = W * 0.33;
  if (m.helmet) {
    const helmet = buildHelmet(helmetR, team.helmet);
    helmet.scale.setScalar(1 / m.scale); // the empty's own size in the file sets the helmet's
    m.helmet.add(helmet);
  } else if (m.head) {
    body.updateMatrixWorld(true);
    const hb = new THREE.Box3().setFromObject(m.head);
    const c = hb.getCenter(new THREE.Vector3());
    const size = hb.getSize(new THREE.Vector3());
    const helmet = buildHelmet(helmetR, team.helmet);
    helmet.position.copy(c);
    helmet.scale.setScalar((Math.max(size.y, size.z) * 0.55) / helmetR);
    body.add(helmet);
  }

  // Ball sits at the bottom of the right arm.
  body.updateMatrixWorld(true);
  const armBox = new THREE.Box3().setFromObject(armR);
  const ballAnchor = new THREE.Object3D();
  ballAnchor.position.set(W * 0.12, armBox.isEmpty() ? -BODY.height * 0.25 : armBox.min.y - armR.position.y + W * 0.08, -W * 0.08);
  armR.add(ballAnchor);

  // Hip pieces stay with the legs; everything else bends at the waist.
  const upper = new THREE.Group();
  upper.position.y = WAIST;
  body.add(upper);
  body.updateMatrixWorld(true);
  for (const h of m.hips) body.attach(h);
  for (const child of [...body.children]) if (child !== legL && child !== legR && child !== upper && !m.hips.includes(child)) upper.attach(child);

  const ring = new THREE.Mesh(new THREE.RingGeometry(W * 0.5, W * 0.62, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  root.add(ring);

  body.scale.setScalar(look.height / LOOK_BASE_HEIGHT);
  const heading = p.side === 'off' ? 0 : Math.PI;
  root.rotation.y = heading;
  return { root, body, upper, head: m.helmet ?? m.head ?? upper, legL, legR, armL, armR, ring, ballAnchor, width: look?.kind ? widthOf(look.kind) : BODY.width, look: lookKey(look), phase: (index * 1.7) % (Math.PI * 2), heading };
}

function buildCharacter(p: FramePlayer, index: number, colors?: Partial<Record<'off' | 'def', TeamColors>>, look?: PlayerLook): Character {
  const team = colors?.[p.side] ?? COLORS[p.side];
  const fromFile = look && buildModelCharacter(p, index, team, look);
  if (fromFile) return fromFile;
  const H = BODY.height; // 2 yards tall
  const W = BODY.width; // 1 yard wide
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const outfit = look?.kind ? OUTFITS[look.kind] : undefined;
  const dress = outfit?.style === 'dress';
  const creature = outfit?.style === 'creature';
  const skin = toon(outfit ? outfit.skin : COLORS.skin[index % COLORS.skin.length]);
  // Jersey and pants: the team's, or the character's own clothes (only the helmet stays team-colored).
  const jersey = toon(outfit ? outfit.top : team.jersey);
  const trim = outfit ? (dress ? skin : toon(outfit.bottom)) : toon(team.trim);
  const handMat = outfit?.gloves !== undefined ? toon(outfit.gloves) : creature ? jersey : skin;

  // Legs pivot at the hip.
  const leg = (dz: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, H * 0.42, dz);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(W * (dress ? 0.08 : 0.13), H * 0.26, 4, 8), trim);
    m.position.y = -H * 0.2;
    m.castShadow = true;
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(W * (dress ? 0.24 : 0.32), W * 0.14, W * (dress ? 0.16 : 0.22)), toon(outfit ? outfit.shoes : 0x222222));
    shoe.position.set(W * 0.07, -H * 0.4, 0);
    pivot.add(m, shoe);
    body.add(pivot);
    return pivot;
  };
  const legL = leg(-W * 0.17);
  const legR = leg(W * 0.17);
  legL.name = 'LegL';
  legR.name = 'LegR';

  // Torso: a rounded barrel with shoulder pads.
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(W * 0.34, H * 0.16, 6, 12), jersey);
  torso.position.y = H * 0.58;
  torso.scale.set(0.8, 1, 1);
  torso.castShadow = true;
  const pads = new THREE.Mesh(new THREE.BoxGeometry(W * 0.55, W * 0.18, W * 0.95), jersey);
  pads.position.y = H * 0.7;
  pads.castShadow = true;
  body.add(torso, pads);

  // Jersey label on the back and chest (characters with their own model wear no jersey, so no name).
  const text = look?.label ?? p.slot;
  const label = outfit ? undefined : textTexture(text, 256, 64, '#ffffff', Math.min(46, Math.floor(480 / Math.max(4, text.length))));
  if (label) for (const sx of [-1, 1]) {
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.9, W * 0.225), new THREE.MeshBasicMaterial({ map: label, transparent: true }));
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
    const hand = new THREE.Mesh(new THREE.SphereGeometry(W * 0.11, 10, 8), handMat);
    hand.position.y = -H * 0.26;
    pivot.add(m, hand);
    body.add(pivot);
    return pivot;
  };
  const armL = arm(-W * 0.5);
  const armR = arm(W * 0.5);
  armL.name = 'ArmL';
  armR.name = 'ArmR';
  const ballAnchor = new THREE.Object3D();
  ballAnchor.position.set(W * 0.12, -H * 0.25, -W * 0.08);
  armR.add(ballAnchor);

  // Big cartoon head with a helmet and face.
  const head = new THREE.Group();
  head.position.y = H * 0.86;
  head.name = 'Head';
  const helmetSpot = new THREE.Group();
  helmetSpot.name = 'Helmet';
  helmetSpot.add(buildHelmet(W * 0.33, team.helmet));
  head.add(helmetSpot);
  // The face sits in the helmet's front opening (+x).
  const face = new THREE.Mesh(new THREE.SphereGeometry(W * 0.24, 16, 12), skin);
  face.position.set(W * 0.1, -W * 0.05, 0);
  face.castShadow = true;
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  for (const dz of [-W * 0.09, W * 0.09]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(W * 0.045, 8, 6), eyeMat);
    eye.position.set(W * 0.325, W * 0.0, dz);
    eye.scale.set(0.6, 1.4, 1);
    head.add(eye);
  }
  head.add(face);
  if (outfit) {
    const hairMat = toon(outfit.hair);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    // Hair pokes out under the back of the helmet.
    if (outfit.hairStyle === 'short') {
      add(head, new THREE.SphereGeometry(W * 0.2, 10, 8), hairMat, -W * 0.22, -W * 0.2, 0, 1, 0.7, 1.5);
      for (const dz of [-1, 1]) add(head, new THREE.SphereGeometry(W * 0.08, 8, 6), hairMat, W * 0.02, -W * 0.14, dz * W * 0.27, 1, 1.3, 0.8);
    } else if (outfit.hairStyle === 'long') {
      // Long hair down the back, past the shoulders.
      add(head, new THREE.CapsuleGeometry(W * 0.2, W * 0.75, 4, 10), hairMat, -W * 0.3, -W * 0.5, 0, 0.7, 1, 1.45);
    } else if (outfit.hairStyle === 'spiky') {
      // Big spikes sticking out from under the helmet, back and sides.
      for (const [y, dz, rx, rz] of [[-0.05, 0, 0, 2.0], [-0.25, 0.22, 0.6, 2.2], [-0.25, -0.22, -0.6, 2.2], [-0.35, 0, 0, 2.4], [0.05, 0.25, 0.9, 1.8], [0.05, -0.25, -0.9, 1.8]]) {
        const sp = add(head, new THREE.ConeGeometry(W * 0.1, W * 0.42, 6), hairMat, -W * 0.3, W * y, W * dz);
        sp.rotation.set(rx, 0, rz);
      }
    } else if (outfit.hairStyle === 'bun') {
      add(head, new THREE.SphereGeometry(W * 0.17, 10, 8), hairMat, -W * 0.38, -W * 0.05, 0);
      add(head, new THREE.SphereGeometry(W * 0.22, 10, 8), hairMat, -W * 0.2, -W * 0.22, 0, 0.9, 0.7, 1.3);
    } else if (outfit.hairStyle === 'ponytail') {
      add(head, new THREE.SphereGeometry(W * 0.24, 10, 8), hairMat, -W * 0.2, -W * 0.18, 0, 0.9, 0.8, 1.35);
      const tail = add(head, new THREE.CapsuleGeometry(W * 0.1, W * 0.42, 4, 8), hairMat, -W * 0.46, -W * 0.32, 0);
      tail.rotation.z = 0.5;
    }
    if (outfit.pointyEars) {
      for (const dz of [-1, 1]) {
        const ear = add(head, new THREE.ConeGeometry(W * 0.06, W * 0.3, 6), skin, -W * 0.02, -W * 0.05, dz * W * 0.36);
        ear.rotation.x = dz * (Math.PI / 2 - 0.35);
      }
    }
    if (outfit.mask !== undefined) {
      // Face wrap or mask over the lower face (eyes stay visible above it).
      add(head, new THREE.SphereGeometry(W * 0.25, 14, 10, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48), toon(outfit.mask), W * 0.1, -W * 0.05, 0);
    }
    if (outfit.nose) add(head, new THREE.SphereGeometry(W * 0.085, 8, 6), skin, W * 0.4, -W * 0.03, 0);
    if (outfit.charm !== undefined) {
      const c = toon(outfit.charm);
      for (const dz of [-1, 1]) add(head, new THREE.SphereGeometry(W * 0.07, 8, 6), c, W * 0.05, W * 0.12, dz * W * 0.31);
    }

    const bottom = toon(outfit.bottom);
    if (outfit.style === 'overalls') {
      // Bib, straps and buttons over the shirt; a round, stocky middle.
      torso.scale.set(0.95, 1, 1.05);
      add(body, new THREE.BoxGeometry(W * 0.12, H * 0.17, W * 0.46), bottom, W * 0.24, H * 0.55, 0);
      add(body, new THREE.CapsuleGeometry(W * 0.33, H * 0.04, 6, 12), bottom, 0, H * 0.47, 0, 0.82, 1, 1.02);
      for (const dz of [-1, 1]) {
        add(body, new THREE.BoxGeometry(W * 0.62, H * 0.17, W * 0.07), bottom, 0, H * 0.64, dz * W * 0.17).rotation.z = 0;
        add(body, new THREE.SphereGeometry(W * 0.045, 8, 6), toon(0xffd84a), W * 0.31, H * 0.62, dz * W * 0.17);
      }
      // Shorter sleeves: the shirt shows, then bare forearms.
      for (const a of [armL, armR]) add(a, new THREE.CapsuleGeometry(W * 0.105, H * 0.04, 4, 8), skin, 0, -H * 0.2, 0);
      // Chunky boots.
      for (const lg of [legL, legR]) add(lg, new THREE.SphereGeometry(W * 0.17, 10, 8), toon(outfit.shoes), W * 0.08, -H * 0.39, 0, 1.2, 0.7, 0.9);
    } else if (outfit.style === 'creature') {
      pads.visible = false;
      torso.scale.set(0.95, 1.05, 1);
      // Lighter belly and chest.
      add(body, new THREE.SphereGeometry(W * 0.3, 14, 10), toon(outfit.belly ?? outfit.skin), W * 0.1, H * 0.56, 0, 0.75, 1.15, 0.85);
      // Round shoulders instead of pads, and big feet.
      for (const dz of [-1, 1]) add(body, new THREE.SphereGeometry(W * 0.17, 10, 8), jersey, 0, H * 0.69, dz * W * 0.36);
      for (const lg of [legL, legR]) add(lg, new THREE.SphereGeometry(W * 0.17, 10, 8), toon(outfit.shoes), W * 0.1, -H * 0.39, 0, 1.4, 0.65, 0.95);
      if (outfit.reach) for (const a of [armL, armR]) a.scale.y = outfit.reach;
      if (outfit.muzzle) add(head, new THREE.SphereGeometry(W * 0.15, 12, 8), skin, W * 0.3, -W * 0.13, 0, 0.8, 0.7, 1.1);
      add(head, new THREE.SphereGeometry(W * 0.05, 8, 6), toon(0x1a1a1a), W * 0.42, -W * 0.08, 0);
      if (outfit.ears) for (const dz of [-1, 1]) add(head, new THREE.SphereGeometry(W * 0.09, 8, 6), jersey, -W * 0.02, -W * 0.05, dz * W * 0.36, 0.5, 1, 0.6);
      if (outfit.quills) {
        // Three big quills swept back from under the helmet, and a short one down the back.
        const qm = outfit.quillColor !== undefined ? toon(outfit.quillColor) : jersey;
        for (const [y, dz, tilt] of [[-0.05, 0, 0], [-0.25, 0.16, 0.25], [-0.25, -0.16, -0.25], [-0.45, 0, 0]]) {
          const q = add(head, new THREE.ConeGeometry(W * 0.11, W * 0.5, 8), qm, -W * 0.45, W * y, W * dz);
          q.rotation.set(tilt, 0, Math.PI / 2 + 0.35);
        }
      }
      if (outfit.shell) {
        // Domed shell on the back with a rim and rows of spikes.
        const [shellC, spikeC] = outfit.shell;
        add(body, new THREE.SphereGeometry(W * 0.42, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), toon(shellC), -W * 0.22, H * 0.6, 0, 0.75, 1.1, 1.05).rotation.z = Math.PI / 2;
        add(body, new THREE.TorusGeometry(W * 0.4, W * 0.05, 6, 20), toon(spikeC), -W * 0.22, H * 0.6, 0, 1, 1.1, 1.05).rotation.y = Math.PI / 2;
        const spikeMat = toon(spikeC);
        for (const [y, dz] of [[0.72, 0], [0.6, 0.2], [0.6, -0.2], [0.48, 0], [0.62, 0]] as const) {
          const sp = add(body, new THREE.ConeGeometry(W * 0.07, W * 0.18, 8), spikeMat, -W * 0.52, H * y, W * dz);
          sp.rotation.z = Math.PI / 2;
        }
        // Spiked cuffs on the wrists.
        for (const a of [armL, armR]) add(a, new THREE.TorusGeometry(W * 0.11, W * 0.035, 6, 12), toon(0x222222), 0, -H * 0.2, 0).rotation.x = Math.PI / 2;
      }
    } else if (outfit.style === 'round') {
      // One big ball for a body, stubby arms and feet.
      pads.visible = false;
      torso.visible = false;
      add(body, new THREE.SphereGeometry(W * 0.42, 20, 16), jersey, 0, H * 0.52, 0);
      for (const a of [armL, armR]) a.scale.set(1, 0.55, 1);
      for (const lg of [legL, legR]) add(lg, new THREE.SphereGeometry(W * 0.17, 10, 8), toon(outfit.shoes), W * 0.08, -H * 0.38, 0, 1.4, 0.75, 1);
      // Rosy cheeks or a visor glow.
      add(head, new THREE.SphereGeometry(W * 0.05, 8, 6), toon(outfit.mask !== undefined ? 0xffe060 : 0xff6f9a), W * 0.33, -W * 0.08, W * 0.14);
      add(head, new THREE.SphereGeometry(W * 0.05, 8, 6), toon(outfit.mask !== undefined ? 0xffe060 : 0xff6f9a), W * 0.33, -W * 0.08, -W * 0.14);
    } else if (outfit.style === 'tunic') {
      // Tunic over the shirt; tights below (legs in `bottom`), sleeves in the tunic color.
      torso.scale.set(0.85, 1, 0.95);
      pads.visible = false;
      for (const dz of [-1, 1]) add(body, new THREE.SphereGeometry(W * 0.15, 10, 8), jersey, 0, H * 0.69, dz * W * 0.36);
      for (const lg of [legL, legR]) add(lg, new THREE.CapsuleGeometry(W * 0.15, H * 0.1, 4, 8), toon(outfit.shoes), W * 0.02, -H * 0.34, 0);
    } else {
      // Slim bodice with a wide, floor-length gown.
      torso.scale.set(0.62, 1, 0.66);
      pads.visible = false;
      // Puffed sleeves at the shoulders, long gloves below.
      for (const a of [armL, armR]) {
        add(a, new THREE.SphereGeometry(W * 0.15, 10, 8), bottom, 0, -H * 0.02, 0);
        add(a, new THREE.CapsuleGeometry(W * 0.085, H * 0.09, 4, 8), handMat, 0, -H * 0.19, 0);
      }
      // A thin waistline trim and a jewel at the collar.
      add(body, new THREE.CylinderGeometry(W * 0.23, W * 0.23, H * 0.03, 16), bottom, 0, H * 0.47, 0);
      add(body, new THREE.SphereGeometry(W * 0.06, 8, 6), toon(outfit.charm ?? 0x4aa8ff), W * 0.2, H * 0.67, 0);
    }
    if (outfit.cape !== undefined) {
      // A cape from the shoulders down the back.
      const cape = add(body, new THREE.CylinderGeometry(W * 0.36, W * 0.55, H * 0.6, 16, 1, true, Math.PI * 0.25, Math.PI * 1.5), toon(outfit.cape), -W * 0.08, H * 0.42, 0);
      (cape.material as THREE.Material).side = THREE.DoubleSide;
      cape.rotation.y = Math.PI / 2;
    }
    if (outfit.belt !== undefined) add(body, new THREE.CylinderGeometry(W * 0.3, W * 0.3, H * 0.04, 16), toon(outfit.belt), 0, H * 0.47, 0, 0.85, 1, 1);
    if (outfit.pauldron !== undefined) add(armL, new THREE.SphereGeometry(W * 0.17, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(outfit.pauldron), 0, W * 0.02, 0, 1, 0.8, 1);
    if (outfit.sword !== undefined) {
      // A blade across the back, hilt over the shoulder.
      const sword = new THREE.Group();
      sword.add(new THREE.Mesh(new THREE.BoxGeometry(W * 0.05, H * 0.45, W * 0.12), toon(0xd8dce4)));
      const guard = new THREE.Mesh(new THREE.BoxGeometry(W * 0.08, W * 0.06, W * 0.3), toon(outfit.sword));
      guard.position.y = H * 0.24;
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.03, W * 0.03, W * 0.2, 6), toon(0x4a3020));
      grip.position.y = H * 0.24 + W * 0.12;
      sword.add(guard, grip);
      sword.position.set(-W * 0.32, H * 0.62, 0);
      sword.rotation.x = 0.6;
      body.add(sword);
    }
  }
  body.add(head);

  // Waist pivot: move the torso, arms and head onto a group at hip height.
  const upper = new THREE.Group();
  upper.position.y = WAIST;
  body.updateMatrixWorld(true);
  body.add(upper);
  upper.updateMatrixWorld(true);
  for (const child of [...body.children]) if (child !== legL && child !== legR && child !== upper) upper.attach(child);
  if (outfit?.tail) {
    const tail = new THREE.Mesh(new THREE.ConeGeometry(W * 0.16, W * 0.75, 10), toon(outfit.top));
    tail.position.set(-W * 0.45, H * 0.3, 0);
    tail.rotation.z = Math.PI / 2 + 0.7;
    tail.castShadow = true;
    tail.name = 'HipsTail';
    body.add(tail);
  }
  if (outfit?.style === 'tunic') {
    // The tunic's skirt hangs from the hips to mid-thigh.
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.3, W * 0.42, H * 0.17, 16, 1, true), toon(outfit.top));
    (skirt.material as THREE.Material).side = THREE.DoubleSide;
    skirt.position.y = H * 0.38;
    skirt.castShadow = true;
    skirt.name = 'HipsTunic';
    body.add(skirt);
  }
  if (outfit?.style === 'dress') {
    // The gown hangs from the hips (stays put when the upper body bends) and flares to the ankles.
    const gown = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.22, W * 0.5, H * 0.4, 20, 1, true), toon(outfit.top));
    (gown.material as THREE.Material).side = THREE.DoubleSide;
    gown.position.y = H * 0.25;
    gown.castShadow = true;
    const hem = new THREE.Mesh(new THREE.TorusGeometry(W * 0.5, W * 0.04, 6, 24), toon(outfit.bottom));
    hem.rotation.x = Math.PI / 2;
    hem.position.y = H * 0.06;
    const ruffle = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.3, W * 0.38, H * 0.08, 20, 1, true), toon(outfit.bottom));
    (ruffle.material as THREE.Material).side = THREE.DoubleSide;
    ruffle.position.y = H * 0.36;
    gown.name = 'HipsGown';
    hem.name = 'HipsHem';
    ruffle.name = 'HipsRuffle';
    body.add(gown, hem, ruffle);
  }

  // Ring on the ground: white while blocking or being blocked.
  const ring = new THREE.Mesh(new THREE.RingGeometry(W * 0.5, W * 0.62, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  root.add(ring);

  // Stocky or slim builds are wider or narrower across the shoulders and hips (the same build
  // the simulation uses for the player's width, src/game/characters.ts).
  if (outfit && look?.kind) {
    const b = buildOf(look.kind);
    body.scale.set(Math.sqrt(b), 1, b);
  }
  // Taller or shorter characters: the whole body scales with height (the ring on the ground doesn't).
  if (look) body.scale.multiplyScalar(look.height / LOOK_BASE_HEIGHT);

  const heading = p.side === 'off' ? 0 : Math.PI;
  root.rotation.y = heading;
  return { root, body, upper, head, legL, legR, armL, armR, ring, ballAnchor, width: look?.kind ? widthOf(look.kind) : BODY.width, look: lookKey(look), phase: (index * 1.7) % (Math.PI * 2), heading };
}

function buildBall() {
  const g = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), toon(0x8b4a1c));
  ball.scale.set(1.6, 1, 1);
  ball.castShadow = true;
  const lace = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.03, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  lace.position.y = 0.27;
  g.add(ball, lace);
  g.scale.setScalar(0.72); // smaller ball to match the character models
  return g;
}

// ---------------------------------------------------------------- viewer

export type CameraMode = 'broadcast' | 'behind' | 'follow' | 'closeup' | 'overhead';

export interface Replay3D {
  close(): void;
}

/** Extras for the exhibition game. The developer test page passes none of these. */
export interface Replay3DOptions {
  /** Called once when the viewer closes (button or Esc). */
  onClose?: () => void;
  /** Text for the close button, e.g. "Continue ▶". */
  closeLabel?: string;
  /** Asked before the close button closes the viewer; return false to stay. */
  confirmClose?: () => boolean;
  /** Esc closes the viewer (default true). */
  closeOnEsc?: boolean;
  /** Uniform colors for each side, by who is on offense this play. */
  colors?: Partial<Record<'off' | 'def', TeamColors>>;
  /** Draw a yellow first-down line at this ball spot. */
  firstDownX?: number;
  /** A line of text shown at the top of the field, like a TV score bug. */
  hud?: string;
  /** Live game view: shows a "Pause" button in the top left that freezes the action and calls this. */
  onPause?: () => void;
  /** Camera to start with (default broadcast). */
  camera?: CameraMode;
  /** Which game mode's field to draw (default 7v7: 80 x 40 yards; 11v11: 100 x 55). */
  mode?: GameMode;
  /** Jersey name and height for each player id. Asked again whenever a player is built. */
  looks?: (id: string) => PlayerLook | undefined;
}

/** Who will be on the field for the next snap, and where the teams huddle up. */
export interface HuddleSpec {
  /** Ball spot for the next snap, in the next play's coordinates (offense attacks +x). */
  ballX: number;
  /** Every player for the next snap. */
  players: { id: string; slot: string; side: 'off' | 'def' }[];
  colors: Record<'off' | 'def', TeamColors>;
  /** The other team has the ball next: the next play's coordinates are the field turned around. */
  flip?: boolean;
  firstDownX?: number;
  hud?: string;
}

/** Options for one play run inside a live game view. */
export interface LivePlayOptions {
  colors?: Partial<Record<'off' | 'def', TeamColors>>;
  firstDownX?: number;
  hud?: string;
  /** Called once the play and its after-whistle moment have finished. */
  onDone?: () => void;
}

/**
 * A 3D view that stays open for a whole game: players break the huddle, run a play,
 * then jog back to huddle up for the next one.
 */
export interface GameView extends Replay3D {
  /** Players jog to two huddles around the next ball spot. `instant` places them there. */
  huddle(spec: HuddleSpec, instant?: boolean): void;
  /** Players break the huddle, line up, and the recorded play runs. */
  run(result: Recorded, describe: (r: Recorded) => string, opts?: LivePlayOptions): void;
  /** Camera currently shown. */
  readonly camera: CameraMode;
  /** Freeze or unfreeze the action (the game's pause). */
  setPaused(paused: boolean): void;
  /** Crowd noise on/off (remembered between sessions); returns nothing, read it back with crowdOn. */
  setCrowd(on: boolean): void;
  readonly crowdOn: boolean;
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
export function open3DReplay<R extends Recorded>(result: R, describe: (r: R) => string, opts: Replay3DOptions = {}): Replay3D {
  if (!result.frames?.length) throw new Error('This play has no recorded frames.');
  const view = createView(opts, false);
  view.run(result, describe as (r: Recorded) => string, { colors: opts.colors, firstDownX: opts.firstDownX, hud: opts.hud });
  return view;
}

/**
 * Opens a 3D view that stays up for a whole game. Call `huddle()` to put the teams in
 * their huddles and `run()` for each play.
 */
export function openGameView(opts: Replay3DOptions = {}): GameView {
  return createView(opts, true);
}

const HUDDLE_R = 1.75; // yards from the middle of a huddle to each player
/** Hip height in yards: where the upper body bends. */
const WAIST = BODY.height * 0.42;
const STAND: Pose = { bend: 0, lean: 0, roll: 0, twist: 0, lift: 0, armL: 0, armR: 0, armLx: 0.08, armRx: 0.08, legL: 0, legR: 0 };

/** Joint angles for one character. lean < 0 tips forward; arm/leg > 0 swings forward; armLx/armRx raise the arm out sideways. */
interface Pose {
  /** Bend at the waist (< 0 forward). */
  bend: number;
  /** Tip of the whole body from the feet (< 0 forward). */
  lean: number;
  /** Lean of the upper body to the side at the waist (< 0 toward the player's left). */
  bendSide?: number;
  roll: number;
  twist: number;
  lift: number;
  armL: number;
  armR: number;
  armLx: number;
  armRx: number;
  legL: number;
  legR: number;
}

/** A player moving on their own between plays (to the huddle, or from it to the line). */
interface Mover {
  sx: number;
  sz: number;
  tx: number;
  tz: number;
  /** Heading to turn to on arrival. */
  face: number;
  speed: number;
  /** Seconds before setting off (a little stagger looks less robotic). */
  delay: number;
  /** Seconds spent getting up off the ground first (0 if already standing). */
  getUp: number;
  from: Pose;
}

function createView(opts: Replay3DOptions, live: boolean): GameView {
  F = fieldFor(opts.mode);
  preloadModels();
  // ---- the current play (empty until run() is called)
  let result: Recorded | null = null;
  let describe: (r: Recorded) => string = () => '';
  let playOpts: LivePlayOptions = {};
  let frames: Frame[] = [];
  let dt = 0.05;
  let duration = 0;
  let plan: Choreography = { total: 0, actions: [], ragdolls: new Map(), endVel: new Map(), carriers: [], clashes: [] };
  let total = 0;
  let actionsFor = new Map<string, Action[]>();
  let frameMaps: Map<string, FramePlayer>[] = [];
  let lastIdx = 0;
  let ids: string[] = [];

  // ---- DOM overlay
  const overlay = document.createElement('div');
  overlay.className = live ? 'replay3d live' : 'replay3d';
  overlay.innerHTML = `
    <div class="r3-bar">
      <button data-a="play">⏸ Pause</button>
      <button data-a="restart">⟲ Restart</button>
      <label>Speed <select data-a="speed"><option>0.25</option><option>0.5</option><option selected>1</option><option>2</option></select></label>
      <label>Camera <select data-a="camera">
        <option value="broadcast">Broadcast</option>
        <option value="behind">Behind offense</option>
        <option value="follow">Follow ball</option>
        <option value="closeup">Close-up</option>
        <option value="overhead">Overhead</option>
      </select></label>
      <button data-a="mute" title="Sound on/off">🔊</button>
      <input data-a="scrub" type="range" min="0" max="0" step="0.01" value="0">
      <span class="r3-clock"></span>
      <span class="r3-result"></span>
      <button data-a="close" class="r3-close" title="Close (Esc)">✕ Close</button>
    </div>
    <div class="r3-stage"></div>
    <div class="r3-hud" hidden></div>
    <div class="r3-log"></div>`;
  document.body.append(overlay);
  const q = <T extends HTMLElement>(sel: string) => overlay.querySelector(sel) as T;
  const stage = q<HTMLDivElement>('.r3-stage');
  const playBtn = q<HTMLButtonElement>('[data-a=play]');
  const speedSel = q<HTMLSelectElement>('[data-a=speed]');
  const camSel = q<HTMLSelectElement>('[data-a=camera]');
  const scrub = q<HTMLInputElement>('[data-a=scrub]');
  const audio = createAudio();
  const muteBtn = q<HTMLButtonElement>('[data-a=mute]');
  const showMute = () => {
    muteBtn.textContent = audio.muted ? '🔇' : '🔊';
  };
  showMute();
  muteBtn.onclick = () => {
    audio.setMuted(!audio.muted);
    showMute();
  };
  const clock = q<HTMLSpanElement>('.r3-clock');
  const resultEl = q<HTMLSpanElement>('.r3-result');
  const logEl = q<HTMLDivElement>('.r3-log');
  const hudEl = q<HTMLDivElement>('.r3-hud');
  if (opts.closeLabel) q<HTMLButtonElement>('[data-a=close]').textContent = opts.closeLabel;
  const setHud = (text?: string) => {
    hudEl.textContent = text ?? '';
    hudEl.hidden = !text;
  };
  setHud(opts.hud);
  if (opts.camera) camSel.value = opts.camera;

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

  // Line of scrimmage (blue) and line to gain (yellow).
  const losLine = new THREE.Mesh(new THREE.PlaneGeometry(0.3, F.width), new THREE.MeshBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.85 }));
  losLine.rotation.x = -Math.PI / 2;
  losLine.position.set(0, 0.025, F.width / 2);
  losLine.visible = false;
  const fdLine = new THREE.Mesh(new THREE.PlaneGeometry(0.3, F.width), new THREE.MeshBasicMaterial({ color: 0xffe000, transparent: true, opacity: 0.9 }));
  fdLine.rotation.x = -Math.PI / 2;
  fdLine.position.set(0, 0.026, F.width / 2);
  fdLine.visible = false;
  scene.add(losLine, fdLine);
  const setLines = (los: number | null, firstDownX?: number) => {
    losLine.visible = los !== null;
    if (los !== null) losLine.position.x = los;
    fdLine.visible = firstDownX !== undefined && firstDownX < F.length;
    if (fdLine.visible) fdLine.position.x = firstDownX!;
  };

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);

  const chars = new Map<string, Character>();
  /** Which team each character plays for (the part of the id before the slot), and their side. */
  const teamOf = (id: string) => id.slice(0, id.lastIndexOf('-'));
  let charIndex = 0;
  function addChar(p: { id: string; slot: string; side: 'off' | 'def' }, colors?: Partial<Record<'off' | 'def', TeamColors>>) {
    const c = buildCharacter(p as FramePlayer, charIndex++, colors, opts.looks?.(p.id));
    chars.set(p.id, c);
    scene.add(c.root);
    return c;
  }
  function removeChar(id: string) {
    const c = chars.get(id);
    if (!c) return;
    scene.remove(c.root);
    disposeTree(c.root);
    chars.delete(id);
  }
  const sideOf = new Map<string, 'off' | 'def'>();

  const ball = buildBall();
  scene.add(ball);
  const ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25 }));
  ballShadow.rotation.x = -Math.PI / 2;
  ballShadow.scale.set(1.5, 1, 1);
  scene.add(ballShadow);

  // ---- playback state
  /** idle: nothing loaded. play: a recorded play. free: players moving on their own (huddle, breaking the huddle). */
  let mode: 'idle' | 'play' | 'free' = 'idle';
  let t = 0;
  let playing = true;
  let doneFired = true;
  let last = performance.now();
  let raf = 0;
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  let camInit = false;

  // Free movement between plays.
  let freeT = 0;
  let freeKind: 'huddle' | 'break' = 'huddle';
  const movers = new Map<string, Mover>();
  const ballSpot = new THREE.Vector3(F.length / 2, 0.17, F.width / 2);
  /** Middle of the two huddles, for the camera. */
  const huddleFocus = new THREE.Vector3();

  const byId = (f: Frame) => new Map(f.players.map((p) => [p.id, p]));

  function sample(time: number) {
    const i = Math.max(0, Math.min(frames.length - 2, Math.floor(time / dt)));
    const f = frames.length > 1 ? Math.max(0, Math.min(1, (time - frames[i].t) / dt)) : 0;
    return { i, f, a: frames[i], b: frames[Math.min(i + 1, frames.length - 1)] };
  }


  const smooth = (e0: number, e1: number, x: number) => {
    const k = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return k * k * (3 - 2 * k);
  };
  const ease = (x: number) => 1 - (1 - Math.max(0, Math.min(1, x))) ** 3;

  /** Target pose for an action at progress u (0-1), or null if nothing to change. */
  function actionPose(a: Action, u: number, time: number): Partial<Pose> {
    const arc = Math.sin(Math.PI * u);
    switch (a.kind) {
      case 'throw': {
        if (u < 0.6) {
          const k = ease(u / 0.6);
          return { armR: lerp(0.3, -2.6, k), armRx: 0.5 * k, armL: 1.2, twist: 0.6 * k, lean: 0.12 * k };
        }
        const k = (u - 0.6) / 0.4;
        return { armR: lerp(-2.6, 1.5, ease(k * 2.2)), armRx: 0.5 * (1 - k), armL: lerp(1.2, 0.3, k), twist: lerp(0.6, -0.4, ease(k * 2)), lean: lerp(0.12, -0.35, ease(k * 2)) };
      }
      case 'handoff':
        return { armR: 1.35, armL: 0.9, lean: -0.15 };
      case 'catch':
      case 'reach':
        return { armL: 2.7, armR: 2.7, armLx: 0.25, armRx: 0.25, lean: 0.05, lift: a.kind === 'reach' ? 0.25 * arc : 0.1 * arc };
      case 'swat': {
        // Get the hand up into the passing lane, then chop down through the ball.
        const chop = smooth(0.5, 0.7, u);
        return { armR: lerp(3.1, 0.5, chop), armRx: 0.3 * (1 - chop), armL: 1.0, lean: -0.35 * chop, lift: 0.35 * arc };
      }
      case 'juke':
        return { roll: a.dir * 0.55 * arc, twist: a.dir * 0.7 * Math.sin(2 * Math.PI * u), armLx: 0.7 * arc, armRx: 0.4 * arc, legL: 0.5 * a.dir * arc, legR: -0.5 * a.dir * arc, lift: 0.12 * arc };
      case 'whiff': {
        const dive = Math.sin(Math.PI * Math.min(1, u * 1.5));
        return { lean: -1.05 * dive, armL: 1.7, armR: 1.7, roll: -a.dir * 0.35 * arc, legL: -0.6 * dive, legR: 0.2 * dive };
      }
      case 'truck':
        return { lean: -0.65, armL: 1.6, armLx: 0.1, roll: 0.25 * arc, lift: 0.05 };
      case 'trucked':
        return { lean: 0.8 * arc, armL: -0.6, armR: -0.6, armLx: 1.3 * arc, armRx: 1.3 * arc, legL: 0.5 * arc, legR: -0.35 * arc };
      case 'swim': {
        // Won: rip the arm up and over the blocker's shoulder and turn the hips through.
        const up = a.dir > 0 ? 'R' : 'L';
        const over = { [`arm${up}`]: 1.0 + 2.2 * arc, [`arm${up}x`]: 0.9 * arc } as Partial<Pose>;
        return { lean: -0.65, armL: 1.3, armR: 1.3, roll: a.dir * 0.55 * arc, twist: -a.dir * 0.75 * arc, lift: 0.1 * arc, ...over };
      }
      case 'bull':
        return { lean: -0.85 * (0.4 + 0.6 * arc), armL: 1.8, armR: 1.8, legL: 0.7, legR: -0.55 };
      case 'swimStuffed': {
        // Cock the arm, swing it up to get over the blocker, get caught and yanked back down.
        const up = a.dir > 0 ? 'R' : 'L';
        const k = u < 0.2 ? u / 0.2 : u < 0.5 ? 1 + (u - 0.2) / 0.3 : 2 + (u - 0.5) / 0.5;
        const armZ = k < 1 ? lerp(1.3, 0.6, k) : k < 2 ? lerp(0.6, 3.0, ease(k - 1)) : lerp(3.0, 1.3, ease(k - 2));
        const armX = k < 1 ? lerp(0.2, 1.0, k) : k < 2 ? lerp(1.0, 0.4, k - 1) : lerp(0.4, 0.15, k - 2);
        const shake = k > 2 ? Math.sin((k - 2) * 25) * 0.12 * (3 - k) : 0;
        const over = { [`arm${up}`]: armZ, [`arm${up}x`]: armX } as Partial<Pose>;
        return { lean: -0.55 + shake, armL: 1.6, armR: 1.6, roll: a.dir * 0.45 * arc, twist: -a.dir * 0.6 * arc + shake, ...over };
      }
      case 'bullStuffed': {
        // Load up, punch both hands into the chest, get stood up and rocked back.
        const k = u < 0.3 ? u / 0.3 : u < 0.5 ? 1 + (u - 0.3) / 0.2 : 2 + (u - 0.5) / 0.5;
        const lean = k < 1 ? lerp(-0.4, -0.15, k) : k < 2 ? lerp(-0.15, -1.0, ease(k - 1)) : lerp(-1.0, 0.2, ease(k - 2));
        const arms = k < 1 ? lerp(1.3, 0.4, k) : k < 2 ? lerp(0.4, 1.8, ease(k - 1)) : lerp(1.8, 1.2, k - 2);
        return { lean, armL: arms, armR: arms, legL: 0.7, legR: -0.5 };
      }
      case 'anchor': {
        // Absorb the move: sit down, shove back hard, then re-set the hands.
        const shove = Math.sin(Math.PI * Math.min(1, u * 1.4));
        return { lean: -0.3 - 0.35 * shove, armL: 1.4 + 0.4 * shove, armR: 1.4 + 0.4 * shove, legL: 0.55, legR: -0.55, roll: a.dir * 0.2 * arc };
      }
      case 'beaten':
        return { twist: a.dir * 1.3 * arc, lean: 0.5 * arc, armL: 1.0, armR: 0.5, armLx: 0.8 * arc, armRx: 0.8 * arc, roll: a.dir * 0.35 * arc };
      case 'kick': {
        // Plant, cock the right leg back, swing through the ball and follow through high.
        const back = smooth(0, 0.3, u);
        const through = smooth(0.34, 0.56, u);
        const down = smooth(0.7, 1, u);
        const leg = lerp(lerp(0, -1.1, back), 1.75, through) * (1 - down);
        return { legR: leg, legL: -0.12, armL: lerp(0.4, 1.3, through) * (1 - down), armR: lerp(0.4, -0.9, through) * (1 - down), armLx: 0.8, armRx: 0.6, lean: lerp(-0.2, 0.22, through) * (1 - down), twist: 0.3 * (through - back) };
      }
      case 'hold':
        // Down over the spot with a hand on the ball.
        return { bend: -1.15, lean: -0.1, armL: 1.1, armR: 0.8, armLx: 0.05, armRx: 0.05, legL: 0.7, legR: -0.7, twist: 0 };
      case 'celebrate': {
        const s = time - a.t0;
        return { armL: 3.0, armR: 3.0, armLx: 0.45, armRx: 0.45, lift: Math.abs(Math.sin(s * 7)) * 0.5, twist: Math.sin(s * 3) * 0.4, lean: 0.1 };
      }
    }
  }

  const SHED_KINDS = new Set(['swim', 'bull', 'swimStuffed', 'bullStuffed', 'anchor', 'beaten', 'trucked']);
  // Ring under a defender mid-move: orange while being stuffed, yellow when he wins.
  const RING_STUFFED = new THREE.Color(0xff8a1f);
  const RING_WON = new THREE.Color(0xffe23d);
  const RING_PLAIN = new THREE.Color(0xffffff);

  function envelope(a: Action, u: number) {
    if (a.kind === 'kick') return smooth(0, 0.1, u) * (1 - smooth(0.9, 1, u));
    if (a.kind === 'celebrate') return smooth(0, 0.08, u);
    if (SHED_KINDS.has(a.kind)) return smooth(0, 0.1, u) * (1 - smooth(0.85, 1, u));
    return smooth(0, 0.18, u) * (1 - smooth(0.78, 1, u));
  }

  // Bend that brings the front of the shoulder pads to the midpoint between two blockers.
  const PAD_HALF = 0.27; // half the depth of the shoulder pads, front to back
  const SHOULDER = BODY.height * 0.7 - WAIST; // waist to shoulders
  const HEAD_SLIDE = 0.28;
  function contactBend(id: string, me: FramePlayer, frame: Map<string, FramePlayer>) {
    let d = Infinity;
    for (const o of frame.values()) if (o.engaged && o.side !== me.side && o.id !== id) d = Math.min(d, Math.hypot(o.x - me.x, o.y - me.y));
    if (!Number.isFinite(d) || d > 2) return 0.3;
    return Math.asin(Math.max(0, Math.min(0.95, (d / 2 - PAD_HALF) / SHOULDER)));
  }

  function applyPose(c: Character, p: Pose) {
    c.body.rotation.set(p.roll, p.twist, p.lean);
    c.upper.rotation.set(p.bendSide ?? 0, 0, p.bend);
    c.body.position.y = p.lift;
    c.armL.rotation.set(p.armLx, 0, p.armL);
    c.armR.rotation.set(-p.armRx, 0, p.armR);
    c.legL.rotation.set(0, 0, p.legL);
    c.legR.rotation.set(0, 0, p.legR);
  }

  const fallAxis = new THREE.Vector3();
  const COAST = 2.2; // how fast players pull up after the whistle (1/s)

  function updatePlay(time: number, realDt: number) {
    const { i, f, a, b } = sample(Math.min(time, duration));
    const post = Math.max(0, time - duration); // seconds after the whistle
    const ma = frameMaps[i];
    const mb = frameMaps[Math.min(i + 1, lastIdx)];
    const ahead = frameMaps[Math.min(i + 3, lastIdx)];
    const behind = frameMaps[Math.max(i - 1, 0)];
    const carrierId = post > 0 ? plan.carriers[lastIdx] : plan.carriers[f < 0.5 ? i : Math.min(i + 1, lastIdx)];

    for (const id of ids) {
      const c = chars.get(id)!;
      const pa = ma.get(id)!;
      const pb = mb.get(id) ?? pa;
      const rag = plan.ragdolls.get(id);

      // ---- tackled / diving: the pre-computed fall takes over completely
      if (rag && time >= rag.t0) {
        const r = ragdollAt(rag, time);
        c.root.position.set(r.x, 0, r.y);
        c.root.rotation.y = rag.heading + (r.yaw ?? 0);
        c.heading = rag.heading;
        applyPose(c, {
          bend: 0,
          lean: 0,
          roll: 0,
          twist: 0,
          lift: Math.sin(r.tilt) * 0.3 + (r.hop ?? 0),
          armL: r.armL,
          armR: r.armR,
          armLx: r.spread,
          armRx: r.spread,
          legL: r.legL,
          legR: r.legR,
        });
        // Tip over toward the fall direction in his own frame, whatever way he's facing.
        c.body.quaternion.setFromAxisAngle(fallAxis.set(rag.fallZ, 0, -rag.fallX).normalize(), r.tilt);
        (c.ring.material as THREE.MeshBasicMaterial).opacity = 0;
        continue;
      }

      // ---- position and velocity: recorded frames, then coasting to a stop after the whistle
      let x: number;
      let y: number;
      let vx: number;
      let vy: number;
      if (post > 0) {
        const v = plan.endVel.get(id)!;
        const end = frameMaps[lastIdx].get(id)!;
        const decay = Math.exp(-COAST * post);
        x = end.x + (v.vx * (1 - decay)) / COAST;
        y = end.y + (v.vy * (1 - decay)) / COAST;
        vx = v.vx * decay;
        vy = v.vy * decay;
      } else {
        x = lerp(pa.x, pb.x, f);
        y = lerp(pa.y, pb.y, f);
        const pn = ahead.get(id) ?? pb;
        const pp = behind.get(id) ?? pa;
        const span = Math.max(dt, (Math.min(i + 3, lastIdx) - Math.max(i - 1, 0)) * dt);
        vx = (pn.x - pp.x) / span;
        vy = (pn.y - pp.y) / span;
      }
      c.root.position.set(x, 0, y);
      const engaged = pa.engaged && post < 0.5;
      const speed = Math.hypot(vx, vy);
      // Face where they're running, except when backpedalling (QB drop-backs, defenders in coverage).
      const natural = pa.side === 'off' ? 0 : Math.PI;
      const backwards = (pa.side === 'off' ? vx : -vx) < -0.3 * speed;
      if (speed > 0.8) c.heading = backwards && speed < 6.5 ? natural + Math.atan2(-vy, Math.abs(vx)) * (pa.side === 'off' ? 0.3 : -0.3) : Math.atan2(-vy, vx);
      else if (engaged) c.heading = natural;
      const aiming = (actionsFor.get(id) ?? []).find((act) => act.aim !== undefined && time >= act.t0 && time <= act.t1);
      if (aiming) c.heading = aiming.aim!;
      c.root.rotation.y = realDt === 0 ? c.heading : angleLerp(c.root.rotation.y, c.heading, Math.min(1, realDt * 12));

      // ---- base pose: run cycle, blocking stance, carrying the ball
      c.phase += realDt * (4 + speed * 1.1) * (speed > 0.4 ? 1 : 0);
      const swing = Math.min(1, speed / 7) * 0.9;
      const s = Math.sin(c.phase);
      const pose: Pose = {
        bend: 0,
        lean: -Math.min(0.25, speed * 0.025),
        roll: 0,
        twist: 0,
        lift: Math.abs(s) * 0.08 * Math.min(1, speed / 4),
        armL: -s * swing * 0.9,
        armR: s * swing * 0.9,
        armLx: 0.08,
        armRx: 0.08,
        legL: s * swing,
        legR: -s * swing,
      };
      // Blocking (or being blocked): feet stay planted on their spot, and the player bends at
      // the waist just far enough that his shoulders meet his opponent's, hands on the shoulders.
      const contact = engaged ? contactBend(id, pa, ma) : 0;
      if (engaged) {
        const jostle = Math.sin(time * 9 + c.phase) * 0.12;
        // Heads go to each player's own left so the big helmets slide past each other.
        Object.assign(pose, { lean: 0, bend: -contact + jostle * 0.08, bendSide: -HEAD_SLIDE, armL: 1.25 + jostle, armR: 1.25 - jostle, armLx: 0.5, armRx: 0.5, legL: 0.38, legR: -0.32, lift: 0 });
      }
      if (carrierId === id) Object.assign(pose, { armR: 0.55, armRx: -0.15 });

      // ---- actions layered on top, each faded in and out
      for (const act of actionsFor.get(id) ?? []) {
        if (time < act.t0 || time > act.t1) continue;
        const u = (time - act.t0) / (act.t1 - act.t0);
        const w = envelope(act, u);
        const target = actionPose(act, u, time);
        if (SHED_KINDS.has(act.kind) && target.lean !== undefined) {
          // Hand fighting happens at the waist too. While still locked up, don't bend
          // further than shoulder contact (plus a little push), so bodies don't pass through.
          const limit = engaged ? contact + 0.12 : 1.1;
          target.bend = target.lean < 0 ? -Math.min(-target.lean, limit) : target.lean;
          delete target.lean;
        }
        for (const k of Object.keys(target) as (keyof Pose)[]) pose[k] = lerp(pose[k] ?? 0, target[k]!, w);
      }
      applyPose(c, pose);
      const ringMat = c.ring.material as THREE.MeshBasicMaterial;
      const move = (actionsFor.get(id) ?? []).find((act) => time >= act.t0 && time <= act.t1 && (act.kind === 'swimStuffed' || act.kind === 'bullStuffed' || act.kind === 'swim' || act.kind === 'bull'));
      ringMat.color.copy(!move ? RING_PLAIN : move.kind.endsWith('Stuffed') ? RING_STUFFED : RING_WON);
      ringMat.opacity = engaged || move ? 0.9 : 0;
    }

    separateBodies(time);
    drawClashes(time);
    drawDizzy(time);

    // Ball: bouncing loose after an incompletion, in the carrier's hand, or the recorded flight.
    const loose = plan.looseBall && time >= plan.looseBall.t0 ? looseBallAt(plan.looseBall, time) : null;
    if (loose) {
      ball.position.set(loose.x, loose.z, loose.y);
      ball.rotation.set(loose.rx, loose.ry, loose.rz, 'YZX');
    } else if (carrierId) {
      const c = chars.get(carrierId)!;
      c.root.updateMatrixWorld(true);
      c.ballAnchor.getWorldPosition(ball.position);
      c.ballAnchor.getWorldQuaternion(ball.quaternion);
      ball.rotateZ(Math.PI / 2);
      ball.position.y = Math.max(0.17, ball.position.y);
    } else {
      const bx = lerp(a.ball.x, b.ball.x, f);
      const by = lerp(a.ball.y, b.ball.y, f);
      const bz = lerp(a.ball.z, b.ball.z, f);
      ball.position.set(bx, Math.max(0.17, bz), by);
      const dx = b.ball.x - a.ball.x;
      const dy = b.ball.y - a.ball.y;
      const kicked = isKick(result!) && time >= result!.kickT;
      // Kicks turn end over end; passes spiral.
      if (kicked && Math.hypot(dx, dy) > 0.01) ball.rotation.set(0, Math.atan2(-dy, dx), -time * 14, 'YXZ');
      else if (Math.hypot(dx, dy) > 0.01) ball.rotation.set(time * 25, Math.atan2(-dy, dx), 0, 'YXZ');
      else ball.rotation.set(0, ball.rotation.y, 0);
    }
    ballShadow.position.set(ball.position.x, 0.02, ball.position.z);

    // HUD.
    const cur = frames[Math.min(lastIdx, Math.round(Math.min(time, duration) / dt))];
    clock.textContent = post > 0 ? `+${post.toFixed(1)}s after whistle` : `t = ${cur.t.toFixed(2)}s`;
    scrub.value = String(time);
    resultEl.textContent = time >= duration - 1e-6 ? describe(result!) : '';
    playBtn.textContent = live ? '⏸ Pause' : playing ? '⏸ Pause' : '▶ Play';
    const lines = result!.events.filter((e) => e.t <= time + 1e-6).slice(-4);
    logEl.textContent = lines.map((e) => `${e.t.toFixed(2)}s  ${e.text}`).join('\n');
  }

  /** Read back the joint angles a character is drawn with right now. */
  function currentPose(c: Character): Pose {
    return {
      bend: c.upper.rotation.z,
      roll: c.body.rotation.x,
      twist: c.body.rotation.y,
      lean: c.body.rotation.z,
      lift: c.body.position.y,
      armLx: c.armL.rotation.x,
      armL: c.armL.rotation.z,
      armRx: -c.armR.rotation.x,
      armR: c.armR.rotation.z,
      legL: c.legL.rotation.z,
      legR: c.legR.rotation.z,
    };
  }

  const blend = (a: Pose, b: Pose, k: number): Pose => {
    const out = { ...a };
    for (const key of Object.keys(a) as (keyof Pose)[]) out[key] = lerp(a[key] ?? 0, b[key] ?? 0, k);
    return out;
  };

  /** Players getting up, jogging and turning on their own, between plays. */
  function updateFree(realDt: number) {
    let allThere = true;
    for (const [id, m] of movers) {
      const c = chars.get(id);
      if (!c) continue;
      const el = freeT - m.delay;
      if (el < m.getUp) {
        // Pick yourself up off the turf.
        allThere = false;
        applyPose(c, blend(m.from, STAND, ease(Math.max(0, el) / m.getUp)));
        c.root.position.set(m.sx, 0, m.sz);
        continue;
      }
      const dist = Math.hypot(m.tx - m.sx, m.tz - m.sz);
      const travel = dist / m.speed;
      const u = travel > 0 ? Math.min(1, (el - m.getUp) / travel) : 1;
      const moving = u < 1 && el >= 0;
      if (u < 1) allThere = false;
      // Ease in and out of the jog.
      const k = u < 1 ? u * u * (3 - 2 * u) : 1;
      c.root.position.set(lerp(m.sx, m.tx, k), 0, lerp(m.sz, m.tz, k));
      const speed = moving ? m.speed * Math.min(1, 6 * Math.min(u, 1 - u) + 0.3) : 0;
      if (moving && dist > 0.2) c.heading = Math.atan2(-(m.tz - m.sz), m.tx - m.sx);
      else if (u >= 1) c.heading = m.face;
      c.root.rotation.y = angleLerp(c.root.rotation.y, c.heading, Math.min(1, realDt * 8));
      c.phase += realDt * (4 + speed * 1.1) * (speed > 0.4 ? 1 : 0);
      const swing = Math.min(1, speed / 7) * 0.9;
      const s = Math.sin(c.phase);
      let pose: Pose = {
        bend: 0,
        lean: -Math.min(0.25, speed * 0.025),
        roll: 0,
        twist: 0,
        lift: Math.abs(s) * 0.08 * Math.min(1, speed / 4),
        armL: -s * swing * 0.9,
        armR: s * swing * 0.9,
        armLx: 0.08,
        armRx: 0.08,
        legL: s * swing,
        legR: -s * swing,
      };
      if (el < m.getUp + 0.25 && m.getUp > 0) pose = blend(STAND, pose, (el - m.getUp) / 0.25);
      if (u >= 1) {
        const settle = Math.min(1, (el - m.getUp - travel) / 0.4);
        // In the huddle: bent over, hands on knees, a little bob. Breaking it: set in a stance.
        const target: Pose =
          freeKind === 'huddle'
            ? { ...STAND, lean: -0.45 + Math.sin(freeT * 2 + c.phase) * 0.03, armL: 0.55, armR: 0.55, armLx: 0.2, armRx: 0.2, legL: 0.12, legR: -0.12 }
            : { ...STAND, lean: -0.25, armL: 0.35, armR: 0.35, legL: 0.25, legR: -0.25 };
        pose = blend(pose, target, settle);
      }
      applyPose(c, pose);
      (c.ring.material as THREE.MeshBasicMaterial).opacity = 0;
    }
    separateBodies(0);
    // The ball sits on its spot.
    ball.position.copy(ballSpot);
    ball.rotation.set(0, 0, 0);
    ballShadow.position.set(ball.position.x, 0.02, ball.position.z);
    clock.textContent = '';
    resultEl.textContent = '';
    logEl.textContent = '';
    if (allThere && freeKind === 'break' && mode === 'free') startSnap();
  }

  function update(time: number, realDt: number) {
    if (mode === 'play') updatePlay(time, realDt);
    else if (mode === 'free') {
      freeT += realDt;
      updateFree(realDt);
    }
  }

  // ---------------------------------------------------------------- hand-fight flashes
  // A cartoon starburst between a defender and his blocker on every shed attempt:
  // orange and small when he's stuffed, big and yellow when he gets free.
  function starTexture() {
    const size = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const g = cv.getContext('2d')!;
    g.translate(size / 2, size / 2);
    g.beginPath();
    for (let k = 0; k < 16; k++) {
      const r = k % 2 ? size * 0.2 : size * 0.48;
      const ang = (k / 16) * Math.PI * 2;
      g.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
    }
    g.closePath();
    g.fillStyle = '#ffffff';
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.stroke();
    return new THREE.CanvasTexture(cv);
  }
  const starTex = starTexture();
  let clashSprites: THREE.Sprite[] = [];
  function buildClashes() {
    for (const sp of clashSprites) {
      scene.remove(sp);
      sp.material.dispose();
    }
    clashSprites = plan.clashes.map((cl) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, color: cl.won ? 0xffe23d : 0xff8a1f, transparent: true, depthWrite: false }));
      sp.visible = false;
      sp.renderOrder = 10;
      scene.add(sp);
      return sp;
    });
  }
  const CLASH_LEN = 0.45;

  function drawClashes(time: number) {
    plan.clashes.forEach((cl, k) => {
      const sp = clashSprites[k];
      const age = time - cl.t;
      sp.visible = age >= -0.02 && age <= CLASH_LEN;
      if (!sp.visible) return;
      const d = chars.get(cl.defender)!.root;
      const b = cl.blocker ? chars.get(cl.blocker)!.root : null;
      const x = b ? (d.position.x + b.position.x) / 2 : d.position.x + Math.cos(d.rotation.y) * 0.6;
      const z = b ? (d.position.z + b.position.z) / 2 : d.position.z - Math.sin(d.rotation.y) * 0.6;
      const f = Math.max(0, age) / CLASH_LEN;
      const size = (cl.won ? 1.6 : 1.1) * (0.35 + 0.65 * ease(f * 1.8));
      sp.position.set(x, 1.45 + f * 0.3, z);
      sp.scale.set(size, size, 1);
      sp.material.rotation = (cl.won ? 1 : -1) * f * 1.2;
      sp.material.opacity = 1 - f * f;
    });
  }

  // ---------------------------------------------------------------- dizzy stars
  // Little stars circling the head of a defender who got trucked, once he's flat on his back.
  type Dizzy = { rag: Ragdoll; stars: THREE.Sprite[] };
  let dizzy: Dizzy[] = [];
  function buildDizzy() {
    for (const d of dizzy)
      for (const sp of d.stars) {
        scene.remove(sp);
        sp.material.dispose();
      }
    dizzy = [...plan.ragdolls.values()]
      .filter((r) => r.role === 'knocked')
      .map((r) => ({
        rag: r,
        stars: [0, 1, 2].map(() => {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, color: 0xffe23d, transparent: true, depthWrite: false }));
          sp.scale.set(0.32, 0.32, 1);
          sp.visible = false;
          scene.add(sp);
          return sp;
        }),
      }));
  }
  const headPos = new THREE.Vector3();

  function drawDizzy(time: number) {
    for (const { rag, stars } of dizzy) {
      const age = time - rag.t0 - 0.8;
      const on = age > 0;
      const c = chars.get(rag.id)!;
      if (on) {
        c.root.updateMatrixWorld(true);
        c.head.getWorldPosition(headPos);
      }
      stars.forEach((sp, k) => {
        sp.visible = on;
        if (!on) return;
        const ang = time * 5 + (k * Math.PI * 2) / 3;
        sp.position.set(headPos.x + Math.cos(ang) * 0.45, headPos.y + 0.45 + Math.sin(time * 7 + k) * 0.06, headPos.z + Math.sin(ang) * 0.45);
        sp.material.opacity = Math.min(1, age * 3);
      });
    }
  }

  // ---------------------------------------------------------------- body spacing
  // The sim keeps bodies apart, but in 3D they still clip: frames are blended,
  // bodies lean and dive past their feet, and after the whistle everyone coasts.
  // Each body is treated as a flat capsule from its feet to where its torso is
  // tipped over, and overlapping capsules are nudged apart. This only moves the
  // drawn models; the recorded play is unchanged.
  const BODY_R = 0.34; // a little under half a yard, so some contact still shows
  const TORSO = 1.35; // feet to shoulders, in yards
  const segs = new Map<string, { ax: number; az: number; bx: number; bz: number; w: number; r: number }>();

  function closest(ax: number, az: number, bx: number, bz: number, px: number, pz: number) {
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const k = l2 > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
    return { x: ax + dx * k, z: az + dz * k };
  }

  /** Closest points between two 2D segments (checks the four end points, plenty for short bodies). */
  function segGap(a: { ax: number; az: number; bx: number; bz: number }, b: { ax: number; az: number; bx: number; bz: number }) {
    let best = { d: Infinity, pa: { x: 0, z: 0 }, pb: { x: 0, z: 0 } };
    const tryPair = (pa: { x: number; z: number }, pb: { x: number; z: number }) => {
      const d = Math.hypot(pa.x - pb.x, pa.z - pb.z);
      if (d < best.d) best = { d, pa, pb };
    };
    for (const [px, pz] of [[a.ax, a.az], [a.bx, a.bz]]) tryPair({ x: px, z: pz }, closest(b.ax, b.az, b.bx, b.bz, px, pz));
    for (const [px, pz] of [[b.ax, b.az], [b.bx, b.bz]]) tryPair(closest(a.ax, a.az, a.bx, a.bz, px, pz), { x: px, z: pz });
    return best;
  }

  function separateBodies(time: number) {
    segs.clear();
    const skip = (overlay as unknown as { noSpacing?: boolean }).noSpacing;
    for (const id of ids) {
      const c = chars.get(id)!;
      const h = c.root.rotation.y;
      // body.rotation.z < 0 tips forward, > 0 tips back.
      let reach = -Math.sin(c.body.rotation.z) * TORSO;
      const rag = plan.ragdolls.get(id);
      let side = 0;
      if (rag && time >= rag.t0) {
        // A falling body reaches out along its fall direction (in his own frame).
        const tilt = ragdollAt(rag, time).tilt;
        reach = rag.fallX * Math.sin(tilt) * TORSO;
        side = rag.fallZ * Math.sin(tilt) * TORSO;
      }
      // A tackled player on the ground stays put; the tackler and everyone else make room.
      const w = rag && time >= rag.t0 && rag.role !== 'dive' ? 0.05 : 1;
      const ax = c.root.position.x;
      const az = c.root.position.z;
      segs.set(id, { ax, az, bx: ax + Math.cos(h) * reach + Math.sin(h) * side, bz: az - Math.sin(h) * reach + Math.cos(h) * side, w, r: (BODY_R * c.width) / BODY.width });
    }
    for (let pass = 0; pass < (skip ? 0 : 5); pass++) {
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const A = segs.get(ids[i])!;
          const B = segs.get(ids[j])!;
          if (Math.abs(A.ax - B.ax) > 4 || Math.abs(A.az - B.az) > 4) continue;
          const g = segGap(A, B);
          const overlap = A.r + B.r - g.d;
          if (overlap <= 0) continue;
          let nx = g.pa.x - g.pb.x;
          let nz = g.pa.z - g.pb.z;
          if (g.d < 1e-4) {
            // Exactly on top of each other: split along the line between their feet, or sideways.
            nx = A.ax - B.ax;
            nz = A.az - B.az;
            const l = Math.hypot(nx, nz);
            if (l < 1e-4) [nx, nz] = [0, i % 2 ? 1 : -1];
            else [nx, nz] = [nx / l, nz / l];
          } else {
            nx /= g.d;
            nz /= g.d;
          }
          const total = A.w + B.w;
          const ma = (overlap * A.w) / total;
          const mb = (overlap * B.w) / total;
          for (const [S, m, sgn] of [[A, ma, 1], [B, mb, -1]] as const) {
            S.ax += nx * m * sgn;
            S.az += nz * m * sgn;
            S.bx += nx * m * sgn;
            S.bz += nz * m * sgn;
          }
        }
      }
    }
    for (const id of ids) {
      const S = segs.get(id)!;
      chars.get(id)!.root.position.set(S.ax, 0, S.az);
    }
  }

  function updateCamera(realDt: number, snap: boolean) {
    const focus = ball.position;
    const camMode = camSel.value as CameraMode;
    const pos = new THREE.Vector3();
    const look = new THREE.Vector3();
    if (mode === 'free' && freeKind === 'huddle') {
      // Both huddles from the sideline, kept in the top half of the screen above the play-call sheet.
      look.set(huddleFocus.x, 0, F.width / 2 + 9);
      pos.set(huddleFocus.x - 1, 11, F.width + 13);
    } else if (camMode === 'broadcast' && result && isKick(result) && result.kind === 'fieldgoal') {
      // From behind the kicker, so you can see whether it splits the posts.
      look.set(F.length + F.endZone, 0, F.width / 2);
      pos.set(result.los - 27, 8, F.width / 2 + 3);
    } else {
      switch (camMode) {
        case 'broadcast':
          look.set(focus.x + 3, 0, F.width / 2 + (focus.z - F.width / 2) * 0.5);
          pos.set(look.x - 2, 16, F.width + 22);
          if (mode === 'play' && result && isKick(result)) {
            // Pull back and look up to keep a high kick in the picture.
            look.y = focus.y * 0.4;
            pos.y += focus.y * 0.4;
            pos.z += focus.y;
          }
          break;
        case 'behind':
          look.set(focus.x + 10, 1, focus.z * 0.6 + (F.width / 2) * 0.4);
          pos.set(focus.x - 16, 9, look.z);
          break;
        case 'follow':
          look.set(focus.x + 2, 1, focus.z);
          pos.set(focus.x - 9, 5, focus.z + 6);
          break;
        case 'closeup':
          look.set(focus.x, 0.9, focus.z);
          pos.set(focus.x - 3, 5.5, focus.z + 10);
          break;
        case 'overhead':
          look.set(focus.x + 4, 0, F.width / 2);
          pos.set(focus.x + 4, 52, F.width / 2 + 0.01);
          break;
      }
    }
    const k = snap || !camInit ? 1 : Math.min(1, realDt * (mode === 'free' ? 1.8 : 3));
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

  /** animDt drives run cycles and turning (0 while paused); camDt eases the camera. */
  function render(animDt: number, snapCam = false, camDt = animDt) {
    update(t, animDt);
    updateCamera(camDt, snapCam);
    renderer.render(scene, camera);
  }

  let gamePaused = false;
  function loop(now: number) {
    const realDt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (mode === 'play' && playing && !gamePaused) {
      const prevT = t;
      t += realDt * Number(speedSel.value);
      audio.advance(prevT, Math.min(t, total));
      if (t >= total) {
        t = total;
        playing = false;
      }
    }
    const animDt = gamePaused ? 0 : mode === 'free' ? realDt : playing ? realDt * Number(speedSel.value) : 0;
    render(animDt, false, realDt);
    if (!gamePaused && mode === 'play' && t >= total && !doneFired) {
      doneFired = true;
      playOpts.onDone?.();
    }
    raf = requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- between plays

  /** Start the loaded play from the snap. */
  function startSnap() {
    mode = 'play';
    t = 0;
    playing = true;
    doneFired = false;
    setLines(losX(), playOpts.firstDownX);
  }

  /** Where the line of scrimmage is drawn for the loaded play. */
  function losX() {
    if (result && isKick(result)) return result.los;
    const snapC = frames[0].players.find((p) => p.slot === 'C');
    return (snapC ? snapC.x : frames[0].ball.x) + 0.6;
  }

  function huddle(spec: HuddleSpec, instant = false) {
    const prev = new Map([...chars].map(([id, c]) => [id, { x: c.root.position.x, z: c.root.position.z, heading: c.root.rotation.y, pose: currentPose(c), team: teamOf(id) }]));
    const mirror = (x: number, z: number) => (spec.flip ? { x: F.length - x, z: F.width - z } : { x, z });
    // Old players by team, in order, so a team's new lineup can start where its old one stood.
    const oldByTeam = new Map<string, string[]>();
    for (const [id, p] of prev) oldByTeam.set(p.team, [...(oldByTeam.get(p.team) ?? []), id]);
    for (const id of [...chars.keys()]) if (!spec.players.some((p) => p.id === id && sideOf.get(id) === p.side)) removeChar(id);

    const huddleX = {
      off: Math.max(-3, Math.min(F.length - 4, spec.ballX - 7)),
      def: Math.max(4, Math.min(F.length + 3, spec.ballX + 6)),
    };
    huddleFocus.set((huddleX.off + huddleX.def) / 2, 0, F.width / 2);
    ballSpot.set(Math.max(0.5, Math.min(F.length - 0.5, spec.ballX)), 0.17, F.width / 2);
    movers.clear();
    // A player whose name or height changed (new character picks) is built again.
    for (const p of spec.players) if (chars.get(p.id) && chars.get(p.id)!.look !== lookKey(opts.looks?.(p.id))) removeChar(p.id);
    const bySide = { off: spec.players.filter((p) => p.side === 'off'), def: spec.players.filter((p) => p.side === 'def') };
    const usedOld = new Map<string, number>();
    for (const side of ['off', 'def'] as const) {
      // The QB stands on the line-of-scrimmage side of his huddle, facing his teammates.
      const list = [...bySide[side]].sort((a, b) => Number(b.slot === 'QB') - Number(a.slot === 'QB'));
      const cx = huddleX[side];
      const cz = F.width / 2;
      // Bigger huddles (11v11) get a wider ring so nobody overlaps.
      const r = HUDDLE_R * Math.max(1, list.length / 7);
      list.forEach((p, k) => {
        const a = (side === 'off' ? 0 : Math.PI) + (k / list.length) * Math.PI * 2;
        const tx = cx + Math.cos(a) * r;
        const tz = cz - Math.sin(a) * r;
        const face = Math.atan2(-(cz - tz), cx - tx);
        let c = chars.get(p.id);
        let sx: number;
        let sz: number;
        let from = STAND;
        let getUp = 0;
        if (c && !spec.flip) {
          sx = c.root.position.x;
          sz = c.root.position.z;
          from = currentPose(c);
        } else {
          const team = teamOf(p.id);
          const olds = oldByTeam.get(team) ?? [];
          const n = usedOld.get(team) ?? 0;
          usedOld.set(team, n + 1);
          const old = prev.get(olds[n] ?? '');
          if (!c) {
            c = addChar(p, spec.colors);
            sideOf.set(p.id, p.side);
          }
          if (old) {
            const m = mirror(old.x, old.z);
            sx = m.x;
            sz = m.z;
            from = old.pose;
            c.root.rotation.y = c.heading = old.heading + (spec.flip ? Math.PI : 0);
          } else {
            // Nobody to take over from: come on from the near sideline.
            sx = tx + (k - 3) * 1.5;
            sz = F.width + 4;
          }
        }
        const fallen = Math.abs(from.lean) > 0.5 || Math.abs(from.roll) > 0.5;
        getUp = fallen ? 0.9 : 0;
        const dist = Math.hypot(tx - sx, tz - sz);
        movers.set(p.id, { sx, sz, tx, tz, face, speed: Math.max(5.5, dist / 4), delay: fallen ? 0.2 + (k % 3) * 0.15 : (k % 4) * 0.12, getUp, from });
        if (instant) {
          c.root.position.set(tx, 0, tz);
          c.root.rotation.y = c.heading = face;
          movers.set(p.id, { sx: tx, sz: tz, tx, tz, face, speed: 6, delay: 0, getUp: 0, from: STAND });
        }
      });
    }
    ids = [...chars.keys()];
    mode = 'free';
    freeKind = 'huddle';
    freeT = instant ? 10 : 0;
    playing = false;
    setLines(spec.ballX, spec.firstDownX);
    setHud(spec.hud);
    for (const sp of clashSprites) sp.visible = false;
    if (instant) render(0.016, true);
  }

  function run(r: Recorded, desc: (r: Recorded) => string, o: LivePlayOptions = {}) {
    if (!r.frames?.length) throw new Error('This play has no recorded frames.');
    result = r;
    describe = desc;
    playOpts = o;
    frames = r.frames;
    dt = frames.length > 1 ? frames[1].t - frames[0].t : 0.05;
    duration = frames[frames.length - 1].t;
    // What each player does and when (throws, catches, jukes, the tackle...), worked out once up front.
    plan = choreograph(r);
    total = plan.total;
    audio.setCues(buildCues(plan, duration));
    actionsFor = new Map();
    for (const a of plan.actions) actionsFor.set(a.id, [...(actionsFor.get(a.id) ?? []), a]);
    frameMaps = frames.map(byId);
    lastIdx = frames.length - 1;
    ids = frames[0].players.map((p) => p.id);
    scrub.max = String(total);
    buildClashes();
    buildDizzy();
    setHud(o.hud ?? opts.hud);

    // Fresh players for anyone new (or whose side changed); drop anyone not in this play.
    for (const id of [...chars.keys()]) if (!ids.includes(id)) removeChar(id);
    const fresh: string[] = [];
    for (const p of frames[0].players) {
      if (chars.has(p.id) && sideOf.get(p.id) === p.side && chars.get(p.id)!.look === lookKey(opts.looks?.(p.id))) continue;
      removeChar(p.id);
      addChar(p, o.colors ?? opts.colors);
      sideOf.set(p.id, p.side);
      fresh.push(p.id);
    }

    if (mode === 'free' && fresh.length === 0) {
      // Break the huddle: everyone jogs to their spot in the formation, then the ball is snapped.
      movers.clear();
      for (const p of frames[0].players) {
        const c = chars.get(p.id)!;
        const sx = c.root.position.x;
        const sz = c.root.position.z;
        const dist = Math.hypot(p.x - sx, p.y - sz);
        movers.set(p.id, { sx, sz, tx: p.x, tz: p.y, face: p.side === 'off' ? 0 : Math.PI, speed: Math.max(6, dist / 2.2), delay: Math.random() * 0.2, getUp: 0, from: currentPose(c) });
      }
      ballSpot.set(frames[0].ball.x, Math.max(0.17, frames[0].ball.z), frames[0].ball.y);
      freeKind = 'break';
      freeT = 0;
      setLines(losX(), o.firstDownX);
      return;
    }
    for (const id of fresh) {
      const c = chars.get(id)!;
      c.root.rotation.y = c.heading = sideOf.get(id) === 'off' ? 0 : Math.PI;
    }
    startSnap();
    render(0, true);
  }

  // ---- controls
  playBtn.onclick = () => {
    if (live) {
      gamePaused = true;
      opts.onPause?.();
      return;
    }
    if (mode !== 'play') return;
    if (!playing && t >= total) t = 0;
    playing = !playing;
  };
  q<HTMLButtonElement>('[data-a=restart]').onclick = () => {
    if (mode !== 'play') return;
    t = 0;
    playing = true;
  };
  scrub.oninput = () => {
    if (mode !== 'play') return;
    t = Number(scrub.value);
    playing = false;
  };
  camSel.onchange = () => render(0, true);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && opts.closeOnEsc !== false) api.close();
    if (e.key === ' ' && e.target === document.body && !live) {
      e.preventDefault();
      playBtn.click();
    }
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', resize);
  q<HTMLButtonElement>('[data-a=close]').onclick = () => {
    if (!opts.confirmClose || opts.confirmClose()) api.close();
  };

  let closed = false;
  const api: GameView = {
    huddle,
    run,
    setPaused(p: boolean) {
      gamePaused = p;
    },
    setCrowd(on: boolean) {
      audio.setCrowd(on);
    },
    get crowdOn() {
      return audio.crowd;
    },
    get camera() {
      return camSel.value as CameraMode;
    },
    close() {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(raf);
      audio.close();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', resize);
      disposeTree(scene);
      renderer.dispose();
      overlay.remove();
      if (!document.querySelector('.replay3d')) document.body.classList.remove('r3-open');
      opts.onClose?.();
    },
  };

  document.body.classList.add('r3-open');
  resize();
  render(0, true);
  last = performance.now();
  raf = requestAnimationFrame(loop);
  // Exposed for automated checks: body capsules after spacing, as [id, segment] pairs.
  (overlay as unknown as { bodies: () => unknown }).bodies = () => [...segs.entries()];
  // Exposed for automated screenshots: jump to a time and draw once.
  (overlay as unknown as { seek: (s: number) => void }).seek = (s: number) => {
    if (mode === 'free') {
      freeT = s;
      render(0.016, true);
      return;
    }
    t = Math.min(total, Math.max(0, s));
    playing = false;
    render(0, true);
  };
  return api;
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        (m as THREE.MeshBasicMaterial).map?.dispose();
        m.dispose();
      }
    }
  });
}

// ---------------------------------------------------------------- character preview

/**
 * A small turntable of one character in team colors, for character select on the phones
 * (web/phone.ts). Uses the same model as the 3D game. Call `show()` to switch characters.
 */
export function openCharacterPreview(canvas: HTMLCanvasElement, colors: TeamColors) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a6b3a, 1.8));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(3, 6, 4);
  scene.add(sun);
  const pad = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32), new THREE.MeshBasicMaterial({ color: 0x5cc84a }));
  pad.rotation.x = -Math.PI / 2;
  scene.add(pad);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);

  let current: { root: THREE.Object3D; kind: string } | null = null;
  let kindShown = '';
  const build = (kind: string) => {
    if (current) scene.remove(current.root);
    const k = kindOf(kind);
    const player: FramePlayer = { id: 'preview', slot: 'QB', side: 'off', x: 0, y: 0, engaged: false };
    const look: PlayerLook | undefined = k.id === HUMAN ? undefined : { label: k.name, height: k.height, kind: k.id };
    const c = buildCharacter(player, 0, { off: colors }, look);
    c.ring.visible = false;
    scene.add(c.root);
    current = { root: c.root, kind };
    // Frame the whole body: taller characters move the camera back.
    const h = BODY.height * (k.height / LOOK_BASE_HEIGHT) + 0.35;
    const dist = h / 2 / Math.tan(THREE.MathUtils.degToRad(16)) + 0.6;
    camera.position.set(0, h * 0.55, dist);
    camera.lookAt(0, h * 0.47, 0);
  };
  // A model file that finishes loading replaces the built-in look.
  preloadModels((kind) => {
    if (kind === kindShown) build(kindShown);
  });

  let raf = 0;
  let angle = -0.6;
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const w = canvas.clientWidth;
    const hpx = canvas.clientHeight;
    if (!w || !hpx) return;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(hpx * renderer.getPixelRatio())) {
      renderer.setSize(w, hpx, false);
      camera.aspect = w / hpx;
      camera.updateProjectionMatrix();
    }
    angle += 0.012;
    if (current) current.root.rotation.y = angle;
    renderer.render(scene, camera);
  };
  tick();

  return {
    show(kind: string) {
      kindShown = kind;
      build(kind);
    },
    dispose() {
      cancelAnimationFrame(raf);
      renderer.dispose();
    },
  };
}
