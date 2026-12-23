use std::collections::BTreeMap;
use std::path::Path;

use form3d_export::{Character, ClipFrames, GameMap, GameTable};
use frg_pose::{Category, FacePose, Hands, Limits, PoseState, Skeleton, Solved};
use glam::Mat4;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::figure::{applied, map_of, options, skeleton};
use crate::library::Library;
use crate::spec::{Source, Spec};

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Strike {
    pub pack: String,
    pub id: String,
    pub amount: f32,
    pub mirrored: bool,
    pub hands: String,
}

impl Default for Strike {
    fn default() -> Self {
        Strike { pack: String::new(), id: String::new(), amount: 1.0, mirrored: false, hands: "both".into() }
    }
}

pub fn poses(library: &mut Library, pack: &str) -> Result<Value, String> {
    let held = library.poses(&Path::new(pack).join("poses.json"))?;
    let rows: Vec<Value> = held.poses.iter().map(|p| json!({ "id": p.id, "name": p.name, "category": p.category.as_str(), "tags": p.tags, "mirrors": p.category != Category::Hands })).collect();
    Ok(json!({ "poses": rows, "credit": held.credit.line, "licenceUrl": held.credit.licence_url }))
}

pub fn strike_solved(library: &mut Library, skel: &Skeleton, strike: &Strike) -> Result<Solved, String> {
    let held = library.poses(&Path::new(&strike.pack).join("poses.json"))?;
    let row = held.get(&strike.id).ok_or_else(|| format!("there is no pose called {}", strike.id))?;
    let (stances, limits) = (frg_pose::Library::builtin(), Limits::builtin(skel));
    let (before, amount) = (PoseState::default(), strike.amount.clamp(0.0, 1.0));
    let hands = match strike.hands.as_str() {
        "left" => Hands::Left,
        "right" => Hands::Right,
        _ => Hands::Both,
    };
    let state = match row.category {
        Category::Full => held.full(skel, &stances, &limits, &before, &strike.id, amount, strike.mirrored)?,
        Category::Hands => held.hand(skel, &stances, &limits, &before, &strike.id, hands, amount)?,
        _ => before,
    };
    state.solve(skel, &stances, &limits)
}

/// The locals of a solved pose in the order of the base's joints.
pub fn locals(library: &mut Library, spec: &Spec, skel: &Skeleton, solved: &Solved) -> Result<Vec<Mat4>, String> {
    if spec.base()?.source == Source::Meshes {
        return Ok(library.rigged(spec, 0)?.locals(solved));
    }
    let (model, _) = library.model(spec)?;
    let made = applied(library, spec, &spec.sliders)?;
    Ok(frg_pose::evaluate(&model, &made.shape, skel, solved, spec.correctives)?.body.locals)
}

/// The joints of a base at rest, without its meshes, for a motion or a pose.
pub fn bones(library: &mut Library, spec: &Spec) -> Result<Character, String> {
    let mut character = if spec.base()?.source == Source::Meshes {
        Character::from_document(&library.rigged(spec, 0)?.document)?
    } else {
        let (model, _) = library.model(spec)?;
        let made = applied(library, spec, &spec.sliders)?;
        Character::from_document(&model.rigged(&made.shape, &options(&made, spec))?)?
    };
    character.parts.clear();
    character.morph_weights.clear();
    Ok(character)
}

/// A pose of the library on a base: the turn of every bone it moves, by its name in the made GLB, where the hips
/// stand, and the face that goes with it.
pub fn pose(library: &mut Library, spec: &Spec, strike: &Strike) -> Result<Value, String> {
    let held = library.poses(&Path::new(&strike.pack).join("poses.json"))?;
    let row = held.poses.iter().find(|p| p.id == strike.id).ok_or_else(|| format!("there is no pose called {}", strike.id))?;
    let amount = strike.amount.clamp(0.0, 1.0);
    let face = held.face(&strike.id, &FacePose::default(), amount, strike.mirrored).unwrap_or_default();
    let mut out = json!({ "id": row.id, "name": row.name, "category": row.category.as_str(), "shapes": face.controls, "gaze": face.gaze });
    if !matches!(row.category, Category::Full | Category::Hands) {
        return Ok(out);
    }
    let (skel, _) = skeleton(library, spec)?;
    if !held.supports(&skel, &strike.id) {
        return Err(format!("{} has no turns for this base", row.name));
    }
    let solved = strike_solved(library, &skel, strike)?;
    let posed = locals(library, spec, &skel, &solved)?;
    let character = bones(library, spec)?;
    let game = GameMap::new(&character, &map_of(spec)?, &GameTable::builtin())?;
    let parents = game.parents(&character);
    let frame = ClipFrames { name: String::new(), times: vec![0.0], locals: vec![game.locals(&character, &posed, &parents)] };
    let mut turns: BTreeMap<&str, [f32; 4]> = BTreeMap::new();
    let mut hips = None;
    let fingers = ["Thumb", "Index", "Middle", "Ring", "Little"];
    for ((_, name), m) in game.kept.iter().zip(&frame.locals[0]) {
        let (_, turn, at) = m.to_scale_rotation_translation();
        let finger = fingers.iter().any(|f| name.contains(f));
        let mine = strike.hands == "both" || strike.hands.is_empty() || name.to_lowercase().starts_with(&strike.hands);
        if row.category == Category::Full || (finger && mine) {
            turns.insert(name, turn.normalize().to_array());
        }
        if name == "Hips" && row.category == Category::Full {
            hips = Some(at.to_array());
        }
    }
    out["bones"] = json!(turns);
    out["hips"] = json!(hips);
    Ok(out)
}
