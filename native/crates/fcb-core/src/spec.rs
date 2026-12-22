use std::collections::BTreeMap;

use serde::Deserialize;

pub struct Base {
    pub id: &'static str,
    pub file: &'static str,
    pub motion: &'static str,
}

pub const BASES: &[Base] = &[Base { id: "mhr", file: "mhr-lod1", motion: "mhr" }, Base { id: "mpfb2", file: "mpfb2", motion: "mpfb" }];

pub const SHORTS: &str = "builtin:shorts";

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Worn {
    pub path: String,
    pub name: String,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Spec {
    pub wear: Vec<Worn>,
    pub bodies: String,
    pub base: String,
    pub sliders: BTreeMap<String, f32>,
    pub look: BTreeMap<String, f32>,
    pub expressions: bool,
    pub correctives: bool,
}

impl Spec {
    pub fn base(&self) -> Result<&'static Base, String> {
        BASES.iter().find(|b| b.id == self.base).ok_or_else(|| format!("there is no body base called {}; the bases are {}", self.base, BASES.iter().map(|b| b.id).collect::<Vec<_>>().join(", ")))
    }
}
