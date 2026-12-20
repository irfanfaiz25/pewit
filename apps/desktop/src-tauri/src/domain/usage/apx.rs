//! What APX Terminal knows about Claude limits (D-124). APX runs Claude Code headless (`claude -p`), where Claude
//! Code never runs a status line, so `pewit-mcp statusline` hears nothing from those sessions. APX itself keeps the
//! limits each answer carried, per account, in its own `config.json`. This reads that text, keeps only the two windows
//! of each Claude account, Codex's windows and the names of APX's Claude Code profiles, and drops everything else. Pure.
//!
//! The format is APX's own and can change without notice: anything unexpected gives nothing, never an error.

use std::collections::HashMap;

use serde_json::Value;

use super::limits::{ClaudeLimits, LimitWindow};

/// The key APX uses for the account of the usual Claude config folder.
const MAIN: &str = "claude";
/// The key APX uses for Codex (`~/.codex`).
const CODEX: &str = "codex";
/// The prefix of a profile's key: `claude@<profile id>`.
const PROFILE_PREFIX: &str = "claude@";

/// Claude limits and profile names read from APX.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ApxClaude {
    /// The usual account (`~/.claude`).
    pub main: Option<ClaudeLimits>,
    /// Each profile's account, by APX profile id (`p-…`).
    pub profiles: HashMap<String, ClaudeLimits>,
    /// The names APX shows for its Claude Code profiles, by id.
    pub names: HashMap<String, String>,
    /// Codex's windows, as APX heard them (`primary` in the first slot, `secondary` in the second).
    pub codex: Option<ClaudeLimits>,
}

impl ApxClaude {
    /// The limits of the account behind `config_dir`: a profile when the folder is one of APX's, else nothing.
    pub fn for_config_dir(&self, config_dir: &str) -> Option<ClaudeLimits> {
        self.profiles.get(profile_id(config_dir)?).copied()
    }
}

/// The APX profile id of a Claude config folder, `…/APX Terminal/ai-profiles/<id>/claude`, else `None`.
pub fn profile_id(config_dir: &str) -> Option<&str> {
    let rest = config_dir.trim_end_matches('/').strip_suffix("/claude")?;
    let (parent, id) = rest.rsplit_once('/')?;
    (parent.ends_with("/APX Terminal/ai-profiles") && valid_id(id)).then_some(id)
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn number(value: Option<&Value>) -> Option<f64> {
    value.and_then(Value::as_f64).filter(|n| n.is_finite())
}

/// One window. APX keeps `utilization` as a share (0 to 1) and `resetsAt` in milliseconds.
fn window(value: Option<&Value>) -> Option<LimitWindow> {
    let value = value?;
    let share = number(value.get("utilization")).filter(|s| (0.0..=10.0).contains(s))?;
    let resets = number(value.get("resetsAt")).filter(|r| (0.0..1e15).contains(r))?;
    Some(LimitWindow {
        used_percent: share * 100.0,
        resets_at: resets as i64,
        window_minutes: None,
    })
}

/// One Codex window. APX keeps `usedPercent` (0 to 100), `windowMinutes` and `resetsAt` in milliseconds.
fn codex_window(value: Option<&Value>) -> Option<LimitWindow> {
    let value = value?;
    let percent = number(value.get("usedPercent")).filter(|p| (0.0..=1000.0).contains(p))?;
    let resets = number(value.get("resetsAt")).filter(|r| (0.0..1e15).contains(r))?;
    let minutes = number(value.get("windowMinutes"))
        .filter(|m| (1.0..=1e6).contains(m))
        .map(|m| m as i64);
    Some(LimitWindow {
        used_percent: percent,
        resets_at: resets as i64,
        window_minutes: minutes,
    })
}

fn codex_account(value: &Value) -> Option<ClaudeLimits> {
    let updated = number(value.get("updatedAt")).filter(|u| (0.0..1e15).contains(u))?;
    let limits = ClaudeLimits {
        five_hour: codex_window(value.get("primary")),
        seven_day: codex_window(value.get("secondary")),
        updated_at: updated as i64,
    };
    (limits.five_hour.is_some() || limits.seven_day.is_some()).then_some(limits)
}

fn account(value: &Value) -> Option<ClaudeLimits> {
    let updated = number(value.get("updatedAt")).filter(|u| (0.0..1e15).contains(u))?;
    let limits = ClaudeLimits {
        five_hour: window(value.get("fiveHour")),
        seven_day: window(value.get("sevenDay")),
        updated_at: updated as i64,
    };
    (limits.five_hour.is_some() || limits.seven_day.is_some()).then_some(limits)
}

/// A profile name, trimmed of APX's `Claude Code - ` prefix and cut to `max` characters.
fn short_name(name: &str, max: usize) -> Option<String> {
    let name = name.trim();
    let name = name.strip_prefix("Claude Code - ").unwrap_or(name).trim();
    let clean: String = name.chars().filter(|c| !c.is_control()).take(max).collect();
    let clean = clean.trim().to_string();
    (!clean.is_empty()).then_some(clean)
}

/// Reads APX's `config.json` text. `max_name` is the longest name kept.
pub fn parse(text: &str, max_name: usize) -> ApxClaude {
    let Ok(root) = serde_json::from_str::<Value>(text) else {
        return ApxClaude::default();
    };
    let mut out = ApxClaude::default();
    if let Some(limits) = root.get("awLimits").and_then(Value::as_object) {
        for (key, value) in limits {
            if key == MAIN {
                out.main = account(value);
            } else if key == CODEX {
                out.codex = codex_account(value);
            } else if let Some(id) = key.strip_prefix(PROFILE_PREFIX)
                && valid_id(id)
                && let Some(found) = account(value)
            {
                out.profiles.insert(id.to_string(), found);
            }
        }
    }
    if let Some(profiles) = root.get("aiProfiles").and_then(Value::as_array) {
        for profile in profiles {
            let kind = profile.get("kind").and_then(Value::as_str);
            let id = profile.get("id").and_then(Value::as_str);
            let name = profile.get("name").and_then(Value::as_str);
            if let (Some("account"), Some(id), Some(name)) = (kind, id, name)
                && valid_id(id)
                && let Some(name) = short_name(name, max_name)
            {
                out.names.insert(id.to_string(), name);
            }
        }
    }
    out
}

/// Of two reports about the same account, the newer one. Each reporter only hears its own sessions (Claude Code's
/// status line hears the terminal, APX hears its chats), so the newest is the truest.
pub fn newest(a: Option<ClaudeLimits>, b: Option<ClaudeLimits>) -> Option<ClaudeLimits> {
    match (a, b) {
        (Some(a), Some(b)) => Some(if b.updated_at > a.updated_at { b } else { a }),
        (a, b) => a.or(b),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CONFIG: &str = r#"{
        "awLimits": {
            "claude": {"status":"allowed","fiveHour":{"utilization":0.27,"resetsAt":1797754800000},
                "sevenDay":{"utilization":0.33,"resetsAt":1797976800000},"updatedAt":1797749194415},
            "codex": {"primary":{"usedPercent":3,"windowMinutes":43200,"resetsAt":1796453990000},"secondary":null,
                "plan":"free","updatedAt":1793931520101.02},
            "claude@p-fb1cc4eb6b": {"fiveHour":{"utilization":0.99,"resetsAt":1797754800000},
                "sevenDay":{"utilization":0.38,"resetsAt":1798149600000},"updatedAt":1797749000000.5},
            "claude@../etc": {"fiveHour":{"utilization":0.5,"resetsAt":1},"updatedAt":1},
            "claude@p-broken": {"fiveHour":{"utilization":"high"},"updatedAt":1}
        },
        "aiProfiles": [
            {"id":"p-openai","kind":"key","name":"OpenAI","keyRef":"secret"},
            {"id":"p-fb1cc4eb6b","kind":"account","name":"Claude Code - AIF (pro)"},
            {"id":"p-026ba4cc76","kind":"account","name":"  IT 2 "}
        ],
        "hosts": [{"password":"never read"}]
    }"#;

    #[test]
    fn reads_each_claude_account_as_percent_and_skips_codex_and_bad_entries() {
        let apx = parse(CONFIG, 24);
        let main = apx.main.unwrap();
        assert!((main.five_hour.unwrap().used_percent - 27.0).abs() < 1e-9);
        assert_eq!(main.seven_day.unwrap().resets_at, 1_797_976_800_000);
        assert_eq!(main.updated_at, 1_797_749_194_415);
        assert_eq!(
            apx.profiles.len(),
            1,
            "codex, a bad id and a broken entry are dropped"
        );
        let codex = apx.codex.unwrap();
        let primary = codex.five_hour.unwrap();
        assert_eq!(primary.used_percent, 3.0);
        assert_eq!(primary.window_minutes, Some(43200));
        assert!(codex.seven_day.is_none());
        let aif = apx.profiles["p-fb1cc4eb6b"];
        assert!((aif.five_hour.unwrap().used_percent - 99.0).abs() < 1e-9);
    }

    #[test]
    fn keeps_only_claude_code_profile_names_without_apx_prefix() {
        let apx = parse(CONFIG, 24);
        assert_eq!(apx.names.len(), 2);
        assert_eq!(apx.names["p-fb1cc4eb6b"], "AIF (pro)");
        assert_eq!(apx.names["p-026ba4cc76"], "IT 2");
        assert_eq!(parse(CONFIG, 3).names["p-fb1cc4eb6b"], "AIF");
    }

    #[test]
    fn damaged_or_unexpected_text_gives_nothing() {
        assert_eq!(parse("", 24), ApxClaude::default());
        assert_eq!(parse("[1,2]", 24), ApxClaude::default());
        assert_eq!(
            parse(r#"{"awLimits":5,"aiProfiles":{}}"#, 24),
            ApxClaude::default()
        );
        let no_time = r#"{"awLimits":{"claude":{"fiveHour":{"utilization":0.1,"resetsAt":5}}}}"#;
        assert!(parse(no_time, 24).main.is_none());
    }

    #[test]
    fn finds_the_profile_of_an_apx_config_folder_only() {
        let base = "/Users/me/Library/Application Support/APX Terminal/ai-profiles";
        assert_eq!(
            profile_id(&format!("{base}/p-fb1cc4eb6b/claude")),
            Some("p-fb1cc4eb6b")
        );
        assert_eq!(
            profile_id(&format!("{base}/p-fb1cc4eb6b/claude/")),
            Some("p-fb1cc4eb6b")
        );
        assert_eq!(profile_id("/Users/me/.claude"), None);
        assert_eq!(profile_id("/Users/me/other/p-1/claude"), None);
        let apx = parse(CONFIG, 24);
        assert!(
            apx.for_config_dir(&format!("{base}/p-fb1cc4eb6b/claude"))
                .is_some()
        );
        assert!(
            apx.for_config_dir(&format!("{base}/p-026ba4cc76/claude"))
                .is_none()
        );
    }

    #[test]
    fn the_newer_report_wins() {
        let at = |updated_at| ClaudeLimits {
            five_hour: None,
            seven_day: Some(LimitWindow {
                used_percent: 1.0,
                resets_at: 9,
                window_minutes: None,
            }),
            updated_at,
        };
        assert_eq!(newest(Some(at(1)), Some(at(2))).unwrap().updated_at, 2);
        assert_eq!(newest(Some(at(3)), Some(at(2))).unwrap().updated_at, 3);
        assert_eq!(newest(None, Some(at(2))).unwrap().updated_at, 2);
        assert!(newest(None, None).is_none());
    }
}
