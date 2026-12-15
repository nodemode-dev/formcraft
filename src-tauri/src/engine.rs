use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use regex::Regex;
use tauri::{AppHandle, Manager, State};

use crate::packaged;

const DEV_PORT: u16 = 8400;
const START_LIMIT: Duration = Duration::from_secs(120);
#[cfg(unix)]
const STOP_GRACE: Duration = Duration::from_millis(1500);
const PORT_LINE: &str = r"running on http://127\.0\.0\.1:(\d+)";
const ENTRY: &str = "formcraft_engine.py";
const PORT_FILE: &str = "engine.port";
const LOCK_FILE: &str = "engine.lock";

#[derive(Default)]
pub struct Engine {
    child: Mutex<Option<Child>>,
    addr: Mutex<Option<Addr>>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Addr {
    port: u16,
    data_dir: String,
}

enum Seen {
    Port(u16),
    Closed,
}

#[tauri::command]
pub fn engine_info(engine: State<Engine>) -> Result<Addr, String> {
    engine
        .addr
        .lock()
        .ok()
        .and_then(|slot| slot.clone())
        .ok_or_else(|| "The engine is not running.".to_string())
}

pub fn start(handle: &AppHandle) -> Result<u16, String> {
    let port = if dev_mode() { start_dev(handle)? } else { start_packaged(handle)? };
    publish(handle, port);
    Ok(port)
}

pub fn stop(handle: &AppHandle) {
    let child = handle.state::<Engine>().child.lock().ok().and_then(|mut slot| slot.take());
    let Some(mut child) = child else { return };
    #[cfg(unix)]
    {
        if terminate(&child) {
            let until = Instant::now() + STOP_GRACE;
            while Instant::now() < until {
                if matches!(child.try_wait(), Ok(Some(_))) {
                    return;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(unix)]
fn terminate(child: &Child) -> bool {
    Command::new("kill")
        .args(["-TERM", child.id().to_string().as_str()])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

fn env_text(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|value| !value.is_empty())
}

fn dev_mode() -> bool {
    env_text("FORMCRAFT_DEV").is_some_and(|value| value == "1")
}

fn start_dev(handle: &AppHandle) -> Result<u16, String> {
    if healthy(DEV_PORT) {
        return Ok(DEV_PORT);
    }
    let backend = backend_dir().ok_or_else(|| "The backend folder was not found. Set FORMCRAFT_BACKEND_DIR, or start the engine with ./formcraft backend.".to_string())?;
    let mut command = Command::new(python(&backend));
    command
        .current_dir(&backend)
        .arg(ENTRY)
        .env("FORMCRAFT_DEV", "1")
        .env("FORMCRAFT_PORT", DEV_PORT.to_string())
        .env("FORMCRAFT_WATCH_PARENT", "1");
    run(handle, command)
}

fn start_packaged(handle: &AppHandle) -> Result<u16, String> {
    if let Some(port) = attachable(&PathBuf::from(default_data_dir(handle))) {
        return Ok(port);
    }
    let program = packaged::engine_program().ok_or_else(|| "The engine program was not found beside the app.".to_string())?;
    let mut command = Command::new(program);
    command.env("FORMCRAFT_PORT", "0");
    run(handle, command)
}

fn run(handle: &AppHandle, mut command: Command) -> Result<u16, String> {
    command
        .env("FORMCRAFT_PARENT_PID", std::process::id().to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command.spawn().map_err(|err| format!("The engine could not be started ({err})."))?;
    let (tx, rx) = mpsc::channel();
    let pattern = Regex::new(PORT_LINE).map_err(|err| err.to_string())?;
    let tail = Arc::new(Mutex::new(String::new()));
    let mut streams = 0;
    if let Some(out) = child.stdout.take() {
        streams += 1;
        pump(out, tx.clone(), pattern.clone(), tail.clone());
    }
    if let Some(err) = child.stderr.take() {
        streams += 1;
        pump(err, tx.clone(), pattern, tail.clone());
    }
    drop(tx);
    if let Ok(mut slot) = handle.state::<Engine>().child.lock() {
        *slot = Some(child);
    }
    let deadline = Instant::now() + START_LIMIT;
    let mut closed = 0;
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        match rx.recv_timeout(left) {
            Ok(Seen::Port(port)) => return Ok(port),
            Ok(Seen::Closed) => {
                closed += 1;
                if closed >= streams {
                    let last = tail.lock().map(|line| line.clone()).unwrap_or_default();
                    return Err(if last.is_empty() { "The engine stopped before it was ready.".to_string() } else { format!("The engine stopped before it was ready.\n\n{last}") });
                }
            }
            Err(_) => return Err("The engine did not report its port in time.".to_string()),
        }
    }
}

fn pump(stream: impl Read + Send + 'static, seen: Sender<Seen>, pattern: Regex, tail: Arc<Mutex<String>>) {
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stream);
        let mut raw = Vec::new();
        let mut found = false;
        loop {
            raw.clear();
            if !matches!(reader.read_until(b'\n', &mut raw), Ok(read) if read > 0) {
                break;
            }
            let text = String::from_utf8_lossy(&raw);
            if !found && !text.trim().is_empty() {
                if let Ok(mut slot) = tail.lock() {
                    *slot = text.trim().chars().take(300).collect();
                }
            }
            #[cfg(debug_assertions)]
            eprint!("[engine] {text}");
            if !found {
                if let Some(port) = pattern.captures(&text).and_then(|found| found[1].parse::<u16>().ok()) {
                    found = true;
                    let _ = seen.send(Seen::Port(port));
                }
            }
        }
        let _ = seen.send(Seen::Closed);
    });
}

fn backend_dir() -> Option<PathBuf> {
    if let Some(dir) = env_text("FORMCRAFT_BACKEND_DIR").map(PathBuf::from) {
        return dir.join(ENTRY).is_file().then_some(dir);
    }
    let mut starts: Vec<PathBuf> = Vec::new();
    #[cfg(debug_assertions)]
    starts.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")));
    if let Ok(cwd) = std::env::current_dir() {
        starts.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        starts.push(exe);
    }
    starts
        .iter()
        .flat_map(|start| start.ancestors())
        .map(|dir| dir.join("backend"))
        .find(|dir| dir.join(ENTRY).is_file())
}

fn python(backend: &Path) -> PathBuf {
    if let Some(program) = env_text("FORMCRAFT_PYTHON") {
        return PathBuf::from(program);
    }
    let inside = if cfg!(windows) { "Scripts/python.exe" } else { "bin/python" };
    ["venv", ".venv"]
        .iter()
        .map(|folder| backend.join(folder).join(inside))
        .find(|program| program.is_file())
        .unwrap_or_else(|| PathBuf::from(if cfg!(windows) { "python" } else { "python3" }))
}

fn http_get(port: u16, path: &str) -> Option<(u16, String)> {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_millis(400)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(3))).ok()?;
    stream.set_write_timeout(Some(Duration::from_secs(3))).ok()?;
    write!(stream, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAccept: application/json\r\nConnection: close\r\n\r\n").ok()?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).ok()?;
    let text = String::from_utf8_lossy(&raw);
    let (head, body) = text.split_once("\r\n\r\n")?;
    let status = head.lines().next()?.split_whitespace().nth(1)?.parse().ok()?;
    Some((status, body.to_string()))
}

fn json_body(body: &str) -> Option<serde_json::Value> {
    let start = body.find('{')?;
    let end = body.rfind('}')?;
    serde_json::from_str(body.get(start..=end)?).ok()
}

fn pid_alive(pid: u32) -> bool {
    #[cfg(unix)]
    {
        Command::new("kill")
            .args(["-0", pid.to_string().as_str()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        Command::new("tasklist")
            .args(["/FI", format!("PID eq {pid}").as_str(), "/NH"])
            .creation_flags(0x0800_0000)
            .output()
            .is_ok_and(|out| String::from_utf8_lossy(&out.stdout).split_whitespace().any(|word| word == pid.to_string()))
    }
}

fn read_json(path: &Path) -> Option<serde_json::Value> {
    json_body(&std::fs::read_to_string(path).ok()?)
}

fn announced(data: &Path) -> Option<(u16, Option<u32>)> {
    let raw = std::fs::read_to_string(data.join(PORT_FILE)).ok()?;
    let text = raw.trim();
    if text.starts_with('{') {
        let value = json_body(text)?;
        let port = u16::try_from(value["port"].as_u64()?).ok()?;
        return Some((port, value["pid"].as_u64().and_then(|pid| u32::try_from(pid).ok())));
    }
    Some((text.parse().ok()?, None))
}

fn attachable(data: &Path) -> Option<u16> {
    let (port, named) = announced(data)?;
    let pid = named.or_else(|| read_json(&data.join(LOCK_FILE)).and_then(|lock| lock["pid"].as_u64()).and_then(|pid| u32::try_from(pid).ok()))?;
    (port > 0 && pid_alive(pid) && healthy(port)).then_some(port)
}

fn healthy(port: u16) -> bool {
    http_get(port, "/api/health").is_some_and(|(status, body)| status == 200 && json_body(&body).is_some_and(|value| value["ok"] == true))
}

fn reported_data_dir(port: u16) -> Option<String> {
    for _ in 0..8 {
        if let Some((200, body)) = http_get(port, "/api/capabilities") {
            if let Some(dir) = json_body(&body).and_then(|value| value["dataDir"].as_str().map(str::to_string)) {
                return Some(dir);
            }
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    None
}

fn default_data_dir(handle: &AppHandle) -> String {
    let path = handle.path();
    let dir = match env_text("FORMCRAFT_DATA_DIR") {
        Some(dir) => match (dir.strip_prefix("~/"), path.home_dir()) {
            (Some(rest), Ok(home)) => home.join(rest),
            _ => PathBuf::from(dir),
        },
        None => path.data_dir().map(|base| base.join("formcraft")).unwrap_or_default(),
    };
    dir.to_string_lossy().into_owned()
}

pub fn data_dir(handle: &AppHandle) -> String {
    handle
        .state::<Engine>()
        .addr
        .lock()
        .ok()
        .and_then(|slot| slot.as_ref().map(|addr| addr.data_dir.clone()))
        .unwrap_or_else(|| default_data_dir(handle))
}

fn publish(handle: &AppHandle, port: u16) {
    let data_dir = reported_data_dir(port).unwrap_or_else(|| default_data_dir(handle));
    let _ = handle.asset_protocol_scope().allow_directory(&data_dir, true);
    if let Ok(mut slot) = handle.state::<Engine>().addr.lock() {
        *slot = Some(Addr { port, data_dir });
    }
}
