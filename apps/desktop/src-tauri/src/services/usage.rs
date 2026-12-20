//! Reads the agent logs into the usage counts (Phase 17B, D-103, D-117).
//!
//! A pass opens a log read-only, continues from where the last pass stopped, folds each whole line into counts
//! (only whitelisted numbers and names are read: see `domain::usage`), and stores the counts together with the
//! new offset in one transaction. A log is never written, moved or locked.

use std::fs::File;
use std::io::{BufReader, Seek, SeekFrom};
use std::path::Path;
use std::sync::PoisonError;
use std::sync::atomic::{AtomicBool, Ordering};

use super::Services;
use crate::domain::civil::format_date;
use crate::domain::error::AppError;
use crate::domain::usage::sources::{self, UsageSource};
use crate::domain::usage::state::state_of;
use crate::domain::usage::summary::{
    SEVEN_DAYS_MS, SourceLimits, UsageBudgets, UsageSessionView, UsageStatus, UsageSummary,
    summarize,
};
use crate::domain::usage::{BUCKET_MS, Batch, CodexState, Provider, claude, codex};
use crate::domain::zone::{SystemZone, Zone};
use crate::store::usage::{self, FileState};
use crate::store::usage_logs::{
    CHUNK_BYTES, HEAD_BYTES, LogFile, LogRoots, discover, head_hash, read_lines,
};

/// What one reading pass did.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct IngestReport {
    /// Files looked at.
    pub files: u32,
    /// Files that had something new.
    pub read: u32,
    /// Bytes consumed.
    pub bytes: u64,
    /// Lines parsed into counts.
    pub lines: u64,
    /// Files that could not be read (gone, or an I/O error).
    pub failed: u32,
    /// Files macOS would not let the app open: the person may need to allow access.
    pub denied: u32,
}

impl IngestReport {
    fn add(&mut self, other: Self) {
        self.files += other.files;
        self.read += other.read;
        self.bytes += other.bytes;
        self.lines += other.lines;
        self.failed += other.failed;
        self.denied += other.denied;
    }
}

impl Services {
    /// Reads every log under the roots. Stops early (between chunks) when `stop` is set.
    pub fn usage_ingest_all(&self, roots: &LogRoots, stop: &AtomicBool) -> IngestReport {
        self.usage_reading.store(true, Ordering::Relaxed);
        let mut report = IngestReport::default();
        for file in discover(roots) {
            if stop.load(Ordering::Relaxed) {
                break;
            }
            report.add(self.usage_ingest_file(&file, stop));
        }
        self.usage_finished(&report);
        report
    }

    fn usage_finished(&self, report: &IngestReport) {
        self.usage_denied
            .store(report.denied > 0, Ordering::Relaxed);
        self.usage_reading.store(false, Ordering::Relaxed);
    }

    /// Reads the logs among `paths` (what a watcher saw change); other paths are ignored.
    pub fn usage_ingest_paths(
        &self,
        roots: &LogRoots,
        paths: &[std::path::PathBuf],
        stop: &AtomicBool,
    ) -> IngestReport {
        self.usage_reading.store(true, Ordering::Relaxed);
        let mut report = IngestReport::default();
        for path in paths {
            if stop.load(Ordering::Relaxed) {
                break;
            }
            if let Some(provider) = roots.classify(path) {
                let file = LogFile::new(path.clone(), provider).with_source(roots.source_of(path));
                report.add(self.usage_ingest_file(&file, stop));
            }
        }
        // A refusal is remembered until a pass reads something; a quiet pass does not clear it.
        if report.denied > 0 {
            self.usage_denied.store(true, Ordering::Relaxed);
        } else if report.read > 0 {
            self.usage_denied.store(false, Ordering::Relaxed);
        }
        self.usage_reading.store(false, Ordering::Relaxed);
        report
    }

    /// Reads what is new in one log.
    pub fn usage_ingest_file(&self, file: &LogFile, stop: &AtomicBool) -> IngestReport {
        let _one_at_a_time = self
            .usage_lock
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let mut report = IngestReport {
            files: 1,
            ..IngestReport::default()
        };
        match self.ingest_locked(file, stop) {
            Ok(done) => {
                report.bytes = done.bytes;
                report.lines = done.lines;
                report.read = u32::from(done.bytes > 0);
            }
            Err(Failure::Denied) => report.denied = 1,
            Err(Failure::Other) => report.failed = 1,
        }
        report
    }

    fn ingest_locked(&self, file: &LogFile, stop: &AtomicBool) -> Result<Done, Failure> {
        let mut handle = File::open(&file.path).map_err(Failure::from_io)?;
        let length = handle.metadata().map_err(Failure::from_io)?.len();
        let mut state = self
            .read(|conn, _| Ok(usage::file_get(conn, &file.key)?))
            .map_err(|_| Failure::Other)?
            .unwrap_or_else(|| FileState::new(file.key.clone(), file.provider));
        state.provider = file.provider;

        if !prefix_unchanged(&file.path, &state, length)? {
            // Replaced or cut shorter: logs only grow, so start again. What was counted before stays (D-117).
            state = FileState::new(file.key.clone(), file.provider);
        }
        if state.offset as u64 >= length {
            return Ok(Done::default());
        }

        handle
            .seek(SeekFrom::Start(state.offset as u64))
            .map_err(Failure::from_io)?;
        let mut reader = BufReader::with_capacity(64 * 1024, handle);
        let mut done = Done::default();
        loop {
            let mut batch = Batch {
                source: file.source.clone(),
                ..Batch::default()
            };
            let mut lines = 0u64;
            let mut codex_state = CodexState {
                session_id: state.session_id.clone(),
                folder: state.folder.clone(),
                client: state.client.clone(),
                client_version: state.client_version.clone(),
                last_total: state.last_total,
            };
            let mut last_message_id = std::mem::take(&mut state.last_message_id);
            let used = read_lines(&mut reader, CHUNK_BYTES, |line| match file.provider {
                Provider::Claude => {
                    if let Some(event) = claude::parse_line(line) {
                        lines += 1;
                        batch.claude(event, &mut last_message_id);
                    }
                }
                Provider::Codex => {
                    if let Some(event) = codex::parse_line(line) {
                        lines += 1;
                        batch.codex(event, &mut codex_state);
                    }
                }
            })
            .map_err(Failure::from_io)?;
            state.last_message_id = last_message_id;
            state.session_id = codex_state.session_id;
            state.folder = codex_state.folder;
            state.client = codex_state.client;
            state.client_version = codex_state.client_version;
            state.last_total = codex_state.last_total;
            if used == 0 {
                break;
            }
            state.offset += used as i64;
            let head_len = HEAD_BYTES.min(state.offset as usize);
            state.head = head_hash(&file.path, head_len)
                .map_err(Failure::from_io)?
                .ok_or(Failure::Other)?;
            state.head_len = head_len as i64;
            state.read_at = self.clock.now_ms();
            self.write(|tx, _, _| {
                usage::apply(tx, &batch)?;
                usage::file_put(tx, &state)?;
                Ok(())
            })
            .map_err(|_| Failure::Other)?;
            done.bytes += used;
            done.lines += lines;
            if used < CHUNK_BYTES || stop.load(Ordering::Relaxed) {
                break;
            }
        }
        Ok(done)
    }
}

#[derive(Default)]
struct Done {
    bytes: u64,
    lines: u64,
}

enum Failure {
    Denied,
    Other,
}

impl Failure {
    fn from_io(error: std::io::Error) -> Self {
        if error.kind() == std::io::ErrorKind::PermissionDenied {
            Self::Denied
        } else {
            Self::Other
        }
    }
}

/// Whether the file still starts the way it did when it was last read, and is not shorter than what was read.
fn prefix_unchanged(path: &Path, state: &FileState, length: u64) -> Result<bool, Failure> {
    if state.offset == 0 {
        return Ok(true);
    }
    if state.offset as u64 > length {
        return Ok(false);
    }
    match head_hash(path, state.head_len as usize).map_err(Failure::from_io)? {
        Some(hash) => Ok(hash == state.head),
        None => Ok(false),
    }
}

impl Services {
    /// Whether the usage reader is on. Off until the person turns it on (D-117).
    pub fn usage_enabled_get(&self) -> Result<bool, AppError> {
        Ok(self.settings_get(USAGE_ENABLED)?.as_deref() == Some("true"))
    }

    /// Turns the reader on or off. Turning it off forgets every count and every offset.
    pub fn usage_enabled_set(&self, enabled: bool) -> Result<(), AppError> {
        self.write(|tx, _, _| {
            if !enabled {
                usage::forget_all(tx)?;
            }
            crate::store::settings::set(tx, USAGE_ENABLED, if enabled { "true" } else { "false" })?;
            Ok(())
        })
    }

    /// Forgets every count and offset, keeping the setting. The next pass reads the logs again.
    pub fn usage_forget(&self) -> Result<(), AppError> {
        self.write(|tx, _, _| Ok(usage::forget_all(tx)?))
    }
}

const USAGE_ENABLED: &str = "usage_enabled";
const USAGE_SOURCES: &str = "usage_sources";
const USAGE_BUDGET_5H: &str = "usage_budget_5h";
const USAGE_BUDGET_7D: &str = "usage_budget_7d";
/// A budget above this is a typing mistake.
const MAX_BUDGET: i64 = 1_000_000_000_000;

fn parse_budget(value: Option<String>) -> i64 {
    value
        .and_then(|text| text.parse::<i64>().ok())
        .map_or(0, |n| n.clamp(0, MAX_BUDGET))
}

impl Services {
    /// The log folders the person added (D-122); none until they add one. A damaged value reads as none.
    pub fn usage_sources_get(&self) -> Result<Vec<UsageSource>, AppError> {
        Ok(self
            .settings_get(USAGE_SOURCES)?
            .and_then(|json| serde_json::from_str(&json).ok())
            .unwrap_or_default())
    }

    /// Saves the list. What was counted so far is forgotten when the list changed, because the counts do not say
    /// which folder they came from: the next pass reads everything again, from the usual places and the added ones.
    pub fn usage_sources_set(
        &self,
        sources: Vec<UsageSource>,
    ) -> Result<Vec<UsageSource>, AppError> {
        let clean = sources::clean(sources, |path| std::path::Path::new(path).is_dir())?;
        if clean == self.usage_sources_get()? {
            return Ok(clean);
        }
        let json = serde_json::to_string(&clean).map_err(AppError::storage)?;
        self.write(|tx, _, _| {
            usage::forget_all(tx)?;
            crate::store::settings::set(tx, USAGE_SOURCES, &json)?;
            Ok(())
        })?;
        Ok(clean)
    }
}

impl Services {
    /// The two budgets, in tokens; 0 is none.
    pub fn usage_budgets_get(&self) -> Result<UsageBudgets, AppError> {
        Ok(UsageBudgets {
            five_hour: parse_budget(self.settings_get(USAGE_BUDGET_5H)?),
            seven_day: parse_budget(self.settings_get(USAGE_BUDGET_7D)?),
        })
    }

    pub fn usage_budgets_set(&self, budgets: UsageBudgets) -> Result<UsageBudgets, AppError> {
        let clean = UsageBudgets {
            five_hour: budgets.five_hour.clamp(0, MAX_BUDGET),
            seven_day: budgets.seven_day.clamp(0, MAX_BUDGET),
        };
        self.write(|tx, _, _| {
            crate::store::settings::set(tx, USAGE_BUDGET_5H, &clean.five_hour.to_string())?;
            crate::store::settings::set(tx, USAGE_BUDGET_7D, &clean.seven_day.to_string())?;
            Ok(())
        })?;
        Ok(clean)
    }

    /// Sums the usage in `[from, to)` and measures the rolling windows now.
    ///
    /// Limits per account come from two reporters (D-124): the status line file (Claude Code in a terminal) and APX
    /// Terminal's own record (its headless chats, where no status line runs). Each hears only its own sessions, so the
    /// newer report wins. APX is read only once the person added one of its profile folders.
    pub fn usage_summary(
        &self,
        from: i64,
        to: i64,
        limits_file: Option<&std::path::Path>,
        apx_file: Option<&std::path::Path>,
    ) -> Result<UsageSummary, AppError> {
        use crate::domain::usage::apx::{newest, profile_id};
        use crate::store::claude_link::{limits_file_for, read_limits};
        let budgets = self.usage_budgets_get()?;
        let sources = self.usage_sources_get()?;
        let uses_apx = sources
            .iter()
            .any(|s| profile_id(sources::config_dir(&s.path)).is_some());
        let apx = apx_file
            .filter(|_| uses_apx)
            .map(crate::store::apx::read_claude)
            .unwrap_or_default();
        self.read(|conn, moment| {
            let live = |limits| crate::domain::usage::limits::live(limits, moment.now_ms);
            let main = newest(
                limits_file.and_then(|file| read_limits(file, moment.now_ms)),
                apx.main.and_then(live),
            );
            let range = usage::buckets_between(conn, from, to)?;
            let recent = usage::buckets_between(
                conn,
                moment.now_ms - SEVEN_DAYS_MS - BUCKET_MS,
                moment.now_ms + BUCKET_MS,
            )?;
            let mut summary = summarize(
                &range,
                &recent,
                (from, to),
                moment.now_ms,
                budgets,
                main,
                |at| format_date(SystemZone.local_of(at).date()),
            );
            summary.source_limits = sources
                .iter()
                .map(|source| SourceLimits {
                    limits: newest(
                        limits_file.and_then(|base| {
                            read_limits(&limits_file_for(base, &source.path), moment.now_ms)
                        }),
                        apx.for_config_dir(sources::config_dir(&source.path))
                            .and_then(live),
                    ),
                    source: source.label.clone(),
                })
                .collect();
            Ok(summary)
        })
    }

    /// The newest sessions, newest first.
    pub fn usage_sessions(&self, limit: u32) -> Result<Vec<UsageSessionView>, AppError> {
        let limit = i64::from(limit.clamp(1, 200));
        self.read(|conn, moment| {
            let now = moment.now_ms;
            Ok(usage::sessions_recent(conn, limit)?
                .into_iter()
                .map(|row| {
                    let state = state_of(
                        row.provider,
                        &row.last_stop,
                        row.open_turn,
                        row.last_at,
                        now,
                    );
                    UsageSessionView {
                        provider: row.provider,
                        session_id: row.session_id,
                        folder: row.folder,
                        model: row.model,
                        client: row.client,
                        client_version: row.client_version,
                        first_at: row.first_at,
                        last_at: row.last_at,
                        last_stop: row.last_stop,
                        open_turn: row.open_turn,
                        state,
                        budget_tokens: row.counters.budget_tokens(),
                        counts: row.counters,
                        reported_cost_usd: row.reported_cost_usd,
                        lines_added: row.lines_added,
                        lines_removed: row.lines_removed,
                        api_ms: row.api_ms,
                        tool_ms: row.tool_ms,
                        source: row.source,
                    }
                })
                .collect())
        })
    }

    pub fn usage_status(&self) -> Result<UsageStatus, AppError> {
        let enabled = self.usage_enabled_get()?;
        let (buckets, sessions, files, last_read_at) =
            self.read(|conn, _| Ok(usage::totals(conn)?))?;
        Ok(UsageStatus {
            enabled,
            buckets,
            sessions,
            files,
            last_read_at,
            denied: self.usage_denied.load(Ordering::Relaxed),
            reading: self.usage_reading.load(Ordering::Relaxed),
        })
    }
}

#[cfg(test)]
mod tests {
    use std::io::Write;
    use std::time::Instant;

    use super::*;
    use crate::services::testing::fixture;

    struct Temp(std::path::PathBuf);

    impl Temp {
        fn new(tag: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "pewit-usage-svc-{tag}-{}-{}",
                std::process::id(),
                uuid::Uuid::now_v7()
            ));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn roots(&self) -> LogRoots {
            LogRoots::from_home(&self.0)
        }
        fn claude_file(&self, name: &str) -> std::path::PathBuf {
            let dir = self.0.join(".claude/projects/-Users-x-app");
            std::fs::create_dir_all(&dir).unwrap();
            dir.join(name)
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn line(id: &str, output: i64) -> String {
        format!(
            "{{\"type\":\"assistant\",\"sessionId\":\"s1\",\"cwd\":\"/Users/x/app\",\"timestamp\":\"2026-12-16T09:00:00.000Z\",\
             \"message\":{{\"id\":\"{id}\",\"model\":\"m\",\"stop_reason\":\"end_turn\",\"content\":[{{\"text\":\"SECRET MARKER\"}}],\
             \"usage\":{{\"input_tokens\":1,\"output_tokens\":{output}}}}}}}\n"
        )
    }

    fn totals(services: &Services) -> (i64, i64, i64, Option<i64>) {
        services.read(|conn, _| Ok(usage::totals(conn)?)).unwrap()
    }

    fn output_tokens(services: &Services) -> i64 {
        services
            .read(|conn, _| {
                Ok(conn.query_row(
                    "SELECT COALESCE(SUM(output_tokens), 0) FROM usage_buckets",
                    [],
                    |row| row.get(0),
                )?)
            })
            .unwrap()
    }

    fn pass(services: &Services, temp: &Temp) -> IngestReport {
        services.usage_ingest_all(&temp.roots(), &AtomicBool::new(false))
    }

    #[test]
    fn a_first_pass_counts_and_a_second_pass_adds_nothing() {
        let (services, _) = fixture();
        let temp = Temp::new("first");
        std::fs::write(temp.claude_file("s1.jsonl"), line("a", 10) + &line("b", 5)).unwrap();
        let first = pass(&services, &temp);
        assert_eq!((first.files, first.read, first.lines), (1, 1, 2));
        assert_eq!(output_tokens(&services), 15);
        let second = pass(&services, &temp);
        assert_eq!((second.read, second.bytes), (0, 0));
        assert_eq!(output_tokens(&services), 15);
    }

    #[test]
    fn an_appended_line_is_the_only_one_read_again() {
        let (services, _) = fixture();
        let temp = Temp::new("append");
        let path = temp.claude_file("s1.jsonl");
        std::fs::write(&path, line("a", 10)).unwrap();
        pass(&services, &temp);
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .unwrap();
        file.write_all(line("b", 7).as_bytes()).unwrap();
        let report = pass(&services, &temp);
        assert_eq!(report.lines, 1);
        assert_eq!(output_tokens(&services), 17);
    }

    #[test]
    fn a_line_still_being_written_waits_for_its_end() {
        let (services, _) = fixture();
        let temp = Temp::new("partial");
        let path = temp.claude_file("s1.jsonl");
        let whole = line("a", 10);
        let (head, tail) = whole.split_at(whole.len() - 20);
        std::fs::write(&path, head).unwrap();
        pass(&services, &temp);
        assert_eq!(output_tokens(&services), 0);
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .unwrap();
        file.write_all(tail.as_bytes()).unwrap();
        pass(&services, &temp);
        assert_eq!(output_tokens(&services), 10);
    }

    #[test]
    fn a_replaced_file_is_read_from_its_start() {
        let (services, _) = fixture();
        let temp = Temp::new("replaced");
        let path = temp.claude_file("s1.jsonl");
        std::fs::write(&path, line("a", 10) + &line("b", 10)).unwrap();
        pass(&services, &temp);
        // Same path, other content and shorter.
        std::fs::write(&path, line("c", 3)).unwrap();
        pass(&services, &temp);
        assert_eq!(output_tokens(&services), 23, "earlier counts stay (D-117)");
    }

    #[test]
    fn a_log_that_cannot_be_opened_is_counted_as_denied() {
        use std::os::unix::fs::PermissionsExt;
        let (services, _) = fixture();
        let temp = Temp::new("denied");
        let path = temp.claude_file("s1.jsonl");
        std::fs::write(&path, line("a", 10)).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o000)).unwrap();
        if File::open(&path).is_ok() {
            return; // running as a user who can read anything
        }
        let report = pass(&services, &temp);
        assert_eq!((report.denied, report.read), (1, 0));
    }

    #[test]
    fn nothing_but_counts_and_a_path_hash_is_stored() {
        let (services, _) = fixture();
        let temp = Temp::new("private");
        std::fs::write(temp.claude_file("s1.jsonl"), line("a", 10)).unwrap();
        pass(&services, &temp);
        let dump = services
            .read(|conn, _| {
                let mut text = String::new();
                for table in ["usage_buckets", "usage_sessions", "usage_files"] {
                    let mut statement = conn.prepare(&format!("SELECT * FROM {table}"))?;
                    let columns = statement.column_count();
                    let mut rows = statement.query([])?;
                    while let Some(row) = rows.next()? {
                        for at in 0..columns {
                            match row.get_ref(at)? {
                                rusqlite::types::ValueRef::Text(bytes) => {
                                    text.push_str(&String::from_utf8_lossy(bytes));
                                }
                                other => text.push_str(&format!("{other:?}")),
                            }
                            text.push(' ');
                        }
                    }
                }
                Ok(text)
            })
            .unwrap();
        assert!(!dump.contains("SECRET MARKER"));
        assert!(!dump.contains(".claude"), "no log path is kept");
        assert!(dump.contains("app"), "the folder name is kept");
    }

    #[test]
    fn a_log_folder_added_by_the_person_is_read_and_its_sessions_carry_its_name() {
        let (services, _) = fixture();
        let temp = Temp::new("extra");
        std::fs::write(temp.claude_file("s1.jsonl"), line("a", 10)).unwrap();
        let extra = temp.0.join("apx").join("claude");
        let project = extra.join("projects").join("-Users-me-site");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(
            project.join("s2.jsonl"),
            line("b", 5).replace("\"s1\"", "\"s2\""),
        )
        .unwrap();
        services
            .usage_sources_set(vec![UsageSource {
                label: "APX".into(),
                path: extra.to_string_lossy().into_owned(),
            }])
            .unwrap();
        let roots = temp
            .roots()
            .with_extra(vec![crate::store::usage_logs::ExtraRoot::new(
                "APX", &extra,
            )]);
        let report = services.usage_ingest_all(&roots, &AtomicBool::new(false));
        assert_eq!(report.files, 2);
        let sessions = services.usage_sessions(10).unwrap();
        let by = |id: &str| {
            sessions
                .iter()
                .find(|s| s.session_id == id)
                .unwrap()
                .source
                .clone()
        };
        assert_eq!(by("s1"), "");
        assert_eq!(by("s2"), "APX");
        assert_eq!(output_tokens(&services), 15, "both folders count");
    }

    #[test]
    fn each_added_folder_reports_the_limits_of_its_own_account() {
        let (services, _) = fixture();
        let temp = Temp::new("limits");
        let folder = temp.0.join("apx");
        std::fs::create_dir_all(&folder).unwrap();
        services
            .usage_sources_set(vec![
                UsageSource {
                    label: "APX".into(),
                    path: folder.to_string_lossy().into_owned(),
                },
                UsageSource {
                    label: "Other".into(),
                    path: temp.0.to_string_lossy().into_owned(),
                },
            ])
            .unwrap();
        let base = temp.0.join("claude-limits.json");
        let file = crate::store::claude_link::limits_file_for(&base, &folder.to_string_lossy());
        let reset = (services.read(|_, m| Ok(m.now_ms)).unwrap() / 1000) + 3600;
        std::fs::write(
            &file,
            format!(
                r#"{{"v":1,"updatedAt":1000,"fiveHour":{{"usedPercent":91.0,"resetsAt":{reset}}},"sevenDay":null}}"#
            ),
        )
        .unwrap();
        let summary = services.usage_summary(0, 1, Some(&base), None).unwrap();
        assert!(
            summary.limits.is_none(),
            "the usual account has said nothing"
        );
        let by = |name: &str| {
            summary
                .source_limits
                .iter()
                .find(|s| s.source == name)
                .unwrap()
                .limits
        };
        assert_eq!(by("APX").unwrap().five_hour.unwrap().used_percent, 91.0);
        assert!(by("Other").is_none());
    }

    #[test]
    fn apx_reports_fill_in_and_the_newer_report_of_an_account_wins() {
        let (services, _) = fixture();
        let temp = Temp::new("apx");
        let support = temp.0.join("APX Terminal");
        let folder = support.join("ai-profiles").join("p-aif").join("claude");
        std::fs::create_dir_all(folder.join("projects")).unwrap();
        let now = services.read(|_, m| Ok(m.now_ms)).unwrap();
        let reset_ms = now + 3_600_000;
        let apx_file = support.join("config.json");
        std::fs::write(
            &apx_file,
            format!(
                r#"{{"awLimits":{{
                    "claude":{{"fiveHour":{{"utilization":0.28,"resetsAt":{reset_ms}}},"updatedAt":{newer}}},
                    "claude@p-aif":{{"fiveHour":{{"utilization":0.99,"resetsAt":{reset_ms}}},"updatedAt":{older}}}}}}}"#,
                newer = now - 1_000,
                older = now - 900_000,
            ),
        )
        .unwrap();
        let base = temp.0.join("claude-limits.json");
        // The terminal's status line: older than APX for the usual account, newer for the profile.
        let line = |percent: f64, at: i64| {
            format!(
                r#"{{"v":1,"updatedAt":{at},"fiveHour":{{"usedPercent":{percent},"resetsAt":{}}},"sevenDay":null}}"#,
                reset_ms / 1000
            )
        };
        std::fs::write(&base, line(4.0, now - 3_600_000)).unwrap();
        let profile_file =
            crate::store::claude_link::limits_file_for(&base, &folder.to_string_lossy());
        std::fs::write(&profile_file, line(50.0, now - 60_000)).unwrap();

        // No APX folder added yet: APX is not read.
        let before = services
            .usage_summary(0, 1, Some(&base), Some(&apx_file))
            .unwrap();
        assert_eq!(before.limits.unwrap().five_hour.unwrap().used_percent, 4.0);

        services
            .usage_sources_set(vec![UsageSource {
                label: "AIF".into(),
                path: folder.to_string_lossy().into_owned(),
            }])
            .unwrap();
        let summary = services
            .usage_summary(0, 1, Some(&base), Some(&apx_file))
            .unwrap();
        let main = summary.limits.unwrap().five_hour.unwrap().used_percent;
        assert!(
            (main - 28.0).abs() < 1e-9,
            "APX is newer for the usual account"
        );
        let aif = summary.source_limits[0].limits.unwrap().five_hour.unwrap();
        assert_eq!(
            aif.used_percent, 50.0,
            "the status line is newer for the profile"
        );
    }

    #[test]
    fn apx_reports_its_headless_chats_and_the_newer_report_of_an_account_wins() {
        let (services, _) = fixture();
        let temp = Temp::new("apx");
        let profile = temp
            .0
            .join("APX Terminal")
            .join("ai-profiles")
            .join("p-1")
            .join("claude");
        std::fs::create_dir_all(&profile).unwrap();
        let base = temp.0.join("claude-limits.json");
        let apx = temp.0.join("config.json");
        let now = services.read(|_, m| Ok(m.now_ms)).unwrap();
        let reset_s = now / 1000 + 3600;
        let reset_ms = reset_s * 1000;
        // The terminal said 4 % a while ago; APX heard 28 % since. The profile only talks through APX.
        std::fs::write(
            &base,
            format!(
                r#"{{"v":1,"updatedAt":{},"fiveHour":{{"usedPercent":4.0,"resetsAt":{reset_s}}},"sevenDay":null}}"#,
                now - 60_000
            ),
        )
        .unwrap();
        std::fs::write(
            &apx,
            format!(
                r#"{{"awLimits":{{"claude":{{"fiveHour":{{"utilization":0.28,"resetsAt":{reset_ms}}},"updatedAt":{now}}},
                "claude@p-1":{{"fiveHour":{{"utilization":0.99,"resetsAt":{reset_ms}}},"updatedAt":{now}}}}}}}"#
            ),
        )
        .unwrap();

        // Not read before an APX profile folder is added.
        let before = services
            .usage_summary(0, 1, Some(&base), Some(&apx))
            .unwrap();
        assert_eq!(before.limits.unwrap().five_hour.unwrap().used_percent, 4.0);

        services
            .usage_sources_set(vec![UsageSource {
                label: "AIF".into(),
                path: profile.to_string_lossy().into_owned(),
            }])
            .unwrap();
        let after = services
            .usage_summary(0, 1, Some(&base), Some(&apx))
            .unwrap();
        let main = after.limits.unwrap().five_hour.unwrap().used_percent;
        assert!((main - 28.0).abs() < 1e-9, "the newer APX report wins");
        let aif = after.source_limits[0].limits.unwrap();
        assert!((aif.five_hour.unwrap().used_percent - 99.0).abs() < 1e-9);
    }

    #[test]
    fn changing_the_list_forgets_the_counts_and_the_same_list_does_not() {
        let (services, _) = fixture();
        let temp = Temp::new("sources");
        std::fs::write(temp.claude_file("s1.jsonl"), line("a", 10)).unwrap();
        pass(&services, &temp);
        let list = vec![UsageSource {
            label: "APX".into(),
            path: temp.0.to_string_lossy().into_owned(),
        }];
        services.usage_sources_set(list.clone()).unwrap();
        assert_eq!(
            output_tokens(&services),
            0,
            "a change starts the counts again"
        );
        pass(&services, &temp);
        services.usage_sources_set(list.clone()).unwrap();
        assert_eq!(
            output_tokens(&services),
            10,
            "the same list leaves them alone"
        );
        assert_eq!(services.usage_sources_get().unwrap(), list);
        assert!(
            services
                .usage_sources_set(vec![UsageSource {
                    label: "X".into(),
                    path: "/no/such/folder".into()
                }])
                .is_err()
        );
    }

    #[test]
    fn turning_the_reader_off_forgets_everything() {
        let (services, _) = fixture();
        let temp = Temp::new("off");
        std::fs::write(temp.claude_file("s1.jsonl"), line("a", 10)).unwrap();
        assert!(!services.usage_enabled_get().unwrap(), "off by default");
        services.usage_enabled_set(true).unwrap();
        pass(&services, &temp);
        assert_eq!(totals(&services).2, 1);
        services.usage_enabled_set(false).unwrap();
        assert_eq!(totals(&services), (0, 0, 0, None));
        assert!(!services.usage_enabled_get().unwrap());
    }

    #[test]
    fn a_stop_request_ends_the_pass_before_the_next_file() {
        let (services, _) = fixture();
        let temp = Temp::new("stop");
        std::fs::write(temp.claude_file("a.jsonl"), line("a", 10)).unwrap();
        std::fs::write(temp.claude_file("b.jsonl"), line("b", 10)).unwrap();
        let report = services.usage_ingest_all(&temp.roots(), &AtomicBool::new(true));
        assert_eq!(report.files, 0);
    }

    #[test]
    fn the_summary_and_sessions_come_from_what_was_read() {
        let (services, _) = fixture();
        let temp = Temp::new("summary");
        std::fs::write(temp.claude_file("s1.jsonl"), line("a", 10) + &line("b", 5)).unwrap();
        pass(&services, &temp);
        let summary = services.usage_summary(0, i64::MAX / 2, None, None).unwrap();
        assert_eq!(summary.total.messages, 2);
        assert_eq!(summary.total.output_tokens, 15);
        assert_eq!(summary.by_folder[0].name, "app");
        let sessions = services.usage_sessions(10).unwrap();
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].folder, "app");
        assert_eq!(sessions[0].reported_cost_usd, None, "no price is invented");
    }

    #[test]
    fn budgets_are_kept_inside_their_limits() {
        let (services, _) = fixture();
        assert_eq!(
            services.usage_budgets_get().unwrap(),
            UsageBudgets::default()
        );
        let saved = services
            .usage_budgets_set(UsageBudgets {
                five_hour: -5,
                seven_day: i64::MAX,
            })
            .unwrap();
        assert_eq!(saved.five_hour, 0);
        assert_eq!(saved.seven_day, MAX_BUDGET);
        assert_eq!(services.usage_budgets_get().unwrap(), saved);
    }

    #[test]
    fn the_status_remembers_a_refused_log_until_something_is_read() {
        let (services, _) = fixture();
        assert!(!services.usage_status().unwrap().denied);
        services
            .usage_denied
            .store(true, std::sync::atomic::Ordering::Relaxed);
        let temp = Temp::new("status");
        std::fs::write(temp.claude_file("s1.jsonl"), line("a", 1)).unwrap();
        let path = temp.claude_file("s1.jsonl");
        services.usage_ingest_paths(&temp.roots(), &[path], &AtomicBool::new(false));
        assert!(!services.usage_status().unwrap().denied);
        assert_eq!(services.usage_status().unwrap().files, 1);
    }

    /// Reads the real logs of whoever runs it into an empty database and prints counts only.
    /// `cargo test real_logs -- --ignored --nocapture`
    #[test]
    #[ignore = "reads the real agent logs of this Mac"]
    fn real_logs_smoke() {
        let (services, _) = fixture();
        let roots = LogRoots::from_env().unwrap();
        let started = std::time::Instant::now();
        let first = services.usage_ingest_all(&roots, &AtomicBool::new(false));
        let first_took = started.elapsed();
        let again = Instant::now();
        let second = services.usage_ingest_all(&roots, &AtomicBool::new(false));
        println!("first pass {first:?} in {first_took:?}");
        println!("second pass {second:?} in {:?}", again.elapsed());
        let summary = services.usage_summary(0, i64::MAX / 2, None, None).unwrap();
        println!(
            "messages {} budget tokens {} cache hit {:?} folders {} models {}",
            summary.total.messages,
            summary.budget_tokens,
            summary.cache_hit_ratio,
            summary.by_folder.len(),
            summary.by_model.len()
        );
        println!("status {:?}", services.usage_status().unwrap());
        assert_eq!(second.bytes, 0);
    }

    #[test]
    fn a_session_waiting_on_a_tool_shows_in_now_only_while_the_reader_is_on() {
        let (services, clock) = fixture();
        let temp = Temp::new("now");
        // A tool call 90 seconds ago, then silence.
        let at = jiff::Timestamp::from_millisecond(
            crate::domain::clock::Clock::now_ms(clock.as_ref()) - 90_000,
        )
        .unwrap();
        let text = format!(
            "{{\"type\":\"assistant\",\"sessionId\":\"s9\",\"cwd\":\"/Users/x/pewit\",\"timestamp\":\"{at}\",\
             \"message\":{{\"id\":\"m1\",\"model\":\"m\",\"stop_reason\":\"tool_use\",\"usage\":{{\"input_tokens\":1,\"output_tokens\":1}}}}}}\n"
        );
        std::fs::write(temp.claude_file("s9.jsonl"), text).unwrap();
        pass(&services, &temp);
        assert!(
            services.now_list(5).unwrap().rows.is_empty(),
            "off: nothing from the reader"
        );
        services.usage_enabled_set(true).unwrap();
        pass(&services, &temp);
        let list = services.now_list(5).unwrap();
        assert_eq!(list.rows.len(), 1);
        assert_eq!(list.rows[0].kind, crate::domain::now::NowKind::AgentWaiting);
        assert_eq!(list.rows[0].title, "pewit");
        assert_eq!(list.urgent, 1);
    }
}
