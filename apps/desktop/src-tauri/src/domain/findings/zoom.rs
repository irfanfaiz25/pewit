//! Looking closely at the pictures of a finding (22C, D-203): what is shown in the viewer, and where its window goes. Pure.
//!
//! From the check every picture is one with its marks: what a cover hides stays hidden at every zoom. From a card the marks
//! are drawn on it, as on the card itself, so that one comes without them. The viewer only names a place in this list and
//! never says which copy it wants.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::marks::{self, Mark};
use super::{MAX_PICTURES, PictureInput};
use crate::domain::error::{AppError, Field, Reason};
use crate::domain::placement::{Placement, ScreenRect};

/// The distance to the edges of the screen, so it is seen that something is under it.
const AWAY: f64 = 12.0;
/// The most there can be: each picture as it was, and as it looks now.
const MOST: usize = 2 * MAX_PICTURES;

/// Which picture it is, and with which marks.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum ZoomLook {
    /// As it is stored.
    Stored { id: String },
    /// To draw on, with the marks its card has now, which may not be saved yet, and the ones to go back and forward to.
    Drawing {
        picture: PictureInput,
        /// The size the marks are laid out for, as on the card.
        width: u32,
        height: u32,
        past: Vec<Vec<Mark>>,
        next: Vec<Vec<Mark>>,
    },
    /// What was taken in the check in the place of this one, or for a finding that has none.
    Now { id: Option<String> },
}

/// One picture for the viewer.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ZoomPicture {
    /// What it is called, already translated.
    pub name: String,
    pub look: ZoomLook,
}

/// The marks of a picture that can be drawn on.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ZoomDrawing {
    pub width: u32,
    pub height: u32,
    pub past: Vec<Vec<Mark>>,
    pub now: Vec<Mark>,
    pub next: Vec<Vec<Mark>>,
}

/// One picture as the viewer knows it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ZoomShownPicture {
    pub name: String,
    /// Nothing when it is only looked at.
    pub drawing: Option<ZoomDrawing>,
}

impl From<&ZoomPicture> for ZoomShownPicture {
    fn from(one: &ZoomPicture) -> Self {
        let drawing = match &one.look {
            ZoomLook::Drawing {
                picture,
                width,
                height,
                past,
                next,
            } => Some(ZoomDrawing {
                width: *width,
                height: *height,
                past: past.clone(),
                now: picture.marks.clone(),
                next: next.clone(),
            }),
            ZoomLook::Stored { .. } | ZoomLook::Now { .. } => None,
        };
        Self {
            name: one.name.clone(),
            drawing,
        }
    }
}

/// One thing done to the marks of a picture. The viewer and the card do the same with it, so they never differ.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum ZoomStep {
    Marks { marks: Vec<Mark> },
    Undo,
    Redo,
}

/// What the card hears of it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ZoomDrawn {
    /// The picture.
    pub id: String,
    pub step: ZoomStep,
}

/// A step for the picture at that place, for the card. Refused when that one is only looked at, or the marks are not ones
/// that could be saved.
pub fn drawn(pictures: &[ZoomPicture], at: u32, step: ZoomStep) -> Result<ZoomDrawn, AppError> {
    let Some(ZoomLook::Drawing { picture, .. }) = pictures.get(at as usize).map(|one| &one.look)
    else {
        return Err(AppError::invalid(Field::Picture, Reason::Invalid));
    };
    if let ZoomStep::Marks { marks } = &step {
        marks::cleaned(marks.clone())?;
    }
    Ok(ZoomDrawn {
        id: picture.id.clone(),
        step,
    })
}

/// What the viewer says about them.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ZoomShown {
    /// The sentence of the finding; may be empty.
    pub title: String,
    pub pictures: Vec<ZoomShownPicture>,
    /// The one to begin with, from 0.
    pub at: u32,
}

/// How it was closed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ZoomClosed {
    /// The one that was on show then.
    pub at: u32,
    /// The keyboard goes back to where it was. Not when the person went on somewhere else.
    pub back: bool,
}

/// Checks what a page wants to show.
pub fn checked(pictures: &[ZoomPicture], at: u32) -> Result<(), AppError> {
    if pictures.len() > MOST {
        return Err(AppError::invalid(Field::Picture, Reason::TooMany));
    }
    if at as usize >= pictures.len() {
        return Err(AppError::invalid(Field::Picture, Reason::Empty));
    }
    Ok(())
}

/// As large as the screen that `point` is on allows.
pub fn frame((x, y): (f64, f64), screens: &[ScreenRect]) -> Option<Placement> {
    let on = |screen: &&ScreenRect| {
        (screen.x..screen.x + screen.width).contains(&x)
            && (screen.y..screen.y + screen.height).contains(&y)
    };
    let screen = screens.iter().find(on).or(screens.first())?;
    Some(Placement {
        x: screen.x + AWAY,
        y: screen.y + AWAY,
        width: (screen.width - 2.0 * AWAY).max(1.0),
        height: (screen.height - 2.0 * AWAY).max(1.0),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_fills_the_screen_it_was_opened_on() {
        let screen = |x: f64, width: f64| ScreenRect {
            x,
            y: 30.0,
            width,
            height: 800.0,
        };
        let screens = [screen(0.0, 1440.0), screen(1440.0, 2560.0)];
        let at = |point| frame(point, &screens).unwrap();
        assert_eq!(
            (at((1500.0, 100.0)).x, at((1500.0, 100.0)).width),
            (1452.0, 2536.0)
        );
        assert_eq!((at((10.0, 100.0)).x, at((10.0, 100.0)).y), (12.0, 42.0));
        // On none of them, as after a screen was taken away.
        assert_eq!(at((9000.0, 100.0)).x, 12.0);
        assert_eq!(frame((0.0, 0.0), &[]), None);
    }

    #[test]
    fn it_starts_at_a_picture_that_is_there() {
        let picture = |id: &str| ZoomPicture {
            name: "Picture".into(),
            look: ZoomLook::Stored { id: id.into() },
        };
        assert!(checked(&[], 0).is_err());
        assert!(checked(&[picture("a")], 1).is_err());
        assert!(checked(&[picture("a"), picture("b")], 1).is_ok());
        assert!(checked(&vec![picture("a"); MOST + 1], 0).is_err());
    }

    #[test]
    fn only_a_picture_that_was_opened_to_draw_on_takes_marks() {
        let mark: Mark = serde_json::from_value(serde_json::json!({
            "kind": "box", "x1": 0.1, "y1": 0.1, "x2": 0.5, "y2": 0.5
        }))
        .unwrap();
        let picture = |look| ZoomPicture {
            name: "Picture".into(),
            look,
        };
        let pictures = [
            picture(ZoomLook::Stored { id: "a".into() }),
            picture(ZoomLook::Drawing {
                picture: PictureInput {
                    id: "b".into(),
                    original: "b.png".into(),
                    marks: vec![mark.clone()],
                },
                width: 800,
                height: 600,
                past: vec![vec![]],
                next: vec![],
            }),
        ];
        let shown = pictures.each_ref().map(ZoomShownPicture::from);
        assert_eq!(shown[0].drawing, None);
        let drawing = shown[1].drawing.as_ref().unwrap();
        assert_eq!((drawing.now.len(), drawing.past.len()), (1, 1));

        let marks = |count| ZoomStep::Marks {
            marks: vec![mark.clone(); count],
        };
        assert_eq!(drawn(&pictures, 1, marks(2)).unwrap().id, "b");
        assert!(drawn(&pictures, 1, ZoomStep::Undo).is_ok());
        // Only looked at, not there, or more than a picture holds.
        assert!(drawn(&pictures, 0, marks(1)).is_err());
        assert!(drawn(&pictures, 0, ZoomStep::Undo).is_err());
        assert!(drawn(&pictures, 2, marks(1)).is_err());
        assert!(drawn(&pictures, 1, marks(marks::MAX_MARKS + 1)).is_err());
    }
}
