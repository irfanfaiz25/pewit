//! What developers did with findings, in one message for all that came in together (D-164, D-187, D-194). It says who did what
//! first, then which finding and in which project, never what was written: a stranger wrote it, and the Mac may be locked.

use super::state::SayKind;
use crate::domain::island::one_line;

/// A finding a developer marked as fixed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ready {
    pub id: String,
    pub title: String,
    /// May be empty.
    pub by: String,
    /// The name of its project; empty without one.
    pub project: String,
}

/// A finding a developer wrote about.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wrote {
    pub id: String,
    pub title: String,
    /// May be empty.
    pub by: String,
    /// The name of its project; empty without one.
    pub project: String,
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
        about_many(indonesian, ready, wrote)
    };
    Some(News {
        title,
        detail,
        first: first.clone(),
        wrote: !wrote.is_empty(),
    })
}

/// How much of a finding's title and of its project the detail has room for: both fit in the two lines of the island.
const FINDING_MAX: usize = 36;
const PROJECT_MAX: usize = 22;

/// "Budi fixed a finding", "The total is wrong, New checkout".
fn about_one(indonesian: bool, ready: Option<&Ready>, wrote: Option<&Wrote>) -> (String, String) {
    let fixed = ready.map(|one| match (&one.by[..], indonesian) {
        ("", true) => "Siap dicek".into(),
        ("", false) => "Ready to check".into(),
        (by, true) => format!("{by} sudah memperbaiki"),
        (by, false) => format!("{by} fixed a finding"),
    });
    let said = wrote.map(|one| {
        let what = match (one.kind, indonesian) {
            (SayKind::Question, true) => "bertanya",
            (SayKind::Question, false) => "asks",
            (SayKind::Intended, true) => "bilang memang begitu",
            (SayKind::Intended, false) => "says it’s meant to be like this",
        };
        match (&one.by[..], one.kind, indonesian) {
            ("", SayKind::Question, true) => "Ada pertanyaan".into(),
            ("", SayKind::Question, false) => "There is a question".into(),
            ("", SayKind::Intended, true) => "Katanya memang begitu".into(),
            ("", SayKind::Intended, false) => "It’s said to be meant like this".into(),
            // Named once when the same person did both.
            (by, ..) if ready.is_some_and(|fixed| fixed.by == by) => what.to_owned(),
            (by, ..) => format!("{by} {what}"),
        }
    });
    let title = match (fixed, said) {
        (Some(fixed), Some(said)) if ready.map(|one| &one.by) == wrote.map(|one| &one.by) => {
            let and = if indonesian { "dan" } else { "and" };
            // Without a name each is a sentence of its own.
            if wrote.is_some_and(|one| one.by.is_empty()) {
                format!("{fixed}. {said}")
            } else {
                format!("{fixed} {and} {said}")
            }
        }
        (fixed, said) => {
            let parts: Vec<String> = [fixed, said].into_iter().flatten().collect();
            parts.join(", ")
        }
    };
    let (finding, project) = ready
        .map(|one| (&one.title[..], &one.project[..]))
        .or(wrote.map(|one| (&one.title[..], &one.project[..])))
        .unwrap_or_default();
    let detail: Vec<String> = [
        one_line(finding, FINDING_MAX),
        one_line(project, PROJECT_MAX),
    ]
    .into_iter()
    .filter(|part| !part.is_empty())
    .collect();
    (title, detail.join(", "))
}

/// What all of them share, or nothing.
fn same<'a>(mut of_all: impl Iterator<Item = &'a str>) -> Option<&'a str> {
    let first = of_all.next().filter(|one| !one.is_empty())?;
    of_all.all(|one| one == first).then_some(first)
}

/// "3 answers in New checkout", "2 ready to check, 1 question from Budi".
fn about_many(indonesian: bool, ready: &[Ready], wrote: &[Wrote]) -> (String, String) {
    let (fixed, texts) = (ready.len(), wrote.len());
    let count = fixed + texts;
    let projects = ready.iter().map(|one| &one.project[..]);
    let project = same(projects.chain(wrote.iter().map(|one| &one.project[..])));
    let title = match (project, indonesian) {
        (Some(project), true) => format!("{count} jawaban di {}", one_line(project, PROJECT_MAX)),
        (Some(project), false) => format!("{count} answers in {}", one_line(project, PROJECT_MAX)),
        (None, true) => format!("{count} jawaban dari developer"),
        (None, false) => format!("{count} answers from developers"),
    };
    let questions = wrote.iter().all(|one| one.kind == SayKind::Question);
    let mut parts = Vec::new();
    if fixed > 0 {
        parts.push(if indonesian {
            format!("{fixed} siap dicek")
        } else {
            format!("{fixed} ready to check")
        });
    }
    if texts > 0 {
        let what = match (questions, texts, indonesian) {
            (true, _, true) => "pertanyaan",
            (false, _, true) => "pesan",
            (true, 1, false) => "question",
            (true, _, false) => "questions",
            (false, 1, false) => "message",
            (false, _, false) => "messages",
        };
        parts.push(format!("{texts} {what}"));
    }
    let mut detail = parts.join(", ");
    // The name is only told when it is the same for all.
    let names = ready.iter().map(|one| &one.by[..]);
    if let Some(by) = same(names.chain(wrote.iter().map(|one| &one.by[..]))) {
        detail.push_str(&match (wrote.is_empty(), indonesian) {
            (true, true) => format!(", diperbaiki oleh {by}"),
            (true, false) => format!(", fixed by {by}"),
            (false, true) => format!(" dari {by}"),
            (false, false) => format!(" from {by}"),
        });
    }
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
            project: "Shop".into(),
        }
    }

    fn wrote(id: &str, by: &str, kind: SayKind) -> Wrote {
        Wrote {
            id: id.into(),
            title: format!("Title {id}"),
            by: by.into(),
            kind,
            project: "Shop".into(),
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
    fn what_was_fixed_says_who_then_which_finding_and_where() {
        assert_eq!(news("en", &[], &[]), None);
        assert_eq!(
            said("en", &[ready("a", "Budi")], &[]),
            words("Budi fixed a finding", "Title a, Shop")
        );
        assert_eq!(
            said("id-ID", &[ready("a", "Budi")], &[]),
            words("Budi sudah memperbaiki", "Title a, Shop")
        );
        assert_eq!(
            said("id", &[ready("a", "")], &[]),
            words("Siap dicek", "Title a, Shop")
        );
        let alone = Ready {
            project: String::new(),
            ..ready("a", "Budi")
        };
        assert_eq!(said("en", &[alone], &[]).1, "Title a");
    }

    #[test]
    fn a_long_title_leaves_room_for_the_project() {
        let long = Ready {
            title: "The button to pay ".repeat(6),
            project: "Revamp of the home page and shop".into(),
            ..ready("a", "Budi")
        };
        let detail = said("en", &[long], &[]).1;
        assert!(detail.chars().count() <= 60, "{detail}");
        assert!(detail.contains("…, Revamp of the home p"), "{detail}");
    }

    #[test]
    fn a_text_is_announced_by_who_and_what_it_is_about() {
        use SayKind::{Intended, Question};
        let one = |by, kind| said("id", &[], &[wrote("a", by, kind)]).0;
        assert_eq!(one("Dina", Question), "Dina bertanya");
        assert_eq!(one("Dina", Intended), "Dina bilang memang begitu");
        assert_eq!(one("", Question), "Ada pertanyaan");
        assert_eq!(
            said("en", &[], &[wrote("a", "", Question)]),
            words("There is a question", "Title a, Shop")
        );
    }

    #[test]
    fn several_are_counted_in_their_project_with_the_name_they_share() {
        use SayKind::{Intended, Question};
        assert_eq!(
            said(
                "id",
                &[ready("a", "Budi"), ready("b", "Budi")],
                &[wrote("c", "Budi", Question)]
            ),
            words("3 jawaban di Shop", "2 siap dicek, 1 pertanyaan dari Budi")
        );
        assert_eq!(
            said("en", &[ready("a", "Budi"), ready("b", "Budi")], &[]),
            words("2 answers in Shop", "2 ready to check, fixed by Budi")
        );
        assert_eq!(
            said("en", &[ready("a", "Budi"), ready("b", "Sari")], &[]).1,
            "2 ready to check"
        );
        assert_eq!(
            said(
                "en",
                &[],
                &[wrote("a", "Dina", Question), wrote("b", "Dina", Intended)]
            ),
            words("2 answers in Shop", "2 messages from Dina")
        );
        let elsewhere = Ready {
            project: "Search".into(),
            ..ready("b", "Budi")
        };
        assert_eq!(
            said("en", &[ready("a", "Budi"), elsewhere], &[]).0,
            "2 answers from developers"
        );
    }

    #[test]
    fn what_was_fixed_and_written_about_one_finding_is_one_sentence() {
        use SayKind::Question;
        let both = |fixed, asked| {
            let news = news("id", &[ready("a", fixed)], &[wrote("a", asked, Question)]).unwrap();
            assert!(news.wrote);
            news.title
        };
        assert_eq!(
            both("Budi", "Dina"),
            "Budi sudah memperbaiki, Dina bertanya"
        );
        assert_eq!(both("Budi", "Budi"), "Budi sudah memperbaiki dan bertanya");
        assert_eq!(both("", ""), "Siap dicek. Ada pertanyaan");
    }

    #[test]
    fn a_click_leads_to_who_waits_for_an_answer_first() {
        let apart = news(
            "en",
            &[ready("b", "")],
            &[wrote("c", "", SayKind::Question)],
        );
        assert_eq!(apart.unwrap().first, "c");
    }
}
