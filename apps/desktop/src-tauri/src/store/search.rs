//! Full-text search over todos, notes and docs (FTS5), best matches first.

use rusqlite::{Connection, params};

use crate::domain::model::{SearchHit, SearchKind};

/// `fts_query` must come from `domain::search::to_fts_query`, never from raw user input.
pub fn search(
    conn: &Connection,
    fts_query: &str,
    space_id: Option<&str>,
    limit: i64,
) -> rusqlite::Result<Vec<SearchHit>> {
    let mut statement = conn.prepare(
        "SELECT 'todo', t.id, t.space_id, t.title, snippet(todos_fts, -1, '', '', '…', 10), bm25(todos_fts) AS rank
           FROM todos_fts JOIN todos t ON t.rowid = todos_fts.rowid
          WHERE todos_fts MATCH ?1 AND t.deleted_at IS NULL AND (?2 IS NULL OR t.space_id = ?2)
         UNION ALL
         SELECT 'note', n.id, n.space_id, n.title, snippet(notes_fts, -1, '', '', '…', 10), bm25(notes_fts) AS rank
           FROM notes_fts JOIN notes n ON n.rowid = notes_fts.rowid
          WHERE notes_fts MATCH ?1 AND n.deleted_at IS NULL AND (?2 IS NULL OR n.space_id = ?2)
         UNION ALL
         SELECT 'doc', d.id, d.space_id, d.title, snippet(docs_fts, -1, '', '', '…', 10), bm25(docs_fts, 5.0, 1.0) AS rank
           FROM docs_fts JOIN docs d ON d.rowid = docs_fts.rowid
          WHERE docs_fts MATCH ?1 AND d.deleted_at IS NULL AND (?2 IS NULL OR d.space_id = ?2)
         ORDER BY rank LIMIT ?3",
    )?;
    statement
        .query_map(params![fts_query, space_id, limit], |row| {
            let kind: String = row.get(0)?;
            Ok(SearchHit {
                kind: match kind.as_str() {
                    "note" => SearchKind::Note,
                    "doc" => SearchKind::Doc,
                    _ => SearchKind::Todo,
                },
                id: row.get(1)?,
                space_id: row.get(2)?,
                title: row.get(3)?,
                snippet: row.get(4)?,
            })
        })?
        .collect()
}
