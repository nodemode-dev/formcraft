use std::path::PathBuf;

const ENGINE: &str = if cfg!(windows) { "formcraft-engine.exe" } else { "formcraft-engine" };

pub fn engine_program() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    [dir.join("../Resources/engine").join(ENGINE), dir.join("engine").join(ENGINE), dir.join(ENGINE)]
        .into_iter()
        .find(|program| program.is_file())
}
