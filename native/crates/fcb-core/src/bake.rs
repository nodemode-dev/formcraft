use std::collections::BTreeSet;

use form3d_export::{Character, GameTable, GlbOptions, Part, Surface};
use frg_body::Pose;
use frg_core::{Document, Mesh, SkinSet};
use frg_weights::{transfer_garment, GarmentOptions};
use serde_json::{json, Value};

use crate::eyes;
use crate::figure::{self, figure, map_of, Figure};
use crate::garment::{cull_under, follow, Garment};
use crate::gnm::join;
use crate::hair::{hair, Wanted};
use crate::library::Library;
use crate::look::skin;
use crate::mouth::mouth;
use crate::shell::{shell, Shell};
use crate::spec::{Source, Spec, SHORTS, TEE};

const SHORTS_COLOR: [f32; 3] = [0.045, 0.06, 0.1];
const SHORTS_ROUGHNESS: f32 = 0.85;
const TEE_COLOR: [f32; 3] = [0.74, 0.74, 0.72];
const TEE_ROUGHNESS: f32 = 0.9;

pub struct Baked {
    pub glb: Vec<u8>,
    pub info: Value,
}

fn skin_mesh(doc: &Document) -> Result<&Mesh, String> {
    doc.meshes.first().ok_or_else(|| "the body has no mesh".into())
}

/// The bare body a garment is draped on, as a GLB for another app.
pub fn bare(library: &mut Library, spec: &Spec) -> Result<Vec<u8>, String> {
    let mut character = Character::from_document(&figure::bare(library, spec, &spec.sliders)?)?;
    character.name = "character".into();
    form3d_export::game(&character, &map_of(spec)?, &GameTable::builtin(), &[], &GlbOptions::default())
}

pub fn fit(library: &mut Library, spec: &Spec, glb: &[u8], name: &str) -> Result<Vec<u8>, String> {
    let body = figure::bare(library, spec, &spec.sliders)?;
    let mut garment = Garment::from_glb(glb)?;
    garment.worn_on(skin_mesh(&body)?)?;
    garment.head.name = name.into();
    garment.head.base = spec.base.clone();
    garment.head.sliders = spec.sliders.clone();
    Ok(garment.to_bytes())
}

#[derive(Default)]
struct Parts {
    open: Vec<u32>,
    shade: Option<Vec<[f32; 3]>>,
    drawn: Vec<(Part, Surface)>,
}

fn leave_out(mesh: &mut Mesh, gone: &[u32]) {
    if gone.is_empty() {
        return;
    }
    let gone: BTreeSet<u32> = gone.iter().copied().collect();
    mesh.indices = mesh.indices.as_chunks::<3>().0.iter().enumerate().filter(|(f, _)| !gone.contains(&(*f as u32))).flat_map(|(_, t)| *t).collect();
}

/// The eyes and mouth of the head, or GNM's head in place of the body's own.
fn features(library: &mut Library, spec: &Spec, mut made: Figure, parts: &mut Parts) -> Result<Figure, String> {
    if spec.base()?.source == Source::Meshes {
        if spec.head == "gnm" {
            return Err("GNM's head goes on the Momentum Human Rig and MakeHuman bodies".into());
        }
        made.eyes = made.eyes.into_iter().map(|(side, mesh)| (side, eyes::authored(mesh, side).mesh)).collect();
        return Ok(made);
    }
    let (model, rig) = library.model(spec)?;
    let shaped = figure::applied(library, spec, &spec.sliders)?;
    let options = figure::options(&shaped, spec);
    let rest = model.evaluate(&shaped.shape, &Pose::default(), &options)?;
    if spec.head == "gnm" {
        let gnm = library.gnm(&spec.gnm)?;
        let head = made.joint("head").ok_or("this body has no head joint")? as u16;
        let joined = join(&gnm, &spec.face, &model, &shaped.shape, &options, &rest, &made.character, head, spec.expressions)?;
        made.character.morph_weights[0] = (!joined.skin.morph_weights.is_empty()).then(|| joined.skin.morph_weights.clone());
        made.character.parts[0].mesh = joined.skin;
        made.eyes = joined.eyes.into_iter().map(|(side, mesh)| (side, eyes::authored(mesh, side).mesh)).collect();
        made.marks = joined.marks;
        made.shapes = joined.shapes;
        parts.drawn.extend(joined.mouth);
        return Ok(made);
    }
    let balls = if rig.has_expressions() {
        let (balls, opening) = eyes::seated(&model, &shaped.shape, &options, &rest)?;
        parts.open.extend(&opening.removed);
        balls
    } else {
        eyes::behind_lids(&made.marks, shaped.height_m)
    };
    made.eyes = balls.into_iter().map(|b| (b.side, b.mesh)).collect();
    let teeth = library.teeth()?;
    parts.open.extend(mouth(&mut made.character, &teeth, &model, &shaped.shape, &options, &rest, rig.has_expressions())?);
    Ok(made)
}

pub fn bake(library: &mut Library, spec: &Spec) -> Result<Baked, String> {
    let base = spec.base()?;
    let made = figure(library, spec)?;
    let map = made.map.clone();
    let mut parts = Parts::default();
    let mut made = features(library, spec, made, &mut parts)?;
    let body = made.character.parts[0].mesh.clone();
    if !spec.groom.is_empty() && !(spec.hair.is_empty() && spec.brows.is_empty() && spec.lashes.is_empty()) {
        let head = made.head(&parts.open)?;
        let want = Wanted { pack: &spec.groom, hair: &spec.hair, brows: &spec.brows, lashes: &spec.lashes, tone: &spec.tone };
        let grown = hair(&want, &head, &made.character, &map, &body)?;
        parts.shade = grown.shade;
        parts.drawn.extend(grown.parts);
    }
    let (surface, colors) = skin(&spec.look, &made.marks, &made.character, &map, &body, parts.shade.as_deref())?;
    let character = &mut made.character;
    character.name = "character".into();
    let surface = character.add_surface(surface);
    character.parts[0].surface = Some(surface);
    character.parts[0].colors = Some(colors);
    leave_out(&mut character.parts[0].mesh, &parts.open);
    for (part, surface) in parts.drawn {
        let surface = character.add_surface(surface);
        character.add_part(Part { surface: Some(surface), ..part });
    }
    if !made.eyes.is_empty() {
        let surface = character.add_surface(eyes::surface(&spec.eyes)?);
        for (side, mesh) in std::mem::take(&mut made.eyes) {
            let slot = ["eye_l", "eye_r"][side];
            let joint = map.get(slot).and_then(|c| character.joint(c.first()?)).or(map.get("head").and_then(|c| character.joint(c.first()?))).ok_or("this body has no head joint")? as u16;
            let count = mesh.positions.len();
            let skin = vec![SkinSet { joints: vec![[joint, 0, 0, 0]; count], weights: vec![[1.0, 0.0, 0.0, 0.0]; count] }];
            let name = ["Eye left", "Eye right"][side].into();
            character.add_part(Part { mesh: Mesh { name, skin, ..mesh }, surface: Some(surface), ..Part::default() });
        }
    }
    let body = &body;
    let mut clothes: Vec<(Mesh, Surface)> = Vec::new();
    for worn in &spec.wear {
        let cut = match worn.path.as_str() {
            SHORTS => Some((Shell::Shorts, SHORTS_COLOR, SHORTS_ROUGHNESS)),
            TEE => Some((Shell::Tee, TEE_COLOR, TEE_ROUGHNESS)),
            _ => None,
        };
        let (mut mesh, color, roughness) = if let Some((kind, color, roughness)) = cut {
            (shell(kind, body, character, &map, &made.marks)?, color, roughness)
        } else {
            let garment = library.garment(&worn.path)?;
            if garment.head.base != spec.base {
                return Err(format!("{} was fitted to another body base; fit it again", worn.name));
            }
            let mut mesh = garment.mesh();
            if garment.head.sliders != spec.sliders {
                let before = figure::bare(library, spec, &garment.head.sliders)?;
                let now = figure::bare(library, spec, &spec.sliders)?;
                follow(&mut mesh, skin_mesh(&before)?, skin_mesh(&now)?)?;
            }
            transfer_garment(body, &mut mesh, &GarmentOptions::default()).map_err(|e| e.message)?;
            (mesh, garment.head.color, garment.head.roughness)
        };
        mesh.name = worn.name.clone();
        clothes.push((mesh, Surface { double_sided: true, ..Surface::plain(&worn.name, color, roughness) }));
    }
    for outer in 0..clothes.len() {
        let (under, rest) = clothes.split_at_mut(outer);
        for (mesh, _) in under {
            cull_under(mesh, &rest[0].0);
        }
        cull_under(&mut character.parts[0].mesh, &rest[0].0);
    }
    for (mesh, surface) in clothes {
        let surface = character.add_surface(surface);
        character.add_part(Part { mesh, surface: Some(surface), ..Part::default() });
    }
    let glb = form3d_export::game(character, &map, &GameTable::builtin(), &[], &GlbOptions::default())?;
    let vertices: usize = character.parts.iter().map(|p| p.mesh.vertex_count()).sum();
    let triangles: usize = character.parts.iter().map(|p| p.mesh.triangle_count()).sum();
    let info = json!({
        "base": base.id, "heightCm": made.height_cm, "ageYears": made.age, "limited": made.limited,
        "vertices": vertices, "triangles": triangles, "shapes": made.shapes, "wear": spec.wear.len(),
    });
    Ok(Baked { glb, info })
}
