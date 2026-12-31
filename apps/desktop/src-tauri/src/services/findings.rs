//! Findings and their projects (D-155, D-156): capture, write, change state, delete and undo.
//!
//! What happens to their pictures is in `finding_pictures.rs`.

use rusqlite::Connection;

use super::finding_pictures::{arranged, picture_error, same_pictures, wanted_pictures};
use super::finding_session::place_for_new;
use super::{Moment, Services};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::findings::page::Seen;
use crate::domain::findings::state::{FindingAction, FindingState, apply};
use crate::domain::findings::talk::waits;
use crate::domain::findings::{Finding, FindingInput, FindingKind, Project};
use crate::domain::share::ShareKind;
use crate::domain::validation;
use crate::native::picture;
use crate::store::findings::{self as store, FindingRow};
use crate::store::{finding_pictures as pictures, projects, spaces};

pub(super) fn existing(conn: &Connection, id: &str) -> Result<FindingRow, AppError> {
    store::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Finding))
}

fn project_of(conn: &Connection, id: &str) -> Result<Project, AppError> {
    projects::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Project))
}

fn require_space(conn: &Connection, id: &str) -> Result<(), AppError> {
    spaces::get(conn, id)?
        .map(|_| ())
        .ok_or_else(|| AppError::not_found(Entity::Space))
}

/// Where a new finding goes when no testing session says so.
fn usual_place(
    conn: &Connection,
    space: Option<&str>,
) -> Result<(String, Option<String>), AppError> {
    let live = spaces::list(conn, false)?;
    let space_id = live
        .iter()
        .find(|one| Some(one.id.as_str()) == space)
        .or_else(|| live.first())
        .map(|one| one.id.clone())
        .ok_or_else(|| AppError::not_found(Entity::Space))?;
    let project_id = store::last_project(conn, &space_id)?;
    Ok((space_id, project_id))
}

/// An action with its note checked.
pub(super) fn checked(action: &FindingAction) -> Result<FindingAction, AppError> {
    Ok(match action {
        FindingAction::Return { note } => FindingAction::Return {
            note: validation::finding_text(note)?,
        },
        other => other.clone(),
    })
}

/// Moves one finding and stores it. Doing the same thing twice changes nothing.
pub(super) fn act(
    conn: &Connection,
    moment: &Moment,
    mut row: FindingRow,
    action: &FindingAction,
) -> Result<FindingRow, AppError> {
    let (state, round) = apply(row.state, row.round, action)?;
    if (state, round) == (row.state, row.round) {
        return Ok(row);
    }
    row.state = state;
    row.round = round;
    row.updated_at = moment.now_ms;
    row.done_at = (state == FindingState::Done).then_some(moment.now_ms);
    // A name belongs to a developer's answer; one set here by hand has none.
    row.marked_by = if state == FindingState::Done {
        row.marked_by
    } else {
        None
    };
    row.marked_at = match state {
        FindingState::Fixed => Some(moment.now_ms),
        FindingState::Done => row.marked_at,
        _ => None,
    };
    if let FindingAction::Return { note } = action {
        row.return_note.clone_from(note);
    }
    store::update(conn, &row)?;
    Ok(row)
}

impl Services {
    pub(super) fn finding_of(&self, row: FindingRow) -> Finding {
        let pictures = row
            .pictures
            .into_iter()
            .map(|picture| self.picture_of(&row.id, picture))
            .collect();
        Finding {
            waiting: waits(row.state, row.round, &row.talk),
            talk: row.talk,
            id: row.id,
            space_id: row.space_id,
            project_id: row.project_id,
            kind: row.kind,
            title: row.title,
            expected: row.expected,
            app: row.app,
            address: row.address,
            page_title: row.page_title,
            system: row.system,
            state: row.state,
            round: row.round,
            urgent: row.urgent,
            marked_by: row.marked_by,
            marked_at: row.marked_at,
            return_note: row.return_note,
            pictures,
            created_at: row.created_at,
            updated_at: row.updated_at,
            done_at: row.done_at,
        }
    }

    pub fn findings_list(&self, space_id: Option<&str>) -> Result<Vec<Finding>, AppError> {
        let rows = self.read(|conn, _| Ok(store::list(conn, space_id)?))?;
        Ok(rows.into_iter().map(|row| self.finding_of(row)).collect())
    }

    /// Whether there is any finding, or a testing session: both show the tab.
    pub fn findings_any(&self) -> Result<bool, AppError> {
        Ok(self.read(|conn, _| Ok(store::any(conn)?))? || self.testing_shows()?)
    }

    pub fn findings_get(&self, id: &str) -> Result<Finding, AppError> {
        let row = self.read(|conn, _| existing(conn, id))?;
        Ok(self.finding_of(row))
    }

    /// A new draft, with the picture just taken or without one. It is stored before the person is asked anything, so
    /// nothing is lost if Pewit stops now. It goes where the testing session says (D-190), or else in `space` (the one the
    /// panel shows) or the first Space, with the project of the newest finding there.
    pub fn findings_draft(
        &self,
        space: Option<&str>,
        seen: Seen,
        bytes: Option<Vec<u8>>,
    ) -> Result<Finding, AppError> {
        self.findings_draft_as(self.findings_new_id(), space, seen, bytes)
    }

    /// The id of a draft that comes later: its card is made ready while the picture is still being taken.
    pub fn findings_new_id(&self) -> String {
        self.ids.new_id()
    }

    /// [`Self::findings_draft`] with an id from [`Self::findings_new_id`].
    pub fn findings_draft_as(
        &self,
        id: String,
        space: Option<&str>,
        seen: Seen,
        bytes: Option<Vec<u8>>,
    ) -> Result<Finding, AppError> {
        let pictures = match bytes {
            None => Vec::new(),
            Some(bytes) => {
                let kept = picture::take_in(bytes).map_err(picture_error)?;
                // The first one has the id of its finding, like those from before there were several.
                let made = self.store_picture(&id, id.clone(), "original", &kept, &[])?;
                vec![made]
            }
        };
        // Nothing here is worth losing a picture for: what is too long is left out.
        let line = |text: &str| validation::finding_text(text).unwrap_or_default();
        let (app, page_title, system) =
            (line(&seen.app), line(&seen.page_title), line(&seen.system));
        let address = validation::finding_address(&seen.address).unwrap_or_default();
        let made = self.write(|tx, moment, _| {
            let (space_id, project_id) = match place_for_new(tx, moment)? {
                Some(place) => place,
                None => usual_place(tx, space)?,
            };
            let row = FindingRow {
                project_id,
                id: id.clone(),
                space_id,
                kind: FindingKind::Issue,
                title: String::new(),
                expected: String::new(),
                app,
                address,
                page_title,
                system,
                state: FindingState::Draft,
                round: 1,
                urgent: false,
                marked_by: None,
                marked_at: None,
                return_note: String::new(),
                created_at: moment.now_ms,
                updated_at: moment.now_ms,
                done_at: None,
                pictures,
                talk: Vec::new(),
            };
            store::insert(tx, &row)?;
            Ok(row)
        });
        if made.is_err() {
            self.pictures.remove_all(&id);
        }
        made.map(|row| self.finding_of(row))
    }

    /// Saves the whole form of the card. Saving a draft makes it a finding, unless `draft` is set.
    pub fn findings_save(&self, id: &str, input: FindingInput) -> Result<Finding, AppError> {
        let title = if input.draft && input.title.trim().is_empty() {
            String::new()
        } else {
            validation::finding_title(&input.title)?
        };
        let expected = validation::finding_expected(&input.expected)?;
        let address = validation::finding_address(&input.address)?;
        let page_title = validation::finding_text(&input.page_title)?;
        let system = validation::finding_text(&input.system)?;
        let wanted = wanted_pictures(input.pictures)?;

        let before = self.read(|conn, _| existing(conn, id))?;
        if input.draft && before.state != FindingState::Draft {
            return Err(AppError::invalid(Field::State, Reason::Invalid));
        }
        same_pictures(&wanted, &before.pictures)?;
        // Drawn only when the marks changed, before the rows that will name the new files.
        let drawn = self.draw_changed(id, &wanted, &before.pictures)?;

        let saved = self.write(|tx, moment, _| {
            let mut row = existing(tx, id)?;
            // One may have been taken anew while these were drawn.
            same_pictures(&wanted, &row.pictures)?;
            require_space(tx, &input.space_id)?;
            if let Some(project) = &input.project_id
                && project_of(tx, project)?.space_id != input.space_id
            {
                return Err(AppError::invalid(Field::Project, Reason::Invalid));
            }
            let old = row.pictures.clone();
            row.space_id = input.space_id;
            row.project_id = input.project_id;
            row.kind = input.kind;
            row.urgent = input.urgent;
            row.title = title;
            row.expected = expected;
            row.address = address;
            row.page_title = page_title;
            row.system = system;
            row.updated_at = moment.now_ms;
            if row.state == FindingState::Draft && !input.draft {
                row.state = FindingState::Open;
            }
            store::update(tx, &row)?;
            row.pictures = arranged(&wanted, &before.pictures, &old, &drawn);
            if row.pictures != old {
                pictures::set(tx, id, &row.pictures)?;
            }
            Ok((row, old))
        });
        // What is not named any more goes: old copies and removed pictures, or the new copies when they were not needed.
        match saved {
            Ok((row, old)) => {
                self.remove_unnamed(id, old.iter().chain(&drawn), &row.pictures);
                Ok(self.finding_of(row))
            }
            Err(error) => {
                self.remove_unnamed(id, &drawn, &before.pictures);
                Err(error)
            }
        }
    }

    /// Throws a draft away for good. A finding that was saved is never touched by this.
    pub fn findings_discard(&self, id: &str) -> Result<(), AppError> {
        let removed = self.write(|tx, _, _| Ok(store::remove_draft(tx, id)?))?;
        if !removed {
            return Err(AppError::not_found(Entity::Finding));
        }
        self.pictures.remove_all(id);
        Ok(())
    }

    /// Changes the state (D-155). A return keeps its note; every other change leaves the last one.
    pub fn findings_act(&self, id: &str, action: &FindingAction) -> Result<Finding, AppError> {
        let action = checked(action)?;
        let row = self.write(|tx, moment, _| act(tx, moment, existing(tx, id)?, &action))?;
        Ok(self.finding_of(row))
    }

    /// Marks a finding as one that cannot wait, or not any more (D-175), whatever its state.
    pub fn findings_set_urgent(&self, id: &str, urgent: bool) -> Result<Finding, AppError> {
        let row = self.write(|tx, moment, _| {
            let mut row = existing(tx, id)?;
            if row.urgent != urgent {
                row.urgent = urgent;
                row.updated_at = moment.now_ms;
                store::update(tx, &row)?;
            }
            Ok(row)
        })?;
        Ok(self.finding_of(row))
    }

    /// An action for several at once ("Return all"): all or, on a failure, none. Those that are gone or that it makes no
    /// sense for any more are left out. Returns the ones that changed.
    pub fn findings_act_all(
        &self,
        ids: &[String],
        action: &FindingAction,
    ) -> Result<Vec<String>, AppError> {
        let action = checked(action)?;
        self.write(|tx, moment, _| {
            let mut changed = Vec::new();
            for id in ids {
                let Some(row) = store::get(tx, id)? else {
                    continue;
                };
                if apply(row.state, row.round, &action).is_ok() {
                    act(tx, moment, row, &action)?;
                    changed.push(id.clone());
                }
            }
            Ok(changed)
        })
    }

    pub fn findings_delete(&self, id: &str) -> Result<(), AppError> {
        self.write(|tx, moment, _| {
            if store::set_deleted(tx, id, Some(moment.now_ms), moment.now_ms)? {
                Ok(())
            } else {
                Err(AppError::not_found(Entity::Finding))
            }
        })
    }

    pub fn findings_restore(&self, id: &str) -> Result<Finding, AppError> {
        let row = self.write(|tx, moment, _| {
            if !store::set_deleted(tx, id, None, moment.now_ms)? {
                return Err(AppError::not_found(Entity::Finding));
            }
            existing(tx, id)
        })?;
        Ok(self.finding_of(row))
    }

    /// Removes a deleted finding for good, with its files (`trash_delete_now`).
    pub(super) fn findings_delete_now(&self, id: &str) -> Result<(), AppError> {
        let removed = self.write(|tx, _, _| {
            Ok(tx.execute(
                "DELETE FROM findings WHERE id = ?1 AND deleted_at IS NOT NULL",
                [id],
            )?)
        })?;
        if removed == 0 {
            return Err(AppError::not_found(Entity::Finding));
        }
        self.pictures.remove_all(id);
        Ok(())
    }

    /// How much room the pictures take (Settings).
    pub fn findings_bytes(&self) -> u64 {
        self.pictures.total_bytes()
    }

    /// At start: lets the pictures of findings done long ago go, and files nothing has named for a month. A failure is
    /// only logged; it is tried again next time.
    pub(super) fn findings_purge(&self) {
        let done = self.write(|tx, moment, _| Ok(store::forget_done_pictures(tx, moment.now_ms)?));
        for id in done.unwrap_or_default() {
            self.pictures.remove_all(&id);
        }
        for id in self.pictures.old_folders() {
            if matches!(
                self.read(|conn, _| Ok(store::exists(conn, &id)?)),
                Ok(false)
            ) {
                self.pictures.remove_all(&id);
            }
        }
    }

    pub fn projects_get(&self, id: &str) -> Result<Project, AppError> {
        self.read(|conn, _| project_of(conn, id))
    }

    pub fn projects_list(&self) -> Result<Vec<Project>, AppError> {
        self.read(|conn, _| Ok(projects::list(conn)?))
    }

    /// A new project, or the one of this name that is there already.
    pub fn projects_create(&self, space_id: &str, name: &str) -> Result<Project, AppError> {
        let name = validation::project_name(name)?;
        self.write(|tx, moment, ids| {
            require_space(tx, space_id)?;
            if let Some(project) = projects::by_name(tx, space_id, &name)? {
                return Ok(project);
            }
            let project = new_project(ids.new_id(), space_id, name, moment);
            projects::insert(tx, &project)?;
            Ok(project)
        })
    }

    pub fn projects_rename(&self, id: &str, name: &str) -> Result<Project, AppError> {
        let name = validation::project_name(name)?;
        self.write(|tx, moment, _| {
            let mut project = project_of(tx, id)?;
            if projects::by_name(tx, &project.space_id, &name)?.is_some_and(|other| other.id != id)
            {
                return Err(AppError::invalid(Field::Project, Reason::Taken));
            }
            projects::rename(tx, id, &name, moment.now_ms)?;
            project.name = name;
            project.updated_at = moment.now_ms;
            Ok(project)
        })
    }

    /// Deletes a project. Its findings stay, without one; its link starts being taken back.
    pub fn projects_delete(&self, id: &str) -> Result<(), AppError> {
        self.write(|tx, moment, _| {
            if projects::remove(tx, id)? {
                self.shares_take_back_item(tx, moment, ShareKind::Project, id)?;
                Ok(())
            } else {
                Err(AppError::not_found(Entity::Project))
            }
        })
    }
}

fn new_project(id: String, space_id: &str, name: String, moment: &Moment) -> Project {
    Project {
        id,
        space_id: space_id.to_owned(),
        name,
        created_at: moment.now_ms,
        updated_at: moment.now_ms,
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;
    use crate::domain::civil::days;
    use crate::domain::clock::testing::FixedClock;
    use crate::domain::findings::marks::{Mark, MarkKind};
    use crate::domain::model::{NewSpace, TrashKind};
    use crate::native::picture::Format;
    use crate::native::picture::testing::{green, sample};
    use crate::services::finding_pictures::PictureSize;
    use crate::services::testing::fixture;
    use crate::store::pictures::testing::TempPictures;

    struct World {
        services: Services,
        clock: Arc<FixedClock>,
        temp: TempPictures,
        space: String,
    }

    fn world() -> World {
        let (services, clock) = fixture();
        let temp = TempPictures::new();
        let services = services.with_pictures(temp.files.clone());
        let space = space(&services, "Office");
        World {
            services,
            clock,
            temp,
            space,
        }
    }

    fn space(services: &Services, name: &str) -> String {
        services
            .spaces_create(NewSpace {
                name: name.into(),
                color: None,
            })
            .unwrap()
            .id
    }

    fn png() -> Vec<u8> {
        sample(600, 400, Format::Png)
    }

    fn seen() -> Seen {
        Seen {
            app: "Safari".into(),
            address: "https://shop.test/cart".into(),
            page_title: "Cart".into(),
            system: "macOS 26.2".into(),
        }
    }

    /// A finding with a picture, marked as fixed.
    fn fixed(w: &World, title: &str) -> Finding {
        let draft = w
            .services
            .findings_draft(Some(&w.space), seen(), Some(png()))
            .unwrap();
        w.save(&draft.id, w.input(title)).unwrap();
        w.services
            .findings_act(&draft.id, &FindingAction::Fix)
            .unwrap()
    }

    #[test]
    fn a_finding_is_returned_with_a_new_picture_that_keeps_the_covers() {
        let w = world();
        let one = fixed(&w, "One");
        let mut input = w.input("One");
        let arrow = Mark {
            kind: MarkKind::Arrow,
            ..cover()
        };
        input.pictures = one.pictures_with(&[cover(), arrow]);
        let before = w.save(&one.id, input).unwrap();
        let now = sample(300, 200, Format::Png);
        let shown = w
            .services
            .findings_retake_shown(&one.id, Some(&one.id), now.clone())
            .unwrap();
        assert_eq!(
            w.temp.names(&one.id).len(),
            3,
            "looking at it stores nothing"
        );

        let back = w
            .services
            .findings_return_with(&one.id, " No ", vec![(Some(one.id.clone()), now)])
            .unwrap();
        assert_eq!(
            (back.state, back.round, &back.return_note[..]),
            (FindingState::Open, 2, "No")
        );
        let picture = back.pictures[0].clone();
        assert_eq!((picture.width, picture.height), (300, 200));
        assert_eq!(picture.marks, [cover()], "the arrow pointed at the old one");
        assert_ne!(picture.version, before.pictures[0].version);
        assert_eq!(
            w.services
                .findings_picture(&one.id, PictureSize::Shared)
                .unwrap(),
            shown
        );
        assert_eq!(w.temp.names(&one.id).len(), 3, "the old files are gone");
        // It can be drawn on like the first one.
        let mut input = w.input("One");
        input.pictures = w
            .services
            .findings_get(&one.id)
            .unwrap()
            .pictures_with(&[cover()]);
        w.save(&one.id, input).unwrap();
    }

    #[test]
    fn a_card_that_shows_the_picture_before_cannot_put_its_marks_on_the_new_one() {
        let w = world();
        let one = fixed(&w, "One");
        let mut input = w.input("One, better said");
        input.pictures = one.pictures_with(&[cover()]);
        let now = sample(300, 200, Format::Png);
        let place = Some(one.id.clone());
        let back = w
            .services
            .findings_return_with(&one.id, "", vec![(place, now)])
            .unwrap();
        assert_eq!(
            w.save(&one.id, input),
            Err(AppError::Conflict {
                entity: Entity::Finding
            })
        );
        assert_eq!(w.services.findings_get(&one.id).unwrap(), back);
    }

    #[test]
    fn missing_copies_are_drawn_again_with_their_covers() {
        let w = world();
        let one = w.finding("One");
        let mut input = w.input("One");
        input.pictures = one.pictures_with(&[cover()]);
        let one = w.save(&one.id, input).unwrap();
        w.finding("Two");
        let before = w.shared(&one);
        assert!(w.services.findings_draw_missing().unwrap().is_empty());
        for name in w.temp.names(&one.id) {
            if name != "original.png" {
                w.temp.files.remove(&one.id, &name);
            }
        }
        assert_eq!(
            w.services.findings_draw_missing().unwrap(),
            std::slice::from_ref(&one.id)
        );
        let again = w.services.findings_get(&one.id).unwrap();
        assert_eq!(w.shared(&again), before);
    }

    #[test]
    fn a_picture_for_a_finding_that_cannot_be_returned_is_not_kept() {
        let w = world();
        let one = fixed(&w, "One");
        let names = w.temp.names(&one.id);
        let refused = |bytes| {
            let taken = vec![(Some(one.id.clone()), bytes)];
            w.services.findings_return_with(&one.id, "", taken).is_err()
        };
        assert!(refused(b"no picture".to_vec()));
        // A developer took it back meanwhile.
        w.services
            .findings_act(&one.id, &FindingAction::Unfix)
            .unwrap();
        assert!(refused(png()));
        assert_eq!(w.temp.names(&one.id), names);
        assert_eq!(w.services.findings_get(&one.id).unwrap().round, 1);
    }

    #[test]
    fn several_are_returned_at_once_and_those_that_moved_on_are_left_out() {
        let w = world();
        let (one, two, open) = (fixed(&w, "One"), fixed(&w, "Two"), fixed(&w, "Open"));
        w.services
            .findings_act(&open.id, &FindingAction::Unfix)
            .unwrap();
        let ids = [
            one.id.clone(),
            open.id.clone(),
            "gone".into(),
            two.id.clone(),
        ];
        let note = FindingAction::Return { note: "No".into() };
        assert_eq!(
            w.services.findings_act_all(&ids, &note).unwrap(),
            [one.id.clone(), two.id]
        );
        let now = w.services.findings_get(&one.id).unwrap();
        assert_eq!((now.round, &now.return_note[..]), (2, "No"));
        assert_eq!(w.services.findings_get(&open.id).unwrap().round, 1);
    }

    fn cover() -> Mark {
        Mark {
            kind: MarkKind::Cover,
            x1: 0.4,
            y1: 0.4,
            x2: 0.6,
            y2: 0.6,
            number: None,
            text: None,
        }
    }

    impl World {
        fn input(&self, title: &str) -> FindingInput {
            FindingInput {
                space_id: self.space.clone(),
                project_id: None,
                kind: FindingKind::Issue,
                urgent: false,
                title: title.into(),
                expected: String::new(),
                address: String::new(),
                page_title: String::new(),
                system: String::new(),
                pictures: vec![],
                draft: false,
            }
        }

        /// Saves like a card that has the pictures as they are, without marks, unless `input` says otherwise.
        fn save(&self, id: &str, mut input: FindingInput) -> Result<Finding, AppError> {
            if input.pictures.is_empty() {
                input.pictures = self.services.findings_get(id)?.pictures_with(&[]);
            }
            self.services.findings_save(id, input)
        }

        fn draft(&self) -> Finding {
            self.services
                .findings_draft(Some(&self.space), seen(), Some(png()))
                .unwrap()
        }

        fn finding(&self, title: &str) -> Finding {
            let draft = self.draft();
            self.save(&draft.id, self.input(title)).unwrap()
        }

        fn shared(&self, finding: &Finding) -> Vec<u8> {
            let version = &finding.pictures[0].version;
            self.temp.files.read(&finding.id, version).unwrap()
        }
    }

    #[test]
    fn a_picture_is_a_draft_at_once_and_a_finding_when_saved() {
        let w = world();
        let draft = w.draft();
        assert_eq!(draft.state, FindingState::Draft);
        assert_eq!(draft.app, "Safari");
        assert_eq!(draft.pictures[0].width, 600);
        assert_eq!(w.temp.names(&draft.id).len(), 3);

        let saved = w.save(&draft.id, w.input("  Total is\nwrong ")).unwrap();
        assert_eq!(saved.state, FindingState::Open);
        assert_eq!(saved.title, "Total is wrong");
        assert_eq!(w.services.findings_list(Some(&w.space)).unwrap(), [saved]);
    }

    #[test]
    fn urgent_is_set_on_the_card_or_alone_and_stays_through_the_states() {
        let w = world();
        let draft = w.draft();
        assert!(!draft.urgent);
        let on_the_card = FindingInput {
            urgent: true,
            ..w.input("Cannot pay")
        };
        let saved = w.save(&draft.id, on_the_card).unwrap();
        assert!(saved.urgent);
        for action in [FindingAction::Fix, FindingAction::Close] {
            assert!(w.services.findings_act(&saved.id, &action).unwrap().urgent);
        }
        let off = w.services.findings_set_urgent(&saved.id, false).unwrap();
        assert_eq!((off.urgent, off.state), (false, FindingState::Done));
        // The same again changes nothing, not even the time.
        assert_eq!(
            w.services.findings_set_urgent(&saved.id, false).unwrap(),
            off
        );
        assert!(matches!(
            w.services.findings_set_urgent("nobody", true),
            Err(AppError::NotFound { .. })
        ));
    }

    #[test]
    fn where_it_was_seen_is_noted_and_can_be_changed_or_removed() {
        let w = world();
        let draft = w.draft();
        assert_eq!(draft.address, "https://shop.test/cart");
        assert_eq!(draft.page_title, "Cart");
        assert_eq!(draft.system, "macOS 26.2");

        // What a person types is kept as it is, with a query too.
        let typed = FindingInput {
            address: "  https://shop.test/cart?step=2 ".into(),
            ..w.input("Wrong total")
        };
        let saved = w.save(&draft.id, typed).unwrap();
        assert_eq!(saved.address, "https://shop.test/cart?step=2");
        assert_eq!((saved.page_title.as_str(), saved.system.as_str()), ("", ""));

        let long = FindingInput {
            address: "a".repeat(crate::domain::findings::page::MAX_ADDRESS + 1),
            ..w.input("Wrong total")
        };
        assert_eq!(
            w.save(&draft.id, long),
            Err(AppError::invalid(Field::Link, Reason::TooLong))
        );
        // Nothing noted by itself is worth losing the picture for.
        let odd = Seen {
            address: "a".repeat(9000),
            page_title: "t".repeat(9000),
            ..seen()
        };
        let kept = w.services.findings_draft(None, odd, Some(png())).unwrap();
        assert_eq!((kept.address.as_str(), kept.page_title.as_str()), ("", ""));
        assert!(kept.pictures.len() == 1);
    }

    #[test]
    fn a_finding_needs_a_sentence_but_a_draft_does_not() {
        let w = world();
        let draft = w.draft();
        assert_eq!(
            w.save(&draft.id, w.input("  ")),
            Err(AppError::invalid(Field::Title, Reason::Empty))
        );
        let mut input = w.input("");
        input.draft = true;
        input.expected = "168.000".into();
        let kept = w.save(&draft.id, input.clone()).unwrap();
        assert_eq!(
            (kept.state, kept.expected.as_str()),
            (FindingState::Draft, "168.000")
        );
        // Its lines stay (D-203), and what a person cannot see goes.
        input.expected = " 1. Pay\r\n2. See\u{202e} the total  \n\n\n\n3. Done\n".into();
        let kept = w.save(&draft.id, input.clone()).unwrap();
        assert_eq!(kept.expected, "1. Pay\n2. See  the total\n\n3. Done");
        // What was saved does not become a draft again.
        w.save(&draft.id, w.input("Total")).unwrap();
        assert!(w.save(&draft.id, input).is_err());
    }

    #[test]
    fn discarding_removes_only_drafts() {
        let w = world();
        let draft = w.draft();
        w.services.findings_discard(&draft.id).unwrap();
        assert!(w.temp.names(&draft.id).is_empty());
        let kept = w.finding("Total");
        assert_eq!(
            w.services.findings_discard(&kept.id),
            Err(AppError::not_found(Entity::Finding))
        );
        assert_eq!(w.temp.names(&kept.id).len(), 3);
    }

    #[test]
    fn a_picture_that_cannot_be_read_leaves_nothing() {
        let w = world();
        let result =
            w.services
                .findings_draft(Some(&w.space), Seen::default(), Some(b"GIF89a".to_vec()));
        assert_eq!(
            result,
            Err(AppError::invalid(Field::Picture, Reason::Invalid))
        );
        assert!(w.services.findings_list(None).unwrap().is_empty());
        assert_eq!(w.temp.files.total_bytes(), 0);
    }

    #[test]
    fn a_cover_is_in_every_copy_and_can_be_taken_off_again() {
        let w = world();
        let open = w.finding("Name is shown");
        assert!(green(&w.shared(&open)) > 0);
        let mut input = w.input("Name is shown");
        input.pictures = open.pictures_with(&[cover()]);
        let hidden = w.save(&open.id, input).unwrap();
        assert_eq!(green(&w.shared(&hidden)), 0);
        let thumb = w
            .services
            .findings_picture(&open.id, PictureSize::Thumb)
            .unwrap();
        assert_eq!(green(&thumb), 0);
        assert_eq!(w.temp.names(&open.id).len(), 3, "the old copies are gone");
        let again = w.save(&open.id, w.input("Name is shown")).unwrap();
        assert!(green(&w.shared(&again)) > 0);
    }

    #[test]
    fn saving_words_does_not_draw_again() {
        let w = world();
        let one = w.finding("One");
        let two = w.save(&one.id, w.input("Two")).unwrap();
        assert_eq!(one.pictures, two.pictures);
    }

    #[test]
    fn a_save_that_is_refused_leaves_the_picture_as_it_was() {
        let w = world();
        let finding = w.finding("Total");
        let mut input = w.input("Total");
        input.pictures = finding.pictures_with(&[cover()]);
        input.space_id = "nowhere".into();
        assert!(w.save(&finding.id, input).is_err());
        assert_eq!(w.temp.names(&finding.id).len(), 3);
        assert_eq!(w.services.findings_get(&finding.id).unwrap(), finding);
    }

    #[test]
    fn a_missing_copy_is_drawn_again_and_a_missing_original_is_said() {
        let w = world();
        let finding = w.finding("Total");
        let names = w.temp.names(&finding.id);
        for name in names.iter().filter(|name| !name.starts_with("original")) {
            w.temp.files.remove(&finding.id, name);
        }
        let get = |size| w.services.findings_picture(&finding.id, size);
        assert!(get(PictureSize::Thumb).is_ok());
        // Under new names, which the row now has.
        let again = w.temp.names(&finding.id);
        assert_eq!(again.len(), names.len());
        let now = w.services.findings_get(&finding.id).unwrap();
        assert!(again.contains(&now.pictures[0].version));
        assert!(get(PictureSize::Thumb).is_ok());
        assert_eq!(w.temp.names(&finding.id), again, "drawn once");
        w.temp.files.remove_all(&finding.id);
        for size in [PictureSize::Thumb, PictureSize::Plain] {
            assert_eq!(
                get(size).map(|_| ()),
                Err(AppError::not_found(Entity::Finding))
            );
        }
        // The words can still be changed.
        assert!(w.save(&finding.id, w.input("Sum")).is_ok());
    }

    #[test]
    fn a_new_one_starts_in_the_project_of_the_last_one_there() {
        let w = world();
        let project = w.services.projects_create(&w.space, "Checkout").unwrap();
        let mut input = w.input("Total");
        input.project_id = Some(project.id.clone());
        let first = w.draft();
        w.save(&first.id, input).unwrap();
        w.clock.advance(days(1));
        assert_eq!(w.draft().project_id, Some(project.id));
        let other = space(&w.services, "Personal");
        let elsewhere = w
            .services
            .findings_draft(Some(&other), Seen::default(), None)
            .unwrap();
        assert_eq!(elsewhere.project_id, None);
        // A Space that is not there any more: the first one.
        let lost = w
            .services
            .findings_draft(Some("gone"), Seen::default(), None)
            .unwrap();
        assert_eq!(lost.space_id, w.space);
    }

    #[test]
    fn a_project_belongs_to_the_space_of_its_finding() {
        let w = world();
        let other = space(&w.services, "Personal");
        let project = w.services.projects_create(&other, "House").unwrap();
        let mut input = w.input("Total");
        input.project_id = Some(project.id.clone());
        let draft = w.draft();
        assert_eq!(
            w.save(&draft.id, input.clone()),
            Err(AppError::invalid(Field::Project, Reason::Invalid))
        );
        input.space_id = other;
        assert!(w.save(&draft.id, input).is_ok());
    }

    #[test]
    fn project_names_are_unique_in_a_space() {
        let w = world();
        let one = w.services.projects_create(&w.space, "Éclair Home").unwrap();
        let same = w
            .services
            .projects_create(&w.space, " éclair  home ")
            .unwrap();
        assert_eq!(one, same);
        let two = w.services.projects_create(&w.space, "Checkout").unwrap();
        assert_eq!(
            w.services.projects_rename(&two.id, "ÉCLAIR HOME"),
            Err(AppError::invalid(Field::Project, Reason::Taken))
        );
        // Only its upper and lower case may change.
        assert_eq!(
            w.services
                .projects_rename(&two.id, "CHECKOUT")
                .unwrap()
                .name,
            "CHECKOUT"
        );
    }

    #[test]
    fn deleting_a_project_keeps_its_findings() {
        let w = world();
        let project = w.services.projects_create(&w.space, "Checkout").unwrap();
        let mut input = w.input("Total");
        input.project_id = Some(project.id.clone());
        let draft = w.draft();
        w.save(&draft.id, input).unwrap();
        w.services.projects_delete(&project.id).unwrap();
        assert_eq!(w.services.findings_get(&draft.id).unwrap().project_id, None);
    }

    #[test]
    fn returning_starts_a_new_round_with_a_note() {
        let w = world();
        let id = w.finding("Total").id;
        let act = |action: &FindingAction| w.services.findings_act(&id, action).unwrap();
        assert!(act(&FindingAction::Fix).marked_at.is_some());
        let back = act(&FindingAction::Return {
            note: " Still 150 ".into(),
        });
        assert_eq!((back.state, back.round), (FindingState::Open, 2));
        assert_eq!(back.return_note, "Still 150");
        assert_eq!(back.marked_at, None);
        let done = act(&FindingAction::Close);
        assert!(done.done_at.is_some());
        assert_eq!(
            act(&FindingAction::Close),
            done,
            "a second time changes nothing"
        );
    }

    #[test]
    fn deleting_can_be_undone_until_it_is_for_good() {
        let w = world();
        let finding = w.finding("Total");
        w.services.findings_delete(&finding.id).unwrap();
        assert!(w.services.findings_list(None).unwrap().is_empty());
        let trash = w.services.trash_list().unwrap();
        assert_eq!(
            (trash[0].kind, trash[0].title.as_str()),
            (TrashKind::Finding, "Total")
        );
        w.services
            .trash_restore(TrashKind::Finding, &finding.id)
            .unwrap();
        assert!(w.services.findings_get(&finding.id).is_ok());
        assert!(
            w.services
                .trash_delete_now(TrashKind::Finding, &finding.id)
                .is_err(),
            "not deleted, so not touched"
        );
        w.services.findings_delete(&finding.id).unwrap();
        w.services
            .trash_delete_now(TrashKind::Finding, &finding.id)
            .unwrap();
        assert!(w.temp.names(&finding.id).is_empty());
    }

    #[test]
    fn a_month_after_done_the_picture_goes_and_the_words_stay() {
        let w = world();
        let finding = w.finding("Total");
        let open = w.finding("Other");
        w.services
            .findings_act(&finding.id, &FindingAction::Close)
            .unwrap();
        w.clock.advance(days(29));
        w.services.purge_deleted().unwrap();
        assert_eq!(w.temp.names(&finding.id).len(), 3);
        w.clock.advance(days(2));
        w.services.purge_deleted().unwrap();
        assert!(w.temp.names(&finding.id).is_empty());
        let kept = w.services.findings_get(&finding.id).unwrap();
        assert_eq!((kept.title.as_str(), kept.pictures), ("Total", vec![]));
        assert_eq!(w.temp.names(&open.id).len(), 3);
    }

    #[test]
    fn a_picture_added_long_after_done_stays_as_long_as_any_other() {
        let w = world();
        let finding = w.finding("Total");
        w.services
            .findings_act(&finding.id, &FindingAction::Close)
            .unwrap();
        w.clock.advance(days(40));
        w.services
            .findings_add_picture(&finding.id, sample(50, 40, Format::Png), &[])
            .unwrap();
        w.services.purge_deleted().unwrap();
        assert_eq!(w.temp.names(&finding.id).len(), 6);
        w.clock.advance(days(31));
        w.services.purge_deleted().unwrap();
        assert!(w.temp.names(&finding.id).is_empty());
    }

    #[test]
    fn files_nothing_names_go_after_a_month_only() {
        let w = world();
        let known = w.finding("Total");
        for name in ["lost-new", "lost-old"] {
            w.temp.files.write(name, "original.png", b"x").unwrap();
        }
        w.temp.age("lost-old", 31);
        w.temp.age(&known.id, 31);
        w.services.purge_deleted().unwrap();
        assert_eq!(w.temp.names("lost-new").len(), 1);
        assert!(w.temp.names("lost-old").is_empty());
        assert_eq!(w.temp.names(&known.id).len(), 3);
    }
}
