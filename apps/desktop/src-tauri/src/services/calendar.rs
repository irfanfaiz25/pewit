//! The "Next up" switch (17E, D-121): whether Pewit may read the calendars. Off until the person turns it
//! on. Events themselves are never stored; only this one setting is.

use rusqlite::Connection;

use super::Services;
use crate::domain::calendar::RawEvent;
use crate::domain::error::AppError;
use crate::store::settings;

const CALENDAR_ENABLED: &str = "calendar_enabled";

/// Where events come from: EventKit in the app, a list in tests.
pub trait CalendarSource: Send + Sync {
    /// The events that overlap `[from_ms, to_ms)`; none without the permission. Never asks for it.
    fn events(&self, from_ms: i64, to_ms: i64) -> Vec<RawEvent>;
}

/// The source until the app connects one.
pub struct NoCalendar;

impl CalendarSource for NoCalendar {
    fn events(&self, _: i64, _: i64) -> Vec<RawEvent> {
        Vec::new()
    }
}

pub(super) fn calendar_on(conn: &Connection) -> Result<bool, AppError> {
    Ok(settings::get(conn, CALENDAR_ENABLED)?.as_deref() == Some("true"))
}

impl Services {
    pub fn calendar_enabled_get(&self) -> Result<bool, AppError> {
        self.read(|conn, _| calendar_on(conn))
    }

    pub fn calendar_enabled_set(&self, enabled: bool) -> Result<(), AppError> {
        self.write(|tx, _, _| {
            settings::set(tx, CALENDAR_ENABLED, if enabled { "true" } else { "false" })?;
            if !enabled {
                super::prayer::forget_meetings(tx)?;
            }
            Ok(())
        })?;
        self.meetings_afresh();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::services::testing::fixture;

    #[test]
    fn off_by_default_and_remembers_the_switch() {
        let (services, _) = fixture();
        assert!(!services.calendar_enabled_get().unwrap());
        services.calendar_enabled_set(true).unwrap();
        assert!(services.calendar_enabled_get().unwrap());
        services.calendar_enabled_set(false).unwrap();
        assert!(!services.calendar_enabled_get().unwrap());
    }
}
