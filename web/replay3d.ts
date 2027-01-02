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
import type { Frame, FramePlayer, LiveInfo, LiveInput, LivePlay, LiveSide } from '../src/sim';
import { BODY, fieldFor, FieldSpec, GameMode } from '../src/sim';

/** The field being drawn: 7v7 by default, set by each open*() call from its `mode` option. */
let F: FieldSpec = fieldFor('7v7');
import { buildCues, createAudio } from './audio';
import { Action, choreograph, Choreography, coastAt, strideAdvance, strideLength, isKick, looseBallAt, PRE_SNAP, Ragdoll, ragdollAt, Recorded } from './anim';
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
  /** Knee and elbow pivots, inside the legs and arms. Missing when a model file has one-piece limbs. */
  shinL?: THREE.Object3D;
  shinR?: THREE.Object3D;
  foreL?: THREE.Object3D;
  foreR?: THREE.Object3D;
  ring: THREE.Mesh;
  /** Point in the right hand where a carried ball sits. */
  ballAnchor: THREE.Object3D;
  /** Body width in yards (the same width the simulation gives the player). */
  width: number;
  /** The look it was built with (lookKey), to rebuild it when the roster changes. */
  look: string;
  phase: number;
  heading: number;
  /** How far into each stance the player is (0-1), so they settle into it instead of snapping. */
  stance: { block: number; carry: number; pocket: number; back: number };
  /** Speed the run cycle is drawn at (yd/s), eased so a sudden stop or start doesn't jerk the legs. */
  pace: number;
  /** How they were last drawn on their feet, so a hit takes over from there. */
  upright?: { pose: Pose; tilt: THREE.Quaternion; yaw: number; x: number; z: number; vx: number; vz: number; t: number };
  /** Waist bend of the block they're in (or were just in). */
  contact: number;
  /** How much of each leg movement the outfit leaves room for: 1, or less under a long gown. */
  stride: number;
  /** Hip to sole in yards, measured off the built model (see legLength). */
  legLen?: number;
}

/** How long a character's legs are: hip pivot to the sole of the shoe, standing straight, in yards. */
function legLength(c: Character) {
  return (c.legLen ??= Math.max(0.25, c.legL.position.y * c.body.scale.y));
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
  /** `polo`: a collared short-sleeved shirt (`top`) and trousers (`bottom`). */
  /** `shirt`: a short-sleeved button-down and trousers. `suit`: the same with an open `coat` over it. */
  /** `creature`: no clothes; fur or scales (`top`) with a lighter face and belly (`skin`, `belly`). */
  /** `round`: a ball-shaped body (stubby limbs). `tunic`: a short belted tunic over tights. */
  style: 'overalls' | 'dress' | 'creature' | 'round' | 'tunic' | 'polo' | 'shirt' | 'suit';
  /** Shirt (overalls) or bodice and gown (dress). */
  top: number;
  /** Overalls, or the gown's trim and puffed sleeves. */
  bottom: number;
  /** Boots or shoes. */
  shoes: number;
  /** Gloves (dress) or hands (overalls, skin when missing). */
  gloves?: number;
  hair: number;
  hairStyle: 'short' | 'long' | 'ponytail' | 'spiky' | 'bun' | 'dreads' | 'wispy' | 'quiff' | 'none';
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
  /** Full, round cheeks. */
  chubby?: boolean;
  /** Two colors of small squares printed on the shirt. */
  squares?: [string, string];
  /** A chain round the neck in this color. */
  chain?: number;
  /** Suit coat color. */
  coat?: number;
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
  levon: { style: 'shirt', top: 0xffffff, bottom: 0x3f6296, shoes: 0xf4f4f4, hair: 0xe0935a, hairStyle: 'wispy', skin: 0xffe4d4, squares: ['#8fd98a', '#1f3a7a'], chain: 0xf2b920 },
  'lil-shawty': { style: 'suit', top: 0xffffff, bottom: 0x7a1c34, shoes: 0x1a1a1e, hair: 0xf0cf6a, hairStyle: 'quiff', skin: 0xf0c4a0, coat: 0x222228 },
  rodrae: { style: 'polo', top: 0xd22630, bottom: 0xc3a572, shoes: 0xf4f4f4, hair: 0x17110d, hairStyle: 'dreads', skin: 0x7a4a2c, chubby: true },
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

/** White cloth printed with small squares in two colors, staggered. `across` and `up` are how often it repeats. */
function squaresCloth([a, b]: [string, string], across: number, up: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = a;
  g.fillRect(6, 6, 20, 20);
  g.fillStyle = b;
  g.fillRect(38, 38, 20, 20);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(across, up);
  map.anisotropy = 4;
  return new THREE.MeshToonMaterial({ map });
}

/** A helmet is slightly long front to back, like a real shell. */
const HELMET_SHAPE = new THREE.Vector3(1.08, 1, 0.98);

/** The bars and chin cup of a helmet, as one group so they can be taken off together. */
const FACE_MASK = 'FaceMask';

/** Whether each character's model file clips its face mask, so it's worked out once per file. */
const maskClips = new Map<string, boolean>();

/**
 * Takes the face mask off `helmet` if any of its bars would touch or sit inside `model`'s face.
 * `skip` lists parts to ignore, such as the arms and legs.
 */
function removeClippingMask(kind: string, helmet: THREE.Group, model: THREE.Object3D, skip: THREE.Object3D[]) {
  const mask = helmet.getObjectByName(FACE_MASK);
  if (!mask) return;
  const known = maskClips.get(kind);
  const clips = known ?? faceMaskClips(mask, helmet, model, skip);
  maskClips.set(kind, clips);
  if (clips) mask.removeFromParent();
}

function faceMaskClips(mask: THREE.Object3D, helmet: THREE.Group, model: THREE.Object3D, skip: THREE.Object3D[]): boolean {
  model.updateMatrixWorld(true);
  const solid: THREE.Mesh[] = [];
  const collect = (o: THREE.Object3D) => {
    if (o === helmet || skip.includes(o)) return;
    if (o instanceof THREE.Mesh) solid.push(o);
    o.children.forEach(collect);
  };
  collect(model);

  // From each point on the bars, look straight out from the helmet's middle: hitting the model
  // means part of the face is level with or in front of that bar.
  const middle = helmet.getWorldPosition(new THREE.Vector3());
  const reach = helmet.getWorldScale(new THREE.Vector3()).x * BODY.width * 0.33;
  const ray = new THREE.Raycaster();
  ray.far = reach;
  const point = new THREE.Vector3();
  const sides = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  for (const m of solid) {
    sides.set(m, m.material);
    m.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); // so rays from inside hit too
  }
  const clips = mask.children.some((bar) => {
    if (!(bar instanceof THREE.Mesh) || bar.userData.touchesFace) return false;
    const at = bar.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      point.fromBufferAttribute(at, i).applyMatrix4(bar.matrixWorld);
      const out = new THREE.Vector3(point.x - middle.x, 0, point.z - middle.z).normalize();
      ray.set(point, out);
      if (ray.intersectObjects(solid, false).length) return true;
    }
    return false;
  });
  for (const [m, material] of sides) m.material = material;
  return clips;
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
  g.scale.copy(HELMET_SHAPE);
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
  const mask = new THREE.Group();
  mask.name = FACE_MASK;
  g.add(mask);
  const barMat = new THREE.MeshPhongMaterial({ color: 0xb8bcc2, shininess: 60 });
  const bar = (y: number, radius: number, arc: number) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(radius, r * 0.045, 6, 20, arc), barMat);
    m.position.y = y;
    m.rotation.set(Math.PI / 2, 0, -arc / 2);
    m.castShadow = true;
    mask.add(m);
  };
  bar(-r * 0.12, r * 1.08, 1.9);
  bar(-r * 0.42, r * 1.02, 1.7);
  const center = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.045, r * 0.045, r * 0.42, 6), barMat);
  center.position.set(r * 1.06, -r * 0.3, 0);
  mask.add(center);
  // Mounts where the bars meet the shell, beside the cheeks.
  for (const sz of [-1, 1]) {
    const mount = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.045, r * 0.045, r * 0.4, 6), barMat);
    mount.position.set(r * 0.62, -r * 0.27, sz * r * 0.84);
    mask.add(mount);
  }
  // Chin cup and strap.
  const cup = new THREE.Mesh(new THREE.SphereGeometry(r * 0.2, 10, 8), toon(0xffffff));
  cup.position.set(r * 0.62, -r * 0.72, 0);
  cup.scale.set(0.7, 0.55, 1);
  cup.userData.touchesFace = true; // it's meant to rest on the chin
  mask.add(cup);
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
  const { body, legL, legR, armL, armR, shinL, shinR, foreL, foreR } = m;
  root.add(body);

  // Team helmet: at the "Helmet" empty (its size sets the helmet's), else fitted around "Head".
  const helmetR = W * 0.33;
  if (m.helmet) {
    const size = 1 / m.scale; // the empty's own size in the file sets the helmet's
    const helmet = buildHelmet(helmetR, team.helmet);
    helmet.scale.multiplyScalar(size);
    m.helmet.add(helmet);
    removeClippingMask(look.kind!, helmet, body, [legL, legR, armL, armR]);
  } else if (m.head) {
    body.updateMatrixWorld(true);
    const hb = new THREE.Box3().setFromObject(m.head);
    const c = hb.getCenter(new THREE.Vector3());
    const size = hb.getSize(new THREE.Vector3());
    const helmet = buildHelmet(helmetR, team.helmet);
    helmet.position.copy(c);
    helmet.scale.setScalar((Math.max(size.y, size.z) * 0.55) / helmetR);
    body.add(helmet);
    removeClippingMask(look.kind!, helmet, body, [legL, legR, armL, armR]);
  }

  // Ball sits at the bottom of the right arm.
  body.updateMatrixWorld(true);
  const armBox = new THREE.Box3().setFromObject(armR);
  const ballAnchor = new THREE.Object3D();
  const hand = foreR ?? armR;
  const { x: handX, y: handY } = hand.getWorldPosition(new THREE.Vector3());
  // Arms that reach forward instead of hanging straight down carry it that much further forward.
  const forward = armBox.isEmpty() ? 0 : (armBox.min.x + armBox.max.x) / 2 - handX;
  ballAnchor.position.set(W * 0.12 + forward, armBox.isEmpty() ? -BODY.height * 0.25 : armBox.min.y - handY + W * 0.08, -W * 0.08);
  hand.add(ballAnchor);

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
  return { root, body, upper, head: m.helmet ?? m.head ?? upper, legL, legR, armL, armR, shinL, shinR, foreL, foreR, ring, ballAnchor, width: look?.kind ? widthOf(look.kind) : BODY.width, look: lookKey(look), phase: (index * 1.7) % (Math.PI * 2), heading, stance: { block: 0, carry: 0, pocket: 0, back: 0 }, pace: 0, contact: 0, stride: 1 };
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

  // Legs pivot at the hip and bend at the knee: a thigh, and a shin (with the shoe) on its own pivot.
  const KNEE = H * 0.2;
  const leg = (dz: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, H * 0.42, dz);
    const shin = new THREE.Group();
    shin.position.y = -KNEE;
    // Rounded ends meet at the knee, so it stays closed however far it bends.
    const r = W * (dress ? 0.08 : 0.13);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(r, H * 0.13, 4, 8), trim);
    thigh.position.y = -H * 0.135;
    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(r, H * 0.13, 4, 8), trim);
    calf.position.y = -H * 0.065;
    thigh.castShadow = calf.castShadow = true;
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(W * (dress ? 0.24 : 0.32), W * 0.14, W * (dress ? 0.16 : 0.22)), toon(outfit ? outfit.shoes : 0x222222));
    shoe.position.set(W * 0.07, KNEE - H * 0.4, 0);
    shin.add(calf, shoe);
    pivot.add(thigh, shin);
    body.add(pivot);
    return [pivot, shin] as const;
  };
  const [legL, shinL] = leg(-W * 0.17);
  const [legR, shinR] = leg(W * 0.17);
  legL.name = 'LegL';
  legR.name = 'LegR';
  shinL.name = 'ShinL';
  shinR.name = 'ShinR';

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

  // Arms pivot at the shoulder and bend at the elbow.
  const ELBOW = H * 0.13;
  const arm = (dz: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, H * 0.7, dz);
    const fore = new THREE.Group();
    fore.position.y = -ELBOW;
    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(W * 0.1, H * 0.1, 4, 8), jersey);
    upperArm.position.y = -H * 0.08;
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(W * 0.1, H * 0.1, 4, 8), jersey);
    forearm.position.y = -H * 0.05;
    upperArm.castShadow = forearm.castShadow = true;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(W * 0.11, 10, 8), handMat);
    hand.position.y = ELBOW - H * 0.26;
    fore.add(forearm, hand);
    pivot.add(upperArm, fore);
    body.add(pivot);
    return [pivot, fore] as const;
  };
  const [armL, foreL] = arm(-W * 0.5);
  const [armR, foreR] = arm(W * 0.5);
  armL.name = 'ArmL';
  armR.name = 'ArmR';
  foreL.name = 'ForearmL';
  foreR.name = 'ForearmR';
  const ballAnchor = new THREE.Object3D();
  ballAnchor.position.set(W * 0.12, ELBOW - H * 0.25, -W * 0.08);
  foreR.add(ballAnchor);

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
    } else if (outfit.hairStyle === 'dreads') {
      // A cap of hair under the back of the helmet, with locs hanging from it: a row down the back
      // and a few in front of each shoulder. [x, z, length, lean out]
      add(head, new THREE.SphereGeometry(W * 0.22, 12, 10), hairMat, -W * 0.14, -W * 0.14, 0, 1, 0.8, 1.4);
      const locs = [[-0.34, 0, 0.5, 0], [0.13, 0.31, 0.36, 0.1], [0.04, 0.34, 0.42, 0.16]];
      for (const [x, dz, len] of [[-0.33, 0.09, 0.42], [-0.31, 0.18, 0.48], [-0.26, 0.26, 0.4], [-0.17, 0.32, 0.44]]) locs.push([x, dz, len, dz * 0.4]);
      for (const [x, z, len, lean] of locs) {
        for (const side of z ? [-1, 1] : [1]) {
          const loc = add(head, new THREE.CapsuleGeometry(W * 0.042, W * len, 4, 8), hairMat, W * x, -W * (0.16 + len / 2), side * W * (z + (lean * len) / 2));
          loc.rotation.set(-side * lean, 0, x < -0.2 ? -0.12 : 0);
        }
      }
    } else if (outfit.hairStyle === 'wispy' || outfit.hairStyle === 'quiff') {
      // Short hair: a thin layer at the nape and sideburns under the helmet.
      add(head, new THREE.SphereGeometry(W * 0.2, 14, 10), hairMat, -W * 0.13, -W * 0.18, 0, 0.9, 0.55, 1.3);
      for (const dz of [-1, 1]) add(head, new THREE.SphereGeometry(W * 0.05, 8, 6), hairMat, W * 0.12, -W * 0.09, dz * W * 0.23, 0.8, 1.7, 0.7);
      // Locks as [x, y, z, length, thickness, lean sideways, lean forward].
      const locks =
        outfit.hairStyle === 'wispy'
          ? // Fine loose strands at the neck; none in front of the helmet.
            [[-0.29, -0.27, 0, 0.16, 0.022, 0, 2.8], [-0.28, -0.27, 0.1, 0.18, 0.022, 0.25, 2.7], [-0.28, -0.27, -0.09, 0.14, 0.022, -0.3, 2.7], [-0.22, -0.27, 0.19, 0.16, 0.022, 0.5, 2.8], [-0.22, -0.27, -0.2, 0.18, 0.022, -0.45, 2.8]]
          : // The front pushed up a little, over the brow of the helmet, in soft rounded tufts.
            [[0.34, 0.14, 0.02, 0.17, 0.05, 0.3, -0.45], [0.335, 0.135, 0.085, 0.15, 0.048, 0.45, -0.45], [0.335, 0.135, -0.045, 0.17, 0.05, 0.2, -0.45], [0.32, 0.125, -0.11, 0.14, 0.045, 0.1, -0.45], [0.3, 0.12, 0.145, 0.11, 0.042, 0.6, -0.45], [0.3, 0.12, -0.16, 0.1, 0.04, 0, -0.45]];
      for (const [x, y, z, len, thick, side, fwd] of locks) add(head, outfit.hairStyle === 'wispy' ? new THREE.ConeGeometry(W * thick, W * len, 7) : new THREE.CapsuleGeometry(W * thick, W * len * 0.7, 4, 10), hairMat, W * x, W * y, W * z).rotation.set(side, 0, fwd);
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
    if (outfit.chubby) {
      // Full cheeks and a soft chin filling the bottom of the face opening.
      for (const dz of [-1, 1]) add(head, new THREE.SphereGeometry(W * 0.135, 14, 10), skin, W * 0.19, -W * 0.14, dz * W * 0.135);
      add(head, new THREE.SphereGeometry(W * 0.15, 14, 10), skin, W * 0.16, -W * 0.21, 0, 1, 0.75, 1.25);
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
      for (const a of [foreL, foreR]) add(a, new THREE.CapsuleGeometry(W * 0.105, H * 0.04, 4, 8), skin, 0, ELBOW - H * 0.2, 0);
      // Chunky boots.
      for (const sh of [shinL, shinR]) add(sh, new THREE.SphereGeometry(W * 0.17, 10, 8), toon(outfit.shoes), W * 0.08, KNEE - H * 0.39, 0, 1.2, 0.7, 0.9);
    } else if (outfit.style === 'creature') {
      pads.visible = false;
      torso.scale.set(0.95, 1.05, 1);
      // Lighter belly and chest.
      add(body, new THREE.SphereGeometry(W * 0.3, 14, 10), toon(outfit.belly ?? outfit.skin), W * 0.1, H * 0.56, 0, 0.75, 1.15, 0.85);
      // Round shoulders instead of pads, and big feet.
      for (const dz of [-1, 1]) add(body, new THREE.SphereGeometry(W * 0.17, 10, 8), jersey, 0, H * 0.69, dz * W * 0.36);
      for (const sh of [shinL, shinR]) add(sh, new THREE.SphereGeometry(W * 0.17, 10, 8), toon(outfit.shoes), W * 0.1, KNEE - H * 0.39, 0, 1.4, 0.65, 0.95);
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
        for (const a of [foreL, foreR]) add(a, new THREE.TorusGeometry(W * 0.11, W * 0.035, 6, 12), toon(0x222222), 0, ELBOW - H * 0.2, 0).rotation.x = Math.PI / 2;
      }
    } else if (outfit.style === 'round') {
      // One big ball for a body, stubby arms and feet.
      pads.visible = false;
      torso.visible = false;
      add(body, new THREE.SphereGeometry(W * 0.42, 20, 16), jersey, 0, H * 0.52, 0);
      for (const sh of [shinL, shinR]) add(sh, new THREE.SphereGeometry(W * 0.17, 10, 8), toon(outfit.shoes), W * 0.08, KNEE - H * 0.38, 0, 1.4, 0.75, 1);
      // Rosy cheeks or a visor glow.
      add(head, new THREE.SphereGeometry(W * 0.05, 8, 6), toon(outfit.mask !== undefined ? 0xffe060 : 0xff6f9a), W * 0.33, -W * 0.08, W * 0.14);
      add(head, new THREE.SphereGeometry(W * 0.05, 8, 6), toon(outfit.mask !== undefined ? 0xffe060 : 0xff6f9a), W * 0.33, -W * 0.08, -W * 0.14);
    } else if (outfit.style === 'polo' || outfit.style === 'shirt' || outfit.style === 'suit') {
      // Everyday clothes: one shaped piece from the hem to the neck, natural shoulders instead of pads.
      pads.visible = false;
      torso.visible = false;
      const polo = outfit.style === 'polo';
      const suit = outfit.style === 'suit';
      // [radius, height] up the body. The polo is pear-shaped, with a soft belly pushed out in front.
      const profile = polo
        ? [[0.33, 0.42], [0.385, 0.44], [0.41, 0.49], [0.41, 0.54], [0.385, 0.6], [0.34, 0.66], [0.26, 0.71], [0.15, 0.745]]
        : [[0.31, 0.41], [0.325, 0.44], [0.325, 0.5], [0.34, 0.57], [0.345, 0.63], [0.31, 0.68], [0.23, 0.72], [0.14, 0.75]];
      const belly = polo ? 0.11 : 0.02;
      const outline = new THREE.SplineCurve(profile.map(([rad, y]) => new THREE.Vector2(W * rad, H * y))).getPoints(24);
      const bulge = (y: number) => W * belly * Math.exp(-(((y / H - 0.52) / 0.12) ** 2));
      /** Front of the shirt (x) at a height and distance from the middle, `out` further from the body. */
      const frontX = (y: number, z: number, out = 0) => {
        const i = Math.max(1, outline.findIndex((q) => q.y >= y));
        const [lo, hi] = [outline[i - 1], outline[i]];
        const rad = THREE.MathUtils.lerp(lo.x, hi.x, THREE.MathUtils.clamp((y - lo.y) / (hi.y - lo.y), 0, 1)) + out;
        const front = Math.sqrt(Math.max(0, 1 - (z / rad) ** 2));
        return front * (rad * 0.85 + bulge(y));
      };
      /** Shapes a lathed piece like the body: flatter front to back, with the belly. */
      const shape = (geo: THREE.BufferGeometry) => {
        const at = geo.attributes.position;
        for (let i = 0; i < at.count; i++) {
          const x = at.getX(i);
          const front = Math.max(0, x / Math.max(1e-6, Math.hypot(x, at.getZ(i))));
          at.setX(i, x * 0.85 + bulge(at.getY(i)) * front);
        }
        geo.computeVertexNormals();
        return geo;
      };
      const cloth = (across: number, up: number) => (outfit.squares ? squaresCloth(outfit.squares, across, up) : jersey);
      const outer = suit ? toon(outfit.coat ?? 0x222228) : undefined;
      add(body, shape(new THREE.LatheGeometry(outline, 28)), cloth(17, 7), 0, 0, 0);
      const shoulder = outer ?? cloth(8, 4);
      for (const dz of [-1, 1]) add(body, new THREE.SphereGeometry(W * 0.16, 12, 10), shoulder, 0, H * 0.675, dz * W * 0.36);
      // Seat of the trousers.
      add(body, new THREE.SphereGeometry(W * (polo ? 0.36 : 0.32), 16, 12), bottom, 0, H * (polo ? 0.43 : 0.415), 0, polo ? 0.9 : 0.82, 0.5, 1);
      // Lift the head a little so the collar shows: a band round the neck and two points.
      head.position.y = H * 0.9;
      const collarMat = toon(new THREE.Color(outfit.top).multiplyScalar(polo ? 0.62 : 0.88).getHex());
      add(body, new THREE.TorusGeometry(W * 0.2, W * 0.05, 8, 20), collarMat, W * 0.02, H * 0.735, 0).rotation.x = Math.PI / 2;
      for (const dz of [-1, 1]) {
        const point = add(body, new THREE.ConeGeometry(W * 0.1, W * 0.2, 4), collarMat, W * 0.25, H * 0.69, dz * W * 0.105, 0.35, 1, 1);
        point.rotation.set(dz * 0.35, 0, Math.PI + 0.55);
      }
      // Placket and buttons: two at the neck of a polo, all the way down a button-down.
      if (polo) {
        add(body, new THREE.BoxGeometry(W * 0.03, H * 0.1, W * 0.08), collarMat, W * 0.32, H * 0.645, 0).rotation.z = 0.5;
        for (const [x, y] of [[0.315, 0.665], [0.36, 0.63]]) add(body, new THREE.SphereGeometry(W * 0.022, 8, 6), toon(0xffffff), W * x, H * y, 0);
      } else {
        const placket = new THREE.PlaneGeometry(W * 0.07, H * 0.27, 1, 12).rotateY(Math.PI / 2).translate(0, H * 0.555, 0);
        const at = placket.attributes.position;
        for (let i = 0; i < at.count; i++) at.setX(i, frontX(at.getY(i), at.getZ(i), W * 0.012));
        placket.computeVertexNormals();
        add(body, placket, collarMat, 0, 0, 0);
        for (const y of [0.65, 0.6, 0.55, 0.5, 0.45]) add(body, new THREE.SphereGeometry(W * 0.018, 8, 6), toon(0x9aa0ac), frontX(H * y, 0, W * 0.015), H * y, 0);
      }
      if (outer) {
        // The coat: open down the front, a little longer than the shirt, with lapels folded back.
        const gap = 0.6;
        const coat = outline.filter((q) => q.y < H * 0.735).map((q) => new THREE.Vector2(q.x + W * 0.045, q.y));
        coat.unshift(new THREE.Vector2(W * 0.385, H * 0.35));
        outer.side = THREE.DoubleSide;
        add(body, shape(new THREE.LatheGeometry(coat, 28, Math.PI / 2 + gap, Math.PI * 2 - gap * 2)), outer, 0, 0, 0);
        const lapelMat = toon(0x3a3a44);
        lapelMat.side = THREE.DoubleSide;
        for (const dz of [-1, 1]) {
          const lapel = new THREE.PlaneGeometry(1, 1, 4, 10);
          const at = lapel.attributes.position;
          for (let i = 0; i < at.count; i++) {
            const up = at.getY(i) + 0.5; // 0 at the bottom of the lapel, 1 at the collar
            const y = H * (0.52 + 0.2 * up);
            const rad = frontX(y, 0) / 0.85 + W * 0.045;
            const z = rad * Math.sin(gap) + (at.getX(i) + 0.5) * W * 0.13 * Math.min(1, up * 1.6);
            at.setXYZ(i, frontX(y, z, W * 0.065), y, dz * z);
          }
          lapel.computeVertexNormals();
          add(body, lapel, lapelMat, 0, 0, 0);
        }
      }
      if (outfit.chain !== undefined) {
        // A chain hanging over the chest from under the collar.
        const links = Array.from({ length: 13 }, (_, i) => {
          const t = i / 6 - 1;
          const [y, z] = [H * (0.63 + 0.085 * t * t), W * 0.17 * t];
          return new THREE.Vector3(frontX(y, z, W * 0.03), y, z);
        });
        add(body, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(links), 32, W * 0.02, 6), toon(outfit.chain), 0, 0, 0);
      }
      if (outer) {
        // Long coat sleeves with a bit of shirt cuff at the wrist.
        for (const a of [armL, armR, foreL, foreR]) (a.children[0] as THREE.Mesh).material = outer;
        for (const a of [foreL, foreR]) add(a, new THREE.CylinderGeometry(W * 0.108, W * 0.108, H * 0.02, 14), jersey, 0, ELBOW - H * 0.215, 0);
      } else {
        // Short sleeves with a cuff, bare forearms.
        for (const a of [armL, armR]) {
          (a.children[0] as THREE.Mesh).material = cloth(5, 4);
          add(a, new THREE.CylinderGeometry(W * 0.125, W * 0.135, H * 0.03, 14), polo ? collarMat : cloth(6, 0.5), 0, -H * 0.115, 0);
        }
        for (const a of [foreL, foreR]) (a.children[0] as THREE.Mesh).material = skin;
      }
      for (const sh of [shinL, shinR]) add(sh, new THREE.SphereGeometry(W * 0.16, 10, 8), toon(outfit.shoes), W * 0.08, KNEE - H * 0.39, 0, 1.3, 0.7, 0.95);
    } else if (outfit.style === 'tunic') {
      // Tunic over the shirt; tights below (legs in `bottom`), sleeves in the tunic color.
      torso.scale.set(0.85, 1, 0.95);
      pads.visible = false;
      for (const dz of [-1, 1]) add(body, new THREE.SphereGeometry(W * 0.15, 10, 8), jersey, 0, H * 0.69, dz * W * 0.36);
      for (const sh of [shinL, shinR]) add(sh, new THREE.CapsuleGeometry(W * 0.15, H * 0.1, 4, 8), toon(outfit.shoes), W * 0.02, KNEE - H * 0.34, 0);
    } else {
      // Slim bodice with a wide, floor-length gown.
      torso.scale.set(0.62, 1, 0.66);
      pads.visible = false;
      // Puffed sleeves at the shoulders, long gloves below.
      for (const a of [armL, armR]) add(a, new THREE.SphereGeometry(W * 0.15, 10, 8), bottom, 0, -H * 0.02, 0);
      for (const a of [foreL, foreR]) add(a, new THREE.CapsuleGeometry(W * 0.085, H * 0.09, 4, 8), handMat, 0, ELBOW - H * 0.19, 0);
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

  // Longer or stubbier arms: stretch each half along its length. The joints themselves aren't
  // scaled, so the forearm keeps its shape when the elbow bends.
  const armLength = outfit?.style === 'creature' ? (outfit.reach ?? 1) : outfit?.style === 'round' ? 0.55 : 1;
  if (armLength !== 1) {
    for (const half of [armL, armR, foreL, foreR]) {
      const stretched = new THREE.Group();
      stretched.scale.y = armLength;
      for (const o of [...half.children]) {
        if (o === foreL || o === foreR || o === ballAnchor) o.position.y *= armLength;
        else stretched.add(o);
      }
      half.add(stretched);
    }
  }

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
  return { root, body, upper, head, legL, legR, armL, armR, shinL, shinR, foreL, foreR, ring, ballAnchor, width: look?.kind ? widthOf(look.kind) : BODY.width, look: lookKey(look), phase: (index * 1.7) % (Math.PI * 2), heading, stance: { block: 0, carry: 0, pocket: 0, back: 0 }, pace: 0, contact: 0, stride: dress ? 0.5 : 1 };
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
 * A play being simulated as it's watched, and the people steering it. The caller starts the sim and
 * owns the controllers; the view only asks for the next tick and draws what comes back.
 */
export interface LiveSession {
  play: LivePlay<Recorded>;
  /** Called every screen frame, to read the controllers. `facing`: +1 when up the screen is +x, -1 when it's -x. */
  poll(info: LiveInfo, facing: 1 | -1): void;
  /** Inputs for the next tick. */
  inputs(info: LiveInfo, facing: 1 | -1): Partial<Record<LiveSide, LiveInput>>;
  /** Name and color of the marker over each side's controlled player. */
  badges: Partial<Record<LiveSide, { label: string; color: string }>>;
  /** Button to show over each receiver the passer can throw to. */
  buttons(info: LiveInfo): { id: string; label: string; color: string }[];
  /** Button help along the bottom, one line per person. */
  hints(info: LiveInfo): { label: string; color: string; items: [string, string][] }[];
  /** Draw the routes before the snap. */
  showArt(): boolean;
  /** Pulled-back camera. */
  wide(): boolean;
  /** The finished result, as soon as the whistle goes. */
  onResult(result: Recorded): void;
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
  /** Same, but the play is simulated as it's shown, with people steering players (Couch mode). */
  runLive(session: LiveSession, describe: (r: Recorded) => string, opts?: LivePlayOptions): void;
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
const STAND: Pose = { bend: 0, lean: 0, roll: 0, twist: 0, lift: 0, armL: 0, armR: 0, armLx: 0.08, armRx: 0.08, turnL: 0, turnR: 0, elbowL: 0.15, elbowR: 0.15, legL: 0, legR: 0, kneeL: 0, kneeR: 0 };
/** Athletic stance: knees bent, one foot a little ahead, hands up in front. */
const READY: Pose = { ...STAND, bend: -0.28, armL: 0.2, armR: 0.2, armLx: 0.18, armRx: 0.18, turnL: 0.35, turnR: 0.35, elbowL: 1.0, elbowR: 1.0, legL: 0.52, legR: 0.22, kneeL: 0.62, kneeR: 0.62 };

/**
 * Joint angles for one character. lean < 0 tips forward; arm/leg > 0 swings forward; armLx/armRx
 * raise the arm out sideways (with the arms overhead it's the other way round: < 0 spreads them).
 * Elbows and knees only bend one way, so 0 is straight and positive is bent. Feet are kept on the
 * turf whatever the legs do (see applyPose).
 */
interface Pose {
  /** Bend at the waist (< 0 forward). */
  bend: number;
  /** Tip of the whole body from the feet (< 0 forward). */
  lean: number;
  /** Lean of the upper body to the side at the waist (< 0 toward the player's left). */
  bendSide?: number;
  roll: number;
  twist: number;
  /** Height of the lower foot above the turf (jumps, the flight phase of a run). */
  lift: number;
  armL: number;
  armR: number;
  armLx: number;
  armRx: number;
  /** Each arm turned about its own length: > 0 brings a bent forearm in across the body, < 0 turns it out (and up, with the arm raised sideways). */
  turnL: number;
  turnR: number;
  elbowL: number;
  elbowR: number;
  legL: number;
  legR: number;
  kneeL: number;
  kneeR: number;
  /** Each leg swung out to its own side (side-steps). */
  legLx?: number;
  legRx?: number;
}

const blend = (a: Pose, b: Pose, k: number): Pose => {
  const out = { ...a };
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Pose>) out[key] = lerp(a[key] ?? 0, b[key] ?? 0, k);
  return out;
};

/** Slots that line up in a three-point stance before the snap. */
const LINEMEN = /^(C|LG|RG|LT|RT|DL\d)$/;
/** Down in a three-point stance: hips low, back flat, one hand on the turf, the other forearm on the thigh. */
const THREE_POINT: Pose = { ...READY, bend: -1.05, lean: -0.1, bendSide: 0, armL: 0.5, armLx: 0.2, turnL: 0.6, elbowL: 1.5, armR: 1.25, armRx: 0.1, turnR: 0, elbowR: 0.1, legL: 1.0, kneeL: 1.6, legR: 0.55, kneeR: 1.5 };

/** The ball carried in one arm: elbow in at the ribs, forearm level with the ball resting on it. */
const TUCK = { armR: 0, armRx: 0.1, turnR: 0.55, elbowR: 1.75 };
/** The passer's grip before a throw: both hands on the ball in front of the chest. */
const POCKET = { armL: 0.75, armLx: -0.4, turnL: 1.15, elbowL: 1.35, armR: 0.45, armRx: -0.25, turnR: 0.8, elbowR: 1.7 };

/** Fills in a pose from keyframes: [progress, angles], each listing the same joints. Eases between them. */
function keyed(u: number, keys: [number, Partial<Pose>][]): Partial<Pose> {
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const [t0, a] = keys[i];
  const [t1, b] = keys[i + 1];
  const k = Math.max(0, Math.min(1, (u - t0) / (t1 - t0)));
  const e = k * k * (3 - 2 * k);
  const out: Partial<Pose> = {};
  for (const j of Object.keys(a) as (keyof Pose)[]) out[j] = lerp(a[j]!, b[j] ?? a[j]!, e);
  return out;
}

/** The same move done to the other side: left and right swapped, sideways angles flipped. */
function mirror(p: Partial<Pose>, arms = true): Partial<Pose> {
  const out: Partial<Pose> = {};
  for (const [k, v] of Object.entries(p) as [keyof Pose, number][]) {
    const side = /^(arm|turn|elbow|leg|knee)(L|R)(x?)$/.exec(k);
    if (side && (arms || /^(leg|knee)/.test(k))) out[`${side[1]}${side[2] === 'L' ? 'R' : 'L'}${side[3]}` as keyof Pose] = v;
    else out[k] = k === 'roll' || k === 'twist' || k === 'bendSide' ? -v : v;
  }
  return out;
}

/** Keyframes written for a move to the player's right (dir > 0), mirrored for the left. */
function sided(u: number, dir: number, keys: [number, Partial<Pose>][], arms = true): Partial<Pose> {
  const pose = keyed(u, keys);
  return dir > 0 ? pose : mirror(pose, arms);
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
  let plan: Choreography = { total: 0, actions: [], ragdolls: new Map(), endVel: new Map(), carriers: [], clashes: [], puffs: [], paths: new Map() };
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
    <div class="r3-meter" hidden><div><i class="mark"></i><i class="power"></i><i class="bar"></i></div><span></span></div>
    <div class="r3-hints" hidden></div>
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
  const meterEl = q<HTMLDivElement>('.r3-meter');
  const hintsEl = q<HTMLDivElement>('.r3-hints');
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

  // Live play (Couch mode): the sim runs just ahead of what's drawn.
  let session: LiveSession | null = null;
  let liveInfo: LiveInfo | null = null;
  let liveAcc = 0;
  /** A live play's camera stays behind the play until the next huddle, after the whistle too. */
  let liveCam: { facing: 1 | -1; wide: boolean } | null = null;
  /** When the ball is snapped, for linemen coming out of their stance. */
  let snapAt = 0;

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

  /** Upper-arm swing that points a slightly bent arm at a ball `z` yards up (shoulder height is about 1.4). */
  const reachAngle = (z: number) => Math.PI / 2 + Math.asin(Math.max(-0.9, Math.min(1, (z - BODY.height * 0.7) / 0.5)));

  /** Target pose for an action at progress u (0-1). Joints it leaves out keep the running or blocking pose. */
  function actionPose(a: Action, u: number, time: number): Partial<Pose> {
    const arc = Math.sin(Math.PI * u);
    switch (a.kind) {
      case 'throw':
      case 'windup':
        // Ball at the chest, cocked by the ear with the elbow up and the front shoulder turned to
        // the target, elbow leads through, arm snaps straight at release (u = 0.62), follow through.
        return keyed(u, [
          [0, { ...POCKET, twist: -0.2, bend: 0, lean: 0, legL: 0.35, kneeL: 0.45, legR: 0.1, kneeR: 0.45 }],
          [0.34, { armR: -0.35, armRx: 1.35, turnR: -1.5, elbowR: 1.75, armL: 1.3, armLx: 0.35, turnL: 0.2, elbowL: 0.35, twist: -0.75, bend: 0.12, lean: 0.06, legL: 0.6, kneeL: 0.7, legR: -0.05, kneeR: 0.55 }],
          [0.5, { armR: 0.3, armRx: 1.6, turnR: -1.8, elbowR: 1.6, armL: 0.8, armLx: 0.4, turnL: 0.4, elbowL: 1.0, twist: -0.1, bend: 0, lean: 0, legL: 0.5, kneeL: 0.35, legR: -0.25, kneeR: 0.5 }],
          [0.63, { armR: 0.8, armRx: 1.95, turnR: -1.0, elbowR: 0.12, armL: 0.2, armLx: 0.25, turnL: 0.6, elbowL: 1.7, twist: 0.35, bend: -0.2, lean: -0.08, legL: 0.4, kneeL: 0.25, legR: -0.5, kneeR: 0.55 }],
          [0.84, { armR: 0.95, armRx: 0.2, turnR: 0.5, elbowR: 0.35, armL: 0, armLx: 0.2, turnL: 0.4, elbowL: 1.5, twist: 0.5, bend: -0.5, lean: -0.1, legL: 0.45, kneeL: 0.4, legR: -0.5, kneeR: 0.9 }],
          [1, { armR: 0.5, armRx: 0.1, turnR: 0.5, elbowR: 0.8, armL: 0.1, armLx: 0.15, turnL: 0.4, elbowL: 1.2, twist: 0.2, bend: -0.25, lean: 0, legL: 0.4, kneeL: 0.5, legR: 0, kneeR: 0.6 }],
        ]);
      case 'handoff':
        // Reach the ball out to the runner, then pull the empty hand back.
        return keyed(u, [
          [0, { armR: 0.4, armRx: 0.05, turnR: 0.6, elbowR: 1.6, armL: 0.35, turnL: 0.6, elbowL: 1.6, bend: -0.15 }],
          [0.6, { armR: 1.1, armRx: 0.1, turnR: 0.3, elbowR: 0.3, armL: 0.5, turnL: 0.6, elbowL: 1.4, bend: -0.35 }],
          [1, { armR: 0.6, armRx: 0.1, turnR: 0.4, elbowR: 1.0, armL: 0.3, turnL: 0.5, elbowL: 1.3, bend: -0.1 }],
        ]);
      case 'take':
        // The pocket: near elbow up with that forearm across the chest, the other hand under the ball.
        return keyed(u, [
          [0, { armL: 0.9, armLx: 0.5, turnL: 1.1, elbowL: 1.5, armR: 0.2, armRx: 0.05, turnR: 1.0, elbowR: 1.4, bend: -0.2 }],
          [0.7, { armL: 0.7, armLx: 0.35, turnL: 1.2, elbowL: 1.8, armR: 0.25, armRx: 0.05, turnR: 1.0, elbowR: 1.6, bend: -0.4 }],
          [1, { armL: 0.2, armLx: 0.2, turnL: 0.8, elbowL: 1.7, armR: 0, armRx: 0.12, turnR: 0.6, elbowR: 1.75, bend: -0.2 }],
        ]);
      case 'catch': {
        // Hands out to the ball with soft elbows, thumbs together; the elbows give as it arrives
        // (u = 0.75) and pull it in to the chest.
        const up = reachAngle(a.ballZ ?? 1.3);
        const hands = { armLx: 0.02, armRx: 0.02, turnL: 0.5, turnR: 0.5 };
        return keyed(u, [
          [0, { ...hands, armL: 0.4, armR: 0.4, elbowL: 1.5, elbowR: 1.5, bend: 0 }],
          [0.55, { ...hands, armL: up - 0.1, armR: up - 0.1, elbowL: 0.3, elbowR: 0.3, bend: -0.12 }],
          [0.75, { ...hands, armL: up - 0.25, armR: up - 0.25, elbowL: 0.6, elbowR: 0.6, bend: -0.12 }],
          [1, { armLx: 0.1, armRx: 0.1, turnL: 0.9, turnR: 0.8, armL: 0.3, armR: 0.2, elbowL: 1.9, elbowR: 1.85, bend: -0.25 }],
        ]);
      }
      case 'reach': {
        // Load the knees, go up for it fully stretched, land soft with nothing.
        const up = Math.max(2.3, reachAngle(a.ballZ ?? 2));
        const jump = Math.max(0, Math.sin(Math.PI * smooth(0.25, 1, u)));
        return {
          ...keyed(u, [
            [0, { armL: 0.2, armR: 0.2, elbowL: 1.3, elbowR: 1.3, legL: 0.6, legR: 0.35, kneeL: 1.0, kneeR: 1.0, bend: -0.3 }],
            [0.45, { armL: up, armR: up, elbowL: 0.12, elbowR: 0.12, legL: 0.1, legR: -0.25, kneeL: 0.15, kneeR: 0.2, bend: 0.08 }],
            [0.75, { armL: up, armR: up, elbowL: 0.08, elbowR: 0.08, legL: 0.15, legR: -0.3, kneeL: 0.6, kneeR: 0.7, bend: 0.05 }],
            [1, { armL: 1.4, armR: 1.4, elbowL: 0.9, elbowR: 0.9, legL: 0.55, legR: 0.2, kneeL: 0.8, kneeR: 0.8, bend: -0.25 }],
          ]),
          armLx: -0.08,
          armRx: -0.08,
          lift: 0.4 * jump,
        };
      }
      case 'swat': {
        // Coil, spring up with the arm straight into the passing lane, whip it down so the hand
        // meets the ball (u = 0.55), and land on bent knees. Higher balls take a bigger jump.
        const z = a.ballZ ?? 2;
        const jump = Math.max(0.15, Math.min(0.45, (z - 1) * 0.4));
        const hit = reachAngle(z - jump);
        const up = Math.max(2.7, hit);
        return {
          ...keyed(u, [
            [0, { armR: 1.3, armRx: 0.3, turnR: 0, elbowR: 1.9, armL: 0.5, elbowL: 1.3, legL: 0.65, kneeL: 1.1, legR: 0.4, kneeR: 1.1, bend: -0.3, twist: -0.25 }],
            [0.36, { armR: up, armRx: -0.25, turnR: 0, elbowR: 0.1, armL: 0.9, elbowL: 0.8, legL: 0.2, kneeL: 0.2, legR: -0.25, kneeR: 0.3, bend: 0.1, twist: -0.1 }],
            [0.55, { armR: hit, armRx: -0.1, turnR: 0.1, elbowR: 0.1, armL: 0.5, elbowL: 1.0, legL: 0.35, kneeL: 0.6, legR: -0.3, kneeR: 0.8, bend: -0.12, twist: 0.2 }],
            [0.74, { armR: 0.5, armRx: -0.1, turnR: 0.4, elbowR: 0.4, armL: 0.1, elbowL: 1.2, legL: 0.5, kneeL: 0.6, legR: 0, kneeR: 0.7, bend: -0.45, twist: 0.35 }],
            [1, { armR: 0.4, armRx: 0.1, turnR: 0.3, elbowR: 0.9, armL: 0.2, elbowL: 1.0, legL: 0.65, kneeL: 0.95, legR: 0.3, kneeR: 0.95, bend: -0.3, twist: 0.1 }],
          ]),
          lift: jump * Math.sin(Math.PI * smooth(0.12, 0.92, u)),
        };
      }
      case 'cut': {
        // Change of direction: reach the outside foot out to the side (u = 0.3), plant it with
        // the hips sunk as the body comes over it (u = 0.45), then push off it and drive the
        // inside knee out along the new line (u = 0.65). The body stays mostly upright; only
        // a small lean into the turn. Written for a cut to the right (plant the left foot).
        // (Facing swings to the new direction through the plant; see updatePlay.)
        return sided(u, a.dir, [
          [0, { bend: -0.12, roll: 0, twist: 0, bendSide: 0, legL: 0.3, kneeL: 0.6, legR: -0.2, kneeR: 0.9, legLx: 0, legRx: 0, armL: -0.3, armLx: 0.12, elbowL: 1.4, armR: 0.4, armRx: 0.12, elbowR: 1.4 }],
          [0.3, { bend: -0.28, roll: 0.04, twist: 0, bendSide: 0.03, legL: 0.35, kneeL: 0.45, legR: -0.1, kneeR: 1.0, legLx: 0.42, legRx: 0, armL: 0.5, armLx: 0.3, elbowL: 1.3, armR: -0.2, armRx: 0.2, elbowR: 1.3 }],
          [0.45, { bend: -0.38, roll: 0.12, twist: -0.15, bendSide: 0.08, legL: 0.12, kneeL: 1.1, legR: 0, kneeR: 1.25, legLx: 0.5, legRx: 0, armL: 0.8, armLx: 0.35, elbowL: 1.5, armR: -0.5, armRx: 0.25, elbowR: 1.2 }],
          [0.65, { bend: -0.3, roll: 0.08, twist: -0.08, bendSide: 0.05, legL: -0.35, kneeL: 0.3, legR: 0.95, kneeR: 1.6, legLx: 0.28, legRx: 0.1, armL: 0.9, armLx: 0.15, elbowL: 1.45, armR: -0.7, armRx: 0.15, elbowR: 1.1 }],
          [1, { bend: -0.12, roll: 0, twist: 0, bendSide: 0, legL: 0.2, kneeL: 0.7, legR: 0.2, kneeR: 0.7, legLx: 0, legRx: 0, armL: 0.1, armLx: 0.12, elbowL: 1.3, armR: 0.1, armRx: 0.12, elbowR: 1.3 }],
        ]);
      }
      case 'juke':
        // Side-step, body kept upright and square downfield: sink the hips and stab the near
        // foot out wide to one side (u = 0.22), sell it with the head and shoulders, push off
        // that foot as the other one steps out wide the other way (u = 0.45), land on it and
        // bring the push-off leg back under (u = 0.7). Written for a jab to the left and a
        // step to the right. The ball stays tucked; the free arm goes out for balance.
        return sided(
          u,
          a.dir,
          [
            [0, { bend: -0.15, roll: 0, twist: 0, bendSide: 0, legL: 0.3, kneeL: 0.6, legR: 0.1, kneeR: 0.6, legLx: 0, legRx: 0, armL: 0.2, armLx: 0.15, turnL: 0.3, elbowL: 1.3 }],
            [0.22, { bend: -0.3, roll: -0.06, twist: 0.25, bendSide: -0.06, legL: 0.05, kneeL: 0.75, legR: 0.05, kneeR: 1.0, legLx: 0.5, legRx: 0.05, armL: 0.4, armLx: 0.85, turnL: 0, elbowL: 0.8 }],
            [0.45, { bend: -0.28, roll: 0.07, twist: -0.2, bendSide: 0.05, legL: -0.05, kneeL: 0.2, legR: 0.15, kneeR: 1.1, legLx: 0.3, legRx: 0.5, armL: 0.6, armLx: 0.7, turnL: 0.2, elbowL: 1.0 }],
            [0.7, { bend: -0.22, roll: 0.04, twist: -0.1, bendSide: 0.03, legL: 0.5, kneeL: 1.3, legR: 0, kneeR: 0.8, legLx: 0.08, legRx: 0.3, armL: 0.4, armLx: 0.4, turnL: 0.3, elbowL: 1.2 }],
            [1, { bend: -0.12, roll: 0, twist: 0, bendSide: 0, legL: 0.2, kneeL: 0.6, legR: 0.2, kneeR: 0.6, legLx: 0, legRx: 0, armL: 0.2, armLx: 0.15, turnL: 0.3, elbowL: 1.3 }],
          ],
          false,
        );
      case 'spin':
        // Ball in tight, low and compact; the turn itself is added when he's drawn.
        return keyed(u, [
          [0, { bend: -0.2, lean: -0.05, armL: 0.5, armLx: 0.1, turnL: 1.0, elbowL: 1.6, legL: 0.5, kneeL: 0.9, legR: 0, kneeR: 0.6 }],
          [0.5, { bend: -0.4, lean: -0.1, armL: 0.7, armLx: 0.05, turnL: 1.3, elbowL: 1.9, legL: 0.1, kneeL: 1.0, legR: 0.6, kneeR: 1.2 }],
          [1, { bend: -0.2, lean: -0.1, armL: 0.3, armLx: 0.15, turnL: 0.5, elbowL: 1.3, legL: 0.5, kneeL: 0.8, legR: 0.1, kneeR: 0.6 }],
        ]);
      case 'hurdle':
        // Up and over: lead leg thrown high, trail leg folded behind, free arm out for balance.
        return keyed(u, [
          [0, { bend: -0.25, lean: -0.05, lift: 0, armL: -0.3, armLx: 0.2, turnL: 0.2, elbowL: 1.2, legL: 0.5, kneeL: 1.0, legR: -0.1, kneeR: 0.9 }],
          [0.5, { bend: -0.35, lean: -0.1, lift: 1.15, armL: 1.1, armLx: 0.7, turnL: 0, elbowL: 0.5, legL: 1.75, kneeL: 0.5, legR: -0.5, kneeR: 1.9 }],
          [1, { bend: -0.3, lean: -0.05, lift: 0, armL: 0.2, armLx: 0.3, turnL: 0.3, elbowL: 1.1, legL: 0.6, kneeL: 0.9, legR: 0, kneeR: 1.0 }],
        ]);
      case 'stiffArm':
        return { bend: -0.3, lean: -0.1, twist: -0.3, armL: 0.3 + 1.25 * smooth(0, 0.25, u), armLx: 0.35, turnL: 0.2, elbowL: 1.3 - 1.2 * smooth(0.05, 0.3, u) };
      case 'whiff':
        // Bites on the jab: lunges that way with both arms out, they close on air, then he
        // twists to look back at the runner going past and stumbles on crossed feet.
        return sided(u, a.dir, [
          [0, { lean: 0, bend: -0.3, roll: 0, twist: 0, armL: 0.8, armR: 0.8, armLx: 0.4, armRx: 0.4, turnL: 0.3, turnR: 0.3, elbowL: 1.0, elbowR: 1.0, legL: 0.6, kneeL: 0.9, legR: 0.2, kneeR: 0.9 }],
          [0.3, { lean: -0.5, bend: -0.5, roll: 0.38, twist: -0.2, armL: 1.6, armR: 1.7, armLx: 0.65, armRx: 0.65, turnL: 0.3, turnR: 0.3, elbowL: 0.25, elbowR: 0.2, legL: 0.95, kneeL: 1.25, legR: -0.5, kneeR: 0.3 }],
          [0.45, { lean: -0.55, bend: -0.55, roll: 0.42, twist: -0.1, armL: 1.5, armR: 1.5, armLx: -0.1, armRx: -0.1, turnL: 1.2, turnR: 1.2, elbowL: 1.55, elbowR: 1.55, legL: 0.9, kneeL: 1.3, legR: -0.5, kneeR: 0.4 }],
          [0.7, { lean: -0.2, bend: -0.4, roll: 0.1, twist: 0.95, armL: 1.2, armR: 0.3, armLx: 0.9, armRx: 0.7, turnL: 0, turnR: 0, elbowL: 0.4, elbowR: 0.8, legL: 0.2, kneeL: 1.45, legR: 0.75, kneeR: 1.0 }],
          [1, { lean: 0, bend: -0.25, roll: 0, twist: 0.3, armL: 0.5, armR: 0.4, armLx: 0.3, armRx: 0.3, turnL: 0.3, turnR: 0.3, elbowL: 1.0, elbowR: 1.0, legL: 0.5, kneeL: 0.9, legR: 0.2, kneeR: 0.8 }],
        ]);
      case 'truck':
        if (a.dir > 0)
          // Tackler on the ball side: tuck it tight, drop the hips and drive that shoulder
          // into him at contact (u = 0.44), free arm pumping, knees high.
          return keyed(u, [
            [0, { bend: -0.15, lean: -0.1, twist: 0, roll: 0, armL: 0.3, armLx: 0.15, turnL: 0.6, elbowL: 1.4, legL: 0.3, kneeL: 0.6, legR: 0.1, kneeR: 0.6 }],
            [0.3, { bend: -0.8, lean: -0.25, twist: 0.3, roll: -0.1, armL: -0.5, armLx: 0.2, turnL: 0.4, elbowL: 1.5, legL: 0.95, kneeL: 1.5, legR: -0.35, kneeR: 0.6 }],
            [0.44, { bend: -0.7, lean: -0.3, twist: 0.6, roll: 0.25, armL: 1.2, armLx: 0.35, turnL: 0.6, elbowL: 1.6, legL: -0.4, kneeL: 0.4, legR: 1.05, kneeR: 1.6 }],
            [0.65, { bend: -0.5, lean: -0.25, twist: 0.3, roll: 0.1, armL: -0.4, armLx: 0.2, turnL: 0.4, elbowL: 1.4, legL: 1.0, kneeL: 1.6, legR: -0.45, kneeR: 0.5 }],
            [1, { bend: -0.15, lean: -0.1, twist: 0, roll: 0, armL: 0.3, armLx: 0.15, turnL: 0.6, elbowL: 1.4, legL: 0.3, kneeL: 0.6, legR: 0.1, kneeR: 0.6 }],
          ]);
        // Tackler on the free side: gather, drop the hips and load the free arm (u = 0.3),
        // stiff-arm punch straight out into him at contact (u = 0.44) with the knee driving.
        return keyed(u, [
          [0, { bend: -0.15, lean: -0.1, twist: 0, armL: 0.3, armLx: 0.15, turnL: 0.6, elbowL: 1.4, legL: 0.3, kneeL: 0.6, legR: 0.1, kneeR: 0.6 }],
          [0.3, { bend: -0.75, lean: -0.25, twist: -0.35, armL: 0.8, armLx: 0.25, turnL: 0.9, elbowL: 2.0, legL: 0.95, kneeL: 1.5, legR: -0.35, kneeR: 0.6 }],
          [0.44, { bend: -0.55, lean: -0.3, twist: -0.6, armL: 1.6, armLx: 0.05, turnL: 0.1, elbowL: 0.05, legL: -0.4, kneeL: 0.4, legR: 1.0, kneeR: 1.6 }],
          [0.65, { bend: -0.45, lean: -0.25, twist: -0.35, armL: 1.4, armLx: 0.1, turnL: 0.2, elbowL: 0.25, legL: 1.0, kneeL: 1.6, legR: -0.45, kneeR: 0.5 }],
          [1, { bend: -0.15, lean: -0.1, twist: 0, armL: 0.3, armLx: 0.15, turnL: 0.6, elbowL: 1.4, legL: 0.3, kneeL: 0.6, legR: 0.1, kneeR: 0.6 }],
        ]);
      case 'trucked':
        return { lean: 0.8 * arc, armL: -0.6, armR: -0.6, armLx: 1.3 * arc, armRx: 1.3 * arc, turnL: 0, turnR: 0, elbowL: 0.6, elbowR: 0.5, legL: 0.75 * arc, legR: -0.1 * arc, kneeL: 0.9 * arc, kneeR: 0.8 * arc };
      case 'swim': {
        // Won: rip the arm up and over the blocker's shoulder and turn the hips through, stepping
        // past him with the same-side knee. The other arm pins his hands.
        const [up, off] = a.dir > 0 ? (['R', 'L'] as const) : (['L', 'R'] as const);
        return {
          lean: -0.5,
          roll: a.dir * 0.45 * arc,
          twist: -a.dir * 0.75 * arc,
          [`arm${up}`]: 0.9 + 2.2 * arc,
          [`arm${up}x`]: 0.4 - 0.8 * arc,
          [`turn${up}`]: 0.2,
          [`elbow${up}`]: u < 0.5 ? lerp(1.9, 0.35, smooth(0.1, 0.5, u)) : lerp(0.35, 1.3, smooth(0.5, 1, u)),
          [`arm${off}`]: 0.9,
          [`arm${off}x`]: 0.1,
          [`turn${off}`]: 0.6,
          [`elbow${off}`]: 1.1,
          [`leg${up}`]: 0.2 + 0.9 * arc,
          [`knee${up}`]: 0.5 + 1.0 * arc,
          [`leg${off}`]: 0.1 - 0.4 * arc,
          [`knee${off}`]: 0.5,
        } as Partial<Pose>;
      }
      case 'bull': {
        // Both hands shoot from the chest to full extension, legs driving underneath.
        const punch = smooth(0.08, 0.32, u);
        const drive = Math.sin(time * 15);
        return {
          lean: -0.7 * (0.4 + 0.6 * arc),
          armL: lerp(0.4, 1.75, punch),
          armR: lerp(0.4, 1.75, punch),
          armLx: 0.15,
          armRx: 0.15,
          turnL: 0.4,
          turnR: 0.4,
          elbowL: lerp(1.9, 0.15, punch),
          elbowR: lerp(1.9, 0.15, punch),
          legL: 0.3 + 0.6 * drive,
          legR: 0.3 - 0.6 * drive,
          kneeL: 0.6 + 0.5 * Math.max(0, drive),
          kneeR: 0.6 + 0.5 * Math.max(0, -drive),
        };
      }
      case 'swimStuffed': {
        // Cock the arm, swing it up to get over the blocker, get caught and yanked back down.
        const up = a.dir > 0 ? 'R' : 'L';
        const k = u < 0.2 ? u / 0.2 : u < 0.5 ? 1 + (u - 0.2) / 0.3 : 2 + (u - 0.5) / 0.5;
        const armZ = k < 1 ? lerp(0.9, 0.4, k) : k < 2 ? lerp(0.4, 2.8, ease(k - 1)) : lerp(2.8, 0.9, ease(k - 2));
        const armX = k < 1 ? lerp(0.2, 1.0, k) : k < 2 ? lerp(1.0, -0.3, k - 1) : lerp(-0.3, 0.15, k - 2);
        const elbow = k < 1 ? lerp(1.4, 2.0, k) : k < 2 ? lerp(2.0, 0.5, ease(k - 1)) : lerp(0.5, 1.4, ease(k - 2));
        const shake = k > 2 ? Math.sin((k - 2) * 25) * 0.12 * (3 - k) : 0;
        const over = { [`arm${up}`]: armZ, [`arm${up}x`]: armX, [`elbow${up}`]: elbow } as Partial<Pose>;
        return { lean: -0.45 + shake, armL: 0.9, armR: 0.9, elbowL: 1.1, elbowR: 1.1, roll: a.dir * 0.35 * arc, twist: -a.dir * 0.6 * arc + shake, ...over };
      }
      case 'bullStuffed': {
        // Load up, punch both hands into the chest, get stood up and rocked back.
        const k = u < 0.3 ? u / 0.3 : u < 0.5 ? 1 + (u - 0.3) / 0.2 : 2 + (u - 0.5) / 0.5;
        const lean = k < 1 ? lerp(-0.4, -0.15, k) : k < 2 ? lerp(-0.15, -1.0, ease(k - 1)) : lerp(-1.0, 0.2, ease(k - 2));
        const arms = k < 1 ? lerp(0.8, 0.1, k) : k < 2 ? lerp(0.1, 1.6, ease(k - 1)) : lerp(1.6, 0.8, k - 2);
        const elbow = k < 1 ? lerp(1.4, 2.0, k) : k < 2 ? lerp(2.0, 0.3, ease(k - 1)) : lerp(0.3, 1.5, k - 2);
        const knee = k < 1 ? lerp(0.8, 1.2, k) : k < 2 ? lerp(1.2, 0.45, ease(k - 1)) : lerp(0.45, 0.8, k - 2);
        return { lean, armL: arms, armR: arms, elbowL: elbow, elbowR: elbow, turnL: 0.4, turnR: 0.4, legL: 0.3 + knee * 0.6, legR: knee * 0.6 - 0.5, kneeL: knee, kneeR: knee };
      }
      case 'anchor': {
        // Absorb the move: sit down on bent knees, shove back hard, then re-set the hands.
        const shove = Math.sin(Math.PI * Math.min(1, u * 1.4));
        return { lean: -0.25 - 0.3 * shove, armL: 0.6 + 0.7 * shove, armR: 0.6 + 0.7 * shove, elbowL: 1.6 - 1.2 * shove, elbowR: 1.6 - 1.2 * shove, legL: 1.0, legR: 0.1, kneeL: 1.15, kneeR: 1.0, roll: a.dir * 0.15 * arc };
      }
      case 'beaten':
        // Spun off balance: arms grab at nothing and the feet cross over.
        return { twist: a.dir * 1.3 * arc, lean: 0.4 * arc, armL: 1.0, armR: 0.5, armLx: 0.8 * arc, armRx: 0.8 * arc, elbowL: 0.6, elbowR: 0.8, roll: a.dir * 0.35 * arc, legL: 0.55 * arc, legR: -0.2 * arc, kneeL: 0.8 * arc + 0.2, kneeR: 0.7 * arc + 0.2 };
      case 'tackle': {
        const k = smooth(0, 1, u);
        switch (a.style) {
          case 'dive':
            // Load deep on the front knee, arms reaching out ahead for the legs.
            return { bend: -0.8 * k, lean: -0.35 * k, armL: 1.2 + 1.0 * k, armR: 1.2 + 1.0 * k, armLx: 0.3, armRx: 0.3, turnL: 0.2, turnR: 0.2, elbowL: 1.0 - 0.85 * k, elbowR: 1.0 - 0.85 * k, legL: 1.0, legR: -0.5 * k, kneeL: 1.45, kneeR: 0.5 };
          case 'hit': {
            // Shoulder dropped and turned in, near forearm cocked tight, far arm opening to wrap.
            const hit = { bend: -0.7 * k, lean: -0.2 * k, twist: -0.4 * k, armL: 0.6, armLx: 0.3, turnL: 1.0, elbowL: 1.9, armR: 1.3 * k, armRx: 0.6, turnR: 0.3, elbowR: 1.8 - 1.2 * k, legL: 0.85, legR: -0.2, kneeL: 1.2, kneeR: 0.8 };
            return a.dir > 0 ? hit : mirror(hit);
          }
          case 'drag':
            // Running him down from behind: both hands reach up for his shoulders.
            return { bend: -0.2 * k, armL: 1.5 + 0.6 * k, armR: 1.5 + 0.6 * k, armLx: 0.2, armRx: 0.2, turnL: 0.6, turnR: 0.6, elbowL: 1.0 - 0.5 * k, elbowR: 1.0 - 0.5 * k };
          default:
            // Break down: hips sink over bent knees, arms open wide, eyes up. The fall takes it from here.
            return { bend: -0.6 * k, lean: -0.15 * k, armL: 1.4 * k, armR: 1.4 * k, armLx: 0.3 + 0.45 * k, armRx: 0.3 + 0.45 * k, turnL: 0.3, turnR: 0.3, elbowL: 1.2 - 0.85 * k, elbowR: 1.2 - 0.85 * k, legL: 0.75, legR: 0.15, kneeL: 1.0, kneeR: 0.9 };
        }
      }
      case 'kick': {
        // Plant, cock the right leg back with the knee bent, snap it through the ball and follow through high.
        const back = smooth(0, 0.3, u);
        const through = smooth(0.34, 0.56, u);
        const down = 1 - smooth(0.7, 1, u);
        return {
          legR: lerp(lerp(0, -0.8, back), 1.65, through) * down,
          kneeR: lerp(lerp(0.2, 1.5, back), 0.08, through) * down + 0.2 * (1 - down),
          legL: 0.12,
          kneeL: 0.25,
          armL: lerp(0.4, 1.3, through) * down,
          armR: lerp(0.4, -0.7, through) * down,
          armLx: 0.9 * down,
          armRx: 0.7 * down,
          elbowL: 0.3,
          elbowR: 0.4,
          turnL: 0,
          turnR: 0,
          lean: lerp(-0.12, 0.2, through) * down,
          bend: -0.15,
          twist: 0.3 * (through - back),
        };
      }
      case 'hold':
        // Down on his right knee over the spot, reaching out to hold the ball.
        return { bend: -0.6, lean: -0.05, armL: 0.75, armR: 0.65, armLx: 0.05, armRx: 0.05, elbowL: 0.2, elbowR: 0.4, turnL: 0.2, turnR: 0.2, legL: 1.45, kneeL: 1.5, legR: 0.1, kneeR: 1.65, twist: 0 };
      case 'sackDrive':
        // Wrapped round the QB, riding him down on bent knees, then rising off him.
        return keyed(u, [
          [0, { bend: -0.7, lean: -0.2, armL: 1.4, armR: 1.4, armLx: 0.15, armRx: 0.15, turnL: 1.2, turnR: 1.2, elbowL: 1.5, elbowR: 1.5, legL: 0.9, kneeL: 1.3, legR: -0.2, kneeR: 0.8 }],
          [0.5, { bend: -1.0, lean: -0.25, armL: 1.0, armR: 1.0, armLx: 0.15, armRx: 0.15, turnL: 1.2, turnR: 1.2, elbowL: 1.6, elbowR: 1.6, legL: 1.0, kneeL: 1.6, legR: 0.3, kneeR: 1.4 }],
          [1, { bend: -0.3, lean: 0, armL: 0.3, armR: 0.3, armLx: 0.2, armRx: 0.2, turnL: 0.5, turnR: 0.5, elbowL: 1.2, elbowR: 1.2, legL: 0.4, kneeL: 0.6, legR: 0.1, kneeR: 0.5 }],
        ]);
      case 'sackDance': {
        // Steps back over the QB, chest out; a double-biceps flex with the elbows pumping; then a
        // stomping dance, knees high, pointing at the sky with one arm then the other.
        const s = time - a.t0;
        const flex = smooth(0.45, 0.75, s) * (1 - smooth(1.9, 2.15, s));
        const dance = smooth(1.9, 2.2, s);
        const pump = Math.sin(s * 11) * 0.22;
        const k = Math.sin((s - 1.9) * Math.PI * 2 * 1.5);
        const standTall: Partial<Pose> = { bend: 0.1, lean: 0, twist: 0, lift: 0, armL: 0.1, armR: 0.1, armLx: 0.35, armRx: 0.35, turnL: 0.3, turnR: 0.3, elbowL: 0.9, elbowR: 0.9, legL: 0.25, kneeL: 0.35, legR: -0.1, kneeR: 0.3 };
        const flexed: Partial<Pose> = { bend: 0.18, lean: 0, twist: 0, lift: 0, armL: 0.25, armR: 0.25, armLx: 1.45, armRx: 1.45, turnL: -1.3, turnR: -1.3, elbowL: 1.85 + pump, elbowR: 1.85 + pump, legL: 0.4, kneeL: 0.6, legR: -0.25, kneeR: 0.55 };
        const stomp: Partial<Pose> = {
          bend: -0.1,
          lean: 0,
          twist: 0.35 * k,
          lift: 0.16 * Math.abs(k),
          armL: 1.3 - 1.6 * k,
          armR: 1.3 + 1.6 * k,
          armLx: 0.3,
          armRx: 0.3,
          turnL: 0.2,
          turnR: 0.2,
          elbowL: 0.25 + 0.6 * Math.max(0, k),
          elbowR: 0.25 + 0.6 * Math.max(0, -k),
          legL: 0.15 + 1.2 * Math.max(0, k),
          kneeL: 0.3 + 1.6 * Math.max(0, k),
          legR: 0.15 + 1.2 * Math.max(0, -k),
          kneeR: 0.3 + 1.6 * Math.max(0, -k),
        };
        return blend(blend(standTall as Pose, flexed as Pose, flex), stomp as Pose, dance);
      }
      case 'mob': {
        // Jumping up and down round the interceptor, arms up, fists pumping.
        const s = time - a.t0;
        const hop = Math.abs(Math.sin(s * 6.5 + (a.dir > 0 ? 0 : 1.2)));
        const crouch = (1 - hop) ** 2;
        const fist = Math.sin(s * 9) * 0.3;
        return { armL: 2.45 + fist * a.dir, armR: 2.45 - fist * a.dir, armLx: -0.35, armRx: -0.35, turnL: 0, turnR: 0, elbowL: 0.25 + 0.8 * crouch, elbowR: 0.25 + 0.8 * crouch, legL: 0.5 * crouch + 0.1, legR: 0.4 * crouch - 0.1, kneeL: 0.9 * crouch + 0.25, kneeR: 0.9 * crouch + 0.25, lift: hop * 0.45, twist: Math.sin(s * 2.5) * 0.3, lean: 0, bend: -0.05 };
      }
      case 'dejected': {
        // Both hands on top of the helmet, head shaking slowly.
        const s = time - a.t0;
        return { armL: 2.55, armR: 2.55, armLx: 0.55, armRx: 0.55, turnL: 0.2, turnR: 0.2, elbowL: 2.3, elbowR: 2.3, bend: -0.12, twist: Math.sin(s * 1.6) * 0.15, legL: 0.15, legR: -0.05, kneeL: 0.2, kneeR: 0.2 };
      }
      case 'celebrate': {
        // Jumping with the ball overhead: push off bent knees, pump the arms.
        const s = time - a.t0;
        const hop = Math.abs(Math.sin(s * 7));
        const crouch = (1 - hop) ** 2;
        const pump = 0.15 + 0.75 * crouch;
        return { armL: 2.65, armR: 2.65, armLx: -0.55, armRx: -0.55, turnL: 0, turnR: 0, elbowL: pump, elbowR: pump, legL: 0.5 * crouch + 0.1, legR: 0.4 * crouch - 0.1, kneeL: 0.9 * crouch + 0.25, kneeR: 0.9 * crouch + 0.25, lift: hop * 0.5, twist: Math.sin(s * 3) * 0.4, lean: 0.05, bend: 0 };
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
    // Long celebrations: fade in over a fraction of a second and hold to the end.
    if (a.kind === 'sackDance' || a.kind === 'mob' || a.kind === 'dejected') return smooth(0, Math.min(1, 0.3 / Math.max(0.01, a.t1 - a.t0)), u);
    if (a.kind === 'tackle') return smooth(0, 0.5, u); // runs straight into the dive
    if (SHED_KINDS.has(a.kind)) return smooth(0, 0.1, u) * (1 - smooth(0.85, 1, u));
    // Ease in over about 0.14 s and back out to the run over about 0.24 s, whatever the move's length.
    const len = Math.max(0.05, a.t1 - a.t0);
    return smooth(0, Math.min(0.35, 0.14 / len), u) * (1 - smooth(1 - Math.min(0.45, 0.24 / len), 1, u));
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

  const sole = new THREE.Vector3();
  /**
   * How far the body has to move up (or down) to put its lower foot exactly on the turf, for the
   * leg angles in `p` and however the body is tipped right now. 0 when standing straight.
   */
  function plantOffset(c: Character, p: Pose) {
    let low = Infinity;
    for (const [leg, shin, swing, knee, out] of [[c.legL, c.shinL, p.legL, p.kneeL, p.legLx ?? 0], [c.legR, c.shinR, p.legR, p.kneeR, -(p.legRx ?? 0)]] as const) {
      const hip = leg.position.y;
      const thigh = shin ? -shin.position.y : hip;
      const hang = (shin ? swing : swing - knee / 2) * c.stride;
      const a = shin ? (swing - knee) * c.stride : hang;
      const S = hip - thigh; // knee to sole
      for (const fx of [-0.09, 0.2]) {
        // Heel and toe of the shoe.
        const dy = -thigh * Math.cos(hang) - S * Math.cos(a) + fx * Math.sin(a);
        sole.set(thigh * Math.sin(hang) + S * Math.sin(a) + fx * Math.cos(a), hip + dy * Math.cos(out), leg.position.z + dy * Math.sin(out)).applyEuler(c.body.rotation);
        low = Math.min(low, sole.y);
      }
    }
    return -low * c.body.scale.y;
  }

  /** Sets every joint. `planted` drops the hips so the lower foot is `lift` above the turf; without it `lift` moves the body as is. */
  function applyPose(c: Character, p: Pose, planted = true) {
    c.body.rotation.set(p.roll, p.twist, p.lean);
    c.upper.rotation.set(p.bendSide ?? 0, 0, p.bend);
    // Model files with one-piece arms or legs swing them to where the bent limb's hand or foot
    // would be, which is halfway through the bend.
    const elbow = (fore: THREE.Object3D | undefined, bent: number) => {
      if (fore) fore.rotation.z = bent;
      return fore ? 0 : bent / 2;
    };
    const knee = (shin: THREE.Object3D | undefined, bent: number) => {
      if (shin) shin.rotation.z = -bent * c.stride;
      return shin ? 0 : -bent / 2;
    };
    // XZY: the turn happens about the arm's own length, before it is raised.
    c.armL.rotation.set(p.armLx, -p.turnL, p.armL + elbow(c.foreL, p.elbowL), 'XZY');
    c.armR.rotation.set(-p.armRx, p.turnR, p.armR + elbow(c.foreR, p.elbowR), 'XZY');
    c.legL.rotation.set(p.legLx ?? 0, 0, (p.legL + knee(c.shinL, p.kneeL)) * c.stride);
    c.legR.rotation.set(-(p.legRx ?? 0), 0, (p.legR + knee(c.shinR, p.kneeR)) * c.stride);
    c.body.position.y = p.lift + (planted ? plantOffset(c, p) : 0);
  }

  /**
   * Running (or jogging) at `speed`, at the character's point in the stride. `backwards` (0-1)
   * shortens the stride and sinks the hips for backpedalling.
   * The stride comes from the character's own leg length (strideLength), and the legs swing
   * just far enough that the planted foot moves back under the body as fast as the body moves
   * over the ground, so it doesn't skate: short legs patter, long legs lope. The planted knee
   * gives as it takes the weight; the leg coming forward folds at the knee (heel up high at a
   * sprint) and unfolds before it lands. The arms swing opposite with the elbows bent.
   * Slowing down settles into the ready stance.
   */
  function runPose(c: Character, speed: number, backwards = 0): Pose {
    const pace = Math.min(1, speed / 7) * (1 - 0.35 * backwards);
    const s = Math.sin(c.phase);
    const L = legLength(c);
    // Foot speed under the hip at mid-stance is leg x swing x (2 pi / stride) x speed; make it the ground speed.
    const swing = Math.min(1.05, strideLength(speed, L) / (2 * Math.PI * L)) * (1 - 0.35 * backwards);
    // 1 in the middle of a leg's forward swing, 0 while it's on the ground.
    const fold = (ph: number) => Math.max(0, Math.cos(ph + 0.35)) ** 1.3;
    // 1 in the middle of a leg's time on the ground, when it carries the weight.
    const load = (ph: number) => Math.max(0, -Math.cos(ph + 0.35)) ** 1.5;
    const foldL = fold(c.phase);
    const foldR = fold(c.phase + Math.PI);
    const crouch = 0.35 * backwards;
    const elbow = 0.3 + 1.25 * Math.min(1, speed / 5);
    const knee = (f: number, l: number) => 0.2 + (0.15 + 0.3 * pace) * l + (0.5 + 1.5 * pace) * f + crouch * 1.4;
    const run: Pose = {
      bend: lerp(-0.1 * pace, -0.3, backwards),
      lean: -Math.min(0.25, speed * 0.025) * (1 - backwards),
      roll: 0,
      twist: 0,
      lift: 0,
      armL: -s * swing * 0.9 - 0.1 * pace,
      armR: s * swing * 0.9 - 0.1 * pace,
      armLx: 0.12,
      armRx: 0.12,
      turnL: 0.3,
      turnR: 0.3,
      elbowL: elbow - s * 0.3 * pace,
      elbowR: elbow + s * 0.3 * pace,
      // Knee drive: the thigh comes up as the leg swings through.
      legL: s * swing + 0.12 + 0.35 * pace * foldL + crouch,
      legR: -s * swing + 0.12 + 0.35 * pace * foldR + crouch,
      kneeL: knee(foldL, load(c.phase)),
      kneeR: knee(foldR, load(c.phase + Math.PI)),
    };
    // Between steps a runner is off the ground: the hips dip a little, not all the way down to
    // where a stretched-out leg would reach the turf.
    c.body.rotation.set(run.roll, run.twist, run.lean);
    run.lift = Math.max(0, -plantOffset(c, run) - 0.06 - crouch * 0.4) + Math.abs(s) * 0.05 * Math.min(1, speed / 4);
    return blend({ ...READY, bend: READY.bend + Math.sin(c.phase * 3 + freeT * 2) * 0.01 }, run, smooth(0.2, 2.2, speed));
  }

  /** Moves a stance weight toward where it should be; jumps straight there when scrubbing. */
  const settle = (now: number, on: boolean, realDt: number) => {
    const goal = on ? 1 : 0;
    return realDt === 0 ? goal : now + Math.max(-realDt * 7, Math.min(realDt * 7, goal - now));
  };

  const fallAxis = new THREE.Vector3();

  function updatePlay(time: number, realDt: number) {
    const { i, f, a, b } = sample(Math.min(time, duration));
    const post = Math.max(0, time - duration); // seconds after the whistle
    const ma = frameMaps[i];
    const mb = frameMaps[Math.min(i + 1, lastIdx)];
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
        // Playing (not scrubbing): the limbs, the tip of the body, his facing and where he's
        // drawn all flow out of the last stride over a quarter second instead of snapping.
        const hit = realDt > 0 && c.upright ? smooth(0, 0.25, time - rag.t0) : 1;
        const start = ragdollAt(rag, rag.t0);
        const fade = 1 - hit;
        // Where his last stride would have carried him at the moment of contact.
        const u = c.upright;
        const lag = u ? Math.max(0, rag.t0 - u.t) : 0;
        const ox = u && fade > 0 ? (u.x + u.vx * lag - start.x) * fade : 0;
        const oz = u && fade > 0 ? (u.z + u.vz * lag - start.y) * fade : 0;
        c.root.position.set(r.x + ox, 0, r.y + oz);
        const yaw = rag.heading + (r.yaw ?? 0);
        c.root.rotation.y = hit < 1 ? angleLerp(c.upright!.yaw, yaw, hit) : yaw;
        c.heading = rag.heading;
        const fallen: Pose = {
          ...STAND,
          armL: r.armL,
          armR: r.armR,
          armLx: r.armLx,
          armRx: r.armRx,
          turnL: r.turnL,
          turnR: r.turnR,
          elbowL: r.elbowL,
          elbowR: r.elbowR,
          legL: r.legL,
          legR: r.legR,
          kneeL: r.kneeL,
          kneeR: r.kneeR,
          bend: r.bend ?? 0,
        };
        applyPose(c, hit < 1 ? blend(c.upright!.pose, fallen, hit) : fallen);
        // Buckled knees lower him at first; once he's over, his body lies on the turf.
        c.body.position.y = c.body.position.y * Math.max(0, Math.cos(r.tilt)) + Math.sin(r.tilt) * 0.3 + (r.hop ?? 0);
        // Tip over toward the fall direction in his own frame, whatever way he's facing.
        c.body.quaternion.setFromAxisAngle(fallAxis.set(rag.fallZ, 0, -rag.fallX).normalize(), r.tilt);
        if (hit < 1) c.body.quaternion.slerp(c.upright!.tilt, 1 - hit);
        (c.ring.material as THREE.MeshBasicMaterial).opacity = 0;
        continue;
      }

      // ---- position and velocity: recorded frames, then coasting to a stop after the whistle
      let x: number;
      let y: number;
      let vx: number;
      let vy: number;
      const path = plan.paths.get(id);
      if (post > 0) {
        const v = plan.endVel.get(id)!;
        const end = frameMaps[lastIdx].get(id)!;
        ({ x, y, vx, vy } = coastAt(end, v, post));
        if (path && time > path.t0) {
          // Running somewhere after the whistle (to mob the interceptor): ease out of the coast and
          // into the spot.
          const from = coastAt(end, v, path.t0 - duration);
          const dx = path.x - from.x;
          const dy = path.y - from.y;
          const T = Math.max(0.3, Math.hypot(dx, dy) / path.speed + 0.25);
          const k = Math.min(1, (time - path.t0) / T);
          const e = k * k * (3 - 2 * k);
          const de = (6 * k * (1 - k)) / T;
          x = from.x + dx * e;
          y = from.y + dy * e;
          vx = dx * de;
          vy = dy * de;
        }
      } else if (time < 0) {
        // Set at the line before the snap.
        x = pa.x;
        y = pa.y;
        vx = 0;
        vy = 0;
      } else {
        // A smooth curve through the recorded spots (Catmull-Rom), so a change of direction is a
        // curve rather than a corner, and speed and facing change smoothly too.
        const p0 = behind.get(id) ?? pa;
        // (A live play has no frame after the next one yet: assume he keeps going the same way.)
        const p3 = session && i + 2 > lastIdx ? { x: 2 * pb.x - pa.x, y: 2 * pb.y - pa.y } : frameMaps[Math.min(i + 2, lastIdx)].get(id) ?? pb;
        const cr = (a0: number, a1: number, a2: number, a3: number) => {
          const c1 = a2 - a0;
          const c2 = 2 * a0 - 5 * a1 + 4 * a2 - a3;
          const c3 = -a0 + 3 * a1 - 3 * a2 + a3;
          return [a1 + 0.5 * f * (c1 + f * (c2 + f * c3)), (0.5 * (c1 + f * (2 * c2 + 3 * f * c3))) / dt] as const;
        };
        [x, vx] = cr(p0.x, pa.x, pb.x, p3.x);
        [y, vy] = cr(p0.y, pa.y, pb.y, p3.y);
      }
      c.root.position.set(x, 0, y);
      const engaged = pa.engaged && post < 0.5;
      const speed = Math.hypot(vx, vy);
      // Face where they're running, except when backpedalling (QB drop-backs, defenders in coverage).
      const natural = pa.side === 'off' ? 0 : Math.PI;
      const backwards = (pa.side === 'off' ? vx : -vx) < -0.3 * speed;
      if (speed > 0.8) c.heading = backwards && speed < 6.5 ? natural + Math.atan2(-vy, Math.abs(vx)) * (pa.side === 'off' ? 0.3 : -0.3) : Math.atan2(-vy, vx);
      else if (engaged) c.heading = natural;
      const mine = actionsFor.get(id) ?? [];
      const aiming = mine.find((act) => act.aim !== undefined && act.kind !== 'cut' && act.kind !== 'juke' && time >= act.t0 && time <= act.t1);
      if (aiming) c.heading = aiming.aim!;
      // A juke is a step to the side: he keeps facing the way he was running while his feet go sideways.
      const juke = mine.find((act) => act.kind === 'juke' && act.aim !== undefined && time >= act.t0 && time <= act.t1);
      if (juke) c.heading = angleLerp(c.heading, juke.aim!, 0.9 * envelope(juke, (time - juke.t0) / (juke.t1 - juke.t0)));
      // A route cut holds the old line until the outside foot plants, then snaps round.
      const cut = mine.find((act) => act.kind === 'cut' && time >= act.t0 && time <= act.t1);
      // A route cut swings round from the old line to the new one as the outside foot plants.
      if (cut) c.heading = angleLerp(cut.aim!, cut.turnTo!, smooth(0.25, 0.62, (time - cut.t0) / (cut.t1 - cut.t0)));
      c.root.rotation.y = realDt === 0 ? c.heading : angleLerp(c.root.rotation.y, c.heading, 1 - Math.exp(-realDt * (cut ? 16 : 10)));

      // ---- base pose: run cycle, blocking stance, carrying the ball
      const backing = speed > 0.8 && Math.cos(Math.atan2(-vy, vx) - c.heading) < -0.3;
      c.phase += strideAdvance(speed, legLength(c), realDt) * (speed > 0.4 ? 1 : 0) * (backing ? -1 : 1);
      c.stance.back = settle(c.stance.back, backing, realDt);
      c.pace = realDt === 0 ? speed : c.pace + Math.max(-realDt * 30, Math.min(realDt * 30, speed - c.pace));
      let pose = runPose(c, c.pace, c.stance.back);
      // Carrying it: tucked high under the right arm. In the pocket: both hands on it at the chest.
      const passer = pa.slot === 'QB' && (speed < 5 || backing);
      c.stance.carry = settle(c.stance.carry, carrierId === id && !passer, realDt);
      c.stance.pocket = settle(c.stance.pocket, carrierId === id && passer, realDt);
      if (c.stance.carry > 0) pose = blend(pose, { ...pose, ...TUCK, armR: TUCK.armR + pose.armR * 0.15 }, c.stance.carry);
      if (c.stance.pocket > 0) pose = blend(pose, { ...pose, ...POCKET }, c.stance.pocket);
      // Blocking (or being blocked): knees bent and feet planted wide on their spot, and the player
      // bends at the waist just far enough that his shoulders meet his opponent's, hands on his
      // chest with the elbows bent. Small chop steps keep the feet alive.
      const contact = engaged ? contactBend(id, pa, ma) : 0;
      if (engaged) c.contact = contact;
      c.stance.block = settle(c.stance.block, engaged, realDt);
      if (c.stance.block > 0) {
        const jostle = Math.sin(time * 9 + c.phase) * 0.12;
        const chop = Math.sin(time * 13 + c.phase);
        // Heads go to each player's own left so the big helmets slide past each other.
        const block: Pose = {
          ...STAND,
          bend: -c.contact + jostle * 0.08,
          bendSide: -HEAD_SLIDE,
          armL: 0.55 + c.contact * 0.7 + jostle * 1.5,
          armR: 0.55 + c.contact * 0.7 - jostle * 1.5,
          armLx: 0.4,
          armRx: 0.4,
          turnL: 0.5,
          turnR: 0.5,
          elbowL: 1.35 - jostle * 2.5,
          elbowR: 1.35 + jostle * 2.5,
          legL: 0.75 + 0.15 * chop,
          legR: 0.05 - 0.15 * chop,
          kneeL: 0.75 + 0.4 * Math.max(0, chop),
          kneeR: 0.7 + 0.4 * Math.max(0, -chop),
        };
        pose = blend({ ...pose, bendSide: 0 }, block, c.stance.block);
      }

      // ---- actions layered on top, each faded in and out
      for (const act of actionsFor.get(id) ?? []) {
        if (time < act.t0 || time > act.t1) continue;
        const u = (time - act.t0) / (act.t1 - act.t0);
        const w = envelope(act, u);
        const target = actionPose(act, u, time);
        // Running moves leave the ball arm alone while he's carrying it.
        if (c.stance.carry > 0.5 && (act.kind === 'cut' || act.kind === 'juke')) for (const k of ['armR', 'armRx', 'turnR', 'elbowR'] as const) delete target[k];
        if (SHED_KINDS.has(act.kind) && target.lean !== undefined) {
          // Hand fighting happens at the waist too. While still locked up, don't bend
          // further than shoulder contact (plus a little push), so bodies don't pass through.
          const limit = engaged ? contact + 0.12 : 1.1;
          target.bend = target.lean < 0 ? -Math.min(-target.lean, limit) : target.lean;
          delete target.lean;
        }
        for (const k of Object.keys(target) as (keyof Pose)[]) pose[k] = lerp(pose[k] ?? 0, target[k]!, w);
      }
      // Linemen sit in a three-point stance until the snap, then come up out of it.
      const set = 1 - smooth(snapAt, snapAt + 0.25, time);
      if (set > 0 && LINEMEN.test(pa.slot)) pose = blend(pose, THREE_POINT, set);
      applyPose(c, pose);
      const spin = mine.find((a) => a.kind === 'spin' && time >= a.t0 && time <= a.t1);
      if (spin) c.body.rotation.y -= spin.dir * Math.PI * 2 * smooth(0, 1, (time - spin.t0) / (spin.t1 - spin.t0));
      c.upright = { pose, tilt: c.body.quaternion.clone(), yaw: c.root.rotation.y, x: c.root.position.x, z: c.root.position.z, vx, vz: vy, t: time };
      const ringMat = c.ring.material as THREE.MeshBasicMaterial;
      const move = (actionsFor.get(id) ?? []).find((act) => time >= act.t0 && time <= act.t1 && (act.kind === 'swimStuffed' || act.kind === 'bullStuffed' || act.kind === 'swim' || act.kind === 'bull'));
      ringMat.color.copy(!move ? RING_PLAIN : move.kind.endsWith('Stuffed') ? RING_STUFFED : RING_WON);
      ringMat.opacity = engaged || move ? 0.9 : 0;
    }

    separateBodies(time);
    drawClashes(time);
    drawDizzy(time);
    drawPuffs(time);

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
    const cur = frames[Math.max(0, Math.min(lastIdx, Math.round(Math.min(time, duration) / dt)))];
    clock.textContent = time < 0 ? `Set… snap in ${(-time).toFixed(1)}s` : post > 0 ? `+${post.toFixed(1)}s after whistle` : `t = ${cur.t.toFixed(2)}s`;
    scrub.value = String(time);
    resultEl.textContent = !session && time >= duration - 1e-6 ? describe(result!) : '';
    playBtn.textContent = live ? '⏸ Pause' : playing ? '⏸ Pause' : '▶ Play';
    const lines = result!.events.filter((e) => e.t <= time + 1e-6).slice(-4);
    logEl.textContent = lines.map((e) => `${e.t.toFixed(2)}s  ${e.text}`).join('\n');
  }

  /** Read back the joint angles a character is drawn with right now. */
  function currentPose(c: Character): Pose {
    const pose: Pose = {
      bend: c.upper.rotation.z,
      bendSide: c.upper.rotation.x,
      roll: c.body.rotation.x,
      twist: c.body.rotation.y,
      lean: c.body.rotation.z,
      lift: 0,
      armLx: c.armL.rotation.x,
      armL: c.armL.rotation.z,
      armRx: -c.armR.rotation.x,
      armR: c.armR.rotation.z,
      turnL: -c.armL.rotation.y,
      turnR: c.armR.rotation.y,
      elbowL: c.foreL?.rotation.z ?? 0,
      elbowR: c.foreR?.rotation.z ?? 0,
      legL: c.legL.rotation.z / c.stride,
      legR: c.legR.rotation.z / c.stride,
      kneeL: -(c.shinL?.rotation.z ?? 0) / c.stride,
      kneeR: -(c.shinR?.rotation.z ?? 0) / c.stride,
    };
    pose.lift = c.body.position.y - plantOffset(c, pose);
    return pose;
  }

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
        const k = ease(Math.max(0, el) / m.getUp);
        const rise = blend(m.from, STAND, k);
        // Gather the feet underneath and push up through the knees and hands.
        const push = Math.sin(Math.PI * k);
        rise.legL += 1.1 * push;
        rise.legR += 0.6 * push;
        rise.kneeL += 1.5 * push;
        rise.kneeR += 1.4 * push;
        rise.bend -= 0.5 * push;
        applyPose(c, rise);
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
      c.phase += strideAdvance(speed, legLength(c), realDt) * (speed > 0.4 ? 1 : 0);
      let pose = runPose(c, speed);
      if (el < m.getUp + 0.25 && m.getUp > 0) pose = blend(STAND, pose, (el - m.getUp) / 0.25);
      if (u >= 1) {
        const arrived = Math.min(1, (el - m.getUp - travel) / 0.4);
        // In the huddle: bent over, hands on knees, a little bob. Breaking it: set in a stance.
        const bob = Math.sin(freeT * 2 + c.phase) * 0.03;
        const target: Pose =
          freeKind === 'huddle'
            ? { ...STAND, bend: -0.85 + bob, armL: 0.95, armR: 0.95, armLx: 0.05, armRx: 0.05, elbowL: 0.35, elbowR: 0.35, legL: 0.75, legR: 0.6, kneeL: 1.05 - bob, kneeR: 1.05 - bob }
            : READY;
        pose = blend(pose, target, arrived);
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
      let x = b ? (d.position.x + b.position.x) / 2 : d.position.x + Math.cos(d.rotation.y) * 0.6;
      let z = b ? (d.position.z + b.position.z) / 2 : d.position.z - Math.sin(d.rotation.y) * 0.6;
      if (cl.big && b) {
        // A hit stays where it happened, at arm's length from the runner, while the bodies fly.
        const fd = frameMaps[Math.max(0, Math.min(lastIdx, Math.round(cl.t / dt)))];
        const rp = fd.get(cl.blocker!);
        const dp = fd.get(cl.defender);
        if (rp && dp) {
          const gap = Math.hypot(dp.x - rp.x, dp.y - rp.y) || 1;
          const reach = Math.min(gap / 2, 0.75);
          x = rp.x + ((dp.x - rp.x) / gap) * reach;
          z = rp.y + ((dp.y - rp.y) / gap) * reach;
        }
      }
      const f = Math.max(0, age) / CLASH_LEN;
      const size = (cl.big ? 2.3 : cl.won ? 1.6 : 1.1) * (0.35 + 0.65 * ease(f * 1.8));
      sp.position.set(x, (cl.big ? 1.1 : 1.45) + f * 0.3, z);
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

  // ---------------------------------------------------------------- turf puffs
  // A little spray of turf where a player plants hard (cuts, jukes, trucks), so the change of
  // direction reads even from the broadcast camera.
  function dustTexture() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.7)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  }
  const dustTex = dustTexture();
  const PUFF_LEN = 0.45;
  const PUFF_BITS = 4;
  type PuffDraw = { t: number; x: number; z: number; dx: number; dz: number; bits: THREE.Sprite[] };
  let puffDraws: PuffDraw[] = [];
  function buildPuffs() {
    for (const pd of puffDraws)
      for (const sp of pd.bits) {
        scene.remove(sp);
        sp.material.dispose();
      }
    puffDraws = plan.puffs.flatMap((pf) => {
      const at = frameMaps[Math.max(0, Math.min(lastIdx, Math.round(pf.t / dt)))]?.get(pf.id);
      if (!at) return [];
      const bits = Array.from({ length: PUFF_BITS }, () => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, color: 0xf4eedc, transparent: true, depthWrite: false }));
        sp.visible = false;
        scene.add(sp);
        return sp;
      });
      return [{ t: pf.t, x: at.x, z: at.y, dx: pf.dx, dz: pf.dy, bits }];
    });
  }
  function drawPuffs(time: number) {
    for (const pd of puffDraws) {
      const age = time - pd.t;
      const on = age >= 0 && age <= PUFF_LEN;
      pd.bits.forEach((sp, k) => {
        sp.visible = on;
        if (!on) return;
        const f = age / PUFF_LEN;
        // Kicked on along the old line and fanned out a little to each side.
        const spread = (k - (PUFF_BITS - 1) / 2) * 0.45;
        const out = 0.2 + 0.8 * ease(f) * (0.7 + 0.15 * k);
        const sx = pd.dx * Math.cos(spread) - pd.dz * Math.sin(spread);
        const sz = pd.dx * Math.sin(spread) + pd.dz * Math.cos(spread);
        sp.position.set(pd.x + sx * out, 0.12 + 0.35 * Math.sin(Math.PI * Math.min(1, f * 1.3)) * (0.6 + 0.2 * k), pd.z + sz * out);
        const size = 0.45 + 0.8 * ease(f);
        sp.scale.set(size, size, 1);
        sp.material.opacity = (1 - f) ** 1.3;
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
    // Test hook: `overlay.focus = 'X'` points the camera at that player (id or slot) instead of the ball.
    const want = (overlay as unknown as { focus?: string }).focus;
    const fid = want ? ids.find((i) => i === want || i.endsWith('-' + want)) : undefined;
    let focus = fid && chars.get(fid) ? chars.get(fid)!.root.position : ball.position;
    // After a sack, drift over to take in the sacker's celebration too.
    const star = !fid && mode === 'play' && plan.spotlight ? chars.get(plan.spotlight) : undefined;
    if (star) focus = new THREE.Vector3().lerpVectors(ball.position, star.root.position, 0.5 * smooth(duration, duration + 1, t));
    const camMode = camSel.value as CameraMode;
    const pos = new THREE.Vector3();
    const look = new THREE.Vector3();
    if (mode === 'free' && freeKind === 'huddle') {
      // Both huddles from the sideline, kept in the top half of the screen above the play-call sheet.
      look.set(huddleFocus.x, 0, F.width / 2 + 9);
      pos.set(huddleFocus.x - 1, 11, F.width + 13);
    } else if (camMode === 'broadcast' && result && isKick(result) && result.kind === 'fieldgoal' && !liveCam) {
      // From behind the kicker, so you can see whether it splits the posts.
      look.set(F.length + F.endZone, 0, F.width / 2);
      pos.set(result.los - 27, 8, F.width / 2 + 3);
    } else if (liveCam) {
      // Steering: always from behind the play, so up on the stick is up the screen.
      const { facing, wide } = liveCam;
      // Waiting for a kick: stay with the returner while the ball is up.
      const returner = liveInfo?.control.def;
      const on = new THREE.Vector3().copy(facing < 0 && returner?.context === 'returner' && chars.get(returner.id) ? chars.get(returner.id)!.root.position : focus);
      // ...and far enough back to see where it's coming down.
      if (facing < 0 && session && liveInfo?.landing) on.x = Math.max(on.x, liveInfo.landing.x - 4);
      // Keep whoever a person is steering in the picture when the ball gets away from him (covering a kick, a deep throw).
      if (facing > 0 && session) {
        const ballX = on.x;
        for (const side of ['off', 'def'] as const) {
          const me = chars.get(liveInfo?.control[side]?.id ?? '')?.root.position;
          if (!me) continue;
          on.x = Math.min(on.x, Math.max(me.x + 6, result && isKick(result) ? -Infinity : ballX - 12));
          on.z += (me.z - on.z) * 0.35;
        }
        if (liveInfo?.meter) on.x -= 4; // the kicker's run-up
      }
      const mid = on.z * 0.65 + (F.width / 2) * 0.35;
      const up = Math.min(8, Math.max(0, on.y - 2));
      if (result && isKick(result) && result.kind === 'fieldgoal') {
        look.set(F.length + F.endZone, 2, F.width / 2);
        pos.set(result.los - 21, 6.5, F.width / 2);
      } else {
        // (A step further back before the snap, to get the wide receivers in.)
        const back = (wide ? 20 : 14.5) + (liveInfo?.phase === 'set' ? 4 : 0);
        look.set(on.x + (wide ? 11 : 9) * facing, 0.5 + up * 0.6, mid);
        pos.set(on.x - back * facing, (wide ? 15 : 10) + up * 0.5, mid);
      }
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
        case 'closeup': {
          // Test hook: `overlay.camOffset = [x, y, z]` moves the close-up camera around the focus.
          const [ox, oy, oz] = (overlay as unknown as { camOffset?: number[] }).camOffset ?? [-3, 5.5, 10];
          look.set(focus.x, 0.9, focus.z);
          pos.set(focus.x + ox, oy, focus.z + oz);
          break;
        }
        case 'overhead':
          look.set(focus.x + 4, 0, F.width / 2);
          pos.set(focus.x + 4, 52, F.width / 2 + 0.01);
          break;
      }
    }
    // Test hook: `overlay.lockCamera = true` keeps the camera fixed on its target (for recording clips).
    const locked = (overlay as unknown as { lockCamera?: boolean }).lockCamera;
    const k = snap || !camInit || locked ? 1 : Math.min(1, realDt * (mode === 'free' ? 1.8 : liveCam ? 4 : 3));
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

  // ---------------------------------------------------------------- live play (Couch mode)

  /** Speed of a live play. A touch under real time, so there's time to read it and react. */
  const LIVE_SPEED = 0.85;

  /** A round (button) or arrow-shaped (player marker) badge that always faces the camera. */
  function badge(label: string, color: string, arrow: boolean) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    g.lineWidth = 8;
    g.strokeStyle = '#ffffff';
    g.fillStyle = color;
    g.beginPath();
    if (arrow) {
      g.moveTo(8, 8);
      g.lineTo(120, 8);
      g.lineTo(120, 78);
      g.lineTo(86, 78);
      g.lineTo(64, 118);
      g.lineTo(42, 78);
      g.lineTo(8, 78);
      g.closePath();
    } else g.arc(64, 64, 54, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = `800 ${[76, 50, 42][Math.min(label.length, 3) - 1]}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, 64, arrow ? 46 : 68);
    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    sp.renderOrder = 20;
    sp.visible = false;
    scene.add(sp);
    return sp;
  }
  /** A flat shape painted on the turf. */
  const paint = (geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, opacity: number) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    m.renderOrder = 5;
    scene.add(m);
    return m;
  };
  const v2 = (x: number, y: number) => new THREE.Vector2(x, y);
  const markers = new Map<LiveSide, { arrow: THREE.Sprite; ring: THREE.Mesh }>();
  const buttonBadges = new Map<string, THREE.Sprite>();
  const artLines: THREE.Mesh[] = [];
  const landingRing = live ? paint(new THREE.RingGeometry(0.75, 1, 32), 0xffe23d, 0.9) : null;
  const aimArrow = live ? paint(new THREE.ShapeGeometry(new THREE.Shape([v2(1, -0.18), v2(9, -0.18), v2(9, -0.7), v2(11, 0), v2(9, 0.7), v2(9, 0.18), v2(1, 0.18)])), 0xffffff, 0.85) : null;
  const drop = (o: THREE.Object3D) => {
    scene.remove(o);
    disposeTree(o);
  };
  function clearLive() {
    for (const m of markers.values()) {
      drop(m.arrow);
      drop(m.ring);
    }
    markers.clear();
    for (const b of buttonBadges.values()) drop(b);
    buttonBadges.clear();
    for (const l of artLines.splice(0)) drop(l);
    if (landingRing) landingRing.visible = false;
    if (aimArrow) aimArrow.visible = false;
    meterEl.hidden = true;
    hintsEl.hidden = true;
    hintText = '';
  }
  /** A route painted on the turf as a ribbon. */
  function ribbon(points: { x: number; y: number }[]) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 0.05) continue;
      const seg = paint(new THREE.PlaneGeometry(l, 0.28), 0xffe23d, 0.85);
      seg.rotation.z = Math.atan2(-(b.y - a.y), b.x - a.x);
      seg.position.set((a.x + b.x) / 2, 0.05, (a.y + b.y) / 2);
      seg.visible = true;
      artLines.push(seg);
    }
  }

  let hintText = '';
  const METER_TEXT = { ready: 'Aim with the left stick, A to start', power: 'A to set the power', accuracy: 'A on the green mark', done: '' };
  /** Player markers, buttons over the receivers, the landing spot, play art, kick meter and button help. */
  function drawLive(s: LiveSession, info: LiveInfo) {
    for (const side of ['off', 'def'] as const) {
      const look = s.badges[side];
      if (!look) continue;
      let m = markers.get(side);
      if (!m) markers.set(side, (m = { arrow: badge(look.label, look.color, true), ring: paint(new THREE.RingGeometry(0.62, 0.85, 32), look.color, 0.95) }));
      const c = chars.get(info.control[side]?.id ?? '');
      m.arrow.visible = m.ring.visible = !!c;
      if (!c) continue;
      const { x, z } = c.root.position;
      m.ring.position.set(x, 0.06, z);
      m.arrow.position.set(x, BODY.height + 1.1, z);
      m.arrow.scale.setScalar(1.1);
    }
    const shown = new Set<string>();
    for (const b of s.buttons(info)) {
      const c = chars.get(b.id);
      if (!c) continue;
      shown.add(b.id);
      let sp = buttonBadges.get(b.id);
      if (!sp) buttonBadges.set(b.id, (sp = badge(b.label, b.color, false)));
      sp.visible = true;
      sp.position.set(c.root.position.x, BODY.height + 1, c.root.position.z);
      // Bigger the further off he is, so a deep receiver's button can still be read.
      sp.scale.setScalar(Math.max(1, camera.position.distanceTo(sp.position) * 0.05));
    }
    for (const [id, sp] of buttonBadges) if (!shown.has(id)) sp.visible = false;
    if (landingRing) {
      landingRing.visible = !!info.landing;
      if (info.landing) {
        landingRing.position.set(info.landing.x, 0.07, info.landing.y);
        landingRing.scale.setScalar(1 + 0.15 * Math.sin(last / 90));
      }
    }
    const art = s.showArt() && info.phase === 'set' && info.routes.length > 0;
    if (art && !artLines.length) for (const r of info.routes) ribbon(r.points);
    else if (!art) for (const l of artLines.splice(0)) drop(l);

    const m = info.meter;
    meterEl.hidden = !m;
    if (aimArrow) {
      aimArrow.visible = !!m;
      if (m) {
        aimArrow.position.set(frames[0].ball.x, 0.07, frames[0].ball.y);
        aimArrow.rotation.z = -m.aim;
      }
    }
    if (m) {
      const part = (c: string) => meterEl.querySelector<HTMLElement>('.' + c)!;
      part('bar').style.left = `${m.value * 100}%`;
      part('power').hidden = m.power === undefined;
      part('power').style.left = `${(m.power ?? 0) * 100}%`;
      meterEl.querySelector('span')!.textContent = METER_TEXT[m.phase];
    }

    const lines = s.hints(info);
    const clock = info.playClock !== undefined && info.playClock < 10 ? `Snap it! ${Math.ceil(info.playClock)}` : '';
    const key = JSON.stringify([lines, clock]);
    if (key !== hintText) {
      hintText = key;
      const el = (tag: string, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
      hintsEl.replaceChildren();
      if (clock) hintsEl.append(el('b', clock, 'r3-snap'));
      for (const l of lines) {
        const row = el('div');
        const who = el('b', l.label, 'r3-who');
        who.style.background = l.color;
        row.append(who);
        for (const [btn, what] of l.items) {
          const item = el('span');
          item.append(el('b', btn), ` ${what}`);
          row.append(item);
        }
        hintsEl.append(row);
      }
    }
    hintsEl.hidden = !lines.length && !clock;
  }

  /** Which way the camera looks: downfield behind the offense, or from behind a returner a person is steering. */
  function liveFacing(info: LiveInfo): 1 | -1 {
    const kicking = result && isKick(result) && result.kind !== 'fieldgoal';
    return kicking && info.control.def && !(info.control.off && info.phase === 'set') ? -1 : 1;
  }

  /** Show what the sim has so far. */
  function loadSnapshot(r: Recorded) {
    result = r;
    frames = r.frames!;
    lastIdx = frames.length - 1;
    duration = frames[lastIdx].t;
    // Only the newest frames need indexing.
    frameMaps.length = Math.min(frameMaps.length, Math.max(0, lastIdx - 1));
    for (let i = frameMaps.length; i <= lastIdx; i++) frameMaps.push(byId(frames[i]));
    const had = [plan.clashes.length, plan.puffs.length, plan.ragdolls.size];
    plan = choreograph(r);
    actionsFor = new Map();
    for (const a of plan.actions) actionsFor.set(a.id, [...(actionsFor.get(a.id) ?? []), a]);
    if (plan.clashes.length !== had[0]) buildClashes();
    if (plan.puffs.length !== had[1]) buildPuffs();
    if (plan.ragdolls.size !== had[2]) buildDizzy();
    liveCues = soundsOf(r);
  }

  const soundsOf = (r: Recorded) => {
    snapAt = isKick(r) ? 0 : (r.events.find((e) => e.text === 'Snap')?.t ?? Infinity);
    return buildCues(plan, duration).map((c) => (c.kind === 'snap' ? { ...c, t: snapAt + 0.02 } : c));
  };
  // The plan is worked out again every tick, so each sound is ticked off as it's played. One the
  // plan only just found out about plays right away.
  let liveCues: ReturnType<typeof buildCues> = [];
  let heard = new Set<string>();
  const soundKey = (c: { kind: string; t: number }) => `${c.kind}${Math.round(c.t * 3)}`;
  function playDue() {
    const due = liveCues.filter((c) => c.t <= t && c.kind !== 'whistle' && c.kind !== 'cheer' && !heard.has(soundKey(c)));
    for (const c of due) heard.add(soundKey(c));
    audio.setCues(due.filter((c) => c.t > t - 0.6).map((c) => ({ ...c, t: 1 })));
    audio.advance(0.5, 1);
  }

  function stepLive(realDt: number) {
    const s = session!;
    let info = s.play.info();
    s.poll(info, liveFacing(info));
    liveAcc += realDt * LIVE_SPEED;
    let ticked = false;
    while (liveAcc >= dt && !s.play.result) {
      s.play.tick(s.inputs(info, liveFacing(info)));
      info = s.play.info();
      liveAcc -= dt;
      ticked = true;
    }
    if (ticked) loadSnapshot(s.play.result ?? s.play.snapshot());
    t = Math.max(t, Math.min(duration, duration - dt + liveAcc));
    liveInfo = info;
    const facing = liveFacing(info);
    // Turning round to the returner's side is a cut, not a swoop over the field.
    if (liveCam && liveCam.facing !== facing) camInit = false;
    liveCam = { facing, wide: s.wide() };
    playDue();
    if (!s.play.result) return;
    // The whistle: from here it runs on like a recorded play.
    session = null;
    total = plan.total;
    playing = true;
    audio.setCues(liveCues.filter((c) => c.t > t && !heard.has(soundKey(c))));
    clearLive();
    s.onResult(s.play.result);
  }

  function runLive(s: LiveSession, desc: (r: Recorded) => string, o: LivePlayOptions = {}) {
    clearLive();
    liveInfo = s.play.info();
    heard = new Set();
    liveCues = [];
    liveAcc = 0;
    session = s;
    const first = s.play.snapshot();
    snapAt = isKick(first) ? 0 : Infinity;
    run(first, desc, o);
    liveCam = { facing: liveFacing(liveInfo), wide: s.wide() };
  }

  let gamePaused = false;
  function loop(now: number) {
    // The first frame's timestamp can be a hair older than `last`; time never runs backwards.
    const realDt = Math.max(0, Math.min(0.1, (now - last) / 1000));
    last = now;
    if (mode === 'play' && session) {
      if (!gamePaused) stepLive(realDt);
    } else if (mode === 'play' && playing && !gamePaused) {
      const prevT = t;
      t += realDt * Number(speedSel.value);
      audio.advance(prevT, Math.min(t, total));
      if (t >= total) {
        t = total;
        playing = false;
      }
    }
    const animDt = gamePaused ? 0 : mode === 'free' || session ? realDt : playing ? realDt * Number(speedSel.value) : 0;
    if (session && mode === 'play' && liveInfo) drawLive(session, liveInfo);
    render(animDt, false, realDt);
    if (!gamePaused && mode === 'play' && !session && t >= total && !doneFired) {
      doneFired = true;
      playOpts.onDone?.();
    }
    raf = requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- between plays

  /** Start the loaded play from the snap. */
  function startSnap() {
    mode = 'play';
    // Everyone stands set at the line for a moment before the ball is snapped.
    // (In a live play they stand there until a person snaps it.)
    t = session ? 0 : -PRE_SNAP;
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
    session = null;
    liveCam = null;
    clearLive();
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
    if (!session) {
      liveCam = null;
      snapAt = 0;
    }
    overlay.classList.toggle('steer', !!session);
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
    scrub.min = String(-PRE_SNAP);
    scrub.max = String(total);
    buildClashes();
    buildDizzy();
    buildPuffs();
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
    if (!playing && t >= total) t = -PRE_SNAP;
    playing = !playing;
  };
  q<HTMLButtonElement>('[data-a=restart]').onclick = () => {
    if (mode !== 'play') return;
    t = -PRE_SNAP;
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
    runLive,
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
  // Facing and body angles of one player as drawn right now (yaw, then the body's tip and twist).
  (overlay as unknown as { angles: (id: string) => unknown }).angles = (want: string) => {
    const id = ids.find((i) => i === want || i.endsWith('-' + want));
    const c = id ? chars.get(id) : undefined;
    if (!c) return undefined;
    const foot = (leg: THREE.Object3D) => new THREE.Box3().setFromObject(leg).getCenter(new THREE.Vector3());
    const fl = foot(c.legL);
    const fr = foot(c.legR);
    return { yaw: c.root.rotation.y, heading: c.heading, roll: c.body.rotation.x, twist: c.body.rotation.y, lean: c.body.rotation.z, x: c.root.position.x, z: c.root.position.z, lx: fl.x, lz: fl.z, rx: fr.x, rz: fr.z };
  };
  // Leg length (hip to sole, yards) each character's run cycle is scaled to.
  (overlay as unknown as { legs: () => unknown }).legs = () => [...chars].map(([id, c]) => [id, Math.round(legLength(c) * 1000) / 1000]);
  // Exposed for automated screenshots: jump to a time and draw once.
  (overlay as unknown as { seek: (s: number) => void }).seek = (s: number) => {
    if (mode === 'free') {
      freeT = s;
      render(0.016, true);
      return;
    }
    t = Math.min(total, Math.max(-PRE_SNAP, s));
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
