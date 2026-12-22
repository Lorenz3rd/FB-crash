/**
 * Smooth, sculpted character bodies made in code: original characters for the game's own cast.
 *
 * Unlike the outfits in web/replay3d.ts (one humanoid body in different clothes), each of these
 * has its own body plan: a round gourd with nubs for limbs, a walrus whose belly nearly reaches
 * the ground, a sloth with arms longer than its legs. Bodies are curved surfaces: turned
 * profiles, tapered limbs that follow a curve, and patches that hug the body under them.
 *
 * Each one is built facing +x, about 2 yards tall with the helmet on, and split into the same
 * parts as a model file (web/models.ts), so every animation works on them.
 */
import * as THREE from 'three';
import type { ModelParts } from './models';

type V3 = [number, number, number];
const v = (p: V3) => new THREE.Vector3(...p);

// ---------------------------------------------------------------- shading

/** Four soft steps from shadow to light, so curves read as round but still look like a cartoon. */
let ramp: THREE.DataTexture | undefined;
function shadeRamp() {
  if (!ramp) {
    ramp = new THREE.DataTexture(new Uint8Array([120, 168, 214, 245, 255]), 5, 1, THREE.RedFormat);
    ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
    ramp.needsUpdate = true;
  }
  return ramp;
}
const soft = (color: number) => new THREE.MeshToonMaterial({ color, gradientMap: shadeRamp(), side: THREE.DoubleSide });
const shiny = (color: number) => new THREE.MeshPhongMaterial({ color, shininess: 70, specular: 0x777777, side: THREE.DoubleSide });

// ---------------------------------------------------------------- sculpting tools

/** A smooth surface from a grid of points. `wrap` joins the last column to the first. */
function surface(nu: number, nv: number, wrap: boolean, at: (u: number, v: number) => THREE.Vector3) {
  const cols = wrap ? nu : nu + 1;
  const pos: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) pos.push(...at(i / nu, j / nv).toArray());
  const index: number[] = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * cols + i;
      const b = j * cols + ((i + 1) % cols);
      index.push(a, b, a + cols, b, b + cols, a + cols);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

function put(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, at: V3 = [0, 0, 0]) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...at);
  m.castShadow = true;
  parent.add(m);
  return m;
}

const ball = (parent: THREE.Object3D, r: number, mat: THREE.Material, at: V3, scale: V3 = [1, 1, 1]) => {
  const m = put(parent, new THREE.SphereGeometry(r, 28, 20), mat, at);
  m.scale.set(...scale);
  return m;
};

/** A body turned from a side profile: [radius, height] points joined by a smooth curve. */
interface Turned {
  /** Point on the surface at an angle (0 = front, + toward the character's right) and a height. */
  at(angle: number, y: number, out?: number): THREE.Vector3;
  mesh: THREE.Mesh;
}
function turned(parent: THREE.Object3D, profile: [number, number][], mat: THREE.Material, opts: { depth?: number; ribs?: number; ribDepth?: number } = {}): Turned {
  const depth = opts.depth ?? 1; // front to back, compared with side to side
  const pts = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(profile.length * 9);
  const rib = (a: number) => (opts.ribs ? 1 - (opts.ribDepth ?? 0.06) * Math.pow(Math.abs(Math.cos((a * opts.ribs) / 2)), 5) : 1);
  const place = (a: number, r: number, y: number) => new THREE.Vector3(Math.cos(a) * Math.max(0, r) * rib(a) * depth, y, Math.sin(a) * Math.max(0, r) * rib(a));
  const radiusAt = (y: number) => {
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1], pts[i]];
      if ((y - p.y) * (y - q.y) <= 0 && p.y !== q.y) return p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y);
    }
    return 0;
  };
  const around = opts.ribs ? opts.ribs * 10 : 40;
  const geo = surface(around, pts.length - 1, true, (u, w) => {
    const p = pts[Math.round(w * (pts.length - 1))];
    return place(u * Math.PI * 2, p.x, p.y);
  });
  return { at: (a, y, out = 0) => place(a, radiusAt(y) + out, y), mesh: put(parent, geo, mat) };
}

/** An oval patch lying on a turned body, such as a pale belly. */
function patch(parent: THREE.Object3D, on: Turned, mat: THREE.Material, angle: number, halfAngle: number, y: number, halfH: number, out = 0.012) {
  const geo = surface(36, 14, true, (u, w) => {
    const a = u * Math.PI * 2;
    // Slightly squared oval; the rim tucks into the body so no edge floats.
    const lift = w > 0.92 ? -0.01 : out * (1 - w * w * 0.5);
    return on.at(angle + Math.cos(a) * w * halfAngle, y + Math.sin(a) * w * halfH, lift);
  });
  return put(parent, geo, mat);
}

/** A limb along a smooth curve, with its own thickness at each point and rounded ends. */
function limb(parent: THREE.Object3D, path: V3[], radii: number[], mat: THREE.Material, flat = 1) {
  const curve = new THREE.CatmullRomCurve3(path.map(v));
  const n = Math.max(12, path.length * 7);
  const frames = curve.computeFrenetFrames(n);
  const thick = new THREE.SplineCurve(radii.map((r, i) => new THREE.Vector2(i / (radii.length - 1), r)));
  const CAP = 5;
  const rows = n + CAP * 2;
  const geo = surface(18, rows, true, (u, w) => {
    const row = Math.round(w * rows);
    const i = Math.max(0, Math.min(n, row - CAP));
    let r = Math.max(0.002, thick.getPoint(i / n).y);
    const p = curve.getPoint(i / n);
    // Past either end: a half sphere closes the limb.
    const beyond = row < CAP ? -(CAP - row) / CAP : row > n + CAP ? (row - n - CAP) / CAP : 0;
    if (beyond) {
      p.addScaledVector(frames.tangents[i], Math.sin((beyond * Math.PI) / 2) * r);
      r *= Math.cos((beyond * Math.PI) / 2);
    }
    const a = u * Math.PI * 2;
    return p.addScaledVector(frames.normals[i], Math.cos(a) * r).addScaledVector(frames.binormals[i], Math.sin(a) * r * flat);
  });
  return put(parent, geo, mat);
}

/** A leaf or petal: a curved, cupped blade from `base`, `len` long, leaning out and curling at the tip. */
function blade(parent: THREE.Object3D, mat: THREE.Material, o: { base: V3; angle: number; len: number; width: number; out: number; curl: number; cup?: number }) {
  const geo = surface(10, 16, false, (u, w) => {
    const across = (u - 0.5) * 2;
    const half = o.width * Math.pow(Math.sin(Math.PI * Math.min(0.985, 0.12 + w * 0.88)), 0.7);
    const x = o.out * w + o.curl * w * w * w - (o.cup ?? 0.25) * across * across * half;
    const p = new THREE.Vector3(x, -o.len * w, across * half);
    return p.applyAxisAngle(new THREE.Vector3(0, 1, 0), -o.angle).add(v(o.base));
  });
  return put(parent, geo, mat);
}

/** A cartoon eye looking along +x: white, iris, pupil, a glint and a heavy or perky lid. */
function eye(head: THREE.Object3D, at: V3, size: number, iris: number, lid: THREE.Material, droop = 0.3) {
  const g = new THREE.Group();
  g.position.set(...at);
  g.rotation.y = -at[2] * 0.9;
  ball(g, size, soft(0xffffff), [0, 0, 0], [0.55, 1.15, 0.9]);
  ball(g, size * 0.62, soft(iris), [size * 0.3, -size * 0.05, 0], [0.5, 1.1, 0.9]);
  ball(g, size * 0.36, new THREE.MeshBasicMaterial({ color: 0x14141c }), [size * 0.5, -size * 0.05, 0], [0.5, 1.1, 0.9]);
  ball(g, size * 0.15, new THREE.MeshBasicMaterial({ color: 0xffffff }), [size * 0.68, size * 0.25, size * 0.14]);
  const top = put(g, new THREE.SphereGeometry(size * 1.08, 24, 12, 0, Math.PI * 2, 0, Math.PI * (0.18 + droop * 0.5)), lid);
  top.scale.set(0.72, 1.15, 0.94);
  top.rotation.z = -0.35;
  head.add(g);
}

// ---------------------------------------------------------------- putting a character together

/** Empty parts for a sculpt: limbs hang from the hips and shoulders, given in the body's space. */
function rig(o: { hip: V3; shoulder: V3; helmet: V3; helmetSize: number; waist: number }) {
  const body = new THREE.Group();
  const pivot = (name: string, [x, y, z]: V3, side: number) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(x, y, z * side);
    body.add(g);
    return g;
  };
  // The character's own left is -z.
  const [legL, legR] = [pivot('LegL', o.hip, -1), pivot('LegR', o.hip, 1)];
  const [armL, armR] = [pivot('ArmL', o.shoulder, -1), pivot('ArmR', o.shoulder, 1)];
  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(...o.helmet);
  const helmet = new THREE.Group();
  helmet.name = 'Helmet';
  helmet.scale.setScalar(o.helmetSize);
  head.add(helmet);
  body.add(head);
  const hips = new THREE.Group();
  hips.name = 'Hips';
  body.add(hips);
  const parts: ModelParts = { body, legL, legR, armL, armR, head, helmet, scale: 1, hips: [hips], waist: o.waist };
  return { ...parts, head, hipsPart: hips, parts, arms: [[armL, -1], [armR, 1]] as const, legs: [[legL, -1], [legR, 1]] as const };
}

/** Gourdie: a ribbed blue-green gourd that is nearly all belly, with nubs for arms and feet. */
function gourdie(): ModelParts {
  const r = rig({ hip: [0.02, 0.26, 0.27], shoulder: [0.06, 0.92, 0.6], helmet: [0.05, 1.42, 0], helmetSize: 1.72, waist: 0.24 });
  const rind = soft(0x4f9c94);
  const flesh = soft(0xf3dcae);
  const leaf = soft(0x86b04a);
  turned(r.body, [[0, 0.13], [0.42, 0.14], [0.7, 0.4], [0.7, 0.74], [0.55, 1.04], [0.45, 1.25], [0.2, 1.4], [0, 1.42]], rind, { ribs: 11, ribDepth: 0.11 });
  // A ragged collar of leaves where the helmet meets the body.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.35;
    blade(r.body, leaf, { base: [Math.cos(a) * 0.47, 1.19, Math.sin(a) * 0.47], angle: a, len: 0.34, width: 0.17, out: 0.3, curl: 0.04, cup: 0.12 });
  }
  // The carved-open face, sleepy and freckled.
  ball(r.head, 0.47, flesh, [0.04, -0.05, 0], [1, 0.95, 1]);
  for (const s of [-1, 1]) {
    eye(r.head, [0.475, 0.05, s * 0.15], 0.095, 0xb4562a, flesh, 0.35);
    for (const [y, z] of [[-0.1, 0.2], [-0.13, 0.25], [-0.08, 0.27]]) ball(r.head, 0.013, soft(0xb98a50), [0.445, y, s * z]);
  }
  limb(r.head, [[0.485, -0.2, -0.12], [0.505, -0.245, 0], [0.485, -0.2, 0.12]], [0.012, 0.018, 0.012], soft(0x6a3a22));
  // Curly vine escaping out of the back of the helmet.
  limb(r.head, [[-0.45, -0.3, 0], [-0.68, -0.25, 0.04], [-0.76, -0.05, 0.1], [-0.65, 0.02, 0.16], [-0.6, -0.1, 0.15]], [0.045, 0.04, 0.032, 0.025, 0.014], leaf);
  for (const [arm, s] of r.arms) limb(arm, [[0, 0.02, -s * 0.06], [0.02, -0.08, s * 0.09], [0.06, -0.2, s * 0.13]], [0.1, 0.12, 0.13], rind);
  for (const [leg] of r.legs) limb(leg, [[-0.06, -0.1, 0], [0.06, -0.12, 0], [0.2, -0.13, 0]], [0.12, 0.14, 0.115], soft(0x7a5a34));
  return r.parts;
}

/** Tusk: an old walrus. One long pear of a torso down to the turf, flippers, whiskers and tusks. */
function tusk(): ModelParts {
  const r = rig({ hip: [0.04, 0.24, 0.3], shoulder: [0.04, 1.2, 0.5], helmet: [0.12, 1.62, 0], helmetSize: 1.22, waist: 0.4 });
  const hide = soft(0x86708f);
  const pale = soft(0xd8c3cf);
  const ivory = shiny(0xfff4d8);
  const torso = turned(r.body, [[0, 0.1], [0.45, 0.1], [0.74, 0.34], [0.76, 0.62], [0.62, 0.98], [0.48, 1.25], [0.36, 1.44], [0, 1.52]], hide, { depth: 0.92 });
  patch(r.body, torso, pale, 0, 0.85, 0.66, 0.48);
  // Rolls of blubber at the sides of the neck.
  for (const y of [1.16, 1.3]) {
    const roll = put(r.body, new THREE.TorusGeometry(0.44 - (y - 1.16) * 0.6, 0.075, 14, 44), hide, [0, y, 0]);
    roll.rotation.x = Math.PI / 2;
    roll.scale.y = 1;
  }
  // Knotted neckerchief.
  const cloth = soft(0xe0a032);
  const scarf = put(r.body, new THREE.TorusGeometry(0.4, 0.06, 14, 44), cloth, [0.02, 1.385, 0]);
  scarf.rotation.set(Math.PI / 2, 0.16, 0);
  for (const s of [-1, 1]) blade(r.body, cloth, { base: [0.42, 1.34, s * 0.03], angle: s * 0.35, len: 0.27, width: 0.075, out: 0.1, curl: 0.03 });

  ball(r.head, 0.36, hide, [0, 0, 0], [1, 0.95, 1]);
  for (const s of [-1, 1]) {
    eye(r.head, [0.335, 0.07, s * 0.115], 0.062, 0x3f6f8f, hide, 0.5);
    ball(r.head, 0.135, pale, [0.36, -0.12, s * 0.085], [0.95, 0.8, 1]); // whisker pads
    for (let k = 0; k < 4; k++) {
      const y = -0.09 - k * 0.03;
      limb(r.head, [[0.46, y, s * 0.12], [0.5, y - 0.03, s * 0.21], [0.47, y - 0.09 - k * 0.01, s * 0.28]], [0.008, 0.007, 0.003], ivory);
    }
    limb(r.head, [[0.4, -0.17, s * 0.09], [0.47, -0.32, s * 0.11], [0.49, -0.47, s * 0.095], [0.46, -0.58, s * 0.075]], [0.045, 0.042, 0.03, 0.008], ivory);
    // Bushy brows.
    limb(r.head, [[0.36, 0.16, s * 0.05], [0.365, 0.185, s * 0.12], [0.31, 0.15, s * 0.19]], [0.016, 0.028, 0.01], soft(0xe9e2ea));
  }
  ball(r.head, 0.055, soft(0x3c2f45), [0.47, -0.035, 0], [0.7, 0.75, 1.15]);

  for (const [arm, s] of r.arms) {
    limb(arm, [[0, 0.04, -s * 0.12], [0.04, -0.14, s * 0.14], [0.12, -0.38, s * 0.3], [0.2, -0.56, s * 0.33]], [0.17, 0.18, 0.14, 0.08], hide);
    // Paddle hand with three soft ridges.
    ball(arm, 0.16, hide, [0.21, -0.6, s * 0.34], [0.85, 1.15, 0.5]);
    for (const k of [-1, 0, 1]) limb(arm, [[0.21 + k * 0.06, -0.62, s * 0.34], [0.23 + k * 0.085, -0.81, s * 0.33]], [0.05, 0.035], hide);
  }
  for (const [leg, s] of r.legs) {
    limb(leg, [[-0.1, -0.08, 0], [0.12, -0.13, s * 0.02], [0.34, -0.17, s * 0.07]], [0.15, 0.13, 0.07], hide);
    for (const k of [-1, 0, 1]) limb(leg, [[0.28, -0.17, s * 0.06 + k * 0.06], [0.47, -0.185, s * 0.1 + k * 0.11]], [0.055, 0.04], hide);
  }
  limb(r.hipsPart, [[-0.5, 0.32, 0], [-0.78, 0.17, 0], [-1.0, 0.13, 0]], [0.24, 0.13, 0.05], hide);
  for (const s of [-1, 1]) limb(r.hipsPart, [[-0.92, 0.13, 0], [-1.1, 0.12, s * 0.13], [-1.2, 0.12, s * 0.27]], [0.07, 0.075, 0.03], hide);
  return r.parts;
}

/** Moss: a sloth with shaggy fur, plants growing on its back and arms that reach its ankles. */
function moss(): ModelParts {
  const r = rig({ hip: [0, 0.52, 0.2], shoulder: [0.02, 1.3, 0.36], helmet: [0.12, 1.66, 0], helmetSize: 1.08, waist: 0.6 });
  const fur = soft(0xa3957a);
  const dark = soft(0x6f624e);
  const cream = soft(0xeadfc4);
  const green = soft(0x7da24c);
  const claw = shiny(0x4a4038);
  const torso = turned(r.body, [[0, 0.36], [0.28, 0.38], [0.44, 0.6], [0.45, 0.86], [0.38, 1.14], [0.31, 1.36], [0.2, 1.48], [0, 1.52]], fur, { depth: 0.9 });
  patch(r.body, torso, cream, 0, 0.75, 0.84, 0.34);
  // Shaggy coat: overlapping tufts, mossy down the spine.
  for (let row = 0; row < 6; row++) {
    const y = 1.34 - row * 0.165;
    for (let k = 0; k < 11; k++) {
      const a = Math.PI + (k - 5) * 0.36 + (row % 2) * 0.18;
      if (Math.abs(a - Math.PI) > 2.0) continue;
      const p = torso.at(a, y, -0.02);
      const spine = Math.abs(a - Math.PI) < 0.75;
      blade(r.body, spine ? green : k % 3 ? fur : dark, { base: [p.x, p.y, p.z], angle: a, len: 0.24, width: 0.085, out: 0.075, curl: 0.05, cup: 0.4 });
    }
  }
  // A little fern on its shoulders.
  for (const [a, l] of [[2.5, 0.3], [3.3, 0.36], [4.0, 0.28]]) limb(r.body, [[-0.24, 1.38, 0], [-0.34 + Math.cos(a) * 0.1, 1.38 + l * 0.35, Math.sin(a) * 0.12], [-0.38 + Math.cos(a) * 0.24, 1.36 + l * 0.3, Math.sin(a) * 0.34]], [0.02, 0.035, 0.006], green, 0.4);

  ball(r.head, 0.315, fur, [0, 0, 0]);
  ball(r.head, 0.27, cream, [0.075, -0.03, 0], [1, 0.9, 1]);
  for (const s of [-1, 1]) {
    const band = ball(r.head, 0.1, dark, [0.285, 0.0, s * 0.125], [0.55, 0.68, 1.15]);
    band.rotation.x = s * 0.45;
    eye(r.head, [0.33, 0.025, s * 0.1], 0.047, 0x8a5a24, dark, 0.6);
  }
  ball(r.head, 0.085, cream, [0.31, -0.105, 0], [1, 0.75, 1.15]);
  ball(r.head, 0.042, soft(0x352a24), [0.39, -0.07, 0], [0.7, 0.75, 1.2]);
  limb(r.head, [[0.345, -0.13, -0.09], [0.385, -0.155, 0], [0.345, -0.13, 0.09]], [0.006, 0.01, 0.006], soft(0x4a3a30));

  for (const [arm, s] of r.arms) {
    limb(arm, [[0, 0.03, -s * 0.06], [-0.02, -0.28, s * 0.13], [0.06, -0.62, s * 0.17], [0.16, -0.95, s * 0.12]], [0.13, 0.125, 0.115, 0.1], fur);
    for (let k = 0; k < 6; k++) blade(arm, k % 2 ? dark : fur, { base: [-0.06 + k * 0.02, -0.18 - k * 0.12, s * (0.13 + k * 0.012)], angle: s * 1.9, len: 0.24, width: 0.08, out: 0.1, curl: 0.03 });
    for (const k of [-1, 0, 1]) limb(arm, [[0.17, -0.98, s * 0.12 + k * 0.055], [0.26, -1.09, s * 0.12 + k * 0.06], [0.2, -1.19, s * 0.12 + k * 0.055]], [0.03, 0.024, 0.005], claw);
  }
  for (const [leg, s] of r.legs) {
    limb(leg, [[0, 0.03, 0], [0.07, -0.2, s * 0.05], [0, -0.4, s * 0.05]], [0.17, 0.14, 0.1], fur);
    limb(leg, [[-0.05, -0.43, s * 0.05], [0.16, -0.445, s * 0.06]], [0.085, 0.075], dark);
    for (const k of [-1, 0, 1]) limb(leg, [[0.2, -0.45, s * 0.06 + k * 0.05], [0.31, -0.455, s * 0.06 + k * 0.06], [0.36, -0.5, s * 0.06 + k * 0.06]], [0.026, 0.02, 0.005], claw);
  }
  return r.parts;
}

/** Pepper: a wiry skink with a neck frill, bent back legs and a long curling tail. */
function pepper(): ModelParts {
  const r = rig({ hip: [-0.08, 0.72, 0.14], shoulder: [0.04, 1.27, 0.2], helmet: [0.16, 1.68, 0], helmetSize: 0.98, waist: 0.74 });
  const scale = soft(0xe8633f);
  const under = soft(0xffe3a6);
  const stripe = soft(0x3b2f6b);
  const frill = soft(0xf6a821);
  limb(r.body, [[-0.1, 0.66, 0], [-0.09, 0.88, 0], [0, 1.12, 0], [0.04, 1.32, 0], [0.1, 1.54, 0]], [0.17, 0.175, 0.2, 0.15, 0.1], scale);
  limb(r.body, [[0.02, 0.7, 0], [0.035, 0.9, 0], [0.13, 1.13, 0], [0.14, 1.3, 0]], [0.07, 0.115, 0.13, 0.09], under);
  for (const s of [-1, 1]) limb(r.body, [[-0.22, 0.72, s * 0.09], [-0.215, 0.9, s * 0.11], [-0.145, 1.12, s * 0.12], [-0.08, 1.33, s * 0.08]], [0.02, 0.032, 0.032, 0.016], stripe);
  // Scalloped frill standing up behind the neck.
  put(
    r.body,
    surface(56, 8, false, (u, w) => {
      const a = (u - 0.5) * Math.PI * 1.55 + Math.PI;
      const reach = 0.1 + w * (0.37 + 0.045 * Math.cos(u * Math.PI * 14));
      return new THREE.Vector3(0.05 + Math.cos(a) * reach * 0.75, 1.36 + w * w * 0.12 + Math.cos(u * Math.PI * 14) * 0.02 * w, Math.sin(a) * reach);
    }),
    frill,
  );
  for (let k = 0; k < 7; k++) {
    const a = Math.PI + (k - 3) * 0.72;
    limb(r.body, [[0.05 + Math.cos(a) * 0.08, 1.375, Math.sin(a) * 0.1], [0.05 + Math.cos(a) * 0.32, 1.47, Math.sin(a) * 0.43]], [0.02, 0.008], scale);
  }

  ball(r.head, 0.275, scale, [0, 0, 0], [1.02, 0.92, 0.95]);
  const snout = ball(r.head, 0.18, scale, [0.23, -0.07, 0], [1.05, 0.62, 0.95]);
  snout.rotation.z = -0.1;
  ball(r.head, 0.165, under, [0.225, -0.12, 0], [1.05, 0.5, 0.92]);
  limb(r.head, [[0.27, -0.085, -0.165], [0.4, -0.105, -0.09], [0.425, -0.105, 0], [0.4, -0.105, 0.09], [0.27, -0.085, 0.165]], [0.005, 0.008, 0.008, 0.008, 0.005], stripe);
  for (const s of [-1, 1]) {
    eye(r.head, [0.245, 0.06, s * 0.125], 0.073, 0x4fae3a, scale, 0.2);
    ball(r.head, 0.011, stripe, [0.415, -0.045, s * 0.04]);
  }

  for (const [arm, s] of r.arms) {
    limb(arm, [[0, 0, -s * 0.06], [-0.06, -0.2, s * 0.08], [0.02, -0.38, s * 0.1], [0.14, -0.52, s * 0.07]], [0.085, 0.06, 0.05, 0.045], scale);
    for (const k of [-1, 0, 1]) {
      const z = s * 0.07 + k * 0.05;
      limb(arm, [[0.14, -0.53, s * 0.07], [0.19, -0.61, z], [0.21, -0.665, z * 1.1]], [0.03, 0.02, 0.018], scale);
      ball(arm, 0.028, frill, [0.212, -0.68, z * 1.1]);
    }
  }
  for (const [leg, s] of r.legs) {
    // Thigh forward, shin back, long foot: a runner's hind leg.
    limb(leg, [[0, 0.02, 0], [0.13, -0.17, s * 0.06], [0.11, -0.32, s * 0.07]], [0.135, 0.11, 0.065], scale);
    limb(leg, [[0.12, -0.31, s * 0.07], [-0.02, -0.46, s * 0.07], [-0.08, -0.56, s * 0.07], [0.02, -0.67, s * 0.07]], [0.065, 0.05, 0.042, 0.042], scale);
    for (const k of [-1, 0, 1]) {
      const z = s * 0.07 + k * 0.075;
      limb(leg, [[0.01, -0.67, s * 0.07], [0.16, -0.685, z], [0.25, -0.69, z * 1.05]], [0.04, 0.024, 0.02], scale);
      ball(leg, 0.032, frill, [0.265, -0.688, z * 1.05]);
    }
  }
  limb(r.hipsPart, [[-0.12, 0.72, 0], [-0.4, 0.56, 0], [-0.75, 0.42, 0.02], [-1.08, 0.52, 0.05], [-1.18, 0.8, 0.07], [-0.98, 0.93, 0.08], [-0.86, 0.78, 0.08], [-0.96, 0.68, 0.08]], [0.15, 0.13, 0.095, 0.072, 0.056, 0.044, 0.032, 0.014], scale);
  limb(r.hipsPart, [[-0.2, 0.795, 0], [-0.44, 0.645, 0], [-0.75, 0.485, 0.02], [-1.0, 0.54, 0.045]], [0.02, 0.036, 0.034, 0.012], stripe);
  return r.parts;
}

/** Tulip: a willowy garden sprite in a gown of overlapping petals, with vines for hair. */
function tulip(): ModelParts {
  const r = rig({ hip: [0, 0.78, 0.1], shoulder: [0, 1.32, 0.18], helmet: [0.05, 1.68, 0], helmetSize: 1, waist: 0.84 });
  const skin = soft(0xb9d99a);
  const petal = soft(0x7e5fd0);
  const inner = soft(0xf08a6c);
  const leaf = soft(0x3f8a56);
  const pollen = soft(0xffd35a);
  turned(r.body, [[0, 0.74], [0.15, 0.76], [0.135, 0.9], [0.155, 1.06], [0.2, 1.22], [0.17, 1.33], [0.075, 1.4], [0.07, 1.56], [0, 1.6]], skin, { depth: 0.8 });
  // Bodice: petals folded up around the chest, and a leaf ruff.
  const bodice = turned(r.body, [[0.14, 0.8], [0.15, 0.9], [0.17, 1.05], [0.218, 1.2], [0.222, 1.27]], petal, { depth: 0.84 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const p = bodice.at(a, 1.24, -0.005);
    const tip = blade(r.body, i % 2 ? petal : inner, { base: [p.x, p.y, p.z], angle: a, len: -0.13, width: 0.105, out: 0.05, curl: 0.03 });
    tip.castShadow = false;
  }
  for (let i = 0; i < 5; i++) ball(r.body, 0.022, pollen, bodice.at(0, 0.88 + i * 0.075, 0.012).toArray() as V3);
  // The gown: two layers of petals from the hips to the ankles, tips flicked out.
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.22;
    blade(r.hipsPart, inner, { base: [Math.cos(a) * 0.1, 0.84, Math.sin(a) * 0.1], angle: a, len: 0.74, width: 0.25, out: 0.27, curl: 0.05, cup: 0.35 });
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    blade(r.hipsPart, petal, { base: [Math.cos(a) * 0.12, 0.88, Math.sin(a) * 0.12], angle: a, len: 0.62, width: 0.28, out: 0.26, curl: 0.14, cup: 0.35 });
  }
  const sash = put(r.hipsPart, new THREE.TorusGeometry(0.15, 0.03, 12, 36), leaf, [0, 0.86, 0]);
  sash.rotation.x = Math.PI / 2;

  ball(r.head, 0.265, skin, [0.03, -0.02, 0], [0.98, 1.02, 0.95]);
  for (const s of [-1, 1]) {
    eye(r.head, [0.272, 0.03, s * 0.1], 0.06, 0x8a3fa8, petal, 0.28);
    ball(r.head, 0.035, inner, [0.255, -0.075, s * 0.15], [0.35, 0.6, 1]);
    // Vine hair in two long twists with a bud at the end of each.
    limb(r.head, [[-0.22, -0.12, s * 0.16], [-0.36, -0.36, s * 0.24], [-0.27, -0.6, s * 0.27], [-0.36, -0.82, s * 0.24]], [0.075, 0.09, 0.07, 0.035], leaf);
    limb(r.head, [[-0.27, -0.12, s * 0.07], [-0.33, -0.36, s * 0.15], [-0.37, -0.6, s * 0.2], [-0.3, -0.8, s * 0.24]], [0.06, 0.07, 0.055, 0.03], soft(0x57a56b));
    ball(r.head, 0.06, inner, [-0.35, -0.89, s * 0.24], [0.85, 1.3, 0.85]);
    blade(r.head, leaf, { base: [-0.34, -0.82, s * 0.24], angle: s * 1.4, len: 0.13, width: 0.045, out: 0.05, curl: 0.04 });
  }
  ball(r.head, 0.022, soft(0xa2c584), [0.3, -0.04, 0]);
  limb(r.head, [[0.268, -0.115, -0.05], [0.285, -0.135, 0], [0.268, -0.115, 0.05]], [0.007, 0.012, 0.007], soft(0x9c3b54));

  for (const [arm, s] of r.arms) {
    limb(arm, [[0, 0, -s * 0.04], [-0.03, -0.24, s * 0.1], [0.05, -0.5, s * 0.1]], [0.065, 0.05, 0.036], skin);
    for (const k of [-1, 0, 1]) blade(arm, k ? petal : inner, { base: [0, 0.06, s * 0.0], angle: s * (Math.PI / 2) + k * 0.8, len: 0.22, width: 0.12, out: 0.13, curl: 0.06 });
    ball(arm, 0.05, skin, [0.065, -0.55, s * 0.1], [0.85, 1.1, 0.6]);
    for (const k of [-1, 0, 1]) limb(arm, [[0.065 + k * 0.024, -0.57, s * 0.1], [0.075 + k * 0.034, -0.66, s * 0.09]], [0.018, 0.012], skin);
  }
  for (const [leg] of r.legs) {
    limb(leg, [[0, 0, 0], [0.02, -0.34, 0], [0, -0.68, 0]], [0.08, 0.06, 0.042], skin);
    limb(leg, [[-0.03, -0.715, 0], [0.1, -0.725, 0], [0.2, -0.7, 0]], [0.055, 0.055, 0.02], leaf);
  }
  return r.parts;
}

/** Kettle: a copper boiler on legs, all rivets, hoses and steam pipes. */
function kettle(): ModelParts {
  const r = rig({ hip: [0, 0.6, 0.24], shoulder: [0, 1.24, 0.5], helmet: [0.06, 1.62, 0], helmetSize: 1.12, waist: 0.64 });
  const copper = shiny(0xc9764a);
  const brass = shiny(0xe3b655);
  const iron = shiny(0x4b5563);
  const hose = soft(0x2f3a46);
  const tank = turned(r.body, [[0, 0.5], [0.3, 0.52], [0.5, 0.68], [0.55, 0.92], [0.5, 1.18], [0.34, 1.36], [0.2, 1.42], [0.17, 1.52], [0, 1.54]], copper);
  // Riveted bands around the tank.
  for (const y of [0.7, 1.2]) {
    const rad = tank.at(0, y).x;
    const band = put(r.body, new THREE.TorusGeometry(rad, 0.03, 10, 56), brass, [0, y, 0]);
    band.rotation.x = Math.PI / 2;
    band.scale.z = 1.6;
    for (let i = 0; i < 16; i++) ball(r.body, 0.022, iron, tank.at((i / 16) * Math.PI * 2 + 0.2, y, 0.032).toArray() as V3);
  }
  // Pressure gauge on the chest.
  const gauge = new THREE.Group();
  gauge.position.copy(tank.at(0, 0.95, 0.005));
  put(gauge, new THREE.TorusGeometry(0.15, 0.028, 12, 40), brass).rotation.y = Math.PI / 2;
  ball(gauge, 0.145, soft(0xfdf7e6), [0, 0, 0], [0.18, 1, 1]);
  for (let i = 0; i < 7; i++) {
    const a = -0.6 + (i / 6) * (Math.PI + 1.2);
    ball(gauge, 0.011, i > 4 ? soft(0xd23b2f) : hose, [0.025, Math.sin(a) * 0.11, -Math.cos(a) * 0.11]);
  }
  limb(gauge, [[0.034, -0.01, -0.01], [0.034, 0.075, 0.06]], [0.013, 0.005], soft(0xd23b2f));
  r.body.add(gauge);
  // Two steam pipes curling off the back, and a valve wheel.
  for (const s of [-1, 1]) {
    limb(r.body, [[-0.36, 0.8, s * 0.2], [-0.62, 0.86, s * 0.23], [-0.68, 1.12, s * 0.24], [-0.68, 1.42, s * 0.24]], [0.06, 0.06, 0.06, 0.06], iron);
    const lip = put(r.body, new THREE.TorusGeometry(0.066, 0.022, 10, 28), brass, [-0.68, 1.46, s * 0.24]);
    lip.rotation.x = Math.PI / 2;
  }
  const wheel = put(r.body, new THREE.TorusGeometry(0.13, 0.024, 10, 36), soft(0xd23b2f), [-0.63, 0.98, 0]);
  wheel.rotation.y = Math.PI / 2;
  for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) limb(r.body, [[-0.63, 0.98 + Math.sin(a) * 0.13, Math.cos(a) * 0.13], [-0.63, 0.98 - Math.sin(a) * 0.13, -Math.cos(a) * 0.13]], [0.013, 0.013], brass);

  ball(r.head, 0.31, copper, [0, 0, 0]);
  // Two mismatched glowing lenses and a grille for a mouth.
  for (const [s, size] of [[-1, 0.09], [1, 0.07]]) {
    put(r.head, new THREE.TorusGeometry(size, 0.02, 10, 30), brass, [0.305, 0.03, s * 0.105]).rotation.y = Math.PI / 2;
    ball(r.head, size, new THREE.MeshBasicMaterial({ color: 0xffd76a }), [0.295, 0.03, s * 0.105], [0.35, 1, 1]);
    ball(r.head, size * 0.42, new THREE.MeshBasicMaterial({ color: 0x7a3b10 }), [0.322, 0.03, s * 0.105], [0.35, 1, 1]);
  }
  for (const k of [-2, -1, 0, 1, 2]) limb(r.head, [[0.3 - Math.abs(k) * 0.008, -0.1, k * 0.036], [0.285 - Math.abs(k) * 0.008, -0.17, k * 0.036]], [0.011, 0.011], hose);

  /** A ribbed hose along a curve. */
  const ribbed = (parent: THREE.Object3D, path: V3[], rad: number) => {
    limb(parent, path, [rad * 0.82, rad * 0.82], hose);
    const curve = new THREE.CatmullRomCurve3(path.map(v));
    for (let i = 0; i <= 8; i++) {
      const ring = put(parent, new THREE.TorusGeometry(rad * 0.82, rad * 0.24, 8, 24), iron);
      ring.position.copy(curve.getPoint(i / 8));
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), curve.getTangent(i / 8));
    }
  };
  for (const [arm, s] of r.arms) {
    ball(arm, 0.15, brass, [0, 0, s * 0.02]);
    ribbed(arm, [[0, -0.08, s * 0.07], [-0.02, -0.26, s * 0.14], [0.06, -0.46, s * 0.14]], 0.085);
    // Big mitten hands.
    put(arm, new THREE.TorusGeometry(0.095, 0.03, 10, 28), brass, [0.07, -0.49, s * 0.14]).rotation.x = Math.PI / 2;
    ball(arm, 0.14, copper, [0.1, -0.61, s * 0.14], [0.95, 1.05, 0.75]);
    limb(arm, [[0.14, -0.56, s * 0.08], [0.23, -0.6, s * 0.05], [0.25, -0.68, s * 0.05]], [0.05, 0.048, 0.04], copper);
    limb(arm, [[0.1, -0.66, s * 0.14], [0.14, -0.76, s * 0.13]], [0.1, 0.07], copper);
  }
  for (const [leg, s] of r.legs) {
    ribbed(leg, [[0, 0, 0], [0.03, -0.2, s * 0.03], [0, -0.38, s * 0.03]], 0.105);
    // Domed boots.
    turned(leg, [[0.13, -0.4], [0.17, -0.45], [0.2, -0.54], [0.2, -0.595], [0, -0.6]], copper, { depth: 1.25 }).mesh.position.set(0.06, 0, s * 0.03);
    const sole = put(leg, new THREE.TorusGeometry(0.2, 0.025, 10, 36), brass, [0.06, -0.575, s * 0.03]);
    sole.rotation.x = Math.PI / 2;
    sole.scale.x = 1.25;
  }
  return r.parts;
}

const SCULPTS: Record<string, () => ModelParts> = { gourdie, tusk, moss, pepper, tulip, kettle };

/** A sculpted body for this character, or undefined if it doesn't have one. */
export const sculpt = (kind: string): ModelParts | undefined => SCULPTS[kind]?.();
