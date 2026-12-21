use std::collections::BTreeMap;

use form3d_export::{Character, GameTable, GlbOptions, Surface};
use frg_body::{SliderTable, SliderValues};
use frg_facesolve::FaceInput;
use frg_motion::NameMap;
use serde_json::{json, Value};

use crate::library::Library;
use crate::spec::Spec;

const SKIN: [f32; 3] = [0.58, 0.38, 0.29];
const SKIN_ROUGHNESS: f32 = 0.55;

pub struct Baked {
    pub glb: Vec<u8>,
    pub info: Value,
}

fn values(table: &SliderTable, shown: &BTreeMap<String, f32>) -> Result<SliderValues, String> {
    let mut out = SliderValues::default();
    for (key, v) in shown {
        let (id, side) = key.split_once('.').map_or((key.as_str(), None), |(id, side)| (id, Some(side)));
        let def = table.slider(id).ok_or_else(|| format!("there is no body slider called {id}"))?;
        if side.is_some_and(|s| !def.sides || (s != "left" && s != "right")) {
            return Err(format!("{key} is not a side of a body slider"));
        }
        out.values.insert(key.clone(), def.from_display(*v));
    }
    Ok(out)
}

pub fn bake(library: &mut Library, spec: &Spec) -> Result<Baked, String> {
    let base = spec.base()?;
    let (model, rig) = library.model(spec)?;
    let table = library.table(&spec.bodies)?;
    let made = table.apply(&model, &values(&table, &spec.sliders)?)?;
    let mut options = made.options();
    options.correctives = spec.correctives;
    let mut doc = model.rigged(&made.shape, &options)?;
    let mut shapes = 0;
    if spec.expressions && rig.has_expressions() {
        shapes = rig.write_morphs(&model, &made.shape, &options, &FaceInput::default(), &mut doc)?;
    }
    let mut character = Character::from_document(&doc)?;
    character.name = "character".into();
    let skin = character.add_surface(Surface::plain("skin", SKIN, SKIN_ROUGHNESS));
    for part in character.parts.iter_mut() {
        part.surface = Some(skin);
    }
    let map = NameMap::builtin(base.motion).ok_or_else(|| format!("{} has no joint name map", base.id))?;
    let glb = form3d_export::game(&character, &map, &GameTable::builtin(), &[], &GlbOptions::default())?;
    let vertices: usize = character.parts.iter().map(|p| p.mesh.vertex_count()).sum();
    let triangles: usize = character.parts.iter().map(|p| p.mesh.triangle_count()).sum();
    let limited: BTreeMap<&String, f32> = made.limited.iter().filter_map(|(id, v)| table.slider(id).map(|d| (id, d.to_display(*v)))).collect();
    let info = json!({
        "base": base.id, "heightCm": made.height_m * 100.0, "ageYears": made.age_years,
        "vertices": vertices, "triangles": triangles, "shapes": shapes, "limited": limited,
    });
    Ok(Baked { glb, info })
}
