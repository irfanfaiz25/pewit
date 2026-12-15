//! Settings: small key-value pairs (the preferences are one of them).

use super::Services;
use crate::domain::error::AppError;
use crate::store::settings as store;

impl Services {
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
}
