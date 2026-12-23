use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use frg_basemesh::{BaseMesh, Rigged};
use frg_body::{BodyModel, SliderTable};
use frg_facesolve::FaceRig;
use frg_pose::PoseLibrary;
use serde_json::{json, Value};

use crate::garment::Garment;
use crate::gnm::Gnm;
use crate::mouth::Teeth;
use crate::spec::Spec;

const HELD: usize = 2;
const HELD_GARMENTS: usize = 16;

#[derive(Default)]
pub struct Library {
    meshes: HashMap<PathBuf, Arc<BaseMesh>>,
    rigs: HashMap<(PathBuf, u32), Arc<Rigged>>,
    poses: HashMap<PathBuf, Arc<PoseLibrary>>,
    gnm: Option<(PathBuf, Arc<Gnm>)>,
    teeth: Option<Arc<Teeth>>,
    models: HashMap<PathBuf, (Arc<BodyModel>, Arc<FaceRig>)>,
    tables: HashMap<PathBuf, Arc<SliderTable>>,
    garments: HashMap<PathBuf, Arc<Garment>>,
}

pub struct BaseLayer {
    pub on: Vec<bool>,
    pub color: [f32; 3],
}

pub fn read(path: &Path) -> Result<Vec<u8>, String> {
    std::fs::read(path).map_err(|e| format!("{} could not be read ({e}); install that character pack again", path.display()))
}

impl Library {
    fn mesh_path(spec: &Spec) -> Result<PathBuf, String> {
        Ok(Path::new(&spec.meshes).join("meshes").join(format!("{}.f3base", spec.base()?.file)))
    }

    pub fn base_mesh(&mut self, spec: &Spec) -> Result<Arc<BaseMesh>, String> {
        let path = Self::mesh_path(spec)?;
        if let Some(found) = self.meshes.get(&path) {
            return Ok(found.clone());
        }
        let mesh = Arc::new(BaseMesh::from_bytes(&read(&path)?)?);
        if self.meshes.len() >= HELD {
            self.meshes.clear();
        }
        self.meshes.insert(path, mesh.clone());
        Ok(mesh)
    }

    pub fn rigged(&mut self, spec: &Spec, level: u32) -> Result<Arc<Rigged>, String> {
        let key = (Self::mesh_path(spec)?, level);
        if let Some(found) = self.rigs.get(&key) {
            return Ok(found.clone());
        }
        let rig = Arc::new(self.base_mesh(spec)?.rigged(level, None)?);
        if self.rigs.len() >= 2 * HELD {
            self.rigs.clear();
        }
        self.rigs.insert(key, rig.clone());
        Ok(rig)
    }

    /// The points of a body's skin that are its base layer, for the bodies whose pack says they wear one.
    pub fn base_layer(&mut self, spec: &Spec, level: u32) -> Result<Option<BaseLayer>, String> {
        let index: Value = serde_json::from_slice(&read(&Path::new(&spec.meshes).join("index.json"))?).map_err(|e| format!("the base mesh pack's index could not be read ({e})"))?;
        let id = spec.base()?.file;
        let Some(row) = index["entries"].as_array().into_iter().flatten().find(|e| e["id"] == id && e["base_layer"] == true) else { return Ok(None) };
        let mesh = self.base_mesh(spec)?;
        let part = mesh.parts.first().ok_or("the base mesh has no parts")?;
        let shown = part.at_level(level, &[])?;
        let set = row["base_layer_parts"][part.name.as_str()].as_u64().ok_or("the base mesh pack does not say where its base layer is")?;
        let mut on = vec![true; shown.positions.len()];
        let mut at = 0;
        for (f, size) in shown.sizes.iter().enumerate() {
            let size = *size as usize;
            if shown.face_sets.get(f).map(|s| u64::from(*s)) != Some(set) {
                shown.corners[at..at + size].iter().for_each(|v| on[*v as usize] = false);
            }
            at += size;
        }
        let color = std::array::from_fn(|c| row["base_layer_color"][c].as_f64().unwrap_or(0.3) as f32);
        Ok(Some(BaseLayer { on: shown.to_mesh("").1.iter().map(|v| on[*v as usize]).collect(), color }))
    }

    pub fn poses(&mut self, path: &Path) -> Result<Arc<PoseLibrary>, String> {
        if let Some(found) = self.poses.get(path) {
            return Ok(found.clone());
        }
        let held = Arc::new(PoseLibrary::from_bytes(&read(path)?)?);
        self.poses.insert(path.into(), held.clone());
        Ok(held)
    }

    pub fn gnm(&mut self, pack: &str) -> Result<Arc<Gnm>, String> {
        let folder = Path::new(pack).join("gnm");
        if let Some((_, found)) = self.gnm.as_ref().filter(|(at, _)| *at == folder) {
            return Ok(found.clone());
        }
        let made = Arc::new(Gnm::new(&read(&folder.join("gnm-head.f3gnm"))?, &read(&folder.join("gnm-openxr-head.f3gnm"))?)?);
        self.gnm = Some((folder, made.clone()));
        Ok(made)
    }

    pub fn teeth(&mut self) -> Result<Arc<Teeth>, String> {
        if let Some(found) = &self.teeth {
            return Ok(found.clone());
        }
        let made = Arc::new(Teeth::build()?);
        self.teeth = Some(made.clone());
        Ok(made)
    }

    pub fn model(&mut self, spec: &Spec) -> Result<(Arc<BodyModel>, Arc<FaceRig>), String> {
        let path = Path::new(&spec.bodies).join("bodies").join(format!("{}.f3body", spec.base()?.file));
        if let Some(found) = self.models.get(&path) {
            return Ok(found.clone());
        }
        let model = BodyModel::from_bytes(&read(&path)?)?;
        let rig = FaceRig::new(&model)?;
        let held = (Arc::new(model), Arc::new(rig));
        if self.models.len() >= HELD {
            self.models.clear();
        }
        self.models.insert(path, held.clone());
        Ok(held)
    }

    pub fn garment(&mut self, path: &str) -> Result<Arc<Garment>, String> {
        let path = PathBuf::from(path);
        if let Some(found) = self.garments.get(&path) {
            return Ok(found.clone());
        }
        let bytes = std::fs::read(&path).map_err(|e| format!("a garment could not be read ({e}); fit it again"))?;
        let garment = Arc::new(Garment::from_bytes(&bytes)?);
        if self.garments.len() >= HELD_GARMENTS {
            self.garments.clear();
        }
        self.garments.insert(path, garment.clone());
        Ok(garment)
    }

    pub fn table(&mut self, bodies: &str) -> Result<Arc<SliderTable>, String> {
        let path = Path::new(bodies).join("sliders.json");
        if let Some(found) = self.tables.get(&path) {
            return Ok(found.clone());
        }
        let table = Arc::new(SliderTable::from_bytes(&read(&path)?)?);
        self.tables.insert(path, table.clone());
        Ok(table)
    }
}

pub fn sliders(library: &mut Library, bodies: &str) -> Result<Value, String> {
    let table = library.table(bodies)?;
    let rows: Vec<Value> = table
        .sliders
        .iter()
        .map(|s| {
            json!({
                "id": s.id, "name": s.name, "group": s.group, "unit": s.unit,
                "min": s.to_display(s.min), "max": s.to_display(s.max), "default": s.to_display(s.default),
                "low": s.low, "high": s.high, "hint": s.hint, "sides": s.sides,
            })
        })
        .collect();
    let groups: Vec<Value> = table.groups.iter().map(|g| json!({ "id": g.id, "name": g.name })).collect();
    Ok(json!({ "groups": groups, "sliders": rows }))
}
