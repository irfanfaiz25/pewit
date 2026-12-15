//! Turning what the user typed into a safe full-text query.

const MAX_TERMS: usize = 8;
const MAX_TERM_LEN: usize = 64;

/// Quotes every word (so FTS5 operators typed by the user are plain text), searches the last one
/// as a prefix (search as you type), and joins them with AND. `None` when nothing searchable is left.
pub fn to_fts_query(input: &str) -> Option<String> {
    let terms: Vec<String> = input
        .split_whitespace()
        .map(|word| {
            word.chars()
                .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-')
                .take(MAX_TERM_LEN)
                .collect::<String>()
        })
        .filter(|term| !term.is_empty())
        .take(MAX_TERMS)
        .collect();
    let last = terms.len().checked_sub(1)?;
    Some(
        terms
            .iter()
            .enumerate()
            .map(|(index, term)| {
                let star = if index == last { "*" } else { "" };
                format!("\"{term}\"{star}")
            })
            .collect::<Vec<_>>()
            .join(" "),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_become_quoted_terms_with_a_prefix_on_the_last() {
        assert_eq!(to_fts_query("check"), Some("\"check\"*".to_owned()));
        assert_eq!(
            to_fts_query("review checkout"),
            Some("\"review\" \"checkout\"*".to_owned())
        );
        assert_eq!(
            to_fts_query("  spaced   out "),
            Some("\"spaced\" \"out\"*".to_owned())
        );
    }

    #[test]
    fn search_operators_and_quotes_are_neutralised() {
        for hostile in [
            "\"",
            "a OR b",
            "NEAR(a b)",
            "col:x",
            "a*",
            "-",
            "(",
            "^x",
            "x\"y",
        ] {
            let query = to_fts_query(hostile);
            if let Some(query) = query {
                // Every term is wrapped in one pair of quotes and holds only letters, digits, _ and -.
                for term in query.split(' ') {
                    let inner = term.trim_end_matches('*');
                    assert!(
                        inner.starts_with('"') && inner.ends_with('"'),
                        "{hostile:?} -> {query}"
                    );
                    assert!(
                        inner[1..inner.len() - 1]
                            .chars()
                            .all(|c| c.is_alphanumeric() || c == '_' || c == '-'),
                        "{hostile:?} -> {query}"
                    );
                }
            }
        }
        assert_eq!(to_fts_query("x\"y"), Some("\"xy\"*".to_owned()));
    }

    #[test]
    fn nothing_searchable_gives_none() {
        assert_eq!(to_fts_query(""), None);
        assert_eq!(to_fts_query("   "), None);
        assert_eq!(to_fts_query("\"*()"), None);
    }

    #[test]
    fn letters_from_any_language_are_kept() {
        assert_eq!(to_fts_query("kopi"), Some("\"kopi\"*".to_owned()));
        assert_eq!(
            to_fts_query("日本語 café"),
            Some("\"日本語\" \"café\"*".to_owned())
        );
    }

    #[test]
    fn the_number_and_length_of_terms_are_limited() {
        let many = (0..20)
            .map(|i| format!("w{i}"))
            .collect::<Vec<_>>()
            .join(" ");
        assert_eq!(to_fts_query(&many).unwrap().split(' ').count(), MAX_TERMS);
        let long = "x".repeat(500);
        assert_eq!(to_fts_query(&long).unwrap().len(), MAX_TERM_LEN + 3);
    }
}
