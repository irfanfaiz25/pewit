//! The lapwing on the island (17H, D-125): how lively it is. Pure.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Off hides the bird (the notch is as before); Calm gives a short moment every 3 to 10 minutes; Lively more often.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum MascotMode {
    Off,
    #[default]
    Calm,
    Lively,
}

impl MascotMode {
    /// The stored text, or Calm for anything missing or unknown.
    pub fn parse(stored: Option<&str>) -> Self {
        match stored {
            Some("off") => Self::Off,
            Some("lively") => Self::Lively,
            _ => Self::Calm,
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Calm => "calm",
            Self::Lively => "lively",
        }
    }
}

/// Whether the bird should hold still: nobody can see the screen, or the Mac saves energy (Low Power Mode).
pub const fn quiet(screen_visible: bool, low_power: bool) -> bool {
    !screen_visible || low_power
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_stored_text_reads_back_and_anything_else_is_calm() {
        for mode in [MascotMode::Off, MascotMode::Calm, MascotMode::Lively] {
            assert_eq!(MascotMode::parse(Some(mode.as_str())), mode);
        }
        assert_eq!(MascotMode::parse(None), MascotMode::Calm);
        assert_eq!(MascotMode::parse(Some("loud")), MascotMode::Calm);
    }

    #[test]
    fn the_bird_holds_still_when_unseen_or_saving_energy() {
        assert!(!quiet(true, false));
        assert!(quiet(false, false));
        assert!(quiet(true, true));
    }
}
