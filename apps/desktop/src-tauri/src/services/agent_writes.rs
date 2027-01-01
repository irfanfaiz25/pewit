//! Careful writes by agents (Phase 14D, D-096, `docs/MCP.md`): `todo_add`, `todo_complete`, `note_add`,
//! `reminder_add`, since 14E (D-097) `doc_create` and `doc_append`, and since D-136 `todo_update`, `note_append`,
//! `note_edit` and `doc_edit`, each off until the person turns it on for that agent; the activity log; and Undo. The
//! ones of 22G (D-211) are in `agent_todo_writes.rs` and `agent_reminders.rs` and those of 22H (D-212) in
//! `agent_findings.rs`; they run in the same transaction here. Links
//! (`share_create`) go through an approval, in `agent_shares.rs`.
//!
//! Every write is one transaction that checks the switch, replays an earlier answer for a repeated idempotency key,
//! checks the scope, makes the change through the same code the panel uses, and adds the log entry. Either all of
//! that lands or none of it does, so the log is complete even if Pewit stops in the middle. A doc's file is written
//! before its row; when the rest of the transaction fails the file is put back as it was.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use ts_rs::TS;

use super::agent_findings::{FindingReadyArgs, FindingReplyArgs};
use super::agent_reminders::{ReminderCompleteArgs, ReminderUpdateArgs};
use super::agent_todo_writes::{TodoMoveArgs, TodoNoteEdit, TodoReopenArgs, TodoStepsArgs};
use super::agents::AgentScope;
use super::note_outlet::{Outlet, leaving, may_leave};
use super::{Services, todo_reminders};
use crate::domain::agent::{self, AgentTool, ToolError};
use crate::domain::civil::Time;
use crate::domain::error::{AppError, Entity};
use crate::domain::island::one_line;
use crate::domain::model::{
    Doc, NewNote, NewReminder, NewTodo, ReminderTarget, RepeatKind, TargetKind, TodoPatch,
};
use crate::domain::secrets::{FOR_AGENTS, referred};
use crate::domain::textedit::{self, Applied, Edit, Refused};
use crate::domain::validation;
use crate::domain::zone::instant_of;
use crate::store::agent_activity::{self as log, ActivityRow};
use crate::store::todos;

/// The longest summary line kept in the log.
const SUMMARY_CHARS: usize = 80;

/// One entry of the activity log, as Settings shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AgentActivity {
    pub id: String,
    pub agent_id: String,
    pub agent_name: String,
    pub tool: AgentTool,
    /// `todo`, `note`, `reminder`, `doc`, `share` or `finding`.
    pub item_kind: String,
    pub item_id: String,
    pub summary: String,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number | null")]
    pub undone_at: Option<i64>,
    /// A reply to a developer that left the Mac: Undo cannot take it back any more (D-212).
    pub sent: bool,
}

/// What a write changed, for the windows to reload and for the daily notice in the island.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentChange {
    pub entity: Entity,
    pub id: String,
    pub agent_name: String,
    /// The agent's first change today: the island says so once a day.
    pub first_today: bool,
    /// Its first reply to a developer today, which the island says apart: it left the Mac (D-212).
    pub first_reply_today: bool,
    /// Set when the agent asks for a link (14E): the title of the item, for the island's "asks to share".
    pub asks_to_share: Option<String>,
}

impl AgentChange {
    /// An agent's first call ever. Not a change to any item: the windows reload the agent list, so Settings can say
    /// "Connected" (D-101).
    pub fn connected(scope: &AgentScope) -> Self {
        Self {
            entity: Entity::Agent,
            id: scope.agent_id.clone(),
            agent_name: scope.name.clone(),
            first_today: false,
            first_reply_today: false,
            asks_to_share: None,
        }
    }
}

/// The answer for the agent, and the change it made (none for a replay or a change that was already so).
#[derive(Debug, Clone, PartialEq)]
pub struct WriteOutcome {
    pub result: Value,
    pub change: Option<AgentChange>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct TodoAddArgs {
    space_id: String,
    title: String,
    due: Option<String>,
    time: Option<String>,
    idempotency_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct TodoCompleteArgs {
    id: String,
    idempotency_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct NoteAddArgs {
    space_id: String,
    text: String,
    title: Option<String>,
    idempotency_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ReminderAddArgs {
    title: Option<String>,
    todo_id: Option<String>,
    date: String,
    time: String,
    idempotency_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct DocCreateArgs {
    space_id: String,
    title: String,
    text: Option<String>,
    idempotency_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct DocAppendArgs {
    id: String,
    text: String,
    idempotency_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct TodoUpdateArgs {
    id: String,
    title: Option<String>,
    due: Option<String>,
    time: Option<String>,
    #[serde(default)]
    clear_due: bool,
    starred: Option<bool>,
    note: Option<TodoNoteEdit>,
    /// The `updated_at` the agent read: the todo must not have changed since (D-136).
    if_updated_at: i64,
    idempotency_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct NoteAppendArgs {
    id: String,
    text: String,
    idempotency_key: String,
}

/// `note_edit` and `doc_edit` (D-136): one exact snippet replaced, or new lines added after a line.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct EditArgs {
    id: String,
    old_text: Option<String>,
    new_text: Option<String>,
    insert_after: Option<String>,
    text: Option<String>,
    idempotency_key: String,
}

impl EditArgs {
    /// Which of the two forms was asked for; exactly one must be.
    fn form(&self) -> Result<Edit<'_>, ToolError> {
        match (
            self.old_text.as_deref(),
            self.new_text.as_deref(),
            self.insert_after.as_deref(),
            self.text.as_deref(),
        ) {
            (Some(old), Some(new), None, None) => Ok(Edit::Replace { old, new }),
            (None, None, Some(anchor), Some(text)) => Ok(Edit::InsertAfter { anchor, text }),
            _ => Err(ToolError::invalid(
                "Give either old_text and new_text (replace one exact snippet) or insert_after and text (add new lines after a line), not a mix.",
            )),
        }
    }
}

/// What an edit that was refused means to the agent: a snippet that is not there anymore is a conflict (the item
/// changed since it was read); the rest is a mistake in the call.
pub(super) fn refused(why: Refused) -> ToolError {
    match why {
        Refused::NotFound => ToolError::conflict(why.message()),
        _ => ToolError::invalid(why.message()),
    }
}

/// SHA-256 of a text in hex: what Undo compares to know the text is as the agent left it.
pub(super) fn text_hash(text: &str) -> String {
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// A parsed write call.
enum Call {
    TodoAdd(TodoAddArgs),
    TodoComplete(TodoCompleteArgs),
    TodoUpdate(TodoUpdateArgs),
    NoteAdd(NoteAddArgs),
    NoteAppend(NoteAppendArgs),
    NoteEdit(EditArgs),
    TodoReopen(TodoReopenArgs),
    TodoSteps(TodoStepsArgs),
    TodoMove(TodoMoveArgs),
    ReminderAdd(ReminderAddArgs),
    ReminderUpdate(ReminderUpdateArgs),
    ReminderComplete(ReminderCompleteArgs),
    FindingReady(FindingReadyArgs),
    FindingReply(FindingReplyArgs),
    DocCreate(DocCreateArgs),
    DocAppend(DocAppendArgs),
    DocEdit(EditArgs),
}

fn parse<T: serde::de::DeserializeOwned>(input: Value) -> Result<T, ToolError> {
    serde_json::from_value(input)
        .map_err(|error| ToolError::invalid(format!("The arguments are not valid: {error}.")))
}

impl Call {
    fn parse(tool: AgentTool, input: Value) -> Result<Self, ToolError> {
        Ok(match tool {
            AgentTool::TodoAdd => Self::TodoAdd(parse(input)?),
            AgentTool::TodoComplete => Self::TodoComplete(parse(input)?),
            AgentTool::TodoUpdate => {
                let args: TodoUpdateArgs = parse(input)?;
                let changes = [
                    args.title.is_some(),
                    args.due.is_some(),
                    args.time.is_some(),
                    args.clear_due,
                    args.starred.is_some(),
                    args.note.is_some(),
                ];
                if !changes.contains(&true) {
                    return Err(ToolError::invalid(
                        "Give at least one change: title, due, time, clear_due, starred or note.",
                    ));
                }
                if args.clear_due && (args.due.is_some() || args.time.is_some()) {
                    return Err(ToolError::invalid(
                        "clear_due cannot be combined with due or time.",
                    ));
                }
                if let Some(note) = &args.note {
                    note.check()?;
                }
                Self::TodoUpdate(args)
            }
            AgentTool::TodoReopen => Self::TodoReopen(parse(input)?),
            AgentTool::TodoSteps => Self::TodoSteps(parse::<TodoStepsArgs>(input)?.check()?),
            AgentTool::TodoMove => Self::TodoMove(parse(input)?),
            AgentTool::ReminderUpdate => {
                Self::ReminderUpdate(parse::<ReminderUpdateArgs>(input)?.check()?)
            }
            AgentTool::ReminderComplete => Self::ReminderComplete(parse(input)?),
            AgentTool::FindingReady => Self::FindingReady(parse(input)?),
            AgentTool::FindingReply => {
                Self::FindingReply(parse::<FindingReplyArgs>(input)?.check()?)
            }
            AgentTool::NoteAdd => Self::NoteAdd(parse(input)?),
            AgentTool::NoteAppend => {
                let args: NoteAppendArgs = parse(input)?;
                if args.text.trim().is_empty() {
                    return Err(ToolError::invalid("text must not be empty."));
                }
                Self::NoteAppend(args)
            }
            AgentTool::NoteEdit => {
                let args: EditArgs = parse(input)?;
                args.form()?;
                Self::NoteEdit(args)
            }
            AgentTool::DocEdit => {
                let args: EditArgs = parse(input)?;
                args.form()?;
                Self::DocEdit(args)
            }
            AgentTool::ReminderAdd => {
                let args: ReminderAddArgs = parse(input)?;
                if args.title.is_some() == args.todo_id.is_some() {
                    return Err(ToolError::invalid(
                        "Give either a title (a reminder of its own) or a todo_id (a reminder for that todo).",
                    ));
                }
                Self::ReminderAdd(args)
            }
            AgentTool::DocCreate => Self::DocCreate(parse(input)?),
            AgentTool::DocAppend => {
                let args: DocAppendArgs = parse(input)?;
                if args.text.trim().is_empty() {
                    return Err(ToolError::invalid("text must not be empty."));
                }
                Self::DocAppend(args)
            }
            // Links are asked for, not written: `agent_shares.rs` handles them before a call is parsed here.
            // Reading is not a write: `agent_tools.rs`.
            AgentTool::ShareCreate | AgentTool::RemindersList | AgentTool::FindingsList => {
                return Err(ToolError::invalid("There is no tool with that name."));
            }
        })
    }

    fn key(&self) -> &str {
        match self {
            Self::TodoAdd(args) => &args.idempotency_key,
            Self::TodoComplete(args) => &args.idempotency_key,
            Self::TodoUpdate(args) => &args.idempotency_key,
            Self::NoteAdd(args) => &args.idempotency_key,
            Self::NoteAppend(args) => &args.idempotency_key,
            Self::NoteEdit(args) | Self::DocEdit(args) => &args.idempotency_key,
            Self::TodoReopen(args) => &args.idempotency_key,
            Self::TodoSteps(args) => &args.idempotency_key,
            Self::TodoMove(args) => &args.idempotency_key,
            Self::ReminderAdd(args) => &args.idempotency_key,
            Self::ReminderUpdate(args) => &args.idempotency_key,
            Self::ReminderComplete(args) => &args.idempotency_key,
            Self::FindingReady(args) => &args.idempotency_key,
            Self::FindingReply(args) => &args.idempotency_key,
            Self::DocCreate(args) => &args.idempotency_key,
            Self::DocAppend(args) => &args.idempotency_key,
        }
    }
}

/// What a service error means to an agent on a write: which value is wrong, never a path or a storage detail.
fn write_error(error: AppError) -> ToolError {
    match error {
        AppError::NotFound { .. } => ToolError::not_found(),
        AppError::Invalid { field, reason } => {
            let name = |value: Value| value.as_str().unwrap_or("value").replace('_', " ");
            let field = name(serde_json::to_value(field).unwrap_or(Value::Null));
            let reason = name(serde_json::to_value(reason).unwrap_or(Value::Null));
            ToolError::invalid(format!("The {field} is not valid ({reason})."))
        }
        AppError::Conflict {
            entity: Entity::Reminder,
        } => ToolError::invalid("That todo already has a reminder."),
        AppError::Conflict {
            entity: Entity::Doc,
        } => ToolError::conflict("The doc changed while this ran. Read it again and retry."),
        _ => ToolError::internal(),
    }
}

pub(super) fn kind_entity(kind: &str) -> Entity {
    match kind {
        "note" => Entity::Note,
        "reminder" => Entity::Reminder,
        "doc" => Entity::Doc,
        "share" => Entity::Share,
        "finding" => Entity::Finding,
        _ => Entity::Todo,
    }
}

/// Text added at the end of a doc: a blank line before it (unless the doc is empty or already ends with one) and a
/// line break after it. What is added is exactly the returned string, so Undo can take exactly that off again.
pub(super) fn appended(current: &str, text: &str) -> String {
    let before = if current.is_empty() || current.ends_with("\n\n") {
        ""
    } else if current.ends_with('\n') {
        "\n"
    } else {
        "\n\n"
    };
    let after = if text.ends_with('\n') { "" } else { "\n" };
    format!("{before}{text}{after}")
}

impl From<ActivityRow> for AgentActivity {
    fn from(row: ActivityRow) -> Self {
        Self {
            id: row.id,
            agent_id: row.agent_id,
            agent_name: row.agent_name,
            // Only known tools are ever logged; the table has no CHECK on this column, so fall back safely.
            tool: AgentTool::parse(&row.tool).unwrap_or(AgentTool::TodoAdd),
            item_kind: row.item_kind,
            item_id: row.item_id,
            summary: row.summary,
            created_at: row.created_at,
            undone_at: row.undone_at,
            sent: row.sent && row.undone_at.is_none(),
        }
    }
}

/// A change made inside the transaction, before it is logged.
pub(super) struct Made {
    kind: &'static str,
    id: String,
    summary: String,
    result: Value,
    /// A doc's file and what to put back if the transaction fails after it was written (`None`: a new file).
    put_back: Option<(Doc, Option<String>)>,
}

impl Made {
    pub(super) fn new(kind: &'static str, id: String, summary: String, result: Value) -> Self {
        Self {
            kind,
            id,
            summary,
            result,
            put_back: None,
        }
    }
}

/// How a write that is not in this file went.
pub(super) enum Tried {
    Made(Box<Made>),
    /// It was so already: nothing changed and nothing is logged.
    Same(Value),
    Refused(ToolError),
}

impl Tried {
    pub(super) fn made(made: Made) -> Self {
        Self::Made(Box::new(made))
    }
}

/// The change a `try_…` made; anything else is the answer of the call.
macro_rules! made_or_return {
    ($tried:expr) => {
        match $tried {
            Tried::Made(made) => *made,
            Tried::Same(result) => {
                return Ok(Ok(WriteOutcome {
                    result,
                    change: None,
                }));
            }
            Tried::Refused(error) => return Ok(Err(error)),
        }
    };
}

impl Services {
    /// Runs any tool for an agent (the socket's one entry point): writes, links and reads. Reads never change
    /// anything, so their outcome has no change.
    pub fn agent_run(
        &self,
        scope: &AgentScope,
        tool: &str,
        input: Value,
    ) -> Result<WriteOutcome, ToolError> {
        let read = |result: Value| WriteOutcome {
            result,
            change: None,
        };
        match (AgentTool::parse(tool), tool) {
            (Some(write), _) if write.writes() => self.agent_write(scope, write, input),
            (None, "share_status") => self.agent_share_status(scope, input).map(read),
            (None, "share_revoke") => self.agent_share_revoke(scope, input),
            _ => self.agent_call(scope, tool, input).map(read),
        }
    }

    /// Runs one write tool for an agent. Errors are values for the agent; nothing is half done.
    pub fn agent_write(
        &self,
        scope: &AgentScope,
        tool: AgentTool,
        input: Value,
    ) -> Result<WriteOutcome, ToolError> {
        if tool == AgentTool::ShareCreate {
            return self.agent_share_request(scope, input);
        }
        let call = Call::parse(tool, input)?;
        let key = agent::idempotency_key(call.key())?.to_string();
        let outcome = self.write(|tx, moment, ids| {
            if !log::has_tool(tx, &scope.agent_id, tool.as_str())? {
                return Ok(Err(ToolError::forbidden()));
            }
            if let Some(earlier) = log::by_key(tx, &scope.agent_id, &key)? {
                if earlier.tool != tool.as_str() {
                    return Ok(Err(ToolError::invalid(
                        "This idempotency_key was already used for another call.",
                    )));
                }
                let result = serde_json::from_str(&earlier.result).unwrap_or(Value::Null);
                return Ok(Ok(WriteOutcome {
                    result,
                    change: None,
                }));
            }
            // Every check that can refuse comes before the first change, so a refusal changes nothing.
            let made = match &call {
                Call::TodoSteps(args) => {
                    made_or_return!(self.try_todo_steps(tx, moment, ids, scope, args)?)
                }
                Call::TodoReopen(args) => {
                    made_or_return!(self.try_todo_reopen(tx, moment, ids, scope, args)?)
                }
                Call::TodoMove(args) => {
                    made_or_return!(Self::try_todo_move(tx, moment, scope, args)?)
                }
                Call::ReminderUpdate(args) => {
                    made_or_return!(self.try_reminder_update(tx, moment, scope, args)?)
                }
                Call::ReminderComplete(args) => {
                    made_or_return!(self.try_reminder_complete(tx, moment, scope, args)?)
                }
                Call::FindingReady(args) => {
                    made_or_return!(Self::try_finding_ready(tx, moment, scope, args)?)
                }
                Call::FindingReply(args) => {
                    made_or_return!(Self::try_finding_reply(tx, moment, ids, scope, args)?)
                }
                Call::TodoAdd(args) => {
                    if !scope.sees(&args.space_id) {
                        return Ok(Err(ToolError::not_found()));
                    }
                    let remind = todo_reminders::enabled(tx)?;
                    let new = NewTodo {
                        space_id: args.space_id.clone(),
                        title: args.title.clone(),
                        notes: None,
                        due_date: args.due.clone(),
                        due_time: args.time.clone(),
                    };
                    let todo = self.create_todo_tx(tx, moment, ids, &new, remind)?;
                    Made {
                        kind: "todo",
                        id: todo.id.clone(),
                        summary: todo.title.clone(),
                        result: todo_json(&todo),
                        put_back: None,
                    }
                }
                Call::TodoComplete(args) => {
                    let Some(todo) = todos::get(tx, &args.id)?.filter(|t| scope.sees(&t.space_id))
                    else {
                        return Ok(Err(ToolError::not_found()));
                    };
                    if todo.done_at.is_some() {
                        // Already done: nothing changes and nothing is logged.
                        return Ok(Ok(WriteOutcome {
                            result: todo_json(&todo),
                            change: None,
                        }));
                    }
                    let todo = self.set_done_tx(tx, moment, ids, &todo.id, true)?;
                    Made {
                        kind: "todo",
                        id: todo.id.clone(),
                        summary: todo.title.clone(),
                        result: todo_json(&todo),
                        put_back: None,
                    }
                }
                Call::TodoUpdate(args) => {
                    let Some(todo) = todos::get(tx, &args.id)?.filter(|t| scope.sees(&t.space_id))
                    else {
                        return Ok(Err(ToolError::not_found()));
                    };
                    if todo.updated_at != args.if_updated_at {
                        return Ok(Err(ToolError::conflict(
                            "The todo changed since you read it. Read it again (todos_list) and retry with its new updated_at.",
                        )));
                    }
                    // Asking for what is already so changes nothing and is not logged.
                    let same = args.title.as_deref().is_none_or(|t| t == todo.title)
                        && args.due.as_deref().is_none_or(|d| todo.due_date.as_deref() == Some(d))
                        && args.time.as_deref().is_none_or(|t| todo.due_time.as_deref() == Some(t))
                        && (!args.clear_due || todo.due_date.is_none())
                        && args.starred.is_none_or(|s| s == todo.starred)
                        && args.note.is_none();
                    if same {
                        return Ok(Ok(WriteOutcome {
                            result: todo_json(&todo),
                            change: None,
                        }));
                    }
                    let note = match args.note.as_ref().map(|note| note.apply(&todo.notes)) {
                        Some(Ok(edited)) => Some(edited),
                        Some(Err(error)) => return Ok(Err(error)),
                        None => None,
                    };
                    let (notes, note_edit) = note.unzip();
                    let patch = TodoPatch {
                        title: args.title.clone(),
                        notes,
                        due_date: args.due.clone(),
                        due_time: args.time.clone(),
                        clear_due: args.clear_due,
                    };
                    let before = json!({
                        "title": todo.title,
                        "due": todo.due_date,
                        "time": todo.due_time,
                        "starred": todo.starred,
                    });
                    let updated =
                        self.update_todo_tx(tx, moment, ids, &todo.id, &patch, args.starred)?;
                    let mut result = todo_json(&updated);
                    result["before"] = before;
                    if let Some(edit) = note_edit {
                        result["edit"] = json!(edit);
                    }
                    Made {
                        kind: "todo",
                        id: updated.id.clone(),
                        summary: updated.title.clone(),
                        result,
                        put_back: None,
                    }
                }
                Call::NoteAppend(args) => {
                    let note = match note_for_agent(tx, scope, &args.id)? {
                        Some(note) => note,
                        None => return Ok(Err(ToolError::not_found())),
                    };
                    let added = appended(&note.body, &args.text);
                    let body = format!("{}{added}", note.body);
                    if touches_secrets(&note, &body) {
                        return Ok(Err(secret_refused()));
                    }
                    let saved = super::notes::set_body_tx(tx, moment, &note.id, &body)?;
                    Made {
                        kind: "note",
                        id: saved.id.clone(),
                        summary: note_summary(&saved),
                        result: json!({
                            "id": saved.id,
                            "space_id": saved.space_id,
                            "title": saved.title,
                            "updated_at": saved.updated_at,
                            "hash": text_hash(&saved.body),
                            "added_bytes": added.len(),
                        }),
                        put_back: None,
                    }
                }
                Call::NoteEdit(args) => {
                    let note = match note_for_agent(tx, scope, &args.id)? {
                        Some(note) => note,
                        None => return Ok(Err(ToolError::not_found())),
                    };
                    let form = match args.form() {
                        Ok(form) => form,
                        Err(error) => return Ok(Err(error)),
                    };
                    // The agent reads `[secret]`, which is not what the text says.
                    let quoted = match form {
                        Edit::Replace { old, .. } => old,
                        Edit::InsertAfter { anchor, .. } => anchor,
                    };
                    if !note.secrets.is_empty() && quoted.contains(FOR_AGENTS) {
                        return Ok(Err(secret_refused()));
                    }
                    let edited = match textedit::apply(&note.body, &form) {
                        Ok(edited) => edited,
                        Err(why) => return Ok(Err(refused(why))),
                    };
                    if touches_secrets(&note, &edited.content) {
                        return Ok(Err(secret_refused()));
                    }
                    let saved = super::notes::set_body_tx(tx, moment, &note.id, &edited.content)?;
                    Made {
                        kind: "note",
                        id: saved.id.clone(),
                        summary: note_summary(&saved),
                        result: json!({
                            "id": saved.id,
                            "space_id": saved.space_id,
                            "title": saved.title,
                            "updated_at": saved.updated_at,
                            "hash": text_hash(&saved.body),
                            "edit": edited.applied,
                        }),
                        put_back: None,
                    }
                }
                Call::DocEdit(args) => {
                    let read = match self.read_doc_in(tx, &args.id) {
                        Ok(read) if scope.sees(&read.doc.space_id) => read,
                        Ok(_) | Err(AppError::NotFound { .. }) => {
                            return Ok(Err(ToolError::not_found()));
                        }
                        Err(error) => return Err(error),
                    };
                    let form = match args.form() {
                        Ok(form) => form,
                        Err(error) => return Ok(Err(error)),
                    };
                    let edited = match textedit::apply(&read.content, &form) {
                        Ok(edited) => edited,
                        Err(why) => return Ok(Err(refused(why))),
                    };
                    let doc = self.save_doc_tx(
                        tx,
                        moment,
                        &args.id,
                        &edited.content,
                        &read.doc.content_hash,
                    )?;
                    Made {
                        kind: "doc",
                        id: doc.id.clone(),
                        summary: doc.title.clone(),
                        result: json!({
                            "id": doc.id,
                            "space_id": doc.space_id,
                            "title": doc.title,
                            "hash": doc.content_hash,
                            "edit": edited.applied,
                        }),
                        put_back: Some((doc, Some(read.content))),
                    }
                }
                Call::NoteAdd(args) => {
                    if !scope.sees(&args.space_id) {
                        return Ok(Err(ToolError::not_found()));
                    }
                    let new = NewNote {
                        space_id: args.space_id.clone(),
                        title: args.title.clone(),
                        body: Some(args.text.clone()),
                    };
                    let note = super::notes::create_note_tx(tx, moment, ids, &new)?;
                    let summary = if note.title.trim().is_empty() {
                        note.body.clone()
                    } else {
                        note.title.clone()
                    };
                    Made {
                        kind: "note",
                        id: note.id.clone(),
                        summary,
                        result: json!({"id": note.id, "space_id": note.space_id, "title": note.title}),
                        put_back: None,
                    }
                }
                Call::ReminderAdd(args) => {
                    let target = match &args.todo_id {
                        Some(id) => {
                            if todos::get(tx, id)?.is_none_or(|t| !scope.sees(&t.space_id)) {
                                return Ok(Err(ToolError::not_found()));
                            }
                            Some(ReminderTarget {
                                kind: TargetKind::Todo,
                                id: id.clone(),
                            })
                        }
                        None => None,
                    };
                    let new = NewReminder {
                        target,
                        title: args.title.clone(),
                        date: args.date.clone(),
                        time: args.time.clone(),
                        repeat: RepeatKind::None,
                        repeat_days: 0,
                    };
                    let reminder = self.create_reminder_tx(tx, moment, ids, &new)?;
                    Made {
                        kind: "reminder",
                        id: reminder.id.clone(),
                        summary: reminder.title.clone(),
                        result: json!({
                            "id": reminder.id,
                            "title": reminder.title,
                            "date": args.date,
                            "time": args.time,
                            "todo_id": args.todo_id,
                        }),
                        put_back: None,
                    }
                }
                Call::DocCreate(args) => {
                    if !scope.sees(&args.space_id) {
                        return Ok(Err(ToolError::not_found()));
                    }
                    let title = validation::doc_title(&args.title)?;
                    let content = match &args.text {
                        Some(text) => {
                            validation::doc_content(text)?;
                            text.clone()
                        }
                        None => format!("# {title}\n\n"),
                    };
                    let doc = self.create_doc(tx, moment, ids, &args.space_id, &title, &content)?;
                    Made {
                        kind: "doc",
                        id: doc.id.clone(),
                        summary: doc.title.clone(),
                        result: json!({"id": doc.id, "space_id": doc.space_id, "title": doc.title, "hash": doc.content_hash}),
                        put_back: Some((doc, None)),
                    }
                }
                Call::DocAppend(args) => {
                    let read = match self.read_doc_in(tx, &args.id) {
                        Ok(read) if scope.sees(&read.doc.space_id) => read,
                        Ok(_) | Err(AppError::NotFound { .. }) => {
                            return Ok(Err(ToolError::not_found()));
                        }
                        Err(error) => return Err(error),
                    };
                    let added = appended(&read.content, &args.text);
                    let content = format!("{}{added}", read.content);
                    let doc =
                        self.save_doc_tx(tx, moment, &args.id, &content, &read.doc.content_hash)?;
                    Made {
                        kind: "doc",
                        id: doc.id.clone(),
                        summary: doc.title.clone(),
                        result: json!({
                            "id": doc.id,
                            "space_id": doc.space_id,
                            "title": doc.title,
                            "hash": doc.content_hash,
                            "added_bytes": added.len(),
                        }),
                        put_back: Some((doc, Some(read.content))),
                    }
                }
            };
            let day_start = instant_of(
                self.clock.zone(),
                moment.local.date().to_datetime(Time::midnight()),
            );
            // Before the entry is added, so the first has none before it.
            let first_reply_today = tool == AgentTool::FindingReply
                && log::uses_since(tx, &scope.agent_id, tool.as_str(), day_start - 1)?.0 == 0;
            let logged = log::count_since(tx, &scope.agent_id, day_start).and_then(|before| {
                log::insert(
                    tx,
                    &ActivityRow {
                    id: ids.new_id(),
                    agent_id: scope.agent_id.clone(),
                    agent_name: String::new(),
                    tool: tool.as_str().into(),
                    item_kind: made.kind.into(),
                    item_id: made.id.clone(),
                    summary: one_line(&made.summary, SUMMARY_CHARS),
                    result: made.result.to_string(),
                    idempotency_key: key.clone(),
                    created_at: moment.now_ms,
                    undone_at: None,
                    sent: false,
                },
                )
                .map(|()| before == 0)
            });
            let first_today = match logged {
                Ok(first) => first,
                Err(error) => {
                    if let Some((doc, old)) = &made.put_back {
                        self.docs_put_back(doc, old.as_deref());
                    }
                    return Err(error.into());
                }
            };
            Ok(Ok(WriteOutcome {
                result: made.result,
                change: Some(AgentChange {
                    entity: kind_entity(made.kind),
                    id: made.id,
                    agent_name: scope.name.clone(),
                    first_today,
                    first_reply_today,
                    asks_to_share: None,
                }),
            }))
        });
        outcome.map_err(write_error)?
    }

    /// Turns an agent's write tools on (the ones given) and off (the rest).
    pub fn agent_set_tools(&self, id: &str, tools: &[AgentTool]) -> Result<super::Agent, AppError> {
        let names: Vec<&str> = tools.iter().map(|tool| tool.as_str()).collect();
        self.write(|tx, _, _| {
            let found =
                crate::store::agents::get(tx, id)?.ok_or(AppError::not_found(Entity::Agent))?;
            if found.revoked_at.is_some() {
                return Err(AppError::not_found(Entity::Agent));
            }
            log::set_tools(tx, id, &names)?;
            crate::store::agents::get(tx, id)?
                .map(super::Agent::from)
                .ok_or(AppError::Storage)
        })
    }

    /// The newest changes agents made, for Settings.
    pub fn agent_activity_list(&self) -> Result<Vec<AgentActivity>, AppError> {
        self.read(|conn, _| {
            Ok(log::list(conn, agent::ACTIVITY_SHOWN)?
                .into_iter()
                .map(AgentActivity::from)
                .collect())
        })
    }

    /// Takes one change back: an added item goes to the Trash (where it can be restored), a completed todo is open
    /// again, appended text comes off the doc (only while the doc is as the agent left it), a link is taken back. An
    /// item the person already removed counts as undone. Undoing twice changes nothing more. When the item is not as the
    /// agent left it, nothing is touched and the answer is a conflict of the agent's change.
    /// A reply to a developer that left the Mac is refused for good (`Reason::Sent`).
    pub fn agent_activity_undo(&self, id: &str) -> Result<(AgentActivity, Entity), AppError> {
        let first =
            self.read(|conn, _| log::get(conn, id)?.ok_or(AppError::not_found(Entity::Agent)))?;
        if first.undone_at.is_none() && first.tool == AgentTool::ShareCreate.as_str() {
            // Over the network, so outside the transaction; a link already gone is not an error.
            self.share_revoke(&first.item_id)?;
        }
        self.write(|tx, moment, ids| {
            let row = log::get(tx, id)?.ok_or(AppError::not_found(Entity::Agent))?;
            let entity = kind_entity(&row.item_kind);
            if row.undone_at.is_some() {
                return Ok((AgentActivity::from(row), entity));
            }
            let undone = match AgentTool::parse(&row.tool) {
                Some(AgentTool::TodoAdd) => {
                    super::todos::delete_todo_tx(tx, moment, &row.item_id).map(drop)
                }
                Some(AgentTool::TodoComplete) => self
                    .set_done_tx(tx, moment, ids, &row.item_id, false)
                    .map(drop),
                Some(AgentTool::TodoUpdate) => self.undo_todo_update(tx, moment, ids, &row),
                Some(AgentTool::TodoReopen) => self.undo_todo_reopen(tx, moment, ids, &row),
                Some(AgentTool::TodoSteps) => Self::undo_todo_steps(tx, moment, &row),
                Some(AgentTool::TodoMove) => Self::undo_todo_move(tx, moment, &row),
                Some(AgentTool::ReminderUpdate | AgentTool::ReminderComplete) => {
                    Self::undo_reminder_change(tx, moment, &row)
                }
                Some(AgentTool::NoteAdd) => self.delete_note_tx(tx, moment, &row.item_id).map(drop),
                Some(AgentTool::NoteAppend) => self.undo_note_append(tx, moment, &row),
                Some(AgentTool::NoteEdit) => self.undo_note_edit(tx, moment, &row),
                Some(AgentTool::DocEdit) => self.undo_doc_edit(tx, moment, &row).map(drop),
                Some(AgentTool::ReminderAdd) => {
                    self.delete_reminder_tx(tx, moment, &row.item_id).map(drop)
                }
                Some(AgentTool::DocCreate) => self.delete_doc(tx, moment, &row.item_id).map(drop),
                Some(AgentTool::DocAppend) => self.undo_append(tx, moment, &row).map(|_| ()),
                Some(AgentTool::FindingReady) => Self::undo_finding_ready(tx, moment, &row),
                Some(AgentTool::FindingReply) => Self::undo_finding_reply(tx, moment, &row),
                // A link is taken back above, and reading is not logged.
                Some(
                    AgentTool::ShareCreate | AgentTool::RemindersList | AgentTool::FindingsList,
                )
                | None => Ok(()),
            };
            match undone {
                Ok(()) | Err(AppError::NotFound { .. }) => {}
                // Whatever it was, it is not as the agent left it. The person is told that, not how an item can clash.
                Err(AppError::Conflict { .. }) => {
                    return Err(AppError::Conflict {
                        entity: Entity::Agent,
                    });
                }
                Err(error) => return Err(error),
            }
            log::set_undone(tx, id, moment.now_ms)?;
            let row = log::get(tx, id)?.ok_or(AppError::Storage)?;
            Ok((AgentActivity::from(row), entity))
        })
    }
}

impl Services {
    /// Takes appended text off a doc again, but only while the doc is exactly as the agent left it: if the person
    /// (or anyone) changed it since, nothing is touched and the answer is `Conflict`.
    fn undo_append(
        &self,
        tx: &rusqlite::Transaction<'_>,
        moment: &super::Moment,
        row: &ActivityRow,
    ) -> Result<Doc, AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let (Some(left_hash), Some(added)) = (
            result["hash"].as_str(),
            result["added_bytes"]
                .as_u64()
                .and_then(|n| usize::try_from(n).ok()),
        ) else {
            return Err(AppError::Storage);
        };
        let read = self.read_doc_in(tx, &row.item_id)?;
        let cut = read.content.len().checked_sub(added);
        match cut {
            Some(cut)
                if read.doc.content_hash == left_hash && read.content.is_char_boundary(cut) =>
            {
                self.save_doc_tx(tx, moment, &row.item_id, &read.content[..cut], left_hash)
            }
            _ => Err(AppError::Conflict {
                entity: Entity::Doc,
            }),
        }
    }
}

impl Services {
    /// Puts a todo's title, note, due date, time and star back as they were before the agent's `todo_update`, but only while
    /// the todo is as that change left it (`updated_at` is the same). Otherwise nothing is touched (`Conflict`).
    fn undo_todo_update(
        &self,
        tx: &rusqlite::Transaction<'_>,
        moment: &super::Moment,
        ids: &dyn super::IdGen,
        row: &ActivityRow,
    ) -> Result<(), AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let (Some(left_at), Some(before)) = (result["updated_at"].as_i64(), result.get("before"))
        else {
            return Err(AppError::Storage);
        };
        let todo = todos::get(tx, &row.item_id)?.ok_or(AppError::not_found(Entity::Todo))?;
        if todo.updated_at != left_at {
            return Err(AppError::Conflict {
                entity: Entity::Todo,
            });
        }
        let due = before["due"].as_str().map(str::to_owned);
        let notes = match result.get("edit") {
            Some(edit) => {
                let applied: Applied =
                    serde_json::from_value(edit.clone()).map_err(AppError::storage)?;
                Some(
                    textedit::undo(&todo.notes, &applied).ok_or(AppError::Conflict {
                        entity: Entity::Todo,
                    })?,
                )
            }
            None => None,
        };
        let patch = TodoPatch {
            title: before["title"].as_str().map(str::to_owned),
            notes,
            clear_due: due.is_none(),
            due_date: due,
            due_time: before["time"].as_str().map(str::to_owned),
        };
        self.update_todo_tx(
            tx,
            moment,
            ids,
            &todo.id,
            &patch,
            before["starred"].as_bool(),
        )
        .map(drop)
    }

    /// The note's text if it is exactly as the agent left it, else `Conflict`.
    fn note_as_left(
        tx: &rusqlite::Transaction<'_>,
        row: &ActivityRow,
        result: &Value,
    ) -> Result<crate::domain::model::Note, AppError> {
        let note = super::notes::existing(tx, &row.item_id)?;
        if result["hash"].as_str() == Some(text_hash(&note.body).as_str()) {
            Ok(note)
        } else {
            Err(AppError::Conflict {
                entity: Entity::Note,
            })
        }
    }

    /// Takes appended text off a note again, while the note is exactly as the agent left it.
    fn undo_note_append(
        &self,
        tx: &rusqlite::Transaction<'_>,
        moment: &super::Moment,
        row: &ActivityRow,
    ) -> Result<(), AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let Some(added) = result["added_bytes"]
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
        else {
            return Err(AppError::Storage);
        };
        let note = Self::note_as_left(tx, row, &result)?;
        match note.body.len().checked_sub(added) {
            Some(cut) if note.body.is_char_boundary(cut) => {
                super::notes::set_body_tx(tx, moment, &note.id, &note.body[..cut]).map(drop)
            }
            _ => Err(AppError::Conflict {
                entity: Entity::Note,
            }),
        }
    }

    /// Reverses an agent's `note_edit`, while the note is exactly as the agent left it.
    fn undo_note_edit(
        &self,
        tx: &rusqlite::Transaction<'_>,
        moment: &super::Moment,
        row: &ActivityRow,
    ) -> Result<(), AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let applied: Applied =
            serde_json::from_value(result["edit"].clone()).map_err(AppError::storage)?;
        let note = Self::note_as_left(tx, row, &result)?;
        match textedit::undo(&note.body, &applied) {
            Some(text) => super::notes::set_body_tx(tx, moment, &note.id, &text).map(drop),
            None => Err(AppError::Conflict {
                entity: Entity::Note,
            }),
        }
    }

    /// Reverses an agent's `doc_edit`, while the doc is exactly as the agent left it.
    fn undo_doc_edit(
        &self,
        tx: &rusqlite::Transaction<'_>,
        moment: &super::Moment,
        row: &ActivityRow,
    ) -> Result<Doc, AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let applied: Applied =
            serde_json::from_value(result["edit"].clone()).map_err(AppError::storage)?;
        let Some(left_hash) = result["hash"].as_str() else {
            return Err(AppError::Storage);
        };
        let read = self.read_doc_in(tx, &row.item_id)?;
        if read.doc.content_hash != left_hash {
            return Err(AppError::Conflict {
                entity: Entity::Doc,
            });
        }
        match textedit::undo(&read.content, &applied) {
            Some(text) => self.save_doc_tx(tx, moment, &row.item_id, &text, left_hash),
            None => Err(AppError::Conflict {
                entity: Entity::Doc,
            }),
        }
    }
}

/// The note an agent wants to write in, or `None` when it may not know of it.
fn note_for_agent(
    tx: &rusqlite::Transaction<'_>,
    scope: &AgentScope,
    id: &str,
) -> Result<Option<crate::domain::model::Note>, AppError> {
    match super::notes::existing(tx, id) {
        Ok(note) if scope.sees(&note.space_id) => {
            Ok(may_leave(&note, Outlet::Agent).then_some(note))
        }
        Ok(_) | Err(AppError::NotFound { .. }) => Ok(None),
        Err(error) => Err(error),
    }
}

/// Whether `body` has other secrets than the note, or in another order.
fn touches_secrets(note: &crate::domain::model::Note, body: &str) -> bool {
    referred(&note.body, &note.secrets) != referred(body, &note.secrets)
}

fn secret_refused() -> ToolError {
    ToolError::invalid(format!(
        "{FOR_AGENTS} stands for text the person keeps secret. It cannot be read, quoted, changed or removed; edit other words."
    ))
}

/// The line the log keeps for a note: its title, or the start of its text.
fn note_summary(note: &crate::domain::model::Note) -> String {
    if note.title.trim().is_empty() {
        leaving(note.clone(), Outlet::Agent).map_or_else(String::new, |note| note.body)
    } else {
        note.title.clone()
    }
}

pub(super) fn todo_json(todo: &crate::domain::model::Todo) -> Value {
    json!({
        "id": todo.id,
        "space_id": todo.space_id,
        "title": todo.title,
        "due": todo.due_date,
        "time": todo.due_time,
        "done": todo.done_at.is_some(),
        "starred": todo.starred,
        "updated_at": todo.updated_at,
    })
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;
    use crate::domain::agent::ErrorCode;
    use crate::domain::civil::hours;
    use crate::domain::clock::testing::FixedClock;
    use crate::domain::model::{NewSpace, TodoQuery, TodoView};
    use crate::services::testing::fixture;

    struct Setup {
        services: Services,
        clock: Arc<FixedClock>,
        work: String,
        home: String,
        agent_id: String,
        scope: AgentScope,
    }

    /// An agent that sees "Work" (not "Home"), with every write tool on.
    fn setup() -> Setup {
        let (services, clock) = fixture();
        let space = |name: &str| {
            services
                .spaces_create(NewSpace {
                    name: name.into(),
                    color: None,
                })
                .unwrap()
                .id
        };
        let work = space("Work");
        let home = space("Home");
        let made = services
            .agent_create("APX", std::slice::from_ref(&work))
            .unwrap();
        services
            .agent_set_tools(&made.agent.id, &AgentTool::ALL)
            .unwrap();
        let scope = services.agent_authenticate(&made.token).unwrap();
        Setup {
            services,
            clock,
            work,
            home,
            agent_id: made.agent.id,
            scope,
        }
    }

    impl Setup {
        fn write(&self, tool: AgentTool, args: Value) -> Result<WriteOutcome, ToolError> {
            self.services.agent_write(&self.scope, tool, args)
        }

        fn todos(&self, space: &str, include_done: bool) -> Vec<crate::domain::model::Todo> {
            self.services
                .todos_list(&TodoQuery {
                    space_id: Some(space.into()),
                    view: TodoView::All,
                    include_done,
                })
                .unwrap()
        }

        fn add_todo(&self, key: &str) -> WriteOutcome {
            self.write(
                AgentTool::TodoAdd,
                json!({"space_id": self.work, "title": "Call the vendor", "idempotency_key": key}),
            )
            .unwrap()
        }
    }

    #[test]
    fn every_write_tool_is_off_until_turned_on() {
        let t = setup();
        t.services.agent_set_tools(&t.agent_id, &[]).unwrap();
        let refused = t
            .write(
                AgentTool::TodoAdd,
                json!({"space_id": t.work, "title": "x", "idempotency_key": "k"}),
            )
            .unwrap_err();
        assert_eq!(refused.code, ErrorCode::Forbidden);
        assert!(t.todos(&t.work, true).is_empty());

        let agent = t
            .services
            .agent_set_tools(&t.agent_id, &[AgentTool::NoteAdd])
            .unwrap();
        assert_eq!(agent.tools, vec![AgentTool::NoteAdd]);
        assert!(
            t.write(
                AgentTool::NoteAdd,
                json!({"space_id": t.work, "text": "hello", "idempotency_key": "n"}),
            )
            .is_ok()
        );
    }

    #[test]
    fn an_added_todo_is_logged_and_undo_puts_it_in_the_trash() {
        let t = setup();
        let outcome = t.add_todo("k1");
        let id = outcome.result["id"].as_str().unwrap().to_string();
        assert_eq!(outcome.result["title"], "Call the vendor");
        let change = outcome.change.unwrap();
        assert_eq!(change.entity, Entity::Todo);
        assert_eq!(change.agent_name, "APX");
        assert_eq!(t.todos(&t.work, false).len(), 1);

        let log = t.services.agent_activity_list().unwrap();
        assert_eq!(log.len(), 1);
        assert_eq!(log[0].tool, AgentTool::TodoAdd);
        assert_eq!(log[0].summary, "Call the vendor");
        assert_eq!(log[0].item_id, id);

        let (undone, entity) = t.services.agent_activity_undo(&log[0].id).unwrap();
        assert_eq!(entity, Entity::Todo);
        assert!(undone.undone_at.is_some());
        assert!(t.todos(&t.work, true).is_empty());
        // In the Trash, so the person can bring it back.
        assert!(t.services.todos_restore(&id).is_ok());
        // Undoing twice changes nothing more.
        let again = t.services.agent_activity_undo(&log[0].id).unwrap().0;
        assert_eq!(again.undone_at, undone.undone_at);
        assert_eq!(t.todos(&t.work, false).len(), 1);
    }

    #[test]
    fn a_completed_todo_is_open_again_after_undo_and_a_done_one_is_left_alone() {
        let t = setup();
        let id = t.add_todo("k1").result["id"].as_str().unwrap().to_string();
        let done = t
            .write(
                AgentTool::TodoComplete,
                json!({"id": id, "idempotency_key": "k2"}),
            )
            .unwrap();
        assert_eq!(done.result["done"], true);
        assert!(t.todos(&t.work, false).is_empty());

        // Already done: no change, nothing logged.
        let again = t
            .write(
                AgentTool::TodoComplete,
                json!({"id": id, "idempotency_key": "k3"}),
            )
            .unwrap();
        assert_eq!(again.change, None);
        assert_eq!(t.services.agent_activity_list().unwrap().len(), 2);

        let entry = &t.services.agent_activity_list().unwrap()[0];
        assert_eq!(entry.tool, AgentTool::TodoComplete);
        t.services.agent_activity_undo(&entry.id).unwrap();
        assert_eq!(t.todos(&t.work, false).len(), 1);
    }

    #[test]
    fn a_todo_is_changed_only_if_it_is_as_the_agent_read_it_and_undo_puts_it_back() {
        let t = setup();
        let added = t.add_todo("k1");
        let id = added.result["id"].as_str().unwrap().to_string();
        let read_at = added.result["updated_at"].as_i64().unwrap();
        t.clock.advance(hours(1));
        let changed = t
            .write(
                AgentTool::TodoUpdate,
                json!({"id": id, "title": "Call the vendor back", "due": "2026-12-24", "time": "09:30",
                       "starred": true, "if_updated_at": read_at, "idempotency_key": "u1"}),
            )
            .unwrap();
        assert_eq!(changed.result["title"], "Call the vendor back");
        assert_eq!(changed.result["due"], "2026-12-24");
        assert_eq!(changed.result["time"], "09:30");
        assert_eq!(changed.result["starred"], true);
        assert_eq!(changed.result["before"]["title"], "Call the vendor");
        assert!(changed.change.is_some());
        // What the todo says now, and nothing else about it changed (the notes stay).
        let now = t.todos(&t.work, false).remove(0);
        assert_eq!(
            (now.title.as_str(), now.starred),
            ("Call the vendor back", true)
        );

        // The same todo with the old `updated_at`: the person (or another agent) changed it since. Nothing happens.
        let stale = t
            .write(
                AgentTool::TodoUpdate,
                json!({"id": id, "title": "Again", "if_updated_at": read_at, "idempotency_key": "u2"}),
            )
            .unwrap_err();
        assert_eq!(stale.code, ErrorCode::Conflict);
        assert_eq!(t.todos(&t.work, false)[0].title, "Call the vendor back");

        // Undo puts back the title, the date, the time and the star.
        let entry = t.services.agent_activity_list().unwrap()[0].clone();
        assert_eq!(entry.tool, AgentTool::TodoUpdate);
        t.services.agent_activity_undo(&entry.id).unwrap();
        let back = t.todos(&t.work, false).remove(0);
        assert_eq!(back.title, "Call the vendor");
        assert_eq!(
            (back.due_date, back.due_time, back.starred),
            (None, None, false)
        );
    }

    #[test]
    fn a_todo_update_needs_a_change_and_never_leaves_its_space_and_undo_waits_for_nobody_else() {
        let t = setup();
        let added = t.add_todo("k1");
        let id = added.result["id"].as_str().unwrap().to_string();
        let at = added.result["updated_at"].as_i64().unwrap();
        let update = |args: Value| t.write(AgentTool::TodoUpdate, args);
        // No change asked, a clash, a bad value and an unknown field are all refused before anything changes.
        for bad in [
            json!({"id": id, "if_updated_at": at, "idempotency_key": "a"}),
            json!({"id": id, "clear_due": true, "due": "2026-12-24", "if_updated_at": at, "idempotency_key": "b"}),
            json!({"id": id, "due": "not a date", "if_updated_at": at, "idempotency_key": "c"}),
            json!({"id": id, "space_id": t.home, "if_updated_at": at, "idempotency_key": "d"}),
            json!({"id": id, "title": "x", "idempotency_key": "e"}),
        ] {
            assert_eq!(update(bad).unwrap_err().code, ErrorCode::Invalid);
        }
        assert_eq!(t.todos(&t.work, false)[0].title, "Call the vendor");
        // Asking for what is already so changes nothing and is not logged.
        let same = update(json!({"id": id, "title": "Call the vendor", "if_updated_at": at, "idempotency_key": "f"}))
            .unwrap();
        assert_eq!(same.change, None);
        assert_eq!(t.services.agent_activity_list().unwrap().len(), 1);

        // After the person edits the todo, Undo of the agent's change refuses and touches nothing.
        t.clock.advance(hours(1));
        update(
            json!({"id": id, "title": "Agent title", "if_updated_at": at, "idempotency_key": "g"}),
        )
        .unwrap();
        t.clock.advance(hours(1));
        t.services
            .todos_update(
                &id,
                crate::domain::model::TodoPatch {
                    title: Some("My own title".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        let entry = t.services.agent_activity_list().unwrap()[0].clone();
        assert!(matches!(
            t.services.agent_activity_undo(&entry.id),
            Err(AppError::Conflict { .. })
        ));
        assert_eq!(t.todos(&t.work, false)[0].title, "My own title");
    }

    #[test]
    fn an_edit_is_refused_for_a_todo_outside_the_scope() {
        let t = setup();
        let hidden = t
            .services
            .todos_create(crate::domain::model::NewTodo {
                space_id: t.home.clone(),
                title: "Secret".into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap();
        let refused = t
            .write(
                AgentTool::TodoUpdate,
                json!({"id": hidden.id, "title": "x", "if_updated_at": hidden.updated_at, "idempotency_key": "k"}),
            )
            .unwrap_err();
        assert_eq!(refused.code, ErrorCode::NotFound);
    }

    fn note_of(t: &Setup, text: &str) -> String {
        t.write(
            AgentTool::NoteAdd,
            json!({"space_id": t.work, "text": text, "title": "Ideas", "idempotency_key": "note-1"}),
        )
        .unwrap()
        .result["id"]
            .as_str()
            .unwrap()
            .to_string()
    }

    #[test]
    fn text_is_appended_to_a_note_and_taken_off_again_while_the_note_is_unchanged() {
        let t = setup();
        let id = note_of(&t, "First line");
        let outcome = t
            .write(
                AgentTool::NoteAppend,
                json!({"id": id, "text": "- second", "idempotency_key": "a1"}),
            )
            .unwrap();
        assert_eq!(
            t.services.notes_get(&id).unwrap().body,
            "First line\n\n- second\n"
        );
        assert_eq!(outcome.change.unwrap().entity, Entity::Note);
        let entry = t.services.agent_activity_list().unwrap()[0].clone();
        assert_eq!(entry.tool, AgentTool::NoteAppend);
        t.services.agent_activity_undo(&entry.id).unwrap();
        assert_eq!(t.services.notes_get(&id).unwrap().body, "First line");

        // Empty text is refused; a note outside the scope is not found.
        assert_eq!(
            t.write(
                AgentTool::NoteAppend,
                json!({"id": id, "text": "  ", "idempotency_key": "a2"})
            )
            .unwrap_err()
            .code,
            ErrorCode::Invalid
        );
        let hidden = t
            .services
            .notes_create(crate::domain::model::NewNote {
                space_id: t.home.clone(),
                title: None,
                body: Some("private".into()),
            })
            .unwrap();
        assert_eq!(
            t.write(
                AgentTool::NoteAppend,
                json!({"id": hidden.id, "text": "x", "idempotency_key": "a3"})
            )
            .unwrap_err()
            .code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn a_note_is_edited_in_one_exact_place_and_undo_needs_the_note_as_it_was_left() {
        let t = setup();
        let id = note_of(&t, "Buy milk\nCall Ana\nBuy milk again");
        let edit = |args: Value| t.write(AgentTool::NoteEdit, args);
        // Replace one exact snippet.
        edit(json!({"id": id, "old_text": "Call Ana", "new_text": "Call Ana at 3 pm", "idempotency_key": "e1"}))
            .unwrap();
        assert_eq!(
            t.services.notes_get(&id).unwrap().body,
            "Buy milk\nCall Ana at 3 pm\nBuy milk again"
        );
        // A snippet in two places, one that is not there, a deletion and a mix of both forms are refused.
        assert_eq!(
            edit(json!({"id": id, "old_text": "Buy milk", "new_text": "Buy oat milk", "idempotency_key": "e2"}))
                .unwrap_err()
                .code,
            ErrorCode::Invalid
        );
        assert_eq!(
            edit(
                json!({"id": id, "old_text": "Call Bob", "new_text": "x", "idempotency_key": "e3"})
            )
            .unwrap_err()
            .code,
            ErrorCode::Conflict
        );
        assert_eq!(
            edit(
                json!({"id": id, "old_text": "Call Ana", "new_text": "", "idempotency_key": "e4"})
            )
            .unwrap_err()
            .code,
            ErrorCode::Invalid
        );
        assert_eq!(
            edit(json!({"id": id, "old_text": "Call Ana", "new_text": "x", "text": "y", "idempotency_key": "e5"}))
                .unwrap_err()
                .code,
            ErrorCode::Invalid
        );
        // Add a line after a line.
        edit(json!({"id": id, "insert_after": "Call Ana at 3 pm", "text": "Pay rent", "idempotency_key": "e6"}))
            .unwrap();
        assert_eq!(
            t.services.notes_get(&id).unwrap().body,
            "Buy milk\nCall Ana at 3 pm\nPay rent\nBuy milk again"
        );
        // Undo the newest, then the first: the note is as it was.
        let log = t.services.agent_activity_list().unwrap();
        t.services.agent_activity_undo(&log[0].id).unwrap();
        t.services.agent_activity_undo(&log[1].id).unwrap();
        assert_eq!(
            t.services.notes_get(&id).unwrap().body,
            "Buy milk\nCall Ana\nBuy milk again"
        );

        // After the person changes the edited place, Undo refuses and touches nothing.
        edit(json!({"id": id, "old_text": "Pay rent", "new_text": "x", "idempotency_key": "e7"}))
            .unwrap_err();
        edit(json!({"id": id, "old_text": "Call Ana", "new_text": "Call Eva", "idempotency_key": "e8"}))
            .unwrap();
        t.services
            .notes_update(
                &id,
                crate::domain::model::NotePatch {
                    body: Some("Buy milk\nCall Eva!\nBuy milk again".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        let entry = t.services.agent_activity_list().unwrap()[0].clone();
        assert!(matches!(
            t.services.agent_activity_undo(&entry.id),
            Err(AppError::Conflict { .. })
        ));
        assert_eq!(
            t.services.notes_get(&id).unwrap().body,
            "Buy milk\nCall Eva!\nBuy milk again"
        );
    }

    #[test]
    fn an_added_note_and_reminders_are_undone_too() {
        let t = setup();
        let note = t
            .write(
                AgentTool::NoteAdd,
                json!({"space_id": t.work, "text": "Agenda\nfirst point", "idempotency_key": "n1"}),
            )
            .unwrap();
        assert_eq!(t.services.notes_list(Some(&t.work)).unwrap().len(), 1);

        let todo = t.add_todo("t1").result["id"].as_str().unwrap().to_string();
        let linked = t
            .write(
                AgentTool::ReminderAdd,
                json!({"todo_id": todo, "date": "2026-12-17", "time": "09:00", "idempotency_key": "r1"}),
            )
            .unwrap();
        assert_eq!(linked.result["todo_id"], todo.as_str());
        let own = t
            .write(
                AgentTool::ReminderAdd,
                json!({"title": "Stretch", "date": "2026-12-16", "time": "15:30", "idempotency_key": "r2"}),
            )
            .unwrap();
        assert_eq!(own.result["title"], "Stretch");
        assert_eq!(t.services.reminders_list(None).unwrap().len(), 2);

        let log = t.services.agent_activity_list().unwrap();
        assert_eq!(log.len(), 4);
        // The note's summary is its first line when it has no title.
        let note_entry = log.iter().find(|e| e.tool == AgentTool::NoteAdd).unwrap();
        assert_eq!(note_entry.summary, "Agenda first point");
        assert_eq!(note_entry.item_id, note.result["id"].as_str().unwrap());
        for entry in log.iter().filter(|e| e.tool != AgentTool::TodoAdd) {
            t.services.agent_activity_undo(&entry.id).unwrap();
        }
        assert!(t.services.notes_list(Some(&t.work)).unwrap().is_empty());
        assert!(t.services.reminders_list(None).unwrap().is_empty());
    }

    #[test]
    fn a_reminder_needs_a_title_or_a_todo_and_a_todo_gets_only_one() {
        let t = setup();
        let both = t.write(
            AgentTool::ReminderAdd,
            json!({"title": "x", "todo_id": "y", "date": "2026-12-17", "time": "09:00", "idempotency_key": "r"}),
        );
        assert_eq!(both.unwrap_err().code, ErrorCode::Invalid);
        let neither = t.write(
            AgentTool::ReminderAdd,
            json!({"date": "2026-12-17", "time": "09:00", "idempotency_key": "r"}),
        );
        assert_eq!(neither.unwrap_err().code, ErrorCode::Invalid);

        let todo = t.add_todo("t1").result["id"].as_str().unwrap().to_string();
        let args = |key: &str| json!({"todo_id": todo, "date": "2026-12-17", "time": "09:00", "idempotency_key": key});
        t.write(AgentTool::ReminderAdd, args("r1")).unwrap();
        let second = t.write(AgentTool::ReminderAdd, args("r2")).unwrap_err();
        assert_eq!(second.message, "That todo already has a reminder.");
    }

    #[test]
    fn the_same_key_makes_one_change_and_gets_the_first_answer() {
        let t = setup();
        let first = t.add_todo("same");
        let second = t.add_todo("same");
        assert_eq!(second.result, first.result);
        assert_eq!(second.change, None);
        assert_eq!(t.todos(&t.work, false).len(), 1);
        assert_eq!(t.services.agent_activity_list().unwrap().len(), 1);

        // A key belongs to one call: reusing it for another tool is refused.
        let other = t
            .write(
                AgentTool::NoteAdd,
                json!({"space_id": t.work, "text": "x", "idempotency_key": "same"}),
            )
            .unwrap_err();
        assert_eq!(other.code, ErrorCode::Invalid);
        let blank = t
            .write(
                AgentTool::TodoAdd,
                json!({"space_id": t.work, "title": "x", "idempotency_key": "  "}),
            )
            .unwrap_err();
        assert_eq!(blank.code, ErrorCode::Invalid);
    }

    #[test]
    fn writes_outside_the_scope_are_not_found_and_change_nothing() {
        let t = setup();
        let hidden = t
            .services
            .todos_create(NewTodo {
                space_id: t.home.clone(),
                title: "Private".into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap();
        let calls = [
            (
                AgentTool::TodoAdd,
                json!({"space_id": t.home, "title": "x", "idempotency_key": "a"}),
            ),
            (
                AgentTool::TodoComplete,
                json!({"id": hidden.id, "idempotency_key": "b"}),
            ),
            (
                AgentTool::NoteAdd,
                json!({"space_id": t.home, "text": "x", "idempotency_key": "c"}),
            ),
            (
                AgentTool::ReminderAdd,
                json!({"todo_id": hidden.id, "date": "2026-12-17", "time": "09:00", "idempotency_key": "d"}),
            ),
            (
                AgentTool::TodoComplete,
                json!({"id": "never-existed", "idempotency_key": "e"}),
            ),
        ];
        for (tool, args) in calls {
            let error = t.write(tool, args).unwrap_err();
            assert_eq!(error.code, ErrorCode::NotFound, "{tool:?}");
            assert_eq!(error.message, ToolError::not_found().message);
        }
        assert!(t.todos(&t.home, false).len() == 1 && t.todos(&t.home, true)[0].done_at.is_none());
        assert!(t.services.notes_list(Some(&t.home)).unwrap().is_empty());
        assert!(t.services.reminders_list(None).unwrap().is_empty());
        assert!(t.services.agent_activity_list().unwrap().is_empty());
    }

    #[test]
    fn inputs_are_checked_like_the_panel_checks_them() {
        let t = setup();
        let cases = [
            json!({"space_id": t.work, "title": "   ", "idempotency_key": "a"}),
            json!({"space_id": t.work, "title": "x".repeat(10_000), "idempotency_key": "b"}),
            json!({"space_id": t.work, "title": "x", "due": "tomorrow", "idempotency_key": "c"}),
            json!({"space_id": t.work, "title": "x", "time": "09:00", "idempotency_key": "d"}),
            json!({"space_id": t.work, "title": "x", "idempotency_key": "e", "extra": true}),
        ];
        for args in cases {
            let error = t.write(AgentTool::TodoAdd, args.clone()).unwrap_err();
            assert_eq!(error.code, ErrorCode::Invalid, "{args}");
        }
        let empty = t
            .write(
                AgentTool::TodoAdd,
                json!({"space_id": t.work, "title": "", "idempotency_key": "f"}),
            )
            .unwrap_err();
        assert_eq!(empty.message, "The title is not valid (empty).");
        assert!(t.todos(&t.work, true).is_empty());
    }

    #[test]
    fn the_first_change_of_each_day_is_flagged_for_the_island() {
        let t = setup();
        assert!(t.add_todo("a").change.unwrap().first_today);
        assert!(!t.add_todo("b").change.unwrap().first_today);
        t.clock.advance(hours(24));
        assert!(t.add_todo("c").change.unwrap().first_today);
    }

    #[test]
    fn a_change_and_its_log_entry_land_together_or_not_at_all() {
        let t = setup();
        // Pewit "stops" after the todo is saved and before the log entry is: the whole write is rolled back.
        t.services
            .conn
            .lock()
            .unwrap()
            .execute_batch(
                "CREATE TRIGGER crash BEFORE INSERT ON agent_activity BEGIN SELECT RAISE(ABORT, 'crash'); END;",
            )
            .unwrap();
        let error = t
            .write(
                AgentTool::TodoAdd,
                json!({"space_id": t.work, "title": "x", "idempotency_key": "k"}),
            )
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::Internal);
        assert!(t.todos(&t.work, true).is_empty());
        t.services
            .conn
            .lock()
            .unwrap()
            .execute_batch("DROP TRIGGER crash;")
            .unwrap();
        // The retry with the same key now makes the change once, logged.
        t.add_todo("k");
        assert_eq!(t.todos(&t.work, false).len(), 1);
        assert_eq!(t.services.agent_activity_list().unwrap().len(), 1);
    }

    #[test]
    fn undo_counts_an_item_the_person_already_removed_as_undone() {
        let t = setup();
        let id = t.add_todo("k").result["id"].as_str().unwrap().to_string();
        t.services.todos_delete(&id).unwrap();
        let entry = &t.services.agent_activity_list().unwrap()[0];
        assert!(
            t.services
                .agent_activity_undo(&entry.id)
                .unwrap()
                .0
                .undone_at
                .is_some()
        );
        assert!(t.services.agent_activity_undo("nope").is_err());
    }

    #[test]
    fn a_revoked_agent_cannot_get_tools_and_removing_it_clears_its_log() {
        let t = setup();
        t.add_todo("k");
        t.services.agent_revoke(&t.agent_id).unwrap();
        assert!(
            t.services
                .agent_set_tools(&t.agent_id, &[AgentTool::TodoAdd])
                .is_err()
        );
        t.services.agent_forget(&t.agent_id).unwrap();
        assert!(t.services.agent_activity_list().unwrap().is_empty());
        // The todo itself stays: removing an agent does not take back what it did.
        assert_eq!(t.todos(&t.work, false).len(), 1);
    }
}

#[cfg(test)]
mod doc_tests {
    use super::*;
    use crate::domain::agent::ErrorCode;
    use crate::domain::model::{NewDoc, NewSpace};
    use crate::services::testing::docs_fixture;
    use crate::store::docfiles::testing::TempDocs;

    struct Setup {
        services: Services,
        work: String,
        home: String,
        scope: AgentScope,
        _docs: TempDocs,
    }

    fn setup() -> Setup {
        let (services, _, docs) = docs_fixture();
        let space = |name: &str| {
            services
                .spaces_create(NewSpace {
                    name: name.into(),
                    color: None,
                })
                .unwrap()
                .id
        };
        let work = space("Work");
        let home = space("Home");
        let made = services
            .agent_create("APX", std::slice::from_ref(&work))
            .unwrap();
        services
            .agent_set_tools(&made.agent.id, &AgentTool::ALL)
            .unwrap();
        let scope = services.agent_authenticate(&made.token).unwrap();
        Setup {
            services,
            work,
            home,
            scope,
            _docs: docs,
        }
    }

    impl Setup {
        fn run(&self, tool: &str, args: Value) -> Result<WriteOutcome, ToolError> {
            self.services.agent_run(&self.scope, tool, args)
        }

        fn doc(&self, space: &str, content: &str) -> String {
            self.services
                .docs_create(NewDoc {
                    space_id: space.into(),
                    title: "Plan".into(),
                    content: Some(content.into()),
                })
                .unwrap()
                .id
        }

        fn text(&self, id: &str) -> String {
            self.services.docs_read(id).unwrap().content
        }

        fn append(&self, id: &str, text: &str, key: &str) -> Result<WriteOutcome, ToolError> {
            self.run(
                "doc_append",
                json!({"id": id, "text": text, "idempotency_key": key}),
            )
        }
    }

    #[test]
    fn text_is_added_after_a_blank_line_and_exactly_that_comes_off_again() {
        assert_eq!(appended("", "a"), "a\n");
        assert_eq!(appended("x", "a"), "\n\na\n");
        assert_eq!(appended("x\n", "a\n"), "\na\n");
        assert_eq!(appended("x\n\n", "a"), "a\n");
    }

    #[test]
    fn a_created_doc_is_logged_and_undo_puts_it_in_the_trash() {
        let t = setup();
        let made = t
            .run(
                "doc_create",
                json!({"space_id": t.work, "title": "Meeting notes", "text": "- one\n", "idempotency_key": "k"}),
            )
            .unwrap();
        let id = made.result["id"].as_str().unwrap().to_string();
        assert_eq!(made.change.unwrap().entity, Entity::Doc);
        assert_eq!(t.text(&id), "- one\n");
        // The same key again: one doc.
        t.run(
            "doc_create",
            json!({"space_id": t.work, "title": "Meeting notes", "text": "- one\n", "idempotency_key": "k"}),
        )
        .unwrap();
        assert_eq!(t.services.docs_list(Some(&t.work)).unwrap().len(), 1);

        let entry = &t.services.agent_activity_list().unwrap()[0];
        assert_eq!(entry.summary, "Meeting notes");
        t.services.agent_activity_undo(&entry.id).unwrap();
        assert!(t.services.docs_list(Some(&t.work)).unwrap().is_empty());
        assert!(t.services.docs_restore(&id).is_ok());
    }

    #[test]
    fn appending_never_touches_what_was_there_and_undo_needs_the_doc_unchanged() {
        let t = setup();
        let id = t.doc(&t.work, "# Plan\n\nShip it.");
        let outcome = t.append(&id, "- Call the vendor", "a").unwrap();
        assert_eq!(t.text(&id), "# Plan\n\nShip it.\n\n- Call the vendor\n");
        assert_eq!(outcome.result["added_bytes"], 20);

        let entry = t.services.agent_activity_list().unwrap()[0].clone();
        t.services.agent_activity_undo(&entry.id).unwrap();
        assert_eq!(t.text(&id), "# Plan\n\nShip it.");

        // After the person edits the doc, Undo of a second append refuses and changes nothing.
        t.append(&id, "- More", "b").unwrap();
        let read = t.services.docs_read(&id).unwrap();
        let edited = format!("{}My own line.\n", read.content);
        t.services
            .docs_save(&id, &edited, &read.doc.content_hash)
            .unwrap();
        let entry = t.services.agent_activity_list().unwrap()[0].clone();
        assert!(matches!(
            t.services.agent_activity_undo(&entry.id),
            Err(AppError::Conflict { .. })
        ));
        assert_eq!(t.text(&id), edited);
        assert!(
            t.services.agent_activity_list().unwrap()[0]
                .undone_at
                .is_none()
        );
    }

    #[test]
    fn a_new_item_is_added_to_a_list_in_a_doc_and_undo_takes_exactly_that_out() {
        let t = setup();
        let text = "# Integrations\n\n- MOB-007 login\n- MOB-008 push\n\n## Later\n";
        let id = t.doc(&t.work, text);
        let outcome = t
            .run(
                "doc_edit",
                json!({"id": id, "insert_after": "- MOB-008 push", "text": "- MOB-009 payments", "idempotency_key": "a"}),
            )
            .unwrap();
        assert_eq!(
            t.text(&id),
            "# Integrations\n\n- MOB-007 login\n- MOB-008 push\n- MOB-009 payments\n\n## Later\n"
        );
        assert_eq!(outcome.change.unwrap().entity, Entity::Doc);
        // The same key again: one edit.
        t.run(
            "doc_edit",
            json!({"id": id, "insert_after": "- MOB-008 push", "text": "- MOB-009 payments", "idempotency_key": "a"}),
        )
        .unwrap();
        assert_eq!(t.text(&id).matches("MOB-009").count(), 1);
        let entry = t.services.agent_activity_list().unwrap()[0].clone();
        assert_eq!(entry.tool, AgentTool::DocEdit);
        t.services.agent_activity_undo(&entry.id).unwrap();
        assert_eq!(t.text(&id), text);
    }

    #[test]
    fn a_snippet_of_a_doc_is_replaced_only_if_it_is_found_once_and_undo_needs_the_doc_unchanged() {
        let t = setup();
        let id = t.doc(&t.work, "Status: draft\n\nOwner: Ana\nReviewer: Ana\n");
        let edit = |args: Value| t.run("doc_edit", args);
        assert_eq!(
            edit(json!({"id": id, "old_text": "Ana", "new_text": "Eva", "idempotency_key": "1"}))
                .unwrap_err()
                .code,
            ErrorCode::Invalid
        );
        assert_eq!(
            edit(json!({"id": id, "old_text": "Status: final", "new_text": "x", "idempotency_key": "2"}))
                .unwrap_err()
                .code,
            ErrorCode::Conflict
        );
        assert_eq!(t.text(&id), "Status: draft\n\nOwner: Ana\nReviewer: Ana\n");
        edit(json!({"id": id, "old_text": "Status: draft", "new_text": "Status: final", "idempotency_key": "3"}))
            .unwrap();
        assert_eq!(t.text(&id), "Status: final\n\nOwner: Ana\nReviewer: Ana\n");

        // The person types elsewhere in the doc afterwards: the edit cannot be undone on a guess.
        let read = t.services.docs_read(&id).unwrap();
        let edited = format!("{}Next step: ship.\n", read.content);
        t.services
            .docs_save(&id, &edited, &read.doc.content_hash)
            .unwrap();
        let entry = t.services.agent_activity_list().unwrap()[0].clone();
        assert!(matches!(
            t.services.agent_activity_undo(&entry.id),
            Err(AppError::Conflict { .. })
        ));
        assert_eq!(t.text(&id), edited);
    }

    #[test]
    fn doc_edits_stay_in_scope_and_never_leave_a_half_edit() {
        let t = setup();
        let hidden = t.doc(&t.home, "private\n");
        let refused = t
            .run(
                "doc_edit",
                json!({"id": hidden, "old_text": "private", "new_text": "public", "idempotency_key": "k"}),
            )
            .unwrap_err();
        assert_eq!(refused.code, ErrorCode::NotFound);
        assert_eq!(t.text(&hidden), "private\n");
        // A doc that would grow past the size limit is refused and keeps its text.
        let id = t.doc(&t.work, "x\n");
        let too_big = "y".repeat(crate::domain::validation::MAX_DOC_BYTES);
        let err = t
            .run(
                "doc_edit",
                json!({"id": id, "insert_after": "x", "text": too_big, "idempotency_key": "big"}),
            )
            .unwrap_err();
        assert!(matches!(
            err.code,
            ErrorCode::Invalid | ErrorCode::TooLarge | ErrorCode::Internal
        ));
        assert_eq!(t.text(&id), "x\n");
    }

    #[test]
    fn docs_outside_the_scope_cannot_be_made_or_appended_to() {
        let t = setup();
        let hidden = t.doc(&t.home, "private\n");
        assert_eq!(
            t.append(&hidden, "x", "a").unwrap_err().code,
            ErrorCode::NotFound
        );
        assert_eq!(t.text(&hidden), "private\n");
        let refused = t
            .run(
                "doc_create",
                json!({"space_id": t.home, "title": "x", "idempotency_key": "b"}),
            )
            .unwrap_err();
        assert_eq!(refused.code, ErrorCode::NotFound);
        assert_eq!(
            t.append("never-existed", "x", "c").unwrap_err().code,
            ErrorCode::NotFound
        );
        assert_eq!(
            t.append(&hidden, "   ", "d").unwrap_err().code,
            ErrorCode::Invalid
        );
        assert!(t.services.agent_activity_list().unwrap().is_empty());
    }

    #[test]
    fn a_title_cannot_lead_a_doc_out_of_its_space_folder() {
        let t = setup();
        for (n, title) in ["../../evil", "/etc/passwd", "..", "a/../../b", "~/.ssh/x"]
            .iter()
            .enumerate()
        {
            let made = t
                .run(
                    "doc_create",
                    json!({"space_id": t.work, "title": title, "idempotency_key": format!("k{n}")}),
                )
                .unwrap();
            let id = made.result["id"].as_str().unwrap();
            let path = t.services.docs_get(id).unwrap().path;
            let (folder, file) = path.split_once('/').unwrap();
            assert_eq!(folder, "Work", "{title}");
            assert!(
                !file.contains('/') && !file.starts_with('.'),
                "{title} -> {path}"
            );
        }
    }

    #[test]
    fn a_failed_log_entry_puts_the_files_back() {
        let t = setup();
        let id = t.doc(&t.work, "# Plan\n");
        t.services
            .conn
            .lock()
            .unwrap()
            .execute_batch(
                "CREATE TRIGGER crash BEFORE INSERT ON agent_activity BEGIN SELECT RAISE(ABORT, 'crash'); END;",
            )
            .unwrap();
        assert!(t.append(&id, "- lost", "a").is_err());
        assert_eq!(t.text(&id), "# Plan\n");
        assert!(
            t.run(
                "doc_create",
                json!({"space_id": t.work, "title": "Ghost", "idempotency_key": "b"}),
            )
            .is_err()
        );
        assert_eq!(t.services.docs_list(Some(&t.work)).unwrap().len(), 1);
        // No file was left behind: the same name is free for a new doc.
        t.services
            .conn
            .lock()
            .unwrap()
            .execute_batch("DROP TRIGGER crash;")
            .unwrap();
        let ghost = t
            .services
            .docs_create(NewDoc {
                space_id: t.work.clone(),
                title: "Ghost".into(),
                content: None,
            })
            .unwrap();
        assert_eq!(ghost.path, "Work/ghost.md");
    }
}
