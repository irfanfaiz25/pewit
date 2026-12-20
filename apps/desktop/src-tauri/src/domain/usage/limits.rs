//! The rate limit windows Claude Code itself reports (D-120): how much of the 5 hour and 7 day allowance the person's
//! plan has used, and when each window resets. The numbers come from the small file that `pewit-mcp statusline`
//! writes; this only reads that file's text. Pure.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// One window.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LimitWindow {
    /// 0 to 100 (it can pass 100 on a bad day; the page clamps the ring).
    pub used_percent: f64,
    /// When the window resets, in milliseconds.
    #[ts(type = "number")]
    pub resets_at: i64,
    /// How long the window is, in minutes, when the agent says so (Codex: 300, 10080, 43200). `None` for Claude,
    /// whose windows are always 5 hours and 7 days.
    #[ts(type = "number | null")]
    pub window_minutes: Option<i64>,
}

/// What Claude Code last said about the person's limits.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ClaudeLimits {
    pub five_hour: Option<LimitWindow>,
    pub seven_day: Option<LimitWindow>,
    /// When Claude Code said it, in milliseconds.
    #[ts(type = "number")]
    pub updated_at: i64,
}

#[derive(Deserialize)]
struct RawWindow {
    #[serde(rename = "usedPercent")]
    used_percent: Option<f64>,
    #[serde(rename = "resetsAt")]
    resets_at: Option<f64>,
}

#[derive(Deserialize)]
struct Raw {
    v: Option<u32>,
    #[serde(rename = "updatedAt")]
    updated_at: Option<f64>,
    #[serde(rename = "fiveHour")]
    five_hour: Option<RawWindow>,
    #[serde(rename = "sevenDay")]
    seven_day: Option<RawWindow>,
}

fn window(raw: Option<RawWindow>) -> Option<LimitWindow> {
    let raw = raw?;
    let percent = raw.used_percent?;
    let resets = raw.resets_at?;
    if !(percent.is_finite() && (0.0..=1000.0).contains(&percent)) {
        return None;
    }
    if !(resets.is_finite() && (0.0..=1e11).contains(&resets)) {
        return None;
    }
    Some(LimitWindow {
        used_percent: percent,
        resets_at: (resets as i64).saturating_mul(1000),
        window_minutes: None,
    })
}

/// Reads the file's text. Anything damaged, of another version or without a window gives `None`.
pub fn parse(text: &str) -> Option<ClaudeLimits> {
    let raw: Raw = serde_json::from_str(text).ok()?;
    if raw.v != Some(1) {
        return None;
    }
    let updated = raw
        .updated_at
        .filter(|at| at.is_finite() && *at >= 0.0 && *at < 1e15)?;
    let limits = ClaudeLimits {
        five_hour: window(raw.five_hour),
        seven_day: window(raw.seven_day),
        updated_at: updated as i64,
    };
    (limits.five_hour.is_some() || limits.seven_day.is_some()).then_some(limits)
}

/// What is still true at `now`: a window that has reset is dropped (its percent belongs to the window before), and
/// nothing is left when both are gone. Claude Code does the same.
pub fn live(limits: ClaudeLimits, now: i64) -> Option<ClaudeLimits> {
    let keep = |window: Option<LimitWindow>| window.filter(|w| w.resets_at > now);
    let kept = ClaudeLimits {
        five_hour: keep(limits.five_hour),
        seven_day: keep(limits.seven_day),
        updated_at: limits.updated_at,
    };
    (kept.five_hour.is_some() || kept.seven_day.is_some()).then_some(kept)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FILE: &str = r#"{"v":1,"updatedAt":1000,"fiveHour":{"usedPercent":1.0,"resetsAt":1797754800},
        "sevenDay":{"usedPercent":31.5,"resetsAt":1797976800}}"#;

    #[test]
    fn reads_both_windows_with_times_in_milliseconds() {
        let limits = parse(FILE).unwrap();
        assert_eq!(limits.updated_at, 1000);
        assert_eq!(limits.five_hour.unwrap().resets_at, 1_797_754_800_000);
        assert_eq!(limits.seven_day.unwrap().used_percent, 31.5);
    }

    #[test]
    fn a_damaged_other_version_or_empty_file_gives_nothing() {
        assert!(parse("").is_none());
        assert!(parse("{").is_none());
        assert!(
            parse(r#"{"v":2,"updatedAt":1,"fiveHour":{"usedPercent":1,"resetsAt":1}}"#).is_none()
        );
        assert!(parse(r#"{"v":1,"updatedAt":1,"fiveHour":null,"sevenDay":null}"#).is_none());
        assert!(parse(r#"{"v":1,"fiveHour":{"usedPercent":1,"resetsAt":1}}"#).is_none());
    }

    #[test]
    fn absurd_numbers_drop_their_window_only() {
        let text = r#"{"v":1,"updatedAt":1,"fiveHour":{"usedPercent":-1,"resetsAt":5},
            "sevenDay":{"usedPercent":10,"resetsAt":5}}"#;
        let limits = parse(text).unwrap();
        assert!(limits.five_hour.is_none());
        assert!(limits.seven_day.is_some());
    }

    #[test]
    fn a_window_that_has_reset_is_dropped_and_nothing_is_left_when_both_are() {
        let limits = parse(FILE).unwrap();
        let mid = live(limits, 1_797_800_000_000).unwrap();
        assert!(mid.five_hour.is_none(), "the 5 hour window reset");
        assert!(mid.seven_day.is_some());
        assert!(live(limits, 1_797_976_800_001).is_none());
        assert!(live(limits, 0).unwrap().five_hour.is_some());
    }
}
