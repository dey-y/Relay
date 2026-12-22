use serde::Serialize;
use serde_json::{json, Value};
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize)]
pub struct QuotaBucket {
    pub id: String,
    pub name: String,
    pub window: String,
    pub remaining_percent: u8,
    pub remaining_fraction: f64,
    pub reset_time_iso: Option<String>,
    pub reset_epoch: Option<u64>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AgyQuotaGroup {
    pub name: String,
    pub description: Option<String>,
    pub buckets: Vec<QuotaBucket>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AgyTokenUsage {
    pub input_tokens: u64,
    pub cached_tokens: u64,
    pub output_tokens: u64,
    pub thinking_tokens: u64,
    pub total_tokens: u64,
    pub turns: u64,
    pub last_epoch: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AgyQuotaSnapshot {
    pub available: bool,
    pub error: Option<String>,
    pub description: Option<String>,
    pub groups: Vec<AgyQuotaGroup>,
    pub min_5h_percent: Option<u8>,
    pub min_weekly_percent: Option<u8>,
    pub last_usage: Option<AgyTokenUsage>,
    pub total_usage: Option<AgyTokenUsage>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CodexLimitWindow {
    pub window_minutes: u64,
    pub used_percent: f64,
    pub remaining_percent: u8,
    pub resets_at: Option<u64>,
    pub window_expired: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct CodexTokenUsage {
    pub input_tokens: u64,
    pub cached_input_tokens: u64,
    pub output_tokens: u64,
    pub reasoning_output_tokens: u64,
    pub total_tokens: u64,
    pub model_context_window: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CodexQuotaSnapshot {
    pub available: bool,
    pub error: Option<String>,
    pub plan_type: Option<String>,
    pub primary_5h: Option<CodexLimitWindow>,
    pub secondary_weekly: Option<CodexLimitWindow>,
    pub min_5h_percent: Option<u8>,
    pub last_usage: Option<CodexTokenUsage>,
    pub last_timestamp: Option<String>,
    pub source_file: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuotasSnapshot {
    pub fetched_epoch: u64,
    pub agy: AgyQuotaSnapshot,
    pub codex: CodexQuotaSnapshot,
}

pub fn now_epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn fetch_quotas_snapshot() -> QuotasSnapshot {
    let now = now_epoch_secs();
    let agy_handle = std::thread::spawn(fetch_agy_quotas);
    let codex = read_codex_quotas(now);
    let mut agy = agy_handle.join().unwrap_or_else(|_| AgyQuotaSnapshot {
        available: false,
        error: Some("Error interno al consultar agy usage".to_string()),
        description: None,
        groups: Vec::new(),
        min_5h_percent: None,
        min_weekly_percent: None,
        last_usage: None,
        total_usage: None,
    });
    let (agy_last, agy_total) = read_agy_ledger_usage();
    agy.last_usage = agy_last;
    agy.total_usage = agy_total;

    QuotasSnapshot {
        fetched_epoch: now,
        agy,
        codex,
    }
}

pub fn usage_ledger_path() -> PathBuf {
    let base = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    base.join(".local/share/relay/usage_ledger.jsonl")
}

pub fn append_usage_ledger(
    agent: &str,
    input_tokens: u64,
    cached_tokens: u64,
    output_tokens: u64,
    thinking_tokens: u64,
    total_tokens: u64,
) {
    if total_tokens == 0 && input_tokens == 0 && output_tokens == 0 {
        return;
    }
    let path = usage_ledger_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let epoch = now_epoch_secs();
    let date = Command::new("date")
        .arg("+%Y-%m-%d")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "2026-01-01".to_string());

    let line = json!({
        "ts": epoch,
        "date": date,
        "agent": agent,
        "input_tokens": input_tokens,
        "cached_tokens": cached_tokens,
        "output_tokens": output_tokens,
        "thinking_tokens": thinking_tokens,
        "total_tokens": if total_tokens > 0 { total_tokens } else { input_tokens + output_tokens },
    });

    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(f, "{}", line);
    }
}

pub fn read_agy_ledger_usage() -> (Option<AgyTokenUsage>, Option<AgyTokenUsage>) {
    let path = usage_ledger_path();
    let Ok(file) = File::open(&path) else {
        return (None, None);
    };
    let reader = BufReader::new(file);
    let mut last: Option<AgyTokenUsage> = None;
    let mut total = AgyTokenUsage {
        input_tokens: 0,
        cached_tokens: 0,
        output_tokens: 0,
        thinking_tokens: 0,
        total_tokens: 0,
        turns: 0,
        last_epoch: None,
    };

    for line in reader.lines().map_while(Result::ok) {
        let Ok(val) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if val.get("agent").and_then(|v| v.as_str()) != Some("agy") {
            continue;
        }
        let inp = val.get("input_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
        let cached = val.get("cached_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
        let out = val.get("output_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
        let thinking = val
            .get("thinking_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let tot = val
            .get("total_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(inp + out);
        let ts = val.get("ts").and_then(|v| v.as_u64());

        total.input_tokens += inp;
        total.cached_tokens += cached;
        total.output_tokens += out;
        total.thinking_tokens += thinking;
        total.total_tokens += tot;
        total.turns += 1;
        total.last_epoch = ts;

        last = Some(AgyTokenUsage {
            input_tokens: inp,
            cached_tokens: cached,
            output_tokens: out,
            thinking_tokens: thinking,
            total_tokens: tot,
            turns: 1,
            last_epoch: ts,
        });
    }

    if total.turns == 0 {
        (None, None)
    } else {
        (last, Some(total))
    }
}

/// Reads the latest `total_token_usage` from the Codex rollout file matching `thread_id`.
/// Used for live token telemetry while a Codex turn is actively running.
pub fn read_codex_thread_live_usage(thread_id: &str) -> Option<CodexTokenUsage> {
    if thread_id.trim().is_empty() {
        return None;
    }
    let root = codex_sessions_root();
    let files = collect_codex_rollouts(&root);
    let target = files.into_iter().take(20).find(|p| {
        p.file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|name| name.contains(thread_id))
    })?;

    let file = File::open(&target).ok()?;
    let reader = BufReader::new(file);
    let mut last_line: Option<String> = None;
    for line in reader.lines().map_while(Result::ok) {
        if line.contains("\"token_count\"") && line.contains("\"total_token_usage\"") {
            last_line = Some(line);
        }
    }
    let line = last_line?;
    let val = serde_json::from_str::<Value>(&line).ok()?;
    let total = val.pointer("/payload/info/total_token_usage")?;
    Some(CodexTokenUsage {
        input_tokens: total.get("input_tokens").and_then(|v| v.as_u64()).unwrap_or(0),
        cached_input_tokens: total
            .get("cached_input_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0),
        output_tokens: total.get("output_tokens").and_then(|v| v.as_u64()).unwrap_or(0),
        reasoning_output_tokens: total
            .get("reasoning_output_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0),
        total_tokens: total.get("total_tokens").and_then(|v| v.as_u64()).unwrap_or(0),
        model_context_window: val
            .pointer("/payload/info/model_context_window")
            .and_then(|v| v.as_u64()),
    })
}

fn agy_error(msg: String) -> AgyQuotaSnapshot {
    AgyQuotaSnapshot {
        available: false,
        error: Some(msg),
        description: None,
        groups: Vec::new(),
        min_5h_percent: None,
        min_weekly_percent: None,
        last_usage: None,
        total_usage: None,
    }
}

fn fetch_agy_quotas() -> AgyQuotaSnapshot {
    let mut child = match Command::new("agy")
        .args(["usage", "--json"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
    {
        Ok(c) => c,
        Err(e) => return agy_error(format!("No se pudo ejecutar `agy usage --json`: {e}")),
    };

    let deadline = Instant::now() + Duration::from_secs(12);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return agy_error("Tiempo de espera agotado al consultar `agy usage`".to_string());
                }
                std::thread::sleep(Duration::from_millis(60));
            }
            Err(e) => return agy_error(format!("Fallo esperando `agy usage`: {e}")),
        }
    }

    let output = match child.wait_with_output() {
        Ok(o) => o,
        Err(e) => return agy_error(format!("No se pudo leer salida de `agy usage`: {e}")),
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    if !output.status.success() && stdout.trim().is_empty() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return agy_error(format!(
            "`agy usage` salió con código {}: {}",
            output.status.code().unwrap_or(-1),
            stderr.trim()
        ));
    }

    parse_agy_usage_json(&stdout)
}

pub fn parse_agy_usage_json(raw: &str) -> AgyQuotaSnapshot {
    let trimmed = raw.trim();
    let json_start = trimmed.find('{');
    let Some(start) = json_start else {
        return agy_error("Respuesta inesperada de `agy usage --json`".to_string());
    };

    let Ok(val) = serde_json::from_str::<Value>(&trimmed[start..]) else {
        return agy_error("No se pudo parsear el JSON de `agy usage`".to_string());
    };

    let data = val.pointer("/command/data");
    let description = data
        .and_then(|d| d.get("description"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let mut groups = Vec::new();
    let mut min_5h: Option<u8> = None;
    let mut min_weekly: Option<u8> = None;

    if let Some(arr) = data.and_then(|d| d.get("groups")).and_then(|g| g.as_array()) {
        for g in arr {
            let name = g
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("Modelos")
                .to_string();
            let group_desc = g
                .get("description")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            let mut buckets = Vec::new();
            if let Some(b_arr) = g.get("buckets").and_then(|b| b.as_array()) {
                for b in b_arr {
                    let id = b
                        .get("id")
                        .and_then(|v| v.as_str())
                        .unwrap_or_default()
                        .to_string();
                    let b_name = b
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Límite")
                        .to_string();
                    let window = b
                        .get("window")
                        .and_then(|v| v.as_str())
                        .unwrap_or("unknown")
                        .to_string();
                    let frac = b
                        .get("remaining_fraction")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.0)
                        .clamp(0.0, 1.0);
                    let pct = (frac * 100.0).round() as u8;
                    let reset_time_iso = b
                        .get("reset_time")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(|s| s.to_string());
                    let reset_epoch = reset_time_iso.as_deref().and_then(parse_iso_utc_epoch);
                    let b_desc = b
                        .get("description")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());

                    if window == "5h" {
                        min_5h = Some(min_5h.map_or(pct, |cur| cur.min(pct)));
                    } else if window == "weekly" {
                        min_weekly = Some(min_weekly.map_or(pct, |cur| cur.min(pct)));
                    }

                    buckets.push(QuotaBucket {
                        id,
                        name: b_name,
                        window,
                        remaining_percent: pct,
                        remaining_fraction: frac,
                        reset_time_iso,
                        reset_epoch,
                        description: b_desc,
                    });
                }
            }

            // Order 5h first, then weekly, for consistent ring layout
            buckets.sort_by_key(|b| match b.window.as_str() {
                "5h" => 0,
                "weekly" => 1,
                _ => 2,
            });

            groups.push(AgyQuotaGroup {
                name,
                description: group_desc,
                buckets,
            });
        }
    }

    let available = !groups.is_empty();
    AgyQuotaSnapshot {
        available,
        error: if available {
            None
        } else {
            Some("`agy usage --json` no devolvió grupos de cuota".to_string())
        },
        description,
        groups,
        min_5h_percent: min_5h,
        min_weekly_percent: min_weekly,
        last_usage: None,
        total_usage: None,
    }
}

pub fn codex_sessions_root() -> PathBuf {
    let base = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    base.join(".codex/sessions")
}

pub fn collect_codex_rollouts(root: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    walk_rollouts(root, &mut files);
    // Filenames contain ISO timestamps: rollout-YYYY-MM-DDTHH-MM-SS-...
    files.sort_by(|a, b| {
        let fa = a.file_name().and_then(|n| n.to_str()).unwrap_or("");
        let fb = b.file_name().and_then(|n| n.to_str()).unwrap_or("");
        fb.cmp(fa)
    });
    files
}

fn walk_rollouts(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk_rollouts(&path, out);
        } else if path.is_file() {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.starts_with("rollout-") && name.ends_with(".jsonl") {
                out.push(path);
            }
        }
    }
}

fn read_codex_quotas(now_epoch: u64) -> CodexQuotaSnapshot {
    let root = codex_sessions_root();
    let files = collect_codex_rollouts(&root);
    if files.is_empty() {
        return CodexQuotaSnapshot {
            available: false,
            error: Some("Sin sesiones locales de Codex en ~/.codex/sessions/".to_string()),
            plan_type: None,
            primary_5h: None,
            secondary_weekly: None,
            min_5h_percent: None,
            last_usage: None,
            last_timestamp: None,
            source_file: None,
        };
    }

    for path in files.into_iter().take(12) {
        if let Some(mut snap) = parse_codex_rollout_file(&path, now_epoch) {
            snap.source_file = Some(
                path.file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("rollout.jsonl")
                    .to_string(),
            );
            return snap;
        }
    }

    CodexQuotaSnapshot {
        available: false,
        error: Some("No se encontraron eventos `token_count` en los rollouts recientes".to_string()),
        plan_type: None,
        primary_5h: None,
        secondary_weekly: None,
        min_5h_percent: None,
        last_usage: None,
        last_timestamp: None,
        source_file: None,
    }
}

fn parse_codex_rollout_file(path: &Path, now_epoch: u64) -> Option<CodexQuotaSnapshot> {
    let file = File::open(path).ok()?;
    let reader = BufReader::new(file);
    let mut last_line: Option<String> = None;

    for line in reader.lines().map_while(Result::ok) {
        if line.contains("\"token_count\"") && line.contains("\"rate_limits\"") {
            last_line = Some(line);
        }
    }

    let line = last_line?;
    parse_codex_token_count_line(&line, now_epoch)
}

pub fn parse_codex_token_count_line(line: &str, now_epoch: u64) -> Option<CodexQuotaSnapshot> {
    let val = serde_json::from_str::<Value>(line).ok()?;
    let payload = val.get("payload")?;
    if payload.get("type").and_then(|t| t.as_str()) != Some("token_count") {
        return None;
    }

    let rl = payload.get("rate_limits")?;
    let plan_type = rl
        .get("plan_type")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let primary_5h = rl
        .get("primary")
        .and_then(|w| parse_codex_window(w, 300, now_epoch));
    let secondary_weekly = rl
        .get("secondary")
        .and_then(|w| parse_codex_window(w, 10080, now_epoch));

    let last_usage = payload.get("info").and_then(|info| {
        let total = info.get("total_token_usage")?;
        Some(CodexTokenUsage {
            input_tokens: total.get("input_tokens").and_then(|v| v.as_u64()).unwrap_or(0),
            cached_input_tokens: total
                .get("cached_input_tokens")
                .and_then(|v| v.as_u64())
                .unwrap_or(0),
            output_tokens: total.get("output_tokens").and_then(|v| v.as_u64()).unwrap_or(0),
            reasoning_output_tokens: total
                .get("reasoning_output_tokens")
                .and_then(|v| v.as_u64())
                .unwrap_or(0),
            total_tokens: total.get("total_tokens").and_then(|v| v.as_u64()).unwrap_or(0),
            model_context_window: info.get("model_context_window").and_then(|v| v.as_u64()),
        })
    });

    let last_timestamp = val
        .get("timestamp")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let min_5h_percent = primary_5h.as_ref().map(|w| w.remaining_percent);

    Some(CodexQuotaSnapshot {
        available: primary_5h.is_some() || secondary_weekly.is_some(),
        error: None,
        plan_type,
        primary_5h,
        secondary_weekly,
        min_5h_percent,
        last_usage,
        last_timestamp,
        source_file: None,
    })
}

fn parse_codex_window(w: &Value, default_minutes: u64, now_epoch: u64) -> Option<CodexLimitWindow> {
    if w.is_null() {
        return None;
    }
    let window_minutes = w
        .get("window_minutes")
        .and_then(|v| v.as_u64())
        .unwrap_or(default_minutes);
    let raw_used = w
        .get("used_percent")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0)
        .clamp(0.0, 100.0);
    let resets_at = w.get("resets_at").and_then(|v| v.as_u64());
    let window_expired = resets_at.is_some_and(|r| r > 0 && r <= now_epoch);

    let (used_percent, remaining_percent) = if window_expired {
        (0.0, 100)
    } else {
        (raw_used, (100.0 - raw_used).clamp(0.0, 100.0).round() as u8)
    };

    Some(CodexLimitWindow {
        window_minutes,
        used_percent,
        remaining_percent,
        resets_at,
        window_expired,
    })
}

/// Converts a Gregorian civil date (YYYY, MM, DD) to days since 1970-01-01.
/// Howard Hinnant's algorithm.
pub fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = month as u64;
    let d = day as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
}

/// Inverse of `days_from_civil`: returns (year, month 1..=12, day 1..=31).
pub fn civil_from_days(days_since_epoch: i64) -> (i64, u32, u32) {
    let z = days_since_epoch + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    (year, m as u32, d as u32)
}

/// Parses ISO-8601 UTC timestamp like `2026-12-28T03:09:29Z` into Unix epoch seconds.
pub fn parse_iso_utc_epoch(iso: &str) -> Option<u64> {
    let s = iso.trim().strip_suffix('Z')?;
    let (date_part, time_part) = s.split_once('T')?;
    let mut d_it = date_part.split('-');
    let year: i64 = d_it.next()?.parse().ok()?;
    let month: u32 = d_it.next()?.parse().ok()?;
    let day: u32 = d_it.next()?.parse().ok()?;

    let time_core = time_part.split('.').next()?;
    let mut t_it = time_core.split(':');
    let hour: i64 = t_it.next()?.parse().ok()?;
    let min: i64 = t_it.next()?.parse().ok()?;
    let sec: i64 = t_it.next()?.parse().ok()?;

    let days = days_from_civil(year, month, day);
    let total = days * 86_400 + hour * 3600 + min * 60 + sec;
    u64::try_from(total).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_real_agy_usage_json() {
        let sample = r#"{"conversation_id":"","status":"SUCCESS","command":{"name":"usage","data":{"description":"Shared quota","groups":[{"name":"Gemini Models","description":"Gemini Neon","buckets":[{"id":"gemini-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":0.6975,"reset_time":"2026-12-28T03:09:29Z"},{"id":"gemini-5h","name":"Five Hour Limit Remaining","window":"5h","remaining_fraction":0.9942,"reset_time":"2026-12-22T07:11:58Z"}]},{"name":"Claude and GPT models","buckets":[{"id":"3p-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":1},{"id":"3p-5h","name":"Five Hour Limit Remaining","window":"5h","remaining_fraction":0.84}]}]}}}"#;
        let parsed = parse_agy_usage_json(sample);
        assert!(parsed.available);
        assert_eq!(parsed.groups.len(), 2);
        assert_eq!(parsed.groups[0].buckets[0].window, "5h");
        assert_eq!(parsed.groups[0].buckets[0].remaining_percent, 99);
        assert_eq!(parsed.groups[0].buckets[1].remaining_percent, 70);
        // Minimum across 5h buckets (99% Gemini vs 84% Claude/GPT -> 84%)
        assert_eq!(parsed.min_5h_percent, Some(84));
        assert_eq!(parsed.min_weekly_percent, Some(70));
        assert!(parsed.groups[0].buckets[0].reset_epoch.is_some());
    }

    #[test]
    fn parses_real_codex_rollout_token_count() {
        let line = r#"{"timestamp":"2026-12-22T01:55:01.291Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":69709,"cached_input_tokens":50640,"output_tokens":479,"reasoning_output_tokens":126,"total_tokens":70188},"model_context_window":258400},"rate_limits":{"limit_id":"codex","primary":{"used_percent":14.5,"window_minutes":300,"resets_at":1797915754},"secondary":{"used_percent":22.0,"window_minutes":10080,"resets_at":1798502554},"plan_type":"plus"}}}"#;
        let snap = parse_codex_token_count_line(line, 1797900000).expect("must parse");
        assert!(snap.available);
        assert_eq!(snap.plan_type.as_deref(), Some("plus"));
        assert_eq!(snap.min_5h_percent, Some(86));
        assert_eq!(snap.secondary_weekly.as_ref().unwrap().remaining_percent, 78);
        assert_eq!(snap.last_usage.as_ref().unwrap().total_tokens, 70188);

        // When reset epoch has passed, window resets to 100% remaining
        let expired = parse_codex_token_count_line(line, 1798600000).expect("must parse");
        assert_eq!(expired.min_5h_percent, Some(100));
        assert!(expired.primary_5h.as_ref().unwrap().window_expired);
    }

    #[test]
    fn civil_date_round_trip() {
        let days = days_from_civil(2026, 12, 22);
        assert_eq!(civil_from_days(days), (2026, 12, 22));
        // 1970-01-01 is day 0
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(civil_from_days(0), (1970, 1, 1));
    }
}
