use std::collections::BTreeMap;
use std::path::Path;

use form3d_export::hair::card_texture;
use form3d_export::rigged::pack;
use form3d_export::{Character, Part, Surface};
use frg_core::Mesh;
use frg_groom::{fibres_on, replay, scalp_shade, Context, FibreOptions, Fibres, Groom, GroomFile, Head, Pigment};
use frg_motion::NameMap;
use glam::Vec3;
use serde_json::{json, Value};

use crate::library::read;

const WISP_POINTS: usize = 14;
const WISPS: usize = 7_500;
const TEXTURE_WISPS: u32 = 8;
const TEXTURE_STRANDS: u32 = 72;
const LASH_WIDTH: f32 = 2.4;
/// Brows are the hair's own colour, a little darker.
const BROW_TONE: f32 = 0.7;
const BROW_WIDTH: f32 = 1.4;
const BROW_DEPTH: f32 = 0.5;
const BROW_SOFT_M: f32 = 0.0016;

pub struct HairDial {
    pub id: &'static str,
    pub name: &'static str,
    pub low: &'static str,
    pub high: &'static str,
    pub hint: &'static str,
    pub default: f32,
}

pub const DIALS: &[HairDial] = &[
    HairDial { id: "depth", name: "Depth", low: "Blond", high: "Black", hint: "How much melanin the hair holds", default: 62.0 },
    HairDial { id: "red", name: "Red", low: "Ash", high: "Copper", hint: "The share of red pigment", default: 18.0 },
    HairDial { id: "grey", name: "Grey", low: "None", high: "White", hint: "The share of strands without pigment", default: 0.0 },
];

const COPPER: [f32; 3] = [0.62, 0.24, 0.1];

const PRESETS: &[(&str, &str, [f32; 3])] = &[
    ("black", "Black", [96.0, 8.0, 0.0]),
    ("dark_brown", "Dark brown", [76.0, 14.0, 0.0]),
    ("brown", "Brown", [62.0, 18.0, 0.0]),
    ("light_brown", "Light brown", [44.0, 16.0, 0.0]),
    ("blond", "Blond", [24.0, 12.0, 0.0]),
    ("copper", "Copper", [38.0, 90.0, 0.0]),
    ("silver", "Silver", [60.0, 8.0, 80.0]),
];

pub type Tone = BTreeMap<String, f32>;

pub fn values(tone: &Tone) -> Result<[f32; 3], String> {
    if let Some(bad) = tone.keys().find(|k| !DIALS.iter().any(|d| d.id == **k)) {
        return Err(format!("there is no hair slider called {bad}; the sliders are {}", DIALS.iter().map(|d| d.id).collect::<Vec<_>>().join(", ")));
    }
    let mut out = [0.0; 3];
    for (v, d) in out.iter_mut().zip(DIALS) {
        *v = tone.get(d.id).copied().unwrap_or(d.default).clamp(0.0, 100.0) / 100.0;
    }
    Ok(out)
}

fn pigment([depth, red, _]: [f32; 3]) -> Pigment {
    let share = 0.6 * ((red - 0.4) / 0.6).clamp(0.0, 1.0).powf(1.5);
    Pigment { dye: COPPER, dye_amount: share, ..Pigment::new(depth, red) }
}

pub fn dials() -> Value {
    let rows: Vec<Value> = DIALS.iter().map(|d| json!({ "id": d.id, "name": d.name, "low": d.low, "high": d.high, "hint": d.hint, "min": 0, "max": 100, "default": d.default })).collect();
    let presets: Vec<Value> = PRESETS
        .iter()
        .map(|(id, name, v)| {
            let look: BTreeMap<&str, f32> = DIALS.iter().map(|d| d.id).zip(*v).collect();
            let v = v.map(|x| x / 100.0);
            let (hair, grey) = (pigment(v).colour(), frg_groom::GREY);
            let shown = [0, 1, 2].map(|k| (hair[k] + (grey[k] - hair[k]) * v[2]).clamp(0.0, 1.0));
            json!({ "id": id, "name": name, "look": look, "color": crate::look::hex(shown) })
        })
        .collect();
    json!({ "sliders": rows, "presets": presets })
}

pub fn style(pack: &str, folder: &str, id: &str) -> Result<GroomFile, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err(format!("{id} is not a style name"));
    }
    GroomFile::from_bytes(&read(&Path::new(pack).join(folder).join(format!("{id}.fgroom")))?)
}

pub fn grow(pack: &str, id: &str, tone: &Tone, head: &Head) -> Result<Groom, String> {
    let v = values(tone)?;
    let file = style(pack, "hair", id)?;
    let mut recipe = file.recipe.ok_or_else(|| format!("{id} holds no hairstyle"))?;
    recipe.pigment = pigment(v);
    recipe.grey = v[2];
    replay(&recipe.grow(head)?, &file.edits, &Context::of(head))
}

struct Ride {
    head: u16,
    neck: u16,
    chest: u16,
    neck_y: f32,
    chest_y: f32,
}

impl Ride {
    fn new(character: &Character, map: &NameMap) -> Result<Ride, String> {
        let bind = character.bind_world();
        let joint = |slot: &str, last: bool| {
            let chain = map.get(slot)?;
            character.joint(if last { chain.last()? } else { chain.first()? })
        };
        let need = |slot: &str, last: bool| joint(slot, last).ok_or_else(|| format!("this body has no {slot} joint"));
        let (head, neck, chest) = (need("head", false)?, need("neck", false)?, need("spine", true)?);
        let shoulder = joint("upperarm_l", false).map_or(bind[neck].w_axis.y, |j| bind[j].w_axis.y);
        Ok(Ride { head: head as u16, neck: neck as u16, chest: chest as u16, neck_y: 0.5 * (bind[head].w_axis.y + bind[neck].w_axis.y), chest_y: shoulder - 0.02 })
    }

    fn weights(&self, y: f32) -> Vec<(u16, f32)> {
        let smooth = |a: f32, b: f32| {
            let t = ((a - y) / (a - b).max(1e-4)).clamp(0.0, 1.0);
            t * t * (3.0 - 2.0 * t)
        };
        let low = smooth(self.neck_y + 0.03, self.neck_y - 0.03);
        let chest = smooth(self.neck_y - 0.02, self.chest_y);
        let list = [(self.head, 1.0 - low), (self.neck, low * (1.0 - chest)), (self.chest, low * chest)];
        list.into_iter().filter(|e| e.1 > 1e-4).collect()
    }
}

fn station(points: &[[f32; 3]], radius: &[f32], colour: &[[f32; 3]], s: f32) -> (Vec3, f32, Vec3) {
    let x = s * (points.len() - 1) as f32;
    let i = (x.floor() as usize).min(points.len() - 2);
    let t = x - i as f32;
    let mix = |a: [f32; 3], b: [f32; 3]| Vec3::from(a).lerp(Vec3::from(b), t);
    (mix(points[i], points[i + 1]), radius[i] + (radius[i + 1] - radius[i]) * t, mix(colour[i], colour[i + 1]))
}

/// Strands as strips two vertices wide, in pairs from root to tip: the first of a pair at u, the second across the
/// strand. A viewport turns each pair to the camera; anywhere else they lie across the head like hair cards.
#[allow(clippy::too_many_arguments)]
fn strips(name: &str, f: &Fibres, head: &Head, points: usize, widen: f32, wisps: bool, ride: Option<&Ride>, joint: u16) -> (Mesh, Vec<[f32; 4]>) {
    let points = points.min(f.samples).max(2);
    let centre = head.scalp.centre;
    let mut mesh = Mesh { name: name.into(), ..Mesh::default() };
    let mut colours = Vec::new();
    let mut lists = Vec::new();
    for i in (0..f.count()).filter(|i| !f.is_guide[*i]) {
        let r = i * f.samples..(i + 1) * f.samples;
        let line: Vec<(Vec3, f32, Vec3)> = (0..points).map(|k| station(&f.points[r.clone()], &f.radius[r.clone()], &f.colour[r.clone()], k as f32 / (points - 1) as f32)).collect();
        let first = mesh.positions.len() as u32;
        let cell = if wisps { f.id[i].wrapping_mul(2_654_435_761) >> 16 & (TEXTURE_WISPS - 1) } else { 0 };
        let u = if wisps { [cell as f32 / TEXTURE_WISPS as f32, (cell + 1) as f32 / TEXTURE_WISPS as f32] } else { [0.0, 1.0] };
        let root = line[0].1.max(1e-5);
        for (k, (p, radius, c)) in line.iter().enumerate() {
            let along = (line[(k + 1).min(points - 1)].0 - line[k.saturating_sub(1)].0).try_normalize().unwrap_or(Vec3::NEG_Y);
            let out = (*p - centre).try_normalize().unwrap_or(Vec3::Z);
            let side = along.cross(out).try_normalize().unwrap_or(Vec3::X);
            let normal = side.cross(along).try_normalize().unwrap_or(out);
            let half = widen * if wisps { radius.max(0.35 * root) } else { *radius };
            for (sign, at) in [(-1.0, u[0]), (1.0, u[1])] {
                mesh.positions.push((*p + side * (sign * half) + head.origin).to_array());
                mesh.normals.push(normal.to_array());
                mesh.uvs.push([at, k as f32 / (points - 1) as f32]);
                colours.push([c.x, c.y, c.z, 1.0]);
                lists.push(ride.map_or_else(|| vec![(joint, 1.0)], |r| r.weights(p.y + head.origin.y)));
            }
        }
        for k in 0..points as u32 - 1 {
            let (a, b, c, d) = (first + 2 * k, first + 2 * k + 1, first + 2 * k + 2, first + 2 * k + 3);
            mesh.indices.extend([a, b, c, b, d, c]);
        }
    }
    mesh.skin = pack(&lists, 1);
    (mesh, colours)
}

fn surface(name: &str, kind: &str) -> Surface {
    Surface { vertex_colors: true, double_sided: true, extras: json!({ "formcraft": kind }), ..Surface::plain(name, [1.0; 3], 0.5) }
}

/// The skin's colour under the brows, as `scalp_shade` gives it under the hair: a few hundred fine hairs a side do
/// not cover the skin between them.
fn brow_shade(hairs: &[Vec<[f32; 3]>], colour: [f32; 3], origin: Vec3, points: &[[f32; 3]]) -> Vec<[f32; 3]> {
    let marks: Vec<Vec3> = hairs.iter().flat_map(|h| [h.first(), h.get(h.len() / 2)]).flatten().map(|p| Vec3::from(*p) + origin).collect();
    let (lo, hi) = marks.iter().fold((Vec3::MAX, Vec3::MIN), |(a, b), p| (a.min(*p), b.max(*p)));
    points
        .iter()
        .map(|p| {
            let p = Vec3::from(*p);
            if p.cmplt(lo - 0.01).any() || p.cmpgt(hi + 0.01).any() {
                return [1.0; 3];
            }
            let near: f32 = marks.iter().map(|m| (-m.distance_squared(p) / (2.0 * BROW_SOFT_M * BROW_SOFT_M)).exp()).sum();
            let k = BROW_DEPTH * (1.0 - (-near / 3.0).exp());
            colour.map(|c| 1.0 - k * (1.0 - c.clamp(0.0, 1.0)))
        })
        .collect()
}

pub struct Grown {
    pub parts: Vec<(Part, Surface)>,
    pub shade: Option<Vec<[f32; 3]>>,
}

pub struct Wanted<'a> {
    pub pack: &'a str,
    pub hair: &'a str,
    pub brows: &'a str,
    pub lashes: &'a str,
    pub tone: &'a Tone,
}

pub fn hair(want: &Wanted, head: &Head, character: &Character, map: &NameMap, skin: &Mesh) -> Result<Grown, String> {
    let ride = Ride::new(character, map)?;
    let v = values(want.tone)?;
    let mut out = Grown { parts: Vec::new(), shade: None };
    let mut put = |(mesh, colors): (Mesh, Vec<[f32; 4]>), surface: Surface| {
        if !mesh.indices.is_empty() {
            out.parts.push((Part { mesh, colors: Some(colors), ..Part::default() }, surface));
        }
    };
    if !want.hair.is_empty() {
        let groom = grow(want.pack, want.hair, want.tone, head)?;
        let full = fibres_on(&groom, head, &FibreOptions { samples: 2, lod: 0.02, guides: false }).count().max(1) as f32 / 0.02;
        let lod = (WISPS as f32 / full).clamp(0.01, 1.0);
        let f = fibres_on(&groom, head, &FibreOptions { samples: WISP_POINTS, lod, guides: false });
        let mut s = surface("hair", "hair");
        s.texture = Some(card_texture(256, 256, TEXTURE_STRANDS));
        s.alpha_cutoff = Some(0.3);
        put(strips("Hair", &f, head, 22, 1.6, true, Some(&ride), ride.head), s);
        out.shade = Some(scalp_shade(&groom, head, &skin.positions));
    }
    let mut under = Vec::new();
    let grey = frg_groom::GREY;
    let hair_tone = pigment(v).colour();
    let brow_tone = [0, 1, 2].map(|k| BROW_TONE * (hair_tone[k] + (grey[k] - hair_tone[k]) * v[2]).clamp(0.0, 1.0));
    if !want.brows.is_empty() {
        let brow = style(want.pack, "brows", want.brows)?.brow.ok_or_else(|| format!("{} is not a brow style", want.brows))?;
        let mut grown = brow.grow(head)?;
        for (i, c) in grown.colours.iter_mut().enumerate() {
            let vary = 0.85 + 0.3 * (i as f32 * 0.618_034).fract();
            *c = brow_tone.map(|t| t * vary);
        }
        under = brow_shade(&grown.hairs, brow_tone, head.origin, &skin.positions);
        put(strips("Brows", &grown.fibres(), head, 6, BROW_WIDTH, false, None, ride.head), surface("brows", "strand"));
    }
    if !want.lashes.is_empty() {
        let mut lash = style(want.pack, "lashes", want.lashes)?.lash.ok_or_else(|| format!("{} is not a lash style", want.lashes))?;
        lash.pigment = Pigment::new(0.9, 0.05);
        put(strips("Lashes", &lash.grow(head)?.fibres(), head, 6, LASH_WIDTH, false, None, ride.head), surface("lashes", "strand"));
    }
    if !under.is_empty() {
        let shade = out.shade.get_or_insert_with(|| vec![[1.0; 3]; skin.positions.len()]);
        for (s, u) in shade.iter_mut().zip(under) {
            *s = [0, 1, 2].map(|k| s[k] * u[k]);
        }
    }
    Ok(out)
}
