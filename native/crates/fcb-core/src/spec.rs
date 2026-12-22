use std::collections::BTreeMap;

use serde::Deserialize;

use crate::gnm::Face;
use crate::pose::Strike;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Source {
    Meshes,
    Bodies,
}

pub struct Base {
    pub id: &'static str,
    pub file: &'static str,
    pub motion: &'static str,
    pub source: Source,
}

const fn mesh(id: &'static str, file: &'static str) -> Base {
    Base { id, file, motion: file, source: Source::Meshes }
}

pub const BASES: &[Base] = &[
    mesh("blender-female", "body-female-realistic"),
    mesh("blender-male", "body-male-realistic"),
    mesh("stylized-female", "body-female-stylized"),
    mesh("stylized-male", "body-male-stylized"),
    Base { id: "mhr", file: "mhr-lod1", motion: "mhr", source: Source::Bodies },
    Base { id: "mpfb2", file: "mpfb2", motion: "mpfb", source: Source::Bodies },
];

pub const SHORTS: &str = "builtin:shorts";
pub const TEE: &str = "builtin:tshirt";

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
    pub meshes: String,
    pub groom: String,
    pub gnm: String,
    pub base: String,
    pub head: String,
    pub face: Face,
    pub sliders: BTreeMap<String, f32>,
    pub look: BTreeMap<String, f32>,
    pub hair: String,
    pub brows: String,
    pub lashes: String,
    pub tone: BTreeMap<String, f32>,
    pub eyes: String,
    pub expressions: bool,
    pub correctives: bool,
    pub strike: Option<Strike>,
}

impl Spec {
    pub fn base(&self) -> Result<&'static Base, String> {
        BASES.iter().find(|b| b.id == self.base).ok_or_else(|| format!("there is no body base called {}; the bases are {}", self.base, BASES.iter().map(|b| b.id).collect::<Vec<_>>().join(", ")))
    }
}
