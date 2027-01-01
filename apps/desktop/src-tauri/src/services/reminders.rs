//! Reminders: create, change, snooze, finish, delete and undo, and what the scheduler needs (when
//! the next one is due, and which ones just fired).

use rusqlite::Transaction;

use super::{IdGen, Moment, Services};
use crate::domain::civil::{format_date, format_hm};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::model::{
    FiredReminder, NewReminder, Reminder, ReminderLine, ReminderPatch, ReminderState,
    ReminderTarget, RepeatKind, SnoozePreset, TargetKind,
};
use crate::domain::recurrence::Repeat;
use crate::domain::reminders::parse_line;
use crate::domain::reminders::{
    LATE_AFTER_MS, due_at, next_when, parse_when, repeat_from_parts, snooze_until,
};
use crate::domain::validation;
use crate::domain::zone::Zone;
use crate::store::reminders::{self as store, Stored};

fn entity_of(kind: TargetKind) -> Entity {
    match kind {
        TargetKind::Todo => Entity::Todo,
        TargetKind::Note => Entity::Note,
        TargetKind::Doc => Entity::Doc,
    }
}

fn existing(conn: &rusqlite::Connection, id: &str) -> Result<Stored, AppError> {
    store::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Reminder))
}

/// The reminder as the UI sees it. `None` for a row whose date or time cannot be read (it can
/// never fire, and must not stop the others from doing so).
fn view(zone: &dyn Zone, stored: &Stored) -> Option<Reminder> {
    let when = parse_when(&stored.date, &stored.time)?;
    Some(Reminder {
        id: stored.id.clone(),
        target: stored.target.clone(),
        title: stored.title.clone(),
        space_id: stored.space_id.clone(),
        date: stored.date.clone(),
        time: stored.time.clone(),
        repeat: stored.repeat,
        repeat_days: stored.repeat_days,
        due_at: due_at(zone, when, stored.snoozed_until),
        state: if stored.notified_at.is_some() {
            ReminderState::Notified
        } else {
            ReminderState::Scheduled
        },
        created_at: stored.created_at,
        updated_at: stored.updated_at,
    })
}

fn views(zone: &dyn Zone, rows: &[Stored]) -> Vec<Reminder> {
    let mut reminders: Vec<Reminder> = rows.iter().filter_map(|row| view(zone, row)).collect();
    reminders.sort_by(|a, b| a.due_at.cmp(&b.due_at).then_with(|| a.id.cmp(&b.id)));
    reminders
}

pub(super) fn shown(zone: &dyn Zone, stored: &Stored) -> Result<Reminder, AppError> {
    view(zone, stored).ok_or_else(|| AppError::invalid(Field::Due, Reason::Invalid))
}

impl Services {
    /// Open reminders, soonest first; only those about `target` when one is given.
    pub fn reminders_list(
        &self,
        target: Option<&ReminderTarget>,
    ) -> Result<Vec<Reminder>, AppError> {
        self.read(|conn, _| {
            let rows = store::list_open(conn)?;
            let rows: Vec<Stored> = rows
                .into_iter()
                .filter(|row| target.is_none() || row.target.as_ref() == target)
                .collect();
            Ok(views(self.clock.zone(), &rows))
        })
    }

    /// What a quick-add line would become if it is a reminder, without saving anything.
    pub fn reminders_parse(&self, text: &str) -> Result<ReminderLine, AppError> {
        self.read(|_, moment| Ok(parse_line(text, moment.local_minute())))
    }

    /// "remind me to call vendor tomorrow 9am" as a standalone reminder.
    pub fn reminders_quick_add(&self, text: &str) -> Result<Reminder, AppError> {
        match self.reminders_parse(text)? {
            ReminderLine::Reminder { title, date, time } => self.reminders_create(NewReminder {
                target: None,
                title: Some(title),
                date,
                time,
                repeat: RepeatKind::None,
                repeat_days: 0,
            }),
            ReminderLine::NeedsTime => Err(AppError::invalid(Field::Due, Reason::Empty)),
            ReminderLine::NotAReminder => Err(AppError::invalid(Field::Title, Reason::Invalid)),
        }
    }

    pub fn reminders_create(&self, new: NewReminder) -> Result<Reminder, AppError> {
        self.write(|tx, moment, ids| self.create_reminder_tx(tx, moment, ids, &new))
    }

    /// `reminders_create` inside a transaction the caller holds.
    pub(super) fn create_reminder_tx(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        ids: &dyn IdGen,
        new: &NewReminder,
    ) -> Result<Reminder, AppError> {
        repeat_from_parts(new.repeat, new.repeat_days)?;
        let (date, time) = validation::reminder_when(&new.date, &new.time)?;
        // A linked reminder shows the title of its target; only a standalone one owns a title.
        let own_title = match &new.target {
            Some(_) => String::new(),
            None => validation::reminder_title(new.title.as_deref().unwrap_or_default())?,
        };
        if let Some(target) = &new.target {
            if !store::target_exists(tx, target)? {
                return Err(AppError::not_found(entity_of(target.kind)));
            }
            if store::open_for_target(tx, target, None)?.is_some() {
                return Err(AppError::Conflict {
                    entity: Entity::Reminder,
                });
            }
        }
        let id = ids.new_id();
        store::insert(
            tx,
            &Stored {
                id: id.clone(),
                target: new.target.clone(),
                own_title: own_title.clone(),
                title: own_title,
                space_id: None,
                date,
                time,
                repeat: new.repeat,
                repeat_days: new.repeat_days,
                snoozed_until: None,
                notified_at: None,
                created_at: moment.now_ms,
                updated_at: moment.now_ms,
            },
        )?;
        shown(self.clock.zone(), &existing(tx, &id)?)
    }

    pub fn reminders_update(&self, id: &str, patch: ReminderPatch) -> Result<Reminder, AppError> {
        self.write(|tx, moment, _| self.update_reminder_tx(tx, moment, id, &patch))
    }

    /// `reminders_update` inside a transaction the caller holds.
    pub(super) fn update_reminder_tx(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        id: &str,
        patch: &ReminderPatch,
    ) -> Result<Reminder, AppError> {
        let title = patch
            .title
            .as_deref()
            .map(validation::reminder_title)
            .transpose()?;
        let mut reminder = existing(tx, id)?;
        if let Some(title) = title {
            // The title of a linked reminder is the title of its target.
            if reminder.target.is_some() {
                return Err(AppError::invalid(Field::Title, Reason::Invalid));
            }
            reminder.own_title.clone_from(&title);
            reminder.title = title;
        }

        let before = (
            reminder.date.clone(),
            reminder.time.clone(),
            reminder.repeat,
            reminder.repeat_days,
        );
        if patch.date.is_some() || patch.time.is_some() {
            let (date, time) = validation::reminder_when(
                patch.date.as_deref().unwrap_or(&reminder.date),
                patch.time.as_deref().unwrap_or(&reminder.time),
            )?;
            reminder.date = date;
            reminder.time = time;
        }
        if patch.repeat.is_some() || patch.repeat_days.is_some() {
            let kind = patch.repeat.unwrap_or(reminder.repeat);
            // Days only mean something for a weekly repeat; keep them if it stays weekly.
            let days = patch.repeat_days.unwrap_or(if kind == RepeatKind::Weekly {
                reminder.repeat_days
            } else {
                0
            });
            repeat_from_parts(kind, days)?;
            reminder.repeat = kind;
            reminder.repeat_days = days;
        }
        let after = (
            reminder.date.clone(),
            reminder.time.clone(),
            reminder.repeat,
            reminder.repeat_days,
        );
        if before != after {
            // A new time is a new reminder: forget the snooze and the notification.
            reminder.snoozed_until = None;
            reminder.notified_at = None;
        }
        reminder.updated_at = moment.now_ms;
        store::update(tx, &reminder)?;
        shown(self.clock.zone(), &existing(tx, id)?)
    }

    /// Asks to be reminded again later; the reminder is scheduled again.
    pub fn reminders_snooze(&self, id: &str, preset: SnoozePreset) -> Result<Reminder, AppError> {
        self.write(|tx, moment, _| {
            let mut reminder = existing(tx, id)?;
            reminder.snoozed_until = Some(snooze_until(preset, moment.now_ms, self.clock.zone()));
            reminder.notified_at = None;
            reminder.updated_at = moment.now_ms;
            store::update(tx, &reminder)?;
            shown(self.clock.zone(), &existing(tx, id)?)
        })
    }

    /// Marks the reminder done. A repeating one moves to its next time and is returned; a
    /// single one is finished and nothing is returned.
    pub fn reminders_done(&self, id: &str) -> Result<Option<Reminder>, AppError> {
        self.write(|tx, moment, _| self.done_reminder_tx(tx, moment, id))
    }

    /// `reminders_done` inside a transaction the caller holds.
    pub(super) fn done_reminder_tx(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        id: &str,
    ) -> Result<Option<Reminder>, AppError> {
        let mut reminder = existing(tx, id)?;
        let when = parse_when(&reminder.date, &reminder.time)
            .ok_or_else(|| AppError::invalid(Field::Due, Reason::Invalid))?;
        let repeat =
            repeat_from_parts(reminder.repeat, reminder.repeat_days).unwrap_or(Repeat::None);
        match next_when(repeat, when, moment.local) {
            Some(next) => {
                reminder.date = format_date(next.date());
                reminder.time = format_hm(next.time());
                reminder.snoozed_until = None;
                reminder.notified_at = None;
                reminder.updated_at = moment.now_ms;
                store::update(tx, &reminder)?;
                Ok(Some(shown(self.clock.zone(), &existing(tx, id)?)?))
            }
            None => {
                store::set_done(tx, id, moment.now_ms)?;
                Ok(None)
            }
        }
    }

    pub fn reminders_delete(&self, id: &str) -> Result<Reminder, AppError> {
        self.write(|tx, moment, _| self.delete_reminder_tx(tx, moment, id))
    }

    /// `reminders_delete` inside a transaction the caller holds.
    pub(super) fn delete_reminder_tx(
        &self,
        tx: &Transaction<'_>,
        moment: &Moment,
        id: &str,
    ) -> Result<Reminder, AppError> {
        let reminder = shown(self.clock.zone(), &existing(tx, id)?)?;
        store::set_deleted(tx, id, Some(moment.now_ms), moment.now_ms)?;
        Ok(reminder)
    }

    pub fn reminders_restore(&self, id: &str) -> Result<Reminder, AppError> {
        self.write(|tx, moment, _| {
            let deleted =
                store::get_deleted(tx, id)?.ok_or_else(|| AppError::not_found(Entity::Reminder))?;
            if let Some(target) = &deleted.target
                && store::open_for_target(tx, target, Some(id))?.is_some()
            {
                return Err(AppError::Conflict {
                    entity: Entity::Reminder,
                });
            }
            store::set_deleted(tx, id, None, moment.now_ms)?;
            shown(self.clock.zone(), &existing(tx, id)?)
        })
    }

    /// When the scheduler has to wake up next: the soonest due instant among the reminders that
    /// have not fired yet. `None` when nothing is waiting.
    pub fn reminders_next_due(&self) -> Result<Option<i64>, AppError> {
        self.read(|conn, _| {
            let waiting: Vec<Stored> = store::list_open(conn)?
                .into_iter()
                .filter(|row| row.notified_at.is_none())
                .collect();
            Ok(views(self.clock.zone(), &waiting)
                .first()
                .map(|reminder| reminder.due_at))
        })
    }

    /// Takes the reminders that are due: marks them as notified (so each fires once) and returns
    /// them, oldest first. A reminder that waited a long time is flagged `late`. Missed
    /// occurrences of a repeating reminder fire once, not once each.
    pub fn reminders_fire_due(&self) -> Result<Vec<FiredReminder>, AppError> {
        self.write(|tx, moment, _| {
            let zone = self.clock.zone();
            let waiting: Vec<Stored> = store::list_open(tx)?
                .into_iter()
                .filter(|row| row.notified_at.is_none())
                .collect();
            let mut fired = Vec::new();
            for reminder in views(zone, &waiting) {
                if reminder.due_at > moment.now_ms {
                    break;
                }
                let Some(mut stored) = waiting.iter().find(|row| row.id == reminder.id).cloned()
                else {
                    continue;
                };
                stored.notified_at = Some(moment.now_ms);
                store::update(tx, &stored)?;
                fired.push(FiredReminder {
                    late: moment.now_ms - reminder.due_at > LATE_AFTER_MS,
                    reminder: Reminder {
                        state: ReminderState::Notified,
                        ..reminder
                    },
                });
            }
            Ok(fired)
        })
    }
}

#[cfg(test)]
mod tests {
    use crate::domain::civil::{days, hours, minutes};

    use super::*;
    use crate::domain::clock::testing::FixedClock;
    use crate::domain::model::{NewNote, NewSpace, NewTodo};
    use crate::services::testing::fixture;

    // The fixture clock: Wednesday 16 December 2026, 10:00, in a zone that is UTC.

    fn setup() -> (Services, std::sync::Arc<FixedClock>, String) {
        let (services, clock) = fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap();
        (services, clock, space.id)
    }

    fn standalone(title: &str, date: &str, time: &str) -> NewReminder {
        NewReminder {
            target: None,
            title: Some(title.into()),
            date: date.into(),
            time: time.into(),
            repeat: RepeatKind::None,
            repeat_days: 0,
        }
    }

    fn todo(services: &Services, space: &str, title: &str) -> ReminderTarget {
        let todo = services
            .todos_create(NewTodo {
                space_id: space.into(),
                title: title.into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap();
        ReminderTarget {
            kind: TargetKind::Todo,
            id: todo.id,
        }
    }

    fn linked(target: &ReminderTarget, date: &str, time: &str) -> NewReminder {
        NewReminder {
            target: Some(target.clone()),
            title: None,
            ..standalone("", date, time)
        }
    }

    #[test]
    fn a_standalone_reminder_is_created_and_listed_soonest_first() {
        let (services, _, _) = setup();
        let late = services
            .reminders_create(standalone("  call   vendor ", "2026-12-17", "09:00"))
            .unwrap();
        let soon = services
            .reminders_create(standalone("stand up", "2026-12-16", "11:30"))
            .unwrap();
        assert_eq!(late.title, "call vendor");
        assert_eq!(late.state, ReminderState::Scheduled);
        assert!(late.target.is_none() && late.space_id.is_none());
        let list = services.reminders_list(None).unwrap();
        assert_eq!(
            list.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(),
            [soon.id.as_str(), late.id.as_str()]
        );
        assert_eq!(soon.due_at % 86_400_000, (11 * 60 + 30) * 60_000);
    }

    #[test]
    fn a_quick_add_line_makes_a_standalone_reminder() {
        let (services, _, _) = setup();
        let reminder = services
            .reminders_quick_add("remind me to call vendor tomorrow 9am")
            .unwrap();
        assert_eq!(reminder.title, "call vendor");
        assert_eq!(
            (reminder.date.as_str(), reminder.time.as_str()),
            ("2026-12-17", "09:00")
        );
        assert_eq!(
            services.reminders_quick_add("remind me to call vendor"),
            Err(AppError::invalid(Field::Due, Reason::Empty))
        );
        assert_eq!(
            services.reminders_quick_add("call vendor"),
            Err(AppError::invalid(Field::Title, Reason::Invalid))
        );
        assert_eq!(services.reminders_list(None).unwrap().len(), 1);
        assert!(matches!(
            services.reminders_parse("remind me tomorrow 9am").unwrap(),
            ReminderLine::Reminder { .. }
        ));
    }

    #[test]
    fn bad_input_is_refused_with_the_field_named() {
        let (services, _, _) = setup();
        let invalid = |field, reason| Err(AppError::invalid(field, reason));
        assert_eq!(
            services.reminders_create(standalone("  ", "2026-12-17", "09:00")),
            invalid(Field::Title, Reason::Empty)
        );
        assert_eq!(
            services.reminders_create(standalone("x", "2026-13-17", "09:00")),
            invalid(Field::Due, Reason::Invalid)
        );
        assert_eq!(
            services.reminders_create(standalone("x", "2026-12-17", "")),
            invalid(Field::Due, Reason::Invalid),
            "a time is required"
        );
        let mut weekly = standalone("x", "2026-12-17", "09:00");
        weekly.repeat = RepeatKind::Weekly;
        assert_eq!(
            services.reminders_create(weekly),
            invalid(Field::Repeat, Reason::Invalid),
            "weekly needs days"
        );
        assert!(services.reminders_list(None).unwrap().is_empty());
    }

    #[test]
    fn a_linked_reminder_follows_the_title_and_space_of_its_target() {
        let (services, _, space) = setup();
        let target = todo(&services, &space, "pay rent");
        let reminder = services
            .reminders_create(linked(&target, "2026-12-17", "09:00"))
            .unwrap();
        assert_eq!(reminder.title, "pay rent");
        assert_eq!(reminder.space_id.as_deref(), Some(space.as_str()));
        services
            .todos_update(
                &target.id,
                crate::domain::model::TodoPatch {
                    title: Some("pay the rent".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            services.reminders_list(None).unwrap()[0].title,
            "pay the rent"
        );
    }

    #[test]
    fn a_reminder_needs_a_target_that_exists_and_only_one_per_target() {
        let (services, _, space) = setup();
        let missing = ReminderTarget {
            kind: TargetKind::Note,
            id: "nope".into(),
        };
        assert_eq!(
            services.reminders_create(linked(&missing, "2026-12-17", "09:00")),
            Err(AppError::not_found(Entity::Note))
        );
        let target = todo(&services, &space, "x");
        services
            .reminders_create(linked(&target, "2026-12-17", "09:00"))
            .unwrap();
        assert_eq!(
            services.reminders_create(linked(&target, "2026-12-18", "09:00")),
            Err(AppError::Conflict {
                entity: Entity::Reminder
            })
        );
        assert_eq!(services.reminders_list(Some(&target)).unwrap().len(), 1);
    }

    #[test]
    fn a_reminder_is_silent_while_its_target_is_deleted_or_done() {
        let (services, _, space) = setup();
        let target = todo(&services, &space, "x");
        services
            .reminders_create(linked(&target, "2026-12-16", "10:00"))
            .unwrap();
        services.todos_set_done(&target.id, true).unwrap();
        assert!(services.reminders_list(None).unwrap().is_empty());
        assert_eq!(services.reminders_next_due().unwrap(), None);
        assert!(services.reminders_fire_due().unwrap().is_empty());
        services.todos_set_done(&target.id, false).unwrap();
        assert_eq!(services.reminders_list(None).unwrap().len(), 1);
        services.todos_delete(&target.id).unwrap();
        assert!(services.reminders_list(None).unwrap().is_empty());
        services.todos_restore(&target.id).unwrap();
        assert_eq!(services.reminders_list(None).unwrap().len(), 1);
    }

    #[test]
    fn a_note_can_have_a_reminder_too() {
        let (services, _, space) = setup();
        let note = services
            .notes_create(NewNote {
                space_id: space,
                title: Some("Ideas".into()),
                body: None,
            })
            .unwrap();
        let target = ReminderTarget {
            kind: TargetKind::Note,
            id: note.id,
        };
        let reminder = services
            .reminders_create(linked(&target, "2026-12-17", "09:00"))
            .unwrap();
        assert_eq!(reminder.title, "Ideas");
    }

    #[test]
    fn a_reminder_fires_once_when_due_and_not_before() {
        let (services, clock, _) = setup();
        let reminder = services
            .reminders_create(standalone("call", "2026-12-16", "10:30"))
            .unwrap();
        assert_eq!(
            services.reminders_next_due().unwrap(),
            Some(reminder.due_at)
        );
        assert!(services.reminders_fire_due().unwrap().is_empty());

        clock.advance(minutes(30));
        let fired = services.reminders_fire_due().unwrap();
        assert_eq!(fired.len(), 1);
        assert_eq!(fired[0].reminder.id, reminder.id);
        assert!(!fired[0].late, "on time");
        assert_eq!(fired[0].reminder.state, ReminderState::Notified);

        assert!(
            services.reminders_fire_due().unwrap().is_empty(),
            "only once"
        );
        assert_eq!(
            services.reminders_next_due().unwrap(),
            None,
            "nothing is waiting"
        );
        assert_eq!(
            services.reminders_list(None).unwrap()[0].state,
            ReminderState::Notified,
            "it stays in the list until the user deals with it"
        );
    }

    #[test]
    fn a_reminder_that_waited_long_is_late_and_fires_in_order() {
        let (services, clock, _) = setup();
        let second = services
            .reminders_create(standalone("second", "2026-12-16", "10:20"))
            .unwrap();
        let first = services
            .reminders_create(standalone("first", "2026-12-16", "10:10"))
            .unwrap();
        clock.advance(hours(3)); // the Mac slept
        let fired = services.reminders_fire_due().unwrap();
        assert_eq!(
            fired
                .iter()
                .map(|f| f.reminder.id.as_str())
                .collect::<Vec<_>>(),
            [first.id.as_str(), second.id.as_str()]
        );
        assert!(fired.iter().all(|f| f.late));
    }

    #[test]
    fn a_missed_repeating_reminder_fires_once_and_done_skips_to_the_future() {
        let (services, clock, _) = setup();
        let mut daily = standalone("standup", "2026-12-10", "09:00");
        daily.repeat = RepeatKind::Daily;
        let reminder = services.reminders_create(daily).unwrap();
        // Closed for six days: it fires once, not six times.
        assert_eq!(services.reminders_fire_due().unwrap().len(), 1);
        assert!(services.reminders_fire_due().unwrap().is_empty());
        let next = services.reminders_done(&reminder.id).unwrap().unwrap();
        assert_eq!(
            (next.date.as_str(), next.time.as_str()),
            ("2026-12-17", "09:00")
        );
        assert_eq!(next.state, ReminderState::Scheduled);
        clock.advance(days(1));
        assert_eq!(
            services.reminders_fire_due().unwrap().len(),
            1,
            "and it comes again"
        );
    }

    #[test]
    fn done_finishes_a_single_reminder() {
        let (services, _, _) = setup();
        let reminder = services
            .reminders_create(standalone("once", "2026-12-16", "09:00"))
            .unwrap();
        assert_eq!(services.reminders_done(&reminder.id).unwrap(), None);
        assert!(services.reminders_list(None).unwrap().is_empty());
        assert_eq!(
            services.reminders_done(&reminder.id),
            Err(AppError::not_found(Entity::Reminder))
        );
    }

    #[test]
    fn snooze_schedules_it_again_for_later() {
        let (services, clock, _) = setup();
        let reminder = services
            .reminders_create(standalone("call", "2026-12-16", "09:00"))
            .unwrap();
        services.reminders_fire_due().unwrap();
        let now = clock.now_ms_for_test();
        let snoozed = services
            .reminders_snooze(&reminder.id, SnoozePreset::TenMinutes)
            .unwrap();
        assert_eq!(snoozed.state, ReminderState::Scheduled);
        assert_eq!(snoozed.due_at, now + 600_000);
        assert!(services.reminders_fire_due().unwrap().is_empty());
        clock.advance(minutes(10));
        assert_eq!(services.reminders_fire_due().unwrap().len(), 1);
    }

    #[test]
    fn changing_the_time_cancels_a_snooze_and_arms_it_again() {
        let (services, clock, _) = setup();
        let reminder = services
            .reminders_create(standalone("call", "2026-12-16", "09:00"))
            .unwrap();
        services.reminders_fire_due().unwrap();
        services
            .reminders_snooze(&reminder.id, SnoozePreset::Tomorrow)
            .unwrap();
        let moved = services
            .reminders_update(
                &reminder.id,
                ReminderPatch {
                    time: Some("10:05".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(moved.due_at, clock.now_ms_for_test() + 5 * 60_000);
        assert_eq!(moved.state, ReminderState::Scheduled);
    }

    #[test]
    fn renaming_keeps_the_state_and_a_linked_reminder_cannot_be_renamed() {
        let (services, _, space) = setup();
        let reminder = services
            .reminders_create(standalone("call", "2026-12-16", "09:00"))
            .unwrap();
        services.reminders_fire_due().unwrap();
        let renamed = services
            .reminders_update(
                &reminder.id,
                ReminderPatch {
                    title: Some("call Sam".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(renamed.title, "call Sam");
        assert_eq!(renamed.state, ReminderState::Notified);

        let target = todo(&services, &space, "x");
        let linked_reminder = services
            .reminders_create(linked(&target, "2026-12-17", "09:00"))
            .unwrap();
        assert_eq!(
            services.reminders_update(
                &linked_reminder.id,
                ReminderPatch {
                    title: Some("y".into()),
                    ..Default::default()
                }
            ),
            Err(AppError::invalid(Field::Title, Reason::Invalid))
        );
    }

    #[test]
    fn the_repeat_can_be_changed_and_its_days_follow_it() {
        let (services, _, _) = setup();
        let reminder = services
            .reminders_create(standalone("gym", "2026-12-17", "18:00"))
            .unwrap();
        let weekly = services
            .reminders_update(
                &reminder.id,
                ReminderPatch {
                    repeat: Some(RepeatKind::Weekly),
                    repeat_days: Some(0b000_0101),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!((weekly.repeat, weekly.repeat_days), (RepeatKind::Weekly, 5));
        let daily = services
            .reminders_update(
                &reminder.id,
                ReminderPatch {
                    repeat: Some(RepeatKind::Daily),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!((daily.repeat, daily.repeat_days), (RepeatKind::Daily, 0));
        assert_eq!(
            services.reminders_update(
                &reminder.id,
                ReminderPatch {
                    repeat: Some(RepeatKind::Weekly),
                    ..Default::default()
                }
            ),
            Err(AppError::invalid(Field::Repeat, Reason::Invalid)),
            "weekly without days"
        );
    }

    #[test]
    fn delete_and_restore_round_trip() {
        let (services, _, space) = setup();
        let target = todo(&services, &space, "x");
        let reminder = services
            .reminders_create(linked(&target, "2026-12-17", "09:00"))
            .unwrap();
        services.reminders_delete(&reminder.id).unwrap();
        assert!(services.reminders_list(None).unwrap().is_empty());
        assert_eq!(services.reminders_next_due().unwrap(), None);
        // A new one took its place while it was gone: restoring would make two.
        let replacement = services
            .reminders_create(linked(&target, "2026-12-18", "09:00"))
            .unwrap();
        assert_eq!(
            services.reminders_restore(&reminder.id),
            Err(AppError::Conflict {
                entity: Entity::Reminder
            })
        );
        services.reminders_delete(&replacement.id).unwrap();
        assert_eq!(
            services.reminders_restore(&reminder.id).unwrap().id,
            reminder.id
        );
        assert_eq!(
            services.reminders_restore("nope"),
            Err(AppError::not_found(Entity::Reminder))
        );
    }

    #[test]
    fn a_row_with_unreadable_text_never_stops_the_others() {
        let (services, clock, _) = setup();
        let good = services
            .reminders_create(standalone("good", "2026-12-16", "10:00"))
            .unwrap();
        services
            .write(|tx, _, _| {
                tx.execute(
                    "INSERT INTO reminders (id, title, fire_date, fire_time, created_at, updated_at)
                     VALUES ('bad', 'bad', 'oops', '??', 0, 0)",
                    [],
                )?;
                Ok(())
            })
            .unwrap();
        clock.advance(minutes(1));
        let fired = services.reminders_fire_due().unwrap();
        assert_eq!(fired.len(), 1);
        assert_eq!(fired[0].reminder.id, good.id);
        assert_eq!(services.reminders_list(None).unwrap().len(), 1);
    }
}
