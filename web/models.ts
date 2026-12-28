/**
 * Character models made in Blender (or any 3D editor) that replace the code-built ones in
 * web/replay3d.ts. See web/models/README.md for how to make one.
 *
 * web/models/models.json maps a character id (src/game/characters.ts) to a .glb file in the same
 * folder, e.g. { "mario": "mario.glb" }. Characters without an entry keep their code-built model.
 * Files load in the background when the 3D view opens; until a file has loaded (or if it fails to
 * load), the character uses its code-built model.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Where the models folder is served, relative to the page (site/models/). */
const BASE = 'models/';

const scenes = new Map<string, THREE.Object3D>();
let started = false;

/** Starts loading every model listed in models.json (once). `onLoad` runs as each one arrives. */
export function preloadModels(onLoad?: (kind: string) => void) {
  if (started) return;
  started = true;
  fetch(BASE + 'models.json')
    .then((r) => (r.ok ? r.json() : {}))
    .then((list: Record<string, string>) => {
      const loader = new GLTFLoader();
      for (const [kind, file] of Object.entries(list)) {
        if (kind.startsWith('_')) continue; // "_comment" and other notes
        loader
          .loadAsync(BASE + file)
          .then((gltf) => {
            scenes.set(kind, gltf.scene);
            onLoad?.(kind);
          })
          .catch((e) => console.warn(`Model for "${kind}" (${file}) did not load; using the built-in model.`, e));
      }
    })
    .catch(() => {
      /* No models folder: every character uses its built-in model. */
    });
}

/** True once a model file for this character has loaded. */
export const hasModel = (kind?: string) => !!kind && scenes.has(kind);

/** The pieces of a loaded model, laid out the way web/replay3d.ts animates them. */
export interface ModelParts {
  /** Everything, standing on the ground at the origin, `height` tall (top of the head, no helmet), facing +x. */
  body: THREE.Group;
  /** Pivots at the hips and shoulders, each holding that limb. */
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  /** Pivots at the knees and elbows, inside the limbs above, if the model has separate shins and forearms. */
  shinL?: THREE.Object3D;
  shinR?: THREE.Object3D;
  foreL?: THREE.Object3D;
  foreR?: THREE.Object3D;
  /** The head, if the model has one named "Head". */
  head?: THREE.Object3D;
  /** The mouth, if the model has one named "Mouth": the face mask goes around it. */
  mouth?: THREE.Object3D;
  /** Where the team helmet goes: an empty named "Helmet", if the model has one. */
  helmet?: THREE.Object3D;
  /** How much the file was scaled up to fit (1 when the model is already the standard size). */
  scale: number;
  /** Pieces named "Hips…" (skirts, tails): they stay with the hips when the upper body bends. */
  hips: THREE.Object3D[];
}

/** Finds a part by name. Blender may add ".001" style suffixes, so those match too. */
function part(scene: THREE.Object3D, name: string): THREE.Object3D | undefined {
  let found: THREE.Object3D | undefined;
  scene.traverse((o) => {
    if (!found && (o.name === name || o.name.startsWith(name + '.') || o.name.startsWith(name + '_'))) found = o;
  });
  return found;
}

/** A fresh copy of a loaded model, scaled to `height` and split into animated parts. */
export function instantiateModel(kind: string, height: number): ModelParts | undefined {
  const src = scenes.get(kind);
  if (!src) return undefined;
  const model = src.clone(true);
  // Cartoon shading like the rest of the game: keep each material's color and texture.
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const toonOf = (m: THREE.Material) => {
      const s = m as THREE.MeshStandardMaterial;
      return new THREE.MeshToonMaterial({ color: s.color ?? 0xffffff, map: s.map ?? null, transparent: s.transparent, opacity: s.opacity, side: s.side });
    };
    o.material = Array.isArray(o.material) ? o.material.map(toonOf) : toonOf(o.material);
    o.castShadow = true;
  });

  // Fit to the standard height, feet on the ground.
  const body = new THREE.Group();
  body.add(model);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const s = size.y > 0 ? height / size.y : 1;
  model.scale.multiplyScalar(s);
  model.position.y -= box.min.y * s;
  body.updateMatrixWorld(true);

  // Each limb hangs from a pivot at its origin (hip or shoulder in Blender).
  const pivotFor = (name: string, fallback: THREE.Vector3) => {
    const pivot = new THREE.Group();
    const node = part(model, name);
    if (node) node.getWorldPosition(pivot.position);
    else pivot.position.copy(fallback);
    body.add(pivot);
    pivot.updateMatrixWorld(true);
    if (node) pivot.attach(node);
    return pivot;
  };
  const W = height / 2; // the standard body is twice as tall as it is wide
  const legL = pivotFor('LegL', new THREE.Vector3(0, height * 0.42, -W * 0.17));
  const legR = pivotFor('LegR', new THREE.Vector3(0, height * 0.42, W * 0.17));
  const armL = pivotFor('ArmL', new THREE.Vector3(0, height * 0.7, -W * 0.5));
  const armR = pivotFor('ArmR', new THREE.Vector3(0, height * 0.7, W * 0.5));

  // Shins and forearms hang from the limb above them, pivoting at their own origin (knee or elbow).
  // They can be children of LegL/ArmL... in the file or loose objects.
  const jointFor = (name: string, limb: THREE.Object3D) => {
    const node = part(body, name);
    if (!node) return undefined;
    const joint = new THREE.Group();
    limb.add(joint);
    joint.position.copy(limb.worldToLocal(node.getWorldPosition(new THREE.Vector3())));
    joint.updateMatrixWorld(true);
    joint.attach(node);
    return joint;
  };
  const shinL = jointFor('ShinL', legL);
  const shinR = jointFor('ShinR', legR);
  const foreL = jointFor('ForearmL', armL);
  const foreR = jointFor('ForearmR', armR);

  // Hands and feet move with the forearm and shin, even if they were left as loose objects.
  const follow = (name: string, limb: THREE.Object3D) => {
    const node = part(body, name);
    if (node) limb.attach(node);
  };
  follow('HandL', foreL ?? armL);
  follow('HandR', foreR ?? armR);
  follow('FootL', shinL ?? legL);
  follow('FootR', shinR ?? legR);

  const hips: THREE.Object3D[] = [];
  model.traverse((o) => {
    if (/^Hips/.test(o.name)) hips.push(o);
  });
  return { body, scale: s, legL, legR, armL, armR, shinL, shinR, foreL, foreR, head: part(model, 'Head'), mouth: part(model, 'Mouth'), helmet: part(model, 'Helmet'), hips };
}
