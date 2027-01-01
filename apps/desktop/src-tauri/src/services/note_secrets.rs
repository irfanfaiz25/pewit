//! Secret text in notes (D-200): the value goes in a table of its own, and what it left behind elsewhere is removed.

use super::{Services, notes};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::secrets::{self, DOTS, FOR_AGENTS, MAX_CHARS, MAX_PER_NOTE};
use crate::domain::share::ShareKind;
use crate::store::{agent_activity, secrets as store, settings, shares};

/// How long a value stays after its reference left the text.
pub(super) const KEEP_UNUSED_MS: i64 = 24 * 60 * 60 * 1000;

/// Whether Pewit says so when a note looks like it holds a password: `off`, or nothing (on).
const NOTICE: &str = "secrets.notice";

impl Services {
    /// Stores a value and returns its id. The text of the note is changed by who asked, with `secrets::reference`.
    pub fn note_secret_add(&self, note_id: &str, value: &str) -> Result<String, AppError> {
        if value.trim().is_empty() {
            return Err(AppError::invalid(Field::Secret, Reason::Empty));
        }
        if value.chars().count() > MAX_CHARS {
            return Err(AppError::invalid(Field::Secret, Reason::TooLong));
        }
        self.read(|conn, _| {
            if notes::existing(conn, note_id)?.secrets.len() >= MAX_PER_NOTE {
                return Err(AppError::invalid(Field::Secret, Reason::TooMany));
            }
            Ok(())
        })?;
        // It never reaches the disk as it is.
        let id = secrets::id_from(&self.ids.new_id());
        self.sealed(&[(note_id, &id, value)], |sealed| {
            self.write(|tx, moment, _| {
                notes::existing(tx, note_id)?;
                for sealed in &sealed {
                    store::insert(tx, (note_id, &id), sealed, moment.now_ms)?;
                }
                Ok(())
            })
        })?;
        Ok(id)
    }

    /// The value, for the person: to show it for a moment or to copy it. macOS may ask who is there first.
    pub fn note_secret_value(&self, note_id: &str, id: &str) -> Result<String, AppError> {
        let secret = self.read(|conn, _| {
            notes::existing(conn, note_id)?;
            store::get(conn, note_id, id)?.ok_or_else(|| AppError::not_found(Entity::Secret))
        })?;
        self.secret_opened(&secret)
    }

    /// Called once the text without the value is stored: takes the value out of what was kept about the note before, and
    /// out of the file. The page that just had it says it once more, so nobody has to be asked. Returns the note's live
    /// link, which still shows the text as it was.
    pub fn note_secret_settle(
        &self,
        note_id: &str,
        id: &str,
        value: &str,
    ) -> Result<Option<String>, AppError> {
        if value.trim().is_empty() {
            return Err(AppError::invalid(Field::Secret, Reason::Empty));
        }
        let link = self.write(|tx, moment, _| {
            store::get(tx, note_id, id)?.ok_or_else(|| AppError::not_found(Entity::Secret))?;
            for mut row in agent_activity::of_note(tx, note_id)? {
                let mut result = serde_json::from_str(&row.result).map_err(AppError::storage)?;
                let logged = secrets::scrub(&mut result, value, FOR_AGENTS);
                if logged || row.summary.contains(value) {
                    row.summary = row.summary.replace(value, DOTS);
                    row.result = result.to_string();
                    agent_activity::rewrite(tx, &row)?;
                }
            }
            shares::scrub_title(tx, ShareKind::Note, note_id, value, DOTS)?;
            Ok(shares::active_for_item(tx, ShareKind::Note, note_id)?
                .filter(|row| row.expires_at > moment.now_ms)
                .map(|row| row.id))
        })?;
        // The write-ahead log still holds the pages as they were.
        self.forget_old_pages()?;
        Ok(link)
    }

    /// Whether to say that a note looks like it holds a password: once per note, and never when that is switched off.
    pub fn note_secret_ask(&self, note_id: &str) -> Result<bool, AppError> {
        self.write(|tx, _, _| {
            if settings::get(tx, NOTICE)?.as_deref() == Some("off") {
                return Ok(false);
            }
            Ok(store::ask_once(tx, note_id)?)
        })
    }

    pub fn secret_notice(&self) -> Result<bool, AppError> {
        self.read(|conn, _| Ok(settings::get(conn, NOTICE)?.as_deref() != Some("off")))
    }

    pub fn secret_notice_set(&self, on: bool) -> Result<bool, AppError> {
        self.write(|tx, _, _| Ok(settings::set(tx, NOTICE, if on { "on" } else { "off" })?))?;
        Ok(on)
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::sync::Arc;

    use super::*;
    use crate::domain::clock::SystemClock;
    use crate::domain::model::{NewNote, NewSpace, Note, NotePatch};
    use crate::services::UuidV7;
    use crate::services::testing::docs_fixture;
    use crate::services::vault::testing::Chip;
    use crate::store::db;
    use crate::store::docfiles::DocFiles;

    const VALUE: &str = "correct-horse-battery";

    fn note(services: &Services, body: &str) -> Note {
        let space_id = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap()
            .id;
        services
            .notes_create(NewNote {
                space_id,
                title: None,
                body: Some(body.into()),
            })
            .unwrap()
    }

    fn write(services: &Services, id: &str, body: String) {
        let patch = NotePatch {
            body: Some(body),
            ..NotePatch::default()
        };
        services.notes_update(id, patch).unwrap();
    }

    #[test]
    fn a_value_is_checked_and_belongs_to_its_note() {
        let (services, _, _docs) = docs_fixture();
        let made = note(&services, "x");
        let refused = |value: &str| services.note_secret_add(&made.id, value).unwrap_err();
        assert_eq!(
            refused(" \n"),
            AppError::invalid(Field::Secret, Reason::Empty)
        );
        assert_eq!(
            refused(&"x".repeat(MAX_CHARS + 1)),
            AppError::invalid(Field::Secret, Reason::TooLong)
        );
        let id = services.note_secret_add(&made.id, VALUE).unwrap();
        assert_eq!(
            services.notes_get(&made.id).unwrap().secrets,
            vec![id.clone()]
        );
        let other = note(&services, "y");
        assert_eq!(
            services.note_secret_value(&other.id, &id),
            Err(AppError::not_found(Entity::Secret))
        );
    }

    #[test]
    fn a_value_out_of_use_stays_a_day_and_one_in_use_stays() {
        let (services, clock, _docs) = docs_fixture();
        let made = note(&services, "x");
        let used = services.note_secret_add(&made.id, VALUE).unwrap();
        let unused = services.note_secret_add(&made.id, "other").unwrap();
        write(&services, &made.id, secrets::reference(&used));
        services.purge_deleted().unwrap();
        assert!(services.note_secret_value(&made.id, &unused).is_ok());
        clock.advance(jiff::SignedDuration::from_millis(KEEP_UNUSED_MS + 1));
        services.purge_deleted().unwrap();
        assert!(services.note_secret_value(&made.id, &unused).is_err());
        assert_eq!(services.note_secret_value(&made.id, &used).unwrap(), VALUE);
    }

    #[test]
    fn a_note_is_asked_about_once_and_not_when_that_is_off() {
        let (services, _, _docs) = docs_fixture();
        let made = note(&services, "x");
        assert!(services.secret_notice().unwrap());
        services.secret_notice_set(false).unwrap();
        assert!(!services.note_secret_ask(&made.id).unwrap());
        services.secret_notice_set(true).unwrap();
        assert!(services.note_secret_ask(&made.id).unwrap());
        assert!(!services.note_secret_ask(&made.id).unwrap());
    }

    /// The files of `dir` that hold `VALUE`, and how often.
    fn holding(dir: &Path) -> Vec<(PathBuf, usize)> {
        let mut found = Vec::new();
        for entry in std::fs::read_dir(dir).unwrap().map(Result::unwrap) {
            let path = entry.path();
            if path.is_dir() {
                found.extend(holding(&path));
                continue;
            }
            let bytes = std::fs::read(&path).unwrap();
            let count = bytes
                .windows(VALUE.len())
                .filter(|window| *window == VALUE.as_bytes())
                .count();
            if count > 0 {
                found.push((path, count));
            }
        }
        found
    }

    #[test]
    fn nothing_on_disk_holds_it_and_old_backups_go_when_asked() {
        let dir = std::env::temp_dir().join(format!("pewit-secret-disk-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let services = Services::new(
            db::open(&dir, 1).unwrap(),
            Arc::new(SystemClock),
            Arc::new(UuidV7),
            DocFiles::new(dir.join("Docs")),
        )
        .with_enclave(Arc::new(Chip::default()));
        let made = note(&services, &format!("password: {VALUE}"));
        // Written over a few times, as while typing.
        for n in 0..20 {
            write(&services, &made.id, format!("password: {VALUE} {n}"));
        }
        let old = dir.join(db::BACKUP_DIR).join("pewit-before-v7-20.sqlite3");
        std::fs::create_dir_all(dir.join(db::BACKUP_DIR)).unwrap();
        std::fs::write(&old, VALUE).unwrap();
        services.backup_daily(&dir, true).unwrap();

        let id = services.note_secret_add(&made.id, VALUE).unwrap();
        write(
            &services,
            &made.id,
            format!("password: {}", secrets::reference(&id)),
        );
        services.note_secret_settle(&made.id, &id, VALUE).unwrap();
        services.backups_replace(&dir).unwrap();

        // Not in the database, its write-ahead log, or the new backup: there it is sealed.
        assert_eq!(holding(&dir), []);
        assert_eq!(services.note_secret_value(&made.id, &id).unwrap(), VALUE);
        assert_eq!(holding(&dir), []);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
