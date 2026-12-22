use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tokio::sync::oneshot;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct EngineState {
    stdin: Arc<Mutex<ChildStdin>>,
    child: Arc<Mutex<Option<Child>>>,
    pending: Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value, String>>>>>,
    seq: AtomicU64,
    startup_file: Option<String>,
}

fn find_python_and_daemon() -> Result<(PathBuf, PathBuf, PathBuf), String> {
    if let (Ok(py), Ok(script)) = (
        std::env::var("TENSORSHEET_PYTHON"),
        std::env::var("TENSORSHEET_DAEMON"),
    ) {
        let py_path = PathBuf::from(py);
        let script_path = PathBuf::from(script);
        let work_dir = script_path
            .parent()
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        if py_path.exists() && script_path.exists() {
            return Ok((py_path, script_path, work_dir));
        }
    }

    let mut search_roots: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(6) {
            search_roots.push(anc.to_path_buf());
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        for anc in cwd.ancestors().take(4) {
            search_roots.push(anc.to_path_buf());
        }
    }
    // Compile-time project root fallback for dev/release builds inside this repo
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(repo_root) = manifest_dir.parent() {
        search_roots.push(repo_root.to_path_buf());
    }

    for root in search_roots {
        let core_dir = root.join("python_core");
        let daemon = core_dir.join("engine_daemon.py");
        let venv_py = core_dir.join(".venv").join("Scripts").join("python.exe");
        let posix_py = core_dir.join(".venv").join("bin").join("python");
        if daemon.exists() {
            if venv_py.exists() {
                return Ok((venv_py, daemon, core_dir));
            }
            if posix_py.exists() {
                return Ok((posix_py, daemon, core_dir));
            }
            return Ok((PathBuf::from("python"), daemon, core_dir));
        }
    }

    Err("Could not locate python_core/engine_daemon.py. Set TENSORSHEET_PYTHON and TENSORSHEET_DAEMON or run TensorSheet inside its workspace folder.".into())
}

fn detect_startup_file() -> Option<String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    for arg in args {
        if arg.starts_with('-') {
            continue;
        }
        let cleaned = arg.trim_matches('"');
        let p = PathBuf::from(cleaned);
        if p.exists() && p.is_file() {
            return Some(p.canonicalize().unwrap_or(p).to_string_lossy().to_string());
        }
    }
    None
}

fn spawn_daemon(app: AppHandle) -> Result<EngineState, String> {
    let (py_exe, daemon_script, work_dir) = find_python_and_daemon()?;
    let mut cmd = Command::new(&py_exe);
    cmd.arg("-u")
        .arg(&daemon_script)
        .current_dir(&work_dir)
        .env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn Python engine ({}): {}", py_exe.display(), e))?;

    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Failed to open Python engine stdin".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to open Python engine stdout".to_string())?;
    if let Some(stderr) = child.stderr.take() {
        std::thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line_res in reader.lines() {
                match line_res {
                    Ok(_line) => {
                        #[cfg(debug_assertions)]
                        eprintln!("[py-engine] {}", _line);
                    }
                    Err(_) => break,
                }
            }
        });
    }

    let pending: Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value, String>>>>> =
        Arc::new(Mutex::new(HashMap::new()));
    let pending_reader = Arc::clone(&pending);

    // Background stdout JSON-RPC router thread
    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line_res in reader.lines() {
            let line = match line_res {
                Ok(l) => l,
                Err(_) => break,
            };
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let msg: Value = match serde_json::from_str(trimmed) {
                Ok(v) => v,
                Err(_) => continue,
            };
            if let Some(evt) = msg.get("event").and_then(|v| v.as_str()) {
                if evt == "kernel" {
                    if let Some(data) = msg.get("data") {
                        let _ = app.emit("kernel-event", data.clone());
                    }
                }
                continue;
            }
            if let Some(id) = msg.get("id").and_then(|v| v.as_u64()) {
                let tx = pending_reader
                    .lock()
                    .ok()
                    .and_then(|mut map| map.remove(&id));
                if let Some(sender) = tx {
                    let ok = msg.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
                    if ok {
                        let result = msg.get("result").cloned().unwrap_or(Value::Null);
                        let _ = sender.send(Ok(result));
                    } else {
                        let err = msg
                            .get("error")
                            .and_then(|v| v.as_str())
                            .unwrap_or("Unknown Python engine error")
                            .to_string();
                        let _ = sender.send(Err(err));
                    }
                }
            }
        }
        // Fail any remaining waiters if daemon exits unexpectedly
        if let Ok(mut map) = pending_reader.lock() {
            for (_, tx) in map.drain() {
                let _ = tx.send(Err("Python engine exited unexpectedly.".into()));
            }
        }
    });

    Ok(EngineState {
        stdin: Arc::new(Mutex::new(stdin)),
        child: Arc::new(Mutex::new(Some(child))),
        pending,
        seq: AtomicU64::new(1),
        startup_file: detect_startup_file(),
    })
}

#[tauri::command]
async fn engine_call(
    method: String,
    params: Option<Value>,
    state: State<'_, EngineState>,
) -> Result<Value, String> {
    let id = state.seq.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = oneshot::channel();
    {
        let mut map = state.pending.lock().map_err(|_| "Lock poisoned".to_string())?;
        map.insert(id, tx);
    }
    let payload = json!({
        "id": id,
        "method": method,
        "params": params.unwrap_or_else(|| json!({})),
    });
    let line = format!("{}\n", serde_json::to_string(&payload).map_err(|e| e.to_string())?);
    {
        let mut stdin = state.stdin.lock().map_err(|_| "Lock poisoned".to_string())?;
        if let Err(e) = stdin.write_all(line.as_bytes()).and_then(|_| stdin.flush()) {
            if let Ok(mut map) = state.pending.lock() {
                map.remove(&id);
            }
            return Err(format!("Failed to write to Python engine: {}", e));
        }
    }
    rx.await.map_err(|_| "Python engine response dropped".to_string())?
}

#[tauri::command]
fn get_startup_file(state: State<'_, EngineState>) -> Option<String> {
    state.startup_file.clone()
}

#[tauri::command]
fn set_window_title(window: tauri::WebviewWindow, title: String) -> Result<(), String> {
    window.set_title(&title).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--ignore-gpu-blocklist --enable-gpu-rasterization --enable-zero-copy",
        );
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let engine_state = spawn_daemon(app.handle().clone())
                .map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            app.manage(engine_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            engine_call,
            get_startup_file,
            set_window_title
        ])
        .build(tauri::generate_context!())
        .expect("error while building TensorSheet Tauri application")
        .run(|app_handle, event| {
            if let RunEvent::Exit = event {
                if let Some(state) = app_handle.try_state::<EngineState>() {
                    if let Ok(mut stdin) = state.stdin.lock() {
                        let _ = stdin.write_all(b"{\"id\":0,\"method\":\"shutdown\",\"params\":{}}\n");
                        let _ = stdin.flush();
                    }
                    if let Ok(mut child_opt) = state.child.lock() {
                        if let Some(mut child) = child_opt.take() {
                            let _ = child.kill();
                            let _ = child.wait();
                        }
                    }
                }
            }
        });
}
