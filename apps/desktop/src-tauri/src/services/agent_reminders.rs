//! Reminders for agents (Phase 22G, D-211, `docs/MCP.md`): `reminders_list`, `reminder_update` and `reminder_complete`, each
//! off until the person turns it on, and their Undo.
//!
//! In reach are the reminders of what the agent may see, and those that belong to no todo, note or doc: they have no Space
//! to be kept in, so the switch in Settings says that they come along. The title of a reminder about a note is the title of
//! the note, so a private note keeps its reminder to itself.

use rusqlite::{Connection, Transaction};
use serde::Deserialize;
use serde_json::{Value, json};

use super::agent_tools::{date, repeat_json, tool_error};
use super::agent_writes::{Made, Tried};
use super::agents::AgentScope;
use super::note_outlet::{Outlet, may_leave};
use super::reminders::shown;
use super::{Moment, Services};
use crate::domain::agent::{self, AgentTool, ToolError};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{Reminder, ReminderPatch, ReminderState, ReminderTarget, TargetKind};
use crate::store::agent_activity::{self as log, ActivityRow};
use crate::store::reminders::{self as store, Stored};

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RemindersArgs {
    space_id: Option<String>,
    due_to: Option<String>,
    cursor: Option<String>,
    limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ReminderUpdateArgs {
    id: String,
    date: Option<String>,
    time: Option<String>,
    /// The `updated_at` the agent read: the reminder must not have changed since.
    if_updated_at: i64,
    pub(super) idempotency_key: String,
}

impl ReminderUpdateArgs {
    pub(super) fn check(self) -> Result<Self, ToolError> {
        if self.date.is_none() && self.time.is_none() {
            return Err(ToolError::invalid("Give a date, a time, or both."));
        }
        Ok(self)
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ReminderCompleteArgs {
    id: String,
    if_updated_at: i64,
    pub(super) idempotency_key: String,
}

fn in_reach(
    conn: &Connection,
    scope: &AgentScope,
    target: Option<&ReminderTarget>,
    space_id: Option<&str>,
) -> Result<bool, AppError> {
    let Some(target) = target else {
        return Ok(true);
    };
    if !space_id.is_some_and(|space| scope.sees(space)) {
        return Ok(false);
    }
    match target.kind {
        TargetKind::Note => Ok(may_leave(
            &super::notes::existing(conn, &target.id)?,
            Outlet::Agent,
        )),
        TargetKind::Todo | TargetKind::Doc => Ok(true),
    }
}

fn reminder_json(reminder: &Reminder, now_ms: i64) -> Value {
    let due = reminder.state == ReminderState::Notified || reminder.due_at <= now_ms;
    json!({
        "id": reminder.id,
        "title": reminder.title,
        "space_id": reminder.space_id,
        "target": reminder.target,
        "date": reminder.date,
        "time": reminder.time,
        "due_at": reminder.due_at,
        "repeat": repeat_json(reminder.repeat, reminder.repeat_days),
        "state": if due { "due" } else { "coming" },
        "updated_at": reminder.updated_at,
    })
}

/// What Undo needs to put a reminder back: when it was, and whether it had told the person already.
fn before_json(stored: &Stored) -> Value {
    json!({
        "date": stored.date,
        "time": stored.time,
        "snoozed_until": stored.snoozed_until,
        "notified_at": stored.notified_at,
    })
}

fn changed() -> AppError {
    AppError::Conflict {
        entity: Entity::Reminder,
    }
}

/// The reminder an agent wants to change, or why it may not.
fn for_agent(
    tx: &Transaction<'_>,
    scope: &AgentScope,
    id: &str,
    if_updated_at: i64,
) -> Result<Result<Stored, ToolError>, AppError> {
    let Some(stored) = store::get(tx, id)? else {
        return Ok(Err(ToolError::not_found()));
    };
    if !in_reach(
        tx,
        scope,
        stored.target.as_ref(),
        stored.space_id.as_deref(),
    )? {
        return Ok(Err(ToolError::not_found()));
    }
    if stored.updated_at != if_updated_at {
        return Ok(Err(ToolError::conflict(
            "The reminder changed since you read it. Read it again and retry with its new updated_at.",
        )));
    }
    Ok(Ok(stored))
}

impl Services {
    /// `reminders_list`: what is due and what is coming, soonest first.
    pub(super) fn tool_reminders(
        &self,
        scope: &AgentScope,
        query: RemindersArgs,
    ) -> Result<Value, ToolError> {
        let tool = AgentTool::RemindersList.as_str();
        let allowed = self
            .read(|conn, _| Ok(log::has_tool(conn, &scope.agent_id, tool)?))
            .map_err(tool_error)?;
        if !allowed {
            return Err(ToolError::forbidden());
        }
        date(query.due_to.as_deref(), "due_to")?;
        let one_space = match query.space_id.as_deref() {
            Some(space) => self.chosen_spaces(scope, Some(space))?.pop(),
            None => None,
        };
        let now_ms = self.moment().now_ms;
        let mut reminders = self.reminders_list(None).map_err(tool_error)?;
        reminders.retain(|reminder| {
            one_space
                .as_ref()
                .is_none_or(|space| reminder.space_id.as_ref() == Some(space))
                && query
                    .due_to
                    .as_deref()
                    .is_none_or(|to| reminder.date.as_str() <= to)
        });
        let reached = self
            .read(|conn, _| {
                let mut reached = Vec::new();
                for reminder in &reminders {
                    let space = reminder.space_id.as_deref();
                    if in_reach(conn, scope, reminder.target.as_ref(), space)? {
                        reached.push(reminder_json(reminder, now_ms));
                    }
                }
                Ok(reached)
            })
            .map_err(tool_error)?;
        let (items, next) = agent::page(&reached, query.cursor.as_deref(), query.limit)?;
        Ok(json!({ "items": items, "next": next }))
    }

    pub(super) fn try_reminder_update(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        scope: &AgentScope,
        args: &ReminderUpdateArgs,
    ) -> Result<Tried, AppError> {
        let stored = match for_agent(tx, scope, &args.id, args.if_updated_at)? {
            Ok(stored) => stored,
            Err(refused) => return Ok(Tried::Refused(refused)),
        };
        let same = args.date.as_deref().is_none_or(|date| date == stored.date)
            && args.time.as_deref().is_none_or(|time| time == stored.time);
        if same {
            let reminder = shown(self.clock.zone(), &stored)?;
            return Ok(Tried::Same(reminder_json(&reminder, moment.now_ms)));
        }
        let patch = ReminderPatch {
            date: args.date.clone(),
            time: args.time.clone(),
            ..ReminderPatch::default()
        };
        let reminder = self.update_reminder_tx(tx, moment, &args.id, &patch)?;
        let mut result = reminder_json(&reminder, moment.now_ms);
        result["before"] = before_json(&stored);
        Ok(Tried::made(Made::new(
            "reminder",
            reminder.id,
            reminder.title,
            result,
        )))
    }

    /// A repeating reminder moves to its next time, as when the person says that it is done.
    pub(super) fn try_reminder_complete(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        scope: &AgentScope,
        args: &ReminderCompleteArgs,
    ) -> Result<Tried, AppError> {
        let stored = match for_agent(tx, scope, &args.id, args.if_updated_at)? {
            Ok(stored) => stored,
            Err(refused) => return Ok(Tried::Refused(refused)),
        };
        let next = self.done_reminder_tx(tx, moment, &args.id)?;
        let result = json!({
            "id": stored.id,
            "title": stored.title,
            "done": next.is_none(),
            // The time it comes again, when it repeats.
            "next": next.as_ref().map(|next| json!({"date": next.date, "time": next.time})),
            "updated_at": next.as_ref().map_or(moment.now_ms, |next| next.updated_at),
            "before": before_json(&stored),
        });
        Ok(Tried::made(Made::new(
            "reminder",
            stored.id,
            stored.title,
            result,
        )))
    }

    /// Puts a reminder back as it was before `reminder_update` or `reminder_complete`, while nothing happened to it since:
    /// no change, no snooze, and it did not ring at the new time. A todo that is done or an item in the Trash does not stop
    /// it: the reminder is back when they are.
    pub(super) fn undo_reminder_change(
        tx: &Transaction<'_>,
        moment: &Moment,
        row: &ActivityRow,
    ) -> Result<(), AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let (Some(left_at), Some(date), Some(time)) = (
            result["updated_at"].as_i64(),
            result["before"]["date"].as_str(),
            result["before"]["time"].as_str(),
        ) else {
            return Err(AppError::Storage);
        };
        let finished = result["done"].as_bool() == Some(true);
        let (mut stored, done) =
            store::get_with_done(tx, &row.item_id)?.ok_or(AppError::not_found(Entity::Reminder))?;
        if done != finished || stored.updated_at != left_at {
            return Err(changed());
        }
        if finished {
            // The todo, note or doc may have got another reminder since, and can have only one.
            if let Some(target) = &stored.target
                && store::open_for_target(tx, target, None)?.is_some()
            {
                return Err(changed());
            }
            store::set_open(tx, &row.item_id, moment.now_ms)?;
            return Ok(());
        }
        if stored.snoozed_until.is_some() || stored.notified_at.is_some() {
            return Err(changed());
        }
        stored.date = date.to_owned();
        stored.time = time.to_owned();
        stored.snoozed_until = result["before"]["snoozed_until"].as_i64();
        stored.notified_at = result["before"]["notified_at"].as_i64();
        stored.updated_at = moment.now_ms;
        store::update(tx, &stored)?;
        Ok(())
    }
}
