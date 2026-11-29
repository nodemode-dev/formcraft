use std::process::Command;

use tauri::{Url, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::file_manager::launch;

const HOSTS: [&str; 7] = [
    "fal.ai",
    "www.fal.ai",
    "docs.fal.ai",
    "platform.worldlabs.ai",
    "docs.worldlabs.ai",
    "worldlabs.ai",
    "github.com",
];
const URL_LIMIT: usize = 2048;
const TITLE_LIMIT: usize = 120;
const TITLE_DEFAULT: &str = "Choose a folder";
const SAVE_TITLE_DEFAULT: &str = "Save file";
const OPEN_TITLE_DEFAULT: &str = "Open file";
const NAME_LIMIT: usize = 200;
const FILTER_LIMIT: usize = 8;
const EXTENSION_LIMIT: usize = 16;
const EXTENSION_LEN: usize = 12;

fn checked(raw: &str) -> Result<Url, String> {
    if raw.len() > URL_LIMIT {
        return Err("That web address is too long to open.".to_string());
    }
    let url = Url::parse(raw).map_err(|_| "That is not a web address formcraft can open.".to_string())?;
    if url.scheme() != "https" {
        return Err("Only https links can be opened.".to_string());
    }
    if !url.host_str().is_some_and(|host| HOSTS.contains(&host)) {
        return Err("That site is not on the list of sites formcraft opens.".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() || url.port().is_some() {
        return Err("Links with a login or a port number are not opened.".to_string());
    }
    Ok(url)
}

#[tauri::command(async)]
pub fn open_url(url: String) -> Result<(), String> {
    let url = checked(&url)?;
    open(url.as_str())
}

#[cfg(target_os = "macos")]
fn open(target: &str) -> Result<(), String> {
    browser(Command::new("open").arg(target))
}

#[cfg(windows)]
fn open(target: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let mut command = Command::new("rundll32.exe");
    command.creation_flags(0x0800_0000).arg("url.dll,FileProtocolHandler").arg(target);
    browser(&mut command)
}

#[cfg(not(any(target_os = "macos", windows)))]
fn open(target: &str) -> Result<(), String> {
    browser(Command::new("xdg-open").arg(target))
}

fn browser(command: &mut Command) -> Result<(), String> {
    launch(command).map_err(|_| "The web browser could not be opened.".to_string())
}

fn dialog_title(raw: &str) -> String {
    let title: String = raw.chars().filter(|c| !c.is_control()).take(TITLE_LIMIT).collect();
    let title = title.trim();
    if title.is_empty() { TITLE_DEFAULT.to_string() } else { title.to_string() }
}

#[tauri::command]
pub async fn pick_folder(app: tauri::AppHandle, window: WebviewWindow, title: String) -> Result<Option<String>, String> {
    let title = dialog_title(&title);
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_title(title)
            .set_parent(&window)
            .set_can_create_directories(true)
            .blocking_pick_folder();
        match picked {
            None => Ok(None),
            Some(folder) => folder
                .into_path()
                .map(|path| Some(path.to_string_lossy().into_owned()))
                .map_err(|_| "That folder could not be read.".to_string()),
        }
    })
    .await
    .map_err(|_| "The folder dialog stopped unexpectedly.".to_string())?
}

fn suggested_name(raw: &str) -> String {
    let last = raw.rsplit(['/', '\\']).next().unwrap_or("");
    let name: String = last.chars().filter(|c| !c.is_control()).take(NAME_LIMIT).collect();
    name.trim().to_string()
}

#[tauri::command]
pub async fn pick_save_path(
    app: tauri::AppHandle,
    window: WebviewWindow,
    title: String,
    default_name: String,
    default_dir: Option<String>,
    filters: Option<Vec<OpenFilter>>,
) -> Result<Option<String>, String> {
    let title = dialog_title(&title);
    let title = if title == TITLE_DEFAULT { SAVE_TITLE_DEFAULT.to_string() } else { title };
    let name = suggested_name(&default_name);
    let folder = default_dir.map(std::path::PathBuf::from).filter(|dir| dir.is_absolute() && dir.is_dir());
    let filters = clean_filters(filters.unwrap_or_default());
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app.dialog().file().set_title(title).set_parent(&window).set_can_create_directories(true);
        if let Some(folder) = folder {
            dialog = dialog.set_directory(folder);
        }
        for (label, extensions) in &filters {
            let list: Vec<&str> = extensions.iter().map(String::as_str).collect();
            dialog = dialog.add_filter(label.as_str(), &list);
        }
        if !name.is_empty() {
            dialog = dialog.set_file_name(name);
        }
        match dialog.blocking_save_file() {
            None => Ok(None),
            Some(file) => file
                .into_path()
                .map(|path| Some(path.to_string_lossy().into_owned()))
                .map_err(|_| "That location could not be read.".to_string()),
        }
    })
    .await
    .map_err(|_| "The save dialog stopped unexpectedly.".to_string())?
}

#[derive(serde::Deserialize)]
pub struct OpenFilter {
    name: String,
    extensions: Vec<String>,
}

fn clean_filters(raw: Vec<OpenFilter>) -> Vec<(String, Vec<String>)> {
    raw.into_iter()
        .take(FILTER_LIMIT)
        .filter_map(|filter| {
            let mut extensions: Vec<String> = Vec::new();
            for raw in filter.extensions.iter().take(EXTENSION_LIMIT) {
                let plain = raw.trim().trim_start_matches('.');
                if plain.is_empty() || plain.len() > EXTENSION_LEN || !plain.chars().all(|c| c.is_ascii_alphanumeric()) {
                    continue;
                }
                for variant in [plain.to_ascii_lowercase(), plain.to_ascii_uppercase()] {
                    if !extensions.contains(&variant) {
                        extensions.push(variant);
                    }
                }
            }
            if extensions.is_empty() {
                return None;
            }
            let name: String = filter.name.chars().filter(|c| !c.is_control()).take(TITLE_LIMIT).collect();
            let name = name.trim();
            Some((if name.is_empty() { "Files".to_string() } else { name.to_string() }, extensions))
        })
        .collect()
}

#[tauri::command]
pub async fn pick_open_path(app: tauri::AppHandle, window: WebviewWindow, title: String, filters: Vec<OpenFilter>) -> Result<Option<String>, String> {
    let title = dialog_title(&title);
    let title = if title == TITLE_DEFAULT { OPEN_TITLE_DEFAULT.to_string() } else { title };
    let filters = clean_filters(filters);
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app.dialog().file().set_title(title).set_parent(&window);
        for (name, extensions) in &filters {
            let list: Vec<&str> = extensions.iter().map(String::as_str).collect();
            dialog = dialog.add_filter(name.as_str(), &list);
        }
        match dialog.blocking_pick_file() {
            None => Ok(None),
            Some(file) => file
                .into_path()
                .map(|path| Some(path.to_string_lossy().into_owned()))
                .map_err(|_| "That file could not be read.".to_string()),
        }
    })
    .await
    .map_err(|_| "The open dialog stopped unexpectedly.".to_string())?
}
