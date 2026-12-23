const APP_COMMANDS: &[&str] = &[
    "app_ready",
    "set_window_title",
    "text_edit",
    "engine_info",
    "reveal_path",
    "open_url",
    "pick_folder",
    "pick_save_path",
    "pick_open_path",
    "find_family_app",
    "launch_app_with_path",
    "take_open_paths",
    "app_restart",
    "updater_ready",
    "desktop_entry_status",
    "desktop_entry_set",
    "ui_scale_get",
    "ui_scale_set",
    "window_store_set",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS)),
    )
    .expect("failed to run the Tauri build step");
}
