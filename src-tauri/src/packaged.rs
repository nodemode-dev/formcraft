use std::path::{Path, PathBuf};
use std::process::Command;

const ENGINE: &str = if cfg!(windows) { "formcraft-engine.exe" } else { "formcraft-engine" };
const LAUNCHER: &str = "mcp_stdio.py";

pub fn engine_program() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    [dir.join("../Resources/engine").join(ENGINE), dir.join("engine").join(ENGINE), dir.join(ENGINE)]
        .into_iter()
        .find(|program| program.is_file())
}

fn launcher_script() -> Option<PathBuf> {
    let mut starts: Vec<PathBuf> = Vec::new();
    #[cfg(debug_assertions)]
    starts.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")));
    if let Ok(cwd) = std::env::current_dir() {
        starts.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        starts.push(exe);
    }
    starts
        .iter()
        .flat_map(|start| start.ancestors())
        .map(|dir| dir.join("setup").join(LAUNCHER))
        .find(|script| script.is_file())
}

fn python_for(script: &Path) -> PathBuf {
    if let Some(program) = std::env::var("FORMCRAFT_PYTHON").ok().filter(|value| !value.is_empty()) {
        return PathBuf::from(program);
    }
    let inside = if cfg!(windows) { "Scripts/python.exe" } else { "bin/python" };
    script
        .parent()
        .and_then(Path::parent)
        .into_iter()
        .flat_map(|root| ["venv", ".venv"].map(|folder| root.join("backend").join(folder).join(inside)))
        .find(|program| program.is_file())
        .unwrap_or_else(|| PathBuf::from(if cfg!(windows) { "python" } else { "python3" }))
}

fn exit_code(status: std::process::ExitStatus) -> i32 {
    if let Some(code) = status.code() {
        return code;
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(signal) = status.signal() {
            return 128 + signal;
        }
    }
    1
}

pub fn mcp_words(args: &[String]) -> Option<&[String]> {
    match args {
        [first, second, rest @ ..] if first == "run" && second == "mcp" => Some(rest),
        [first, rest @ ..] if first == "mcp" || first == "--mcp" => Some(rest),
        _ => None,
    }
}

pub fn run_mcp(args: &[String]) -> i32 {
    let mut command = if let Some(program) = engine_program() {
        let mut command = Command::new(program);
        command.arg("mcp");
        command
    } else if let Some(script) = launcher_script() {
        let mut command = Command::new(python_for(&script));
        command.arg(&script);
        command
    } else {
        eprintln!("formcraft mcp: the engine program was not found beside the app, and setup/{LAUNCHER} was not found from here. Run it from a checkout with ./formcraft mcp.");
        return 2;
    };
    command.args(args);
    match command.status() {
        Ok(status) => exit_code(status),
        Err(err) => {
            eprintln!("formcraft mcp: could not start the engine ({err}).");
            1
        }
    }
}
