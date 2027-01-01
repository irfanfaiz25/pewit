//! SQL for the links to shared docs, notes and todo lists (D-078). No rules here (those are in `domain/share.rs` and
//! `services/share.rs`). The key and the delete token are secrets: they are read only by the service, never
//! returned to the UI.

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::share::{ENDED_KEPT_MS, ShareKind, Stored, SyncIssue};
use crate::domain::share_findings::Readers;

/// One row of `shares`, secrets included.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShareRow {
    pub id: String,
    pub kind: ShareKind,
    pub item_id: String,
    pub title: String,
    /// The encryption key, base64url.
    pub key: String,
    /// The secret that takes the link back, base64url.
    pub delete_token: String,
    pub expires_at: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub stored: Stored,
    /// Fingerprint of the title and text the link last showed; none for a link made before 13B.
    pub shared_hash: Option<String>,
    /// "Update automatically when I save" (13C).
    pub auto_sync: bool,
    /// Why the last automatic update did not go through.
    pub sync_issue: Option<SyncIssue>,
    /// How many docs travel with the first one (13D). Read from `share_docs`; not written by `insert`.
    pub docs: u32,
    /// How many todos or findings a link shows. Read from `share_todos` and `share_findings`; not written by `insert`.
    pub items: u32,
    /// Whether readers can mark a finding as fixed (D-157).
    pub answers: bool,
    /// Whether they may also write (D-179). Kept while `answers` is off.
    pub writing: bool,
    /// Whether the end moves while a finding is not done.
    pub until_done: bool,
    /// The service may not have the list of `share_findings` yet.
    pub pending: bool,
}

impl ShareRow {
    pub fn readers(&self) -> Readers {
        Readers::of(self.answers, self.writing)
    }

    /// The list is not sent by itself any more: the service refused it, it is too large, or a backup was restored. It waits
    /// for the person, not for the internet.
    pub fn is_held(&self) -> bool {
        self.pending
            && matches!(
                self.sync_issue,
                Some(SyncIssue::Refused | SyncIssue::TooLarge)
            )
    }
}

/// What a read returns: the stored columns and, last, how many docs travel with the link and how many todos it
/// shows.
const SELECT: &str = "id, item_kind, item_id, title, key, delete_token, expires_at, created_at, updated_at, state, shared_hash, auto_sync, sync_issue, (SELECT COUNT(*) FROM share_docs WHERE share_id = shares.id), (SELECT COUNT(*) FROM share_todos WHERE share_id = shares.id) + (SELECT COUNT(*) FROM share_findings WHERE share_id = shares.id), mark_mode = 'fix', until_done, pending, writing";

const COLUMNS: &str = "id, item_kind, item_id, title, key, delete_token, expires_at, created_at, updated_at, state, shared_hash, auto_sync, sync_issue, mark_mode, until_done, pending, writing";

fn from_row(row: &Row<'_>) -> rusqlite::Result<ShareRow> {
    let unknown = |index: usize, what: &str| {
        rusqlite::Error::FromSqlConversionFailure(
            index,
            rusqlite::types::Type::Text,
            format!("unknown {what}").into(),
        )
    };
    let kind: String = row.get(1)?;
    let state: String = row.get(9)?;
    Ok(ShareRow {
        id: row.get(0)?,
        kind: ShareKind::parse(&kind).ok_or_else(|| unknown(1, "share kind"))?,
        item_id: row.get(2)?,
        title: row.get(3)?,
        key: row.get(4)?,
        delete_token: row.get(5)?,
        expires_at: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
        stored: Stored::parse(&state).ok_or_else(|| unknown(9, "share state"))?,
        shared_hash: row.get(10)?,
        auto_sync: row.get::<_, i64>(11)? != 0,
        sync_issue: row
            .get::<_, Option<String>>(12)?
            .map(|text| SyncIssue::parse(&text).ok_or_else(|| unknown(12, "sync issue")))
            .transpose()?,
        docs: row.get::<_, u32>(13)?,
        items: row.get::<_, u32>(14)?,
        answers: row.get(15)?,
        until_done: row.get(16)?,
        pending: row.get(17)?,
        writing: row.get(18)?,
    })
}

pub(super) fn mark_mode(answers: bool) -> &'static str {
    if answers { "fix" } else { "off" }
}

pub fn insert(conn: &Connection, share: &ShareRow) -> rusqlite::Result<()> {
    conn.execute(
        &format!(
            "INSERT INTO shares ({COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)"
        ),
        params![
            share.id,
            share.kind.as_str(),
            share.item_id,
            share.title,
            share.key,
            share.delete_token,
            share.expires_at,
            share.created_at,
            share.updated_at,
            share.stored.as_str(),
            share.shared_hash,
            i64::from(share.auto_sync),
            share.sync_issue.map(SyncIssue::as_str),
            mark_mode(share.answers),
            i64::from(share.until_done),
            i64::from(share.pending),
            i64::from(share.writing),
        ],
    )?;
    Ok(())
}

pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<ShareRow>> {
    conn.query_row(
        &format!("SELECT {SELECT} FROM shares WHERE id = ?1"),
        [id],
        from_row,
    )
    .optional()
}

/// Every link, the newest first (the list in Settings and the "Shared" marks).
pub fn list(conn: &Connection) -> rusqlite::Result<Vec<ShareRow>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {SELECT} FROM shares ORDER BY created_at DESC, id"
    ))?;
    statement.query_map([], from_row)?.collect()
}

/// The links a condition picks, for the other files of the store.
pub(super) fn list_where<P: rusqlite::Params>(
    conn: &Connection,
    condition: &str,
    params: P,
) -> rusqlite::Result<Vec<ShareRow>> {
    let mut statement = conn.prepare(&format!("SELECT {SELECT} FROM shares WHERE {condition}"))?;
    statement.query_map(params, from_row)?.collect()
}

/// The live link of an item, if it has one.
pub fn active_for_item(
    conn: &Connection,
    kind: ShareKind,
    item_id: &str,
) -> rusqlite::Result<Option<ShareRow>> {
    conn.query_row(
        &format!(
            "SELECT {SELECT} FROM shares WHERE item_kind = ?1 AND item_id = ?2 AND state = 'active'"
        ),
        params![kind.as_str(), item_id],
        from_row,
    )
    .optional()
}

/// The links whose take-back the service has not confirmed yet.
pub fn removing(conn: &Connection) -> rusqlite::Result<Vec<ShareRow>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {SELECT} FROM shares WHERE state = 'removing' ORDER BY updated_at, id"
    ))?;
    statement.query_map([], from_row)?.collect()
}

/// After a successful update: the title the link now shows, and when.
pub fn set_updated(
    conn: &Connection,
    id: &str,
    title: &str,
    updated_at: i64,
    shared_hash: &str,
) -> rusqlite::Result<bool> {
    let changed = conn.execute(
        "UPDATE shares SET title = ?2, updated_at = ?3, shared_hash = ?4, sync_issue = NULL
         WHERE id = ?1 AND state = 'active'",
        params![id, title, updated_at, shared_hash],
    )?;
    Ok(changed > 0)
}

/// Where the members of a link of this kind are kept: the docs that travel with a doc (13D), or the todos of a
/// list (13E). A note has none.
fn member_table(kind: ShareKind) -> Option<(&'static str, &'static str)> {
    match kind {
        ShareKind::Doc => Some(("share_docs", "doc_id")),
        ShareKind::Todos => Some(("share_todos", "todo_id")),
        // Findings keep more than an id: see `store/share_findings.rs`.
        ShareKind::Note | ShareKind::Findings | ShareKind::Project => None,
    }
}

/// The members of a link, in order: for a doc, the docs that travel with it (besides the first) in the order of
/// their numbers on the page; for a list, its todos in the order the author chose them.
pub fn members(
    conn: &Connection,
    kind: ShareKind,
    share_id: &str,
) -> rusqlite::Result<Vec<String>> {
    let Some((table, column)) = member_table(kind) else {
        return Ok(Vec::new());
    };
    let mut statement = conn.prepare(&format!(
        "SELECT {column} FROM {table} WHERE share_id = ?1 ORDER BY position"
    ))?;
    statement.query_map([share_id], |row| row.get(0))?.collect()
}

/// Replaces the members of a link. Their positions follow their order, from 1. A note keeps none.
pub fn set_members(
    conn: &Connection,
    kind: ShareKind,
    share_id: &str,
    ids: &[String],
) -> rusqlite::Result<()> {
    let Some((table, column)) = member_table(kind) else {
        return Ok(());
    };
    conn.execute(
        &format!("DELETE FROM {table} WHERE share_id = ?1"),
        [share_id],
    )?;
    for (index, id) in ids.iter().enumerate() {
        conn.execute(
            &format!("INSERT INTO {table} (share_id, {column}, position) VALUES (?1, ?2, ?3)"),
            params![share_id, id, index as i64 + 1],
        )?;
    }
    Ok(())
}

/// Turns "Update automatically" on or off for a live link. Either way the last problem is forgotten.
pub fn set_auto_sync(conn: &Connection, id: &str, on: bool) -> rusqlite::Result<bool> {
    let changed = conn.execute(
        "UPDATE shares SET auto_sync = ?2, sync_issue = NULL WHERE id = ?1 AND state = 'active'",
        params![id, i64::from(on)],
    )?;
    Ok(changed > 0)
}

/// Records why the last automatic update did not go through, or that it is fine now. A refusal also turns
/// the switch off.
pub fn set_sync_issue(
    conn: &Connection,
    id: &str,
    issue: Option<SyncIssue>,
) -> rusqlite::Result<bool> {
    let changed = conn.execute(
        "UPDATE shares SET sync_issue = ?2,
             auto_sync = CASE WHEN ?2 = 'refused' THEN 0 ELSE auto_sync END
         WHERE id = ?1 AND state = 'active'",
        params![id, issue.map(SyncIssue::as_str)],
    )?;
    Ok(changed > 0)
}

/// The live links that update themselves, oldest first.
pub fn auto_synced(conn: &Connection) -> rusqlite::Result<Vec<ShareRow>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {SELECT} FROM shares WHERE state = 'active' AND auto_sync = 1 ORDER BY updated_at, id"
    ))?;
    statement.query_map([], from_row)?.collect()
}

/// After a successful extension: the end the service now holds.
pub fn set_expires_at(conn: &Connection, id: &str, expires_at: i64) -> rusqlite::Result<bool> {
    let changed = conn.execute(
        "UPDATE shares SET expires_at = ?2 WHERE id = ?1 AND state = 'active'",
        params![id, expires_at],
    )?;
    Ok(changed > 0)
}

/// Takes one link back, locally: it stays until the service confirms.
pub fn set_removing(conn: &Connection, id: &str, now_ms: i64) -> rusqlite::Result<bool> {
    let changed = conn.execute(
        "UPDATE shares SET state = 'removing', updated_at = ?2 WHERE id = ?1 AND state IN ('preparing', 'active')",
        params![id, now_ms],
    )?;
    Ok(changed > 0)
}

/// Takes back every live link of an item (it was deleted). Returns how many.
pub fn set_item_removing(
    conn: &Connection,
    kind: ShareKind,
    item_id: &str,
    now_ms: i64,
) -> rusqlite::Result<usize> {
    conn.execute(
        "UPDATE shares SET state = 'removing', updated_at = ?3
         WHERE item_kind = ?1 AND item_id = ?2 AND state IN ('preparing', 'active')",
        params![kind.as_str(), item_id, now_ms],
    )
}

/// Takes back every link that was being prepared: only for when none is being made now. Returns how many.
pub fn set_interrupted_removing(conn: &Connection, now_ms: i64) -> rusqlite::Result<usize> {
    conn.execute(
        "UPDATE shares SET state = 'removing', updated_at = ?1 WHERE state = 'preparing'",
        [now_ms],
    )
}

/// Puts `stand_in` for `value` in the title kept with the links of an item.
pub fn scrub_title(
    conn: &Connection,
    kind: ShareKind,
    item_id: &str,
    value: &str,
    stand_in: &str,
) -> rusqlite::Result<usize> {
    conn.execute(
        "UPDATE shares SET title = replace(title, ?3, ?4)
         WHERE item_kind = ?1 AND item_id = ?2 AND instr(title, ?3) > 0",
        params![kind.as_str(), item_id, value, stand_in],
    )
}

pub fn delete(conn: &Connection, id: &str) -> rusqlite::Result<bool> {
    Ok(conn.execute("DELETE FROM shares WHERE id = ?1", [id])? > 0)
}

/// Drops the live links that ended more than `ENDED_KEPT_MS` ago: the service has long deleted them, so there is
/// nothing left to take back. Returns how many.
pub fn delete_forgotten(conn: &Connection, now_ms: i64) -> rusqlite::Result<usize> {
    conn.execute(
        "DELETE FROM shares WHERE state = 'active' AND expires_at <= ?1 - ?2",
        params![now_ms, ENDED_KEPT_MS],
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::db;

    fn row(id: &str, item: &str, created: i64) -> ShareRow {
        ShareRow {
            id: id.into(),
            kind: ShareKind::Doc,
            item_id: item.into(),
            title: "Plan".into(),
            key: "key".into(),
            delete_token: "token".into(),
            expires_at: 1_000,
            created_at: created,
            updated_at: created,
            stored: Stored::Active,
            shared_hash: Some("hash".into()),
            auto_sync: false,
            sync_issue: None,
            docs: 0,
            items: 0,
            answers: false,
            writing: false,
            until_done: false,
            pending: false,
        }
    }

    #[test]
    fn a_row_is_stored_and_read_back_whole() {
        let conn = db::open_in_memory().unwrap();
        insert(&conn, &row("a", "doc-1", 5)).unwrap();
        assert_eq!(get(&conn, "a").unwrap(), Some(row("a", "doc-1", 5)));
        assert_eq!(get(&conn, "missing").unwrap(), None);
    }

    #[test]
    fn the_members_of_a_link_are_kept_per_kind_in_order() {
        let conn = db::open_in_memory().unwrap();
        insert(&conn, &row("a", "d1", 1)).unwrap();
        let mut list = row("l", "space-1", 2);
        list.kind = ShareKind::Todos;
        insert(&conn, &list).unwrap();
        let ids = |names: &[&str]| names.iter().map(|n| (*n).to_owned()).collect::<Vec<_>>();
        set_members(&conn, ShareKind::Doc, "a", &ids(&["d3", "d2"])).unwrap();
        set_members(&conn, ShareKind::Todos, "l", &ids(&["t2", "t1", "t3"])).unwrap();
        assert_eq!(members(&conn, ShareKind::Doc, "a").unwrap(), ["d3", "d2"]);
        assert_eq!(
            members(&conn, ShareKind::Todos, "l").unwrap(),
            ["t2", "t1", "t3"]
        );
        assert_eq!(
            members(&conn, ShareKind::Todos, "a").unwrap(),
            Vec::<String>::new()
        );
        let got = get(&conn, "l").unwrap().unwrap();
        assert_eq!((got.docs, got.items), (0, 3));
        assert_eq!(get(&conn, "a").unwrap().unwrap().docs, 2);
        // Replacing them renumbers; a note keeps none and asking is not an error.
        set_members(&conn, ShareKind::Todos, "l", &ids(&["t3"])).unwrap();
        assert_eq!(members(&conn, ShareKind::Todos, "l").unwrap(), ["t3"]);
        set_members(&conn, ShareKind::Note, "a", &ids(&["x"])).unwrap();
        assert_eq!(
            members(&conn, ShareKind::Note, "a").unwrap(),
            Vec::<String>::new()
        );
    }

    #[test]
    fn the_list_is_newest_first() {
        let conn = db::open_in_memory().unwrap();
        insert(&conn, &row("old", "d1", 1)).unwrap();
        insert(&conn, &row("new", "d2", 9)).unwrap();
        let ids: Vec<String> = list(&conn).unwrap().into_iter().map(|r| r.id).collect();
        assert_eq!(ids, ["new", "old"]);
    }

    #[test]
    fn an_item_has_one_live_link_and_taking_it_back_frees_the_place() {
        let conn = db::open_in_memory().unwrap();
        insert(&conn, &row("a", "d1", 1)).unwrap();
        assert!(insert(&conn, &row("b", "d1", 2)).is_err());
        assert_eq!(
            active_for_item(&conn, ShareKind::Doc, "d1")
                .unwrap()
                .unwrap()
                .id,
            "a"
        );
        assert_eq!(active_for_item(&conn, ShareKind::Note, "d1").unwrap(), None);

        assert!(set_removing(&conn, "a", 7).unwrap());
        assert!(
            !set_removing(&conn, "a", 8).unwrap(),
            "only a live link can start being removed"
        );
        assert_eq!(active_for_item(&conn, ShareKind::Doc, "d1").unwrap(), None);
        insert(&conn, &row("b", "d1", 9)).unwrap();
        assert_eq!(removing(&conn).unwrap().len(), 1);
    }

    #[test]
    fn deleting_an_item_takes_back_all_its_live_links_and_no_others() {
        let conn = db::open_in_memory().unwrap();
        insert(&conn, &row("a", "d1", 1)).unwrap();
        insert(&conn, &row("other", "d2", 2)).unwrap();
        assert_eq!(
            set_item_removing(&conn, ShareKind::Doc, "d1", 5).unwrap(),
            1
        );
        assert_eq!(
            set_item_removing(&conn, ShareKind::Doc, "d1", 6).unwrap(),
            0
        );
        let states: Vec<(String, Stored)> = list(&conn)
            .unwrap()
            .into_iter()
            .map(|r| (r.id, r.stored))
            .collect();
        assert!(states.contains(&("a".into(), Stored::Removing)));
        assert!(states.contains(&("other".into(), Stored::Active)));
    }

    #[test]
    fn an_update_changes_the_title_and_time_of_a_live_link_only() {
        let conn = db::open_in_memory().unwrap();
        insert(&conn, &row("a", "d1", 1)).unwrap();
        assert!(set_updated(&conn, "a", "New", 50, "h2").unwrap());
        let got = get(&conn, "a").unwrap().unwrap();
        assert_eq!(
            (got.title.as_str(), got.updated_at, got.created_at),
            ("New", 50, 1)
        );
        set_removing(&conn, "a", 60).unwrap();
        assert!(!set_updated(&conn, "a", "Later", 70, "h3").unwrap());
        assert!(!set_updated(&conn, "missing", "x", 70, "h").unwrap());
    }

    #[test]
    fn rows_are_deleted_one_at_a_time_and_long_ended_live_ones_are_forgotten() {
        let conn = db::open_in_memory().unwrap();
        insert(&conn, &row("ended", "d1", 1)).unwrap(); // ends at 1_000
        let mut recent = row("recent", "d2", 2);
        recent.expires_at = ENDED_KEPT_MS + 10_000;
        insert(&conn, &recent).unwrap();
        let mut waiting = row("waiting", "d3", 3);
        waiting.stored = Stored::Removing;
        insert(&conn, &waiting).unwrap();

        // Nothing is forgotten before a week has passed since it ended.
        assert_eq!(
            delete_forgotten(&conn, 1_000 + ENDED_KEPT_MS - 1).unwrap(),
            0
        );
        // After it, only the ended live one goes; a removing one stays until the service confirms.
        assert_eq!(delete_forgotten(&conn, 1_000 + ENDED_KEPT_MS).unwrap(), 1);
        assert!(get(&conn, "ended").unwrap().is_none());
        assert!(get(&conn, "waiting").unwrap().is_some());

        assert!(delete(&conn, "waiting").unwrap());
        assert!(!delete(&conn, "waiting").unwrap());
    }
}
