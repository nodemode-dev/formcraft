use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const FAMILY: [&str; 2] = ["formcut", "formvfx"];
const PATH_LIMIT: usize = 4096;

fn family(app: &str) -> Result<&'static str, String> {
    FAMILY
        .iter()
        .copied()
        .find(|name| *name == app)
        .ok_or_else(|| "That app is not one formcraft can start.".to_string())
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from)
}

#[cfg(any(target_os = "macos", windows))]
fn named_entry(dir: &Path, wanted: &str) -> Option<PathBuf> {
    std::fs::read_dir(dir)
        .ok()?
        .filter_map(Result::ok)
        .find(|entry| entry.file_name().to_string_lossy().eq_ignore_ascii_case(wanted))
        .map(|entry| entry.path())
}

#[cfg(target_os = "macos")]
fn locate(app: &str) -> Option<PathBuf> {
    let bundle = format!("{app}.app");
    let mut roots = vec![PathBuf::from("/Applications")];
    if let Some(home) = home() {
        roots.push(home.join("Applications"));
    }
    roots.iter().find_map(|root| named_entry(root, &bundle)).filter(|found| found.is_dir())
}

#[cfg(windows)]
fn locate(app: &str) -> Option<PathBuf> {
    let exe = format!("{app}.exe");
    let programs = std::env::var_os("LOCALAPPDATA").map(|base| PathBuf::from(base).join("Programs"))?;
    let folder = named_entry(&programs, app)?;
    named_entry(&folder, &exe).filter(|found| found.is_file())
}

#[cfg(not(any(target_os = "macos", windows)))]
fn locate(app: &str) -> Option<PathBuf> {
    use std::os::unix::fs::PermissionsExt;
    let runnable = |path: &Path| path.is_file() && std::fs::metadata(path).is_ok_and(|meta| meta.permissions().mode() & 0o111 != 0);
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|raw| std::env::split_paths(&raw).collect()).unwrap_or_default();
    if let Some(home) = home() {
        dirs.push(home.join(".local").join("bin"));
    }
    dirs.push(PathBuf::from("/opt").join(app));
    dirs.push(PathBuf::from("/opt").join(app).join("bin"));
    dirs.push(PathBuf::from("/usr/local/bin"));
    dirs.push(PathBuf::from("/usr/bin"));
    if let Some(found) = dirs.iter().map(|dir| dir.join(app)).find(|candidate| runnable(candidate)) {
        return Some(found);
    }
    let opt = PathBuf::from("/opt").join(app);
    runnable(&opt).then_some(opt)
}

fn found(app: &str) -> Option<PathBuf> {
    crate::formportal_paths::program(app).or_else(|| locate(app))
}

#[tauri::command(async)]
pub fn find_family_app(app: String) -> Result<Option<String>, String> {
    let app = family(&app)?;
    Ok(found(app).map(|found| found.to_string_lossy().into_owned()))
}

fn start(program: &Path, file: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg("-a").arg(program).arg(file);
        command
    };
    #[cfg(windows)]
    let mut command = {
        use std::os::windows::process::CommandExt;
        let mut command = Command::new(program);
        command.creation_flags(0x0800_0000).arg(file);
        command
    };
    #[cfg(not(any(target_os = "macos", windows)))]
    let mut command = {
        let mut command = Command::new(program);
        command.arg(file);
        command
    };
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "The app could not be started.".to_string())?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[tauri::command(async)]
pub fn launch_app_with_path(app: String, path: String) -> Result<(), String> {
    let app = family(&app)?;
    if path.is_empty() || path.len() > PATH_LIMIT {
        return Err("That file path cannot be opened.".to_string());
    }
    let file = std::fs::canonicalize(Path::new(&path)).map_err(|_| "That file does not exist.".to_string())?;
    if !file.is_file() {
        return Err("That path is not a file.".to_string());
    }
    let program = found(app).ok_or_else(|| format!("{app} is not installed on this computer."))?;
    start(&program, &file)
}
