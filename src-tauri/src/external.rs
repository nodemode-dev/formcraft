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
