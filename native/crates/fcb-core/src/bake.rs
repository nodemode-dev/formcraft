use std::collections::BTreeMap;

use form3d_export::{Character, GameTable, GlbOptions, Part, Surface};
use frg_body::{SliderBody, SliderTable, SliderValues};
use frg_core::{Document, Mesh};
use frg_facesolve::FaceInput;
use frg_motion::NameMap;
use frg_weights::{transfer_garment, GarmentOptions};
use serde_json::{json, Value};

use crate::garment::{cull_under, follow, Garment};
use crate::library::Library;
use crate::look::skin;
use crate::shorts::shorts;
use crate::spec::{Spec, SHORTS};

const SHORTS_COLOR: [f32; 3] = [0.045, 0.06, 0.1];
const SHORTS_ROUGHNESS: f32 = 0.85;

pub struct Baked {
    pub glb: Vec<u8>,
    pub info: Value,
}

struct Shaped {
    doc: Document,
    height_cm: f32,
    age: f32,
    limited: Value,
    shapes: usize,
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

pub fn applied(library: &mut Library, spec: &Spec, sliders: &BTreeMap<String, f32>) -> Result<SliderBody, String> {
    let (model, _) = library.model(spec)?;
    let table = library.table(&spec.bodies)?;
    table.apply(&model, &values(&table, sliders)?)
}

fn shaped(library: &mut Library, spec: &Spec, sliders: &BTreeMap<String, f32>, expressions: bool) -> Result<Shaped, String> {
    let (model, rig) = library.model(spec)?;
    let table = library.table(&spec.bodies)?;
    let made = applied(library, spec, sliders)?;
    let mut options = made.options();
    options.correctives = spec.correctives;
    let mut doc = model.rigged(&made.shape, &options)?;
    let mut shapes = 0;
    if expressions && rig.has_expressions() {
        shapes = rig.write_morphs(&model, &made.shape, &options, &FaceInput::default(), &mut doc)?;
    }
    let limited: BTreeMap<&String, f32> = made.limited.iter().filter_map(|(id, v)| table.slider(id).map(|d| (id, d.to_display(*v)))).collect();
    Ok(Shaped { doc, height_cm: made.height_m * 100.0, age: made.age_years, limited: json!(limited), shapes })
}

fn skin_mesh(doc: &Document) -> Result<&Mesh, String> {
    doc.meshes.first().ok_or_else(|| "the body has no mesh".into())
}

pub fn fit(library: &mut Library, spec: &Spec, glb: &[u8], name: &str) -> Result<Vec<u8>, String> {
    let body = shaped(library, spec, &spec.sliders, false)?;
    let mut garment = Garment::from_glb(glb)?;
    garment.worn_on(skin_mesh(&body.doc)?)?;
    garment.head.name = name.into();
    garment.head.base = spec.base.clone();
    garment.head.sliders = spec.sliders.clone();
    Ok(garment.to_bytes())
}

pub fn bake(library: &mut Library, spec: &Spec) -> Result<Baked, String> {
    let base = spec.base()?;
    let map = NameMap::builtin(base.motion).ok_or_else(|| format!("{} has no joint name map", base.id))?;
    let made = shaped(library, spec, &spec.sliders, spec.expressions)?;
    let mut character = Character::from_document(&made.doc)?;
    character.name = "character".into();
    let (_, rig) = library.model(spec)?;
    let (surface, colors) = skin(&spec.look, &rig, &character, &map, character.parts.first().ok_or("the body has no mesh")?)?;
    let surface = character.add_surface(surface);
    character.parts[0].surface = Some(surface);
    character.parts[0].colors = Some(colors);
    let body = skin_mesh(&made.doc)?;
    let mut clothes: Vec<(Mesh, Surface)> = Vec::new();
    for worn in &spec.wear {
        let (mut mesh, color, roughness) = if worn.path == SHORTS {
            (shorts(body, &character, &map)?, SHORTS_COLOR, SHORTS_ROUGHNESS)
        } else {
            let garment = library.garment(&worn.path)?;
            if garment.head.base != spec.base {
                return Err(format!("{} was fitted to another body base; fit it again", worn.name));
            }
            let mut mesh = garment.mesh();
            if garment.head.sliders != spec.sliders {
                let before = shaped(library, spec, &garment.head.sliders, false)?;
                follow(&mut mesh, skin_mesh(&before.doc)?, body)?;
            }
            transfer_garment(body, &mut mesh, &GarmentOptions::default()).map_err(|e| e.message)?;
            (mesh, garment.head.color, garment.head.roughness)
        };
        mesh.name = worn.name.clone();
        clothes.push((mesh, Surface { double_sided: true, ..Surface::plain(&worn.name, color, roughness) }));
    }
    for outer in 0..clothes.len() {
        let (under, rest) = clothes.split_at_mut(outer);
        for (mesh, _) in under {
            cull_under(mesh, &rest[0].0);
        }
        cull_under(&mut character.parts[0].mesh, &rest[0].0);
    }
    for (mesh, surface) in clothes {
        let surface = character.add_surface(surface);
        character.add_part(Part { mesh, surface: Some(surface), ..Part::default() });
    }
    let glb = form3d_export::game(&character, &map, &GameTable::builtin(), &[], &GlbOptions::default())?;
    let vertices: usize = character.parts.iter().map(|p| p.mesh.vertex_count()).sum();
    let triangles: usize = character.parts.iter().map(|p| p.mesh.triangle_count()).sum();
    let info = json!({
        "base": base.id, "heightCm": made.height_cm, "ageYears": made.age, "limited": made.limited,
        "vertices": vertices, "triangles": triangles, "shapes": made.shapes, "wear": spec.wear.len(),
    });
    Ok(Baked { glb, info })
}
