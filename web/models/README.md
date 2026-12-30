# Character models from Blender

Every character has a built-in model made in code (`web/replay3d.ts`). You can replace any of
them with a model made in Blender (or any editor that exports glTF). Characters without a file
keep their built-in model, so you can switch over one at a time.

## Quick start

1. Open a starter file from `templates/` in Blender (**File > Import > glTF 2.0**). There is one
   for every character with a built-in model, plus `human.glb`. They are the built-in models,
   already split into the parts listed below.
2. Reshape, remodel or repaint it. Keep the part names.
3. Export with **File > Export > glTF 2.0**, format **glTF Binary (.glb)**, into this folder, e.g.
   `web/models/mario.glb`.
4. Add it to `models.json`, keyed by the character's id from `src/game/characters.ts`:
   ```json
   { "mario": "mario.glb" }
   ```
5. `npm run build:web` and `npx serve site`. The model loads when the 3D view opens.

## Rules for a model

- **Facing:** the character faces **+X** in Blender (the red axis), standing upright on +Z.
- **Size:** any size. The game scales it so the top of the head is at the standard height, then
  scales it again by the character's height in `characters.ts` (Mario is shorter than Bowser).
  Feet go on the ground automatically.
- **Width:** the game plays each character at the width set by its build in `BUILDS`
  (`src/game/characters.ts`): it decides how close players get and how far they reach to block,
  tackle and catch. If your model is much wider or slimmer than the built-in one, change its
  build there too so the gameplay matches what you see.
- **Parts:** separate objects with these names (Blender's `.001` suffixes are fine):

  | Name | What it is | Origin (pivot) |
  | --- | --- | --- |
  | `LegL`, `LegR` | Left and right thigh (or the whole leg, see below) | At the hip |
  | `ShinL`, `ShinR` (optional) | Left and right shin with the foot, parented to `LegL` / `LegR` | At the knee |
  | `ArmL`, `ArmR` | Left and right upper arm (or the whole arm, see below) | At the shoulder |
  | `ForearmL`, `ForearmR` (optional) | Left and right forearm with the hand, parented to `ArmL` / `ArmR`. The ball is held at the bottom of the right one | At the elbow |
  | `HandL`, `HandR`, `FootL`, `FootR` (optional) | Separate hands and feet. They move with the forearm and shin, parented or not | Anywhere |
  | `Head` | The head. The team helmet is fitted around it | Anywhere |
  | `Helmet` (optional) | An empty where the helmet goes. Scale 1 = standard size | Helmet center |
  | `Hips…` (optional) | Anything that stays with the hips when the body bends, like a skirt or a tail (`HipsTail`, `HipsSkirt`) | Anywhere |

  Left is the character's own left (+Y in Blender when facing +X). Everything else, such as the
  torso, hair, nose or a shell, bends forward at the waist with the upper body.
- **Knees and elbows:** model the legs and arms hanging straight down, and split each one at the
  joint. Round off both ends where they meet and let them overlap a little, so no gap opens when
  the joint bends. If you leave out the shins or forearms, the whole leg or arm goes in `LegL`,
  `ArmL` and so on, and swings in one piece.
- **Face mask:** the helmet comes with a face mask. If its bars would touch or go inside the model
  (a big nose or muzzle, say), the game leaves the mask off and keeps the helmet.
- **Modifiers:** in the export settings, open **Data > Mesh** and tick **Apply Modifiers**. Without it, a shape made with
  a Subdivision Surface modifier arrives as a plain box.
- **Origins matter:** the game turns each of these parts around its object's origin. In Blender, set
  it with **Object > Set Origin > Origin to 3D Cursor** after snapping the cursor to the joint.
- **Rigid parts only:** the game moves whole objects, so use separate objects, not an armature or
  skinned mesh. Modifiers are fine if they are applied on export.
- **Colors:** material base colors and image textures are kept. Shading is switched to the game's
  cartoon (toon) style. Don't model a helmet: the game adds one in the team's color.

If a file is missing or fails to load, the game logs a warning in the browser console and uses
the built-in model.
