# Characters in the Scene studio

A character is a 3D figure with a skeleton that you stage in the [[Manual-Scene]] studio. It is not the same thing as a reference character in the Library, which is a name and a picture for image generation.

Click a character in the scene to see its sections in the inspector on the right.

## Where characters come from

| Source | How |
| --- | --- |
| Mannequins | the Characters tab of the presets panel, always there |
| Starter pack characters | the same tab, after you install the starter pack |
| Generated characters | Make, Character, with your own provider key |
| Files | import a GLB, glTF or FBX into the Library and place it. Characters exported by FormCharacter, FormSculpt and FormRig keep their skin, eyes, teeth, tongue, hair, face shapes and clips |

A file with a humanoid skeleton becomes a character by itself when you place it. formcraft knows the bone names of the Form apps (the game skeleton, MHR and MPFB2), Mixamo and most other naming styles.

A file may give each point of the skin up to eight bones. The viewport uses four per point: the four the Form apps wrote for that purpose when they are in the file, or else the four strongest.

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

## Attach something to a bone

Select a prop, a light, a picture, another model or a group. Attached to, in the inspector, chooses the character and the bone. Attach keeps the object where it is now and lets it follow that bone through every pose and clip; Detach leaves it where it is. Moving an attached object by hand also detaches it. Put in hand, when you add an object for a character, works as before.

## What the viewport does and does not do

The Scene viewport is made for staging: it loads, shows, poses and picks finished characters. It does not make bodies, hair or clothing itself, and it draws hair as cards or tubes, not strand by strand. For a final picture with strand hair and full skin shading use FormShot.

Agents can do all of this too, see [[Agents-and-MCP]].
