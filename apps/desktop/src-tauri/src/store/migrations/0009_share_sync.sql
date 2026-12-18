-- 0009: keep a link in sync (Phase 13C, D-089).
--
-- `auto_sync` is the per-link switch "Update automatically when I save": off for every link until the person turns
-- it on. `sync_issue` says why the last attempt did not go through, so Settings can show it:
-- 'offline' (no connection or the service is busy; it is retried), 'too_large' (over the 1 MiB limit; nothing is
-- sent until it is smaller) or 'refused' (the service did not accept the token; the switch is turned off).

ALTER TABLE shares ADD COLUMN auto_sync INTEGER NOT NULL DEFAULT 0 CHECK (auto_sync IN (0, 1));
ALTER TABLE shares ADD COLUMN sync_issue TEXT CHECK (sync_issue IN ('offline', 'too_large', 'refused'));
