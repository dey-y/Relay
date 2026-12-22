use crate::adapters::{build_command, format_prompt_payload, AgentKind, PermissionMode};
use crate::caelestia;
use portable_pty::{native_pty_system, Child, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct SpawnedPty {
    pub pty_id: String,
    pub cwd: String,
    pub display_cwd: String,
}

#[derive(Debug, Clone, Serialize)]
struct PtyDataEvent {
    pty_id: String,
    data: String,
}

#[derive(Debug, Clone, Serialize)]
struct PtyExitEvent {
    pty_id: String,
}

#[derive(Debug, Clone, Serialize)]
struct PtyCwdEvent {
    pty_id: String,
    cwd: String,
    display_cwd: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LiveCommand {
    pub pid: u32,
    pub cmd: String,
    pub cwd: String,
    pub display_cwd: String,
}

#[derive(Debug, Clone, Serialize)]
struct PtyCommandsEvent {
    pty_id: String,
    commands: Vec<LiveCommand>,
}

struct PtySession {
    kind: AgentKind,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
    alive: Arc<AtomicBool>,
}

#[derive(Clone, Default)]
pub struct PtyManager {
    sessions: Arc<Mutex<HashMap<String, PtySession>>>,
}

impl PtyManager {
    pub fn spawn(
        &self,
        app: AppHandle,
        kind: AgentKind,
        permission: PermissionMode,
        cwd_str: Option<String>,
        cols: u16,
        rows: u16,
    ) -> Result<SpawnedPty, String> {
        let root_cwd = resolve_cwd(cwd_str);
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(8),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("No se pudo abrir el PTY: {e}"))?;

        let is_light = caelestia::load_scheme().mode == "light";
        let cmd = build_command(kind, permission, &root_cwd, is_light);
        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("No se pudo lanzar el proceso ({kind:?}): {e}"))?;
        let pid = child.process_id();

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("No se pudo clonar lector PTY: {e}"))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("No se pudo obtener escritor PTY: {e}"))?;

        let pty_id = Uuid::new_v4().to_string();
        let alive = Arc::new(AtomicBool::new(true));

        let session = PtySession {
            kind,
            writer: Arc::new(Mutex::new(writer)),
            master: pair.master,
            child,
            alive: Arc::clone(&alive),
        };

        {
            let mut guard = self.sessions.lock().map_err(|_| "Mutex PTY bloqueado")?;
            guard.insert(pty_id.clone(), session);
        }

        // Reader thread with safe incremental UTF-8 decoding (never splits multibyte glyphs)
        let read_app = app.clone();
        let read_id = pty_id.clone();
        let read_alive = Arc::clone(&alive);
        thread::spawn(move || {
            let mut buf = [0u8; 4096];
            let mut pending: Vec<u8> = Vec::new();

            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        pending.extend_from_slice(&buf[..n]);
                        let text = drain_valid_utf8(&mut pending);
                        if !text.is_empty() {
                            let _ = read_app.emit(
                                "pty:data",
                                PtyDataEvent {
                                    pty_id: read_id.clone(),
                                    data: text,
                                },
                            );
                        }
                    }
                    Err(_) => break,
                }
            }

            if !pending.is_empty() {
                let tail = String::from_utf8_lossy(&pending).into_owned();
                let _ = read_app.emit(
                    "pty:data",
                    PtyDataEvent {
                        pty_id: read_id.clone(),
                        data: tail,
                    },
                );
            }

            read_alive.store(false, Ordering::SeqCst);
            let _ = read_app.emit("pty:exit", PtyExitEvent { pty_id: read_id });
        });

        // Live CWD + background child command monitor via Linux /proc
        if let Some(root_pid) = pid {
            let mon_app = app;
            let mon_id = pty_id.clone();
            let mon_alive = Arc::clone(&alive);
            let base_root = root_cwd.clone();
            thread::spawn(move || {
                let mut last_cwd = base_root.clone();
                let mut last_commands: Vec<LiveCommand> = Vec::new();
                while mon_alive.load(Ordering::SeqCst) {
                    thread::sleep(Duration::from_millis(750));
                    if !mon_alive.load(Ordering::SeqCst) {
                        break;
                    }
                    if let Some(current) = inspect_process_cwd(root_pid) {
                        if current != last_cwd {
                            last_cwd = current.clone();
                            let display_cwd = format_display_cwd(&current, &base_root);
                            let _ = mon_app.emit(
                                "pty:cwd",
                                PtyCwdEvent {
                                    pty_id: mon_id.clone(),
                                    cwd: current.to_string_lossy().into_owned(),
                                    display_cwd,
                                },
                            );
                        }
                    }

                    let current_cmds = inspect_live_commands(root_pid, &base_root);
                    if current_cmds != last_commands {
                        last_commands = current_cmds.clone();
                        let _ = mon_app.emit(
                            "pty:commands",
                            PtyCommandsEvent {
                                pty_id: mon_id.clone(),
                                commands: current_cmds,
                            },
                        );
                    }
                }
            });
        }

        let display_cwd = format_display_cwd(&root_cwd, &root_cwd);
        Ok(SpawnedPty {
            pty_id,
            cwd: root_cwd.to_string_lossy().into_owned(),
            display_cwd,
        })
    }

    pub fn write(&self, pty_id: &str, data: &str) -> Result<(), String> {
        let writer = {
            let guard = self.sessions.lock().map_err(|_| "Mutex PTY bloqueado")?;
            let session = guard.get(pty_id).ok_or("Sesión PTY no encontrada")?;
            Arc::clone(&session.writer)
        };
        let mut w = writer.lock().map_err(|_| "Mutex escritor bloqueado")?;
        w.write_all(data.as_bytes())
            .map_err(|e| format!("Error escribiendo en PTY: {e}"))?;
        w.flush()
            .map_err(|e| format!("Error al vaciar buffer PTY: {e}"))
    }

    pub fn send_prompt(&self, pty_id: &str, prompt: &str) -> Result<(), String> {
        let (writer, kind) = {
            let guard = self.sessions.lock().map_err(|_| "Mutex PTY bloqueado")?;
            let session = guard.get(pty_id).ok_or("Sesión PTY no encontrada")?;
            (Arc::clone(&session.writer), session.kind)
        };

        let (payload, needs_enter_delay) = format_prompt_payload(kind, prompt);

        thread::spawn(move || {
            if let Ok(mut w) = writer.lock() {
                let _ = w.write_all(&payload);
                let _ = w.flush();
            }
            if needs_enter_delay {
                thread::sleep(Duration::from_millis(55));
                if let Ok(mut w) = writer.lock() {
                    let _ = w.write_all(b"\r");
                    let _ = w.flush();
                }
            }
        });

        Ok(())
    }

    pub fn resize(&self, pty_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let guard = self.sessions.lock().map_err(|_| "Mutex PTY bloqueado")?;
        let session = guard.get(pty_id).ok_or("Sesión PTY no encontrada")?;
        session
            .master
            .resize(PtySize {
                rows: rows.max(4),
                cols: cols.max(10),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Error redimensionando PTY: {e}"))
    }

    pub fn kill(&self, pty_id: &str) -> Result<(), String> {
        let mut guard = self.sessions.lock().map_err(|_| "Mutex PTY bloqueado")?;
        if let Some(mut session) = guard.remove(pty_id) {
            session.alive.store(false, Ordering::SeqCst);
            let _ = session.child.kill();
        }
        Ok(())
    }

    pub fn kill_all(&self) {
        if let Ok(mut guard) = self.sessions.lock() {
            for (_, mut session) in guard.drain() {
                session.alive.store(false, Ordering::SeqCst);
                let _ = session.child.kill();
            }
        }
    }
}

fn drain_valid_utf8(pending: &mut Vec<u8>) -> String {
    let mut out = String::new();
    let mut consumed = 0;

    while consumed < pending.len() {
        match std::str::from_utf8(&pending[consumed..]) {
            Ok(valid) => {
                out.push_str(valid);
                consumed = pending.len();
            }
            Err(err) => {
                let valid_up_to = err.valid_up_to();
                if valid_up_to > 0 {
                    if let Ok(valid) = std::str::from_utf8(&pending[consumed..consumed + valid_up_to]) {
                        out.push_str(valid);
                    }
                    consumed += valid_up_to;
                }
                if let Some(invalid_len) = err.error_len() {
                    out.push('\u{FFFD}');
                    consumed += invalid_len;
                } else {
                    // Incomplete multibyte sequence at the end — keep it for the next read.
                    break;
                }
            }
        }
    }

    if consumed > 0 {
        pending.drain(..consumed);
    }

    out
}

fn resolve_cwd(cwd_str: Option<String>) -> PathBuf {
    if let Some(raw) = cwd_str {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let expanded = if let Some(rest) = trimmed.strip_prefix("~/") {
                dirs::home_dir()
                    .map(|h| h.join(rest))
                    .unwrap_or_else(|| PathBuf::from(trimmed))
            } else if trimmed == "~" {
                dirs::home_dir().unwrap_or_else(|| PathBuf::from(trimmed))
            } else {
                PathBuf::from(trimmed)
            };
            if expanded.is_dir() {
                return expanded.canonicalize().unwrap_or(expanded);
            }
        }
    }

    std::env::current_dir()
        .ok()
        .filter(|p| p.is_dir())
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("/"))
}

fn inspect_process_cwd(pid: u32) -> Option<PathBuf> {
    let target_pid = deepest_child_pid(pid, 4);
    fs::read_link(format!("/proc/{target_pid}/cwd"))
        .ok()
        .or_else(|| fs::read_link(format!("/proc/{pid}/cwd")).ok())
}

fn deepest_child_pid(pid: u32, max_depth: usize) -> u32 {
    if max_depth == 0 {
        return pid;
    }
    let task_dir = format!("/proc/{pid}/task");
    let Ok(entries) = fs::read_dir(task_dir) else {
        return pid;
    };
    for entry in entries.flatten() {
        let children_path = entry.path().join("children");
        if let Ok(content) = fs::read_to_string(children_path) {
            if let Some(last_child) = content
                .split_whitespace()
                .filter_map(|s| s.parse::<u32>().ok())
                .last()
            {
                return deepest_child_pid(last_child, max_depth - 1);
            }
        }
    }
    pid
}

fn direct_child_pids(pid: u32) -> Vec<u32> {
    let mut out = Vec::new();
    let task_dir = format!("/proc/{pid}/task");
    let Ok(entries) = fs::read_dir(task_dir) else {
        return out;
    };
    for entry in entries.flatten() {
        let children_path = entry.path().join("children");
        if let Ok(content) = fs::read_to_string(children_path) {
            for child in content
                .split_whitespace()
                .filter_map(|s| s.parse::<u32>().ok())
            {
                if !out.contains(&child) {
                    out.push(child);
                }
            }
        }
    }
    out
}

fn read_proc_cmdline(pid: u32) -> Option<String> {
    let raw = fs::read(format!("/proc/{pid}/cmdline")).ok()?;
    parse_proc_cmdline_bytes(&raw)
}

fn parse_proc_cmdline_bytes(raw: &[u8]) -> Option<String> {
    let parts: Vec<String> = raw
        .split(|&b| b == 0)
        .filter(|s| !s.is_empty())
        .map(|s| String::from_utf8_lossy(s).into_owned())
        .collect();
    if parts.is_empty() {
        return None;
    }
    let first_bin = Path::new(&parts[0])
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&parts[0]);

    if parts.len() == 1 {
        Some(first_bin.to_string())
    } else {
        Some(format!("{first_bin} {}", parts[1..].join(" ")))
    }
}

fn is_internal_noise_cmd(cmd: &str) -> bool {
    let lower = cmd.to_lowercase();
    lower.contains("language_server")
        || lower.contains("crashpad")
        || lower.contains("chrome-sandbox")
        || lower.starts_with("agy")
        || lower.starts_with("codex")
}

fn is_shell_wrapper(cmd: &str) -> bool {
    let first = cmd.split_whitespace().next().unwrap_or("");
    matches!(first, "sh" | "bash" | "zsh" | "fish" | "dash" | "bwrap")
}

fn inspect_live_commands(root_pid: u32, base_root: &Path) -> Vec<LiveCommand> {
    let mut results = Vec::new();
    let mut stack: Vec<(u32, usize)> = direct_child_pids(root_pid)
        .into_iter()
        .map(|c| (c, 1))
        .collect();

    while let Some((pid, depth)) = stack.pop() {
        if depth > 6 {
            continue;
        }
        let children = direct_child_pids(pid);
        let cmd = match read_proc_cmdline(pid) {
            Some(c) => c,
            None => continue,
        };

        if is_internal_noise_cmd(&cmd) {
            for child in children {
                stack.push((child, depth + 1));
            }
            continue;
        }

        // If this is a wrapper shell that already spawned real child commands, descend to the leaf command(s).
        if is_shell_wrapper(&cmd) && !children.is_empty() {
            for child in children {
                stack.push((child, depth + 1));
            }
            continue;
        }

        let proc_cwd = fs::read_link(format!("/proc/{pid}/cwd"))
            .unwrap_or_else(|_| base_root.to_path_buf());
        let display_cwd = format_display_cwd(&proc_cwd, base_root);

        let compact = if cmd.len() > 140 {
            format!("{}…", &cmd[..140])
        } else {
            cmd
        };

        results.push(LiveCommand {
            pid,
            cmd: compact,
            cwd: proc_cwd.to_string_lossy().into_owned(),
            display_cwd,
        });
    }

    results.sort_by_key(|c| c.pid);
    results.truncate(8);
    results
}

pub fn format_display_cwd(current: &Path, root: &Path) -> String {
    if current == root {
        let name = root
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(".");
        return format!("{name}/");
    }

    if let Ok(rel) = current.strip_prefix(root) {
        let rel_str = rel.to_string_lossy();
        if !rel_str.is_empty() {
            return format!("{rel_str}/");
        }
    }

    if let Some(home) = dirs::home_dir() {
        if let Ok(rel) = current.strip_prefix(&home) {
            let rel_str = rel.to_string_lossy();
            if rel_str.is_empty() {
                return "~/".to_string();
            }
            return format!("~/{rel_str}/");
        }
    }

    format!("{}/", current.to_string_lossy().trim_end_matches('/'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf8_drainer_preserves_split_multibyte_glyphs() {
        // Nerd Font folder glyph '\u{f114}' -> 3 UTF-8 bytes: [0xEF, 0x84, 0x94]
        let glyph = "\u{f114}".as_bytes();
        let mut pending = Vec::new();
        pending.extend_from_slice(b"ok ");
        pending.extend_from_slice(&glyph[..2]); // truncated mid-character

        let first = drain_valid_utf8(&mut pending);
        assert_eq!(first, "ok ");
        assert_eq!(pending, &glyph[..2]);

        pending.extend_from_slice(&glyph[2..]);
        pending.extend_from_slice(b" done");
        let second = drain_valid_utf8(&mut pending);
        assert_eq!(second, "\u{f114} done");
        assert!(pending.is_empty());
    }

    #[test]
    fn display_cwd_shows_relative_subfolder() {
        let root = Path::new("/home/dey/Workspace/Proyectos/relay");
        assert_eq!(format_display_cwd(root, root), "relay/");
        assert_eq!(
            format_display_cwd(Path::new("/home/dey/Workspace/Proyectos/relay/src-tauri"), root),
            "src-tauri/"
        );
    }

    #[test]
    fn parses_proc_cmdline_with_short_binary_name() {
        let raw = b"/nix/store/abc-cargo/bin/cargo\0test\0--quiet\0";
        assert_eq!(
            parse_proc_cmdline_bytes(raw).as_deref(),
            Some("cargo test --quiet")
        );
        assert!(is_internal_noise_cmd("language_server_linux_x64 --port 1234"));
        assert!(!is_internal_noise_cmd("cargo test --quiet"));
    }
}
