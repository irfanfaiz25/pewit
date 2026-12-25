//! Popped-out notes (D-071): how many may be out at once, and the frame of each window.
//!
//! The frame is kept with the note (`notes.pop_frame`, JSON), so a note opens where it was left,
//! also after a restart. Coordinates are logical points, as in `placement`.

use serde::{Deserialize, Serialize};

use super::placement::{MARGIN, Placement, ScreenRect, fit_within};

/// At most this many notes are out at once: each window is one more WebView (D-062 budget).
pub const MAX_POPPED: usize = 3;

pub const MIN_WIDTH: f64 = 220.0;
pub const MIN_HEIGHT: f64 = 180.0;
pub const MAX_WIDTH: f64 = 640.0;
pub const MAX_HEIGHT: f64 = 800.0;
pub const DEFAULT_WIDTH: f64 = 300.0;
pub const DEFAULT_HEIGHT: f64 = 320.0;
/// How far each further window is moved from the last, so new ones do not hide each other.
const CASCADE: f64 = 28.0;

/// The frame of a popped note's window, and whether it floats above other windows (its own pin).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PopFrame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub on_top: bool,
}

impl PopFrame {
    fn placement(self) -> Placement {
        Placement {
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.height,
        }
    }

    fn with(self, placement: Placement) -> Self {
        Self {
            x: placement.x,
            y: placement.y,
            width: placement.width,
            height: placement.height,
            on_top: self.on_top,
        }
    }
}

/// Reads a stored frame. Anything that is not a frame of finite numbers is ignored (the window then
/// opens at its default spot) rather than failing.
pub fn parse(text: Option<&str>) -> Option<PopFrame> {
    let frame: PopFrame = serde_json::from_str(text?).ok()?;
    [frame.x, frame.y, frame.width, frame.height]
        .iter()
        .all(|value| value.is_finite())
        .then_some(frame)
}

/// The text kept in the database.
pub fn to_text(frame: PopFrame) -> String {
    // A struct of numbers and a bool always serialises.
    serde_json::to_string(&frame).unwrap_or_default()
}

/// Keeps a size inside the limits of a note window.
pub fn clamp_size(frame: PopFrame) -> PopFrame {
    PopFrame {
        width: frame.width.clamp(MIN_WIDTH, MAX_WIDTH),
        height: frame.height.clamp(MIN_HEIGHT, MAX_HEIGHT),
        ..frame
    }
}

/// A frame that is fully visible on one of the screens, within the size limits.
pub fn fit(frame: PopFrame, screens: &[ScreenRect]) -> PopFrame {
    let clamped = clamp_size(frame);
    clamped.with(fit_within(clamped.placement(), screens))
}

/// Where a note opens the first time: near the top-right of the screen, each further window
/// (`index` = how many are already out) a step down and to the left.
pub fn default_frame(screen: ScreenRect, index: usize) -> PopFrame {
    // At most MAX_POPPED, so the cast is exact.
    let step = CASCADE * index.min(MAX_POPPED) as f64;
    fit(
        PopFrame {
            x: screen.x + screen.width - DEFAULT_WIDTH - MARGIN - step,
            y: screen.y + MARGIN + step,
            width: DEFAULT_WIDTH,
            height: DEFAULT_HEIGHT,
            on_top: false,
        },
        &[screen],
    )
}

/// Where a new note opens from another one (D-152): the same size and pin, a step away, on the
/// screen and not right on top of a window that is out (`taken`).
pub fn beside(from: PopFrame, taken: &[PopFrame], screens: &[ScreenRect]) -> PopFrame {
    let at = |a: PopFrame, b: PopFrame| {
        (a.x - b.x).abs() < CASCADE / 2.0 && (a.y - b.y).abs() < CASCADE / 2.0
    };
    let steps = (1..=MAX_POPPED).flat_map(|n| {
        let step = CASCADE * n as f64;
        [(step, step), (-step, step), (step, -step), (-step, -step)]
    });
    for (dx, dy) in steps {
        let wanted = PopFrame {
            x: from.x + dx,
            y: from.y + dy,
            ..from
        };
        let fitted = fit(wanted, screens);
        // Moved back by an edge of the screen: try another side.
        if at(fitted, wanted) && !taken.iter().any(|other| at(fitted, *other)) {
            return fitted;
        }
    }
    fit(from, screens)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: ScreenRect = ScreenRect {
        x: 0.0,
        y: 25.0,
        width: 1440.0,
        height: 875.0,
    };

    fn frame(x: f64, y: f64, width: f64, height: f64) -> PopFrame {
        PopFrame {
            x,
            y,
            width,
            height,
            on_top: false,
        }
    }

    #[test]
    fn a_frame_survives_the_database_and_bad_text_is_ignored() {
        let kept = PopFrame {
            on_top: true,
            ..frame(10.0, 40.0, 300.0, 320.0)
        };
        assert_eq!(parse(Some(&to_text(kept))), Some(kept));
        // Written before the pin existed: not pinned.
        assert_eq!(
            parse(Some(r#"{"x":1,"y":2,"width":300,"height":320}"#)),
            Some(frame(1.0, 2.0, 300.0, 320.0))
        );
        assert_eq!(parse(None), None);
        assert_eq!(parse(Some("not json")), None);
        assert_eq!(parse(Some(r#"{"x":1}"#)), None);
        assert_eq!(
            parse(Some(r#"{"x":1e999,"y":2,"width":300,"height":320}"#)),
            None
        );
    }

    #[test]
    fn a_frame_keeps_the_size_limits_and_stays_on_a_screen() {
        assert_eq!(
            fit(frame(100.0, 100.0, 10.0, 5000.0), &[SCREEN]),
            frame(100.0, 100.0, MIN_WIDTH, MAX_HEIGHT)
        );
        // Off every screen (a display was unplugged): back on the first one, size kept.
        let lost = fit(frame(5000.0, 3000.0, 300.0, 320.0), &[SCREEN]);
        assert_eq!(lost, frame(1140.0, 580.0, 300.0, 320.0));
    }

    #[test]
    fn a_new_note_opens_a_step_away_and_never_on_another_window() {
        let from = PopFrame {
            on_top: true,
            ..frame(100.0, 100.0, 360.0, 400.0)
        };
        let first = beside(from, &[from], &[SCREEN]);
        assert_eq!(
            first,
            PopFrame {
                x: 128.0,
                y: 128.0,
                ..from
            }
        );
        let second = beside(from, &[from, first], &[SCREEN]);
        assert_eq!((second.x, second.y), (72.0, 128.0));

        // In the bottom right corner there is only room up and to the left.
        let corner = fit(frame(5000.0, 5000.0, 300.0, 320.0), &[SCREEN]);
        let new = beside(corner, &[corner], &[SCREEN]);
        assert_eq!((new.x, new.y), (corner.x - 28.0, corner.y - 28.0));
    }

    #[test]
    fn new_windows_open_top_right_and_step_down() {
        let first = default_frame(SCREEN, 0);
        let second = default_frame(SCREEN, 1);
        assert_eq!(first, frame(1440.0 - 300.0 - 24.0, 49.0, 300.0, 320.0));
        assert_eq!((second.x, second.y), (first.x - 28.0, first.y + 28.0));
    }
}
