//! Where a number or a text on a picture sits, how large it is and where its lines break (D-189). Pure.
//!
//! The card draws the marks itself (`features/findings/card/pins.ts`) and the copies are drawn in Rust
//! (`native/draw_marks.rs`). Both follow this one rule, and `pins.cases.json` holds what both must answer. All sizes are
//! in points of the copy: its longest side is at most [`COPY_SIDE`] of them, whatever number of pixels it has.

use super::marks::{Mark, MarkKind};

/// The longest side of a copy in points. A larger one has more pixels for each.
pub const COPY_SIDE: f64 = 1600.0;
/// The letters' size: this part of the longest side, and never too small to read.
const SIZE_SHARE: f64 = 0.028;
const MIN_SIZE: f64 = 14.0;
/// A line takes words up to this many letters. A longer word stays whole.
const LINE_LETTERS: usize = 20;
/// The rest in parts of the letters' size: from one line to the next, how tall a capital is, the space around the text,
/// the round of a number, the white edge and the corners.
const LINE: f64 = 1.25;
const CAPITAL: f64 = 0.705;
const PAD_X: f64 = 0.5;
const PAD_Y: f64 = 0.2;
const ROUND: f64 = 1.7;
const EDGE: f64 = 0.09;
const CORNER: f64 = 0.45;
/// How often the size is looked for at most.
const FITS: usize = 5;

/// One line of letters: its left end and the line it stands on, from the top left of the picture.
#[derive(Debug, Clone, PartialEq)]
pub struct Line {
    pub text: String,
    pub x: f64,
    pub baseline: f64,
}

/// A number or a text, ready to be drawn. The box goes around everything, the white edge too.
#[derive(Debug, Clone, PartialEq)]
pub struct Pin {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub edge: f64,
    pub corner: f64,
    /// The size of the letters.
    pub size: f64,
    pub lines: Vec<Line>,
}

/// Breaks a text between words only.
fn lines_of(text: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for word in text.split(' ') {
        match lines.last_mut() {
            Some(line) if line.chars().count() + 1 + word.chars().count() <= LINE_LETTERS => {
                line.push(' ');
                line.push_str(word);
            }
            _ => lines.push(word.to_owned()),
        }
    }
    lines
}

/// Lays out a number or a text on a copy of this size. `measure` says how wide a line is with letters of a size. `None` for
/// the other marks. It always fits: one that would stick out is moved in, and one larger than the picture is made smaller.
pub fn pin(
    mark: &Mark,
    width: f64,
    height: f64,
    measure: impl Fn(&str, f64) -> f64,
) -> Option<Pin> {
    let number = mark.kind == MarkKind::Number;
    let texts = match mark.kind {
        MarkKind::Number => vec![mark.number?.to_string()],
        MarkKind::Text => lines_of(mark.text.as_deref()?),
        _ => return None,
    };
    let natural = (width.max(height) * SIZE_SHARE).max(MIN_SIZE);
    #[allow(clippy::cast_precision_loss)] // A few lines.
    let rows = texts.len() as f64;
    // In parts of the letters' size, so a smaller one keeps its form.
    let parts = |size: f64| -> (Vec<f64>, f64, f64) {
        let widths: Vec<f64> = texts
            .iter()
            .map(|text| measure(text, size) / size)
            .collect();
        let (inner_width, inner_height) = if number {
            (ROUND, ROUND)
        } else {
            let widest = widths.iter().copied().fold(0.0, f64::max);
            (widest + 2.0 * PAD_X, rows * LINE + 2.0 * PAD_Y)
        };
        (widths, inner_width + 2.0 * EDGE, inner_height + 2.0 * EDGE)
    };
    let mut size = natural;
    let (mut widths, mut outer_width, mut outer_height) = parts(size);
    // Small letters of the system font stand further apart, so what is made smaller is measured again.
    for _ in 0..FITS {
        let fits = natural.min(width / outer_width).min(height / outer_height);
        if (fits - size).abs() < size * 0.001 {
            break;
        }
        size = fits;
        (widths, outer_width, outer_height) = parts(size);
    }
    let (w, h) = (outer_width * size, outer_height * size);
    // A number points with its middle, a text starts where it was put.
    let anchor = if number { 0.5 } else { 0.0 };
    let x = (mark.x1 * width - anchor * w).clamp(0.0, (width - w).max(0.0));
    let y = (mark.y1 * height - anchor * h).clamp(0.0, (height - h).max(0.0));

    let first = (outer_height - rows * LINE) / 2.0 + f64::midpoint(LINE, CAPITAL);
    let mut baseline = y + first * size;
    let lines = texts
        .into_iter()
        .zip(widths)
        .map(|(text, wide)| {
            let start = if number {
                (outer_width - wide) / 2.0
            } else {
                EDGE + PAD_X
            };
            let line = Line {
                text,
                x: x + start * size,
                baseline,
            };
            baseline += LINE * size;
            line
        })
        .collect();
    Some(Pin {
        x,
        y,
        width: w,
        height: h,
        edge: EDGE * size,
        corner: if number { w / 2.0 } else { CORNER * size },
        size,
        lines,
    })
}

/// The cases both sides must answer alike: `pins.test.ts` reads the same file. The widths are those of AppKit, checked in
/// `native/draw_marks.rs`.
#[cfg(test)]
pub mod cases {
    use serde::{Deserialize, Serialize};

    use super::*;

    #[derive(Debug, Serialize, Deserialize)]
    pub struct Case {
        pub picture: [f64; 2],
        pub mark: Mark,
        /// How wide each line is, in parts of the letters' size.
        pub widths: Vec<f64>,
        pub size: f64,
        /// Left, top, width and height.
        pub r#box: [f64; 4],
        pub lines: Vec<(String, f64, f64)>,
    }

    pub fn all() -> Vec<Case> {
        serde_json::from_str(include_str!(
            "../../../../src/features/findings/card/pins.cases.json"
        ))
        .unwrap()
    }

    pub fn answer(mark: &Mark, picture: [f64; 2], measure: impl Fn(&str, f64) -> f64) -> Case {
        let round = |value: f64| (value * 1000.0).round() / 1000.0;
        let pin = pin(mark, picture[0], picture[1], &measure).unwrap();
        Case {
            picture,
            mark: mark.clone(),
            widths: pin
                .lines
                .iter()
                .map(|line| round(measure(&line.text, pin.size) / pin.size))
                .collect(),
            size: round(pin.size),
            r#box: [pin.x, pin.y, pin.width, pin.height].map(round),
            lines: pin
                .lines
                .into_iter()
                .map(|line| (line.text, round(line.x), round(line.baseline)))
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every letter half as wide as it is tall.
    fn half(text: &str, size: f64) -> f64 {
        f64::from(u32::try_from(text.chars().count()).unwrap()) * size / 2.0
    }

    #[test]
    fn the_shared_cases_are_answered() {
        let cases = cases::all();
        assert!(cases.len() >= 8);
        for case in cases {
            let widths: Vec<_> = case
                .lines
                .iter()
                .map(|line| &line.0)
                .zip(&case.widths)
                .collect();
            let answer = cases::answer(&case.mark, case.picture, |text, size| {
                widths.iter().find(|(line, _)| *line == text).unwrap().1 * size
            });
            let texts = |case: &cases::Case| -> Vec<String> {
                case.lines.iter().map(|line| line.0.clone()).collect()
            };
            assert_eq!(texts(&answer), texts(&case));
            let numbers = |case: &cases::Case| -> Vec<f64> {
                let lines = case.lines.iter().flat_map(|line| [line.1, line.2]);
                [case.size]
                    .into_iter()
                    .chain(case.r#box)
                    .chain(lines)
                    .collect()
            };
            // The widths in the file are rounded.
            for (got, wanted) in numbers(&answer).into_iter().zip(numbers(&case)) {
                assert!(
                    (got - wanted).abs() < 0.1,
                    "{got} and {wanted}: {:?}",
                    case.mark
                );
            }
        }
    }

    #[test]
    fn lines_break_between_words_only() {
        assert_eq!(
            lines_of("Harusnya diskon 10% di sini"),
            ["Harusnya diskon 10%", "di sini"]
        );
        assert_eq!(lines_of(&"a".repeat(40)), ["a".repeat(40)]);
        assert_eq!(
            lines_of("a bbbbbbbbbbbbbbbbbbbb c"),
            ["a", "bbbbbbbbbbbbbbbbbbbb", "c"]
        );
    }

    #[test]
    fn it_never_sticks_out() {
        let text = "W".repeat(40);
        for (width, height) in [(1600.0, 900.0), (90.0, 1600.0), (1600.0, 12.0), (1.0, 1.0)] {
            for at in [0.0, 0.5, 1.0] {
                for mark in [Mark::number(99, at, at), Mark::text(&text, at, at)] {
                    let pin = pin(&mark, width, height, half).unwrap();
                    assert!(pin.size > 0.0);
                    assert!(pin.x >= 0.0 && pin.x + pin.width <= width + 1e-6, "{pin:?}");
                    assert!(
                        pin.y >= 0.0 && pin.y + pin.height <= height + 1e-6,
                        "{pin:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn a_shape_has_no_pin() {
        let shape = Mark::shape(MarkKind::Box, [0.1, 0.1, 0.2, 0.2]);
        assert_eq!(pin(&shape, 100.0, 100.0, half), None);
    }
}
