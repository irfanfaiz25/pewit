//! Search across todos, notes and docs.

use super::Services;
use crate::domain::error::AppError;
use crate::domain::model::{SearchHit, SearchKind};
use crate::domain::{search, validation};
use crate::store::search as store;

const LIMIT: i64 = 30;

impl Services {
    /// Best matches first. Words are matched as prefixes of the last word, so it works while typing.
    /// Anything that is not a word is ignored; a query with no words finds nothing.
    pub fn search(&self, query: &str, space_id: Option<&str>) -> Result<Vec<SearchHit>, AppError> {
        self.search_with(query, space_id, LIMIT, true, None)
    }

    /// `search` for an agent: one kind in one Space, and private notes are not looked at (D-199).
    pub(super) fn search_open(
        &self,
        query: &str,
        space_id: &str,
        kind: SearchKind,
        limit: usize,
    ) -> Result<Vec<SearchHit>, AppError> {
        let limit = i64::try_from(limit).unwrap_or(LIMIT);
        self.search_with(query, Some(space_id), limit, false, Some(kind))
    }

    fn search_with(
        &self,
        query: &str,
        space_id: Option<&str>,
        limit: i64,
        private_too: bool,
        kind: Option<SearchKind>,
    ) -> Result<Vec<SearchHit>, AppError> {
        let query = validation::search_query(query)?;
        let Some(fts) = search::to_fts_query(&query) else {
            return Ok(Vec::new());
        };
        self.read(|conn, _| {
            Ok(store::search(
                conn,
                &fts,
                space_id,
                limit,
                private_too,
                kind,
            )?)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::error::{Field, Reason};
    use crate::domain::model::{NewNote, NewSpace, NewTodo, SearchKind};
    use crate::services::testing::fixture;

    fn setup() -> (Services, String) {
        let (services, _) = fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap();
        for title in [
            "Review checkout form",
            "Pay electricity bill",
            "Café meeting",
        ] {
            services
                .todos_create(NewTodo {
                    space_id: space.id.clone(),
                    title: title.into(),
                    notes: None,
                    due_date: None,
                    due_time: None,
                })
                .unwrap();
        }
        services
            .notes_create(NewNote {
                space_id: space.id.clone(),
                title: Some("Payment callback".into()),
                body: Some("Use a tunnel to receive the checkout callback".into()),
            })
            .unwrap();
        (services, space.id)
    }

    #[test]
    fn finds_todos_and_notes_and_labels_them() {
        let (services, _) = setup();
        let hits = services.search("checkout", None).unwrap();
        assert_eq!(hits.len(), 2);
        assert!(
            hits.iter()
                .any(|hit| hit.kind == SearchKind::Todo && hit.title == "Review checkout form")
        );
        assert!(
            hits.iter()
                .any(|hit| hit.kind == SearchKind::Note && hit.title == "Payment callback")
        );
    }

    #[test]
    fn the_last_word_matches_as_a_prefix() {
        let (services, _) = setup();
        assert_eq!(services.search("elec", None).unwrap().len(), 1);
        assert_eq!(services.search("review chec", None).unwrap().len(), 1);
        assert!(
            services.search("chec review", None).unwrap().is_empty(),
            "only the last word is a prefix"
        );
    }

    #[test]
    fn accents_and_case_do_not_matter() {
        let (services, _) = setup();
        assert_eq!(services.search("CAFE", None).unwrap().len(), 1);
    }

    #[test]
    fn deleted_items_and_other_spaces_are_not_found() {
        let (services, space) = setup();
        let hits = services.search("electricity", None).unwrap();
        services.todos_delete(&hits[0].id).unwrap();
        assert!(services.search("electricity", None).unwrap().is_empty());

        let home = services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap();
        assert!(
            services
                .search("checkout", Some(&home.id))
                .unwrap()
                .is_empty()
        );
        assert_eq!(services.search("checkout", Some(&space)).unwrap().len(), 2);
    }

    #[test]
    fn edits_are_searchable_at_once() {
        let (services, _) = setup();
        let todo = services.search("electricity", None).unwrap().remove(0);
        services
            .todos_update(
                &todo.id,
                crate::domain::model::TodoPatch {
                    title: Some("Pay water bill".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert!(services.search("electricity", None).unwrap().is_empty());
        assert_eq!(services.search("water", None).unwrap().len(), 1);
    }

    #[test]
    fn hostile_or_empty_queries_are_harmless() {
        let (services, _) = setup();
        for query in [
            "",
            "   ",
            "\"",
            "*",
            "a OR",
            "NEAR(",
            "title:x",
            "-",
            "(((",
            "\u{0}",
            "' OR 1=1 --",
        ] {
            assert!(services.search(query, None).is_ok(), "{query:?}");
        }
        assert!(services.search("", None).unwrap().is_empty());
        assert_eq!(
            services.search(&"x".repeat(201), None),
            Err(AppError::invalid(Field::Query, Reason::TooLong))
        );
    }
}

#[cfg(test)]
mod doc_tests {
    use std::fs;

    use crate::domain::civil::days;

    use super::*;
    use crate::domain::model::{NewDoc, NewNote, NewSpace, SearchKind};
    use crate::services::testing::docs_fixture;
    use crate::store::docfiles::testing::TempDocs;

    fn setup() -> (
        Services,
        std::sync::Arc<crate::domain::clock::testing::FixedClock>,
        TempDocs,
        String,
    ) {
        let (services, clock, temp) = docs_fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap()
            .id;
        (services, clock, temp, space)
    }

    fn doc(
        services: &Services,
        space: &str,
        title: &str,
        content: &str,
    ) -> crate::domain::model::Doc {
        services
            .docs_create(NewDoc {
                space_id: space.into(),
                title: title.into(),
                content: Some(content.into()),
            })
            .unwrap()
    }

    fn indexed(services: &Services) -> i64 {
        services
            .read(|conn, _| Ok(conn.query_row("SELECT COUNT(*) FROM docs_fts", [], |r| r.get(0))?))
            .unwrap()
    }

    fn kinds(services: &Services, query: &str) -> Vec<(SearchKind, String)> {
        services
            .search(query, None)
            .unwrap()
            .into_iter()
            .map(|hit| (hit.kind, hit.title))
            .collect()
    }

    #[test]
    fn a_doc_is_found_by_a_word_in_its_text_and_by_its_title() {
        let (services, _, _temp, space) = setup();
        doc(
            &services,
            &space,
            "Roadmap",
            "# Roadmap\n\nship the invoicing module in March",
        );
        assert_eq!(
            kinds(&services, "invoicing"),
            [(SearchKind::Doc, "Roadmap".into())]
        );
        assert_eq!(
            kinds(&services, "road"),
            [(SearchKind::Doc, "Roadmap".into())],
            "as a prefix"
        );
        let hit = services.search("invoicing", None).unwrap().remove(0);
        assert!(hit.snippet.contains("invoicing"));
        assert_eq!(hit.space_id, space);
    }

    #[test]
    fn accents_and_case_do_not_matter() {
        let (services, _, _temp, space) = setup();
        doc(&services, &space, "Menu", "Café Évaluation");
        assert_eq!(kinds(&services, "cafe").len(), 1);
        assert_eq!(kinds(&services, "EVALUATION").len(), 1);
    }

    #[test]
    fn the_title_counts_for_more_than_the_text() {
        let (services, _, _temp, space) = setup();
        doc(
            &services,
            &space,
            "Other",
            "a long text that mentions budget once",
        );
        doc(&services, &space, "Budget", "short");
        let titles: Vec<String> = services
            .search("budget", None)
            .unwrap()
            .into_iter()
            .map(|hit| hit.title)
            .collect();
        assert_eq!(titles, ["Budget", "Other"]);
    }

    #[test]
    fn a_save_replaces_what_is_found() {
        let (services, _, _temp, space) = setup();
        let d = doc(&services, &space, "Plan", "old unicorn text");
        services
            .docs_save(&d.id, "new dragon text", &d.content_hash)
            .unwrap();
        assert!(kinds(&services, "unicorn").is_empty());
        assert_eq!(kinds(&services, "dragon").len(), 1);
    }

    #[test]
    fn a_rename_changes_the_title_that_is_found_and_keeps_the_text() {
        let (services, _, _temp, space) = setup();
        let d = doc(&services, &space, "Plan", "contains zeppelin");
        services.docs_rename(&d.id, "Roadmap").unwrap();
        assert_eq!(
            kinds(&services, "roadmap"),
            [(SearchKind::Doc, "Roadmap".into())]
        );
        assert_eq!(kinds(&services, "zeppelin").len(), 1);
        assert!(kinds(&services, "plan").is_empty());
    }

    #[test]
    fn a_deleted_doc_is_not_found_and_is_again_when_restored() {
        let (services, _, _temp, space) = setup();
        let d = doc(&services, &space, "Plan", "contains zeppelin");
        services.docs_delete(&d.id).unwrap();
        assert!(kinds(&services, "zeppelin").is_empty());
        services.docs_restore(&d.id).unwrap();
        assert_eq!(kinds(&services, "zeppelin").len(), 1);
    }

    #[test]
    fn purging_a_doc_takes_it_out_of_the_index_too() {
        let (services, clock, _temp, space) = setup();
        let d = doc(&services, &space, "Plan", "text");
        services.docs_delete(&d.id).unwrap();
        assert_eq!(
            indexed(&services),
            1,
            "a deleted doc stays in the index for now"
        );
        clock.advance(days(31));
        services.purge_deleted().unwrap();
        assert_eq!(indexed(&services), 0);
    }

    #[test]
    fn the_search_can_be_limited_to_one_space() {
        let (services, _, _temp, work) = setup();
        let home = services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap()
            .id;
        doc(&services, &work, "A", "common word");
        doc(&services, &home, "B", "common word");
        assert_eq!(services.search("common", None).unwrap().len(), 2);
        let only_home = services.search("common", Some(&home)).unwrap();
        assert_eq!(only_home.len(), 1);
        assert_eq!(only_home[0].title, "B");
    }

    #[test]
    fn files_changed_outside_pewit_are_searchable_after_the_sync() {
        use crate::domain::docpath::SyncTarget;
        let (services, _, temp, space) = setup();
        doc(&services, &space, "Plan", "original");
        // A new file, an edit, and a text that is not text.
        fs::write(
            temp.files.root().join("Work/ideas.md"),
            "# Ideas\n\nabout narwhals",
        )
        .unwrap();
        fs::write(
            temp.files.root().join("Work/plan.md"),
            "edited about manatees",
        )
        .unwrap();
        fs::write(temp.files.root().join("Work/binary.md"), [0xff, 0xfe, 0x00]).unwrap();
        services
            .docs_sync(&[SyncTarget::Folder {
                folder: "Work".into(),
            }])
            .unwrap();
        assert_eq!(
            kinds(&services, "narwhals"),
            [(SearchKind::Doc, "Ideas".into())]
        );
        assert_eq!(
            kinds(&services, "manatees"),
            [(SearchKind::Doc, "Plan".into())]
        );
        assert!(kinds(&services, "original").is_empty());
        assert_eq!(
            indexed(&services),
            2,
            "the file that is not text is not indexed"
        );
    }

    #[test]
    fn docs_without_an_entry_are_filled_in_at_startup_and_only_once() {
        let (services, _, _temp, space) = setup();
        doc(&services, &space, "One", "findme alpha");
        doc(&services, &space, "Two", "findme beta");
        // As it is for docs made before the index existed.
        services
            .write(|tx, _, _| Ok(tx.execute("DELETE FROM docs_fts", [])?))
            .unwrap();
        assert!(kinds(&services, "findme").is_empty());
        assert_eq!(services.docs_reindex_missing().unwrap(), 2);
        assert_eq!(kinds(&services, "findme").len(), 2);
        assert_eq!(services.docs_reindex_missing().unwrap(), 0);
    }

    #[test]
    fn a_doc_whose_file_cannot_be_read_waits_without_failing_the_others() {
        let (services, _, temp, space) = setup();
        doc(&services, &space, "One", "findme");
        doc(&services, &space, "Two", "findme");
        services
            .write(|tx, _, _| Ok(tx.execute("DELETE FROM docs_fts", [])?))
            .unwrap();
        fs::remove_file(temp.files.root().join("Work/one.md")).unwrap();
        assert_eq!(services.docs_reindex_missing().unwrap(), 1);
        assert_eq!(
            kinds(&services, "findme"),
            [(SearchKind::Doc, "Two".into())]
        );
    }

    #[test]
    fn a_promoted_note_is_found_as_a_doc_and_no_longer_as_a_note() {
        let (services, _, _temp, space) = setup();
        let note = services
            .notes_create(NewNote {
                space_id: space.clone(),
                title: Some("Idea".into()),
                body: Some("about axolotls".into()),
            })
            .unwrap();
        assert_eq!(
            kinds(&services, "axolotls"),
            [(SearchKind::Note, "Idea".into())]
        );
        services.notes_promote(&note.id).unwrap();
        assert_eq!(
            kinds(&services, "axolotls"),
            [(SearchKind::Doc, "Idea".into())]
        );
    }

    #[test]
    fn todos_notes_and_docs_come_back_together() {
        let (services, _, _temp, space) = setup();
        services
            .notes_create(NewNote {
                space_id: space.clone(),
                title: Some("Pelican note".into()),
                body: None,
            })
            .unwrap();
        doc(&services, &space, "Pelican doc", "text");
        let kinds: Vec<SearchKind> = services
            .search("pelican", None)
            .unwrap()
            .into_iter()
            .map(|hit| hit.kind)
            .collect();
        assert!(kinds.contains(&SearchKind::Note) && kinds.contains(&SearchKind::Doc));
    }
}
