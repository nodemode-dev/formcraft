mod bake;
mod garment;
mod library;
mod look;
mod motion;
mod shorts;
mod spec;

pub use bake::{bake, fit, Baked};
pub use garment::Garment;
pub use library::{sliders, Library};
pub use look::looks;
pub use motion::{motion, motions, Play};
pub use spec::{Base, Spec, Worn, BASES};

pub const FORM3D: &str = "0.15.0";
