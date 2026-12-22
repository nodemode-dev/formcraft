use std::collections::{HashMap, HashSet};

use glam::Vec3;

const SEW_M: f32 = 0.016;
const LOOSE_M: f32 = 0.009;
const ALONG: usize = 6;
const HOLE_M: f32 = 0.17;
const RELAX: usize = 10;
pub const THICK_M: f32 = 0.0016;
const FINE_M: f32 = 0.016;

#[derive(Clone)]
pub struct Cloth {
    pub positions: Vec<Vec3>,
    pub uvs: Vec<[f32; 2]>,
    pub faces: Vec<[u32; 3]>,
}

fn rim_of(faces: &[[u32; 3]]) -> HashMap<u32, Vec<u32>> {
    let mut sides: HashMap<(u32, u32), (u32, u32, u32)> = HashMap::new();
    for f in faces {
        for k in 0..3 {
            let (a, b) = (f[k], f[(k + 1) % 3]);
            sides.entry((a.min(b), a.max(b))).and_modify(|e| e.2 += 1).or_insert((a, b, 1));
        }
    }
    let mut out: HashMap<u32, Vec<u32>> = HashMap::new();
    for (a, b, n) in sides.into_values() {
        if n == 1 {
            out.entry(a).or_default().push(b);
            out.entry(b).or_default().push(a);
        }
    }
    for list in out.values_mut() {
        list.sort_unstable();
    }
    out
}

fn beside(rim: &HashMap<u32, Vec<u32>>, from: u32) -> HashSet<u32> {
    let mut seen = HashSet::from([from]);
    let mut edge = vec![from];
    for _ in 0..ALONG {
        edge = edge.iter().flat_map(|v| &rim[v]).copied().filter(|v| seen.insert(*v)).collect();
    }
    seen
}

fn neighbours(count: usize, faces: &[[u32; 3]]) -> Vec<Vec<u32>> {
    let mut near = vec![Vec::new(); count];
    for f in faces {
        for k in 0..3 {
            near[f[k] as usize].push(f[(k + 1) % 3]);
            near[f[(k + 1) % 3] as usize].push(f[k]);
        }
    }
    for list in &mut near {
        list.sort_unstable();
        list.dedup();
    }
    near
}

impl Cloth {
    /// Joins the edges a draped pattern was sewn along: a panel to the next, and a sleeve or a leg to itself.
    fn sew(&mut self) {
        let rim = rim_of(&self.faces);
        let mut order: Vec<u32> = rim.keys().copied().collect();
        order.sort_unstable();
        let at = |v: u32| self.positions[v as usize];
        let nearest: HashMap<u32, (f32, u32)> = order
            .iter()
            .filter_map(|v| {
                let own = beside(&rim, *v);
                let best = order.iter().filter(|u| !own.contains(u)).map(|u| (at(*v).distance(at(*u)), *u)).min_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)))?;
                (best.0 < SEW_M).then_some((*v, best))
            })
            .collect();
        let mut to: Vec<u32> = (0..self.positions.len() as u32).collect();
        fn root(to: &mut [u32], mut v: u32) -> u32 {
            while to[v as usize] != v {
                to[v as usize] = to[to[v as usize] as usize];
                v = to[v as usize];
            }
            v
        }
        for v in &order {
            let Some((d, u)) = nearest.get(v) else { continue };
            if *d < LOOSE_M || nearest.get(u).is_some_and(|n| n.1 == *v) {
                let (a, b) = (root(&mut to, *v), root(&mut to, *u));
                to[a.max(b) as usize] = a.min(b);
            }
        }
        let mut sums: HashMap<u32, (Vec3, f32)> = HashMap::new();
        for v in &order {
            let r = root(&mut to, *v);
            let e = sums.entry(r).or_insert((Vec3::ZERO, 0.0));
            e.0 += self.positions[*v as usize];
            e.1 += 1.0;
        }
        for (r, (sum, n)) in sums {
            self.positions[r as usize] = sum / n;
        }
        for f in &mut self.faces {
            *f = f.map(|v| root(&mut to, v));
        }
        self.faces.retain(|f| f[0] != f[1] && f[1] != f[2] && f[2] != f[0]);
        self.compact();
    }

    fn compact(&mut self) {
        let mut index = vec![u32::MAX; self.positions.len()];
        let (mut positions, mut uvs) = (Vec::new(), Vec::new());
        for v in self.faces.iter_mut().flatten() {
            let i = *v as usize;
            if index[i] == u32::MAX {
                index[i] = positions.len() as u32;
                positions.push(self.positions[i]);
                uvs.push(self.uvs[i]);
            }
            *v = index[i];
        }
        self.positions = positions;
        self.uvs = uvs;
    }

    /// Closes what sewing leaves open between two stitches; the neck, the cuffs and the hems are longer.
    fn close(&mut self) {
        let mut next: HashMap<u32, Vec<u32>> = HashMap::new();
        let mut sides: HashSet<(u32, u32)> = HashSet::new();
        for f in &self.faces {
            for k in 0..3 {
                sides.insert((f[k], f[(k + 1) % 3]));
            }
        }
        for (a, b) in &sides {
            if !sides.contains(&(*b, *a)) {
                next.entry(*b).or_default().push(*a);
            }
        }
        let mut starts: Vec<u32> = next.keys().copied().collect();
        starts.sort_unstable();
        let mut used: HashSet<u32> = HashSet::new();
        for start in starts {
            if used.contains(&start) {
                continue;
            }
            let (mut ring, mut at) = (vec![start], start);
            used.insert(start);
            while let Some(n) = next.get(&at).and_then(|l| l.iter().copied().find(|n| *n == start || !used.contains(n))) {
                if n == start {
                    break;
                }
                used.insert(n);
                ring.push(n);
                at = n;
            }
            let long: f32 = (0..ring.len()).map(|k| self.positions[ring[k] as usize].distance(self.positions[ring[(k + 1) % ring.len()] as usize])).sum();
            if ring.len() < 3 || long > HOLE_M {
                continue;
            }
            if ring.len() == 3 {
                self.faces.push([ring[0], ring[1], ring[2]]);
                continue;
            }
            let middle = ring.iter().map(|v| self.positions[*v as usize]).sum::<Vec3>() / ring.len() as f32;
            self.positions.push(middle);
            self.uvs.push(self.uvs[ring[0] as usize]);
            let c = self.positions.len() as u32 - 1;
            for k in 0..ring.len() {
                self.faces.push([ring[k], ring[(k + 1) % ring.len()], c]);
            }
        }
    }

    fn relax(&mut self, passes: usize) {
        let near = neighbours(self.positions.len(), &self.faces);
        let rim = rim_of(&self.faces);
        for pass in 0..passes * 2 {
            let k = if pass % 2 == 0 { 0.5 } else { -0.52 };
            self.positions = (0..self.positions.len())
                .map(|v| {
                    let ring = rim.get(&(v as u32)).unwrap_or(&near[v]);
                    let p = self.positions[v];
                    if ring.is_empty() {
                        return p;
                    }
                    p + (ring.iter().map(|u| self.positions[*u as usize]).sum::<Vec3>() / ring.len() as f32 - p) * k
                })
                .collect();
        }
    }

    fn refine(&mut self) {
        let mut made: HashMap<(u32, u32), u32> = HashMap::new();
        let mut faces = Vec::with_capacity(self.faces.len() * 4);
        for f in std::mem::take(&mut self.faces) {
            let m = [0, 1, 2].map(|k| {
                let (a, b) = (f[k].min(f[(k + 1) % 3]), f[k].max(f[(k + 1) % 3]));
                *made.entry((a, b)).or_insert_with(|| {
                    self.positions.push((self.positions[a as usize] + self.positions[b as usize]) / 2.0);
                    let (u, w) = (self.uvs[a as usize], self.uvs[b as usize]);
                    self.uvs.push([(u[0] + w[0]) / 2.0, (u[1] + w[1]) / 2.0]);
                    self.positions.len() as u32 - 1
                })
            });
            faces.extend([[f[0], m[0], m[2]], [m[0], f[1], m[1]], [m[2], m[1], f[2]], m]);
        }
        self.faces = faces;
    }

    pub fn normals(&self) -> Vec<Vec3> {
        let mut out = vec![Vec3::ZERO; self.positions.len()];
        for f in &self.faces {
            let [a, b, c] = f.map(|v| self.positions[v as usize]);
            for v in f {
                out[*v as usize] += (b - a).cross(c - a);
            }
        }
        out.into_iter().map(|n| n.normalize_or(Vec3::Y)).collect()
    }

    pub fn tailored(mut self) -> Cloth {
        self.sew();
        self.close();
        self.relax(RELAX);
        let long: f32 = self.faces.iter().map(|f| self.positions[f[0] as usize].distance(self.positions[f[1] as usize])).sum();
        if long > FINE_M * self.faces.len() as f32 {
            self.refine();
            self.relax(2);
        }
        self
    }
}

