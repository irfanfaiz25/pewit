# Usage log fixtures (Phase 17A)

Made-up files in the shape of the logs that Claude Code and Codex keep on a Mac, for the tests of the usage reader
(17B). They hold **no real text**: every place that would hold a prompt, a reply or a tool result says
`FIXTURE TEXT THAT MUST NEVER BE READ`, and a test must prove that string never reaches a parsed record or the
database. See D-103.

- `claude-session.jsonl`: one API message written as two lines (`msg_A`, same usage twice: count it once), a tool
  turn and an `end_turn`, a line with an older timestamp than the one before it, a damaged line, lines of types the
  reader ignores (`queue-operation`, `attachment`, `cost-state`, `last-prompt`), a model the price list does not
  know, and an assistant line without `usage`.
- `claude-subagent.jsonl`: a sub-agent's file (`isSidechain: true`, the parent's `sessionId`, an `agentId`). Its
  tokens count.
- `codex-session.jsonl`: `session_meta`, two turns (`task_started`, `task_complete`; the second has not ended), a
  `token_count` that only has `total_tokens`, and a damaged line. No model, no per-kind tokens.
