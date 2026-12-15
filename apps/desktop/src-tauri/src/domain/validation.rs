//! What a name, a title, a date or a query may look like. Every check returns the cleaned value or
//! an `AppError::Invalid` naming the field, so the UI can say what is wrong.

use chrono::{NaiveDate, NaiveTime};

use super::error::{AppError, Field, Reason};

pub const MAX_NAME: usize = 60;
pub const MAX_TODO_TITLE: usize = 500;
pub const MAX_TODO_NOTES: usize = 20_000;
pub const MAX_NOTE_TITLE: usize = 200;
pub const MAX_NOTE_BODY: usize = 200_000;
pub const MAX_REMINDER_TITLE: usize = 200;
pub const MAX_QUERY: usize = 200;
pub const MAX_DOC_TITLE: usize = 200;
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
    let parsed = NaiveDate::parse_from_str(date.trim(), "%Y-%m-%d").map_err(|_| invalid())?;
    let time = match time.map(str::trim).filter(|time| !time.is_empty()) {
        Some(time) => {
            let parsed = NaiveTime::parse_from_str(time, "%H:%M").map_err(|_| invalid())?;
            Some(parsed.format("%H:%M").to_string())
        }
        None => None,
    };
    Ok((parsed.format("%Y-%m-%d").to_string(), time))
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
}
