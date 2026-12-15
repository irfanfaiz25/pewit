//! The current time, behind a trait so tests can fix it.

use jiff::Timestamp;

use super::civil::DateTime;
use super::zone::{SystemZone, Zone};

pub trait Clock: Send + Sync {
    /// UTC milliseconds since the Unix epoch (for created, updated and deleted times).
    fn now_ms(&self) -> i64;
    /// The wall clock where the user is (for "today" and due dates).
    fn local_now(&self) -> DateTime;
    /// The time zone of the user, to turn a wall-clock time into an instant and back.
    fn zone(&self) -> &dyn Zone;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now_ms(&self) -> i64 {
        Timestamp::now().as_millisecond()
    }

    fn local_now(&self) -> DateTime {
        SystemZone.local_of(self.now_ms())
    }

    fn zone(&self) -> &dyn Zone {
        &SystemZone
    }
}

#[cfg(test)]
pub mod testing {
    use super::*;
    use crate::domain::civil::{SignedDuration, shifted, utc_millis};
    use std::sync::Mutex;

    /// A clock that only moves when told to.
    pub struct FixedClock(Mutex<DateTime>);

    impl FixedClock {
        pub fn at(local: DateTime) -> Self {
            Self(Mutex::new(local))
        }

        pub fn now_ms_for_test(&self) -> i64 {
            self.now_ms()
        }

        pub fn advance(&self, by: SignedDuration) {
            let mut now = self.0.lock().unwrap();
            *now = shifted(*now, by);
        }
    }

    impl Clock for FixedClock {
        fn now_ms(&self) -> i64 {
            utc_millis(*self.0.lock().unwrap())
        }

        fn local_now(&self) -> DateTime {
            *self.0.lock().unwrap()
        }

        /// The test clock reads UTC as the wall clock, so its zone is UTC.
        fn zone(&self) -> &dyn Zone {
            &crate::domain::zone::testing::FixedZone(0)
        }
    }
}
