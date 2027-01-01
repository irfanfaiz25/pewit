//! The use cases of the app: validate, apply the rules, and talk to the store.
//!
//! Commands call these; these call `domain` (pure rules) and `store` (SQL). Every public method
//! works in one transaction, takes the current time from the injected `Clock`, and returns the
//! changed item, so the UI never has to guess what was saved.

#[cfg(test)]
mod agent_daily;
#[cfg(test)]
mod agent_developers;
mod agent_findings;
mod agent_reminders;
mod agent_shares;
mod agent_todo_writes;
mod agent_tools;
mod agent_writes;
mod agents;
mod archive;
mod backup;
mod calendar;
mod checkins;
mod docs;
mod docs_sync;
pub mod finding_pictures;
pub mod finding_recordings;
mod finding_session;
mod finding_talk;
pub mod findings;
mod http;
#[cfg(test)]
mod journeys;
#[cfg(test)]
mod killtest;
mod note_outlet;
mod note_secrets;
mod notes;
mod now;
mod prayer;
mod prayer_http;
mod promote;
mod reminders;
#[cfg(test)]
mod scale;
mod search;
mod series;
mod settings;
mod share;
mod share_answers;
mod share_bundle;
mod share_findings;
mod share_http;
mod share_list;
mod spaces;
mod steps;
mod timer;
mod todo_edit;
mod todo_reminders;
mod todos;
mod trash;
mod usage;
mod vault;

use std::sync::{Arc, Mutex, PoisonError};

use rusqlite::{Connection, Transaction, TransactionBehavior};

use crate::domain::civil::{DateTime, format_date};
use crate::domain::clock::Clock;
use crate::domain::error::AppError;
use crate::store::db;
use crate::store::docfiles::DocFiles;
use crate::store::pictures::PictureFiles;
use crate::store::secrets;

pub trait IdGen: Send + Sync {
    fn new_id(&self) -> String;
}

/// UUID version 7: unique and sortable by creation time.
pub struct UuidV7;

impl IdGen for UuidV7 {
    fn new_id(&self) -> String {
        uuid::Uuid::now_v7().to_string()
    }
}

/// Facts about "now" for one operation, so a single call sees one consistent moment.
pub struct Moment {
    pub now_ms: i64,
    pub local: DateTime,
}

impl Moment {
    /// `YYYY-MM-DD` of the user's today.
    pub fn today(&self) -> String {
        format_date(self.local.date())
    }

    /// The local time without seconds, for a stable preview.
    pub fn local_minute(&self) -> DateTime {
        self.local
            .with()
            .second(0)
            .subsec_nanosecond(0)
            .build()
            .unwrap_or(self.local)
    }
}

pub struct Services {
    conn: Mutex<Connection>,
    clock: Arc<dyn Clock>,
    ids: Arc<dyn IdGen>,
    docs: DocFiles,
    /// The pictures of findings (D-156). A folder nobody uses until `with_pictures`.
    pictures: PictureFiles,
    /// How shared links reach the share service (D-078). Unreachable until `with_share_transport`.
    share: Arc<dyn share::ShareTransport>,
    /// Held while a link is being updated, so two updates of one link never overlap.
    share_push: Mutex<()>,
    /// How many times in a row the answers of developers could not be read (D-159). A restart starts over.
    answers_failed: std::sync::atomic::AtomicU32,
    /// Links agents asked for, waiting for the person (14E, D-097). In memory only: a restart denies them.
    approvals: Mutex<crate::domain::approval::Approvals>,
    /// Held while a link an agent asked for is being made, so one request never makes two links.
    approve_lock: Mutex<()>,
    /// Held while usage logs are read (17B), so two passes never read one file at once.
    usage_lock: Mutex<()>,
    /// What the last usage pass met, for the status line: a log macOS refused, and a pass running now.
    usage_denied: std::sync::atomic::AtomicBool,
    usage_reading: std::sync::atomic::AtomicBool,
    /// Where prayer times come from (D-168). Unreachable until `with_prayer_source`.
    prayer: Arc<dyn prayer::PrayerSource>,
    /// How their download is doing. In memory only: a restart starts over with what is not stored.
    prayer_run: Mutex<prayer::Run>,
    /// Where events are read (D-121). None until `with_calendar`.
    calendar: Arc<dyn CalendarSource>,
    /// Which day the calendar of macOS gives for Ramadan (D-213). None until `with_ramadan`.
    ramadan: Arc<dyn RamadanSource>,
    /// When the calendar was read for meetings over a prayer, and when to read it next (D-192). Nothing: now.
    meeting_look: Mutex<Option<prayer::Look>>,
    /// Seals secret text (D-210). Without an enclave until `with_enclave`.
    vault: vault::Vault,
}

pub use agent_writes::{AgentActivity, AgentChange};
pub use agents::{Agent, NewAgentToken};
pub use calendar::CalendarSource;
pub use prayer::{PrayerMeeting, PrayerNotice, PrayerQuestion, RamadanSource};
pub use prayer_http::MyQuran;
pub use share::ShareTransport;
pub use share_findings::{FindingsLink, FindingsOffer, StillShown};
pub use share_http::HttpTransport;
pub use vault::{Enclave, Opener, SealError};

impl Services {
    pub fn new(
        conn: Connection,
        clock: Arc<dyn Clock>,
        ids: Arc<dyn IdGen>,
        docs: DocFiles,
    ) -> Self {
        Self {
            conn: Mutex::new(conn),
            clock,
            ids,
            docs,
            pictures: PictureFiles::new(&std::env::temp_dir().join("pewit-no-pictures")),
            share: Arc::new(share::Unreachable),
            share_push: Mutex::new(()),
            answers_failed: std::sync::atomic::AtomicU32::new(0),
            approvals: Mutex::new(crate::domain::approval::Approvals::default()),
            approve_lock: Mutex::new(()),
            usage_lock: Mutex::new(()),
            usage_denied: std::sync::atomic::AtomicBool::new(false),
            usage_reading: std::sync::atomic::AtomicBool::new(false),
            prayer: Arc::new(prayer::Unreachable),
            prayer_run: Mutex::new(prayer::Run::default()),
            calendar: Arc::new(calendar::NoCalendar),
            ramadan: Arc::new(prayer::NoRamadan),
            meeting_look: Mutex::new(None),
            vault: vault::Vault::default(),
        }
    }

    /// Connects sharing to a service (the real one in the app, a fake in tests).
    pub fn with_share_transport(mut self, transport: Arc<dyn ShareTransport>) -> Self {
        self.share = transport;
        self
    }

    /// Connects the calendars of this Mac (EventKit in the app, a list in tests).
    pub fn with_calendar(mut self, source: Arc<dyn CalendarSource>) -> Self {
        self.calendar = source;
        self
    }

    /// Connects prayer times to their source (the real one in the app, a fake in tests).
    pub fn with_prayer_source(mut self, source: Arc<dyn prayer::PrayerSource>) -> Self {
        self.prayer = source;
        self
    }

    /// Connects the calendar that says when Ramadan is (that of macOS in the app, a fixed one in tests).
    pub fn with_ramadan(mut self, source: Arc<dyn RamadanSource>) -> Self {
        self.ramadan = source;
        self
    }

    /// Keeps the pictures of findings in the app's data folder.
    pub fn with_pictures(mut self, pictures: PictureFiles) -> Self {
        self.pictures = pictures;
        self
    }

    fn moment(&self) -> Moment {
        Moment {
            now_ms: self.clock.now_ms(),
            local: self.clock.local_now(),
        }
    }

    /// Runs read-only work. A poisoned lock only means another thread panicked; the connection
    /// itself is fine.
    fn read<T>(
        &self,
        work: impl FnOnce(&Connection, &Moment) -> Result<T, AppError>,
    ) -> Result<T, AppError> {
        let guard = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
        work(&guard, &self.moment())
    }

    /// Runs work in a transaction that is committed only when the work succeeds.
    fn write<T>(
        &self,
        work: impl FnOnce(&Transaction<'_>, &Moment, &dyn IdGen) -> Result<T, AppError>,
    ) -> Result<T, AppError> {
        let mut guard = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
        let transaction = guard.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let value = work(&transaction, &self.moment(), self.ids.as_ref())?;
        transaction.commit()?;
        Ok(value)
    }

    /// Like `write`, but the transaction is undone unless `commit` is set: the same work, with
    /// the same checks and the same answer, for a preview that must change nothing.
    fn attempt<T>(
        &self,
        commit: bool,
        work: impl FnOnce(&Transaction<'_>, &Moment, &dyn IdGen) -> Result<T, AppError>,
    ) -> Result<T, AppError> {
        let mut guard = self.conn.lock().unwrap_or_else(PoisonError::into_inner);
        let transaction = guard.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let value = work(&transaction, &self.moment(), self.ids.as_ref())?;
        if commit {
            transaction.commit()?;
        } else {
            transaction.rollback()?;
        }
        Ok(value)
    }

    /// Removes items deleted more than 30 days ago (and the files of deleted docs). Run once at
    /// startup.
    pub fn purge_deleted(&self) -> Result<usize, AppError> {
        self.write(|tx, moment, _| {
            let rows = db::purge_deleted(tx, moment.now_ms)?
                + secrets::sweep(tx, moment.now_ms - note_secrets::KEEP_UNUSED_MS)?;
            Ok(rows + self.docs_purge(tx, moment.now_ms)?)
        })
        .inspect(|_| self.findings_purge())
    }
}

#[cfg(test)]
pub mod testing {
    use std::sync::atomic::{AtomicU32, Ordering};

    use super::*;
    use crate::domain::clock::testing::FixedClock;

    /// "id-1", "id-2", ... so tests can name what they create.
    #[derive(Default)]
    pub struct SeqIds(AtomicU32);

    impl IdGen for SeqIds {
        fn new_id(&self) -> String {
            format!("id-{}", self.0.fetch_add(1, Ordering::SeqCst) + 1)
        }
    }

    /// Wednesday 16 December 2026, 10:00, an empty database, and the clock to move.
    pub fn fixture() -> (Services, Arc<FixedClock>) {
        let clock = Arc::new(FixedClock::at(DateTime::constant(
            2026, 12, 16, 10, 0, 0, 0,
        )));
        let conn = crate::store::db::open_in_memory().unwrap();
        // Todos and notes never touch this folder, so it is never created.
        let unused = std::env::temp_dir().join("pewit-docs-unused");
        let services = Services::new(
            conn,
            clock.clone(),
            Arc::new(SeqIds::default()),
            DocFiles::new(unused),
        )
        .with_enclave(Arc::new(vault::testing::Chip::default()));
        (services, clock)
    }

    /// Like `fixture`, with a real docs folder that is removed when the guard is dropped.
    pub fn docs_fixture() -> (
        Services,
        Arc<FixedClock>,
        crate::store::docfiles::testing::TempDocs,
    ) {
        let clock = Arc::new(FixedClock::at(DateTime::constant(
            2026, 12, 16, 10, 0, 0, 0,
        )));
        let temp = crate::store::docfiles::testing::TempDocs::new();
        let conn = crate::store::db::open_in_memory().unwrap();
        let services = Services::new(
            conn,
            clock.clone(),
            Arc::new(SeqIds::default()),
            temp.files.clone(),
        )
        .with_enclave(Arc::new(vault::testing::Chip::default()));
        (services, clock, temp)
    }
}
