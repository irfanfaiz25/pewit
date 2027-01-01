//! What agents may change in a todo since 22G (D-211, `docs/MCP.md`): its steps, its note (by quote, as part of
//! `todo_update`), whether it is open, and the Space it is in. Each is off until the person turns it on, and each can be
//! undone while what it touched is as it left it. Called from the one transaction in `agent_writes.rs`.
//!
//! A todo that repeats is one occurrence of its series: its steps and note are its own, so a change here is for this one
//! only.

use std::collections::{HashMap, HashSet};

use rusqlite::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::agent_writes::{Made, Tried, appended, refused, todo_json};
use super::agents::AgentScope;
use super::todos::{existing, leads_series, move_todo_tx};
use super::{IdGen, Moment, Services};
use crate::domain::agent::ToolError;
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{Todo, TodoStep};
use crate::domain::ordering::STEP;
use crate::domain::textedit::{self, Applied, Edit};
use crate::domain::validation::{self, MAX_STEPS};
use crate::store::agent_activity::ActivityRow;
use crate::store::{series, steps, todos};

/// A step's new title. The old one is asked for, so a title the person changed meanwhile is not overwritten.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RenameStep {
    step_id: String,
    old_title: String,
    new_title: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct TodoStepsArgs {
    id: String,
    #[serde(default)]
    add: Vec<String>,
    #[serde(default)]
    rename: Vec<RenameStep>,
    #[serde(default)]
    tick: Vec<String>,
    #[serde(default)]
    untick: Vec<String>,
    pub(super) idempotency_key: String,
}

impl TodoStepsArgs {
    pub(super) fn check(self) -> Result<Self, ToolError> {
        if self.add.is_empty()
            && self.rename.is_empty()
            && self.tick.is_empty()
            && self.untick.is_empty()
        {
            return Err(ToolError::invalid(
                "Give at least one change: add, rename, tick or untick.",
            ));
        }
        let once = |ids: Vec<&String>| {
            let mut seen = HashSet::new();
            ids.into_iter().all(|id| seen.insert(id))
        };
        if !once(self.rename.iter().map(|step| &step.step_id).collect())
            || !once(self.tick.iter().chain(&self.untick).collect())
        {
            return Err(ToolError::invalid(
                "Name each step once in rename, and once in tick or untick.",
            ));
        }
        Ok(self)
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct TodoReopenArgs {
    id: String,
    pub(super) idempotency_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct TodoMoveArgs {
    id: String,
    space_id: String,
    /// The `updated_at` the agent read: the todo must not have changed since.
    if_updated_at: i64,
    pub(super) idempotency_key: String,
}

/// A change to the note of a todo: the two forms of `note_edit`, and adding at the end, which is the only one an empty note
/// can take.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct TodoNoteEdit {
    old_text: Option<String>,
    new_text: Option<String>,
    insert_after: Option<String>,
    text: Option<String>,
    append: Option<String>,
}

enum NoteForm<'a> {
    Edit(Edit<'a>),
    Append(&'a str),
}

impl TodoNoteEdit {
    fn form(&self) -> Result<NoteForm<'_>, ToolError> {
        let given = (
            self.old_text.as_deref(),
            self.new_text.as_deref(),
            self.insert_after.as_deref(),
            self.text.as_deref(),
            self.append.as_deref(),
        );
        match given {
            (Some(old), Some(new), None, None, None) => {
                Ok(NoteForm::Edit(Edit::Replace { old, new }))
            }
            (None, None, Some(anchor), Some(text), None) => {
                Ok(NoteForm::Edit(Edit::InsertAfter { anchor, text }))
            }
            (None, None, None, None, Some(text)) if !text.trim().is_empty() => {
                Ok(NoteForm::Append(text))
            }
            _ => Err(ToolError::invalid(
                "note takes one of these: old_text and new_text (replace one exact snippet), insert_after and text (new lines after a line), or append (text at the end).",
            )),
        }
    }

    pub(super) fn check(&self) -> Result<(), ToolError> {
        self.form().map(drop)
    }

    /// The note after the change, and what the change did.
    pub(super) fn apply(&self, note: &str) -> Result<(String, Applied), ToolError> {
        match self.form()? {
            NoteForm::Edit(edit) => {
                let edited = textedit::apply(note, &edit).map_err(refused)?;
                Ok((edited.content, edited.applied))
            }
            NoteForm::Append(text) => {
                let inserted = appended(note, text);
                Ok((
                    format!("{note}{inserted}"),
                    Applied {
                        offset: note.len(),
                        removed: String::new(),
                        inserted,
                    },
                ))
            }
        }
    }
}

/// What a `todo_steps` call did, as Undo needs it.
#[derive(Debug, Default, Serialize, Deserialize)]
struct StepsChanged {
    added: Vec<Named>,
    renamed: Vec<Renamed>,
    ticked: Vec<String>,
    unticked: Vec<Unticked>,
}

#[derive(Debug, Serialize, Deserialize)]
struct Named {
    id: String,
    title: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct Renamed {
    id: String,
    old_title: String,
    new_title: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct Unticked {
    id: String,
    done_at: Option<i64>,
}

fn changed() -> AppError {
    AppError::Conflict {
        entity: Entity::Todo,
    }
}

/// The todo an agent wants to change, or `None` when it may not know of it.
fn for_agent(tx: &Transaction<'_>, scope: &AgentScope, id: &str) -> Result<Option<Todo>, AppError> {
    Ok(todos::get(tx, id)?.filter(|todo| scope.sees(&todo.space_id)))
}

/// The todo as the change left it, else a conflict: for Undo.
fn as_left(tx: &Transaction<'_>, id: &str, result: &Value) -> Result<Todo, AppError> {
    let todo = existing(tx, id)?;
    match result["updated_at"].as_i64() {
        Some(left_at) if left_at == todo.updated_at => Ok(todo),
        Some(_) => Err(changed()),
        None => Err(AppError::Storage),
    }
}

/// The steps a call names, each found in the todo; what would not change is left out. Nothing is written.
struct Planned {
    add: Vec<String>,
    rename: Vec<Renamed>,
    tick: Vec<String>,
    untick: Vec<Unticked>,
}

fn plan(
    args: &TodoStepsArgs,
    current: &[TodoStep],
) -> Result<Result<Planned, ToolError>, AppError> {
    let known: HashMap<&str, &TodoStep> = current
        .iter()
        .map(|step| (step.id.as_str(), step))
        .collect();
    let add = args
        .add
        .iter()
        .map(|title| validation::step_title(title))
        .collect::<Result<Vec<_>, _>>()?;
    if current.len() + add.len() > MAX_STEPS {
        return Ok(Err(ToolError::invalid(format!(
            "A todo holds up to {MAX_STEPS} steps."
        ))));
    }
    let mut rename = Vec::new();
    for asked in &args.rename {
        let Some(step) = known.get(asked.step_id.as_str()) else {
            return Ok(Err(ToolError::not_found()));
        };
        let new_title = validation::step_title(&asked.new_title)?;
        if step.title == new_title {
            continue;
        }
        if step.title != asked.old_title {
            return Ok(Err(ToolError::conflict(
                "A step has another title than old_title. Read the todo again (todo_read) and retry.",
            )));
        }
        rename.push(Renamed {
            id: step.id.clone(),
            old_title: step.title.clone(),
            new_title,
        });
    }
    let (mut tick, mut untick) = (Vec::new(), Vec::new());
    for (id, done) in args
        .tick
        .iter()
        .map(|id| (id, true))
        .chain(args.untick.iter().map(|id| (id, false)))
    {
        match known.get(id.as_str()) {
            None => return Ok(Err(ToolError::not_found())),
            Some(step) if step.done_at.is_some() == done => {}
            Some(step) if done => tick.push(step.id.clone()),
            Some(step) => untick.push(Unticked {
                id: step.id.clone(),
                done_at: step.done_at,
            }),
        }
    }
    Ok(Ok(Planned {
        add,
        rename,
        tick,
        untick,
    }))
}

/// The todo and what changed. Not all of its steps: they could be more than one answer holds (`todo_read` has them).
fn steps_result(todo: &Todo, changed: &StepsChanged) -> Result<Value, AppError> {
    let mut result = todo_json(todo);
    result["changed"] = serde_json::to_value(changed).map_err(AppError::storage)?;
    Ok(result)
}

impl Services {
    pub(super) fn try_todo_steps(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        ids: &dyn IdGen,
        scope: &AgentScope,
        args: &TodoStepsArgs,
    ) -> Result<Tried, AppError> {
        let Some(todo) = for_agent(tx, scope, &args.id)? else {
            return Ok(Tried::Refused(ToolError::not_found()));
        };
        let current = steps::list_of(tx, &todo.id)?;
        let planned = match plan(args, &current)? {
            Ok(planned) => planned,
            Err(refused) => return Ok(Tried::Refused(refused)),
        };
        if planned.add.is_empty()
            && planned.rename.is_empty()
            && planned.tick.is_empty()
            && planned.untick.is_empty()
        {
            return Ok(Tried::Same(steps_result(&todo, &StepsChanged::default())?));
        }
        let now = moment.now_ms;
        let mut position = current.last().map_or(0, |last| last.position);
        let mut done = StepsChanged::default();
        for title in planned.add {
            position += STEP;
            let step = TodoStep {
                id: ids.new_id(),
                todo_id: todo.id.clone(),
                title,
                done_at: None,
                position,
                created_at: now,
                updated_at: now,
            };
            steps::insert(tx, &step)?;
            done.added.push(Named {
                id: step.id,
                title: step.title,
            });
        }
        for step in &planned.rename {
            steps::set_title(tx, &step.id, &step.new_title, now)?;
        }
        for id in &planned.tick {
            steps::set_done(tx, id, Some(now), now)?;
        }
        for step in &planned.untick {
            steps::set_done(tx, &step.id, None, now)?;
        }
        done.renamed = planned.rename;
        done.ticked = planned.tick;
        done.unticked = planned.untick;
        let result = steps_result(&todo, &done)?;
        Ok(Tried::made(Made::new("todo", todo.id, todo.title, result)))
    }

    /// Takes a `todo_steps` call back. Only the steps it touched have to be as it left them: the person may have gone on
    /// with the others. A step that is gone since needs no undoing.
    pub(super) fn undo_todo_steps(
        tx: &Transaction<'_>,
        moment: &Moment,
        row: &ActivityRow,
    ) -> Result<(), AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let done: StepsChanged =
            serde_json::from_value(result["changed"].clone()).map_err(AppError::storage)?;
        let todo = existing(tx, &row.item_id)?;
        let current = steps::list_of(tx, &todo.id)?;
        let find = |id: &str| current.iter().find(|step| step.id == id);
        let as_left = |id: &str, right: &dyn Fn(&TodoStep) -> bool| find(id).is_none_or(right);
        let untouched = done.added.iter().all(|step| {
            as_left(&step.id, &|now| {
                now.title == step.title && now.done_at.is_none()
            })
        }) && done
            .renamed
            .iter()
            .all(|step| as_left(&step.id, &|now| now.title == step.new_title))
            && done
                .ticked
                .iter()
                .all(|id| as_left(id, &|now| now.done_at.is_some()))
            && done
                .unticked
                .iter()
                .all(|step| as_left(&step.id, &|now| now.done_at.is_none()));
        if !untouched {
            return Err(changed());
        }
        let now = moment.now_ms;
        for step in &done.added {
            steps::delete(tx, &step.id)?;
        }
        for step in &done.renamed {
            steps::set_title(tx, &step.id, &step.old_title, now)?;
        }
        for id in &done.ticked {
            steps::set_done(tx, id, None, now)?;
        }
        for step in &done.unticked {
            steps::set_done(tx, &step.id, step.done_at, now)?;
        }
        Ok(())
    }

    pub(super) fn try_todo_reopen(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        ids: &dyn IdGen,
        scope: &AgentScope,
        args: &TodoReopenArgs,
    ) -> Result<Tried, AppError> {
        let Some(todo) = for_agent(tx, scope, &args.id)? else {
            return Ok(Tried::Refused(ToolError::not_found()));
        };
        if todo.done_at.is_none() {
            return Ok(Tried::Same(todo_json(&todo)));
        }
        let open = self.set_done_tx(tx, moment, ids, &todo.id, false)?;
        let mut result = todo_json(&open);
        result["before"] = json!({"done_at": todo.done_at});
        Ok(Tried::made(Made::new("todo", open.id, open.title, result)))
    }

    /// The todo is done again, at the time it was done.
    pub(super) fn undo_todo_reopen(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        ids: &dyn IdGen,
        row: &ActivityRow,
    ) -> Result<(), AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let todo = as_left(tx, &row.item_id, &result)?;
        self.set_done_tx(tx, moment, ids, &todo.id, true)?;
        let done_at = result["before"]["done_at"].as_i64();
        todos::set_done(tx, &todo.id, done_at.or(Some(moment.now_ms)), moment.now_ms)?;
        Ok(())
    }

    /// Both Spaces are ones the agent may see. The repeat of an open todo goes along, as when the person moves it.
    pub(super) fn try_todo_move(
        tx: &Transaction<'_>,
        moment: &Moment,
        scope: &AgentScope,
        args: &TodoMoveArgs,
    ) -> Result<Tried, AppError> {
        let Some(todo) = for_agent(tx, scope, &args.id)? else {
            return Ok(Tried::Refused(ToolError::not_found()));
        };
        if !scope.sees(&args.space_id) {
            return Ok(Tried::Refused(ToolError::not_found()));
        }
        if todo.updated_at != args.if_updated_at {
            return Ok(Tried::Refused(ToolError::conflict(
                "The todo changed since you read it. Read it again (todo_read) and retry with its new updated_at.",
            )));
        }
        if todo.space_id == args.space_id {
            return Ok(Tried::Same(todo_json(&todo)));
        }
        let repeat_too = leads_series(tx, &todo)?;
        let moved = move_todo_tx(tx, moment, &todo, &args.space_id, None)?;
        let mut result = todo_json(&moved);
        result["before"] = json!({
            "space_id": todo.space_id,
            "position": todo.position,
            "repeat_too": repeat_too,
        });
        Ok(Tried::made(Made::new(
            "todo",
            moved.id,
            moved.title,
            result,
        )))
    }

    pub(super) fn undo_todo_move(
        tx: &Transaction<'_>,
        moment: &Moment,
        row: &ActivityRow,
    ) -> Result<(), AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let todo = as_left(tx, &row.item_id, &result)?;
        let (Some(space_id), position) = (
            result["before"]["space_id"].as_str(),
            result["before"]["position"].as_i64(),
        ) else {
            return Err(AppError::Storage);
        };
        let repeat_too = result["before"]["repeat_too"].as_bool() == Some(true);
        let leads = leads_series(tx, &todo)?;
        match move_todo_tx(tx, moment, &todo, space_id, position) {
            // The repeat was in this Space before the agent moved the todo here, so it stays.
            Ok(_) if leads && !repeat_too => {
                if let Some(series_id) = &todo.series_id {
                    series::set_space(tx, series_id, &todo.space_id, moment.now_ms)?;
                }
                Ok(())
            }
            Ok(_) => Ok(()),
            // Its old Space is archived or gone: it stays where it is, and Undo says so.
            Err(AppError::NotFound {
                entity: Entity::Space,
            }) => Err(changed()),
            Err(error) => Err(error),
        }
    }
}
