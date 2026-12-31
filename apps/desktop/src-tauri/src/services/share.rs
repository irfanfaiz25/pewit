//! Sharing a doc, note or todo list as an end-to-end encrypted link (D-078).
//!
//! The flow of every operation: read what is needed (one short database lock), talk to the share service
//! with the lock released, then write the result in one transaction. Nothing waits on the network while
//! holding the database. The service only ever receives the encrypted blob and a delete token; the key and
//! the token stay in the `shares` table, and the key leaves only inside the link the person copies.
//!
//! Taking a link back (by hand, or because its item was deleted) is first recorded locally as `removing`, so
//! it is never lost: if the service cannot be reached, it is retried (`shares_flush`) at startup and after
//! the next change, until the service confirms.

use aes_gcm::aead::Generate;

use rusqlite::Connection;

use super::note_outlet::{Outlet, leaving};
use super::{Moment, Services};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::share::{
    self, Expiry, SYNC_MIN_GAP_MS, Share, ShareKind, ShareState, Stored, SyncIssue, SyncState,
    build_link, default_host, is_valid_id, is_valid_token, state_of, sync_state,
};
use crate::domain::share_crypto::{self, ShareCryptoError};
use crate::domain::share_list::ListError;
use crate::store::shares::{self as store, ShareRow};

/// The setting that turns sharing off. On until the person turns it off.
const ENABLED: &str = "share_enabled";

/// What the service gave back for a new share.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Created {
    pub id: String,
    pub delete_token: String,
    pub expires_at: i64,
}

/// Why a call to the service did not succeed, in the terms the rest of Pewit needs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TransportError {
    /// No connection, or no answer in time. Worth retrying later.
    Offline,
    /// The service is busy or failing (too many requests, a 5xx). Worth retrying later.
    Busy,
    /// The service says there is no such share (it ended, or was taken back).
    Gone,
    /// The service refused for good (a 4xx that will not change): too large, a token it does not know.
    Refused,
}

impl TransportError {
    /// Whether trying the same thing again later can work.
    fn can_retry(self) -> bool {
        matches!(self, Self::Offline | Self::Busy)
    }

    fn for_the_person(self) -> AppError {
        match self {
            Self::Offline => AppError::Offline,
            Self::Busy | Self::Gone | Self::Refused => AppError::Service,
        }
    }
}

/// What an update can change besides the text. The default changes nothing else.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Terms<'a> {
    /// Whether readers may answer (D-157): the hash of the mark token, or [`NO_ANSWERS`].
    pub mark: Option<&'a str>,
    /// Keep the link for this many days from now, never shorter than it is.
    pub days: Option<u32>,
}

/// The value of [`Terms::mark`] that turns answers off.
pub const NO_ANSWERS: &str = "none";

/// The calls Pewit makes to the share service. The real one is `share_http::HttpTransport`; tests use a fake.
pub trait ShareTransport: Send + Sync {
    /// Stores a new blob for this many days. With the hash of a mark token, readers may answer (D-157).
    fn create(&self, blob: &[u8], days: u32, mark: Option<&str>)
    -> Result<Created, TransportError>;
    /// Replaces what a link holds. Returns its end when the service says it.
    fn update(
        &self,
        id: &str,
        token: &str,
        blob: &[u8],
        terms: Terms<'_>,
    ) -> Result<Option<i64>, TransportError>;
    /// Asks the service to keep a link for `days` more from now (never shorter than it already is), without
    /// touching what it holds. Returns the end the service now holds, in milliseconds.
    fn extend(&self, id: &str, token: &str, days: u32) -> Result<i64, TransportError>;
    fn delete(&self, id: &str, token: &str) -> Result<(), TransportError>;
    /// Stores an encrypted picture of a link, or replaces it. `Gone` means the link is.
    fn put_file(
        &self,
        id: &str,
        token: &str,
        file: &str,
        blob: &[u8],
    ) -> Result<(), TransportError>;
    /// Removes one. A picture that is not there is no error.
    fn delete_file(&self, id: &str, token: &str, file: &str) -> Result<(), TransportError>;
    /// What developers answered (D-157), or that nothing changed since `tag`. Asking needs no token.
    fn read_marks(&self, id: &str, tag: Option<&str>) -> Result<Marks, TransportError>;
    /// Removes the answer to one finding. One that is not there is no error.
    fn delete_mark(&self, id: &str, token: &str, key: &str) -> Result<(), TransportError>;
}

/// The answers of a link.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Marks {
    /// Those that were read with the tag that was sent.
    Same,
    Now {
        tag: Option<String>,
        list: Vec<Mark>,
    },
}

/// One answer as the service has it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mark {
    /// The finding, by its key in the list.
    pub key: String,
    /// Encrypted.
    pub blob: Vec<u8>,
    /// When it came in, by the clock of the service.
    pub at: i64,
    /// Changes with every answer.
    pub rev: String,
}

/// The transport of a `Services` that was given none: every call says there is no connection.
pub struct Unreachable;

impl ShareTransport for Unreachable {
    fn create(&self, _: &[u8], _: u32, _: Option<&str>) -> Result<Created, TransportError> {
        Err(TransportError::Offline)
    }
    fn update(
        &self,
        _: &str,
        _: &str,
        _: &[u8],
        _: Terms<'_>,
    ) -> Result<Option<i64>, TransportError> {
        Err(TransportError::Offline)
    }
    fn extend(&self, _: &str, _: &str, _: u32) -> Result<i64, TransportError> {
        Err(TransportError::Offline)
    }
    fn delete(&self, _: &str, _: &str) -> Result<(), TransportError> {
        Err(TransportError::Offline)
    }
    fn put_file(&self, _: &str, _: &str, _: &str, _: &[u8]) -> Result<(), TransportError> {
        Err(TransportError::Offline)
    }
    fn delete_file(&self, _: &str, _: &str, _: &str) -> Result<(), TransportError> {
        Err(TransportError::Offline)
    }
    fn read_marks(&self, _: &str, _: Option<&str>) -> Result<Marks, TransportError> {
        Err(TransportError::Offline)
    }
    fn delete_mark(&self, _: &str, _: &str, _: &str) -> Result<(), TransportError> {
        Err(TransportError::Offline)
    }
}

pub(super) fn random<const N: usize>() -> [u8; N] {
    <[u8; N]>::generate()
}

pub(super) fn crypto_error(error: ShareCryptoError) -> AppError {
    match error {
        ShareCryptoError::TooLarge => AppError::invalid(Field::Body, Reason::TooLong),
        other => AppError::storage(other),
    }
}

/// Why a list cannot become a link, as the person is told: no todos, too many, or too large.
pub(super) fn list_error(error: ListError) -> AppError {
    match error {
        ListError::Empty => AppError::invalid(Field::Link, Reason::Empty),
        ListError::TooMany => AppError::invalid(Field::Link, Reason::TooMany),
        ListError::Crypto(error) => crypto_error(error),
    }
}

/// Whether a payload was refused for being over the size limit (an automatic update then waits, D-089).
fn is_too_large(error: &AppError) -> bool {
    *error == AppError::invalid(Field::Body, Reason::TooLong)
}

/// The counts a link keeps of its members: (docs that travel with a doc, todos of a list).
fn member_counts(kind: ShareKind, members: &[String]) -> (u32, u32) {
    let count = members.len() as u32;
    match kind {
        ShareKind::Doc => (count, 0),
        ShareKind::Todos => (0, count),
        ShareKind::Note | ShareKind::Findings | ShareKind::Project => (0, 0),
    }
}

/// What a pass of `shares_sync` did.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct SyncReport {
    /// The links whose state may have changed, so the windows read them again.
    pub touched: Vec<String>,
    /// Something is still waiting: a link inside its minute, or no connection. Come back later.
    pub waiting: bool,
}

/// Why an update did not go through.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Failure {
    TooLarge,
    Unreachable,
    Refused,
    Other,
}

pub(super) struct UpdateFailed {
    pub error: AppError,
    pub why: Failure,
}

impl From<AppError> for UpdateFailed {
    fn from(error: AppError) -> Self {
        Self {
            error,
            why: Failure::Other,
        }
    }
}

impl From<TransportError> for UpdateFailed {
    fn from(error: TransportError) -> Self {
        Self {
            why: match error {
                TransportError::Offline | TransportError::Busy => Failure::Unreachable,
                TransportError::Refused => Failure::Refused,
                TransportError::Gone => Failure::Other,
            },
            error: error.for_the_person(),
        }
    }
}

/// How an item differs from what its link shows.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct Drift {
    pub changed: bool,
    /// A picture in the link still shows what is covered now.
    pub uncovered: bool,
}

fn view(row: &ShareRow, now_ms: i64, changed: bool) -> Share {
    let drift = Drift {
        changed,
        uncovered: false,
    };
    view_of(row, now_ms, drift)
}

pub(super) fn view_of(row: &ShareRow, now_ms: i64, drift: Drift) -> Share {
    let Drift { changed, uncovered } = drift;
    let held = row.is_held();
    let changed = changed || held;
    Share {
        id: row.id.clone(),
        kind: row.kind,
        item_id: row.item_id.clone(),
        title: row.title.clone(),
        expires_at: row.expires_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
        state: state_of(row.stored, row.expires_at, now_ms),
        changed,
        docs: row.docs,
        items: row.items,
        auto_sync: row.auto_sync,
        sync: if state_of(row.stored, row.expires_at, now_ms) == ShareState::Active {
            sync_state(row.auto_sync, row.sync_issue, changed)
        } else {
            SyncState::Off
        },
        answers: row.answers,
        writing: row.writing,
        until_done: row.until_done,
        waiting: row.pending && !held,
        uncovered,
    }
}

pub(super) fn existing(conn: &Connection, id: &str) -> Result<ShareRow, AppError> {
    store::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Share))
}

/// A sealed copy of the item for a key: a fresh random nonce every time.
fn seal(key_b64: &str, payload: &[u8]) -> Result<Vec<u8>, AppError> {
    let key = share_crypto::from_base64url(key_b64).map_err(AppError::storage)?;
    share_crypto::seal(&key, &random::<{ share_crypto::NONCE_LENGTH }>(), payload)
        .map_err(crypto_error)
}

impl Services {
    /// Whether sharing is on. On until turned off in Settings; when off, Pewit makes no new link and updates
    /// none, but taking a link back always works.
    pub fn shares_enabled(&self) -> Result<bool, AppError> {
        Ok(self.settings_get(ENABLED)?.as_deref() != Some("false"))
    }

    pub fn shares_set_enabled(&self, enabled: bool) -> Result<(), AppError> {
        self.settings_set(ENABLED, if enabled { "true" } else { "false" })
    }

    pub(super) fn require_sharing_on(&self) -> Result<(), AppError> {
        if self.shares_enabled()? {
            Ok(())
        } else {
            Err(AppError::invalid(Field::Link, Reason::Disabled))
        }
    }

    /// Every link, the newest first, with what state each is in. No secrets.
    pub fn shares_list(&self) -> Result<Vec<Share>, AppError> {
        let (rows, now_ms) = self.read(|conn, moment| Ok((store::list(conn)?, moment.now_ms)))?;
        Ok(rows
            .iter()
            .filter(|row| row.stored != Stored::Preparing)
            .map(|row| view_of(row, now_ms, self.drift(row, now_ms)))
            .collect())
    }

    fn drift(&self, row: &ShareRow, now_ms: i64) -> Drift {
        if row.kind.shows_findings() {
            // What cannot be read says nothing.
            return self.findings_drift(row, now_ms).unwrap_or_default();
        }
        Drift {
            changed: self.changed_since_shared(row, now_ms),
            uncovered: false,
        }
    }

    /// Whether the doc or note was edited after its link last showed it. A link made before the fingerprint
    /// existed, one that is not live, or an item that cannot be read says nothing (false).
    fn changed_since_shared(&self, row: &ShareRow, now_ms: i64) -> bool {
        if row.kind.shows_findings() {
            return self.drift(row, now_ms).changed;
        }
        let (Some(shown), ShareState::Active) = (
            row.shared_hash.as_deref(),
            state_of(row.stored, row.expires_at, now_ms),
        ) else {
            return false;
        };
        let Ok(members) = self.read(|conn, _| Ok(store::members(conn, row.kind, &row.id)?)) else {
            return false;
        };
        self.share_shown(row.kind, &row.item_id, &members)
            .is_ok_and(|now| now.hash != shown)
    }

    /// The title and the markdown of a live item, as they would be shared.
    pub(super) fn share_content(
        &self,
        kind: ShareKind,
        item_id: &str,
    ) -> Result<(String, String), AppError> {
        match kind {
            ShareKind::Doc => {
                let read = self.docs_read(item_id)?;
                Ok((read.doc.title, read.content))
            }
            ShareKind::Note => {
                let note = leaving(self.notes_get(item_id)?, Outlet::Link)
                    .ok_or_else(|| AppError::invalid(Field::Link, Reason::Private))?;
                Ok((share::note_title(&note.title, &note.body), note.body))
            }
            // A list has no markdown; it is built from its todos or findings.
            ShareKind::Todos | ShareKind::Findings | ShareKind::Project => {
                Err(AppError::invalid(Field::Link, Reason::Invalid))
            }
        }
    }

    /// Makes a link for a doc or note on its own (`share_create_with` without other docs), which ends after
    /// `expires_in_days` (1, 7 or 30). The app always goes through `share_create_with`; this is the short form for
    /// tests.
    #[cfg(test)]
    pub fn share_create(
        &self,
        kind: ShareKind,
        item_id: &str,
        expires_in_days: u32,
    ) -> Result<Share, AppError> {
        self.share_create_with(kind, item_id, expires_in_days, &[])
    }

    /// As `share_create`, and the docs in `include` (found by `share_bundle_candidates`) travel with a doc: one
    /// link, one key, one end for all of them (13D).
    pub fn share_create_with(
        &self,
        kind: ShareKind,
        item_id: &str,
        expires_in_days: u32,
        include: &[String],
    ) -> Result<Share, AppError> {
        let expiry = Expiry::from_days(expires_in_days)
            .ok_or_else(|| AppError::invalid(Field::Expiry, Reason::Invalid))?;
        if kind.shows_findings() {
            // Those have pictures to send first: `share_findings_create`.
            return Err(AppError::invalid(Field::Link, Reason::Invalid));
        }
        self.require_sharing_on()?;
        let has_live_link = self.read(|conn, moment| {
            Ok(store::active_for_item(conn, kind, item_id)?
                .is_some_and(|row| row.expires_at > moment.now_ms))
        })?;
        if has_live_link {
            return Err(AppError::invalid(Field::Link, Reason::AlreadyShared));
        }
        let members = self.share_members_for(kind, item_id, include)?;
        let shown = self.share_shown(kind, item_id, &members)?;
        let members = shown.members.clone();
        let (docs, items) = member_counts(kind, &members);
        let now_ms = self.moment().now_ms;
        let payload = shown.payload(kind, now_ms)?;
        let key = share_crypto::to_base64url(&random::<{ share_crypto::KEY_LENGTH }>());
        let blob = seal(&key, &payload)?;

        let created = self
            .share
            .create(&blob, expiry.days(), None)
            .map_err(TransportError::for_the_person)?;
        if !is_valid_id(&created.id) || !is_valid_token(&created.delete_token) {
            // An answer this app does not understand: nothing is trusted, and nothing is kept.
            return Err(AppError::Service);
        }
        let row = ShareRow {
            id: created.id,
            kind,
            item_id: item_id.to_owned(),
            title: shown.title,
            key,
            delete_token: created.delete_token,
            expires_at: created.expires_at,
            created_at: now_ms,
            updated_at: now_ms,
            stored: Stored::Active,
            shared_hash: Some(shown.hash),
            auto_sync: false,
            sync_issue: None,
            docs,
            items,
            answers: false,
            writing: false,
            until_done: false,
            pending: false,
        };
        let saved = self.write(|tx, _, _| {
            // Checked again inside the transaction: another call may have made a link meanwhile. A link
            // that has ended is already gone from the service, so it makes room for a new one.
            if let Some(old) = store::active_for_item(tx, kind, item_id)? {
                if old.expires_at > now_ms {
                    return Err(AppError::invalid(Field::Link, Reason::AlreadyShared));
                }
                store::delete(tx, &old.id)?;
            }
            // The note may have been made private while the link was on its way.
            if kind == ShareKind::Note
                && leaving(super::notes::existing(tx, item_id)?, Outlet::Link).is_none()
            {
                return Err(AppError::invalid(Field::Link, Reason::Private));
            }
            store::insert(tx, &row)?;
            store::set_members(tx, kind, &row.id, &members)?;
            Ok(())
        });
        match saved {
            Ok(()) => Ok(view(&row, now_ms, false)),
            Err(error) => {
                // The link exists on the service but Pewit cannot remember it: take it back at once.
                let _ = self.share.delete(&row.id, &row.delete_token);
                Err(error)
            }
        }
    }

    /// The exact text a new link of this item would carry (the payload, before it is encrypted), for the preview
    /// in the Share dialog (13G). Nothing is encrypted, stored or sent, so it works offline and with sharing off.
    /// Over the size limit it is the same error as creating the link would be.
    pub fn share_preview(
        &self,
        kind: ShareKind,
        item_id: &str,
        include: &[String],
    ) -> Result<String, AppError> {
        if kind.shows_findings() {
            return self.share_findings_preview(kind, item_id);
        }
        let members = self.share_members_for(kind, item_id, include)?;
        let shown = self.share_shown(kind, item_id, &members)?;
        let bytes = shown.payload(kind, self.moment().now_ms)?;
        String::from_utf8(bytes).map_err(AppError::storage)
    }

    /// Replaces the content of a live link with the item as it is now. The link, the key and the end date stay.
    pub fn share_update(&self, id: &str) -> Result<Share, AppError> {
        self.require_sharing_on()?;
        self.push_update(id).map_err(|failed| failed.error)
    }

    /// Puts the item as it is now behind a live link. One at a time, so a manual update and an automatic one
    /// can never leave the service with an older text than the fingerprint says.
    fn push_update(&self, id: &str) -> Result<Share, UpdateFailed> {
        let _one_at_a_time = self.share_lock();
        let (row, now_ms) = self.read(|conn, moment| Ok((existing(conn, id)?, moment.now_ms)))?;
        match state_of(row.stored, row.expires_at, now_ms) {
            ShareState::Removing => return Err(AppError::not_found(Entity::Share).into()),
            ShareState::Expired => {
                return Err(AppError::invalid(Field::Expiry, Reason::Expired).into());
            }
            ShareState::Active => {}
        }
        if row.kind.shows_findings() {
            return self.findings_update(&row, now_ms);
        }
        let members = self.read(|conn, _| Ok(store::members(conn, row.kind, &row.id)?))?;
        let shown = self.share_shown(row.kind, &row.item_id, &members)?;
        // A doc or todo that can no longer be read has left the link; the rest keep their order.
        let members = shown.members.clone();
        let (docs, items) = member_counts(row.kind, &members);
        let (title, shared_hash) = (shown.title.clone(), shown.hash.clone());
        let payload = shown
            .payload(row.kind, now_ms)
            .map_err(|error| UpdateFailed {
                why: if is_too_large(&error) {
                    Failure::TooLarge
                } else {
                    Failure::Other
                },
                error,
            })?;
        let blob = seal(&row.key, &payload)?;

        match self
            .share
            .update(&row.id, &row.delete_token, &blob, Terms::default())
        {
            Ok(_) => {}
            Err(TransportError::Gone) => {
                // It ended or was taken back elsewhere: forget it here too.
                self.write(|tx, _, _| Ok(store::delete(tx, &row.id)?))?;
                return Err(AppError::not_found(Entity::Share).into());
            }
            Err(error) => return Err(error.into()),
        }
        Ok(self.write(|tx, _, _| {
            if !store::set_updated(tx, &row.id, &title, now_ms, &shared_hash)? {
                return Err(AppError::not_found(Entity::Share));
            }
            store::set_members(tx, row.kind, &row.id, &members)?;
            Ok(view(
                &ShareRow {
                    title: title.clone(),
                    updated_at: now_ms,
                    shared_hash: Some(shared_hash.clone()),
                    sync_issue: None,
                    docs,
                    items,
                    ..row.clone()
                },
                now_ms,
                false,
            ))
        })?)
    }

    /// Turns "Update automatically when I save" on or off for a live link. Off until the person turns it on.
    /// Turning it on brings the link up to date at the next pass if the item has changed.
    pub fn share_set_auto_sync(&self, id: &str, on: bool) -> Result<Share, AppError> {
        self.require_sharing_on()?;
        let (row, now_ms) = self.read(|conn, moment| Ok((existing(conn, id)?, moment.now_ms)))?;
        match state_of(row.stored, row.expires_at, now_ms) {
            ShareState::Removing => return Err(AppError::not_found(Entity::Share)),
            ShareState::Expired => return Err(AppError::invalid(Field::Expiry, Reason::Expired)),
            ShareState::Active => {}
        }
        let drift = self.drift(&row, now_ms);
        self.write(|tx, _, _| {
            if !store::set_auto_sync(tx, &row.id, on)? {
                return Err(AppError::not_found(Entity::Share));
            }
            Ok(view_of(
                &ShareRow {
                    auto_sync: on,
                    sync_issue: None,
                    ..row.clone()
                },
                now_ms,
                drift,
            ))
        })
    }

    /// One pass of keeping links in sync: every live link that updates itself and whose item changed is updated,
    /// at most once a minute each. It makes no request when nothing changed, stops at the first sign the service
    /// is out of reach, switches off a link that has ended, and records why one could not be updated. Returns
    /// whether something is still waiting (a link inside its minute, or no connection), so the caller comes back.
    pub fn shares_sync(&self) -> Result<SyncReport, AppError> {
        let mut report = SyncReport::default();
        if !self.shares_enabled()? {
            return Ok(report);
        }
        let (rows, now_ms) =
            self.read(|conn, moment| Ok((store::auto_synced(conn)?, moment.now_ms)))?;
        for row in &rows {
            if state_of(row.stored, row.expires_at, now_ms) == ShareState::Expired {
                self.write(|tx, _, _| Ok(store::set_auto_sync(tx, &row.id, false)?))?;
                report.touched.push(row.id.clone());
                continue;
            }
            if !self.changed_since_shared(row, now_ms) {
                if row.sync_issue.is_some() {
                    self.write(|tx, _, _| Ok(store::set_sync_issue(tx, &row.id, None)?))?;
                    report.touched.push(row.id.clone());
                }
                continue;
            }
            if row.updated_at + SYNC_MIN_GAP_MS > now_ms {
                report.waiting = true;
                continue;
            }
            match self.push_update(&row.id) {
                Ok(_) => {}
                Err(UpdateFailed { why, .. }) => {
                    let issue = match why {
                        Failure::TooLarge => Some(SyncIssue::TooLarge),
                        Failure::Unreachable => Some(SyncIssue::Offline),
                        Failure::Refused => Some(SyncIssue::Refused),
                        // The item is gone or the link was taken back meanwhile: nothing to record.
                        Failure::Other => None,
                    };
                    if let Some(issue) = issue {
                        self.write(|tx, _, _| {
                            Ok(store::set_sync_issue(tx, &row.id, Some(issue))?)
                        })?;
                    }
                    if issue == Some(SyncIssue::Offline) {
                        report.waiting = true;
                        report.touched.push(row.id.clone());
                        break;
                    }
                }
            }
            report.touched.push(row.id.clone());
        }
        Ok(report)
    }

    /// Keeps a link for 1, 7 or 30 more days from now. The end never moves earlier, and the address, the key and
    /// what the link shows stay as they are: unlike an update, nothing is published.
    pub fn share_extend(&self, id: &str, days: u32) -> Result<Share, AppError> {
        let expiry = Expiry::from_days(days)
            .ok_or_else(|| AppError::invalid(Field::Expiry, Reason::Invalid))?;
        self.require_sharing_on()?;
        // An update on its way would write the end it read before this one back.
        let _one_at_a_time = self.share_lock();
        let (row, now_ms) = self.read(|conn, moment| Ok((existing(conn, id)?, moment.now_ms)))?;
        match state_of(row.stored, row.expires_at, now_ms) {
            ShareState::Removing => return Err(AppError::not_found(Entity::Share)),
            ShareState::Expired => return Err(AppError::invalid(Field::Expiry, Reason::Expired)),
            ShareState::Active => {}
        }
        let drift = self.drift(&row, now_ms);
        let held = match self.share.extend(&row.id, &row.delete_token, expiry.days()) {
            Ok(held) => held,
            Err(TransportError::Gone) => {
                self.write(|tx, _, _| Ok(store::delete(tx, &row.id)?))?;
                return Err(AppError::not_found(Entity::Share));
            }
            Err(error) => return Err(error.for_the_person()),
        };
        self.write(|tx, _, _| {
            if !store::set_expires_at(tx, &row.id, held)? {
                return Err(AppError::not_found(Entity::Share));
            }
            Ok(view_of(
                &ShareRow {
                    expires_at: held,
                    ..row.clone()
                },
                now_ms,
                drift,
            ))
        })
    }

    /// Takes a link back. It is recorded at once; if the service cannot be reached it is retried later, and the
    /// link shows as "removing" until then. Taking back a link that is already gone is not an error.
    pub fn share_revoke(&self, id: &str) -> Result<(), AppError> {
        let row = self.write(|tx, moment, _| {
            let Some(row) = store::get(tx, id)? else {
                return Ok(None);
            };
            store::set_removing(tx, id, moment.now_ms)?;
            Ok(Some(row))
        })?;
        if let Some(row) = row {
            self.take_back(&row)?;
        }
        Ok(())
    }

    /// Tells the service to delete one link and, once it has, forgets the row. Returns whether the row is gone.
    pub(super) fn take_back(&self, row: &ShareRow) -> Result<bool, AppError> {
        match self.share.delete(&row.id, &row.delete_token) {
            Ok(()) => {}
            // Nothing there to take back, or a token the service will never accept: nothing more can be done.
            Err(error) if !error.can_retry() => {}
            Err(_) => return Ok(false),
        }
        self.write(|tx, _, _| Ok(store::delete(tx, &row.id)?))?;
        Ok(true)
    }

    /// Ends every link of an item on the service, now: for one that no link may show any more (D-199). Unlike `share_revoke`
    /// it never leaves that for later: a link the service could not end stays as it was, and the error says why.
    pub(super) fn shares_end_item(&self, kind: ShareKind, item_id: &str) -> Result<(), AppError> {
        let rows = self.read(|conn, _| Ok(store::list(conn)?))?;
        for row in rows
            .iter()
            .filter(|row| row.kind == kind && row.item_id == item_id)
        {
            match self.share.delete(&row.id, &row.delete_token) {
                Err(error) if error.can_retry() => return Err(error.for_the_person()),
                _ => self.write(|tx, _, _| Ok(store::delete(tx, &row.id)?))?,
            };
        }
        Ok(())
    }

    /// Retries the take-backs the service has not confirmed, and drops links that ended long ago. Stops at the
    /// first sign the service is out of reach. Returns how many take-backs are still waiting.
    pub fn shares_flush(&self) -> Result<usize, AppError> {
        // A link still being prepared was interrupted, unless one is being made right now: then the lock is held.
        if let Ok(_none_is_made) = self.share_push.try_lock() {
            self.write(|tx, moment, _| Ok(store::set_interrupted_removing(tx, moment.now_ms)?))?;
        }
        self.write(|tx, moment, _| Ok(store::delete_forgotten(tx, moment.now_ms)?))?;
        let waiting = self.read(|conn, _| Ok(store::removing(conn)?))?;
        let total = waiting.len();
        let mut done = 0;
        for row in &waiting {
            if !self.take_back(row)? {
                break;
            }
            done += 1;
        }
        Ok(total - done)
    }

    /// The link to copy, for a live share.
    pub fn share_link(&self, id: &str) -> Result<String, AppError> {
        self.read(|conn, moment| {
            let row = existing(conn, id)?;
            match state_of(row.stored, row.expires_at, moment.now_ms) {
                ShareState::Active => Ok(build_link(default_host(), &row.id, &row.key)),
                ShareState::Expired => Err(AppError::invalid(Field::Expiry, Reason::Expired)),
                ShareState::Removing => Err(AppError::not_found(Entity::Share)),
            }
        })
    }

    /// The QR code of the link of a live share, to open it on a phone. It holds the key, like the link itself.
    pub fn share_qr(&self, id: &str) -> Result<share::ShareQr, AppError> {
        share::qr_of(&self.share_link(id)?).ok_or(AppError::Service)
    }

    /// The link with the title in front, for a chat: `Plan: https://…`. Same rules as `share_link`.
    pub fn share_link_text(&self, id: &str) -> Result<String, AppError> {
        let link = self.share_link(id)?;
        let title = self.read(|conn, _| Ok(existing(conn, id)?.title))?;
        Ok(share::link_with_title(&title, &link))
    }

    /// A text with the link on a line of its own under it, for a chat. The page never holds a link, so it is put in here.
    pub fn share_text_with_link(&self, id: &str, text: &str) -> Result<String, AppError> {
        Ok(format!("{}\n\n{}", text.trim_end(), self.share_link(id)?))
    }

    /// Called by the delete of a doc or note, inside its transaction: its live links start being taken back.
    pub(super) fn shares_take_back_item(
        &self,
        tx: &Connection,
        moment: &Moment,
        kind: ShareKind,
        item_id: &str,
    ) -> Result<(), AppError> {
        store::set_item_removing(tx, kind, item_id, moment.now_ms)?;
        Ok(())
    }
}

/// Shared with the other test modules that need a service with a fake share service behind it.
#[cfg(test)]
pub mod testing {
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicI64, Ordering};
    use std::sync::{Arc, Mutex};

    use super::*;

    /// A share service in memory: what it stores, whether it can be reached, and what was asked of it.
    pub struct FakeService {
        pub now_ms: AtomicI64,
        state: Mutex<State>,
    }

    #[derive(Default)]
    struct State {
        online: bool,
        next: u8,
        /// id -> (delete token, blob, expiry)
        stored: HashMap<String, (String, Vec<u8>, i64)>,
        /// (link, file) -> blob
        files: HashMap<(String, String), Vec<u8>>,
        /// link -> the hash of its mark token, while it takes answers
        marks: HashMap<String, String>,
        /// (link, finding key) -> the answer
        answers: HashMap<(String, String), Mark>,
        /// Counts answers, for their versions.
        answered: u64,
        calls: Vec<String>,
        /// Fails call number n from now (0 is the next one); with `true` the service does the work and its answer is lost.
        fail_at: Option<(usize, bool)>,
        lose_answer: bool,
        /// Answer the next call with this instead.
        fail_next: Option<TransportError>,
    }

    impl FakeService {
        pub fn new(now_ms: i64) -> Arc<Self> {
            Arc::new(Self {
                now_ms: AtomicI64::new(now_ms),
                state: Mutex::new(State {
                    online: true,
                    next: 1,
                    ..State::default()
                }),
            })
        }

        fn state(&self) -> std::sync::MutexGuard<'_, State> {
            self.state
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
        }

        pub fn set_online(&self, online: bool) {
            self.state().online = online;
        }

        pub fn fail_next(&self, error: TransportError) {
            self.state().fail_next = Some(error);
        }

        pub fn fail_at(&self, call: usize, answer_lost: bool) {
            self.state().fail_at = Some((call, answer_lost));
        }

        /// Whether the call set to fail has not come yet; it is taken away.
        pub fn never_failed(&self) -> bool {
            self.state().fail_at.take().is_some()
        }

        pub fn forget_calls(&self) {
            self.state().calls.clear();
        }

        /// The names of the pictures a link has, in order.
        pub fn file_ids(&self, id: &str) -> Vec<String> {
            let state = self.state();
            let mut names: Vec<String> = state
                .files
                .keys()
                .filter(|(link, _)| link == id)
                .map(|(_, file)| file.clone())
                .collect();
            names.sort();
            names
        }

        pub fn file(&self, id: &str, file: &str) -> Option<Vec<u8>> {
            let key = (id.to_owned(), file.to_owned());
            self.state().files.get(&key).cloned()
        }

        pub fn mark_hash(&self, id: &str) -> Option<String> {
            self.state().marks.get(id).cloned()
        }

        /// A developer answers on the page. `plain` is encrypted the way the page does it.
        pub fn answer(&self, id: &str, link_key: &[u8], key: &str, plain: &str) -> String {
            let aad = crate::domain::share_findings::answer_aad(id, key);
            let blob =
                share_crypto::seal_as(link_key, &random::<12>(), plain.as_bytes(), &aad).unwrap();
            self.answer_raw(id, key, blob)
        }

        /// The same with anything in it. Returns its version.
        pub fn answer_raw(&self, id: &str, key: &str, blob: Vec<u8>) -> String {
            let at = self.now_ms.load(Ordering::SeqCst);
            let mut state = self.state();
            state.answered += 1;
            let rev = format!("{:032x}", state.answered);
            let mark = Mark {
                key: key.into(),
                blob,
                at,
                rev: rev.clone(),
            };
            state.answers.insert((id.into(), key.into()), mark);
            rev
        }

        /// The findings of a link that have an answer, by key.
        pub fn answered_keys(&self, id: &str) -> Vec<String> {
            let mut keys: Vec<String> =
                self.marks_of(id).into_iter().map(|mark| mark.key).collect();
            keys.sort();
            keys
        }

        fn marks_of(&self, id: &str) -> Vec<Mark> {
            marks_in(&self.state(), id)
        }

        pub fn ends(&self, id: &str) -> Option<i64> {
            self.state().stored.get(id).map(|entry| entry.2)
        }

        pub fn stored_ids(&self) -> Vec<String> {
            let mut ids: Vec<String> = self.state().stored.keys().cloned().collect();
            ids.sort();
            ids
        }

        pub fn blob(&self, id: &str) -> Option<Vec<u8>> {
            self.state().stored.get(id).map(|entry| entry.1.clone())
        }

        pub fn calls(&self) -> Vec<String> {
            self.state().calls.clone()
        }

        /// Makes the service forget a share, as if it had ended there.
        pub fn forget(&self, id: &str) {
            self.state().stored.remove(id);
        }

        fn enter(&self, call: &str) -> Result<std::sync::MutexGuard<'_, State>, TransportError> {
            let mut state = self.state();
            state.calls.push(call.to_owned());
            if let Some(error) = state.fail_next.take() {
                return Err(error);
            }
            if let Some((left, answer_lost)) = state.fail_at {
                if left > 0 {
                    state.fail_at = Some((left - 1, answer_lost));
                } else {
                    state.fail_at = None;
                    if !answer_lost {
                        return Err(TransportError::Offline);
                    }
                    state.lose_answer = true;
                }
            }
            if state.online {
                Ok(state)
            } else {
                Err(TransportError::Offline)
            }
        }
    }

    fn marks_in(state: &State, id: &str) -> Vec<Mark> {
        let mut list: Vec<Mark> = state
            .answers
            .iter()
            .filter(|((link, _), _)| link == id)
            .map(|(_, mark)| mark.clone())
            .collect();
        list.sort_by(|a, b| a.key.cmp(&b.key));
        list
    }

    /// The answer of a call that did its work, unless it is to be lost.
    fn answer<T>(
        state: &mut std::sync::MutexGuard<'_, State>,
        value: T,
    ) -> Result<T, TransportError> {
        if std::mem::take(&mut state.lose_answer) {
            return Err(TransportError::Offline);
        }
        Ok(value)
    }

    impl ShareTransport for FakeService {
        fn create(
            &self,
            blob: &[u8],
            days: u32,
            mark: Option<&str>,
        ) -> Result<Created, TransportError> {
            let mut state = self.enter("create")?;
            let n = state.next;
            state.next += 1;
            let id = share_crypto::to_base64url(&[n; 16]);
            let delete_token = share_crypto::to_base64url(&[n; 32]);
            let expires_at = self.now_ms.load(Ordering::SeqCst) + i64::from(days) * share::DAY_MS;
            state.stored.insert(
                id.clone(),
                (delete_token.clone(), blob.to_vec(), expires_at),
            );
            if let Some(hash) = mark {
                state.marks.insert(id.clone(), hash.to_owned());
            }
            answer(
                &mut state,
                Created {
                    id,
                    delete_token,
                    expires_at,
                },
            )
        }

        fn update(
            &self,
            id: &str,
            token: &str,
            blob: &[u8],
            terms: Terms<'_>,
        ) -> Result<Option<i64>, TransportError> {
            let mut state = self.enter("update")?;
            let now = self.now_ms.load(Ordering::SeqCst);
            let ends = {
                let entry = state.stored.get_mut(id).ok_or(TransportError::Gone)?;
                if entry.0 != token {
                    return Err(TransportError::Refused);
                }
                entry.1 = blob.to_vec();
                if let Some(days) = terms.days {
                    entry.2 = entry.2.max(now + i64::from(days) * share::DAY_MS);
                }
                entry.2
            };
            match terms.mark {
                None => {}
                Some(NO_ANSWERS) => {
                    state.marks.remove(id);
                }
                Some(hash) => {
                    state.marks.insert(id.to_owned(), hash.to_owned());
                }
            }
            answer(&mut state, Some(ends))
        }

        fn extend(&self, id: &str, token: &str, days: u32) -> Result<i64, TransportError> {
            let mut state = self.enter("extend")?;
            let now = self.now_ms.load(Ordering::SeqCst);
            let entry = state.stored.get_mut(id).ok_or(TransportError::Gone)?;
            if entry.0 != token {
                return Err(TransportError::Refused);
            }
            entry.2 = entry.2.max(now + i64::from(days) * share::DAY_MS);
            let ends = entry.2;
            answer(&mut state, ends)
        }

        fn delete(&self, id: &str, token: &str) -> Result<(), TransportError> {
            let mut state = self.enter("delete")?;
            if state.stored.get(id).is_some_and(|entry| entry.0 != token) {
                return Err(TransportError::Refused);
            }
            state.stored.remove(id);
            state.files.retain(|(link, _), _| link != id);
            state.answers.retain(|(link, _), _| link != id);
            state.marks.remove(id);
            answer(&mut state, ())
        }

        fn put_file(
            &self,
            id: &str,
            token: &str,
            file: &str,
            blob: &[u8],
        ) -> Result<(), TransportError> {
            let mut state = self.enter("put_file")?;
            let entry = state.stored.get(id).ok_or(TransportError::Gone)?;
            let key = (id.to_owned(), file.to_owned());
            let full = state.files.keys().filter(|(link, _)| link == id).count()
                >= crate::domain::share_findings::MAX_PICTURES;
            if entry.0 != token || (full && !state.files.contains_key(&key)) {
                return Err(TransportError::Refused);
            }
            state.files.insert(key, blob.to_vec());
            answer(&mut state, ())
        }

        fn delete_file(&self, id: &str, token: &str, file: &str) -> Result<(), TransportError> {
            let mut state = self.enter("delete_file")?;
            if state.stored.get(id).is_some_and(|entry| entry.0 != token) {
                return Err(TransportError::Refused);
            }
            state.files.remove(&(id.to_owned(), file.to_owned()));
            answer(&mut state, ())
        }

        fn read_marks(&self, id: &str, tag: Option<&str>) -> Result<Marks, TransportError> {
            let mut state = self.enter("read_marks")?;
            if !state.stored.contains_key(id) {
                return Err(TransportError::Gone);
            }
            let list = marks_in(&state, id);
            let revs: Vec<String> = list
                .iter()
                .map(|mark| format!("{}{}", mark.key, mark.rev))
                .collect();
            let now = format!("\"{}\"", revs.join(","));
            let found = if tag == Some(now.as_str()) {
                state.calls.push("(same)".into());
                Marks::Same
            } else {
                Marks::Now {
                    tag: Some(now),
                    list,
                }
            };
            answer(&mut state, found)
        }

        fn delete_mark(&self, id: &str, token: &str, key: &str) -> Result<(), TransportError> {
            let mut state = self.enter("delete_mark")?;
            let entry = state.stored.get(id).ok_or(TransportError::Gone)?;
            if entry.0 != token {
                return Err(TransportError::Refused);
            }
            state.answers.remove(&(id.to_owned(), key.to_owned()));
            answer(&mut state, ())
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use jiff::SignedDuration;

    use super::testing::FakeService;
    use super::*;
    use crate::domain::clock::testing::FixedClock;
    use crate::domain::model::{NewDoc, NewNote, NewSpace};
    use crate::domain::share::{DAY_MS, ENDED_KEPT_MS, parse_link};
    use crate::services::testing::docs_fixture;
    use crate::store::docfiles::testing::TempDocs;

    struct Setup {
        services: Services,
        service: Arc<FakeService>,
        clock: Arc<FixedClock>,
        space: String,
        _docs: TempDocs,
    }

    fn setup() -> Setup {
        let (services, clock, docs) = docs_fixture();
        let service = FakeService::new(clock.now_ms_for_test());
        let services = services.with_share_transport(service.clone());
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap()
            .id;
        Setup {
            services,
            service,
            clock,
            space,
            _docs: docs,
        }
    }

    impl Setup {
        fn doc(&self, title: &str, content: &str) -> String {
            self.services
                .docs_create(NewDoc {
                    space_id: self.space.clone(),
                    title: title.into(),
                    content: Some(content.into()),
                })
                .unwrap()
                .id
        }

        fn note(&self, title: &str, body: &str) -> String {
            self.services
                .notes_create(NewNote {
                    space_id: self.space.clone(),
                    title: Some(title.into()),
                    body: Some(body.into()),
                })
                .unwrap()
                .id
        }

        fn rows(&self) -> Vec<ShareRow> {
            self.services
                .read(|conn, _| Ok(store::list(conn)?))
                .unwrap()
        }

        /// What the viewer would read: the link's key opens the blob the service holds.
        fn opened(&self, share: &Share) -> serde_json::Value {
            let link = self.services.share_link(&share.id).unwrap();
            let (id, key) = parse_link(&link).unwrap();
            let blob = self.service.blob(&id).unwrap();
            let plain =
                share_crypto::open(&share_crypto::from_base64url(&key).unwrap(), &blob).unwrap();
            serde_json::from_slice(&plain).unwrap()
        }
    }

    #[test]
    fn a_doc_becomes_a_link_whose_key_opens_what_the_service_holds() {
        let t = setup();
        let id = t.doc("Plan", "# Plan\n\nShip it.\n");
        let share = t.services.share_create(ShareKind::Doc, &id, 7).unwrap();

        assert_eq!(
            (share.kind, share.item_id.as_str(), share.title.as_str()),
            (ShareKind::Doc, id.as_str(), "Plan")
        );
        assert_eq!(share.state, ShareState::Active);
        assert_eq!(share.expires_at, t.clock.now_ms_for_test() + 7 * DAY_MS);
        let opened = t.opened(&share);
        assert_eq!(opened["v"], 1);
        assert_eq!(opened["kind"], "doc");
        assert_eq!(opened["title"], "Plan");
        assert_eq!(opened["markdown"], "# Plan\n\nShip it.\n");
        assert_eq!(opened["sharedAt"], t.clock.now_ms_for_test());
        // The service holds the ciphertext only: neither the text nor the title is in it.
        let blob = t.service.blob(&share.id).unwrap();
        assert!(!String::from_utf8_lossy(&blob).contains("Ship it"));
    }

    #[test]
    fn a_note_is_shared_with_its_first_line_as_the_title_when_it_has_none() {
        let t = setup();
        let id = t.note("", "## Groceries\nmilk");
        let share = t.services.share_create(ShareKind::Note, &id, 1).unwrap();
        assert_eq!(share.title, "Groceries");
        assert_eq!(t.opened(&share)["kind"], "note");
        assert_eq!(share.expires_at, t.clock.now_ms_for_test() + DAY_MS);
    }

    #[test]
    fn the_secrets_stay_in_the_database_and_never_reach_the_ui_type() {
        let t = setup();
        let id = t.note("n", "body");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        let row = t.rows().remove(0);
        let json = serde_json::to_string(&share).unwrap();
        assert!(!json.contains(&row.key) && !json.contains(&row.delete_token));
        assert!(share_crypto::from_base64url(&row.key).unwrap().len() == 32);
        let list = serde_json::to_string(&t.services.shares_list().unwrap()).unwrap();
        assert!(!list.contains(&row.key) && !list.contains(&row.delete_token));
    }

    #[test]
    fn every_link_has_its_own_key_and_every_update_its_own_nonce() {
        let t = setup();
        let a = t.note("a", "same");
        let b = t.note("b", "same");
        let one = t.services.share_create(ShareKind::Note, &a, 7).unwrap();
        let two = t.services.share_create(ShareKind::Note, &b, 7).unwrap();
        let rows = t.rows();
        assert_ne!(rows[0].key, rows[1].key);
        assert_ne!(t.service.blob(&one.id), t.service.blob(&two.id));

        let before = t.service.blob(&one.id).unwrap();
        t.services.share_update(&one.id).unwrap();
        let after = t.service.blob(&one.id).unwrap();
        // Same key and same text, but a new nonce: a nonce is never reused with a key.
        assert_ne!(before[1..13], after[1..13]);
    }

    #[test]
    fn only_the_three_expiries_are_accepted_and_nothing_is_sent_otherwise() {
        let t = setup();
        let id = t.note("n", "b");
        for days in [0, 2, 8, 31] {
            assert_eq!(
                t.services.share_create(ShareKind::Note, &id, days),
                Err(AppError::invalid(Field::Expiry, Reason::Invalid))
            );
        }
        assert!(t.service.calls().is_empty());
    }

    #[test]
    fn nothing_is_sent_when_sharing_is_off() {
        let t = setup();
        let id = t.note("n", "b");
        assert!(t.services.shares_enabled().unwrap());
        t.services.shares_set_enabled(false).unwrap();
        assert_eq!(
            t.services.share_create(ShareKind::Note, &id, 7),
            Err(AppError::invalid(Field::Link, Reason::Disabled))
        );
        assert!(t.service.calls().is_empty());
        t.services.shares_set_enabled(true).unwrap();
        assert!(t.services.share_create(ShareKind::Note, &id, 7).is_ok());
    }

    #[test]
    fn a_second_link_for_the_same_item_is_refused_until_the_first_is_taken_back() {
        let t = setup();
        let id = t.note("n", "b");
        let first = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        assert_eq!(
            t.services.share_create(ShareKind::Note, &id, 7),
            Err(AppError::invalid(Field::Link, Reason::AlreadyShared))
        );
        assert_eq!(t.service.stored_ids().len(), 1);
        t.services.share_revoke(&first.id).unwrap();
        assert!(t.services.share_create(ShareKind::Note, &id, 7).is_ok());
    }

    #[test]
    fn an_ended_link_makes_room_for_a_new_one() {
        let t = setup();
        let id = t.note("n", "b");
        let first = t.services.share_create(ShareKind::Note, &id, 1).unwrap();
        t.clock.advance(SignedDuration::from_hours(25));
        t.service.now_ms.store(
            t.clock.now_ms_for_test(),
            std::sync::atomic::Ordering::SeqCst,
        );

        let second = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        assert_ne!(second.id, first.id);
        let ids: Vec<String> = t
            .services
            .shares_list()
            .unwrap()
            .into_iter()
            .map(|s| s.id)
            .collect();
        assert_eq!(ids, [second.id], "the ended one left the list");
    }

    #[test]
    fn an_item_that_is_missing_or_deleted_cannot_be_shared() {
        let t = setup();
        assert_eq!(
            t.services.share_create(ShareKind::Doc, "nope", 7),
            Err(AppError::not_found(Entity::Doc))
        );
        let id = t.note("n", "b");
        t.services.notes_delete(&id).unwrap();
        assert_eq!(
            t.services.share_create(ShareKind::Note, &id, 7),
            Err(AppError::not_found(Entity::Note))
        );
        assert!(t.service.calls().is_empty());
    }

    #[test]
    fn a_doc_over_a_mebibyte_is_refused_before_anything_is_sent() {
        // A doc may be up to 5 MB on disk; a link carries at most 1 MiB.
        let t = setup();
        let id = t.doc("Big", &"a".repeat(share_crypto::MAX_PLAINTEXT + 1));
        assert_eq!(
            t.services.share_create(ShareKind::Doc, &id, 7),
            Err(AppError::invalid(Field::Body, Reason::TooLong))
        );
        assert!(t.service.calls().is_empty());
    }

    #[test]
    fn offline_or_a_failing_service_leaves_no_link_behind() {
        let t = setup();
        let id = t.note("n", "b");
        t.service.set_online(false);
        assert_eq!(
            t.services.share_create(ShareKind::Note, &id, 7),
            Err(AppError::Offline)
        );
        t.service.set_online(true);
        t.service.fail_next(TransportError::Busy);
        assert_eq!(
            t.services.share_create(ShareKind::Note, &id, 7),
            Err(AppError::Service)
        );
        assert!(t.rows().is_empty());
        assert!(t.service.stored_ids().is_empty());
    }

    #[test]
    fn an_answer_the_app_does_not_understand_is_not_trusted() {
        struct Odd;
        impl ShareTransport for Odd {
            fn create(&self, _: &[u8], _: u32, _: Option<&str>) -> Result<Created, TransportError> {
                Ok(Created {
                    id: "../etc".into(),
                    delete_token: "x".into(),
                    expires_at: 1,
                })
            }
            fn update(
                &self,
                _: &str,
                _: &str,
                _: &[u8],
                _: Terms<'_>,
            ) -> Result<Option<i64>, TransportError> {
                Ok(None)
            }
            fn extend(&self, _: &str, _: &str, _: u32) -> Result<i64, TransportError> {
                Ok(1)
            }
            fn delete(&self, _: &str, _: &str) -> Result<(), TransportError> {
                Ok(())
            }
            fn put_file(&self, _: &str, _: &str, _: &str, _: &[u8]) -> Result<(), TransportError> {
                Ok(())
            }
            fn delete_file(&self, _: &str, _: &str, _: &str) -> Result<(), TransportError> {
                Ok(())
            }
            fn read_marks(&self, _: &str, _: Option<&str>) -> Result<Marks, TransportError> {
                Ok(Marks::Same)
            }
            fn delete_mark(&self, _: &str, _: &str, _: &str) -> Result<(), TransportError> {
                Ok(())
            }
        }
        let t = setup();
        let services = t.services.with_share_transport(Arc::new(Odd));
        let id = services
            .notes_create(NewNote {
                space_id: t.space.clone(),
                title: Some("n".into()),
                body: Some("b".into()),
            })
            .unwrap()
            .id;
        assert_eq!(
            services.share_create(ShareKind::Note, &id, 7),
            Err(AppError::Service)
        );
        assert!(services.shares_list().unwrap().is_empty());
    }

    #[test]
    fn a_link_that_cannot_be_remembered_is_taken_back_from_the_service() {
        let t = setup();
        let id = t.note("n", "b");
        // The id the fake service will hand out next is already taken in the database.
        let taken = ShareRow {
            id: share_crypto::to_base64url(&[1; 16]),
            kind: ShareKind::Note,
            item_id: "someone-else".into(),
            title: String::new(),
            key: "k".into(),
            delete_token: "t".into(),
            expires_at: 1,
            created_at: 1,
            updated_at: 1,
            stored: Stored::Removing,
            shared_hash: None,
            auto_sync: false,
            sync_issue: None,
            docs: 0,
            items: 0,
            answers: false,
            writing: false,
            until_done: false,
            pending: false,
        };
        t.services
            .write(|tx, _, _| Ok(store::insert(tx, &taken)?))
            .unwrap();
        assert_eq!(
            t.services.share_create(ShareKind::Note, &id, 7),
            Err(AppError::Storage)
        );
        assert!(
            t.service.stored_ids().is_empty(),
            "the copy on the service was removed"
        );
    }

    #[test]
    fn an_update_replaces_the_text_and_keeps_the_link_the_key_and_the_end() {
        let t = setup();
        let id = t.doc("Plan", "v1");
        let share = t.services.share_create(ShareKind::Doc, &id, 30).unwrap();
        let link = t.services.share_link(&share.id).unwrap();
        let doc = t.services.docs_read(&id).unwrap();
        t.services
            .docs_save(&id, "v2 changed", &doc.doc.content_hash)
            .unwrap();
        t.services.docs_rename(&id, "Plan B").unwrap();
        t.clock.advance(SignedDuration::from_hours(5));

        let updated = t.services.share_update(&share.id).unwrap();
        assert_eq!(updated.id, share.id);
        assert_eq!(updated.expires_at, share.expires_at);
        assert_eq!(updated.title, "Plan B");
        assert!(updated.updated_at > share.updated_at);
        assert_eq!(t.services.share_link(&share.id).unwrap(), link);
        let opened = t.opened(&updated);
        assert_eq!(opened["markdown"], "v2 changed");
        assert_eq!(opened["title"], "Plan B");
    }

    #[test]
    fn an_update_that_cannot_reach_the_service_changes_nothing() {
        let t = setup();
        let id = t.note("n", "one");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        let before = t.service.blob(&share.id);
        t.service.set_online(false);
        assert_eq!(t.services.share_update(&share.id), Err(AppError::Offline));
        assert_eq!(t.service.blob(&share.id), before);
        assert_eq!(
            t.services.shares_list().unwrap()[0].updated_at,
            share.updated_at
        );
    }

    #[test]
    fn an_update_of_a_link_the_service_no_longer_has_forgets_it() {
        let t = setup();
        let id = t.note("n", "b");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        t.service.forget(&share.id);
        assert_eq!(
            t.services.share_update(&share.id),
            Err(AppError::not_found(Entity::Share))
        );
        assert!(t.rows().is_empty());
    }

    #[test]
    fn an_ended_link_cannot_be_updated_or_copied_but_still_shows_as_ended() {
        let t = setup();
        let id = t.note("n", "b");
        let share = t.services.share_create(ShareKind::Note, &id, 1).unwrap();
        t.clock.advance(SignedDuration::from_hours(25));
        let listed = &t.services.shares_list().unwrap()[0];
        assert_eq!(listed.state, ShareState::Expired);
        let ended = AppError::invalid(Field::Expiry, Reason::Expired);
        assert_eq!(t.services.share_update(&share.id), Err(ended.clone()));
        assert_eq!(t.services.share_link(&share.id), Err(ended));
        // It can still be removed from the list.
        t.services.share_revoke(&share.id).unwrap();
        assert!(t.rows().is_empty());
    }

    #[test]
    fn extending_a_link_moves_its_end_and_changes_nothing_else() {
        let t = setup();
        let id = t.note("n", "one");
        let share = t.services.share_create(ShareKind::Note, &id, 1).unwrap();
        let link = t.services.share_link(&share.id).unwrap();
        let before = t.service.blob(&share.id);
        t.clock.advance(SignedDuration::from_hours(5));
        t.service.now_ms.store(
            t.clock.now_ms_for_test(),
            std::sync::atomic::Ordering::SeqCst,
        );

        let extended = t.services.share_extend(&share.id, 7).unwrap();
        assert!(extended.expires_at > share.expires_at);
        assert_eq!(extended.expires_at, t.clock.now_ms_for_test() + 7 * DAY_MS);
        assert_eq!(extended.updated_at, share.updated_at);
        assert_eq!(t.services.share_link(&share.id).unwrap(), link);
        assert_eq!(t.service.blob(&share.id), before);
        assert_eq!(
            t.services.shares_list().unwrap()[0].expires_at,
            extended.expires_at
        );
    }

    #[test]
    fn extending_never_shortens_a_link() {
        let t = setup();
        let id = t.note("n", "one");
        let share = t.services.share_create(ShareKind::Note, &id, 30).unwrap();
        let kept = t.services.share_extend(&share.id, 1).unwrap();
        assert_eq!(kept.expires_at, share.expires_at);
    }

    #[test]
    fn extending_is_refused_offline_for_a_bad_choice_an_ended_link_and_when_sharing_is_off() {
        let t = setup();
        let id = t.note("n", "one");
        let share = t.services.share_create(ShareKind::Note, &id, 1).unwrap();
        assert_eq!(
            t.services.share_extend(&share.id, 3),
            Err(AppError::invalid(Field::Expiry, Reason::Invalid))
        );
        t.service.set_online(false);
        assert_eq!(
            t.services.share_extend(&share.id, 7),
            Err(AppError::Offline)
        );
        assert_eq!(
            t.services.shares_list().unwrap()[0].expires_at,
            share.expires_at
        );
        t.service.set_online(true);
        t.services.shares_set_enabled(false).unwrap();
        assert_eq!(
            t.services.share_extend(&share.id, 7),
            Err(AppError::invalid(Field::Link, Reason::Disabled))
        );
        t.services.shares_set_enabled(true).unwrap();
        assert_eq!(
            t.services.share_extend("missing", 7),
            Err(AppError::not_found(Entity::Share))
        );
        t.clock.advance(SignedDuration::from_hours(25));
        assert_eq!(
            t.services.share_extend(&share.id, 7),
            Err(AppError::invalid(Field::Expiry, Reason::Expired))
        );
    }

    #[test]
    fn extending_a_link_the_service_no_longer_has_forgets_it() {
        let t = setup();
        let id = t.note("n", "b");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        t.service.forget(&share.id);
        assert_eq!(
            t.services.share_extend(&share.id, 7),
            Err(AppError::not_found(Entity::Share))
        );
        assert!(t.rows().is_empty());
    }

    fn edit(t: &Setup, note: &str, body: &str) {
        t.services
            .notes_update(
                note,
                crate::domain::model::NotePatch {
                    body: Some(body.into()),
                    ..Default::default()
                },
            )
            .unwrap();
    }

    fn changed(t: &Setup) -> bool {
        t.services.shares_list().unwrap()[0].changed
    }

    #[test]
    fn a_note_edited_after_sharing_is_marked_changed_until_it_is_updated_or_put_back() {
        let t = setup();
        let id = t.note("n", "one");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        assert!(!share.changed);
        assert!(!changed(&t));

        edit(&t, &id, "two");
        assert!(changed(&t));
        // Pinning or colouring is not a change to what the link shows.
        t.services.notes_set_pinned(&id, true).unwrap();
        assert!(changed(&t));
        // Going back to what was shared is no change.
        edit(&t, &id, "one");
        assert!(!changed(&t));

        edit(&t, &id, "three");
        assert!(changed(&t));
        let updated = t.services.share_update(&share.id).unwrap();
        assert!(!updated.changed);
        assert!(!changed(&t));
        edit(&t, &id, "four");
        assert!(changed(&t));
    }

    #[test]
    fn pinning_alone_does_not_mark_a_note_changed() {
        let t = setup();
        let id = t.note("n", "one");
        t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        t.services.notes_set_pinned(&id, true).unwrap();
        assert!(!changed(&t));
    }

    #[test]
    fn a_doc_edited_after_sharing_is_marked_changed() {
        let t = setup();
        let id = t.doc("Plan", "v1");
        t.services.share_create(ShareKind::Doc, &id, 7).unwrap();
        assert!(!changed(&t));
        let read = t.services.docs_read(&id).unwrap();
        t.services
            .docs_save(&id, "v2", &read.doc.content_hash)
            .unwrap();
        assert!(changed(&t));
        t.services.docs_rename(&id, "Plan B").unwrap();
        t.services
            .share_update(&t.services.shares_list().unwrap()[0].id)
            .unwrap();
        assert!(!changed(&t));
    }

    #[test]
    fn a_deleted_item_or_an_ended_or_older_link_is_never_marked_changed() {
        let t = setup();
        let id = t.note("n", "one");
        let share = t.services.share_create(ShareKind::Note, &id, 1).unwrap();
        edit(&t, &id, "two");
        assert!(changed(&t));
        // An ended link: nothing to update.
        t.clock.advance(SignedDuration::from_hours(25));
        assert!(!changed(&t));
        t.clock.advance(SignedDuration::from_hours(-25));
        // A link made before the fingerprint existed cannot tell.
        t.services
            .write(|tx, _, _| Ok(tx.execute("UPDATE shares SET shared_hash = NULL", [])?))
            .unwrap();
        assert!(!changed(&t));
        // A deleted note: its link is being taken back.
        t.services.notes_delete(&id).unwrap();
        assert!(
            !t.services
                .shares_list()
                .unwrap()
                .iter()
                .any(|s| s.id == share.id && s.changed)
        );
    }

    #[test]
    fn the_qr_decodes_to_the_same_link_rules_as_copy_and_the_text_has_the_title() {
        let t = setup();
        let id = t.note("n", "one");
        let share = t.services.share_create(ShareKind::Note, &id, 1).unwrap();
        let link = t.services.share_link(&share.id).unwrap();
        assert_eq!(
            t.services.share_qr(&share.id).unwrap(),
            share::qr_of(&link).unwrap()
        );
        assert_eq!(
            t.services.share_link_text(&share.id).unwrap(),
            format!("{}: {link}", share.title)
        );
        t.clock.advance(SignedDuration::from_hours(25));
        let ended = AppError::invalid(Field::Expiry, Reason::Expired);
        assert_eq!(t.services.share_qr(&share.id), Err(ended.clone()));
        assert_eq!(t.services.share_link_text(&share.id), Err(ended));
        assert_eq!(
            t.services.share_qr("missing"),
            Err(AppError::not_found(Entity::Share))
        );
    }

    fn tick(t: &Setup, seconds: i64) {
        t.clock.advance(SignedDuration::from_secs(seconds));
        t.service.now_ms.store(
            t.clock.now_ms_for_test(),
            std::sync::atomic::Ordering::SeqCst,
        );
    }

    fn updates(t: &Setup) -> usize {
        t.service.calls().iter().filter(|c| *c == "update").count()
    }

    fn synced_note(t: &Setup) -> (String, String) {
        let id = t.note("n", "one");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        let on = t.services.share_set_auto_sync(&share.id, true).unwrap();
        assert!(on.auto_sync);
        assert_eq!(on.sync, SyncState::UpToDate);
        (id, share.id)
    }

    fn state(t: &Setup) -> SyncState {
        t.services.shares_list().unwrap()[0].sync
    }

    #[test]
    fn a_link_does_not_update_itself_unless_the_switch_is_on_and_makes_no_request_while_nothing_changes()
     {
        let t = setup();
        let id = t.note("n", "one");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        assert!(!share.auto_sync);
        assert_eq!(share.sync, SyncState::Off);
        edit(&t, &id, "two");
        tick(&t, 120);
        assert_eq!(t.services.shares_sync().unwrap(), SyncReport::default());
        assert_eq!(updates(&t), 0);

        t.services.share_set_auto_sync(&share.id, true).unwrap();
        // Switched on with the item already changed: it is pending, and the pass brings it up to date.
        assert_eq!(state(&t), SyncState::Pending);
        let report = t.services.shares_sync().unwrap();
        assert_eq!(updates(&t), 1);
        assert_eq!(report.touched, vec![share.id.clone()]);
        assert_eq!(state(&t), SyncState::UpToDate);
        // Nothing changed: passes make no request at all.
        let calls = t.service.calls().len();
        for _ in 0..3 {
            tick(&t, 120);
            assert_eq!(t.services.shares_sync().unwrap(), SyncReport::default());
        }
        assert_eq!(t.service.calls().len(), calls);
    }

    #[test]
    fn a_burst_of_saves_makes_one_update_and_never_more_than_one_a_minute() {
        let t = setup();
        let (id, link) = synced_note(&t);
        tick(&t, 120);
        for body in ["a", "b", "c", "d"] {
            edit(&t, &id, body);
        }
        t.services.shares_sync().unwrap();
        assert_eq!(updates(&t), 1);
        // Saved again 10 seconds later: it waits for its minute, and says so.
        tick(&t, 10);
        edit(&t, &id, "e");
        let report = t.services.shares_sync().unwrap();
        assert!(report.waiting);
        assert_eq!(updates(&t), 1);
        tick(&t, 51);
        let report = t.services.shares_sync().unwrap();
        assert!(!report.waiting);
        assert_eq!(updates(&t), 2);
        let opened = t.opened(
            &t.services
                .shares_list()
                .unwrap()
                .into_iter()
                .find(|s| s.id == link)
                .unwrap(),
        );
        assert_eq!(opened["markdown"], "e");
    }

    #[test]
    fn an_update_that_cannot_reach_the_service_waits_and_recovers() {
        let t = setup();
        let (id, _) = synced_note(&t);
        tick(&t, 120);
        edit(&t, &id, "two");
        t.service.set_online(false);
        let report = t.services.shares_sync().unwrap();
        assert!(report.waiting);
        assert_eq!(state(&t), SyncState::Offline);
        // Still offline a minute later: tried again, still waiting, one request each time.
        tick(&t, 60);
        assert!(t.services.shares_sync().unwrap().waiting);
        t.service.set_online(true);
        tick(&t, 60);
        assert!(!t.services.shares_sync().unwrap().waiting);
        assert_eq!(state(&t), SyncState::UpToDate);
        // A busy service counts as waiting too.
        edit(&t, &id, "three");
        tick(&t, 60);
        t.service.fail_next(TransportError::Busy);
        assert!(t.services.shares_sync().unwrap().waiting);
        assert_eq!(state(&t), SyncState::Offline);
    }

    #[test]
    fn an_item_over_the_limit_stops_the_sync_without_a_request_and_resumes_when_smaller() {
        let t = setup();
        let id = t.doc("Plan", "one");
        let link = t.services.share_create(ShareKind::Doc, &id, 7).unwrap().id;
        t.services.share_set_auto_sync(&link, true).unwrap();
        let save = |content: &str| {
            let read = t.services.docs_read(&id).unwrap();
            t.services
                .docs_save(&id, content, &read.doc.content_hash)
                .unwrap();
        };
        tick(&t, 120);
        save(&"x".repeat(1_100_000));
        let calls = t.service.calls().len();
        let report = t.services.shares_sync().unwrap();
        assert!(!report.waiting);
        assert_eq!(state(&t), SyncState::TooLarge);
        assert_eq!(t.service.calls().len(), calls);
        save("small again");
        tick(&t, 60);
        t.services.shares_sync().unwrap();
        assert_eq!(state(&t), SyncState::UpToDate);
        assert_eq!(updates(&t), 1);
    }

    #[test]
    fn a_service_that_refuses_the_token_switches_the_link_off_and_says_stopped() {
        let t = setup();
        let (id, link) = synced_note(&t);
        tick(&t, 120);
        edit(&t, &id, "two");
        t.service.fail_next(TransportError::Refused);
        t.services.shares_sync().unwrap();
        let listed = &t.services.shares_list().unwrap()[0];
        assert!(!listed.auto_sync);
        assert_eq!(listed.sync, SyncState::Stopped);
        // It is not tried again by itself; turning it on again starts afresh.
        let calls = t.service.calls().len();
        tick(&t, 120);
        t.services.shares_sync().unwrap();
        assert_eq!(t.service.calls().len(), calls);
        assert_eq!(
            t.services.share_set_auto_sync(&link, true).unwrap().sync,
            SyncState::Pending
        );
    }

    #[test]
    fn an_ended_link_switches_itself_off_and_a_taken_back_one_is_left_alone() {
        let t = setup();
        let (id, link) = synced_note(&t);
        edit(&t, &id, "two");
        tick(&t, 8 * 24 * 3600);
        let report = t.services.shares_sync().unwrap();
        assert_eq!(report.touched, vec![link.clone()]);
        assert_eq!(updates(&t), 0);
        assert!(!t.services.shares_list().unwrap()[0].auto_sync);
        assert_eq!(
            t.services.share_set_auto_sync(&link, true),
            Err(AppError::invalid(Field::Expiry, Reason::Expired))
        );

        let t = setup();
        let (id, link) = synced_note(&t);
        edit(&t, &id, "two");
        tick(&t, 120);
        t.services.share_revoke(&link).unwrap();
        assert_eq!(t.services.shares_sync().unwrap(), SyncReport::default());
        assert_eq!(updates(&t), 0);
        assert_eq!(
            t.services.share_set_auto_sync(&link, true),
            Err(AppError::not_found(Entity::Share))
        );
    }

    #[test]
    fn a_manual_update_and_a_sync_agree_and_the_switch_needs_sharing_on() {
        let t = setup();
        let (id, link) = synced_note(&t);
        tick(&t, 120);
        edit(&t, &id, "two");
        // Updated by hand first: the pass then finds nothing to do.
        t.services.share_update(&link).unwrap();
        assert_eq!(t.services.shares_sync().unwrap(), SyncReport::default());
        assert_eq!(updates(&t), 1);
        // A link that has gone from the service is forgotten, as with a manual update.
        edit(&t, &id, "three");
        tick(&t, 60);
        t.service.forget(&link);
        t.services.shares_sync().unwrap();
        assert!(t.rows().is_empty());

        let t = setup();
        let (id, link) = synced_note(&t);
        edit(&t, &id, "two");
        t.services.shares_set_enabled(false).unwrap();
        tick(&t, 120);
        assert_eq!(t.services.shares_sync().unwrap(), SyncReport::default());
        assert_eq!(updates(&t), 0);
        assert_eq!(
            t.services.share_set_auto_sync(&link, false),
            Err(AppError::invalid(Field::Link, Reason::Disabled))
        );
    }

    /// The file name of a doc (the last part of its path), to write a link to it.
    fn file_of(t: &Setup, id: &str) -> String {
        let path = t.services.docs_get(id).unwrap().path;
        path.rsplit('/').next().unwrap().to_owned()
    }

    /// Two docs that link to each other, and a third that only the second links to.
    fn trio(t: &Setup) -> (String, String, String) {
        let a = t.doc("Alpha", "placeholder");
        let b = t.doc("Beta", "placeholder");
        let c = t.doc("Gamma", "gamma text");
        let (fa, fb, fc) = (file_of(t, &a), file_of(t, &b), file_of(t, &c));
        let save = |id: &str, content: &str| {
            let read = t.services.docs_read(id).unwrap();
            t.services
                .docs_save(id, content, &read.doc.content_hash)
                .unwrap();
        };
        save(
            &a,
            &format!(
                "# Alpha\nSee [beta]({fb}), again [beta]({fb}#x), [missing](nowhere.md), `[code]({fc})`."
            ),
        );
        save(
            &b,
            &format!("# Beta\nBack to [alpha]({fa}) and on to [gamma]({fc})."),
        );
        (a, b, c)
    }

    #[test]
    fn the_docs_a_doc_links_to_are_found_once_each_including_through_other_docs() {
        let t = setup();
        let (a, b, c) = trio(&t);
        let found = t.services.share_bundle_candidates(&a).unwrap();
        let ids: Vec<&str> = found.iter().map(|c| c.doc_id.as_str()).collect();
        // Beta is linked twice, Gamma only from Beta, and a link in code or to nothing does not count.
        assert_eq!(ids, [b.as_str(), c.as_str()]);
        assert_eq!(found[1].bytes, "gamma text".len() as u64);
        assert!(found[0].path.ends_with(".md"));
        // A doc with no links has none; a note has none; a cycle does not loop or list the doc itself.
        assert!(t.services.share_bundle_candidates(&c).unwrap().is_empty());
        let beta: Vec<String> = t
            .services
            .share_bundle_candidates(&b)
            .unwrap()
            .into_iter()
            .map(|c| c.doc_id)
            .collect();
        assert_eq!(beta, [a.clone(), c.clone()]);
    }

    #[test]
    fn the_offer_says_how_big_the_doc_is_and_how_much_a_link_holds() {
        let t = setup();
        let (a, b, _) = trio(&t);
        let offer = t.services.share_bundle_offer(&a).unwrap();
        assert_eq!(offer.docs.len(), 2);
        assert_eq!(offer.docs[0].doc_id, b);
        assert_eq!(
            offer.main_bytes,
            t.services.docs_read(&a).unwrap().content.len() as u64
        );
        assert_eq!(offer.max_bytes, 1_048_576);
        assert_eq!(
            t.services.share_bundle_offer("missing"),
            Err(AppError::not_found(Entity::Doc))
        );
    }

    #[test]
    fn a_link_can_carry_a_doc_and_the_docs_it_links_to_with_their_links_rewritten() {
        let t = setup();
        let (a, b, c) = trio(&t);
        let share = t
            .services
            .share_create_with(ShareKind::Doc, &a, 7, std::slice::from_ref(&b))
            .unwrap();
        assert_eq!(share.docs, 1);
        let opened = t.opened(&share);
        assert_eq!(opened["v"], 2);
        assert_eq!(opened["docs"].as_array().unwrap().len(), 1);
        assert_eq!(opened["docs"][0]["id"], "1");
        assert_eq!(opened["docs"][0]["title"], "Beta");
        let first = opened["markdown"].as_str().unwrap();
        // Links to Beta now open it inside the page; the link to a missing file and the code are as written.
        assert!(
            first.contains("[beta](?doc=1)") && first.contains("[beta](?doc=1)"),
            "{first}"
        );
        assert!(first.contains("[missing](nowhere.md)"));
        assert!(first.contains(&format!("`[code]({})`", file_of(&t, &c))));
        let second = opened["docs"][0]["markdown"].as_str().unwrap();
        // Beta links back to Alpha (the first, 0) and on to Gamma, which did not come along: plain as written.
        assert!(second.contains("[alpha](?doc=0)"), "{second}");
        assert!(second.contains(&format!("[gamma]({})", file_of(&t, &c))));
        // The same link, key and end for all of it.
        assert_eq!(t.services.shares_list().unwrap()[0].docs, 1);
    }

    #[test]
    fn a_link_of_one_doc_is_exactly_what_it_was_before_bundles() {
        let t = setup();
        let (a, _, _) = trio(&t);
        let share = t.services.share_create(ShareKind::Doc, &a, 7).unwrap();
        assert_eq!(share.docs, 0);
        let opened = t.opened(&share);
        assert_eq!(opened["v"], 1);
        assert!(opened.get("docs").is_none());
        // Its links are not rewritten.
        assert!(!opened["markdown"].as_str().unwrap().contains("?doc="));
    }

    #[test]
    fn only_docs_that_the_doc_links_to_can_be_asked_to_come_along() {
        let t = setup();
        let (a, b, _) = trio(&t);
        let stranger = t.doc("Stranger", "x");
        let invalid = AppError::invalid(Field::Link, Reason::Invalid);
        assert_eq!(
            t.services
                .share_create_with(ShareKind::Doc, &a, 7, &[stranger]),
            Err(invalid.clone())
        );
        assert_eq!(
            t.services
                .share_create_with(ShareKind::Doc, &a, 7, &["nope".into()]),
            Err(invalid.clone())
        );
        let note = t.note("n", "body");
        assert_eq!(
            t.services
                .share_create_with(ShareKind::Note, &note, 7, &[b]),
            Err(invalid)
        );
        assert!(t.rows().is_empty());
        assert!(t.service.calls().is_empty());
    }

    #[test]
    fn a_bundle_over_the_size_limit_is_refused_before_anything_is_sent() {
        let t = setup();
        let (a, b, c) = trio(&t);
        let read = t.services.docs_read(&c).unwrap();
        t.services
            .docs_save(&c, &"x".repeat(1_000_000), &read.doc.content_hash)
            .unwrap();
        let read = t.services.docs_read(&b).unwrap();
        t.services
            .docs_save(
                &b,
                &format!("{}{}", read.content, "y".repeat(100_000)),
                &read.doc.content_hash,
            )
            .unwrap();
        let big = t
            .services
            .share_create_with(ShareKind::Doc, &a, 7, &[b.clone(), c.clone()]);
        assert_eq!(big, Err(AppError::invalid(Field::Body, Reason::TooLong)));
        assert!(t.service.calls().is_empty());
        // Leaving the big one out fits.
        assert!(
            t.services
                .share_create_with(ShareKind::Doc, &a, 7, &[b])
                .is_ok()
        );
    }

    #[test]
    fn editing_a_doc_that_travels_marks_the_link_changed_and_an_update_sends_all_of_it() {
        let t = setup();
        let (a, b, _) = trio(&t);
        let share = t
            .services
            .share_create_with(ShareKind::Doc, &a, 7, std::slice::from_ref(&b))
            .unwrap();
        assert!(!changed(&t));
        let read = t.services.docs_read(&b).unwrap();
        t.services
            .docs_save(
                &b,
                &format!("{} edited", read.content),
                &read.doc.content_hash,
            )
            .unwrap();
        assert!(changed(&t));
        let updated = t.services.share_update(&share.id).unwrap();
        assert!(!updated.changed);
        assert_eq!(updated.docs, 1);
        assert!(
            t.opened(&updated)["docs"][0]["markdown"]
                .as_str()
                .unwrap()
                .ends_with("edited")
        );
        // Editing the first doc counts too.
        let read = t.services.docs_read(&a).unwrap();
        t.services
            .docs_save(&a, &format!("{}!", read.content), &read.doc.content_hash)
            .unwrap();
        assert!(changed(&t));
    }

    #[test]
    fn a_doc_deleted_after_sharing_leaves_the_link_at_the_next_update_and_the_rest_renumber() {
        let t = setup();
        let (a, b, c) = trio(&t);
        let share = t
            .services
            .share_create_with(ShareKind::Doc, &a, 7, &[b.clone(), c.clone()])
            .unwrap();
        assert_eq!(share.docs, 2);
        t.services.docs_delete(&b).unwrap();
        assert!(changed(&t));
        let updated = t.services.share_update(&share.id).unwrap();
        assert_eq!(updated.docs, 1);
        let opened = t.opened(&updated);
        assert_eq!(opened["docs"][0]["title"], "Gamma");
        assert_eq!(opened["docs"][0]["id"], "1");
        // The link to the deleted doc is plain text again.
        assert!(!opened["markdown"].as_str().unwrap().contains("?doc="));
        assert!(!changed(&t));
    }

    #[test]
    fn taking_the_link_back_forgets_the_docs_that_travelled_and_deleting_the_first_doc_takes_it_back()
     {
        let t = setup();
        let (a, b, _) = trio(&t);
        let share = t
            .services
            .share_create_with(ShareKind::Doc, &a, 7, std::slice::from_ref(&b))
            .unwrap();
        t.services.share_revoke(&share.id).unwrap();
        let left: i64 = t
            .services
            .read(|conn, _| {
                Ok(conn
                    .query_row("SELECT COUNT(*) FROM share_docs", [], |r| r.get(0))
                    .unwrap())
            })
            .unwrap();
        assert_eq!(left, 0);

        let share = t
            .services
            .share_create_with(ShareKind::Doc, &a, 7, &[b])
            .unwrap();
        t.services.docs_delete(&a).unwrap();
        t.services.shares_flush().unwrap();
        assert!(!t.service.stored_ids().contains(&share.id));
        assert!(t.rows().is_empty());
    }

    #[test]
    fn an_update_is_refused_when_sharing_is_off_and_for_a_missing_link() {
        let t = setup();
        let id = t.note("n", "b");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        t.services.shares_set_enabled(false).unwrap();
        assert_eq!(
            t.services.share_update(&share.id),
            Err(AppError::invalid(Field::Link, Reason::Disabled))
        );
        t.services.shares_set_enabled(true).unwrap();
        assert_eq!(
            t.services.share_update("missing"),
            Err(AppError::not_found(Entity::Share))
        );
    }

    #[test]
    fn taking_a_link_back_removes_it_here_and_on_the_service_and_is_idempotent() {
        let t = setup();
        let id = t.note("n", "b");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        t.services.share_revoke(&share.id).unwrap();
        assert!(t.rows().is_empty());
        assert!(t.service.stored_ids().is_empty());
        assert_eq!(t.services.share_revoke(&share.id), Ok(()));
        assert_eq!(t.services.share_revoke("never-existed"), Ok(()));
    }

    #[test]
    fn a_take_back_while_offline_is_kept_and_finished_later() {
        let t = setup();
        let id = t.note("n", "b");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        t.service.set_online(false);
        t.services.share_revoke(&share.id).unwrap();

        let listed = &t.services.shares_list().unwrap()[0];
        assert_eq!(listed.state, ShareState::Removing);
        assert_eq!(t.service.stored_ids().len(), 1, "still on the service");
        assert_eq!(
            t.services.share_link(&share.id),
            Err(AppError::not_found(Entity::Share))
        );
        assert_eq!(
            t.services.shares_flush().unwrap(),
            1,
            "still waiting while offline"
        );

        t.service.set_online(true);
        assert_eq!(t.services.shares_flush().unwrap(), 0);
        assert!(t.rows().is_empty());
        assert!(t.service.stored_ids().is_empty());
    }

    #[test]
    fn deleting_a_doc_or_note_takes_its_links_back_and_restoring_does_not_bring_them_back() {
        let t = setup();
        let doc = t.doc("Plan", "x");
        let note = t.note("n", "y");
        t.services.share_create(ShareKind::Doc, &doc, 7).unwrap();
        t.services.share_create(ShareKind::Note, &note, 7).unwrap();
        let other = t.note("keep", "z");
        t.services.share_create(ShareKind::Note, &other, 7).unwrap();

        t.services.docs_delete(&doc).unwrap();
        t.services.notes_delete(&note).unwrap();
        let states: Vec<(String, ShareState)> = t
            .services
            .shares_list()
            .unwrap()
            .into_iter()
            .map(|s| (s.item_id, s.state))
            .collect();
        assert!(states.contains(&(doc.clone(), ShareState::Removing)));
        assert!(states.contains(&(note.clone(), ShareState::Removing)));
        assert!(
            states.contains(&(other, ShareState::Active)),
            "other items are untouched"
        );

        assert_eq!(t.services.shares_flush().unwrap(), 0);
        assert_eq!(t.service.stored_ids().len(), 1);
        t.services.docs_restore(&doc).unwrap();
        t.services.notes_restore(&note).unwrap();
        assert_eq!(
            t.services.shares_list().unwrap().len(),
            1,
            "a restored item has no link"
        );
        // And it can be shared again, with a new link.
        assert!(t.services.share_create(ShareKind::Doc, &doc, 7).is_ok());
    }

    #[test]
    fn promoting_a_note_or_losing_a_doc_file_takes_their_links_back_too() {
        let t = setup();
        let note = t.note("n", "body");
        t.services.share_create(ShareKind::Note, &note, 7).unwrap();
        t.services.notes_promote(&note).unwrap();
        assert_eq!(
            t.services.shares_list().unwrap()[0].state,
            ShareState::Removing
        );

        let doc = t.doc("Plan", "x");
        t.services.share_create(ShareKind::Doc, &doc, 7).unwrap();
        std::fs::remove_file(t._docs.files.root().join("Work/plan.md")).unwrap();
        t.services.docs_sync_all().unwrap();
        let states: Vec<ShareState> = t
            .services
            .shares_list()
            .unwrap()
            .into_iter()
            .map(|s| s.state)
            .collect();
        assert_eq!(states, [ShareState::Removing, ShareState::Removing]);
    }

    #[test]
    fn deleting_works_without_a_connection_and_the_link_is_taken_back_when_it_returns() {
        let t = setup();
        let id = t.note("n", "b");
        t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        t.service.set_online(false);
        t.services.notes_delete(&id).unwrap();
        assert_eq!(t.services.shares_flush().unwrap(), 1);
        t.service.set_online(true);
        assert_eq!(t.services.shares_flush().unwrap(), 0);
        assert!(t.service.stored_ids().is_empty());
    }

    #[test]
    fn a_flush_stops_at_the_first_unreachable_call_and_drops_what_cannot_be_taken_back() {
        let t = setup();
        let ids: Vec<String> = (0..3).map(|i| t.note(&format!("n{i}"), "b")).collect();
        for id in &ids {
            t.services.share_create(ShareKind::Note, id, 7).unwrap();
            t.services.notes_delete(id).unwrap();
        }
        t.service.set_online(false);
        let before = t.service.calls().len();
        assert_eq!(t.services.shares_flush().unwrap(), 3);
        assert_eq!(
            t.service.calls().len(),
            before + 1,
            "one attempt, not three"
        );

        // A share the service says is not there needs nothing more, and one it refuses for good is dropped too.
        t.service.set_online(true);
        t.service.fail_next(TransportError::Refused);
        assert_eq!(t.services.shares_flush().unwrap(), 0);
        assert!(t.rows().is_empty());
    }

    #[test]
    fn the_list_names_each_state_and_a_flush_forgets_long_ended_links() {
        let t = setup();
        let a = t.note("a", "x");
        let b = t.note("b", "x");
        let day = t.services.share_create(ShareKind::Note, &a, 1).unwrap();
        let month = t.services.share_create(ShareKind::Note, &b, 30).unwrap();

        t.clock.advance(SignedDuration::from_hours(25));
        let by_id = |list: &[Share], id: &str| list.iter().find(|s| s.id == id).unwrap().state;
        let list = t.services.shares_list().unwrap();
        assert_eq!(by_id(&list, &day.id), ShareState::Expired);
        assert_eq!(by_id(&list, &month.id), ShareState::Active);

        // A week after it ended, the ended one leaves the list; nothing is sent to the service for it.
        t.clock.advance(SignedDuration::from_millis(ENDED_KEPT_MS));
        let calls = t.service.calls().len();
        t.services.shares_flush().unwrap();
        let ids: Vec<String> = t
            .services
            .shares_list()
            .unwrap()
            .into_iter()
            .map(|s| s.id)
            .collect();
        assert_eq!(ids, [month.id]);
        assert_eq!(t.service.calls().len(), calls);
    }

    #[test]
    fn the_link_is_the_service_address_the_id_and_the_key_in_the_fragment() {
        let t = setup();
        let id = t.note("n", "b");
        let share = t.services.share_create(ShareKind::Note, &id, 7).unwrap();
        let link = t.services.share_link(&share.id).unwrap();
        let row = t.rows().remove(0);
        assert_eq!(link, format!("{}/d/{}#{}", default_host(), row.id, row.key));
        assert!(parse_link(&link).is_some());
    }

    #[test]
    fn a_services_without_a_transport_is_simply_offline() {
        let (services, _clock, _docs) = docs_fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "W".into(),
                color: None,
            })
            .unwrap()
            .id;
        let note = services
            .notes_create(NewNote {
                space_id: space,
                title: Some("n".into()),
                body: Some("b".into()),
            })
            .unwrap()
            .id;
        assert_eq!(
            services.share_create(ShareKind::Note, &note, 7),
            Err(AppError::Offline)
        );
    }

    // ---- 13E: a list of todos ----

    fn todo(t: &Setup, title: &str, due: Option<&str>) -> String {
        t.services
            .todos_create(crate::domain::model::NewTodo {
                space_id: t.space.clone(),
                title: title.into(),
                notes: Some("private notes".into()),
                due_date: due.map(Into::into),
                due_time: None,
            })
            .unwrap()
            .id
    }

    fn share_list(t: &Setup, ids: &[&str]) -> Result<Share, AppError> {
        let ids: Vec<String> = ids.iter().map(|id| (*id).to_owned()).collect();
        t.services
            .share_create_with(ShareKind::Todos, &t.space, 7, &ids)
    }

    #[test]
    fn the_list_offer_is_the_open_todos_of_the_space_in_their_order() {
        let t = setup();
        let a = todo(&t, "Send the report", Some("2027-01-04"));
        let b = todo(&t, "Call the bank", None);
        let done = todo(&t, "Old", None);
        t.services.todos_set_done(&done, true).unwrap();
        let offer = t.services.share_list_offer(&t.space).unwrap();
        assert_eq!(offer.title, "Work");
        assert_eq!(offer.max_items, 500);
        let ids: Vec<&str> = offer.todos.iter().map(|c| c.todo_id.as_str()).collect();
        assert_eq!(ids, [a.as_str(), b.as_str()]);
        assert_eq!(offer.todos[0].due_date.as_deref(), Some("2027-01-04"));
        assert_eq!(
            t.services.share_list_offer("nope"),
            Err(AppError::not_found(Entity::Space))
        );
        assert!(t.service.calls().is_empty(), "an offer sends nothing");
    }

    #[test]
    fn a_list_becomes_a_link_of_its_chosen_todos_without_their_notes() {
        let t = setup();
        let a = todo(&t, "Send the report", Some("2027-01-04"));
        let b = todo(&t, "Call the bank", None);
        let _left_out = todo(&t, "Not this one", None);
        let share = share_list(&t, &[&b, &a]).unwrap();
        assert_eq!(
            (share.kind, share.item_id.as_str(), share.title.as_str()),
            (ShareKind::Todos, t.space.as_str(), "Work")
        );
        assert_eq!((share.items, share.docs), (2, 0));
        let opened = t.opened(&share);
        assert_eq!(opened["v"], 3);
        assert_eq!(opened["kind"], "todos");
        assert_eq!(opened["title"], "Work");
        let titles: Vec<&str> = opened["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|item| item["title"].as_str().unwrap())
            .collect();
        assert_eq!(
            titles,
            ["Call the bank", "Send the report"],
            "the chosen order"
        );
        assert_eq!(opened["items"][1]["due"], "2027-01-04");
        let text = opened.to_string();
        assert!(!text.contains("private notes") && !text.contains(&a));
    }

    #[test]
    fn a_list_must_hold_open_todos_of_its_space_and_at_least_one() {
        let t = setup();
        let a = todo(&t, "A", None);
        assert_eq!(
            share_list(&t, &[]),
            Err(AppError::invalid(Field::Link, Reason::Empty))
        );
        assert_eq!(
            share_list(&t, &["nope"]),
            Err(AppError::invalid(Field::Link, Reason::Invalid))
        );
        assert_eq!(
            share_list(&t, &[&a, &a]),
            Err(AppError::invalid(Field::Link, Reason::Invalid)),
            "a todo twice"
        );
        let done = todo(&t, "Done", None);
        t.services.todos_set_done(&done, true).unwrap();
        assert_eq!(
            share_list(&t, &[&done]),
            Err(AppError::invalid(Field::Link, Reason::Invalid)),
            "a done todo is not offered"
        );
        // A todo of another Space is not one of this list.
        let other = t
            .services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap()
            .id;
        let elsewhere = t
            .services
            .todos_create(crate::domain::model::NewTodo {
                space_id: other,
                title: "Elsewhere".into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap()
            .id;
        assert_eq!(
            share_list(&t, &[&elsewhere]),
            Err(AppError::invalid(Field::Link, Reason::Invalid))
        );
        assert!(t.service.calls().is_empty(), "nothing was sent");
        assert!(share_list(&t, &[&a]).is_ok());
        assert_eq!(
            share_list(&t, &[&a]),
            Err(AppError::invalid(Field::Link, Reason::AlreadyShared)),
            "one live list per Space"
        );
    }

    #[test]
    fn a_list_is_a_snapshot_that_update_brings_up_to_date() {
        let t = setup();
        let a = todo(&t, "A", None);
        let b = todo(&t, "B", None);
        let share = share_list(&t, &[&a, &b]).unwrap();
        assert!(!changed(&t));
        // A todo added later is not part of the list and does not mark it.
        let _c = todo(&t, "C", None);
        assert!(!changed(&t));
        // Ticking one off, or renaming the Space, does.
        t.services.todos_set_done(&a, true).unwrap();
        assert!(changed(&t));
        let updated = t.services.share_update(&share.id).unwrap();
        assert!(!updated.changed);
        let opened = t.opened(&share);
        assert_eq!(opened["items"][0]["done"], true);
        assert_eq!(opened["items"].as_array().unwrap().len(), 2);
        t.services
            .spaces_update(
                &t.space,
                crate::domain::model::SpacePatch {
                    name: Some("Office".into()),
                    color: None,
                },
            )
            .unwrap();
        assert!(changed(&t));
        // A deleted todo leaves the list at the next update; the key stays the same for the one left.
        let key_of_b = opened["items"][1]["key"].clone();
        t.services.todos_delete(&b).unwrap();
        let updated = t.services.share_update(&share.id).unwrap();
        assert_eq!((updated.items, updated.title.as_str()), (1, "Office"));
        let opened = t.opened(&share);
        assert_eq!(opened["items"].as_array().unwrap().len(), 1);
        assert_ne!(opened["items"][0]["key"], key_of_b);
        assert_eq!(opened["title"], "Office");
    }

    #[test]
    fn a_list_whose_todos_are_all_gone_cannot_be_updated() {
        let t = setup();
        let a = todo(&t, "A", None);
        let share = share_list(&t, &[&a]).unwrap();
        t.services.todos_delete(&a).unwrap();
        assert_eq!(
            t.services.share_update(&share.id),
            Err(AppError::invalid(Field::Link, Reason::Empty))
        );
        // The link still works and still shows the list as it was; it can be taken back as usual.
        assert!(t.services.share_link(&share.id).is_ok());
        t.services.share_revoke(&share.id).unwrap();
        assert!(t.rows().is_empty());
    }

    // ---- 13G: preview ----

    #[test]
    fn a_preview_is_the_exact_payload_a_link_would_carry_and_sends_nothing() {
        let t = setup();
        let id = t.doc("Plan", "# Plan\n\nShip it.\n");
        let text = t.services.share_preview(ShareKind::Doc, &id, &[]).unwrap();
        let preview: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert!(t.service.calls().is_empty(), "nothing was sent");
        assert!(t.rows().is_empty(), "nothing was stored");
        let share = t.services.share_create(ShareKind::Doc, &id, 7).unwrap();
        let opened = t.opened(&share);
        for field in ["v", "kind", "title", "markdown"] {
            assert_eq!(preview[field], opened[field], "{field}");
        }
    }

    #[test]
    fn a_preview_works_with_sharing_off_and_says_when_it_is_too_large() {
        let t = setup();
        t.services.shares_set_enabled(false).unwrap();
        let note = t.note("n", "hello");
        assert!(
            t.services
                .share_preview(ShareKind::Note, &note, &[])
                .is_ok()
        );
        let big = t.doc("Big", &"a".repeat(share_crypto::MAX_PLAINTEXT + 1));
        assert_eq!(
            t.services.share_preview(ShareKind::Doc, &big, &[]),
            Err(AppError::invalid(Field::Body, Reason::TooLong))
        );
        let a = todo(&t, "A", None);
        let list = t
            .services
            .share_preview(ShareKind::Todos, &t.space, &[a])
            .unwrap();
        assert!(list.contains("\"kind\":\"todos\""));
        assert!(t.service.calls().is_empty());
    }
}
