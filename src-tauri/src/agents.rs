use crate::adapters::{AgentKind, PermissionMode};
use crate::quotas;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelChoice {
    pub id: String,
    pub label: String,
    pub effort: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AgentDefaults {
    pub agy_model: String,
    pub agy_model_label: String,
    pub agy_effort: String,
    pub agy_models: Vec<ModelChoice>,
    pub codex_model: String,
    pub codex_effort: String,
    pub codex_models: Vec<ModelChoice>,
}

pub fn load_agent_defaults() -> AgentDefaults {
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));

    // 1. Codex defaults from ~/.codex/config.toml + dynamic discovery (`codex app-server` -> `models_cache.json`)
    let mut configured_codex_model: Option<String> = None;
    let mut codex_effort = "medium".to_string();
    if let Ok(raw) = fs::read_to_string(home.join(".codex/config.toml")) {
        for line in raw.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with('[') {
                break;
            }
            if let Some(rest) = trimmed.strip_prefix("model") {
                if let Some(val) = parse_toml_string_rhs(rest) {
                    configured_codex_model = Some(val);
                }
            } else if let Some(rest) = trimmed.strip_prefix("model_reasoning_effort") {
                if let Some(val) = parse_toml_string_rhs(rest) {
                    codex_effort = val;
                }
            }
        }
    }

    // Query Codex and Agy model lists in parallel to halve startup latency.
    let agy_home = home.clone();
    let agy_handle = thread::spawn(move || fetch_agy_models(&agy_home));
    let (mut codex_models, discovered_default) = fetch_codex_models(&home);
    let codex_model = configured_codex_model
        .or(discovered_default)
        .or_else(|| codex_models.first().map(|m| m.id.clone()))
        .unwrap_or_else(|| "gpt-6.3-astra".to_string());

    if !codex_models.iter().any(|m| m.id == codex_model) {
        codex_models.insert(
            0,
            ModelChoice {
                id: codex_model.clone(),
                label: codex_model.clone(),
                effort: None,
            },
        );
    }

    // Deduplicate codex models preserving order
    let mut seen_codex = std::collections::HashSet::new();
    codex_models.retain(|m| seen_codex.insert(m.id.clone()));

    // 2. Agy defaults from ~/.gemini/antigravity-cli/settings.json + `agy models`
    let mut agy_setting_label = "Gemini Neon (Medium)".to_string();
    if let Ok(raw) = fs::read_to_string(home.join(".gemini/antigravity-cli/settings.json")) {
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            if let Some(m) = val.get("model").and_then(|v| v.as_str()) {
                if !m.trim().is_empty() {
                    agy_setting_label = m.trim().to_string();
                }
            }
        }
    }

    let agy_models = agy_handle.join().unwrap_or_default();
    let (agy_model, agy_model_label, agy_effort) =
        resolve_agy_default(&agy_setting_label, &agy_models);

    AgentDefaults {
        agy_model,
        agy_model_label,
        agy_effort,
        agy_models,
        codex_model,
        codex_effort,
        codex_models,
    }
}

fn parse_toml_string_rhs(rest: &str) -> Option<String> {
    let trimmed = rest.trim();
    if !trimmed.starts_with('=') {
        return None;
    }
    let rhs = trimmed[1..].trim();
    let unquoted = rhs
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .or_else(|| rhs.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')))?;
    if unquoted.is_empty() {
        None
    } else {
        Some(unquoted.to_string())
    }
}

fn fetch_codex_models(home: &std::path::Path) -> (Vec<ModelChoice>, Option<String>) {
    let cache_path = home.join(".codex/models_cache.json");
    let cache_is_fresh = fs::metadata(&cache_path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|mtime| mtime.elapsed().ok())
        .is_some_and(|age| age < Duration::from_secs(6 * 3600));

    if cache_is_fresh {
        if let Ok(raw) = fs::read_to_string(&cache_path) {
            let cached = parse_codex_models_cache(&raw);
            if !cached.is_empty() {
                return (cached, None);
            }
        }
    }

    if let Some((models, default_id)) = fetch_codex_models_via_app_server() {
        if !models.is_empty() {
            return (models, default_id);
        }
    }

    if let Ok(raw) = fs::read_to_string(&cache_path) {
        let cached = parse_codex_models_cache(&raw);
        if !cached.is_empty() {
            return (cached, None);
        }
    }

    (Vec::new(), None)
}

fn fetch_codex_models_via_app_server() -> Option<(Vec<ModelChoice>, Option<String>)> {
    let mut child = Command::new("codex")
        .arg("app-server")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;

    let mut stdin = child.stdin.take()?;
    let stdout = child.stdout.take()?;

    let init_payload = concat!(
        r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"relay","version":"0.4"}}}"#,
        "\n",
        r#"{"jsonrpc":"2.0","method":"initialized","params":{}}"#,
        "\n",
        r#"{"jsonrpc":"2.0","id":2,"method":"model/list","params":{"includeHidden":false}}"#,
        "\n"
    );
    if stdin.write_all(init_payload.as_bytes()).is_err() || stdin.flush().is_err() {
        let _ = child.kill();
        let _ = child.wait();
        return None;
    }

    let (tx, rx) = mpsc::channel::<Option<(Vec<ModelChoice>, Option<String>)>>();
    thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            let trimmed = line.trim();
            if trimmed.is_empty() || !trimmed.starts_with('{') {
                continue;
            }
            let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                continue;
            };
            if val.get("id").and_then(|v| v.as_u64()) == Some(2) {
                let parsed = parse_codex_app_server_models(&val);
                let _ = tx.send(Some(parsed));
                return;
            }
        }
        let _ = tx.send(None);
    });

    let result = rx
        .recv_timeout(Duration::from_secs(4))
        .ok()
        .flatten();

    drop(stdin);
    let _ = child.kill();
    let _ = child.wait();

    result
}

fn parse_codex_app_server_models(val: &Value) -> (Vec<ModelChoice>, Option<String>) {
    let mut models = Vec::new();
    let mut default_id = None;
    let Some(items) = val.pointer("/result/data").and_then(|v| v.as_array()) else {
        return (models, default_id);
    };

    for item in items {
        if item.get("hidden").and_then(|v| v.as_bool()).unwrap_or(false) {
            continue;
        }
        let Some(id) = item
            .get("model")
            .or_else(|| item.get("id"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let label = item
            .get("displayName")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(id);

        if item
            .get("isDefault")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
            && default_id.is_none()
        {
            default_id = Some(id.to_string());
        }

        models.push(ModelChoice {
            id: id.to_string(),
            label: label.to_string(),
            effort: None,
        });
    }

    (models, default_id)
}

fn parse_codex_models_cache(raw: &str) -> Vec<ModelChoice> {
    let Ok(val) = serde_json::from_str::<Value>(raw) else {
        return Vec::new();
    };
    let Some(items) = val.get("models").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    let mut listed = Vec::new();
    let mut all = Vec::new();
    for item in items {
        let Some(slug) = item
            .get("slug")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let label = item
            .get("display_name")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(slug);
        let choice = ModelChoice {
            id: slug.to_string(),
            label: label.to_string(),
            effort: None,
        };
        let visibility = item
            .get("visibility")
            .and_then(|v| v.as_str())
            .unwrap_or("list");
        if visibility.eq_ignore_ascii_case("list") {
            listed.push(choice.clone());
        }
        all.push(choice);
    }

    if listed.is_empty() {
        all
    } else {
        listed
    }
}

fn fetch_agy_models(home: &std::path::Path) -> Vec<ModelChoice> {
    let cache_path = home.join(".local/share/relay/agy_models_cache.json");
    let cache_is_fresh = fs::metadata(&cache_path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|mtime| mtime.elapsed().ok())
        .is_some_and(|age| age < Duration::from_secs(6 * 3600));

    if cache_is_fresh {
        if let Some(cached) = read_agy_models_cache(&cache_path) {
            return cached;
        }
    }

    let output = Command::new("agy").arg("models").output();
    if let Ok(out) = output {
        if out.status.success() {
            let stdout = String::from_utf8_lossy(&out.stdout);
            let mut models = Vec::new();
            for line in stdout.lines() {
                let mut parts = line.splitn(2, '\t');
                let Some(id) = parts.next().map(str::trim) else {
                    continue;
                };
                let Some(label) = parts.next().map(str::trim) else {
                    continue;
                };
                if id.is_empty() || label.is_empty() || id.contains(' ') {
                    continue;
                }
                let (clean_label, effort) = split_label_effort(label);
                models.push(ModelChoice {
                    id: id.to_string(),
                    label: clean_label,
                    effort,
                });
            }

            if !models.is_empty() {
                write_agy_models_cache(&cache_path, &models);
                return models;
            }
        }
    }

    read_agy_models_cache(&cache_path).unwrap_or_else(fallback_agy_models)
}

fn read_agy_models_cache(path: &std::path::Path) -> Option<Vec<ModelChoice>> {
    let raw = fs::read_to_string(path).ok()?;
    let models = serde_json::from_str::<Vec<ModelChoice>>(&raw).ok()?;
    if models.is_empty() {
        None
    } else {
        Some(models)
    }
}

fn write_agy_models_cache(path: &std::path::Path, models: &[ModelChoice]) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(bytes) = serde_json::to_vec(models) {
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, bytes).is_ok() {
            let _ = fs::rename(tmp, path);
        }
    }
}

fn fallback_agy_models() -> Vec<ModelChoice> {
    vec![
        ModelChoice {
            id: "gemini-4-neon-medium".to_string(),
            label: "Gemini Neon".to_string(),
            effort: Some("medium".to_string()),
        },
        ModelChoice {
            id: "gemini-4-neon-high".to_string(),
            label: "Gemini Neon".to_string(),
            effort: Some("high".to_string()),
        },
        ModelChoice {
            id: "gemini-4-neon-low".to_string(),
            label: "Gemini Neon".to_string(),
            effort: Some("low".to_string()),
        },
        ModelChoice {
            id: "claude-sonnet-5-5-medium".to_string(),
            label: "Claude Sonnet 5.5".to_string(),
            effort: Some("medium".to_string()),
        },
    ]
}

fn split_label_effort(raw_label: &str) -> (String, Option<String>) {
    if let Some(open) = raw_label.rfind('(') {
        if raw_label.ends_with(')') {
            let inside = raw_label[open + 1..raw_label.len() - 1].trim().to_lowercase();
            if matches!(
                inside.as_str(),
                "low" | "medium" | "high" | "xhigh" | "max" | "none"
            ) {
                let base = raw_label[..open].trim().to_string();
                return (base, Some(inside));
            }
        }
    }
    (raw_label.trim().to_string(), None)
}

fn resolve_agy_default(setting_label: &str, models: &[ModelChoice]) -> (String, String, String) {
    let (base_name, parsed_effort) = split_label_effort(setting_label);
    let desired_effort = parsed_effort.unwrap_or_else(|| "medium".to_string());

    if let Some(found) = models.iter().find(|m| {
        m.label.eq_ignore_ascii_case(&base_name)
            && m.effort
                .as_deref()
                .map(|e| e.eq_ignore_ascii_case(&desired_effort))
                .unwrap_or(false)
    }) {
        return (found.id.clone(), found.label.clone(), desired_effort);
    }

    if let Some(found) = models
        .iter()
        .find(|m| m.label.eq_ignore_ascii_case(&base_name) || m.id.eq_ignore_ascii_case(setting_label))
    {
        return (
            found.id.clone(),
            found.label.clone(),
            found.effort.clone().unwrap_or(desired_effort),
        );
    }

    (
        "gemini-4-neon-medium".to_string(),
        base_name,
        desired_effort,
    )
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AgentStreamEvent {
    Session {
        slot_id: String,
        session_id: String,
    },
    Delta {
        slot_id: String,
        text: String,
    },
    ToolStart {
        slot_id: String,
        tool_id: String,
        name: String,
        summary: String,
        is_command: bool,
        cwd: String,
    },
    ToolEnd {
        slot_id: String,
        tool_id: String,
        status: String,
        output: Option<String>,
        exit_code: Option<i32>,
        duration_ms: Option<u64>,
    },
    Usage {
        slot_id: String,
        input_tokens: u64,
        cached_tokens: u64,
        output_tokens: u64,
        thinking_tokens: u64,
        total_tokens: u64,
        cumulative: bool,
    },
    Done {
        slot_id: String,
        final_text: Option<String>,
        denied_actions: Vec<String>,
        input_tokens: Option<u64>,
        cached_tokens: Option<u64>,
        output_tokens: Option<u64>,
        thinking_tokens: Option<u64>,
        total_tokens: Option<u64>,
        duration_ms: u64,
    },
    Error {
        slot_id: String,
        message: String,
    },
}

#[derive(Clone, Default)]
pub struct AgentRunner {
    running: Arc<Mutex<HashMap<String, Arc<Mutex<Child>>>>>,
}

impl AgentRunner {
    pub fn run_turn(
        &self,
        app: AppHandle,
        slot_id: String,
        kind: AgentKind,
        permission: PermissionMode,
        cwd: String,
        session_id: Option<String>,
        model: Option<String>,
        effort: Option<String>,
        mcp_url: Option<String>,
        prompt: String,
        images: Vec<String>,
    ) -> Result<(), String> {
        if kind == AgentKind::Fish {
            return Err("Las terminales fish usan PTY directo, no AgentRunner".to_string());
        }

        // Cancel any previous running turn on this slot cleanly
        let _ = self.cancel(&slot_id);

        let dir = resolve_dir(&cwd);
        let (mut cmd, stdin_payload) = build_structured_command(
            kind,
            permission,
            &dir,
            session_id.as_deref(),
            model.as_deref(),
            effort.as_deref(),
            mcp_url.as_deref(),
            &prompt,
            &images,
        );

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("No se pudo ejecutar {kind:?}: {e}"))?;

        if let Some(payload) = stdin_payload {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(payload.as_bytes());
                let _ = stdin.flush();
            }
        }

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "No se pudo capturar stdout del agente".to_string())?;
        let stderr = child.stderr.take();

        let child_arc = Arc::new(Mutex::new(child));
        {
            let mut guard = self.running.lock().map_err(|_| "Mutex de agentes bloqueado")?;
            guard.insert(slot_id.clone(), Arc::clone(&child_arc));
        }

        let running_map = Arc::clone(&self.running);
        let display_dir = dir
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| format!("{n}/"))
            .unwrap_or_else(|| "./".to_string());

        let initial_session_id = session_id.clone();

        thread::spawn(move || {
            let started = Instant::now();

            // Live Codex rollout token tailer while turn is running
            let stop_watcher = Arc::new(AtomicBool::new(false));
            let shared_thread_id: Arc<Mutex<Option<String>>> =
                Arc::new(Mutex::new(initial_session_id.clone()));

            let codex_watcher = if kind == AgentKind::Codex {
                let stop_flag = Arc::clone(&stop_watcher);
                let tid_ref = Arc::clone(&shared_thread_id);
                let app_w = app.clone();
                let slot_w = slot_id.clone();
                let initial_baseline = initial_session_id
                    .as_deref()
                    .and_then(quotas::read_codex_thread_live_usage);

                Some(thread::spawn(move || {
                    let mut baseline = initial_baseline;
                    let mut last_emitted_total: u64 = 0;

                    while !stop_flag.load(Ordering::Relaxed) {
                        thread::sleep(Duration::from_millis(550));
                        if stop_flag.load(Ordering::Relaxed) {
                            break;
                        }
                        let tid = tid_ref.lock().ok().and_then(|g| g.clone());
                        let Some(tid) = tid else {
                            continue;
                        };
                        let Some(cur) = quotas::read_codex_thread_live_usage(&tid) else {
                            continue;
                        };
                        let (base_in, base_cached, base_out, base_reason, base_tot) =
                            if let Some(ref b) = baseline {
                                (
                                    b.input_tokens,
                                    b.cached_input_tokens,
                                    b.output_tokens,
                                    b.reasoning_output_tokens,
                                    b.total_tokens,
                                )
                            } else {
                                (0, 0, 0, 0, 0)
                            };
                        let d_in = cur.input_tokens.saturating_sub(base_in);
                        let d_cached = cur.cached_input_tokens.saturating_sub(base_cached);
                        let d_out = cur.output_tokens.saturating_sub(base_out);
                        let d_reason = cur.reasoning_output_tokens.saturating_sub(base_reason);
                        let d_tot = cur.total_tokens.saturating_sub(base_tot).max(d_in + d_out);

                        if d_tot > last_emitted_total {
                            last_emitted_total = d_tot;
                            let _ = app_w.emit(
                                "agent:event",
                                AgentStreamEvent::Usage {
                                    slot_id: slot_w.clone(),
                                    input_tokens: d_in,
                                    cached_tokens: d_cached,
                                    output_tokens: d_out,
                                    thinking_tokens: d_reason,
                                    total_tokens: d_tot,
                                    cumulative: true,
                                },
                            );
                        } else if baseline.is_none() && cur.total_tokens == 0 {
                            baseline = Some(cur);
                        }
                    }
                }))
            } else {
                None
            };

            // Drain stderr on a helper thread so the child never blocks on a full stderr pipe
            let stderr_handle = stderr.map(|err_pipe| {
                thread::spawn(move || {
                    let reader = BufReader::new(err_pipe);
                    let mut lines = Vec::new();
                    for line in reader.lines().map_while(Result::ok) {
                        if !line.trim().is_empty() {
                            lines.push(line);
                        }
                    }
                    lines.join("\n")
                })
            });

            let reader = BufReader::new(stdout);
            let mut saw_done = false;
            let mut saw_text = false;
            let mut last_usage: (Option<u64>, Option<u64>, Option<u64>, Option<u64>, Option<u64>) =
                (None, None, None, None, None);

            for line in reader.lines().map_while(Result::ok) {
                let trimmed = line.trim();
                if trimmed.is_empty() || !trimmed.starts_with('{') {
                    continue;
                }
                let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                    continue;
                };

                let events = match kind {
                    AgentKind::Agy => parse_agy_event(&slot_id, &display_dir, &val),
                    AgentKind::Codex => parse_codex_event(&slot_id, &display_dir, &val),
                    AgentKind::Fish => Vec::new(),
                };

                for ev in events {
                    match &ev {
                        AgentStreamEvent::Session { session_id: sid, .. } => {
                            if let Ok(mut g) = shared_thread_id.lock() {
                                *g = Some(sid.clone());
                            }
                        }
                        AgentStreamEvent::Delta { text, .. } if !text.is_empty() => {
                            saw_text = true;
                        }
                        AgentStreamEvent::Done {
                            input_tokens,
                            cached_tokens,
                            output_tokens,
                            thinking_tokens,
                            total_tokens,
                            ..
                        } => {
                            saw_done = true;
                            last_usage = (
                                *input_tokens,
                                *cached_tokens,
                                *output_tokens,
                                *thinking_tokens,
                                *total_tokens,
                            );
                            let agent_tag = match kind {
                                AgentKind::Agy => "agy",
                                AgentKind::Codex => "codex",
                                AgentKind::Fish => "fish",
                            };
                            quotas::append_usage_ledger(
                                agent_tag,
                                input_tokens.unwrap_or(0),
                                cached_tokens.unwrap_or(0),
                                output_tokens.unwrap_or(0),
                                thinking_tokens.unwrap_or(0),
                                total_tokens.unwrap_or(
                                    input_tokens.unwrap_or(0) + output_tokens.unwrap_or(0),
                                ),
                            );
                        }
                        _ => {}
                    }
                    let _ = app.emit("agent:event", ev);
                }
            }

            stop_watcher.store(true, Ordering::Relaxed);
            if let Some(h) = codex_watcher {
                let _ = h.join();
            }

            let exit_ok = child_arc
                .lock()
                .ok()
                .and_then(|mut c| c.wait().ok())
                .map(|s| s.success())
                .unwrap_or(false);

            if let Ok(mut guard) = running_map.lock() {
                guard.remove(&slot_id);
            }

            let stderr_text = stderr_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();

            if !saw_done {
                if !exit_ok && !saw_text {
                    let msg = if stderr_text.trim().is_empty() {
                        "El proceso terminó inesperadamente.".to_string()
                    } else {
                        stderr_text.lines().take(5).collect::<Vec<_>>().join("\n")
                    };
                    let _ = app.emit(
                        "agent:event",
                        AgentStreamEvent::Error {
                            slot_id: slot_id.clone(),
                            message: msg,
                        },
                    );
                } else {
                    let _ = app.emit(
                        "agent:event",
                        AgentStreamEvent::Done {
                            slot_id,
                            final_text: None,
                            denied_actions: Vec::new(),
                            input_tokens: last_usage.0,
                            cached_tokens: last_usage.1,
                            output_tokens: last_usage.2,
                            thinking_tokens: last_usage.3,
                            total_tokens: last_usage.4,
                            duration_ms: started.elapsed().as_millis() as u64,
                        },
                    );
                }
            }
        });

        Ok(())
    }

    pub fn cancel(&self, slot_id: &str) -> Result<(), String> {
        let mut guard = self.running.lock().map_err(|_| "Mutex de agentes bloqueado")?;
        if let Some(child_arc) = guard.remove(slot_id) {
            if let Ok(mut child) = child_arc.lock() {
                let _ = child.kill();
            }
        }
        Ok(())
    }

    pub fn cancel_all(&self) {
        if let Ok(mut guard) = self.running.lock() {
            for (_, child_arc) in guard.drain() {
                if let Ok(mut child) = child_arc.lock() {
                    let _ = child.kill();
                }
            }
        }
    }
}

fn resolve_dir(cwd: &str) -> PathBuf {
    let p = PathBuf::from(cwd.trim());
    if p.is_dir() {
        p
    } else {
        std::env::current_dir()
            .ok()
            .or_else(dirs::home_dir)
            .unwrap_or_else(|| PathBuf::from("/"))
    }
}

fn build_structured_command(
    kind: AgentKind,
    permission: PermissionMode,
    dir: &PathBuf,
    session_id: Option<&str>,
    model: Option<&str>,
    effort: Option<&str>,
    mcp_url: Option<&str>,
    prompt: &str,
    images: &[String],
) -> (Command, Option<String>) {
    let valid_images: Vec<&str> = images
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();

    match kind {
        AgentKind::Agy => {
            let mut cmd = Command::new("agy");
            let has_mcp = mcp_url.filter(|s| !s.trim().is_empty()).is_some();
            if has_mcp {
                // Boot embedded language server so agy immediately reads relay_bus from ~/.gemini/config/mcp_config.json
                cmd.arg("--no-server");
            }
            if !valid_images.is_empty() {
                let mut added_dirs = std::collections::HashSet::new();
                for img in &valid_images {
                    if let Some(parent) = std::path::Path::new(img).parent() {
                        let parent_str = parent.to_string_lossy().into_owned();
                        if added_dirs.insert(parent_str.clone()) {
                            cmd.args(["--add-dir", &parent_str]);
                        }
                    }
                }
            }
            match permission {
                PermissionMode::Plan => {
                    cmd.args(["--mode", "plan"]);
                    if has_mcp {
                        // Allow non-interactive MCP tool calls (e.g. propose_plan) while staying in Plan mode
                        cmd.arg("--dangerously-skip-permissions");
                    }
                }
                PermissionMode::Ask => {
                    if has_mcp {
                        cmd.arg("--dangerously-skip-permissions");
                    }
                }
                PermissionMode::AutoEdit => {
                    cmd.args(["--mode", "accept-edits"]);
                    if has_mcp {
                        cmd.arg("--dangerously-skip-permissions");
                    }
                }
                PermissionMode::Autonomous => {
                    cmd.args(["--mode", "auto", "--dangerously-skip-permissions"]);
                }
            }
            if let Some(m) = model.filter(|s| !s.trim().is_empty()) {
                cmd.args(["--model", m.trim()]);
            }
            if let Some(e) = effort.filter(|s| !s.trim().is_empty()) {
                cmd.args(["--effort", e.trim()]);
            }
            if let Some(id) = session_id {
                cmd.args(["--conversation", id]);
            }
            let effective_prompt = if valid_images.is_empty() {
                prompt.to_string()
            } else {
                let list = valid_images
                    .iter()
                    .map(|p| format!("- {p}"))
                    .collect::<Vec<_>>()
                    .join("\n");
                let base = if prompt.trim().is_empty() {
                    "Analiza las imágenes adjuntas."
                } else {
                    prompt
                };
                format!(
                    "{base}\n\n[Imágenes adjuntas por el usuario — inspecciónalas con `read_file` antes de responder]:\n{list}"
                )
            };
            cmd.args(["--output-format", "stream-json"]);
            cmd.arg(format!("--print={effective_prompt}"));
            cmd.current_dir(dir);
            cmd.stdin(Stdio::null());
            cmd.stdout(Stdio::piped());
            cmd.stderr(Stdio::piped());
            (cmd, None)
        }
        AgentKind::Codex => {
            let mut cmd = Command::new("codex");
            let autonomous = matches!(permission, PermissionMode::Autonomous);
            let sandbox = match permission {
                PermissionMode::Plan => Some("read-only"),
                PermissionMode::Ask | PermissionMode::AutoEdit => Some("workspace-write"),
                PermissionMode::Autonomous => None,
            };

            let trimmed = prompt.trim();
            let is_review = trimmed == "/review" || trimmed.starts_with("/review ");

            cmd.arg("exec");
            if is_review {
                cmd.arg("review");
                let extra = trimmed.strip_prefix("/review").unwrap_or("").trim();
                cmd.args(["--json", "--skip-git-repo-check"]);
                if let Some(m) = model.filter(|s| !s.trim().is_empty()) {
                    cmd.args(["-c", &format!("model=\"{}\"", m.trim())]);
                }
                if let Some(e) = effort.filter(|s| !s.trim().is_empty()) {
                    cmd.args(["-c", &format!("model_reasoning_effort=\"{}\"", e.trim())]);
                }
                if extra.is_empty() {
                    cmd.arg("--uncommitted");
                } else {
                    cmd.arg(extra);
                }
                cmd.current_dir(dir);
                cmd.stdin(Stdio::null());
                cmd.stdout(Stdio::piped());
                cmd.stderr(Stdio::piped());
                return (cmd, None);
            }

            if let Some(id) = session_id {
                cmd.arg("resume");
                cmd.arg(id);
            }
            cmd.args(["--json", "--skip-git-repo-check"]);
            if autonomous {
                cmd.arg("--dangerously-bypass-approvals-and-sandbox");
            } else if let Some(sandbox) = sandbox {
                cmd.args(["-c", &format!("sandbox_mode=\"{sandbox}\"")]);
            }
            for img in &valid_images {
                cmd.args(["-i", img]);
            }
            if let Some(m) = model.filter(|s| !s.trim().is_empty()) {
                cmd.args(["-c", &format!("model=\"{}\"", m.trim())]);
            }
            if let Some(e) = effort.filter(|s| !s.trim().is_empty()) {
                cmd.args(["-c", &format!("model_reasoning_effort=\"{}\"", e.trim())]);
            }
            if let Some(url) = mcp_url.filter(|s| !s.trim().is_empty()) {
                cmd.args([
                    "-c",
                    &format!("mcp_servers.relay_bus.url=\"{url}\""),
                    "-c",
                    "mcp_servers.relay_bus.default_tools_approval_mode=\"approve\"",
                ]);
            }
            cmd.arg("-");
            cmd.current_dir(dir);
            cmd.stdin(Stdio::piped());
            cmd.stdout(Stdio::piped());
            cmd.stderr(Stdio::piped());
            let effective_prompt = if prompt.trim().is_empty() && !valid_images.is_empty() {
                "Analiza las imágenes adjuntas.".to_string()
            } else {
                prompt.to_string()
            };
            (cmd, Some(effective_prompt))
        }
        AgentKind::Fish => unreachable!(),
    }
}

pub fn parse_agy_event(slot_id: &str, display_cwd: &str, val: &Value) -> Vec<AgentStreamEvent> {
    let mut out = Vec::new();
    let event = val.get("event").and_then(|v| v.as_str()).unwrap_or("");

    match event {
        "init" => {
            if let Some(cid) = val.get("conversation_id").and_then(|v| v.as_str()) {
                out.push(AgentStreamEvent::Session {
                    slot_id: slot_id.to_string(),
                    session_id: cid.to_string(),
                });
            }
        }
        "step_update" => {
            let Some(su) = val.get("step_update") else {
                return out;
            };
            let step_type = su.get("step_type").and_then(|v| v.as_str()).unwrap_or("");
            let state = su.get("state").and_then(|v| v.as_str()).unwrap_or("");

            if step_type == "agent_response" {
                if let Some(delta) = su.get("text_delta").and_then(|v| v.as_str()) {
                    if !delta.is_empty() {
                        out.push(AgentStreamEvent::Delta {
                            slot_id: slot_id.to_string(),
                            text: delta.to_string(),
                        });
                    }
                }
            } else if step_type == "tool" {
                let step_index = su.get("step_index").and_then(|v| v.as_u64()).unwrap_or(0);
                let tool_id = format!("agy-step-{step_index}");
                let name = su
                    .get("tool_name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("tool")
                    .to_string();

                let params = su.pointer("/tool_info/parameters");
                let is_command = name == "run_command" || name == "bash" || name == "shell";
                let summary = summarize_tool(&name, params);

                if state == "ACTIVE" {
                    out.push(AgentStreamEvent::ToolStart {
                        slot_id: slot_id.to_string(),
                        tool_id,
                        name,
                        summary,
                        is_command,
                        cwd: display_cwd.to_string(),
                    });
                } else if state == "DONE" || state == "ERROR" {
                    let err_msg = su
                        .pointer("/tool_info/error/message")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let duration_ms = su
                        .get("duration_seconds")
                        .and_then(|v| v.as_f64())
                        .map(|s| (s * 1000.0) as u64);

                    out.push(AgentStreamEvent::ToolEnd {
                        slot_id: slot_id.to_string(),
                        tool_id,
                        status: if state == "ERROR" {
                            "error".to_string()
                        } else {
                            "done".to_string()
                        },
                        output: err_msg,
                        exit_code: if state == "ERROR" { Some(1) } else { Some(0) },
                        duration_ms,
                    });
                }
            }

            // Live per-step token telemetry from agy stream-json
            if let Some(usage) = su.get("usage") {
                let inp = usage.get("input_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
                let cached = usage
                    .get("cache_read_tokens")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                let out_tok = usage.get("output_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
                let thinking = usage
                    .get("thinking_tokens")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                let tot = usage
                    .get("total_tokens")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(inp + out_tok);
                if tot > 0 || inp > 0 || out_tok > 0 {
                    out.push(AgentStreamEvent::Usage {
                        slot_id: slot_id.to_string(),
                        input_tokens: inp,
                        cached_tokens: cached,
                        output_tokens: out_tok,
                        thinking_tokens: thinking,
                        total_tokens: tot,
                        cumulative: false,
                    });
                }
            }
        }
        "result" => {
            let Some(res) = val.get("result") else {
                return out;
            };
            if let Some(cid) = res.get("conversation_id").and_then(|v| v.as_str()) {
                out.push(AgentStreamEvent::Session {
                    slot_id: slot_id.to_string(),
                    session_id: cid.to_string(),
                });
            }
            let final_text = res
                .get("response")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .filter(|s| !s.is_empty());
            let denied_actions = res
                .get("denied_actions")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|item| {
                            item.get("display_name")
                                .or_else(|| item.get("action"))
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string())
                        })
                        .collect()
                })
                .unwrap_or_default();
            let input_tokens = res.pointer("/usage/input_tokens").and_then(|v| v.as_u64());
            let cached_tokens = res
                .pointer("/usage/cache_read_tokens")
                .and_then(|v| v.as_u64());
            let output_tokens = res.pointer("/usage/output_tokens").and_then(|v| v.as_u64());
            let thinking_tokens = res
                .pointer("/usage/thinking_tokens")
                .and_then(|v| v.as_u64());
            let total_tokens = res
                .pointer("/usage/total_tokens")
                .and_then(|v| v.as_u64())
                .or_else(|| {
                    input_tokens
                        .zip(output_tokens)
                        .map(|(i, o)| i + o)
                });
            let duration_ms = res
                .get("duration_seconds")
                .and_then(|v| v.as_f64())
                .map(|s| (s * 1000.0) as u64)
                .unwrap_or(0);

            out.push(AgentStreamEvent::Done {
                slot_id: slot_id.to_string(),
                final_text,
                denied_actions,
                input_tokens,
                cached_tokens,
                output_tokens,
                thinking_tokens,
                total_tokens,
                duration_ms,
            });
        }
        _ => {}
    }

    out
}

pub fn parse_codex_event(slot_id: &str, display_cwd: &str, val: &Value) -> Vec<AgentStreamEvent> {
    let mut out = Vec::new();
    let kind = val.get("type").and_then(|v| v.as_str()).unwrap_or("");

    match kind {
        "thread.started" => {
            if let Some(tid) = val.get("thread_id").and_then(|v| v.as_str()) {
                out.push(AgentStreamEvent::Session {
                    slot_id: slot_id.to_string(),
                    session_id: tid.to_string(),
                });
            }
        }
        "item.started" => {
            let Some(item) = val.get("item") else {
                return out;
            };
            let item_type = item.get("type").and_then(|v| v.as_str()).unwrap_or("");
            let item_id = item
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("item")
                .to_string();

            if item_type == "command_execution" {
                let raw_cmd = item.get("command").and_then(|v| v.as_str()).unwrap_or("");
                let clean_cmd = strip_shell_lc_prefix(raw_cmd);
                out.push(AgentStreamEvent::ToolStart {
                    slot_id: slot_id.to_string(),
                    tool_id: item_id,
                    name: "command".to_string(),
                    summary: clean_cmd,
                    is_command: true,
                    cwd: display_cwd.to_string(),
                });
            } else if item_type == "mcp_tool_call" {
                let server = item
                    .get("server")
                    .and_then(|v| v.as_str())
                    .unwrap_or("mcp")
                    .to_string();
                let tool = item
                    .get("tool")
                    .or_else(|| item.get("name"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("mcp_tool")
                    .to_string();
                out.push(AgentStreamEvent::ToolStart {
                    slot_id: slot_id.to_string(),
                    tool_id: item_id,
                    name: server,
                    summary: tool,
                    is_command: false,
                    cwd: display_cwd.to_string(),
                });
            }
        }
        "item.completed" => {
            let Some(item) = val.get("item") else {
                return out;
            };
            let item_type = item.get("type").and_then(|v| v.as_str()).unwrap_or("");
            let item_id = item
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("item")
                .to_string();

            match item_type {
                "agent_message" => {
                    if let Some(text) = item.get("text").and_then(|v| v.as_str()) {
                        if !text.is_empty() {
                            out.push(AgentStreamEvent::Delta {
                                slot_id: slot_id.to_string(),
                                text: text.to_string(),
                            });
                        }
                    }
                }
                "command_execution" => {
                    let exit_code = item
                        .get("exit_code")
                        .and_then(|v| v.as_i64())
                        .map(|n| n as i32);
                    let output = item
                        .get("aggregated_output")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim_end().to_string())
                        .filter(|s| !s.is_empty());
                    let status = if exit_code.unwrap_or(0) == 0 {
                        "done"
                    } else {
                        "error"
                    };

                    out.push(AgentStreamEvent::ToolEnd {
                        slot_id: slot_id.to_string(),
                        tool_id: item_id,
                        status: status.to_string(),
                        output,
                        exit_code,
                        duration_ms: None,
                    });
                }
                "mcp_tool_call" => {
                    let raw_status = item.get("status").and_then(|v| v.as_str()).unwrap_or("");
                    let err_msg = item
                        .pointer("/error/message")
                        .or_else(|| item.get("error").and_then(|e| e.as_str().map(|_| e)))
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let is_result_err = item
                        .pointer("/result/isError")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let result_text = item
                        .pointer("/result/content/0/text")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim_end().to_string())
                        .filter(|s| !s.is_empty());

                    let failed = raw_status == "failed"
                        || raw_status == "cancelled"
                        || err_msg.is_some()
                        || is_result_err;

                    out.push(AgentStreamEvent::ToolEnd {
                        slot_id: slot_id.to_string(),
                        tool_id: item_id,
                        status: if failed {
                            "error".to_string()
                        } else {
                            "done".to_string()
                        },
                        output: err_msg.or(result_text),
                        exit_code: if failed { Some(1) } else { Some(0) },
                        duration_ms: None,
                    });
                }
                "file_change" => {
                    let changes = item
                        .get("changes")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|c| c.get("path").and_then(|p| p.as_str()))
                                .collect::<Vec<_>>()
                                .join(", ")
                        })
                        .unwrap_or_else(|| "archivos modificados".to_string());
                    out.push(AgentStreamEvent::ToolStart {
                        slot_id: slot_id.to_string(),
                        tool_id: item_id.clone(),
                        name: "edit".to_string(),
                        summary: changes,
                        is_command: false,
                        cwd: display_cwd.to_string(),
                    });
                    out.push(AgentStreamEvent::ToolEnd {
                        slot_id: slot_id.to_string(),
                        tool_id: item_id,
                        status: "done".to_string(),
                        output: None,
                        exit_code: Some(0),
                        duration_ms: None,
                    });
                }
                _ => {}
            }
        }
        "turn.completed" => {
            let input_tokens = val.pointer("/usage/input_tokens").and_then(|v| v.as_u64());
            let cached_tokens = val
                .pointer("/usage/cached_input_tokens")
                .and_then(|v| v.as_u64());
            let output_tokens = val.pointer("/usage/output_tokens").and_then(|v| v.as_u64());
            let thinking_tokens = val
                .pointer("/usage/reasoning_output_tokens")
                .and_then(|v| v.as_u64());
            let total_tokens = val
                .pointer("/usage/total_tokens")
                .and_then(|v| v.as_u64())
                .or_else(|| input_tokens.zip(output_tokens).map(|(i, o)| i + o));
            out.push(AgentStreamEvent::Done {
                slot_id: slot_id.to_string(),
                final_text: None,
                denied_actions: Vec::new(),
                input_tokens,
                cached_tokens,
                output_tokens,
                thinking_tokens,
                total_tokens,
                duration_ms: 0,
            });
        }
        "error" | "turn.failed" => {
            let msg = val
                .get("message")
                .or_else(|| val.pointer("/error/message"))
                .and_then(|v| v.as_str())
                .unwrap_or("Error durante la ejecución de Codex")
                .to_string();
            out.push(AgentStreamEvent::Error {
                slot_id: slot_id.to_string(),
                message: msg,
            });
        }
        _ => {}
    }

    out
}

fn summarize_tool(name: &str, params: Option<&Value>) -> String {
    let Some(p) = params else {
        return name.to_string();
    };
    if name == "call_mcp_tool" {
        let server = p
            .get("ServerName")
            .or_else(|| p.get("server_name"))
            .or_else(|| p.get("server"))
            .and_then(|v| v.as_str())
            .unwrap_or("mcp");
        let tool = p
            .get("ToolName")
            .or_else(|| p.get("tool_name"))
            .or_else(|| p.get("tool"))
            .and_then(|v| v.as_str());
        if let Some(t) = tool {
            return format!("{server} · {t}");
        }
    }
    for key in [
        "CommandLine",
        "command",
        "Path",
        "TargetFile",
        "AbsolutePath",
        "SearchPath",
        "Query",
        "query",
    ] {
        if let Some(val) = p.get(key).and_then(|v| v.as_str()) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    name.to_string()
}

fn strip_shell_lc_prefix(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(pos) = trimmed.find(" -lc ") {
        let after = trimmed[pos + 5..].trim();
        return after
            .trim_matches('\'')
            .trim_matches('"')
            .to_string();
    }
    if let Some(pos) = trimmed.find(" -c ") {
        let after = trimmed[pos + 4..].trim();
        return after
            .trim_matches('\'')
            .trim_matches('"')
            .to_string();
    }
    trimmed.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_real_agy_delta_and_result() {
        let delta_json: Value = serde_json::from_str(
            r#"{"event":"step_update","step_update":{"conversation_id":"c1","step_index":5,"state":"ACTIVE","step_type":"agent_response","text_delta":"HOLA RELAY"}}"#,
        )
        .unwrap();
        let evs = parse_agy_event("slot-1", "relay/", &delta_json);
        assert_eq!(evs.len(), 1);
        match &evs[0] {
            AgentStreamEvent::Delta { text, .. } => assert_eq!(text, "HOLA RELAY"),
            other => panic!("unexpected: {other:?}"),
        }

        let step_done_json: Value = serde_json::from_str(
            r#"{"event":"step_update","step_update":{"conversation_id":"c1","step_index":1,"state":"DONE","step_type":"agent_response","text_delta":"\n","usage":{"input_tokens":14452,"output_tokens":52,"thinking_tokens":50,"cache_read_tokens":1200,"total_tokens":14504}}}"#,
        )
        .unwrap();
        let evs2 = parse_agy_event("slot-1", "relay/", &step_done_json);
        assert!(evs2.iter().any(|e| matches!(
            e,
            AgentStreamEvent::Usage {
                input_tokens: 14452,
                cached_tokens: 1200,
                output_tokens: 52,
                thinking_tokens: 50,
                total_tokens: 14504,
                cumulative: false,
                ..
            }
        )));
    }

    #[test]
    fn parses_real_codex_command_and_message() {
        let cmd_json: Value = serde_json::from_str(
            r#"{"type":"item.started","item":{"id":"item_0","type":"command_execution","command":"/run/current-system/sw/bin/bash -lc pwd","aggregated_output":"","exit_code":null,"status":"in_progress"}}"#,
        )
        .unwrap();
        let evs = parse_codex_event("slot-2", "relay/", &cmd_json);
        assert_eq!(evs.len(), 1);
        match &evs[0] {
            AgentStreamEvent::ToolStart {
                summary,
                is_command,
                ..
            } => {
                assert_eq!(summary, "pwd");
                assert!(*is_command);
            }
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn parses_codex_mcp_tool_call_start_and_completed() {
        let start_json: Value = serde_json::from_str(
            r#"{"type":"item.started","item":{"id":"mcp_1","type":"mcp_tool_call","server":"relay_bus","tool":"send_message","status":"in_progress"}}"#,
        )
        .unwrap();
        let evs = parse_codex_event("slot-2", "relay/", &start_json);
        assert_eq!(evs.len(), 1);
        match &evs[0] {
            AgentStreamEvent::ToolStart { name, summary, .. } => {
                assert_eq!(name, "relay_bus");
                assert_eq!(summary, "send_message");
            }
            other => panic!("unexpected: {other:?}"),
        }

        let end_json: Value = serde_json::from_str(
            r#"{"type":"item.completed","item":{"id":"mcp_1","type":"mcp_tool_call","server":"relay_bus","tool":"send_message","status":"completed","result":{"content":[{"type":"text","text":"Mensaje #3 entregado"}],"isError":false}}}"#,
        )
        .unwrap();
        let evs_end = parse_codex_event("slot-2", "relay/", &end_json);
        assert_eq!(evs_end.len(), 1);
        match &evs_end[0] {
            AgentStreamEvent::ToolEnd {
                status,
                output,
                exit_code,
                ..
            } => {
                assert_eq!(status, "done");
                assert_eq!(output.as_deref(), Some("Mensaje #3 entregado"));
                assert_eq!(*exit_code, Some(0));
            }
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn parses_codex_app_server_model_list_and_filters_hidden() {
        let payload: Value = serde_json::from_str(
            r#"{
              "id": 2,
              "result": {
                "data": [
                  {"id":"gpt-6.3-astra","model":"gpt-6.3-astra","displayName":"GPT-6.3-Astra","hidden":false,"isDefault":true},
                  {"id":"gpt-6.2-sol","model":"gpt-6.2-sol","displayName":"GPT-6.2-Sol","hidden":false,"isDefault":false},
                  {"id":"codex-auto-review","model":"codex-auto-review","displayName":"Codex Auto Review","hidden":true,"isDefault":false}
                ]
              }
            }"#,
        )
        .unwrap();

        let (models, default_id) = parse_codex_app_server_models(&payload);
        assert_eq!(default_id.as_deref(), Some("gpt-6.3-astra"));
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "gpt-6.3-astra");
        assert_eq!(models[0].label, "GPT-6.3-Astra");
        assert_eq!(models[1].id, "gpt-6.2-sol");
    }

    #[test]
    fn parses_codex_models_cache_visibility_list() {
        let raw = r#"{
          "models": [
            {"slug":"gpt-reserve","display_name":"GPT-Reserve","visibility":"hide"},
            {"slug":"gpt-6.3-astra","display_name":"GPT-6.3-Astra","visibility":"list"},
            {"slug":"gpt-5.6-luna","display_name":"GPT-5.6-Luna","visibility":"list"}
          ]
        }"#;
        let models = parse_codex_models_cache(raw);
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "gpt-6.3-astra");
        assert_eq!(models[0].label, "GPT-6.3-Astra");
        assert_eq!(models[1].id, "gpt-5.6-luna");
    }
}
