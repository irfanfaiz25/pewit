//! A note that grows into a doc.
//!
//! Both steps run in one transaction: either the note is deleted and the doc exists, or nothing
//! changed. The note is only soft-deleted, so the move can be undone.

use super::Services;
use super::note_outlet::{Outlet, leaving};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::model::{Note, PromotedNote};
use crate::domain::promote::doc_from_note;
use crate::domain::share::ShareKind;
use crate::store::notes as notes_store;

impl Services {
    /// Makes a doc of the note in the same Space (see `doc_from_note`) and deletes the note.
    pub fn notes_promote(&self, note_id: &str) -> Result<PromotedNote, AppError> {
        self.write(|tx, moment, ids| {
            let note =
                notes_store::get(tx, note_id)?.ok_or_else(|| AppError::not_found(Entity::Note))?;
            // A doc is a file that agents and links can read.
            let note = leaving(note, Outlet::Doc)
                .ok_or_else(|| AppError::invalid(Field::Body, Reason::Private))?;
            let (title, content) = doc_from_note(&note.title, &note.body);
            // The database step first: if the doc cannot be made, the whole transaction is undone,
            // and no file was written yet.
            notes_store::set_deleted(tx, note_id, Some(moment.now_ms), moment.now_ms)?;
            // A note that became a doc is no longer the note: its links are taken back (the doc can be shared).
            self.shares_take_back_item(tx, moment, ShareKind::Note, note_id)?;
            let doc = self.create_doc(tx, moment, ids, &note.space_id, &title, &content)?;
            Ok(PromotedNote { note, doc })
        })
    }

    /// Undoes `notes_promote`: the doc goes to the trash and the note is back, as one step.
    pub fn notes_unpromote(&self, note_id: &str, doc_id: &str) -> Result<Note, AppError> {
        self.write(|tx, moment, _| {
            notes_store::get_deleted(tx, note_id)?
                .ok_or_else(|| AppError::not_found(Entity::Note))?;
            notes_store::set_deleted(tx, note_id, None, moment.now_ms)?;
            self.delete_doc(tx, moment, doc_id)?;
            notes_store::get(tx, note_id)?.ok_or_else(|| AppError::not_found(Entity::Note))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::model::{NewNote, NewSpace};
    use crate::services::testing::docs_fixture;

    fn setup() -> (Services, crate::store::docfiles::testing::TempDocs, String) {
        let (services, _, temp) = docs_fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap()
            .id;
        (services, temp, space)
    }

    fn note(services: &Services, space: &str, title: &str, body: &str) -> Note {
        services
            .notes_create(NewNote {
                space_id: space.into(),
                title: Some(title.into()),
                body: Some(body.into()),
            })
            .unwrap()
    }

    #[test]
    fn a_note_becomes_a_doc_in_the_same_space_and_leaves_the_notes() {
        let (services, temp, space) = setup();
        let n = note(&services, &space, "Weekly plan", "- one\n- two");
        let promoted = services.notes_promote(&n.id).unwrap();

        assert_eq!(promoted.note.id, n.id);
        assert_eq!(promoted.doc.title, "Weekly plan");
        assert_eq!(promoted.doc.space_id, space);
        assert_eq!(promoted.doc.path, "Work/weekly-plan.md");
        assert_eq!(
            std::fs::read_to_string(temp.files.root().join("Work/weekly-plan.md")).unwrap(),
            "# Weekly plan\n\n- one\n- two\n"
        );
        assert!(services.notes_list(None).unwrap().is_empty());
        assert_eq!(services.docs_list(None).unwrap().len(), 1);
        assert_eq!(
            services
                .docs_read(&promoted.doc.id)
                .unwrap()
                .doc
                .content_hash,
            promoted.doc.content_hash
        );
    }

    #[test]
    fn a_note_without_a_title_keeps_its_text_and_is_named_by_its_first_line() {
        let (services, temp, space) = setup();
        let n = note(&services, &space, "", "Call the vendor\nabout the invoice");
        let promoted = services.notes_promote(&n.id).unwrap();
        assert_eq!(promoted.doc.title, "Call the vendor");
        assert_eq!(
            std::fs::read_to_string(temp.files.root().join("Work/call-the-vendor.md")).unwrap(),
            "Call the vendor\nabout the invoice\n"
        );
    }

    #[test]
    fn two_notes_with_the_same_title_make_two_docs() {
        let (services, _, space) = setup();
        let a = note(&services, &space, "Plan", "a");
        let b = note(&services, &space, "Plan", "b");
        let first = services.notes_promote(&a.id).unwrap();
        let second = services.notes_promote(&b.id).unwrap();
        assert_eq!(first.doc.path, "Work/plan.md");
        assert_eq!(second.doc.path, "Work/plan-2.md");
    }

    #[test]
    fn promoting_the_same_note_twice_or_a_missing_one_is_refused_and_changes_nothing() {
        let (services, temp, space) = setup();
        let n = note(&services, &space, "Plan", "x");
        services.notes_promote(&n.id).unwrap();
        assert_eq!(
            services.notes_promote(&n.id),
            Err(AppError::not_found(Entity::Note))
        );
        assert_eq!(
            services.notes_promote("ghost"),
            Err(AppError::not_found(Entity::Note))
        );
        assert_eq!(services.docs_list(None).unwrap().len(), 1);
        let files = std::fs::read_dir(temp.files.root().join("Work"))
            .unwrap()
            .count();
        assert_eq!(files, 1);
    }

    #[test]
    fn if_the_doc_cannot_be_made_the_note_stays_and_no_file_is_left() {
        let (services, temp, space) = setup();
        let n = note(&services, &space, "Plan", "x");
        // A file where the Space folder should be makes the folder impossible.
        std::fs::create_dir_all(temp.files.root()).unwrap();
        std::fs::write(temp.files.root().join("Work"), "in the way").unwrap();
        assert_eq!(services.notes_promote(&n.id), Err(AppError::Storage));
        assert_eq!(
            services.notes_list(None).unwrap().len(),
            1,
            "the note is still there"
        );
        assert!(services.docs_list(None).unwrap().is_empty());
    }

    #[test]
    fn the_move_can_be_undone_in_one_step() {
        let (services, temp, space) = setup();
        let n = note(&services, &space, "Plan", "keep me");
        let promoted = services.notes_promote(&n.id).unwrap();
        let back = services.notes_unpromote(&n.id, &promoted.doc.id).unwrap();

        assert_eq!(
            (back.title.as_str(), back.body.as_str()),
            ("Plan", "keep me")
        );
        assert_eq!(services.notes_list(None).unwrap().len(), 1);
        assert!(services.docs_list(None).unwrap().is_empty());
        assert!(
            !temp.files.root().join("Work/plan.md").exists(),
            "the file went to the trash"
        );
    }

    #[test]
    fn an_undo_that_cannot_find_the_doc_changes_nothing() {
        let (services, _, space) = setup();
        let n = note(&services, &space, "Plan", "x");
        services.notes_promote(&n.id).unwrap();
        assert_eq!(
            services.notes_unpromote(&n.id, "ghost"),
            Err(AppError::not_found(Entity::Doc))
        );
        assert!(
            services.notes_list(None).unwrap().is_empty(),
            "the note is not half restored"
        );
        assert_eq!(services.docs_list(None).unwrap().len(), 1);
    }

    #[test]
    fn a_pinned_note_and_a_long_body_are_promoted_whole() {
        let (services, temp, space) = setup();
        let body = "line\n".repeat(20_000);
        let n = note(&services, &space, "Big", &body);
        services.notes_set_pinned(&n.id, true).unwrap();
        let promoted = services.notes_promote(&n.id).unwrap();
        let text = std::fs::read_to_string(temp.files.root().join(&promoted.doc.path)).unwrap();
        assert_eq!(text, format!("# Big\n\n{body}"));
    }
}
