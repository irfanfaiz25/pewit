//! The "Next up" switch (17E, D-121): whether Pewit may read the calendars. Off until the person turns it
//! on. Events themselves are never stored; only this one setting is.

use super::Services;
use crate::domain::error::AppError;

const CALENDAR_ENABLED: &str = "calendar_enabled";

impl Services {
    pub fn calendar_enabled_get(&self) -> Result<bool, AppError> {
        Ok(self.settings_get(CALENDAR_ENABLED)?.as_deref() == Some("true"))
    }

    pub fn calendar_enabled_set(&self, enabled: bool) -> Result<(), AppError> {
        self.write(|tx, _, _| {
            crate::store::settings::set(
                tx,
                CALENDAR_ENABLED,
                if enabled { "true" } else { "false" },
            )?;
            Ok(())
        })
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
