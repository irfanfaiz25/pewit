//! A todo with a time reminds you: the reminder follows the todo's due date and time.
//!
//! The reminder is an ordinary linked reminder (no new table). Pewit only changes a reminder that
//! still fires at the todo's *previous* due time, so a reminder the user set by hand for another
//! moment is never rewritten or removed behind their back. A todo that is done or deleted is
//! already silenced by the store, so it needs nothing here.

use super::{IdGen, Moment};
use crate::domain::error::AppError;
use crate::domain::model::{ReminderTarget, RepeatKind, TargetKind, Todo};
use crate::domain::reminders::{due_at, parse_when};
use crate::domain::zone::Zone;
use crate::store::reminders::{self as store, Stored};
use crate::store::settings;

/// The `settings` key of "Remind me at a todo's time". Anything but `"false"` means on.
pub const SETTING: &str = "todo_time_reminder";

/// Whether a todo's time makes a reminder by default.
pub fn enabled(conn: &rusqlite::Connection) -> Result<bool, AppError> {
    Ok(settings::get(conn, SETTING)?.as_deref() != Some("false"))
}

/// The date and time a todo is due at, when it has both.
pub fn due_pair(todo: &Todo) -> Option<(String, String)> {
    Some((todo.due_date.clone()?, todo.due_time.clone()?))
}

/// Brings the reminder of `todo` in line with its due time. `before` is the due time it had
/// before this change (`None` for a new todo). A reminder is only *created* when `create` is
/// set and the moment is still ahead.
pub fn sync(
    tx: &rusqlite::Transaction<'_>,
    moment: &Moment,
    ids: &dyn IdGen,
    zone: &dyn Zone,
    todo: &Todo,
    before: Option<(String, String)>,
    create: bool,
) -> Result<(), AppError> {
    let target = ReminderTarget {
        kind: TargetKind::Todo,
        id: todo.id.clone(),
    };
    let wanted = due_pair(todo);
    let open = match store::open_for_target(tx, &target, None)? {
        Some(id) => store::get(tx, &id)?,
        None => None,
    };
    match (open, wanted) {
        (Some(mut reminder), wanted) => {
            let ours = before.as_ref() == Some(&(reminder.date.clone(), reminder.time.clone()))
                && reminder.repeat == RepeatKind::None;
            if !ours {
                return Ok(());
            }
            match wanted {
                None => store::set_deleted(tx, &reminder.id, Some(moment.now_ms), moment.now_ms)?,
                Some((date, time))
                    if (date.clone(), time.clone())
                        != (reminder.date.clone(), reminder.time.clone()) =>
                {
                    reminder.date = date;
                    reminder.time = time;
                    reminder.snoozed_until = None;
                    reminder.notified_at = None;
                    reminder.updated_at = moment.now_ms;
                    store::update(tx, &reminder)?;
                }
                Some(_) => {}
            }
        }
        (None, Some((date, time))) if create => {
            let ahead = parse_when(&date, &time)
                .is_some_and(|when| due_at(zone, when, None) > moment.now_ms);
            if ahead {
                store::insert(
                    tx,
                    &Stored {
                        id: ids.new_id(),
                        target: Some(target),
                        own_title: String::new(),
                        title: String::new(),
                        space_id: None,
                        date,
                        time,
                        repeat: RepeatKind::None,
                        repeat_days: 0,
                        snoozed_until: None,
                        notified_at: None,
                        created_at: moment.now_ms,
                        updated_at: moment.now_ms,
                    },
                )?;
            }
        }
        (None, _) => {}
    }
    Ok(())
}
