use std::path::Path;

use form3d_export::{sample_clip, ClipFrames, GameTable, GlbOptions};
use frg_motion::{idle, retarget, solved, Clip, IdleOptions, Index, NameMap, Options, Playback};
use frg_pose::Skeleton;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::bake::Baked;
use crate::figure::{applied, map_of, skeleton};
use crate::library::{read, Library};
use crate::pose::bones;
use crate::spec::Spec;

const FPS: f32 = 30.0;
const IDLES: &[(&str, &str, &str, f32)] = &[("idle:relaxed", "Idle, relaxed", "relaxed", 1.0), ("idle:lively", "Idle, lively", "relaxed", 1.8)];

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Play {
    pub pack: String,
    pub clip: String,
    pub name: String,
    pub in_place: bool,
}

fn index(pack: &str) -> Result<Index, String> {
    Index::from_bytes(&read(&Path::new(pack).join("index.f3midx"))?)
}

pub fn motions(pack: &str) -> Result<Value, String> {
    let made = IDLES.iter().map(|(id, name, _, _)| json!({ "id": id, "name": name, "category": "idle", "performer": "", "seconds": IdleOptions::default().seconds, "travels": false, "made": true }));
    if pack.is_empty() {
        return Ok(made.collect());
    }
    let rows = index(pack)?.entries;
    let packed = rows.iter().map(|e| {
        json!({
            "id": e.path, "name": e.name, "category": e.category, "performer": format!("{:?}", e.performer).to_lowercase(),
            "seconds": e.seconds, "travels": e.root_motion.as_str() != "in_place", "made": false,
        })
    });
    Ok(made.chain(packed).collect())
}

fn clip_for(play: &Play, skel: &Skeleton, target: &NameMap) -> Result<Clip, String> {
    if let Some((_, _, stance, amount)) = IDLES.iter().find(|i| i.0 == play.clip) {
        return idle(skel, &frg_pose::Library::builtin(), &IdleOptions { stance: stance.to_string(), amount: *amount, ..IdleOptions::default() });
    }
    let entry = index(&play.pack)?.entries.into_iter().find(|e| e.path == play.clip).ok_or_else(|| format!("there is no motion called {}", play.clip))?;
    let pack = Path::new(&play.pack);
    let clip = Clip::from_bytes(&read(&pack.join(&entry.path))?)?;
    let source = NameMap::from_bytes(&read(&pack.join(&entry.map))?)?;
    Ok(retarget(&clip, &source, skel, target, &Options::default())?.clip)
}

pub fn motion(library: &mut Library, spec: &Spec, play: &Play) -> Result<Baked, String> {
    let spec = &Spec { correctives: false, strike: None, ..spec.clone() };
    let map = map_of(spec)?;
    let (skel, rig) = skeleton(library, spec)?;
    let clip = clip_for(play, &skel, &map)?;
    let seen = Playback { wrap: false, in_place: play.in_place };
    let mut frames = match &rig {
        Some(rig) => {
            let count = ((clip.duration() * FPS).round() as usize).max(1) + 1;
            let times: Vec<f32> = (0..count).map(|i| (i as f32 / FPS).min(clip.duration())).collect();
            let locals = times.iter().map(|t| rig.locals(&solved(&skel, &clip.sample(*t, seen)))).collect();
            ClipFrames { name: String::new(), times, locals }
        }
        None => {
            let (model, _) = library.model(spec)?;
            sample_clip(&model, &applied(library, spec, &spec.sliders)?.shape, &skel, &clip, FPS, seen)?
        }
    };
    frames.name = if play.name.is_empty() { clip.name.clone() } else { play.name.clone() };
    let mut character = bones(library, spec)?;
    character.name = "motion".into();
    let seconds = clip.duration();
    let glb = form3d_export::game(&character, &map, &GameTable::builtin(), &[frames], &GlbOptions::default())?;
    Ok(Baked { glb, info: json!({ "seconds": seconds, "travelM": clip.travel().length() }) })
}
