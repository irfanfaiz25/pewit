//! What is drawn on the picture of a finding (D-156): boxes, arrows and covers. Pure.
//!
//! Places are fractions of the picture (0 to 1 from the top left), so they fit the original, the copy that is
//! shared and the picture on the screen alike.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::domain::error::{AppError, Field, Reason};

/// The most marks one picture holds.
pub const MAX_MARKS: usize = 50;
/// The version of the stored list.
const VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum MarkKind {
    Box,
    /// From the first point to the second, where the head is.
    Arrow,
    /// Hides what is under it, for good in every copy that is shared.
    Cover,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Mark {
    pub kind: MarkKind,
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
}

#[derive(Serialize, Deserialize)]
struct Stored {
    v: u32,
    marks: Vec<Mark>,
}

/// What a picture hides, to compare with later: its covers as text, empty without any.
pub fn covers_text(marks: &[Mark]) -> String {
    let covers: Vec<Mark> = marks
        .iter()
        .copied()
        .filter(|mark| mark.kind == MarkKind::Cover)
        .collect();
    if covers.is_empty() {
        String::new()
    } else {
        to_text(&covers)
    }
}

/// Whether something is hidden now that a picture with the covers of `before` still shows.
pub fn hides_more(before: &str, now: &str) -> bool {
    if now.is_empty() || now == before {
        return false;
    }
    let shown = from_text(before).unwrap_or_default();
    from_text(now)
        .unwrap_or_default()
        .iter()
        .any(|cover| !shown.contains(cover))
}

/// Checks a list from the page: numbers only, kept inside the picture, not too many.
pub fn cleaned(marks: Vec<Mark>) -> Result<Vec<Mark>, AppError> {
    if marks.len() > MAX_MARKS {
        return Err(AppError::invalid(Field::Marks, Reason::TooMany));
    }
    marks
        .into_iter()
        .map(|mark| {
            let points = [mark.x1, mark.y1, mark.x2, mark.y2];
            if points.iter().any(|point| !point.is_finite()) {
                return Err(AppError::invalid(Field::Marks, Reason::Invalid));
            }
            let [x1, y1, x2, y2] = points.map(|point| point.clamp(0.0, 1.0));
            Ok(Mark {
                kind: mark.kind,
                x1,
                y1,
                x2,
                y2,
            })
        })
        .collect()
}

/// The text kept in the database.
pub fn to_text(marks: &[Mark]) -> String {
    serde_json::to_string(&Stored {
        v: VERSION,
        marks: marks.to_vec(),
    })
    .unwrap_or_else(|_| String::from("{\"v\":1,\"marks\":[]}"))
}

/// Reads the stored text. `None` when it cannot be read: a cover may be in it, so the caller must not treat that
/// as "no marks" and share the picture.
pub fn from_text(text: &str) -> Option<Vec<Mark>> {
    let stored: Stored = serde_json::from_str(text).ok()?;
    if stored.v != VERSION {
        return None;
    }
    cleaned(stored.marks).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mark(kind: MarkKind, points: [f64; 4]) -> Mark {
        let [x1, y1, x2, y2] = points;
        Mark {
            kind,
            x1,
            y1,
            x2,
            y2,
        }
    }

    #[test]
    fn a_list_is_read_back_as_it_was() {
        let marks = vec![
            mark(MarkKind::Box, [0.1, 0.2, 0.3, 0.4]),
            mark(MarkKind::Arrow, [0.9, 0.9, 0.5, 0.5]),
            mark(MarkKind::Cover, [0.0, 0.0, 1.0, 0.1]),
        ];
        assert_eq!(from_text(&to_text(&marks)), Some(marks));
        assert_eq!(from_text(&to_text(&[])), Some(vec![]));
    }

    #[test]
    fn places_outside_the_picture_are_moved_to_its_edge() {
        let kept = cleaned(vec![mark(MarkKind::Box, [-1.0, 0.5, 2.0, 0.6])]).unwrap();
        assert_eq!(kept, vec![mark(MarkKind::Box, [0.0, 0.5, 1.0, 0.6])]);
    }

    #[test]
    fn numbers_that_are_not_and_too_many_marks_are_refused() {
        let bad = mark(MarkKind::Cover, [f64::NAN, 0.0, 1.0, 1.0]);
        assert_eq!(
            cleaned(vec![bad]),
            Err(AppError::invalid(Field::Marks, Reason::Invalid))
        );
        let one = mark(MarkKind::Box, [0.0, 0.0, 1.0, 1.0]);
        assert_eq!(
            cleaned(vec![one; MAX_MARKS + 1]),
            Err(AppError::invalid(Field::Marks, Reason::TooMany))
        );
    }

    #[test]
    fn a_text_that_cannot_be_read_is_not_an_empty_list() {
        assert_eq!(from_text("nonsense"), None);
        assert_eq!(from_text("{\"v\":2,\"marks\":[]}"), None);
    }

    #[test]
    fn only_a_new_or_moved_cover_hides_more_than_before() {
        let covers = |list: &[Mark]| covers_text(list);
        let one = mark(MarkKind::Cover, [0.1, 0.1, 0.2, 0.2]);
        let other = mark(MarkKind::Cover, [0.5, 0.5, 0.6, 0.6]);
        let arrow = mark(MarkKind::Arrow, [0.1, 0.1, 0.9, 0.9]);
        assert_eq!(covers(&[arrow]), "");
        assert_eq!(covers(&[arrow, one]), covers(&[one]));
        assert!(hides_more("", &covers(&[one])));
        assert!(hides_more(&covers(&[one]), &covers(&[other])));
        assert!(hides_more(&covers(&[one]), &covers(&[one, other])));
        assert!(!hides_more(&covers(&[one, other]), &covers(&[other])));
        assert!(!hides_more(&covers(&[one]), ""));
        // What was hidden cannot be read: better to say it once too often.
        assert!(hides_more("nonsense", &covers(&[one])));
    }
}
