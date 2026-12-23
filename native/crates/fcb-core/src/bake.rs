use std::collections::BTreeSet;

use form3d_export::{Character, GameTable, GlbOptions, Part, Surface};
use frg_body::Pose;
use frg_core::{Document, Mesh, SkinSet};
use glam::{Mat4, Vec3};
use serde_json::{json, Value};

use crate::eyes;
use crate::figure::{self, figure, map_of, Figure};
use crate::garment::{follow, Garment};
use crate::gnm::join;
use crate::hair::{hair, Wanted};
use crate::library::Library;
use crate::look::skin;
use crate::mouth::mouth;
use crate::pose::{locals, strike_solved, Strike};
use crate::spec::{Source, Spec};
use crate::tailor::Cloth;
use crate::worn::{reach, Posed, Runs, Wearer, Worn};

const FULL_POSES: [&str; 5] = ["full_angry", "full_cheerful", "full_relaxed", "full_scared", "full_waving"];
const ROUNDS: usize = 6;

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

/// The poses a garment has to pass: every joint through its reach, and the library's full poses at half and full,
/// both ways round.
fn trials(library: &mut Library, spec: &Spec, character: &Character, poses: &str) -> Result<Vec<Posed>, String> {
    let mut out = reach(character, &map_of(spec)?);
    if poses.is_empty() {
        return Ok(out);
    }
    let binds: Vec<Mat4> = character.joints.iter().map(|j| j.inverse_bind).collect();
    let (skel, _) = figure::skeleton(library, spec)?;
    for id in FULL_POSES {
        for (amount, mirrored) in [(0.5, false), (1.0, false), (0.5, true), (1.0, true)] {
            let strike = Strike { pack: poses.into(), id: id.into(), amount, mirrored, ..Strike::default() };
            let solved = strike_solved(library, &skel, &strike)?;
            let world = character.world(&locals(library, spec, &skel, &solved)?);
            out.push(Posed { name: format!("{id} {}%{}", (amount * 100.0) as u32, if mirrored { " mirrored" } else { "" }), skin: world.iter().zip(&binds).map(|(m, b)| *m * *b).collect() });
        }
    }
    Ok(out)
}

/// Makes a draped garment fit to wear on one body, and says what the skin still came through, pose by pose.
pub fn fit(library: &mut Library, spec: &Spec, glb: &[u8], name: &str, poses: &str) -> Result<(Vec<u8>, Value), String> {
    let doc = figure::bare(library, spec, &spec.sliders)?;
    let body = skin_mesh(&doc)?;
    let character = Character::from_document(&doc)?;
    let mut garment = Garment::from_glb(glb)?;
    garment.worn_on(body)?;
    garment.head.name = name.into();
    garment.head.base = spec.base.clone();
    garment.head.sliders = spec.sliders.clone();
    let wearer = Wearer::new(body, &character, &map_of(spec)?);
    let trials = trials(library, spec, &character, poses)?;
    let mut piece = Worn::new(&wearer, garment.cloth(), garment.hold(|name| character.joint(name)), &[]);
    if let Some((count, runs)) = garment.mask.take() {
        garment.head.hide = if count * 3 == body.indices.len() {
            runs
        } else {
            let cage = library.rigged(spec, 0).ok().and_then(|r| r.document.meshes.first().cloned()).filter(|m| m.indices.len() == count * 3);
            runs.carried(&cage.ok_or("the garment was made on another mesh of this body")?, body)
        };
    }
    let found = piece.fitted(&wearer, &trials, &garment.head.hide, ROUNDS);
    garment.head.clearance = piece.clearance.iter().map(|c| (c * 1e4).round() as u16).collect();
    Ok((garment.to_bytes(), found.told()))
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

/// The same triangles by their numbers once `leave_out` has taken some away.
fn after(hide: &Runs, gone: &[u32]) -> Runs {
    let mut gone = gone.to_vec();
    gone.sort_unstable();
    gone.dedup();
    Runs::of(hide.0.iter().flat_map(|[first, count]| *first..first + count).filter_map(|n| gone.binary_search(&n).err().map(|before| n - before as u32)))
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
        eyes::behind_lids(&made.head(&[])?, shaped.height_m)
    };
    made.eyes = balls.into_iter().map(|b| (b.side, b.mesh)).collect();
    let teeth = library.teeth()?;
    parts.open.extend(mouth(&mut made.character, &teeth, &model, &rig, &shaped.shape, &options, &rest)?);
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
    let layer = if base.source == Source::Meshes { library.base_layer(spec, figure::LEVEL)? } else { None };
    let (surface, colors) = skin(&spec.look, &made.marks, &made.character, &map, &body, parts.shade.as_deref(), layer.as_ref())?;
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
    let mut layers: Vec<Worn> = Vec::new();
    let mut wearer: Option<Wearer> = None;
    for worn in &spec.wear {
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
        let cloth = Cloth { positions: mesh.positions.iter().map(|p| Vec3::from(*p)).collect(), ..garment.cloth() };
        let wearer = wearer.get_or_insert_with(|| Wearer::new(body, character, &map));
        let piece = Worn::new(wearer, cloth, garment.hold(|name| character.joint(name)), &layers);
        let mut hide = garment.head.hide.clone();
        if spec.head == "gnm" && !hide.0.is_empty() {
            hide = hide.carried(skin_mesh(&figure::bare(library, spec, &spec.sliders)?)?, body);
        }
        let far: Vec<u16> = piece.clearance.iter().map(|c| (c * 1e4).round() as u16).collect();
        let extras = json!({ "formcraft": "cloth", "layer": layers.len(), "points": far.len(), "thickness": piece.thick, "clearance": far, "spare": garment.head.spare, "hide": after(&hide, &parts.open) });
        let mesh = Mesh { name: worn.name.clone(), ..piece.mesh() };
        layers.push(piece);
        clothes.push((mesh, Surface { extras, double_sided: true,..Surface::plain(&worn.name, worn.color.unwrap_or(garment.head.color), garment.head.roughness) }));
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
