mod bake;
mod library;
mod spec;

pub use bake::{bake, Baked};
pub use library::{sliders, Library};
pub use spec::{Base, Spec, BASES};

pub const FORM3D: &str = "0.15.0";
