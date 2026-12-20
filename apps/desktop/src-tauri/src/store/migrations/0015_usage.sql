-- Phase 17B (D-103): what the usage reader takes from the logs that Claude Code and Codex keep. Counts only; nothing
-- here holds a prompt, a reply or a path. Empty until the person turns "AI usage" on, and emptied when they turn it
-- off or ask Pewit to forget.

-- Sums per 15 minutes, provider, model and working folder (the last component of its path).
CREATE TABLE usage_buckets (
    bucket                INTEGER NOT NULL,   -- start of the 15 minutes, ms since the epoch (UTC)
    provider              TEXT    NOT NULL CHECK (provider IN ('claude', 'codex')),
    model                 TEXT    NOT NULL,   -- '' when the log has none
    folder                TEXT    NOT NULL,   -- '' when the line has none
    messages              INTEGER NOT NULL DEFAULT 0,
    turns                 INTEGER NOT NULL DEFAULT 0,
    tool_steps            INTEGER NOT NULL DEFAULT 0,
    sub_agent_messages    INTEGER NOT NULL DEFAULT 0,
    input_tokens          INTEGER NOT NULL DEFAULT 0,
    output_tokens         INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens     INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens    INTEGER NOT NULL DEFAULT 0,
    cache_write_1h_tokens INTEGER NOT NULL DEFAULT 0,
    thinking_tokens       INTEGER NOT NULL DEFAULT 0,
    other_tokens          INTEGER NOT NULL DEFAULT 0,
    web_searches          INTEGER NOT NULL DEFAULT 0,
    web_fetches           INTEGER NOT NULL DEFAULT 0,
    thinking_ms           INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (bucket, provider, model, folder)
) STRICT, WITHOUT ROWID;

CREATE INDEX usage_buckets_by_folder ON usage_buckets (folder);

-- One row per session.
CREATE TABLE usage_sessions (
    provider              TEXT    NOT NULL CHECK (provider IN ('claude', 'codex')),
    session_id            TEXT    NOT NULL,
    folder                TEXT    NOT NULL DEFAULT '',
    model                 TEXT    NOT NULL DEFAULT '',   -- the newest message's
    client                TEXT    NOT NULL DEFAULT '',   -- cli, sdk, "Codex Desktop", ...
    client_version        TEXT    NOT NULL DEFAULT '',
    first_at              INTEGER NOT NULL,
    last_at               INTEGER NOT NULL,
    last_stop             TEXT    NOT NULL DEFAULT '',   -- how the newest Claude message ended
    open_turn             INTEGER NOT NULL DEFAULT 0,    -- Codex: a task started and has not completed
    messages              INTEGER NOT NULL DEFAULT 0,
    turns                 INTEGER NOT NULL DEFAULT 0,
    tool_steps            INTEGER NOT NULL DEFAULT 0,
    sub_agent_messages    INTEGER NOT NULL DEFAULT 0,
    input_tokens          INTEGER NOT NULL DEFAULT 0,
    output_tokens         INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens     INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens    INTEGER NOT NULL DEFAULT 0,
    cache_write_1h_tokens INTEGER NOT NULL DEFAULT 0,
    thinking_tokens       INTEGER NOT NULL DEFAULT 0,
    other_tokens          INTEGER NOT NULL DEFAULT 0,
    web_searches          INTEGER NOT NULL DEFAULT 0,
    web_fetches           INTEGER NOT NULL DEFAULT 0,
    thinking_ms           INTEGER NOT NULL DEFAULT 0,
    -- What the provider itself reported for the session so far (Claude Code's running total); NULL when it did not.
    reported_cost_usd     REAL,
    lines_added           INTEGER,
    lines_removed         INTEGER,
    api_ms                INTEGER,
    tool_ms               INTEGER,
    PRIMARY KEY (provider, session_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX usage_sessions_by_time ON usage_sessions (last_at DESC);

-- How far each log file has been read. The key is a hash of the file's path, so no path is kept. `head` is a hash of
-- the first 4 KiB: a file whose start changed is a different file and is read again from the beginning.
CREATE TABLE usage_files (
    key             TEXT    NOT NULL PRIMARY KEY,
    provider        TEXT    NOT NULL CHECK (provider IN ('claude', 'codex')),
    offset          INTEGER NOT NULL DEFAULT 0,
    head            TEXT    NOT NULL DEFAULT '',
    head_len        INTEGER NOT NULL DEFAULT 0,          -- how many bytes `head` covers (a young file is shorter)
    last_message_id TEXT    NOT NULL DEFAULT '',          -- Claude: the message counted last
    session_id      TEXT    NOT NULL DEFAULT '',          -- Codex: from its session_meta
    folder          TEXT    NOT NULL DEFAULT '',
    client          TEXT    NOT NULL DEFAULT '',
    client_version  TEXT    NOT NULL DEFAULT '',
    last_total      INTEGER NOT NULL DEFAULT 0,           -- Codex: the running token total last seen
    read_at         INTEGER NOT NULL DEFAULT 0
) STRICT, WITHOUT ROWID;
