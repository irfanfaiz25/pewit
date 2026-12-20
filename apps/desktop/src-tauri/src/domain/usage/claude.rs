//! Reads one line of a Claude Code log (D-103). Only the fields below are ever looked at: the line is read into a
//! struct that has nothing for the person's words, a reply or a tool's output, and serde skips the rest unread.
//! A line that is damaged, of another kind, or without what it needs gives `None`, never an error.

use serde::Deserialize;

use super::{ClaudeEvent, Counters, MessageUsage, SessionTotals, Stop, folder_of, parse_time_ms};

#[derive(Deserialize)]
struct Line {
    #[serde(rename = "type")]
    kind: Option<String>,
    #[serde(rename = "sessionId")]
    session_id: Option<String>,
    cwd: Option<String>,
    timestamp: Option<String>,
    #[serde(rename = "isSidechain")]
    sidechain: Option<bool>,
    entrypoint: Option<String>,
    version: Option<String>,
    message: Option<Message>,
    #[serde(rename = "thinkingDurationMs")]
    thinking_ms: Option<f64>,
    #[serde(rename = "totalCostUSD")]
    total_cost: Option<f64>,
    #[serde(rename = "totalLinesAdded")]
    lines_added: Option<f64>,
    #[serde(rename = "totalLinesRemoved")]
    lines_removed: Option<f64>,
    #[serde(rename = "totalAPIDuration")]
    api_ms: Option<f64>,
    #[serde(rename = "totalToolDuration")]
    tool_ms: Option<f64>,
}

#[derive(Deserialize)]
struct Message {
    id: Option<String>,
    model: Option<String>,
    stop_reason: Option<String>,
    usage: Option<Usage>,
}

#[derive(Deserialize)]
struct Usage {
    input_tokens: Option<f64>,
    output_tokens: Option<f64>,
    cache_read_input_tokens: Option<f64>,
    cache_creation_input_tokens: Option<f64>,
    cache_creation: Option<CacheCreation>,
    output_tokens_details: Option<OutputDetails>,
    server_tool_use: Option<ServerToolUse>,
}

#[derive(Deserialize)]
struct CacheCreation {
    ephemeral_1h_input_tokens: Option<f64>,
}

#[derive(Deserialize)]
struct OutputDetails {
    thinking_tokens: Option<f64>,
}

#[derive(Deserialize)]
struct ServerToolUse {
    web_search_requests: Option<f64>,
    web_fetch_requests: Option<f64>,
}

/// A count from the log: a whole number, never negative, and not absurd. Anything else is 0.
fn count(value: Option<f64>) -> i64 {
    match value {
        Some(number) if number.is_finite() && (0.0..=1e15).contains(&number) => number as i64,
        _ => 0,
    }
}

fn optional_count(value: Option<f64>) -> Option<i64> {
    value
        .filter(|number| number.is_finite() && (0.0..=1e15).contains(number))
        .map(|number| number as i64)
}

/// What a line's `type` and spelling let the reader skip before parsing: a line with neither word cannot be
/// one it wants. A faster path only; the parse decides.
pub fn worth_parsing(line: &str) -> bool {
    line.contains("assistant") || line.contains("cost-state") || line.contains("\"type\":\"user\"")
}

pub fn parse_line(bytes: &[u8]) -> Option<ClaudeEvent> {
    let text = std::str::from_utf8(bytes).ok()?;
    if !worth_parsing(text) {
        return None;
    }
    let line: Line = serde_json::from_str(text).ok()?;
    let session_id = line.session_id.filter(|id| !id.is_empty())?;
    match line.kind.as_deref()? {
        "assistant" => {
            let message = line.message?;
            let usage = message.usage?;
            let at_ms = parse_time_ms(line.timestamp.as_deref()?)?;
            let message_id = message.id.filter(|id| !id.is_empty())?;
            let cache_write = count(usage.cache_creation_input_tokens);
            let counters = Counters {
                messages: 1,
                turns: i64::from(message.stop_reason.as_deref() == Some("end_turn")),
                tool_steps: i64::from(message.stop_reason.as_deref() == Some("tool_use")),
                sub_agent_messages: i64::from(line.sidechain == Some(true)),
                input_tokens: count(usage.input_tokens),
                output_tokens: count(usage.output_tokens),
                cache_read_tokens: count(usage.cache_read_input_tokens),
                cache_write_tokens: cache_write,
                cache_write_1h_tokens: count(
                    usage
                        .cache_creation
                        .and_then(|split| split.ephemeral_1h_input_tokens),
                )
                .min(cache_write),
                thinking_tokens: count(
                    usage
                        .output_tokens_details
                        .and_then(|details| details.thinking_tokens),
                ),
                other_tokens: 0,
                web_searches: usage
                    .server_tool_use
                    .as_ref()
                    .map_or(0, |tool| count(tool.web_search_requests)),
                web_fetches: usage
                    .server_tool_use
                    .as_ref()
                    .map_or(0, |tool| count(tool.web_fetch_requests)),
                thinking_ms: count(line.thinking_ms),
            };
            Some(ClaudeEvent::Message(MessageUsage {
                session_id,
                message_id,
                model: message.model.unwrap_or_default(),
                at_ms,
                folder: folder_of(line.cwd.as_deref().unwrap_or_default()),
                sidechain: line.sidechain == Some(true),
                client: line.entrypoint.unwrap_or_default(),
                client_version: line.version.unwrap_or_default(),
                stop: match message.stop_reason.as_deref() {
                    Some("end_turn") => Stop::EndTurn,
                    Some("tool_use") => Stop::ToolUse,
                    _ => Stop::Other,
                },
                counters,
            }))
        }
        "cost-state" => Some(ClaudeEvent::Totals(SessionTotals {
            session_id,
            cost_usd: line
                .total_cost
                .filter(|cost| cost.is_finite() && *cost >= 0.0 && *cost < 1e9),
            lines_added: optional_count(line.lines_added),
            lines_removed: optional_count(line.lines_removed),
            api_ms: optional_count(line.api_ms),
            tool_ms: optional_count(line.tool_ms),
        })),
        "user" => Some(ClaudeEvent::Prompt {
            session_id,
            at_ms: parse_time_ms(line.timestamp.as_deref()?)?,
            folder: folder_of(line.cwd.as_deref().unwrap_or_default()),
        }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SESSION: &str = include_str!("../../../tests/fixtures/usage/claude-session.jsonl");
    const SUBAGENT: &str = include_str!("../../../tests/fixtures/usage/claude-subagent.jsonl");
    const MARKER: &str = "FIXTURE TEXT THAT MUST NEVER BE READ";

    fn events(text: &str) -> Vec<ClaudeEvent> {
        text.lines()
            .filter_map(|line| parse_line(line.as_bytes()))
            .collect()
    }

    fn messages(text: &str) -> Vec<MessageUsage> {
        events(text)
            .into_iter()
            .filter_map(|event| match event {
                ClaudeEvent::Message(message) => Some(message),
                ClaudeEvent::Totals(_) | ClaudeEvent::Prompt { .. } => None,
            })
            .collect()
    }

    #[test]
    fn a_message_is_read_with_its_usage_model_time_and_folder() {
        let first = &messages(SESSION)[0];
        assert_eq!(first.message_id, "msg_A");
        assert_eq!(first.model, "claude-fixture-large");
        assert_eq!(first.folder, "demo-app");
        assert_eq!(first.session_id, "00000000-0000-4000-8000-000000000001");
        assert_eq!(
            first.at_ms,
            parse_time_ms("2026-01-01T09:00:05.000Z").unwrap_or(-1)
        );
        assert!(!first.sidechain);
        assert_eq!(first.stop, Stop::ToolUse);
        let c = first.counters;
        assert_eq!(
            (
                c.input_tokens,
                c.output_tokens,
                c.cache_read_tokens,
                c.cache_write_tokens
            ),
            (3, 120, 20_000, 1_000)
        );
        assert_eq!((c.cache_write_1h_tokens, c.thinking_tokens), (1_000, 10));
        assert_eq!((c.messages, c.turns, c.tool_steps), (1, 0, 1));
    }

    #[test]
    fn the_lines_of_other_kinds_and_the_damaged_one_give_nothing() {
        // 2 lines of msg_A, msg_B, msg_C, the cost-state line, and the 2 user lines (prompts): the rest is skipped.
        assert_eq!(events(SESSION).len(), 7);
        assert_eq!(parse_line(b"this line is damaged"), None);
        assert_eq!(parse_line(b""), None);
        assert_eq!(parse_line(&[0xff, 0xfe, b'a']), None);
        assert_eq!(parse_line(b"{}"), None);
    }

    #[test]
    fn an_assistant_line_without_usage_gives_nothing() {
        let last = SESSION.lines().last().unwrap_or_default();
        assert!(last.contains("msg_D"));
        assert_eq!(parse_line(last.as_bytes()), None);
    }

    #[test]
    fn an_end_of_turn_counts_as_a_turn_and_an_unknown_stop_as_neither() {
        let all = messages(SESSION);
        let b = all.iter().find(|m| m.message_id == "msg_B");
        assert_eq!(
            b.map(|m| (m.counters.turns, m.counters.tool_steps)),
            Some((1, 0))
        );
        assert_eq!(b.map(|m| m.stop), Some(Stop::EndTurn));
    }

    #[test]
    fn a_sub_agent_message_is_marked_and_keeps_the_parents_session() {
        let sub = messages(SUBAGENT);
        assert_eq!(sub.len(), 1);
        assert!(sub[0].sidechain);
        assert_eq!(sub[0].counters.sub_agent_messages, 1);
        assert_eq!(sub[0].session_id, "00000000-0000-4000-8000-000000000001");
        assert_eq!(sub[0].counters.cache_read_tokens, 5_000);
    }

    #[test]
    fn what_claude_reports_for_the_session_is_read_as_totals() {
        let totals = events(SESSION).into_iter().find_map(|event| match event {
            ClaudeEvent::Totals(totals) => Some(totals),
            ClaudeEvent::Message(_) | ClaudeEvent::Prompt { .. } => None,
        });
        let totals = totals.unwrap_or_else(|| SessionTotals {
            session_id: String::new(),
            cost_usd: None,
            lines_added: None,
            lines_removed: None,
            api_ms: None,
            tool_ms: None,
        });
        assert_eq!(totals.cost_usd, Some(0.5));
        assert_eq!(totals.lines_added, None);
    }

    #[test]
    fn nothing_a_person_wrote_survives_parsing() {
        for text in [SESSION, SUBAGENT] {
            assert!(text.contains(MARKER), "the fixture must hold the marker");
            for event in events(text) {
                assert!(
                    !format!("{event:?}").contains(MARKER),
                    "text from a log reached a record"
                );
            }
        }
    }

    #[test]
    fn absurd_numbers_become_zero() {
        let line = br#"{"type":"assistant","sessionId":"s","timestamp":"2026-01-01T00:00:00Z","message":{"id":"m","model":"x","usage":{"input_tokens":-5,"output_tokens":1e30,"cache_read_input_tokens":2.5}}}"#;
        let counters = match parse_line(line) {
            Some(ClaudeEvent::Message(message)) => message.counters,
            _ => Counters::default(),
        };
        assert_eq!(counters.messages, 1, "the line is read");
        assert_eq!(counters.input_tokens, 0);
        assert_eq!(counters.output_tokens, 0);
        assert_eq!(counters.cache_read_tokens, 2);
    }

    #[test]
    fn a_prompt_line_gives_only_its_session_time_and_folder() {
        let line = format!(
            "{{\"type\":\"user\",\"sessionId\":\"s\",\"cwd\":\"/a/b/app\",\"timestamp\":\"2026-01-01T09:00:00.000Z\",\"message\":{{\"role\":\"user\",\"content\":\"{MARKER}\"}}}}"
        );
        let event = parse_line(line.as_bytes()).unwrap();
        assert_eq!(
            event,
            ClaudeEvent::Prompt {
                session_id: "s".into(),
                at_ms: parse_time_ms("2026-01-01T09:00:00.000Z").unwrap_or(-1),
                folder: "app".into(),
            }
        );
        assert!(!format!("{event:?}").contains(MARKER));
    }

    #[test]
    fn a_user_line_without_a_session_or_time_is_skipped() {
        assert!(parse_line(br#"{"type":"user","timestamp":"2026-01-01T09:00:00.000Z"}"#).is_none());
        assert!(parse_line(br#"{"type":"user","sessionId":"s"}"#).is_none());
    }
}
