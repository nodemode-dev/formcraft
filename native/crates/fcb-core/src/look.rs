use std::collections::BTreeMap;

use form3d_export::{Character, Part, Surface};
use frg_facesolve::FaceRig;
use frg_look::{color, regions::evaluate_all, Anchor, Anchors, Modifiers, Pigment, Role};
use frg_motion::NameMap;
use glam::Vec3;
use serde_json::{json, Value};

struct Dial {
    id: &'static str,
    name: &'static str,
    low: &'static str,
    high: &'static str,
    hint: &'static str,
    default: f32,
}

const DIALS: &[Dial] = &[
    Dial { id: "tone", name: "Tone", low: "Light", high: "Deep", hint: "How much melanin the skin holds", default: 32.0 },
    Dial { id: "warmth", name: "Undertone", low: "Neutral", high: "Golden", hint: "From neutral brown to golden and red", default: 60.0 },
    Dial { id: "flush", name: "Flush", low: "Pale", high: "Ruddy", hint: "Blood under the skin, most on the cheeks, nose, ears and joints", default: 35.0 },
    Dial { id: "sun", name: "Sun", low: "None", high: "Tanned", hint: "Darker where the sun reaches", default: 20.0 },
    Dial { id: "freckles", name: "Freckles", low: "None", high: "Many", hint: "Small darker patches where the sun reaches", default: 0.0 },
    Dial { id: "shine", name: "Shine", low: "Matte", high: "Wet", hint: "How sharp highlights on the skin are", default: 35.0 },
];

const PRESETS: &[(&str, &str, [f32; 6])] = &[
    ("porcelain", "Porcelain", [8.0, 45.0, 40.0, 5.0, 0.0, 35.0]),
    ("fair", "Fair", [20.0, 60.0, 45.0, 15.0, 35.0, 35.0]),
    ("light", "Light", [32.0, 60.0, 35.0, 20.0, 0.0, 35.0]),
    ("golden", "Golden", [44.0, 90.0, 30.0, 25.0, 0.0, 40.0]),
    ("olive", "Olive", [52.0, 45.0, 20.0, 30.0, 0.0, 40.0]),
    ("brown", "Brown", [66.0, 70.0, 30.0, 20.0, 0.0, 45.0]),
    ("dark", "Dark", [82.0, 60.0, 30.0, 15.0, 0.0, 50.0]),
    ("deep", "Deep", [98.0, 45.0, 30.0, 10.0, 0.0, 55.0]),
];

pub type Look = BTreeMap<String, f32>;

fn values(look: &Look) -> Result<[f32; 6], String> {
    if let Some(bad) = look.keys().find(|k| !DIALS.iter().any(|d| d.id == **k)) {
        return Err(format!("there is no skin slider called {bad}; the sliders are {}", DIALS.iter().map(|d| d.id).collect::<Vec<_>>().join(", ")));
    }
    let mut out = [0.0; 6];
    for (v, d) in out.iter_mut().zip(DIALS) {
        *v = look.get(d.id).copied().unwrap_or(d.default).clamp(0.0, 100.0) / 100.0;
    }
    Ok(out)
}

fn pigment([tone, warmth, flush, ..]: &[f32; 6]) -> Pigment {
    Pigment { melanin: 0.01 + 0.44 * tone * tone, eumelanin: 1.0 - 0.9 * warmth, epidermis_um: 60.0, hemoglobin: 0.004 + 0.04 * flush, oxygenation: 0.88 }.clamped()
}

fn tint(p: &Pigment) -> [f32; 3] {
    color(p).linear_srgb.map(|v| v.clamp(0.0, 1.0))
}

fn hex(linear: [f32; 3]) -> String {
    let byte = |v: f32| {
        let s = if v <= 0.003_130_8 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 };
        (s.clamp(0.0, 1.0) * 255.0).round() as u8
    };
    format!("#{:02x}{:02x}{:02x}", byte(linear[0]), byte(linear[1]), byte(linear[2]))
}

pub fn looks() -> Value {
    let dials: Vec<Value> = DIALS.iter().map(|d| json!({ "id": d.id, "name": d.name, "low": d.low, "high": d.high, "hint": d.hint, "min": 0, "max": 100, "default": d.default })).collect();
    let presets: Vec<Value> = PRESETS
        .iter()
        .map(|(id, name, v)| {
            let look: BTreeMap<&str, f32> = DIALS.iter().map(|d| d.id).zip(*v).collect();
            json!({ "id": id, "name": name, "look": look, "color": hex(tint(&pigment(&v.map(|x| x / 100.0)))) })
        })
        .collect();
    json!({ "sliders": dials, "presets": presets })
}

fn anchors(rig: &FaceRig, positions: &[[f32; 3]], character: &Character, map: &NameMap) -> Anchors {
    let at = |name: &str| rig.landmarks.iter().find(|l| l.name == name).and_then(|l| positions.get(l.vertex as usize)).map(|p| Vec3::from(*p));
    let unit = at("eye_l").zip(at("eye_r")).map_or(0.065, |(l, r)| l.distance(r));
    let mut out = Anchors::default();
    let mut add = |role: Role, p: Option<Vec3>, radius: f32| {
        if let Some(p) = p {
            out.anchors.push(Anchor { role, position: p.to_array(), radius });
        }
    };
    let bind = character.bind_world();
    let joint = |slot: String| map.get(&slot).and_then(|chain| character.joint(chain.first()?)).map(|j| bind[j].w_axis.truncate());
    for side in ["l", "r"] {
        add(Role::Cheek, at(&format!("cheek_{side}")), unit * 0.55);
        add(Role::UnderEye, at(&format!("eye_{side}")).map(|p| p - Vec3::Y * unit * 0.25), unit * 0.25);
        add(Role::Ear, at(&format!("ear_{side}")), unit * 0.5);
        add(Role::Elbow, joint(format!("lowerarm_{side}")), 0.07);
        add(Role::Knee, joint(format!("shin_{side}")), 0.09);
        add(Role::Knuckles, joint(format!("middle_{side}")), 0.045);
    }
    add(Role::Nose, at("nose_tip"), unit * 0.35);
    add(Role::Forehead, at("forehead"), unit * 0.7);
    add(Role::Chin, at("chin"), unit * 0.4);
    add(Role::UpperLip, at("lip_upper"), unit * 0.25);
    out
}

pub fn skin(look: &Look, rig: &FaceRig, character: &Character, map: &NameMap, body: &Part) -> Result<(Surface, Vec<[f32; 4]>), String> {
    let v = values(look)?;
    let [_, _, flush, sun, freckles, shine] = v;
    let modifiers = Modifiers { flush, joint_redness: 0.2 + 0.5 * flush, sun, patches: freckles, ..Modifiers::default() };
    let mesh = &body.mesh;
    let points = evaluate_all(&pigment(&v), &modifiers, &anchors(rig, &mesh.positions, character, map), &mesh.positions, &mesh.normals);
    let tints: Vec<[f32; 3]> = points.iter().map(|p| tint(&p.pigment)).collect();
    let mut top = [1e-3f32; 3];
    for t in &tints {
        for (m, c) in top.iter_mut().zip(t) {
            *m = m.max(*c);
        }
    }
    let colors = tints.iter().map(|t| [t[0] / top[0], t[1] / top[1], t[2] / top[2], 1.0]).collect();
    Ok((Surface { vertex_colors: true, ..Surface::plain("skin", top, 0.72 - 0.45 * shine) }, colors))
}
