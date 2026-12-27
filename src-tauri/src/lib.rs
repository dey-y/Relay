mod activity;
mod adapters;
mod agents;
mod attachments;
mod caelestia;
mod complete;
mod config;
mod history;
mod mcp;
mod pty;
mod quotas;
mod sessions;
mod worktree;

use activity::ActivityHeatmapData;
use adapters::{AgentKind, PermissionMode};
use agents::{AgentDefaults, AgentRunner};
use attachments::SavedAttachment;
use caelestia::CaelestiaScheme;
use complete::CompletionResponse;
use config::{LoadedConfig, RelayConfig};
use history::{SessionLogger, SessionSummary};
use mcp::{BusMessage, McpBroker, PlanProposal};
use pty::{PtyManager, SpawnedPty};
use quotas::QuotasSnapshot;
use worktree::{GitDiffSummary, WorktreeComparison, WorktreeSession};
use std::path::PathBuf;
use std::sync::OnceLock;
use tauri::{AppHandle, Manager, RunEvent, State};

struct AppState {
    pty: PtyManager,
    agents: AgentRunner,
    history: SessionLogger,
    mcp: OnceLock<McpBroker>,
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
fn get_mcp_port(state: State<'_, AppState>) -> u16 {
    state.mcp.get().map(|m| m.port()).unwrap_or(0)
}

#[tauri::command]
fn mcp_reset_tab(state: State<'_, AppState>, tab_id: String) {
    if let Some(broker) = state.mcp.get() {
        broker.reset_tab(&tab_id);
    }
}

#[tauri::command]
fn mcp_seed_plan(state: State<'_, AppState>, plan: PlanProposal) {
    if let Some(broker) = state.mcp.get() {
        broker.seed_approved_plan(plan);
    }
}

#[tauri::command]
fn mcp_post_mastermind(
    state: State<'_, AppState>,
    tab_id: String,
    to: String,
    msg_type: String,
    body: String,
) -> Result<BusMessage, String> {
    let broker = state
        .mcp
        .get()
        .ok_or_else(|| "Broker MCP no inicializado".to_string())?;
    Ok(broker.post_mastermind_message(&tab_id, &to, &msg_type, &body))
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
async fn complete_input(kind: AgentKind, cwd: String, input: String) -> CompletionResponse {
    tauri::async_runtime::spawn_blocking(move || complete::complete_input(kind, &cwd, &input))
        .await
        .unwrap_or(CompletionResponse {
            replacement_start: 0,
            items: Vec::new(),
        })
}

#[tauri::command]
async fn get_agent_defaults() -> Result<AgentDefaults, String> {
    tauri::async_runtime::spawn_blocking(agents::load_agent_defaults)
        .await
        .map_err(|e| format!("Error cargando modelos disponibles: {e}"))
}

#[tauri::command]
fn run_agent_turn(
    app: AppHandle,
    state: State<'_, AppState>,
    tab_id: String,
    slot_id: String,
    kind: AgentKind,
    permission: PermissionMode,
    cwd: String,
    session_id: Option<String>,
    model: Option<String>,
    effort: Option<String>,
    attach_mcp: bool,
    prompt: String,
    images: Option<Vec<String>>,
) -> Result<(), String> {
    let mcp_url = if attach_mcp {
        let agent_name = match kind {
            AgentKind::Agy => "agy",
            AgentKind::Codex => "codex",
            AgentKind::Fish => "fish",
        };
        state.mcp.get().map(|b| {
            if kind == AgentKind::Agy {
                b.register_agy_mcp(&tab_id);
            }
            b.url_for(&tab_id, agent_name)
        })
    } else {
        None
    };

    state.agents.run_turn(
        app,
        slot_id,
        kind,
        permission,
        cwd,
        session_id,
        model,
        effort,
        mcp_url,
        prompt,
        images.unwrap_or_default(),
    )
}

#[tauri::command]
async fn save_attachment_bytes(
    name: Option<String>,
    mime: Option<String>,
    bytes_base64: String,
) -> Result<SavedAttachment, String> {
    tauri::async_runtime::spawn_blocking(move || {
        attachments::save_attachment_bytes(name, mime, bytes_base64)
    })
    .await
    .map_err(|e| format!("Error guardando adjunto: {e}"))?
}

#[tauri::command]
async fn import_attachment_file(source_path: String) -> Result<SavedAttachment, String> {
    tauri::async_runtime::spawn_blocking(move || attachments::import_attachment_file(source_path))
        .await
        .map_err(|e| format!("Error importando adjunto: {e}"))?
}

#[tauri::command]
async fn read_clipboard_image() -> Result<Option<SavedAttachment>, String> {
    tauri::async_runtime::spawn_blocking(attachments::read_clipboard_image)
        .await
        .map_err(|e| format!("Error leyendo imagen del portapapeles: {e}"))?
}

#[tauri::command]
async fn read_clipboard_text() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(attachments::read_clipboard_text)
        .await
        .map_err(|e| format!("Error leyendo texto del portapapeles: {e}"))?
}

#[tauri::command]
async fn write_clipboard_text(text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || attachments::write_clipboard_text(text))
        .await
        .map_err(|e| format!("Error escribiendo en el portapapeles: {e}"))?
}

#[tauri::command]
async fn read_attachment_data_url(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || attachments::read_attachment_data_url(path))
        .await
        .map_err(|e| format!("Error leyendo adjunto: {e}"))?
}

#[tauri::command]
fn cancel_agent_turn(state: State<'_, AppState>, slot_id: String) -> Result<(), String> {
    state.agents.cancel(&slot_id)
}

#[tauri::command]
fn log_session_event(
    state: State<'_, AppState>,
    tab_id: String,
    workspace: String,
    kind: String,
    actor: String,
    summary: String,
    details: Option<String>,
) -> Result<(), String> {
    state
        .history
        .log_event(&tab_id, &workspace, &kind, &actor, &summary, details.as_deref())
}

#[tauri::command]
fn list_history_sessions() -> Vec<SessionSummary> {
    SessionLogger::list_sessions()
}

#[tauri::command]
fn read_history_session(log_path: String) -> Result<String, String> {
    SessionLogger::read_session_log(&log_path)
}

#[tauri::command]
async fn export_session_to_vault(log_path: String, topic: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || SessionLogger::export_to_vault(&log_path, &topic))
        .await
        .map_err(|e| format!("Error exportando sesión a MyVault: {e}"))?
}

#[tauri::command]
async fn delete_history_session(log_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || SessionLogger::delete_session(&log_path))
        .await
        .map_err(|e| format!("Error eliminando sesión: {e}"))?
}

#[tauri::command]
fn load_config() -> LoadedConfig {
    config::load_config()
}

#[tauri::command]
fn save_config(cfg: RelayConfig) -> Result<LoadedConfig, String> {
    config::save_config(cfg)
}

#[tauri::command]
async fn get_quotas_snapshot() -> Result<QuotasSnapshot, String> {
    tauri::async_runtime::spawn_blocking(quotas::fetch_quotas_snapshot)
        .await
        .map_err(|e| format!("Error leyendo cuotas: {e}"))
}

#[tauri::command]
async fn get_activity_heatmap(weeks: Option<u32>) -> Result<ActivityHeatmapData, String> {
    let w = weeks.unwrap_or(26);
    tauri::async_runtime::spawn_blocking(move || activity::build_activity_heatmap(w))
        .await
        .map_err(|e| format!("Error leyendo actividad: {e}"))
}

#[tauri::command]
async fn get_workspace_git_diff(cwd: String) -> Result<GitDiffSummary, String> {
    tauri::async_runtime::spawn_blocking(move || worktree::get_workspace_git_diff(&cwd))
        .await
        .map_err(|e| format!("Error leyendo git diff: {e}"))
}

#[tauri::command]
async fn create_isolated_worktrees(
    repo_cwd: String,
    tab_id: String,
) -> Result<WorktreeSession, String> {
    tauri::async_runtime::spawn_blocking(move || {
        worktree::create_isolated_worktrees(&repo_cwd, &tab_id)
    })
    .await
    .map_err(|e| format!("Error creando worktrees: {e}"))?
}

#[tauri::command]
async fn inspect_worktree_diffs(session: WorktreeSession) -> Result<WorktreeComparison, String> {
    tauri::async_runtime::spawn_blocking(move || worktree::inspect_worktree_diffs(&session))
        .await
        .map_err(|e| format!("Error inspeccionando diffs de worktrees: {e}"))?
}

#[tauri::command]
async fn apply_worktree_agent(session: WorktreeSession, winner: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || worktree::apply_worktree_agent(&session, &winner))
        .await
        .map_err(|e| format!("Error aplicando worktree: {e}"))?
}

#[tauri::command]
async fn cleanup_worktrees(session: WorktreeSession) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || worktree::cleanup_worktrees(&session))
        .await
        .map_err(|e| format!("Error limpiando worktrees: {e}"))?
}

#[tauri::command]
fn save_relay_session(state: State<'_, AppState>, session: serde_json::Value) -> Result<(), String> {
    state.history.save_chat(session)
}

#[tauri::command]
fn list_relay_projects() -> Result<Vec<sessions::RelayProjectSummary>, String> {
    sessions::list_relay_projects()
}

#[tauri::command]
fn load_relay_session(project: String, session_id: String) -> Result<serde_json::Value, String> {
    sessions::load_relay_session(project, session_id)
}

#[tauri::command]
fn rename_relay_session(project: String, session_id: String, title: String) -> Result<(), String> {
    sessions::rename_relay_session(project, session_id, title)
}

#[tauri::command]
fn delete_relay_session(state: State<'_, AppState>, project: String, session_id: String) -> Result<(), String> {
    state.history.delete_chat(project, session_id)
}

#[tauri::command]
fn add_pinned_project(project: serde_json::Value) -> Result<(), String> {
    sessions::add_pinned_project(project)
}

#[tauri::command]
fn remove_pinned_project(project_id: String) -> Result<(), String> {
    sessions::remove_pinned_project(project_id)
}

fn resolve_initial_cwd() -> String {
    let from_arg = std::env::args()
        .skip(1)
        .find(|arg| !arg.starts_with('-'))
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
        .and_then(|p| p.canonicalize().ok());

    let fallback_cwd = std::env::current_dir().ok().map(|dir| {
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
    let history = SessionLogger::default();
    let initial_cwd = resolve_initial_cwd();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            pty,
            agents,
            history,
            mcp: OnceLock::new(),
            initial_cwd,
        })
        .setup(|app| {
            caelestia::start_watcher(app.handle().clone());
            if let Ok(broker) = McpBroker::start(app.handle().clone()) {
                if let Some(state) = app.try_state::<AppState>() {
                    let _ = state.mcp.set(broker);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_initial_cwd,
            get_caelestia_scheme,
            get_mcp_port,
            mcp_reset_tab,
            mcp_seed_plan,
            mcp_post_mastermind,
            spawn_pty,
            write_pty,
            send_prompt,
            resize_pty,
            kill_pty,
            complete_input,
            get_agent_defaults,
            run_agent_turn,
            cancel_agent_turn,
            save_attachment_bytes,
            import_attachment_file,
            read_clipboard_image,
            read_clipboard_text,
            write_clipboard_text,
            read_attachment_data_url,
            log_session_event,
            list_history_sessions,
            read_history_session,
            export_session_to_vault,
            delete_history_session,
            load_config,
            save_config,
            get_quotas_snapshot,
            get_activity_heatmap,
            get_workspace_git_diff,
            create_isolated_worktrees,
            inspect_worktree_diffs,
            apply_worktree_agent,
            cleanup_worktrees,
            save_relay_session,
            list_relay_projects,
            load_relay_session,
            rename_relay_session,
            delete_relay_session,
            add_pinned_project,
            remove_pinned_project
        ])
        .build(tauri::generate_context!())
        .expect("error al inicializar Relay");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<AppState>() {
                state.pty.kill_all();
                state.agents.cancel_all();
            }
            McpBroker::unregister_agy_mcp();
        }
    });
}
