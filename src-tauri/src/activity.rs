use crate::history::SessionLogger;
use crate::quotas::{civil_from_days, codex_sessions_root, collect_codex_rollouts, days_from_civil};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Command, Stdio};

#[derive(Debug, Clone, Serialize)]
pub struct ActivityItem {
    pub id: String,
    pub source: String, // "relay" | "agy" | "codex"
    pub agent: String,  // "agy" | "codex" | "dual" | "fish"
    pub time: String,   // "HH:MM"
    pub title: String,
    pub subtitle: Option<String>,
    pub tokens: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ActivityDay {
    pub date: String, // "YYYY-MM-DD"
    pub total_count: u32,
    pub agy_count: u32,
    pub codex_count: u32,
    pub relay_count: u32,
    pub codex_tokens: u64,
    pub items: Vec<ActivityItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ActivityHeatmapData {
    pub start_date: String,
    pub end_date: String,
    pub weeks: u32,
    pub days: Vec<ActivityDay>,
    pub current_streak: u32,
    pub best_streak: u32,
    pub active_days: u32,
    pub total_events: u32,
    pub total_codex_tokens: u64,
}

#[derive(Default)]
struct DayBucket {
    agy_count: u32,
    codex_count: u32,
    relay_count: u32,
    codex_tokens: u64,
    items: Vec<ActivityItem>,
}

pub fn build_activity_heatmap(weeks: u32) -> ActivityHeatmapData {
    let weeks = weeks.clamp(4, 52);
    let (today_y, today_m, today_d) = local_today();
    let today_days = days_from_civil(today_y, today_m, today_d);
    // 1970-01-01 was Thursday -> (0 + 3) % 7 = 3 (0=Mon .. 6=Sun)
    let today_dow = (today_days + 3).rem_euclid(7);
    let current_week_monday = today_days - today_dow;
    let start_days = current_week_monday - (weeks as i64 - 1) * 7;

    let mut buckets: HashMap<String, DayBucket> = HashMap::new();

    collect_relay_sessions(&mut buckets);
    collect_codex_activity(&mut buckets);
    collect_agy_conversations(&mut buckets);

    let mut days = Vec::with_capacity((today_days - start_days + 1) as usize);
    let mut active_days = 0u32;
    let mut total_events = 0u32;
    let mut total_codex_tokens = 0u64;

    for day_num in start_days..=today_days {
        let (y, m, d) = civil_from_days(day_num);
        let date_str = format!("{y:04}-{m:02}-{d:02}");
        let mut bucket = buckets.remove(&date_str).unwrap_or_default();
        bucket.items.sort_by(|a, b| b.time.cmp(&a.time));

        let total_count = bucket.items.len() as u32;
        if total_count > 0 {
            active_days += 1;
        }
        total_events += total_count;
        total_codex_tokens += bucket.codex_tokens;

        days.push(ActivityDay {
            date: date_str,
            total_count,
            agy_count: bucket.agy_count,
            codex_count: bucket.codex_count,
            relay_count: bucket.relay_count,
            codex_tokens: bucket.codex_tokens,
            items: bucket.items,
        });
    }

    let (current_streak, best_streak) = compute_streaks(&days);
    let start_date = days.first().map(|d| d.date.clone()).unwrap_or_default();
    let end_date = days.last().map(|d| d.date.clone()).unwrap_or_default();

    ActivityHeatmapData {
        start_date,
        end_date,
        weeks,
        days,
        current_streak,
        best_streak,
        active_days,
        total_events,
        total_codex_tokens,
    }
}

pub fn compute_streaks(days: &[ActivityDay]) -> (u32, u32) {
    let mut best = 0u32;
    let mut run = 0u32;
    for day in days {
        if day.total_count > 0 {
            run += 1;
            if run > best {
                best = run;
            }
        } else {
            run = 0;
        }
    }

    // Current streak: count backwards from today; if today has 0 events yet,
    // allow yesterday to continue the streak so it doesn't show 0 at 00:05 AM.
    let mut current = 0u32;
    let mut idx = days.len();
    if idx > 0 && days[idx - 1].total_count == 0 {
        idx -= 1;
    }
    while idx > 0 {
        idx -= 1;
        if days[idx].total_count > 0 {
            current += 1;
        } else {
            break;
        }
    }

    (current, best)
}

fn collect_relay_sessions(buckets: &mut HashMap<String, DayBucket>) {
    let root = SessionLogger::sessions_root();
    let Ok(projects) = fs::read_dir(&root) else {
        return;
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
            if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
                continue;
            }
            if let Some((date, item, has_agy, has_codex)) = parse_relay_session_file(&path, &project)
            {
                let entry = buckets.entry(date).or_default();
                entry.relay_count += 1;
                if has_agy {
                    entry.agy_count += 1;
                }
                if has_codex {
                    entry.codex_count += 1;
                }
                entry.items.push(item);
            }
        }
    }
}

fn parse_relay_session_file(
    path: &Path,
    project: &str,
) -> Option<(String, ActivityItem, bool, bool)> {
    let file = File::open(path).ok()?;
    let reader = BufReader::new(file);

    let mut date: Option<String> = None;
    let mut time = "00:00".to_string();
    let mut title: Option<String> = None;
    let mut events_count = 0u32;
    let mut saw_agy = false;
    let mut saw_codex = false;
    let mut is_dual = false;

    for line in reader.lines().map_while(Result::ok) {
        let Ok(val) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        events_count += 1;
        if date.is_none() {
            if let Some(ts) = val.get("ts").and_then(|v| v.as_str()) {
                if let Some((d, rest)) = ts.split_once('T') {
                    date = Some(d.to_string());
                    if rest.len() >= 5 {
                        time = rest[..5].to_string();
                    }
                }
            }
        }
        let actor = val.get("actor").and_then(|v| v.as_str()).unwrap_or("");
        if actor.contains("agy") {
            saw_agy = true;
        }
        if actor.contains("codex") {
            saw_codex = true;
        }
        let summary = val.get("summary").and_then(|v| v.as_str()).unwrap_or("");
        if summary.contains("Modo Equipo") || summary.contains("Dual") {
            is_dual = true;
            saw_agy = true;
            saw_codex = true;
        }
        if title.is_none() && !summary.trim().is_empty() {
            title = Some(truncate_str(summary.trim(), 90));
        }
    }

    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("sesion")
        .to_string();

    // Fallback date from filename YYYY-MM-DD_HHMM_...
    let resolved_date = date.or_else(|| {
        if stem.len() >= 10 && stem.as_bytes()[4] == b'-' && stem.as_bytes()[7] == b'-' {
            if stem.len() >= 15 && stem.as_bytes()[10] == b'_' {
                let hh = &stem[11..13];
                let mm = &stem[13..15];
                time = format!("{hh}:{mm}");
            }
            Some(stem[..10].to_string())
        } else {
            None
        }
    })?;

    let agent = if is_dual || (saw_agy && saw_codex) {
        "dual"
    } else if saw_codex {
        "codex"
    } else if saw_agy {
        "agy"
    } else {
        "agy"
    };

    let item = ActivityItem {
        id: format!("relay:{project}:{stem}"),
        source: "relay".to_string(),
        agent: agent.to_string(),
        time,
        title: title.unwrap_or_else(|| format!("Sesión en {project}")),
        subtitle: Some(format!("{project} · {events_count} eventos")),
        tokens: None,
    };

    Some((resolved_date, item, saw_agy || is_dual, saw_codex || is_dual))
}

fn collect_codex_activity(buckets: &mut HashMap<String, DayBucket>) {
    let root = codex_sessions_root();
    let files = collect_codex_rollouts(&root);

    for path in files {
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        // rollout-2026-12-22T02-54-47-...
        let Some(rest) = name.strip_prefix("rollout-") else {
            continue;
        };
        if rest.len() < 16 {
            continue;
        }
        let date = rest[..10].to_string();
        let time = format!("{}:{}", &rest[11..13], &rest[14..16]);

        let (cwd_name, total_tokens) = inspect_codex_rollout_summary(&path);
        let entry = buckets.entry(date).or_default();
        entry.codex_count += 1;
        entry.codex_tokens += total_tokens.unwrap_or(0);
        entry.items.push(ActivityItem {
            id: format!("codex:{name}"),
            source: "codex".to_string(),
            agent: "codex".to_string(),
            time,
            title: cwd_name
                .map(|c| format!("Codex · {c}"))
                .unwrap_or_else(|| "Sesión Codex".to_string()),
            subtitle: Some("Rollout local".to_string()),
            tokens: total_tokens.filter(|&t| t > 0),
        });
    }
}

fn inspect_codex_rollout_summary(path: &Path) -> (Option<String>, Option<u64>) {
    let Ok(file) = File::open(path) else {
        return (None, None);
    };
    let reader = BufReader::new(file);
    let mut cwd_name: Option<String> = None;
    let mut last_tokens: Option<u64> = None;

    for (idx, line) in reader.lines().map_while(Result::ok).enumerate() {
        if idx == 0 && line.contains("\"session_meta\"") {
            if let Ok(val) = serde_json::from_str::<Value>(&line) {
                if let Some(cwd) = val.pointer("/payload/cwd").and_then(|v| v.as_str()) {
                    cwd_name = Path::new(cwd)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(|s| s.to_string());
                }
            }
            continue;
        }
        if line.contains("\"token_count\"") && line.contains("\"total_tokens\"") {
            if let Ok(val) = serde_json::from_str::<Value>(&line) {
                if let Some(t) = val
                    .pointer("/payload/info/total_token_usage/total_tokens")
                    .and_then(|v| v.as_u64())
                {
                    last_tokens = Some(t);
                }
            }
        }
    }

    (cwd_name, last_tokens)
}

fn collect_agy_conversations(buckets: &mut HashMap<String, DayBucket>) {
    let output = Command::new("agy")
        .args(["conversations", "list", "--limit", "0", "--sort", "age"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output();

    let Ok(out) = output else {
        return;
    };
    if !out.status.success() {
        return;
    }

    let stdout = String::from_utf8_lossy(&out.stdout);
    for (date, item) in parse_agy_conversations_output(&stdout) {
        let entry = buckets.entry(date).or_default();
        entry.agy_count += 1;
        entry.items.push(item);
    }
}

pub fn parse_agy_conversations_output(raw: &str) -> Vec<(String, ActivityItem)> {
    let mut out = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.len() < 40 {
            continue;
        }
        // Check UUID prefix (36 chars with hyphens at 8, 13, 18, 23)
        let bytes = trimmed.as_bytes();
        if bytes.get(8) != Some(&b'-')
            || bytes.get(13) != Some(&b'-')
            || bytes.get(18) != Some(&b'-')
            || bytes.get(23) != Some(&b'-')
        {
            continue;
        }
        let id = &trimmed[..36];
        let rest = trimmed[36..].trim_start();

        // Find YYYY-MM-DD HH:MM inside `rest`
        let Some((date_idx, date, time)) = find_date_time(rest) else {
            continue;
        };
        let size_str = rest[..date_idx].trim();
        let after_dt = rest[date_idx + 16..].trim_start();
        // Next token is STATUS (idle / running / etc.), rest is TITLE
        let title_raw = after_dt
            .split_once(char::is_whitespace)
            .map(|(_, t)| t.trim())
            .unwrap_or("(sin título)");
        let title = if title_raw.is_empty() {
            "(sin título)".to_string()
        } else {
            truncate_str(title_raw, 96)
        };

        out.push((
            date,
            ActivityItem {
                id: format!("agy:{id}"),
                source: "agy".to_string(),
                agent: "agy".to_string(),
                time,
                title,
                subtitle: if size_str.is_empty() {
                    Some("Conversación agy".to_string())
                } else {
                    Some(format!("Conversación agy · {size_str}"))
                },
                tokens: None,
            },
        ));
    }
    out
}

fn find_date_time(s: &str) -> Option<(usize, String, String)> {
    let b = s.as_bytes();
    if b.len() < 16 {
        return None;
    }
    for i in 0..=(b.len() - 16) {
        if b[i + 4] == b'-'
            && b[i + 7] == b'-'
            && b[i + 10] == b' '
            && b[i + 13] == b':'
            && b[i..i + 4].iter().all(u8::is_ascii_digit)
            && b[i + 5..i + 7].iter().all(u8::is_ascii_digit)
            && b[i + 8..i + 10].iter().all(u8::is_ascii_digit)
            && b[i + 11..i + 13].iter().all(u8::is_ascii_digit)
            && b[i + 14..i + 16].iter().all(u8::is_ascii_digit)
        {
            return Some((
                i,
                s[i..i + 10].to_string(),
                s[i + 11..i + 16].to_string(),
            ));
        }
    }
    None
}

fn truncate_str(s: &str, max_chars: usize) -> String {
    let mut chars = s.chars();
    let taken: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{taken}…")
    } else {
        taken
    }
}

fn local_today() -> (i64, u32, u32) {
    if let Ok(out) = Command::new("date").arg("+%Y-%m-%d").output() {
        if let Ok(s) = String::from_utf8(out.stdout) {
            let mut parts = s.trim().split('-');
            if let (Some(y), Some(m), Some(d)) = (
                parts.next().and_then(|v| v.parse::<i64>().ok()),
                parts.next().and_then(|v| v.parse::<u32>().ok()),
                parts.next().and_then(|v| v.parse::<u32>().ok()),
            ) {
                return (y, m, d);
            }
        }
    }
    (2026, 12, 22)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_real_agy_conversations_table() {
        let sample = r#"Saved conversations: 38 (total 92.8 MB)

ID                                    SIZE      MODIFIED          STATUS  TITLE
724451dd-2239-4567-87e0-881e395b4025  704.0 KB  2026-11-18 03:59  idle    Configuración De Vault De Obsidian
e1cea042-03c9-44a7-b306-f1e50e7916cc  15.5 MB   2026-12-07 04:15  idle    Revisar Mi Vault
"#;
        let items = parse_agy_conversations_output(sample);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].0, "2026-11-18");
        assert_eq!(items[0].1.time, "03:59");
        assert_eq!(items[0].1.title, "Configuración De Vault De Obsidian");
        assert_eq!(
            items[0].1.subtitle.as_deref(),
            Some("Conversación agy · 704.0 KB")
        );
        assert_eq!(items[1].0, "2026-12-07");
    }

    #[test]
    fn computes_streaks_properly() {
        let mk = |date: &str, count: u32| ActivityDay {
            date: date.to_string(),
            total_count: count,
            agy_count: count,
            codex_count: 0,
            relay_count: 0,
            codex_tokens: 0,
            items: Vec::new(),
        };
        let days = vec![
            mk("2026-12-16", 1),
            mk("2026-12-17", 2),
            mk("2026-12-18", 3),
            mk("2026-12-19", 0),
            mk("2026-12-20", 1),
            mk("2026-12-21", 2),
            mk("2026-12-22", 0), // today not active yet -> streak stays 2 from yesterday
        ];
        assert_eq!(compute_streaks(&days), (2, 3));
    }
}
