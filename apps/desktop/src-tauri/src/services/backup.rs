//! Backups of the database, taken from the running app.

use std::path::Path;

use super::Services;
use crate::domain::error::AppError;
use crate::store::backup::{self, BackupError};

impl Services {
    /// Takes today's snapshot of the database (replacing today's earlier one when `force`).
    /// Returns whether one was taken: without `force` it is not when today already has one.
    pub fn backup_daily(&self, data_dir: &Path, force: bool) -> Result<bool, BackupError> {
        self.read(|conn, moment| {
            backup::create_daily(conn, data_dir, moment.local.date(), force)
                .map_err(|_| AppError::Storage)
        })
        .map_err(|_| BackupError::Io)
    }
}
