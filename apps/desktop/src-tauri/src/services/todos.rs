//! Todos: create, edit, complete, delete and undo, reorder, views and counts, and quick add.

use super::{Services, todo_reminders};
use crate::domain::civil::{format_date, format_hm, parse_date};
use crate::domain::dates::parse_quick_add;
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::model::{NewTodo, ParsedTodo, Todo, TodoCounts, TodoPatch, TodoQuery};
use crate::domain::ordering::{MovePlan, STEP, plan_move, position_between};
use crate::domain::postpone::{Postpone, postponed_to};
use crate::domain::validation;
use crate::store::{spaces, todos as store};

fn existing(conn: &rusqlite::Connection, id: &str) -> Result<Todo, AppError> {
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
            })
        })
    }

    /// Creates a todo without a reminder; quick add decides about the reminder itself.
    pub fn todos_create(&self, new: NewTodo) -> Result<Todo, AppError> {
        self.create_todo(new, false)
    }

    fn create_todo(&self, new: NewTodo, remind: bool) -> Result<Todo, AppError> {
        let title = validation::todo_title(&new.title)?;
        let notes = new
            .notes
            .as_deref()
            .map(validation::todo_notes)
            .transpose()?
            .unwrap_or_default();
        let (due_date, due_time) = due_from(new.due_date.as_deref(), new.due_time.as_deref())?;
        self.write(|tx, moment, ids| {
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
        })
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
        self.create_todo(
            NewTodo {
                space_id: space_id.to_owned(),
                title: parsed.title,
                notes: None,
                due_date: parsed.due_date,
                due_time: parsed.due_time,
            },
            remind,
        )
    }

    pub fn todos_update(&self, id: &str, patch: TodoPatch) -> Result<Todo, AppError> {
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
        self.write(|tx, moment, ids| {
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
            // A new time makes a reminder when the setting is on; an existing one follows the todo.
            let create = todo_reminders::due_pair(&todo) != before && todo_reminders::enabled(tx)?;
            todo_reminders::sync(tx, moment, ids, self.clock.zone(), &todo, before, create)?;
            Ok(todo)
        })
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

    /// "Tomorrow" or "next week" for one todo, counted from today (not from its old date).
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

    /// Sets the "up next" and "blocked" flags the check-in reads; a flag left out stays as it is.
    pub fn todos_set_flags(
        &self,
        id: &str,
        up_next: Option<bool>,
        blocked: Option<bool>,
    ) -> Result<Todo, AppError> {
        self.write(|tx, moment, _| {
            let mut todo = existing(tx, id)?;
            todo.up_next = up_next.unwrap_or(todo.up_next);
            todo.blocked = blocked.unwrap_or(todo.blocked);
            todo.updated_at = moment.now_ms;
            store::set_flags(tx, &todo)?;
            Ok(todo)
        })
    }

    /// Completing twice keeps the first completion time; reopening clears it.
    pub fn todos_set_done(&self, id: &str, done: bool) -> Result<Todo, AppError> {
        self.write(|tx, moment, _| {
            let mut todo = existing(tx, id)?;
            if done == todo.done_at.is_some() {
                return Ok(todo);
            }
            todo.done_at = done.then_some(moment.now_ms);
            todo.updated_at = moment.now_ms;
            store::set_done(tx, id, todo.done_at, moment.now_ms)?;
            Ok(todo)
        })
    }

    /// Soft delete: the todo disappears from lists and search, and can be brought back with
    /// `todos_restore` for 30 days.
    pub fn todos_delete(&self, id: &str) -> Result<Todo, AppError> {
        self.write(|tx, moment, _| {
            let todo = existing(tx, id)?;
            store::set_deleted(tx, id, Some(moment.now_ms), moment.now_ms)?;
            Ok(todo)
        })
    }

    pub fn todos_restore(&self, id: &str) -> Result<Todo, AppError> {
        self.write(|tx, moment, _| {
            store::get_deleted(tx, id)?.ok_or_else(|| AppError::not_found(Entity::Todo))?;
            store::set_deleted(tx, id, None, moment.now_ms)?;
            existing(tx, id)
        })
    }

    /// Puts the todo right after `after` (or first) among the todos of its Space.
    pub fn todos_move(&self, id: &str, after: Option<&str>) -> Result<Todo, AppError> {
        self.write(|tx, moment, _| {
            let todo = existing(tx, id)?;
            let plan = plan_move(&store::positions_in_space(tx, &todo.space_id)?, id, after)
                .ok_or_else(|| AppError::invalid(Field::Position, Reason::Invalid))?;
            match plan {
                MovePlan::Set(position) => store::set_position(tx, id, position, moment.now_ms)?,
                MovePlan::Renumber(all) => {
                    for (todo_id, position) in all {
                        store::set_position(tx, &todo_id, position, moment.now_ms)?;
                    }
                }
            }
            existing(tx, id)
        })
    }
}

#[cfg(test)]
mod tests {
    use crate::domain::civil::{days, hours, minutes};

    use super::*;
    use crate::domain::model::{NewSpace, TodoView};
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
}
