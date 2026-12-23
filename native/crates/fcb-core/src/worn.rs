use form3d_export::rigged::{influences, pack};
use form3d_export::Character;
use frg_core::Mesh;
use frg_motion::NameMap;
use glam::{Mat4, Quat, Vec3, Vec4};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::settle::{across, answers, Shell, Surface, ARM, FORE, GAP, LEG, SHIN, TRUNK};
use crate::tailor::Cloth;

pub const CLEAR_M: f32 = 0.003;
pub const MOST_M: f32 = 0.016;
const SMOOTH: usize = 14;
const LOOSE: usize = 90;
const STEP_UP: f32 = 0.001;
const SLOPE: f32 = 0.0014;
const BEHIND: f32 = 0.06;
const SLAB_M: f32 = 0.05;

pub type Row = Vec<(u16, f32)>;

/// A body as a garment meets it: its skin, which part of the body each point and joint belongs to, and its rest.
pub struct Wearer {
    pub points: Vec<Vec3>,
    pub triangles: Vec<[u32; 3]>,
    weights: Vec<Row>,
    zones: Vec<u16>,
    across: Vec<[u32; 3]>,
    joint_zone: Vec<u16>,
    /// Which triangle of the body's mesh each one is: joining its seams can drop some.
    number: Vec<u32>,
}

/// Triangles of a body as ranges of their numbers: the skin a garment covers in every pose, which is not drawn.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Runs(pub Vec<[u32; 2]>);

impl Runs {
    pub fn of(numbers: impl Iterator<Item = u32>) -> Runs {
        let mut out: Vec<[u32; 2]> = Vec::new();
        for n in numbers {
            match out.last_mut() {
                Some([first, count]) if *first + *count == n => *count += 1,
                _ => out.push([n, 1]),
            }
        }
        Runs(out)
    }

    pub fn contains(&self, n: u32) -> bool {
        let at = self.0.partition_point(|r| r[0] <= n);
        at > 0 && n < self.0[at - 1][0] + self.0[at - 1][1]
    }

    /// The same skin on another mesh of the same body at rest, such as a finer level: a triangle is taken when the
    /// skin nearest to its middle, and next nearest, is.
    pub fn carried(&self, from: &Mesh, to: &Mesh) -> Runs {
        let middle = |m: &Mesh, t: &[u32; 3]| t.iter().map(|v| Vec3::from(m.positions[*v as usize])).sum::<Vec3>() / 3.0;
        let faces = from.indices.as_chunks::<3>().0;
        let taken: Vec<Vec3> = faces.iter().enumerate().filter(|(f, _)| self.contains(*f as u32)).map(|(_, t)| middle(from, t)).collect();
        let (lo, hi) = taken.iter().fold((Vec3::MAX, Vec3::MIN), |(l, h), p| (l.min(*p), h.max(*p)));
        let (lo, hi) = (lo - SLAB_M, hi + SLAB_M);
        let within = |p: Vec3| p.cmpge(lo).all() && p.cmple(hi).all();
        let near: Vec<(Vec3, bool)> = faces.iter().enumerate().map(|(f, t)| (middle(from, t), self.contains(f as u32))).filter(|(p, _)| within(*p)).collect();
        Runs::of(to.indices.as_chunks::<3>().0.iter().enumerate().filter_map(|(f, t)| {
            let p = middle(to, t);
            if !within(p) {
                return None;
            }
            let mut best = [(f32::MAX, false); 3];
            for (q, k) in &near {
                let d = p.distance_squared(*q);
                if d < best[2].0 {
                    best[2] = (d, *k);
                    best.sort_by(|a, b| a.0.total_cmp(&b.0));
                }
            }
            best.iter().all(|b| b.1).then_some(f as u32)
        }))
    }
}

pub struct Posed {
    pub name: String,
    pub skin: Vec<Mat4>,
}

#[derive(Default)]
pub struct Found {
    pub frames: usize,
    pub crossed: usize,
    pub crossings: usize,
    pub worst: String,
    most: usize,
}

impl Found {
    pub fn told(&self) -> Value {
        json!({ "poses": self.frames, "posesCrossed": self.crossed, "crossings": self.crossings, "worst": self.worst })
    }
}

fn four(mut row: Row) -> Row {
    row.sort_by(|a, b| b.1.total_cmp(&a.1));
    row.truncate(4);
    let sum: f32 = row.iter().map(|x| x.1).sum();
    row.iter_mut().for_each(|x| x.1 /= sum.max(1e-9));
    row
}

pub fn zones(character: &Character, map: &NameMap) -> Vec<u16> {
    let mut out = vec![TRUNK; character.joints.len()];
    let first = |slot: &str| map.get(slot).and_then(|c| character.joint(c.first()?));
    for (slot, bits) in [("upperarm", ARM), ("lowerarm", FORE), ("thigh", LEG), ("shin", SHIN)] {
        for (side, bit) in ["l", "r"].iter().zip(bits) {
            let Some(top) = first(&format!("{slot}_{side}")) else { continue };
            let mut under = vec![false; out.len()];
            for (j, joint) in character.joints.iter().enumerate() {
                under[j] = j == top || joint.parent.is_some_and(|p| under[p]);
                if under[j] {
                    out[j] = bit;
                }
            }
        }
    }
    out
}

fn skinned(points: &[Vec3], weights: &[Row], m: &[Mat4]) -> Vec<Vec3> {
    points.iter().zip(weights).map(|(p, w)| w.iter().map(|(j, x)| m[*j as usize] * p.extend(1.0) * *x).sum::<Vec4>().truncate()).collect()
}

impl Wearer {
    pub fn new(body: &Mesh, character: &Character, map: &NameMap) -> Wearer {
        let joint_zone = zones(character, map);
        let welded = crate::marks::weld(body);
        let mut weights: Vec<Row> = vec![Row::new(); welded.points.len()];
        for (v, w) in welded.of.iter().enumerate() {
            if weights[*w as usize].is_empty() {
                weights[*w as usize] = four(influences(&body.skin, v));
            }
        }
        Wearer {
            zones: weights.iter().map(|w| w.first().map_or(TRUNK, |x| joint_zone[x.0 as usize])).collect(),
            number: body.indices.as_chunks::<3>().0.iter().enumerate().filter(|(_, t)| { let t = t.map(|v| welded.of[v as usize]); t[0] != t[1] && t[1] != t[2] && t[2] != t[0] }).map(|(f, _)| f as u32).collect(),
            across: across(&welded.triangles), points: welded.points, triangles: welded.triangles, weights, joint_zone,
        }
    }

    fn rest(&self) -> Surface<'_> {
        Surface::new(&self.points, &self.triangles, &self.across, &self.zones).flooded()
    }

    /// Weights for a garment from the skin nearest each point that faces its way, evened out over the cloth, and
    /// more so where it hangs away from the body.
    fn dress(&self, cloth: &Cloth, shell: &Shell) -> Vec<Row> {
        let slab = |y: f32| (y / SLAB_M).floor() as i32;
        let mut rows: std::collections::BTreeMap<i32, Vec<(u32, Vec3, Vec3)>> = std::collections::BTreeMap::new();
        for (f, t) in self.triangles.iter().enumerate() {
            let p = t.map(|v| self.points[v as usize]);
            let mid = (p[0] + p[1] + p[2]) / 3.0;
            rows.entry(slab(mid.y)).or_default().push((f as u32, mid, (p[1] - p[0]).cross(p[2] - p[0]).normalize_or_zero()));
        }
        let joints = self.joint_zone.len();
        let mut table = vec![0.0f32; cloth.positions.len() * joints];
        let mut away = vec![0.0f32; cloth.positions.len()];
        for (v, (p, n)) in cloth.positions.iter().zip(cloth.normals()).enumerate() {
            let s = slab(p.y);
            let mut best: Option<(f32, u32)> = None;
            for ring in 0..40 {
                if best.is_some_and(|b| b.0 < (ring - 1) as f32 * SLAB_M) {
                    break;
                }
                let sides = if ring == 0 { vec![s] } else { vec![s - ring, s + ring] };
                for (f, mid, k) in sides.iter().filter_map(|s| rows.get(s)).flatten() {
                    let d = mid.distance(*p) + BEHIND * (1.0 - n.dot(*k));
                    if best.is_none_or(|b| d < b.0) {
                        best = Some((d, *f));
                    }
                }
            }
            let t = self.triangles[best.map_or(0, |b| b.1) as usize];
            let c = t.map(|v| self.points[v as usize]);
            let b = bary(*p, c);
            away[v] = p.distance(c[0] * b[0] + c[1] * b[1] + c[2] * b[2]);
            for k in 0..3 {
                for (j, x) in &self.weights[t[k] as usize] {
                    table[v * joints + *j as usize] += b[k] * x;
                }
            }
        }
        let used: Vec<usize> = (0..joints).filter(|j| (0..away.len()).any(|v| table[v * joints + j] > 1e-4)).collect();
        let n = used.len();
        let mut now: Vec<f32> = (0..away.len()).flat_map(|v| used.iter().map(move |j| v * joints + j)).map(|i| table[i]).collect();
        for round in 0..SMOOTH + LOOSE {
            let mut next = now.clone();
            for (v, far) in away.iter().enumerate() {
                let k = if round < SMOOTH { 0.5 } else { 0.6 * ((far - 0.012) / 0.05).clamp(0.0, 1.0) };
                let near = shell.beside(v);
                if k == 0.0 || near.is_empty() {
                    continue;
                }
                for j in 0..n {
                    let mean = near.iter().map(|u| now[*u as usize * n + j]).sum::<f32>() / near.len() as f32;
                    next[v * n + j] += (mean - now[v * n + j]) * k;
                }
            }
            now = next;
        }
        (0..away.len()).map(|v| four(used.iter().enumerate().map(|(k, j)| (*j as u16, now[v * n + k])).filter(|x| x.1 > 0.0).collect())).collect()
    }

    fn parts(&self, weights: &[Row]) -> Vec<u16> {
        weights.iter().map(|r| answers(|part| r.iter().filter(|x| self.joint_zone[x.0 as usize] == part).map(|x| x.1).sum())).collect()
    }
}

fn bary(p: Vec3, [a, b, c]: [Vec3; 3]) -> [f32; 3] {
    let (u, v, w) = (b - a, c - a, p - a);
    let (uu, uv, vv, wu, wv) = (u.dot(u), u.dot(v), v.dot(v), w.dot(u), w.dot(v));
    let d = (uu * vv - uv * uv).max(1e-14);
    let (s, t) = (((vv * wu - uv * wv) / d).clamp(0.0, 1.0), ((uu * wv - uv * wu) / d).clamp(0.0, 1.0));
    let k = (s + t).max(1.0);
    [1.0 - (s + t) / k, s / k, t / k]
}

/// How a garment keeps to a body: how far each point stays off the skin, the weights it came with (without them it
/// takes the skin's), and the parts of the body it does not answer to.
pub struct Hold {
    pub clearance: Vec<f32>,
    pub weights: Option<Vec<Row>>,
    pub spare: u16,
    /// How far apart its two layers are, in metres.
    pub thick: f32,
    /// The triangles that have a side toward the skin: a facing along the openings, or all of them.
    pub facing: Option<Runs>,
}

/// The layer of a garment next to the skin, on one body at rest, and the triangles of both its layers.
pub struct Worn {
    pub cloth: Cloth,
    pub weights: Vec<Row>,
    pub clearance: Vec<f32>,
    pub thick: f32,
    faces: Vec<[u32; 3]>,
    parts: Vec<u16>,
}

/// Both layers with a rim between them: the layer next to the skin first, then the outer one.
fn layers(faces: &[[u32; 3]], facing: Option<&Runs>, n: u32) -> Vec<[u32; 3]> {
    let sides: std::collections::HashSet<(u32, u32)> = faces.iter().flat_map(|f| [(f[0], f[1]), (f[1], f[2]), (f[2], f[0])]).collect();
    let mut open: Vec<(u32, u32)> = sides.iter().filter(|(a, b)| !sides.contains(&(*b, *a))).copied().collect();
    open.sort_unstable();
    let mut out: Vec<[u32; 3]> = faces.iter().enumerate().filter(|(f, _)| facing.is_none_or(|r| r.contains(*f as u32))).map(|(_, f)| [f[0], f[2], f[1]]).collect();
    out.extend(faces.iter().map(|f| f.map(|v| v + n)));
    out.extend(open.iter().flat_map(|(a, b)| [[*a, *b, b + n], [*a, b + n, a + n]]));
    out
}

fn twice<T: Clone>(half: &[T]) -> Vec<T> {
    half.iter().chain(half).cloned().collect()
}

impl Worn {
    pub fn new(w: &Wearer, mut cloth: Cloth, hold: Hold, under: &[Worn]) -> Worn {
        let Hold { clearance, weights: own, spare, thick, facing } = hold;
        let shell = Shell::new(&cloth.faces, clearance.clone(), vec![u16::MAX; cloth.positions.len()]);
        shell.settle(&w.rest(), &mut cloth.positions);
        let gap = vec![GAP; cloth.positions.len()];
        for other in under {
            let points = other.outer();
            shell.over(&Surface::new(&points, &other.cloth.faces, &across(&other.cloth.faces), &other.parts), &gap, &mut cloth.positions);
        }
        let weights = own.unwrap_or_else(|| w.dress(&cloth, &shell));
        let parts = w.parts(&weights).into_iter().map(|m| if m & !spare == 0 { TRUNK } else { m & !spare }).collect();
        let faces = layers(&cloth.faces, facing.as_ref(), cloth.positions.len() as u32);
        Worn { faces, thick, parts, cloth, weights, clearance }
    }

    fn outer(&self) -> Vec<Vec3> {
        self.cloth.positions.iter().zip(self.cloth.normals()).map(|(p, n)| *p + n * self.thick).collect()
    }

    fn both(&self) -> Vec<Vec3> {
        self.cloth.positions.iter().copied().chain(self.outer()).collect()
    }

    fn shell(&self) -> Shell {
        Shell::two(&self.faces, self.clearance.iter().copied().chain(self.clearance.iter().map(|c| c + self.thick)).collect(), twice(&self.parts))
    }

    /// Runs the garment through poses, raising its clearance where the body comes through.
    pub fn tried(&mut self, w: &Wearer, poses: &[Posed], hidden: &Runs, raise: bool) -> Found {
        let mut found = Found { frames: poses.len(), ..Found::default() };
        let mut shell = self.shell();
        let (rest, weights, n) = (self.both(), twice(&self.weights), self.parts.len());
        let mut hits = Vec::new();
        for pose in poses {
            let skin = skinned(&w.points, &w.weights, &pose.skin);
            let body = Surface::new(&skin, &w.triangles, &w.across, &w.zones).flooded();
            let mut x = skinned(&rest, &weights, &pose.skin);
            shell.wear(&self.faces, &body, |f| !hidden.contains(w.number[f as usize]), &mut x);
            let (mut here, mut grow) = (0, Vec::<u32>::new());
            for t in &self.faces {
                let mask = t.iter().fold(0, |m, v| m | shell.parts[*v as usize]);
                body.crossing(t.map(|v| x[v as usize]), mask, &mut hits);
                for (f, _) in hits.iter().filter(|(f, _)| !hidden.contains(w.number[*f as usize])) {
                    let own = w.triangles[*f as usize];
                    let zone = own.iter().fold(0, |m, v| m | w.zones[*v as usize]);
                    let mid = own.iter().map(|v| skin[*v as usize]).sum::<Vec3>() / 3.0;
                    if body.nearest(mid, !zone).is_none_or(|(d, _, _)| d >= 0.0) {
                        here += 1;
                        grow.extend(t.map(|v| v % n as u32));
                    }
                }
            }
            if here > 0 {
                found.crossed += 1;
                found.crossings += here;
                if here > found.most {
                    found.most = here;
                    found.worst = pose.name.clone();
                }
                if raise {
                    grow.sort_unstable();
                    grow.dedup();
                    for v in grow {
                        self.clearance[v as usize] += STEP_UP;
                    }
                    self.slope(&shell);
                    shell = self.shell();
                }
            }
        }
        found
    }

    fn slope(&mut self, shell: &Shell) {
        for _ in 0..12 {
            for v in 0..self.clearance.len() {
                let most = shell.beside(v).iter().filter_map(|u| self.clearance.get(*u as usize).copied()).fold(0.0f32, f32::max) - SLOPE;
                self.clearance[v] = self.clearance[v].max(most).min(MOST_M);
            }
        }
    }

    /// Raises clearances until the body stays inside in every pose; what is left is what it could not keep in.
    pub fn fitted(&mut self, w: &Wearer, poses: &[Posed], hidden: &Runs, rounds: usize) -> Found {
        for _ in 0..rounds {
            if self.tried(w, poses, hidden, true).crossings == 0 {
                break;
            }
        }
        self.tried(w, poses, hidden, false)
    }

    pub fn mesh(&self) -> Mesh {
        let normals = self.cloth.normals();
        Mesh {
            positions: self.both().iter().map(|p| p.to_array()).collect(),
            normals: normals.iter().map(|m| -*m).chain(normals.iter().copied()).map(|m| m.to_array()).collect(),
            uvs: twice(&self.cloth.uvs),
            indices: self.faces.concat(), skin: pack(&twice(&self.weights), 1), ..Mesh::default()
        }
    }
}

/// The joints of a body bent one after another through their reach, both sides at once: at half and at full.
pub fn reach(character: &Character, map: &NameMap) -> Vec<Posed> {
    let rest = character.world(&[]);
    let binds: Vec<Mat4> = character.joints.iter().map(|j| j.inverse_bind).collect();
    let joint = |slot: &str| map.get(slot).and_then(|c| character.joint(c.first()?));
    let at = |j: usize| rest[j].w_axis.truncate();
    let toward = |a: usize, b: usize| (at(b) - at(a)).normalize_or(Vec3::NEG_Y);
    let swing = |d: Vec3, to: Vec3, other: Vec3, degrees: f32| {
        let axis = if d.cross(to).length() < 0.2 { d.cross(other) } else { d.cross(to) };
        Quat::from_axis_angle(axis.normalize_or(Vec3::X), degrees.to_radians())
    };
    let (up, ahead) = (Vec3::Y, Vec3::Z);
    let mut moves: Vec<(&str, Vec<(usize, Quat)>)> = Vec::new();
    let mut both = |name: &'static str, slot: &str, next: &str, turn: &dyn Fn(Vec3, f32) -> Quat| {
        let set = ["l", "r"].iter().filter_map(|s| {
            let (a, b) = (joint(&format!("{slot}_{s}"))?, joint(&format!("{next}_{s}"))?);
            Some((a, turn(toward(a, b), at(a).x.signum())))
        });
        moves.push((name, set.collect()));
    };
    both("arms raised", "upperarm", "lowerarm", &|d, s| Quat::from_axis_angle(ahead * s, 60f32.to_radians() - d.y.clamp(-1.0, 1.0).asin()));
    both("arms down", "upperarm", "lowerarm", &|d, s| Quat::from_axis_angle(ahead * s, (-75f32).to_radians() - d.y.clamp(-1.0, 1.0).asin()));
    both("arms forward", "upperarm", "lowerarm", &|d, _| swing(d, ahead, up, 100.0));
    both("elbows bent", "lowerarm", "hand", &|d, _| swing(d, ahead, up, 140.0));
    both("thighs forward", "thigh", "shin", &|d, _| swing(d, ahead, up, 100.0));
    both("thighs apart", "thigh", "shin", &|d, s| swing(d, Vec3::X * s, ahead, 45.0));
    both("knees bent", "shin", "foot", &|d, _| swing(d, -ahead, up, 130.0));
    if let (Some(a), Some(b)) = (joint("spine"), joint("neck")) {
        moves.push(("spine bent", vec![(a, swing(toward(a, b), ahead, Vec3::X, 30.0))]));
    }
    moves
        .iter()
        .flat_map(|(name, turns)| [0.5f32, 1.0].map(|k| (name, turns, k)))
        .map(|(name, turns, k)| {
            let mut world: Vec<Mat4> = Vec::with_capacity(rest.len());
            for (j, joint) in character.joints.iter().enumerate() {
                let mut m = joint.parent.map_or(rest[j], |p| world[p] * (rest[p].inverse() * rest[j]));
                if let Some((_, q)) = turns.iter().find(|t| t.0 == j) {
                    let from = m.w_axis.truncate();
                    m = Mat4::from_translation(from) * Mat4::from_quat(Quat::IDENTITY.slerp(*q, k)) * Mat4::from_translation(-from) * m;
                }
                world.push(m);
            }
            Posed { name: format!("{name} {}%", (k * 100.0) as u32), skin: world.iter().zip(&binds).map(|(m, b)| *m * *b).collect() }
        })
        .collect()
}
