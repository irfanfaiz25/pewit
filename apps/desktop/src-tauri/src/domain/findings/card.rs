//! Where the card of a finding opens, and how big it is. Pure.
//!
//! It has two shapes (D-203): the picture above the form, or, when it is tall, beside it. The page tells them apart by the
//! width of its window (`.finding-card` in `index.css`), so this is the only place that decides.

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
/// The controls of a recording under its picture (`.recording-panel`).
const RECORDING: f64 = 124.0;
/// A line of "Expected" after its first, and how many of them it shows before it scrolls (`ExpectedField.tsx`).
const LINE: f64 = 18.0;
const MORE_LINES: u32 = 5;
/// How far from the pointer the card starts, so it does not open under it.
const AWAY: f64 = 16.0;

/// From this ratio of height to width on, a picture stands beside the form.
const TALL: f64 = 1.2;
/// The form beside a picture (`.finding-form`), and the edge of the card around both.
const FORM_WIDTH: f64 = 380.0;
const EDGE: f64 = SIDE + 1.0;
/// The room for the picture beside the form: wide enough for the field to write a text on it (`.mark-field`).
const BESIDE_MIN: f64 = 250.0;
const BESIDE_MAX: f64 = 330.0;
const BESIDE_HEIGHT: f64 = 520.0;
/// What is above the picture and the form in that shape: the tools, and the edges of the card.
const TOP: f64 = 68.0;
/// Beside a picture the hints and errors have a line of their own.
const WORDS: f64 = 28.0;

/// What a card has only sometimes.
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
    /// A recording.
    pub recording: bool,
    /// How many lines "Expected" has after its first.
    pub expected: u32,
}

/// Where the picture of a card stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Shape {
    Above,
    Beside,
}

fn ratio((width, height): (u32, u32)) -> f64 {
    f64::from(height) / f64::from(width.max(1))
}

impl Shape {
    fn of(picture: Option<(u32, u32)>) -> Self {
        if picture.is_some_and(|picture| ratio(picture) >= TALL) {
            Self::Beside
        } else {
            Self::Above
        }
    }

    /// The shape of an open card.
    fn at(now: Placement) -> Self {
        // A window may be a hair wider than it was asked to be.
        if now.width > WIDTH + 1.0 {
            Self::Beside
        } else {
            Self::Above
        }
    }

    fn width(self, picture: Option<(u32, u32)>) -> f64 {
        match self {
            Self::Above => WIDTH,
            Self::Beside => 2.0 * EDGE + beside(picture) + SIDE + FORM_WIDTH,
        }
    }

    /// How high the card is with this picture, which gives its width a height.
    fn height(self, picture: Option<(u32, u32)>, lines: Lines) -> f64 {
        let line = |there: bool, height: f64| if there { height } else { 0.0 };
        let form = line(lines.details, DETAILS)
            + line(lines.talk, TALK + GAP)
            + line(lines.strip, STRIP + GAP)
            + line(lines.recording, RECORDING + GAP)
            + f64::from(lines.expected.min(MORE_LINES)) * LINE;
        let notice = line(lines.notice, NOTICE);
        match self {
            Self::Above => {
                let shown = picture.map_or(0.0, |picture| {
                    ((WIDTH - 2.0 * SIDE) * ratio(picture)).clamp(PICTURE_MIN, PICTURE_MAX) + GAP
                });
                FORM + notice + shown + form
            }
            Self::Beside => {
                let shown =
                    picture.map_or(0.0, |one| (beside(picture) * ratio(one)).min(BESIDE_HEIGHT));
                TOP + notice + shown.max(FORM - TOP + WORDS + form)
            }
        }
    }
}

/// How wide the room for a picture beside the form is.
fn beside(picture: Option<(u32, u32)>) -> f64 {
    picture.map_or(BESIDE_MIN, |picture| {
        (BESIDE_HEIGHT / ratio(picture).max(TALL)).clamp(BESIDE_MIN, BESIDE_MAX)
    })
}

/// An open card that needs more room: it stays where it is, and is moved only as far as it needs to be inside its screen.
/// It never gets lower and keeps its shape, so nothing jumps under the pointer. Only its `first` picture may give it another
/// one: until then there was nothing to stand above or beside.
pub fn grown(
    now: Placement,
    picture: Option<(u32, u32)>,
    first: bool,
    lines: Lines,
    screens: &[ScreenRect],
) -> Placement {
    let shape = if first {
        Shape::of(picture)
    } else {
        Shape::at(now)
    };
    let width = if shape == Shape::at(now) {
        now.width
    } else {
        shape.width(picture)
    };
    fit_within(
        Placement {
            width,
            height: now.height.max(shape.height(picture, lines)),
            ..now
        },
        screens,
    )
}

/// The card beside the pointer, inside the screen the pointer is on. The size follows the picture, so a wide strip
/// leaves no empty room and a picture of a phone can be read.
pub fn frame(
    pointer: (f64, f64),
    picture: Option<(u32, u32)>,
    lines: Lines,
    screens: &[ScreenRect],
) -> Placement {
    let (x, y) = pointer;
    let shape = Shape::of(picture);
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
            width: shape.width(picture),
            height: shape.height(picture, lines),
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
        recording: false,
        expected: 0,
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
        let more = grown(open, picture, false, strip, &[MAIN]);
        assert_eq!((more.x, more.y), (open.x, open.y));
        assert_eq!(more.height, open.height + STRIP + GAP);
        assert_eq!(
            grown(more, picture, false, NONE, &[MAIN]),
            more,
            "never smaller"
        );
        let recording = Lines {
            recording: true,
            ..NONE
        };
        assert_eq!(
            grown(open, picture, false, recording, &[MAIN]).height,
            open.height + RECORDING + GAP
        );
        let low = Placement { y: 320.0, ..open };
        let more = grown(low, picture, false, strip, &[MAIN]);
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
    fn a_strip_and_a_square_keep_a_usable_size() {
        let height = |picture| frame((10.0, 40.0), Some(picture), NONE, &[MAIN]).height;
        assert_eq!(height((2000, 40)), FORM + PICTURE_MIN + GAP);
        assert_eq!(height((1000, 1000)), FORM + PICTURE_MAX + GAP);
        let without = |notice, details, talk| {
            frame(
                (10.0, 40.0),
                None,
                Lines {
                    notice,
                    details,
                    talk,
                    ..NONE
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
    const PHONE: Option<(u32, u32)> = Some((1179, 2556));

    /// How large a picture is drawn in a card of this size without anything else in it.
    fn drawn(card: Placement, picture: (u32, u32)) -> (f64, f64) {
        let room = (
            card.width - 2.0 * EDGE - SIDE - FORM_WIDTH,
            card.height - TOP,
        );
        let width = room.0.min(room.1 / ratio(picture));
        (width, width * ratio(picture))
    }

    #[test]
    fn a_tall_picture_stands_beside_the_form_and_can_be_read() {
        let place = |picture| frame((10.0, 40.0), Some(picture), NONE, &[MAIN]);
        let phone = place((1179, 2556));
        assert!(drawn(phone, (1179, 2556)).0 >= 230.0, "{phone:?}");
        for (picture, beside) in [
            ((1000, 1199), false),
            ((1000, 1200), true),
            ((900, 1600), true),
            ((400, 9000), true),
            ((1, 60000), true),
        ] {
            let card = place(picture);
            assert_eq!(card.width > WIDTH, beside, "{picture:?}");
            assert!(card.width <= 760.0 && inside(card, MAIN), "{card:?}");
            if beside {
                let (_, height) = drawn(card, picture);
                assert!(height <= BESIDE_HEIGHT + 0.01, "{picture:?} {height}");
            }
        }
    }

    #[test]
    fn it_is_never_larger_than_a_small_display() {
        let small = ScreenRect {
            x: -1024.0,
            y: 25.0,
            width: 1024.0,
            height: 560.0,
        };
        let all = Lines {
            details: true,
            talk: true,
            strip: true,
            recording: true,
            expected: 9,
            notice: false,
        };
        let card = frame((-500.0, 400.0), PHONE, all, &[MAIN, small]);
        assert!(inside(card, small), "{card:?}");
    }

    #[test]
    fn beside_a_picture_the_form_uses_the_room_there_is_first() {
        let strip = Lines {
            strip: true,
            expected: 5,
            details: true,
            ..NONE
        };
        let height = |lines| frame((10.0, 40.0), PHONE, lines, &[MAIN]).height;
        assert_eq!(height(strip), height(NONE));
        let full = Lines {
            talk: true,
            ..strip
        };
        assert!(height(full) > height(NONE));
        // Nothing is added for lines that are not shown.
        let long = Lines {
            expected: 60,
            ..full
        };
        assert_eq!(height(long), height(full));
    }

    #[test]
    fn longer_words_make_room_for_themselves_and_not_twice() {
        let lines = Lines {
            expected: 3,
            ..NONE
        };
        let picture = Some((800, 400));
        let open = frame((200.0, 100.0), picture, NONE, &[MAIN]);
        let more = grown(open, picture, false, lines, &[MAIN]);
        assert_eq!(more.height, open.height + 3.0 * LINE);
        assert_eq!(grown(more, picture, false, lines, &[MAIN]), more);
    }

    #[test]
    fn an_open_card_changes_its_shape_only_for_its_first_picture() {
        let empty = frame((200.0, 100.0), None, NONE, &[MAIN]);
        let tall = grown(empty, PHONE, true, NONE, &[MAIN]);
        assert_eq!(tall, frame((200.0, 100.0), PHONE, NONE, &[MAIN]));
        // The order was changed, or a picture of another shape came after it.
        let wide = Some((800, 400));
        assert_eq!(grown(tall, wide, false, NONE, &[MAIN]), tall);
        let open = frame((200.0, 100.0), wide, NONE, &[MAIN]);
        assert_eq!(
            grown(open, PHONE, false, NONE, &[MAIN]).width,
            WIDTH,
            "stays above the form"
        );
    }
}
