use tauri::AppHandle;

use crate::{engine, window_state};

#[tauri::command]
pub fn app_restart(handle: AppHandle) {
    window_state::flush(&handle);
    engine::stop(&handle);
    handle.restart();
}

#[tauri::command]
pub fn updater_ready(handle: AppHandle) -> bool {
    handle
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|section| section.get("pubkey"))
        .and_then(|key| key.as_str())
        .is_some_and(|key| !key.trim().is_empty())
}
