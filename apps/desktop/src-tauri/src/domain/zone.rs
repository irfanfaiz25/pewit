//! Time zones as the reminders need them: between an instant (UTC milliseconds) and the wall clock
//! of the place the user is in, including what happens when the clocks change.
//!
//! The reminders keep the *wall-clock* time the user asked for ("every day at 9:00"), so a change of
//! time zone or of daylight saving time moves the instant, not the 9:00. A wall-clock time can
//! be missing (clocks go forward) or happen twice (clocks go back); `instant_of` settles both.

use chrono::{Local, LocalResult, NaiveDateTime, TimeZone, Timelike};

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
    fn local_of(&self, ms: i64) -> NaiveDateTime;
    /// What a wall-clock time is as an instant.
    fn resolve(&self, local: NaiveDateTime) -> Resolved;
}

/// The instant a reminder set for this wall-clock time fires at: for a time that happened twice
/// the first one (it is not late), for a time that never happened the moment the clocks jump (it
/// is not skipped).
pub fn instant_of(zone: &dyn Zone, local: NaiveDateTime) -> i64 {
    match zone.resolve(local) {
        Resolved::One(ms) | Resolved::Fold { first: ms, .. } | Resolved::Gap { resume: ms } => ms,
    }
}

/// The time zone of this Mac, read from the system each time (so a change is noticed).
pub struct SystemZone;

impl Zone for SystemZone {
    fn local_of(&self, ms: i64) -> NaiveDateTime {
        Local.timestamp_millis_opt(ms).single().map_or_else(
            || chrono::DateTime::UNIX_EPOCH.naive_utc(),
            |t| t.naive_local(),
        )
    }

    fn resolve(&self, local: NaiveDateTime) -> Resolved {
        match Local.from_local_datetime(&local) {
            LocalResult::Single(t) => Resolved::One(t.timestamp_millis()),
            LocalResult::Ambiguous(first, second) => Resolved::Fold {
                first: first.timestamp_millis().min(second.timestamp_millis()),
                second: first.timestamp_millis().max(second.timestamp_millis()),
            },
            LocalResult::None => {
                // In a gap: step forward until the clock exists again. That first valid time is
                // exactly the end of the gap, and its instant is the moment of the jump.
                let mut later = local.with_second(0).unwrap_or(local);
                for _ in 0..(24 * 60) {
                    later += chrono::Duration::minutes(1);
                    if let LocalResult::Single(t) | LocalResult::Ambiguous(t, _) =
                        Local.from_local_datetime(&later)
                    {
                        return Resolved::Gap {
                            resume: t.timestamp_millis(),
                        };
                    }
                }
                // Cannot happen for a real zone; treat the time as if it were UTC.
                Resolved::One(local.and_utc().timestamp_millis())
            }
        }
    }
}

#[cfg(test)]
pub mod testing {
    use chrono::{Duration, NaiveDate};

    use super::*;

    /// A zone that never changes: UTC plus a fixed number of minutes.
    pub struct FixedZone(pub i64);

    impl Zone for FixedZone {
        fn local_of(&self, ms: i64) -> NaiveDateTime {
            chrono::DateTime::from_timestamp_millis(ms + self.0 * 60_000).map_or_else(
                || chrono::DateTime::UNIX_EPOCH.naive_utc(),
                |t| t.naive_utc(),
            )
        }

        fn resolve(&self, local: NaiveDateTime) -> Resolved {
            Resolved::One(local.and_utc().timestamp_millis() - self.0 * 60_000)
        }
    }

    /// A zone with daylight saving time, like New York in 2026: UTC-5, and UTC-4 from 8 March (02:00
    /// becomes 03:00) to 1 November (02:00 becomes 01:00).
    pub struct DstZone;

    const STANDARD: i64 = -5 * 60;
    const DAYLIGHT: i64 = -4 * 60;

    fn spring() -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, 3, 8)
            .unwrap()
            .and_hms_opt(2, 0, 0)
            .unwrap()
    }

    fn autumn() -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, 11, 1)
            .unwrap()
            .and_hms_opt(2, 0, 0)
            .unwrap()
    }

    fn at_offset(local: NaiveDateTime, minutes: i64) -> i64 {
        local.and_utc().timestamp_millis() - minutes * 60_000
    }

    impl Zone for DstZone {
        fn local_of(&self, ms: i64) -> NaiveDateTime {
            let as_standard = chrono::DateTime::from_timestamp_millis(ms + STANDARD * 60_000)
                .unwrap()
                .naive_utc();
            let as_daylight = chrono::DateTime::from_timestamp_millis(ms + DAYLIGHT * 60_000)
                .unwrap()
                .naive_utc();
            // Daylight time runs from the jump in spring (02:00 standard) to the jump in autumn
            // (02:00 daylight).
            if as_standard >= spring() && as_daylight < autumn() {
                as_daylight
            } else {
                as_standard
            }
        }

        fn resolve(&self, local: NaiveDateTime) -> Resolved {
            let gap_end = spring() + Duration::hours(1);
            let fold_start = autumn() - Duration::hours(1);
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
    use chrono::{NaiveDate, NaiveDateTime};

    use super::testing::{DstZone, FixedZone};
    use super::*;

    fn at(y: i32, m: u32, d: u32, h: u32, min: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(y, m, d)
            .unwrap()
            .and_hms_opt(h, min, 0)
            .unwrap()
    }

    #[test]
    fn a_fixed_zone_maps_both_ways() {
        let zone = FixedZone(7 * 60); // Jakarta
        let local = at(2026, 12, 16, 9, 0);
        let ms = instant_of(&zone, local);
        assert_eq!(ms, at(2026, 12, 16, 2, 0).and_utc().timestamp_millis());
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
