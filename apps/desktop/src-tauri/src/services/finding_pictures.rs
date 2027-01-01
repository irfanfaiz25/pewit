//! The pictures of a finding (D-156, D-176): taken in, drawn, arranged, taken anew, and read for the page.
//!
//! Files and rows: a picture's files are written before the row that names them and removed after the row is gone, so
//! at every moment the database names only files that are complete. Drawing takes a while and is done outside the
//! database lock.

use std::collections::HashSet;
use std::path::Path;

use super::Services;
use super::finding_recordings::recording_of;
use super::findings::{act, checked, existing};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::findings::marks::{self, Mark, MarkKind};
use crate::domain::findings::state::{FindingAction, apply};
use crate::domain::findings::zoom::ZoomLook;
use crate::domain::findings::{Finding, FindingPicture, MAX_PICTURES, PictureInput};
use crate::native::picture::{self, Picture, PictureError};
use crate::store::finding_pictures::{self as store, PictureRow};
use crate::store::findings;

/// Which copy of a picture the page asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PictureSize {
    /// The small one for the list, with the marks.
    Thumb,
    /// Without marks, for the card, which draws them itself.
    Plain,
    /// The copy a link shows, with marks and covers, for the preview before sharing.
    Shared,
}

/// A picture taken anew: the id of the one it takes the place of, or none for a finding that had no picture.
pub type Retaken = (Option<String>, Vec<u8>);

pub(super) fn picture_error(error: PictureError) -> AppError {
    match error {
        PictureError::Unreadable => AppError::invalid(Field::Picture, Reason::Invalid),
        PictureError::TooLarge => AppError::invalid(Field::Picture, Reason::TooLong),
        PictureError::Failed => AppError::storage("a picture could not be drawn"),
    }
}

pub(super) fn changed() -> AppError {
    AppError::Conflict {
        entity: Entity::Finding,
    }
}

/// The path with the home folder as `~`, so a copied text does not say who the person is.
fn short_path(path: &Path) -> String {
    std::env::var_os("HOME")
        .and_then(|home| path.strip_prefix(home).ok().map(Path::to_path_buf))
        .map_or_else(
            || path.to_string_lossy().into_owned(),
            |rest| format!("~/{}", rest.to_string_lossy()),
        )
}

/// A picture as a save wants it: `marks` is the text to store.
pub(super) struct Wanted {
    id: String,
    original: String,
    list: Vec<Mark>,
    marks: String,
}

/// Checks what the card sent.
pub(super) fn wanted_pictures(input: Vec<PictureInput>) -> Result<Vec<Wanted>, AppError> {
    let mut known = HashSet::new();
    input
        .into_iter()
        .map(|one| {
            if !known.insert(one.id.clone()) {
                return Err(AppError::invalid(Field::Picture, Reason::Invalid));
            }
            let list = marks::cleaned(one.marks)?;
            Ok(Wanted {
                id: one.id,
                original: one.original,
                marks: marks::to_text(&list),
                list,
            })
        })
        .collect()
}

/// Marks belong to the picture they were put on: on one taken anew a cover would hide the wrong place. One that is not
/// there any more is no matter (let go long after the finding was done).
pub(super) fn same_pictures(wanted: &[Wanted], rows: &[PictureRow]) -> Result<(), AppError> {
    let another = wanted.iter().any(|one| {
        rows.iter()
            .any(|row| row.id == one.id && row.original != one.original)
    });
    if another { Err(changed()) } else { Ok(()) }
}

/// The pictures as they are to be stored: those wanted, in their order and with their new copies, and then what came
/// since `before`, which the card could not know.
pub(super) fn arranged(
    wanted: &[Wanted],
    before: &[PictureRow],
    now: &[PictureRow],
    drawn: &[PictureRow],
) -> Vec<PictureRow> {
    let find = |rows: &[PictureRow], id: &str| rows.iter().find(|row| row.id == id).cloned();
    let kept = wanted.iter().filter_map(|one| {
        let row = find(now, &one.id)?;
        Some(PictureRow {
            fresh: false,
            // Never the one from before: it may have been cut meanwhile.
            video: row.video.clone(),
            ..find(drawn, &one.id).unwrap_or(row)
        })
    });
    let new = now.iter().filter(|row| {
        !wanted.iter().any(|one| one.id == row.id) && !before.iter().any(|old| old.id == row.id)
    });
    kept.chain(new.cloned()).collect()
}

/// What a picture covers. Marks that cannot be read may hold a cover, so then nothing is drawn.
pub(super) fn covers_of(picture: Option<&PictureRow>) -> Result<Vec<Mark>, AppError> {
    let Some(picture) = picture else {
        return Ok(Vec::new());
    };
    let list = marks::from_text(&picture.marks)
        .ok_or_else(|| AppError::invalid(Field::Picture, Reason::Invalid))?;
    Ok(list
        .into_iter()
        .filter(|mark| mark.kind == MarkKind::Cover)
        .collect())
}

/// The picture of a finding that is taken anew: none only for a finding that has none.
fn retaken_of<'a>(
    rows: &'a [PictureRow],
    id: Option<&str>,
) -> Result<Option<&'a PictureRow>, AppError> {
    match id {
        Some(id) => rows
            .iter()
            .find(|row| row.id == id)
            .map(Some)
            .ok_or_else(changed),
        None if rows.is_empty() => Ok(None),
        None => Err(changed()),
    }
}

impl Services {
    pub(super) fn picture_of(&self, finding: &str, row: PictureRow) -> FindingPicture {
        FindingPicture {
            width: row.width,
            height: row.height,
            path: self
                .pictures
                .path(finding, &row.shared)
                .map(|path| short_path(&path))
                .unwrap_or_default(),
            marks: marks::from_text(&row.marks).unwrap_or_default(),
            recording: recording_of(&row),
            id: row.id,
            original: row.original,
            version: row.shared,
        }
    }

    /// Removes the files of `rows` that none of `named` has.
    pub(super) fn remove_unnamed<'a>(
        &self,
        finding: &str,
        rows: impl IntoIterator<Item = &'a PictureRow>,
        named: &[PictureRow],
    ) {
        let named: HashSet<&str> = named.iter().flat_map(PictureRow::files).collect();
        for file in rows.into_iter().flat_map(PictureRow::files) {
            if !named.contains(file) {
                self.pictures.remove(finding, file);
            }
        }
    }

    /// Draws both copies of a kept picture and writes them under a new name.
    pub(super) fn draw_copies(
        &self,
        finding: &str,
        original: &[u8],
        list: &[Mark],
    ) -> Result<(String, String), AppError> {
        let copies = picture::draw(original, list).map_err(picture_error)?;
        let name = self.ids.new_id();
        let shared = format!("{name}.{}", copies.shared.format.extension());
        let thumb = format!("{name}-small.{}", copies.thumb.format.extension());
        self.pictures
            .write(finding, &shared, &copies.shared.bytes)
            .and_then(|()| self.pictures.write(finding, &thumb, &copies.thumb.bytes))
            .map_err(|error| {
                self.pictures.remove(finding, &shared);
                AppError::storage(error)
            })?;
        Ok((shared, thumb))
    }

    /// Writes a new picture with its copies. Nothing stays when that fails. `name` is what its file is called.
    pub(super) fn store_picture(
        &self,
        finding: &str,
        id: String,
        name: &str,
        kept: &Picture,
        list: &[Mark],
    ) -> Result<PictureRow, AppError> {
        let original = format!("{name}.{}", kept.format.extension());
        let written = self
            .pictures
            .write(finding, &original, &kept.bytes)
            .map_err(AppError::storage)
            .and_then(|()| self.draw_copies(finding, &kept.bytes, list));
        match written {
            Ok((shared, thumb)) => Ok(PictureRow {
                id,
                original,
                shared,
                thumb,
                width: kept.width,
                height: kept.height,
                marks: marks::to_text(list),
                fresh: false,
                video: None,
            }),
            Err(error) => {
                self.pictures.remove(finding, &original);
                Err(error)
            }
        }
    }

    /// A name no file of a finding has yet.
    pub(super) fn original_name(&self) -> String {
        format!("{}-original", self.ids.new_id())
    }

    /// New copies of the pictures whose marks changed: all of them, or none when one cannot be drawn.
    pub(super) fn draw_changed(
        &self,
        finding: &str,
        wanted: &[Wanted],
        rows: &[PictureRow],
    ) -> Result<Vec<PictureRow>, AppError> {
        let mut drawn = Vec::new();
        for one in wanted {
            let Some(row) = rows
                .iter()
                .find(|row| row.id == one.id && row.marks != one.marks)
            else {
                continue;
            };
            let copies = self
                .pictures
                .read(finding, &row.original)
                .map_err(|_| AppError::not_found(Entity::Finding))
                .and_then(|original| self.draw_copies(finding, &original, &one.list));
            match copies {
                Ok((shared, thumb)) => drawn.push(PictureRow {
                    shared,
                    thumb,
                    marks: one.marks.clone(),
                    ..row.clone()
                }),
                Err(error) => {
                    self.remove_unnamed(finding, &drawn, rows);
                    return Err(error);
                }
            }
        }
        Ok(drawn)
    }

    /// One more picture, after the others. It is kept at once, like the first: nothing is lost if Pewit stops now.
    /// `removed` are those the open card has removed but not saved yet. When there is no room, one of them makes it.
    pub fn findings_add_picture(
        &self,
        id: &str,
        bytes: Vec<u8>,
        removed: &[String],
    ) -> Result<Finding, AppError> {
        /// The place of the picture that has to go, if one has to.
        fn room(pictures: &[PictureRow], removed: &[String]) -> Result<Option<usize>, AppError> {
            if pictures.len() < MAX_PICTURES {
                return Ok(None);
            }
            pictures
                .iter()
                .position(|picture| removed.contains(&picture.id))
                .map(Some)
                .ok_or_else(|| AppError::invalid(Field::Picture, Reason::TooMany))
        }
        room(&self.read(|conn, _| existing(conn, id))?.pictures, removed)?;
        let kept = picture::take_in(bytes).map_err(picture_error)?;
        let made = PictureRow {
            fresh: true,
            ..self.store_picture(id, self.ids.new_id(), &self.original_name(), &kept, &[])?
        };
        let added = self.write(|tx, moment, _| {
            let mut row = existing(tx, id)?;
            let gone = room(&row.pictures, removed)?.map(|at| row.pictures.remove(at));
            row.pictures.push(made.clone());
            row.updated_at = moment.now_ms;
            findings::update(tx, &row)?;
            store::set(tx, id, &row.pictures)?;
            Ok((row, gone))
        });
        match added {
            Ok((row, gone)) => {
                self.remove_unnamed(id, &gone, &row.pictures);
                Ok(self.finding_of(row))
            }
            Err(error) => {
                self.remove_unnamed(id, [&made], &[]);
                Err(error)
            }
        }
    }

    /// Whether a finding can be returned with a new picture, and the picture as it would be shown: what the old one
    /// covered is covered at the same place, because the new one most likely shows the same part of the screen.
    pub fn findings_retake_shown(
        &self,
        id: &str,
        picture: Option<&str>,
        bytes: Vec<u8>,
    ) -> Result<Vec<u8>, AppError> {
        let row = self.read(|conn, _| existing(conn, id))?;
        let covers = covers_of(retaken_of(&row.pictures, picture)?)?;
        let kept = picture::take_in(bytes).map_err(picture_error)?;
        picture::draw(&kept.bytes, &covers)
            .map(|copies| copies.shared.bytes)
            .map_err(picture_error)
    }

    /// A picture for the viewer (D-203): the copy with its marks. Only a card, which has the picture without them already,
    /// gets one to draw on (D-206); it is made for this look, and nothing is stored. `taken` is what the check took, for
    /// `ZoomLook::Now`.
    pub fn findings_zoomed(
        &self,
        finding: &str,
        look: ZoomLook,
        taken: Option<Vec<u8>>,
    ) -> Result<Vec<u8>, AppError> {
        let gone = || AppError::not_found(Entity::Finding);
        let rows = self.read(|conn, _| existing(conn, finding))?.pictures;
        let row_of = |id: &str| rows.iter().find(|row| row.id == id).ok_or_else(gone);
        match look {
            ZoomLook::Now { id } => {
                self.findings_retake_shown(finding, id.as_deref(), taken.ok_or_else(gone)?)
            }
            ZoomLook::Stored { id } => self.findings_picture(&row_of(&id)?.id, PictureSize::Shared),
            ZoomLook::Drawing { picture, .. } => {
                let row = row_of(&picture.id)?;
                same_pictures(&wanted_pictures(vec![picture])?, &rows)?;
                let original = self
                    .pictures
                    .read(finding, &row.original)
                    .map_err(|_| gone())?;
                picture::draw(&original, &[])
                    .map(|copies| copies.shared.bytes)
                    .map_err(picture_error)
            }
        }
    }

    /// "Still wrong" with pictures of how it looks now, each in the place of an old one (D-164, D-176). The files are
    /// written first, so the finding is returned with all of them or not at all.
    pub fn findings_return_with(
        &self,
        id: &str,
        note: &str,
        retaken: Vec<Retaken>,
    ) -> Result<Finding, AppError> {
        let action = checked(&FindingAction::Return { note: note.into() })?;
        let before = self.read(|conn, _| existing(conn, id))?;
        apply(before.state, before.round, &action)?;
        let mut made: Vec<PictureRow> = Vec::new();
        for (picture, bytes) in retaken {
            let one = retaken_of(&before.pictures, picture.as_deref()).and_then(|old| {
                let covers = covers_of(old)?;
                let kept = picture::take_in(bytes).map_err(picture_error)?;
                let place = old.map_or_else(|| self.ids.new_id(), |old| old.id.clone());
                self.store_picture(id, place, &self.original_name(), &kept, &covers)
            });
            match one {
                Ok(one) => made.push(one),
                Err(error) => {
                    self.remove_unnamed(id, &made, &before.pictures);
                    return Err(error);
                }
            }
        }
        let returned = self.write(|tx, moment, _| {
            let row = existing(tx, id)?;
            let old = row.pictures.clone();
            let mut row = act(tx, moment, row, &action)?;
            for one in &made {
                match row.pictures.iter().position(|row| row.id == one.id) {
                    Some(place) => row.pictures[place] = one.clone(),
                    None if row.pictures.is_empty() && before.pictures.is_empty() => {
                        row.pictures.push(one.clone());
                    }
                    // Removed meanwhile, or the first one was added.
                    None => return Err(changed()),
                }
            }
            store::set(tx, id, &row.pictures)?;
            Ok((row, old))
        });
        match returned {
            Ok((row, old)) => {
                self.remove_unnamed(id, &old, &row.pictures);
                Ok(self.finding_of(row))
            }
            Err(error) => {
                self.remove_unnamed(id, &made, &before.pictures);
                Err(error)
            }
        }
    }

    /// A picture for the page. A copy that is missing is drawn again from the original; without that one the picture is
    /// gone (`NotFound`), and the finding still works.
    pub fn findings_picture(&self, id: &str, size: PictureSize) -> Result<Vec<u8>, AppError> {
        let gone = || AppError::not_found(Entity::Finding);
        let (finding, picture) = self
            .read(|conn, _| Ok(store::get(conn, id)?))?
            .ok_or_else(gone)?;
        let copy = match size {
            PictureSize::Thumb => Some(&picture.thumb),
            PictureSize::Shared => Some(&picture.shared),
            PictureSize::Plain => None,
        };
        if let Some(bytes) = copy.and_then(|name| self.pictures.read(&finding, name).ok()) {
            return Ok(bytes);
        }
        let original = self
            .pictures
            .read(&finding, &picture.original)
            .map_err(|_| gone())?;
        if size == PictureSize::Plain {
            return picture::preview(&original)
                .map(|made| made.bytes)
                .map_err(picture_error);
        }
        // A list of marks that cannot be read may hold a cover: then no copy is made.
        let list = marks::from_text(&picture.marks).ok_or_else(gone)?;
        let (shared, thumb) = self.draw_copies(&finding, &original, &list)?;
        let drawn = if size == PictureSize::Shared {
            &shared
        } else {
            &thumb
        };
        let bytes = self
            .pictures
            .read(&finding, drawn)
            .map_err(AppError::storage)?;
        let named = self.write(|tx, _, _| Ok(store::set_copies(tx, &picture, &shared, &thumb)?));
        let (old_shared, old_thumb) = if matches!(named, Ok(true)) {
            (&picture.shared, &picture.thumb)
        } else {
            (&shared, &thumb)
        };
        self.pictures.remove(&finding, old_shared);
        self.pictures.remove(&finding, old_thumb);
        Ok(bytes)
    }

    /// Draws every copy that is missing, as after a restored backup or an import, so the text for an agent and a link find
    /// them. Returns the findings it was done for. One without its original stays without.
    pub fn findings_draw_missing(&self) -> Result<Vec<String>, AppError> {
        let rows = self.read(|conn, _| Ok(findings::list(conn, None)?))?;
        Ok(rows
            .into_iter()
            .filter(|row| {
                row.pictures
                    .iter()
                    .filter(|one| self.pictures.readable(&row.id, &one.shared).is_none())
                    // Not `any`: each of them is drawn.
                    .filter(|one| self.findings_picture(&one.id, PictureSize::Shared).is_ok())
                    .count()
                    > 0
            })
            .map(|row| row.id)
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::findings::page::Seen;
    use crate::domain::findings::{FindingInput, FindingKind};
    use crate::domain::model::NewSpace;
    use crate::native::picture::Format;
    use crate::native::picture::testing::{green, sample};
    use crate::services::testing::fixture;
    use crate::store::pictures::testing::TempPictures;

    const COVER: Mark = Mark {
        kind: MarkKind::Cover,
        x1: 0.4,
        y1: 0.4,
        x2: 0.6,
        y2: 0.6,
        number: None,
        text: None,
    };

    /// A picture that can be told by its width.
    fn shot(width: u32) -> Vec<u8> {
        sample(width, 40, Format::Png)
    }

    struct World {
        services: Services,
        temp: TempPictures,
        id: String,
    }

    /// An open finding with `count` pictures, 101, 102 … pixels wide.
    fn world(count: u32) -> World {
        let (services, _) = fixture();
        let temp = TempPictures::new();
        let services = services.with_pictures(temp.files.clone());
        services
            .spaces_create(NewSpace {
                name: "Office".into(),
                color: None,
            })
            .unwrap();
        let first = (count > 0).then(|| shot(101));
        let id = services
            .findings_draft(None, Seen::default(), first)
            .unwrap()
            .id;
        for index in 2..=count {
            services
                .findings_add_picture(&id, shot(100 + index), &[])
                .unwrap();
        }
        let w = World { services, temp, id };
        w.save(w.now().pictures_with(&[])).unwrap();
        w
    }

    impl World {
        fn now(&self) -> Finding {
            self.services.findings_get(&self.id).unwrap()
        }

        fn save(&self, pictures: Vec<PictureInput>) -> Result<Finding, AppError> {
            let now = self.now();
            let input = FindingInput {
                space_id: now.space_id,
                project_id: None,
                kind: FindingKind::Issue,
                urgent: false,
                title: "Total".into(),
                expected: String::new(),
                address: String::new(),
                page_title: String::new(),
                system: String::new(),
                pictures,
                draft: false,
            };
            self.services.findings_save(&self.id, input)
        }

        fn files(&self) -> Vec<String> {
            self.temp.names(&self.id)
        }
    }

    fn widths(finding: &Finding) -> Vec<u32> {
        finding.pictures.iter().map(|one| one.width).collect()
    }

    #[test]
    fn there_are_at_most_six_and_one_too_many_leaves_nothing() {
        let w = world(6);
        assert_eq!(widths(&w.now()), [101, 102, 103, 104, 105, 106]);
        let files = w.files();
        assert_eq!(files.len(), 18);
        assert_eq!(
            w.services.findings_add_picture(&w.id, shot(107), &[]),
            Err(AppError::invalid(Field::Picture, Reason::TooMany))
        );
        assert!(
            w.services
                .findings_add_picture(&w.id, b"none".to_vec(), &[])
                .is_err()
        );
        assert_eq!(w.files(), files);
    }

    #[test]
    fn one_the_card_removed_makes_room_only_when_there_is_none() {
        let w = world(5);
        let second = vec![w.now().pictures[1].id.clone()];
        let add = |width| {
            w.services
                .findings_add_picture(&w.id, shot(width), &second)
                .map(|finding| widths(&finding))
        };
        assert_eq!(add(106).unwrap(), [101, 102, 103, 104, 105, 106]);
        assert_eq!(add(107).unwrap(), [101, 103, 104, 105, 106, 107]);
        assert_eq!(w.files().len(), 18);
        assert_eq!(
            add(108),
            Err(AppError::invalid(Field::Picture, Reason::TooMany))
        );
        assert_eq!(w.files().len(), 18);
    }

    #[test]
    fn they_are_moved_and_removed_with_their_files_and_only_what_changed_is_drawn() {
        let w = world(4);
        let before = w.now();
        let mut pictures = before.pictures_with(&[]);
        pictures[3].marks = vec![COVER];
        pictures.swap(0, 3);
        pictures.remove(1);
        let after = w.save(pictures).unwrap();
        assert_eq!(widths(&after), [104, 103, 101]);
        assert_eq!(after.pictures[0].id, before.pictures[3].id);
        assert_eq!(after.pictures[0].marks, [COVER]);
        assert_ne!(after.pictures[0].version, before.pictures[3].version);
        assert_eq!(
            after.pictures[1..],
            [before.pictures[2].clone(), before.pictures[0].clone()]
        );
        assert_eq!(w.files().len(), 9);
        // None at all is fine too: the words stay.
        assert!(w.save(vec![]).unwrap().pictures.is_empty());
        assert!(w.files().is_empty());
        assert_eq!(
            widths(
                &w.services
                    .findings_add_picture(&w.id, shot(50), &[])
                    .unwrap()
            ),
            [50]
        );
    }

    #[test]
    fn a_list_that_names_one_twice_or_an_unknown_one_changes_nothing_it_should_not() {
        let w = world(2);
        let mut twice = w.now().pictures_with(&[]);
        twice[1] = twice[0].clone();
        assert!(w.save(twice).is_err());
        let mut unknown = w.now().pictures_with(&[]);
        unknown.push(PictureInput {
            id: "nobody".into(),
            original: "../x".into(),
            marks: vec![],
        });
        assert_eq!(widths(&w.save(unknown).unwrap()), [101, 102]);
    }

    #[test]
    fn one_that_comes_while_the_card_is_saved_stays_after_the_others() {
        let row = |id: &str| PictureRow {
            id: id.into(),
            original: id.into(),
            shared: id.into(),
            thumb: id.into(),
            width: 1,
            height: 1,
            marks: String::new(),
            fresh: false,
            video: None,
        };
        let wanted: Vec<Wanted> = ["c", "a"]
            .map(|id| Wanted {
                id: id.into(),
                original: id.into(),
                list: vec![],
                marks: String::new(),
            })
            .into();
        let before = [row("a"), row("b"), row("c")];
        let now = [row("a"), row("b"), row("c"), row("d")];
        let again = PictureRow {
            shared: "drawn".into(),
            ..row("a")
        };
        assert_eq!(
            arranged(&wanted, &before, &now, std::slice::from_ref(&again)),
            [row("c"), again, row("d")]
        );
        // Let go meanwhile: there is nothing to draw on.
        assert!(arranged(&wanted, &before, &[], &[row("a")]).is_empty());
    }

    #[test]
    fn the_viewer_gets_what_a_cover_hides_only_to_draw_on() {
        let w = world(1);
        // Large enough for its green block to be seen (`sample`).
        w.services
            .findings_add_picture(&w.id, sample(600, 400, Format::Png), &[])
            .unwrap();
        let picture = |marks: &[Mark]| w.now().pictures_with(marks).swap_remove(1);
        let look = |look: ZoomLook, taken| w.services.findings_zoomed(&w.id, look, taken).unwrap();
        let drawing = |picture: PictureInput| ZoomLook::Drawing {
            picture,
            width: 600,
            height: 400,
            past: vec![],
            next: vec![],
        };
        let id = picture(&[]).id;
        let stored = || ZoomLook::Stored { id: id.clone() };
        assert!(green(&look(stored(), None)) > 1000);

        // Saved: the very file that a link shows.
        let mut pictures = w.now().pictures_with(&[]);
        pictures[1].marks = vec![COVER];
        w.save(pictures).unwrap();
        let shown = look(stored(), None);
        assert_eq!(green(&shown), 0);
        let shared = |id: &str| {
            w.services
                .findings_picture(id, PictureSize::Shared)
                .unwrap()
        };
        assert_eq!(shown, shared(&id));
        // From the card, to draw on: without it, so it can be moved or taken away. Nothing is stored for that.
        let files = w.files();
        assert!(green(&look(drawing(picture(&[COVER])), None)) > 1000);
        assert_eq!(w.files(), files);
        // And how it looks now is covered at the same place.
        let now = ZoomLook::Now {
            id: Some(id.clone()),
        };
        let taken = Some(sample(600, 400, Format::Png));
        assert_eq!(green(&look(now.clone(), taken)), 0);

        // Not of this finding, not taken, or not the picture the marks were put on.
        let refused = |one: ZoomLook| w.services.findings_zoomed(&w.id, one, None).is_err();
        assert!(refused(ZoomLook::Stored { id: "x".into() }));
        assert!(refused(now));
        let mut other = picture(&[]);
        other.original = "another.png".into();
        assert!(refused(drawing(other)));
    }

    #[test]
    fn a_return_changes_only_the_pictures_taken_again() {
        let w = world(3);
        let mut pictures = w.now().pictures_with(&[]);
        pictures[2].marks = vec![COVER];
        let before = w.save(pictures).unwrap();
        w.services.findings_act(&w.id, &FindingAction::Fix).unwrap();
        let place = |index: usize| Some(before.pictures[index].id.clone());
        let taken = vec![(place(2), shot(203)), (place(0), shot(201))];
        let after = w.services.findings_return_with(&w.id, "No", taken).unwrap();
        assert_eq!((widths(&after), after.round), (vec![201, 102, 203], 2));
        assert_eq!(after.pictures[2].id, before.pictures[2].id);
        assert_ne!(after.pictures[2].original, before.pictures[2].original);
        assert_eq!(after.pictures[2].marks, [COVER]);
        assert_eq!(after.pictures[1], before.pictures[1]);
        assert_eq!(w.files().len(), 9);
        // Marks for the picture before do not land on the new one.
        assert!(matches!(
            w.save(before.pictures_with(&[COVER])),
            Err(AppError::Conflict { .. })
        ));
    }

    #[test]
    fn a_return_with_a_picture_nobody_has_a_place_for_is_refused_whole() {
        let w = world(2);
        w.services.findings_act(&w.id, &FindingAction::Fix).unwrap();
        let (before, files) = (w.now(), w.files());
        for place in [None, Some("removed".to_owned())] {
            let first = Some(before.pictures[0].id.clone());
            let taken = vec![(first, shot(201)), (place, shot(202))];
            assert!(w.services.findings_return_with(&w.id, "", taken).is_err());
        }
        assert_eq!((w.now(), w.files()), (before, files));
    }

    #[test]
    fn a_finding_without_a_picture_gets_one_when_it_is_returned() {
        let w = world(0);
        w.services.findings_act(&w.id, &FindingAction::Fix).unwrap();
        assert!(
            w.services
                .findings_retake_shown(&w.id, None, shot(90))
                .is_ok()
        );
        let back = w
            .services
            .findings_return_with(&w.id, "", vec![(None, shot(90))])
            .unwrap();
        assert_eq!(widths(&back), [90]);
    }

    /// `cargo test --release six_large_pictures_cost -- --ignored --nocapture`: what a draft costs while the person types
    /// (21G). Only a picture whose marks changed is drawn again.
    #[test]
    #[ignore = "a measurement, not a check"]
    fn six_large_pictures_cost() {
        let w = world(0);
        for _ in 0..MAX_PICTURES {
            let started = std::time::Instant::now();
            w.services
                .findings_add_picture(&w.id, sample(5120, 2880, Format::Png), &[])
                .unwrap();
            println!("added: {:?}", started.elapsed());
        }
        let timed = |what: &str, pictures: Vec<PictureInput>| {
            let started = std::time::Instant::now();
            w.save(pictures).unwrap();
            println!("{what}: {:?}", started.elapsed());
        };
        timed("saved, only words", w.now().pictures_with(&[]));
        let mut pictures = w.now().pictures_with(&[]);
        pictures[2].marks = vec![COVER];
        timed("saved, one with new marks", pictures.clone());
        pictures.swap(0, 5);
        timed("saved, in another order", pictures);
        let started = std::time::Instant::now();
        w.now();
        println!("read: {:?}", started.elapsed());
    }
}
