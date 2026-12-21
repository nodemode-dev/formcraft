mod bake;
mod garment;
mod library;
mod shorts;
mod spec;

pub use bake::{bake, fit, Baked};
pub use garment::Garment;
pub use library::{sliders, Library};
pub use spec::{Base, Spec, Worn, BASES};

pub const FORM3D: &str = "0.15.0";
