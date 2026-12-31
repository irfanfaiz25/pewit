//! The export file: what it holds, and the checks an import applies to it. Pure: no files, no
//! database.
//!
//! An export is a folder with `pewit-export.json` and, next to it, `docs/<Space folder>/<name>.md`
//! (the docs are copied as they are, so they open in any editor). The JSON is versioned. A file
//! of another kind or from a newer Pewit is refused as a whole; inside a good file each record is
//! checked on its own, so one damaged record is skipped and counted instead of losing the rest.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use super::docpath::is_plain_component;
use super::findings::state::FindingState;
use super::findings::talk::{self, Message};
use super::findings::{FindingKind, MAX_PICTURES, Project, marks};
use super::model::{Note, RepeatKind, Space, TargetKind, Todo, TodoSeries, TodoStep};
use super::prayer::prefs::PrayerPrefs;
use super::reminders::{parse_when, repeat_from_parts};
use super::secret_seal::SecretsForExport;
use super::validation;

pub const FORMAT: &str = "pewit-export";
/// 4 adds private notes, which an older Pewit would show to agents (D-199).
/// 3 adds projects, findings and their pictures (Phase 19).
/// 2 (beta.6) adds the steps of todos, repeat series, stars and note colours; files of version 1 are
/// still read (the new fields take their defaults). A Pewit that knows only version 1 refuses a
/// version 2 file as "too new" instead of dropping the steps and series without a word.
pub const VERSION: u32 = 4;
pub const FILE_NAME: &str = "pewit-export.json";
pub const DOCS_DIR: &str = "docs";
/// The pictures of findings as they were taken: `pictures/<finding id>/<file>`.
pub const PICTURES_DIR: &str = "pictures";
/// The largest export file read (the docs are not in it).
pub const MAX_JSON_BYTES: u64 = 100 * 1024 * 1024;
const MAX_ID: usize = 64;

/// A reminder as stored (only open ones are exported).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderRecord {
    pub id: String,
    pub target_kind: Option<TargetKind>,
    pub target_id: Option<String>,
    pub title: String,
    pub date: String,
    pub time: String,
    pub repeat: RepeatKind,
    pub repeat_days: u8,
    pub snoozed_until: Option<i64>,
    pub notified_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

/// A doc: its index entry. The text is the `.md` file at `folder/file` under `docs/`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocRecord {
    pub id: String,
    pub space_id: String,
    pub title: String,
    pub folder: String,
    pub file: String,
    pub created_at: i64,
    pub updated_at: i64,
}

/// A picture of a finding: the file as it was taken, and what is drawn on it. The copies with the marks are not in an
/// export; they are made again.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PictureRecord {
    pub file: String,
    /// The stored text of `findings::marks`.
    pub marks: String,
    /// The file of the recording it is the first frame of (D-204).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub video: Option<String>,
}

/// A finding as stored, drafts too.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FindingRecord {
    pub id: String,
    pub space_id: String,
    pub project_id: Option<String>,
    pub kind: FindingKind,
    pub title: String,
    pub expected: String,
    pub app: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub page_title: String,
    #[serde(default)]
    pub system: String,
    pub state: FindingState,
    pub round: u32,
    #[serde(default)]
    pub urgent: bool,
    pub marked_by: Option<String>,
    pub marked_at: Option<i64>,
    pub return_note: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub done_at: Option<i64>,
    /// The first picture. It has a field of its own, as a Pewit up to beta.20 reads it.
    pub picture: Option<PictureRecord>,
    /// Those after it, in their order (D-176).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub more: Vec<PictureRecord>,
    /// What was written about it (D-179).
    #[serde(default)]
    pub talk: Vec<Message>,
}

impl FindingRecord {
    /// Its pictures, in their order.
    pub fn pictures(&self) -> impl Iterator<Item = &PictureRecord> {
        self.picture.iter().chain(&self.more)
    }

    /// Makes these its pictures.
    pub fn set_pictures(&mut self, pictures: Vec<PictureRecord>) {
        let mut pictures = pictures.into_iter();
        self.picture = pictures.next();
        self.more = pictures.collect();
    }
}

/// What is written to `pewit-export.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportFile {
    pub format: String,
    pub version: u32,
    pub exported_at: i64,
    pub app_version: String,
    pub spaces: Vec<Space>,
    pub todos: Vec<Todo>,
    pub notes: Vec<Note>,
    pub reminders: Vec<ReminderRecord>,
    pub docs: Vec<DocRecord>,
    #[serde(default)]
    pub steps: Vec<TodoStep>,
    #[serde(default)]
    pub series: Vec<TodoSeries>,
    #[serde(default)]
    pub projects: Vec<Project>,
    #[serde(default)]
    pub findings: Vec<FindingRecord>,
    /// What was chosen about prayer times (D-168), when something was. The times are not here: they can be downloaded.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prayer: Option<PrayerPrefs>,
    /// The values of secret text (D-200), only when the person asked for them, and then sealed with a password (D-210).
    /// Without them the notes say "••••••".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub secrets: Option<SecretsForExport>,
}

/// The same file before its records are read one by one.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawFile {
    format: String,
    version: u32,
    #[serde(default)]
    exported_at: i64,
    #[serde(default)]
    spaces: Vec<Value>,
    #[serde(default)]
    todos: Vec<Value>,
    #[serde(default)]
    notes: Vec<Value>,
    #[serde(default)]
    reminders: Vec<Value>,
    #[serde(default)]
    docs: Vec<Value>,
    #[serde(default)]
    steps: Vec<Value>,
    #[serde(default)]
    series: Vec<Value>,
    #[serde(default)]
    projects: Vec<Value>,
    #[serde(default)]
    findings: Vec<Value>,
    #[serde(default)]
    prayer: Option<Value>,
    #[serde(default)]
    secrets: Option<Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ArchiveError {
    /// The folder has no Pewit export in it.
    NotAnExport,
    /// Written by a newer version of Pewit.
    TooNew,
    /// The file could not be read as JSON, or is too big.
    Unreadable,
    /// A file or folder could not be read or written.
    Io,
    /// There is nothing waiting to be imported (the preview was not made, or was cancelled).
    NothingToImport,
    /// The database refused.
    Storage,
    /// The password for the secrets of a new export is too short.
    ShortPassword,
    /// The password does not open the secrets of this export.
    WrongPassword,
    /// The person did not let macOS open their secrets.
    Cancelled,
    /// The secrets could not be opened or sealed on this Mac.
    SecretsClosed,
}

/// The records that passed their checks, and how many did not.
#[derive(Debug, Default)]
pub struct Checked {
    pub exported_at: i64,
    pub spaces: Vec<Space>,
    pub todos: Vec<Todo>,
    pub notes: Vec<Note>,
    pub reminders: Vec<ReminderRecord>,
    pub docs: Vec<DocRecord>,
    pub steps: Vec<TodoStep>,
    pub series: Vec<TodoSeries>,
    pub projects: Vec<Project>,
    pub findings: Vec<FindingRecord>,
    pub prayer: Option<PrayerPrefs>,
    pub secrets: Option<SecretsForExport>,
    pub invalid: Invalid,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Invalid {
    pub spaces: u32,
    pub todos: u32,
    pub notes: u32,
    pub reminders: u32,
    pub docs: u32,
    pub steps: u32,
    pub series: u32,
    pub projects: u32,
    pub findings: u32,
}

fn good_id(id: &str) -> bool {
    !id.is_empty() && id.chars().count() <= MAX_ID && !id.chars().any(char::is_control)
}

/// Keeps the records that are valid and cleaned (titles in one line and so on). Records with an
/// id that an earlier record in the file already used are dropped as well.
fn keep<T, R>(values: Vec<Value>, check: impl Fn(R) -> Option<(String, T)>, bad: &mut u32) -> Vec<T>
where
    R: serde::de::DeserializeOwned,
{
    let mut seen = std::collections::HashSet::new();
    let mut kept = Vec::new();
    for value in values {
        let checked = serde_json::from_value::<R>(value).ok().and_then(&check);
        match checked {
            Some((id, record)) if seen.insert(id.clone()) => kept.push(record),
            _ => *bad += 1,
        }
    }
    kept
}

fn space(mut space: Space) -> Option<(String, Space)> {
    if !good_id(&space.id) {
        return None;
    }
    space.name = validation::space_name(&space.name).ok()?;
    Some((space.id.clone(), space))
}

fn todo(mut todo: Todo) -> Option<(String, Todo)> {
    if !good_id(&todo.id) || !good_id(&todo.space_id) {
        return None;
    }
    todo.title = validation::todo_title(&todo.title).ok()?;
    todo.notes = validation::todo_notes(&todo.notes).ok()?;
    match (&todo.due_date, &todo.due_time) {
        (Some(date), time) => {
            let (date, time) = validation::due(date, time.as_deref()).ok()?;
            todo.due_date = Some(date);
            todo.due_time = time;
        }
        (None, None) => {}
        (None, Some(_)) => return None,
    }
    // A damaged series link is dropped, not the todo: it still works as a todo of its own.
    if todo.series_id.as_deref().is_some_and(|id| !good_id(id)) {
        todo.series_id = None;
    }
    Some((todo.id.clone(), todo))
}

fn step(mut step: TodoStep) -> Option<(String, TodoStep)> {
    if !good_id(&step.id) || !good_id(&step.todo_id) {
        return None;
    }
    step.title = validation::step_title(&step.title).ok()?;
    Some((step.id.clone(), step))
}

fn series(mut series: TodoSeries) -> Option<(String, TodoSeries)> {
    if !good_id(&series.id) || !good_id(&series.space_id) {
        return None;
    }
    series.title = validation::todo_title(&series.title).ok()?;
    series.notes = validation::todo_notes(&series.notes).ok()?;
    if let Some(time) = &series.due_time {
        // Any real date carries the time through the same check as a todo's.
        series.due_time = validation::due("2000-01-01", Some(time)).ok()?.1;
    }
    series.rule = validation::series_rule(series.rule).ok()?;
    Some((series.id.clone(), series))
}

fn note(mut note: Note) -> Option<(String, Note)> {
    if !good_id(&note.id) || !good_id(&note.space_id) {
        return None;
    }
    note.title = validation::note_title(&note.title).ok()?;
    note.body = validation::note_body(&note.body).ok()?;
    Some((note.id.clone(), note))
}

fn reminder(mut reminder: ReminderRecord) -> Option<(String, ReminderRecord)> {
    if !good_id(&reminder.id) {
        return None;
    }
    repeat_from_parts(reminder.repeat, reminder.repeat_days).ok()?;
    let (date, time) = validation::reminder_when(&reminder.date, &reminder.time).ok()?;
    parse_when(&date, &time)?;
    reminder.date = date;
    reminder.time = time;
    match (&reminder.target_kind, &reminder.target_id) {
        (None, None) => reminder.title = validation::reminder_title(&reminder.title).ok()?,
        (Some(_), Some(id)) if good_id(id) => reminder.title = String::new(),
        _ => return None,
    }
    Some((reminder.id.clone(), reminder))
}

fn doc(mut doc: DocRecord) -> Option<(String, DocRecord)> {
    let markdown = doc.file.len() > 3 && doc.file.to_ascii_lowercase().ends_with(".md");
    if !good_id(&doc.id)
        || !good_id(&doc.space_id)
        || !is_plain_component(&doc.folder)
        || doc.folder.starts_with('.')
        || !is_plain_component(&doc.file)
        || !markdown
    {
        return None;
    }
    doc.title = validation::doc_title(&doc.title).ok()?;
    Some((doc.id.clone(), doc))
}

fn project(mut project: Project) -> Option<(String, Project)> {
    if !good_id(&project.id) || !good_id(&project.space_id) {
        return None;
    }
    project.name = validation::project_name(&project.name).ok()?;
    Some((project.id.clone(), project))
}

fn finding(mut finding: FindingRecord) -> Option<(String, FindingRecord)> {
    // The id names a folder too.
    if !good_id(&finding.id)
        || !is_plain_component(&finding.id)
        || finding.id.starts_with('.')
        || !good_id(&finding.space_id)
        || finding.round == 0
    {
        return None;
    }
    finding.title = if finding.state == FindingState::Draft && finding.title.trim().is_empty() {
        String::new()
    } else {
        validation::finding_title(&finding.title).ok()?
    };
    finding.expected = validation::finding_expected(&finding.expected).ok()?;
    finding.return_note = validation::finding_text(&finding.return_note).ok()?;
    finding.app = validation::finding_text(&finding.app).unwrap_or_default();
    finding.address = validation::finding_address(&finding.address).unwrap_or_default();
    finding.page_title = validation::finding_text(&finding.page_title).unwrap_or_default();
    finding.system = validation::finding_text(&finding.system).unwrap_or_default();
    finding.marked_by = finding
        .marked_by
        .and_then(|name| validation::finding_text(&name).ok())
        .filter(|name| !name.is_empty());
    // A list of marks that cannot be read may hold a cover: then the picture stays behind, not the words.
    let pictures = finding
        .pictures()
        .filter_map(|picture| {
            let list = marks::cleaned(marks::from_text(&picture.marks)?).ok()?;
            let is_file = |file: &String| is_plain_component(file) && !file.starts_with('.');
            is_file(&picture.file).then(|| PictureRecord {
                file: picture.file.clone(),
                marks: marks::to_text(&list),
                video: picture.video.clone().filter(is_file),
            })
        })
        .take(MAX_PICTURES)
        .collect();
    finding.set_pictures(pictures);
    finding.talk = finding.talk.into_iter().filter_map(talk::checked).collect();
    Some((finding.id.clone(), finding))
}

/// Reads the JSON of an export and checks every record.
pub fn parse(text: &str) -> Result<Checked, ArchiveError> {
    let raw: RawFile = serde_json::from_str(text).map_err(|error| {
        // A file that is JSON but not an export is "not an export", not "unreadable".
        if error.is_data() {
            ArchiveError::NotAnExport
        } else {
            ArchiveError::Unreadable
        }
    })?;
    if raw.format != FORMAT {
        return Err(ArchiveError::NotAnExport);
    }
    if raw.version > VERSION {
        return Err(ArchiveError::TooNew);
    }
    if raw.version == 0 {
        return Err(ArchiveError::NotAnExport);
    }
    let mut invalid = Invalid::default();
    let spaces = keep(raw.spaces, space, &mut invalid.spaces);
    let todos = keep(raw.todos, todo, &mut invalid.todos);
    let notes = keep(raw.notes, note, &mut invalid.notes);
    let reminders = keep(raw.reminders, reminder, &mut invalid.reminders);
    let docs = keep(raw.docs, doc, &mut invalid.docs);
    let steps = keep(raw.steps, step, &mut invalid.steps);
    let series = keep(raw.series, series, &mut invalid.series);
    let projects = keep(raw.projects, project, &mut invalid.projects);
    let findings = keep(raw.findings, finding, &mut invalid.findings);
    // Off here, whatever it was there: an import must not be what starts a download. The city and the rest are kept, so
    // one switch turns it on.
    let prayer = raw
        .prayer
        .and_then(|value| serde_json::from_value::<PrayerPrefs>(value).ok())
        .map(|prefs| PrayerPrefs {
            enabled: false,
            ..prefs.cleaned()
        });
    // Secrets Pewit cannot make sense of are not left out without a word.
    let secrets = raw
        .secrets
        .map(|value| {
            serde_json::from_value::<SecretsForExport>(value)
                .ok()
                .filter(SecretsForExport::is_fine)
                .ok_or(ArchiveError::Unreadable)
        })
        .transpose()?;
    Ok(Checked {
        exported_at: raw.exported_at,
        spaces,
        todos,
        notes,
        reminders,
        docs,
        steps,
        series,
        projects,
        findings,
        prayer,
        secrets,
        invalid,
    })
}

/// How one kind of record fared in an import.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct KindSummary {
    /// New: added (or, in a preview, would be added).
    pub added: u32,
    /// Already here with the same id: left as they are.
    pub existing: u32,
    /// Not imported: damaged, something they need is missing, or the name is taken.
    pub skipped: u32,
}

/// What an import did, or in a preview what it would do.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ImportSummary {
    pub spaces: KindSummary,
    pub todos: KindSummary,
    pub notes: KindSummary,
    pub reminders: KindSummary,
    pub docs: KindSummary,
    pub steps: KindSummary,
    pub series: KindSummary,
    pub projects: KindSummary,
    pub findings: KindSummary,
    /// Secrets in the file: they come along only with the password of the export.
    pub secrets: u32,
    /// Those of them that are here already and cannot be opened on this Mac: the file can bring them back.
    pub secrets_closed: u32,
    /// Those of them that did not open with the password: damaged.
    pub secrets_failed: u32,
    /// When the export was made, in UTC milliseconds (0 when it does not say).
    #[ts(type = "number")]
    pub exported_at: i64,
}

/// What an export wrote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExportResult {
    /// The folder that was made.
    pub path: String,
    pub spaces: u32,
    pub todos: u32,
    pub notes: u32,
    pub reminders: u32,
    pub docs: u32,
    pub steps: u32,
    pub series: u32,
    pub findings: u32,
    /// Docs whose file could not be copied (gone, or not text): left out of the export, and the
    /// user is told.
    pub docs_failed: u32,
    /// Secrets in it; 0 when they were not asked for.
    pub secrets: u32,
    /// Secrets that were asked for and are not in it: they cannot be opened on this Mac.
    pub secrets_failed: u32,
    /// Pictures that are not in the export, because their file could not be read. Their findings are.
    pub pictures_failed: u32,
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn file(extra: Value) -> String {
        let mut base = json!({
            "format": FORMAT, "version": 1, "exportedAt": 5, "appVersion": "0.1.0",
            "spaces": [], "todos": [], "notes": [], "reminders": [], "docs": []
        });
        for (key, value) in extra.as_object().cloned().unwrap_or_default() {
            base[key] = value;
        }
        base.to_string()
    }

    fn space(id: &str) -> Value {
        json!({"id": id, "name": "Work", "color": "sage", "position": 1024, "archived": false, "createdAt": 1, "updatedAt": 2})
    }

    fn todo(id: &str, space_id: &str) -> Value {
        json!({"id": id, "spaceId": space_id, "title": " Pay  rent ", "notes": "a\nb", "doneAt": null,
               "dueDate": "2026-12-20", "dueTime": "9:00", "position": 1024, "createdAt": 1, "updatedAt": 2})
    }

    #[test]
    fn a_good_file_is_read_and_its_records_are_cleaned() {
        let text = file(json!({"spaces": [space("s1")], "todos": [todo("t1", "s1")]}));
        let checked = parse(&text).unwrap();
        assert_eq!(checked.exported_at, 5);
        assert_eq!(checked.spaces.len(), 1);
        assert_eq!(checked.todos[0].title, "Pay rent");
        assert_eq!(checked.todos[0].due_time.as_deref(), Some("09:00"));
        assert_eq!(checked.invalid, Invalid::default());
    }

    #[test]
    fn other_files_and_newer_versions_are_refused_as_a_whole() {
        assert_eq!(parse("{ not json").unwrap_err(), ArchiveError::Unreadable);
        assert_eq!(parse("[]").unwrap_err(), ArchiveError::NotAnExport);
        assert_eq!(parse("{}").unwrap_err(), ArchiveError::NotAnExport);
        assert_eq!(
            parse(&json!({"format": "something-else", "version": 1}).to_string()).unwrap_err(),
            ArchiveError::NotAnExport
        );
        assert_eq!(
            parse(&json!({"format": FORMAT, "version": VERSION + 1}).to_string()).unwrap_err(),
            ArchiveError::TooNew
        );
        assert_eq!(
            parse(&json!({"format": FORMAT, "version": 0}).to_string()).unwrap_err(),
            ArchiveError::NotAnExport
        );
    }

    #[test]
    fn a_damaged_record_is_skipped_and_counted_and_the_rest_are_kept() {
        let mut bad_date = todo("t2", "s1");
        bad_date["dueDate"] = json!("2026-13-40");
        let mut no_title = todo("t3", "s1");
        no_title["title"] = json!("   ");
        let text = file(json!({
            "spaces": [space("s1"), {"id": "s2"}, space("s1")],
            "todos": [todo("t1", "s1"), bad_date, no_title, "nonsense", todo("t1", "s1")],
        }));
        let checked = parse(&text).unwrap();
        assert_eq!(checked.spaces.len(), 1);
        assert_eq!(
            checked.invalid.spaces, 2,
            "a record without fields, and a repeated id"
        );
        assert_eq!(checked.todos.len(), 1);
        assert_eq!(checked.invalid.todos, 4);
    }

    #[test]
    fn ids_must_be_plain() {
        let mut long = space("x");
        long["id"] = json!("x".repeat(65));
        let mut control = space("y");
        control["id"] = json!("a\nb");
        let text = file(json!({"spaces": [long, control, space("")]}));
        let checked = parse(&text).unwrap();
        assert!(checked.spaces.is_empty());
        assert_eq!(checked.invalid.spaces, 3);
    }

    #[test]
    fn reminders_are_checked_for_their_time_repeat_and_target() {
        let good = json!({"id": "r1", "targetKind": null, "targetId": null, "title": "call", "date": "2026-12-17", "time": "09:00",
                          "repeat": "none", "repeatDays": 0, "snoozedUntil": null, "notifiedAt": null, "createdAt": 1, "updatedAt": 2});
        let variant = |id: &str, key: &str, value: Value| {
            let mut copy = good.clone();
            copy["id"] = json!(id);
            copy[key] = value;
            copy
        };
        let mut linked = variant("r4", "targetKind", json!("todo"));
        linked["targetId"] = json!("t1");
        linked["title"] = json!("ignored");
        let reminders = vec![
            good.clone(),
            variant("r2", "repeat", json!("weekly")),
            variant("r3", "targetKind", json!("todo")),
            linked,
            variant("r5", "title", json!("")),
            variant("r6", "repeat", json!("yearly")),
        ];
        let checked = parse(&file(json!({ "reminders": reminders }))).unwrap();
        let ids: Vec<&str> = checked.reminders.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, ["r1", "r4"]);
        assert_eq!(
            checked.reminders[1].title, "",
            "a linked reminder shows its target's title"
        );
        assert_eq!(checked.invalid.reminders, 4);
    }

    #[test]
    fn docs_must_point_at_plain_markdown_files() {
        let doc = |id: &str, folder: &str, file: &str| json!({"id": id, "spaceId": "s1", "title": "Plan", "folder": folder, "file": file, "createdAt": 1, "updatedAt": 2});
        let checked = parse(&file(json!({"docs": [
            doc("d1", "Work", "plan.md"),
            doc("d2", "..", "plan.md"),
            doc("d3", "Work", "../x.md"),
            doc("d4", "Work/sub", "plan.md"),
            doc("d5", "Work", "plan.txt"),
            doc("d6", ".trash", "plan.md"),
            doc("d7", "Work", ".md"),
            doc("d8", "Work", "PLAN.MD"),
        ]})))
        .unwrap();
        let ids: Vec<&str> = checked.docs.iter().map(|d| d.id.as_str()).collect();
        assert_eq!(ids, ["d1", "d8"]);
        assert_eq!(checked.invalid.docs, 6);
    }

    #[test]
    fn a_record_with_too_long_text_is_skipped() {
        let mut long = todo("t1", "s1");
        long["title"] = json!("x".repeat(validation::MAX_TODO_TITLE + 1));
        let checked = parse(&file(json!({"todos": [long]}))).unwrap();
        assert!(checked.todos.is_empty());
        assert_eq!(checked.invalid.todos, 1);
    }

    fn step(id: &str, todo_id: &str) -> Value {
        json!({"id": id, "todoId": todo_id, "title": " ask  for the PO ", "doneAt": null,
               "position": 1024, "createdAt": 1, "updatedAt": 2})
    }

    fn series(id: &str, rule: Value) -> Value {
        json!({"id": id, "spaceId": "s1", "title": "Water the plants", "notes": "", "dueTime": "9:00",
               "rule": rule, "createdAt": 1, "updatedAt": 2})
    }

    #[test]
    fn a_version_1_file_reads_with_no_steps_or_series_and_the_new_fields_off() {
        let checked = parse(&file(
            json!({"spaces": [space("s1")], "todos": [todo("t1", "s1")]}),
        ))
        .unwrap();
        assert!(checked.steps.is_empty() && checked.series.is_empty());
        assert!(!checked.todos[0].starred);
        assert_eq!(checked.todos[0].series_id, None);
    }

    #[test]
    fn findings_are_checked_and_one_with_marks_nobody_can_read_loses_only_its_picture() {
        let finding = |id: &str| {
            json!({"id": id, "spaceId": "s1", "projectId": null, "kind": "issue", "title": "Wrong  color", "expected": "",
                   "app": "Safari", "state": "open", "round": 1, "markedBy": null, "markedAt": null, "returnNote": "",
                   "createdAt": 1, "updatedAt": 2, "doneAt": null,
                   "picture": {"file": "original.png", "marks": "{\"v\":1,\"marks\":[]}"}})
        };
        let with = |id: &str, key: &str, value: Value| {
            let mut copy = finding(id);
            copy[key] = value;
            copy
        };
        let checked = parse(&file(json!({
            "version": 3,
            "projects": [
                {"id": "p1", "spaceId": "s1", "name": " New  checkout ", "createdAt": 1, "updatedAt": 1},
                {"id": "p2", "spaceId": "s1", "name": "", "createdAt": 1, "updatedAt": 1},
            ],
            "findings": [
                finding("f1"),
                with("f2", "picture", json!({"file": "original.png", "marks": "???"})),
                with("f3", "picture", json!({"file": "../x.png", "marks": "{\"v\":1,\"marks\":[]}"})),
                with("f4", "title", json!("")),
                with("..", "title", json!("a folder above")),
                with("f6", "round", json!(0)),
                with("f7", "state", json!("lost")),
            ],
        })))
        .unwrap();
        assert_eq!(checked.projects.len(), 1);
        assert_eq!(checked.projects[0].name, "New checkout");
        let kept: Vec<(&str, bool)> = checked
            .findings
            .iter()
            .map(|one| (one.id.as_str(), one.picture.is_some()))
            .collect();
        assert_eq!(kept, [("f1", true), ("f2", false), ("f3", false)]);
        assert_eq!((checked.invalid.projects, checked.invalid.findings), (1, 4));
    }

    #[test]
    fn steps_and_series_are_cleaned_and_damaged_ones_are_counted() {
        let mut linked = todo("t1", "s1");
        linked["starred"] = json!(true);
        linked["seriesId"] = json!("r1");
        let mut broken_link = todo("t2", "s1");
        broken_link["seriesId"] = json!("");
        let text = file(json!({
            "version": 2,
            "spaces": [space("s1")],
            "todos": [linked, broken_link],
            "steps": [step("p1", "t1"), step("p2", ""), {"id": "p3"}],
            "series": [
                series("r1", json!({"kind": "dates", "dates": ["2027-01-08", "2027-01-01"]})),
                series("r2", json!({"kind": "weekly", "days": 0})),
                series("r3", json!({"kind": "yearly"})),
            ],
        }));
        let checked = parse(&text).unwrap();
        assert!(checked.todos[0].starred);
        assert_eq!(checked.todos[0].series_id.as_deref(), Some("r1"));
        assert_eq!(
            checked.todos[1].series_id, None,
            "a damaged link is dropped, the todo kept"
        );
        assert_eq!(checked.steps.len(), 1);
        assert_eq!(checked.steps[0].title, "ask for the PO");
        assert_eq!(checked.invalid.steps, 2);
        assert_eq!(checked.series.len(), 1);
        assert_eq!(checked.series[0].due_time.as_deref(), Some("09:00"));
        assert_eq!(
            checked.series[0].rule,
            crate::domain::model::SeriesRule::Dates {
                dates: vec!["2027-01-01".into(), "2027-01-08".into()]
            }
        );
        assert_eq!(checked.invalid.series, 2);
    }
}
