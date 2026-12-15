//! The current time, behind a trait so tests can fix it.

use chrono::{Local, NaiveDateTime, Utc};

pub trait Clock: Send + Sync {
    /// UTC milliseconds since the Unix epoch (for created, updated and deleted times).
    fn now_ms(&self) -> i64;
    /// The wall clock where the user is (for "today" and due dates).
    fn local_now(&self) -> NaiveDateTime;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now_ms(&self) -> i64 {
        Utc::now().timestamp_millis()
    }

    fn local_now(&self) -> NaiveDateTime {
        Local::now().naive_local()
    }
}

#[cfg(test)]
pub mod testing {
    use super::*;
    use std::sync::Mutex;

    /// A clock that only moves when told to.
    pub struct FixedClock(Mutex<NaiveDateTime>);

    impl FixedClock {
        pub fn at(local: NaiveDateTime) -> Self {
            Self(Mutex::new(local))
        }

        pub fn now_ms_for_test(&self) -> i64 {
            self.now_ms()
        }

        pub fn advance(&self, by: chrono::Duration) {
            let mut now = self.0.lock().unwrap();
            *now += by;
        }
    }

    impl Clock for FixedClock {
        fn now_ms(&self) -> i64 {
            self.0.lock().unwrap().and_utc().timestamp_millis()
        }

        fn local_now(&self) -> NaiveDateTime {
            *self.0.lock().unwrap()
        }
    }
}
