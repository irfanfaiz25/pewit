//! What developers did with findings, in one message for all that came in together (D-164, D-187). It names who and which
//! finding, never what was written: a stranger wrote it, and the Mac may be locked.

use super::state::SayKind;

/// A finding a developer marked as fixed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ready {
    pub id: String,
    pub title: String,
    /// May be empty.
    pub by: String,
}

/// A finding a developer wrote about.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wrote {
    pub id: String,
    pub title: String,
    /// May be empty.
    pub by: String,
    pub kind: SayKind,
}

/// The message, in the words of the app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct News {
    pub title: String,
    pub detail: String,
    /// The finding a click leads to: one that waits for an answer goes before one that is ready to check.
    pub first: String,
    /// Whether any of it was written.
    pub wrote: bool,
}

/// Nothing when nothing came in.
pub fn news(language: &str, ready: &[Ready], wrote: &[Wrote]) -> Option<News> {
    let indonesian = language.starts_with("id");
    let first = wrote
        .first()
        .map(|one| &one.id)
        .or_else(|| ready.first().map(|one| &one.id))?;
    let mut ids: Vec<&str> = ready
        .iter()
        .map(|one| &one.id[..])
        .chain(wrote.iter().map(|one| &one.id[..]))
        .collect();
    ids.sort_unstable();
    ids.dedup();

    let (title, detail) = if ids.len() == 1 {
        about_one(indonesian, ready.first(), wrote.last())
    } else {
        about_many(indonesian, ids.len(), ready, wrote)
    };
    Some(News {
        title,
        detail,
        first: first.clone(),
        wrote: !wrote.is_empty(),
    })
}

fn about_one(indonesian: bool, ready: Option<&Ready>, wrote: Option<&Wrote>) -> (String, String) {
    let said = wrote.map(|one| match (one.kind, &one.by[..], indonesian) {
        (SayKind::Question, "", true) => "Ada pertanyaan".into(),
        (SayKind::Question, "", false) => "There is a question".into(),
        (SayKind::Question, by, true) => format!("{by} bertanya"),
        (SayKind::Question, by, false) => format!("{by} asks"),
        (SayKind::Intended, "", true) => "Katanya memang begitu".into(),
        (SayKind::Intended, "", false) => "It’s said to be meant like this".into(),
        (SayKind::Intended, by, true) => format!("{by} bilang memang begitu"),
        (SayKind::Intended, by, false) => format!("{by} says it’s meant to be like this"),
    });
    let fixed = ready.map(|one| match (&one.by[..], indonesian) {
        ("", true) => "Siap dicek".into(),
        ("", false) => "Ready to check".into(),
        (by, true) => format!("Diperbaiki oleh {by}"),
        (by, false) => format!("Fixed by {by}"),
    });
    let title = ready
        .map(|one| &one.title)
        .or(wrote.map(|one| &one.title))
        .cloned()
        .unwrap_or_default();
    let detail: Vec<String> = [fixed, said].into_iter().flatten().collect();
    (title, detail.join(", "))
}

fn about_many(
    indonesian: bool,
    count: usize,
    ready: &[Ready],
    wrote: &[Wrote],
) -> (String, String) {
    let title = match (ready.is_empty(), wrote.is_empty(), indonesian) {
        (false, true, true) => format!("{count} temuan siap dicek"),
        (false, true, false) => format!("{count} findings ready to check"),
        (true, _, true) => format!("Developer menulis di {count} temuan"),
        (true, _, false) => format!("Developers wrote about {count} findings"),
        (_, _, true) => format!("{count} temuan dijawab developer"),
        (_, _, false) => format!("Developers answered {count} findings"),
    };
    let detail = if !ready.is_empty() && !wrote.is_empty() {
        let (fixed, texts) = (ready.len(), wrote.len());
        match (indonesian, texts) {
            (true, _) => format!("{fixed} siap dicek, {texts} pesan"),
            (false, 1) => format!("{fixed} ready to check, 1 message"),
            (false, _) => format!("{fixed} ready to check, {texts} messages"),
        }
    } else {
        // The name is only told when it is the same for all.
        let mut names = ready
            .iter()
            .map(|one| &one.by[..])
            .chain(wrote.iter().map(|one| &one.by[..]));
        let first = names.next().unwrap_or_default();
        match (first, names.all(|by| by == first), indonesian) {
            ("", ..) | (_, false, _) => String::new(),
            (by, _, true) if wrote.is_empty() => format!("Diperbaiki oleh {by}"),
            (by, _, false) if wrote.is_empty() => format!("Fixed by {by}"),
            (by, _, true) => format!("Dari {by}"),
            (by, _, false) => format!("From {by}"),
        }
    };
    (title, detail)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ready(id: &str, by: &str) -> Ready {
        Ready {
            id: id.into(),
            title: format!("Title {id}"),
            by: by.into(),
        }
    }

    fn wrote(id: &str, by: &str, kind: SayKind) -> Wrote {
        Wrote {
            id: id.into(),
            title: format!("Title {id}"),
            by: by.into(),
            kind,
        }
    }

    fn said(language: &str, ready: &[Ready], wrote: &[Wrote]) -> (String, String) {
        let news = news(language, ready, wrote).unwrap();
        (news.title, news.detail)
    }

    fn words(title: &str, detail: &str) -> (String, String) {
        (title.into(), detail.into())
    }

    #[test]
    fn what_is_ready_to_check_is_one_message() {
        assert_eq!(news("en", &[], &[]), None);
        assert_eq!(
            said("en", &[ready("a", "Budi")], &[]),
            words("Title a", "Fixed by Budi")
        );
        assert_eq!(
            said("id", &[ready("a", "")], &[]),
            words("Title a", "Siap dicek")
        );
        assert_eq!(
            said("id-ID", &[ready("a", "Budi"), ready("b", "Budi")], &[]),
            words("2 temuan siap dicek", "Diperbaiki oleh Budi")
        );
        assert_eq!(
            said("en", &[ready("a", "Budi"), ready("b", "Sari")], &[]),
            words("2 findings ready to check", "")
        );
    }

    #[test]
    fn a_text_is_announced_by_who_and_what_it_is_about() {
        use SayKind::{Intended, Question};
        let one = |by, kind| [wrote("a", by, kind)];
        assert_eq!(
            said("id", &[], &one("Dina", Question)),
            words("Title a", "Dina bertanya")
        );
        assert_eq!(
            said("id", &[], &one("Dina", Intended)),
            words("Title a", "Dina bilang memang begitu")
        );
        assert_eq!(
            said("en", &[], &one("", Question)),
            words("Title a", "There is a question")
        );
        assert_eq!(
            said(
                "en",
                &[],
                &[wrote("a", "Dina", Question), wrote("b", "Dina", Intended)]
            ),
            words("Developers wrote about 2 findings", "From Dina")
        );
    }

    #[test]
    fn what_was_fixed_and_written_together_is_one_message_that_counts_a_finding_once() {
        use SayKind::Question;
        let both = news("id", &[ready("a", "Budi")], &[wrote("a", "Dina", Question)]).unwrap();
        assert_eq!(
            (&both.title[..], &both.detail[..], both.wrote),
            ("Title a", "Diperbaiki oleh Budi, Dina bertanya", true)
        );
        let many = news(
            "en",
            &[ready("a", "Budi"), ready("b", "Budi")],
            &[wrote("a", "Dina", Question), wrote("c", "Dina", Question)],
        )
        .unwrap();
        assert_eq!(many.title, "Developers answered 3 findings");
        assert_eq!(many.detail, "2 ready to check, 2 messages");
        // Who waits for an answer goes first.
        assert_eq!(many.first, "a");
        let apart = news("en", &[ready("b", "")], &[wrote("c", "", Question)]).unwrap();
        assert_eq!(apart.first, "c");
    }
}
