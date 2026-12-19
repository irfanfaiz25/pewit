//! How the notch answers the pointer (D-109): how long it waits before the peek opens, and before
//! the peek closes again after the pointer left. Pure, so the limits are tested here.

use serde::{Deserialize, Serialize};

/// The shortest wait, in milliseconds. Under this, moving to a menu bar item beside the notch
/// would open the peek on the way.
pub const MIN_MS: u32 = 100;
/// The longest wait, in milliseconds. Over this the notch feels broken rather than calm.
pub const MAX_MS: u32 = 1000;

/// The two waits, in milliseconds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotchHover {
    /// From the pointer entering the notch to the peek opening.
    pub open_ms: u32,
    /// From the pointer leaving the peek to the peek closing.
    pub close_ms: u32,
}

impl Default for NotchHover {
    /// Quick to open, a little slower to close, so a small slip of the mouse does not flicker.
    fn default() -> Self {
        Self {
            open_ms: 100,
            close_ms: 250,
        }
    }
}

impl NotchHover {
    /// Both waits inside `MIN_MS..=MAX_MS`.
    pub fn clamped(self) -> Self {
        Self {
            open_ms: self.open_ms.clamp(MIN_MS, MAX_MS),
            close_ms: self.close_ms.clamp(MIN_MS, MAX_MS),
        }
    }

    /// Reads a stored wait: a number inside the limits, or `fallback` for anything else (missing,
    /// not a number). A number outside the limits is brought inside them.
    pub fn parse_ms(stored: Option<&str>, fallback: u32) -> u32 {
        stored
            .and_then(|value| value.trim().parse::<u32>().ok())
            .map_or(fallback, |ms| ms.clamp(MIN_MS, MAX_MS))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_default_is_inside_the_limits() {
        let hover = NotchHover::default();
        assert_eq!(hover, hover.clamped());
    }

    #[test]
    fn waits_are_brought_inside_the_limits() {
        let hover = NotchHover {
            open_ms: 0,
            close_ms: 60_000,
        }
        .clamped();
        assert_eq!(hover.open_ms, MIN_MS);
        assert_eq!(hover.close_ms, MAX_MS);
    }

    #[test]
    fn a_stored_wait_falls_back_when_it_is_not_a_number() {
        assert_eq!(NotchHover::parse_ms(None, 250), 250);
        assert_eq!(NotchHover::parse_ms(Some("soon"), 250), 250);
        assert_eq!(NotchHover::parse_ms(Some("-5"), 250), 250);
        assert_eq!(NotchHover::parse_ms(Some(" 400 "), 250), 400);
        assert_eq!(NotchHover::parse_ms(Some("5"), 250), MIN_MS);
        assert_eq!(NotchHover::parse_ms(Some("99999"), 250), MAX_MS);
    }

    #[test]
    fn it_crosses_the_bridge_in_camel_case() {
        let json = serde_json::to_string(&NotchHover::default()).unwrap_or_default();
        assert_eq!(json, r#"{"openMs":100,"closeMs":250}"#);
    }
}
