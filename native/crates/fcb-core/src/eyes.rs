use form3d_export::Surface;
use frg_body::{BodyModel, Evaluated, Options, Shape};
use frg_core::Mesh;
use frg_facesolve::EyeOpening;
use frg_look::eye::EyeLook;
use frg_look::LookRecord;
use frg_groom::{lids, Head};
use glam::{Mat4, Vec3};
use serde_json::{json, Value};

use crate::look::hex;

const TEXTURE: usize = 256;
const RINGS: usize = 24;
const TURNS: usize = 32;
const RADIUS_M: f32 = 0.0118;
const COVER_M: f32 = 0.0004;
const SET: f32 = 1.05;
const BEHIND_M: f32 = 0.0008;

type Colour = (&'static str, &'static str, [f32; 2], [f32; 2], f32);

const COLOURS: &[Colour] = &[
    ("dark_brown", "Dark brown", [1.0, 0.18], [0.92, 0.3], 1.0),
    ("brown", "Brown", [0.96, 0.4], [0.8, 0.5], 1.0),
    ("hazel", "Hazel", [0.62, 0.52], [0.92, 0.42], 1.0),
    ("green", "Green", [0.34, 0.55], [0.62, 0.5], 1.0),
    ("blue", "Blue", [0.02, 0.62], [0.14, 0.48], 1.1),
    ("grey", "Grey", [0.0, 0.58], [0.1, 0.45], 0.45),
];

pub const DEFAULT: &str = "brown";

pub fn colours() -> Value {
    COLOURS.iter().map(|(id, name, a, _, s)| {
        let c = frg_look::eye::palette(a[0], a[1]);
        let grey = (c[0] + c[1] + c[2]) / 3.0;
        json!({ "id": id, "name": name, "color": hex(c.map(|v| grey + (v - grey) * s.min(1.0))) })
    }).collect()
}

pub struct Ball {
    pub side: usize,
    pub mesh: Mesh,
}

pub fn surface(colour: &str) -> Result<Surface, String> {
    let id = if colour.is_empty() { DEFAULT } else { colour };
    let (_, _, primary, secondary, saturation) = COLOURS.iter().find(|c| c.0 == id).ok_or_else(|| format!("there is no eye colour called {id}; the colours are {}", COLOURS.iter().map(|c| c.0).collect::<Vec<_>>().join(", ")))?;
    let mut eyes = EyeLook { seed: 3, ..EyeLook::default() };
    eyes.iris.primary = *primary;
    eyes.iris.secondary = *secondary;
    eyes.iris.saturation = *saturation;
    eyes.cornea.size = 0.182;
    eyes.sclera.tint = [0.56, 0.52, 0.49];
    eyes.sclera.vascularity = 0.5;
    let mut s = Surface::eye(&LookRecord { eyes, ..LookRecord::default() }, TEXTURE);
    s.extras = json!({ "formcraft": "eye" });
    Ok(s)
}

fn project(mesh: &mut Mesh, centre: Vec3) {
    mesh.uvs = mesh
        .positions
        .iter()
        .map(|p| {
            let d = (Vec3::from(*p) - centre).normalize_or(Vec3::Z);
            let flat = d.truncate().normalize_or_zero();
            let r = d.z.clamp(-1.0, 1.0).acos() / std::f32::consts::PI;
            [(0.5 + flat.x * r).clamp(0.0, 1.0), (0.5 - flat.y * r).clamp(0.0, 1.0)]
        })
        .collect();
}

/// An authored eyeball with the drawn eye laid on it, looking along +z.
pub fn authored(mut mesh: Mesh, side: usize) -> Ball {
    let points = || mesh.positions.iter().map(|p| Vec3::from(*p));
    let (lo, hi) = (points().fold(Vec3::MAX, Vec3::min), points().fold(Vec3::MIN, Vec3::max));
    project(&mut mesh, (lo + hi) / 2.0);
    mesh.skin.clear();
    Ball { side, mesh }
}

fn ball(place: Mat4, radius: f32) -> Mesh {
    let mut out = Mesh::default();
    for i in 0..=RINGS {
        let a = std::f32::consts::PI * i as f32 / RINGS as f32;
        for k in 0..=TURNS {
            let b = std::f32::consts::TAU * k as f32 / TURNS as f32;
            let d = Vec3::new(a.sin() * b.cos(), a.sin() * b.sin(), a.cos());
            out.positions.push(place.transform_point3(d * radius).to_array());
            out.normals.push(place.transform_vector3(d).normalize_or(Vec3::Z).to_array());
            let r = a / std::f32::consts::PI;
            out.uvs.push([0.5 + b.cos() * r, 0.5 - b.sin() * r]);
        }
    }
    let row = TURNS as u32 + 1;
    for i in 0..RINGS as u32 {
        for k in 0..TURNS as u32 {
            let (a, b) = (i * row + k, (i + 1) * row + k);
            out.indices.extend([a, b, a + 1, a + 1, b, b + 1]);
        }
    }
    out
}

/// The eyeballs of an MHR head and the skin triangles that part over them.
pub fn seated(model: &BodyModel, shape: &Shape, options: &Options, rest: &Evaluated) -> Result<(Vec<Ball>, EyeOpening), String> {
    let opening = EyeOpening::find(model, shape, options)?;
    let balls = (0..2).map(|k| Ball { side: k, mesh: ball(opening.ball(rest, k), opening.seats[k].radius) }).collect();
    Ok((balls, opening))
}

/// Eyeballs for a head with open lids and no eyes of its own.
pub fn behind_lids(head: &Head, height_m: f32) -> Vec<Ball> {
    let radius = RADIUS_M * height_m.clamp(1.4, 2.2) / 1.7 + COVER_M;
    (0..2)
        .map(|side| {
            let lids = lids(head, side);
            let mean = |of: &[[f32; 3]]| of.iter().map(|p| Vec3::from(*p)).sum::<Vec3>() / of.len().max(1) as f32;
            let at = if lids.upper.is_empty() || lids.lower.is_empty() {
                Vec3::from(head.anchors.eye[side]) - Vec3::Z * (radius * SET)
            } else {
                let (up, low) = (mean(&lids.upper), mean(&lids.lower));
                let half = 0.5 * (up.y - low.y);
                let mid = 0.5 * (up + low);
                mid - Vec3::Z * ((radius * radius - half * half).max(0.0).sqrt() + BEHIND_M)
            };
            Ball { side, mesh: ball(Mat4::from_translation(head.origin + at), radius) }
        })
        .collect()
}
