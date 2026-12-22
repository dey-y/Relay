use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RelayConfig {
    pub window_opacity: f64,
    pub caelestia_sync: bool,
    pub terminal_font_size: u16,
    pub default_director: String,
    pub default_permission: String,
    pub max_hops: u16,
    pub chat_side: String,
    pub chat_width: u16,
    pub chat_collapsed: bool,
    pub vault_path: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LoadedConfig {
    pub config: RelayConfig,
    pub path: String,
    pub existed: bool,
}

impl Default for RelayConfig {
    fn default() -> Self {
        Self {
            window_opacity: 0.82,
            caelestia_sync: true,
            terminal_font_size: 12,
            default_director: "agy".to_string(),
            default_permission: "ask".to_string(),
            max_hops: 8,
            chat_side: "right".to_string(),
            chat_width: 310,
            chat_collapsed: false,
            vault_path: default_vault_path().to_string_lossy().into_owned(),
        }
    }
}

pub fn default_vault_path() -> PathBuf {
    let base = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    base.join("Workspace/MyVault")
}

pub fn config_path() -> PathBuf {
    let base = dirs::config_dir()
        .or_else(|| dirs::home_dir().map(|h| h.join(".config")))
        .unwrap_or_else(|| PathBuf::from("/tmp"));
    base.join("relay/config.toml")
}

pub fn sanitize(mut cfg: RelayConfig) -> RelayConfig {
    if !cfg.window_opacity.is_finite() {
        cfg.window_opacity = 0.82;
    }
    cfg.window_opacity = (cfg.window_opacity.clamp(0.45, 1.0) * 100.0).round() / 100.0;
    cfg.terminal_font_size = cfg.terminal_font_size.clamp(10, 18);
    if cfg.default_director != "agy" && cfg.default_director != "codex" {
        cfg.default_director = "agy".to_string();
    }
    if !matches!(
        cfg.default_permission.as_str(),
        "plan" | "ask" | "auto-edit" | "autonomous"
    ) {
        cfg.default_permission = "ask".to_string();
    }
    cfg.max_hops = cfg.max_hops.clamp(2, 24);
    if cfg.chat_side != "left" && cfg.chat_side != "right" {
        cfg.chat_side = "right".to_string();
    }
    cfg.chat_width = cfg.chat_width.clamp(240, 560);
    cfg.vault_path = cfg.vault_path.trim().to_string();
    if cfg.vault_path.is_empty() {
        cfg.vault_path = default_vault_path().to_string_lossy().into_owned();
    }
    cfg
}

pub fn load_config() -> LoadedConfig {
    let path = config_path();
    let path_str = path.to_string_lossy().into_owned();
    match fs::read_to_string(&path) {
        Ok(raw) => LoadedConfig {
            config: sanitize(parse_toml(&raw)),
            path: path_str,
            existed: true,
        },
        Err(_) => LoadedConfig {
            config: RelayConfig::default(),
            path: path_str,
            existed: false,
        },
    }
}

pub fn save_config(cfg: RelayConfig) -> Result<LoadedConfig, String> {
    let clean = sanitize(cfg);
    let path = config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear {}: {e}", parent.display()))?;
    }
    let toml_text = serialize_toml(&clean);
    let tmp_path = path.with_extension("toml.tmp");
    fs::write(&tmp_path, &toml_text)
        .map_err(|e| format!("No se pudo escribir configuración temporal: {e}"))?;
    fs::rename(&tmp_path, &path)
        .map_err(|e| format!("No se pudo guardar {}: {e}", path.display()))?;

    Ok(LoadedConfig {
        config: clean,
        path: path.to_string_lossy().into_owned(),
        existed: true,
    })
}

pub fn resolved_vault_path() -> PathBuf {
    let loaded = load_config();
    expand_tilde(&loaded.config.vault_path)
}

pub fn expand_tilde(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed == "~" {
        return dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    }
    if let Some(rest) = trimmed.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest);
        }
    }
    PathBuf::from(trimmed)
}

fn serialize_toml(cfg: &RelayConfig) -> String {
    format!(
        "# Configuración de Relay (gestionada automáticamente desde Ajustes)\n\
\n\
[appearance]\n\
window_opacity = {:.2}\n\
caelestia_sync = {}\n\
terminal_font_size = {}\n\
\n\
[workspace]\n\
default_director = {}\n\
default_permission = {}\n\
max_hops = {}\n\
chat_side = {}\n\
chat_width = {}\n\
chat_collapsed = {}\n\
\n\
[paths]\n\
vault_path = {}\n",
        cfg.window_opacity,
        cfg.caelestia_sync,
        cfg.terminal_font_size,
        toml_string(&cfg.default_director),
        toml_string(&cfg.default_permission),
        cfg.max_hops,
        toml_string(&cfg.chat_side),
        cfg.chat_width,
        cfg.chat_collapsed,
        toml_string(&cfg.vault_path),
    )
}

fn toml_string(val: &str) -> String {
    let escaped = val.replace('\\', "\\\\").replace('"', "\\\"");
    format!("\"{escaped}\"")
}

fn strip_comment(raw: &str) -> &str {
    let mut in_quotes = false;
    let mut escaped = false;
    for (idx, ch) in raw.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        if in_quotes {
            if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_quotes = false;
            }
            continue;
        }
        match ch {
            '"' => in_quotes = true,
            '#' => return raw[..idx].trim(),
            _ => {}
        }
    }
    raw.trim()
}

fn parse_toml_string(val: &str) -> Option<String> {
    let trimmed = val.trim();
    if let Some(inner) = trimmed.strip_prefix('"').and_then(|s| s.strip_suffix('"')) {
        let mut out = String::with_capacity(inner.len());
        let mut chars = inner.chars();
        while let Some(c) = chars.next() {
            if c == '\\' {
                if let Some(next) = chars.next() {
                    match next {
                        '\\' => out.push('\\'),
                        '"' => out.push('"'),
                        'n' => out.push('\n'),
                        't' => out.push('\t'),
                        other => {
                            out.push('\\');
                            out.push(other);
                        }
                    }
                }
            } else {
                out.push(c);
            }
        }
        return Some(out);
    }
    if let Some(inner) = trimmed.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')) {
        return Some(inner.to_string());
    }
    if !trimmed.is_empty() {
        return Some(trimmed.to_string());
    }
    None
}

fn parse_toml(raw: &str) -> RelayConfig {
    let mut cfg = RelayConfig::default();
    for line in raw.lines() {
        let clean = strip_comment(line);
        if clean.is_empty() || clean.starts_with('[') {
            continue;
        }
        let Some((k, v)) = clean.split_once('=') else {
            continue;
        };
        let key = k.trim();
        let val = v.trim();
        match key {
            "window_opacity" => {
                if let Ok(n) = val.parse::<f64>() {
                    cfg.window_opacity = n;
                }
            }
            "caelestia_sync" => {
                if let Ok(b) = val.parse::<bool>() {
                    cfg.caelestia_sync = b;
                }
            }
            "terminal_font_size" => {
                if let Ok(n) = val.parse::<u16>() {
                    cfg.terminal_font_size = n;
                }
            }
            "default_director" => {
                if let Some(s) = parse_toml_string(val) {
                    cfg.default_director = s;
                }
            }
            "default_permission" => {
                if let Some(s) = parse_toml_string(val) {
                    cfg.default_permission = s;
                }
            }
            "max_hops" => {
                if let Ok(n) = val.parse::<u16>() {
                    cfg.max_hops = n;
                }
            }
            "chat_side" => {
                if let Some(s) = parse_toml_string(val) {
                    cfg.chat_side = s;
                }
            }
            "chat_width" => {
                if let Ok(n) = val.parse::<u16>() {
                    cfg.chat_width = n;
                }
            }
            "chat_collapsed" => {
                if let Ok(b) = val.parse::<bool>() {
                    cfg.chat_collapsed = b;
                }
            }
            "vault_path" => {
                if let Some(s) = parse_toml_string(val) {
                    cfg.vault_path = s;
                }
            }
            _ => {}
        }
    }
    cfg
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_toml_preserves_all_fields() {
        let input = RelayConfig {
            window_opacity: 0.77,
            caelestia_sync: false,
            terminal_font_size: 14,
            default_director: "codex".to_string(),
            default_permission: "auto-edit".to_string(),
            max_hops: 12,
            chat_side: "left".to_string(),
            chat_width: 380,
            chat_collapsed: true,
            vault_path: "/home/dey/Workspace/MyVault".to_string(),
        };

        let serialized = serialize_toml(&input);
        let parsed = sanitize(parse_toml(&serialized));
        assert_eq!(parsed, input);
    }

    #[test]
    fn sanitize_clamps_invalid_values() {
        let raw = r#"
[appearance]
window_opacity = 0.10 # too low
terminal_font_size = 99

[workspace]
default_director = "unknown"
default_permission = "root"
max_hops = 1
chat_width = 900
"#;
        let parsed = sanitize(parse_toml(raw));
        assert_eq!(parsed.window_opacity, 0.45);
        assert_eq!(parsed.terminal_font_size, 18);
        assert_eq!(parsed.default_director, "agy");
        assert_eq!(parsed.default_permission, "ask");
        assert_eq!(parsed.max_hops, 2);
        assert_eq!(parsed.chat_width, 560);
    }
}
