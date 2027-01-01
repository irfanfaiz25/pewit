//! Backups of the database, taken from the running app.

use std::path::Path;

use super::Services;
use crate::domain::error::AppError;
use crate::store::backup::{self, BackupError};

impl Services {
    /// One backup of now in place of all others.
    pub fn backups_replace(&self, data_dir: &Path) -> Result<(), BackupError> {
        self.read(|conn, moment| {
            backup::replace_all(conn, data_dir, moment.local.date()).map_err(|_| AppError::Storage)
        })
        .map_err(|_| BackupError::Io)
    }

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
