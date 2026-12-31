//! The open todo (D-198): it saves by itself while the person works, so what it needs from here is one picture of the todo
//! when it is opened, and one step back to it.

use super::reminders::shown;
use super::todos::existing;
use super::{Moment, Services};
use crate::domain::error::AppError;
use crate::domain::model::{
    Reminder, ReminderState, ReminderTarget, TargetKind, Todo, TodoSeries, TodoSnapshot, TodoStep,
};
use crate::domain::reminders::{due_at, parse_when, repeat_from_parts};
use crate::domain::validation::{self, MAX_STEPS};
use crate::domain::zone::Zone;
use crate::store::{reminders, series, steps, todos};

fn target_of(id: &str) -> ReminderTarget {
    ReminderTarget {
        kind: TargetKind::Todo,
        id: id.to_owned(),
    }
}

fn take(
    conn: &rusqlite::Connection,
    zone: &dyn Zone,
    id: &str,
    now: i64,
) -> Result<TodoSnapshot, AppError> {
    let todo = existing(conn, id)?;
    let series = match &todo.series_id {
        Some(series_id) => series::get(conn, series_id)?,
        None => None,
    };
    let reminder = match reminders::open_for_target(conn, &target_of(id), None)? {
        Some(reminder) => reminders::get(conn, &reminder)?
            .map(|stored| shown(zone, &stored))
            .transpose()?,
        None => None,
    };
    Ok(TodoSnapshot {
        steps: steps::list_of(conn, id)?,
        todo,
        series,
        reminder,
        taken_at: now,
    })
}

/// What comes back from the page is checked like any other input.
fn checked(snapshot: TodoSnapshot) -> Result<TodoSnapshot, AppError> {
    let TodoSnapshot {
        mut todo,
        series,
        steps,
        mut reminder,
        taken_at,
    } = snapshot;
    todo.title = validation::todo_title(&todo.title)?;
    todo.notes = validation::todo_notes(&todo.notes)?;
    (todo.due_date, todo.due_time) = match &todo.due_date {
        Some(date) => {
            let (date, time) = validation::due(date, todo.due_time.as_deref())?;
            (Some(date), time)
        }
        None => (None, None),
    };
    // Only the series the todo was in: no other one can be written through its Undo.
    let series = series
        .filter(|series| todo.series_id.as_ref() == Some(&series.id))
        .map(|series| {
            Ok::<_, AppError>(TodoSeries {
                title: validation::todo_title(&series.title)?,
                notes: validation::todo_notes(&series.notes)?,
                rule: validation::series_rule(series.rule)?,
                ..series
            })
        })
        .transpose()?;
    if let Some(reminder) = &mut reminder {
        (reminder.date, reminder.time) = validation::reminder_when(&reminder.date, &reminder.time)?;
        repeat_from_parts(reminder.repeat, reminder.repeat_days)?;
    }
    let steps = steps
        .into_iter()
        .take(MAX_STEPS)
        .map(|step| {
            Ok(TodoStep {
                title: validation::step_title(&step.title)?,
                todo_id: todo.id.clone(),
                ..step
            })
        })
        .collect::<Result<_, AppError>>()?;
    Ok(TodoSnapshot {
        todo,
        series,
        steps,
        reminder,
        taken_at,
    })
}

/// The todo is in the series it was in, with the rule and the words from then; a series it got since is gone.
fn restore_series(
    tx: &rusqlite::Transaction<'_>,
    now: i64,
    todo: &Todo,
    was: Option<&TodoSeries>,
) -> Result<(), AppError> {
    let current = match &todo.series_id {
        Some(id) => series::get(tx, id)?,
        None => None,
    };
    if let Some(current) = &current
        && was.is_none_or(|was| was.id != current.id)
    {
        series::set_deleted(tx, &current.id, Some(now), now)?;
        todos::set_series(tx, &todo.id, None, now)?;
    }
    let Some(was) = was else {
        return Ok(());
    };
    if series::is_deleted(tx, &was.id)? {
        series::set_deleted(tx, &was.id, None, now)?;
    }
    if series::get(tx, &was.id)?.is_none() {
        return Ok(());
    }
    series::update(
        tx,
        &TodoSeries {
            updated_at: now,
            ..was.clone()
        },
    )?;
    series::set_space(tx, &was.id, &todo.space_id, now)?;
    todos::set_series(tx, &todo.id, Some(&was.id), now)?;
    Ok(())
}

/// The reminder is the one from then. One that is untouched is left alone, and one that was finished since stays finished.
fn restore_reminder(
    tx: &rusqlite::Transaction<'_>,
    zone: &dyn Zone,
    now: i64,
    todo_id: &str,
    was: Option<&Reminder>,
) -> Result<(), AppError> {
    let current = match reminders::open_for_target(tx, &target_of(todo_id), None)? {
        Some(id) => reminders::get(tx, &id)?,
        None => None,
    };
    let Some(was) = was else {
        if let Some(current) = current {
            reminders::set_deleted(tx, &current.id, Some(now), now)?;
        }
        return Ok(());
    };
    let mut stored = match current {
        Some(current) => current,
        None => {
            let ours = reminders::get_deleted(tx, &was.id)?
                .filter(|stored| stored.target == Some(target_of(todo_id)));
            let Some(stored) = ours else {
                return Ok(());
            };
            reminders::set_deleted(tx, &stored.id, None, now)?;
            stored
        }
    };
    let same = stored.date == was.date
        && stored.time == was.time
        && stored.repeat == was.repeat
        && stored.repeat_days == was.repeat_days;
    if same {
        return Ok(());
    }
    // It fired already, or it was asked to come later: both are kept, or it would ring a second time.
    let on_time = parse_when(&was.date, &was.time).map(|when| due_at(zone, when, None));
    stored.snoozed_until = (on_time != Some(was.due_at)).then_some(was.due_at);
    stored.notified_at = (was.state == ReminderState::Notified).then_some(now);
    stored.date.clone_from(&was.date);
    stored.time.clone_from(&was.time);
    stored.repeat = was.repeat;
    stored.repeat_days = was.repeat_days;
    stored.updated_at = now;
    reminders::update(tx, &stored)?;
    Ok(())
}

/// The steps are the ones from then. A step made since is gone; an older one that is not in the snapshot came back from
/// somewhere else ("Make it a task", undone) and stays.
fn restore_steps(
    tx: &rusqlite::Transaction<'_>,
    now: i64,
    todo_id: &str,
    was: &[TodoStep],
    taken_at: i64,
) -> Result<(), AppError> {
    for step in steps::list_of(tx, todo_id)? {
        if step.created_at >= taken_at && !was.iter().any(|old| old.id == step.id) {
            steps::delete(tx, &step.id)?;
        }
    }
    for step in was {
        match steps::get(tx, &step.id)? {
            Some(current) if current.todo_id == todo_id => {
                steps::set_title(tx, &step.id, &step.title, now)?;
                steps::set_done(tx, &step.id, step.done_at, now)?;
                steps::set_position(tx, &step.id, step.position, now)?;
            }
            Some(_) => {}
            None if steps::count_of(tx, todo_id)? < MAX_STEPS => steps::insert(tx, step)?,
            None => {}
        }
    }
    Ok(())
}

impl Services {
    /// A todo with its repeat, steps and reminder.
    pub fn todos_snapshot(&self, id: &str) -> Result<TodoSnapshot, AppError> {
        self.read(|conn, moment| take(conn, self.clock.zone(), id, moment.now_ms))
    }

    /// Brings a todo back to a snapshot: title, note, date, repeat, reminder and steps, in one transaction. Where it is (Space,
    /// place, marks) and whether it is done are not part of an edit and stay. A todo that was completed since keeps its
    /// repeat and reminder too: the next one may be there already.
    pub fn todos_restore_edit(&self, snapshot: TodoSnapshot) -> Result<TodoSnapshot, AppError> {
        let was = checked(snapshot)?;
        let zone = self.clock.zone();
        self.write(|tx, moment: &Moment, _| {
            let now = moment.now_ms;
            let current = existing(tx, &was.todo.id)?;
            if current.done_at.is_none() {
                restore_series(tx, now, &current, was.series.as_ref())?;
            }
            todos::update_fields(
                tx,
                &Todo {
                    title: was.todo.title.clone(),
                    notes: was.todo.notes.clone(),
                    due_date: was.todo.due_date.clone(),
                    due_time: was.todo.due_time.clone(),
                    updated_at: now,
                    ..current.clone()
                },
            )?;
            if current.done_at.is_none() {
                restore_reminder(tx, zone, now, &current.id, was.reminder.as_ref())?;
            }
            restore_steps(tx, now, &current.id, &was.steps, was.taken_at)?;
            take(tx, zone, &current.id, now)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::minutes;
    use crate::domain::clock::testing::FixedClock;
    use crate::domain::error::Reason;
    use crate::domain::model::{
        NewReminder, NewSpace, NewTodo, ReminderPatch, RepeatKind, SeriesRule, SnoozePreset,
        TodoPatch,
    };
    use crate::services::testing::fixture;
    use std::sync::Arc;

    // The fixture's clock starts on Wednesday 16 December 2026.
    fn setup() -> (Services, Arc<FixedClock>, Todo) {
        let (services, clock) = fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap();
        let todo = services
            .todos_create(NewTodo {
                space_id: space.id,
                title: "Plan".into(),
                notes: Some("first\nsecond".into()),
                due_date: None,
                due_time: None,
            })
            .unwrap();
        // A time that is set makes the reminder.
        let todo = services
            .todos_update(
                &todo.id,
                TodoPatch {
                    due_date: Some("2026-12-20".into()),
                    due_time: Some("09:00".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        (services, clock, todo)
    }

    /// All of a snapshot that an edit can change.
    fn content(snapshot: &TodoSnapshot) -> impl PartialEq + std::fmt::Debug + use<> {
        let TodoSnapshot {
            todo,
            series,
            steps,
            reminder,
            ..
        } = snapshot.clone();
        (
            (
                todo.title,
                todo.notes,
                todo.due_date,
                todo.due_time,
                todo.series_id,
            ),
            series.map(|s| (s.id, s.title, s.notes, s.due_time, s.rule)),
            steps
                .into_iter()
                .map(|s| (s.id, s.title, s.done_at, s.position))
                .collect::<Vec<_>>(),
            reminder.map(|r| (r.id, r.date, r.time, r.repeat, r.repeat_days, r.due_at)),
        )
    }

    fn weekly() -> SeriesRule {
        SeriesRule::Weekly {
            days: 1,
            start: "2026-12-16".into(),
            end: None,
        }
    }

    fn edit(title: &str, date: &str, time: &str) -> TodoPatch {
        TodoPatch {
            title: Some(title.into()),
            notes: Some("other".into()),
            due_date: Some(date.into()),
            due_time: Some(time.into()),
            ..TodoPatch::default()
        }
    }

    #[test]
    fn everything_an_edit_changed_comes_back_at_once() {
        let (services, clock, todo) = setup();
        let a = services.steps_add(&todo.id, "a").unwrap();
        let b = services.steps_add(&todo.id, "b").unwrap();
        services.steps_set_done(&a.id, true).unwrap();
        clock.advance(minutes(1));
        let before = services.todos_snapshot(&todo.id).unwrap();
        assert!(before.reminder.is_some(), "a time made a reminder");

        clock.advance(minutes(1));
        services
            .todos_update(&todo.id, edit("Other", "2026-12-22", "10:00"))
            .unwrap();
        services.steps_rename(&a.id, "changed").unwrap();
        services.steps_set_done(&a.id, false).unwrap();
        services.steps_delete(&b.id).unwrap();
        services.steps_add(&todo.id, "new").unwrap();
        services.todos_set_repeat(&todo.id, Some(weekly())).unwrap();
        let reminder = before.reminder.clone().unwrap();
        services.reminders_delete(&reminder.id).unwrap();

        let restored = services.todos_restore_edit(before.clone()).unwrap();
        assert_eq!(content(&restored), content(&before));
        assert_eq!(
            content(&services.todos_snapshot(&todo.id).unwrap()),
            content(&before)
        );
        assert!(services.series_badges(None).unwrap().is_empty());
        // Once more changes nothing.
        let again = services.todos_restore_edit(before.clone()).unwrap();
        assert_eq!(content(&again), content(&before));
    }

    #[test]
    fn a_repeat_that_was_stopped_or_changed_comes_back_with_its_words() {
        let (services, _, todo) = setup();
        services.todos_set_repeat(&todo.id, Some(weekly())).unwrap();
        let before = services.todos_snapshot(&todo.id).unwrap();

        services.todos_set_repeat(&todo.id, None).unwrap();
        let restored = services.todos_restore_edit(before.clone()).unwrap();
        assert_eq!(content(&restored), content(&before));

        // Changed for the next ones too, stopped, and started again as another series.
        services
            .todos_update_series(&todo.id, edit("Next ones", "2026-12-28", "11:00"))
            .unwrap();
        services.todos_set_repeat(&todo.id, None).unwrap();
        services
            .todos_set_repeat(
                &todo.id,
                Some(SeriesRule::Dates {
                    dates: vec!["2026-12-30".into()],
                }),
            )
            .unwrap();
        let restored = services.todos_restore_edit(before.clone()).unwrap();
        assert_eq!(content(&restored), content(&before));
        assert_eq!(services.series_badges(None).unwrap().len(), 1);
    }

    #[test]
    fn a_reminder_that_was_added_goes_and_a_snooze_is_kept() {
        let (services, clock, todo) = setup();
        let made = services.todos_snapshot(&todo.id).unwrap().reminder.unwrap();
        services.reminders_delete(&made.id).unwrap();
        let without = services.todos_snapshot(&todo.id).unwrap();
        let own = services
            .reminders_create(NewReminder {
                target: Some(target_of(&todo.id)),
                title: None,
                date: "2026-12-16".into(),
                time: "23:00".into(),
                repeat: RepeatKind::None,
                repeat_days: 0,
            })
            .unwrap();
        assert!(
            services
                .todos_restore_edit(without)
                .unwrap()
                .reminder
                .is_none()
        );

        services.reminders_restore(&own.id).unwrap();
        services
            .reminders_snooze(&own.id, SnoozePreset::Tomorrow)
            .unwrap();
        let snoozed = services.todos_snapshot(&todo.id).unwrap();
        clock.advance(minutes(1));
        services
            .reminders_update(
                &own.id,
                ReminderPatch {
                    time: Some("23:30".into()),
                    ..ReminderPatch::default()
                },
            )
            .unwrap();
        let restored = services.todos_restore_edit(snoozed.clone()).unwrap();
        assert_eq!(content(&restored), content(&snoozed));
    }

    #[test]
    fn a_reminder_that_fired_does_not_fire_again() {
        let (services, clock, todo) = setup();
        clock.advance(crate::domain::civil::days(5));
        assert_eq!(services.reminders_fire_due().unwrap().len(), 1);
        let before = services.todos_snapshot(&todo.id).unwrap();
        services
            .todos_update(&todo.id, edit("Later", "2026-12-30", "09:00"))
            .unwrap();
        let restored = services.todos_restore_edit(before).unwrap();
        assert_eq!(
            restored.reminder.unwrap().state,
            ReminderState::Notified,
            "it still waits for the person"
        );
        assert!(services.reminders_fire_due().unwrap().is_empty());
    }

    #[test]
    fn a_todo_that_was_completed_since_keeps_its_repeat() {
        let (services, _, todo) = setup();
        let before = services.todos_snapshot(&todo.id).unwrap();
        services.todos_set_repeat(&todo.id, Some(weekly())).unwrap();
        services
            .todos_update(&todo.id, edit("Other", "2026-12-21", "09:00"))
            .unwrap();
        services.todos_set_done(&todo.id, true).unwrap();
        let restored = services.todos_restore_edit(before).unwrap();
        assert_eq!(restored.todo.title, "Plan");
        assert!(restored.todo.done_at.is_some());
        assert_eq!(services.series_badges(None).unwrap().len(), 2);
    }

    #[test]
    fn a_step_that_came_back_from_a_task_stays() {
        let (services, clock, todo) = setup();
        let step = services.steps_add(&todo.id, "a").unwrap();
        clock.advance(minutes(1));
        let mut before = services.todos_snapshot(&todo.id).unwrap();
        // The page takes a step out of its snapshot once it is a task of its own.
        before.steps.clear();
        let restored = services.todos_restore_edit(before).unwrap();
        assert_eq!(restored.steps, [step]);
    }

    #[test]
    fn what_the_page_sends_is_checked_and_nothing_is_half_done() {
        let (services, _, todo) = setup();
        let good = services.todos_snapshot(&todo.id).unwrap();
        services
            .todos_update(&todo.id, edit("Other", "2026-12-22", "10:00"))
            .unwrap();
        let now = services.todos_snapshot(&todo.id).unwrap();

        let mut empty = good.clone();
        empty.todo.title = "  ".into();
        assert!(matches!(
            services.todos_restore_edit(empty),
            Err(AppError::Invalid {
                reason: Reason::Empty,
                ..
            })
        ));
        let mut no_day = good.clone();
        no_day.reminder.as_mut().unwrap().date = "soon".into();
        assert!(services.todos_restore_edit(no_day).is_err());
        let mut gone = good.clone();
        gone.todo.id = "nobody".into();
        assert!(services.todos_restore_edit(gone).is_err());
        assert_eq!(
            content(&services.todos_snapshot(&todo.id).unwrap()),
            content(&now)
        );
    }

    #[test]
    fn it_cannot_reach_the_steps_or_series_of_another_todo() {
        let (services, _, todo) = setup();
        let other = services.todos_duplicate(&todo.id).unwrap();
        let theirs = services.steps_add(&other.id, "theirs").unwrap();
        services
            .todos_set_repeat(&other.id, Some(weekly()))
            .unwrap();
        let before = services.todos_snapshot(&other.id).unwrap();
        let mut forged = services.todos_snapshot(&todo.id).unwrap();
        forged.steps = vec![TodoStep {
            title: "mine".into(),
            ..theirs
        }];
        forged.series = before.series.clone().map(|series| TodoSeries {
            title: "mine".into(),
            ..series
        });
        services.todos_restore_edit(forged).unwrap();
        assert_eq!(
            content(&services.todos_snapshot(&other.id).unwrap()),
            content(&before)
        );
    }
}
