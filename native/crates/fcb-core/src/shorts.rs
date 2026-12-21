use std::collections::HashMap;

use form3d_export::rigged::{influences, pack};
use form3d_export::Character;
use frg_core::Mesh;
use frg_motion::NameMap;
use glam::Vec3;

const THICK_M: f32 = 0.0015;
const LEG: f32 = 0.52;
const RISE: f32 = 0.42;
const ARM_SHARE: f32 = 0.25;

type Corner = (Vec3, Vec3, [f32; 2], Vec<(u16, f32)>);

fn blend(a: &Corner, b: &Corner, t: f32) -> Corner {
    let mut joints: Vec<(u16, f32)> = a.3.iter().map(|(j, w)| (*j, w * (1.0 - t))).collect();
    for (j, w) in &b.3 {
        match joints.iter_mut().find(|e| e.0 == *j) {
            Some(e) => e.1 += w * t,
            None => joints.push((*j, w * t)),
        }
    }
    joints.sort_by(|x, y| y.1.total_cmp(&x.1));
    let uv = [a.2[0] + (b.2[0] - a.2[0]) * t, a.2[1] + (b.2[1] - a.2[1]) * t];
    (a.0.lerp(b.0, t), a.1.lerp(b.1, t).normalize_or(Vec3::Y), uv, joints)
}

fn cut(shape: Vec<Corner>, y: f32, above: bool) -> Vec<Corner> {
    let inside = |c: &Corner| (c.0.y >= y) == above;
    let mut out = Vec::with_capacity(shape.len() + 1);
    for (i, a) in shape.iter().enumerate() {
        let b = &shape[(i + 1) % shape.len()];
        if inside(a) {
            out.push(a.clone());
        }
        if inside(a) != inside(b) {
            out.push(blend(a, b, (y - a.0.y) / (b.0.y - a.0.y)));
        }
    }
    out
}

pub fn shorts(body: &Mesh, character: &Character, map: &NameMap) -> Result<Mesh, String> {
    let bind = character.bind_world();
    let joint = |slot: &str, last: bool| {
        let chain = map.get(slot)?;
        character.joint(if last { chain.last()? } else { chain.first()? })
    };
    let height = |slot: &str, last: bool| joint(slot, last).map(|j| bind[j].w_axis.y).ok_or_else(|| format!("this body has no {slot} joint"));
    let (thigh, knee, hips, chest) = (height("thigh_l", false)?, height("shin_l", false)?, height("pelvis", false)?, height("spine", true)?);
    let hem = knee + (thigh - knee) * LEG;
    let waist = hips + (chest - hips) * RISE;
    let mut arm = vec![false; character.joints.len()];
    for slot in ["clavicle_l", "clavicle_r"] {
        if let Some(j) = joint(slot, false) {
            arm[j] = true;
        }
    }
    for (i, j) in character.joints.iter().enumerate() {
        if j.parent.is_some_and(|p| arm[p]) {
            arm[i] = true;
        }
    }
    let corner = |i: u32| -> Corner {
        let i = i as usize;
        let n = Vec3::from(body.normals[i]);
        (Vec3::from(body.positions[i]) + n * THICK_M, n, body.uvs.get(i).copied().unwrap_or_default(), influences(&body.skin, i))
    };
    let mut out = Mesh { name: "Shorts".into(), ..Mesh::default() };
    let mut lists = Vec::new();
    let mut seen: HashMap<[i32; 5], u32> = HashMap::new();
    for t in body.indices.chunks_exact(3) {
        let ys = [t[0], t[1], t[2]].map(|i| body.positions[i as usize][1]);
        if ys.iter().all(|y| *y < hem - THICK_M) || ys.iter().all(|y| *y > waist + THICK_M) {
            continue;
        }
        let tri = vec![corner(t[0]), corner(t[1]), corner(t[2])];
        if tri.iter().any(|c| c.3.iter().filter(|(j, _)| arm[*j as usize]).map(|e| e.1).sum::<f32>() > ARM_SHARE) {
            continue;
        }
        let shape = cut(cut(tri, hem, true), waist, false);
        let ids: Vec<u32> = shape
            .into_iter()
            .map(|(p, n, uv, joints)| {
                let key = [p.x, p.y, p.z, uv[0], uv[1]].map(|v| (v * 50000.0).round() as i32);
                *seen.entry(key).or_insert_with(|| {
                    out.positions.push(p.to_array());
                    out.normals.push(n.to_array());
                    out.uvs.push(uv);
                    lists.push(joints);
                    lists.len() as u32 - 1
                })
            })
            .collect();
        for i in 1..ids.len().saturating_sub(1) {
            out.indices.extend([ids[0], ids[i], ids[i + 1]]);
        }
    }
    if out.indices.is_empty() {
        return Err("no shorts could be made for this body".into());
    }
    out.skin = pack(&lists, 1);
    Ok(out)
}
