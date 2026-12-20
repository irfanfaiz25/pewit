//! The plan limits Codex writes into its own log (17H, D-126): each `token_count` event may carry `rate_limits` with a
//! `primary` and a `secondary` window (percent used, the window's length in minutes, and when it resets). Free plans
//! write `null` for both. Same rule as the other parsers: only these numbers are read, anything else gives `None`. Pure.

use serde::Deserialize;

use super::limits::{ClaudeLimits, LimitWindow};
use super::parse_time_ms;

#[derive(Deserialize)]
struct Line {
    timestamp: Option<String>,
    payload: Option<Payload>,
}

#[derive(Deserialize)]
struct Payload {
    #[serde(rename = "type")]
    kind: Option<String>,
    rate_limits: Option<RateLimits>,
}

#[derive(Deserialize)]
struct RateLimits {
    primary: Option<Window>,
    secondary: Option<Window>,
}

#[derive(Deserialize)]
struct Window {
    used_percent: Option<f64>,
    window_minutes: Option<f64>,
    /// Seconds since 1970 (newer Codex).
    resets_at: Option<f64>,
    /// Seconds from the event (older Codex).
    resets_in_seconds: Option<f64>,
}

fn window(raw: Option<Window>, at_ms: i64) -> Option<LimitWindow> {
    let raw = raw?;
    let percent = raw
        .used_percent
        .filter(|p| p.is_finite() && (0.0..=1000.0).contains(p))?;
    let resets_ms = match (raw.resets_at, raw.resets_in_seconds) {
        (Some(at), _) if at.is_finite() && (0.0..1e11).contains(&at) => (at * 1000.0) as i64,
        (_, Some(within)) if within.is_finite() && (0.0..1e9).contains(&within) => {
            at_ms.saturating_add((within * 1000.0) as i64)
        }
        _ => return None,
    };
    Some(LimitWindow {
        used_percent: percent,
        resets_at: resets_ms,
        window_minutes: raw
            .window_minutes
            .filter(|m| m.is_finite() && (1.0..=1e6).contains(m))
            .map(|m| m as i64),
    })
}

/// The windows on one log line, or `None` when it is not a `token_count` with at least one window.
pub fn parse_line(text: &str) -> Option<ClaudeLimits> {
    if !text.contains("rate_limits") {
        return None;
    }
    let line: Line = serde_json::from_str(text).ok()?;
    let at_ms = parse_time_ms(line.timestamp.as_deref()?)?;
    let payload = line.payload?;
    if payload.kind.as_deref() != Some("token_count") {
        return None;
    }
    let limits = payload.rate_limits?;
    let found = ClaudeLimits {
        five_hour: window(limits.primary, at_ms),
        seven_day: window(limits.secondary, at_ms),
        updated_at: at_ms,
    };
    (found.five_hour.is_some() || found.seven_day.is_some()).then_some(found)
}

/// The last windows in a piece of a log (its end), reading lines from the last one back.
pub fn last_in(text: &str) -> Option<ClaudeLimits> {
    text.lines().rev().find_map(parse_line)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NEW: &str = r#"{"timestamp":"2026-12-20T10:00:00.000Z","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{"primary":{"used_percent":12.5,"window_minutes":300,"resets_at":1797771600},"secondary":{"used_percent":40.0,"window_minutes":10080,"resets_at":1798200000}}}}"#;
    const OLD: &str = r#"{"timestamp":"2026-12-20T10:00:00.000Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":3,"window_minutes":43200,"resets_in_seconds":60},"secondary":null}}}"#;
    const FREE: &str = r#"{"timestamp":"2026-12-20T10:00:00.000Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"limit_id":"premium","primary":null,"secondary":null}}}"#;

    #[test]
    fn reads_both_windows_with_their_length_and_reset() {
        let limits = parse_line(NEW).unwrap();
        let primary = limits.five_hour.unwrap();
        assert_eq!(primary.used_percent, 12.5);
        assert_eq!(primary.window_minutes, Some(300));
        assert_eq!(primary.resets_at, 1_797_771_600_000);
        assert_eq!(limits.seven_day.unwrap().window_minutes, Some(10080));
        assert_eq!(
            limits.updated_at,
            parse_time_ms("2026-12-20T10:00:00.000Z").unwrap()
        );
    }

    #[test]
    fn an_older_log_says_how_long_until_the_reset() {
        let limits = parse_line(OLD).unwrap();
        let at = parse_time_ms("2026-12-20T10:00:00.000Z").unwrap();
        assert_eq!(limits.five_hour.unwrap().resets_at, at + 60_000);
        assert!(limits.seven_day.is_none());
    }

    #[test]
    fn a_free_plan_other_events_and_damage_give_nothing() {
        assert!(parse_line(FREE).is_none());
        assert!(parse_line("{").is_none());
        assert!(parse_line(r#"{"timestamp":"2026-12-20T10:00:00.000Z","payload":{"type":"task_started","rate_limits":{"primary":{"used_percent":1,"resets_at":1}}}}"#).is_none());
        let bad = NEW.replace("12.5", "-4");
        assert!(parse_line(&bad).unwrap().five_hour.is_none());
    }

    #[test]
    fn the_last_line_with_windows_wins() {
        let text = format!("{OLD}\n{NEW}\n{FREE}\nnot json\n");
        assert_eq!(
            last_in(&text).unwrap().five_hour.unwrap().used_percent,
            12.5
        );
        assert!(last_in("").is_none());
    }
}
