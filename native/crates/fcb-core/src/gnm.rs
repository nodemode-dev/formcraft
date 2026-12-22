use std::collections::BTreeMap;

use form3d_export::rigged::{influences, pack};
use form3d_export::{Character, Part, Surface};
use frg_body::{BodyModel, Evaluated, Options, Shape};
use frg_core::{Mesh, Morph, SkinSet};
use frg_facesolve::FaceInput;
use frg_gnm::{AttachOptions, GnmHead, GnmModel, GnmMouth, GnmRig, IdentitySampler, Joined, Params, Source, ETHNICITIES, GENDERS, PART_BODY, PART_SKIN};
use frg_mouth::{GumLook, TeethLook, TongueLook};
use glam::Vec3;
use serde::Deserialize;
use serde_json::json;

use crate::marks::Marks;

const BLEND_M: f32 = 0.05;
const STILL_M: f32 = 1e-5;

/// Which GNM face: 0 is the model's mean face, any other seed draws one of a kind (feminine or masculine).
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Face {
    pub seed: u32,
    pub kind: String,
}

pub struct Gnm {
    pub model: GnmModel,
    pub rig: GnmRig,
    mouth: GnmMouth,
}

impl Gnm {
    pub fn new(head: &[u8], openxr: &[u8]) -> Result<Gnm, String> {
        let model = GnmModel::from_bytes(head)?;
        let rig = GnmRig::head(&model, &GnmModel::from_bytes(openxr)?)?;
        let mouth = GnmMouth::new(&model)?;
        Ok(Gnm { model, rig, mouth })
    }

    fn identity(&self, face: &Face) -> Result<Vec<f32>, String> {
        if face.seed == 0 {
            return Ok(Vec::new());
        }
        let kind = if face.kind == "masculine" { GENDERS.iter().find(|g| **g == "male") } else { GENDERS.iter().find(|g| **g == "female") }.ok_or("the head model has no such kind")?;
        let mixed: BTreeMap<String, f32> = ETHNICITIES.iter().enumerate().map(|(k, n)| (n.to_string(), ((face.seed.wrapping_mul(2_654_435_761).rotate_left(k as u32 * 7) & 0xff) as f32 / 255.0).powi(3) + 0.01)).collect();
        let drawn = IdentitySampler::new(&self.model)?.blend(&BTreeMap::from([(kind.to_string(), 1.0)]), &mixed, u64::from(face.seed))?;
        Ok(self.model.adult_identity(&drawn))
    }
}

pub struct Joining {
    pub skin: Mesh,
    pub eyes: Vec<(usize, Mesh)>,
    pub mouth: Vec<(Part, Surface)>,
    pub marks: Marks,
    pub shapes: usize,
}

struct Split {
    vertices: Vec<u32>,
    mesh: Mesh,
}

fn split(joined: &Joined, name: &str, wanted: impl Fn(u8) -> bool) -> Split {
    let mut index = vec![u32::MAX; joined.positions.len()];
    let mut out = Split { vertices: Vec::new(), mesh: Mesh { name: name.into(), ..Mesh::default() } };
    for t in joined.indices.as_chunks::<3>().0 {
        if !t.iter().all(|v| wanted(joined.parts[*v as usize])) {
            continue;
        }
        for v in t {
            if index[*v as usize] == u32::MAX {
                index[*v as usize] = out.vertices.len() as u32;
                out.vertices.push(*v);
                out.mesh.positions.push(joined.positions[*v as usize]);
                out.mesh.normals.push(joined.normals[*v as usize]);
            }
            out.mesh.indices.push(index[*v as usize]);
        }
    }
    out
}

fn rigid(count: usize, joint: u16) -> Vec<SkinSet> {
    vec![SkinSet { joints: vec![[joint, 0, 0, 0]; count], weights: vec![[1.0, 0.0, 0.0, 0.0]; count] }]
}

fn mix(a: &[(u16, f32)], b: &[(u16, f32)], t: f32) -> Vec<(u16, f32)> {
    let mut out: Vec<(u16, f32)> = a.iter().map(|(j, w)| (*j, w * (1.0 - t))).collect();
    for (j, w) in b {
        match out.iter_mut().find(|e| e.0 == *j) {
            Some(e) => e.1 += w * t,
            None => out.push((*j, w * t)),
        }
    }
    out.sort_by(|x, y| y.1.total_cmp(&x.1));
    out
}

#[allow(clippy::too_many_arguments)]
pub fn join(gnm: &Gnm, face: &Face, model: &BodyModel, shape: &Shape, options: &Options, rest: &Evaluated, body: &Character, head: u16, expressions: bool) -> Result<Joining, String> {
    let identity = gnm.identity(face)?;
    let plain = Params { identity: identity.clone(), ..Params::default() };
    let fitted = GnmHead::fit(model, shape, options, &gnm.model, &plain, &AttachOptions::default())?;
    let still = gnm.model.evaluate(&plain)?;
    let joined = fitted.evaluate(rest, &still)?;
    let seams = model.seam_map();
    let mut render = vec![u32::MAX; rest.positions.len()];
    for (k, (v, _)) in seams.iter().enumerate() {
        if render[*v as usize] == u32::MAX {
            render[*v as usize] = k as u32;
        }
    }
    let source = &body.parts[0].mesh;
    let of_body = |v: u32| render.get(v as usize).filter(|r| **r != u32::MAX).map_or_else(|| vec![(head, 1.0)], |r| influences(&source.skin, *r as usize));
    let all = split(&joined, "skin", |p| p == PART_BODY || p == PART_SKIN);
    let weights_of = |v: u32| match joined.sources[v as usize] {
        Source::Body(b) => Some(of_body(b)),
        Source::BodyCut(a, b, t) => Some(mix(&of_body(a), &of_body(b), t)),
        _ => None,
    };
    let seam: Vec<(Vec3, Vec<(u16, f32)>)> = joined.seam.iter().filter_map(|v| weights_of(*v).map(|w| (Vec3::from(joined.positions[*v as usize]), w))).collect();
    let lists: Vec<Vec<(u16, f32)>> = all
        .vertices
        .iter()
        .map(|v| {
            weights_of(*v).unwrap_or_else(|| {
                let p = Vec3::from(joined.positions[*v as usize]);
                let Some((at, near)) = seam.iter().min_by(|a, b| a.0.distance_squared(p).total_cmp(&b.0.distance_squared(p))) else { return vec![(head, 1.0)] };
                let t = (at.distance(p) / BLEND_M).clamp(0.0, 1.0);
                mix(near, &[(head, 1.0)], t * t * (3.0 - 2.0 * t))
            })
        })
        .collect();
    let mut skin = all.mesh;
    skin.skin = pack(&lists, 2);
    let mut parts: Vec<Split> = [2u8, 3, 4, 5, 6].iter().zip(["eye_l", "eye_r", "teeth upper", "teeth lower", "tongue"]).map(|(p, name)| split(&joined, name, |q| q == *p)).collect();
    for p in &mut parts {
        p.mesh.skin = rigid(p.vertices.len(), head);
    }
    let mut shapes = 0;
    if expressions {
        for control in gnm.rig.controls() {
            let input = FaceInput { expression: BTreeMap::from([(control.to_string(), 1.0)]), ..FaceInput::default() };
            let moved = fitted.evaluate(rest, &gnm.model.evaluate(&gnm.rig.params(&identity, &input)?)?)?;
            let delta = |vertices: &[u32]| -> Vec<[f32; 3]> { vertices.iter().map(|v| (Vec3::from(moved.positions[*v as usize]) - Vec3::from(joined.positions[*v as usize])).to_array()).collect() };
            let add = |mesh: &mut Mesh, vertices: &[u32], always: bool| {
                let positions = delta(vertices);
                if always || positions.iter().flatten().any(|v| v.abs() > STILL_M) {
                    mesh.morphs.push(Morph { name: control.to_string(), positions, normals: Vec::new() });
                    mesh.morph_weights.push(0.0);
                }
            };
            add(&mut skin, &all.vertices, true);
            for p in parts.iter_mut().skip(2) {
                add(&mut p.mesh, &p.vertices, false);
            }
            shapes += 1;
        }
    }
    let tints = gnm.mouth.tints(&still.positions, &TeethLook::default(), &GumLook::default(), &TongueLook::default())?;
    let places = [&gnm.mouth.upper.vertices, &gnm.mouth.lower.vertices, &gnm.mouth.tongue.vertices];
    let mut drawn = parts.into_iter();
    let eyes = drawn.by_ref().take(2).enumerate().map(|(k, p)| (k, p.mesh)).collect();
    let mouth = drawn
        .zip(places)
        .zip(tints)
        .map(|((p, order), tint)| {
            let by: BTreeMap<u32, [u8; 4]> = order.iter().copied().zip(tint).collect();
            let colors = p
                .vertices
                .iter()
                .map(|v| {
                    let c = match joined.sources[*v as usize] {
                        Source::Gnm(g) => by.get(&g).copied(),
                        _ => None,
                    }
                    .unwrap_or([200, 120, 115, 255]);
                    [form3d_export::surface::decode(c[0]), form3d_export::surface::decode(c[1]), form3d_export::surface::decode(c[2]), 1.0]
                })
                .collect();
            let surface = Surface::tinted(&p.mesh.name, 0.32, 1.5);
            (Part { mesh: p.mesh, colors: Some(colors), ..Part::default() }, surface)
        })
        .collect();
    let mut at = BTreeMap::new();
    for (k, s) in joined.sources.iter().enumerate() {
        if let Source::Gnm(g) = s {
            at.insert(*g, Vec3::from(joined.positions[k]));
        }
    }
    let marks = gnm.model.markers()?.into_iter().filter_map(|l| at.get(&l.vertex).map(|p| (l.name, *p))).collect();
    Ok(Joining { skin, eyes, mouth, marks, shapes })
}

pub fn kinds() -> serde_json::Value {
    json!([{ "id": "feminine", "name": "Feminine" }, { "id": "masculine", "name": "Masculine" }])
}
