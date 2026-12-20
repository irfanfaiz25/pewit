//! Adds parsed records into what the store keeps (D-103): 15-minute buckets per provider, model and folder, and
//! one row per session. A `Batch` is the sum of what one pass over one file found; the store adds it to what it
//! already has in one transaction, so a batch is either all counted or not at all. Pure.

use std::collections::BTreeMap;

use super::{
    ClaudeEvent, CodexEvent, Counters, MessageUsage, Provider, SessionTotals, Stop, bucket_of,
};

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct BucketKey {
    pub bucket: i64,
    pub provider: Provider,
    /// Empty when the log has no model name (Codex).
    pub model: String,
    /// Empty when the line has no working folder.
    pub folder: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct SessionKey {
    pub provider: Provider,
    pub session_id: String,
}

/// What a batch adds to one session.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SessionDelta {
    /// Some record with a time was seen: a delta with none (only a running total) cannot start a session row.
    pub seen: bool,
    pub first_at: i64,
    pub last_at: i64,
    pub counters: Counters,
    /// What the newest record (by its own time) said; empty when it said nothing.
    pub folder: String,
    pub model: String,
    pub client: String,
    pub client_version: String,
    /// `end_turn` or `tool_use` or `other` (Claude); empty for Codex.
    pub last_stop: String,
    /// Codex: a task started and has not completed. `None` when the batch has no turn event.
    pub open_turn: Option<bool>,
    /// The time of the record that set `model`, `last_stop` and `open_turn`.
    newest_at: i64,
    /// What the provider reported for the session so far (the last one in the file wins).
    pub cost_usd: Option<f64>,
    pub lines_added: Option<i64>,
    pub lines_removed: Option<i64>,
    pub api_ms: Option<i64>,
    pub tool_ms: Option<i64>,
}

impl SessionDelta {
    fn touch(&mut self, at_ms: i64) {
        if self.seen {
            self.first_at = self.first_at.min(at_ms);
            self.last_at = self.last_at.max(at_ms);
        } else {
            self.seen = true;
            self.first_at = at_ms;
            self.last_at = at_ms;
        }
    }
}

/// What one pass found.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Batch {
    /// The name of the log folder these lines came from; empty for the usual place (D-122).
    pub source: String,
    pub buckets: BTreeMap<BucketKey, Counters>,
    pub sessions: BTreeMap<SessionKey, SessionDelta>,
}

/// What the reader remembers of a Codex file between two passes, because its lines do not carry it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CodexState {
    pub session_id: String,
    pub folder: String,
    pub client: String,
    pub client_version: String,
    /// The running total last seen, to turn the next total into a difference.
    pub last_total: i64,
}

/// How many tokens a new running total adds to the one before. A total that went down (the log was started over)
/// is counted from zero.
pub fn total_delta(previous: i64, total: i64) -> i64 {
    if total >= previous {
        total - previous
    } else {
        total
    }
}

impl Batch {
    #[cfg(test)]
    pub fn is_empty(&self) -> bool {
        self.buckets.is_empty() && self.sessions.is_empty()
    }

    fn session(&mut self, provider: Provider, id: &str) -> &mut SessionDelta {
        self.sessions
            .entry(SessionKey {
                provider,
                session_id: id.to_owned(),
            })
            .or_default()
    }

    fn bucket(
        &mut self,
        at_ms: i64,
        provider: Provider,
        model: &str,
        folder: &str,
    ) -> &mut Counters {
        self.buckets
            .entry(BucketKey {
                bucket: bucket_of(at_ms),
                provider,
                model: model.to_owned(),
                folder: folder.to_owned(),
            })
            .or_default()
    }

    /// Takes one record of a Claude log. `last_message_id` is the id of the message counted last in this
    /// file: the lines of one message come one after the other, and only the first counts (D-103).
    pub fn claude(&mut self, event: ClaudeEvent, last_message_id: &mut String) {
        match event {
            ClaudeEvent::Message(message) => self.claude_message(message, last_message_id),
            ClaudeEvent::Totals(totals) => self.claude_totals(totals),
            ClaudeEvent::Prompt {
                session_id,
                at_ms,
                folder,
            } => self.claude_prompt(&session_id, at_ms, folder),
        }
    }

    fn claude_message(&mut self, message: MessageUsage, last_message_id: &mut String) {
        if *last_message_id == message.message_id {
            return;
        }
        last_message_id.clone_from(&message.message_id);
        self.bucket(
            message.at_ms,
            Provider::Claude,
            &message.model,
            &message.folder,
        )
        .add(&message.counters);
        let session = self.session(Provider::Claude, &message.session_id);
        session.touch(message.at_ms);
        session.counters.add(&message.counters);
        if message.at_ms >= session.newest_at || session.newest_at == 0 {
            session.newest_at = message.at_ms;
            session.model = message.model;
            session.last_stop = match message.stop {
                Stop::EndTurn | Stop::ToolUse | Stop::Other => message.stop.as_str().to_owned(),
            };
        }
        if !message.folder.is_empty() {
            session.folder = message.folder;
        }
        if !message.client.is_empty() {
            session.client = message.client;
        }
        if !message.client_version.is_empty() {
            session.client_version = message.client_version;
        }
    }

    /// A prompt or a tool's answer: the model must reply, so the session is working from this moment. Counts nothing.
    fn claude_prompt(&mut self, session_id: &str, at_ms: i64, folder: String) {
        let session = self.session(Provider::Claude, session_id);
        session.touch(at_ms);
        if at_ms >= session.newest_at || session.newest_at == 0 {
            session.newest_at = at_ms;
            session.last_stop = "user".to_owned();
        }
        if !folder.is_empty() {
            session.folder = folder;
        }
    }

    fn claude_totals(&mut self, totals: SessionTotals) {
        let session = self.session(Provider::Claude, &totals.session_id);
        if totals.cost_usd.is_some() {
            session.cost_usd = totals.cost_usd;
        }
        if totals.lines_added.is_some() {
            session.lines_added = totals.lines_added;
        }
        if totals.lines_removed.is_some() {
            session.lines_removed = totals.lines_removed;
        }
        if totals.api_ms.is_some() {
            session.api_ms = totals.api_ms;
        }
        if totals.tool_ms.is_some() {
            session.tool_ms = totals.tool_ms;
        }
    }

    /// Takes one record of a Codex log, with what the file said so far in `state` (updated here).
    pub fn codex(&mut self, event: CodexEvent, state: &mut CodexState) {
        match event {
            CodexEvent::Meta {
                session_id,
                at_ms,
                folder,
                client,
                client_version,
            } => {
                state.session_id.clone_from(&session_id);
                state.folder.clone_from(&folder);
                state.client.clone_from(&client);
                state.client_version.clone_from(&client_version);
                let session = self.session(Provider::Codex, &session_id);
                session.touch(at_ms);
                session.folder = folder;
                session.client = client;
                session.client_version = client_version;
            }
            _ if state.session_id.is_empty() => {}
            CodexEvent::TurnStarted { at_ms } => self.codex_turn(state, at_ms, true),
            CodexEvent::TurnCompleted { at_ms } => self.codex_turn(state, at_ms, false),
            CodexEvent::Total {
                at_ms,
                total_tokens,
            } => {
                let added = total_delta(state.last_total, total_tokens);
                state.last_total = total_tokens;
                let counters = Counters {
                    other_tokens: added,
                    ..Counters::default()
                };
                self.bucket(at_ms, Provider::Codex, "", &state.folder.clone())
                    .add(&counters);
                let session = self.session(Provider::Codex, &state.session_id.clone());
                session.touch(at_ms);
                session.counters.add(&counters);
            }
        }
    }

    fn codex_turn(&mut self, state: &CodexState, at_ms: i64, started: bool) {
        let counters = Counters {
            turns: i64::from(!started),
            ..Counters::default()
        };
        self.bucket(at_ms, Provider::Codex, "", &state.folder)
            .add(&counters);
        let session = self.session(Provider::Codex, &state.session_id);
        session.touch(at_ms);
        session.counters.add(&counters);
        if at_ms >= session.newest_at {
            session.newest_at = at_ms;
            session.open_turn = Some(started);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::{claude, codex};
    use super::*;

    const CLAUDE: &str = include_str!("../../../tests/fixtures/usage/claude-session.jsonl");
    const SUBAGENT: &str = include_str!("../../../tests/fixtures/usage/claude-subagent.jsonl");
    const CODEX: &str = include_str!("../../../tests/fixtures/usage/codex-session.jsonl");

    fn claude_batch(text: &str, last: &mut String) -> Batch {
        let mut batch = Batch::default();
        for line in text.lines() {
            if let Some(event) = claude::parse_line(line.as_bytes()) {
                batch.claude(event, last);
            }
        }
        batch
    }

    fn claude_key() -> SessionKey {
        SessionKey {
            provider: Provider::Claude,
            session_id: "00000000-0000-4000-8000-000000000001".into(),
        }
    }

    #[test]
    fn the_two_lines_of_one_message_count_once() {
        let batch = claude_batch(CLAUDE, &mut String::new());
        let session = &batch.sessions[&claude_key()];
        // msg_A (once), msg_B, msg_C.
        assert_eq!(session.counters.messages, 3);
        assert_eq!(session.counters.input_tokens, 3 + 5 + 1);
        assert_eq!(session.counters.output_tokens, 120 + 300 + 2);
        assert_eq!(session.counters.cache_read_tokens, 20_000 + 21_000);
        assert_eq!(session.counters.cache_write_tokens, 1_000 + 200);
        assert_eq!(
            (session.counters.turns, session.counters.tool_steps),
            (2, 1)
        );
    }

    #[test]
    fn a_pass_that_starts_inside_a_message_does_not_count_it_twice() {
        // The first pass ended after the first line of msg_A: the next one starts with its second line.
        let lines: Vec<&str> = CLAUDE.lines().collect();
        let mut last = String::new();
        let first = claude_batch(&lines[..4].join("\n"), &mut last);
        let second = claude_batch(&lines[4..].join("\n"), &mut last);
        let mut together = first.clone();
        for (key, counters) in &second.buckets {
            together
                .buckets
                .entry(key.clone())
                .or_default()
                .add(counters);
        }
        let whole = claude_batch(CLAUDE, &mut String::new());
        let sum = |batch: &Batch| {
            batch
                .buckets
                .values()
                .fold(Counters::default(), |mut all, c| {
                    all.add(c);
                    all
                })
        };
        assert_eq!(sum(&together), sum(&whole));
    }

    #[test]
    fn a_session_knows_its_newest_model_and_how_its_last_message_ended() {
        let batch = claude_batch(CLAUDE, &mut String::new());
        let session = &batch.sessions[&claude_key()];
        // msg_C (09:00:09) is the newest, though msg_B was written after msg_A's second line with an older time.
        assert_eq!(session.model, "claude-fixture-unknown");
        assert_eq!(session.last_stop, "end_turn");
        assert_eq!(session.folder, "demo-app");
        assert_eq!(session.cost_usd, Some(0.5));
        assert!(session.first_at < session.last_at);
    }

    #[test]
    fn a_message_goes_into_the_bucket_of_its_own_time_model_and_folder() {
        let batch = claude_batch(CLAUDE, &mut String::new());
        assert!(batch.buckets.keys().all(|key| key.folder == "demo-app"));
        let models: Vec<&str> = batch.buckets.keys().map(|key| key.model.as_str()).collect();
        assert!(models.contains(&"claude-fixture-large"));
        assert!(models.contains(&"claude-fixture-small"));
        // Unknown model is kept under its own name: tokens count, nothing is priced.
        assert!(models.contains(&"claude-fixture-unknown"));
    }

    #[test]
    fn a_sub_agents_tokens_join_the_parents_session() {
        let mut batch = claude_batch(CLAUDE, &mut String::new());
        let sub = claude_batch(SUBAGENT, &mut String::new());
        for (key, delta) in sub.sessions {
            let into = batch.sessions.entry(key).or_default();
            into.counters.add(&delta.counters);
        }
        let session = &batch.sessions[&claude_key()];
        assert_eq!(session.counters.sub_agent_messages, 1);
        assert_eq!(session.counters.cache_read_tokens, 20_000 + 21_000 + 5_000);
    }

    #[test]
    fn totals_alone_do_not_start_a_session_row() {
        let mut batch = Batch::default();
        batch.claude(
            ClaudeEvent::Totals(SessionTotals {
                session_id: "s".into(),
                cost_usd: Some(1.0),
                lines_added: None,
                lines_removed: None,
                api_ms: None,
                tool_ms: None,
            }),
            &mut String::new(),
        );
        let delta = batch.sessions.values().next();
        assert_eq!(
            delta.map(|d| (d.seen, d.cost_usd)),
            Some((false, Some(1.0)))
        );
    }

    #[test]
    fn a_codex_total_is_added_as_the_difference_from_the_one_before() {
        assert_eq!(total_delta(0, 4200), 4200);
        assert_eq!(total_delta(4200, 5000), 800);
        assert_eq!(total_delta(5000, 700), 700);
        assert_eq!(total_delta(700, 700), 0);
    }

    #[test]
    fn a_codex_file_gives_turns_a_total_and_whether_a_task_is_still_open() {
        let mut batch = Batch::default();
        let mut state = CodexState::default();
        for line in CODEX.lines() {
            if let Some(event) = codex::parse_line(line.as_bytes()) {
                batch.codex(event, &mut state);
            }
        }
        let session = &batch.sessions[&SessionKey {
            provider: Provider::Codex,
            session_id: "11111111-1111-4111-8111-111111111111".into(),
        }];
        assert_eq!(session.counters.other_tokens, 4200);
        assert_eq!(session.counters.turns, 1);
        assert_eq!(
            session.open_turn,
            Some(true),
            "the second task has not completed"
        );
        assert_eq!(session.folder, "demo-app");
        assert_eq!(state.last_total, 4200);
        assert!(batch.buckets.keys().all(|key| key.model.is_empty()));
    }

    #[test]
    fn a_codex_record_before_its_session_meta_is_ignored() {
        let mut batch = Batch::default();
        let mut state = CodexState::default();
        batch.codex(CodexEvent::TurnStarted { at_ms: 5 }, &mut state);
        batch.codex(
            CodexEvent::Total {
                at_ms: 6,
                total_tokens: 9,
            },
            &mut state,
        );
        assert!(batch.is_empty());
    }

    #[test]
    fn a_prompt_after_a_message_makes_the_session_newest_and_counts_nothing() {
        let mut batch = Batch::default();
        let mut last = String::new();
        batch.claude(
            ClaudeEvent::Prompt {
                session_id: "s".into(),
                at_ms: 2_000,
                folder: "app".into(),
            },
            &mut last,
        );
        let key = SessionKey {
            provider: Provider::Claude,
            session_id: "s".into(),
        };
        let session = &batch.sessions[&key];
        assert!(session.seen);
        assert_eq!(session.last_stop, "user");
        assert_eq!(session.last_at, 2_000);
        assert_eq!(session.counters, Counters::default());
        assert!(batch.buckets.is_empty(), "a prompt is not usage");
    }
}
