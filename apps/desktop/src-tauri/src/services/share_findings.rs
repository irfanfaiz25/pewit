//! Links that show findings (Phase 19F, D-157, D-162): made, updated and looked after in an order in which no list ever names
//! a picture that is not there.
//!
//! `share_findings` holds the list the service is to have. When it changes, `pending` is set in the same transaction and
//! cleared once the service has it, so a stop or a lost answer at any point ends in one more try. `share_files` holds every
//! picture the service may have: written before one is sent, and removed after it was deleted there. A picture is deleted
//! only when nothing is pending, because only then the list at the service is known.
//!
//! Everything that changes a link of findings holds `share_push`, so a new link, an update and a pass never meet.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::Services;
use super::finding_pictures::PictureSize;
use super::share::{
    Drift, Failure, NO_ANSWERS, Terms, TransportError, UpdateFailed, crypto_error, existing,
    random, view_of,
};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::findings::marks;
use crate::domain::findings::recording;
use crate::domain::findings::state::FindingState;
use crate::domain::share::{
    Expiry, Share, ShareKind, ShareState, Stored, SyncIssue, is_valid_id, is_valid_token, state_of,
};
use crate::domain::share_crypto::{self, KEY_LENGTH, NONCE_LENGTH};
use crate::domain::share_findings::{
    FindingsError, MAX_DAYS, MAX_FILES, PictureAge, Readers, SharedFinding, SharedMessage,
    SharedPicture, SharedState, SharedVideo, end_must_move, file_aad, finding_key,
    findings_payload, mark_hash, mark_token, picture_age, preparing_payload,
};
use crate::store::finding_pictures::{PictureRow, VideoRow};
use crate::store::findings::{self as findings_store, FindingRow};
use crate::store::share_findings::{self as store, FileRow, Published, PublishedPicture, Showing};
use crate::store::shares::{self, ShareRow};
use crate::store::{projects, spaces};

/// Pictures on their way at once.
const AT_ONCE: usize = 3;
/// How long the service keeps a link that is not finished. The last step gives it its real end, so one that is lost
/// between two steps is gone within a day.
const PREPARING_DAYS: u32 = 1;

/// What the person chose for a new link.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FindingsLink {
    /// 1, 7 or 30; none is "until everything is done".
    pub days: Option<u32>,
    /// Whether developers can mark a finding as fixed.
    pub answers: bool,
    /// Whether they may also ask, or say that it is intended.
    pub writing: bool,
}

/// What a new link would show, for the dialog. Nothing is sent for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FindingsOffer {
    /// How many findings are not done: those go in.
    pub findings: u32,
    pub pictures: u32,
    /// How many of them are the first frame of a recording. Nothing in a recording can be covered.
    pub recordings: u32,
    /// Whether an app, address, page or system is noted with any of them.
    pub places: bool,
    /// Why it cannot be shared, when it cannot.
    pub problem: Option<FindingsProblem>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum FindingsProblem {
    Empty,
    TooMany,
    TooManyPictures,
    TooLarge,
}

impl From<FindingsError> for FindingsProblem {
    fn from(error: FindingsError) -> Self {
        match error {
            FindingsError::TooMany => Self::TooMany,
            FindingsError::TooManyPictures => Self::TooManyPictures,
            FindingsError::Crypto(_) => Self::TooLarge,
        }
    }
}

/// What links still show of a finding after its card was saved.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct StillShown {
    /// The numbers of the pictures, from 1, that a link shows without a cover they have now.
    pub uncovered: Vec<u32>,
    /// A link shows a picture that was removed here.
    pub removed: bool,
    /// A link shows a recording that was cut, taken anew or removed here.
    pub recording: bool,
}

/// What a pass did.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct FindingsReport {
    /// The links to read again.
    pub touched: Vec<String>,
    /// Something could not be sent; come back soon.
    pub waiting: bool,
    /// There are live links, whose end and pictures need a look now and then.
    pub live: bool,
}

/// A finding as it is now, ready for a list but for the ids of its pictures.
struct Candidate {
    id: String,
    item: SharedFinding,
    pictures: Vec<Drawn>,
}

/// A picture as it is now.
struct Drawn {
    id: String,
    /// The drawn copy: only this one is ever sent, never the original.
    source: String,
    width: u32,
    height: u32,
    covers: String,
    video: Option<VideoRow>,
}

impl Drawn {
    fn of(row: PictureRow) -> Self {
        Self {
            covers: covers_of(&row),
            id: row.id,
            source: row.shared,
            width: row.width,
            height: row.height,
            video: row.video,
        }
    }

    /// As the list shows it: `parts` are the names of the pieces of its recording, when that is there.
    fn named(&self, file: String, parts: Vec<String>) -> SharedPicture {
        SharedPicture {
            file,
            width: self.width,
            height: self.height,
            video: self
                .video
                .as_ref()
                .filter(|_| !parts.is_empty())
                .map(|video| SharedVideo {
                    parts,
                    bytes: video.bytes,
                    ms: video.ms,
                }),
        }
    }

    /// What the pieces of its recording are made from.
    fn parts(&self) -> impl Iterator<Item = String> {
        self.video.iter().flat_map(|video| {
            (0..recording::parts(video.bytes as usize))
                .map(|index| recording::part_source(&video.file, index))
        })
    }

    fn published(&self, file: Option<String>) -> PublishedPicture {
        PublishedPicture {
            id: self.id.clone(),
            source: self.source.clone(),
            covers: self.covers.clone(),
            file,
        }
    }
}

fn covers_of(row: &PictureRow) -> String {
    marks::from_text(&row.marks)
        .map(|list| marks::covers_text(&list))
        .unwrap_or_default()
}

fn findings_error(error: FindingsError) -> AppError {
    match error {
        FindingsError::TooMany => AppError::invalid(Field::Link, Reason::TooMany),
        FindingsError::TooManyPictures => AppError::invalid(Field::Picture, Reason::TooMany),
        FindingsError::Crypto(error) => crypto_error(error),
    }
}

/// What a developer sees of a finding. `None` for a draft, which nobody else ever sees.
fn candidate(row: FindingRow, projects: &HashMap<String, String>) -> Option<Candidate> {
    let state = match row.state {
        FindingState::Draft => return None,
        FindingState::Open => SharedState::Open,
        FindingState::Fixed => SharedState::Fixed,
        FindingState::Done => SharedState::Done,
    };
    let returned = row.round > 1 && state != SharedState::Done;
    Some(Candidate {
        item: SharedFinding {
            key: finding_key(&row.id),
            kind: row.kind,
            title: row.title,
            expected: row.expected,
            note: if returned {
                row.return_note
            } else {
                String::new()
            },
            project: row
                .project_id
                .and_then(|id| projects.get(&id).cloned())
                .unwrap_or_default(),
            app: row.app,
            address: row.address,
            page: row.page_title,
            system: row.system,
            found_at: row.created_at,
            state,
            round: row.round,
            by: row.marked_by.unwrap_or_default(),
            picture: None,
            seen: None,
            more: Vec::new(),
            urgent: row.urgent,
            talk: SharedMessage::last_of(&row.talk),
        },
        id: row.id,
        pictures: row.pictures.into_iter().map(Drawn::of).collect(),
    })
}

/// The Space of a link's item, and the name the link carries: "Office", or "New checkout" alone, since a Space is often a private
/// label (D-193).
fn scope(conn: &Connection, kind: ShareKind, item_id: &str) -> Result<(String, String), AppError> {
    let space_name = |id: &str| {
        spaces::get(conn, id)?
            .map(|space| space.name)
            .ok_or_else(|| AppError::not_found(Entity::Space))
    };
    if kind == ShareKind::Project {
        let project =
            projects::get(conn, item_id)?.ok_or_else(|| AppError::not_found(Entity::Project))?;
        Ok((project.space_id, project.name))
    } else {
        Ok((item_id.to_owned(), space_name(item_id)?))
    }
}

/// The findings a link of this item is about, oldest first, whatever their state but without drafts.
fn candidates(
    conn: &Connection,
    kind: ShareKind,
    item_id: &str,
) -> Result<Vec<Candidate>, AppError> {
    let (space_id, _) = scope(conn, kind, item_id)?;
    let names: HashMap<String, String> = projects::list(conn)?
        .into_iter()
        .map(|project| (project.id, project.name))
        .collect();
    let mut found: Vec<Candidate> = findings_store::list(conn, Some(&space_id))?
        .into_iter()
        .filter(|row| kind != ShareKind::Project || row.project_id.as_deref() == Some(item_id))
        .filter_map(|row| candidate(row, &names))
        .collect();
    found.sort_by(|a, b| (a.item.found_at, &a.id).cmp(&(b.item.found_at, &b.id)));
    Ok(found)
}

/// Those that belong in the list: everything that is not done, and what is done but was in the link before.
fn belonging(all: Vec<Candidate>, before: &[Published]) -> Vec<Candidate> {
    let known: HashSet<&str> = before.iter().map(|one| one.finding_id.as_str()).collect();
    all.into_iter()
        .filter(|one| one.item.state != SharedState::Done || known.contains(one.id.as_str()))
        .collect()
}

/// The published list with the states as they are now, without findings that left (deleted, or moved out of it).
fn with_states(before: &[Published], now: &[Candidate]) -> Vec<Published> {
    let now: HashMap<&str, &Candidate> = now.iter().map(|one| (one.id.as_str(), one)).collect();
    before
        .iter()
        .filter_map(|one| {
            let current = now.get(one.finding_id.as_str())?;
            Some(Published {
                item: one.item.with_state_of(&current.item),
                ..one.clone()
            })
        })
        .collect()
}

/// Whether the pictures of a done finding were let go here; the link keeps those it has.
fn let_go(one: &Candidate, before: &Published) -> bool {
    one.pictures.is_empty() && one.item.state == SharedState::Done && !before.pictures.is_empty()
}

/// Whether a link has the pictures a finding has now, in the same order. The copy of a picture gets a new name when its
/// recording changes, so this says it of recordings too.
fn same_pictures(one: &Candidate, before: &Published) -> bool {
    let now = one.pictures.iter().map(|picture| &picture.source);
    now.eq(before.pictures.iter().map(|picture| &picture.source))
}

fn new_file_id() -> String {
    share_crypto::to_base64url(&random::<16>())
}

/// The ids of the files a list names.
fn named(list: &[Published]) -> HashSet<&str> {
    list.iter()
        .flat_map(|one| one.item.pictures())
        .flat_map(SharedPicture::files)
        .collect()
}

pub(super) fn key_of(row: &ShareRow) -> Result<Vec<u8>, AppError> {
    share_crypto::from_base64url(&row.key).map_err(AppError::storage)
}

fn seal(key: &[u8], plain: &[u8], aad: &[u8]) -> Result<Vec<u8>, AppError> {
    share_crypto::seal_as(key, &random::<NONCE_LENGTH>(), plain, aad).map_err(crypto_error)
}

fn seal_list(key: &[u8], plain: &[u8]) -> Result<Vec<u8>, AppError> {
    share_crypto::seal(key, &random::<NONCE_LENGTH>(), plain).map_err(crypto_error)
}

impl Services {
    pub(super) fn share_lock(&self) -> MutexGuard<'_, ()> {
        self.share_push
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// A backup was restored at this start: the links of findings wait for "Update link" (D-165).
    pub fn share_findings_restored(&self) -> Result<(), AppError> {
        self.write(|tx, _, _| Ok(store::hold_after_restore(tx)?))?;
        Ok(())
    }

    /// What a new link of this item would show, and why it cannot be made. Nothing is sent.
    pub fn share_findings_offer(
        &self,
        kind: ShareKind,
        item_id: &str,
    ) -> Result<FindingsOffer, AppError> {
        let (title, list) = self.new_list(kind, item_id)?;
        let problem = if list.is_empty() {
            Some(FindingsProblem::Empty)
        } else {
            findings_payload(&title, &list, Readers::Answer, self.moment().now_ms)
                .err()
                .map(FindingsProblem::from)
        };
        let has_place = |one: &SharedFinding| {
            [&one.app, &one.address, &one.page, &one.system]
                .iter()
                .any(|text| !text.is_empty())
        };
        let pictures = || list.iter().flat_map(SharedFinding::pictures);
        Ok(FindingsOffer {
            findings: list.len() as u32,
            pictures: pictures().count() as u32,
            recordings: pictures().filter(|one| one.video.is_some()).count() as u32,
            places: list.iter().any(has_place),
            problem,
        })
    }

    /// The payload a new link would carry, for the preview. Its pictures have the ids they have here, because they have
    /// no other yet; `findings_picture` has them.
    pub(super) fn share_findings_preview(
        &self,
        kind: ShareKind,
        item_id: &str,
    ) -> Result<String, AppError> {
        let (title, list) = self.new_list(kind, item_id)?;
        if list.is_empty() {
            return Err(AppError::invalid(Field::Link, Reason::Empty));
        }
        let bytes = findings_payload(&title, &list, Readers::Answer, self.moment().now_ms)
            .map_err(findings_error)?;
        String::from_utf8(bytes).map_err(AppError::storage)
    }

    fn new_list(
        &self,
        kind: ShareKind,
        item_id: &str,
    ) -> Result<(String, Vec<SharedFinding>), AppError> {
        if !kind.shows_findings() {
            return Err(AppError::invalid(Field::Link, Reason::Invalid));
        }
        self.draw_missing(kind, item_id)?;
        let (title, found) = self.read(|conn, _| {
            Ok((
                scope(conn, kind, item_id)?.1,
                belonging(candidates(conn, kind, item_id)?, &[]),
            ))
        })?;
        let list = found
            .into_iter()
            .map(|one| {
                let pictures = one
                    .pictures
                    .iter()
                    .filter(|picture| self.is_drawn(&one.id, picture))
                    .map(|picture| {
                        let parts = if self.is_playable(&one.id, picture) {
                            (0..picture.parts().count())
                                .map(|index| format!("{}-{index}", picture.id))
                                .collect()
                        } else {
                            Vec::new()
                        };
                        picture.named(picture.id.clone(), parts)
                    })
                    .collect();
                one.item.with_pictures(pictures)
            })
            .collect();
        Ok((title, list))
    }

    /// Draws the copies that are missing, as after a restored backup: the list on this Mac does so when it shows one, and
    /// without it a link would silently have no picture. One without its original stays without.
    fn draw_missing(&self, kind: ShareKind, item_id: &str) -> Result<(), AppError> {
        let found = self.read(|conn, _| candidates(conn, kind, item_id))?;
        for one in &found {
            for picture in &one.pictures {
                if !self.is_drawn(&one.id, picture) {
                    let _ = self.findings_picture(&picture.id, PictureSize::Shared);
                }
            }
        }
        Ok(())
    }

    /// Whether the copy to send is there.
    fn is_drawn(&self, finding: &str, picture: &Drawn) -> bool {
        self.pictures.readable(finding, &picture.source).is_some()
    }

    /// Whether its recording is there. Without it the picture goes alone.
    fn is_playable(&self, finding: &str, picture: &Drawn) -> bool {
        picture
            .video
            .as_ref()
            .is_some_and(|video| self.pictures.readable(finding, &video.file).is_some())
    }

    /// Whether what a file at the service was made from (`FileRow::source`) is still here.
    fn is_here(&self, file: &FileRow) -> bool {
        let source = recording::source_part(&file.source).map_or(&*file.source, |(whole, _)| whole);
        self.pictures.readable(&file.finding_id, source).is_some()
    }

    /// The bytes of a file as they are sent: a drawn copy, or a piece of a recording.
    fn bytes_to_send(&self, file: &FileRow) -> Option<Vec<u8>> {
        let read = |name: &str| self.pictures.read(&file.finding_id, name).ok();
        match recording::source_part(&file.source) {
            Some((whole, index)) => recording::part(&read(whole)?, index).map(<[u8]>::to_vec),
            None => read(&file.source),
        }
    }

    /// Makes a link that shows the findings of a project or a Space (D-157). Every step before the last leaves either
    /// nothing or a link that says "being prepared", which is taken back when a later step fails. `progress` hears how many
    /// pictures arrived, of how many.
    pub fn share_findings_create(
        &self,
        kind: ShareKind,
        item_id: &str,
        ask: FindingsLink,
        progress: &(dyn Fn(usize, usize) + Sync),
    ) -> Result<Share, AppError> {
        if !kind.shows_findings() {
            return Err(AppError::invalid(Field::Link, Reason::Invalid));
        }
        let days = match ask.days {
            None => MAX_DAYS,
            Some(days) => Expiry::from_days(days)
                .ok_or_else(|| AppError::invalid(Field::Expiry, Reason::Invalid))?
                .days(),
        };
        self.require_sharing_on()?;
        let _one_at_a_time = self.share_lock();
        self.draw_missing(kind, item_id)?;

        let (title, found, now_ms) = self.read(|conn, moment| {
            let live = store::current(conn, kind.as_str(), item_id)?
                .is_some_and(|row| row.stored == Stored::Active && row.expires_at > moment.now_ms);
            if live {
                return Err(AppError::invalid(Field::Link, Reason::AlreadyShared));
            }
            let found = belonging(candidates(conn, kind, item_id)?, &[]);
            Ok((scope(conn, kind, item_id)?.1, found, moment.now_ms))
        })?;
        if found.is_empty() {
            return Err(AppError::invalid(Field::Link, Reason::Empty));
        }
        let (list, uploads) = self.planned(found, &[], &[]);
        // Said before anything is sent: too many, too many pictures, too large.
        let items: Vec<SharedFinding> = list.iter().map(|one| one.item.clone()).collect();
        findings_payload(
            &title,
            &items,
            Readers::of(ask.answers, ask.writing),
            now_ms,
        )
        .map_err(findings_error)?;

        let key = random::<KEY_LENGTH>();
        let hash = mark_hash(&mark_token(&key).map_err(crypto_error)?);
        let empty = preparing_payload(&title, now_ms).map_err(findings_error)?;
        let created = self
            .share
            .create(
                &seal_list(&key, &empty)?,
                PREPARING_DAYS,
                ask.answers.then_some(hash.as_str()),
            )
            .map_err(|error| UpdateFailed::from(error).error)?;
        if !is_valid_id(&created.id) || !is_valid_token(&created.delete_token) {
            return Err(AppError::Service);
        }
        let row = ShareRow {
            id: created.id,
            kind,
            item_id: item_id.to_owned(),
            title,
            key: share_crypto::to_base64url(&key),
            delete_token: created.delete_token,
            expires_at: created.expires_at,
            created_at: now_ms,
            updated_at: now_ms,
            stored: Stored::Preparing,
            shared_hash: None,
            auto_sync: false,
            sync_issue: None,
            docs: 0,
            items: 0,
            answers: ask.answers,
            writing: ask.writing,
            until_done: ask.days.is_none(),
            pending: true,
        };
        let made = self
            .insert_preparing(&row)
            .map_err(UpdateFailed::from)
            .and_then(|()| self.finish_new(&row, list, uploads, days, progress));
        match made {
            Ok(share) => Ok(share),
            Err(failed) => {
                // Nothing half made stays: what cannot be taken back now is taken back later (`shares_flush`).
                let _ = self
                    .write(|tx, moment, _| Ok(shares::set_removing(tx, &row.id, moment.now_ms)?));
                let _ = self.take_back(&row);
                Err(failed.error)
            }
        }
    }

    fn insert_preparing(&self, row: &ShareRow) -> Result<(), AppError> {
        self.write(|tx, moment, _| {
            if let Some(old) = store::current(tx, row.kind.as_str(), &row.item_id)? {
                if old.stored == Stored::Preparing {
                    // The lock is ours, so nobody is making it any more.
                    shares::set_removing(tx, &old.id, moment.now_ms)?;
                } else {
                    // It ended: the service has forgotten it.
                    shares::delete(tx, &old.id)?;
                }
            }
            Ok(shares::insert(tx, row)?)
        })
    }

    fn finish_new(
        &self,
        row: &ShareRow,
        list: Vec<Published>,
        uploads: Vec<FileRow>,
        days: u32,
        progress: &(dyn Fn(usize, usize) + Sync),
    ) -> Result<Share, UpdateFailed> {
        self.send_pictures(row, &uploads, progress)?;
        self.publish(row, list)?;
        self.push_list(&row.id, Some(days))?;
        self.findings_view(&row.id).map_err(UpdateFailed::from)
    }

    /// The list as it should be now and the pictures that have to be sent for it. A picture that arrived already is used
    /// again. A new one gets a new id while there is room for it; otherwise it takes the place of the one it replaces.
    fn planned(
        &self,
        found: Vec<Candidate>,
        before: &[Published],
        files: &[FileRow],
    ) -> (Vec<Published>, Vec<FileRow>) {
        let before: HashMap<&str, &Published> = before
            .iter()
            .map(|one| (one.finding_id.as_str(), one))
            .collect();
        let old_file = |finding: &str, picture: &Drawn| {
            let old = before.get(finding).and_then(|old| old.file_of(&picture.id));
            old.map(str::to_owned)
        };
        // Pictures that replace none cannot do without a new id, so their room is kept free.
        let fresh = fresh_files(&found, &before, files);
        let crowded = files.len() + fresh > MAX_FILES;
        let mut room = MAX_FILES.saturating_sub(files.len() + fresh);
        let mut taken: HashSet<String> = HashSet::new();
        let mut uploads: Vec<FileRow> = Vec::new();
        let mut file_for = |finding: &str, source: &str, old: Option<String>| {
            if let Some(file) = files.iter().find(|file| has_arrived(file, finding, source)) {
                return file.file_id.clone();
            }
            let file_id = match old {
                Some(file) if room == 0 => file,
                Some(_) => {
                    room -= 1;
                    new_file_id()
                }
                // After a restored backup every picture counts as not sent, but has its place.
                None => files
                    .iter()
                    .find(|file| {
                        crowded
                            && file.finding_id == finding
                            && file.sent_at.is_none()
                            && !taken.contains(&file.file_id)
                    })
                    .map_or_else(new_file_id, |file| file.file_id.clone()),
            };
            taken.insert(file_id.clone());
            uploads.push(FileRow {
                file_id: file_id.clone(),
                finding_id: finding.to_owned(),
                source: source.to_owned(),
                sent_at: None,
            });
            file_id
        };
        let list = found
            .into_iter()
            .map(|one| {
                if let Some(old) = before.get(one.id.as_str())
                    && let_go(&one, old)
                {
                    let pictures = old.item.pictures().cloned().collect();
                    return Published {
                        item: one.item.with_pictures(pictures),
                        ..(*old).clone()
                    };
                }
                let mut shown = Vec::new();
                let mut pictures = Vec::new();
                for picture in &one.pictures {
                    let file = self
                        .is_drawn(&one.id, picture)
                        .then(|| file_for(&one.id, &picture.source, old_file(&one.id, picture)));
                    if let Some(file) = &file {
                        // A piece never takes the place of another: whoever plays the recording just then would get both.
                        let parts = if self.is_playable(&one.id, picture) {
                            picture
                                .parts()
                                .map(|part| file_for(&one.id, &part, None))
                                .collect()
                        } else {
                            Vec::new()
                        };
                        shown.push(picture.named(file.clone(), parts));
                    }
                    pictures.push(picture.published(file));
                }
                Published {
                    item: one.item.with_pictures(shown),
                    finding_id: one.id,
                    pictures,
                }
            })
            .collect();
        (list, uploads)
    }

    /// Sends pictures, a few at a time. Stops at the first that fails; those that arrived are remembered and not sent
    /// again.
    fn send_pictures(
        &self,
        row: &ShareRow,
        uploads: &[FileRow],
        progress: &(dyn Fn(usize, usize) + Sync),
    ) -> Result<(), UpdateFailed> {
        if uploads.is_empty() {
            return Ok(());
        }
        self.write(|tx, _, _| {
            for file in uploads {
                store::will_send(tx, &row.id, file)?;
            }
            Ok(())
        })?;
        let key = key_of(row)?;
        let next = AtomicUsize::new(0);
        let arrived = AtomicUsize::new(0);
        let failed: Mutex<Option<UpdateFailed>> = Mutex::new(None);
        let failure = || failed.lock().unwrap_or_else(PoisonError::into_inner);
        progress(0, uploads.len());
        std::thread::scope(|threads| {
            for _ in 0..AT_ONCE.min(uploads.len()) {
                threads.spawn(|| {
                    while failure().is_none()
                        && let Some(file) = uploads.get(next.fetch_add(1, Ordering::SeqCst))
                    {
                        match self.send_picture(row, &key, file) {
                            Ok(()) => {
                                let count = arrived.fetch_add(1, Ordering::SeqCst) + 1;
                                progress(count, uploads.len());
                            }
                            Err(error) => {
                                failure().get_or_insert(error);
                            }
                        }
                    }
                });
            }
        });
        match failed.into_inner().unwrap_or_else(PoisonError::into_inner) {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }

    fn send_picture(&self, row: &ShareRow, key: &[u8], file: &FileRow) -> Result<(), UpdateFailed> {
        // Drawn again in this very moment, so the file of the plan is gone: the next try takes the new one.
        let bytes = self.bytes_to_send(file).ok_or(AppError::Conflict {
            entity: Entity::Finding,
        })?;
        let blob = seal(key, &bytes, &file_aad(&file.file_id))?;
        self.share
            .put_file(&row.id, &row.delete_token, &file.file_id, &blob)
            .map_err(|error| self.failed(row, error))?;
        self.write(|tx, moment, _| {
            Ok(store::set_file_sent(
                tx,
                &row.id,
                &file.file_id,
                moment.now_ms,
            )?)
        })?;
        Ok(())
    }

    /// What a failed call means for a link: one the service does not know any more is forgotten here too.
    pub(super) fn failed(&self, row: &ShareRow, error: TransportError) -> UpdateFailed {
        if error == TransportError::Gone {
            if let Err(error) = self.write(|tx, _, _| Ok(shares::delete(tx, &row.id)?)) {
                return error.into();
            }
            return AppError::not_found(Entity::Share).into();
        }
        error.into()
    }

    /// Writes the list the service is to have. The states are read again in the same transaction, because sending pictures
    /// takes a while; a finding that left meanwhile is not in it.
    fn publish(&self, row: &ShareRow, list: Vec<Published>) -> Result<(), AppError> {
        self.write(|tx, _, _| {
            let now = existing(tx, &row.id)?;
            if now.stored == Stored::Removing {
                return Err(AppError::not_found(Entity::Share));
            }
            let (_, title) = scope(tx, row.kind, &row.item_id)?;
            let list = with_states(&list, &candidates(tx, row.kind, &row.item_id)?);
            store::set_published(tx, &row.id, &title, &list)?;
            Ok(())
        })
    }

    /// Sends the list as it is stored, with whether readers may answer. A link that was being prepared is live after it.
    fn push_list(&self, id: &str, days: Option<u32>) -> Result<(), UpdateFailed> {
        let (row, list, mut seen, now_ms) = self.read(|conn, moment| {
            Ok((
                existing(conn, id)?,
                store::published(conn, id)?,
                store::seen_answers(conn, id)?,
                moment.now_ms,
            ))
        })?;
        let key = key_of(&row)?;
        let hash = mark_hash(&mark_token(&key).map_err(crypto_error)?);
        let items: Vec<SharedFinding> = list
            .into_iter()
            .map(|one| SharedFinding {
                seen: seen.remove(&one.finding_id),
                ..one.item
            })
            .collect();
        let payload =
            findings_payload(&row.title, &items, row.readers(), now_ms).map_err(|error| {
                UpdateFailed {
                    why: Failure::TooLarge,
                    error: findings_error(error),
                }
            })?;
        let terms = Terms {
            mark: Some(if row.answers { &hash } else { NO_ANSWERS }),
            days,
        };
        let ends = self
            .share
            .update(
                &row.id,
                &row.delete_token,
                &seal_list(&key, &payload)?,
                terms,
            )
            .map_err(|error| self.failed(&row, error))?;
        self.write(|tx, _, _| {
            if store::set_list_sent(tx, &row.id, now_ms, ends)? {
                Ok(())
            } else {
                Err(AppError::not_found(Entity::Share))
            }
        })?;
        Ok(())
    }

    /// "Update link": new findings and edits go to the readers. First the pictures, then the list, then the old pictures
    /// are deleted. The caller holds the lock and knows the link is live.
    pub(super) fn findings_update(
        &self,
        row: &ShareRow,
        now_ms: i64,
    ) -> Result<Share, UpdateFailed> {
        // What is owed goes first. It also makes room: what no list names is deleted. A list that waits for the person is
        // not sent as it was: after a restored backup it would take the pictures away before the new ones are there.
        if !row.is_held() {
            match self.settle(&row.id, true) {
                Ok(_) => {}
                // The list as it was has grown too large; the texts may be shorter now.
                Err(failed) if failed.why == Failure::TooLarge => {}
                Err(failed) => return Err(failed),
            }
        }
        self.draw_missing(row.kind, &row.item_id)?;
        let (found, mut before, mut files) = self.read(|conn, _| {
            let before = store::published(conn, &row.id)?;
            let found = belonging(candidates(conn, row.kind, &row.item_id)?, &before);
            Ok((found, before, store::files(conn, &row.id)?))
        })?;
        // Pictures the person removed leave first when the new ones have no room beside them.
        if let Some(less) = without_removed(&found, &before, &files) {
            self.publish(row, less)?;
            self.push_list(&row.id, None)?;
            self.delete_unnamed(row)?;
            (before, files) = self.read(|conn, _| {
                Ok((
                    store::published(conn, &row.id)?,
                    store::files(conn, &row.id)?,
                ))
            })?;
        }
        let (list, uploads) = self.planned(found, &before, &files);
        let items: Vec<SharedFinding> = list.iter().map(|one| one.item.clone()).collect();
        findings_payload(&row.title, &items, row.readers(), now_ms).map_err(|error| {
            UpdateFailed {
                why: Failure::TooLarge,
                error: findings_error(error),
            }
        })?;
        self.send_pictures(row, &uploads, &|_, _| {})?;
        self.publish(row, list)?;
        self.push_list(&row.id, None)?;
        // The readers have it. What could not be tidied is tidied by the next pass.
        let _ = self.delete_unnamed(row);
        Ok(self.findings_view(&row.id)?)
    }

    fn findings_view(&self, id: &str) -> Result<Share, AppError> {
        let (row, now_ms) = self.read(|conn, moment| Ok((existing(conn, id)?, moment.now_ms)))?;
        let drift = self.findings_drift(&row, now_ms)?;
        Ok(view_of(&row, now_ms, drift))
    }

    /// How the findings differ from what their link shows, apart from states, which are sent by themselves.
    pub(super) fn findings_drift(&self, row: &ShareRow, now_ms: i64) -> Result<Drift, AppError> {
        if state_of(row.stored, row.expires_at, now_ms) != ShareState::Active {
            return Ok(Drift::default());
        }
        let (title, before, found) = self.read(|conn, _| {
            let before = store::published(conn, &row.id)?;
            let found = belonging(candidates(conn, row.kind, &row.item_id)?, &before);
            Ok((scope(conn, row.kind, &row.item_id)?.1, before, found))
        })?;
        let shown: HashMap<&str, &Published> = before
            .iter()
            .map(|one| (one.finding_id.as_str(), one))
            .collect();
        let mut drift = Drift {
            changed: title != row.title,
            uncovered: false,
        };
        for one in &found {
            let Some(old) = shown.get(one.id.as_str()) else {
                drift.changed = true;
                continue;
            };
            let same = let_go(one, old) || same_pictures(one, old);
            if !same || !old.item.with_state_of(&one.item).says_the_same(&one.item) {
                drift.changed = true;
            }
            drift.uncovered |= one
                .pictures
                .iter()
                .any(|now| shows_covered(old, &now.id, &now.covers, row.is_held()));
        }
        Ok(drift)
    }

    /// What live links still show of this finding that was covered or removed here.
    pub fn share_uncovered(&self, finding_id: &str) -> Result<StillShown, AppError> {
        self.read(|conn, moment| {
            let Some(row) = findings_store::get(conn, finding_id)? else {
                return Ok(StillShown::default());
            };
            let links = store::of_finding(conn, finding_id, moment.now_ms)?;
            let covered = |picture: &PictureRow| {
                let covers = covers_of(picture);
                links
                    .iter()
                    .any(|link| shows_covered(&link.shown, &picture.id, &covers, link.held))
            };
            let is_here = |id: &str| row.pictures.iter().any(|picture| picture.id == id);
            let mut recording = false;
            for link in &links {
                recording |= shows_old_recording(conn, link, &row)?;
            }
            Ok(StillShown {
                recording,
                uncovered: (1..)
                    .zip(&row.pictures)
                    .filter(|(_, picture)| covered(picture))
                    .map(|(number, _)| number)
                    .collect(),
                // Those of a finding that is done are let go by themselves, and stay in the link.
                removed: row.state != FindingState::Done
                    && links
                        .iter()
                        .flat_map(|link| &link.shown.pictures)
                        .any(|old| old.file.is_some() && !is_here(&old.id)),
            })
        })
    }

    /// "Update link" for every live link that shows this finding. Returns those links.
    pub fn share_update_finding(&self, finding_id: &str) -> Result<Vec<Share>, AppError> {
        let links =
            self.read(|conn, moment| Ok(store::of_finding(conn, finding_id, moment.now_ms)?))?;
        // Each is tried: one that fails is no reason to leave a picture without its cover in the others.
        let updated: Vec<_> = links
            .iter()
            .map(|link| self.share_update(&link.share_id))
            .collect();
        updated.into_iter().collect()
    }

    /// Lets readers mark findings as fixed, or stops that. Kept here at once; when the service cannot be reached the link
    /// says it is waiting, and it is told later.
    pub fn share_set_answers(&self, id: &str, on: bool) -> Result<Share, AppError> {
        self.set_for_readers(id, |tx| Ok(store::set_answers(tx, id, on)?))
    }

    /// Lets readers write, or stops that (D-179). What they wrote stays.
    pub fn share_set_writing(&self, id: &str, on: bool) -> Result<Share, AppError> {
        self.set_for_readers(id, |tx| Ok(store::set_writing(tx, id, on)?))
    }

    fn set_for_readers(
        &self,
        id: &str,
        set: impl Fn(&Connection) -> Result<bool, AppError>,
    ) -> Result<Share, AppError> {
        self.require_sharing_on()?;
        let _one_at_a_time = self.share_lock();
        let held = self.write(|tx, moment, _| {
            let row = existing(tx, id)?;
            if !row.kind.shows_findings() {
                return Err(AppError::invalid(Field::Link, Reason::Invalid));
            }
            match state_of(row.stored, row.expires_at, moment.now_ms) {
                ShareState::Removing => Err(AppError::not_found(Entity::Share)),
                ShareState::Expired => Err(AppError::invalid(Field::Expiry, Reason::Expired)),
                ShareState::Active => {
                    set(tx)?;
                    Ok(row.is_held())
                }
            }
        })?;
        // It goes along when the person updates the link, which it says it needs.
        if held {
            return self.findings_view(id);
        }
        match self.settle(id, true) {
            Ok(_) => {}
            Err(failed) if failed.why == Failure::Unreachable => {}
            Err(failed) => return Err(failed.error),
        }
        self.findings_view(id)
    }

    /// One look at every live link of findings: sends states that changed, tidies pictures, moves the end of a link that
    /// works until everything is done, and sends pictures again before the bucket drops them. Without such a link, or when
    /// nothing is due, it makes no request.
    pub fn share_findings_pass(&self) -> Result<FindingsReport, AppError> {
        let mut report = FindingsReport::default();
        if !self.shares_enabled()? {
            return Ok(report);
        }
        let links = self.read(|conn, moment| Ok(store::live(conn, moment.now_ms)?))?;
        report.live = !links.is_empty();
        for row in links {
            let _one_at_a_time = self.share_lock();
            match self.look_after(&row.id) {
                Ok(touched) => {
                    if touched {
                        report.touched.push(row.id);
                    }
                }
                Err(failed) => {
                    report.touched.push(row.id.clone());
                    match failed.why {
                        Failure::Unreachable => {
                            report.waiting = true;
                            break;
                        }
                        Failure::Refused => {
                            self.write(|tx, _, _| {
                                let refused = Some(SyncIssue::Refused);
                                Ok(shares::set_sync_issue(tx, &row.id, refused)?)
                            })?;
                        }
                        // It was taken back or forgotten meanwhile, or cannot be read: the other links go on.
                        Failure::TooLarge | Failure::Other => {}
                    }
                }
            }
        }
        Ok(report)
    }

    fn look_after(&self, id: &str) -> Result<bool, UpdateFailed> {
        let mut touched = match self.settle(id, false) {
            Ok(touched) => touched,
            // Notes and states made it larger, and the person has to shorten something. The link itself lives on.
            Err(failed) if failed.why == Failure::TooLarge => self.write(|tx, _, _| {
                let large = Some(SyncIssue::TooLarge);
                let news = existing(tx, id)?.sync_issue != large;
                shares::set_sync_issue(tx, id, large)?;
                Ok(news)
            })?,
            Err(failed) => return Err(failed),
        };
        let (row, list, space_lives, now_ms) = self.read(|conn, moment| {
            let row = existing(conn, id)?;
            let (space_id, _) = scope(conn, row.kind, &row.item_id)?;
            Ok((
                row,
                store::published(conn, id)?,
                store::space_is_live(conn, &space_id)?,
                moment.now_ms,
            ))
        })?;
        if row.sync_issue == Some(SyncIssue::Refused) {
            return Ok(touched);
        }
        let mut expires_at = row.expires_at;
        let open = list.iter().any(|one| one.item.state != SharedState::Done);
        // The links of an archived Space end by themselves.
        if row.until_done && open && space_lives && end_must_move(expires_at, now_ms) {
            expires_at = self
                .share
                .extend(&row.id, &row.delete_token, MAX_DAYS)
                .map_err(|error| self.failed(&row, error))?;
            self.write(|tx, _, _| Ok(shares::set_expires_at(tx, id, expires_at)?))?;
            touched = true;
        }
        if self.refresh_pictures(&row, list, expires_at, now_ms)? {
            self.settle(id, false)?;
            touched = true;
        }
        Ok(touched)
    }

    /// Sends again the pictures the bucket would drop before the link ends. One that is not on this Mac any more (its marks
    /// changed and were not published, or it was let go) leaves the list on its last day. True when the list changed.
    fn refresh_pictures(
        &self,
        row: &ShareRow,
        list: Vec<Published>,
        expires_at: i64,
        now_ms: i64,
    ) -> Result<bool, UpdateFailed> {
        let files: HashMap<String, FileRow> = self
            .read(|conn, _| Ok(store::files(conn, &row.id)?))?
            .into_iter()
            .map(|file| (file.file_id.clone(), file))
            .collect();
        let mut again = Vec::new();
        let mut lost = HashSet::new();
        for file_id in named(&list) {
            let Some(file) = files.get(file_id) else {
                continue;
            };
            let age = picture_age(file.sent_at, expires_at, now_ms);
            if age == PictureAge::Fine {
                continue;
            }
            if self.is_here(file) {
                again.push(file.clone());
            } else if age == PictureAge::LastDay {
                lost.insert(file_id.to_owned());
            }
        }
        // One after the other: nobody waits for it, and what arrived is kept when a later one fails.
        let key = key_of(row)?;
        for file in &again {
            self.send_picture(row, &key, file)?;
        }
        if lost.is_empty() {
            return Ok(false);
        }
        let list: Vec<Published> = list
            .into_iter()
            .map(|one| one.without(|file| lost.contains(file)))
            .collect();
        self.write(|tx, _, _| Ok(store::set_published(tx, &row.id, &row.title, &list)?))?;
        Ok(true)
    }

    /// Brings the states of the list up to date and sends it when the service may not have it, then deletes the pictures
    /// it does not name. A link the service refused is left alone unless `asked` by the person. True when anything
    /// changed.
    fn settle(&self, id: &str, asked: bool) -> Result<bool, UpdateFailed> {
        let (row, moved) = self.write(|tx, _, _| {
            let row = existing(tx, id)?;
            // Nothing of it is sent below, so nothing is put in the list as if it were (D-212).
            if row.sync_issue == Some(SyncIssue::Refused) && !asked {
                return Ok((row, false));
            }
            let before = store::published(tx, id)?;
            let now = with_states(&before, &candidates(tx, row.kind, &row.item_id)?);
            let moved = now != before;
            if moved {
                store::set_published(tx, id, &row.title, &now)?;
            }
            Ok((existing(tx, id)?, moved))
        })?;
        if row.sync_issue == Some(SyncIssue::Refused) && !asked {
            return Ok(false);
        }
        if row.pending {
            self.push_list(id, None)?;
        }
        self.delete_unnamed(&row)?;
        Ok(moved || row.pending)
    }

    /// Deletes the pictures at the service that its list does not name. One that arrived for an update that then failed
    /// stays: the next try uses it.
    fn delete_unnamed(&self, row: &ShareRow) -> Result<(), UpdateFailed> {
        let (now, list, found, files) = self.read(|conn, _| {
            Ok((
                existing(conn, &row.id)?,
                store::published(conn, &row.id)?,
                candidates(conn, row.kind, &row.item_id)?,
                store::files(conn, &row.id)?,
            ))
        })?;
        if now.pending {
            // The service may still show the list before this one, with those very pictures.
            return Ok(());
        }
        let named = named(&list);
        let wanted: HashSet<(&str, String)> = found
            .iter()
            .filter(|one| one.item.state != SharedState::Done)
            .flat_map(|one| {
                let pictures = one.pictures.iter();
                pictures
                    .flat_map(|picture| picture.parts().chain([picture.source.clone()]))
                    .map(|source| (one.id.as_str(), source))
            })
            .collect();
        let keep = |file: &FileRow| {
            named.contains(file.file_id.as_str())
                || (file.sent_at.is_some()
                    && wanted.contains(&(file.finding_id.as_str(), file.source.clone())))
        };
        for file in files.iter().filter(|file| !keep(file)) {
            self.share
                .delete_file(&row.id, &row.delete_token, &file.file_id)
                .map_err(|error| self.failed(row, error))?;
            self.write(|tx, _, _| Ok(store::forget_file(tx, &row.id, &file.file_id)?))?;
        }
        Ok(())
    }
}

fn has_arrived(file: &FileRow, finding: &str, source: &str) -> bool {
    file.finding_id == finding && file.source == source && file.sent_at.is_some()
}

/// How many files need room of their own: pictures that replace none in the link, and pieces of recordings it does not have.
fn fresh_files(
    found: &[Candidate],
    before: &HashMap<&str, &Published>,
    files: &[FileRow],
) -> usize {
    let is_new =
        |finding: &str, source: &str| !files.iter().any(|file| has_arrived(file, finding, source));
    found
        .iter()
        .flat_map(|one| one.pictures.iter().map(move |picture| (one, picture)))
        .map(|(one, picture)| {
            let old = before.get(one.id.as_str());
            let alone = old.and_then(|old| old.file_of(&picture.id)).is_none();
            let parts = picture.parts().filter(|part| is_new(&one.id, part)).count();
            usize::from(alone) + parts
        })
        .sum()
}

/// The list a link has, without the pictures and recordings that are not here any more, when the service has no room for the
/// new ones beside them. `None` when there is room, or nothing was removed.
fn without_removed(
    found: &[Candidate],
    before: &[Published],
    files: &[FileRow],
) -> Option<Vec<Published>> {
    let shown: HashMap<&str, &Published> = before
        .iter()
        .map(|one| (one.finding_id.as_str(), one))
        .collect();
    if files.len() + fresh_files(found, &shown, files) <= MAX_FILES {
        return None;
    }
    let now: HashMap<&str, &Candidate> = found.iter().map(|one| (one.id.as_str(), one)).collect();
    let mut removed: HashSet<&str> = HashSet::new();
    for old in before {
        let Some(one) = now.get(old.finding_id.as_str()) else {
            continue;
        };
        if let_go(one, old) {
            continue;
        }
        let gone = old
            .pictures
            .iter()
            .filter(|picture| !one.pictures.iter().any(|now| now.id == picture.id));
        removed.extend(gone.filter_map(|picture| picture.file.as_deref()));
        let parts: HashSet<String> = one.pictures.iter().flat_map(Drawn::parts).collect();
        let named = old
            .item
            .pictures()
            .filter_map(|picture| picture.video.as_ref());
        for part in named.flat_map(|video| &video.parts) {
            let is_here = files
                .iter()
                .any(|file| file.file_id == *part && parts.contains(&file.source));
            if !is_here {
                removed.insert(part);
            }
        }
    }
    (!removed.is_empty()).then(|| {
        before
            .iter()
            .map(|one| one.clone().without(|file| removed.contains(file)))
            .collect()
    })
}

/// Whether a link plays a recording for a picture of this finding that is not the one it has now.
fn shows_old_recording(
    conn: &Connection,
    link: &Showing,
    row: &FindingRow,
) -> Result<bool, AppError> {
    let files = store::files(conn, &link.share_id)?;
    // What a file is made from is known by its name at the service; the list has only those.
    let source = |part: &str| {
        let file = files.iter().find(|file| file.file_id == part)?;
        recording::source_part(&file.source).map(|(whole, _)| whole.to_owned())
    };
    Ok(link.shown.item.pictures().any(|shown| {
        let Some(first) = shown.video.as_ref().and_then(|video| video.parts.first()) else {
            return false;
        };
        let id = link
            .shown
            .pictures
            .iter()
            .find(|picture| picture.file.as_deref() == Some(&shown.file))
            .map(|picture| picture.id.as_str());
        // One whose picture was removed is told as that.
        row.pictures
            .iter()
            .find(|picture| Some(picture.id.as_str()) == id)
            .is_some_and(|picture| {
                picture.video.as_ref().map(|video| &video.file) != source(first).as_ref()
            })
    }))
}

/// Whether what a link shows of a finding has this picture without a cover it has now. After a restored backup it is
/// not known what a `held` link shows, so any cover may be missing there.
fn shows_covered(old: &Published, picture: &str, covers: &str, held: bool) -> bool {
    match old.pictures.iter().find(|one| one.id == picture) {
        Some(old) if old.file.is_some() => marks::hides_more(&old.covers, covers),
        _ => held && !covers.is_empty(),
    }
}

#[cfg(test)]
pub(super) mod tests;
