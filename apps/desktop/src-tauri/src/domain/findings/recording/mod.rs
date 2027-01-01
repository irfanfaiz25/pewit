//! A screen recording in a finding (D-204, D-214): its limits, how it is cut, and how it travels in a link. Pure.

pub mod area;
pub mod mp4;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// A recording stops by itself after this long.
pub const MAX_MS: u32 = 30_000;
/// What is left after a cut is at least this long.
pub const MIN_MS: u32 = 1_000;
/// The last frame may end a moment after the stop.
pub const SLACK_MS: u32 = 1_000;
/// The largest file kept: with it a link has room for the recordings of many findings.
pub const MAX_BYTES: usize = 8 * 1024 * 1024;
/// A piece of it in a link: with its seal it fits an encrypted file of the share service (1 MiB).
pub const PART_BYTES: usize = 900 * 1024;
pub const FRAMES_PER_SECOND: i32 = 30;
/// Its longest side in pixels: small text is sharp at this and blurred at 1,280 (D-204).
const MAX_SIDE: f64 = 1600.0;
const BITS_PER_SECOND: u64 = 2_000_000;

/// The recording that belongs to a picture, as the page needs it. The file itself comes from `findings_recording`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Recording {
    /// Changes whenever the recording does.
    pub version: String,
    pub ms: u32,
    pub bytes: u32,
}

/// What stays of a recording, in milliseconds from its start.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Cut {
    pub from_ms: u32,
    pub to_ms: u32,
}

impl Cut {
    /// The cut inside a recording of `ms`, or `None` when too little or nothing sensible is left.
    pub fn within(self, ms: u32) -> Option<Self> {
        let cut = Self {
            to_ms: self.to_ms.min(ms),
            ..self
        };
        (cut.from_ms.saturating_add(MIN_MS) <= cut.to_ms).then_some(cut)
    }

    pub fn ms(self) -> u32 {
        self.to_ms.saturating_sub(self.from_ms)
    }

    /// Whether nothing of a recording of `ms` goes.
    pub fn is_whole(self, ms: u32) -> bool {
        self.from_ms == 0 && self.to_ms >= ms
    }
}

/// The size of a recording of an area of so many pixels: never larger than the area, and even, as H.264 wants it.
pub fn size(width: f64, height: f64) -> (u32, u32) {
    let scale = (MAX_SIDE / width.max(height).max(1.0)).min(1.0);
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let even = |side: f64| (((side * scale / 2.0).round() as u32) * 2).max(2);
    (even(width), even(height))
}

/// Bits per second with which `ms` surely fit into the largest file: the usual ones, or fewer after a try that did not fit.
pub fn bit_rate(ms: u32, did_not_fit: bool) -> u32 {
    let rate = if did_not_fit {
        // A fifth less than there is room for: the encoder only aims at it.
        let room = MAX_BYTES as u64 * 8 * 1000 / u64::from(ms.max(MIN_MS)) * 4 / 5;
        room.min(BITS_PER_SECOND)
    } else {
        BITS_PER_SECOND
    };
    u32::try_from(rate).unwrap_or(u32::MAX)
}

/// How many pieces a file of so many bytes has in a link.
pub fn parts(bytes: usize) -> usize {
    bytes.div_ceil(PART_BYTES)
}

/// The name of a piece of a file, where a link remembers what each of its files was made from.
pub fn part_source(file: &str, index: usize) -> String {
    format!("{file}#{index}")
}

/// The file and the piece a name of [`part_source`] means. `None` for the name of a whole file.
pub fn source_part(source: &str) -> Option<(&str, usize)> {
    let (file, index) = source.rsplit_once('#')?;
    Some((file, index.parse().ok()?))
}

/// The bytes of a piece.
pub fn part(bytes: &[u8], index: usize) -> Option<&[u8]> {
    bytes.chunks(PART_BYTES).nth(index)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_recording_is_even_and_never_larger_than_what_was_recorded() {
        for (area, expected) in [
            ((1600.0, 1000.0), (1600, 1000)),
            ((5120.0, 2880.0), (1600, 900)),
            ((801.0, 333.0), (802, 334)),
            ((780.0, 1688.0), (740, 1600)),
            ((1.0, 5000.0), (2, 1600)),
        ] {
            assert_eq!(size(area.0, area.1), expected, "{area:?}");
        }
    }

    #[test]
    fn a_cut_leaves_a_second_at_least_and_ends_with_the_recording() {
        let cut = |from_ms, to_ms| Cut { from_ms, to_ms }.within(10_000);
        assert_eq!(cut(0, 99_000).unwrap().ms(), 10_000);
        assert_eq!(cut(2_000, 3_000).unwrap().ms(), 1_000);
        for (from, to) in [
            (2_000, 2_999),
            (5_000, 4_000),
            (9_500, 99_000),
            (u32::MAX, 1),
        ] {
            assert_eq!(cut(from, to), None, "{from} {to}");
        }
        assert!(cut(0, 10_000).unwrap().is_whole(10_000));
        assert!(!cut(1, 10_000).unwrap().is_whole(10_000));
    }

    #[test]
    fn a_second_try_fits_whatever_the_length() {
        assert_eq!(bit_rate(MAX_MS, false), 2_000_000);
        for ms in [MIN_MS, 10_000, MAX_MS + SLACK_MS] {
            let bytes = u64::from(bit_rate(ms, true)) * u64::from(ms) / 8000;
            assert!(bytes < MAX_BYTES as u64 * 9 / 10, "{ms}: {bytes}");
        }
    }

    #[test]
    fn the_pieces_joined_are_the_file() {
        let bytes: Vec<u8> = (0..PART_BYTES * 2 + 5).map(|at| at as u8).collect();
        assert_eq!(parts(bytes.len()), 3);
        let joined: Vec<u8> = (0..3)
            .flat_map(|at| part(&bytes, at).unwrap().to_vec())
            .collect();
        assert_eq!(joined, bytes);
        assert_eq!(part(&bytes, 3), None);
        assert_eq!((parts(PART_BYTES), parts(MAX_BYTES)), (1, 10));
        assert_eq!(source_part(&part_source("a.mp4", 2)), Some(("a.mp4", 2)));
        assert_eq!(source_part("a.png"), None);
    }
}
