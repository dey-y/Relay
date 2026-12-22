mod adapters;
mod agents;
mod caelestia;
mod complete;
mod pty;

use adapters::{AgentKind, PermissionMode};
use agents::{AgentDefaults, AgentRunner};
use caelestia::CaelestiaScheme;
use complete::CompletionResponse;
use pty::{PtyManager, SpawnedPty};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, RunEvent, State};

struct AppState {
    pty: PtyManager,
    agents: AgentRunner,
    initial_cwd: String,
}

#[tauri::command]
fn get_initial_cwd(state: State<'_, AppState>) -> String {
    state.initial_cwd.clone()
}

#[tauri::command]
fn get_caelestia_scheme() -> CaelestiaScheme {
    caelestia::load_scheme()
}

#[tauri::command]
fn spawn_pty(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: AgentKind,
    permission: PermissionMode,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<SpawnedPty, String> {
    state.pty.spawn(app, kind, permission, cwd, cols, rows)
}

#[tauri::command]
fn write_pty(state: State<'_, AppState>, pty_id: String, data: String) -> Result<(), String> {
    state.pty.write(&pty_id, &data)
}

#[tauri::command]
fn send_prompt(state: State<'_, AppState>, pty_id: String, prompt: String) -> Result<(), String> {
    state.pty.send_prompt(&pty_id, &prompt)
}

#[tauri::command]
fn resize_pty(
    state: State<'_, AppState>,
    pty_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state.pty.resize(&pty_id, cols, rows)
}

#[tauri::command]
fn kill_pty(state: State<'_, AppState>, pty_id: String) -> Result<(), String> {
    state.pty.kill(&pty_id)
}

#[tauri::command]
fn complete_input(kind: AgentKind, cwd: String, input: String) -> CompletionResponse {
    complete::complete_input(kind, &cwd, &input)
}

#[tauri::command]
fn get_agent_defaults() -> AgentDefaults {
    agents::load_agent_defaults()
}

#[tauri::command]
fn run_agent_turn(
    app: AppHandle,
    state: State<'_, AppState>,
    slot_id: String,
    kind: AgentKind,
    permission: PermissionMode,
    cwd: String,
    session_id: Option<String>,
    model: Option<String>,
    effort: Option<String>,
    prompt: String,
) -> Result<(), String> {
    state.agents.run_turn(
        app, slot_id, kind, permission, cwd, session_id, model, effort, prompt,
    )
}

#[tauri::command]
fn cancel_agent_turn(state: State<'_, AppState>, slot_id: String) -> Result<(), String> {
    state.agents.cancel(&slot_id)
}

fn resolve_initial_cwd() -> String {
    let from_arg = std::env::args()
        .skip(1)
        .find(|arg| !arg.starts_with('-'))
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
        .and_then(|p| p.canonicalize().ok());

    let fallback_cwd = std::env::current_dir().ok().map(|dir| {
        // When launched via `cargo tauri dev`, Cargo runs with cwd = `<repo>/src-tauri`.
        if dir.file_name().and_then(|n| n.to_str()) == Some("src-tauri") {
            if let Some(parent) = dir.parent() {
                if parent.join("package.json").is_file() {
                    return parent.to_path_buf();
                }
            }
        }
        dir
    });

    let resolved = from_arg
        .or(fallback_cwd)
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("/"));

    resolved.to_string_lossy().into_owned()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let pty = PtyManager::default();
    let agents = AgentRunner::default();
    let initial_cwd = resolve_initial_cwd();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            pty,
            agents,
            initial_cwd,
        })
        .setup(|app| {
            caelestia::start_watcher(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_initial_cwd,
            get_caelestia_scheme,
            spawn_pty,
            write_pty,
            send_prompt,
            resize_pty,
            kill_pty,
            complete_input,
            get_agent_defaults,
            run_agent_turn,
            cancel_agent_turn
        ])
        .build(tauri::generate_context!())
        .expect("error al inicializar Relay");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<AppState>() {
                state.pty.kill_all();
                state.agents.cancel_all();
            }
        }
    });
}
