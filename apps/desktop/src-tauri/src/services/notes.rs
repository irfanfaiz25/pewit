//! Notes: create, edit, pin, move to another Space, delete and undo.

use rusqlite::Transaction;

use super::{IdGen, Moment, Services};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::model::{
    NewNote, Note, NoteColor, NotePatch, ReminderTarget, TargetKind, TrashKind,
};
use crate::domain::pop::{self, PopFrame};
use crate::domain::share::ShareKind;
use crate::domain::validation;
use crate::store::{notes as store, reminders, shares, spaces, trash};

pub(super) fn existing(conn: &rusqlite::Connection, id: &str) -> Result<Note, AppError> {
    store::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Note))
}

fn require_space(conn: &rusqlite::Connection, id: &str) -> Result<(), AppError> {
    spaces::get(conn, id)?
        .map(|_| ())
        .ok_or_else(|| AppError::not_found(Entity::Space))
}

/// Puts a new body in a note inside a transaction the caller holds (an agent's `note_append` and `note_edit`, D-136).
pub(super) fn set_body_tx(
    tx: &Transaction<'_>,
    moment: &Moment,
    id: &str,
    body: &str,
) -> Result<Note, AppError> {
    let body = validation::note_body(body)?;
    let mut note = existing(tx, id)?;
    note.body = body;
    note.updated_at = moment.now_ms;
    store::update_fields(tx, &note)?;
    Ok(note)
}

impl Services {
    pub fn notes_list(&self, space_id: Option<&str>) -> Result<Vec<Note>, AppError> {
        self.read(|conn, _| Ok(store::list(conn, space_id)?))
    }

    pub fn notes_create(&self, new: NewNote) -> Result<Note, AppError> {
        self.write(|tx, moment, ids| create_note_tx(tx, moment, ids, &new))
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

    /// Makes a note private, or stops that (D-199). A note with a live link is not made private unless `end_link` says so,
    /// and then its link is gone from the service first: when that fails, nothing changed and the error says why.
    pub fn notes_set_private(
        &self,
        id: &str,
        private: bool,
        end_link: bool,
    ) -> Result<Note, AppError> {
        // No update of a link may be on its way while the note stops being one that can have a link.
        let _one_at_a_time = private.then(|| self.share_lock());
        if private {
            self.read(|conn, moment| {
                existing(conn, id)?;
                if !end_link && has_live_link(conn, id, moment)? {
                    return Err(AppError::invalid(Field::Link, Reason::AlreadyShared));
                }
                Ok(())
            })?;
            self.shares_end_item(ShareKind::Note, id)?;
        }
        self.write(|tx, moment, _| {
            let mut note = existing(tx, id)?;
            if private && has_live_link(tx, id, moment)? {
                // One was made meanwhile.
                return Err(AppError::invalid(Field::Link, Reason::AlreadyShared));
            }
            if note.private != private {
                store::set_private(tx, id, private)?;
                note.private = private;
            }
            Ok(note)
        })
    }

    pub fn notes_delete(&self, id: &str) -> Result<Note, AppError> {
        self.write(|tx, moment, _| self.delete_note_tx(tx, moment, id))
    }

    /// `notes_delete` inside a transaction the caller holds.
    pub(super) fn delete_note_tx(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        id: &str,
    ) -> Result<Note, AppError> {
        let mut note = existing(tx, id)?;
        // This also puts a popped note back (`store::set_deleted`).
        store::set_deleted(tx, id, Some(moment.now_ms), moment.now_ms)?;
        // Its shared links are taken back with it (the service is told right after, by the command).
        self.shares_take_back_item(tx, moment, ShareKind::Note, id)?;
        note.popped = false;
        Ok(note)
    }

    /// One live note (a popped note's window reads its note with this).
    pub fn notes_get(&self, id: &str) -> Result<Note, AppError> {
        self.read(|conn, _| existing(conn, id))
    }

    /// Marks a note as out in a window of its own (D-071), at most `pop::MAX_POPPED` at once. A
    /// note already out stays out (its window is brought to the front by the caller).
    pub fn notes_pop_out(&self, id: &str) -> Result<Note, AppError> {
        self.write(|tx, _, _| {
            let mut note = existing(tx, id)?;
            if !note.popped {
                if store::count_popped(tx)? >= pop::MAX_POPPED {
                    return Err(AppError::invalid(Field::Popped, Reason::TooMany));
                }
                store::set_popped(tx, id, true)?;
                note.popped = true;
            }
            Ok(note)
        })
    }

    /// Puts a popped note back in the list. Its frame is kept for the next time it pops out.
    pub fn notes_pop_in(&self, id: &str) -> Result<Note, AppError> {
        self.write(|tx, _, _| {
            let mut note = existing(tx, id)?;
            if note.popped {
                store::set_popped(tx, id, false)?;
                note.popped = false;
            }
            Ok(note)
        })
    }

    /// A new empty note, out at once, from the window of another one (D-152): in its Space and with
    /// its colour. With `replace` it takes the place of that note, which the caller puts away next.
    pub fn notes_new_beside(&self, id: &str, replace: bool) -> Result<Note, AppError> {
        self.write(|tx, moment, ids| {
            let from = existing(tx, id)?;
            let leaving = usize::from(replace && from.popped);
            new_out_tx(tx, moment, ids, &from.space_id, from.color, leaving)
        })
    }

    /// A new empty note, out at once, from the menu bar (D-152): in the Space the panel shows, or in
    /// the first one when the panel has not said or that Space is gone.
    pub fn notes_new_out(&self, space_id: Option<&str>) -> Result<Note, AppError> {
        self.write(|tx, moment, ids| {
            let live = spaces::list(tx, false)?;
            let space = live
                .iter()
                .find(|space| Some(space.id.as_str()) == space_id)
                .or_else(|| live.first())
                .ok_or_else(|| AppError::not_found(Entity::Space))?;
            new_out_tx(tx, moment, ids, &space.id, NoteColor::None, 0)
        })
    }

    /// Puts a note whose window closes back in the list. One without any text goes away for good
    /// (D-152), and then this is `None`; it stays when something still points to it.
    pub fn notes_put_away(&self, id: &str) -> Result<Option<Note>, AppError> {
        self.write(|tx, moment, _| {
            let mut note = existing(tx, id)?;
            if is_blank(tx, &note)? {
                store::set_deleted(tx, id, Some(moment.now_ms), moment.now_ms)?;
                trash::remove(tx, TrashKind::Note, id)?;
                return Ok(None);
            }
            store::set_popped(tx, id, false)?;
            note.popped = false;
            Ok(Some(note))
        })
    }

    /// The notes that are out, oldest first, with their window frames: reopened at start.
    pub fn notes_popped(&self) -> Result<Vec<(Note, Option<PopFrame>)>, AppError> {
        self.read(|conn, _| {
            Ok(store::popped(conn)?
                .into_iter()
                .take(pop::MAX_POPPED)
                .map(|(note, frame)| {
                    let frame = pop::parse(frame.as_deref());
                    (note, frame)
                })
                .collect())
        })
    }

    pub fn notes_pop_frame(&self, id: &str) -> Result<Option<PopFrame>, AppError> {
        self.read(|conn, _| Ok(pop::parse(store::pop_frame(conn, id)?.as_deref())))
    }

    /// Remembers where a popped note's window is, its size and its pin.
    pub fn notes_set_pop_frame(&self, id: &str, frame: PopFrame) -> Result<(), AppError> {
        let frame = pop::clamp_size(frame);
        self.write(|tx, _, _| {
            existing(tx, id)?;
            store::set_pop_frame(tx, id, &pop::to_text(frame))?;
            Ok(())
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

fn has_live_link(conn: &rusqlite::Connection, id: &str, moment: &Moment) -> Result<bool, AppError> {
    Ok(shares::active_for_item(conn, ShareKind::Note, id)?
        .is_some_and(|row| row.expires_at > moment.now_ms))
}

/// Whether a note has nothing to keep: no title, no text, not pinned, no reminder and no link.
fn is_blank(conn: &rusqlite::Connection, note: &Note) -> Result<bool, AppError> {
    if note.pinned || !note.title.trim().is_empty() || !note.body.trim().is_empty() {
        return Ok(false);
    }
    let target = ReminderTarget {
        kind: TargetKind::Note,
        id: note.id.clone(),
    };
    Ok(reminders::open_for_target(conn, &target, None)?.is_none()
        && shares::active_for_item(conn, ShareKind::Note, &note.id)?.is_none())
}

/// An empty note that is out from the start, when there is room for one more window. `leaving` is
/// how many windows close for it.
fn new_out_tx(
    tx: &Transaction<'_>,
    moment: &Moment,
    ids: &dyn IdGen,
    space_id: &str,
    color: NoteColor,
    leaving: usize,
) -> Result<Note, AppError> {
    if store::count_popped(tx)? >= pop::MAX_POPPED + leaving {
        return Err(AppError::invalid(Field::Popped, Reason::TooMany));
    }
    let new = NewNote {
        space_id: space_id.to_owned(),
        title: None,
        body: None,
    };
    let mut note = create_note_tx(tx, moment, ids, &new)?;
    store::set_color(tx, &note.id, color)?;
    store::set_popped(tx, &note.id, true)?;
    note.color = color;
    note.popped = true;
    Ok(note)
}

/// `notes_create` inside a transaction the caller holds.
pub(super) fn create_note_tx(
    tx: &Transaction<'_>,
    moment: &Moment,
    ids: &dyn IdGen,
    new: &NewNote,
) -> Result<Note, AppError> {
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
    {
        require_space(tx, &new.space_id)?;
        let note = Note {
            id: ids.new_id(),
            space_id: new.space_id.clone(),
            title,
            body,
            pinned: false,
            color: NoteColor::None,
            popped: false,
            private: false,
            secrets: Vec::new(),
            created_at: moment.now_ms,
            updated_at: moment.now_ms,
        };
        store::insert(tx, &note)?;
        Ok(note)
    }
}

#[cfg(test)]
mod tests {
    use crate::domain::civil::minutes;

    use super::*;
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

    #[test]
    fn at_most_three_notes_are_out_and_a_deleted_one_goes_back() {
        let (services, clock, space) = setup();
        let mut ids = Vec::new();
        for title in ["A", "B", "C", "D"] {
            ids.push(services.notes_create(note(&space, title, "")).unwrap().id);
            clock.advance(minutes(1));
        }
        for id in &ids[..3] {
            assert!(services.notes_pop_out(id).unwrap().popped);
        }
        // Again for one that is out: no error, still out.
        assert!(services.notes_pop_out(&ids[0]).unwrap().popped);
        assert_eq!(
            services.notes_pop_out(&ids[3]),
            Err(AppError::invalid(Field::Popped, Reason::TooMany))
        );
        let popped = services.notes_popped().unwrap();
        assert_eq!(
            popped
                .iter()
                .map(|(n, _)| n.title.as_str())
                .collect::<Vec<_>>(),
            ["A", "B", "C"]
        );

        // Putting one back, or deleting one, makes room.
        assert!(!services.notes_pop_in(&ids[1]).unwrap().popped);
        services.notes_delete(&ids[2]).unwrap();
        assert!(!services.notes_restore(&ids[2]).unwrap().popped);
        assert!(services.notes_pop_out(&ids[3]).unwrap().popped);
        assert_eq!(services.notes_popped().unwrap().len(), 2);
    }

    #[test]
    fn a_new_note_from_a_window_has_its_space_and_colour_and_is_out() {
        let (services, _, space) = setup();
        let from = services.notes_create(note(&space, "A", "")).unwrap();
        services.notes_set_color(&from.id, NoteColor::Sage).unwrap();
        services.notes_pop_out(&from.id).unwrap();

        let new = services.notes_new_beside(&from.id, false).unwrap();
        assert_eq!(
            (
                new.space_id.as_str(),
                new.color,
                new.popped,
                new.body.as_str()
            ),
            (space.as_str(), NoteColor::Sage, true, "")
        );
        assert_eq!(services.notes_get(&new.id).unwrap(), new);

        // The third is the last; the next one only in the place of another.
        services.notes_new_beside(&from.id, false).unwrap();
        assert_eq!(
            services.notes_new_beside(&from.id, false),
            Err(AppError::invalid(Field::Popped, Reason::TooMany))
        );
        assert_eq!(
            services.notes_new_out(None),
            Err(AppError::invalid(Field::Popped, Reason::TooMany))
        );
        services.notes_new_beside(&from.id, true).unwrap();
        let back = services.notes_put_away(&from.id).unwrap().unwrap();
        assert!(!back.popped);
        assert_eq!(services.notes_popped().unwrap().len(), 3);
    }

    #[test]
    fn a_new_note_from_the_menu_bar_goes_to_the_space_shown_or_the_first() {
        let (services, _, first) = setup();
        let second = services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap()
            .id;
        let shown = services.notes_new_out(Some(&second)).unwrap();
        assert_eq!(shown.space_id, second);
        let initial = services.spaces_list(false).unwrap()[0].id.clone();
        assert_eq!(services.notes_new_out(None).unwrap().space_id, initial);
        assert_eq!(
            services.notes_new_out(Some("gone")).unwrap().space_id,
            initial
        );
        assert!(!first.is_empty());
    }

    #[test]
    fn a_note_without_text_goes_away_when_its_window_closes() {
        let (services, _, space) = setup();
        let empty = services.notes_new_out(Some(&space)).unwrap();
        assert_eq!(services.notes_put_away(&empty.id).unwrap(), None);
        assert!(services.notes_list(None).unwrap().is_empty());
        assert!(services.trash_list().unwrap().is_empty());
        assert_eq!(
            services.notes_put_away(&empty.id),
            Err(AppError::not_found(Entity::Note))
        );

        // A pin, a title or a text is something to keep.
        let pinned = services.notes_new_out(Some(&space)).unwrap();
        services.notes_set_pinned(&pinned.id, true).unwrap();
        assert!(services.notes_put_away(&pinned.id).unwrap().is_some());
        let written = services.notes_create(note(&space, "", "x")).unwrap();
        services.notes_pop_out(&written.id).unwrap();
        assert!(services.notes_put_away(&written.id).unwrap().is_some());
        assert_eq!(services.notes_list(None).unwrap().len(), 2);
    }

    #[test]
    fn a_popped_note_keeps_its_frame_without_moving_in_the_list() {
        let (services, _, space) = setup();
        let created = services.notes_create(note(&space, "A", "")).unwrap();
        assert_eq!(services.notes_pop_frame(&created.id).unwrap(), None);
        let frame = PopFrame {
            x: 10.0,
            y: 40.0,
            width: 9000.0,
            height: 300.0,
            on_top: true,
        };
        services.notes_set_pop_frame(&created.id, frame).unwrap();
        let kept = services.notes_pop_frame(&created.id).unwrap();
        assert_eq!(
            kept,
            Some(PopFrame {
                width: pop::MAX_WIDTH,
                ..frame
            })
        );
        let out = services.notes_pop_out(&created.id).unwrap();
        assert_eq!(out.updated_at, created.updated_at);
        assert_eq!(services.notes_popped().unwrap()[0].1, kept);
        assert_eq!(
            services.notes_set_pop_frame("ghost", frame),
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
