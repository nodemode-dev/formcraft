# Characters in the Scene studio

A character is a 3D figure with a skeleton that you stage in the [[Manual-Scene]] studio. It is not the same thing as a reference character in the Library, which is a name and a picture for image generation.

Click a character in the scene to see its sections in the inspector on the right.

## Where characters come from

| Source | How |
| --- | --- |
| Bodies you shape | Add, New character, or the Characters tab of the presets panel |
| Mannequins | the Characters tab of the presets panel, always there |
| Starter pack characters | the same tab, after you install the starter pack |
| Generated characters | Make, Character, with your own provider key |
| Files | import a GLB, glTF or FBX into the Library and place it. Characters exported by FormCharacter, FormSculpt and FormRig keep their skin, eyes, teeth, tongue, hair, face shapes and clips |

A file with a humanoid skeleton becomes a character by itself when you place it. formcraft knows the bone names of the Form apps (the game skeleton, MHR and MPFB2), Mixamo and most other naming styles.

A file may give each point of the skin up to eight bones. The viewport uses four per point: the four the Form apps wrote for that purpose when they are in the file, or else the four strongest.

## Make and shape a character

New character in the Add menu makes an adult body, stands it in front of the camera and moves the view so that the person fills most of its height. When you open Poses or Animations and the panel would cover the character, the view makes room beside it; a pose with raised arms is framed again when it no longer fits. The first time, the Characters tab asks you to install its pack, which also brings the hair library. A pack is checked before it is used and kept in the data folder. Nothing is downloaded until you press Install. Click the card of another base to see the pack it needs. Preferences, Library and Files, Character packs shows what is installed, how large it is, whom to credit, the licence, and removes it. Characters already in your scenes stay when you remove a pack.

| Base | What it is | Sliders | Face shapes |
| --- | --- | --- | --- |
| Blender realistic female, male | sculpted adult bodies by Blender Studio; the female one is the default | no | no |
| Blender stylized female, male | the same in a cartoon style | no | no |
| Momentum Human Rig | a detailed adjustable body | 30 | 72 |
| MakeHuman | a lighter adjustable body | 30 | no, or 66 with the GNM head |
| Ellie | the character from Blender Studio's film Sprite Fright, finished, with her own clothes and 39 clips | no | yes |

Select the character to see its Character section:

- Base chooses the body it is built from. The clothes stay on when all of them fit the new base; otherwise that base's own outfit goes on.
- Head, on the two adjustable bodies, swaps the head for GNM, Google's head model. Another face picks one of its adult faces at random; its number brings the same one back.
- Hair has 24 hairstyles, 12 brow and 8 lash styles, drawn as strands, and one colour for all of them: pick a swatch, or set depth, red and grey. For this base is the style that suits the body. Ellie has a ponytail and short hair.
- Eyes has six colours.
- On the adjustable bodies, the 30 sliders sit in five groups: Body, Torso, Legs, Arms, Head and neck. Drag one, or type a number. Height is in centimetres, age in years from 18 to 90, everything else from -100 to 100 with 0 in the middle. Double-click a slider to put it back.
- Reset body puts every slider back. It leaves the skin alone.

In the Skin group, pick one of eight presets, then change tone, undertone, flush, sun, freckles, shine or lips, each from 0 to 100. The colour is worked out from melanin, blood and skin thickness, and cheeks, nose, ears, elbows and knees are a little redder. It is stored per point of the body, so freckles are soft. The Skin swatch in Parts tints the result.

The body changes when you let go of the slider. Pose, motions, parts and attached things stay, and one change is one undo step.

### Clothes and accessories

A new character starts dressed on every base that has a full set of garments. The Wearing section lists what it has on, from the skin outwards.

- Put on adds a garment on top: a starter garment that fits this base, or one of your own. The cross takes one off. Each is one undo step.
- Garments are cloth of their own, with a thickness. They follow the body when you change its sliders, and in every pose and motion each point of the cloth is kept a few millimetres off the skin.
- A garment is offered only for the bases on which it was tried in many poses without the body coming through.
- Ellie wears her own clothes over a bodysuit that belongs to her body. The eye beside each one takes it off or puts it back on.
- Each garment is a part: change its colour, roughness and opacity, or hide it, in the Parts section.
- Fit a garment in FormFabric drafts a T-shirt, skirt or dress for exactly this body, or drapes a garment from a FormFabric project (.ffbrc) on it. FormFabric has to be open on this computer, and it asks you to allow the steps. It needs an empty project: formcraft asks before it replaces one. formcraft then tries it in a row of poses, gives it more room where the skin comes through, and refuses it with the name of the pose when that is not enough. A garment that passes is kept on this computer and is put on at once.
- A garment fits the base it was made on. After a change of base, a garment of yours is left off until you fit it again.
- Add accessory picks a model from the library and fixes it to the chosen bone, with its centre on the bone. On the Head bone it goes on top of the head, at the head's size. Drag it where it belongs, then press Attach in its own section.

Characters that came as a file have no Character section: shape them in the app that made them.

Making and shaping needs formcraft on a computer. On Android the section says so; characters made on a computer open, pose and animate there as well.

## Parts

Models made of more than one mesh have a Parts section: skin, eyes, teeth, hair, garments and so on.

- The eye shows or hides a part.
- The swatch tints it, over the file's own textures.
- Click a name, then use Roughness, Metalness and Opacity below the list.
- Use the file's look puts the chosen part back. Show all brings every hidden part back.

The Material section under it still changes the whole model at once.

## Face shapes

A character file can carry face shapes (blink, smile, jaw and so on). Open Face shapes, find one by name and drag it. Reset clears them all. A clip in the file that moves the face plays over the shapes you set.

## Poses and motions

Pose opens pose mode, where you turn bones with the gizmo, and the pose library with the starter poses and the ones you saved. Add animation opens the motion library. The starter poses and motions are fitted to the proportions of mannequins, starter pack characters and characters from the Form apps.

### Pose library

For characters made in formcraft, Poses starts with 37 poses from Blender Studio's Ellie Pose Library, one small download: full body, hands, face, eyes and mouth. Amount sets how far the pose goes and Mirrored swaps left and right; for hands, choose one hand or both. A hand pose leaves the rest of the pose alone. Face, eyes and mouth are there only when the character has face shapes.

Preferences, Library and Files has one setting for these poses: MHR pose correctives, which smooth the joints of the Momentum Human Rig in a full body pose. It is off, and shows a patent notice before it turns on. A correction belongs to its pose, so it is left out of characters with clips.

### Motion library

For characters made in formcraft, the Animations panel has a Motion library at the top. Two idles are always there. The other 471 motions (walking, running, sitting, talking, gestures, picking things up, reactions) are one download of about 81 MB, from the Microsoft Rocketbox Avatar library. Install it there or in Preferences, Library and Files.

Select the character and click a motion. formcraft fits it to that body's proportions and puts it on the character's row in the timeline, where you move, trim, loop and blend it like any clip. Tick In place first to keep a walk on the spot. After a large change of proportions, add the motion again so that feet meet the floor.

## Export a character

Export GLB in the Character section, or Export character as GLB in the File menu for any rigged model, writes one file to the library and offers to save it elsewhere. In it are the skeleton and skin weights, the clothes, the face shapes, the looks set in Parts, and what is attached to its bones. Each clip on the character's row is an animation of its own, and one called Timeline plays the row as you arranged it. Without clips it stands in its pose. The place of the clothes is worked out for these clips and this pose and stored in the file; with another motion, in another program, skin can come through. Hidden parts and keyframes that move the whole character are left out. With 72 face shapes the file is about 20 MB.

## Send to FormShot

Open FormShot on this computer, then press Send to FormShot in the Character section for this character and what it carries, or Send scene to FormShot in the File menu for everything visible. FormShot asks you to allow the first change. It gets the shapes as posed at the playhead, colours, roughness and base colour pictures, and your current view as its camera. Press it again after a change: the same parts are updated, and materials you changed in FormShot stay as you left them. Lights, the sky, water and splats are not sent. Skin arrives as FormShot's Skin material with subsurface off, because the body mesh is open at the eyes and mouth; raise it there if you like.

## Base meshes

The Base meshes tab of the presets panel holds Blender Studio's separate sculpting meshes: heads, a skull, a skeleton, hands, feet, eyes and jaws. They are ordinary objects. The generic head has nine shapes under Shapes, two of them child heads: these stand alone and are never joined to a body.

## Attach something to a bone

Select a prop, a light, a picture, another model or a group. Attached to, in the inspector, chooses the character and the bone. Attach keeps the object where it is now and lets it follow that bone through every pose and clip; Detach leaves it where it is. Moving an attached object by hand also detaches it. Put in hand, when you add an object for a character, works as before.

## What the viewport does and does not do

The Scene viewport is made for staging: it loads, shows, poses and picks finished characters. It does not make bodies, hair or clothing itself: bodies are made by formcraft's character engine, which is built on form3d, the 3D library of the Form apps, and arrive in the viewport finished. It keeps the clothes outside the body as it moves, and draws hair as several thousand thin ribbons that turn to the camera. For a final picture with full skin shading send the character to FormShot.

Agents can do all of this too, see [[Agents-and-MCP]].
