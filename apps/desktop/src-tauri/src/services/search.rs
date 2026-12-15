//! Search across todos and notes.

use super::Services;
use crate::domain::error::AppError;
use crate::domain::model::SearchHit;
use crate::domain::{search, validation};
use crate::store::search as store;

const LIMIT: i64 = 30;

impl Services {
    /// Best matches first. Words are matched as prefixes of the last word, so it works while typing.
    /// Anything that is not a word is ignored; a query with no words finds nothing.
    pub fn search(&self, query: &str, space_id: Option<&str>) -> Result<Vec<SearchHit>, AppError> {
        let query = validation::search_query(query)?;
        let Some(fts) = search::to_fts_query(&query) else {
            return Ok(Vec::new());
        };
        self.read(|conn, _| Ok(store::search(conn, &fts, space_id, LIMIT)?))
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
