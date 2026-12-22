use std::collections::HashMap;

use form3d_export::rigged::{influences, pack};
use form3d_export::Character;
use frg_core::Mesh;
use frg_motion::NameMap;
use glam::Vec3;

use crate::marks::{weld, Marks};

const PASSES: usize = 60;
const RIM_M: f32 = 0.004;
const RIM_SLIDE_M: f32 = 0.003;
const SLIDE_M: f32 = 0.01;
const LEG: f32 = 0.42;

#[derive(Clone, Copy, PartialEq)]
pub enum Shell {
    Shorts,
    Tee,
}

struct Lines {
    neck: (Vec3, f32),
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
    fn new(character: &Character, map: &NameMap, marks: &Marks, points: &[Vec3]) -> Result<Lines, String> {
        let bind = character.bind_world();
        let at = |slot: &str, last: bool| joints(character, map, slot, last).map(|j| bind[j].w_axis.truncate());
        let (thigh, knee, hips, chest, neck) = (at("thigh_l", false)?, at("shin_l", false)?, at("pelvis", false)?, at("spine", true)?, at("neck", false)?);
        let mut arms = [(Vec3::ZERO, Vec3::X, 1.0); 2];
        for (arm, side) in arms.iter_mut().zip(["l", "r"]) {
            let (a, b) = (at(&format!("upperarm_{side}"), false)?, at(&format!("lowerarm_{side}"), false)?);
            *arm = (a, (b - a).normalize_or(Vec3::NEG_Y), a.distance(b));
        }
        let chin = marks.get("chin").map_or(neck.y + 0.06, |p| p.y);
        let top = 0.5 * (neck.y + chin);
        let highest = points.iter().map(|p| p.y).fold(f32::MIN, f32::max);
        let top = top.min(highest - 0.012);
        let slab: Vec<Vec3> = points.iter().copied().filter(|p| (p.y - top).abs() < 0.012 && p.x.abs() < 0.12).collect();
        if slab.is_empty() {
            return Err("this body has no neck to cut a collar round".into());
        }
        let wide = slab.iter().map(|p| p.x.abs()).fold(0.0, f32::max);
        let (back, front) = slab.iter().fold((f32::MAX, f32::MIN), |(a, b), p| (a.min(p.z), b.max(p.z)));
        let neck = (Vec3::new(0.0, top, 0.5 * (back + front)), 1.24 * wide.min(0.075).min(0.5 * arms[0].0.x.abs()));
        Ok(Lines { neck, hem: thigh.y - 0.12 * (thigh.y - knee.y), arms, waist: hips.y + 0.36 * (chest.y - hips.y), sleeve: 0.62 })
    }

    fn collar(&self, p: Vec3) -> f32 {
        let (at, radius) = self.neck;
        let (x, z) = (p.x - at.x, p.z - at.z);
        let round = x.hypot(z);
        let ahead = (z / round.max(1e-4)).max(0.0);
        let below = (at.y - 0.35 * radius - p.y).max(0.0);
        (round.hypot(1.25 * below) - radius * (1.0 + 0.28 * ahead * ahead)).min(at.y - p.y)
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
                sleeve.min(self.collar(p)).min(if arm[side] > 0.5 { f32::MAX } else { p.y - self.hem })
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
    let welded = weld(body);
    let lines = Lines::new(character, map, marks, &welded.points)?;
    let bind = character.bind_world();
    let legs = (bind[joints(character, map, "thigh_l", false)?].w_axis.truncate(), bind[joints(character, map, "shin_l", false)?].w_axis.truncate());
    let arms = [joints(character, map, "upperarm_l", false)?, joints(character, map, "upperarm_r", false)?];
    let side: Vec<usize> = (0..character.joints.len())
        .map(|i| {
            let mut at = Some(i);
            for _ in 0..character.joints.len() {
                let Some(j) = at else { break };
                if let Some(k) = arms.iter().position(|a| *a == j) {
                    return k;
                }
                at = character.joints[j].parent;
            }
            let x = bind[i].w_axis.x;
            let (l, r) = (lines.arms[0].0.x, lines.arms[1].0.x);
            if character.joints[i].parent.is_none() && x > l { 0 } else if character.joints[i].parent.is_none() && x < r { 1 } else { 2 }
        })
        .collect();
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
    let mut inset: Vec<f32> = Vec::new();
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
                    inset.push(0.0);
                    points.len() as u32 - 1
                }) };
                *made.or_insert_with(|| {
                    points.push(corner(*a));
                    inset.push(kept[*a]);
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
    let ease = |p: &Point, inset: &f32| match kind {
        Shell::Shorts => 0.0035,
        Shell::Tee => {
            let low = ((lines.arms[0].0.y - 0.16 - p.at.y) / 0.2).clamp(0.0, 1.0);
            0.0035 + 0.003 * (inset / 0.03).clamp(0.0, 1.0) + 0.0075 * low
        }
    };
    let clear: Vec<f32> = points.iter().zip(&inset).map(|(p, i)| ease(p, i)).collect();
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
                let gap = (p - skin[v]).dot(n).max(clear[v]);
                let slid = p - skin[v] - n * (p - skin[v]).dot(n);
                p = skin[v] + n * gap + slid.clamp_length_max(if rim[v] { RIM_SLIDE_M } else { SLIDE_M });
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
                let deep = (0.6 * (cloth[i] - skin[i]).dot(points[i].normal)).clamp(0.0, RIM_M);
                out.positions.push((cloth[i] - points[i].normal * deep).to_array());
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
