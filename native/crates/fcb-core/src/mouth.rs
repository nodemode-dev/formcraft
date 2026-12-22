use std::collections::BTreeMap;

use form3d_export::mouth::{add_mouth, add_mouth_morphs, mouth_surfaces};
use form3d_export::{Character, Part, Surface};
use frg_body::{BodyModel, Evaluated, Options, Shape};
use frg_core::{Mesh, SkinSet};
use frg_mouth::{Dentition, GumLook, Jaw, MouthOpening, Placement, PlacementParams, ShadowParams, TeethLook, TeethParams, Tints, Tongue, TongueLook, TongueParams};

pub struct Teeth {
    dentition: Dentition,
    tints: Tints,
    tongue: Tongue,
    tongue_tint: Vec<[u8; 4]>,
}

impl Teeth {
    pub fn build() -> Result<Teeth, String> {
        let dentition = Dentition::build(&TeethParams::default())?;
        let shade = frg_mouth::shadow(&dentition, &ShadowParams::default());
        let tints = frg_mouth::tints(&dentition, &TeethLook::default(), &GumLook::default(), Some(&shade));
        let tongue = Tongue::fit(&dentition, &TongueParams::default())?;
        let tongue_tint = frg_mouth::tongue_tint(&tongue, &TongueLook::default());
        Ok(Teeth { dentition, tints, tongue, tongue_tint })
    }
}

/// Teeth, gums and tongue on the head of a body from the bodies pack. On a base with expressions the lips part over
/// a mouth bag and the arches move with the face shapes; returns the skin triangles that make room.
pub fn mouth(character: &mut Character, teeth: &Teeth, model: &BodyModel, shape: &Shape, options: &Options, rest: &Evaluated, expressions: bool) -> Result<Vec<u32>, String> {
    let opening = if expressions { Some(MouthOpening::find(model, shape, options)?) } else { None };
    let skip = opening.as_ref().map(|o| o.removed.clone()).unwrap_or_default();
    let params = PlacementParams { labial_reach: teeth.dentition.labial_reach(), ..PlacementParams::default() };
    let mut placement = Placement::fit(model, shape, options, &params)?;
    placement.seat_inside(&[(rest, Jaw::default())], &skip, &teeth.dentition);
    let surfaces = mouth_surfaces(character);
    let parts = add_mouth(character, &teeth.dentition, &teeth.tints, Some((&teeth.tongue, &teeth.tongue_tint)), &placement, surfaces)?;
    let Some(opening) = opening else { return Ok(skip) };
    let motions = placement.control_motions(model, shape, options, &teeth.dentition, &skip)?;
    add_mouth_morphs(character, &parts, &motions, &BTreeMap::new())?;
    let bag = opening.bag(rest);
    let head = placement.head as u16;
    let count = bag.positions.len();
    let mesh = Mesh {
        name: "mouth inside".into(),
        positions: bag.positions,
        normals: bag.normals,
        indices: bag.indices,
        skin: vec![SkinSet { joints: vec![[head, 0, 0, 0]; count], weights: vec![[1.0, 0.0, 0.0, 0.0]; count] }],
        ..Mesh::default()
    };
    let lining = character.add_surface(Surface { double_sided: true, ..Surface::plain("mouth inside", [0.18, 0.035, 0.035], 0.6) });
    character.add_part(Part { mesh, surface: Some(lining), ..Part::default() });
    Ok(skip)
}
