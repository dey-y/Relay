use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
pub struct GitDiffSummary {
    pub is_git_repo: bool,
    pub repo_root: Option<String>,
    pub branch: Option<String>,
    pub status_short: String,
    pub diff_stat: String,
    pub diff_patch: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorktreeSession {
    pub tab_id: String,
    pub repo_root: String,
    pub base_branch: String,
    pub agy_path: String,
    pub agy_branch: String,
    pub codex_path: String,
    pub codex_branch: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorktreeAgentDiff {
    pub agent: String,
    pub branch: String,
    pub path: String,
    pub changed_files: Vec<String>,
    pub diff_stat: String,
    pub diff_patch: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorktreeComparison {
    pub base_branch: String,
    pub agy: WorktreeAgentDiff,
    pub codex: WorktreeAgentDiff,
}

pub fn worktrees_root() -> PathBuf {
    let base = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    base.join(".local/share/relay/worktrees")
}

fn run_git(cwd: &Path, args: &[&str]) -> Result<String, String> {
    let out = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .map_err(|e| format!("No se pudo ejecutar git: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    if out.status.success() {
        Ok(stdout)
    } else {
        let msg = if stderr.trim().is_empty() {
            stdout.trim().to_string()
        } else {
            stderr.trim().to_string()
        };
        Err(msg)
    }
}

pub fn get_workspace_git_diff(cwd: &str) -> GitDiffSummary {
    let dir = Path::new(cwd);
    if !dir.is_dir() {
        return GitDiffSummary {
            is_git_repo: false,
            repo_root: None,
            branch: None,
            status_short: String::new(),
            diff_stat: String::new(),
            diff_patch: String::new(),
            truncated: false,
        };
    }

    let Ok(root_raw) = run_git(dir, &["rev-parse", "--show-toplevel"]) else {
        return GitDiffSummary {
            is_git_repo: false,
            repo_root: None,
            branch: None,
            status_short: String::new(),
            diff_stat: String::new(),
            diff_patch: String::new(),
            truncated: false,
        };
    };

    let repo_root = root_raw.trim().to_string();
    let root_path = Path::new(&repo_root);
    let branch = run_git(root_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let status_short = run_git(root_path, &["status", "--short"])
        .unwrap_or_default()
        .trim_end()
        .to_string();
    let diff_stat = run_git(root_path, &["diff", "HEAD", "--stat"])
        .or_else(|_| run_git(root_path, &["diff", "--stat"]))
        .unwrap_or_default()
        .trim_end()
        .to_string();

    let raw_patch = run_git(root_path, &["diff", "HEAD"])
        .or_else(|_| run_git(root_path, &["diff"]))
        .unwrap_or_default();

    let (diff_patch, truncated) = cap_text(&raw_patch, 24_000);

    GitDiffSummary {
        is_git_repo: true,
        repo_root: Some(repo_root),
        branch,
        status_short,
        diff_stat,
        diff_patch,
        truncated,
    }
}

pub fn create_isolated_worktrees(repo_cwd: &str, tab_id: &str) -> Result<WorktreeSession, String> {
    let dir = Path::new(repo_cwd);
    if !dir.is_dir() {
        return Err("La carpeta del workspace no existe.".to_string());
    }

    let repo_root = run_git(dir, &["rev-parse", "--show-toplevel"])
        .map_err(|_| "El Modo Aislado (git worktree) requiere que la carpeta sea un repositorio Git.".to_string())?
        .trim()
        .to_string();
    let root_path = Path::new(&repo_root);

    // Ensure repo has at least one commit so worktree add HEAD succeeds
    run_git(root_path, &["rev-parse", "--verify", "HEAD"])
        .map_err(|_| "El repositorio Git necesita al menos un commit inicial para crear worktrees.".to_string())?;

    let base_branch = run_git(root_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .unwrap_or_else(|_| "HEAD".to_string())
        .trim()
        .to_string();

    let repo_slug = sanitize_slug(
        root_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("repo"),
    );
    let short_tab: String = tab_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .rev()
        .take(6)
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    let suffix = if short_tab.is_empty() {
        "dual".to_string()
    } else {
        short_tab
    };

    let base_dir = worktrees_root().join(&repo_slug).join(&suffix);
    let agy_dir = base_dir.join("agy");
    let codex_dir = base_dir.join("codex");
    let agy_branch = format!("relay/{suffix}/agy");
    let codex_branch = format!("relay/{suffix}/codex");

    fs::create_dir_all(&base_dir)
        .map_err(|e| format!("No se pudo crear el directorio de worktrees: {e}"))?;

    // Clean any stale leftovers with the exact same name before creating fresh ones
    let _ = run_git(root_path, &["worktree", "prune"]);
    if agy_dir.exists() {
        let _ = run_git(root_path, &["worktree", "remove", "--force", &agy_dir.to_string_lossy()]);
    }
    if codex_dir.exists() {
        let _ = run_git(root_path, &["worktree", "remove", "--force", &codex_dir.to_string_lossy()]);
    }
    let _ = run_git(root_path, &["branch", "-D", &agy_branch]);
    let _ = run_git(root_path, &["branch", "-D", &codex_branch]);

    run_git(
        root_path,
        &[
            "worktree",
            "add",
            "-b",
            &agy_branch,
            &agy_dir.to_string_lossy(),
            "HEAD",
        ],
    )
    .map_err(|e| format!("Error creando worktree para agy: {e}"))?;

    if let Err(e) = run_git(
        root_path,
        &[
            "worktree",
            "add",
            "-b",
            &codex_branch,
            &codex_dir.to_string_lossy(),
            "HEAD",
        ],
    ) {
        // Rollback agy worktree on partial failure
        let _ = run_git(
            root_path,
            &["worktree", "remove", "--force", &agy_dir.to_string_lossy()],
        );
        let _ = run_git(root_path, &["branch", "-D", &agy_branch]);
        return Err(format!("Error creando worktree para codex: {e}"));
    }

    Ok(WorktreeSession {
        tab_id: tab_id.to_string(),
        repo_root,
        base_branch,
        agy_path: agy_dir.to_string_lossy().into_owned(),
        agy_branch,
        codex_path: codex_dir.to_string_lossy().into_owned(),
        codex_branch,
    })
}

pub fn inspect_worktree_diffs(session: &WorktreeSession) -> Result<WorktreeComparison, String> {
    let agy = inspect_single_worktree("agy", &session.agy_branch, &session.agy_path);
    let codex = inspect_single_worktree("codex", &session.codex_branch, &session.codex_path);

    Ok(WorktreeComparison {
        base_branch: session.base_branch.clone(),
        agy,
        codex,
    })
}

fn inspect_single_worktree(agent: &str, branch: &str, path_str: &str) -> WorktreeAgentDiff {
    let path = Path::new(path_str);
    if !path.is_dir() {
        return WorktreeAgentDiff {
            agent: agent.to_string(),
            branch: branch.to_string(),
            path: path_str.to_string(),
            changed_files: Vec::new(),
            diff_stat: String::new(),
            diff_patch: String::new(),
            truncated: false,
        };
    }

    let status = run_git(path, &["status", "--porcelain"]).unwrap_or_default();
    let mut changed_files: Vec<String> = Vec::new();
    let mut untracked_files: Vec<String> = Vec::new();
    for line in status.lines() {
        if line.len() >= 4 {
            let code = &line[..2];
            let file = line[3..].trim().to_string();
            if !file.is_empty() {
                changed_files.push(format!("{code} {file}"));
                if code == "??" {
                    untracked_files.push(file);
                }
            }
        }
    }

    let diff_stat = run_git(path, &["diff", "HEAD", "--stat"])
        .unwrap_or_default()
        .trim_end()
        .to_string();
    let mut full_patch = run_git(path, &["diff", "HEAD"]).unwrap_or_default();

    // Include previews of new untracked files so A/B comparisons show brand new files too
    for rel in untracked_files.iter().take(12) {
        let fp = path.join(rel);
        if let Ok(content) = fs::read_to_string(&fp) {
            full_patch.push_str(&format!("\n+++ nuevo archivo: {rel}\n"));
            for l in content.lines().take(80) {
                full_patch.push('+');
                full_patch.push_str(l);
                full_patch.push('\n');
            }
        }
    }

    let (diff_patch, truncated) = cap_text(&full_patch, 32_000);

    WorktreeAgentDiff {
        agent: agent.to_string(),
        branch: branch.to_string(),
        path: path_str.to_string(),
        changed_files,
        diff_stat,
        diff_patch,
        truncated,
    }
}

pub fn apply_worktree_agent(session: &WorktreeSession, winner: &str) -> Result<String, String> {
    let (winner_path, winner_branch) = match winner {
        "agy" => (&session.agy_path, &session.agy_branch),
        "codex" => (&session.codex_path, &session.codex_branch),
        _ => return Err(format!("Agente desconocido para merge: {winner}")),
    };

    let wt_path = Path::new(winner_path);
    let repo_root = Path::new(&session.repo_root);
    if !wt_path.is_dir() {
        return Err(format!("El worktree de {winner} ya no existe en disco."));
    }

    // Check if winner actually has uncommitted or committed changes
    let status = run_git(wt_path, &["status", "--porcelain"]).unwrap_or_default();
    if !status.trim().is_empty() {
        run_git(wt_path, &["add", "-A"])
            .map_err(|e| format!("No se pudieron preparar cambios en {winner}: {e}"))?;
        run_git(
            wt_path,
            &[
                "commit",
                "-m",
                &format!("relay(isolated): propuesta de {winner}"),
            ],
        )
        .map_err(|e| format!("No se pudo crear commit temporal en {winner}: {e}"))?;
    }

    // Ensure main repo has no conflicting dirty state before merging
    let main_status = run_git(repo_root, &["status", "--porcelain"]).unwrap_or_default();
    if !main_status.trim().is_empty() {
        return Err(
            "Tu rama principal tiene cambios sin commitear. Haz commit o stash antes de aplicar el worktree."
                .to_string(),
        );
    }

    let merge_res = run_git(
        repo_root,
        &[
            "merge",
            "--no-ff",
            winner_branch,
            "-m",
            &format!("Merge propuesta aislada de {winner} ({winner_branch})"),
        ],
    );

    if let Err(err) = merge_res {
        let _ = run_git(repo_root, &["merge", "--abort"]);
        return Err(format!(
            "Conflicto al aplicar cambios de {winner} (merge abortado para mantener tu rama limpia): {err}"
        ));
    }

    let _ = cleanup_worktrees(session);
    Ok(format!(
        "Cambios de {winner} aplicados limpiamente en {} y worktrees temporales eliminados.",
        session.base_branch
    ))
}

pub fn cleanup_worktrees(session: &WorktreeSession) -> Result<(), String> {
    let repo_root = Path::new(&session.repo_root);
    if repo_root.is_dir() {
        let _ = run_git(
            repo_root,
            &["worktree", "remove", "--force", &session.agy_path],
        );
        let _ = run_git(
            repo_root,
            &["worktree", "remove", "--force", &session.codex_path],
        );
        let _ = run_git(repo_root, &["worktree", "prune"]);
        let _ = run_git(repo_root, &["branch", "-D", &session.agy_branch]);
        let _ = run_git(repo_root, &["branch", "-D", &session.codex_branch]);
    }

    if let Some(parent) = Path::new(&session.agy_path).parent() {
        if parent.starts_with(worktrees_root()) {
            let _ = fs::remove_dir_all(parent);
        }
    }

    Ok(())
}

fn sanitize_slug(raw: &str) -> String {
    let s: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = s.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "repo".to_string()
    } else {
        trimmed
    }
}

fn cap_text(raw: &str, max_bytes: usize) -> (String, bool) {
    if raw.len() <= max_bytes {
        return (raw.to_string(), false);
    }
    let mut end = max_bytes;
    while end > 0 && !raw.is_char_boundary(end) {
        end -= 1;
    }
    (format!("{}\n\n... [diff truncado por tamaño]", &raw[..end]), true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_repo_slug_and_caps_utf8_safely() {
        assert_eq!(sanitize_slug("My Relay Repo!"), "my-relay-repo");
        let text = "hola — mundo 🚀";
        let (capped, trunc) = cap_text(text, 8);
        assert!(trunc);
        assert!(capped.contains("[diff truncado"));
    }
}
