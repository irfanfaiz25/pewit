//! Notes: create, edit, pin, move to another Space, delete and undo.

use super::Services;
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{NewNote, Note, NoteColor, NotePatch};
use crate::domain::validation;
use crate::store::{notes as store, spaces};

fn existing(conn: &rusqlite::Connection, id: &str) -> Result<Note, AppError> {
    store::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Note))
}

fn require_space(conn: &rusqlite::Connection, id: &str) -> Result<(), AppError> {
    spaces::get(conn, id)?
        .map(|_| ())
        .ok_or_else(|| AppError::not_found(Entity::Space))
}

impl Services {
    pub fn notes_list(&self, space_id: Option<&str>) -> Result<Vec<Note>, AppError> {
        self.read(|conn, _| Ok(store::list(conn, space_id)?))
    }

    pub fn notes_create(&self, new: NewNote) -> Result<Note, AppError> {
        let title = new
            .title
            .as_deref()
            .map(validation::note_title)
            .transpose()?
            .unwrap_or_default();
        let body = new
            .body
            .as_deref()
            .map(validation::note_body)
            .transpose()?
            .unwrap_or_default();
        self.write(|tx, moment, ids| {
            require_space(tx, &new.space_id)?;
            let note = Note {
                id: ids.new_id(),
                space_id: new.space_id.clone(),
                title,
                body,
                pinned: false,
                color: NoteColor::None,
                popped: false,
                created_at: moment.now_ms,
                updated_at: moment.now_ms,
            };
            store::insert(tx, &note)?;
            Ok(note)
        })
    }

    pub fn notes_update(&self, id: &str, patch: NotePatch) -> Result<Note, AppError> {
        let title = patch
            .title
            .as_deref()
            .map(validation::note_title)
            .transpose()?;
        let body = patch
            .body
            .as_deref()
            .map(validation::note_body)
            .transpose()?;
        self.write(|tx, moment, _| {
            let mut note = existing(tx, id)?;
            if let Some(title) = title {
                note.title = title;
            }
            if let Some(body) = body {
                note.body = body;
            }
            if let Some(space_id) = patch.space_id {
                require_space(tx, &space_id)?;
                note.space_id = space_id;
            }
            note.updated_at = moment.now_ms;
            store::update_fields(tx, &note)?;
            Ok(note)
        })
    }

    pub fn notes_set_pinned(&self, id: &str, pinned: bool) -> Result<Note, AppError> {
        self.write(|tx, moment, _| {
            let mut note = existing(tx, id)?;
            if note.pinned != pinned {
                store::set_pinned(tx, id, pinned, moment.now_ms)?;
                note.pinned = pinned;
                note.updated_at = moment.now_ms;
            }
            Ok(note)
        })
    }

    /// Gives a note one of the eight paper colours, or none (D-069).
    pub fn notes_set_color(&self, id: &str, color: NoteColor) -> Result<Note, AppError> {
        self.write(|tx, _, _| {
            let mut note = existing(tx, id)?;
            if note.color != color {
                store::set_color(tx, id, color)?;
                note.color = color;
            }
            Ok(note)
        })
    }

    pub fn notes_delete(&self, id: &str) -> Result<Note, AppError> {
        self.write(|tx, moment, _| {
            let note = existing(tx, id)?;
            store::set_deleted(tx, id, Some(moment.now_ms), moment.now_ms)?;
            Ok(note)
        })
    }

    pub fn notes_restore(&self, id: &str) -> Result<Note, AppError> {
        self.write(|tx, moment, _| {
            store::get_deleted(tx, id)?.ok_or_else(|| AppError::not_found(Entity::Note))?;
            store::set_deleted(tx, id, None, moment.now_ms)?;
            existing(tx, id)
        })
    }
}

#[cfg(test)]
mod tests {
    use crate::domain::civil::minutes;

    use super::*;
    use crate::domain::error::{Field, Reason};
    use crate::domain::model::NewSpace;
    use crate::services::testing::fixture;

    fn setup() -> (
        Services,
        std::sync::Arc<crate::domain::clock::testing::FixedClock>,
        String,
    ) {
        let (services, clock) = fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap();
        (services, clock, space.id)
    }

    #[test]
    fn a_colour_is_kept_and_does_not_move_the_note_in_the_list() {
        let (services, clock, space) = setup();
        let first = services.notes_create(note(&space, "First", "")).unwrap();
        clock.advance(minutes(1));
        services.notes_create(note(&space, "Second", "")).unwrap();

        let coloured = services
            .notes_set_color(&first.id, NoteColor::Sage)
            .unwrap();
        assert_eq!(coloured.color, NoteColor::Sage);
        assert_eq!(coloured.updated_at, first.updated_at);
        let listed = services.notes_list(Some(&space)).unwrap();
        assert_eq!(
            listed
                .iter()
                .map(|n| (n.title.as_str(), n.color))
                .collect::<Vec<_>>(),
            [("Second", NoteColor::None), ("First", NoteColor::Sage)]
        );
        assert_eq!(
            services.notes_set_color("ghost", NoteColor::Rose),
            Err(AppError::not_found(Entity::Note))
        );
    }

    fn note(space_id: &str, title: &str, body: &str) -> NewNote {
        NewNote {
            space_id: space_id.into(),
            title: Some(title.into()),
            body: Some(body.into()),
        }
    }

    fn titles(notes: &[Note]) -> Vec<&str> {
        notes.iter().map(|note| note.title.as_str()).collect()
    }

    #[test]
    fn a_note_can_start_empty_and_keeps_its_line_breaks() {
        let (services, _, space) = setup();
        let empty = services
            .notes_create(NewNote {
                space_id: space.clone(),
                title: None,
                body: None,
            })
            .unwrap();
        assert_eq!(
            (empty.title.as_str(), empty.body.as_str(), empty.pinned),
            ("", "", false)
        );
        let written = services
            .notes_create(note(&space, " Ideas ", "one\n\ntwo"))
            .unwrap();
        assert_eq!(
            (written.title.as_str(), written.body.as_str()),
            ("Ideas", "one\n\ntwo")
        );
    }

    #[test]
    fn bad_input_is_refused() {
        let (services, _, space) = setup();
        assert_eq!(
            services.notes_create(note("ghost", "x", "y")),
            Err(AppError::not_found(Entity::Space))
        );
        assert_eq!(
            services.notes_create(note(&space, &"t".repeat(201), "")),
            Err(AppError::invalid(Field::Title, Reason::TooLong))
        );
        assert_eq!(
            services.notes_create(note(&space, "", &"b".repeat(200_001))),
            Err(AppError::invalid(Field::Body, Reason::TooLong))
        );
        assert!(services.notes_list(None).unwrap().is_empty());
    }

    #[test]
    fn pinned_notes_come_first_then_the_most_recently_changed() {
        let (services, clock, space) = setup();
        let a = services.notes_create(note(&space, "a", "")).unwrap();
        clock.advance(minutes(1));
        let b = services.notes_create(note(&space, "b", "")).unwrap();
        clock.advance(minutes(1));
        services.notes_create(note(&space, "c", "")).unwrap();
        assert_eq!(titles(&services.notes_list(None).unwrap()), ["c", "b", "a"]);

        clock.advance(minutes(1));
        services.notes_set_pinned(&a.id, true).unwrap();
        assert_eq!(titles(&services.notes_list(None).unwrap()), ["a", "c", "b"]);

        clock.advance(minutes(1));
        services
            .notes_update(
                &b.id,
                NotePatch {
                    body: Some("edited".into()),
                    ..NotePatch::default()
                },
            )
            .unwrap();
        assert_eq!(titles(&services.notes_list(None).unwrap()), ["a", "b", "c"]);
    }

    #[test]
    fn a_note_can_move_to_another_space() {
        let (services, _, space) = setup();
        let home = services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap();
        let n = services.notes_create(note(&space, "x", "y")).unwrap();

        let moved = services
            .notes_update(
                &n.id,
                NotePatch {
                    space_id: Some(home.id.clone()),
                    ..NotePatch::default()
                },
            )
            .unwrap();
        assert_eq!(moved.space_id, home.id);
        assert!(services.notes_list(Some(&space)).unwrap().is_empty());
        assert_eq!(services.notes_list(Some(&home.id)).unwrap().len(), 1);
        assert_eq!(
            services.notes_update(
                &n.id,
                NotePatch {
                    space_id: Some("ghost".into()),
                    ..NotePatch::default()
                }
            ),
            Err(AppError::not_found(Entity::Space))
        );
    }

    #[test]
    fn pinning_twice_changes_nothing_the_second_time() {
        let (services, clock, space) = setup();
        let n = services.notes_create(note(&space, "x", "")).unwrap();
        let pinned = services.notes_set_pinned(&n.id, true).unwrap();
        clock.advance(minutes(5));
        assert_eq!(
            services.notes_set_pinned(&n.id, true).unwrap().updated_at,
            pinned.updated_at
        );
    }

    #[test]
    fn delete_and_restore_work_like_for_todos() {
        let (services, _, space) = setup();
        let n = services.notes_create(note(&space, "x", "y")).unwrap();
        services.notes_delete(&n.id).unwrap();
        assert!(services.notes_list(None).unwrap().is_empty());
        assert_eq!(
            services.notes_delete(&n.id),
            Err(AppError::not_found(Entity::Note))
        );
        assert_eq!(services.notes_restore(&n.id).unwrap().title, "x");
        assert_eq!(services.notes_list(None).unwrap().len(), 1);
        assert_eq!(
            services.notes_restore(&n.id),
            Err(AppError::not_found(Entity::Note))
        );
    }
}
