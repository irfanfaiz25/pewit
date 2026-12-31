//! Todos: create, edit, complete, delete and undo, reorder, views and counts, and quick add.

use super::series as series_rules;
use rusqlite::Transaction;

use super::{IdGen, Moment, Services, todo_reminders};
use crate::domain::civil::{format_date, format_hm, parse_date};
use crate::domain::dates::parse_quick_add;
use crate::domain::error::{AppError, Entity, Field, Reason};
use std::collections::BTreeMap;

use crate::domain::model::{
    NewTaskLine, NewTodo, ParsedTodo, PastePreview, PastedLine, SeriesRule, Todo, TodoBulk,
    TodoCounts, TodoFlags, TodoPatch, TodoQuery, TodoSort, TodoStep,
};
use crate::domain::ordering::{MovePlan, STEP, plan_move, position_between};
use crate::domain::paste::{self, MAX_PASTE_LINES};
use crate::domain::postpone::{Postpone, postponed_to};
use crate::domain::validation;
use crate::store::{series, settings, spaces, steps, todos as store};

pub(super) fn existing(conn: &rusqlite::Connection, id: &str) -> Result<Todo, AppError> {
    store::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Todo))
}

/// Normalises the due date and time of a request; a time needs a date.
fn due_from(
    date: Option<&str>,
    time: Option<&str>,
) -> Result<(Option<String>, Option<String>), AppError> {
    match (date, time) {
        (Some(date), time) => validation::due(date, time).map(|(date, time)| (Some(date), time)),
        (None, None) => Ok((None, None)),
        (None, Some(_)) => Err(AppError::invalid(Field::Due, Reason::Invalid)),
    }
}

impl Services {
    pub fn todos_list(&self, query: &TodoQuery) -> Result<Vec<Todo>, AppError> {
        self.read(|conn, moment| {
            Ok(store::list(
                conn,
                query.space_id.as_deref(),
                query.view,
                query.include_done,
                &moment.today(),
            )?)
        })
    }

    pub fn todos_counts(&self, space_id: Option<&str>) -> Result<TodoCounts, AppError> {
        self.read(|conn, moment| Ok(store::counts(conn, space_id, &moment.today())?))
    }

    /// What a quick-add line would become, without saving anything (for a live preview).
    pub fn todos_parse(&self, text: &str) -> Result<ParsedTodo, AppError> {
        self.read(|conn, moment| {
            let parsed = parse_quick_add(text, moment.local_minute());
            Ok(ParsedTodo {
                remind: todo_reminders::enabled(conn)?,
                title: parsed.title,
                due_date: parsed.date.map(format_date),
                due_time: parsed.time.map(format_hm),
                repeat_days: parsed.repeat_days,
            })
        })
    }

    /// What a pasted text would become (smart paste): its list lines with the due each one
    /// names, or no lines when it is not a list, so the paste goes in as one line as before.
    pub fn todos_parse_paste(&self, text: &str) -> Result<PastePreview, AppError> {
        let split = paste::split_paste(text);
        self.read(|conn, moment| {
            let lines = if paste::is_list(&split) {
                split
                    .lines
                    .iter()
                    .map(|line| {
                        let parsed = parse_quick_add(&line.text, moment.local_minute());
                        PastedLine {
                            text: line.text.clone(),
                            title: parsed.title,
                            due_date: parsed.date.map(format_date),
                            due_time: parsed.time.map(format_hm),
                            step: line.step,
                            done: line.done,
                        }
                    })
                    .collect()
            } else {
                Vec::new()
            };
            Ok(PastePreview {
                lines,
                truncated: split.truncated,
                remind: todo_reminders::enabled(conn)?,
            })
        })
    }

    /// Makes several tasks at once, with their steps, in one transaction (so one undo removes
    /// them all). Each line is read like quick add; `remind` is the choice for tasks with a time,
    /// `None` follows the setting. They go to the end of the Space in the order given.
    pub fn todos_create_many(
        &self,
        space_id: &str,
        tasks: Vec<NewTaskLine>,
        remind: Option<bool>,
    ) -> Result<Vec<Todo>, AppError> {
        if tasks.is_empty() {
            return Err(AppError::invalid(Field::Title, Reason::Empty));
        }
        if tasks.len() > MAX_PASTE_LINES
            || tasks.iter().any(|task| task.steps.len() > MAX_PASTE_LINES)
        {
            return Err(AppError::invalid(Field::Position, Reason::TooLong));
        }
        self.write(|tx, moment, ids| {
            open_space(tx, space_id)?;
            let remind = match remind {
                Some(choice) => choice,
                None => todo_reminders::enabled(tx)?,
            };
            // Everything is checked before the first insert, so a bad line saves nothing.
            let mut planned = Vec::with_capacity(tasks.len());
            for task in &tasks {
                let parsed = parse_quick_add(&task.text, moment.local_minute());
                let title = validation::todo_title(&parsed.title)?;
                let steps = task
                    .steps
                    .iter()
                    .map(|step| validation::step_title(step))
                    .collect::<Result<Vec<_>, _>>()?;
                let due = (parsed.date.map(format_date), parsed.time.map(format_hm));
                planned.push((title, due, steps));
            }

            let mut last = store::max_position(tx, space_id)?;
            let mut made = Vec::with_capacity(planned.len());
            for (title, (due_date, due_time), step_titles) in planned {
                let position = position_between(last, None).unwrap_or(STEP);
                last = Some(position);
                let todo = Todo {
                    id: ids.new_id(),
                    space_id: space_id.to_owned(),
                    title,
                    notes: String::new(),
                    done_at: None,
                    due_date,
                    due_time,
                    up_next: false,
                    blocked: false,
                    starred: false,
                    series_id: None,
                    position,
                    created_at: moment.now_ms,
                    updated_at: moment.now_ms,
                };
                store::insert(tx, &todo)?;
                for (index, title) in step_titles.into_iter().enumerate() {
                    steps::insert(
                        tx,
                        &TodoStep {
                            id: ids.new_id(),
                            todo_id: todo.id.clone(),
                            title,
                            done_at: None,
                            position: STEP * (index as i64 + 1),
                            created_at: moment.now_ms,
                            updated_at: moment.now_ms,
                        },
                    )?;
                }
                if remind {
                    todo_reminders::sync(tx, moment, ids, self.clock.zone(), &todo, None, true)?;
                }
                made.push(todo);
            }
            Ok(made)
        })
    }

    /// Creates a todo without a reminder; quick add decides about the reminder itself.
    pub fn todos_create(&self, new: NewTodo) -> Result<Todo, AppError> {
        self.create_todo(new, false)
    }

    fn create_todo(&self, new: NewTodo, remind: bool) -> Result<Todo, AppError> {
        self.write(|tx, moment, ids| self.create_todo_tx(tx, moment, ids, &new, remind))
    }

    /// `todos_create` inside a transaction the caller holds (an agent's write and its log entry are one transaction).
    pub(super) fn create_todo_tx(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        ids: &dyn IdGen,
        new: &NewTodo,
        remind: bool,
    ) -> Result<Todo, AppError> {
        let title = validation::todo_title(&new.title)?;
        let notes = new
            .notes
            .as_deref()
            .map(validation::todo_notes)
            .transpose()?
            .unwrap_or_default();
        let (due_date, due_time) = due_from(new.due_date.as_deref(), new.due_time.as_deref())?;
        {
            spaces::get(tx, &new.space_id)?.ok_or_else(|| AppError::not_found(Entity::Space))?;
            let position =
                position_between(store::max_position(tx, &new.space_id)?, None).unwrap_or(STEP);
            let todo = Todo {
                id: ids.new_id(),
                space_id: new.space_id.clone(),
                title,
                notes,
                done_at: None,
                due_date,
                due_time,
                up_next: false,
                blocked: false,
                starred: false,
                series_id: None,
                position,
                created_at: moment.now_ms,
                updated_at: moment.now_ms,
            };
            store::insert(tx, &todo)?;
            if remind {
                todo_reminders::sync(tx, moment, ids, self.clock.zone(), &todo, None, true)?;
            }
            Ok(todo)
        }
    }

    /// "call vendor tomorrow 9am": the words become the title, the date and time become the due.
    /// Whether a todo's time makes a reminder by default ("Remind me at a todo's time").
    pub fn todo_time_reminder_get(&self) -> Result<bool, AppError> {
        self.read(|conn, _| todo_reminders::enabled(conn))
    }

    pub fn todo_time_reminder_set(&self, enabled: bool) -> Result<(), AppError> {
        self.settings_set(
            todo_reminders::SETTING,
            if enabled { "true" } else { "false" },
        )
    }

    /// `remind` is the choice made on the preview bell; `None` follows the setting
    /// "Remind me at a todo's time".
    pub fn todos_quick_add(
        &self,
        space_id: &str,
        text: &str,
        remind: Option<bool>,
    ) -> Result<Todo, AppError> {
        let parsed = self.todos_parse(text)?;
        let remind = match remind {
            Some(choice) => choice,
            None => self.read(|conn, _| todo_reminders::enabled(conn))?,
        };
        let start = parsed.due_date.clone();
        let todo = self.create_todo(
            NewTodo {
                space_id: space_id.to_owned(),
                title: parsed.title,
                notes: None,
                due_date: parsed.due_date,
                due_time: parsed.due_time,
            },
            remind,
        )?;
        // "every monday": the todo is the first occurrence of a weekly series (D-072).
        match (parsed.repeat_days, start) {
            (Some(days), Some(start)) => self.todos_set_repeat(
                &todo.id,
                Some(SeriesRule::Weekly {
                    days,
                    start,
                    end: None,
                }),
            ),
            _ => Ok(todo),
        }
    }

    pub fn todos_update(&self, id: &str, patch: TodoPatch) -> Result<Todo, AppError> {
        self.write(|tx, moment, ids| self.update_todo_tx(tx, moment, ids, id, &patch, None))
    }

    /// `todos_update` inside a transaction the caller holds, with the star as well (an agent's `todo_update`, D-136).
    /// The values are checked before the first change.
    pub(super) fn update_todo_tx(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        ids: &dyn IdGen,
        id: &str,
        patch: &TodoPatch,
        starred: Option<bool>,
    ) -> Result<Todo, AppError> {
        let title = patch
            .title
            .as_deref()
            .map(validation::todo_title)
            .transpose()?;
        let notes = patch
            .notes
            .as_deref()
            .map(validation::todo_notes)
            .transpose()?;
        let mut todo = existing(tx, id)?;
        let before = todo_reminders::due_pair(&todo);
        if let Some(title) = title {
            todo.title = title;
        }
        if let Some(notes) = notes {
            todo.notes = notes;
        }
        if patch.clear_due {
            todo.due_date = None;
            todo.due_time = None;
        } else if patch.due_date.is_some() {
            let (date, time) = due_from(patch.due_date.as_deref(), patch.due_time.as_deref())?;
            todo.due_date = date;
            todo.due_time = time;
        } else if patch.due_time.is_some() {
            // A new time for the date the todo already has.
            let (date, time) = due_from(todo.due_date.as_deref(), patch.due_time.as_deref())?;
            todo.due_date = date;
            todo.due_time = time;
        }
        todo.updated_at = moment.now_ms;
        store::update_fields(tx, &todo)?;
        if let Some(starred) = starred.filter(|starred| *starred != todo.starred) {
            todo.starred = starred;
            store::set_flags(tx, &todo)?;
        }
        // A new time makes a reminder when the setting is on; an existing one follows the todo.
        let create = todo_reminders::due_pair(&todo) != before && todo_reminders::enabled(tx)?;
        todo_reminders::sync(tx, moment, ids, self.clock.zone(), &todo, before, create)?;
        Ok(todo)
    }

    /// Moves a todo's due date to `date`, keeping its time; an existing time reminder follows it.
    fn move_due(
        &self,
        tx: &rusqlite::Transaction<'_>,
        moment: &super::Moment,
        ids: &dyn super::IdGen,
        id: &str,
        date: &str,
    ) -> Result<Todo, AppError> {
        let mut todo = existing(tx, id)?;
        let before = todo_reminders::due_pair(&todo);
        todo.due_date = Some(date.to_owned());
        todo.updated_at = moment.now_ms;
        store::update_fields(tx, &todo)?;
        todo_reminders::sync(tx, moment, ids, self.clock.zone(), &todo, before, false)?;
        Ok(todo)
    }

    /// "Today", "tomorrow" or "next week" for one todo, counted from today (not from its old date).
    pub fn todos_postpone(&self, id: &str, preset: Postpone) -> Result<Todo, AppError> {
        self.write(|tx, moment, ids| {
            let today = parse_date(&moment.today())
                .ok_or_else(|| AppError::invalid(Field::Due, Reason::Invalid))?;
            let target = postponed_to(today, preset)
                .ok_or_else(|| AppError::invalid(Field::Due, Reason::Invalid))?;
            self.move_due(tx, moment, ids, id, &format_date(target))
        })
    }

    /// Moves every open todo that is overdue (of one Space, or of all) to today. Returns the todos
    /// that moved, so the UI can say how many.
    pub fn todos_carry_over(&self, space_id: Option<&str>) -> Result<Vec<Todo>, AppError> {
        self.write(|tx, moment, ids| {
            let today = moment.today();
            store::overdue_ids(tx, space_id, &today)?
                .iter()
                .map(|id| self.move_due(tx, moment, ids, id, &today))
                .collect()
        })
    }

    /// Sets the "up next" and "blocked" flags the check-in reads, and the star; a flag left out
    /// stays as it is.
    pub fn todos_set_flags(&self, id: &str, flags: TodoFlags) -> Result<Todo, AppError> {
        self.write(|tx, moment, _| {
            let mut todo = existing(tx, id)?;
            todo.up_next = flags.up_next.unwrap_or(todo.up_next);
            todo.blocked = flags.blocked.unwrap_or(todo.blocked);
            todo.starred = flags.starred.unwrap_or(todo.starred);
            todo.updated_at = moment.now_ms;
            store::set_flags(tx, &todo)?;
            Ok(todo)
        })
    }

    /// Completing twice keeps the first completion time; reopening clears it. An occurrence of a
    /// repeat series makes the next one when completed, and takes it back when reopened (D-072).
    pub fn todos_set_done(&self, id: &str, done: bool) -> Result<Todo, AppError> {
        self.write(|tx, moment, ids| self.set_done_tx(tx, moment, ids, id, done))
    }

    /// `todos_set_done` inside a transaction the caller holds.
    pub(super) fn set_done_tx(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        ids: &dyn IdGen,
        id: &str,
        done: bool,
    ) -> Result<Todo, AppError> {
        let zone = self.clock.zone();
        {
            let mut todo = existing(tx, id)?;
            if done == todo.done_at.is_some() {
                return Ok(todo);
            }
            let was_done_at = todo.done_at;
            todo.done_at = done.then_some(moment.now_ms);
            todo.updated_at = moment.now_ms;
            store::set_done(tx, id, todo.done_at, moment.now_ms)?;
            match was_done_at {
                None => {
                    series_rules::advance(tx, moment, ids, zone, &todo)?;
                }
                Some(at) => series_rules::retract(tx, moment.now_ms, &todo, at)?,
            }
            Ok(todo)
        }
    }

    /// Soft delete: the todo disappears from lists and search, and can be brought back with
    /// `todos_restore` for 30 days.
    /// The open occurrence of a repeat series takes its series along (D-072).
    pub fn todos_delete(&self, id: &str) -> Result<Todo, AppError> {
        self.write(|tx, moment, _| delete_todo_tx(tx, moment, id))
    }

    pub fn todos_restore(&self, id: &str) -> Result<Todo, AppError> {
        self.write(|tx, moment, _| {
            let todo =
                store::get_deleted(tx, id)?.ok_or_else(|| AppError::not_found(Entity::Todo))?;
            store::set_deleted(tx, id, None, moment.now_ms)?;
            series_rules::follow_delete(tx, &todo, None, moment.now_ms)?;
            existing(tx, id)
        })
    }

    /// Puts the todo right after `after` (or first) among the todos of its Space.
    pub fn todos_move(&self, id: &str, after: Option<&str>) -> Result<Todo, AppError> {
        self.write(|tx, moment, _| {
            let todo = existing(tx, id)?;
            place_after(tx, moment.now_ms, &todo.space_id, id, after)?;
            existing(tx, id)
        })
    }

    /// A copy right under the original: title, notes, due, star and the open steps. Not its done
    /// state, reminders, flags or repeat series; the copy is a new todo of its own.
    pub fn todos_duplicate(&self, id: &str) -> Result<Todo, AppError> {
        self.write(|tx, moment, ids| {
            let original = existing(tx, id)?;
            let copy = Todo {
                id: ids.new_id(),
                done_at: None,
                up_next: false,
                blocked: false,
                series_id: None,
                position: position_between(store::max_position(tx, &original.space_id)?, None)
                    .unwrap_or(STEP),
                created_at: moment.now_ms,
                updated_at: moment.now_ms,
                ..original.clone()
            };
            store::insert(tx, &copy)?;
            for step in steps::list_of(tx, &original.id)?
                .into_iter()
                .filter(|step| step.done_at.is_none())
            {
                steps::insert(
                    tx,
                    &TodoStep {
                        id: ids.new_id(),
                        todo_id: copy.id.clone(),
                        created_at: moment.now_ms,
                        updated_at: moment.now_ms,
                        ..step
                    },
                )?;
            }
            place_after(
                tx,
                moment.now_ms,
                &copy.space_id,
                &copy.id,
                Some(&original.id),
            )?;
            existing(tx, &copy.id)
        })
    }

    /// One change to many todos, in one transaction (so one undo). Returns the todos it changed,
    /// as they were before, which is what the undo needs.
    pub fn todos_bulk(&self, action: TodoBulk) -> Result<Vec<Todo>, AppError> {
        let action = validation::bulk(action)?;
        let zone = self.clock.zone();
        self.write(|tx, moment, ids_made| {
            let now = moment.now_ms;
            let live = |id: &str| store::get(tx, id);
            let mut before = Vec::new();
            match &action {
                TodoBulk::SetDone { ids, done } => {
                    for todo in ids.iter().filter_map(|id| live(id).transpose()) {
                        let todo = todo?;
                        if *done != todo.done_at.is_some() {
                            store::set_done(tx, &todo.id, done.then_some(now), now)?;
                            match todo.done_at {
                                None => {
                                    let done_now = Todo {
                                        done_at: Some(now),
                                        ..todo.clone()
                                    };
                                    series_rules::advance(tx, moment, ids_made, zone, &done_now)?;
                                }
                                Some(at) => series_rules::retract(tx, now, &todo, at)?,
                            }
                            before.push(todo);
                        }
                    }
                }
                TodoBulk::SetStarred { ids, starred } => {
                    for todo in ids.iter().filter_map(|id| live(id).transpose()) {
                        let todo = todo?;
                        if *starred != todo.starred {
                            store::set_flags(
                                tx,
                                &Todo {
                                    starred: *starred,
                                    updated_at: now,
                                    ..todo.clone()
                                },
                            )?;
                            before.push(todo);
                        }
                    }
                }
                TodoBulk::Delete { ids } => {
                    for todo in ids.iter().filter_map(|id| live(id).transpose()) {
                        let todo = todo?;
                        store::set_deleted(tx, &todo.id, Some(now), now)?;
                        series_rules::follow_delete(tx, &todo, Some(now), now)?;
                        before.push(todo);
                    }
                }
                TodoBulk::Restore { ids } => {
                    for id in ids {
                        if let Some(todo) = store::get_deleted(tx, id)? {
                            store::set_deleted(tx, id, None, now)?;
                            series_rules::follow_delete(tx, &todo, None, now)?;
                            before.push(todo);
                        }
                    }
                }
                TodoBulk::Move { ids, space_id } => {
                    open_space(tx, space_id)?;
                    let mut position = store::max_position(tx, space_id)?.unwrap_or(0);
                    for todo in ids.iter().filter_map(|id| live(id).transpose()) {
                        let todo = todo?;
                        if &todo.space_id == space_id {
                            continue;
                        }
                        position += STEP;
                        move_to_space(tx, &todo, space_id, position, now)?;
                        before.push(todo);
                    }
                }
                TodoBulk::Place { places } => {
                    for place in places {
                        let Some(todo) = live(&place.id)? else {
                            continue;
                        };
                        spaces::get(tx, &place.space_id)?
                            .ok_or_else(|| AppError::not_found(Entity::Space))?;
                        move_to_space(tx, &todo, &place.space_id, place.position, now)?;
                        before.push(todo);
                    }
                }
            }
            Ok(before)
        })
    }

    /// The sort chosen for each Space and view (key `<space id>/<view>`).
    pub fn todos_sorts_get(&self) -> Result<BTreeMap<String, TodoSort>, AppError> {
        self.read(|conn, _| read_sorts(conn))
    }

    /// Remembers the sort of one Space and view. Every choice is kept, the default one too: the UI owns
    /// which order a view starts with (D-148), and a later change of it must not undo a choice.
    pub fn todos_sort_set(&self, key: &str, sort: TodoSort) -> Result<(), AppError> {
        let key = validation::sort_key(key)?;
        self.write(|tx, _, _| {
            let mut sorts = read_sorts(tx)?;
            sorts.insert(key, sort);
            while sorts.len() > MAX_SORTS {
                // Keys are ordered; dropping the first keeps the map small, which is all that
                // matters (an old Space loses its sort, nothing else).
                let Some(first) = sorts.keys().next().cloned() else {
                    break;
                };
                sorts.remove(&first);
            }
            let json = serde_json::to_string(&sorts).map_err(AppError::storage)?;
            Ok(settings::set(tx, SORTS_SETTING, &json)?)
        })
    }
}

impl Services {
    /// The list views whose completed todos are hidden (none by default).
    pub fn todos_done_hidden_get(&self) -> Result<Vec<String>, AppError> {
        self.read(|conn, _| Ok(read_done_hidden(conn)?.into_iter().collect()))
    }

    /// Hides or shows the completed todos of one list view.
    pub fn todos_done_hidden_set(&self, view: &str, hidden: bool) -> Result<(), AppError> {
        let view = validation::done_hideable_view(view)?;
        self.write(|tx, _, _| {
            let mut views = read_done_hidden(tx)?;
            if hidden {
                views.insert(view.to_owned());
            } else {
                views.remove(view);
            }
            let json = serde_json::to_string(&views).map_err(AppError::storage)?;
            Ok(settings::set(tx, DONE_HIDDEN_SETTING, &json)?)
        })
    }
}

/// The `settings` key of the views that hide their completed todos.
pub(crate) const DONE_HIDDEN_SETTING: &str = "todo_done_hidden";

/// The views that hide completed todos; an unknown view or a damaged value is dropped.
fn read_done_hidden(
    conn: &rusqlite::Connection,
) -> Result<std::collections::BTreeSet<String>, AppError> {
    let stored: Vec<String> = settings::get(conn, DONE_HIDDEN_SETTING)?
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default();
    Ok(stored
        .into_iter()
        .filter(|view| validation::done_hideable_view(view).is_ok())
        .collect())
}

/// The `settings` key of the remembered sorts.
pub(crate) const SORTS_SETTING: &str = "todo_sorts";
/// The most Space-and-view pairs whose sort is remembered.
const MAX_SORTS: usize = 500;

/// The remembered sorts; a value that does not parse (an older or damaged one) counts as none.
fn read_sorts(conn: &rusqlite::Connection) -> Result<BTreeMap<String, TodoSort>, AppError> {
    Ok(settings::get(conn, SORTS_SETTING)?
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default())
}

/// A Space todos may be moved into: it exists and is not archived.
fn open_space(conn: &rusqlite::Connection, id: &str) -> Result<(), AppError> {
    match spaces::get(conn, id)? {
        Some(space) if !space.archived => Ok(()),
        _ => Err(AppError::not_found(Entity::Space)),
    }
}

/// Whether moving this todo takes its repeat series along: only an open occurrence does, and only from the Space the
/// series is in. A done one is history, and a series that lives elsewhere is not its to move (D-211).
pub(super) fn leads_series(conn: &rusqlite::Connection, todo: &Todo) -> Result<bool, AppError> {
    let Some(series_id) = &todo.series_id else {
        return Ok(false);
    };
    Ok(todo.done_at.is_none()
        && series::get(conn, series_id)?.is_some_and(|series| series.space_id == todo.space_id))
}

/// Moves a todo into a Space at `position`. The series it leads goes along, so the next occurrence
/// lands there too. Steps and reminders point at the todo and follow by themselves.
fn move_to_space(
    conn: &rusqlite::Connection,
    todo: &Todo,
    space_id: &str,
    position: i64,
    now: i64,
) -> Result<(), AppError> {
    let leads = leads_series(conn, todo)?;
    store::set_space(conn, &todo.id, space_id, position, now)?;
    if let Some(series_id) = todo.series_id.as_ref().filter(|_| leads) {
        series::set_space(conn, series_id, space_id, now)?;
    }
    Ok(())
}

/// Moves one todo to a Space inside a transaction the caller holds: to its end, or to `position`.
pub(super) fn move_todo_tx(
    tx: &Transaction<'_>,
    moment: &Moment,
    todo: &Todo,
    space_id: &str,
    position: Option<i64>,
) -> Result<Todo, AppError> {
    open_space(tx, space_id)?;
    let position = match position {
        Some(position) => position,
        None => store::max_position(tx, space_id)?.unwrap_or(0) + STEP,
    };
    move_to_space(tx, todo, space_id, position, moment.now_ms)?;
    existing(tx, &todo.id)
}

/// Puts `id` right after `after` (or first) among the todos of `space_id`, renumbering when the
/// gap is used up.
pub(super) fn place_after(
    conn: &rusqlite::Connection,
    now: i64,
    space_id: &str,
    id: &str,
    after: Option<&str>,
) -> Result<(), AppError> {
    let plan = plan_move(&store::positions_in_space(conn, space_id)?, id, after)
        .ok_or_else(|| AppError::invalid(Field::Position, Reason::Invalid))?;
    match plan {
        MovePlan::Set(position) => store::set_position(conn, id, position, now)?,
        MovePlan::Renumber(all) => {
            for (todo_id, position) in all {
                store::set_position(conn, &todo_id, position, now)?;
            }
        }
    }
    Ok(())
}

/// `todos_delete` inside a transaction the caller holds.
pub(super) fn delete_todo_tx(
    tx: &Transaction<'_>,
    moment: &Moment,
    id: &str,
) -> Result<Todo, AppError> {
    let todo = existing(tx, id)?;
    store::set_deleted(tx, id, Some(moment.now_ms), moment.now_ms)?;
    series_rules::follow_delete(tx, &todo, Some(moment.now_ms), moment.now_ms)?;
    Ok(todo)
}

#[cfg(test)]
mod tests {
    use crate::domain::civil::{days, hours, minutes};

    use super::*;
    use crate::domain::model::{NewSpace, TodoPlace, TodoView};
    use crate::services::testing::fixture;

    /// A fresh service with one Space, "id-1".
    fn with_space() -> (
        Services,
        std::sync::Arc<crate::domain::clock::testing::FixedClock>,
        String,
    ) {
        let (services, clock) = fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap();
        (services, clock, space.id)
    }

    fn new(space_id: &str, title: &str) -> NewTodo {
        NewTodo {
            space_id: space_id.into(),
            title: title.into(),
            notes: None,
            due_date: None,
            due_time: None,
        }
    }

    fn due(space_id: &str, title: &str, date: &str, time: Option<&str>) -> NewTodo {
        NewTodo {
            due_date: Some(date.into()),
            due_time: time.map(str::to_owned),
            ..new(space_id, title)
        }
    }

    fn query(view: TodoView, include_done: bool) -> TodoQuery {
        TodoQuery {
            space_id: None,
            view,
            include_done,
        }
    }

    fn titles(todos: &[Todo]) -> Vec<&str> {
        todos.iter().map(|todo| todo.title.as_str()).collect()
    }

    fn reminders_of(services: &Services) -> Vec<crate::domain::model::Reminder> {
        services.reminders_list(None).unwrap()
    }

    #[test]
    fn quick_add_with_a_time_makes_a_reminder_for_the_todo() {
        let (services, _, space) = with_space();
        let todo = services
            .todos_quick_add(&space, "call vendor tomorrow 9am", None)
            .unwrap();
        let reminders = reminders_of(&services);
        assert_eq!(reminders.len(), 1);
        assert_eq!(reminders[0].target.as_ref().unwrap().id, todo.id);
        assert_eq!(
            (reminders[0].date.as_str(), reminders[0].time.as_str()),
            ("2026-12-17", "09:00")
        );
    }

    #[test]
    fn the_bell_and_the_setting_can_turn_the_reminder_off() {
        let (services, _, space) = with_space();
        services
            .todos_quick_add(&space, "a tomorrow 9am", Some(false))
            .unwrap();
        assert!(reminders_of(&services).is_empty(), "the bell was off");

        services
            .settings_set(todo_reminders::SETTING, "false")
            .unwrap();
        services
            .todos_quick_add(&space, "b tomorrow 9am", None)
            .unwrap();
        assert!(reminders_of(&services).is_empty(), "the setting is off");
        services
            .todos_quick_add(&space, "c tomorrow 9am", Some(true))
            .unwrap();
        assert_eq!(
            reminders_of(&services).len(),
            1,
            "the bell wins over the setting"
        );
    }

    #[test]
    fn a_todo_without_a_time_or_with_a_past_time_makes_no_reminder() {
        let (services, _, space) = with_space();
        services.todos_quick_add(&space, "plain", None).unwrap();
        services
            .todos_quick_add(&space, "dated tomorrow", None)
            .unwrap();
        // 08:00 today has passed (it is 10:00).
        let past = services
            .todos_create(due(&space, "past", "2026-12-16", Some("08:00")))
            .unwrap();
        assert!(reminders_of(&services).is_empty(), "{past:?}");
    }

    #[test]
    fn editing_the_time_moves_the_reminder_and_clearing_it_removes_it() {
        let (services, _, space) = with_space();
        let todo = services
            .todos_quick_add(&space, "call tomorrow 9am", None)
            .unwrap();
        services
            .todos_update(
                &todo.id,
                TodoPatch {
                    due_time: Some("14:30".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        let moved = reminders_of(&services);
        assert_eq!(moved.len(), 1);
        assert_eq!(moved[0].time, "14:30");

        services
            .todos_update(
                &todo.id,
                TodoPatch {
                    clear_due: true,
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        assert!(reminders_of(&services).is_empty());
    }

    #[test]
    fn giving_a_todo_a_time_later_makes_a_reminder_and_a_hand_made_one_is_left_alone() {
        let (services, _, space) = with_space();
        let todo = services.todos_quick_add(&space, "later", None).unwrap();
        services
            .todos_update(
                &todo.id,
                TodoPatch {
                    due_date: Some("2026-12-18".into()),
                    due_time: Some("10:00".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        assert_eq!(reminders_of(&services).len(), 1);

        // A reminder the user set for another moment is not Pewit's to move.
        let other = services.todos_create(new(&space, "manual")).unwrap();
        let manual = services
            .reminders_create(crate::domain::model::NewReminder {
                target: Some(crate::domain::model::ReminderTarget {
                    kind: crate::domain::model::TargetKind::Todo,
                    id: other.id.clone(),
                }),
                title: None,
                date: "2026-12-20".into(),
                time: "08:00".into(),
                repeat: crate::domain::model::RepeatKind::None,
                repeat_days: 0,
            })
            .unwrap();
        services
            .todos_update(
                &other.id,
                TodoPatch {
                    due_date: Some("2026-12-19".into()),
                    due_time: Some("09:00".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        let kept = reminders_of(&services)
            .into_iter()
            .find(|reminder| reminder.id == manual.id)
            .unwrap();
        assert_eq!(
            (kept.date.as_str(), kept.time.as_str()),
            ("2026-12-20", "08:00")
        );
    }

    #[test]
    fn completing_a_todo_silences_its_reminder_and_reopening_brings_it_back() {
        let (services, _, space) = with_space();
        let todo = services
            .todos_quick_add(&space, "call tomorrow 9am", None)
            .unwrap();
        services.todos_set_done(&todo.id, true).unwrap();
        assert!(reminders_of(&services).is_empty());
        services.todos_set_done(&todo.id, false).unwrap();
        assert_eq!(reminders_of(&services).len(), 1);
    }

    #[test]
    fn postponing_counts_from_today_keeps_the_time_and_moves_the_reminder() {
        let (services, _, space) = with_space();
        let todo = services
            .todos_quick_add(&space, "call tomorrow 9am", None)
            .unwrap();
        let moved = services
            .todos_postpone(&todo.id, Postpone::NextWeek)
            .unwrap();
        // Wednesday 16 Dec -> Monday 21 Dec, still at 09:00.
        assert_eq!(moved.due_date.as_deref(), Some("2026-12-21"));
        assert_eq!(moved.due_time.as_deref(), Some("09:00"));
        let reminders = reminders_of(&services);
        assert_eq!(reminders.len(), 1);
        assert_eq!(reminders[0].date, "2026-12-21");

        let plain = services.todos_create(new(&space, "no date")).unwrap();
        let tomorrow = services
            .todos_postpone(&plain.id, Postpone::Tomorrow)
            .unwrap();
        assert_eq!(tomorrow.due_date.as_deref(), Some("2026-12-17"));
        assert_eq!(tomorrow.due_time, None);
        assert_eq!(
            services.todos_postpone("ghost", Postpone::Tomorrow),
            Err(AppError::not_found(Entity::Todo))
        );
    }

    #[test]
    fn carry_over_moves_only_open_overdue_todos_of_the_asked_space_to_today() {
        let (services, _, space) = with_space();
        let other = services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap()
            .id;
        let late = services
            .todos_create(due(&space, "late", "2026-12-10", Some("08:00")))
            .unwrap();
        let done = services
            .todos_create(due(&space, "done", "2026-12-11", None))
            .unwrap();
        services.todos_set_done(&done.id, true).unwrap();
        let today = services
            .todos_create(due(&space, "today", "2026-12-16", None))
            .unwrap();
        let elsewhere = services
            .todos_create(due(&other, "elsewhere", "2026-12-01", None))
            .unwrap();
        assert_eq!(services.todos_counts(None).unwrap().overdue, 2);

        let moved = services.todos_carry_over(Some(&space)).unwrap();
        assert_eq!(moved.len(), 1);
        assert_eq!(moved[0].id, late.id);
        assert_eq!(moved[0].due_date.as_deref(), Some("2026-12-16"));
        assert_eq!(moved[0].due_time.as_deref(), Some("08:00"));
        let all = services.todos_list(&query(TodoView::All, true)).unwrap();
        let date_of = |id: &str| {
            all.iter()
                .find(|todo| todo.id == id)
                .and_then(|todo| todo.due_date.clone())
        };
        assert_eq!(
            date_of(&done.id).as_deref(),
            Some("2026-12-11"),
            "done stays"
        );
        assert_eq!(date_of(&today.id).as_deref(), Some("2026-12-16"));
        assert_eq!(
            date_of(&elsewhere.id).as_deref(),
            Some("2026-12-01"),
            "other Space"
        );

        assert_eq!(services.todos_carry_over(None).unwrap().len(), 1);
        assert!(
            services.todos_carry_over(None).unwrap().is_empty(),
            "nothing left"
        );
        assert_eq!(services.todos_counts(None).unwrap().overdue, 0);
    }

    #[test]
    fn a_new_todo_is_cleaned_and_added_at_the_end() {
        let (services, _, space) = with_space();
        let first = services.todos_create(new(&space, "  buy\n milk ")).unwrap();
        let second = services.todos_create(new(&space, "call vendor")).unwrap();
        assert_eq!(first.title, "buy milk");
        assert!(first.position < second.position);
        assert_eq!(first.done_at, None);
        let all = services.todos_list(&query(TodoView::All, false)).unwrap();
        assert_eq!(titles(&all), ["buy milk", "call vendor"]);
    }

    #[test]
    fn invalid_input_is_refused_and_nothing_is_saved() {
        let (services, _, space) = with_space();
        for (request, expected) in [
            (
                new(&space, "  "),
                AppError::invalid(Field::Title, Reason::Empty),
            ),
            (
                new(&space, &"x".repeat(501)),
                AppError::invalid(Field::Title, Reason::TooLong),
            ),
            (new("ghost", "x"), AppError::not_found(Entity::Space)),
            (
                due(&space, "x", "2026-02-30", None),
                AppError::invalid(Field::Due, Reason::Invalid),
            ),
            (
                due(&space, "x", "2026-12-17", Some("25:00")),
                AppError::invalid(Field::Due, Reason::Invalid),
            ),
            (
                NewTodo {
                    due_time: Some("09:00".into()),
                    ..new(&space, "x")
                },
                AppError::invalid(Field::Due, Reason::Invalid),
            ),
        ] {
            assert_eq!(services.todos_create(request), Err(expected));
        }
        assert!(
            services
                .todos_list(&query(TodoView::All, true))
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn a_due_date_and_time_are_stored_as_wall_clock_text() {
        let (services, _, space) = with_space();
        let todo = services
            .todos_create(due(&space, "x", "2026-12-17", Some("9:05")))
            .unwrap();
        assert_eq!(
            (todo.due_date.as_deref(), todo.due_time.as_deref()),
            (Some("2026-12-17"), Some("09:05"))
        );
    }

    #[test]
    fn update_changes_only_what_is_given() {
        let (services, clock, space) = with_space();
        let todo = services
            .todos_create(due(&space, "old", "2026-12-17", Some("09:00")))
            .unwrap();
        clock.advance(minutes(1));

        let renamed = services
            .todos_update(
                &todo.id,
                TodoPatch {
                    title: Some(" new ".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        assert_eq!(renamed.title, "new");
        assert_eq!(
            renamed.due_date.as_deref(),
            Some("2026-12-17"),
            "the due date is untouched"
        );
        assert!(renamed.updated_at > todo.updated_at);

        let noted = services
            .todos_update(
                &todo.id,
                TodoPatch {
                    notes: Some("line 1\nline 2".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        assert_eq!(noted.notes, "line 1\nline 2");
        assert_eq!(noted.title, "new");
    }

    #[test]
    fn the_due_date_can_be_changed_moved_in_time_and_cleared() {
        let (services, _, space) = with_space();
        let todo = services.todos_create(new(&space, "x")).unwrap();

        let dated = services
            .todos_update(
                &todo.id,
                TodoPatch {
                    due_date: Some("2026-12-20".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        assert_eq!(
            (dated.due_date.as_deref(), dated.due_time.as_deref()),
            (Some("2026-12-20"), None)
        );

        let timed = services
            .todos_update(
                &todo.id,
                TodoPatch {
                    due_time: Some("14:30".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        assert_eq!(
            (timed.due_date.as_deref(), timed.due_time.as_deref()),
            (Some("2026-12-20"), Some("14:30"))
        );

        let cleared = services
            .todos_update(
                &todo.id,
                TodoPatch {
                    clear_due: true,
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        assert_eq!((cleared.due_date, cleared.due_time), (None, None));

        // A time without any date is not a due.
        assert_eq!(
            services.todos_update(
                &todo.id,
                TodoPatch {
                    due_time: Some("14:30".into()),
                    ..TodoPatch::default()
                }
            ),
            Err(AppError::invalid(Field::Due, Reason::Invalid))
        );
    }

    #[test]
    fn a_failed_update_changes_nothing() {
        let (services, _, space) = with_space();
        let todo = services.todos_create(new(&space, "keep")).unwrap();
        let result = services.todos_update(
            &todo.id,
            TodoPatch {
                title: Some("changed".into()),
                due_date: Some("not a date".into()),
                ..TodoPatch::default()
            },
        );
        assert_eq!(result, Err(AppError::invalid(Field::Due, Reason::Invalid)));
        assert_eq!(
            services.todos_list(&query(TodoView::All, false)).unwrap()[0].title,
            "keep"
        );
        assert_eq!(
            services.todos_update("ghost", TodoPatch::default()),
            Err(AppError::not_found(Entity::Todo))
        );
    }

    #[test]
    fn completing_is_idempotent_and_reopening_clears_it() {
        let (services, clock, space) = with_space();
        let todo = services.todos_create(new(&space, "x")).unwrap();

        let done = services.todos_set_done(&todo.id, true).unwrap();
        let completed_at = done.done_at.expect("completed");
        clock.advance(hours(1));
        let again = services.todos_set_done(&todo.id, true).unwrap();
        assert_eq!(
            again.done_at,
            Some(completed_at),
            "the first completion time is kept"
        );

        let reopened = services.todos_set_done(&todo.id, false).unwrap();
        assert_eq!(reopened.done_at, None);
        assert_eq!(
            services.todos_set_done(&todo.id, false).unwrap().done_at,
            None
        );
    }

    #[test]
    fn done_todos_are_hidden_unless_asked_for_and_sort_last() {
        let (services, _, space) = with_space();
        let a = services.todos_create(new(&space, "a")).unwrap();
        services.todos_create(new(&space, "b")).unwrap();
        services.todos_set_done(&a.id, true).unwrap();

        assert_eq!(
            titles(&services.todos_list(&query(TodoView::All, false)).unwrap()),
            ["b"]
        );
        assert_eq!(
            titles(&services.todos_list(&query(TodoView::All, true)).unwrap()),
            ["b", "a"]
        );
    }

    #[test]
    fn delete_hides_the_todo_and_restore_brings_it_back_in_place() {
        let (services, _, space) = with_space();
        let a = services.todos_create(new(&space, "a")).unwrap();
        let b = services.todos_create(new(&space, "b")).unwrap();
        services.todos_create(new(&space, "c")).unwrap();

        let deleted = services.todos_delete(&b.id).unwrap();
        assert_eq!(deleted.title, "b");
        assert_eq!(
            titles(&services.todos_list(&query(TodoView::All, true)).unwrap()),
            ["a", "c"]
        );
        assert_eq!(services.todos_counts(None).unwrap().open, 2);
        assert_eq!(
            services.todos_delete(&b.id),
            Err(AppError::not_found(Entity::Todo)),
            "already gone"
        );
        assert_eq!(
            services.todos_set_done(&b.id, true),
            Err(AppError::not_found(Entity::Todo))
        );

        let restored = services.todos_restore(&b.id).unwrap();
        assert_eq!(restored.position, b.position);
        assert_eq!(
            titles(&services.todos_list(&query(TodoView::All, true)).unwrap()),
            ["a", "b", "c"]
        );
        assert_eq!(
            services.todos_restore(&a.id),
            Err(AppError::not_found(Entity::Todo)),
            "was never deleted"
        );
    }

    #[test]
    fn today_includes_overdue_and_excludes_later_and_undated() {
        let (services, _, space) = with_space();
        // Today is 2026-12-16.
        services
            .todos_create(due(&space, "overdue", "2026-12-10", None))
            .unwrap();
        services
            .todos_create(due(&space, "evening", "2026-12-16", Some("18:00")))
            .unwrap();
        services
            .todos_create(due(&space, "morning", "2026-12-16", Some("08:30")))
            .unwrap();
        services
            .todos_create(due(&space, "all day", "2026-12-16", None))
            .unwrap();
        services
            .todos_create(due(&space, "later", "2026-12-17", None))
            .unwrap();
        services.todos_create(new(&space, "someday")).unwrap();

        let today = services.todos_list(&query(TodoView::Today, false)).unwrap();
        assert_eq!(titles(&today), ["overdue", "morning", "evening", "all day"]);
        let upcoming = services
            .todos_list(&query(TodoView::Upcoming, false))
            .unwrap();
        assert_eq!(titles(&upcoming), ["later"]);
        let all = services.todos_list(&query(TodoView::All, false)).unwrap();
        assert_eq!(all.len(), 6);
    }

    #[test]
    fn the_views_follow_the_clock() {
        let (services, clock, space) = with_space();
        services
            .todos_create(due(&space, "tomorrow's", "2026-12-17", None))
            .unwrap();
        assert!(
            services
                .todos_list(&query(TodoView::Today, false))
                .unwrap()
                .is_empty()
        );
        clock.advance(days(1));
        assert_eq!(
            titles(&services.todos_list(&query(TodoView::Today, false)).unwrap()),
            ["tomorrow's"]
        );
    }

    #[test]
    fn counts_cover_today_upcoming_open_and_done() {
        let (services, _, space) = with_space();
        let other = services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap();
        let a = services
            .todos_create(due(&space, "a", "2026-12-16", None))
            .unwrap();
        services
            .todos_create(due(&space, "b", "2026-12-20", None))
            .unwrap();
        services.todos_create(new(&space, "c")).unwrap();
        services
            .todos_create(due(&other.id, "d", "2026-12-16", None))
            .unwrap();
        services.todos_set_done(&a.id, true).unwrap();

        let work = services.todos_counts(Some(&space)).unwrap();
        assert_eq!(
            (work.today, work.upcoming, work.open, work.done),
            (0, 1, 2, 1)
        );
        let everything = services.todos_counts(None).unwrap();
        assert_eq!(
            (
                everything.today,
                everything.upcoming,
                everything.open,
                everything.done
            ),
            (1, 1, 3, 1)
        );
        assert_eq!(
            services.todos_counts(Some("empty")).unwrap(),
            TodoCounts::default()
        );
    }

    #[test]
    fn a_list_can_be_limited_to_one_space() {
        let (services, _, space) = with_space();
        let other = services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap();
        services.todos_create(new(&space, "work thing")).unwrap();
        services.todos_create(new(&other.id, "home thing")).unwrap();
        let only_home = TodoQuery {
            space_id: Some(other.id),
            view: TodoView::All,
            include_done: false,
        };
        assert_eq!(
            titles(&services.todos_list(&only_home).unwrap()),
            ["home thing"]
        );
    }

    #[test]
    fn todos_can_be_reordered_with_positions_that_stay_ordered() {
        let (services, _, space) = with_space();
        let a = services.todos_create(new(&space, "a")).unwrap();
        let b = services.todos_create(new(&space, "b")).unwrap();
        let c = services.todos_create(new(&space, "c")).unwrap();

        services.todos_move(&c.id, None).unwrap();
        assert_eq!(
            titles(&services.todos_list(&query(TodoView::All, false)).unwrap()),
            ["c", "a", "b"]
        );
        services.todos_move(&c.id, Some(&a.id)).unwrap();
        assert_eq!(
            titles(&services.todos_list(&query(TodoView::All, false)).unwrap()),
            ["a", "c", "b"]
        );
        services.todos_move(&a.id, Some(&b.id)).unwrap();
        assert_eq!(
            titles(&services.todos_list(&query(TodoView::All, false)).unwrap()),
            ["c", "b", "a"]
        );
    }

    #[test]
    fn repeated_moves_to_the_same_spot_renumber_instead_of_failing() {
        let (services, _, space) = with_space();
        let anchor = services.todos_create(new(&space, "anchor")).unwrap();
        let rest: Vec<Todo> = (0..14)
            .map(|i| {
                services
                    .todos_create(new(&space, &format!("t{i}")))
                    .unwrap()
            })
            .collect();
        for todo in &rest {
            services.todos_move(&todo.id, Some(&anchor.id)).unwrap();
        }
        let all = services.todos_list(&query(TodoView::All, false)).unwrap();
        assert_eq!(all.len(), 15);
        assert_eq!(
            (all[0].title.as_str(), all[1].title.as_str()),
            ("anchor", "t13")
        );
        assert!(
            all.windows(2)
                .all(|pair| pair[0].position < pair[1].position)
        );
    }

    #[test]
    fn nonsense_moves_are_refused() {
        let (services, _, space) = with_space();
        let other = services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap();
        let a = services.todos_create(new(&space, "a")).unwrap();
        let elsewhere = services.todos_create(new(&other.id, "elsewhere")).unwrap();
        let bad = Err(AppError::invalid(Field::Position, Reason::Invalid));
        assert_eq!(
            services.todos_move(&a.id, Some(&elsewhere.id)),
            bad,
            "another Space's todo is no anchor"
        );
        assert_eq!(services.todos_move(&a.id, Some("ghost")), bad);
        assert_eq!(services.todos_move(&a.id, Some(&a.id)), bad);
        assert_eq!(
            services.todos_move("ghost", None),
            Err(AppError::not_found(Entity::Todo))
        );
    }

    #[test]
    fn quick_add_every_monday_makes_a_weekly_series() {
        let (services, _, space) = with_space();
        let preview = services.todos_parse("report every monday 9am").unwrap();
        assert_eq!(preview.repeat_days, Some(1));
        let todo = services
            .todos_quick_add(&space, "report every monday 9am", None)
            .unwrap();
        assert_eq!(todo.title, "report");
        assert_eq!(todo.due_date.as_deref(), Some("2026-12-21"));
        let series = services
            .series_get(todo.series_id.as_deref().unwrap())
            .unwrap();
        assert_eq!(
            series.rule,
            SeriesRule::Weekly {
                days: 1,
                start: "2026-12-21".into(),
                end: None
            }
        );
        assert_eq!(series.due_time.as_deref(), Some("09:00"));
    }

    #[test]
    fn the_preview_shows_what_quick_add_would_do_and_saves_nothing() {
        let (services, _, space) = with_space();
        let preview = services.todos_parse("call vendor tomorrow 9am").unwrap();
        assert_eq!(
            preview,
            ParsedTodo {
                title: "call vendor".into(),
                due_date: Some("2026-12-17".into()),
                due_time: Some("09:00".into()),
                remind: true,
                repeat_days: None,
            }
        );
        assert!(
            services
                .todos_list(&query(TodoView::All, true))
                .unwrap()
                .is_empty()
        );
        let _ = space;
    }

    fn task(text: &str, steps: &[&str]) -> NewTaskLine {
        NewTaskLine {
            text: text.into(),
            steps: steps.iter().map(|step| (*step).to_owned()).collect(),
        }
    }

    #[test]
    fn a_pasted_list_is_previewed_with_the_due_of_each_line() {
        let (services, _, _) = with_space();
        let preview = services
            .todos_parse_paste(
                "1. call vendor tomorrow 9am\n2. send invoice\n   - attach pdf\n- [x] done one",
            )
            .unwrap();
        let shown: Vec<_> = preview
            .lines
            .iter()
            .map(|line| {
                (
                    line.title.as_str(),
                    line.due_date.as_deref(),
                    line.due_time.as_deref(),
                    line.step,
                    line.done,
                )
            })
            .collect();
        assert_eq!(
            shown,
            [
                (
                    "call vendor",
                    Some("2026-12-17"),
                    Some("09:00"),
                    false,
                    false
                ),
                ("send invoice", None, None, false, false),
                ("attach pdf", None, None, true, false),
                ("done one", None, None, false, true),
            ]
        );
        assert_eq!(preview.lines[0].text, "call vendor tomorrow 9am");
        assert!(preview.remind);

        // One line is not a list: the paste goes in as text, as before.
        assert!(
            services
                .todos_parse_paste("just one line")
                .unwrap()
                .lines
                .is_empty()
        );
    }

    #[test]
    fn create_many_makes_every_task_and_its_steps_in_order_at_the_end() {
        let (services, _, space) = with_space();
        services.todos_create(new(&space, "already here")).unwrap();
        let made = services
            .todos_create_many(
                &space,
                vec![
                    task("call vendor tomorrow 9am", &[]),
                    task("launch", &["write notes", "tag release"]),
                ],
                Some(false),
            )
            .unwrap();
        assert_eq!(titles(&made), ["call vendor", "launch"]);
        assert_eq!(made[0].due_time.as_deref(), Some("09:00"));
        let all = services.todos_list(&query(TodoView::All, false)).unwrap();
        assert_eq!(titles(&all), ["already here", "call vendor", "launch"]);
        let step_titles: Vec<_> = services
            .read(|conn, _| Ok(steps::list_of(conn, &made[1].id)?))
            .unwrap()
            .into_iter()
            .map(|step| step.title)
            .collect();
        assert_eq!(step_titles, ["write notes", "tag release"]);
        // The bell was turned off for this paste.
        assert!(reminders_of(&services).is_empty());
    }

    #[test]
    fn create_many_follows_the_reminder_setting_when_not_told() {
        let (services, _, space) = with_space();
        services
            .todos_create_many(
                &space,
                vec![task("standup tomorrow 9am", &[]), task("plain", &[])],
                None,
            )
            .unwrap();
        assert_eq!(reminders_of(&services).len(), 1);
    }

    #[test]
    fn create_many_saves_nothing_when_one_line_is_wrong() {
        let (services, _, space) = with_space();
        let bad_step = services.todos_create_many(
            &space,
            vec![task("fine", &[]), task("also fine", &["  "])],
            None,
        );
        assert_eq!(
            bad_step,
            Err(AppError::invalid(Field::Title, Reason::Empty))
        );
        assert!(
            services
                .todos_list(&query(TodoView::All, true))
                .unwrap()
                .is_empty()
        );

        assert_eq!(
            services.todos_create_many(&space, Vec::new(), None),
            Err(AppError::invalid(Field::Title, Reason::Empty))
        );
        let too_many = (0..=MAX_PASTE_LINES)
            .map(|n| task(&n.to_string(), &[]))
            .collect();
        assert_eq!(
            services.todos_create_many(&space, too_many, None),
            Err(AppError::invalid(Field::Position, Reason::TooLong))
        );
        assert_eq!(
            services.todos_create_many("ghost", vec![task("x", &[])], None),
            Err(AppError::not_found(Entity::Space))
        );
    }

    #[test]
    fn quick_add_saves_the_parsed_title_and_due() {
        let (services, _, space) = with_space();
        let todo = services
            .todos_quick_add(&space, "besok jam 9 pagi telepon vendor", None)
            .unwrap();
        assert_eq!(todo.title, "telepon vendor");
        assert_eq!(
            (todo.due_date.as_deref(), todo.due_time.as_deref()),
            (Some("2026-12-17"), Some("09:00"))
        );

        let plain = services.todos_quick_add(&space, "buy milk", None).unwrap();
        assert_eq!((plain.due_date, plain.due_time), (None, None));

        assert_eq!(
            services.todos_quick_add(&space, "   ", None),
            Err(AppError::invalid(Field::Title, Reason::Empty))
        );
        assert_eq!(
            services.todos_quick_add("ghost", "x", None),
            Err(AppError::not_found(Entity::Space))
        );
    }

    #[test]
    fn quick_add_uses_the_local_clock_for_today() {
        let (services, clock, space) = with_space();
        clock.advance(days(2));
        let todo = services
            .todos_quick_add(&space, "report tomorrow", None)
            .unwrap();
        assert_eq!(todo.due_date.as_deref(), Some("2026-12-19"));
    }

    #[test]
    fn deleted_todos_are_purged_only_after_thirty_days() {
        let (services, clock, space) = with_space();
        let todo = services.todos_create(new(&space, "x")).unwrap();
        services.todos_delete(&todo.id).unwrap();

        clock.advance(days(29));
        assert_eq!(services.purge_deleted().unwrap(), 0);
        assert!(
            services.todos_restore(&todo.id).is_ok(),
            "still restorable on day 29"
        );
        services.todos_delete(&todo.id).unwrap();

        clock.advance(days(31));
        assert_eq!(services.purge_deleted().unwrap(), 1);
        assert_eq!(
            services.todos_restore(&todo.id),
            Err(AppError::not_found(Entity::Todo))
        );
    }

    fn second_space(services: &Services) -> String {
        services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap()
            .id
    }

    fn all_of(services: &Services, space: &str) -> Vec<Todo> {
        services
            .todos_list(&TodoQuery {
                space_id: Some(space.into()),
                view: TodoView::All,
                include_done: true,
            })
            .unwrap()
    }

    fn step(todo_id: &str, id: &str, title: &str, done: bool, position: i64) -> TodoStep {
        TodoStep {
            id: id.into(),
            todo_id: todo_id.into(),
            title: title.into(),
            done_at: done.then_some(1),
            position,
            created_at: 1,
            updated_at: 1,
        }
    }

    #[test]
    fn a_star_is_a_flag_of_its_own() {
        let (services, _, space) = with_space();
        let todo = services.todos_create(new(&space, "x")).unwrap();
        let starred = services
            .todos_set_flags(
                &todo.id,
                TodoFlags {
                    starred: Some(true),
                    ..TodoFlags::default()
                },
            )
            .unwrap();
        assert!(starred.starred && !starred.up_next && !starred.blocked);
        let flagged = services
            .todos_set_flags(
                &todo.id,
                TodoFlags {
                    up_next: Some(true),
                    ..TodoFlags::default()
                },
            )
            .unwrap();
        assert!(flagged.starred, "a flag left out stays as it is");
    }

    #[test]
    fn a_duplicate_lands_under_the_original_with_its_open_steps_and_no_reminder() {
        let (services, _, space) = with_space();
        let original = services
            .todos_quick_add(&space, "call vendor tomorrow 9am", None)
            .unwrap();
        let after = services.todos_create(new(&space, "after")).unwrap();
        services
            .todos_set_flags(
                &original.id,
                TodoFlags {
                    starred: Some(true),
                    up_next: Some(true),
                    ..TodoFlags::default()
                },
            )
            .unwrap();
        services.todos_set_done(&original.id, true).unwrap();
        services
            .write(|tx, _, _| {
                steps::insert(tx, &step(&original.id, "s1", "open one", false, 1024))?;
                steps::insert(tx, &step(&original.id, "s2", "done one", true, 2048))?;
                Ok(())
            })
            .unwrap();

        let reminders_before = reminders_of(&services).len();
        let copy = services.todos_duplicate(&original.id).unwrap();
        assert_eq!(copy.title, original.title);
        assert_eq!(copy.due_date, original.due_date);
        assert_eq!(copy.due_time, original.due_time);
        assert!(copy.starred && !copy.up_next && copy.done_at.is_none());
        let order: Vec<String> = all_of(&services, &space)
            .into_iter()
            .filter(|todo| todo.done_at.is_none())
            .map(|todo| todo.id)
            .collect();
        assert_eq!(
            order,
            vec![copy.id.clone(), after.id.clone()],
            "open ones, in order"
        );
        let positions: Vec<String> = services
            .read(|conn, _| Ok(store::positions_in_space(conn, &space)?))
            .unwrap()
            .into_iter()
            .map(|(id, _)| id)
            .collect();
        assert_eq!(
            positions,
            vec![original.id.clone(), copy.id.clone(), after.id]
        );
        let copied = services
            .read(|conn, _| Ok(steps::list_of(conn, &copy.id)?))
            .unwrap();
        assert_eq!(copied.len(), 1);
        assert_eq!(copied[0].title, "open one");
        assert_eq!(
            reminders_of(&services).len(),
            reminders_before,
            "the copy gets no reminder"
        );
    }

    #[test]
    fn bulk_done_star_and_delete_change_only_what_needs_it_and_return_the_before() {
        let (services, _, space) = with_space();
        let a = services.todos_create(new(&space, "a")).unwrap();
        let b = services.todos_create(new(&space, "b")).unwrap();
        services.todos_set_done(&b.id, true).unwrap();
        let ids = vec![a.id.clone(), b.id.clone(), "missing".to_owned()];

        let before = services
            .todos_bulk(TodoBulk::SetDone {
                ids: ids.clone(),
                done: true,
            })
            .unwrap();
        assert_eq!(titles(&before), vec!["a"], "b was done already");
        assert!(before[0].done_at.is_none(), "the todo as it was");

        let before = services
            .todos_bulk(TodoBulk::SetStarred {
                ids: ids.clone(),
                starred: true,
            })
            .unwrap();
        assert_eq!(before.len(), 2);
        assert!(all_of(&services, &space).iter().all(|todo| todo.starred));

        let before = services
            .todos_bulk(TodoBulk::Delete { ids: ids.clone() })
            .unwrap();
        assert_eq!(before.len(), 2);
        assert!(all_of(&services, &space).is_empty());

        let restored = services.todos_bulk(TodoBulk::Restore { ids }).unwrap();
        assert_eq!(restored.len(), 2, "one undo brings both back");
        assert_eq!(all_of(&services, &space).len(), 2);
    }

    #[test]
    fn bulk_move_appends_to_the_other_space_and_place_puts_it_back() {
        let (services, _, work) = with_space();
        let home = second_space(&services);
        let at_home = services.todos_create(new(&home, "home")).unwrap();
        let a = services
            .todos_quick_add(&work, "a tomorrow 9am", None)
            .unwrap();
        let b = services.todos_create(new(&work, "b")).unwrap();
        let c = services.todos_create(new(&work, "c")).unwrap();

        let before = services
            .todos_bulk(TodoBulk::Move {
                ids: vec![c.id.clone(), a.id.clone(), at_home.id.clone()],
                space_id: home.clone(),
            })
            .unwrap();
        assert_eq!(
            titles(&before),
            vec!["c", "a"],
            "one already there is skipped"
        );
        assert_eq!(titles(&all_of(&services, &home)), vec!["home", "c", "a"]);
        assert_eq!(titles(&all_of(&services, &work)), vec!["b"]);
        assert_eq!(
            reminders_of(&services)[0].target.as_ref().unwrap().id,
            a.id,
            "the reminder follows the todo"
        );

        let places = before
            .iter()
            .map(|todo| TodoPlace {
                id: todo.id.clone(),
                space_id: todo.space_id.clone(),
                position: todo.position,
            })
            .collect();
        services.todos_bulk(TodoBulk::Place { places }).unwrap();
        assert_eq!(titles(&all_of(&services, &work)), vec!["a", "b", "c"]);
        assert_eq!(titles(&all_of(&services, &home)), vec!["home"]);
        assert_eq!(b.space_id, work);
    }

    #[test]
    fn a_move_takes_the_repeat_series_along_and_refuses_an_archived_space() {
        let (services, _, work) = with_space();
        let home = second_space(&services);
        let todo = services.todos_create(new(&work, "water plants")).unwrap();
        services
            .write(|tx, moment, _| {
                series::insert(
                    tx,
                    &crate::domain::model::TodoSeries {
                        id: "series".into(),
                        space_id: work.clone(),
                        title: "water plants".into(),
                        notes: String::new(),
                        due_time: None,
                        rule: crate::domain::model::SeriesRule::Dates {
                            dates: vec!["2026-12-20".into()],
                        },
                        created_at: moment.now_ms,
                        updated_at: moment.now_ms,
                    },
                )?;
                tx.execute(
                    "UPDATE todos SET series_id = 'series' WHERE id = ?1",
                    [&todo.id],
                )?;
                Ok(())
            })
            .unwrap();

        services
            .todos_bulk(TodoBulk::Move {
                ids: vec![todo.id.clone()],
                space_id: home.clone(),
            })
            .unwrap();
        let series_space = services.read(|conn, _| Ok(series::list(conn)?)).unwrap()[0]
            .space_id
            .clone();
        assert_eq!(series_space, home);

        services.spaces_set_archived(&work, true).unwrap();
        assert_eq!(
            services.todos_bulk(TodoBulk::Move {
                ids: vec![todo.id],
                space_id: work,
            }),
            Err(AppError::not_found(Entity::Space))
        );
    }

    #[test]
    fn a_sort_is_remembered_per_space_and_view_and_my_order_too() {
        let (services, _, space) = with_space();
        let today = format!("{space}/today");
        services.todos_sort_set(&today, TodoSort::Due).unwrap();
        services
            .todos_sort_set("other/open", TodoSort::Starred)
            .unwrap();
        let sorts = services.todos_sorts_get().unwrap();
        assert_eq!(sorts.get(&today), Some(&TodoSort::Due));
        assert_eq!(sorts.get("other/open"), Some(&TodoSort::Starred));

        services.todos_sort_set(&today, TodoSort::Manual).unwrap();
        assert_eq!(
            services.todos_sorts_get().unwrap().get(&today),
            Some(&TodoSort::Manual)
        );
        assert!(services.todos_sort_set("bad key", TodoSort::Due).is_err());
        assert!(services.todos_sort_set("x/someday", TodoSort::Due).is_err());

        services.settings_set(SORTS_SETTING, "not json").unwrap();
        assert!(
            services.todos_sorts_get().unwrap().is_empty(),
            "a damaged value counts as none"
        );
    }

    #[test]
    fn hiding_completed_todos_is_remembered_per_view() {
        let (services, _, _) = with_space();
        assert!(services.todos_done_hidden_get().unwrap().is_empty());
        services.todos_done_hidden_set("today", true).unwrap();
        services.todos_done_hidden_set("open", true).unwrap();
        services.todos_done_hidden_set("open", false).unwrap();
        assert_eq!(services.todos_done_hidden_get().unwrap(), vec!["today"]);
        assert!(services.todos_done_hidden_set("done", true).is_err());

        services
            .settings_set(DONE_HIDDEN_SETTING, r#"["upcoming","someday"]"#)
            .unwrap();
        assert_eq!(
            services.todos_done_hidden_get().unwrap(),
            vec!["upcoming"],
            "an unknown view is dropped"
        );
    }
}
