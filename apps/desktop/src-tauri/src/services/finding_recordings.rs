//! The recording of a finding (D-204, D-214): taken in, cut, let go and read.
//!
//! It belongs to the picture made from its first frame. Whenever the recording changes, the copy of that picture that a link
//! shows gets a new name too, so a link that still shows the recording from before is noticed like any other change.

use super::Services;
use super::finding_pictures::{changed, covers_of, picture_error};
use super::findings::existing;
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::findings::marks::{self, Mark};
use crate::domain::findings::recording::{Cut, Recording};
use crate::domain::findings::{Finding, MAX_PICTURES};
use crate::native::capture::Draft;
use crate::native::movie::{self, Movie, MovieError};
use crate::native::picture;
use crate::store::finding_pictures::{self as store, PictureRow, VideoRow};
use crate::store::findings;

/// What was taken from the screen for a finding.
#[derive(Debug)]
pub enum Shot {
    Picture(Vec<u8>),
    Recording(Movie),
}

impl From<Vec<u8>> for Shot {
    fn from(bytes: Vec<u8>) -> Self {
        Self::Picture(bytes)
    }
}

pub(super) fn movie_error(error: MovieError) -> AppError {
    match error {
        MovieError::Unreadable => AppError::invalid(Field::Recording, Reason::Invalid),
        MovieError::TooLarge => AppError::invalid(Field::Recording, Reason::TooLong),
        MovieError::Failed => AppError::storage("a recording could not be written"),
    }
}

pub(super) fn recording_of(row: &PictureRow) -> Option<Recording> {
    row.video.as_ref().map(|video| Recording {
        version: video.file.clone(),
        ms: video.ms,
        bytes: video.bytes,
    })
}

/// Whether a picture is what it was. Saved meanwhile is no matter; new marks are.
fn is_still(now: &PictureRow, before: &PictureRow) -> bool {
    *now == PictureRow {
        fresh: now.fresh,
        ..before.clone()
    }
}

/// The picture of a finding that has this very recording.
fn recorded<'a>(rows: &'a [PictureRow], version: &str) -> Result<&'a PictureRow, AppError> {
    rows.iter()
        .find(|row| {
            row.video
                .as_ref()
                .is_some_and(|video| video.file == version)
        })
        .ok_or_else(changed)
}

impl Services {
    fn write_video(&self, finding: &str, movie: &Movie) -> Result<VideoRow, AppError> {
        let file = format!("{}.mp4", self.ids.new_id());
        self.pictures
            .write(finding, &file, &movie.bytes)
            .map_err(AppError::storage)?;
        Ok(VideoRow {
            file,
            ms: movie.ms,
            bytes: u32::try_from(movie.bytes.len()).unwrap_or(u32::MAX),
        })
    }

    /// Writes the files of what was taken. Nothing stays when that fails. `name` is what the file of the picture is called.
    pub(super) fn store_shot(
        &self,
        finding: &str,
        id: String,
        name: &str,
        shot: Shot,
        list: &[Mark],
    ) -> Result<PictureRow, AppError> {
        let (bytes, movie) = match shot {
            Shot::Picture(bytes) => (bytes, None),
            Shot::Recording(mut movie) => (std::mem::take(&mut movie.first), Some(movie)),
        };
        let kept = picture::take_in(bytes).map_err(picture_error)?;
        let row = self.store_picture(finding, id, name, &kept, list)?;
        let Some(movie) = movie else { return Ok(row) };
        match self.write_video(finding, &movie) {
            Ok(video) => Ok(PictureRow {
                video: Some(video),
                ..row
            }),
            Err(error) => {
                self.remove_unnamed(finding, [&row], &[]);
                Err(error)
            }
        }
    }

    /// Whether a recording would find a place: see [`Self::findings_add_recording`]. Asked before the person records.
    pub fn findings_can_record(&self, id: &str, removed: &[String]) -> Result<(), AppError> {
        let rows = self.read(|conn, _| existing(conn, id))?.pictures;
        place_for(&rows, removed).map(|_| ())
    }

    /// A recording for a finding that is stored already. A finding has one at most: another takes the place of the one
    /// before, with what that covered. `removed` as in [`Self::findings_add_picture`].
    pub fn findings_add_recording(
        &self,
        id: &str,
        movie: Movie,
        removed: &[String],
    ) -> Result<Finding, AppError> {
        let before = self.read(|conn, _| existing(conn, id))?.pictures;
        let old = match place_for(&before, removed)? {
            Place::Of(at) => before.get(at).cloned(),
            Place::After(_) => None,
        };
        let covers = covers_of(old.as_ref())?;
        let picture = old
            .as_ref()
            .map_or_else(|| self.ids.new_id(), |old| old.id.clone());
        let made = PictureRow {
            fresh: true,
            ..self.store_shot(
                id,
                picture,
                &self.original_name(),
                Shot::Recording(movie),
                &covers,
            )?
        };
        let added = self.write(|tx, moment, _| {
            let mut row = existing(tx, id)?;
            let stored = row.pictures.clone();
            match (place_for(&stored, removed)?, &old) {
                (Place::Of(at), Some(old)) if is_still(&stored[at], old) => {
                    row.pictures[at] = made.clone();
                }
                (Place::After(gone), None) => {
                    row.pictures.retain(|one| !gone.contains(&one.id));
                    row.pictures.push(made.clone());
                }
                _ => return Err(changed()),
            }
            row.updated_at = moment.now_ms;
            findings::update(tx, &row)?;
            store::set(tx, id, &row.pictures)?;
            Ok((row, stored))
        });
        match added {
            Ok((row, stored)) => {
                self.remove_unnamed(id, &stored, &row.pictures);
                Ok(self.finding_of(row))
            }
            Err(error) => {
                self.remove_unnamed(id, [&made], &[]);
                Err(error)
            }
        }
    }

    /// Puts `next` in the place of the picture `before`, unless that changed while `next` was made.
    fn exchange(
        &self,
        id: &str,
        before: &PictureRow,
        next: PictureRow,
    ) -> Result<Finding, AppError> {
        let stored = self.write(|tx, moment, _| {
            let mut row = existing(tx, id)?;
            let at = row
                .pictures
                .iter()
                .position(|one| is_still(one, before))
                .ok_or_else(changed)?;
            row.pictures[at] = PictureRow {
                fresh: row.pictures[at].fresh,
                ..next.clone()
            };
            row.updated_at = moment.now_ms;
            findings::update(tx, &row)?;
            store::set(tx, id, &row.pictures)?;
            Ok(row)
        });
        match stored {
            Ok(row) => {
                self.remove_unnamed(id, [before], &row.pictures);
                Ok(self.finding_of(row))
            }
            Err(error) => {
                self.remove_unnamed(id, [&next], std::slice::from_ref(before));
                Err(error)
            }
        }
    }

    /// Cuts the recording `version`. What is cut away is gone for good. The picture it belongs to becomes the first frame of
    /// what is left, with the marks at the same places.
    pub fn findings_cut_recording(
        &self,
        id: &str,
        version: &str,
        cut: Cut,
    ) -> Result<Finding, AppError> {
        let row = self.read(|conn, _| existing(conn, id))?;
        let before = recorded(&row.pictures, version)?.clone();
        let ms = before.video.as_ref().map_or(0, |video| video.ms);
        let cut = cut
            .within(ms)
            .ok_or_else(|| AppError::invalid(Field::Recording, Reason::Invalid))?;
        if cut.is_whole(ms) {
            return Ok(self.finding_of(row));
        }
        let list = marks::from_text(&before.marks)
            .ok_or_else(|| AppError::invalid(Field::Picture, Reason::Invalid))?;
        let source = self
            .pictures
            .readable(id, version)
            .ok_or_else(|| AppError::not_found(Entity::Finding))?;
        let target = Draft::new("mp4").map_err(|_| movie_error(MovieError::Failed))?;
        let movie = movie::cut(&source, target.path(), cut).map_err(movie_error)?;
        let next = self.store_shot(
            id,
            before.id.clone(),
            &self.original_name(),
            Shot::Recording(movie),
            &list,
        )?;
        self.exchange(id, &before, next)
    }

    /// Takes the recording `version` away for good. Its picture stays, as a picture.
    pub fn findings_remove_recording(&self, id: &str, version: &str) -> Result<Finding, AppError> {
        let row = self.read(|conn, _| existing(conn, id))?;
        let before = recorded(&row.pictures, version)?.clone();
        let list = marks::from_text(&before.marks)
            .ok_or_else(|| AppError::invalid(Field::Picture, Reason::Invalid))?;
        let original = self
            .pictures
            .read(id, &before.original)
            .map_err(|_| AppError::not_found(Entity::Finding))?;
        let (shared, thumb) = self.draw_copies(id, &original, &list)?;
        let next = PictureRow {
            shared,
            thumb,
            video: None,
            ..before.clone()
        };
        self.exchange(id, &before, next)
    }

    /// The file of the recording `version`, to play it.
    pub fn findings_recording(&self, id: &str, version: &str) -> Result<Vec<u8>, AppError> {
        let row = self.read(|conn, _| existing(conn, id))?;
        recorded(&row.pictures, version)?;
        self.pictures
            .read(id, version)
            .map_err(|_| AppError::not_found(Entity::Finding))
    }
}

/// Where a recording goes.
enum Place {
    /// In the place of the one before.
    Of(usize),
    /// After the others, when these are gone.
    After(Vec<String>),
}

fn place_for(rows: &[PictureRow], removed: &[String]) -> Result<Place, AppError> {
    let is_removed = |row: &PictureRow| removed.contains(&row.id);
    let mut gone = Vec::new();
    if let Some(at) = rows.iter().position(|row| row.video.is_some()) {
        if !is_removed(&rows[at]) {
            return Ok(Place::Of(at));
        }
        gone.push(rows[at].id.clone());
    } else if rows.len() >= MAX_PICTURES {
        let one = rows
            .iter()
            .find(|row| is_removed(row))
            .ok_or_else(|| AppError::invalid(Field::Picture, Reason::TooMany))?;
        gone.push(one.id.clone());
    }
    Ok(Place::After(gone))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::findings::marks::MarkKind;
    use crate::domain::findings::page::Seen;
    use crate::domain::findings::state::FindingAction;
    use crate::domain::findings::{FindingInput, PictureInput};
    use crate::domain::model::NewSpace;
    use crate::native::movie::testing::{sample, shade};
    use crate::native::picture::Format;
    use crate::native::picture::testing::sample as shot;
    use crate::services::finding_pictures::PictureSize;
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

    struct World {
        services: Services,
        temp: TempPictures,
        id: String,
    }

    /// A draft with a recording of six seconds that turns light after two.
    fn world() -> World {
        let (services, _) = fixture();
        let temp = TempPictures::new();
        let services = services.with_pictures(temp.files.clone());
        services
            .spaces_create(NewSpace {
                name: "Office".into(),
                color: None,
            })
            .unwrap();
        let id = services.findings_new_id();
        let shot = Shot::Recording(sample(2_000, 6_000));
        services
            .findings_draft_as(id.clone(), None, Seen::default(), Some(shot))
            .unwrap();
        World { services, temp, id }
    }

    impl World {
        fn now(&self) -> Finding {
            self.services.findings_get(&self.id).unwrap()
        }

        fn version(&self) -> String {
            let of = |one: &crate::domain::findings::FindingPicture| one.recording.clone();
            self.now().pictures.iter().find_map(of).unwrap().version
        }

        fn save(&self, pictures: Vec<PictureInput>) -> Result<Finding, AppError> {
            let now = self.now();
            let input = FindingInput {
                space_id: now.space_id,
                project_id: None,
                kind: now.kind,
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

        fn first(&self) -> Vec<u8> {
            let id = &self.now().pictures[0].id;
            self.services
                .findings_picture(id, PictureSize::Shared)
                .unwrap()
        }

        fn files(&self) -> usize {
            self.temp.names(&self.id).len()
        }
    }

    #[test]
    fn it_is_stored_with_its_first_frame_and_goes_with_it() {
        let w = world();
        let now = w.now();
        let recording = now.pictures[0].recording.clone().unwrap();
        assert!(recording.ms.abs_diff(6_000) < 50 && now.pictures[0].width == 320);
        assert_eq!(w.files(), 4);
        let bytes = w
            .services
            .findings_recording(&w.id, &recording.version)
            .unwrap();
        assert_eq!(bytes.len(), recording.bytes as usize);
        assert!(
            w.services
                .findings_recording(&w.id, &now.pictures[0].original)
                .is_err()
        );
        // Kept through a save, in any order.
        w.services
            .findings_add_picture(&w.id, shot(90, 90, Format::Png), &[])
            .unwrap();
        let mut pictures = w.now().pictures_with(&[]);
        pictures.swap(0, 1);
        pictures[1].marks = vec![COVER];
        let saved = w.save(pictures).unwrap();
        assert_eq!(saved.pictures[1].recording, Some(recording));
        assert_eq!(w.files(), 7);
        // And gone with its picture.
        let mut pictures = w.now().pictures_with(&[]);
        pictures.pop();
        assert_eq!(w.save(pictures).unwrap().pictures.len(), 1);
        assert_eq!(w.files(), 3);
    }

    #[test]
    fn a_cut_leaves_only_what_is_left_and_the_marks_where_they_were() {
        let w = world();
        w.save(w.now().pictures_with(&[COVER])).unwrap();
        let (before, version) = (w.now().pictures[0].clone(), w.version());
        let cut = |from_ms, to_ms| {
            w.services
                .findings_cut_recording(&w.id, &version, Cut { from_ms, to_ms })
        };
        assert_eq!(cut(0, 60_000).unwrap(), w.now(), "nothing to cut");
        assert!(cut(5_500, 6_000).is_err());
        let after = cut(3_000, 5_000).unwrap().pictures[0].clone();
        assert!(after.recording.unwrap().ms.abs_diff(2_000) < 50);
        assert_eq!((after.id, after.marks), (before.id, before.marks));
        assert!(after.original != before.original && after.version != before.version);
        let plain = w
            .services
            .findings_picture(&w.now().pictures[0].id, PictureSize::Plain)
            .unwrap();
        assert!(
            shade(&plain) > 160 && shade(&w.first()) < 80,
            "covered, in the copy only"
        );
        assert_eq!(w.files(), 4);
        // The one from before is gone, for a cut and for a card that still has it.
        assert!(matches!(cut(0, 1_000), Err(AppError::Conflict { .. })));
        assert!(w.services.findings_recording(&w.id, &version).is_err());
    }

    #[test]
    fn without_its_recording_it_is_a_picture_again() {
        let w = world();
        let before = w.now().pictures[0].clone();
        let after = w
            .services
            .findings_remove_recording(&w.id, &w.version())
            .unwrap()
            .pictures[0]
            .clone();
        assert_eq!((after.recording, &after.original), (None, &before.original));
        assert_ne!(after.version, before.version, "a link notices");
        assert_eq!(w.files(), 3);
    }

    #[test]
    fn another_one_takes_the_place_of_the_first_with_what_that_covered() {
        let w = world();
        w.services
            .findings_add_picture(&w.id, shot(90, 90, Format::Png), &[])
            .unwrap();
        let mut pictures = w.now().pictures_with(&[]);
        pictures[0].marks = vec![COVER];
        w.save(pictures).unwrap();
        let before = w.now();
        let add = |removed: &[String]| {
            w.services
                .findings_add_recording(&w.id, sample(1_000, 3_000), removed)
        };
        let again = add(&[]).unwrap();
        assert_eq!(again.pictures[0].id, before.pictures[0].id);
        assert_eq!(again.pictures[0].marks, [COVER]);
        assert_eq!((again.pictures.len(), w.files()), (2, 7));
        // Its picture was removed in the card: the new one is one of its own.
        let after = add(&[before.pictures[0].id.clone()]).unwrap();
        assert_eq!(after.pictures[0].id, before.pictures[1].id);
        assert!(after.pictures[1].recording.is_some() && after.pictures[1].marks.is_empty());
        assert_eq!((after.pictures.len(), w.files()), (2, 7));
    }

    #[test]
    fn a_full_finding_has_no_room_for_one_unless_a_picture_goes() {
        let w = world();
        w.services
            .findings_remove_recording(&w.id, &w.version())
            .unwrap();
        for _ in 1..MAX_PICTURES {
            w.services
                .findings_add_picture(&w.id, shot(90, 90, Format::Png), &[])
                .unwrap();
        }
        let files = w.files();
        let full = Err(AppError::invalid(Field::Picture, Reason::TooMany));
        assert_eq!(w.services.findings_can_record(&w.id, &[]), full);
        assert!(
            w.services
                .findings_add_recording(&w.id, sample(1_000, 2_000), &[])
                .is_err()
        );
        assert_eq!(w.files(), files);
        let gone = [w.now().pictures[2].id.clone()];
        assert_eq!(w.services.findings_can_record(&w.id, &gone), Ok(()));
        let after = w
            .services
            .findings_add_recording(&w.id, sample(1_000, 2_000), &gone)
            .unwrap();
        assert_eq!((after.pictures.len(), w.files()), (MAX_PICTURES, files + 1));
    }

    #[test]
    fn marks_saved_from_an_older_look_do_not_lose_a_recording_or_a_cover() {
        let w = world();
        let old = w.now().pictures_with(&[COVER]);
        w.services
            .findings_cut_recording(
                &w.id,
                &w.version(),
                Cut {
                    from_ms: 3_000,
                    to_ms: 6_000,
                },
            )
            .unwrap();
        assert!(matches!(w.save(old), Err(AppError::Conflict { .. })));
        assert_eq!(w.files(), 4);
        // A cut that was made while a cover was saved would show what it hides.
        let row = w
            .services
            .read(|conn, _| existing(conn, &w.id))
            .unwrap()
            .pictures[0]
            .clone();
        w.save(w.now().pictures_with(&[COVER])).unwrap();
        let next = PictureRow {
            video: None,
            ..row.clone()
        };
        assert!(w.services.exchange(&w.id, &row, next).is_err());
        assert_eq!(w.now().pictures[0].marks, [COVER]);
    }

    #[test]
    fn a_picture_taken_anew_has_no_recording() {
        let w = world();
        w.save(w.now().pictures_with(&[])).unwrap();
        w.services.findings_act(&w.id, &FindingAction::Fix).unwrap();
        let place = Some(w.now().pictures[0].id.clone());
        let back = w
            .services
            .findings_return_with(&w.id, "", vec![(place, shot(90, 90, Format::Png))])
            .unwrap();
        assert_eq!((back.pictures[0].recording.clone(), w.files()), (None, 3));
    }
}
