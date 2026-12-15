use std::path::{Path, PathBuf};

const PREFS_FILE: &str = "preferences.json";
const STATE_FILE: &str = "installed.json";
const CHANNELS: [&str; 3] = ["stable", "beta", "nightly"];
const DEPTH: usize = 4;

fn home() -> PathBuf {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."))
}

pub fn portal_root() -> PathBuf {
    if let Some(root) = std::env::var_os("FORMPORTAL_ROOT").filter(|root| !root.is_empty()) {
        return PathBuf::from(root);
    }
    if cfg!(target_os = "macos") {
        let support = home().join("Library").join("Application Support");
        let (new, old) = (support.join("studio.formai.portal"), support.join("dev.formai.portal"));
        if old.is_dir() && !new.exists() { old } else { new }
    } else if cfg!(windows) {
        std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|| home().join("AppData").join("Local")).join("FormPortal")
    } else {
        std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).unwrap_or_else(|| home().join(".local").join("share")).join("formportal")
    }
}

fn read(path: &Path) -> serde_json::Value {
    std::fs::read_to_string(path).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or(serde_json::Value::Null)
}

fn chosen(value: &serde_json::Value) -> Option<PathBuf> {
    value.as_str().filter(|text| !text.trim().is_empty()).map(PathBuf::from)
}

pub fn apps_folder(product: &str) -> PathBuf {
    let root = portal_root();
    let prefs = read(&root.join(PREFS_FILE));
    chosen(&prefs["app_folders"][product]).or_else(|| chosen(&prefs["apps_folder"])).unwrap_or_else(|| root.join("apps"))
}

pub fn install_path(product: &str, channel: &str) -> Option<PathBuf> {
    let state = read(&portal_root().join(STATE_FILE));
    state["installs"]
        .as_array()?
        .iter()
        .find(|install| install["product"].as_str() == Some(product) && install["channel"].as_str() == Some(channel))
        .and_then(|install| install["current"]["path"].as_str())
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
}

fn wanted(name: &str, product: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if cfg!(target_os = "macos") {
        lower == format!("{product}.app")
    } else if cfg!(windows) {
        lower == format!("{product}.exe")
    } else {
        lower == product || (lower.starts_with(product) && lower.ends_with(".appimage"))
    }
}

fn search(dir: &Path, product: &str, depth: usize) -> Option<PathBuf> {
    let mut entries: Vec<PathBuf> = std::fs::read_dir(dir).ok()?.filter_map(Result::ok).map(|entry| entry.path()).collect();
    entries.sort();
    if let Some(hit) = entries.iter().find(|path| path.file_name().is_some_and(|name| wanted(&name.to_string_lossy(), product))) {
        return Some(hit.clone());
    }
    if depth == 0 {
        return None;
    }
    entries.iter().filter(|path| path.is_dir()).find_map(|path| search(path, product, depth - 1))
}

pub fn program(product: &str) -> Option<PathBuf> {
    CHANNELS
        .iter()
        .find_map(|channel| {
            let found = install_path(product, channel)?;
            if found.file_name().is_some_and(|name| wanted(&name.to_string_lossy(), product)) && found.exists() {
                return Some(found);
            }
            found.is_dir().then(|| search(&found, product, DEPTH)).flatten()
        })
        .or_else(|| {
            let folder = apps_folder(product).join(product);
            folder.is_dir().then(|| search(&folder, product, DEPTH)).flatten()
        })
}
