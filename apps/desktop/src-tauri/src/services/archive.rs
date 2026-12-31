//! Export everything and import it back.
//!
//! Export reads the database in one go and writes a new folder. Import runs the same code for a
//! preview and for the real thing: it works in a transaction and, for a preview, undoes it, so the
//! preview cannot say anything the import would not do. Import never overwrites: a record whose id
//! is already here stays as it is, and a doc whose file name is taken is skipped.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::path::Path;

use rusqlite::Connection;

use super::note_outlet::{Outlet, leaving};
use super::prayer::PRAYER;
use super::share::random;
use super::vault::SealError;
use super::{Moment, Services};
use crate::domain::archive::{
    self, ArchiveError, Checked, DocRecord, ExportFile, ExportResult, FindingRecord, ImportSummary,
    KindSummary, PictureRecord, ReminderRecord,
};
use crate::domain::docpath::unique;
use crate::domain::error::AppError;
use crate::domain::findings::recording::mp4;
use crate::domain::model::{Note, ReminderTarget, TargetKind, TodoView};
use crate::domain::prayer::prefs::PrayerPrefs;
use crate::domain::secret_seal::{MIN_PASSWORD, SecretKey, SecretsForExport};
use crate::domain::secrets::{DOTS, MAX_PER_NOTE, Sealed, SecretRow, StoredSecret, mask, referred};
use crate::domain::validation::MAX_DOC_BYTES;
use crate::native::{enclave::key_from_password, picture};
use crate::store::archive::{self as files, DocFile, PictureFile, Table};
use crate::store::docfiles::hash;
use crate::store::docs::{self as docs_store, DocRow};
use crate::store::finding_pictures::{PictureRow, VideoRow};
use crate::store::findings::{self as findings_store, FindingRow};
use crate::store::reminders::{self as reminders_store, Stored};
use crate::store::{
    notes, projects, secrets as secrets_store, series as series_store, settings, spaces,
    steps as steps_store, todos,
};

fn failure(error: AppError) -> ArchiveError {
    match error {
        AppError::Secret {
            why: SealError::Cancelled,
        } => ArchiveError::Cancelled,
        AppError::Secret { .. } => ArchiveError::SecretsClosed,
        _ => ArchiveError::Storage,
    }
}

fn password_key(password: &str, salt: &[u8], rounds: u32) -> Result<SecretKey, ArchiveError> {
    key_from_password(password, salt, rounds)
        .map(SecretKey::new)
        .ok_or(ArchiveError::SecretsClosed)
}

/// Dots for the secrets of a note that are not in the export, because this Mac could not open them.
fn without_missing(mut note: Note, values: &HashMap<&str, Vec<String>>) -> Note {
    let there = values.get(note.id.as_str()).cloned().unwrap_or_default();
    let mut missing = referred(&note.body, &note.secrets);
    missing.retain(|id| !there.contains(id));
    note.body = mask(&note.body, &missing, DOTS);
    note.secrets.retain(|id| there.contains(id));
    note
}

fn count(items: usize) -> u32 {
    u32::try_from(items).unwrap_or(u32::MAX)
}

fn record_of(stored: &Stored) -> ReminderRecord {
    ReminderRecord {
        id: stored.id.clone(),
        target_kind: stored.target.as_ref().map(|target| target.kind),
        target_id: stored.target.as_ref().map(|target| target.id.clone()),
        title: stored.own_title.clone(),
        date: stored.date.clone(),
        time: stored.time.clone(),
        repeat: stored.repeat,
        repeat_days: stored.repeat_days,
        snoozed_until: stored.snoozed_until,
        notified_at: stored.notified_at,
        created_at: stored.created_at,
        updated_at: stored.updated_at,
    }
}

fn finding_record(row: FindingRow) -> FindingRecord {
    let mut pictures = row.pictures.into_iter().map(|picture| PictureRecord {
        file: picture.original,
        marks: picture.marks,
        video: picture.video.map(|video| video.file),
    });
    FindingRecord {
        id: row.id,
        space_id: row.space_id,
        project_id: row.project_id,
        kind: row.kind,
        title: row.title,
        expected: row.expected,
        app: row.app,
        address: row.address,
        page_title: row.page_title,
        system: row.system,
        state: row.state,
        round: row.round,
        urgent: row.urgent,
        marked_by: row.marked_by,
        marked_at: row.marked_at,
        return_note: row.return_note,
        created_at: row.created_at,
        updated_at: row.updated_at,
        done_at: row.done_at,
        picture: pictures.next(),
        more: pictures.collect(),
        talk: row.talk,
    }
}

/// What an import has to store: the records, and their secrets sealed for this Mac.
struct Arrived<'a> {
    checked: &'a Checked,
    secrets: Vec<(&'a SecretRow, Sealed)>,
    /// Secrets that are here already, sealed for another Mac.
    closed: Vec<StoredSecret>,
    /// How many secrets did not open.
    failed: usize,
}

/// What an import wrote so far, to be removed again if it fails after that.
#[derive(Default)]
struct Written {
    /// Folder and file of each doc.
    docs: Vec<(String, String)>,
    /// The findings that got a picture.
    pictures: Vec<String>,
}

fn table_of(kind: TargetKind) -> Table {
    match kind {
        TargetKind::Todo => Table::Todos,
        TargetKind::Note => Table::Notes,
        TargetKind::Doc => Table::Docs,
    }
}

impl Services {
    /// Writes everything to a new folder inside `parent` and says what is in it. The values of secret text come along only
    /// with a password, and sealed with it.
    pub fn export_all(
        &self,
        parent: &Path,
        password: Option<&str>,
    ) -> Result<ExportResult, ArchiveError> {
        let (values, secrets_failed) = match password {
            Some(password) => self.secrets_for_export(password)?,
            None => (None, 0),
        };
        let there = values
            .as_ref()
            .map_or_else(HashMap::new, SecretsForExport::by_note);
        let outlet = if password.is_some() {
            Outlet::ExportWithSecrets
        } else {
            Outlet::Export
        };
        let (file, rows, label) = self
            .read(|conn, moment| {
                let file = ExportFile {
                    format: archive::FORMAT.to_owned(),
                    version: archive::VERSION,
                    exported_at: moment.now_ms,
                    app_version: env!("CARGO_PKG_VERSION").to_owned(),
                    spaces: spaces::list(conn, true)?,
                    todos: todos::list(conn, None, TodoView::All, true, &moment.today())?,
                    notes: notes::list(conn, None)?
                        .into_iter()
                        .filter_map(|note| leaving(note, outlet))
                        .map(|note| without_missing(note, &there))
                        .collect(),
                    reminders: reminders_store::list_open(conn)?
                        .iter()
                        .map(record_of)
                        .collect(),
                    docs: Vec::new(),
                    steps: steps_store::list_of_live_todos(conn)?,
                    series: series_store::list(conn)?,
                    projects: projects::list(conn)?,
                    findings: findings_store::list(conn, None)?
                        .into_iter()
                        .map(finding_record)
                        .collect(),
                    prayer: settings::get(conn, PRAYER)?
                        .map(|stored| PrayerPrefs::parse(Some(&stored))),
                    secrets: values.clone(),
                };
                Ok((file, docs_store::list(conn, None)?, moment.today()))
            })
            .map_err(failure)?;

        // The text of each doc. One that cannot be read is left out and counted, not allowed to
        // stop the rest of the export.
        let mut file = file;
        let mut copies = Vec::new();
        let mut failed = 0;
        for row in rows {
            match self.docs.read(&row.folder, &row.file_name) {
                Ok(bytes)
                    if bytes.len() <= MAX_DOC_BYTES && std::str::from_utf8(&bytes).is_ok() =>
                {
                    file.docs.push(DocRecord {
                        id: row.id,
                        space_id: row.space_id,
                        title: row.title,
                        folder: row.folder.clone(),
                        file: row.file_name.clone(),
                        created_at: row.created_at,
                        updated_at: row.updated_at,
                    });
                    copies.push(DocFile {
                        folder: row.folder,
                        file: row.file_name,
                        bytes,
                    });
                }
                _ => failed += 1,
            }
        }

        let mut pictures = Vec::new();
        let mut pictures_failed = 0;
        for finding in &mut file.findings {
            let mut kept = Vec::new();
            for picture in finding.pictures() {
                match self.pictures.readable(&finding.id, &picture.file) {
                    Some(from) => {
                        pictures.push(PictureFile {
                            finding: finding.id.clone(),
                            file: picture.file.clone(),
                            from,
                        });
                        // Without the recording the picture still says a lot.
                        let video = picture.video.as_ref().and_then(|file| {
                            let from = self.pictures.readable(&finding.id, file)?;
                            pictures.push(PictureFile {
                                finding: finding.id.clone(),
                                file: file.clone(),
                                from,
                            });
                            Some(file.clone())
                        });
                        kept.push(PictureRecord {
                            video,
                            ..picture.clone()
                        });
                    }
                    None => pictures_failed += 1,
                }
            }
            finding.set_pictures(kept);
        }

        let json = serde_json::to_vec_pretty(&file).map_err(|_| ArchiveError::Io)?;
        let folder =
            files::write_export(parent, &label, &json, &copies, &pictures).map_err(|error| {
                eprintln!("could not write the export: {error}");
                ArchiveError::Io
            })?;
        Ok(ExportResult {
            path: folder.to_string_lossy().into_owned(),
            spaces: count(file.spaces.len()),
            todos: count(file.todos.len()),
            notes: count(file.notes.len()),
            reminders: count(file.reminders.len()),
            docs: count(file.docs.len()),
            steps: count(file.steps.len()),
            series: count(file.series.len()),
            findings: count(file.findings.len()),
            secrets: count(file.secrets.as_ref().map_or(0, SecretsForExport::count)),
            secrets_failed: count(secrets_failed),
            docs_failed: failed,
            pictures_failed,
        })
    }

    /// The secrets in use, sealed with the password, and how many cannot be opened on this Mac.
    fn secrets_for_export(
        &self,
        password: &str,
    ) -> Result<(Option<SecretsForExport>, usize), ArchiveError> {
        if password.chars().count() < MIN_PASSWORD {
            return Err(ArchiveError::ShortPassword);
        }
        let (secrets, failed) = self.secrets_opened().map_err(failure)?;
        if secrets.is_empty() {
            return Ok((None, failed));
        }
        let salt = random();
        let mut file = SecretsForExport::new(&salt);
        let key = password_key(password, &salt, file.rounds)?;
        for secret in &secrets {
            file.add(secret, &key, &random())
                .map_err(|why| failure(why.into()))?;
        }
        Ok((Some(file), failed))
    }

    /// Reads the export in `source`. With `apply` false nothing is changed: it says what an
    /// import would do. Without the password of the export its secrets stay behind, as dots.
    pub fn import_from(
        &self,
        source: &Path,
        apply: bool,
        password: Option<&str>,
    ) -> Result<ImportSummary, ArchiveError> {
        let mut checked = archive::parse(&files::read_export(source)?)?;
        let secrets = match (&checked.secrets, password) {
            (Some(file), Some(password)) if apply => {
                let salt = file.salt().ok_or(ArchiveError::Unreadable)?;
                let secrets = file.open(&password_key(password, &salt, file.rounds)?);
                if secrets.is_empty() {
                    return Err(ArchiveError::WrongPassword);
                }
                secrets
            }
            _ => Vec::new(),
        };
        if let Some(file) = &checked.secrets {
            let came: HashSet<&str> = secrets.iter().map(|secret| secret.id.as_str()).collect();
            let in_file = file.by_note();
            for note in &mut checked.notes {
                let mut missing = in_file.get(note.id.as_str()).cloned().unwrap_or_default();
                missing.retain(|id| !came.contains(id.as_str()));
                note.body = mask(&note.body, &missing, DOTS);
            }
        }
        let closed = match &checked.secrets {
            Some(file) => self.secrets_closed_here(file).map_err(failure)?,
            None => Vec::new(),
        };
        let failed = match &checked.secrets {
            // Without a password none was tried.
            Some(file) if !secrets.is_empty() => file.count() - secrets.len(),
            _ => 0,
        };
        let secrets = self
            .worth_sealing(secrets, &checked, &closed)
            .map_err(failure)?;
        let plain: Vec<(&str, &str, &str)> = secrets
            .iter()
            .map(|secret| (&*secret.note_id, &*secret.id, &*secret.value))
            .collect();
        let created: RefCell<Written> = RefCell::default();
        let result = self.sealed(&plain, |sealed| {
            let arrived = Arrived {
                checked: &checked,
                secrets: secrets.iter().zip(sealed).collect(),
                closed,
                failed,
            };
            self.attempt(apply, |tx, moment, _| {
                self.import_records(tx, moment, source, &arrived, apply, &created)
            })
        });
        if result.is_err() {
            let created = created.borrow();
            for (folder, file) in &created.docs {
                self.docs.remove(folder, file);
            }
            for finding in &created.pictures {
                self.pictures.remove_all(finding);
            }
        }
        result.map_err(failure)
    }

    /// Those of a note that is new here, up to what a note can have, and those that are closed here. The chip seals one
    /// after the other, so a file with a hundred thousand others must not keep it busy.
    fn worth_sealing(
        &self,
        secrets: Vec<SecretRow>,
        checked: &Checked,
        closed: &[StoredSecret],
    ) -> Result<Vec<SecretRow>, AppError> {
        if secrets.is_empty() {
            return Ok(secrets);
        }
        let mut room: HashMap<&str, usize> = self.read(|conn, _| {
            let mut fresh = HashMap::new();
            for note in &checked.notes {
                if !files::id_taken(conn, Table::Notes, &note.id)? {
                    fresh.insert(note.id.as_str(), MAX_PER_NOTE);
                }
            }
            Ok(fresh)
        })?;
        let closed: HashSet<(&str, &str)> = closed
            .iter()
            .map(|secret| (secret.note_id.as_str(), secret.id.as_str()))
            .collect();
        Ok(secrets
            .into_iter()
            .filter(|secret| {
                if closed.contains(&(secret.note_id.as_str(), secret.id.as_str())) {
                    return true;
                }
                match room.get_mut(secret.note_id.as_str()) {
                    Some(left) if *left > 0 => {
                        *left -= 1;
                        true
                    }
                    _ => false,
                }
            })
            .collect())
    }

    fn import_records(
        &self,
        tx: &Connection,
        moment: &Moment,
        source: &Path,
        Arrived {
            checked,
            secrets,
            closed,
            failed,
        }: &Arrived<'_>,
        apply: bool,
        created: &RefCell<Written>,
    ) -> Result<ImportSummary, AppError> {
        // One that this Mac cannot open is opened by the file: the same secret of the same note, sealed for this Mac. One
        // that opens here is left alone, as everything else that is here already.
        for before in closed {
            let here = secrets
                .iter()
                .find(|(one, _)| one.id == before.id && one.note_id == before.note_id);
            if let Some((_, sealed)) = here {
                secrets_store::replace(tx, before, sealed)?;
            }
        }
        let mut summary = ImportSummary {
            exported_at: checked.exported_at,
            secrets: count(checked.secrets.as_ref().map_or(0, SecretsForExport::count)),
            secrets_closed: count(closed.len()),
            secrets_failed: count(*failed),
            ..ImportSummary::default()
        };
        summary.spaces.skipped = checked.invalid.spaces;
        summary.todos.skipped = checked.invalid.todos;
        summary.notes.skipped = checked.invalid.notes;
        summary.reminders.skipped = checked.invalid.reminders;
        summary.docs.skipped = checked.invalid.docs;
        summary.steps.skipped = checked.invalid.steps;
        summary.series.skipped = checked.invalid.series;
        summary.projects.skipped = checked.invalid.projects;
        summary.findings.skipped = checked.invalid.findings;

        for space in &checked.spaces {
            if files::id_taken(tx, Table::Spaces, &space.id)? {
                summary.spaces.existing += 1;
                continue;
            }
            spaces::insert(tx, space)?;
            if space.archived {
                spaces::set_archived(tx, &space.id, Some(space.updated_at), space.updated_at)?;
            }
            summary.spaces.added += 1;
        }

        // Series before todos: a todo names the series it belongs to.
        for series in &checked.series {
            let outcome = if files::id_taken(tx, Table::Series, &series.id)? {
                Outcome::Existing
            } else if !files::id_taken(tx, Table::Spaces, &series.space_id)? {
                Outcome::Skipped
            } else {
                series_store::insert(tx, series)?;
                Outcome::Added
            };
            outcome.add_to(&mut summary.series);
        }

        for todo in &checked.todos {
            let outcome = if files::id_taken(tx, Table::Todos, &todo.id)? {
                Outcome::Existing
            } else if !files::id_taken(tx, Table::Spaces, &todo.space_id)? {
                Outcome::Skipped
            } else {
                // A series that did not come along leaves a todo of its own, not a broken link.
                let series_known = match &todo.series_id {
                    Some(id) => files::id_taken(tx, Table::Series, id)?,
                    None => true,
                };
                if series_known {
                    todos::insert(tx, todo)?;
                } else {
                    let mut todo = todo.clone();
                    todo.series_id = None;
                    todos::insert(tx, &todo)?;
                }
                Outcome::Added
            };
            outcome.add_to(&mut summary.todos);
        }

        // Steps after todos: a step needs its todo.
        for step in &checked.steps {
            let outcome = if files::id_taken(tx, Table::Steps, &step.id)? {
                Outcome::Existing
            } else if !files::id_taken(tx, Table::Todos, &step.todo_id)? {
                Outcome::Skipped
            } else {
                steps_store::insert(tx, step)?;
                Outcome::Added
            };
            outcome.add_to(&mut summary.steps);
        }

        for note in &checked.notes {
            let outcome = if files::id_taken(tx, Table::Notes, &note.id)? {
                Outcome::Existing
            } else if !files::id_taken(tx, Table::Spaces, &note.space_id)? {
                Outcome::Skipped
            } else {
                notes::insert(tx, note)?;
                for (secret, sealed) in secrets.iter().filter(|(one, _)| one.note_id == note.id) {
                    if !secrets_store::taken(tx, &secret.id)? {
                        let at = (secret.note_id.as_str(), secret.id.as_str());
                        secrets_store::insert(tx, at, sealed, secret.created_at)?;
                    }
                }
                Outcome::Added
            };
            outcome.add_to(&mut summary.notes);
        }

        let mut planned: Vec<(String, String, String)> = Vec::new();
        for doc in &checked.docs {
            let outcome = self.import_doc(tx, source, doc, &mut planned)?;
            outcome.add_to(&mut summary.docs);
        }

        // Projects before findings. One whose name is taken in its Space is that project.
        let mut known: HashMap<&str, String> = HashMap::new();
        for project in &checked.projects {
            let outcome = if files::id_taken(tx, Table::Projects, &project.id)? {
                known.insert(&project.id, project.id.clone());
                Outcome::Existing
            } else if !files::id_taken(tx, Table::Spaces, &project.space_id)? {
                Outcome::Skipped
            } else if let Some(same) = projects::by_name(tx, &project.space_id, &project.name)? {
                known.insert(&project.id, same.id);
                Outcome::Existing
            } else {
                projects::insert(tx, project)?;
                known.insert(&project.id, project.id.clone());
                Outcome::Added
            };
            outcome.add_to(&mut summary.projects);
        }

        for finding in &checked.findings {
            let project = finding.project_id.as_deref().and_then(|id| known.get(id));
            let written = apply.then_some(created);
            let outcome = self.import_finding(tx, source, finding, project, written)?;
            outcome.add_to(&mut summary.findings);
        }

        // Last: a reminder needs the todo, note or doc it is about.
        for reminder in &checked.reminders {
            let outcome = import_reminder(tx, reminder)?;
            outcome.add_to(&mut summary.reminders);
        }

        // A choice made here wins, as everywhere in an import.
        if let Some(prefs) = &checked.prayer
            && settings::get(tx, PRAYER)?.is_none()
        {
            let json = serde_json::to_string(prefs).map_err(AppError::storage)?;
            settings::set(tx, PRAYER, &json)?;
        }

        if apply {
            for (folder, file, text) in &planned {
                self.docs.ensure_folder(folder).map_err(AppError::storage)?;
                self.docs
                    .create_new(folder, file, text.as_bytes())
                    .map_err(AppError::storage)?;
                created
                    .borrow_mut()
                    .docs
                    .push((folder.clone(), file.clone()));
            }
        }
        let _ = moment;
        Ok(summary)
    }

    /// One finding, with those of its pictures that are good ones. Their copies with the marks are drawn when they are first
    /// looked at. `created` is `None` in a preview, which writes no file.
    fn import_finding(
        &self,
        tx: &Connection,
        source: &Path,
        finding: &FindingRecord,
        project: Option<&String>,
        created: Option<&RefCell<Written>>,
    ) -> Result<Outcome, AppError> {
        if files::id_taken(tx, Table::Findings, &finding.id)? {
            return Ok(Outcome::Existing);
        }
        if !files::id_taken(tx, Table::Spaces, &finding.space_id)? {
            return Ok(Outcome::Skipped);
        }
        // The project may have moved on since the export; it must still be of this Space.
        let project_id = match project {
            Some(id) => projects::get(tx, id)?
                .filter(|project| project.space_id == finding.space_id)
                .map(|project| project.id),
            None => None,
        };
        let mut pictures = Vec::new();
        for record in finding.pictures() {
            let kept = files::read_picture(source, &finding.id, &record.file)
                .and_then(|bytes| picture::take_in(bytes).ok());
            let Some(kept) = kept else { continue };
            let name = self.ids.new_id();
            let extension = kept.format.extension();
            let original = format!("{name}-original.{extension}");
            if let Some(created) = created {
                created.borrow_mut().pictures.push(finding.id.clone());
                self.pictures
                    .write(&finding.id, &original, &kept.bytes)
                    .map_err(AppError::storage)?;
            }
            let video = match &record.video {
                Some(file) if !pictures.iter().any(|one: &PictureRow| one.video.is_some()) => {
                    self.import_recording(source, &finding.id, file, created.is_some())?
                }
                _ => None,
            };
            pictures.push(PictureRow {
                id: self.ids.new_id(),
                original,
                shared: format!("{name}.{extension}"),
                thumb: format!("{name}-small.jpg"),
                width: kept.width,
                height: kept.height,
                marks: record.marks.clone(),
                fresh: false,
                video,
            });
        }
        findings_store::insert(
            tx,
            &FindingRow {
                id: finding.id.clone(),
                space_id: finding.space_id.clone(),
                project_id,
                kind: finding.kind,
                title: finding.title.clone(),
                expected: finding.expected.clone(),
                app: finding.app.clone(),
                address: finding.address.clone(),
                page_title: finding.page_title.clone(),
                system: finding.system.clone(),
                state: finding.state,
                round: finding.round,
                urgent: finding.urgent,
                marked_by: finding.marked_by.clone(),
                marked_at: finding.marked_at,
                return_note: finding.return_note.clone(),
                created_at: finding.created_at,
                updated_at: finding.updated_at,
                done_at: finding.done_at,
                talk: finding.talk.clone(),
                pictures,
            },
        )?;
        Ok(Outcome::Added)
    }

    /// The recording of a picture, when its file is a good one; without it the picture still says a lot.
    fn import_recording(
        &self,
        source: &Path,
        finding: &str,
        file: &str,
        write: bool,
    ) -> Result<Option<VideoRow>, AppError> {
        let Some(mut bytes) = files::read_picture(source, finding, file) else {
            return Ok(None);
        };
        let Some(movie) = mp4::read(&bytes).filter(|_| mp4::forget_origin(&mut bytes)) else {
            return Ok(None);
        };
        let file = format!("{}.mp4", self.ids.new_id());
        if write {
            self.pictures
                .write(finding, &file, &bytes)
                .map_err(AppError::storage)?;
        }
        Ok(Some(VideoRow {
            file,
            ms: movie.ms,
            bytes: u32::try_from(bytes.len()).unwrap_or(u32::MAX),
        }))
    }

    /// Plans one doc: its row now, its file after the database work is done.
    fn import_doc(
        &self,
        tx: &Connection,
        source: &Path,
        doc: &DocRecord,
        planned: &mut Vec<(String, String, String)>,
    ) -> Result<Outcome, AppError> {
        if files::id_taken(tx, Table::Docs, &doc.id)? {
            return Ok(Outcome::Existing);
        }
        if !files::id_taken(tx, Table::Spaces, &doc.space_id)? {
            return Ok(Outcome::Skipped);
        }
        let Some(text) = files::read_doc(source, &doc.folder, &doc.file) else {
            return Ok(Outcome::Skipped);
        };
        // The Space keeps the folder it has; a Space without one gets the export's (or the
        // nearest free name).
        let folder = match docs_store::folder_of(tx, &doc.space_id)? {
            Some(folder) => folder,
            None => {
                let taken: HashSet<String> = docs_store::folder_names(tx)?.into_iter().collect();
                let folder = unique(&doc.folder, " ", |name| {
                    taken.contains(&name.to_lowercase())
                });
                docs_store::set_folder(tx, &doc.space_id, &folder)?;
                folder
            }
        };
        let lower = doc.file.to_lowercase();
        let live: HashSet<String> = docs_store::file_names(tx, &doc.space_id)?
            .into_iter()
            .collect();
        if live.contains(&lower) || self.docs.exists(&folder, &doc.file) {
            return Ok(Outcome::Skipped);
        }
        let row = DocRow {
            id: doc.id.clone(),
            space_id: doc.space_id.clone(),
            title: doc.title.clone(),
            file_name: doc.file.clone(),
            content_hash: hash(text.as_bytes()),
            created_at: doc.created_at,
            updated_at: doc.updated_at,
            folder: folder.clone(),
        };
        docs_store::insert(tx, &row)?;
        docs_store::index_put(tx, &row.id, &row.title, &text)?;
        planned.push((folder, doc.file.clone(), text));
        Ok(Outcome::Added)
    }
}

fn import_reminder(tx: &Connection, reminder: &ReminderRecord) -> Result<Outcome, AppError> {
    if files::id_taken(tx, Table::Reminders, &reminder.id)? {
        return Ok(Outcome::Existing);
    }
    let target = match (reminder.target_kind, &reminder.target_id) {
        (Some(kind), Some(id)) => {
            if !files::id_taken(tx, table_of(kind), id)? {
                return Ok(Outcome::Skipped);
            }
            let target = ReminderTarget {
                kind,
                id: id.clone(),
            };
            // One open reminder per item: the one already here wins.
            if reminders_store::open_for_target(tx, &target, None)?.is_some() {
                return Ok(Outcome::Skipped);
            }
            Some(target)
        }
        _ => None,
    };
    reminders_store::insert(
        tx,
        &Stored {
            id: reminder.id.clone(),
            target,
            own_title: reminder.title.clone(),
            title: reminder.title.clone(),
            space_id: None,
            date: reminder.date.clone(),
            time: reminder.time.clone(),
            repeat: reminder.repeat,
            repeat_days: reminder.repeat_days,
            snoozed_until: reminder.snoozed_until,
            notified_at: reminder.notified_at,
            created_at: reminder.created_at,
            updated_at: reminder.updated_at,
        },
    )?;
    Ok(Outcome::Added)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Outcome {
    Added,
    Existing,
    Skipped,
}

impl Outcome {
    fn add_to(self, kind: &mut KindSummary) {
        match self {
            Self::Added => kind.added += 1,
            Self::Existing => kind.existing += 1,
            Self::Skipped => kind.skipped += 1,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;
    use std::sync::Arc;

    use super::*;
    use crate::domain::clock::testing::FixedClock;
    use crate::domain::findings::marks::{Mark, MarkKind};
    use crate::domain::findings::page::Seen;
    use crate::domain::findings::talk::{Message, MessageKind, Sender};
    use crate::domain::findings::{Finding, FindingInput, FindingKind};
    use crate::domain::model::{
        NewNote, NewReminder, NewSpace, NewTodo, ReminderTarget, RepeatKind, TargetKind,
    };
    use crate::native::movie;
    use crate::native::picture::testing::{green, sample};
    use crate::services::finding_pictures::PictureSize;
    use crate::services::{IdGen, Services};
    use crate::store::docfiles::testing::TempDocs;
    use crate::store::finding_messages;
    use crate::store::pictures::testing::TempPictures;

    /// "a-1", "a-2", ... so a second database never makes the same ids as the first.
    struct Ids(&'static str, std::sync::atomic::AtomicU32);

    impl IdGen for Ids {
        fn new_id(&self) -> String {
            let n = self.1.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
            format!("{}-{n}", self.0)
        }
    }

    struct Side {
        services: Services,
        _docs: TempDocs,
        pictures: TempPictures,
    }

    fn side(prefix: &'static str) -> Side {
        let clock = Arc::new(FixedClock::at(crate::domain::civil::DateTime::constant(
            2026, 12, 16, 10, 0, 0, 0,
        )));
        let docs = TempDocs::new();
        let services = Services::new(
            crate::store::db::open_in_memory().unwrap(),
            clock,
            Arc::new(Ids(prefix, 0.into())),
            docs.files.clone(),
        );
        let pictures = TempPictures::new();
        Side {
            services: services.with_pictures(pictures.files.clone()),
            _docs: docs,
            pictures,
        }
    }

    fn temp_parent(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "pewit-archive-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_nanos())
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Spaces, todos (one done, one dated), a pinned note, two docs, and two reminders.
    fn fill(source: &Services) -> String {
        let work = source
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap();
        let home = source
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap();
        source.spaces_set_archived(&home.id, true).unwrap();
        let rent = source
            .todos_create(NewTodo {
                space_id: work.id.clone(),
                title: "Pay rent".into(),
                notes: Some("line one\nline two".into()),
                due_date: Some("2026-12-20".into()),
                due_time: Some("09:00".into()),
            })
            .unwrap();
        let done = source
            .todos_create(NewTodo {
                space_id: work.id.clone(),
                title: "Done thing".into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap();
        source.todos_set_done(&done.id, true).unwrap();
        let note = source
            .notes_create(NewNote {
                space_id: work.id.clone(),
                title: Some("Ideas".into()),
                body: Some("café ☕".into()),
            })
            .unwrap();
        source.notes_set_pinned(&note.id, true).unwrap();
        source
            .docs_create(crate::domain::model::NewDoc {
                space_id: work.id.clone(),
                title: "Plan".into(),
                content: Some("# Plan\n\nWith **bold** and ünïcode.\r\n".into()),
            })
            .unwrap();
        source
            .docs_create(crate::domain::model::NewDoc {
                space_id: home.id.clone(),
                title: "Recipes".into(),
                content: None,
            })
            .unwrap();
        source
            .reminders_create(NewReminder {
                target: Some(ReminderTarget {
                    kind: TargetKind::Todo,
                    id: rent.id.clone(),
                }),
                title: None,
                date: "2026-12-20".into(),
                time: "08:30".into(),
                repeat: RepeatKind::None,
                repeat_days: 0,
            })
            .unwrap();
        source
            .reminders_create(NewReminder {
                target: None,
                title: Some("Gym".into()),
                date: "2026-12-17".into(),
                time: "18:00".into(),
                repeat: RepeatKind::Weekly,
                repeat_days: 0b000_0101,
            })
            .unwrap();
        // Beta.6 data: a star, a note colour, a step and a series (their own commands come later).
        source
            .write(|tx, _, _| {
                tx.execute("UPDATE todos SET starred = 1 WHERE id = ?1", [&rent.id])?;
                tx.execute(
                    "UPDATE notes SET color = 'butter' WHERE id = ?1",
                    [&note.id],
                )?;
                steps_store::insert(
                    tx,
                    &crate::domain::model::TodoStep {
                        id: "step-1".into(),
                        todo_id: rent.id.clone(),
                        title: "Check the amount".into(),
                        done_at: Some(5),
                        position: 1024,
                        created_at: 1,
                        updated_at: 5,
                    },
                )?;
                series_store::insert(
                    tx,
                    &crate::domain::model::TodoSeries {
                        id: "series-1".into(),
                        space_id: work.id.clone(),
                        title: "Water the plants".into(),
                        notes: String::new(),
                        due_time: Some("09:00".into()),
                        rule: crate::domain::model::SeriesRule::Dates {
                            dates: vec!["2027-01-01".into(), "2027-01-04".into()],
                        },
                        created_at: 1,
                        updated_at: 1,
                    },
                )?;
                tx.execute(
                    "UPDATE todos SET series_id = 'series-1' WHERE id = ?1",
                    [&done.id],
                )?;
                Ok(())
            })
            .unwrap();
        work.id
    }

    fn find_export(parent: &PathBuf) -> PathBuf {
        fs::read_dir(parent)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path()
    }

    #[test]
    fn export_then_import_into_an_empty_pewit_loses_nothing() {
        let source = side("a");
        fill(&source.services);
        let parent = temp_parent("roundtrip");
        let result = source.services.export_all(&parent, None).unwrap();
        assert_eq!(
            (
                result.spaces,
                result.todos,
                result.notes,
                result.reminders,
                result.docs,
                result.steps,
                result.series
            ),
            (2, 2, 1, 2, 2, 1, 1)
        );
        assert_eq!(result.docs_failed, 0);

        let target = side("b");
        let summary = target
            .services
            .import_from(&find_export(&parent), true, None)
            .unwrap();
        assert_eq!(
            summary.spaces,
            KindSummary {
                added: 2,
                existing: 0,
                skipped: 0
            }
        );
        assert_eq!(summary.todos.added, 2);
        assert_eq!(summary.notes.added, 1);
        assert_eq!(summary.docs.added, 2);
        assert_eq!(summary.reminders.added, 2);
        assert_eq!(summary.steps.added, 1);
        assert_eq!(summary.series.added, 1);

        let s = &source.services;
        let t = &target.services;
        assert_eq!(s.spaces_list(true).unwrap(), t.spaces_list(true).unwrap());
        let all = TodoQueryAll;
        assert_eq!(all.of(s), all.of(t));
        assert_eq!(s.notes_list(None).unwrap(), t.notes_list(None).unwrap());
        let beta6 = |services: &Services| {
            services
                .read(|conn, _| {
                    Ok((
                        steps_store::list_of_live_todos(conn)?,
                        series_store::list(conn)?,
                    ))
                })
                .unwrap()
        };
        assert_eq!(beta6(s), beta6(t), "steps and series, field for field");
        assert!(all.of(t).iter().any(|todo| todo.starred));
        assert!(
            all.of(t)
                .iter()
                .any(|todo| todo.series_id.as_deref() == Some("series-1"))
        );
        assert_eq!(
            t.notes_list(None).unwrap()[0].color,
            crate::domain::model::NoteColor::Butter
        );
        assert_eq!(
            s.reminders_list(None).unwrap(),
            t.reminders_list(None).unwrap()
        );
        let (docs_s, docs_t) = (s.docs_list(None).unwrap(), t.docs_list(None).unwrap());
        assert_eq!(docs_s.len(), 2);
        for doc in &docs_s {
            let copy = docs_t.iter().find(|d| d.id == doc.id).expect("same id");
            assert_eq!(copy.title, doc.title);
            assert_eq!(copy.path, doc.path);
            let (a, b) = (s.docs_read(&doc.id).unwrap(), t.docs_read(&doc.id).unwrap());
            assert_eq!(a.content, b.content, "byte for byte, line endings included");
            assert_eq!(a.doc.content_hash, b.doc.content_hash);
        }
        // The imported docs are found by search too.
        assert!(!t.search("bold", None).unwrap().is_empty());
        fs::remove_dir_all(parent).unwrap();
    }

    /// The todos of every Space, done ones included.
    struct TodoQueryAll;

    impl TodoQueryAll {
        fn of(&self, services: &Services) -> Vec<crate::domain::model::Todo> {
            services
                .todos_list(&crate::domain::model::TodoQuery {
                    space_id: None,
                    view: TodoView::All,
                    include_done: true,
                })
                .unwrap()
        }
    }

    /// A finding in a project, with a cover over its picture.
    fn add_finding(source: &Services, space: &str, project: &str) -> Finding {
        let project = source.projects_create(space, project).unwrap();
        let draft = source
            .findings_draft(
                Some(space),
                Seen {
                    app: "Safari".into(),
                    ..Seen::default()
                },
                Some(sample(400, 300, picture::Format::Png)),
            )
            .unwrap();
        let input = FindingInput {
            space_id: space.to_owned(),
            project_id: Some(project.id),
            kind: FindingKind::Idea,
            urgent: true,
            title: "The total is wrong".into(),
            expected: "With tax\nand in one line".into(),
            address: "https://shop.test/#/cart".into(),
            page_title: "Cart".into(),
            system: "macOS 26.2".into(),
            pictures: draft.pictures_with(&[
                Mark::shape(MarkKind::Cover, [0.0, 0.0, 1.0, 1.0]),
                Mark::number(1, 0.2, 0.2),
                Mark::text("With tax 👍", 0.4, 0.5),
            ]),
            draft: false,
        };
        source.findings_save(&draft.id, input).unwrap()
    }

    /// What must be the same on both sides: all but what the pictures and their files are called.
    fn plain(mut finding: Finding) -> Finding {
        for picture in &mut finding.pictures {
            picture.id.clear();
            picture.original.clear();
            picture.version.clear();
            picture.path.clear();
        }
        finding
    }

    #[test]
    fn findings_come_back_with_their_project_and_picture_and_the_cover_still_covers() {
        let source = side("a");
        let space = fill(&source.services);
        let made = add_finding(&source.services, &space, "New checkout");
        let asked = Message {
            id: "a".repeat(22),
            from: Sender::Developer,
            kind: MessageKind::Question,
            by: "Budi".into(),
            text: "Which card?\nMine works.".into(),
            round: 1,
            at: 5,
        };
        source
            .services
            .write(|tx, _, _| Ok(finding_messages::add(tx, &made.id, &asked)?))
            .unwrap();
        let made = source.services.findings_reply(&made.id, "Visa").unwrap();
        assert_eq!(made.talk.len(), 2);
        let parent = temp_parent("findings");
        let result = source.services.export_all(&parent, None).unwrap();
        assert_eq!((result.findings, result.pictures_failed), (1, 0));

        let target = side("b");
        let folder = find_export(&parent);
        let preview = target.services.import_from(&folder, false, None).unwrap();
        assert_eq!((preview.projects.added, preview.findings.added), (1, 1));
        assert!(
            target.pictures.names(&made.id).is_empty(),
            "a preview writes nothing"
        );
        let summary = target.services.import_from(&folder, true, None).unwrap();
        assert_eq!(summary, preview);

        let t = &target.services;
        assert_eq!(
            t.projects_list().unwrap(),
            source.services.projects_list().unwrap()
        );
        assert_eq!(
            plain(t.findings_get(&made.id).unwrap()),
            plain(made.clone())
        );
        let bytes = |s: &Services, size| {
            let id = &s.findings_get(&made.id).unwrap().pictures[0].id;
            s.findings_picture(id, size).unwrap()
        };
        assert_eq!(
            bytes(t, PictureSize::Plain),
            bytes(&source.services, PictureSize::Plain)
        );
        let thumb = bytes(t, PictureSize::Thumb);
        assert_eq!(green(&thumb), 0, "nothing shows under the cover");
        assert_eq!(thumb, bytes(&source.services, PictureSize::Thumb));
        let names = target.pictures.names(&made.id);
        assert_eq!(
            names.len(),
            3,
            "the original and the copies drawn for it: {names:?}"
        );
        let version = t.findings_get(&made.id).unwrap().pictures[0]
            .version
            .clone();
        assert!(names.contains(&version));

        let again = t.import_from(&folder, true, None).unwrap();
        assert_eq!((again.projects.existing, again.findings.existing), (1, 1));
        fs::remove_dir_all(&parent).unwrap();
    }

    #[test]
    fn several_pictures_come_back_in_their_order_and_one_that_is_gone_is_left_out() {
        let source = side("a");
        let space = fill(&source.services);
        let made = add_finding(&source.services, &space, "New checkout");
        for width in [401, 402, 403] {
            let bytes = sample(width, 300, picture::Format::Png);
            source
                .services
                .findings_add_picture(&made.id, bytes, &[])
                .unwrap();
        }
        let made = source.services.findings_get(&made.id).unwrap();
        let lost = &made.pictures[1].original;
        source.pictures.files.remove(&made.id, lost);
        let parent = temp_parent("pictures");
        let result = source.services.export_all(&parent, None).unwrap();
        assert_eq!((result.findings, result.pictures_failed), (1, 1));

        let target = side("b");
        let folder = find_export(&parent);
        target.services.import_from(&folder, true, None).unwrap();
        let back = target.services.findings_get(&made.id).unwrap();
        let sizes: Vec<(u32, usize)> = back
            .pictures
            .iter()
            .map(|one| (one.width, one.marks.len()))
            .collect();
        assert_eq!(sizes, [(400, 3), (402, 0), (403, 0)]);
        for one in &back.pictures {
            let shared = target
                .services
                .findings_picture(&one.id, PictureSize::Shared);
            assert!(shared.is_ok());
        }
        assert_eq!(target.pictures.names(&made.id).len(), 9);
        fs::remove_dir_all(&parent).unwrap();
    }

    #[test]
    fn a_recording_comes_back_with_its_picture_and_a_bad_one_leaves_only_that() {
        let source = side("a");
        let space = fill(&source.services);
        let made = add_finding(&source.services, &space, "New checkout");
        let made = source
            .services
            .findings_add_recording(&made.id, movie::testing::sample(1_000, 3_000), &[])
            .unwrap();
        let recording = |one: &Finding| one.pictures[1].recording.clone();
        let there = recording(&made).unwrap();
        let parent = temp_parent("recording");
        source.services.export_all(&parent, None).unwrap();
        let folder = find_export(&parent);
        let bring = |name: &'static str| {
            let target = side(name);
            target.services.import_from(&folder, true, None).unwrap();
            let back = target.services.findings_get(&made.id).unwrap();
            assert_eq!(back.pictures.len(), 2);
            (target, recording(&back))
        };
        let (target, here) = bring("b");
        let here = here.unwrap();
        assert_eq!((here.ms, here.bytes), (there.ms, there.bytes));
        assert_eq!(
            target.services.findings_recording(&made.id, &here.version),
            source.services.findings_recording(&made.id, &there.version)
        );
        let file = folder.join("pictures").join(&made.id).join(&there.version);
        fs::write(&file, "not a recording").unwrap();
        assert_eq!(bring("c").1, None);
        fs::remove_file(&file).unwrap();
        assert_eq!(bring("d").1, None);
        fs::remove_dir_all(&parent).unwrap();
    }

    #[test]
    fn a_project_with_a_name_that_is_taken_joins_the_one_here() {
        let source = side("a");
        let space = fill(&source.services);
        let parent = temp_parent("projects");
        source.services.export_all(&parent, None).unwrap();
        let target = side("b");
        let first = find_export(&parent);
        target.services.import_from(&first, true, None).unwrap();
        fs::remove_dir_all(&first).unwrap();
        let here = target
            .services
            .projects_create(&space, "new CHECKOUT")
            .unwrap();

        let made = add_finding(&source.services, &space, "New checkout");
        source.services.export_all(&parent, None).unwrap();
        let summary = target
            .services
            .import_from(&find_export(&parent), true, None)
            .unwrap();
        assert_eq!((summary.projects.existing, summary.findings.added), (1, 1));
        let project = target.services.findings_get(&made.id).unwrap().project_id;
        assert_eq!(project, Some(here.id));
        fs::remove_dir_all(&parent).unwrap();
    }

    #[test]
    fn a_picture_that_is_gone_or_is_no_picture_leaves_the_words() {
        let source = side("a");
        let space = fill(&source.services);
        let lost = add_finding(&source.services, &space, "New checkout");
        let broken = add_finding(&source.services, &space, "New checkout");
        source.pictures.files.remove_all(&lost.id);
        let parent = temp_parent("no-picture");
        let result = source.services.export_all(&parent, None).unwrap();
        assert_eq!((result.findings, result.pictures_failed), (2, 1));
        let folder = find_export(&parent);
        fs::write(
            folder
                .join("pictures")
                .join(&broken.id)
                .join("original.png"),
            "not a picture",
        )
        .unwrap();

        let target = side("b");
        let summary = target.services.import_from(&folder, true, None).unwrap();
        assert_eq!(summary.findings.added, 2);
        for one in target.services.findings_list(None).unwrap() {
            assert_eq!(
                (one.title.as_str(), one.pictures),
                ("The total is wrong", vec![])
            );
        }
        fs::remove_dir_all(&parent).unwrap();
    }

    #[test]
    fn a_preview_says_what_the_import_does_and_changes_nothing() {
        let source = side("a");
        fill(&source.services);
        let parent = temp_parent("preview");
        source.services.export_all(&parent, None).unwrap();
        let export = find_export(&parent);

        let target = side("b");
        let preview = target.services.import_from(&export, false, None).unwrap();
        assert_eq!(preview.docs.added, 2);
        assert!(target.services.spaces_list(true).unwrap().is_empty());
        assert!(target.services.docs_list(None).unwrap().is_empty());
        assert!(
            !target.services.docs_in_use().unwrap(),
            "not even a folder row was left"
        );
        assert!(!target._docs.files.root().exists(), "no file was written");

        let real = target.services.import_from(&export, true, None).unwrap();
        assert_eq!(
            preview, real,
            "the preview and the import are one code path"
        );
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn prayer_settings_come_along_switched_off_and_never_replace_a_choice() {
        let a = side("a");
        let city = &crate::domain::prayer::place::all()[0].id;
        let chosen = PrayerPrefs {
            enabled: true,
            place_id: Some(city.clone()),
            lead_minutes: 15,
            ask: vec![crate::domain::prayer::Prayer::Isya],
            ..PrayerPrefs::default()
        };
        a.services.prayer_prefs_set(chosen.clone()).unwrap();
        a.services.prayer_pause(Some("2026-12-24")).unwrap();
        let parent = temp_parent("prayer");
        fs::create_dir_all(&parent).unwrap();
        a.services.export_all(&parent, None).unwrap();
        let export = find_export(&parent);
        let data = fs::read_to_string(export.join("pewit-export.json")).unwrap();
        assert!(data.contains("\"isyaUntil\""), "the choice");
        assert!(
            !data.contains("2026-12-24"),
            "the pause is nobody's business"
        );

        let b = side("b");
        b.services.import_from(&export, false, None).unwrap();
        assert_eq!(
            b.services.prayer_prefs_get().unwrap(),
            PrayerPrefs::default(),
            "a preview changes nothing"
        );
        b.services.import_from(&export, true, None).unwrap();
        let off = PrayerPrefs {
            enabled: false,
            ..chosen
        };
        assert_eq!(b.services.prayer_prefs_get().unwrap(), off);
        assert_eq!(b.services.prayer_step().unwrap().next, None, "no download");

        let own = PrayerPrefs {
            lead_minutes: 5,
            ..off
        };
        b.services.prayer_prefs_set(own.clone()).unwrap();
        b.services.import_from(&export, true, None).unwrap();
        assert_eq!(b.services.prayer_prefs_get().unwrap(), own);
        let _ = fs::remove_dir_all(&parent);
    }

    #[test]
    fn importing_twice_adds_nothing_the_second_time() {
        let source = side("a");
        fill(&source.services);
        let parent = temp_parent("twice");
        source.services.export_all(&parent, None).unwrap();
        let export = find_export(&parent);
        let target = side("b");
        target.services.import_from(&export, true, None).unwrap();
        let again = target.services.import_from(&export, true, None).unwrap();
        assert_eq!(
            again.spaces,
            KindSummary {
                added: 0,
                existing: 2,
                skipped: 0
            }
        );
        assert_eq!(again.todos.existing, 2);
        assert_eq!(
            again.docs,
            KindSummary {
                added: 0,
                existing: 2,
                skipped: 0
            }
        );
        assert_eq!(again.reminders.existing, 2);
        // Importing into the database it came from changes nothing either.
        let back = source.services.import_from(&export, true, None).unwrap();
        assert_eq!(
            back.todos.added + back.notes.added + back.docs.added + back.reminders.added,
            0
        );
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn an_import_never_overwrites_a_doc_with_the_same_name() {
        let source = side("a");
        let space = fill(&source.services);
        let parent = temp_parent("clash");
        source.services.export_all(&parent, None).unwrap();
        let export = find_export(&parent);

        // The other Pewit has the same Space, and already has its own "Plan".
        let target = side("b");
        let theirs = target.services.import_from(&export, true, None).unwrap();
        assert_eq!(theirs.docs.added, 2);
        let mine = target
            .services
            .docs_list(Some(&space))
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        // A new export of the source, where its doc has another id but the same name.
        source.services.docs_delete(&mine.id).unwrap();
        let again = source
            .services
            .docs_create(crate::domain::model::NewDoc {
                space_id: space,
                title: "Plan".into(),
                content: Some("# Different\n".into()),
            })
            .unwrap();
        let parent2 = temp_parent("clash2");
        source.services.export_all(&parent2, None).unwrap();
        let summary = target
            .services
            .import_from(&find_export(&parent2), true, None)
            .unwrap();
        assert_eq!(
            summary.docs.skipped, 1,
            "its file name is taken in that Space"
        );
        assert!(target.services.docs_get(&again.id).is_err());
        assert!(
            target
                .services
                .docs_read(&mine.id)
                .unwrap()
                .content
                .starts_with("# Plan")
        );
        fs::remove_dir_all(parent).unwrap();
        fs::remove_dir_all(parent2).unwrap();
    }

    #[test]
    fn a_missing_doc_file_and_a_record_without_its_space_are_skipped_not_fatal() {
        let source = side("a");
        fill(&source.services);
        let parent = temp_parent("broken");
        source.services.export_all(&parent, None).unwrap();
        let export = find_export(&parent);
        fs::remove_dir_all(export.join("docs").join("Home")).unwrap();
        // A todo of a Space that is not in the file.
        let json_path = export.join("pewit-export.json");
        let mut json: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&json_path).unwrap()).unwrap();
        json["todos"][0]["spaceId"] = serde_json::json!("nowhere");
        fs::write(&json_path, json.to_string()).unwrap();

        let target = side("b");
        let summary = target.services.import_from(&export, true, None).unwrap();
        assert_eq!(
            summary.docs,
            KindSummary {
                added: 1,
                existing: 0,
                skipped: 1
            }
        );
        assert_eq!(
            summary.todos,
            KindSummary {
                added: 1,
                existing: 0,
                skipped: 1
            }
        );
        assert_eq!(summary.spaces.added, 2);
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn a_reminder_is_not_imported_when_the_item_already_has_one() {
        let source = side("a");
        fill(&source.services);
        let parent = temp_parent("rem");
        source.services.export_all(&parent, None).unwrap();
        let export = find_export(&parent);
        let target = side("b");
        target.services.import_from(&export, true, None).unwrap();
        let rent = target
            .services
            .reminders_list(None)
            .unwrap()
            .into_iter()
            .find(|r| r.target.is_some())
            .unwrap();
        // Replace it (gone for good, so its id is free) with another one for the same todo.
        target
            .services
            .write(|tx, _, _| {
                tx.execute("DELETE FROM reminders WHERE id = ?1", [&rent.id])?;
                Ok(())
            })
            .unwrap();
        target
            .services
            .reminders_create(NewReminder {
                target: rent.target.clone(),
                title: None,
                date: "2026-12-30".into(),
                time: "10:00".into(),
                repeat: RepeatKind::None,
                repeat_days: 0,
            })
            .unwrap();
        let summary = target.services.import_from(&export, true, None).unwrap();
        assert_eq!(summary.reminders.skipped, 1);
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn what_is_not_an_export_is_refused_and_nothing_changes() {
        let target = side("b");
        let parent = temp_parent("refuse");
        assert_eq!(
            target.services.import_from(&parent, false, None),
            Err(ArchiveError::NotAnExport)
        );
        fs::write(parent.join("pewit-export.json"), b"{ nope").unwrap();
        assert_eq!(
            target.services.import_from(&parent, true, None),
            Err(ArchiveError::Unreadable)
        );
        fs::write(
            parent.join("pewit-export.json"),
            br#"{"format":"pewit-export","version":9}"#,
        )
        .unwrap();
        assert_eq!(
            target.services.import_from(&parent, true, None),
            Err(ArchiveError::TooNew)
        );
        assert_eq!(
            target
                .services
                .import_from(&parent.join("missing"), true, None),
            Err(ArchiveError::NotAnExport)
        );
        assert!(target.services.spaces_list(true).unwrap().is_empty());
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn exports_go_to_a_new_folder_every_time_and_never_into_an_old_one() {
        let source = side("a");
        fill(&source.services);
        let parent = temp_parent("names");
        let first = source.services.export_all(&parent, None).unwrap();
        let second = source.services.export_all(&parent, None).unwrap();
        assert_ne!(first.path, second.path);
        assert!(first.path.ends_with("Pewit export 2026-12-16"));
        assert!(second.path.ends_with("Pewit export 2026-12-16 2"));
        assert_eq!(
            source.services.export_all(&parent.join("not-there"), None),
            Err(ArchiveError::Io)
        );
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn a_doc_that_cannot_be_read_is_counted_and_the_rest_is_still_exported() {
        let source = side("a");
        fill(&source.services);
        let doc = source
            .services
            .docs_list(None)
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        let (folder, file) = doc.path.split_once('/').unwrap();
        fs::remove_file(source._docs.files.path(folder, file).unwrap()).unwrap();
        let parent = temp_parent("lost");
        let result = source.services.export_all(&parent, None).unwrap();
        assert_eq!((result.docs, result.docs_failed), (1, 1));
        assert_eq!(result.todos, 2);
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn a_step_without_its_todo_is_skipped_and_a_lost_series_leaves_a_plain_todo() {
        let source = side("a");
        fill(&source.services);
        let parent = temp_parent("beta6-orphans");
        source.services.export_all(&parent, None).unwrap();
        let folder = find_export(&parent);
        let path = folder.join(archive::FILE_NAME);
        let mut json: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        json["steps"][0]["todoId"] = serde_json::json!("nowhere");
        json["series"] = serde_json::json!([]);
        fs::write(&path, serde_json::to_vec(&json).unwrap()).unwrap();

        let target = side("b");
        let summary = target.services.import_from(&folder, true, None).unwrap();
        assert_eq!(summary.steps.skipped, 1);
        assert_eq!(summary.todos.added, 2);
        assert!(
            TodoQueryAll
                .of(&target.services)
                .iter()
                .all(|todo| todo.series_id.is_none()),
            "the link to a series that did not come along is dropped"
        );
        fs::remove_dir_all(parent).unwrap();
    }
}
