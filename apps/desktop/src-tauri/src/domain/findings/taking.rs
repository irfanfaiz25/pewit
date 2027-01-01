//! What is taken for a finding: a picture or a recording, and where the hint about its keys stands (D-215). Pure.

use serde::Serialize;
use ts_rs::TS;

use crate::domain::placement::{Placement, ScreenRect};

/// The hint with both keys (`TakingHint.tsx`).
const WIDTH: f64 = 232.0;
const HEIGHT: f64 = 40.0;
/// Between it and the lower edge of what is visible, so it is above the Dock.
const AWAY: f64 = 24.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Taking {
    Picture,
    Recording,
}

/// Where the hint goes: low in the middle of the screen the pointer is on, or else the first one.
pub fn hint(pointer: (f64, f64), screens: &[ScreenRect]) -> Option<Placement> {
    let (x, y) = pointer;
    let screen = screens
        .iter()
        .find(|screen| {
            (screen.x..screen.x + screen.width).contains(&x)
                && (screen.y..screen.y + screen.height).contains(&y)
        })
        .or(screens.first())?;
    Some(Placement {
        x: (screen.x + (screen.width - WIDTH) / 2.0).round(),
        y: (screen.y + screen.height - AWAY - HEIGHT).round(),
        width: WIDTH,
        height: HEIGHT,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hint_is_low_on_the_screen_of_the_pointer() {
        let screen = |x, y| ScreenRect {
            x,
            y,
            width: 1000.0,
            height: 600.0,
        };
        let screens = [screen(0.0, 25.0), screen(1000.0, -300.0)];
        let at = |pointer| hint(pointer, &screens).map(|place| (place.x, place.y));
        assert_eq!(at((10.0, 100.0)), Some((384.0, 561.0)));
        assert_eq!(at((1500.0, -100.0)), Some((1384.0, 236.0)));
        // Over the Dock or the menu bar the pointer is on none of them.
        assert_eq!(at((10.0, 5.0)), Some((384.0, 561.0)));
        assert_eq!(hint((0.0, 0.0), &[]), None);
    }
}
