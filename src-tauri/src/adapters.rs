use portable_pty::CommandBuilder;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentKind {
    Agy,
    Codex,
    Fish,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PermissionMode {
    Plan,
    Ask,
    AutoEdit,
    Autonomous,
}

impl Default for PermissionMode {
    fn default() -> Self {
        Self::Ask
    }
}

pub fn build_command(
    kind: AgentKind,
    permission: PermissionMode,
    cwd: &Path,
    is_light_theme: bool,
) -> CommandBuilder {
    let mut cmd = match kind {
        AgentKind::Agy => {
            let mut c = CommandBuilder::new("agy");
            match permission {
                PermissionMode::Plan => {
                    c.args(["--mode", "plan"]);
                }
                PermissionMode::Ask => {}
                PermissionMode::AutoEdit => {
                    c.args(["--mode", "accept-edits"]);
                }
                PermissionMode::Autonomous => {
                    c.args(["--mode", "auto"]);
                }
            }
            c
        }
        AgentKind::Codex => {
            let mut c = CommandBuilder::new("codex");
            match permission {
                PermissionMode::Plan => {
                    c.args(["-s", "read-only", "-a", "on-request"]);
                }
                PermissionMode::Ask => {
                    c.args(["-s", "workspace-write", "-a", "untrusted"]);
                }
                PermissionMode::AutoEdit => {
                    c.args(["-s", "workspace-write", "-a", "on-request"]);
                }
                PermissionMode::Autonomous => {
                    c.args(["-s", "workspace-write", "-a", "never"]);
                }
            }
            c
        }
        AgentKind::Fish => {
            let mut c = CommandBuilder::new("fish");
            c.arg("-i");
            c
        }
    };

    cmd.cwd(cwd);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    cmd.env("COLORFGBG", if is_light_theme { "0;15" } else { "15;0" });
    cmd
}

/// Formats a prompt for clean injection into interactive TUIs (`agy`, `codex`) or `fish`.
/// Returns `(payload_bytes, needs_enter_delay)`.
pub fn format_prompt_payload(kind: AgentKind, prompt: &str) -> (Vec<u8>, bool) {
    let normalized = prompt.replace("\r\n", "\n");
    let cleaned = normalized.trim_end_matches('\n');

    match kind {
        AgentKind::Agy | AgentKind::Codex => {
            // Wrap in bracketed paste so multi-line prompts are inserted atomically without early submit.
            let mut bytes = Vec::with_capacity(cleaned.len() + 16);
            bytes.extend_from_slice(b"\x1b[200~");
            bytes.extend_from_slice(cleaned.as_bytes());
            bytes.extend_from_slice(b"\x1b[201~");
            (bytes, true)
        }
        AgentKind::Fish => {
            if cleaned.contains('\n') {
                let mut bytes = Vec::with_capacity(cleaned.len() + 16);
                bytes.extend_from_slice(b"\x1b[200~");
                bytes.extend_from_slice(cleaned.as_bytes());
                bytes.extend_from_slice(b"\x1b[201~");
                (bytes, true)
            } else {
                let mut bytes = Vec::with_capacity(cleaned.len() + 1);
                bytes.extend_from_slice(cleaned.as_bytes());
                bytes.push(b'\r');
                (bytes, false)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bracketed_paste_wraps_tui_prompts() {
        let (bytes, needs_delay) = format_prompt_payload(AgentKind::Agy, "hola\r\nmundo\n");
        assert!(needs_delay);
        assert_eq!(bytes, b"\x1b[200~hola\nmundo\x1b[201~");
    }

    #[test]
    fn fish_single_line_sends_direct_enter() {
        let (bytes, needs_delay) = format_prompt_payload(AgentKind::Fish, "ls -la\n");
        assert!(!needs_delay);
        assert_eq!(bytes, b"ls -la\r");
    }

    #[test]
    fn build_command_maps_permission_flags() {
        let cwd = Path::new("/tmp");
        let agy_plan = build_command(AgentKind::Agy, PermissionMode::Plan, cwd, true);
        assert_eq!(agy_plan.get_argv(), &["agy", "--mode", "plan"]);

        let codex_auto = build_command(AgentKind::Codex, PermissionMode::Autonomous, cwd, false);
        assert_eq!(
            codex_auto.get_argv(),
            &["codex", "-s", "workspace-write", "-a", "never"]
        );
    }
}
