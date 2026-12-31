//! Which part of a display is recorded, and where the bar with Stop goes. Pure; in points from the top left of a display.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::domain::placement::{Placement, ScreenRect};

/// Less than this shows nothing, and is most likely a slip of the hand.
const MIN_SIDE: f64 = 64.0;
/// The bar with the seconds, Discard and Stop (`RecordingBar.tsx`).
const BAR_WIDTH: f64 = 280.0;
const BAR_HEIGHT: f64 = 40.0;
/// Between the bar and the frame around the area.
const AWAY: f64 = 12.0;

/// A part of a display.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Area {
    /// The part of it that is on a display of this size, on whole points. `None` when that is too small.
    pub fn on(self, width: f64, height: f64) -> Option<Self> {
        let all = [self.x, self.y, self.width, self.height];
        if all.iter().any(|value| !value.is_finite()) {
            return None;
        }
        let left = self.x.clamp(0.0, width).round();
        let top = self.y.clamp(0.0, height).round();
        let area = Self {
            x: left,
            y: top,
            width: (self.x + self.width).clamp(0.0, width).round() - left,
            height: (self.y + self.height).clamp(0.0, height).round() - top,
        };
        (area.width >= MIN_SIDE && area.height >= MIN_SIDE).then_some(area)
    }

    /// The part of a window that is on this display. `None` when that is too small.
    pub fn of(window: Placement, display: ScreenRect) -> Option<Self> {
        Self {
            x: window.x - display.x,
            y: window.y - display.y,
            width: window.width,
            height: window.height,
        }
        .on(display.width, display.height)
    }

    /// What the keyboard starts with: the window in front where it is on the display, or the middle of it.
    pub fn first(window: Option<Placement>, display: ScreenRect) -> Self {
        let middle = Self {
            x: (display.width / 6.0).round(),
            y: (display.height / 6.0).round(),
            width: (display.width * 2.0 / 3.0).round(),
            height: (display.height * 2.0 / 3.0).round(),
        };
        window
            .and_then(|window| Self::of(window, display))
            .unwrap_or(middle)
    }
}

/// Where the bar goes: under the area, above it, or, when there is no room for either, inside at its lower edge. It is never in
/// the recording. `None` then when the notch has the Stop button too (`notch`): the bar would only be in the way.
pub fn bar(area: Area, display: ScreenRect, notch: bool) -> Option<Placement> {
    let width = BAR_WIDTH.min(display.width);
    let left = (area.x + area.width / 2.0 - width / 2.0).clamp(0.0, display.width - width);
    let under = area.y + area.height + AWAY;
    let above = area.y - AWAY - BAR_HEIGHT;
    let top = if under + BAR_HEIGHT <= display.height {
        under
    } else if above >= 0.0 {
        above
    } else if notch {
        return None;
    } else {
        area.y + area.height - AWAY - BAR_HEIGHT
    };
    Some(Placement {
        x: display.x + left,
        y: display.y + top,
        width,
        height: BAR_HEIGHT,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const DISPLAY: ScreenRect = ScreenRect {
        x: 1000.0,
        y: -200.0,
        width: 900.0,
        height: 600.0,
    };

    fn area(x: f64, y: f64, width: f64, height: f64) -> Area {
        Area {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn an_area_stays_on_its_display_and_a_slip_is_none() {
        let on = |one: Area| one.on(900.0, 600.0);
        assert_eq!(
            on(area(10.4, 20.6, 100.0, 100.0)),
            Some(area(10.0, 21.0, 100.0, 100.0))
        );
        assert_eq!(
            on(area(-50.0, 500.0, 300.0, 300.0)),
            Some(area(0.0, 500.0, 250.0, 100.0))
        );
        for none in [
            area(0.0, 0.0, 63.0, 300.0),
            area(890.0, 0.0, 300.0, 300.0),
            area(0.0, 0.0, -300.0, 300.0),
            area(f64::NAN, 0.0, 300.0, 300.0),
        ] {
            assert_eq!(on(none), None, "{none:?}");
        }
    }

    #[test]
    fn the_keyboard_starts_with_the_window_in_front() {
        let window = |x, y| Placement {
            x,
            y,
            width: 400.0,
            height: 300.0,
        };
        assert_eq!(
            Area::first(Some(window(1100.0, -100.0)), DISPLAY),
            area(100.0, 100.0, 400.0, 300.0)
        );
        let middle = area(150.0, 100.0, 600.0, 400.0);
        // On another display, or none.
        assert_eq!(Area::first(Some(window(0.0, 0.0)), DISPLAY), middle);
        assert_eq!(Area::first(None, DISPLAY), middle);
    }

    #[test]
    fn the_bar_is_beside_the_area_and_on_the_display() {
        let at = |one, notch| bar(one, DISPLAY, notch).map(|bar| (bar.x, bar.y));
        assert_eq!(
            at(area(100.0, 100.0, 400.0, 300.0), true),
            Some((1160.0, 212.0))
        );
        assert_eq!(
            at(area(0.0, 100.0, 80.0, 300.0), true),
            Some((1000.0, 212.0))
        );
        assert_eq!(
            at(area(820.0, 300.0, 80.0, 300.0), true),
            Some((1620.0, 48.0))
        );
        // The whole display.
        let whole = area(0.0, 0.0, 900.0, 600.0);
        assert_eq!(at(whole, true), None);
        assert_eq!(at(whole, false), Some((1310.0, 348.0)));
    }
}
