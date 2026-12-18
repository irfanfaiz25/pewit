-- 0012: AI agents that read Pewit through the local MCP server (Phase 14B, D-094).
--
-- One row per agent token. Only the SHA-256 of the token is kept; the token itself is shown once. A revoked agent
-- keeps its row (so its name stays readable in the activity log of later phases) and is refused at the socket.
-- `agent_spaces` is the agent's scope: the Spaces it may see. A Space that is deleted leaves every scope with it.

CREATE TABLE agents (
    id           TEXT PRIMARY KEY NOT NULL,
    name         TEXT NOT NULL,
    token_hash   TEXT NOT NULL UNIQUE,
    created_at   INTEGER NOT NULL,
    last_used_at INTEGER,
    revoked_at   INTEGER
) STRICT;

CREATE TABLE agent_spaces (
    agent_id TEXT NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    space_id TEXT NOT NULL REFERENCES spaces (id) ON DELETE CASCADE,
    PRIMARY KEY (agent_id, space_id)
) STRICT;
