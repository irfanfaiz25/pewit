//! Careful writes by agents (Phase 14D, D-096, `docs/MCP.md`): `todo_add`, `todo_complete`, `note_add` and
//! `reminder_add`, each off until the person turns it on for that agent; the activity log; and Undo.
//!
//! Every write is one transaction that checks the switch, replays an earlier answer for a repeated idempotency key,
//! checks the scope, makes the change through the same code the panel uses, and adds the log entry. Either all of
//! that lands or none of it does, so the log is complete even if Pewit stops in the middle.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use super::agents::AgentScope;
use super::{Services, todo_reminders};
use crate::domain::agent::{self, AgentTool, ToolError};
use crate::domain::civil::Time;
use crate::domain::error::{AppError, Entity};
use crate::domain::island::one_line;
use crate::domain::model::{NewNote, NewReminder, NewTodo, ReminderTarget, RepeatKind, TargetKind};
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
    /// `todo`, `note` or `reminder`.
    pub item_kind: String,
    pub item_id: String,
    pub summary: String,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number | null")]
    pub undone_at: Option<i64>,
}

/// What a write changed, for the windows to reload and for the daily notice in the island.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentChange {
    pub entity: Entity,
    pub id: String,
    pub agent_name: String,
    /// The agent's first change today: the island says so once a day.
    pub first_today: bool,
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

/// A parsed write call.
enum Call {
    TodoAdd(TodoAddArgs),
    TodoComplete(TodoCompleteArgs),
    NoteAdd(NoteAddArgs),
    ReminderAdd(ReminderAddArgs),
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
            AgentTool::NoteAdd => Self::NoteAdd(parse(input)?),
            AgentTool::ReminderAdd => {
                let args: ReminderAddArgs = parse(input)?;
                if args.title.is_some() == args.todo_id.is_some() {
                    return Err(ToolError::invalid(
                        "Give either a title (a reminder of its own) or a todo_id (a reminder for that todo).",
                    ));
                }
                Self::ReminderAdd(args)
            }
        })
    }

    fn key(&self) -> &str {
        match self {
            Self::TodoAdd(args) => &args.idempotency_key,
            Self::TodoComplete(args) => &args.idempotency_key,
            Self::NoteAdd(args) => &args.idempotency_key,
            Self::ReminderAdd(args) => &args.idempotency_key,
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
        _ => ToolError::internal(),
    }
}

fn kind_entity(kind: &str) -> Entity {
    match kind {
        "note" => Entity::Note,
        "reminder" => Entity::Reminder,
        _ => Entity::Todo,
    }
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
        }
    }
}

/// A change made inside the transaction, before it is logged.
struct Made {
    kind: &'static str,
    id: String,
    summary: String,
    result: Value,
}

impl Services {
    /// Runs one write tool for an agent. Errors are values for the agent; nothing is half done.
    pub fn agent_write(
        &self,
        scope: &AgentScope,
        tool: AgentTool,
        input: Value,
    ) -> Result<WriteOutcome, ToolError> {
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
                    }
                }
            };
            let day_start = instant_of(
                self.clock.zone(),
                moment.local.date().to_datetime(Time::midnight()),
            );
            let first_today = log::count_since(tx, &scope.agent_id, day_start)? == 0;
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
                },
            )?;
            Ok(Ok(WriteOutcome {
                result: made.result,
                change: Some(AgentChange {
                    entity: kind_entity(made.kind),
                    id: made.id,
                    agent_name: scope.name.clone(),
                    first_today,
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
    /// again. An item the person already removed counts as undone. Undoing twice changes nothing more.
    pub fn agent_activity_undo(&self, id: &str) -> Result<(AgentActivity, Entity), AppError> {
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
                Some(AgentTool::NoteAdd) => self.delete_note_tx(tx, moment, &row.item_id).map(drop),
                Some(AgentTool::ReminderAdd) => {
                    self.delete_reminder_tx(tx, moment, &row.item_id).map(drop)
                }
                None => Ok(()),
            };
            match undone {
                Ok(()) | Err(AppError::NotFound { .. }) => {}
                Err(error) => return Err(error),
            }
            log::set_undone(tx, id, moment.now_ms)?;
            let row = log::get(tx, id)?.ok_or(AppError::Storage)?;
            Ok((AgentActivity::from(row), entity))
        })
    }
}

fn todo_json(todo: &crate::domain::model::Todo) -> Value {
    json!({
        "id": todo.id,
        "space_id": todo.space_id,
        "title": todo.title,
        "due": todo.due_date,
        "time": todo.due_time,
        "done": todo.done_at.is_some(),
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
