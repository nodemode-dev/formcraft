use tauri::plugin::TauriPlugin;
use tauri::Wry;

#[cfg(target_os = "linux")]
fn data_folder() -> std::path::PathBuf {
    use std::path::PathBuf;
    let var = |name: &str| std::env::var_os(name).filter(|value| !value.is_empty()).map(PathBuf::from);
    let home = || var("HOME").unwrap_or_default();
    let folder = match var("FORMCRAFT_DATA_DIR") {
        Some(dir) => match dir.strip_prefix("~/") {
            Ok(rest) => home().join(rest),
            Err(_) => dir,
        },
        None => match var("XDG_DATA_HOME").filter(|base| base.is_absolute()) {
            Some(base) => base.join("formcraft"),
            None => home().join(".local").join("share").join("formcraft"),
        },
    };
    let absolute = std::path::absolute(&folder).unwrap_or(folder);
    std::fs::canonicalize(&absolute).unwrap_or(absolute)
}

#[cfg(target_os = "linux")]
fn dbus_id() -> String {
    let hash = data_folder()
        .to_string_lossy()
        .bytes()
        .fold(0xcbf2_9ce4_8422_2325u64, |hash, byte| (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3));
    format!("ai.nodemode.formcraft.d{hash:016x}")
}

pub fn plugin() -> TauriPlugin<Wry> {
    let builder = tauri_plugin_single_instance::Builder::<Wry>::new().callback(|app, args, cwd| {
        crate::opens::push(app, crate::opens::from_args(&args, Some(&cwd)));
        crate::opens::bring_forward(app);
    });
    #[cfg(target_os = "linux")]
    let builder = builder.dbus_id(dbus_id());
    builder.build()
}
