//! Time zones as the reminders need them: between an instant (UTC milliseconds) and the wall clock
//! of the place the user is in, including what happens when the clocks change.
//!
//! The reminders keep the *wall-clock* time the user asked for ("every day at 9:00"), so a change of
//! time zone or of daylight saving time moves the instant, not the 9:00. A wall-clock time can
//! be missing (clocks go forward) or happen twice (clocks go back); `instant_of` settles both.

use jiff::Timestamp;
use jiff::tz::{AmbiguousOffset, TimeZone};

use super::civil::{DateTime, minutes, shifted, utc_millis};

/// What a wall-clock time means in a zone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Resolved {
    /// Exactly one instant.
    One(i64),
    /// The clocks went back and this time happened twice: the first and the second instant.
    Fold { first: i64, second: i64 },
    /// The clocks went forward and this time never happened: the instant they jumped over it, which
    /// is when the first valid time after the gap begins.
    Gap { resume: i64 },
}

pub trait Zone: Send + Sync {
    /// The wall clock at an instant.
    fn local_of(&self, ms: i64) -> DateTime;
    /// What a wall-clock time is as an instant.
    fn resolve(&self, local: DateTime) -> Resolved;
}

/// The instant a reminder set for this wall-clock time fires at: for a time that happened twice
/// the first one (it is not late), for a time that never happened the moment the clocks jump (it
/// is not skipped).
pub fn instant_of(zone: &dyn Zone, local: DateTime) -> i64 {
    match zone.resolve(local) {
        Resolved::One(ms) | Resolved::Fold { first: ms, .. } | Resolved::Gap { resume: ms } => ms,
    }
}

/// The time zone of this Mac, read from the system each time (so a change is noticed).
pub struct SystemZone;

impl SystemZone {
    /// jiff keeps the system zone for a while; this asks for it afresh so that a change of the Mac's
    /// zone (a flight, System Settings) is seen at the next reminder, as the reminders need.
    fn zone() -> TimeZone {
        jiff::tz::reset_system_time_zone_cache();
        TimeZone::system()
    }
}

impl Zone for SystemZone {
    fn local_of(&self, ms: i64) -> DateTime {
        Timestamp::from_millisecond(ms).map_or_else(
            |_| DateTime::constant(1970, 1, 1, 0, 0, 0, 0),
            |ts| Self::zone().to_datetime(ts),
        )
    }

    fn resolve(&self, local: DateTime) -> Resolved {
        resolve_in(&Self::zone(), local)
    }
}

/// What a wall-clock time is in a jiff zone: one instant, two (the clocks went back) or none (they
/// went forward).
fn resolve_in(zone: &TimeZone, local: DateTime) -> Resolved {
    let millis = |ts: Timestamp| ts.as_millisecond();
    let ambiguous = zone.to_ambiguous_timestamp(local);
    match ambiguous.offset() {
        AmbiguousOffset::Unambiguous { .. } => ambiguous
            .unambiguous()
            .map_or_else(|_| utc_fallback(local), |ts| Resolved::One(millis(ts))),
        AmbiguousOffset::Fold { .. } => match (ambiguous.earlier(), ambiguous.later()) {
            (Ok(first), Ok(second)) => Resolved::Fold {
                first: millis(first),
                second: millis(second),
            },
            _ => utc_fallback(local),
        },
        AmbiguousOffset::Gap { .. } => {
            // In a gap: step forward until the clock exists again. That first valid time is
            // exactly the end of the gap, and its instant is the moment of the jump.
            let mut later = local
                .with()
                .second(0)
                .subsec_nanosecond(0)
                .build()
                .unwrap_or(local);
            for _ in 0..(24 * 60) {
                later = shifted(later, minutes(1));
                let next = zone.to_ambiguous_timestamp(later);
                if !matches!(next.offset(), AmbiguousOffset::Gap { .. })
                    && let Ok(ts) = next.earlier()
                {
                    return Resolved::Gap { resume: millis(ts) };
                }
            }
            // Cannot happen for a real zone; treat the time as if it were UTC.
            utc_fallback(local)
        }
    }
}

fn utc_fallback(local: DateTime) -> Resolved {
    Resolved::One(utc_millis(local))
}

#[cfg(test)]
pub mod testing {
    use super::*;
    use crate::domain::civil::{from_utc_millis, hours};

    /// A zone that never changes: UTC plus a fixed number of minutes.
    pub struct FixedZone(pub i64);

    impl Zone for FixedZone {
        fn local_of(&self, ms: i64) -> DateTime {
            from_utc_millis(ms + self.0 * 60_000)
                .unwrap_or_else(|| DateTime::constant(1970, 1, 1, 0, 0, 0, 0))
        }

        fn resolve(&self, local: DateTime) -> Resolved {
            Resolved::One(utc_millis(local) - self.0 * 60_000)
        }
    }

    /// A zone with daylight saving time, like New York in 2026: UTC-5, and UTC-4 from 8 March (02:00
    /// becomes 03:00) to 1 November (02:00 becomes 01:00).
    pub struct DstZone;

    const STANDARD: i64 = -5 * 60;
    const DAYLIGHT: i64 = -4 * 60;

    fn spring() -> DateTime {
        DateTime::constant(2026, 3, 8, 2, 0, 0, 0)
    }

    fn autumn() -> DateTime {
        DateTime::constant(2026, 11, 1, 2, 0, 0, 0)
    }

    fn at_offset(local: DateTime, minutes: i64) -> i64 {
        utc_millis(local) - minutes * 60_000
    }

    impl Zone for DstZone {
        fn local_of(&self, ms: i64) -> DateTime {
            let as_standard = from_utc_millis(ms + STANDARD * 60_000).unwrap();
            let as_daylight = from_utc_millis(ms + DAYLIGHT * 60_000).unwrap();
            // Daylight time runs from the jump in spring (02:00 standard) to the jump in autumn
            // (02:00 daylight).
            if as_standard >= spring() && as_daylight < autumn() {
                as_daylight
            } else {
                as_standard
            }
        }

        fn resolve(&self, local: DateTime) -> Resolved {
            let gap_end = shifted(spring(), hours(1));
            let fold_start = shifted(autumn(), hours(-1));
            if local >= spring() && local < gap_end {
                return Resolved::Gap {
                    resume: at_offset(gap_end, DAYLIGHT),
                };
            }
            if local >= fold_start && local < autumn() {
                return Resolved::Fold {
                    first: at_offset(local, DAYLIGHT),
                    second: at_offset(local, STANDARD),
                };
            }
            let daylight = local >= gap_end && local < fold_start;
            Resolved::One(at_offset(local, if daylight { DAYLIGHT } else { STANDARD }))
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::domain::civil::{date, time};

    use super::testing::{DstZone, FixedZone};
    use super::*;

    fn at(y: i32, m: u32, d: u32, h: u32, min: u32) -> DateTime {
        date(y, m, d).unwrap().to_datetime(time(h, min, 0).unwrap())
    }

    #[test]
    fn a_fixed_zone_maps_both_ways() {
        let zone = FixedZone(7 * 60); // Jakarta
        let local = at(2026, 12, 16, 9, 0);
        let ms = instant_of(&zone, local);
        assert_eq!(ms, utc_millis(at(2026, 12, 16, 2, 0)));
        assert_eq!(zone.local_of(ms), local);
    }

    #[test]
    fn an_ordinary_time_in_a_dst_zone_has_one_instant_and_comes_back() {
        for local in [
            at(2026, 1, 10, 9, 0),
            at(2026, 7, 10, 9, 0),
            at(2026, 12, 31, 23, 59),
        ] {
            let ms = instant_of(&DstZone, local);
            assert_eq!(DstZone.local_of(ms), local, "{local}");
        }
        // The same 9:00 is an hour apart in UTC in winter and in summer.
        let winter = instant_of(&DstZone, at(2026, 1, 10, 9, 0)) % 86_400_000;
        let summer = instant_of(&DstZone, at(2026, 7, 10, 9, 0)) % 86_400_000;
        assert_eq!(winter - summer, 3_600_000);
    }

    #[test]
    fn a_time_the_clocks_skip_fires_when_they_jump_not_never() {
        let skipped = at(2026, 3, 8, 2, 30);
        assert!(matches!(DstZone.resolve(skipped), Resolved::Gap { .. }));
        let ms = instant_of(&DstZone, skipped);
        // The jump moment is when the wall clock reads 03:00.
        assert_eq!(DstZone.local_of(ms), at(2026, 3, 8, 3, 0));
        assert_eq!(
            ms,
            instant_of(&DstZone, at(2026, 3, 8, 3, 0)),
            "same as the first real 03:00"
        );
    }

    #[test]
    fn a_time_that_happens_twice_fires_the_first_time() {
        let twice = at(2026, 11, 1, 1, 30);
        let Resolved::Fold { first, second } = DstZone.resolve(twice) else {
            panic!("expected a fold");
        };
        assert_eq!(second - first, 3_600_000);
        assert_eq!(instant_of(&DstZone, twice), first);
        assert_eq!(DstZone.local_of(first), twice);
        assert_eq!(DstZone.local_of(second), twice, "the wall clock repeats");
    }

    #[test]
    fn the_hours_around_the_changes_are_ordinary() {
        assert!(matches!(
            DstZone.resolve(at(2026, 3, 8, 1, 59)),
            Resolved::One(_)
        ));
        assert!(matches!(
            DstZone.resolve(at(2026, 3, 8, 3, 0)),
            Resolved::One(_)
        ));
        assert!(matches!(
            DstZone.resolve(at(2026, 11, 1, 0, 59)),
            Resolved::One(_)
        ));
        assert!(matches!(
            DstZone.resolve(at(2026, 11, 1, 2, 0)),
            Resolved::One(_)
        ));
    }

    /// New York from the system's zone database, or `None` where it is not installed.
    fn new_york() -> Option<TimeZone> {
        TimeZone::get("America/New_York").ok()
    }

    #[test]
    fn a_real_zone_database_agrees_with_the_test_zone_around_the_changes() {
        let Some(zone) = new_york() else { return };
        // The same wall-clock times the DST test zone is checked with (New York, 2026).
        for local in [
            at(2026, 1, 10, 9, 0),
            at(2026, 7, 10, 9, 0),
            at(2026, 3, 8, 1, 59),
            at(2026, 3, 8, 3, 0),
            at(2026, 11, 1, 0, 59),
            at(2026, 11, 1, 2, 0),
            at(2026, 3, 8, 2, 30),
            at(2026, 11, 1, 1, 30),
        ] {
            let real = resolve_in(&zone, local);
            let fake = DstZone.resolve(local);
            assert_eq!(real, fake, "{local}");
        }
    }

    #[test]
    fn a_real_zone_runs_the_skipped_time_when_the_clocks_jump() {
        let Some(zone) = new_york() else { return };
        let Resolved::Gap { resume } = resolve_in(&zone, at(2026, 3, 8, 2, 30)) else {
            panic!("expected a gap");
        };
        // 07:00 UTC: 02:00 standard time, which is 03:00 on the new clock.
        assert_eq!(resume, utc_millis(at(2026, 3, 8, 7, 0)));
    }

    #[test]
    fn the_system_zone_round_trips_an_ordinary_time() {
        let local = at(2026, 6, 15, 12, 0);
        let ms = instant_of(&SystemZone, local);
        assert_eq!(SystemZone.local_of(ms), local);
    }

    #[test]
    fn the_system_zone_never_panics_for_odd_input() {
        for local in [
            at(1970, 1, 1, 0, 0),
            at(2100, 12, 31, 23, 59),
            at(2026, 3, 8, 2, 30),
        ] {
            let _ = instant_of(&SystemZone, local);
        }
        let _ = SystemZone.local_of(i64::MAX);
        let _ = SystemZone.local_of(i64::MIN);
    }
}
