//! Tells the user that reminders fired: a macOS notification, and an event so open panels can show
//! them. Nothing is asked of the user at launch: the system shows its own permission prompt (or
//! the Notifications settings apply) the first time a notification is sent, which is the first
//! reminder (AGENTS rule 3).
//!
//! The notification plugin has no click callback on macOS (D-035): a click only brings Pewit to the
//! front. The reminder itself waits in the panel until it is done or snoozed.

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

use crate::commands::{TIMER_CHANGED, changed};
use crate::domain::checkin::Checkin;
use crate::domain::error::Entity;
use crate::domain::findings::news::{News, Ready, Wrote, news};
use crate::domain::island::{IslandKind, stopped_notice};
use crate::domain::model::FiredReminder;
use crate::domain::prayer::ask::words as ask_words;
use crate::domain::prayer::remind::{IslandPrayer, words as prayer_words};
use crate::domain::timer::{MINUTE_MS, Timer, TimerKind, TimerPhase};
use crate::scheduler::Notifier;
use crate::services::{PrayerMeeting, PrayerNotice, PrayerQuestion};

use super::{finding_card, island, testing};

/// Sent to every window when reminders fire (the payload is a list of `FiredReminder`).
const REMINDERS_FIRED: &str = "reminders:fired";
/// Sent to every window when check-in drafts are made (the payload is a list of `Checkin`).
const CHECKINS_READY: &str = "checkins:ready";
/// More than this at once (the Mac was asleep for days) become one summary notification.
const MAX_SEPARATE: usize = 3;

/// One notification: a title and a body.
#[derive(Debug, PartialEq, Eq)]
struct Message {
    title: &'static str,
    body: String,
    /// The reminder it is about (none for a summary), for Done and Snooze in the island.
    reminder_id: Option<String>,
}

struct Words {
    reminder: &'static str,
    missed: &'static str,
    untitled: &'static str,
    many_title: &'static str,
}

fn words(language: &str) -> Words {
    if language.starts_with("id") {
        Words {
            reminder: "Pengingat",
            missed: "Pengingat terlewat",
            untitled: "(tanpa judul)",
            many_title: "Beberapa pengingat",
        }
    } else {
        Words {
            reminder: "Reminder",
            missed: "Missed reminder",
            untitled: "(untitled)",
            many_title: "Several reminders",
        }
    }
}

fn many_body(language: &str, count: usize) -> String {
    if language.starts_with("id") {
        format!("{count} pengingat lagi menunggu di Pewit")
    } else {
        format!("{count} more reminders are waiting in Pewit")
    }
}

/// The notifications for what fired: one each for the first few, then a single summary.
fn messages(language: &str, fired: &[FiredReminder]) -> Vec<Message> {
    let words = words(language);
    let mut messages: Vec<Message> = fired
        .iter()
        .take(MAX_SEPARATE)
        .map(|item| Message {
            title: if item.late {
                words.missed
            } else {
                words.reminder
            },
            body: if item.reminder.title.is_empty() {
                words.untitled.to_owned()
            } else {
                item.reminder.title.clone()
            },
            reminder_id: Some(item.reminder.id.clone()),
        })
        .collect();
    if fired.len() > MAX_SEPARATE {
        messages.push(Message {
            title: words.many_title,
            body: many_body(language, fired.len() - MAX_SEPARATE),
            reminder_id: None,
        });
    }
    messages
}

pub struct SystemNotifier {
    app: AppHandle,
}

impl SystemNotifier {
    pub fn new(app: AppHandle) -> Self {
        Self { app }
    }
}

fn checkin_message(language: &str, made: &[Checkin]) -> Message {
    let indonesian = language.starts_with("id");
    let title = if indonesian {
        "Check-in siap"
    } else {
        "Check-in ready"
    };
    let body = match made {
        [one] if !one.template_name.is_empty() => one.template_name.clone(),
        [_] => title.to_owned(),
        many if indonesian => format!("{} check-in menunggu di Pewit", many.len()),
        many => format!("{} check-ins are waiting in Pewit", many.len()),
    };
    Message {
        title,
        body,
        reminder_id: None,
    }
}

/// What to say when the timer ends: the todo it was for, else what kind of time is over.
fn timer_message(language: &str, timer: &Timer) -> Message {
    let indonesian = language.starts_with("id");
    let title = match (timer.kind, timer.phase, indonesian) {
        (TimerKind::Pomodoro, TimerPhase::Focus, false) => "Focus done: take a break",
        (TimerKind::Pomodoro, TimerPhase::Focus, true) => "Fokus selesai: istirahat dulu",
        (TimerKind::Pomodoro, TimerPhase::Break, false) => "Break over",
        (TimerKind::Pomodoro, TimerPhase::Break, true) => "Istirahat selesai",
        (_, _, false) => "Time is up",
        (_, _, true) => "Waktu habis",
    };
    let minutes = timer.duration_ms.unwrap_or_default() / MINUTE_MS;
    let body = match &timer.todo {
        Some(todo) if !todo.title.is_empty() => todo.title.clone(),
        _ if indonesian => format!("{minutes} menit"),
        _ => format!("{minutes} minutes"),
    };
    Message {
        title,
        body,
        reminder_id: None,
    }
}

/// Developers fixed findings or wrote about them (D-164, D-187): in the island when someone can see it, else a notification.
pub fn findings_answered(app: &AppHandle, ready: &[Ready], wrote: &[Wrote]) {
    let Some(news) = news(&super::locale::preferred_language(), ready, wrote) else {
        return;
    };
    if island::post_answered(app, &news) {
        return;
    }
    let News { title, detail, .. } = news;
    let shown = app
        .notification()
        .builder()
        .title(title)
        .body(detail)
        .show();
    if let Err(error) = shown {
        eprintln!("could not show a notification about findings: {error}");
    }
}

/// How long macOS may take to write its report about a run that ended.
const REPORT_WAIT: std::time::Duration = std::time::Duration::from_secs(20);

/// Says once, a little after the start, that the run before ended by itself. Only when there is a report: without one it was
/// most likely closed by force, which is no news. Settings, About has it either way. Not in a development build.
pub fn last_stop_soon(app: &AppHandle) {
    if cfg!(debug_assertions) || !super::last_run::noticed() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(REPORT_WAIT);
        let dir = app.state::<super::backup::DataDir>().0.clone();
        if super::last_run::last_stop(&dir).is_some_and(|stop| stop.report.is_some()) {
            let (title, detail) = stopped_notice(&super::locale::preferred_language());
            island::post(&app, IslandKind::Stopped, &title, &detail, None);
        }
    });
}

impl Notifier for SystemNotifier {
    fn prayers_near(&self, notices: &[PrayerNotice]) {
        let language = super::locale::preferred_language();
        for PrayerNotice {
            notice,
            place,
            zone,
        } in notices
        {
            let (title, detail) = prayer_words(&language, notice, place, *zone);
            let about = IslandPrayer {
                prayer: notice.slot.prayer,
                at: notice.slot.at,
            };
            if island::post_prayer(&self.app, &title, &detail, about) {
                continue;
            }
            // No sound here either.
            let shown = self
                .app
                .notification()
                .builder()
                .title(title)
                .body(detail)
                .show();
            if let Err(error) = shown {
                eprintln!("could not show a prayer notification: {error}");
            }
        }
    }

    fn prayer_asked(&self, question: &PrayerQuestion) {
        let PrayerQuestion {
            ask,
            minutes,
            later,
        } = question;
        let (title, detail) = ask_words(&super::locale::preferred_language(), ask, *minutes);
        if island::post_prayer_ask(&self.app, &title, &detail, ask.clone(), *later) {
            return;
        }
        // Without buttons: the question waits on Home. No sound here either.
        let shown = self
            .app
            .notification()
            .builder()
            .title(title)
            .body(detail)
            .show();
        if let Err(error) = shown {
            eprintln!("could not show a question about a prayer: {error}");
        }
    }

    fn prayer_in_meeting(&self, meeting: &PrayerMeeting) {
        let (title, detail) = meeting.words(&super::locale::preferred_language());
        if island::post_prayer_meeting(&self.app, &title, &detail, meeting.about()) {
            return;
        }
        let shown = self
            .app
            .notification()
            .builder()
            .title(title)
            .body(detail)
            .show();
        if let Err(error) = shown {
            eprintln!("could not show a notification about a meeting: {error}");
        }
    }

    fn finding_open(&self) -> bool {
        finding_card::any_open(&self.app)
    }

    fn testing_ended(&self) {
        // Said in the tab only: nobody was testing any more.
        testing::tell(&self.app);
    }

    fn timer_ended(&self, timer: &Timer) {
        // Windows first, so the pill and the tab show the end even if the notification is blocked.
        let _ = self.app.emit(TIMER_CHANGED, Some(timer));
        let message = timer_message(&super::locale::preferred_language(), timer);
        if island::post(
            &self.app,
            IslandKind::Timer,
            message.title,
            &message.body,
            None,
        ) {
            return;
        }
        let shown = self
            .app
            .notification()
            .builder()
            .title(message.title)
            .body(message.body)
            .show();
        if let Err(error) = shown {
            eprintln!("could not show a timer notification: {error}");
        }
    }

    fn checkins_ready(&self, made: &[Checkin]) {
        changed(
            &self.app,
            Entity::Checkin,
            made.iter().map(|item| item.id.clone()).collect(),
        );
        let _ = self.app.emit(CHECKINS_READY, made);
        let message = checkin_message(&super::locale::preferred_language(), made);
        // Shown in the island when someone can see it (D-073), else as a notification.
        if island::post(
            &self.app,
            IslandKind::Checkin,
            message.title,
            &message.body,
            None,
        ) {
            return;
        }
        let shown = self
            .app
            .notification()
            .builder()
            .title(message.title)
            .body(message.body)
            .show();
        if let Err(error) = shown {
            eprintln!("could not show a check-in notification: {error}");
        }
    }

    fn deliver(&self, fired: &[FiredReminder]) {
        // Windows first, so the panel shows what fired even if the notification is blocked.
        changed(
            &self.app,
            Entity::Reminder,
            fired.iter().map(|item| item.reminder.id.clone()).collect(),
        );
        let _ = self.app.emit(REMINDERS_FIRED, fired);
        let language = super::locale::preferred_language();
        for message in messages(&language, fired) {
            if island::post(
                &self.app,
                IslandKind::Reminder,
                message.title,
                &message.body,
                message.reminder_id,
            ) {
                continue;
            }
            let shown = self
                .app
                .notification()
                .builder()
                .title(message.title)
                .body(message.body)
                .show();
            if let Err(error) = shown {
                eprintln!("could not show a reminder notification: {error}");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::model::{Reminder, ReminderState, RepeatKind};

    fn fired(title: &str, late: bool) -> FiredReminder {
        FiredReminder {
            late,
            reminder: Reminder {
                id: title.into(),
                target: None,
                title: title.into(),
                space_id: None,
                date: "2026-12-16".into(),
                time: "09:00".into(),
                repeat: RepeatKind::None,
                repeat_days: 0,
                due_at: 0,
                state: ReminderState::Notified,
                created_at: 0,
                updated_at: 0,
            },
        }
    }

    #[test]
    fn one_reminder_is_one_notification_in_the_language_of_the_user() {
        let english = messages("en-US", &[fired("call vendor", false)]);
        assert_eq!(
            english,
            [Message {
                title: "Reminder",
                body: "call vendor".into(),
                reminder_id: Some("call vendor".into()),
            }]
        );
        let indonesian = messages("id-ID", &[fired("telepon vendor", false)]);
        assert_eq!(indonesian[0].title, "Pengingat");
    }

    #[test]
    fn a_late_reminder_says_it_was_missed_and_an_empty_title_is_covered() {
        let items = [fired("", true)];
        let english = messages("en", &items);
        assert_eq!(english[0].title, "Missed reminder");
        assert_eq!(english[0].body, "(untitled)");
        assert_eq!(messages("id", &items)[0].title, "Pengingat terlewat");
    }

    #[test]
    fn the_end_of_a_timer_names_its_todo_or_its_length() {
        use crate::domain::timer::{TimerAction, TimerTodo, apply};
        let start = |kind, minutes, todo| {
            apply(
                None,
                TimerAction::Start {
                    kind,
                    minutes,
                    todo,
                },
                0,
            )
            .unwrap()
            .unwrap()
        };
        let plain = start(TimerKind::Countdown, Some(10), None);
        assert_eq!(timer_message("en", &plain).body, "10 minutes");
        assert_eq!(timer_message("id", &plain).title, "Waktu habis");
        let todo = TimerTodo {
            id: "t".into(),
            title: "write report".into(),
        };
        let focus = start(TimerKind::Pomodoro, None, Some(todo));
        let message = timer_message("en", &focus);
        assert_eq!(message.title, "Focus done: take a break");
        assert_eq!(message.body, "write report");
    }

    #[test]
    fn many_at_once_become_a_few_and_a_summary() {
        let many: Vec<FiredReminder> = (0..10).map(|n| fired(&format!("r{n}"), true)).collect();
        let shown = messages("en", &many);
        assert_eq!(shown.len(), MAX_SEPARATE + 1);
        assert_eq!(shown[0].body, "r0");
        assert_eq!(shown[MAX_SEPARATE].title, "Several reminders");
        assert_eq!(
            shown[MAX_SEPARATE].body,
            "7 more reminders are waiting in Pewit"
        );
        assert_eq!(
            messages("en", &many[..MAX_SEPARATE]).len(),
            MAX_SEPARATE,
            "no summary for three"
        );
        assert!(messages("en", &[]).is_empty());
    }
}
