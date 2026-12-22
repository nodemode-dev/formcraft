mod bake;
mod dress;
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
mod shell;
mod spec;

pub use bake::{bake, bare, fit, Baked};
pub use dress::dress;
pub use garment::Garment;
pub use library::{sliders, Library};
pub use look::looks;
pub use motion::{motion, motions, Play};
pub use pose::{pose, poses, Strike};
pub use spec::{Base, Source, Spec, Worn, BASES};

pub const FORM3D: &str = "0.17.0";
pub const CORRECTIVES_WARNING: &str = frg_body::CORRECTIVES_WARNING;
