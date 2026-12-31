//! Repeat series (10H, D-072): one task on a set of dates. Only the next open occurrence is a todo
//! in the list; completing (or skipping) it makes the next one, and the done ones stay in history
//! and in the check-in.
//!
//! The series holds what "this and the next ones" changes (title, notes, time, rule); each
//! occurrence is an ordinary todo, so "this one" is an ordinary todo edit.

use super::todos::{existing, place_after};
use super::{IdGen, Moment, Services, todo_reminders};
use crate::domain::civil::{Date, format_date, parse_date};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::model::{SeriesBadge, SeriesRule, SkippedTodo, Todo, TodoPatch, TodoSeries};
use crate::domain::ordering::{STEP, position_between};
use crate::domain::series::{self, Occurrence};
use crate::domain::validation;
use crate::domain::zone::Zone;
use crate::store::{series as store, todos, trash};

fn no_date() -> AppError {
    AppError::invalid(Field::Repeat, Reason::Invalid)
}

#[cfg(test)]
fn live_series(conn: &rusqlite::Connection, id: &str) -> Result<TodoSeries, AppError> {
    store::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Todo))
}

fn today_of(moment: &Moment) -> Date {
    moment.local.date()
}

/// The first date of a rule for a todo that starts repeating: not before today, and not before
/// the todo's own date when that is still ahead.
fn first_date(rule: &SeriesRule, todo: &Todo, today: Date) -> Option<Occurrence> {
    let from = todo
        .due_date
        .as_deref()
        .and_then(parse_date)
        .filter(|date| *date > today)
        .unwrap_or(today);
    series::next(rule, None, from)
}

/// Makes the occurrence that follows `done` (completed or skipped), right under it, with a reminder
/// at its time when "Remind me at a todo's time" is on (D-059). Nothing when the series has
/// another open occurrence already, is deleted, or has no date left.
pub(super) fn advance(
    tx: &rusqlite::Transaction<'_>,
    moment: &Moment,
    ids: &dyn IdGen,
    zone: &dyn Zone,
    done: &Todo,
) -> Result<Option<Todo>, AppError> {
    let Some(series_id) = &done.series_id else {
        return Ok(None);
    };
    let Some(series) = store::get(tx, series_id)? else {
        return Ok(None);
    };
    if todos::open_in_series(tx, series_id)?
        .iter()
        .any(|open| open.id != done.id)
    {
        return Ok(None);
    }
    let after = done.due_date.as_deref().and_then(parse_date);
    let Some(next) = series::next(&series.rule, after, today_of(moment)) else {
        return Ok(None);
    };
    let todo = Todo {
        id: ids.new_id(),
        space_id: series.space_id.clone(),
        title: series.title.clone(),
        notes: series.notes.clone(),
        done_at: None,
        due_date: Some(format_date(next.date)),
        due_time: series.due_time.clone(),
        up_next: false,
        blocked: false,
        starred: done.starred,
        series_id: Some(series.id.clone()),
        position: position_between(todos::max_position(tx, &series.space_id)?, None)
            .unwrap_or(STEP),
        created_at: moment.now_ms,
        updated_at: moment.now_ms,
    };
    todos::insert(tx, &todo)?;
    if done.space_id == todo.space_id && todos::get(tx, &done.id)?.is_some() {
        place_after(tx, moment.now_ms, &todo.space_id, &todo.id, Some(&done.id))?;
    }
    let remind = todo_reminders::enabled(tx)?;
    todo_reminders::sync(tx, moment, ids, zone, &todo, None, remind)?;
    existing(tx, &todo.id).map(Some)
}

/// A completed occurrence was opened again (an undo): the occurrence its completion made goes
/// away for good, if nobody touched it since. One that was edited, moved to another Space or given a
/// step or a reminder stays, and so does the present one when an older occurrence is opened (D-211).
pub(super) fn retract(
    tx: &rusqlite::Transaction<'_>,
    now: i64,
    reopened: &Todo,
    done_at: i64,
) -> Result<(), AppError> {
    let Some(series_id) = &reopened.series_id else {
        return Ok(());
    };
    if todos::done_after(tx, series_id, done_at)? {
        return Ok(());
    }
    for open in todos::open_in_series(tx, series_id)? {
        let made_by_it = open.id != reopened.id
            && open.created_at >= done_at
            && open.space_id == reopened.space_id
            && open.updated_at == open.created_at
            && !todos::has_additions(tx, &open)?;
        if made_by_it {
            todos::set_deleted(tx, &open.id, Some(now), now)?;
            trash::remove(tx, crate::domain::model::TrashKind::Todo, &open.id)?;
        }
    }
    Ok(())
}

/// Deleting the open occurrence deletes its series (the list has nothing left to show); bringing
/// it back brings the series back. A done occurrence is history and leaves the series alone.
pub(super) fn follow_delete(
    tx: &rusqlite::Transaction<'_>,
    todo: &Todo,
    deleted_at: Option<i64>,
    now: i64,
) -> Result<(), AppError> {
    let Some(series_id) = &todo.series_id else {
        return Ok(());
    };
    if todo.done_at.is_some() {
        return Ok(());
    }
    match deleted_at {
        Some(_) => store::set_deleted(tx, series_id, deleted_at, now)?,
        None if store::is_deleted(tx, series_id)? => store::set_deleted(tx, series_id, None, now)?,
        None => {}
    }
    Ok(())
}

impl Services {
    /// One live series.
    #[cfg(test)]
    pub fn series_get(&self, id: &str) -> Result<TodoSeries, AppError> {
        self.read(|conn, _| live_series(conn, id))
    }

    /// "2 of 3" (or a repeat mark) for every todo of a live series, of one Space or all.
    pub fn series_badges(&self, space_id: Option<&str>) -> Result<Vec<SeriesBadge>, AppError> {
        self.read(|conn, _| {
            Ok(store::occurrences(conn, space_id)?
                .into_iter()
                .map(|(todo_id, due_date, series)| {
                    let at = due_date
                        .as_deref()
                        .and_then(parse_date)
                        .and_then(|date| series::locate(&series.rule, date));
                    SeriesBadge {
                        todo_id,
                        series_id: series.id,
                        index: at.map(|at| at.index),
                        total: series::total(&series.rule),
                    }
                })
                .collect())
        })
    }

    /// Makes an open todo repeat (a new series, the todo is its first occurrence and moves to the
    /// rule's first date), changes the rule of its series (the todo moves to the new rule's first
    /// date), or stops it repeating (`None`: the series goes, the todo stays as it is).
    pub fn todos_set_repeat(&self, id: &str, rule: Option<SeriesRule>) -> Result<Todo, AppError> {
        let rule = rule.map(validation::series_rule).transpose()?;
        let zone = self.clock.zone();
        self.write(|tx, moment, ids| {
            let mut todo = existing(tx, id)?;
            if todo.done_at.is_some() {
                return Err(AppError::invalid(Field::Repeat, Reason::Invalid));
            }
            let before = todo_reminders::due_pair(&todo);
            let current = match &todo.series_id {
                Some(series_id) => store::get(tx, series_id)?,
                None => None,
            };
            let Some(rule) = rule else {
                if let Some(series) = current {
                    store::set_deleted(tx, &series.id, Some(moment.now_ms), moment.now_ms)?;
                    todos::set_series(tx, id, None, moment.now_ms)?;
                }
                return existing(tx, id);
            };
            // A new rule for a series counts from today; a todo that starts repeating keeps a date
            // it already has ahead.
            let first = if current.is_some() {
                series::next(&rule, None, today_of(moment))
            } else {
                first_date(&rule, &todo, today_of(moment))
            }
            .ok_or_else(no_date)?;
            let series_id = match current {
                Some(mut series) => {
                    series.rule = rule;
                    series.updated_at = moment.now_ms;
                    store::update(tx, &series)?;
                    series.id
                }
                None => {
                    let series = TodoSeries {
                        id: ids.new_id(),
                        space_id: todo.space_id.clone(),
                        title: todo.title.clone(),
                        notes: todo.notes.clone(),
                        due_time: todo.due_time.clone(),
                        rule,
                        created_at: moment.now_ms,
                        updated_at: moment.now_ms,
                    };
                    store::insert(tx, &series)?;
                    todos::set_series(tx, id, Some(&series.id), moment.now_ms)?;
                    series.id
                }
            };
            todo.series_id = Some(series_id);
            todo.due_date = Some(format_date(first.date));
            todo.updated_at = moment.now_ms;
            todos::update_fields(tx, &todo)?;
            todo_reminders::sync(tx, moment, ids, zone, &todo, before, false)?;
            existing(tx, id)
        })
    }

    /// "Skip this one": the occurrence goes (to Recently deleted) and the next one comes. The
    /// series stays.
    pub fn todos_skip(&self, id: &str) -> Result<SkippedTodo, AppError> {
        let zone = self.clock.zone();
        self.write(|tx, moment, ids| {
            let todo = existing(tx, id)?;
            if todo.series_id.is_none() || todo.done_at.is_some() {
                return Err(AppError::invalid(Field::Repeat, Reason::Invalid));
            }
            todos::set_deleted(tx, id, Some(moment.now_ms), moment.now_ms)?;
            let next = advance(tx, moment, ids, zone, &todo)?;
            Ok(SkippedTodo {
                skipped: todo,
                next,
            })
        })
    }

    /// Undoes a skip: the skipped occurrence is back, the one made in its place goes for good.
    pub fn todos_unskip(&self, skipped: &str, next: Option<&str>) -> Result<Todo, AppError> {
        self.write(|tx, moment, _| {
            todos::get_deleted(tx, skipped)?.ok_or_else(|| AppError::not_found(Entity::Todo))?;
            if let Some(next) = next
                && todos::get(tx, next)?.is_some()
            {
                todos::set_deleted(tx, next, Some(moment.now_ms), moment.now_ms)?;
                trash::remove(tx, crate::domain::model::TrashKind::Todo, next)?;
            }
            todos::set_deleted(tx, skipped, None, moment.now_ms)?;
            existing(tx, skipped)
        })
    }

    /// "This and the next ones": the edit of this occurrence, and its title, notes and time for
    /// the series (the date stays this occurrence's own; the rule decides the next ones).
    pub fn todos_update_series(&self, id: &str, patch: TodoPatch) -> Result<Todo, AppError> {
        self.write(|tx, moment, ids| {
            let todo = self.update_todo_tx(tx, moment, ids, id, &patch, None)?;
            if let Some(series_id) = &todo.series_id
                && let Some(mut series) = store::get(tx, series_id)?
            {
                series.title = todo.title.clone();
                series.notes = todo.notes.clone();
                series.due_time = todo.due_time.clone();
                series.updated_at = moment.now_ms;
                store::update(tx, &series)?;
            }
            existing(tx, id)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::{days, minutes};
    use crate::domain::model::{NewSpace, NewTodo, SeriesEnd, TodoBulk, TodoQuery, TodoView};
    use crate::services::testing::fixture;

    // The fixture's clock starts on Wednesday 16 December 2026.
    const MONDAY: u8 = 1;

    fn setup() -> (
        Services,
        std::sync::Arc<crate::domain::clock::testing::FixedClock>,
        String,
    ) {
        let (services, clock) = fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap();
        (services, clock, space.id)
    }

    fn todo(services: &Services, space: &str, title: &str) -> Todo {
        services
            .todos_create(NewTodo {
                space_id: space.into(),
                title: title.into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap()
    }

    fn chosen(dates: &[&str]) -> SeriesRule {
        SeriesRule::Dates {
            dates: dates.iter().map(|d| (*d).to_owned()).collect(),
        }
    }

    fn open(services: &Services, space: &str) -> Vec<Todo> {
        services
            .todos_list(&TodoQuery {
                space_id: Some(space.into()),
                view: TodoView::All,
                include_done: false,
            })
            .unwrap()
            .into_iter()
            .filter(|t| t.done_at.is_none())
            .collect()
    }

    fn dates_of(todos: &[Todo]) -> Vec<String> {
        todos.iter().filter_map(|t| t.due_date.clone()).collect()
    }

    #[test]
    fn the_one_four_eight_example_behaves_as_in_the_feedback() {
        let (services, clock, space) = setup();
        let water = todo(&services, &space, "Water the plants");
        let first = services
            .todos_set_repeat(
                &water.id,
                Some(chosen(&["2026-12-18", "2026-12-21", "2026-12-25"])),
            )
            .unwrap();
        assert_eq!(first.due_date.as_deref(), Some("2026-12-18"));
        let badges = services.series_badges(Some(&space)).unwrap();
        assert_eq!((badges[0].index, badges[0].total), (Some(1), Some(3)));

        // Done on the 18th: only the 21st shows, "2 of 3".
        clock.advance(days(2));
        services.todos_set_done(&first.id, true).unwrap();
        let shown = open(&services, &space);
        assert_eq!(dates_of(&shown), ["2026-12-21"]);
        assert_eq!(shown[0].title, "Water the plants");
        let badge = services
            .series_badges(Some(&space))
            .unwrap()
            .into_iter()
            .find(|b| b.todo_id == shown[0].id)
            .unwrap();
        assert_eq!(badge.index, Some(2));

        // Pewit closed until the 24th: the 21st is done late, the 25th is next (none made up).
        clock.advance(days(6));
        services.todos_set_done(&shown[0].id, true).unwrap();
        let last = open(&services, &space);
        assert_eq!(dates_of(&last), ["2026-12-25"]);
        services.todos_set_done(&last[0].id, true).unwrap();
        assert!(open(&services, &space).is_empty(), "the series is over");
    }

    #[test]
    fn completing_twice_or_with_an_open_occurrence_makes_no_second_one() {
        let (services, _, space) = setup();
        let t = todo(&services, &space, "Report");
        let rule = SeriesRule::Weekly {
            days: MONDAY,
            start: "2026-12-16".into(),
            end: None,
        };
        let first = services.todos_set_repeat(&t.id, Some(rule)).unwrap();
        assert_eq!(first.due_date.as_deref(), Some("2026-12-21"));
        services.todos_set_done(&first.id, true).unwrap();
        services.todos_set_done(&first.id, true).unwrap();
        assert_eq!(dates_of(&open(&services, &space)), ["2026-12-28"]);
    }

    #[test]
    fn undoing_a_completion_takes_back_the_occurrence_it_made_unless_edited() {
        let (services, clock, space) = setup();
        let t = todo(&services, &space, "Report");
        let first = services
            .todos_set_repeat(&t.id, Some(chosen(&["2026-12-16", "2026-12-17"])))
            .unwrap();
        services.todos_set_done(&first.id, true).unwrap();
        assert_eq!(open(&services, &space).len(), 1);
        services.todos_set_done(&first.id, false).unwrap();
        let shown = open(&services, &space);
        assert_eq!(dates_of(&shown), ["2026-12-16"]);
        assert!(
            services.trash_list().unwrap().is_empty(),
            "the made one is gone for good, not in Recently deleted"
        );

        // Edited in between: it stays.
        services.todos_set_done(&first.id, true).unwrap();
        clock.advance(minutes(1));
        let made = open(&services, &space).remove(0);
        services
            .todos_update(
                &made.id,
                TodoPatch {
                    title: Some("Report, the long one".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        services.todos_set_done(&first.id, false).unwrap();
        assert_eq!(open(&services, &space).len(), 2);
    }

    #[test]
    fn skipping_brings_the_next_and_can_be_undone() {
        let (services, _, space) = setup();
        let t = todo(&services, &space, "Gym");
        let first = services
            .todos_set_repeat(
                &t.id,
                Some(chosen(&["2026-12-16", "2026-12-18", "2026-12-21"])),
            )
            .unwrap();
        let skipped = services.todos_skip(&first.id).unwrap();
        let next = skipped.next.clone().unwrap();
        assert_eq!(next.due_date.as_deref(), Some("2026-12-18"));
        assert_eq!(dates_of(&open(&services, &space)), ["2026-12-18"]);

        services.todos_unskip(&first.id, Some(&next.id)).unwrap();
        assert_eq!(dates_of(&open(&services, &space)), ["2026-12-16"]);
        assert_eq!(
            services.todos_skip(&todo(&services, &space, "plain").id),
            Err(AppError::invalid(Field::Repeat, Reason::Invalid))
        );
    }

    #[test]
    fn deleting_the_open_one_deletes_the_series_and_restoring_brings_it_back() {
        let (services, _, space) = setup();
        let t = todo(&services, &space, "Gym");
        let first = services
            .todos_set_repeat(&t.id, Some(chosen(&["2026-12-16", "2026-12-18"])))
            .unwrap();
        let series_id = first.series_id.clone().unwrap();
        services.todos_delete(&first.id).unwrap();
        assert!(services.series_get(&series_id).is_err());
        services.todos_restore(&first.id).unwrap();
        assert!(services.series_get(&series_id).is_ok());

        services
            .todos_bulk(TodoBulk::Delete {
                ids: vec![first.id.clone()],
            })
            .unwrap();
        assert!(services.series_get(&series_id).is_err());
        services
            .todos_bulk(TodoBulk::Restore {
                ids: vec![first.id.clone()],
            })
            .unwrap();
        services
            .todos_bulk(TodoBulk::SetDone {
                ids: vec![first.id.clone()],
                done: true,
            })
            .unwrap();
        assert_eq!(dates_of(&open(&services, &space)), ["2026-12-18"]);
    }

    #[test]
    fn this_and_the_next_ones_carry_the_title_and_time() {
        let (services, _, space) = setup();
        let t = todo(&services, &space, "Standup");
        let first = services
            .todos_set_repeat(
                &t.id,
                Some(SeriesRule::Weekly {
                    days: 0b001_1111,
                    start: "2026-12-16".into(),
                    end: Some(SeriesEnd::After(3)),
                }),
            )
            .unwrap();
        // This one only: the next keeps the series' title.
        services
            .todos_update(
                &first.id,
                TodoPatch {
                    title: Some("Standup (moved)".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        services.todos_set_done(&first.id, true).unwrap();
        let second = open(&services, &space).remove(0);
        assert_eq!(second.title, "Standup");

        services
            .todos_update_series(
                &second.id,
                TodoPatch {
                    title: Some("Daily standup".into()),
                    due_time: Some("09:30".into()),
                    ..TodoPatch::default()
                },
            )
            .unwrap();
        services.todos_set_done(&second.id, true).unwrap();
        let third = open(&services, &space).remove(0);
        assert_eq!(
            (third.title.as_str(), third.due_time.as_deref()),
            ("Daily standup", Some("09:30"))
        );
        assert_eq!(third.due_date.as_deref(), Some("2026-12-18"));
    }

    #[test]
    fn a_rule_can_change_or_go_and_needs_a_date_to_come() {
        let (services, _, space) = setup();
        let t = todo(&services, &space, "Pay rent");
        assert_eq!(
            services.todos_set_repeat(&t.id, Some(chosen(&["2026-12-01"]))),
            Err(AppError::invalid(Field::Repeat, Reason::Invalid)),
            "every date has passed"
        );
        let first = services
            .todos_set_repeat(
                &t.id,
                Some(SeriesRule::Monthly {
                    days: vec![31],
                    start: "2026-12-16".into(),
                    end: None,
                }),
            )
            .unwrap();
        assert_eq!(first.due_date.as_deref(), Some("2026-12-31"));
        let changed = services
            .todos_set_repeat(
                &first.id,
                Some(SeriesRule::Monthly {
                    days: vec![20],
                    start: "2026-12-16".into(),
                    end: None,
                }),
            )
            .unwrap();
        assert_eq!(changed.series_id, first.series_id, "the same series");
        assert_eq!(changed.due_date.as_deref(), Some("2026-12-20"));

        let plain = services.todos_set_repeat(&first.id, None).unwrap();
        assert_eq!(plain.series_id, None);
        assert_eq!(plain.due_date.as_deref(), Some("2026-12-20"));
        services.todos_set_done(&plain.id, true).unwrap();
        assert!(open(&services, &space).is_empty());
    }
}
