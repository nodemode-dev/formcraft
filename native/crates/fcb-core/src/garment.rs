use std::collections::{BTreeMap, HashMap, HashSet};

use form3d_export::glb::split;
use frg_attach::{Attachment, Context};
use frg_core::Mesh;
use glam::{Mat4, Vec3};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::settle::{ARM, FORE};
use crate::tailor::{Cloth, THICK_M};
use crate::worn::{Hold, Runs, CLEAR_M};

const MAGIC: &[u8; 8] = b"FCGARM1\0";
const MAX_POINTS: usize = 200_000;
const FAR_M: f32 = 0.12;
const SLAB_M: f32 = 0.12;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Head {
    pub name: String,
    pub base: String,
    pub sliders: BTreeMap<String, f32>,
    pub color: [f32; 3],
    pub roughness: f32,
    /// How far each point keeps from the skin, in tenths of a millimetre.
    #[serde(default)]
    pub clearance: Vec<u16>,
    /// The skin that is not drawn while it is worn, by triangle of the base's own mesh here.
    #[serde(default)]
    pub hide: Runs,
    /// The joints its own weights name, when it came with weights.
    #[serde(default)]
    pub bound: Vec<String>,
    /// Parts of the body none of its points answer to: the arms, when it has no sleeves.
    #[serde(default)]
    pub spare: u16,
    /// How far apart its two layers are, when it came finished.
    #[serde(default)]
    pub thick: Option<f32>,
    /// The triangles of its cloth that have a side toward the skin, when not all of them do.
    #[serde(default)]
    pub facing: Option<Runs>,
    points: usize,
    corners: usize,
}

#[derive(Clone, Debug, Default)]
pub struct Garment {
    pub head: Head,
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub uvs: Vec<[f32; 2]>,
    pub indices: Vec<u32>,
    /// Four of `head.bound` for each point, then their shares of 65535.
    pub held: Vec<[u16; 8]>,
    /// As FormFabric gives it: the triangles to hide, and how many the body has that they count.
    pub mask: Option<(usize, Runs)>,
}

fn floats<const N: usize>(json: &Value, bin: &[u8], index: &Value) -> Result<Vec<[f32; N]>, String> {
    let acc = index.as_u64().and_then(|i| json["accessors"].get(i as usize)).ok_or("the garment file misses vertex data")?;
    let kind = ["SCALAR", "VEC2", "VEC3", "VEC4"][N - 1];
    if acc["type"] != kind || acc["componentType"] != 5126 || !acc["sparse"].is_null() {
        return Err("the garment file stores its vertices in a way formcraft does not read".into());
    }
    let (start, stride, count) = place(json, acc, N * 4)?;
    if count > MAX_POINTS {
        return Err(format!("the garment has more than {MAX_POINTS} points"));
    }
    let mut out = Vec::with_capacity(count);
    for i in 0..count {
        let at = start + i * stride;
        let row = bin.get(at..at + N * 4).ok_or("the garment file is cut short")?;
        let mut v = [0.0f32; N];
        for (c, b) in v.iter_mut().zip(row.as_chunks::<4>().0) {
            *c = f32::from_le_bytes(*b);
            if !c.is_finite() {
                return Err("the garment file holds a number that is not finite".into());
            }
        }
        out.push(v);
    }
    Ok(out)
}

fn place(json: &Value, acc: &Value, size: usize) -> Result<(usize, usize, usize), String> {
    let view = acc["bufferView"].as_u64().and_then(|i| json["bufferViews"].get(i as usize)).ok_or("the garment file misses a buffer view")?;
    let start = view["byteOffset"].as_u64().unwrap_or(0) + acc["byteOffset"].as_u64().unwrap_or(0);
    let stride = view["byteStride"].as_u64().unwrap_or(size as u64).max(1);
    Ok((start as usize, stride as usize, acc["count"].as_u64().unwrap_or(0) as usize))
}

fn corners(json: &Value, bin: &[u8], index: &Value) -> Result<Vec<u32>, String> {
    let acc = index.as_u64().and_then(|i| json["accessors"].get(i as usize)).ok_or("the garment file misses its triangles")?;
    let size = match acc["componentType"].as_u64() {
        Some(5125) => 4,
        Some(5123) => 2,
        Some(5121) => 1,
        _ => return Err("the garment file stores its triangles in a way formcraft does not read".into()),
    };
    let (start, stride, count) = place(json, acc, size)?;
    if count > MAX_POINTS * 6 {
        return Err("the garment has too many triangles".into());
    }
    (0..count)
        .map(|i| {
            let at = start + i * stride;
            let b = bin.get(at..at + size).ok_or("the garment file is cut short")?;
            Ok(b.iter().rev().fold(0u32, |n, x| (n << 8) | *x as u32))
        })
        .collect::<Result<Vec<u32>, &str>>()
        .map_err(String::from)
}

/// The weights a garment came with: the joints by name, and for each point four of them with their shares.
fn weights(json: &Value, bin: &[u8], attributes: &Value) -> Result<(Vec<String>, Vec<[u16; 8]>), String> {
    let bad = "the garment file stores its weights in a way formcraft does not read";
    let node = json["nodes"].as_array().into_iter().flatten().find(|n| n["mesh"] == 0 && !n["skin"].is_null());
    let skin = node.and_then(|n| n["skin"].as_u64()).and_then(|i| json["skins"].get(i as usize)).ok_or(bad)?;
    let named = |i: &Value| i.as_u64().and_then(|i| json["nodes"].get(i as usize)).and_then(|n| n["name"].as_str()).map(String::from);
    let names = skin["joints"].as_array().into_iter().flatten().map(named).collect::<Option<Vec<_>>>().ok_or(bad)?;
    let shares = floats::<4>(json, bin, &attributes["WEIGHTS_0"])?;
    let acc = attributes["JOINTS_0"].as_u64().and_then(|i| json["accessors"].get(i as usize)).ok_or(bad)?;
    let size = match acc["componentType"].as_u64() {
        Some(5123) => 2,
        Some(5121) => 1,
        _ => return Err(bad.into()),
    };
    let (start, stride, count) = place(json, acc, size * 4)?;
    if acc["type"] != "VEC4" || count != shares.len() {
        return Err(bad.into());
    }
    let mut held = Vec::with_capacity(count);
    for (i, share) in shares.iter().enumerate() {
        let row = bin.get(start + i * stride..start + i * stride + size * 4).ok_or("the garment file is cut short")?;
        let mut out = [0u16; 8];
        for k in 0..4 {
            out[k] = row[k * size..(k + 1) * size].iter().rev().fold(0, |n, b| (n << 8) | u16::from(*b));
            out[k + 4] = (share[k].clamp(0.0, 1.0) * 65535.0).round() as u16;
        }
        if out[..4].iter().any(|j| *j as usize >= names.len()) {
            return Err(bad.into());
        }
        held.push(out);
    }
    Ok((names, held))
}

impl Garment {
    pub fn from_glb(bytes: &[u8]) -> Result<Garment, String> {
        let (json, bin) = split(bytes)?;
        let mut out = Garment::default();
        let mut paint = None;
        let mut kept: Option<Vec<[f32; 1]>> = None;
        for prim in json["meshes"].as_array().into_iter().flatten().flat_map(|m| m["primitives"].as_array().into_iter().flatten()) {
            let points = floats::<3>(&json, bin, &prim["attributes"]["POSITION"])?;
            let uvs = if prim["attributes"]["TEXCOORD_0"].is_null() { vec![[0.0; 2]; points.len()] } else { floats::<2>(&json, bin, &prim["attributes"]["TEXCOORD_0"])? };
            let first = out.positions.len() as u32;
            let tris = if prim["indices"].is_null() { (0..points.len() as u32).collect() } else { corners(&json, bin, &prim["indices"])? };
            if uvs.len() != points.len() || tris.len() % 3 != 0 || tris.iter().any(|i| *i as usize >= points.len()) {
                return Err("the garment file does not hold together".into());
            }
            if out.positions.len() + points.len() > MAX_POINTS {
                return Err(format!("the garment has more than {MAX_POINTS} points"));
            }
            if first == 0 && !prim["attributes"]["_CLEARANCE"].is_null() {
                kept = Some(floats::<1>(&json, bin, &prim["attributes"]["_CLEARANCE"])?);
                if !prim["attributes"]["JOINTS_0"].is_null() {
                    (out.head.bound, out.held) = weights(&json, bin, &prim["attributes"])?;
                }
                if !prim["attributes"]["_PARTS"].is_null() {
                    let used = floats::<1>(&json, bin, &prim["attributes"]["_PARTS"])?.iter().fold(0, |m, p| m | p[0] as u16);
                    out.head.spare = (ARM[0] | ARM[1] | FORE[0] | FORE[1]) & !used;
                }
            }
            out.positions.extend(points);
            out.uvs.extend(uvs);
            out.indices.extend(tris.iter().map(|i| i + first));
            paint = paint.or_else(|| prim["material"].as_u64().and_then(|i| json["materials"].get(i as usize)));
        }
        if out.indices.is_empty() {
            return Err("the garment file holds no cloth".into());
        }
        let pbr = paint.map(|m| &m["pbrMetallicRoughness"]).cloned().unwrap_or_default();
        let shade = |i: usize| pbr["baseColorFactor"][i].as_f64().unwrap_or(0.8) as f32;
        out.head.color = [shade(0), shade(1), shade(2)];
        out.head.roughness = pbr["roughnessFactor"].as_f64().unwrap_or(0.9) as f32;
        let hide = &json["meshes"][0]["extras"]["hide_skin"];
        if let (Some(count), Ok(mut runs)) = (hide["base_triangles"].as_u64(), serde_json::from_value::<Runs>(hide["runs"].clone())) {
            runs.0.sort_unstable();
            out.mask = Some((count as usize, runs));
        }
        if let Some(kept) = kept.filter(|k| k.len() == out.positions.len() && k.len() % 2 == 0) {
            out.finished(&kept);
            return Ok(out);
        }
        out.head.bound.clear();
        out.held.clear();
        let raw = Cloth { positions: out.positions.iter().map(|p| Vec3::from(*p)).collect(), uvs: std::mem::take(&mut out.uvs), faces: out.indices.as_chunks::<3>().0.to_vec() };
        let cloth = raw.tailored();
        out.normals = cloth.normals().into_iter().map(|n| n.to_array()).collect();
        out.positions = cloth.positions.iter().map(|p| p.to_array()).collect();
        out.indices = cloth.faces.concat();
        out.uvs = cloth.uvs;
        Ok(out)
    }

    /// A garment FormFabric has finished: its layer next to the skin is the first half of the points, facing the
    /// skin, with how far each point keeps from it. The triangles come from the outer layer, which has them all; which
    /// of them the inner layer has too is kept, and the outer layer is made again at the same distance.
    fn finished(&mut self, clearance: &[[f32; 1]]) {
        let n = self.positions.len() / 2;
        let whole = self.indices.as_chunks::<3>().0;
        let faces: Vec<[u32; 3]> = whole.iter().filter(|t| t.iter().all(|v| (*v as usize) >= n)).map(|t| t.map(|v| v - n as u32)).collect();
        let sorted = |t: &[u32; 3]| { let mut t = *t; t.sort_unstable(); t };
        let inner: HashSet<[u32; 3]> = whole.iter().filter(|t| t.iter().all(|v| (*v as usize) < n)).map(sorted).collect();
        self.head.facing = Some(Runs::of((0..faces.len() as u32).filter(|f| inner.contains(&sorted(&faces[*f as usize])))));
        self.head.thick = Some(clearance[n][0] - clearance[0][0]);
        self.positions.truncate(n);
        self.uvs.truncate(n);
        self.held.truncate(n);
        self.head.clearance = clearance[..n].iter().map(|c| (c[0].clamp(0.0, 0.1) * 1e4).round() as u16).collect();
        self.indices = faces.concat();
        self.normals = self.cloth().normals().into_iter().map(|m| m.to_array()).collect();
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        let head = Head { points: self.positions.len(), corners: self.indices.len(), ..self.head.clone() };
        let text = serde_json::to_vec(&head).unwrap_or_default();
        let mut out = MAGIC.to_vec();
        out.extend((text.len() as u32).to_le_bytes());
        out.extend(text);
        for v in self.positions.iter().chain(&self.normals).flatten().chain(self.uvs.iter().flatten()) {
            out.extend(v.to_le_bytes());
        }
        for i in &self.indices {
            out.extend(i.to_le_bytes());
        }
        for v in self.held.iter().flatten() {
            out.extend(v.to_le_bytes());
        }
        out
    }

    /// Its own weights on the joints of a character, if that has every joint they name.
    pub fn weights(&self, joint: impl Fn(&str) -> Option<usize>) -> Option<Vec<Vec<(u16, f32)>>> {
        let to: Vec<u16> = self.head.bound.iter().map(|name| joint(name).map(|j| j as u16)).collect::<Option<_>>()?;
        let row = |h: &[u16; 8]| (0..4).filter(|k| h[k + 4] > 0).map(|k| (to[h[k] as usize], f32::from(h[k + 4]) / 65535.0)).collect();
        (!self.held.is_empty()).then(|| self.held.iter().map(row).collect())
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Garment, String> {
        let bad = || "the garment is damaged; fit it again".to_string();
        if bytes.get(..8) != Some(MAGIC.as_slice()) {
            return Err(bad());
        }
        let size = bytes.get(8..12).and_then(|b| b.try_into().ok()).map(u32::from_le_bytes).ok_or_else(bad)? as usize;
        let head: Head = serde_json::from_slice(bytes.get(12..12 + size).ok_or_else(bad)?).map_err(|_| bad())?;
        let body = &bytes[12 + size..];
        let (n, k) = (head.points, head.corners);
        let bound = if head.bound.is_empty() { 0 } else { n };
        if n > MAX_POINTS || k > MAX_POINTS * 6 || body.len() != n * 32 + k * 4 + bound * 16 {
            return Err(bad());
        }
        let half = |i: usize| u16::from_le_bytes([body[n * 32 + k * 4 + i * 2], body[n * 32 + k * 4 + i * 2 + 1]]);
        let held: Vec<[u16; 8]> = (0..bound).map(|i| std::array::from_fn(|c| half(i * 8 + c))).collect();
        if held.iter().any(|h| h[..4].iter().any(|j| *j as usize >= head.bound.len())) {
            return Err(bad());
        }
        let word = |i: usize| [body[i * 4], body[i * 4 + 1], body[i * 4 + 2], body[i * 4 + 3]];
        let real = |i: usize| f32::from_le_bytes(word(i));
        let triple = |from: usize| (0..n).map(|i| [real(from + i * 3), real(from + i * 3 + 1), real(from + i * 3 + 2)]).collect::<Vec<_>>();
        let indices: Vec<u32> = (0..k).map(|i| u32::from_le_bytes(word(n * 8 + i))).collect();
        let out = Garment { positions: triple(0), normals: triple(n * 3), uvs: (0..n).map(|i| [real(n * 6 + i * 2), real(n * 6 + i * 2 + 1)]).collect(), indices, held, head, mask: None };
        if out.indices.iter().any(|i| *i as usize >= n) || out.positions.iter().flatten().any(|v| !v.is_finite()) {
            return Err(bad());
        }
        Ok(out)
    }

    pub fn worn_on(&self, body: &Mesh) -> Result<(), String> {
        let near = |p: &[f32; 3]| body.positions.iter().step_by(3).map(|q| Vec3::from(*q).distance_squared(Vec3::from(*p))).fold(f32::MAX, f32::min).sqrt();
        let mut far: Vec<f32> = self.positions.iter().step_by((self.positions.len() / 200).max(1)).map(near).collect();
        far.sort_by(f32::total_cmp);
        if far[far.len() / 2] > FAR_M {
            return Err("the garment does not sit on this body; fit it again".into());
        }
        Ok(())
    }

    pub fn cloth(&self) -> Cloth {
        Cloth { positions: self.positions.iter().map(|p| Vec3::from(*p)).collect(), uvs: self.uvs.clone(), faces: self.indices.as_chunks::<3>().0.to_vec() }
    }

    pub fn clearances(&self) -> Vec<f32> {
        (0..self.positions.len()).map(|v| self.head.clearance.get(v).map_or(CLEAR_M, |c| f32::from(*c) * 1e-4)).collect()
    }

    pub fn hold(&self, joint: impl Fn(&str) -> Option<usize>) -> Hold {
        Hold { clearance: self.clearances(), weights: self.weights(joint), spare: self.head.spare, thick: self.head.thick.unwrap_or(THICK_M), facing: self.head.facing.clone() }
    }

    pub fn mesh(&self) -> Mesh {
        Mesh { name: self.head.name.clone(), positions: self.positions.clone(), normals: self.normals.clone(), uvs: self.uvs.clone(), indices: self.indices.clone(), ..Mesh::default() }
    }
}

pub fn follow(garment: &mut Mesh, from: &Mesh, to: &Mesh) -> Result<(), String> {
    if from.indices != to.indices {
        return Err("the garment was fitted to another body mesh; fit it again".into());
    }
    let slab = |y: f32| (y / SLAB_M).floor() as i32;
    let mut slabs: HashMap<i32, Vec<u32>> = HashMap::new();
    for t in from.indices.as_chunks::<3>().0 {
        let ys = t.map(|i| slab(from.positions[i as usize][1]));
        for s in ys.iter().min().copied().unwrap_or(0) - 1..=ys.iter().max().copied().unwrap_or(0) + 1 {
            slabs.entry(s).or_default().extend(t);
        }
    }
    for (p, n) in garment.positions.iter_mut().zip(garment.normals.iter_mut()) {
        let near = slabs.get(&slab(p[1])).unwrap_or(&from.indices);
        let was = Context { joint_names: &[], joints: &[], positions: &from.positions, normals: Some(&from.normals), indices: near };
        let now = Context { positions: &to.positions, normals: Some(&to.normals), ..was };
        let held = Attachment::to_surface(&was, "", Vec3::from(*p), Mat4::from_translation(Vec3::from(*p)), false)?;
        let moved = held.place(&now)?;
        *p = moved.w_axis.truncate().to_array();
        *n = moved.transform_vector3(Vec3::from(*n)).try_normalize().unwrap_or(Vec3::Y).to_array();
    }
    Ok(())
}
