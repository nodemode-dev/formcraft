use std::collections::HashMap;

use form3d_export::rigged::{influences, pack};
use form3d_export::Character;
use frg_core::Mesh;
use frg_motion::NameMap;
use glam::Vec3;

use crate::marks::{weld, Marks};

const PASSES: usize = 60;
const RIM_M: f32 = 0.004;
const LEG: f32 = 0.42;

#[derive(Clone, Copy, PartialEq)]
pub enum Shell {
    Shorts,
    Tee,
}

struct Lines {
    neck: (Vec3, Vec3),
    hem: f32,
    arms: [(Vec3, Vec3, f32); 2],
    waist: f32,
    sleeve: f32,
}

type Corner = (usize, usize, f32);

struct Point {
    at: Vec3,
    normal: Vec3,
    uv: [f32; 2],
    joints: Vec<(u16, f32)>,
}

fn joints(character: &Character, map: &NameMap, slot: &str, last: bool) -> Result<usize, String> {
    map.get(slot).and_then(|c| character.joint(if last { c.last()? } else { c.first()? })).ok_or_else(|| format!("this body has no {slot} joint"))
}

impl Lines {
    fn new(character: &Character, map: &NameMap, marks: &Marks) -> Result<Lines, String> {
        let bind = character.bind_world();
        let at = |slot: &str, last: bool| joints(character, map, slot, last).map(|j| bind[j].w_axis.truncate());
        let (thigh, knee, hips, chest, neck) = (at("thigh_l", false)?, at("shin_l", false)?, at("pelvis", false)?, at("spine", true)?, at("neck", false)?);
        let mut arms = [(Vec3::ZERO, Vec3::X, 1.0); 2];
        for (arm, side) in arms.iter_mut().zip(["l", "r"]) {
            let (a, b) = (at(&format!("upperarm_{side}"), false)?, at(&format!("lowerarm_{side}"), false)?);
            *arm = (a, (b - a).normalize_or(Vec3::NEG_Y), a.distance(b));
        }
        let shoulder = arms[0].0.y;
        let chin = marks.get("chin").map_or(neck.y + 0.08, |p| p.y);
        let base = Vec3::new(0.0, shoulder + 0.4 * (chin - shoulder), neck.z);
        Ok(Lines { neck: (base, Vec3::new(0.0, 1.0, 0.62).normalize()), hem: thigh.y - 0.12 * (thigh.y - knee.y), arms, waist: hips.y + 0.36 * (chest.y - hips.y), sleeve: 0.62 })
    }

    fn keep(&self, shell: Shell, p: Vec3, arm: [f32; 2], legs: (Vec3, Vec3)) -> f32 {
        let limbs = arm[0] + arm[1];
        match shell {
            Shell::Shorts => {
                let hem = legs.1.y + (legs.0.y - legs.1.y) * LEG;
                (p.y - hem).min(self.waist - p.y).min(0.06 * (1.0 - 5.0 * limbs))
            }
            Shell::Tee => {
                let side = usize::from(arm[1] > arm[0]);
                let (from, along, length) = self.arms[side];
                let cuff = self.sleeve * length - (p - from).dot(along);
                let sleeve = if arm[side] > 0.5 { cuff } else { cuff.max(0.02) };
                sleeve.min((self.neck.0 - p).dot(self.neck.1)).min(if arm[side] > 0.5 { f32::MAX } else { p.y - self.hem })
            }
        }
    }
}

fn mixed(a: &Point, b: &Point, t: f32) -> Point {
    let mut joints: Vec<(u16, f32)> = a.joints.iter().map(|(j, w)| (*j, w * (1.0 - t))).collect();
    for (j, w) in &b.joints {
        match joints.iter_mut().find(|e| e.0 == *j) {
            Some(e) => e.1 += w * t,
            None => joints.push((*j, w * t)),
        }
    }
    joints.sort_by(|x, y| y.1.total_cmp(&x.1));
    Point { at: a.at.lerp(b.at, t), normal: a.normal.lerp(b.normal, t).normalize_or(Vec3::Y), uv: [a.uv[0] + (b.uv[0] - a.uv[0]) * t, a.uv[1] + (b.uv[1] - a.uv[1]) * t], joints }
}

/// A garment cut from the body's own surface: kept between its lines, lifted off the skin, drawn taut over the
/// hollows and never let inside, with the skin's own weights, so it fits every base and shape and follows every
/// pose without a seam to open.
pub fn shell(kind: Shell, body: &Mesh, character: &Character, map: &NameMap, marks: &Marks) -> Result<Mesh, String> {
    let lines = Lines::new(character, map, marks)?;
    let bind = character.bind_world();
    let legs = (bind[joints(character, map, "thigh_l", false)?].w_axis.truncate(), bind[joints(character, map, "shin_l", false)?].w_axis.truncate());
    let mut side = vec![2usize; character.joints.len()];
    for (k, slot) in ["upperarm_l", "upperarm_r"].iter().enumerate() {
        side[joints(character, map, slot, false)?] = k;
    }
    for (i, j) in character.joints.iter().enumerate() {
        if let Some(p) = j.parent {
            if side[p] < 2 {
                side[i] = side[p];
            }
        }
    }
    let welded = weld(body);
    let mut normals = vec![Vec3::ZERO; welded.points.len()];
    for t in &welded.triangles {
        let [a, b, c] = t.map(|v| welded.points[v as usize]);
        for v in t {
            normals[*v as usize] += (b - a).cross(c - a);
        }
    }
    let mut kept = vec![f32::MIN; welded.points.len()];
    let mut skins: Vec<Vec<(u16, f32)>> = vec![Vec::new(); welded.points.len()];
    for (v, w) in welded.of.iter().enumerate() {
        let w = *w as usize;
        if skins[w].is_empty() {
            skins[w] = influences(&body.skin, v);
            let mut arm = [0.0f32; 2];
            for (j, k) in &skins[w] {
                if side[*j as usize] < 2 {
                    arm[side[*j as usize]] += k;
                }
            }
            kept[w] = lines.keep(kind, welded.points[w], arm, legs);
        }
    }
    let mut points: Vec<Point> = Vec::new();
    let mut whole: HashMap<usize, u32> = HashMap::new();
    let mut cuts: HashMap<(usize, usize), u32> = HashMap::new();
    let mut faces: Vec<[u32; 3]> = Vec::new();
    let corner = |v: usize| Point { at: welded.points[v], normal: normals[v].normalize_or(Vec3::Y), uv: [0.0; 2], joints: skins[v].clone() };
    for t in &welded.triangles {
        let t = t.map(|v| v as usize);
        if t.iter().all(|v| kept[*v] < 0.0) {
            continue;
        }
        let mut ring: Vec<Corner> = Vec::with_capacity(4);
        for k in 0..3 {
            let (a, b) = (t[k], t[(k + 1) % 3]);
            if kept[a] >= 0.0 {
                ring.push((a, a, 0.0));
            }
            if (kept[a] >= 0.0) != (kept[b] >= 0.0) {
                let (lo, hi) = (a.min(b), a.max(b));
                ring.push((lo, hi, kept[lo] / (kept[lo] - kept[hi])));
            }
        }
        let ids: Vec<u32> = ring
            .iter()
            .map(|(a, b, s)| {
                let made = if a == b { whole.entry(*a) } else { return *cuts.entry((*a, *b)).or_insert_with(|| {
                    points.push(mixed(&corner(*a), &corner(*b), s.clamp(0.0, 1.0)));
                    points.len() as u32 - 1
                }) };
                *made.or_insert_with(|| {
                    points.push(corner(*a));
                    points.len() as u32 - 1
                })
            })
            .collect();
        for k in 1..ids.len().saturating_sub(1) {
            faces.push([ids[0], ids[k], ids[k + 1]]);
        }
    }
    if faces.is_empty() {
        return Err("no garment could be cut from this body".into());
    }
    let mut edges: HashMap<(u32, u32), (u32, bool)> = HashMap::new();
    let mut near: Vec<Vec<u32>> = vec![Vec::new(); points.len()];
    for f in &faces {
        for k in 0..3 {
            let (a, b) = (f[k], f[(k + 1) % 3]);
            edges.entry((a.min(b), a.max(b))).and_modify(|e| e.0 += 1).or_insert((1, a < b));
            near[a as usize].push(b);
            near[b as usize].push(a);
        }
    }
    let mut rim = vec![false; points.len()];
    let mut border: Vec<(u32, u32)> = Vec::new();
    for ((a, b), (n, forward)) in &edges {
        if *n == 1 {
            rim[*a as usize] = true;
            rim[*b as usize] = true;
            border.push(if *forward { (*a, *b) } else { (*b, *a) });
        }
    }
    border.sort_unstable();
    for list in &mut near {
        list.sort_unstable();
        list.dedup();
    }
    let ease = |p: &Point| match kind {
        Shell::Shorts => 0.0035,
        Shell::Tee => {
            let low = ((lines.arms[0].0.y - 0.16 - p.at.y) / 0.2).clamp(0.0, 1.0);
            0.006 + 0.007 * low
        }
    };
    let clear: Vec<f32> = points.iter().map(ease).collect();
    let skin: Vec<Vec3> = points.iter().map(|p| p.at).collect();
    let mut cloth: Vec<Vec3> = points.iter().zip(&clear).map(|(p, c)| p.at + p.normal * *c).collect();
    for _ in 0..PASSES {
        let next: Vec<Vec3> = (0..cloth.len())
            .map(|v| {
                let ring: Vec<u32> = if rim[v] { near[v].iter().copied().filter(|u| rim[*u as usize]).collect() } else { near[v].clone() };
                if ring.is_empty() {
                    return cloth[v];
                }
                let mean = ring.iter().map(|u| cloth[*u as usize]).sum::<Vec3>() / ring.len() as f32;
                let mut p = cloth[v].lerp(mean, if rim[v] { 0.25 } else { 0.5 });
                let n = points[v].normal;
                let gap = (p - skin[v]).dot(n);
                if gap < clear[v] {
                    p += n * (clear[v] - gap);
                }
                p
            })
            .collect();
        cloth = next;
    }
    let mut out = Mesh { name: String::new(), ..Mesh::default() };
    let mut lists = Vec::new();
    for (v, p) in points.iter().enumerate() {
        out.positions.push(cloth[v].to_array());
        out.uvs.push([cloth[v].x + 0.5, 1.0 - cloth[v].y]);
        lists.push(p.joints.clone());
    }
    out.indices = faces.iter().flatten().copied().collect();
    let mut inner: HashMap<u32, u32> = HashMap::new();
    for (a, b) in border {
        let [c, d] = [a, b].map(|v| {
            *inner.entry(v).or_insert_with(|| {
                let i = v as usize;
                out.positions.push((cloth[i] - points[i].normal * RIM_M).to_array());
                out.uvs.push(out.uvs[i]);
                lists.push(points[i].joints.clone());
                lists.len() as u32 - 1
            })
        });
        out.indices.extend([b, a, c, b, c, d]);
    }
    let mut sums = vec![Vec3::ZERO; out.positions.len()];
    for t in out.indices.as_chunks::<3>().0 {
        let [a, b, c] = t.map(|v| Vec3::from(out.positions[v as usize]));
        for v in t {
            sums[*v as usize] += (b - a).cross(c - a);
        }
    }
    out.normals = sums.into_iter().map(|n| n.normalize_or(Vec3::Y).to_array()).collect();
    out.skin = pack(&lists, 1);
    Ok(out)
}
