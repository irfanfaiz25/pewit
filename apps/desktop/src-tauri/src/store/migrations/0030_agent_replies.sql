-- 0030: replies of an agent that are still here (Phase 22H, D-212).
--
-- `finding_messages.unsent` is 1 for a reply an agent wrote until a list with it is handed over for sending; Undo can take it
-- back only that long. Everything else is 0: what a developer wrote came from outside, and the person's own replies have no Undo.

ALTER TABLE finding_messages ADD COLUMN unsent INTEGER NOT NULL DEFAULT 0 CHECK (unsent IN (0, 1));
