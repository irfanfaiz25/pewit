//! Where the card of a finding opens, and how big it is. Pure.

use crate::domain::placement::{Placement, ScreenRect, fit_within};

const WIDTH: f64 = 560.0;
/// The space the picture has beside it.
const SIDE: f64 = 16.0;
/// Between two rows of the card.
const GAP: f64 = 10.0;
/// Everything but the picture: the tools, the fields, the address, the kind, the project and the button (`.finding-card`).
const FORM: f64 = 284.0;
/// The line with the title of the page and the system.
const DETAILS: f64 = 28.0;
const PICTURE_MIN: f64 = 110.0;
const PICTURE_MAX: f64 = 340.0;
/// A line that says why there is no picture, with its button.
const NOTICE: f64 = 80.0;
/// What was written about the finding, with the field to reply (`CardTalk.tsx` has the same height).
const TALK: f64 = 196.0;
/// The other pictures, and the line that says which one is shown (`PictureStrip.tsx` has the same height).
const STRIP: f64 = 76.0;
/// How far from the pointer the card starts, so it does not open under it.
const AWAY: f64 = 16.0;

/// The lines a card has only sometimes.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Lines {
    /// Why there is no picture.
    pub notice: bool,
    /// The title of the page and the system.
    pub details: bool,
    /// Messages about it.
    pub talk: bool,
    /// More than one picture.
    pub strip: bool,
}

/// How high the card is with this picture, which gives its width a height.
fn height(picture: Option<(u32, u32)>, lines: Lines) -> f64 {
    let shown = picture.map_or(0.0, |(width, height)| {
        let ratio = f64::from(height) / f64::from(width.max(1));
        ((WIDTH - 2.0 * SIDE) * ratio).clamp(PICTURE_MIN, PICTURE_MAX) + GAP
    });
    let line = |there: bool, height: f64| if there { height } else { 0.0 };
    FORM + shown
        + line(lines.notice, NOTICE)
        + line(lines.details, DETAILS)
        + line(lines.talk, TALK + GAP)
        + line(lines.strip, STRIP + GAP)
}

/// An open card that got a picture: it stays where it is, and is moved only as far as it needs to be inside its screen.
/// It never gets smaller, so nothing jumps under the pointer.
pub fn grown(
    now: Placement,
    picture: Option<(u32, u32)>,
    lines: Lines,
    screens: &[ScreenRect],
) -> Placement {
    fit_within(
        Placement {
            height: now.height.max(height(picture, lines)),
            ..now
        },
        screens,
    )
}

/// The card beside the pointer, inside the screen the pointer is on. The size follows the picture, so a wide strip
/// leaves no empty room and a tall phone picture stays readable.
pub fn frame(
    pointer: (f64, f64),
    picture: Option<(u32, u32)>,
    lines: Lines,
    screens: &[ScreenRect],
) -> Placement {
    let (x, y) = pointer;
    let here: Vec<ScreenRect> = screens
        .iter()
        .filter(|screen| {
            (screen.x..screen.x + screen.width).contains(&x)
                && (screen.y..screen.y + screen.height).contains(&y)
        })
        .copied()
        .collect();
    fit_within(
        Placement {
            x: x + AWAY,
            y: y + AWAY,
            width: WIDTH,
            height: height(picture, lines),
        },
        if here.is_empty() { screens } else { &here },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const NONE: Lines = Lines {
        notice: false,
        details: false,
        talk: false,
        strip: false,
    };
    const MAIN: ScreenRect = ScreenRect {
        x: 0.0,
        y: 30.0,
        width: 1440.0,
        height: 870.0,
    };
    const LEFT: ScreenRect = ScreenRect {
        x: -1920.0,
        y: 0.0,
        width: 1920.0,
        height: 1080.0,
    };

    fn inside(frame: Placement, screen: ScreenRect) -> bool {
        frame.x >= screen.x
            && frame.y >= screen.y
            && frame.x + frame.width <= screen.x + screen.width
            && frame.y + frame.height <= screen.y + screen.height
    }

    #[test]
    fn it_opens_beside_the_pointer_when_there_is_room() {
        let frame = frame((200.0, 100.0), Some((800, 400)), NONE, &[MAIN, LEFT]);
        assert_eq!((frame.x, frame.y), (216.0, 116.0));
        assert_eq!(frame.height, FORM + 264.0 + GAP);
    }

    #[test]
    fn one_that_gets_a_second_picture_grows_where_it_is() {
        let strip = Lines {
            strip: true,
            ..NONE
        };
        let picture = Some((800, 400));
        let open = frame((200.0, 100.0), picture, NONE, &[MAIN]);
        let more = grown(open, picture, strip, &[MAIN]);
        assert_eq!((more.x, more.y), (open.x, open.y));
        assert_eq!(more.height, open.height + STRIP + GAP);
        assert_eq!(grown(more, picture, NONE, &[MAIN]), more, "never smaller");
        let low = Placement { y: 320.0, ..open };
        let more = grown(low, picture, strip, &[MAIN]);
        assert!(more.y < low.y && inside(more, MAIN), "{more:?}");
    }

    #[test]
    fn it_stays_on_the_screen_of_the_pointer() {
        for pointer in [(1430.0, 890.0), (5.0, 895.0)] {
            assert!(inside(
                frame(pointer, Some((400, 900)), NONE, &[MAIN, LEFT]),
                MAIN
            ));
        }
        // At the edge between two screens most of the card would be on the other one.
        let edge = frame((-4.0, 500.0), None, NONE, &[MAIN, LEFT]);
        assert!(inside(edge, LEFT), "{edge:?}");
    }

    #[test]
    fn a_pointer_on_no_screen_still_gives_a_place() {
        assert!(inside(
            frame((9000.0, 9000.0), Some((10, 1)), NONE, &[MAIN]),
            MAIN
        ));
    }

    #[test]
    fn a_strip_and_a_phone_picture_keep_a_usable_size() {
        let height = |picture| frame((10.0, 40.0), Some(picture), NONE, &[MAIN]).height;
        assert_eq!(height((2000, 40)), FORM + PICTURE_MIN + GAP);
        assert_eq!(height((1000, 3000)), FORM + PICTURE_MAX + GAP);
        let without = |notice, details, talk| {
            frame(
                (10.0, 40.0),
                None,
                Lines {
                    notice,
                    details,
                    talk,
                    strip: false,
                },
                &[MAIN],
            )
            .height
        };
        assert_eq!(without(false, false, false), FORM);
        assert_eq!(without(true, false, false), FORM + NOTICE);
        assert_eq!(without(true, true, false), FORM + NOTICE + DETAILS);
        assert_eq!(without(false, false, true), FORM + TALK + GAP);
    }
}
