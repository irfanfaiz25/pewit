//! The floating pill (D-112): on a Mac without a notch the closed notch is a capsule the person
//! can slide along the top of the screen. Where it rests is stored as a distance from the middle.
//! Pure, so the limits are tested here.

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
