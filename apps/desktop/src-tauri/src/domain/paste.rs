//! Smart paste: a pasted list ("1. call vendor", "- [ ] buy milk") split into the lines that can
//! become tasks. Pure: no clock, no database. Each line's date and time are read later by the
//! quick-add parser, so "call vendor tomorrow 9am" keeps its due.

/// The most lines one paste can turn into tasks; the rest are left out (and said so).
pub const MAX_PASTE_LINES: usize = 100;
/// The longest line kept, in characters; a longer one is cut (and said so).
pub const MAX_PASTE_LINE: usize = 1_000;
/// Columns a tab counts for when comparing indents.
const TAB_WIDTH: usize = 4;

/// One line of a paste, without its list marker.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PasteLine {
    pub text: String,
    /// Indented under the line above: a step of that task, not a task of its own.
    pub step: bool,
    /// It was ticked in the source (`[x]`): offered, but off by default.
    pub done: bool,
}

/// What a paste was split into.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct PasteSplit {
    pub lines: Vec<PasteLine>,
    /// Lines past `MAX_PASTE_LINES` were left out, or a line was cut at `MAX_PASTE_LINE`.
    pub truncated: bool,
}

/// Splits pasted text into list lines: list markers and checkboxes are removed, empty lines are
/// dropped, and a line indented deeper than the list's outer level becomes a step of the task
/// above it (one level only; deeper ones are steps too). The first line is always a task.
pub fn split_paste(text: &str) -> PasteSplit {
    let raw: Vec<(usize, &str)> = text
        .lines()
        .map(|line| line.trim_end_matches('\r'))
        .filter(|line| !line.trim().is_empty())
        .map(|line| (indent_of(line), line.trim()))
        .collect();
    let outer = raw.iter().map(|(indent, _)| *indent).min().unwrap_or(0);

    let mut split = PasteSplit::default();
    for (indent, line) in raw {
        let (body, done) = strip_marker(line);
        let body = body.trim();
        if body.is_empty() {
            // A marker on its own ("-", "[ ]") is not a task.
            continue;
        }
        if split.lines.len() == MAX_PASTE_LINES {
            split.truncated = true;
            break;
        }
        let text = if body.chars().count() > MAX_PASTE_LINE {
            split.truncated = true;
            body.chars()
                .take(MAX_PASTE_LINE)
                .collect::<String>()
                .trim_end()
                .to_owned()
        } else {
            body.to_owned()
        };
        let step = indent > outer && !split.lines.is_empty();
        split.lines.push(PasteLine { text, step, done });
    }
    split
}

/// Whether a paste is worth asking about: two lines or more once markers and blanks are gone.
pub fn is_list(split: &PasteSplit) -> bool {
    split.lines.len() >= 2
}

fn indent_of(line: &str) -> usize {
    line.chars()
        .take_while(|c| c.is_whitespace())
        .map(|c| if c == '\t' { TAB_WIDTH } else { 1 })
        .sum()
}

/// Removes a bullet or number and then a checkbox, in that order, each only when followed by a
/// space (so "-5 degrees" and "3.5 hours" stay as they are). Returns the rest and whether the
/// checkbox was ticked.
fn strip_marker(line: &str) -> (&str, bool) {
    let rest = strip_bullet(line).unwrap_or(line);
    match strip_checkbox(rest) {
        Some((rest, done)) => (rest, done),
        None => (rest, false),
    }
}

fn strip_bullet(line: &str) -> Option<&str> {
    for bullet in ['-', '*', '+', '•', '‣', '◦', '–', '—', '·'] {
        if let Some(rest) = line.strip_prefix(bullet) {
            return spaced(rest);
        }
    }
    // "1." or "1)" (up to three digits, so a year like "2026." is not taken for a number).
    let digits = line.chars().take_while(char::is_ascii_digit).count();
    if (1..=3).contains(&digits) {
        let rest = &line[digits..];
        if let Some(rest) = rest.strip_prefix('.').or_else(|| rest.strip_prefix(')')) {
            return spaced(rest);
        }
    }
    None
}

fn strip_checkbox(line: &str) -> Option<(&str, bool)> {
    let inner = line.strip_prefix('[')?;
    let mut chars = inner.chars();
    let mark = chars.next()?;
    let done = match mark {
        ' ' => false,
        'x' | 'X' | '✓' | '✔' => true,
        _ => return None,
    };
    let rest = chars.as_str().strip_prefix(']')?;
    if rest.is_empty() {
        return Some((rest, done));
    }
    spaced(rest).map(|rest| (rest, done))
}

/// The text after a marker, which must be followed by whitespace or end the line.
fn spaced(rest: &str) -> Option<&str> {
    if rest.is_empty() {
        Some(rest)
    } else if rest.starts_with(char::is_whitespace) {
        Some(rest.trim_start())
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(split: &PasteSplit) -> Vec<&str> {
        split.lines.iter().map(|line| line.text.as_str()).collect()
    }

    fn line(text: &str, step: bool, done: bool) -> PasteLine {
        PasteLine {
            text: text.into(),
            step,
            done,
        }
    }

    #[test]
    fn numbered_lists_lose_their_numbers() {
        let split = split_paste("1. Call vendor tomorrow 9am\n2) Send invoice\n10. Book room");
        assert_eq!(
            texts(&split),
            ["Call vendor tomorrow 9am", "Send invoice", "Book room"]
        );
        assert!(is_list(&split));
        assert!(!split.truncated);
    }

    #[test]
    fn bullets_and_checkboxes_are_removed_and_ticks_kept() {
        let split = split_paste(
            "- buy milk\n* eggs\n• bread\n- [ ] butter\n- [x] jam\n[X] tea\n[ ] salt\n+ oil",
        );
        assert_eq!(
            split.lines,
            [
                line("buy milk", false, false),
                line("eggs", false, false),
                line("bread", false, false),
                line("butter", false, false),
                line("jam", false, true),
                line("tea", false, true),
                line("salt", false, false),
                line("oil", false, false),
            ]
        );
    }

    #[test]
    fn indented_lines_become_steps_of_the_line_above() {
        let split = split_paste("- Launch\n  - write notes\n\t- tag release\n- Party\n    - cake");
        assert_eq!(
            split.lines,
            [
                line("Launch", false, false),
                line("write notes", true, false),
                line("tag release", true, false),
                line("Party", false, false),
                line("cake", true, false),
            ]
        );
    }

    #[test]
    fn a_list_indented_as_a_whole_is_still_a_list_of_tasks() {
        let split = split_paste("    1. one\n    2. two");
        assert_eq!(
            split.lines,
            [line("one", false, false), line("two", false, false)]
        );
        // The first line is a task even when it is the most indented one.
        let split = split_paste("  a\nb");
        assert_eq!(
            split.lines,
            [line("a", false, false), line("b", false, false)]
        );
    }

    #[test]
    fn windows_line_endings_and_blank_lines_are_ignored() {
        let split = split_paste("one\r\n\r\n  \r\ntwo\r\n");
        assert_eq!(texts(&split), ["one", "two"]);
    }

    #[test]
    fn text_that_only_looks_like_a_marker_is_kept() {
        let split = split_paste("-5 degrees tonight\n3.5 hours of work\n2026. a year\n[link] here");
        assert_eq!(
            texts(&split),
            [
                "-5 degrees tonight",
                "3.5 hours of work",
                "2026. a year",
                "[link] here"
            ]
        );
    }

    #[test]
    fn markers_alone_and_single_lines_are_not_lists() {
        let split = split_paste("-\n[ ]\n1.\nonly this");
        assert_eq!(texts(&split), ["only this"]);
        assert!(!is_list(&split));
        assert!(!is_list(&split_paste("")));
    }

    #[test]
    fn indonesian_lines_are_kept_whole_for_the_date_parser() {
        let split = split_paste("1. telepon vendor besok jam 9 pagi\n2. kirim faktur lusa");
        assert_eq!(
            texts(&split),
            ["telepon vendor besok jam 9 pagi", "kirim faktur lusa"]
        );
    }

    #[test]
    fn long_pastes_are_cut_and_say_so() {
        let many = (1..=150)
            .map(|n| format!("- item {n}\n"))
            .collect::<String>();
        let split = split_paste(&many);
        assert_eq!(split.lines.len(), MAX_PASTE_LINES);
        assert!(split.truncated);

        let long = format!("{}\nshort", "é".repeat(MAX_PASTE_LINE + 20));
        let split = split_paste(&long);
        assert_eq!(split.lines[0].text.chars().count(), MAX_PASTE_LINE);
        assert!(split.truncated);
    }
}
