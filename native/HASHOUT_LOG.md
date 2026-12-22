# HASHOUT_LOG · native · formcraft

What the source of the character engine leaves out: why it is built the way it is. Read this before editing `native/`.

## Pin

- form3d is read from `vendor/form3d-<version>`, unpacked by `setup/form3d.py` against `native/form3d.json`. A new version changes that record, the paths in `Cargo.toml` and `FORM3D` in `fcb-core/src/lib.rs`.

## 0.19.0

- `figure.rs`: every base becomes one `Figure` (joints, name map, skin mesh, face marks, eyes) before anything is drawn on it, so skin, hair, clothes and poses are written once. Blender's base meshes use level 1 of the pack; motions and poses are solved on level 0, which has the same joints.
- `marks.rs`: frg-groom's `Head::from_body` needs a form3d body model, which the Blender bodies and a joined GNM head are not. `groom_head` builds the same `Head` from any skinned mesh, its weights and its face marks. The Blender pack gives nose, chin, crown, eyes, brows and mouth corners; `face_marks` finds the rest on the midline profile and the outline, by the rules frg-facesolve uses on its own heads. Body capsules stay empty: only hair dynamics reads them.
- `hair.rs`: a full groom is over 100,000 strands. About 7,500 wisps are written, each a strip two vertices wide with several hairs in its texture, as wide as frg-groom's level of detail makes them so the hair keeps its cover. In a file they lie across the head like hair cards; the window turns each pair of vertices to the camera. Hair above the neck rides the head, long hair passes to the neck and the chest by height, so it stays on the back when the head turns. No dynamics.
- `eyes.rs`: MHR's lids part with `EyeOpening` and its balls sit on the eye joints; MakeHuman has open lids and gets balls behind them; Blender's and GNM's own balls take the drawn eye by direction from their centre.
- `mouth.rs`: MHR's lips part over a mouth bag and its teeth follow the face shapes as morph targets. The Blender bodies have closed lips and no expressions, so they get drawn lips and no teeth.
- `gnm.rs`: identities pass through `adult_identity`; there is no age choice. The joined head's neck takes the weights of the body at the seam and passes to the head joint over 5 cm.
- `shell.rs`: the T-shirt that shipped before was a FormFabric drape at 14 mm whose armhole seams opened. The T-shirt and shorts are now cut from the body's own surface, lifted, smoothed and pushed back out wherever they would touch the skin. They keep the skin's weights, so there is no seam to tear in a pose, and they fit every base and shape. This replaces `shorts.rs`.
- `pose.rs`: a pose comes back as local turns of the bones named as in the made GLB, so the window applies it like any saved pose.
- `dress.rs`: Ellie is a finished file with her own 504 bones. Clothes for her are cut from her body mesh as for the made bodies and appended to a copy of the file; nothing it holds is rewritten. Her arm bones are partly flat in the hierarchy, so a bone without a parent beyond the shoulder counts as arm.
- `mouth.rs`: the mouth's lining carries the face shapes as well. Without them it stayed still and hid the teeth of an open mouth.
- `garment.rs`: the skin kept beside a garment's edge is measured in metres, not in rings of triangles, since the Blender bodies are four times as fine as MHR.
- MHR's pose correctives stay off unless the caller asks. Nothing in this crate asks. When the caller does, `corrected` takes the difference frg-body itself makes in one library pose and carries it back to the rest body; no corrective method is written here.
