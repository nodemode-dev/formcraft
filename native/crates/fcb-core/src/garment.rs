use std::collections::{BTreeMap, HashMap};

use form3d_export::glb::split;
use frg_attach::{Attachment, Context};
use frg_core::Mesh;
use glam::{Mat4, Vec3};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const MAGIC: &[u8; 8] = b"FCGARM1\0";
const MAX_POINTS: usize = 200_000;
const FAR_M: f32 = 0.12;
const SLAB_M: f32 = 0.12;
const UNDER_M: f32 = 0.035;
const BEHIND_M: f32 = 0.012;
const SEAM_M: f32 = 0.008;
const REACH_M: f32 = 0.02;
const KEPT_M: f32 = 0.022;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Head {
    pub name: String,
    pub base: String,
    pub sliders: BTreeMap<String, f32>,
    pub color: [f32; 3],
    pub roughness: f32,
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
}

fn floats<const N: usize>(json: &Value, bin: &[u8], index: &Value) -> Result<Vec<[f32; N]>, String> {
    let acc = index.as_u64().and_then(|i| json["accessors"].get(i as usize)).ok_or("the garment file misses vertex data")?;
    let kind = if N == 3 { "VEC3" } else { "VEC2" };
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

impl Garment {
    pub fn from_glb(bytes: &[u8]) -> Result<Garment, String> {
        let (json, bin) = split(bytes)?;
        let mut out = Garment::default();
        let mut panels = Vec::new();
        let mut paint = None;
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
            panels.resize(out.positions.len() + points.len(), panels.last().map_or(0, |p: &u32| p + 1));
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
        out.close_seams(&panels);
        out.smooth_normals();
        Ok(out)
    }

    fn close_seams(&mut self, panels: &[u32]) {
        let mut sides: HashMap<(u32, u32), u32> = HashMap::new();
        for t in self.indices.as_chunks::<3>().0 {
            for (a, b) in [(t[0], t[1]), (t[1], t[2]), (t[2], t[0])] {
                *sides.entry((a.min(b), a.max(b))).or_default() += 1;
            }
        }
        let mut rim: Vec<u32> = sides.iter().filter(|(_, n)| **n == 1).flat_map(|((a, b), _)| [*a, *b]).collect();
        rim.sort_unstable();
        rim.dedup();
        let at = |i: u32| Vec3::from(self.positions[i as usize]);
        let nearest = |i: u32| {
            let other = rim.iter().copied().filter(|j| panels[*j as usize] != panels[i as usize]).map(|j| (at(i).distance(at(j)), j)).min_by(|a, b| a.0.total_cmp(&b.0))?;
            (other.0 < SEAM_M).then_some(other.1)
        };
        let moves: Vec<(u32, u32, Vec3)> = rim.iter().filter_map(|i| nearest(*i).map(|j| (*i, j, (at(*i) + at(j)) / 2.0))).collect();
        let partner: HashMap<u32, u32> = moves.iter().map(|(i, j, _)| (*i, *j)).collect();
        let mut placed: HashMap<u32, Vec3> = HashMap::new();
        for (i, j, p) in &moves {
            if partner.get(j) == Some(i) {
                placed.insert(*i, *p);
            }
        }
        for (i, j, _) in &moves {
            let to = placed.get(i).or_else(|| placed.get(j)).copied();
            if let Some(p) = to {
                self.positions[*i as usize] = p.to_array();
            }
        }
    }

    fn smooth_normals(&mut self) {
        let key = |p: &[f32; 3]| p.map(|v| (v * 2000.0).round() as i32);
        let mut sums: HashMap<[i32; 3], Vec3> = HashMap::new();
        for t in self.indices.as_chunks::<3>().0 {
            let [a, b, c] = t.map(|i| Vec3::from(self.positions[i as usize]));
            let n = (b - a).cross(c - a);
            for i in t {
                *sums.entry(key(&self.positions[*i as usize])).or_default() += n;
            }
        }
        self.normals = self.positions.iter().map(|p| sums.get(&key(p)).copied().unwrap_or_default().try_normalize().unwrap_or(Vec3::Y).to_array()).collect();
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
        out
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
        if n > MAX_POINTS || k > MAX_POINTS * 6 || body.len() != n * 32 + k * 4 {
            return Err(bad());
        }
        let word = |i: usize| [body[i * 4], body[i * 4 + 1], body[i * 4 + 2], body[i * 4 + 3]];
        let real = |i: usize| f32::from_le_bytes(word(i));
        let triple = |from: usize| (0..n).map(|i| [real(from + i * 3), real(from + i * 3 + 1), real(from + i * 3 + 2)]).collect::<Vec<_>>();
        let indices: Vec<u32> = (0..k).map(|i| u32::from_le_bytes(word(n * 8 + i))).collect();
        let out = Garment { positions: triple(0), normals: triple(n * 3), uvs: (0..n).map(|i| [real(n * 6 + i * 2), real(n * 6 + i * 2 + 1)]).collect(), indices, head };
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

pub fn cull_under(inner: &mut Mesh, outer: &Mesh) {
    let cell = |p: Vec3| (p / UNDER_M).floor().as_ivec3();
    let mut grid: HashMap<glam::IVec3, Vec<Vec3>> = HashMap::new();
    let mut put = |p: Vec3| grid.entry(cell(p)).or_default().push(p);
    for t in outer.indices.as_chunks::<3>().0 {
        let [a, b, c] = t.map(|i| Vec3::from(outer.positions[i as usize]));
        for p in [a, b, c, (a + b + c) / 3.0, (a + b) / 2.0, (b + c) / 2.0, (c + a) / 2.0] {
            put(p);
        }
    }
    let covered: Vec<bool> = inner
        .positions
        .iter()
        .zip(&inner.normals)
        .map(|(p, n)| {
            let (p, n) = (Vec3::from(*p), Vec3::from(*n));
            let at = cell(p);
            (-1..=1).flat_map(|x| (-1..=1).flat_map(move |y| (-1..=1).map(move |z| at + glam::IVec3::new(x, y, z)))).filter_map(|c| grid.get(&c)).flatten().any(|q| {
                let d = *q - p;
                let out = d.dot(n);
                out > -BEHIND_M && out < UNDER_M && (d - n * out).length() < REACH_M
            })
        })
        .collect();
    let key = |p: &[f32; 3]| p.map(|v| (v * 20000.0).round() as i32);
    let mut open: HashMap<[i32; 3], bool> = HashMap::new();
    for (p, c) in inner.positions.iter().zip(&covered) {
        *open.entry(key(p)).or_default() |= !c;
    }
    let edges: Vec<f32> = inner.indices.as_chunks::<3>().0.iter().step_by(17).map(|t| Vec3::from(inner.positions[t[0] as usize]).distance(Vec3::from(inner.positions[t[1] as usize]))).collect();
    let edge = edges.iter().sum::<f32>() / edges.len().max(1) as f32;
    let rings = ((KEPT_M / edge.max(1e-4)).ceil() as usize).clamp(2, 8);
    for _ in 0..rings {
        let mut next = open.clone();
        for t in inner.indices.as_chunks::<3>().0 {
            if t.iter().any(|i| open[&key(&inner.positions[*i as usize])]) {
                for i in t {
                    next.insert(key(&inner.positions[*i as usize]), true);
                }
            }
        }
        open = next;
    }
    let keep: Vec<u32> = inner.indices.as_chunks::<3>().0.iter().filter(|t| t.iter().any(|i| open[&key(&inner.positions[*i as usize])])).flatten().copied().collect();
    if !keep.is_empty() {
        inner.indices = keep;
    }
}
