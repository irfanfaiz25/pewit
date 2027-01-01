//! The pure part of the local MCP server (D-094, `docs/MCP.md`): the wire format between the `pewit-mcp` helper and
//! the app, tokens, errors, limits, paging, the rate limiter and the write tools (14D). No I/O here.

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use ts_rs::TS;

use super::share_crypto;

/// The version of the line protocol between `pewit-mcp` and the app. A helper and an app that disagree refuse with
/// a `version` error instead of guessing.
pub const PROTOCOL_VERSION: u32 = 1;

/// Every token starts with this, so a person (and a secret scanner) can tell what it is.
pub const TOKEN_PREFIX: &str = "pwt_";
/// Random bytes in a token (256 bits).
pub const TOKEN_BYTES: usize = 32;

/// The largest request line the app reads, in bytes.
pub const MAX_REQUEST_BYTES: usize = 64 * 1024;
/// The largest answer line the app writes, in bytes.
pub const MAX_ANSWER_BYTES: usize = 256 * 1024;
/// Calls a minute per token.
pub const REQUESTS_PER_MINUTE: usize = 60;
/// Replies to developers an hour per agent (22H, D-212).
pub const REPLIES_PER_HOUR: u32 = 10;
/// The largest answer line with a picture (`finding_picture`), in bytes, and the most bytes of the picture in it: base64 makes
/// four of three, and the rest of the line needs little.
pub const MAX_PICTURE_ANSWER_BYTES: usize = 340 * 1024;
pub const MAX_PICTURE_BYTES: usize = 250 * 1024;
/// How long one call may take before the agent is told `timeout`.
pub const CALL_TIME_LIMIT_MS: u64 = 2_000;
/// Connections served at once.
pub const MAX_CONNECTIONS: usize = 4;
/// Items in one page of a list, at most and by default.
pub const MAX_PAGE: usize = 100;
pub const DEFAULT_PAGE: usize = 50;
/// Characters of a note's text in a list.
pub const NOTE_PREVIEW_CHARS: usize = 2_000;
/// Characters of a text returned by one `docs_read` or `note_read`.
pub const DOC_CHUNK_CHARS: usize = 64 * 1024;
/// The same in bytes of the answer, so a page of emoji or line breaks still fits in `MAX_ANSWER_BYTES`.
const CHUNK_ANSWER_BYTES: usize = 200 * 1024;
/// Length of a search query, in characters.
pub const MAX_QUERY_CHARS: usize = 200;
/// Length of an agent's name, in characters.
pub const MAX_NAME_CHARS: usize = 60;

/// Writes per minute per token (14D), counted on top of the requests per minute.
pub const WRITES_PER_MINUTE: usize = 20;
/// The longest idempotency key, in characters.
pub const MAX_KEY_CHARS: usize = 100;
/// How many activity entries Settings shows, newest first.
pub const ACTIVITY_SHOWN: usize = 200;

const MINUTE_MS: i64 = 60_000;

/// A tool with a switch (14D, 14E, D-136, D-211, D-212). Each is off for an agent until the person turns it on in Settings →
/// AI access. All but `reminders_list` and `findings_list` change something, and none of them deletes a person's text. The edit tools
/// (`todo_update`, `note_edit`, `doc_edit`) change one field or replace one exact snippet, refuse when what they expected is
/// not there, and can be undone; the append tools only add. `share_create` also needs the person's approval every time, and
/// turning it on also allows `share_revoke` of the links the agent made. `findings_list` also allows `finding_read` and
/// `finding_picture`. What `finding_reply` sent cannot be taken back.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum AgentTool {
    TodoAdd,
    TodoComplete,
    TodoReopen,
    TodoUpdate,
    TodoSteps,
    TodoMove,
    NoteAdd,
    NoteAppend,
    NoteEdit,
    DocCreate,
    DocAppend,
    DocEdit,
    RemindersList,
    ReminderAdd,
    ReminderUpdate,
    ReminderComplete,
    FindingsList,
    FindingReady,
    FindingReply,
    ShareCreate,
}

impl AgentTool {
    pub const ALL: [Self; 20] = [
        Self::TodoAdd,
        Self::TodoComplete,
        Self::TodoReopen,
        Self::TodoUpdate,
        Self::TodoSteps,
        Self::TodoMove,
        Self::NoteAdd,
        Self::NoteAppend,
        Self::NoteEdit,
        Self::DocCreate,
        Self::DocAppend,
        Self::DocEdit,
        Self::RemindersList,
        Self::ReminderAdd,
        Self::ReminderUpdate,
        Self::ReminderComplete,
        Self::FindingsList,
        Self::FindingReady,
        Self::FindingReply,
        Self::ShareCreate,
    ];

    /// Whether it changes something. The others only read, and have a switch because of what they read.
    pub const fn writes(self) -> bool {
        !matches!(self, Self::RemindersList | Self::FindingsList)
    }

    /// The tool's name on the wire and in the database.
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::TodoAdd => "todo_add",
            Self::TodoComplete => "todo_complete",
            Self::TodoReopen => "todo_reopen",
            Self::TodoUpdate => "todo_update",
            Self::TodoSteps => "todo_steps",
            Self::TodoMove => "todo_move",
            Self::NoteAdd => "note_add",
            Self::NoteAppend => "note_append",
            Self::NoteEdit => "note_edit",
            Self::DocCreate => "doc_create",
            Self::DocAppend => "doc_append",
            Self::DocEdit => "doc_edit",
            Self::RemindersList => "reminders_list",
            Self::ReminderAdd => "reminder_add",
            Self::ReminderUpdate => "reminder_update",
            Self::ReminderComplete => "reminder_complete",
            Self::FindingsList => "findings_list",
            Self::FindingReady => "finding_ready",
            Self::FindingReply => "finding_reply",
            Self::ShareCreate => "share_create",
        }
    }

    pub fn parse(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|tool| tool.as_str() == name)
    }
}

/// Every tool name the app serves, for the log: anything else is written as `unknown`.
pub const TOOL_NAMES: [&str; 35] = [
    "spaces_list",
    "todos_list",
    "todos_search",
    "todo_read",
    "notes_list",
    "notes_search",
    "note_read",
    "docs_list",
    "docs_search",
    "docs_read",
    "reminders_list",
    "findings_list",
    "finding_read",
    "finding_picture",
    "shares_list",
    "todo_add",
    "todo_complete",
    "todo_reopen",
    "todo_update",
    "todo_steps",
    "todo_move",
    "note_add",
    "note_append",
    "note_edit",
    "doc_create",
    "doc_append",
    "doc_edit",
    "reminder_add",
    "reminder_update",
    "reminder_complete",
    "finding_ready",
    "finding_reply",
    "share_create",
    "share_status",
    "share_revoke",
];

/// A tool name that is safe to log: a known one, or `unknown`.
pub fn log_name(tool: &str) -> &'static str {
    TOOL_NAMES
        .into_iter()
        .find(|name| *name == tool)
        .unwrap_or("unknown")
}

/// Whether a tool counts against the write limit: every one that changes something, and taking a link back.
pub fn is_write(tool: &str) -> bool {
    AgentTool::parse(tool).is_some_and(AgentTool::writes) || tool == "share_revoke"
}

/// The largest answer line of a tool, in bytes.
pub fn answer_limit(tool: &str) -> usize {
    if tool == "finding_picture" {
        MAX_PICTURE_ANSWER_BYTES
    } else {
        MAX_ANSWER_BYTES
    }
}

/// An idempotency key, trimmed: 1 to `MAX_KEY_CHARS` characters, no control characters.
pub fn idempotency_key(key: &str) -> Result<&str, ToolError> {
    let key = key.trim();
    if key.is_empty() || key.chars().count() > MAX_KEY_CHARS || key.chars().any(char::is_control) {
        return Err(ToolError::invalid(format!(
            "idempotency_key must have 1 to {MAX_KEY_CHARS} characters."
        )));
    }
    Ok(key)
}

/// Makes a token from fresh random bytes: `pwt_` and the bytes in base64url.
pub fn token_from_bytes(bytes: &[u8; TOKEN_BYTES]) -> String {
    format!("{TOKEN_PREFIX}{}", share_crypto::to_base64url(bytes))
}

/// What is stored for a token: SHA-256 in hex. A fast hash is right here because the token is 256 random bits, not a
/// password; the lookup is by this hash, so the token is never compared character by character.
pub fn token_hash(token: &str) -> String {
    let digest = Sha256::digest(token.as_bytes());
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Whether the text has the shape of a token (checked before any lookup).
pub fn looks_like_token(token: &str) -> bool {
    token.strip_prefix(TOKEN_PREFIX).is_some_and(|rest| {
        rest.len() == 43
            && rest
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
    })
}

/// One request line from the helper.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub v: u32,
    pub token: String,
    pub tool: String,
    #[serde(default)]
    pub args: Value,
}

/// Why a call failed. The codes are stable; the messages are short English, safe to show, with no paths or SQL.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    Unauthorized,
    Forbidden,
    NotFound,
    Invalid,
    /// What an edit expected is not as it was: the item changed since the agent read it.
    Conflict,
    RateLimited,
    TooLarge,
    Timeout,
    Version,
    Internal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ToolError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retry_after_ms: Option<i64>,
}

impl ToolError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            retry_after_ms: None,
        }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Invalid, message)
    }

    /// The item is not as the agent expected (it changed since it was read): nothing was changed.
    pub fn conflict(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Conflict, message)
    }

    pub fn not_found() -> Self {
        Self::new(ErrorCode::NotFound, "No such item.")
    }

    pub fn unauthorized() -> Self {
        Self::new(
            ErrorCode::Unauthorized,
            "This token is not valid. Make a new one in Pewit: Settings, AI access.",
        )
    }

    /// A write tool the person has not turned on for this agent.
    pub fn forbidden() -> Self {
        Self::new(
            ErrorCode::Forbidden,
            "This tool is off for this agent. The person can turn it on in Pewit: Settings, AI access.",
        )
    }

    pub fn internal() -> Self {
        Self::new(ErrorCode::Internal, "Pewit could not do this. Try again.")
    }

    pub fn rate_limited(retry_after_ms: i64) -> Self {
        Self {
            code: ErrorCode::RateLimited,
            message: "Too many requests. Wait a moment.".into(),
            retry_after_ms: Some(retry_after_ms),
        }
    }

    pub fn too_many_replies(retry_after_ms: i64) -> Self {
        Self {
            message: format!(
                "At most {REPLIES_PER_HOUR} replies an hour. Wait about {} minutes.",
                (retry_after_ms / MINUTE_MS + 1).max(1)
            ),
            ..Self::rate_limited(retry_after_ms)
        }
    }
}

/// One answer line to the helper.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Answer {
    Ok { ok: bool, result: Value },
    Err { ok: bool, error: ToolError },
}

impl Answer {
    pub fn ok(result: Value) -> Self {
        Self::Ok { ok: true, result }
    }

    pub fn err(error: ToolError) -> Self {
        Self::Err { ok: false, error }
    }

    /// The answer as one line (no newline inside: JSON escapes them). An answer over the usual limit becomes `too_large`.
    pub fn to_line(&self) -> String {
        self.to_line_within(MAX_ANSWER_BYTES)
    }

    /// [`Self::to_line`] with another limit (`answer_limit`).
    pub fn to_line_within(&self, limit: usize) -> String {
        let text = serde_json::to_string(self).unwrap_or_else(|_| internal_line());
        if text.len() > limit {
            return serde_json::to_string(&Self::err(ToolError::new(
                ErrorCode::TooLarge,
                "The answer is too large. Ask for a smaller page.",
            )))
            .unwrap_or_else(|_| internal_line());
        }
        text
    }
}

fn internal_line() -> String {
    r#"{"ok":false,"error":{"code":"internal","message":"Pewit could not do this. Try again."}}"#
        .into()
}

/// Reads a request line: its size, its JSON, its version and the shape of its token.
pub fn parse_request(line: &str) -> Result<Request, ToolError> {
    if line.len() > MAX_REQUEST_BYTES {
        return Err(ToolError::new(
            ErrorCode::TooLarge,
            "The request is too large.",
        ));
    }
    let request: Request = serde_json::from_str(line)
        .map_err(|_| ToolError::invalid("The request is not valid JSON of the expected shape."))?;
    if request.v != PROTOCOL_VERSION {
        let message = if request.v < PROTOCOL_VERSION {
            "This pewit-mcp is older than Pewit. Update the helper path to the one inside Pewit.app."
        } else {
            "This pewit-mcp is newer than Pewit. Update Pewit."
        };
        return Err(ToolError::new(ErrorCode::Version, message));
    }
    if !looks_like_token(&request.token) {
        return Err(ToolError::unauthorized());
    }
    Ok(request)
}

/// Counts calls per minute for one token (a sliding window).
#[derive(Debug, Default)]
pub struct RateLimiter {
    calls: VecDeque<i64>,
}

impl RateLimiter {
    /// Counts a call at `now_ms` if there is room; otherwise says how long to wait.
    pub fn allow(&mut self, now_ms: i64, per_minute: usize) -> Result<(), i64> {
        while self
            .calls
            .front()
            .is_some_and(|first| *first <= now_ms - MINUTE_MS)
        {
            self.calls.pop_front();
        }
        if self.calls.len() >= per_minute {
            let first = self.calls.front().copied().unwrap_or(now_ms);
            return Err((first + MINUTE_MS - now_ms).max(1));
        }
        self.calls.push_back(now_ms);
        Ok(())
    }
}

/// A page of `items`: where to start from `cursor` (an offset written as text) and how many, plus the next cursor.
pub fn page<T: Clone>(
    items: &[T],
    cursor: Option<&str>,
    limit: Option<usize>,
) -> Result<(Vec<T>, Option<String>), ToolError> {
    let start = match cursor {
        None => 0,
        Some(text) => text
            .parse::<usize>()
            .map_err(|_| ToolError::invalid("The cursor is not one Pewit gave."))?,
    };
    let limit = limit.unwrap_or(DEFAULT_PAGE);
    if limit == 0 || limit > MAX_PAGE {
        return Err(ToolError::invalid(format!(
            "The limit must be from 1 to {MAX_PAGE}."
        )));
    }
    let end = start.saturating_add(limit).min(items.len());
    let chosen = items.get(start..end).map(<[T]>::to_vec).unwrap_or_default();
    let next = (end < items.len()).then(|| end.to_string());
    Ok((chosen, next))
}

/// The first `max` characters of `text`, and whether anything was cut.
pub fn cut(text: &str, max: usize) -> (String, bool) {
    match text.char_indices().nth(max) {
        Some((at, _)) => (text[..at].to_string(), true),
        None => (text.to_string(), false),
    }
}

/// Up to `max` characters of `text` from character `offset`, and the offset of the rest if there is more. Fewer when they
/// would not fit in one answer.
pub fn chunk(text: &str, offset: usize, max: usize) -> (String, Option<usize>) {
    let mut taken = String::new();
    let (mut count, mut bytes) = (0, 0);
    for character in text.chars().skip(offset) {
        bytes += answer_bytes(character);
        if count == max || (count > 0 && bytes > CHUNK_ANSWER_BYTES) {
            return (taken, Some(offset + count));
        }
        taken.push(character);
        count += 1;
    }
    (taken, None)
}

/// As much of `text` as still fits in the answer beside `rest`, and whether something was cut off.
pub fn fitting<'a>(text: &'a str, rest: &Value) -> (&'a str, bool) {
    // Room for the names around the answer, `truncated`, and the line itself.
    let room = (MAX_ANSWER_BYTES - 1024).saturating_sub(rest.to_string().len());
    let mut bytes = 0;
    for (at, character) in text.char_indices() {
        bytes += answer_bytes(character);
        if bytes > room {
            return (&text[..at], true);
        }
    }
    (text, false)
}

/// The bytes a character takes inside a JSON string.
const fn answer_bytes(character: char) -> usize {
    match character {
        '"' | '\\' | '\n' | '\r' | '\t' | '\u{8}' | '\u{c}' => 2,
        '\0'..='\u{1f}' => 6,
        _ => character.len_utf8(),
    }
}

/// Checks an agent's name the way the Settings form does.
pub fn clean_name(name: &str) -> Option<String> {
    let trimmed = name.trim();
    (!trimmed.is_empty() && trimmed.chars().count() <= MAX_NAME_CHARS).then(|| trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_token_has_its_prefix_and_43_url_safe_characters_and_is_stored_as_a_hash() {
        let token = token_from_bytes(&[7; TOKEN_BYTES]);
        assert!(token.starts_with("pwt_"));
        assert!(looks_like_token(&token));
        assert!(!looks_like_token("pwt_short"));
        assert!(!looks_like_token(&token.replace("pwt_", "xyz_")));
        assert!(!looks_like_token(&format!("{token}=")));
        let hash = token_hash(&token);
        assert_eq!(hash.len(), 64);
        assert!(!hash.contains(&token));
        assert_eq!(hash, token_hash(&token));
        assert_ne!(hash, token_hash(&token_from_bytes(&[8; TOKEN_BYTES])));
    }

    /// The hash of a fixed token, made with `shasum`: a new version of a dependency must still know the tokens that
    /// agents already have.
    #[test]
    fn a_token_made_earlier_keeps_its_hash() {
        assert_eq!(
            token_hash(&token_from_bytes(&[0; TOKEN_BYTES])),
            "2454fa5ee8f24504d0b46e2b57adfea8a01ecb142d35bd6128e1ba742afe1357"
        );
    }

    fn line(v: u32, token: &str) -> String {
        serde_json::json!({"v": v, "token": token, "tool": "spaces_list", "args": {}}).to_string()
    }

    #[test]
    fn a_request_is_checked_for_size_shape_version_and_token_before_anything_else() {
        let token = token_from_bytes(&[1; TOKEN_BYTES]);
        assert_eq!(parse_request(&line(1, &token)).unwrap().tool, "spaces_list");

        let code = |text: &str| parse_request(text).unwrap_err().code;
        assert_eq!(code("not json"), ErrorCode::Invalid);
        assert_eq!(
            code(r#"{"v":1,"token":"x","tool":"a","extra":1}"#),
            ErrorCode::Invalid
        );
        assert_eq!(code(&line(2, &token)), ErrorCode::Version);
        assert_eq!(code(&line(0, &token)), ErrorCode::Version);
        assert_eq!(code(&line(1, "pwt_nope")), ErrorCode::Unauthorized);
        assert_eq!(
            code(&"x".repeat(MAX_REQUEST_BYTES + 1)),
            ErrorCode::TooLarge
        );
    }

    #[test]
    fn the_newer_side_is_named_in_a_version_error() {
        let token = token_from_bytes(&[1; TOKEN_BYTES]);
        assert!(
            parse_request(&line(0, &token))
                .unwrap_err()
                .message
                .contains("older")
        );
        assert!(
            parse_request(&line(9, &token))
                .unwrap_err()
                .message
                .contains("newer")
        );
    }

    #[test]
    fn an_answer_is_one_line_and_an_oversized_one_becomes_too_large() {
        let ok = Answer::ok(serde_json::json!({"text": "a\nb"})).to_line();
        assert!(!ok.contains('\n'));
        assert_eq!(ok, r#"{"ok":true,"result":{"text":"a\nb"}}"#);

        let big = Answer::ok(Value::String("x".repeat(MAX_ANSWER_BYTES))).to_line();
        let parsed: Value = serde_json::from_str(&big).unwrap();
        assert_eq!(parsed["error"]["code"], "too_large");

        let limited = Answer::err(ToolError::rate_limited(500)).to_line();
        assert!(limited.contains(r#""retry_after_ms":500"#));
    }

    #[test]
    fn the_rate_limiter_allows_a_minute_s_worth_and_says_when_to_come_back() {
        let mut limiter = RateLimiter::default();
        for at in 0..3 {
            assert!(limiter.allow(at * 1000, 3).is_ok());
        }
        assert_eq!(limiter.allow(10_000, 3), Err(50_000));
        // The first call leaves the window a minute after it was made.
        assert!(limiter.allow(60_000, 3).is_ok());
        assert!(limiter.allow(60_500, 3).is_err());
    }

    #[test]
    fn pages_follow_the_cursor_and_refuse_odd_limits() {
        let items: Vec<u32> = (0..5).collect();
        assert_eq!(
            page(&items, None, Some(2)).unwrap(),
            (vec![0, 1], Some("2".into()))
        );
        assert_eq!(page(&items, Some("4"), Some(2)).unwrap(), (vec![4], None));
        assert_eq!(page(&items, Some("9"), None).unwrap(), (vec![], None));
        assert!(page(&items, Some("x"), None).is_err());
        assert!(page(&items, None, Some(0)).is_err());
        assert!(page(&items, None, Some(MAX_PAGE + 1)).is_err());
    }

    #[test]
    fn text_is_cut_and_chunked_on_characters_not_bytes() {
        assert_eq!(cut("héllo", 2), ("hé".into(), true));
        assert_eq!(cut("hé", 5), ("hé".into(), false));
        assert_eq!(chunk("ab☕de", 0, 3), ("ab☕".into(), Some(3)));
        assert_eq!(chunk("ab☕de", 3, 3), ("de".into(), None));
        assert_eq!(chunk("ab", 5, 3), (String::new(), None));
        assert_eq!(chunk("abc", 0, 3), ("abc".into(), None));
    }

    /// Texts whose characters are large in an answer are read in more pages, to the end, and every page fits.
    #[test]
    fn every_page_of_a_text_fits_in_one_answer() {
        for unit in ["🐦", "\n", "\u{1}", "日"] {
            let text = unit.repeat(DOC_CHUNK_CHARS + 5);
            let (mut read, mut offset) = (String::new(), 0);
            loop {
                let (page, next) = chunk(&text, offset, DOC_CHUNK_CHARS);
                let line = Answer::ok(serde_json::json!({ "untrusted_content": page })).to_line();
                assert!(line.starts_with(r#"{"ok":true"#), "{unit:?} at {offset}");
                read.push_str(&page);
                match next {
                    Some(next) => offset = next,
                    None => break,
                }
            }
            assert_eq!(read, text);
        }
    }

    #[test]
    fn a_name_is_trimmed_and_must_be_short_and_not_empty() {
        assert_eq!(clean_name("  APX "), Some("APX".into()));
        assert_eq!(clean_name("   "), None);
        assert_eq!(clean_name(&"a".repeat(MAX_NAME_CHARS + 1)), None);
    }

    #[test]
    fn write_tools_have_stable_names_and_keys_are_checked() {
        for tool in AgentTool::ALL {
            assert_eq!(AgentTool::parse(tool.as_str()), Some(tool));
        }
        assert_eq!(AgentTool::parse("todos_list"), None);
        assert_eq!(idempotency_key("  k-1 ").unwrap(), "k-1");
        assert!(idempotency_key("   ").is_err());
        assert!(idempotency_key("a\nb").is_err());
        assert!(idempotency_key(&"x".repeat(MAX_KEY_CHARS)).is_ok());
        assert!(idempotency_key(&"x".repeat(MAX_KEY_CHARS + 1)).is_err());
    }

    #[test]
    fn only_known_tool_names_reach_the_log() {
        assert_eq!(log_name("todo_add"), "todo_add");
        assert_eq!(log_name("x\nmcp: forged line"), "unknown");
        assert_eq!(log_name(&"a".repeat(10_000)), "unknown");
        for tool in AgentTool::ALL {
            assert_eq!(log_name(tool.as_str()), tool.as_str());
            let reads = matches!(tool, AgentTool::RemindersList | AgentTool::FindingsList);
            assert_eq!(is_write(tool.as_str()), !reads);
        }
        assert!(is_write("share_revoke") && !is_write("note_read"));
        assert!(!is_write("finding_read") && !is_write("finding_picture"));
    }

    #[test]
    fn only_the_answer_with_a_picture_may_be_larger() {
        for tool in TOOL_NAMES {
            let more = tool == "finding_picture";
            assert_eq!(answer_limit(tool) > MAX_ANSWER_BYTES, more, "{tool}");
        }
        let picture = share_crypto::to_base64(&vec![7; MAX_PICTURE_BYTES]);
        let answer = Answer::ok(serde_json::json!({"picture": {"data": picture}}));
        let fits = |limit| answer.to_line_within(limit).starts_with(r#"{"ok":true"#);
        assert!(fits(MAX_PICTURE_ANSWER_BYTES - 4096) && !fits(MAX_ANSWER_BYTES));
    }
}
