use std::path::Path;

pub fn desktop_titlebar(data_dir: &str) -> bool {
    if !cfg!(target_os = "linux") {
        return false;
    }
    std::fs::read_to_string(Path::new(data_dir).join("settings").join("settings.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|value| value["window"]["desktopTitleBar"].as_bool())
        .unwrap_or(false)
}

pub fn mode(data_dir: &str) -> &'static str {
    if cfg!(target_os = "macos") {
        "mac"
    } else if desktop_titlebar(data_dir) {
        "desktop"
    } else {
        "own"
    }
}

pub fn script(mode: &str) -> String {
    format!("window.__FORMCRAFT_TITLEBAR__ = {mode:?};")
}
