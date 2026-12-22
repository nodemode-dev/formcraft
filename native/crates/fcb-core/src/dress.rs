use std::collections::BTreeMap;

use form3d_export::glb::split;
use form3d_export::{Character, Joint};
use frg_core::{Mesh, SkinSet};
use frg_motion::NameMap;
use glam::{Mat4, Quat, Vec3};
use serde_json::{json, Value};

use crate::marks::Marks;
use crate::shell::{shell, Shell};
use crate::spec::{Worn, SHORTS, TEE};

const BODY: &str = "Ellie_body";

struct File<'a> {
    json: Value,
    bin: &'a [u8],
}

impl File<'_> {
    fn rows(&self, accessor: &Value, width: usize) -> Result<Vec<Vec<f32>>, String> {
        let bad = || "the character file does not read".to_string();
        let acc = accessor.as_u64().and_then(|i| self.json["accessors"].get(i as usize)).ok_or_else(bad)?;
        let view = acc["bufferView"].as_u64().and_then(|i| self.json["bufferViews"].get(i as usize)).ok_or_else(bad)?;
        let size = match acc["componentType"].as_u64() {
            Some(5121) => 1,
            Some(5123) => 2,
            Some(5125 | 5126) => 4,
            _ => return Err(bad()),
        };
        let real = acc["componentType"] == 5126;
        let start = (view["byteOffset"].as_u64().unwrap_or(0) + acc["byteOffset"].as_u64().unwrap_or(0)) as usize;
        let stride = view["byteStride"].as_u64().map_or(width * size, |s| s as usize);
        (0..acc["count"].as_u64().unwrap_or(0) as usize)
            .map(|i| {
                let row = self.bin.get(start + i * stride..start + i * stride + width * size).ok_or_else(bad)?;
                Ok(row
                    .chunks_exact(size)
                    .map(|c| {
                        let n = c.iter().rev().fold(0u32, |n, b| (n << 8) | u32::from(*b));
                        if real { f32::from_bits(n) } else { n as f32 }
                    })
                    .collect())
            })
            .collect()
    }

    fn body(&self) -> Result<(Mesh, usize), String> {
        let at = self.json["meshes"].as_array().and_then(|m| m.iter().position(|x| x["name"] == BODY)).ok_or("the character file has no body")?;
        let node = self.json["nodes"].as_array().and_then(|n| n.iter().position(|x| x["mesh"] == at)).ok_or("the character's body is not placed")?;
        let mut out = Mesh::default();
        let mut skin = SkinSet { joints: Vec::new(), weights: Vec::new() };
        for prim in self.json["meshes"][at]["primitives"].as_array().into_iter().flatten() {
            let first = out.positions.len() as u32;
            let a = &prim["attributes"];
            out.positions.extend(self.rows(&a["POSITION"], 3)?.iter().map(|r| [r[0], r[1], r[2]]));
            out.normals.extend(self.rows(&a["NORMAL"], 3)?.iter().map(|r| [r[0], r[1], r[2]]));
            skin.joints.extend(self.rows(&a["JOINTS_0"], 4)?.iter().map(|r| [r[0] as u16, r[1] as u16, r[2] as u16, r[3] as u16]));
            skin.weights.extend(self.rows(&a["WEIGHTS_0"], 4)?.iter().map(|r| [r[0], r[1], r[2], r[3]]));
            out.indices.extend(self.rows(&prim["indices"], 1)?.iter().map(|r| r[0] as u32 + first));
        }
        out.skin = vec![skin];
        Ok((out, node))
    }

    fn skeleton(&self) -> Result<Character, String> {
        let nodes = self.json["nodes"].as_array().ok_or("the character file has no nodes")?;
        let order: Vec<usize> = self.json["skins"][0]["joints"].as_array().into_iter().flatten().filter_map(|j| j.as_u64().map(|j| j as usize)).collect();
        let mut above = vec![None; nodes.len()];
        for (i, n) in nodes.iter().enumerate() {
            for c in n["children"].as_array().into_iter().flatten().filter_map(Value::as_u64) {
                if let Some(slot) = above.get_mut(c as usize) {
                    *slot = Some(i);
                }
            }
        }
        let binds = self.rows(&self.json["skins"][0]["inverseBindMatrices"], 16)?;
        let joints = order
            .iter()
            .zip(&binds)
            .map(|(node, m)| {
                let inverse_bind = Mat4::from_cols_slice(m);
                let mut up = above[*node];
                let mut parent = None;
                while let Some(u) = up {
                    if let Some(k) = order.iter().position(|o| *o == u) {
                        parent = Some(k);
                        break;
                    }
                    up = above[u];
                }
                Joint { name: nodes[*node]["name"].as_str().unwrap_or_default().into(), parent, translation: Vec3::ZERO, rotation: Quat::IDENTITY, scale: Vec3::ONE, inverse_bind }
            })
            .collect();
        Ok(Character { joints, ..Character::default() })
    }
}

fn put(json: &mut Value, bin: &mut Vec<u8>, bytes: &[u8], count: usize, kind: &str, component: u32, bounds: Option<([f32; 3], [f32; 3])>) -> usize {
    bin.resize(bin.len().next_multiple_of(4), 0);
    let start = bin.len();
    bin.extend_from_slice(bytes);
    let views = json["bufferViews"].as_array_mut().expect("views were read");
    views.push(json!({ "buffer": 0, "byteOffset": start, "byteLength": bytes.len() }));
    let view = views.len() - 1;
    let mut acc = json!({ "bufferView": view, "componentType": component, "count": count, "type": kind });
    if let Some((lo, hi)) = bounds {
        acc["min"] = json!(lo);
        acc["max"] = json!(hi);
    }
    let all = json["accessors"].as_array_mut().expect("accessors were read");
    all.push(acc);
    all.len() - 1
}

/// A finished character file with clothes cut for its body added to it, on its own skeleton. Everything the file
/// already holds stays byte for byte.
pub fn dress(glb: &[u8], bones: &BTreeMap<String, Vec<String>>, wear: &[Worn]) -> Result<Vec<u8>, String> {
    let (json, bin) = split(glb)?;
    let file = File { json, bin };
    let (body, node) = file.body()?;
    let character = file.skeleton()?;
    let map = NameMap { skeleton: "ellie".into(), slots: bones.iter().map(|(k, v)| (k.clone(), v.clone())).collect() };
    let made: Vec<(Mesh, [f32; 3], &str)> = wear
        .iter()
        .map(|w| {
            let (kind, color) = match w.path.as_str() {
                SHORTS => (Shell::Shorts, crate::bake::SHORTS_COLOR),
                TEE => (Shell::Tee, crate::bake::TEE_COLOR),
                _ => return Err(format!("{} is not cut for this character", w.name)),
            };
            Ok((shell(kind, &body, &character, &map, &Marks::new())?, color, w.name.as_str()))
        })
        .collect::<Result<_, String>>()?;
    let mut bin = file.bin.to_vec();
    let mut json = file.json;
    if ["meshes", "nodes", "materials", "accessors", "bufferViews"].iter().any(|k| !json[*k].is_array()) || !json["nodes"][node].is_object() {
        return Err("the character file does not read".into());
    }
    for (mesh, color, name) in made {
        let flat = |rows: &[[f32; 3]]| rows.iter().flatten().flat_map(|v| v.to_le_bytes()).collect::<Vec<u8>>();
        let n = mesh.positions.len();
        let lo = mesh.positions.iter().fold([f32::MAX; 3], |m, p| [m[0].min(p[0]), m[1].min(p[1]), m[2].min(p[2])]);
        let hi = mesh.positions.iter().fold([f32::MIN; 3], |m, p| [m[0].max(p[0]), m[1].max(p[1]), m[2].max(p[2])]);
        let position = put(&mut json, &mut bin, &flat(&mesh.positions), n, "VEC3", 5126, Some((lo, hi)));
        let normal = put(&mut json, &mut bin, &flat(&mesh.normals), n, "VEC3", 5126, None);
        let skin = mesh.skin.first().ok_or("the garment has no skin")?;
        let joints: Vec<u8> = skin.joints.iter().flatten().flat_map(|v| v.to_le_bytes()).collect();
        let weights: Vec<u8> = skin.weights.iter().flatten().flat_map(|v| v.to_le_bytes()).collect();
        let joints = put(&mut json, &mut bin, &joints, n, "VEC4", 5123, None);
        let weights = put(&mut json, &mut bin, &weights, n, "VEC4", 5126, None);
        let faces: Vec<u8> = mesh.indices.iter().flat_map(|v| v.to_le_bytes()).collect();
        let indices = put(&mut json, &mut bin, &faces, mesh.indices.len(), "SCALAR", 5125, None);
        let mut add = |list: &str, value: Value| -> usize {
            let rows = json[list].as_array_mut().expect("checked above");
            rows.push(value);
            rows.len() - 1
        };
        let material = add("materials", json!({ "name": name, "doubleSided": true, "pbrMetallicRoughness": { "baseColorFactor": [color[0], color[1], color[2], 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.88 } }));
        let attributes = json!({ "POSITION": position, "NORMAL": normal, "JOINTS_0": joints, "WEIGHTS_0": weights });
        let mesh = add("meshes", json!({ "name": name, "primitives": [{ "attributes": attributes, "indices": indices, "material": material }] }));
        let placed = add("nodes", json!({ "name": name, "mesh": mesh, "skin": 0 }));
        let parent = json["nodes"].as_array().and_then(|all| all.iter().position(|x| x["children"].as_array().is_some_and(|c| c.iter().any(|k| *k == node))));
        let beside = match parent {
            Some(p) => json["nodes"][p]["children"].as_array_mut(),
            None => json["scenes"][0]["nodes"].as_array_mut(),
        };
        beside.ok_or("the character file does not read")?.push(json!(placed));
    }
    bin.resize(bin.len().next_multiple_of(4), 0);
    json["buffers"][0]["byteLength"] = json!(bin.len());
    let mut text = serde_json::to_vec(&json).map_err(|e| e.to_string())?;
    text.resize(text.len().next_multiple_of(4), b' ');
    let mut out = Vec::with_capacity(28 + text.len() + bin.len());
    for word in [0x4654_6C67u32, 2, (28 + text.len() + bin.len()) as u32, text.len() as u32, 0x4E4F_534A] {
        out.extend(word.to_le_bytes());
    }
    out.extend(text);
    out.extend((bin.len() as u32).to_le_bytes());
    out.extend(0x004E_4942u32.to_le_bytes());
    out.extend(bin);
    Ok(out)
}
