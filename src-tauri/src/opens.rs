use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, Runtime, State};

pub const EVENT: &str = "open-paths";
const EXTENSION: &str = "fcrft";
const LIMIT: usize = 64;

#[derive(Default)]
pub struct Queue(Mutex<Inner>);

#[derive(Default)]
struct Inner {
    ready: bool,
    paths: Vec<String>,
}

impl Inner {
    fn add(&mut self, paths: Vec<String>) -> Option<Vec<String>> {
        if self.ready {
            return Some(paths);
        }
        let room = LIMIT.saturating_sub(self.paths.len());
        let fresh: Vec<String> = paths.into_iter().filter(|path| !self.paths.contains(path)).take(room).collect();
        self.paths.extend(fresh);
        None
    }
}

fn accept(path: PathBuf, cwd: Option<&str>) -> Option<String> {
    let path = match cwd {
        Some(dir) if path.is_relative() => Path::new(dir).join(path),
        _ => path,
    };
    let named = path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case(EXTENSION));
    if !named || !path.is_file() {
        return None;
    }
    std::path::absolute(&path).ok().map(|full| full.to_string_lossy().into_owned())
}

fn gather(found: impl Iterator<Item = Option<String>>) -> Vec<String> {
    let mut paths: Vec<String> = Vec::new();
    for path in found.flatten() {
        if paths.len() < LIMIT && !paths.contains(&path) {
            paths.push(path);
        }
    }
    paths
}

pub fn from_args(args: &[String], cwd: Option<&str>) -> Vec<String> {
    gather(args.iter().skip(1).filter(|arg| !arg.starts_with('-')).map(|arg| {
        let path = match arg.strip_prefix("file://") {
            Some(_) => tauri::Url::parse(arg).ok()?.to_file_path().ok()?,
            None => PathBuf::from(arg),
        };
        accept(path, cwd)
    }))
}

#[cfg(target_os = "macos")]
pub fn from_urls(urls: &[tauri::Url]) -> Vec<String> {
    gather(urls.iter().map(|url| accept(url.to_file_path().ok()?, None)))
}

fn emit<R: Runtime>(app: &AppHandle<R>, paths: Vec<String>) {
    let _ = app.emit_to("main", EVENT, paths);
}

pub fn push<R: Runtime>(app: &AppHandle<R>, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    let queue = app.state::<Queue>();
    let send = match queue.0.lock() {
        Ok(mut inner) => inner.add(paths),
        Err(_) => None,
    };
    if let Some(paths) = send {
        emit(app, paths);
    }
}

pub fn release<R: Runtime>(app: &AppHandle<R>) {
    let queue = app.state::<Queue>();
    let waiting = match queue.0.lock() {
        Ok(mut inner) => {
            inner.ready = true;
            std::mem::take(&mut inner.paths)
        }
        Err(_) => Vec::new(),
    };
    if !waiting.is_empty() {
        emit(app, waiting);
    }
}

pub fn hold<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(mut inner) = app.state::<Queue>().0.lock() {
        inner.ready = false;
    }
}

pub fn bring_forward<R: Runtime>(app: &AppHandle<R>) {
    if !crate::reveal::shown() {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn take_open_paths(queue: State<Queue>) -> Vec<String> {
    queue.0.lock().map(|mut inner| std::mem::take(&mut inner.paths)).unwrap_or_default()
}
