//! The usage aggregates and how far each log has been read (Phase 17B, D-103). Everything here is counts: no
//! text from a log, and no path (a file is known by a hash of its path).

use rusqlite::{Connection, OptionalExtension, Row, named_params, params};

use crate::domain::usage::{Batch, BucketKey, Counters, Provider, SessionDelta, SessionKey};

/// The counter columns, in the order `counters_at` reads them.
const COUNTER_COLUMNS: &str = "messages, turns, tool_steps, sub_agent_messages, input_tokens, output_tokens, \
     cache_read_tokens, cache_write_tokens, cache_write_1h_tokens, thinking_tokens, other_tokens, web_searches, \
     web_fetches, thinking_ms";

fn counters_at(row: &Row<'_>, first: usize) -> rusqlite::Result<Counters> {
    Ok(Counters {
        messages: row.get(first)?,
        turns: row.get(first + 1)?,
        tool_steps: row.get(first + 2)?,
        sub_agent_messages: row.get(first + 3)?,
        input_tokens: row.get(first + 4)?,
        output_tokens: row.get(first + 5)?,
        cache_read_tokens: row.get(first + 6)?,
        cache_write_tokens: row.get(first + 7)?,
        cache_write_1h_tokens: row.get(first + 8)?,
        thinking_tokens: row.get(first + 9)?,
        other_tokens: row.get(first + 10)?,
        web_searches: row.get(first + 11)?,
        web_fetches: row.get(first + 12)?,
        thinking_ms: row.get(first + 13)?,
    })
}

/// How far one log file has been read, and what its next lines need to know.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileState {
    /// A hash of the file's path.
    pub key: String,
    pub provider: Provider,
    /// Bytes consumed: the start of the first line not read yet.
    pub offset: i64,
    /// A hash of the file's first `head_len` bytes (at most 4 KiB), to tell a replaced file from a longer one.
    pub head: String,
    pub head_len: i64,
    pub last_message_id: String,
    pub session_id: String,
    pub folder: String,
    pub client: String,
    pub client_version: String,
    pub last_total: i64,
    pub read_at: i64,
}

impl FileState {
    pub fn new(key: String, provider: Provider) -> Self {
        Self {
            key,
            provider,
            offset: 0,
            head: String::new(),
            head_len: 0,
            last_message_id: String::new(),
            session_id: String::new(),
            folder: String::new(),
            client: String::new(),
            client_version: String::new(),
            last_total: 0,
            read_at: 0,
        }
    }
}

pub fn file_get(conn: &Connection, key: &str) -> rusqlite::Result<Option<FileState>> {
    conn.query_row(
        "SELECT provider, offset, head, head_len, last_message_id, session_id, folder, client, client_version, \
         last_total, read_at FROM usage_files WHERE key = ?1",
        [key],
        |row| {
            let provider: String = row.get(0)?;
            Ok(FileState {
                key: key.to_owned(),
                provider: Provider::parse(&provider).unwrap_or(Provider::Claude),
                offset: row.get(1)?,
                head: row.get(2)?,
                head_len: row.get(3)?,
                last_message_id: row.get(4)?,
                session_id: row.get(5)?,
                folder: row.get(6)?,
                client: row.get(7)?,
                client_version: row.get(8)?,
                last_total: row.get(9)?,
                read_at: row.get(10)?,
            })
        },
    )
    .optional()
}

pub fn file_put(conn: &Connection, state: &FileState) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO usage_files (key, provider, offset, head, head_len, last_message_id, session_id, folder, \
         client, client_version, last_total, read_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12) \
         ON CONFLICT (key) DO UPDATE SET provider = excluded.provider, offset = excluded.offset, \
         head = excluded.head, head_len = excluded.head_len, last_message_id = excluded.last_message_id, session_id = excluded.session_id, \
         folder = excluded.folder, client = excluded.client, client_version = excluded.client_version, \
         last_total = excluded.last_total, read_at = excluded.read_at",
        params![
            state.key,
            state.provider.as_str(),
            state.offset,
            state.head,
            state.head_len,
            state.last_message_id,
            state.session_id,
            state.folder,
            state.client,
            state.client_version,
            state.last_total,
            state.read_at,
        ],
    )?;
    Ok(())
}

/// Adds a batch to what is stored. Call inside a transaction, together with `file_put`, so the counts and the
/// offset that produced them are kept or lost together.
pub fn apply(conn: &Connection, batch: &Batch) -> rusqlite::Result<()> {
    {
        let mut statement = conn.prepare_cached(&format!(
            "INSERT INTO usage_buckets (bucket, provider, model, folder, {COUNTER_COLUMNS}) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18) \
             ON CONFLICT (bucket, provider, model, folder) DO UPDATE SET \
             messages = messages + excluded.messages, turns = turns + excluded.turns, \
             tool_steps = tool_steps + excluded.tool_steps, \
             sub_agent_messages = sub_agent_messages + excluded.sub_agent_messages, \
             input_tokens = input_tokens + excluded.input_tokens, \
             output_tokens = output_tokens + excluded.output_tokens, \
             cache_read_tokens = cache_read_tokens + excluded.cache_read_tokens, \
             cache_write_tokens = cache_write_tokens + excluded.cache_write_tokens, \
             cache_write_1h_tokens = cache_write_1h_tokens + excluded.cache_write_1h_tokens, \
             thinking_tokens = thinking_tokens + excluded.thinking_tokens, \
             other_tokens = other_tokens + excluded.other_tokens, \
             web_searches = web_searches + excluded.web_searches, \
             web_fetches = web_fetches + excluded.web_fetches, thinking_ms = thinking_ms + excluded.thinking_ms"
        ))?;
        for (key, c) in &batch.buckets {
            statement.execute(params![
                key.bucket,
                key.provider.as_str(),
                key.model,
                key.folder,
                c.messages,
                c.turns,
                c.tool_steps,
                c.sub_agent_messages,
                c.input_tokens,
                c.output_tokens,
                c.cache_read_tokens,
                c.cache_write_tokens,
                c.cache_write_1h_tokens,
                c.thinking_tokens,
                c.other_tokens,
                c.web_searches,
                c.web_fetches,
                c.thinking_ms,
            ])?;
        }
    }
    for (key, delta) in &batch.sessions {
        apply_session(conn, key, delta, &batch.source)?;
    }
    Ok(())
}

fn apply_session(
    conn: &Connection,
    key: &SessionKey,
    d: &SessionDelta,
    source: &str,
) -> rusqlite::Result<()> {
    let c = &d.counters;
    if !d.seen {
        // Only what the provider reported: it can update a session that is stored, never start one.
        conn.execute(
            "UPDATE usage_sessions SET reported_cost_usd = COALESCE(?3, reported_cost_usd), \
             lines_added = COALESCE(?4, lines_added), lines_removed = COALESCE(?5, lines_removed), \
             api_ms = COALESCE(?6, api_ms), tool_ms = COALESCE(?7, tool_ms) \
             WHERE provider = ?1 AND session_id = ?2",
            params![
                key.provider.as_str(),
                key.session_id,
                d.cost_usd,
                d.lines_added,
                d.lines_removed,
                d.api_ms,
                d.tool_ms
            ],
        )?;
        return Ok(());
    }
    conn.execute(
        &format!(
            "INSERT INTO usage_sessions (provider, session_id, folder, model, client, client_version, first_at, \
             last_at, last_stop, open_turn, {COUNTER_COLUMNS}, reported_cost_usd, lines_added, lines_removed, \
             api_ms, tool_ms, source) \
             VALUES (:provider, :id, :folder, :model, :client, :version, :first_at, :last_at, :stop, :open, \
             :messages, :turns, :tool_steps, :sub, :input, :output, :cache_read, :cache_write, :cache_write_1h, \
             :thinking, :other, :searches, :fetches, :thinking_ms, :cost, :added, :removed, :api_ms, :tool_ms, \
             :source) \
             ON CONFLICT (provider, session_id) DO UPDATE SET \
             source = excluded.source, \
             folder = CASE WHEN excluded.folder <> '' THEN excluded.folder ELSE folder END, \
             client = CASE WHEN excluded.client <> '' THEN excluded.client ELSE client END, \
             client_version = CASE WHEN excluded.client_version <> '' THEN excluded.client_version \
                                   ELSE client_version END, \
             model = CASE WHEN excluded.model <> '' AND excluded.last_at >= last_at THEN excluded.model \
                          ELSE model END, \
             last_stop = CASE WHEN excluded.last_stop <> '' AND excluded.last_at >= last_at \
                              THEN excluded.last_stop ELSE last_stop END, \
             open_turn = CASE WHEN :has_open = 1 AND excluded.last_at >= last_at THEN excluded.open_turn \
                              ELSE open_turn END, \
             first_at = MIN(first_at, excluded.first_at), last_at = MAX(last_at, excluded.last_at), \
             messages = messages + excluded.messages, turns = turns + excluded.turns, \
             tool_steps = tool_steps + excluded.tool_steps, \
             sub_agent_messages = sub_agent_messages + excluded.sub_agent_messages, \
             input_tokens = input_tokens + excluded.input_tokens, \
             output_tokens = output_tokens + excluded.output_tokens, \
             cache_read_tokens = cache_read_tokens + excluded.cache_read_tokens, \
             cache_write_tokens = cache_write_tokens + excluded.cache_write_tokens, \
             cache_write_1h_tokens = cache_write_1h_tokens + excluded.cache_write_1h_tokens, \
             thinking_tokens = thinking_tokens + excluded.thinking_tokens, \
             other_tokens = other_tokens + excluded.other_tokens, \
             web_searches = web_searches + excluded.web_searches, \
             web_fetches = web_fetches + excluded.web_fetches, thinking_ms = thinking_ms + excluded.thinking_ms, \
             reported_cost_usd = COALESCE(excluded.reported_cost_usd, reported_cost_usd), \
             lines_added = COALESCE(excluded.lines_added, lines_added), \
             lines_removed = COALESCE(excluded.lines_removed, lines_removed), \
             api_ms = COALESCE(excluded.api_ms, api_ms), tool_ms = COALESCE(excluded.tool_ms, tool_ms)"
        ),
        named_params! {
            ":provider": key.provider.as_str(),
            ":id": key.session_id,
            ":folder": d.folder,
            ":model": d.model,
            ":client": d.client,
            ":version": d.client_version,
            ":first_at": d.first_at,
            ":last_at": d.last_at,
            ":stop": d.last_stop,
            ":open": i64::from(d.open_turn == Some(true)),
            ":has_open": i64::from(d.open_turn.is_some()),
            ":messages": c.messages,
            ":turns": c.turns,
            ":tool_steps": c.tool_steps,
            ":sub": c.sub_agent_messages,
            ":input": c.input_tokens,
            ":output": c.output_tokens,
            ":cache_read": c.cache_read_tokens,
            ":cache_write": c.cache_write_tokens,
            ":cache_write_1h": c.cache_write_1h_tokens,
            ":thinking": c.thinking_tokens,
            ":other": c.other_tokens,
            ":searches": c.web_searches,
            ":fetches": c.web_fetches,
            ":thinking_ms": c.thinking_ms,
            ":cost": d.cost_usd,
            ":added": d.lines_added,
            ":removed": d.lines_removed,
            ":api_ms": d.api_ms,
            ":tool_ms": d.tool_ms,
            ":source": source,
        },
    )?;
    Ok(())
}

/// The buckets that start in `[from, to)`.
pub fn buckets_between(
    conn: &Connection,
    from: i64,
    to: i64,
) -> rusqlite::Result<Vec<(BucketKey, Counters)>> {
    let mut statement = conn.prepare(&format!(
        "SELECT bucket, provider, model, folder, {COUNTER_COLUMNS} FROM usage_buckets \
         WHERE bucket >= ?1 AND bucket < ?2 ORDER BY bucket"
    ))?;
    let rows = statement.query_map(params![from, to], |row| {
        let provider: String = row.get(1)?;
        Ok((
            BucketKey {
                bucket: row.get(0)?,
                provider: Provider::parse(&provider).unwrap_or(Provider::Claude),
                model: row.get(2)?,
                folder: row.get(3)?,
            },
            counters_at(row, 4)?,
        ))
    })?;
    rows.collect()
}

/// One stored session.
#[derive(Debug, Clone, PartialEq)]
pub struct SessionRow {
    pub provider: Provider,
    pub session_id: String,
    pub folder: String,
    pub model: String,
    pub client: String,
    pub client_version: String,
    pub first_at: i64,
    pub last_at: i64,
    pub last_stop: String,
    pub open_turn: bool,
    pub counters: Counters,
    pub reported_cost_usd: Option<f64>,
    pub lines_added: Option<i64>,
    pub lines_removed: Option<i64>,
    pub api_ms: Option<i64>,
    pub tool_ms: Option<i64>,
    pub source: String,
}

/// The newest sessions, newest first.
pub fn sessions_recent(conn: &Connection, limit: i64) -> rusqlite::Result<Vec<SessionRow>> {
    let mut statement = conn.prepare(&format!(
        "SELECT provider, session_id, folder, model, client, client_version, first_at, last_at, last_stop, \
         open_turn, reported_cost_usd, lines_added, lines_removed, api_ms, tool_ms, source, {COUNTER_COLUMNS} \
         FROM usage_sessions ORDER BY last_at DESC, session_id LIMIT ?1"
    ))?;
    let rows = statement.query_map([limit], |row| {
        let provider: String = row.get(0)?;
        Ok(SessionRow {
            provider: Provider::parse(&provider).unwrap_or(Provider::Claude),
            session_id: row.get(1)?,
            folder: row.get(2)?,
            model: row.get(3)?,
            client: row.get(4)?,
            client_version: row.get(5)?,
            first_at: row.get(6)?,
            last_at: row.get(7)?,
            last_stop: row.get(8)?,
            open_turn: row.get::<_, i64>(9)? != 0,
            reported_cost_usd: row.get(10)?,
            lines_added: row.get(11)?,
            lines_removed: row.get(12)?,
            api_ms: row.get(13)?,
            tool_ms: row.get(14)?,
            source: row.get(15)?,
            counters: counters_at(row, 16)?,
        })
    })?;
    rows.collect()
}

/// Everything stored, for the status line: buckets, sessions, files, and when a file was last read.
pub fn totals(conn: &Connection) -> rusqlite::Result<(i64, i64, i64, Option<i64>)> {
    conn.query_row(
        "SELECT (SELECT COUNT(*) FROM usage_buckets), (SELECT COUNT(*) FROM usage_sessions), \
         (SELECT COUNT(*) FROM usage_files), (SELECT MAX(read_at) FROM usage_files)",
        [],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
    )
}

/// Deletes everything the reader stored: the aggregates, the sessions and where each file was read to.
pub fn forget_all(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "DELETE FROM usage_buckets; DELETE FROM usage_sessions; DELETE FROM usage_files;",
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::usage::CodexState;
    use crate::domain::usage::{ClaudeEvent, claude, codex};
    use crate::store::db;

    const CLAUDE: &str = include_str!("../../tests/fixtures/usage/claude-session.jsonl");
    const CODEX: &str = include_str!("../../tests/fixtures/usage/codex-session.jsonl");

    fn open() -> Connection {
        db::open_in_memory().unwrap()
    }

    fn claude_batch(text: &str) -> Batch {
        let mut batch = Batch::default();
        let mut last = String::new();
        for line in text.lines() {
            if let Some(event) = claude::parse_line(line.as_bytes()) {
                batch.claude(event, &mut last);
            }
        }
        batch
    }

    #[test]
    fn a_batch_is_added_to_buckets_and_sessions_and_adding_it_again_doubles_it() {
        let conn = open();
        let batch = claude_batch(CLAUDE);
        apply(&conn, &batch).unwrap();
        let rows = buckets_between(&conn, 0, i64::MAX).unwrap();
        let tokens: i64 = rows.iter().map(|(_, c)| c.input_tokens).sum();
        assert_eq!(tokens, 3 + 5 + 1);
        let sessions = sessions_recent(&conn, 10).unwrap();
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].counters.messages, 3);
        assert_eq!(sessions[0].folder, "demo-app");
        assert_eq!(sessions[0].reported_cost_usd, Some(0.5));
        assert_eq!(sessions[0].model, "claude-fixture-unknown");
        // The store only adds: it is the reader's offset that keeps a line from being counted twice.
        apply(&conn, &batch).unwrap();
        assert_eq!(sessions_recent(&conn, 10).unwrap()[0].counters.messages, 6);
    }

    #[test]
    fn a_later_batch_keeps_the_newest_model_and_the_earliest_start() {
        let conn = open();
        apply(&conn, &claude_batch(CLAUDE)).unwrap();
        let older = r#"{"type":"assistant","sessionId":"00000000-0000-4000-8000-000000000001","timestamp":"2026-01-01T08:00:00.000Z","message":{"id":"msg_OLD","model":"claude-older","stop_reason":"end_turn","usage":{"input_tokens":1,"output_tokens":1}}}"#;
        apply(&conn, &claude_batch(older)).unwrap();
        let row = &sessions_recent(&conn, 10).unwrap()[0];
        assert_eq!(
            row.model, "claude-fixture-unknown",
            "an older message does not take the model back"
        );
        assert_eq!(row.counters.messages, 4);
        assert_eq!(
            row.first_at,
            crate::domain::usage::parse_time_ms("2026-01-01T08:00:00.000Z").unwrap()
        );
    }

    #[test]
    fn a_total_on_its_own_updates_a_stored_session_and_starts_none() {
        let conn = open();
        let totals_only = |cost: f64| {
            let mut batch = Batch::default();
            batch.claude(
                ClaudeEvent::Totals(crate::domain::usage::SessionTotals {
                    session_id: "00000000-0000-4000-8000-000000000001".into(),
                    cost_usd: Some(cost),
                    lines_added: Some(7),
                    lines_removed: None,
                    api_ms: None,
                    tool_ms: None,
                }),
                &mut String::new(),
            );
            batch
        };
        apply(&conn, &totals_only(9.0)).unwrap();
        assert!(sessions_recent(&conn, 10).unwrap().is_empty());
        apply(&conn, &claude_batch(CLAUDE)).unwrap();
        apply(&conn, &totals_only(2.0)).unwrap();
        let row = &sessions_recent(&conn, 10).unwrap()[0];
        assert_eq!(
            (row.reported_cost_usd, row.lines_added),
            (Some(2.0), Some(7))
        );
    }

    #[test]
    fn codex_turns_and_totals_are_stored_with_the_open_task() {
        let conn = open();
        let mut batch = Batch::default();
        let mut state = CodexState::default();
        for line in CODEX.lines() {
            if let Some(event) = codex::parse_line(line.as_bytes()) {
                batch.codex(event, &mut state);
            }
        }
        apply(&conn, &batch).unwrap();
        let row = &sessions_recent(&conn, 10).unwrap()[0];
        assert_eq!(row.provider, Provider::Codex);
        assert!(row.open_turn);
        assert_eq!((row.counters.other_tokens, row.counters.turns), (4200, 1));
    }

    #[test]
    fn where_a_file_was_read_to_is_kept_and_replaced() {
        let conn = open();
        assert_eq!(file_get(&conn, "k").unwrap(), None);
        let mut state = FileState::new("k".into(), Provider::Codex);
        state.offset = 100;
        state.last_total = 42;
        state.session_id = "s".into();
        file_put(&conn, &state).unwrap();
        assert_eq!(file_get(&conn, "k").unwrap(), Some(state.clone()));
        state.offset = 250;
        file_put(&conn, &state).unwrap();
        assert_eq!(file_get(&conn, "k").unwrap().map(|s| s.offset), Some(250));
    }

    #[test]
    fn forgetting_deletes_everything() {
        let conn = open();
        apply(&conn, &claude_batch(CLAUDE)).unwrap();
        file_put(&conn, &FileState::new("k".into(), Provider::Claude)).unwrap();
        forget_all(&conn).unwrap();
        assert_eq!(totals(&conn).unwrap(), (0, 0, 0, None));
    }

    #[test]
    fn the_range_of_buckets_is_half_open() {
        let conn = open();
        let batch = claude_batch(CLAUDE);
        apply(&conn, &batch).unwrap();
        let at = batch.buckets.keys().next().unwrap().bucket;
        assert!(!buckets_between(&conn, at, at + 1).unwrap().is_empty());
        assert!(buckets_between(&conn, at + 1, at + 2).unwrap().is_empty());
        assert!(buckets_between(&conn, at - 10, at).unwrap().is_empty());
    }
}
