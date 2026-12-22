use std::sync::Mutex;

use fcb_core::{Library, Play, Spec, Strike, Worn};
use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;
use pyo3::types::PyBytes;

fn bad(message: String) -> PyErr {
    PyValueError::new_err(message)
}

#[pyclass]
struct Engine {
    library: Mutex<Library>,
}

impl Engine {
    fn with<T: Send>(&self, py: Python<'_>, work: impl FnOnce(&mut Library) -> Result<T, String> + Send) -> PyResult<T> {
        py.detach(|| {
            let mut library = self.library.lock().unwrap_or_else(|held| held.into_inner());
            work(&mut library)
        })
        .map_err(bad)
    }
}

#[pymethods]
impl Engine {
    #[new]
    fn new() -> Self {
        Engine { library: Mutex::new(Library::default()) }
    }

    fn sliders(&self, py: Python<'_>, bodies: &str) -> PyResult<String> {
        self.with(py, |library| fcb_core::sliders(library, bodies)).map(|v| v.to_string())
    }

    fn fit<'py>(&self, py: Python<'py>, spec: &str, glb: &[u8], name: &str) -> PyResult<Bound<'py, PyBytes>> {
        let spec: Spec = serde_json::from_str(spec).map_err(|e| bad(format!("the character does not read: {e}")))?;
        let fitted = self.with(py, |library| fcb_core::fit(library, &spec, glb, name))?;
        Ok(PyBytes::new(py, &fitted))
    }

    fn bake<'py>(&self, py: Python<'py>, spec: &str) -> PyResult<(Bound<'py, PyBytes>, String)> {
        let spec: Spec = serde_json::from_str(spec).map_err(|e| bad(format!("the character does not read: {e}")))?;
        let baked = self.with(py, |library| fcb_core::bake(library, &spec))?;
        Ok((PyBytes::new(py, &baked.glb), baked.info.to_string()))
    }

    fn bare<'py>(&self, py: Python<'py>, spec: &str) -> PyResult<Bound<'py, PyBytes>> {
        let spec: Spec = serde_json::from_str(spec).map_err(|e| bad(format!("the character does not read: {e}")))?;
        let body = self.with(py, |library| fcb_core::bare(library, &spec))?;
        Ok(PyBytes::new(py, &body))
    }

    fn dress<'py>(&self, py: Python<'py>, file: &str, bones: &str, wear: &str) -> PyResult<Bound<'py, PyBytes>> {
        let bones = serde_json::from_str(bones).map_err(|e| bad(format!("the bones do not read: {e}")))?;
        let wear: Vec<Worn> = serde_json::from_str(wear).map_err(|e| bad(format!("the clothes do not read: {e}")))?;
        let made = py.detach(|| fcb_core::dress(&std::fs::read(file).map_err(|e| format!("the character file could not be read ({e}); install its pack again"))?, &bones, &wear)).map_err(bad)?;
        Ok(PyBytes::new(py, &made))
    }

    fn poses(&self, py: Python<'_>, pack: &str) -> PyResult<String> {
        self.with(py, |library| fcb_core::poses(library, pack)).map(|v| v.to_string())
    }

    fn pose(&self, py: Python<'_>, spec: &str, strike: &str) -> PyResult<String> {
        let spec: Spec = serde_json::from_str(spec).map_err(|e| bad(format!("the character does not read: {e}")))?;
        let strike: Strike = serde_json::from_str(strike).map_err(|e| bad(format!("the pose does not read: {e}")))?;
        self.with(py, |library| fcb_core::pose(library, &spec, &strike)).map(|v| v.to_string())
    }

    fn motion<'py>(&self, py: Python<'py>, spec: &str, play: &str) -> PyResult<(Bound<'py, PyBytes>, String)> {
        let spec: Spec = serde_json::from_str(spec).map_err(|e| bad(format!("the character does not read: {e}")))?;
        let play: Play = serde_json::from_str(play).map_err(|e| bad(format!("the motion does not read: {e}")))?;
        let baked = self.with(py, |library| fcb_core::motion(library, &spec, &play))?;
        Ok((PyBytes::new(py, &baked.glb), baked.info.to_string()))
    }
}

#[pyfunction]
fn motions(pack: &str) -> PyResult<String> {
    fcb_core::motions(pack).map(|v| v.to_string()).map_err(bad)
}

#[pyfunction]
fn looks() -> String {
    fcb_core::looks().to_string()
}

#[pyfunction]
fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[pyfunction]
fn form3d() -> &'static str {
    fcb_core::FORM3D
}

#[pyfunction]
fn bases() -> Vec<&'static str> {
    fcb_core::BASES.iter().map(|b| b.id).collect()
}

#[pyfunction]
fn correctives_warning() -> &'static str {
    fcb_core::CORRECTIVES_WARNING
}

#[pymodule]
fn fcb_engine(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_class::<Engine>()?;
    m.add_function(wrap_pyfunction!(correctives_warning, m)?)?;
    m.add_function(wrap_pyfunction!(version, m)?)?;
    m.add_function(wrap_pyfunction!(form3d, m)?)?;
    m.add_function(wrap_pyfunction!(bases, m)?)?;
    m.add_function(wrap_pyfunction!(motions, m)?)?;
    m.add_function(wrap_pyfunction!(looks, m)?)?;
    Ok(())
}
