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
- **No clothing made of skin.** The owner ruled out every garment made by offsetting or colouring the body's surface: it cannot be told from a body that changes shape, and it breaks when the body moves. `shell.rs` and `dress.rs`, which cut a T-shirt and shorts from the skin, and `shorts.rs` before them, are gone. A garment is a draped mesh of its own.
- `tailor.rs`: FormFabric's drape arrives as panels that meet along seams with gaps up to about 15 mm. The torn armpits of 0.18.0 came from joining only the rims of different panels, so a sleeve's own underarm seam was never sewn. Any two rim points that are near each other but not neighbours along the rim are joined now, small holes left between stitches are closed, and the neck, cuffs and hems stay open because their loops are longer.
- `settle.rs` is FormFabric's `ffb-shape/src/settle.rs`, taken as it is (NodeAgentc, Inc., Apache-2.0; SHA-256 90e3b5bc when copied): each cloth point nearer the skin than its clearance moves straight out along the skin's normal, one way, in closed form. No masses, velocities or constraints between points, and nothing carried from one pose to the next. A point answers only to the parts of the body that carry it, so a sleeve does not answer to the chest it rests against. `frontend/src/engine/scene/cloth.ts` is the same step for the window.
- `worn.rs`: weights come from the nearest skin that faces the cloth's way, evened out over the cloth and more so where it hangs free. `fitted` runs every joint through its reach and the library's full poses at half and full, both ways round, and raises the clearance where skin comes through, to 16 mm at most. What still comes through is reported, and the engine refuses the garment.
- Skin under a garment is no longer left out. The collision needs that surface, and hiding it would cover up a failure.
- Read before writing this, for counsel: EA's US 12,387,432 B2 claims using an enclosing collider's cell projection as a spatial index; the grid here is a plain one over the body's own triangles. The claims of US 9,679,409, 10,134,181, 10,347,041, 10,529,127 and 11,978,144 could not be read and are not judged here.
- `pose.rs`: a pose comes back as local turns of the bones named as in the made GLB, so the window applies it like any saved pose.
- Ellie is a finished file and is used byte for byte. Her clothes are her own and are shown or hidden in the window.
- `mouth.rs`: the mouth's lining carries the face shapes as well. Without them it stayed still and hid the teeth of an open mouth.
- MHR's pose correctives stay off unless the caller asks. Nothing in this crate asks. When the caller does, `corrected` takes the difference frg-body itself makes in one library pose and carries it back to the rest body; no corrective method is written here.
