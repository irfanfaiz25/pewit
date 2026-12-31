//! What a name, a title, a date or a query may look like. Every check returns the cleaned value or
//! an `AppError::Invalid` naming the field, so the UI can say what is wrong.

use super::civil::{format_date, format_hm, parse_date, parse_hm};

use super::error::{AppError, Field, Reason};
use super::findings::page::MAX_ADDRESS;
use super::findings::talk::tidy;
use super::model::{SeriesEnd, SeriesRule, TodoBulk};

pub const MAX_NAME: usize = 60;
pub const MAX_TODO_TITLE: usize = 500;
pub const MAX_TODO_NOTES: usize = 20_000;
pub const MAX_NOTE_TITLE: usize = 200;
pub const MAX_NOTE_BODY: usize = 200_000;
pub const MAX_REMINDER_TITLE: usize = 200;
pub const MAX_FINDING_TITLE: usize = 300;
pub const MAX_FINDING_TEXT: usize = 1000;
pub const MAX_MARK_TEXT: usize = 40;
pub const MAX_QUERY: usize = 200;
pub const MAX_DOC_TITLE: usize = 200;
pub const MAX_STEP_TITLE: usize = 500;
/// The most steps one todo holds: a checklist, not a project plan.
pub const MAX_STEPS: usize = 100;
/// The most chosen dates a series may have (a year of days).
pub const MAX_SERIES_DATES: usize = 366;
/// The most occurrences a series may end after.
pub const MAX_SERIES_COUNT: u32 = 999;
/// The most todos one change from the selection bar may name.
pub const MAX_BULK: usize = 10_000;
/// The largest doc Pewit opens: bigger files are not notes, and would freeze the editor.
pub const MAX_DOC_BYTES: usize = 5_000_000;

/// One line: line breaks and runs of spaces become single spaces; the ends are trimmed.
fn one_line(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn limited(value: String, max: usize, field: Field) -> Result<String, AppError> {
    if value.chars().count() > max {
        Err(AppError::invalid(field, Reason::TooLong))
    } else {
        Ok(value)
    }
}

fn required_line(raw: &str, max: usize, field: Field) -> Result<String, AppError> {
    let value = one_line(raw);
    if value.is_empty() {
        return Err(AppError::invalid(field, Reason::Empty));
    }
    limited(value, max, field)
}

pub fn space_name(raw: &str) -> Result<String, AppError> {
    required_line(raw, MAX_NAME, Field::Name)
}

/// The one sentence of a finding (D-155).
pub fn finding_title(raw: &str) -> Result<String, AppError> {
    required_line(raw, MAX_FINDING_TITLE, Field::Title)
}

/// How it should be: a few lines that may be empty (D-203).
pub fn finding_expected(raw: &str) -> Result<String, AppError> {
    limited(tidy(raw), MAX_FINDING_TEXT, Field::Body)
}

/// Why it was returned, or something Pewit noted: one line that may be empty.
pub fn finding_text(raw: &str) -> Result<String, AppError> {
    limited(one_line(raw), MAX_FINDING_TEXT, Field::Body)
}

/// A short text on a picture (D-189): one line, never empty.
pub fn mark_text(raw: &str) -> Result<String, AppError> {
    required_line(raw, MAX_MARK_TEXT, Field::Marks)
}

/// Where a finding was seen (D-160): one line that may be empty. What a person typed is kept as it is.
pub fn finding_address(raw: &str) -> Result<String, AppError> {
    limited(one_line(raw), MAX_ADDRESS, Field::Link)
}

pub fn project_name(raw: &str) -> Result<String, AppError> {
    required_line(raw, MAX_NAME, Field::Project)
}

pub fn todo_title(raw: &str) -> Result<String, AppError> {
    required_line(raw, MAX_TODO_TITLE, Field::Title)
}

/// Free text, kept as typed (line breaks stay), only its length is limited.
pub fn todo_notes(raw: &str) -> Result<String, AppError> {
    limited(raw.to_owned(), MAX_TODO_NOTES, Field::Notes)
}

/// A note title may be empty (the first line of the body is shown instead).
pub fn note_title(raw: &str) -> Result<String, AppError> {
    limited(one_line(raw), MAX_NOTE_TITLE, Field::Title)
}

pub fn note_body(raw: &str) -> Result<String, AppError> {
    limited(raw.to_owned(), MAX_NOTE_BODY, Field::Body)
}

pub fn doc_title(raw: &str) -> Result<String, AppError> {
    required_line(raw, MAX_DOC_TITLE, Field::Title)
}

/// The text of a doc, kept exactly as typed (line breaks and spaces included).
pub fn doc_content(raw: &str) -> Result<(), AppError> {
    if raw.len() > MAX_DOC_BYTES {
        Err(AppError::invalid(Field::Body, Reason::TooLong))
    } else {
        Ok(())
    }
}

/// A due date (`YYYY-MM-DD`) with an optional time (`HH:MM`); returns both in normal form.
pub fn due(date: &str, time: Option<&str>) -> Result<(String, Option<String>), AppError> {
    let invalid = || AppError::invalid(Field::Due, Reason::Invalid);
    let parsed = parse_date(date.trim()).ok_or_else(invalid)?;
    let time = match time.map(str::trim).filter(|time| !time.is_empty()) {
        Some(time) => {
            let parsed = parse_hm(time).ok_or_else(invalid)?;
            Some(format_hm(parsed))
        }
        None => None,
    };
    Ok((format_date(parsed), time))
}

/// The title of a step in a todo's checklist.
pub fn step_title(raw: &str) -> Result<String, AppError> {
    required_line(raw, MAX_STEP_TITLE, Field::Title)
}

/// The key a sort is remembered under: `<space id>/<view>` (the views of the panel list), short
/// and plain.
pub fn sort_key(raw: &str) -> Result<String, AppError> {
    let valid = raw.len() <= 100
        && raw.split_once('/').is_some_and(|(space, view)| {
            !space.is_empty()
                && matches!(view, "open" | "today" | "upcoming" | "done")
                && space
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        });
    if valid {
        Ok(raw.to_owned())
    } else {
        Err(AppError::invalid(Field::Position, Reason::Invalid))
    }
}

/// A list view whose completed todos can be hidden (the Done view only holds completed ones).
pub fn done_hideable_view(raw: &str) -> Result<&'static str, AppError> {
    match raw {
        "open" => Ok("open"),
        "today" => Ok("today"),
        "upcoming" => Ok("upcoming"),
        _ => Err(AppError::invalid(Field::Position, Reason::Invalid)),
    }
}

/// A change to many todos at once: no more than `MAX_BULK`, each todo named once (first wins).
pub fn bulk(action: TodoBulk) -> Result<TodoBulk, AppError> {
    if action.len() > MAX_BULK {
        return Err(AppError::invalid(Field::Position, Reason::TooLong));
    }
    fn unique(ids: Vec<String>) -> Vec<String> {
        let mut seen = std::collections::HashSet::new();
        ids.into_iter()
            .filter(|id| seen.insert(id.clone()))
            .collect()
    }
    Ok(match action {
        TodoBulk::SetDone { ids, done } => TodoBulk::SetDone {
            ids: unique(ids),
            done,
        },
        TodoBulk::SetStarred { ids, starred } => TodoBulk::SetStarred {
            ids: unique(ids),
            starred,
        },
        TodoBulk::Delete { ids } => TodoBulk::Delete { ids: unique(ids) },
        TodoBulk::Restore { ids } => TodoBulk::Restore { ids: unique(ids) },
        TodoBulk::Move { ids, space_id } => TodoBulk::Move {
            ids: unique(ids),
            space_id,
        },
        TodoBulk::Place { places } => {
            let mut seen = std::collections::HashSet::new();
            TodoBulk::Place {
                places: places
                    .into_iter()
                    .filter(|place| seen.insert(place.id.clone()))
                    .collect(),
            }
        }
    })
}

fn date_only(raw: &str) -> Result<String, AppError> {
    due(raw, None).map(|(date, _)| date)
}

/// An end date before the start would leave a series with no date at all.
fn end_from(start: &str, end: Option<SeriesEnd>) -> Result<Option<SeriesEnd>, AppError> {
    match &end {
        Some(SeriesEnd::On(date)) if date.as_str() < start => {
            Err(AppError::invalid(Field::Repeat, Reason::Invalid))
        }
        _ => Ok(end),
    }
}

/// A repeat rule in normal form: dates and days sorted and without repeats, every value in range.
pub fn series_rule(rule: SeriesRule) -> Result<SeriesRule, AppError> {
    let invalid = || AppError::invalid(Field::Repeat, Reason::Invalid);
    let end = |end: Option<SeriesEnd>| -> Result<Option<SeriesEnd>, AppError> {
        match end {
            None => Ok(None),
            Some(SeriesEnd::On(date)) => Ok(Some(SeriesEnd::On(date_only(&date)?))),
            Some(SeriesEnd::After(count)) if (1..=MAX_SERIES_COUNT).contains(&count) => {
                Ok(Some(SeriesEnd::After(count)))
            }
            Some(SeriesEnd::After(_)) => Err(invalid()),
        }
    };
    match rule {
        SeriesRule::Dates { dates } => {
            let mut dates = dates
                .iter()
                .map(|date| date_only(date))
                .collect::<Result<Vec<_>, _>>()?;
            dates.sort();
            dates.dedup();
            if dates.is_empty() || dates.len() > MAX_SERIES_DATES {
                return Err(invalid());
            }
            Ok(SeriesRule::Dates { dates })
        }
        SeriesRule::Weekly {
            days,
            start,
            end: until,
        } => {
            if !(1..=127).contains(&days) {
                return Err(invalid());
            }
            let start = date_only(&start)?;
            Ok(SeriesRule::Weekly {
                end: end_from(&start, end(until)?)?,
                days,
                start,
            })
        }
        SeriesRule::Monthly {
            mut days,
            start,
            end: until,
        } => {
            days.sort_unstable();
            days.dedup();
            if days.is_empty() || days.iter().any(|day| !(1..=31).contains(day)) {
                return Err(invalid());
            }
            let start = date_only(&start)?;
            Ok(SeriesRule::Monthly {
                end: end_from(&start, end(until)?)?,
                days,
                start,
            })
        }
    }
}

/// The title of a standalone reminder.
pub fn reminder_title(raw: &str) -> Result<String, AppError> {
    required_line(raw, MAX_REMINDER_TITLE, Field::Title)
}

/// When a reminder fires: a date and a time, both required, in normal form.
pub fn reminder_when(date: &str, time: &str) -> Result<(String, String), AppError> {
    let (date, time) = due(date, Some(time))?;
    let time = time.ok_or_else(|| AppError::invalid(Field::Due, Reason::Invalid))?;
    Ok((date, time))
}

pub fn search_query(raw: &str) -> Result<String, AppError> {
    limited(one_line(raw), MAX_QUERY, Field::Query)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn invalid(field: Field, reason: Reason) -> AppError {
        AppError::Invalid { field, reason }
    }

    #[test]
    fn names_and_titles_are_one_clean_line() {
        assert_eq!(space_name("  Work \n space  ").unwrap(), "Work space");
        assert_eq!(todo_title("buy\tmilk\r\nnow").unwrap(), "buy milk now");
    }

    #[test]
    fn empty_names_and_titles_are_refused() {
        assert_eq!(space_name(""), Err(invalid(Field::Name, Reason::Empty)));
        assert_eq!(
            space_name(" \n\t "),
            Err(invalid(Field::Name, Reason::Empty))
        );
        assert_eq!(todo_title("   "), Err(invalid(Field::Title, Reason::Empty)));
    }

    #[test]
    fn length_is_counted_in_characters_not_bytes() {
        assert!(space_name(&"é".repeat(MAX_NAME)).is_ok());
        assert_eq!(
            space_name(&"é".repeat(MAX_NAME + 1)),
            Err(invalid(Field::Name, Reason::TooLong))
        );
        assert_eq!(
            todo_title(&"x".repeat(MAX_TODO_TITLE + 1)),
            Err(invalid(Field::Title, Reason::TooLong))
        );
    }

    #[test]
    fn notes_keep_their_line_breaks_but_have_a_limit() {
        assert_eq!(todo_notes("a\n\nb").unwrap(), "a\n\nb");
        assert_eq!(
            todo_notes(&"x".repeat(MAX_TODO_NOTES + 1)),
            Err(invalid(Field::Notes, Reason::TooLong))
        );
        assert_eq!(
            note_body(&"x".repeat(MAX_NOTE_BODY + 1)),
            Err(invalid(Field::Body, Reason::TooLong))
        );
    }

    #[test]
    fn a_note_title_may_be_empty() {
        assert_eq!(note_title("   ").unwrap(), "");
        assert_eq!(note_title(" Ideas ").unwrap(), "Ideas");
    }

    #[test]
    fn due_dates_and_times_are_normalised() {
        assert_eq!(
            due("2026-12-17", None).unwrap(),
            ("2026-12-17".into(), None)
        );
        assert_eq!(
            due(" 2026-12-17 ", Some("9:05")).unwrap(),
            ("2026-12-17".into(), Some("09:05".into()))
        );
        assert_eq!(
            due("2026-12-17", Some("")).unwrap(),
            ("2026-12-17".into(), None)
        );
    }

    #[test]
    fn impossible_dates_and_times_are_refused() {
        for (date, time) in [
            ("2026-02-30", None),
            ("17/12/2026", None),
            ("tomorrow", None),
            ("", None),
            ("2026-12-17", Some("25:00")),
            ("2026-12-17", Some("9am")),
            ("2026-12-17", Some("12:60")),
        ] {
            assert_eq!(
                due(date, time),
                Err(invalid(Field::Due, Reason::Invalid)),
                "{date:?} {time:?}"
            );
        }
    }

    #[test]
    fn queries_are_trimmed_and_limited() {
        assert_eq!(search_query("  hello   world ").unwrap(), "hello world");
        assert_eq!(
            search_query(&"x".repeat(MAX_QUERY + 1)),
            Err(invalid(Field::Query, Reason::TooLong))
        );
    }

    #[test]
    fn step_titles_are_one_line_and_required() {
        assert_eq!(
            step_title("  ask   for\nthe PO ").unwrap(),
            "ask for the PO"
        );
        assert!(step_title("   ").is_err());
        assert!(step_title(&"x".repeat(MAX_STEP_TITLE + 1)).is_err());
    }

    const START: &str = "2027-01-01";

    #[test]
    fn chosen_dates_are_sorted_without_repeats_and_must_be_real() {
        let rule = series_rule(SeriesRule::Dates {
            dates: vec![
                "2027-01-08".into(),
                "2027-01-01".into(),
                "2027-01-04".into(),
                "2027-01-01".into(),
            ],
        })
        .unwrap();
        assert_eq!(
            rule,
            SeriesRule::Dates {
                dates: vec![
                    "2027-01-01".into(),
                    "2027-01-04".into(),
                    "2027-01-08".into()
                ]
            }
        );
        assert!(series_rule(SeriesRule::Dates { dates: vec![] }).is_err());
        assert!(
            series_rule(SeriesRule::Dates {
                dates: vec!["2027-02-30".into()]
            })
            .is_err()
        );
    }

    #[test]
    fn weekly_and_monthly_rules_stay_in_range() {
        assert!(
            series_rule(SeriesRule::Weekly {
                days: 0,
                start: START.into(),
                end: None,
            })
            .is_err()
        );
        assert!(
            series_rule(SeriesRule::Weekly {
                days: 128,
                start: START.into(),
                end: None
            })
            .is_err()
        );
        assert!(
            series_rule(SeriesRule::Weekly {
                days: 0b001_0000,
                start: START.into(),
                end: None
            })
            .is_ok()
        );
        assert_eq!(
            series_rule(SeriesRule::Monthly {
                days: vec![31, 1, 15, 1],
                start: START.into(),
                end: None
            })
            .unwrap(),
            SeriesRule::Monthly {
                days: vec![1, 15, 31],
                start: START.into(),
                end: None
            }
        );
        assert!(
            series_rule(SeriesRule::Monthly {
                days: vec![0],
                start: START.into(),
                end: None
            })
            .is_err()
        );
        assert!(
            series_rule(SeriesRule::Monthly {
                days: vec![32],
                start: START.into(),
                end: None
            })
            .is_err()
        );
        assert!(
            series_rule(SeriesRule::Monthly {
                days: vec![],
                start: START.into(),
                end: None
            })
            .is_err()
        );
    }

    #[test]
    fn a_series_end_is_a_real_date_or_a_sensible_count() {
        let weekly = |end| {
            series_rule(SeriesRule::Weekly {
                days: 1,
                start: START.into(),
                end: Some(end),
            })
        };
        assert!(weekly(SeriesEnd::On("2027-06-30".into())).is_ok());
        assert!(weekly(SeriesEnd::On("someday".into())).is_err());
        assert!(weekly(SeriesEnd::After(6)).is_ok());
        assert!(weekly(SeriesEnd::After(0)).is_err());
        assert!(weekly(SeriesEnd::After(MAX_SERIES_COUNT + 1)).is_err());
        // Ending before it starts: no date at all.
        assert!(weekly(SeriesEnd::On("2026-12-31".into())).is_err());
        assert!(
            series_rule(SeriesRule::Weekly {
                days: 1,
                start: "soon".into(),
                end: None
            })
            .is_err()
        );
    }

    #[test]
    fn a_series_rule_is_stored_as_the_json_the_migration_describes() {
        let json = |rule: SeriesRule| serde_json::to_string(&rule).unwrap();
        assert_eq!(
            json(SeriesRule::Dates {
                dates: vec!["2027-01-01".into()]
            }),
            r#"{"kind":"dates","dates":["2027-01-01"]}"#
        );
        assert_eq!(
            json(SeriesRule::Weekly {
                days: 16,
                start: START.into(),
                end: Some(SeriesEnd::After(6))
            }),
            r#"{"kind":"weekly","days":16,"start":"2027-01-01","end":{"after":6}}"#
        );
        let read: SeriesRule =
            serde_json::from_str(r#"{"kind":"monthly","days":[1],"start":"2027-01-01"}"#).unwrap();
        assert_eq!(
            read,
            SeriesRule::Monthly {
                days: vec![1],
                start: START.into(),
                end: None
            }
        );
    }

    #[test]
    fn a_bulk_change_names_each_todo_once_and_has_a_limit() {
        let ids = vec!["a".to_owned(), "b".to_owned(), "a".to_owned()];
        assert_eq!(
            bulk(TodoBulk::Delete { ids }).unwrap(),
            TodoBulk::Delete {
                ids: vec!["a".into(), "b".into()]
            }
        );
        let too_many = (0..=MAX_BULK).map(|n| n.to_string()).collect();
        assert_eq!(
            bulk(TodoBulk::Restore { ids: too_many }),
            Err(invalid(Field::Position, Reason::TooLong))
        );
    }
}
