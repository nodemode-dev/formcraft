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

New character in the Add menu makes an adult body and stands it in front of the camera. The first time, the Characters tab asks you to install the bodies: one download of about 137 MB, checked before it is used and kept in the data folder. Nothing is downloaded until you press Install. Preferences, Library and Files, Character packs shows what is installed, how large it is, where it comes from, and removes it. Characters already in your scenes stay when you remove a pack.

Select the character to see its Character section:

- Base chooses the body it is built from. Momentum Human Rig is the more detailed one and has 72 face shapes. MakeHuman is lighter and has none.
- The 30 sliders sit in five groups: Body, Torso, Legs, Arms, Head and neck. Drag one, or type a number. Height is in centimetres, age in years from 18 to 90, everything else from -100 to 100 with 0 in the middle. Double-click a slider to put it back.
- Reset body puts every slider back. It leaves the skin alone.

The Skin group comes first. Pick one of eight presets, then change tone, undertone, flush, sun, freckles or shine, each from 0 to 100. The colour is worked out from melanin, blood and skin thickness, and cheeks, nose, ears, elbows and knees are a little redder. It is stored per point of the body, so freckles are soft. The Skin swatch in Parts tints the result.

The body changes when you let go of the slider. Pose, motions, parts and attached things stay, and one change is one undo step.

### Clothes and accessories

A new character wears shorts and a T-shirt. The Wearing section lists what it has on, from the skin outwards.

- Put on adds a garment on top: shorts, a T-shirt, a skirt, a dress, or one of your own. The cross takes one off. Each is one undo step.
- Garments follow the body when you change its sliders, and follow every pose and motion. Skin that a garment covers is left out, so it does not poke through. Two loose garments on top of each other can still cross in places.
- Each garment is a part: change its colour, roughness and opacity, or hide it, in the Parts section.
- Fit a garment in FormFabric drafts a T-shirt, skirt or dress for exactly this body, or drapes a garment from a FormFabric project (.ffbrc) on it. FormFabric has to be open on this computer, and it asks you to allow the steps. It needs an empty project: formcraft asks before it replaces one. The finished garment is kept on this computer and is put on at once.
- A garment fits the base it was made on. After a change of base, a garment of yours is left off until you fit it again.
- Add accessory picks a model from the library and fixes it to the chosen bone, with its centre on the bone. Drag it where it belongs, then press Attach in its own section.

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

### Motion library

For characters made in formcraft, the Animations panel has a Motion library at the top. Two idles are always there. The other 471 motions (walking, running, sitting, talking, gestures, picking things up, reactions) are one download of about 81 MB, from the Microsoft Rocketbox Avatar library. Install it there or in Preferences, Library and Files.

Select the character and click a motion. formcraft fits it to that body's proportions and puts it on the character's row in the timeline, where you move, trim, loop and blend it like any clip. Tick In place first to keep a walk on the spot. After a large change of proportions, add the motion again so that feet meet the floor.

## Export a character

Export GLB in the Character section, or Export character as GLB in the File menu for any rigged model, writes one file to the library and offers to save it elsewhere. In it are the skeleton and skin weights, the clothes, the face shapes, the looks set in Parts, and what is attached to its bones. Each clip on the character's row is an animation of its own, and one called Timeline plays the row as you arranged it. Without clips it stands in its pose. Hidden parts and keyframes that move the whole character are left out. With 72 face shapes the file is about 20 MB.

## Send to FormShot

Open FormShot on this computer, then press Send to FormShot in the Character section for this character and what it carries, or Send scene to FormShot in the File menu for everything visible. FormShot asks you to allow the first change. It gets the shapes as posed at the playhead, colours, roughness and base colour pictures, and your current view as its camera. Press it again after a change: the same parts are updated, and materials you changed in FormShot stay as you left them. Lights, the sky, water and splats are not sent. Skin arrives as FormShot's Skin material with subsurface off, because the skin is open under the clothes; raise it there for a character without clothes.

## Attach something to a bone

Select a prop, a light, a picture, another model or a group. Attached to, in the inspector, chooses the character and the bone. Attach keeps the object where it is now and lets it follow that bone through every pose and clip; Detach leaves it where it is. Moving an attached object by hand also detaches it. Put in hand, when you add an object for a character, works as before.

## What the viewport does and does not do

The Scene viewport is made for staging: it loads, shows, poses and picks finished characters. It does not make bodies, hair or clothing itself: bodies are made by formcraft's character engine, which is built on form3d, the 3D library of the Form apps, and arrive in the viewport finished, and it draws hair as cards or tubes, not strand by strand. For a final picture with full skin shading send the character to FormShot.

Agents can do all of this too, see [[Agents-and-MCP]].
