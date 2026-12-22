use std::collections::BTreeMap;

use form3d_export::Character;
use frg_basemesh::{Rigged, Role, Style};
use frg_body::{SliderBody, SliderTable, SliderValues};
use frg_core::{Document, Mesh};
use frg_facesolve::FaceInput;
use frg_motion::NameMap;
use frg_pose::Skeleton;
use glam::{Mat3, Vec3};
use serde_json::{json, Value};

use crate::library::Library;
use crate::marks::{face_marks, groom_head, weld, Marks};
use crate::pose::{strike_solved, Strike};
use crate::spec::{Source, Spec};

pub const LEVEL: u32 = 1;

pub struct Figure {
    pub character: Character,
    pub map: NameMap,
    pub marks: Marks,
    pub eyes: Vec<(usize, Mesh)>,
    pub height_cm: f32,
    pub age: f32,
    pub limited: Value,
    pub shapes: usize,
}

fn values(table: &SliderTable, shown: &BTreeMap<String, f32>) -> Result<SliderValues, String> {
    let mut out = SliderValues::default();
    for (key, v) in shown {
        let (id, side) = key.split_once('.').map_or((key.as_str(), None), |(id, side)| (id, Some(side)));
        let def = table.slider(id).ok_or_else(|| format!("there is no body slider called {id}"))?;
        if side.is_some_and(|s| !def.sides || (s != "left" && s != "right")) {
            return Err(format!("{key} is not a side of a body slider"));
        }
        out.values.insert(key.clone(), def.from_display(*v));
    }
    Ok(out)
}

pub fn applied(library: &mut Library, spec: &Spec, sliders: &BTreeMap<String, f32>) -> Result<SliderBody, String> {
    let (model, _) = library.model(spec)?;
    let table = library.table(&spec.bodies)?;
    table.apply(&model, &values(&table, sliders)?)
}

pub fn options(made: &SliderBody, spec: &Spec) -> frg_body::Options {
    made.options().with_correctives(spec.correctives)
}

pub fn map_of(spec: &Spec) -> Result<NameMap, String> {
    let base = spec.base()?;
    NameMap::builtin(base.motion).ok_or_else(|| format!("{} has no joint name map", base.id))
}

/// The bare body of a base at rest, as the garments are fitted to it.
pub fn bare(library: &mut Library, spec: &Spec, sliders: &BTreeMap<String, f32>) -> Result<Document, String> {
    if spec.base()?.source == Source::Meshes {
        let mut doc = library.rigged(spec, LEVEL)?.document.clone();
        doc.meshes.truncate(1);
        return Ok(doc);
    }
    let (model, _) = library.model(spec)?;
    let made = applied(library, spec, sliders)?;
    model.rigged(&made.shape, &options(&made, spec))
}

pub fn figure(library: &mut Library, spec: &Spec) -> Result<Figure, String> {
    if spec.base()?.source == Source::Meshes {
        return authored(library, spec);
    }
    let map = map_of(spec)?;
    let (model, rig) = library.model(spec)?;
    let table = library.table(&spec.bodies)?;
    let made = applied(library, spec, &spec.sliders)?;
    let options = options(&made, spec);
    let mut doc = model.rigged(&made.shape, &options)?;
    let mut shapes = 0;
    if spec.expressions && rig.has_expressions() {
        shapes = rig.write_morphs(&model, &made.shape, &options, &FaceInput::default(), &mut doc)?;
    }
    let seams = model.seam_map();
    if let Some(strike) = spec.strike.as_ref().filter(|_| spec.correctives && model.has_correctives()) {
        let moved = corrected(library, spec, strike, &made)?;
        for (p, (v, _)) in doc.meshes.first_mut().ok_or("the body has no mesh")?.positions.iter_mut().zip(seams) {
            *p = (Vec3::from(*p) + moved[*v as usize]).to_array();
        }
    }
    let skin = doc.meshes.first().ok_or("the body has no mesh")?;
    let marks = rig.landmarks.iter().filter_map(|l| seams.iter().position(|s| s.0 == l.vertex).map(|i| (l.name.clone(), Vec3::from(skin.positions[i])))).collect();
    let limited: BTreeMap<&String, f32> = made.limited.iter().filter_map(|(id, v)| table.slider(id).map(|d| (id, d.to_display(*v)))).collect();
    Ok(Figure { character: Character::from_document(&doc)?, map, marks, eyes: Vec::new(), height_cm: made.height_m * 100.0, age: made.age_years, limited: json!(limited), shapes })
}

/// What frg-body's own pose correction adds to each body vertex in one library pose, carried back to the rest body,
/// so the window's plain skinning shows the corrected shape in that pose.
fn corrected(library: &mut Library, spec: &Spec, strike: &Strike, made: &SliderBody) -> Result<Vec<Vec3>, String> {
    let (model, _) = library.model(spec)?;
    let (skel, _) = skeleton(library, spec)?;
    let solved = strike_solved(library, &skel, strike)?;
    let with = frg_pose::evaluate(&model, &made.shape, &skel, &solved, true)?.body;
    let without = frg_pose::evaluate(&model, &made.shape, &skel, &solved, false)?.body;
    let rest = model.evaluate(&made.shape, &frg_body::Pose::default(), &options(made, spec))?;
    let turn: Vec<Mat3> = without.joints.iter().zip(&rest.joints).map(|(a, b)| Mat3::from_mat4(*a * b.inverse())).collect();
    Ok((0..with.positions.len())
        .map(|v| {
            let moved = Vec3::from(with.positions[v]) - Vec3::from(without.positions[v]);
            let mut mixed = Mat3::ZERO;
            for (j, w) in model.influences_of(v) {
                mixed += turn[j] * w;
            }
            if mixed.determinant().abs() < 1e-3 { Vec3::ZERO } else { mixed.inverse() * moved }
        })
        .collect())
}

fn authored(library: &mut Library, spec: &Spec) -> Result<Figure, String> {
    if !spec.sliders.is_empty() {
        return Err("this base has no body sliders".into());
    }
    let mesh = library.base_mesh(spec)?;
    let rig = library.rigged(spec, LEVEL)?;
    let map = map_of(spec)?;
    let mut character = Character::from_document(&rig.document)?;
    let given: Marks = mesh.markers(None)?.into_iter().map(|m| (m.id, Vec3::from(m.position))).collect();
    let bind = character.bind_world();
    let head = character.joint("head").map(|j| bind[j].w_axis.truncate()).ok_or("this body has no head joint")?;
    let lips = if mesh.style == Style::Realistic { 1.45 } else { 0.92 };
    let marks = face_marks(&weld(&character.parts[0].mesh), head, &given, lips)?;
    let mut eyes = Vec::new();
    for (k, p) in mesh.parts.iter().enumerate().skip(1) {
        if matches!(p.role, Role::Eye | Role::Iris) {
            eyes.push((usize::from(p.side == Some('r')), character.parts[k].mesh.clone()));
        }
    }
    character.parts.truncate(1);
    character.morph_weights.truncate(1);
    Ok(Figure { character, map, marks, eyes, height_cm: mesh.height * 100.0, age: 0.0, limited: json!({}), shapes: 0 })
}

impl Figure {
    pub fn joint(&self, slot: &str) -> Option<usize> {
        self.character.joint(self.map.get(slot)?.first()?)
    }

    /// The head as frg-groom reads it; `open` are the skin triangles left out over the eyes and between the lips.
    pub fn head(&self, open: &[u32]) -> Result<frg_groom::Head, String> {
        let skin = &self.character.parts[0].mesh;
        let welded = weld(skin);
        let neck = self.joint("neck").ok_or("this body has no neck joint")?;
        let head = self.joint("head").ok_or("this body has no head joint")?;
        let mut above = vec![false; self.character.joints.len()];
        for (i, j) in self.character.joints.iter().enumerate() {
            above[i] = i == neck || j.parent.is_some_and(|p| above[p]);
        }
        let mut share = vec![0.0f32; welded.points.len()];
        for (v, w) in welded.of.iter().enumerate() {
            share[*w as usize] = form3d_export::rigged::influences(&skin.skin, v).iter().filter(|(j, _)| above[*j as usize]).map(|e| e.1).sum();
        }
        let seen = weld(&Mesh { indices: skin.indices.as_chunks::<3>().0.iter().enumerate().filter(|(f, _)| !open.contains(&(*f as u32))).flat_map(|(_, t)| *t).collect(), ..skin.clone() });
        groom_head(&welded, &seen.triangles, &share, self.character.bind_world()[head].w_axis.truncate(), &self.marks)
    }
}

/// The skeleton a motion or a library pose is solved on.
pub fn skeleton(library: &mut Library, spec: &Spec) -> Result<(Skeleton, Option<std::sync::Arc<Rigged>>), String> {
    if spec.base()?.source == Source::Meshes {
        let rig = library.rigged(spec, 0)?;
        return Ok((rig.skeleton.clone(), Some(rig)));
    }
    let (model, _) = library.model(spec)?;
    let made = applied(library, spec, &spec.sliders)?;
    let mut skel = Skeleton::from_body(&model, &made.shape, &options(&made, spec))?;
    skel.abduction = made.abduction.into();
    Ok((skel, None))
}
