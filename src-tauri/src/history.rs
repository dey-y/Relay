use serde::Serialize;
use serde_json::json;
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize)]
pub struct SessionSummary {
    pub id: String,
    pub project: String,
    pub filename: String,
    pub log_path: String,
    pub jsonl_path: String,
    pub size_bytes: u64,
    pub modified_epoch: u64,
}

struct OpenSessionLog {
    seq: u64,
    jsonl_path: PathBuf,
    log_path: PathBuf,
}

#[derive(Clone, Default)]
pub struct SessionLogger {
    active: Arc<Mutex<HashMap<String, Option<OpenSessionLog>>>>,
}

impl SessionLogger {
    pub fn sessions_root() -> PathBuf {
        let base = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
        base.join(".local/share/relay/sessions")
    }

    pub fn vault_conversations_dir() -> PathBuf {
        crate::config::resolved_vault_path().join("03_Conversaciones")
    }

    // A None entry blocks late events and pending autosaves until Relay exits.
    pub fn save_chat(&self, session: serde_json::Value) -> Result<(), String> {
        let guard = self
            .active
            .lock()
            .map_err(|_| "Mutex historial bloqueado")?;
        if let Some(id) = session["id"].as_str() {
            if matches!(guard.get(id), Some(None)) {
                return Ok(());
            }
        }
        crate::sessions::save_relay_session(session)
    }

    pub fn delete_chat(&self, project: String, id: String) -> Result<(), String> {
        let mut guard = self
            .active
            .lock()
            .map_err(|_| "Mutex historial bloqueado")?;
        let chat = crate::sessions::load_relay_session(project.clone(), id.clone())?;
        if chat["id"].as_str() != Some(&id) || !id.starts_with("tab-") {
            return Err("Identificador de chat inválido".into());
        }
        let workspace = chat["project_path"].as_str().unwrap_or_default();
        remove_chat_logs(&Self::sessions_root(), &id, workspace)?;
        let result = crate::sessions::delete_relay_session(project.clone(), id.clone());
        if result.is_ok() || !crate::sessions::session_file(&project, &id).exists() {
            guard.insert(id, None);
        }
        result
    }

    pub fn log_event(
        &self,
        tab_id: &str,
        workspace: &str,
        kind: &str,
        actor: &str,
        summary: &str,
        details: Option<&str>,
    ) -> Result<(), String> {
        let mut guard = self
            .active
            .lock()
            .map_err(|_| "Mutex historial bloqueado")?;
        let Some(entry) = guard.entry(tab_id.to_string()).or_insert_with(|| {
            let slug = slugify(
                Path::new(workspace)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("proyecto"),
            );
            let dir = Self::sessions_root().join(&slug);
            let _ = fs::create_dir_all(&dir);
            let stamp = local_timestamp_filename();
            let key: String = tab_id
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
                .collect();
            let stem = format!("{stamp}_{slug}_{key}");
            Some(OpenSessionLog {
                seq: 0,
                jsonl_path: dir.join(format!("{stem}.jsonl")),
                log_path: dir.join(format!("{stem}.log")),
            })
        }) else {
            return Ok(());
        };

        entry.seq += 1;
        let ts = local_iso_timestamp();
        let hms = ts
            .split('T')
            .nth(1)
            .and_then(|s| s.get(..8))
            .unwrap_or("00:00:00");

        let json_line = json!({
            "seq": entry.seq,
            "ts": ts,
            "kind": kind,
            "actor": actor,
            "workspace": workspace,
            "summary": summary,
            "details": details,
        });

        if let Ok(mut jf) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&entry.jsonl_path)
        {
            let _ = writeln!(jf, "{}", json_line);
        }

        if let Ok(mut lf) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&entry.log_path)
        {
            let tag = format!("[{kind}]").to_uppercase();
            let _ = writeln!(lf, "[{hms}] {tag:<12} ({actor}) {summary}");
            if let Some(d) = details.filter(|s| !s.trim().is_empty()) {
                for line in d.lines().take(6) {
                    let _ = writeln!(lf, "           {line}");
                }
            }
        }

        Ok(())
    }

    pub fn list_sessions() -> Vec<SessionSummary> {
        let root = Self::sessions_root();
        let mut out = Vec::new();
        let Ok(projects) = fs::read_dir(&root) else {
            return out;
        };

        for proj_entry in projects.flatten() {
            let proj_path = proj_entry.path();
            if !proj_path.is_dir() {
                continue;
            }
            let project = proj_entry.file_name().to_string_lossy().into_owned();
            let Ok(files) = fs::read_dir(&proj_path) else {
                continue;
            };
            for file_entry in files.flatten() {
                let path = file_entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("log") {
                    continue;
                }
                let meta = fs::metadata(&path).ok();
                let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
                let modified_epoch = meta
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                let filename = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("sesion")
                    .to_string();
                let jsonl_path = path.with_extension("jsonl");
                out.push(SessionSummary {
                    id: format!("{project}/{filename}"),
                    project: project.clone(),
                    filename,
                    log_path: path.to_string_lossy().into_owned(),
                    jsonl_path: jsonl_path.to_string_lossy().into_owned(),
                    size_bytes,
                    modified_epoch,
                });
            }
        }

        out.sort_by(|a, b| b.modified_epoch.cmp(&a.modified_epoch));
        out.truncate(80);
        out
    }

    fn validate_session_log_path(log_path: &str) -> Result<PathBuf, String> {
        let root = Self::sessions_root();
        let canonical_root = fs::canonicalize(&root).unwrap_or(root);
        let candidate = fs::canonicalize(log_path)
            .map_err(|e| format!("No se pudo resolver la ruta de historial: {e}"))?;
        if !candidate.starts_with(&canonical_root) {
            return Err("Ruta de historial fuera de ~/.local/share/relay/sessions".to_string());
        }
        Ok(candidate)
    }

    pub fn read_session_log(log_path: &str) -> Result<String, String> {
        let path = Self::validate_session_log_path(log_path)?;
        fs::read_to_string(&path).map_err(|e| format!("No se pudo leer el historial: {e}"))
    }

    pub fn delete_session(log_path: &str) -> Result<(), String> {
        let path = Self::validate_session_log_path(log_path)?;
        let jsonl_path = path.with_extension("jsonl");
        if path.is_file() {
            fs::remove_file(&path)
                .map_err(|e| format!("No se pudo eliminar el archivo .log: {e}"))?;
        }
        if jsonl_path.is_file() {
            fs::remove_file(&jsonl_path)
                .map_err(|e| format!("No se pudo eliminar el archivo .jsonl: {e}"))?;
        }
        if let Some(parent) = path.parent() {
            let is_empty = fs::read_dir(parent)
                .map(|mut d| d.next().is_none())
                .unwrap_or(false);
            if is_empty {
                let _ = fs::remove_dir(parent);
            }
        }
        Ok(())
    }

    pub fn export_to_vault(log_path: &str, topic: &str) -> Result<String, String> {
        let validated_path = Self::validate_session_log_path(log_path)?;
        let content = fs::read_to_string(&validated_path)
            .map_err(|e| format!("No se pudo leer el historial: {e}"))?;
        let date = local_date();
        let clean_topic = slugify_title(topic);
        if clean_topic.is_empty() {
            return Err("Indica un nombre de tema para la nota de MyVault".to_string());
        }

        let vault_dir = Self::vault_conversations_dir();
        if !vault_dir.is_dir() {
            return Err(format!(
                "No se encontró la carpeta de MyVault: {}",
                vault_dir.display()
            ));
        }

        let project_slug = validated_path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("");
        let target_dir = resolve_vault_project_subdir(&vault_dir, project_slug);
        let _ = fs::create_dir_all(&target_dir);

        let dest = target_dir.join(format!("{date}_{clean_topic}.md"));
        let title_human = topic.trim();

        let md = format!(
            "---\nfecha: {date}\n---\n\n# {date} — {title_human}\n\n## 1. Objetivo y contexto inicial\nSesión destilada desde el historial de **Relay** (`{}`).\n\n## 2. Desarrollo cronológico y puntos debatidos\n```text\n{}\n```\n\n## 3. Decisiones tomadas (con alternativas y motivo)\n- *(Completar o ajustar si hubo decisiones clave de arquitectura en esta sesión).*\n\n## 4. Cambios técnicos concretos\n- Archivo fuente de trazas: `{}`\n\n## 5. Próximos pasos / Pendientes\n- [ ] Revisar entregables generados en la sesión.\n",
            validated_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("sesion.log"),
            content.trim(),
            validated_path.display()
        );

        fs::write(&dest, md).map_err(|e| format!("No se pudo escribir en MyVault: {e}"))?;
        Ok(dest.to_string_lossy().into_owned())
    }
}

fn resolve_vault_project_subdir(vault_conversations: &Path, project_slug: &str) -> PathBuf {
    let needle = slugify(project_slug);
    if needle.is_empty() {
        return vault_conversations.to_path_buf();
    }
    if let Ok(entries) = fs::read_dir(vault_conversations) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if slugify(&name) == needle {
                    return path;
                }
            }
        }
    }
    vault_conversations.to_path_buf()
}

fn remove_chat_logs(root: &Path, id: &str, workspace: &str) -> Result<(), String> {
    let suffix = format!("_{id}");
    // Older builds stored only the last five characters in reverse order.
    let short: String = id.chars().rev().take(5).collect();
    let tail: String = short.chars().rev().collect();
    let legacy = format!("_{short}");
    let scan = |dir: &Path| -> std::io::Result<Vec<fs::DirEntry>> { fs::read_dir(dir)?.collect() };
    let mut targets = Vec::new();
    let mut ambiguous = false;
    let io_err = |e| format!("No se pudo revisar el historial: {e}");
    for dir in scan(root).map_err(io_err)? {
        if !dir.file_type().map_err(io_err)?.is_dir() {
            continue;
        }
        for file in scan(&dir.path()).map_err(io_err)? {
            if !file.file_type().map_err(io_err)?.is_file() {
                continue;
            }
            let path = file.path();
            let name = file.file_name();
            let name = name.to_string_lossy();
            if let Some(other) = name.strip_suffix(".state.json") {
                ambiguous |= other != id && other.ends_with(&tail);
                continue;
            }
            let Some(stem) = name
                .strip_suffix(".log")
                .or_else(|| name.strip_suffix(".jsonl"))
            else {
                continue;
            };
            if stem.ends_with(&suffix) {
                targets.push((path, false));
            } else if stem.ends_with(&legacy) && !workspace.is_empty() {
                let data = path.with_extension("jsonl");
                if !data.is_symlink() && data.is_file() {
                    let raw = fs::read_to_string(data).map_err(io_err)?;
                    let first = raw
                        .lines()
                        .next()
                        .and_then(|line| serde_json::from_str::<serde_json::Value>(line).ok());
                    if first.as_ref().and_then(|v| v["workspace"].as_str()) == Some(workspace) {
                        targets.push((path, true));
                    }
                }
            }
        }
    }
    if ambiguous && targets.iter().any(|(_, old)| *old) {
        return Err(
            "Hay varios chats con el mismo identificador antiguo. Revisa el historial.".into(),
        );
    }
    targets.sort_by_key(|(path, _)| path.extension() == Some("jsonl".as_ref()));
    for (path, _) in targets {
        fs::remove_file(path).map_err(|e| format!("No se pudo borrar el historial: {e}"))?;
    }
    Ok(())
}

fn slugify(raw: &str) -> String {
    let mut s: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    while s.contains("__") {
        s = s.replace("__", "_");
    }
    s.trim_matches('_').to_string()
}

fn slugify_title(raw: &str) -> String {
    let mut s: String = raw
        .trim()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    while s.contains("__") {
        s = s.replace("__", "_");
    }
    s.trim_matches('_').to_string()
}

fn local_date() -> String {
    Command::new("date")
        .arg("+%Y-%m-%d")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "2026-01-01".to_string())
}

fn local_timestamp_filename() -> String {
    Command::new("date")
        .arg("+%Y-%m-%d_%H%M")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "2026-01-01_0000".to_string())
}

fn local_iso_timestamp() -> String {
    Command::new("date")
        .arg("+%Y-%m-%dT%H:%M:%S%z")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "2026-01-01T00:00:00+0000".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugifies_vault_titles_without_spaces() {
        assert_eq!(
            slugify_title("Relay Fase 2 — MCP Bus"),
            "Relay_Fase_2_MCP_Bus"
        );
        assert_eq!(slugify("Mi Proyecto/Test"), "mi_proyecto_test");
    }

    #[test]
    fn legacy_logs_require_matching_workspace_and_unique_tail() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let dir = root.join("demo");
        fs::create_dir_all(&dir).unwrap();
        let log = dir.join("2026-12-27_1111_demo_edcba.log");
        let data = log.with_extension("jsonl");
        fs::write(&log, "test").unwrap();
        fs::write(&data, r#"{"workspace":"/demo"}"#).unwrap();
        let id = "tab-one-abcde";
        remove_chat_logs(&root, id, "/other/demo").unwrap();
        let conflict = dir.join("tab-two-abcde.state.json");
        fs::write(&conflict, "{}").unwrap();
        assert!(remove_chat_logs(&root, id, "/demo").is_err());
        assert!(log.exists() && data.exists());
        fs::remove_file(conflict).unwrap();
        remove_chat_logs(&root, id, "/demo").unwrap();
        assert!(!log.exists() && !data.exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn delete_chat_blocks_late_writes_and_preserves_other_chats() {
        // Run with an isolated home without changing HOME for concurrent tests.
        if std::env::var_os("RELAY_TEST_CHAT_HOME").is_none() {
            let home = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
            fs::create_dir(&home).unwrap();
            let status = Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "history::tests::delete_chat_blocks_late_writes_and_preserves_other_chats",
                ])
                .env("HOME", &home)
                .env("RELAY_TEST_CHAT_HOME", &home)
                .status()
                .unwrap();
            fs::remove_dir_all(home).unwrap();
            assert!(status.success());
            return;
        }
        let root = SessionLogger::sessions_root();
        assert!(root.starts_with(std::env::var_os("RELAY_TEST_CHAT_HOME").unwrap()));
        let logger = SessionLogger::default();
        let id = "tab-first-abcde";
        let other = "tab-second-abcde";
        let session = json!({"id": id, "project_id": "demo", "project_path": "/demo"});
        logger.save_chat(session.clone()).unwrap();
        for key in [id, other] {
            logger
                .log_event(key, "/demo", "prompt", "test", "test", None)
                .unwrap();
        }
        assert_eq!(SessionLogger::list_sessions().len(), 2);
        let old = root.join("demo/earlier_tab-first-abcde.jsonl");
        fs::write(&old, "{}").unwrap();
        logger.delete_chat("demo".into(), id.into()).unwrap();
        logger.save_chat(session).unwrap();
        logger
            .log_event(id, "/demo", "prompt", "test", "late", None)
            .unwrap();
        assert!(!old.exists());
        assert!(!crate::sessions::session_file("demo", id).exists());
        let remaining = SessionLogger::list_sessions();
        assert_eq!(remaining.len(), 1);
        assert!(remaining[0].filename.ends_with(other));
        assert_eq!(fs::read_dir(root.join("demo")).unwrap().count(), 2);
    }
}
