mod bake;
mod eyes;
mod figure;
mod garment;
mod gnm;
mod hair;
mod library;
mod look;
mod marks;
mod motion;
mod mouth;
mod pose;
#[allow(dead_code)]
mod settle;
mod spec;
mod tailor;
mod worn;

pub use bake::{bake, bare, fit, Baked};
pub use garment::Garment;
pub use library::{sliders, Library};
pub use look::looks;
pub use motion::{motion, motions, Play};
pub use pose::{pose, poses, Strike};
pub use spec::{Base, Source, Spec, Worn, BASES};

pub const FORM3D: &str = "0.17.1";
pub const CORRECTIVES_WARNING: &str = frg_body::CORRECTIVES_WARNING;
