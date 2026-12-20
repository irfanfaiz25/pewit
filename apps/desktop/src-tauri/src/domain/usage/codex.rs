//! Reads one line of a Codex log (D-103): its `session_meta`, the start and end of a task, and the token total.
//! Same rule as the Claude parser: a struct with the wanted fields only, everything else skipped unread, and
//! `None` for anything damaged or of another kind. Codex logs on the author's install have no model name and
//! only a total of tokens, so that is all there is to take.

use serde::Deserialize;

use super::{CodexEvent, folder_of, parse_time_ms};

#[derive(Deserialize)]
struct Line {
    timestamp: Option<String>,
    #[serde(rename = "type")]
    kind: Option<String>,
    payload: Option<Payload>,
}

#[derive(Deserialize)]
struct Payload {
    #[serde(rename = "type")]
    kind: Option<String>,
    id: Option<String>,
    timestamp: Option<String>,
    cwd: Option<String>,
    originator: Option<String>,
    cli_version: Option<String>,
    info: Option<Info>,
}

#[derive(Deserialize)]
struct Info {
    total_token_usage: Option<Total>,
}

#[derive(Deserialize)]
struct Total {
    total_tokens: Option<f64>,
}

/// A faster path only: a line with none of these words cannot be one the reader wants.
pub fn worth_parsing(line: &str) -> bool {
    line.contains("session_meta")
        || line.contains("task_started")
        || line.contains("task_complete")
        || line.contains("token_count")
}

pub fn parse_line(bytes: &[u8]) -> Option<CodexEvent> {
    let text = std::str::from_utf8(bytes).ok()?;
    if !worth_parsing(text) {
        return None;
    }
    let line: Line = serde_json::from_str(text).ok()?;
    let at_ms = parse_time_ms(line.timestamp.as_deref()?)?;
    let payload = line.payload?;
    match (line.kind.as_deref()?, payload.kind.as_deref()) {
        ("session_meta", _) => Some(CodexEvent::Meta {
            session_id: payload.id.filter(|id| !id.is_empty())?,
            at_ms: payload
                .timestamp
                .as_deref()
                .and_then(parse_time_ms)
                .unwrap_or(at_ms),
            folder: folder_of(payload.cwd.as_deref().unwrap_or_default()),
            client: payload.originator.unwrap_or_default(),
            client_version: payload.cli_version.unwrap_or_default(),
        }),
        ("event_msg", Some("task_started")) => Some(CodexEvent::TurnStarted { at_ms }),
        ("event_msg", Some("task_complete")) => Some(CodexEvent::TurnCompleted { at_ms }),
        ("event_msg", Some("token_count")) => {
            let total = payload.info?.total_token_usage?.total_tokens?;
            if !total.is_finite() || !(0.0..=1e15).contains(&total) {
                return None;
            }
            Some(CodexEvent::Total {
                at_ms,
                total_tokens: total as i64,
            })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SESSION: &str = include_str!("../../../tests/fixtures/usage/codex-session.jsonl");
    const MARKER: &str = "FIXTURE TEXT THAT MUST NEVER BE READ";

    fn events() -> Vec<CodexEvent> {
        SESSION
            .lines()
            .filter_map(|line| parse_line(line.as_bytes()))
            .collect()
    }

    #[test]
    fn the_session_its_turns_and_its_total_are_read() {
        let all = events();
        assert_eq!(all.len(), 5);
        assert_eq!(
            all[0],
            CodexEvent::Meta {
                session_id: "11111111-1111-4111-8111-111111111111".into(),
                at_ms: parse_time_ms("2026-01-01T10:00:00.000Z").unwrap_or(-1),
                folder: "demo-app".into(),
                client: "Codex Fixture".into(),
                client_version: "0.0.0".into(),
            }
        );
        assert!(matches!(all[1], CodexEvent::TurnStarted { .. }));
        assert!(matches!(
            all[2],
            CodexEvent::Total {
                total_tokens: 4200,
                ..
            }
        ));
        assert!(matches!(all[3], CodexEvent::TurnCompleted { .. }));
        assert!(matches!(all[4], CodexEvent::TurnStarted { .. }));
    }

    #[test]
    fn messages_and_damaged_lines_give_nothing() {
        assert_eq!(parse_line(b"not json at all"), None);
        assert_eq!(parse_line(b"{}"), None);
        let reply = br#"{"timestamp":"2026-01-01T10:00:02.000Z","type":"response_item","payload":{"type":"message","role":"user"}}"#;
        assert_eq!(parse_line(reply), None);
    }

    #[test]
    fn a_token_count_without_a_total_gives_nothing() {
        let none = br#"{"timestamp":"2026-01-01T10:00:04.000Z","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":null}}"#;
        assert_eq!(parse_line(none), None);
        let negative = br#"{"timestamp":"2026-01-01T10:00:04.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":-4}}}}"#;
        assert_eq!(parse_line(negative), None);
    }

    #[test]
    fn nothing_a_person_wrote_survives_parsing() {
        assert!(SESSION.contains(MARKER), "the fixture must hold the marker");
        for event in events() {
            assert!(!format!("{event:?}").contains(MARKER));
        }
    }
}
