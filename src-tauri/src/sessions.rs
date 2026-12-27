use crate::attachments;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelaySessionSummary {
    pub id: String,
    pub title: String,
    pub updated_at: u64,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelayProjectSummary {
    pub id: String,
    pub name: String,
    pub path: String,
    pub pinned: bool,
    pub sessions: Vec<RelaySessionSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PinnedProject {
    id: String,
    name: String,
    path: String,
    created_at: u64,
    updated_at: u64,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn root() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("/tmp"))
        .join(".local/share/relay")
}

fn projects_file() -> PathBuf {
    root().join("projects.json")
}

fn clean_component(raw: &str, fallback: &str) -> String {
    let value: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let value = value.trim_matches('_').trim_matches('.');
    if value.is_empty() {
        fallback.to_string()
    } else {
        value.to_string()
    }
}

fn project_id(path: &str) -> String {
    let p = Path::new(path);
    clean_component(&p.to_string_lossy().replace('/', "_"), "proyecto")
}

fn project_dir(project: &str) -> PathBuf {
    root()
        .join("sessions")
        .join(clean_component(project, "proyecto"))
}

fn read_pinned() -> Vec<PinnedProject> {
    fs::read_to_string(projects_file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_pinned(projects: &[PinnedProject]) -> Result<(), String> {
    fs::create_dir_all(root()).map_err(|e| format!("No se pudo crear el almacén de Relay: {e}"))?;
    let tmp = projects_file().with_extension("json.tmp");
    fs::write(
        &tmp,
        serde_json::to_vec_pretty(projects).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("No se pudo escribir projects.json: {e}"))?;
    fs::rename(tmp, projects_file())
        .map_err(|e| format!("No se pudo actualizar projects.json: {e}"))
}

pub(crate) fn session_file(project: &str, session_id: &str) -> PathBuf {
    project_dir(project).join(format!(
        "{}.state.json",
        clean_component(session_id, "session")
    ))
}

fn is_state_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.ends_with(".state.json"))
}

fn normalized_timestamp(value: Option<u64>) -> u64 {
    let value = value.unwrap_or_default();
    // Older pinned projects used seconds while session snapshots use epoch
    // milliseconds. Normalize both formats so ordering remains consistent.
    if value > 0 && value < 10_000_000_000 {
        value.saturating_mul(1_000)
    } else {
        value
    }
}

fn file_timestamp(path: &Path) -> u64 {
    fs::metadata(path)
        .ok()
        .and_then(|meta| meta.modified().ok())
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

struct SessionRecord {
    summary: RelaySessionSummary,
    project_name: Option<String>,
    project_path: Option<String>,
}

fn read_session_record(path: &Path) -> Option<SessionRecord> {
    let raw = fs::read_to_string(path).ok()?;
    let value = serde_json::from_str::<Value>(&raw).ok()?;
    let fallback_id = path
        .file_name()
        .and_then(|name| name.to_str())
        .and_then(|name| name.strip_suffix(".state.json"))
        .unwrap_or("session");
    let id = value
        .get("id")
        .and_then(Value::as_str)
        .filter(|id| !id.trim().is_empty())
        .unwrap_or(fallback_id)
        .to_string();
    let title = value
        .get("title")
        .and_then(Value::as_str)
        .filter(|title| !title.trim().is_empty())
        .unwrap_or("Nueva conversación")
        .to_string();
    let updated_at = normalized_timestamp(value.get("updated_at").and_then(Value::as_u64));
    let updated_at = if updated_at == 0 {
        file_timestamp(path)
    } else {
        updated_at
    };

    let non_empty_string = |key: &str| {
        value
            .get(key)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|item| !item.is_empty())
            .map(ToOwned::to_owned)
    };

    Some(SessionRecord {
        summary: RelaySessionSummary {
            id,
            title,
            updated_at,
            file_name: path
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or_default()
                .to_string(),
        },
        project_name: non_empty_string("project_name"),
        project_path: non_empty_string("project_path"),
    })
}

pub fn save_relay_session(session: Value) -> Result<(), String> {
    let project_path = session
        .get("project_path")
        .or_else(|| session.get("workspace"))
        .and_then(Value::as_str)
        .unwrap_or("proyecto");
    let project = session
        .get("project_id")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| project_id(project_path));
    let session_id = session
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("session");
    let dir = project_dir(&project);
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la sesión: {e}"))?;
    let path = session_file(&project, session_id);
    let tmp = path.with_extension("state.json.tmp");
    fs::write(
        &tmp,
        serde_json::to_vec_pretty(&session).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("No se pudo guardar la sesión: {e}"))?;
    fs::rename(tmp, path).map_err(|e| format!("No se pudo finalizar el guardado: {e}"))
}

pub fn list_relay_projects() -> Result<Vec<RelayProjectSummary>, String> {
    let pinned = read_pinned();
    let mut projects: Vec<(RelayProjectSummary, u64)> = pinned
        .iter()
        .map(|p| {
            (
                RelayProjectSummary {
                    id: p.id.clone(),
                    name: p.name.clone(),
                    path: p.path.clone(),
                    pinned: true,
                    sessions: Vec::new(),
                },
                normalized_timestamp(Some(p.updated_at)),
            )
        })
        .collect();
    let sessions_root = root().join("sessions");
    if let Ok(entries) = fs::read_dir(sessions_root) {
        for entry in entries.flatten().filter(|e| e.path().is_dir()) {
            let id = entry.file_name().to_string_lossy().into_owned();
            let mut sessions = Vec::new();
            let mut project_name = None;
            let mut project_path = None;
            if let Ok(files) = fs::read_dir(entry.path()) {
                for file in files.flatten() {
                    let path = file.path();
                    if !is_state_file(&path) {
                        continue;
                    }
                    let Some(record) = read_session_record(&path) else {
                        continue;
                    };
                    if project_name.is_none() {
                        project_name = record.project_name.clone();
                    }
                    if project_path.is_none() {
                        project_path = record.project_path.clone();
                    }
                    sessions.push(record.summary);
                }
            }
            sessions.sort_by(|a, b| {
                b.updated_at
                    .cmp(&a.updated_at)
                    .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
            });

            if let Some((item, latest)) = projects.iter_mut().find(|(item, _)| item.id == id) {
                *latest = sessions
                    .first()
                    .map(|session| session.updated_at)
                    .unwrap_or(*latest);
                item.sessions = sessions;
                continue;
            }

            // Legacy history folders contain only .jsonl/.log files. They are
            // not Relay projects and must not appear in the drawer. An
            // unpinned folder is real only when it contains a valid snapshot.
            if sessions.is_empty() {
                continue;
            }

            let path = project_path.unwrap_or_default();
            let name = project_name
                .or_else(|| {
                    Path::new(&path)
                        .file_name()
                        .and_then(|name| name.to_str())
                        .map(ToOwned::to_owned)
                })
                .unwrap_or_else(|| id.clone());
            let latest = sessions
                .first()
                .map(|session| session.updated_at)
                .unwrap_or_default();
            projects.push((
                RelayProjectSummary {
                    id,
                    name,
                    path,
                    pinned: false,
                    sessions,
                },
                latest,
            ));
        }
    }
    projects.sort_by(|(a, a_latest), (b, b_latest)| {
        b.pinned
            .cmp(&a.pinned)
            .then_with(|| b_latest.cmp(a_latest))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.id.cmp(&b.id))
    });
    Ok(projects.into_iter().map(|(project, _)| project).collect())
}

pub fn load_relay_session(project: String, session_id: String) -> Result<Value, String> {
    let path = session_file(&project, &session_id);
    fs::read_to_string(path)
        .map_err(|e| format!("No se pudo leer la sesión: {e}"))?
        .parse()
        .map_err(|e| format!("Sesión inválida: {e}"))
}

pub fn rename_relay_session(
    project: String,
    session_id: String,
    title: String,
) -> Result<(), String> {
    let path = session_file(&project, &session_id);
    let raw = fs::read_to_string(&path).map_err(|e| format!("No se pudo leer la sesión: {e}"))?;
    let mut value: Value =
        serde_json::from_str(&raw).map_err(|e| format!("Sesión inválida: {e}"))?;
    value["title"] = Value::String(title.trim().to_string());
    value["updated_at"] = Value::Number(now().into());
    fs::write(
        path,
        serde_json::to_vec_pretty(&value).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("No se pudo renombrar la sesión: {e}"))
}

pub fn delete_relay_session(project: String, session_id: String) -> Result<(), String> {
    let target = session_file(&project, &session_id);
    let attachments_root = attachments::attachments_dir()?;
    let deleted_candidates = read_session_attachment_paths(&target, &attachments_root);

    fs::remove_file(&target).map_err(|e| format!("No se pudo borrar la sesión: {e}"))?;

    if deleted_candidates.is_empty() {
        return Ok(());
    }

    cleanup_deleted_session_attachments_at(
        &root().join("sessions"),
        &attachments_root,
        &deleted_candidates,
    )
    .map(|_| ())
    .map_err(|e| format!("La sesión se borró, pero no se pudieron limpiar los adjuntos: {e}"))
}

fn read_session_attachment_paths(path: &Path, attachments_root: &Path) -> HashSet<PathBuf> {
    let mut paths = HashSet::new();
    if let Ok(raw) = fs::read_to_string(path) {
        if let Ok(value) = serde_json::from_str::<Value>(&raw) {
            collect_attachment_paths(&value, attachments_root, &mut paths);
        }
    }
    paths
}

fn collect_attachment_paths(
    value: &Value,
    attachments_root: &Path,
    referenced: &mut HashSet<PathBuf>,
) {
    match value {
        Value::Object(object) => {
            if let Some(Value::Array(attachments)) = object.get("attachments") {
                for attachment in attachments {
                    let Some(path) = attachment.get("path").and_then(Value::as_str) else {
                        continue;
                    };
                    let path = PathBuf::from(path);
                    if path.starts_with(attachments_root) {
                        referenced.insert(path);
                    }
                }
            }
            for child in object.values() {
                collect_attachment_paths(child, attachments_root, referenced);
            }
        }
        Value::Array(values) => {
            for child in values {
                collect_attachment_paths(child, attachments_root, referenced);
            }
        }
        _ => {}
    }
}

fn referenced_attachment_paths(
    sessions_root: &Path,
    attachments_root: &Path,
) -> Result<HashSet<PathBuf>, String> {
    let mut referenced = HashSet::new();
    let Ok(projects) = fs::read_dir(sessions_root) else {
        return Ok(referenced);
    };

    for project in projects.flatten().filter(|entry| entry.path().is_dir()) {
        let files = fs::read_dir(project.path())
            .map_err(|e| format!("No se pudieron leer las sesiones: {e}"))?;
        for file in files.flatten() {
            let path = file.path();
            if !is_state_file(&path) {
                continue;
            }
            let raw = fs::read_to_string(&path)
                .map_err(|e| format!("No se pudo leer la sesión {}: {e}", path.display()))?;
            let value: Value = serde_json::from_str(&raw)
                .map_err(|e| format!("Sesión inválida {}: {e}", path.display()))?;
            collect_attachment_paths(&value, attachments_root, &mut referenced);
        }
    }

    Ok(referenced)
}

fn cleanup_deleted_session_attachments_at(
    sessions_root: &Path,
    attachments_root: &Path,
    deleted_candidates: &HashSet<PathBuf>,
) -> Result<usize, String> {
    if deleted_candidates.is_empty() {
        return Ok(0);
    }
    let still_referenced = referenced_attachment_paths(sessions_root, attachments_root)?;
    let mut removed = 0;

    for path in deleted_candidates {
        if !path.starts_with(attachments_root) || still_referenced.contains(path) {
            continue;
        }
        match fs::metadata(path) {
            Ok(meta) if meta.is_file() => {
                fs::remove_file(path)
                    .map_err(|e| format!("No se pudo borrar el adjunto {}: {e}", path.display()))?;
                removed += 1;
            }
            Ok(_) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => {
                return Err(format!(
                    "No se pudo inspeccionar el adjunto {}: {err}",
                    path.display()
                ));
            }
        }
    }

    Ok(removed)
}

pub fn add_pinned_project(project: Value) -> Result<(), String> {
    let path = project
        .get("path")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if path.trim().is_empty() {
        return Err("La ruta del proyecto no puede estar vacía".to_string());
    }
    let id = project
        .get("id")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| project_id(path));
    let name = project
        .get("name")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            Path::new(path)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("Proyecto")
        });
    let mut all = read_pinned();
    if let Some(existing) = all.iter_mut().find(|p| p.id == id) {
        existing.name = name.to_string();
        existing.path = path.to_string();
        existing.updated_at = now();
    } else {
        all.push(PinnedProject {
            id,
            name: name.to_string(),
            path: path.to_string(),
            created_at: now(),
            updated_at: now(),
        });
    }
    write_pinned(&all)
}

pub fn remove_pinned_project(project_id: String) -> Result<(), String> {
    let mut all = read_pinned();
    all.retain(|p| p.id != project_id);
    write_pinned(&all)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleanup_removes_only_deleted_session_unreferenced_attachments_and_preserves_drafts() {
        let test_root = std::env::temp_dir().join(format!(
            "relay-session-attachments-test-{}",
            std::process::id()
        ));
        let sessions_root = test_root.join("sessions");
        let project_root = sessions_root.join("project");
        let attachments_root = test_root.join("attachments");
        fs::create_dir_all(&project_root).expect("crear sesiones de prueba");
        fs::create_dir_all(&attachments_root).expect("crear adjuntos de prueba");

        let shared = attachments_root.join("shared.png");
        let deleted_only = attachments_root.join("deleted_only.png");
        let unsent_draft = attachments_root.join("unsent_draft.png");
        fs::write(&shared, b"shared").expect("crear adjunto compartido");
        fs::write(&deleted_only, b"deleted").expect("crear adjunto de sesión borrada");
        fs::write(&unsent_draft, b"draft").expect("crear adjunto pendiente en borrador");

        // Remaining session still references `shared.png`
        let remaining_session = serde_json::json!({
            "attachments": [{"path": shared.to_string_lossy()}]
        });
        fs::write(
            project_root.join("remaining.state.json"),
            serde_json::to_vec(&remaining_session).expect("serializar sesión restante"),
        )
        .expect("crear sesión restante");

        // Deleted session referenced both `shared.png` and `deleted_only.png`
        let candidates: HashSet<PathBuf> = [shared.clone(), deleted_only.clone()].into_iter().collect();

        let removed = cleanup_deleted_session_attachments_at(
            &sessions_root,
            &attachments_root,
            &candidates,
        )
        .expect("limpiar adjuntos");

        assert_eq!(removed, 1);
        assert!(shared.exists());
        assert!(!deleted_only.exists());
        assert!(unsent_draft.exists());
        fs::remove_dir_all(test_root).expect("limpiar directorio de prueba");
    }

    #[test]
    fn cleanup_ignores_paths_outside_relay_attachments() {
        let test_root = std::env::temp_dir().join(format!(
            "relay-session-external-attachment-test-{}",
            std::process::id()
        ));
        let sessions_root = test_root.join("sessions");
        let project_root = sessions_root.join("project");
        let attachments_root = test_root.join("attachments");
        let external_root = test_root.join("originals");
        fs::create_dir_all(&project_root).expect("crear sesiones de prueba");
        fs::create_dir_all(&attachments_root).expect("crear adjuntos de prueba");
        fs::create_dir_all(&external_root).expect("crear originales de prueba");

        let external = external_root.join("original.png");
        fs::write(&external, b"original").expect("crear original");
        let candidates: HashSet<PathBuf> = [external.clone()].into_iter().collect();

        let removed = cleanup_deleted_session_attachments_at(
            &sessions_root,
            &attachments_root,
            &candidates,
        )
        .expect("limpiar adjuntos");

        assert_eq!(removed, 0);
        assert!(external.exists());
        fs::remove_dir_all(test_root).expect("limpiar directorio de prueba");
    }
}
