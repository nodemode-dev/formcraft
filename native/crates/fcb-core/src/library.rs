use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use frg_body::{BodyModel, SliderTable};
use frg_facesolve::FaceRig;
use serde_json::{json, Value};

use crate::garment::Garment;
use crate::spec::Spec;

const HELD: usize = 2;
const HELD_GARMENTS: usize = 16;

#[derive(Default)]
pub struct Library {
    models: HashMap<PathBuf, (Arc<BodyModel>, Arc<FaceRig>)>,
    tables: HashMap<PathBuf, Arc<SliderTable>>,
    garments: HashMap<PathBuf, Arc<Garment>>,
}

pub fn read(path: &Path) -> Result<Vec<u8>, String> {
    std::fs::read(path).map_err(|e| format!("{} could not be read ({e}); install that character pack again", path.display()))
}

impl Library {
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
