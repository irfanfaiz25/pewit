//! Settings: small key-value pairs (the preferences are one of them).

use super::Services;
use crate::domain::error::AppError;
use crate::store::settings as store;

/// "Show alerts in the notch" (D-073): reminders, check-ins and updates grow out of the notch.
const ISLAND_ALERTS: &str = "island_alerts";

/// "Show status in the closed notch" (D-107): the notch widens a little while something needs the person.
const ISLAND_STATUS: &str = "island_status";

impl Services {
    /// Whether the closed notch shows a status when something needs the person (on unless turned off).
    pub fn island_status_get(&self) -> Result<bool, AppError> {
        Ok(self.settings_get(ISLAND_STATUS)?.as_deref() != Some("false"))
    }

    pub fn island_status_set(&self, enabled: bool) -> Result<(), AppError> {
        self.settings_set(ISLAND_STATUS, if enabled { "true" } else { "false" })
    }

    /// Whether alerts show in the island (on unless turned off).
    pub fn island_alerts_get(&self) -> Result<bool, AppError> {
        Ok(self.settings_get(ISLAND_ALERTS)?.as_deref() != Some("false"))
    }

    pub fn island_alerts_set(&self, enabled: bool) -> Result<(), AppError> {
        self.settings_set(ISLAND_ALERTS, if enabled { "true" } else { "false" })
    }

    pub fn settings_get(&self, key: &str) -> Result<Option<String>, AppError> {
        self.read(|conn, _| Ok(store::get(conn, key)?))
    }

    pub fn settings_set(&self, key: &str, value: &str) -> Result<(), AppError> {
        self.write(|tx, _, _| Ok(store::set(tx, key, value)?))
    }
}

#[cfg(test)]
mod tests {
    use crate::services::testing::fixture;

    #[test]
    fn a_setting_is_stored_and_replaced() {
        let (services, _) = fixture();
        assert_eq!(services.settings_get("k").unwrap(), None);
        services.settings_set("k", "1").unwrap();
        services.settings_set("k", "2").unwrap();
        assert_eq!(services.settings_get("k").unwrap().as_deref(), Some("2"));
    }

    #[test]
    fn island_status_is_on_until_turned_off_and_apart_from_alerts() {
        let (services, _) = fixture();
        assert!(services.island_status_get().unwrap());
        services.island_status_set(false).unwrap();
        assert!(!services.island_status_get().unwrap());
        assert!(services.island_alerts_get().unwrap());
        services.island_status_set(true).unwrap();
        assert!(services.island_status_get().unwrap());
    }

    #[test]
    fn island_alerts_are_on_until_turned_off() {
        let (services, _) = fixture();
        assert!(services.island_alerts_get().unwrap());
        services.island_alerts_set(false).unwrap();
        assert!(!services.island_alerts_get().unwrap());
        services.island_alerts_set(true).unwrap();
        assert!(services.island_alerts_get().unwrap());
    }
}
