use std::path::Path;
use std::process::{Command, Stdio};

#[tauri::command(async)]
pub fn reveal_path(path: String) -> Result<(), String> {
    let target = std::fs::canonicalize(Path::new(&path)).map_err(|_| "That path does not exist.".to_string())?;
    reveal(&target)
}

#[cfg(target_os = "macos")]
fn reveal(target: &Path) -> Result<(), String> {
    launch(Command::new("open").arg("-R").arg(target))
}

#[cfg(windows)]
fn reveal(target: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let plain = target.to_string_lossy();
    let plain = plain.strip_prefix(r"\\?\").unwrap_or(&plain);
    let mut command = Command::new("explorer.exe");
    command.creation_flags(0x0800_0000).raw_arg(format!("/select,\"{plain}\""));
    launch(&mut command)
}

#[cfg(not(any(target_os = "macos", windows)))]
fn reveal(target: &Path) -> Result<(), String> {
    let uri = file_uri(target);
    let shown = Command::new("dbus-send")
        .args([
            "--session",
            "--print-reply",
            "--reply-timeout=5000",
            "--dest=org.freedesktop.FileManager1",
            "--type=method_call",
            "/org/freedesktop/FileManager1",
            "org.freedesktop.FileManager1.ShowItems",
        ])
        .arg(format!("array:string:{uri}"))
        .arg("string:")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success());
    if shown {
        return Ok(());
    }
    let folder = if target.is_dir() { target } else { target.parent().unwrap_or(target) };
    launch(Command::new("xdg-open").arg(folder))
}

#[cfg(not(any(target_os = "macos", windows)))]
fn file_uri(target: &Path) -> String {
    use std::os::unix::ffi::OsStrExt;
    let mut uri = String::from("file://");
    for byte in target.as_os_str().as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' => uri.push(char::from(*byte)),
            other => uri.push_str(&format!("%{other:02X}")),
        }
    }
    uri
}

pub fn launch(command: &mut Command) -> Result<(), String> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "The file manager could not be opened.".to_string())?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}
