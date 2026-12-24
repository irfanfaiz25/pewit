//! The notch on a Mac without one: a floating pill (D-112) the person can slide along the top of the
//! screen, or a virtual notch attached to the top edge (D-137). Where the pill rests is stored as a
//! distance from the middle. Pure, so the limits are tested here.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// How the notch looks on a Mac without a hardware notch (D-137). A Mac with one ignores it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum NotchStyle {
    /// A capsule just under the top edge that can be slid sideways (D-112).
    #[default]
    Floating,
    /// A black tab glued to the top edge in the middle, like the notch of other Macs, over the menu bar.
    Attached,
}

impl NotchStyle {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Floating => "floating",
            Self::Attached => "attached",
        }
    }

    /// The stored text, or the floating pill for anything missing or unknown.
    pub fn parse(stored: Option<&str>) -> Self {
        match stored.map(str::trim) {
            Some("attached") => Self::Attached,
            _ => Self::Floating,
        }
    }
}

/// The width of the virtual notch of the attached style, in points (the size of a real one).
pub const ATTACHED_WIDTH: f64 = 200.0;
/// The height of the virtual notch when the menu bar cannot be measured (it is hidden or automatic): the usual bar.
pub const MENU_BAR: f64 = 24.0;
/// Sanity bounds for a measured menu bar, in points.
const MENU_BAR_RANGE: (f64, f64) = (20.0, 40.0);

/// The height of the menu bar on a display: what the visible area leaves at the top of the frame. Anything that
/// is not a sensible bar (no bar, a hidden one, a Dock taking the top) is the usual bar.
pub fn menu_bar_height(frame_top: f64, visible_top: f64) -> f64 {
    let measured = frame_top - visible_top;
    if measured.is_finite() && (MENU_BAR_RANGE.0..=MENU_BAR_RANGE.1).contains(&measured) {
        measured
    } else {
        MENU_BAR
    }
}

/// Space between the top of the screen and the pill, in points, so it floats. A notch is glued to
/// the edge instead, so a Mac with one has no gap.
pub const GAP: f64 = 6.0;

/// A distance from the middle of the display that keeps a window `window_width` wide fully on a
/// display `display_width` wide. Anything that is not a number rests in the middle.
pub fn clamp_offset(offset: f64, display_width: f64, window_width: f64) -> f64 {
    if !offset.is_finite() {
        return 0.0;
    }
    let room = ((display_width - window_width) / 2.0).max(0.0);
    offset.clamp(-room, room)
}

/// Reads a stored distance: a finite number, or the middle for anything else.
pub fn parse_offset(stored: Option<&str>) -> f64 {
    stored
        .and_then(|value| value.trim().parse::<f64>().ok())
        .filter(|value| value.is_finite())
        .unwrap_or(0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_style_is_floating_unless_attached_was_chosen() {
        assert_eq!(NotchStyle::parse(None), NotchStyle::Floating);
        assert_eq!(NotchStyle::parse(Some("attached")), NotchStyle::Attached);
        assert_eq!(NotchStyle::parse(Some(" attached ")), NotchStyle::Attached);
        assert_eq!(NotchStyle::parse(Some("sticky")), NotchStyle::Floating);
        for style in [NotchStyle::Floating, NotchStyle::Attached] {
            assert_eq!(NotchStyle::parse(Some(style.as_str())), style);
        }
    }

    #[test]
    fn the_virtual_notch_is_as_tall_as_the_menu_bar_or_the_usual_bar() {
        assert!((menu_bar_height(900.0, 876.0) - 24.0).abs() < f64::EPSILON);
        assert!((menu_bar_height(900.0, 863.0) - 37.0).abs() < f64::EPSILON);
        // A hidden bar, a bar taller than any, nothing measured: the usual 24 points.
        for (frame, visible) in [
            (900.0, 900.0),
            (900.0, 700.0),
            (900.0, f64::NAN),
            (f64::INFINITY, 0.0),
        ] {
            assert!((menu_bar_height(frame, visible) - MENU_BAR).abs() < f64::EPSILON);
        }
    }

    #[test]
    fn the_pill_stays_where_the_whole_window_fits_on_the_display() {
        // 1280 wide display, 668 wide window: 306 points of room each way.
        assert!((clamp_offset(100.0, 1280.0, 668.0) - 100.0).abs() < f64::EPSILON);
        assert!((clamp_offset(900.0, 1280.0, 668.0) - 306.0).abs() < f64::EPSILON);
        assert!((clamp_offset(-900.0, 1280.0, 668.0) + 306.0).abs() < f64::EPSILON);
    }

    #[test]
    fn a_display_narrower_than_the_window_keeps_the_pill_in_the_middle() {
        assert!(clamp_offset(50.0, 600.0, 668.0).abs() < f64::EPSILON);
    }

    #[test]
    fn something_that_is_not_a_number_is_the_middle() {
        assert!(clamp_offset(f64::NAN, 1280.0, 668.0).abs() < f64::EPSILON);
        assert!(clamp_offset(f64::INFINITY, 1280.0, 668.0).abs() < f64::EPSILON);
        assert!(parse_offset(None).abs() < f64::EPSILON);
        assert!(parse_offset(Some("left")).abs() < f64::EPSILON);
        assert!(parse_offset(Some("NaN")).abs() < f64::EPSILON);
        assert!((parse_offset(Some(" -42.5 ")) + 42.5).abs() < f64::EPSILON);
    }
}
