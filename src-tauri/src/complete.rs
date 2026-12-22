use crate::adapters::AgentKind;
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
pub struct CompletionItem {
    pub value: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CompletionResponse {
    pub replacement_start: usize,
    pub items: Vec<CompletionItem>,
}

pub fn complete_input(kind: AgentKind, cwd: &str, input: &str) -> CompletionResponse {
    let replacement_start = find_token_start(input);
    let token = &input[replacement_start..];
    let dir = resolve_dir(cwd);

    let items = match kind {
        AgentKind::Fish => complete_with_fish(&dir, input),
        AgentKind::Agy | AgentKind::Codex => complete_workspace_paths(&dir, token),
    };

    CompletionResponse {
        replacement_start,
        items,
    }
}

fn find_token_start(input: &str) -> usize {
    match input.rfind(|c: char| c.is_whitespace()) {
        Some(idx) => idx + 1,
        None => 0,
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

fn complete_with_fish(dir: &Path, input: &str) -> Vec<CompletionItem> {
    let output = Command::new("fish")
        .args(["-c", "complete -C $argv[1]", "--", input])
        .current_dir(dir)
        .output();

    let Ok(out) = output else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }

    let stdout = String::from_utf8_lossy(&out.stdout);
    let mut seen = HashSet::new();
    let mut items = Vec::new();

    for line in stdout.lines() {
        if line.is_empty() {
            continue;
        }
        let mut parts = line.splitn(2, '\t');
        let value = parts.next().unwrap_or("").trim().to_string();
        if value.is_empty() || !seen.insert(value.clone()) {
            continue;
        }
        let description = parts
            .next()
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty());

        items.push(CompletionItem { value, description });
        if items.len() >= 14 {
            break;
        }
    }

    items
}

fn complete_workspace_paths(root: &Path, token: &str) -> Vec<CompletionItem> {
    if token.starts_with('@') {
        return Vec::new();
    }

    let (dir_prefix, name_prefix) = match token.rfind('/') {
        Some(pos) => (&token[..=pos], &token[pos + 1..]),
        None => ("", token),
    };

    let search_dir = if dir_prefix.starts_with('/') {
        PathBuf::from(dir_prefix)
    } else if let Some(rest) = dir_prefix.strip_prefix("~/") {
        dirs::home_dir()
            .map(|h| h.join(rest))
            .unwrap_or_else(|| root.join(dir_prefix))
    } else {
        root.join(dir_prefix)
    };

    let Ok(entries) = fs::read_dir(&search_dir) else {
        return Vec::new();
    };

    let show_hidden = name_prefix.starts_with('.');
    let ignored = ["node_modules", "target", ".git", "dist"];
    let lower_prefix = name_prefix.to_lowercase();

    let mut dirs_found: Vec<CompletionItem> = Vec::new();
    let mut files_found: Vec<CompletionItem> = Vec::new();

    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().into_owned();
        if !show_hidden && file_name.starts_with('.') {
            continue;
        }
        if name_prefix.is_empty() && ignored.contains(&file_name.as_str()) {
            continue;
        }
        if !file_name.to_lowercase().starts_with(&lower_prefix) {
            continue;
        }

        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        let value = if is_dir {
            format!("{dir_prefix}{file_name}/")
        } else {
            format!("{dir_prefix}{file_name}")
        };

        let item = CompletionItem {
            value,
            description: Some(if is_dir { "carpeta" } else { "archivo" }.to_string()),
        };

        if is_dir {
            dirs_found.push(item);
        } else {
            files_found.push(item);
        }
    }

    dirs_found.sort_by(|a, b| a.value.cmp(&b.value));
    files_found.sort_by(|a, b| a.value.cmp(&b.value));
    dirs_found.extend(files_found);
    dirs_found.truncate(14);
    dirs_found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_last_token_start() {
        assert_eq!(find_token_start("git ch"), 4);
        assert_eq!(find_token_start("revisa src/comp"), 7);
        assert_eq!(find_token_start("ls "), 3);
        assert_eq!(find_token_start("cargo"), 0);
    }

    #[test]
    fn completes_workspace_paths() {
        let cwd = std::env::current_dir().unwrap();
        let res = complete_workspace_paths(&cwd, "");
        assert!(!res.is_empty());
    }
}
