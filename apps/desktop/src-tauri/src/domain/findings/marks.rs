//! What is drawn on the picture of a finding (D-156): boxes, arrows and covers, and numbers and short texts (D-189). Pure.
//!
//! Places are fractions of the picture (0 to 1 from the top left), so they fit the original, the copy that is
//! shared and the picture on the screen alike.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::domain::error::{AppError, Field, Reason};
use crate::domain::validation;

/// The most marks one picture holds.
pub const MAX_MARKS: usize = 50;
/// The highest number put on a picture.
pub const MAX_NUMBER: u8 = 99;
/// The version of a stored list of boxes, arrows and covers, and of one with a number or a text in it. An older Pewit
/// cannot read the second and says so, instead of leaving out what it does not know.
const SHAPES: u32 = 1;
const PINS: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum MarkKind {
    Box,
    /// From the first point to the second, where the head is.
    Arrow,
    /// Hides what is under it, for good in every copy that is shared.
    Cover,
    /// A number with its middle at the first point.
    Number,
    /// A short text with its top left at the first point.
    Text,
}

impl MarkKind {
    /// A number and a text sit at one point; how large they are follows from the picture (`pins`).
    pub fn is_pin(self) -> bool {
        matches!(self, Self::Number | Self::Text)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Mark {
    pub kind: MarkKind,
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
    /// Only for a number, 1 to 99.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub number: Option<u8>,
    /// Only for a text: one line of at most 40 characters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub text: Option<String>,
}

#[cfg(test)]
impl Mark {
    pub fn shape(kind: MarkKind, [x1, y1, x2, y2]: [f64; 4]) -> Self {
        Self {
            kind,
            x1,
            y1,
            x2,
            y2,
            number: None,
            text: None,
        }
    }

    pub fn number(number: u8, x: f64, y: f64) -> Self {
        Self {
            number: Some(number),
            ..Self::shape(MarkKind::Number, [x, y, x, y])
        }
    }

    pub fn text(text: &str, x: f64, y: f64) -> Self {
        Self {
            text: Some(text.to_owned()),
            ..Self::shape(MarkKind::Text, [x, y, x, y])
        }
    }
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
        .filter(|mark| mark.kind == MarkKind::Cover)
        .cloned()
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

/// Checks a list from the page: places inside the picture, a number and a text where they belong, not too many.
pub fn cleaned(marks: Vec<Mark>) -> Result<Vec<Mark>, AppError> {
    if marks.len() > MAX_MARKS {
        return Err(AppError::invalid(Field::Marks, Reason::TooMany));
    }
    marks.into_iter().map(checked).collect()
}

fn checked(mark: Mark) -> Result<Mark, AppError> {
    let invalid = || AppError::invalid(Field::Marks, Reason::Invalid);
    let points = [mark.x1, mark.y1, mark.x2, mark.y2];
    if points.iter().any(|point| !point.is_finite()) {
        return Err(invalid());
    }
    let [x1, y1, x2, y2] = points.map(|point| point.clamp(0.0, 1.0));
    let (x2, y2) = if mark.kind.is_pin() {
        (x1, y1)
    } else {
        (x2, y2)
    };
    let number = match mark.kind {
        MarkKind::Number => Some(
            mark.number
                .filter(|number| (1..=MAX_NUMBER).contains(number))
                .ok_or_else(invalid)?,
        ),
        _ => None,
    };
    let text = match mark.kind {
        MarkKind::Text => Some(validation::mark_text(&mark.text.unwrap_or_default())?),
        _ => None,
    };
    Ok(Mark {
        kind: mark.kind,
        x1,
        y1,
        x2,
        y2,
        number,
        text,
    })
}

/// The text kept in the database.
pub fn to_text(marks: &[Mark]) -> String {
    let pins = marks.iter().any(|mark| mark.kind.is_pin());
    serde_json::to_string(&Stored {
        v: if pins { PINS } else { SHAPES },
        marks: marks.to_vec(),
    })
    .unwrap_or_else(|_| String::from("{\"v\":1,\"marks\":[]}"))
}

/// Reads the stored text. `None` when it cannot be read: a cover may be in it, so the caller must not treat that
/// as "no marks" and share the picture.
pub fn from_text(text: &str) -> Option<Vec<Mark>> {
    let stored: Stored = serde_json::from_str(text).ok()?;
    if !(SHAPES..=PINS).contains(&stored.v) {
        return None;
    }
    cleaned(stored.marks).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mark(kind: MarkKind, points: [f64; 4]) -> Mark {
        Mark::shape(kind, points)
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
    fn only_a_number_or_a_text_makes_it_the_second_version() {
        let shapes = [mark(MarkKind::Cover, [0.0, 0.0, 1.0, 0.5])];
        assert_eq!(
            to_text(&shapes),
            r#"{"v":1,"marks":[{"kind":"cover","x1":0.0,"y1":0.0,"x2":1.0,"y2":0.5}]}"#
        );
        let mut all = shapes.to_vec();
        all.push(Mark::number(3, 0.5, 0.25));
        all.push(Mark::text("Harusnya 10% 👍", 0.1, 0.2));
        assert_eq!(
            to_text(&all),
            concat!(
                r#"{"v":2,"marks":[{"kind":"cover","x1":0.0,"y1":0.0,"x2":1.0,"y2":0.5},"#,
                r#"{"kind":"number","x1":0.5,"y1":0.25,"x2":0.5,"y2":0.25,"number":3},"#,
                r#"{"kind":"text","x1":0.1,"y1":0.2,"x2":0.1,"y2":0.2,"text":"Harusnya 10% 👍"}]}"#
            )
        );
        assert_eq!(from_text(&to_text(&all)), Some(all.clone()));
        // What is hidden is told apart as before, whatever else is on the picture.
        assert_eq!(covers_text(&all), to_text(&shapes));
    }

    #[test]
    fn a_number_and_a_text_are_checked() {
        let one = |mark: Mark| cleaned(vec![mark]).map(|mut list| list.remove(0));
        let invalid = |reason| Err(AppError::invalid(Field::Marks, reason));
        for number in [0, 100, 255] {
            assert_eq!(
                one(Mark::number(number, 0.5, 0.5)),
                invalid(Reason::Invalid)
            );
        }
        assert_eq!(
            one(mark(MarkKind::Number, [0.5; 4])),
            invalid(Reason::Invalid)
        );
        assert!(one(Mark::number(99, 0.5, 0.5)).is_ok());

        assert_eq!(
            one(Mark::text(" two\n lines ", 0.5, 0.5)),
            Ok(Mark::text("two lines", 0.5, 0.5))
        );
        assert_eq!(one(Mark::text(" \n", 0.5, 0.5)), invalid(Reason::Empty));
        assert!(one(Mark::text(&"é".repeat(40), 0.5, 0.5)).is_ok());
        assert_eq!(
            one(Mark::text(&"é".repeat(41), 0.5, 0.5)),
            invalid(Reason::TooLong)
        );
        // Each kind keeps what belongs to it, and sits at one point.
        let odd = Mark {
            text: Some("no".into()),
            x2: 0.9,
            ..Mark::number(1, 0.5, 0.5)
        };
        assert_eq!(one(odd), Ok(Mark::number(1, 0.5, 0.5)));
        let odd = Mark {
            number: Some(1),
            ..mark(MarkKind::Box, [0.1, 0.1, 0.2, 0.2])
        };
        assert_eq!(one(odd), Ok(mark(MarkKind::Box, [0.1, 0.1, 0.2, 0.2])));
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
        assert_eq!(from_text("{\"v\":3,\"marks\":[]}"), None);
        // One mark that cannot be read, beside a cover, is not left out.
        let cover = r#"{"kind":"cover","x1":0.0,"y1":0.0,"x2":1.0,"y2":0.5}"#;
        for odd in [
            r#"{"kind":"star","x1":0.0,"y1":0.0,"x2":1.0,"y2":0.5}"#,
            r#"{"kind":"number","x1":0.0,"y1":0.0,"x2":0.0,"y2":0.0,"number":100}"#,
            r#"{"kind":"number","x1":0.0,"y1":0.0,"x2":0.0,"y2":0.0,"number":300}"#,
            r#"{"kind":"text","x1":0.0,"y1":0.0,"x2":0.0,"y2":0.0}"#,
        ] {
            let text = format!(r#"{{"v":2,"marks":[{cover},{odd}]}}"#);
            assert_eq!(from_text(&text), None, "{odd}");
        }
    }

    #[test]
    fn only_a_new_or_moved_cover_hides_more_than_before() {
        let covers = |list: &[&Mark]| {
            covers_text(&list.iter().map(|mark| (*mark).clone()).collect::<Vec<_>>())
        };
        let one = &mark(MarkKind::Cover, [0.1, 0.1, 0.2, 0.2]);
        let other = &mark(MarkKind::Cover, [0.5, 0.5, 0.6, 0.6]);
        let arrow = &mark(MarkKind::Arrow, [0.1, 0.1, 0.9, 0.9]);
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
