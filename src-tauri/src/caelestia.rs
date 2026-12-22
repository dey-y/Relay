use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaelestiaScheme {
    pub name: String,
    pub flavour: String,
    pub mode: String,
    pub variant: String,
    pub colours: HashMap<String, String>,
}

pub fn scheme_path() -> PathBuf {
    let base = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    base.join(".local/state/caelestia/scheme.json")
}

pub fn fallback_scheme() -> CaelestiaScheme {
    let pairs = [
        ("background", "1b1c1f"),
        ("onBackground", "e3e2e6"),
        ("surface", "1b1c1f"),
        ("surfaceContainerLowest", "141518"),
        ("surfaceContainerLow", "1f2024"),
        ("surfaceContainer", "24262b"),
        ("surfaceContainerHigh", "2b2d33"),
        ("surfaceContainerHighest", "34363d"),
        ("onSurface", "e3e2e6"),
        ("onSurfaceVariant", "a8acb4"),
        ("outline", "727780"),
        ("outlineVariant", "3f424a"),
        ("primary", "8fb3d4"),
        ("primaryDim", "7a9ebf"),
        ("onPrimary", "132230"),
        ("primaryContainer", "2c455b"),
        ("onPrimaryContainer", "d4e7f9"),
        ("tertiary", "c3a6cb"),
        ("tertiaryDim", "ae91b6"),
        ("onTertiary", "29172e"),
        ("tertiaryContainer", "45324b"),
        ("onTertiaryContainer", "eedbf3"),
        ("error", "e57373"),
        ("onError", "3a0b0b"),
        ("success", "7fb28c"),
        ("onSuccess", "0d2414"),
        ("base", "1b1c1f"),
        ("mantle", "16171a"),
        ("crust", "111215"),
        ("text", "e3e2e6"),
        ("subtext1", "b8bcc4"),
        ("subtext0", "8c9099"),
        ("term0", "2b2d33"),
        ("term1", "e06c75"),
        ("term2", "8fb88a"),
        ("term3", "d6b676"),
        ("term4", "7da6d1"),
        ("term5", "b895c6"),
        ("term6", "73b3b8"),
        ("term7", "d5d7dd"),
        ("term8", "565a64"),
        ("term9", "ef868e"),
        ("term10", "a5cc9f"),
        ("term11", "e5c98f"),
        ("term12", "97bce3"),
        ("term13", "cbaad8"),
        ("term14", "8dc8cd"),
        ("term15", "f0f1f5"),
    ];

    let colours = pairs
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();

    CaelestiaScheme {
        name: "fallback".to_string(),
        flavour: "default".to_string(),
        mode: "dark".to_string(),
        variant: "content".to_string(),
        colours,
    }
}

pub fn load_scheme() -> CaelestiaScheme {
    let path = scheme_path();
    match fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str::<CaelestiaScheme>(&raw).unwrap_or_else(|_| fallback_scheme()),
        Err(_) => fallback_scheme(),
    }
}

pub fn start_watcher(app: AppHandle) {
    thread::spawn(move || {
        let path = scheme_path();
        let Some(watch_dir) = path.parent().map(|p| p.to_path_buf()) else {
            return;
        };

        if !watch_dir.exists() {
            return;
        }

        let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
        let mut watcher = match RecommendedWatcher::new(tx, Config::default()) {
            Ok(w) => w,
            Err(_) => return,
        };

        if watcher.watch(&watch_dir, RecursiveMode::NonRecursive).is_err() {
            return;
        }

        let mut last_raw = fs::read_to_string(&path).unwrap_or_default();
        let mut pending_since: Option<Instant> = None;

        loop {
            match rx.recv_timeout(Duration::from_millis(80)) {
                Ok(Ok(event)) => {
                    let touches_scheme = event.paths.is_empty()
                        || event.paths.iter().any(|p| {
                            p.file_name()
                                .and_then(|n| n.to_str())
                                .map(|n| n.contains("scheme"))
                                .unwrap_or(false)
                        });
                    if touches_scheme {
                        pending_since = Some(Instant::now());
                    }
                }
                Ok(Err(_)) => {}
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if let Some(ts) = pending_since {
                        if ts.elapsed() >= Duration::from_millis(70) {
                            pending_since = None;
                            if let Ok(raw) = fs::read_to_string(&path) {
                                if raw != last_raw {
                                    if let Ok(parsed) = serde_json::from_str::<CaelestiaScheme>(&raw) {
                                        last_raw = raw;
                                        let _ = app.emit("caelestia:scheme-changed", parsed);
                                    }
                                }
                            }
                        }
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
    });
}
