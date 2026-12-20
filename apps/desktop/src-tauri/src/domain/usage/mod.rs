//! What the usage reader knows about an agent's work (Phase 17, D-103): the records it takes from the
//! logs, and how they add up. Pure: no files, no SQL. The parsers read a whitelist of fields only, so what the
//! person wrote and what a tool returned never becomes a value here.

pub mod apx;
pub mod claude;
pub mod claude_link;
pub mod codex;
pub mod codex_limits;
mod fold;
pub mod limits;
pub mod sources;
pub mod state;
pub mod summary;

pub use fold::{Batch, BucketKey, CodexState, SessionDelta, SessionKey};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Length of a bucket of the stored aggregates, in milliseconds (15 minutes). Fine enough for a rolling
/// 5 hour window, coarse enough that a year of use is a few tens of thousands of rows.
pub const BUCKET_MS: i64 = 15 * 60 * 1000;

/// A line longer than this is skipped, not parsed (the longest seen in a real history was 2 MB).
pub const MAX_LINE_BYTES: usize = 16 * 1024 * 1024;

/// Whose log a record comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Provider {
    Claude,
    Codex,
}

impl Provider {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "claude" => Some(Self::Claude),
            "codex" => Some(Self::Codex),
            _ => None,
        }
    }
}

/// How an assistant message ended: `ToolUse` means the turn goes on, `EndTurn` that it is over.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    EndTurn,
    ToolUse,
    Other,
}

impl Stop {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::EndTurn => "end_turn",
            Self::ToolUse => "tool_use",
            Self::Other => "other",
        }
    }
}

/// Counts that add up. Every field is a plain sum over messages, so two batches add and a bucket is a sum of them.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Counters {
    /// API messages (assistant lines, repeats of one message counted once).
    #[ts(type = "number")]
    pub messages: i64,
    /// Turns that ended (`end_turn`), for Claude; tasks completed, for Codex.
    #[ts(type = "number")]
    pub turns: i64,
    /// Messages that ended in a tool call: the steps an agent took inside its turns.
    #[ts(type = "number")]
    pub tool_steps: i64,
    /// Messages written by a sub-agent.
    #[ts(type = "number")]
    pub sub_agent_messages: i64,
    #[ts(type = "number")]
    pub input_tokens: i64,
    #[ts(type = "number")]
    pub output_tokens: i64,
    #[ts(type = "number")]
    pub cache_read_tokens: i64,
    /// Tokens written to the prompt cache (both lifetimes).
    #[ts(type = "number")]
    pub cache_write_tokens: i64,
    /// Of `cache_write_tokens`, the ones kept for an hour.
    #[ts(type = "number")]
    pub cache_write_1h_tokens: i64,
    /// Of `output_tokens`, the ones spent thinking.
    #[ts(type = "number")]
    pub thinking_tokens: i64,
    /// Tokens a log only gives as one total (Codex): not split into input and output.
    #[ts(type = "number")]
    pub other_tokens: i64,
    #[ts(type = "number")]
    pub web_searches: i64,
    #[ts(type = "number")]
    pub web_fetches: i64,
    /// Time the model spent thinking, in milliseconds.
    #[ts(type = "number")]
    pub thinking_ms: i64,
}

impl Counters {
    pub fn add(&mut self, other: &Self) {
        self.messages += other.messages;
        self.turns += other.turns;
        self.tool_steps += other.tool_steps;
        self.sub_agent_messages += other.sub_agent_messages;
        self.input_tokens += other.input_tokens;
        self.output_tokens += other.output_tokens;
        self.cache_read_tokens += other.cache_read_tokens;
        self.cache_write_tokens += other.cache_write_tokens;
        self.cache_write_1h_tokens += other.cache_write_1h_tokens;
        self.thinking_tokens += other.thinking_tokens;
        self.other_tokens += other.other_tokens;
        self.web_searches += other.web_searches;
        self.web_fetches += other.web_fetches;
        self.thinking_ms += other.thinking_ms;
    }

    /// What a budget counts (D-103): input, output and cache writes, plus a total that cannot be split. Cache reads
    /// are left out: they were 97% of the tokens in a real history and cost a fraction.
    pub fn budget_tokens(&self) -> i64 {
        self.input_tokens + self.output_tokens + self.cache_write_tokens + self.other_tokens
    }
}

/// One assistant message with its usage, from a Claude Code log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MessageUsage {
    pub session_id: String,
    /// The API message's id: one message is written as several lines, and counts once.
    pub message_id: String,
    pub model: String,
    pub at_ms: i64,
    /// The last component of the working folder; empty when the line has none.
    pub folder: String,
    pub sidechain: bool,
    /// Which Claude Code front end wrote it (`cli`, `sdk`, ...), when the line says.
    pub client: String,
    pub client_version: String,
    pub stop: Stop,
    pub counters: Counters,
}

/// What Claude Code itself reports for a session so far (its running total). Later ones replace earlier ones.
#[derive(Debug, Clone, PartialEq)]
pub struct SessionTotals {
    pub session_id: String,
    pub cost_usd: Option<f64>,
    pub lines_added: Option<i64>,
    pub lines_removed: Option<i64>,
    pub api_ms: Option<i64>,
    pub tool_ms: Option<i64>,
}

/// One thing a Claude log line told us.
#[derive(Debug, Clone, PartialEq)]
pub enum ClaudeEvent {
    Message(MessageUsage),
    Totals(SessionTotals),
    /// The person's prompt or a tool's answer reached the model: it now has to reply (17C). Carries no text.
    Prompt {
        session_id: String,
        at_ms: i64,
        folder: String,
    },
}

/// One thing a Codex log line told us. Codex lines other than `session_meta` do not carry the session, so the
/// reader knows it from the file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CodexEvent {
    Meta {
        session_id: String,
        at_ms: i64,
        folder: String,
        client: String,
        client_version: String,
    },
    TurnStarted {
        at_ms: i64,
    },
    TurnCompleted {
        at_ms: i64,
    },
    /// The session's running total of tokens.
    Total {
        at_ms: i64,
        total_tokens: i64,
    },
}

/// The last component of a path, which is all that is kept of a working folder (D-103): `/Users/a/work/pewit` is
/// `pewit`. A path with nothing in it gives an empty string. A name that is too long is cut.
pub fn folder_of(cwd: &str) -> String {
    let name = cwd
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or_default()
        .trim();
    name.chars().take(120).collect()
}

/// The start of the bucket a moment falls in.
pub fn bucket_of(at_ms: i64) -> i64 {
    at_ms - at_ms.rem_euclid(BUCKET_MS)
}

/// Milliseconds since the epoch from an ISO 8601 time (`2026-01-01T09:00:05.000Z`); `None` for anything else.
pub fn parse_time_ms(text: &str) -> Option<i64> {
    text.parse::<jiff::Timestamp>()
        .ok()
        .map(|time| time.as_millisecond())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_only_its_last_name() {
        assert_eq!(folder_of("/Users/example/projects/demo-app"), "demo-app");
        assert_eq!(folder_of("/Users/example/projects/demo-app/"), "demo-app");
        assert_eq!(folder_of("demo"), "demo");
        assert_eq!(folder_of(""), "");
        assert_eq!(folder_of("/"), "");
        assert_eq!(folder_of(&format!("/a/{}", "x".repeat(500))).len(), 120);
    }

    #[test]
    fn a_moment_falls_in_the_bucket_that_starts_at_or_before_it() {
        assert_eq!(bucket_of(0), 0);
        assert_eq!(bucket_of(BUCKET_MS - 1), 0);
        assert_eq!(bucket_of(BUCKET_MS), BUCKET_MS);
        assert_eq!(bucket_of(-1), -BUCKET_MS);
    }

    #[test]
    fn times_are_read_from_iso_text_only() {
        assert_eq!(parse_time_ms("1970-01-01T00:00:01.500Z"), Some(1500));
        assert_eq!(
            parse_time_ms("2026-01-01T09:00:05Z"),
            Some(1_767_258_005_000)
        );
        assert_eq!(parse_time_ms("yesterday"), None);
        assert_eq!(parse_time_ms(""), None);
    }

    #[test]
    fn a_budget_counts_writes_but_not_reads() {
        let counters = Counters {
            input_tokens: 5,
            output_tokens: 100,
            cache_read_tokens: 1_000_000,
            cache_write_tokens: 40,
            other_tokens: 7,
            ..Counters::default()
        };
        assert_eq!(counters.budget_tokens(), 152);
    }

    #[test]
    fn counters_add_field_by_field() {
        let mut total = Counters {
            messages: 1,
            thinking_ms: 5,
            ..Counters::default()
        };
        total.add(&Counters {
            messages: 2,
            tool_steps: 3,
            thinking_ms: 7,
            ..Counters::default()
        });
        assert_eq!(
            (total.messages, total.tool_steps, total.thinking_ms),
            (3, 3, 12)
        );
    }
}
