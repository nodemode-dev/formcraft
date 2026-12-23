use std::collections::BTreeMap;

use form3d_export::{Character, Surface};
use frg_core::Mesh;
use frg_look::{color, regions::evaluate_all, Anchor, Anchors, Modifiers, Pigment, Role};
use frg_motion::NameMap;
use glam::Vec3;
use serde_json::{json, Value};

use crate::library::BaseLayer;
use crate::marks::Marks;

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
    Dial { id: "lips", name: "Lips", low: "Bare", high: "Rosy", hint: "How far the lips stand out from the skin", default: 50.0 },
];

const PRESETS: &[(&str, &str, [f32; 7])] = &[
    ("porcelain", "Porcelain", [8.0, 45.0, 40.0, 5.0, 0.0, 35.0, 50.0]),
    ("fair", "Fair", [20.0, 60.0, 45.0, 15.0, 35.0, 35.0, 50.0]),
    ("light", "Light", [32.0, 60.0, 35.0, 20.0, 0.0, 35.0, 50.0]),
    ("golden", "Golden", [44.0, 90.0, 30.0, 25.0, 0.0, 40.0, 45.0]),
    ("olive", "Olive", [52.0, 45.0, 20.0, 30.0, 0.0, 40.0, 45.0]),
    ("brown", "Brown", [66.0, 70.0, 30.0, 20.0, 0.0, 45.0, 40.0]),
    ("dark", "Dark", [82.0, 60.0, 30.0, 15.0, 0.0, 50.0, 40.0]),
    ("deep", "Deep", [98.0, 45.0, 30.0, 10.0, 0.0, 55.0, 40.0]),
];

pub type Look = BTreeMap<String, f32>;

fn values(look: &Look) -> Result<[f32; 7], String> {
    if let Some(bad) = look.keys().find(|k| !DIALS.iter().any(|d| d.id == **k)) {
        return Err(format!("there is no skin slider called {bad}; the sliders are {}", DIALS.iter().map(|d| d.id).collect::<Vec<_>>().join(", ")));
    }
    let mut out = [0.0; 7];
    for (v, d) in out.iter_mut().zip(DIALS) {
        *v = look.get(d.id).copied().unwrap_or(d.default).clamp(0.0, 100.0) / 100.0;
    }
    Ok(out)
}

fn pigment([tone, warmth, flush, ..]: &[f32; 7]) -> Pigment {
    Pigment { melanin: 0.01 + 0.44 * tone * tone, eumelanin: 1.0 - 0.9 * warmth, epidermis_um: 60.0, hemoglobin: 0.004 + 0.04 * flush, oxygenation: 0.88 }.clamped()
}

fn tint(p: &Pigment) -> [f32; 3] {
    color(p).linear_srgb.map(|v| v.clamp(0.0, 1.0))
}

pub fn hex(linear: [f32; 3]) -> String {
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
    json!({ "sliders": dials, "presets": presets, "hair": crate::hair::dials(), "eyes": crate::eyes::colours(), "faces": crate::gnm::kinds() })
}

/// How much of each point is lip, 0 to 1: inside a bow between the mouth's corners, as high as the lips stand out
/// on the midline.
fn lips(marks: &Marks, positions: &[[f32; 3]]) -> Vec<f32> {
    let at = |name: &str| marks.get(name).copied();
    let (Some(l), Some(r), Some(mid), Some(up), Some(low)) = (at("mouth_l"), at("mouth_r"), at("mouth"), at("lip_upper"), at("lip_lower")) else { return vec![0.0; positions.len()] };
    let half = 0.5 * (l.x - r.x).abs() * 1.04;
    let centre = 0.5 * (l.x + r.x);
    let corner = 0.5 * (l.y + r.y);
    let (rise, fall) = (1.7 * (up.y - mid.y).max(0.002), 1.75 * (mid.y - low.y).max(0.002));
    let back = 0.5 * (l.z + r.z) - 0.012;
    positions
        .iter()
        .map(|p| {
            let x = (p[0] - centre) / half;
            if x.abs() >= 1.0 || p[2] < back {
                return 0.0;
            }
            let line = mid.y + (corner - mid.y) * x * x;
            let y = p[1] - line;
            let bow = 1.0 - x * x;
            let reach = if y >= 0.0 { rise * bow.powf(0.75) * (1.0 - 0.18 * (-(x * x) / 0.012).exp()) } else { fall * bow.powf(0.6) };
            let t = ((reach - y.abs()) / 0.0014).clamp(0.0, 1.0);
            t * t * (3.0 - 2.0 * t)
        })
        .collect()
}

fn anchors(marks: &Marks, character: &Character, map: &NameMap) -> Anchors {
    let at = |name: &str| marks.get(name).copied();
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

pub fn skin(look: &Look, marks: &Marks, character: &Character, map: &NameMap, mesh: &Mesh, shade: Option<&[[f32; 3]]>, layer: Option<&BaseLayer>) -> Result<(Surface, Vec<[f32; 4]>), String> {
    let v = values(look)?;
    let [_, _, flush, sun, freckles, shine, lip] = v;
    let modifiers = Modifiers { flush, joint_redness: 0.2 + 0.5 * flush, sun, patches: freckles, ..Modifiers::default() };
    let points = evaluate_all(&pigment(&v), &modifiers, &anchors(marks, character, map), &mesh.positions, &mesh.normals);
    let mut tints: Vec<[f32; 3]> = points.iter().map(|p| tint(&p.pigment)).collect();
    for (t, k) in tints.iter_mut().zip(lips(marks, &mesh.positions)) {
        let k = k * (0.25 + 0.75 * lip);
        let red = [0.82, 0.38, 0.40];
        *t = [0, 1, 2].map(|c| t[c] * (1.0 + (red[c] - 1.0) * k));
    }
    for (t, s) in tints.iter_mut().zip(shade.unwrap_or_default()) {
        *t = [0, 1, 2].map(|c| t[c] * s[c]);
    }
    if let Some(layer) = layer {
        if layer.on.len() != tints.len() {
            return Err("the base layer does not match its body".into());
        }
        tints.iter_mut().zip(&layer.on).filter(|(_, on)| **on).for_each(|(t, _)| *t = layer.color);
    }
    let mut top = [1e-3f32; 3];
    for t in &tints {
        for (m, c) in top.iter_mut().zip(t) {
            *m = m.max(*c);
        }
    }
    let colors = tints.iter().map(|t| [t[0] / top[0], t[1] / top[1], t[2] / top[2], 1.0]).collect();
    let mut extras = json!({ "formcraft": "skin" });
    if let Some(layer) = layer {
        extras["layer"] = json!([0, 1, 2].map(|c| layer.color[c] / top[c]));
    }
    Ok((Surface { vertex_colors: true, extras, ..Surface::plain("skin", top, 0.72 - 0.45 * shine) }, colors))
}
