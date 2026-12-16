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
    fn new_windows_open_top_right_and_step_down() {
        let first = default_frame(SCREEN, 0);
        let second = default_frame(SCREEN, 1);
        assert_eq!(first, frame(1440.0 - 300.0 - 24.0, 49.0, 300.0, 320.0));
        assert_eq!((second.x, second.y), (first.x - 28.0, first.y + 28.0));
    }
}
