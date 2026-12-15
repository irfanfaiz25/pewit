//! Turning a note into a doc: what the doc is called and what its file says. Pure.

use super::validation::MAX_DOC_TITLE;

const UNTITLED: &str = "Untitled note";

fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The title and the text of the doc a note becomes.
///
/// - A note with a title becomes `# Title`, a blank line, and its body.
/// - A note without one keeps its body as it is, and is called by its first line (without any `#`).
/// - Nothing at all becomes "Untitled note".
///
/// The text always ends with a line break, as a text file should, and is otherwise untouched.
pub fn doc_from_note(title: &str, body: &str) -> (String, String) {
    let heading = one_line(title);
    if !heading.is_empty() {
        let title: String = heading.chars().take(MAX_DOC_TITLE).collect();
        return (title, with_final_break(&format!("# {heading}\n\n{body}")));
    }
    let first = body
        .lines()
        .map(|line| one_line(line.trim_start_matches('#')))
        .find(|line| !line.is_empty());
    let title = first
        .map(|line| line.chars().take(MAX_DOC_TITLE).collect::<String>())
        .unwrap_or_else(|| UNTITLED.to_owned());
    (title, with_final_break(body))
}

fn with_final_break(text: &str) -> String {
    if text.is_empty() || text.ends_with('\n') {
        text.to_owned()
    } else {
        format!("{text}\n")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_note_with_a_title_becomes_a_doc_with_that_heading() {
        assert_eq!(
            doc_from_note("  Weekly   plan ", "- one\n- two"),
            (
                "Weekly plan".into(),
                "# Weekly plan\n\n- one\n- two\n".into()
            )
        );
        assert_eq!(
            doc_from_note("Idea", ""),
            ("Idea".into(), "# Idea\n\n".into())
        );
    }

    #[test]
    fn a_note_without_a_title_is_called_by_its_first_line_and_keeps_its_text() {
        assert_eq!(
            doc_from_note("", "\n  first line  here\nsecond"),
            (
                "first line here".into(),
                "\n  first line  here\nsecond\n".into()
            )
        );
        assert_eq!(
            doc_from_note("", "# Already a heading\n\ntext\n"),
            (
                "Already a heading".into(),
                "# Already a heading\n\ntext\n".into()
            )
        );
    }

    #[test]
    fn nothing_at_all_is_an_untitled_note() {
        assert_eq!(
            doc_from_note("", ""),
            ("Untitled note".into(), String::new())
        );
        assert_eq!(
            doc_from_note("  ", " \n\t\n"),
            ("Untitled note".into(), " \n\t\n".into())
        );
        assert_eq!(
            doc_from_note("", "###\n"),
            ("Untitled note".into(), "###\n".into())
        );
    }

    #[test]
    fn a_long_title_is_cut_to_what_a_doc_title_may_be() {
        let (title, content) = doc_from_note(&"x".repeat(500), "b");
        assert_eq!(title.chars().count(), MAX_DOC_TITLE);
        assert!(content.starts_with(&format!("# {}", "x".repeat(500))));
    }

    #[test]
    fn the_text_is_otherwise_untouched() {
        let (_, content) = doc_from_note("T", "line one\r\nline two\n\n\n");
        assert_eq!(content, "# T\n\nline one\r\nline two\n\n\n");
    }
}
