//! What of a note may leave Pewit's own windows (D-199, D-208), and without which of its words (D-200).
//!
//! Every way out asks here, so private notes and secrets are kept back in one place. A new way out is a new `Outlet`; the
//! test below fails when a file starts to read notes and is not known.

use crate::domain::model::Note;
use crate::domain::secrets::{DOTS, FOR_AGENTS, mask};

/// Where the text of a note goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Outlet {
    /// An AI agent, over MCP.
    Agent,
    /// A shared link: the page, its preview and what is copied from it.
    Link,
    /// A doc made of the note: a file that agents and links can read.
    Doc,
    /// A file with everything, which the person keeps. It says which notes are private.
    Export,
    /// The same with the values of secrets, because the person asked for them.
    ExportWithSecrets,
}

/// Whether that way out may know of the note at all.
pub(super) fn may_leave(note: &Note, outlet: Outlet) -> bool {
    match outlet {
        Outlet::Agent | Outlet::Link | Outlet::Doc => !note.private,
        Outlet::Export | Outlet::ExportWithSecrets => true,
    }
}

/// The note as that way out may have it, or `None` when it may not have it at all.
pub(super) fn leaving(mut note: Note, outlet: Outlet) -> Option<Note> {
    if !may_leave(&note, outlet) {
        return None;
    }
    let stand_in = match outlet {
        Outlet::ExportWithSecrets => return Some(note),
        Outlet::Agent => FOR_AGENTS,
        Outlet::Link | Outlet::Doc | Outlet::Export => DOTS,
    };
    note.body = mask(&note.body, &note.secrets, stand_in);
    note.secrets.clear();
    Some(note)
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;
    use std::path::Path;
    use std::sync::Arc;

    use serde_json::{Value, json};

    use crate::domain::agent::{AgentTool, ErrorCode, TOOL_NAMES};
    use crate::domain::archive::ArchiveError;
    use crate::domain::error::{AppError, Field, Reason};
    use crate::domain::model::{
        NewNote, NewReminder, NewSpace, NotePatch, ReminderTarget, RepeatKind, TargetKind,
        TrashKind,
    };
    use crate::domain::secrets::{DOTS, FOR_AGENTS, reference};
    use crate::domain::share::ShareKind;
    use crate::services::Services;
    use crate::services::agents::AgentScope;
    use crate::services::share::testing::FakeService;
    use crate::services::testing::docs_fixture;
    use crate::store::docfiles::testing::TempDocs;

    /// Stands in the text of the private note and nowhere else.
    const MARKER: &str = "zebrafish";

    struct Setup {
        services: Services,
        online: Arc<FakeService>,
        work: String,
        note: String,
        /// A reminder about the note, and its `updated_at`.
        reminder: String,
        rung: i64,
        scope: AgentScope,
        _docs: TempDocs,
    }

    /// An agent with every tool on in the Space of a note that says the marker. The note is not private yet.
    fn setup() -> Setup {
        let (services, clock, docs) = docs_fixture();
        let online = FakeService::new(clock.now_ms_for_test());
        let services = services.with_share_transport(online.clone());
        let work = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap()
            .id;
        let note = services
            .notes_create(NewNote {
                space_id: work.clone(),
                title: None,
                body: Some(format!("{MARKER} is the word")),
            })
            .unwrap()
            .id;
        let reminder = services
            .reminders_create(NewReminder {
                target: Some(ReminderTarget {
                    kind: TargetKind::Note,
                    id: note.clone(),
                }),
                title: None,
                date: "2027-01-04".into(),
                time: "09:00".into(),
                repeat: RepeatKind::None,
                repeat_days: 0,
            })
            .unwrap();
        let made = services
            .agent_create("APX", std::slice::from_ref(&work))
            .unwrap();
        services
            .agent_set_tools(&made.agent.id, &AgentTool::ALL)
            .unwrap();
        let scope = services.agent_authenticate(&made.token).unwrap();
        Setup {
            services,
            online,
            work,
            note,
            reminder: reminder.id,
            rung: reminder.updated_at,
            scope,
            _docs: docs,
        }
    }

    impl Setup {
        /// Every tool once, with input that would reach the note.
        fn ask_every_tool(&self) -> BTreeMap<&'static str, Result<Value, ErrorCode>> {
            TOOL_NAMES
                .into_iter()
                .map(|tool| {
                    let input = match tool {
                        "spaces_list" | "todos_list" | "notes_list" | "docs_list" | "shares_list"
                        | "reminders_list" => json!({}),
                        "notes_search" | "docs_search" | "todos_search" => {
                            json!({"query": MARKER})
                        }
                        "docs_read" | "note_read" | "todo_read" => json!({"id": self.note}),
                        "reminder_update" => json!({
                            "id": self.reminder, "date": "2027-01-05", "if_updated_at": self.rung,
                            "idempotency_key": tool,
                        }),
                        "reminder_complete" => json!({
                            "id": self.reminder, "if_updated_at": self.rung, "idempotency_key": tool,
                        }),
                        "note_append" => {
                            json!({"id": self.note, "text": "x", "idempotency_key": tool})
                        }
                        "note_edit" => json!({
                            "id": self.note, "old_text": "the word", "new_text": "it",
                            "idempotency_key": tool,
                        }),
                        "share_create" => json!({
                            "kind": "note", "id": self.note, "days": 7, "idempotency_key": tool,
                        }),
                        "note_add" => json!({
                            "space_id": self.work, "text": "other", "idempotency_key": tool,
                        }),
                        _ => json!({"id": self.note, "idempotency_key": tool}),
                    };
                    let answer = self
                        .services
                        .agent_run(&self.scope, tool, input)
                        .map(|outcome| outcome.result)
                        .map_err(|error| {
                            assert!(!format!("{error:?}").contains(MARKER), "{tool}");
                            error.code
                        });
                    (tool, answer)
                })
                .collect()
        }
    }

    #[test]
    fn no_agent_tool_says_a_word_of_a_private_note() {
        let t = setup();
        let open = t
            .services
            .agent_run(&t.scope, "notes_list", json!({}))
            .unwrap();
        assert!(
            open.result.to_string().contains(MARKER),
            "an open note is read"
        );

        t.services.notes_set_private(&t.note, true, false).unwrap();
        let answers = t.ask_every_tool();
        for (tool, answer) in &answers {
            if let Ok(answer) = answer {
                let text = answer.to_string();
                assert!(!text.contains(MARKER), "{tool}: {text}");
                assert!(!text.contains(&t.note), "{tool} names it: {text}");
            }
        }
        for tool in [
            "note_read",
            "note_append",
            "note_edit",
            "reminder_update",
            "reminder_complete",
            "share_create",
        ] {
            assert_eq!(answers[tool], Err(ErrorCode::NotFound), "{tool}");
        }
        let listed = answers["reminders_list"].as_ref().unwrap();
        assert_eq!(listed["items"], json!([]));
        assert_eq!(
            t.services.notes_get(&t.note).unwrap().body,
            format!("{MARKER} is the word")
        );
    }

    #[test]
    fn a_private_note_has_no_link_no_preview_and_becomes_no_doc() {
        let t = setup();
        t.services.notes_set_private(&t.note, true, false).unwrap();
        let private = AppError::invalid(Field::Link, Reason::Private);
        assert_eq!(
            t.services.share_create(ShareKind::Note, &t.note, 7),
            Err(private.clone())
        );
        assert_eq!(
            t.services.share_preview(ShareKind::Note, &t.note, &[]),
            Err(private)
        );
        assert_eq!(
            t.services.notes_promote(&t.note),
            Err(AppError::invalid(Field::Body, Reason::Private))
        );
        assert!(t.services.shares_list().unwrap().is_empty());
        assert!(t.services.docs_list(None).unwrap().is_empty());

        t.services.notes_set_private(&t.note, false, false).unwrap();
        assert!(t.services.share_create(ShareKind::Note, &t.note, 7).is_ok());
    }

    #[test]
    fn a_live_link_is_asked_about_and_gone_before_the_note_is_private() {
        let t = setup();
        t.services
            .share_create(ShareKind::Note, &t.note, 7)
            .unwrap();
        assert_eq!(
            t.services.notes_set_private(&t.note, true, false),
            Err(AppError::invalid(Field::Link, Reason::AlreadyShared))
        );

        t.online.set_online(false);
        assert_eq!(
            t.services.notes_set_private(&t.note, true, true),
            Err(AppError::Offline)
        );
        assert!(!t.services.notes_get(&t.note).unwrap().private);
        assert_eq!(
            t.services.shares_list().unwrap().len(),
            1,
            "its link stayed as it was"
        );

        t.online.set_online(true);
        assert!(
            t.services
                .notes_set_private(&t.note, true, true)
                .unwrap()
                .private
        );
        assert!(t.services.shares_list().unwrap().is_empty());
    }

    #[test]
    fn a_link_that_still_waits_to_be_removed_is_gone_first_too() {
        let t = setup();
        let link = t
            .services
            .share_create(ShareKind::Note, &t.note, 7)
            .unwrap();
        t.online.set_online(false);
        t.services.share_revoke(&link.id).unwrap();
        assert_eq!(
            t.services.notes_set_private(&t.note, true, false),
            Err(AppError::Offline),
            "the page can still be read"
        );
        t.online.set_online(true);
        assert!(
            t.services
                .notes_set_private(&t.note, true, false)
                .unwrap()
                .private
        );
    }

    #[test]
    fn the_person_finds_it_by_its_words_and_sees_only_its_title() {
        let t = setup();
        t.services.notes_set_private(&t.note, true, false).unwrap();
        let hits = t.services.search(MARKER, None).unwrap();
        assert_eq!(hits.len(), 1);
        assert!(hits[0].private);
        assert_eq!((hits[0].title.as_str(), hits[0].snippet.as_str()), ("", ""));

        t.services.notes_delete(&t.note).unwrap();
        let trash = t.services.trash_list().unwrap();
        assert_eq!(
            (trash[0].kind, trash[0].title.as_str()),
            (TrashKind::Note, "")
        );
    }

    #[test]
    fn an_export_says_that_it_is_private_and_an_import_keeps_it_so() {
        let t = setup();
        t.services.notes_set_private(&t.note, true, false).unwrap();
        let folder = std::env::temp_dir().join(format!("pewit-private-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let made = t.services.export_all(&folder, None).unwrap();
        let (fresh, _, _docs) = docs_fixture();
        fresh
            .import_from(Path::new(&made.path), true, None)
            .unwrap();
        std::fs::remove_dir_all(&folder).unwrap();
        assert!(fresh.notes_get(&t.note).unwrap().private);
    }

    /// Makes the marker of the note secret, as the page does it: the value first, then the text, then what is left of it.
    fn hide(t: &Setup) -> String {
        let id = t.services.note_secret_add(&t.note, MARKER).unwrap();
        let body = format!("the word is {}, keep it", reference(&id));
        t.services
            .notes_update(
                &t.note,
                NotePatch {
                    body: Some(body),
                    ..NotePatch::default()
                },
            )
            .unwrap();
        t.services.note_secret_settle(&t.note, &id, MARKER).unwrap();
        id
    }

    #[test]
    fn no_agent_tool_says_a_secret_and_none_can_touch_it() {
        let t = setup();
        let id = hide(&t);
        for (tool, answer) in t.ask_every_tool() {
            if let Ok(answer) = answer {
                let text = answer.to_string();
                assert!(!text.contains(MARKER), "{tool}: {text}");
                assert!(!text.contains(&id), "{tool} names it: {text}");
            }
        }
        let read = t.services.agent_run(&t.scope, "notes_list", json!({}));
        assert!(read.unwrap().result.to_string().contains(FOR_AGENTS));

        let before = t.services.notes_get(&t.note).unwrap().body;
        let whole = reference(&id);
        for (key, old, new) in [
            ("a", format!("is {FOR_AGENTS}"), "is gone".to_owned()),
            ("b", whole.clone(), "gone".to_owned()),
            ("c", "keep it".to_owned(), whole.clone()),
        ] {
            let answer = t.services.agent_run(
                &t.scope,
                "note_edit",
                json!({"id": t.note, "old_text": old, "new_text": new, "idempotency_key": key}),
            );
            assert_eq!(
                answer.map(|_| ()).unwrap_err().code,
                ErrorCode::Invalid,
                "{old}"
            );
        }
        let answer = t.services.agent_run(
            &t.scope,
            "note_append",
            json!({"id": t.note, "text": whole, "idempotency_key": "d"}),
        );
        assert_eq!(answer.map(|_| ()).unwrap_err().code, ErrorCode::Invalid);
        assert_eq!(t.services.notes_get(&t.note).unwrap().body, before);

        // Its other words can be changed, and the secret stays.
        t.services
            .agent_run(
                &t.scope,
                "note_edit",
                json!({"id": t.note, "old_text": "keep it", "new_text": "guard it", "idempotency_key": "e"}),
            )
            .unwrap();
        let after = t.services.notes_get(&t.note).unwrap();
        assert!(after.body.contains(&whole) && after.body.contains("guard it"));
        assert_eq!(t.services.note_secret_value(&t.note, &id).unwrap(), MARKER);
    }

    #[test]
    fn a_link_a_doc_the_trash_and_the_search_do_not_have_a_secret() {
        let t = setup();
        let id = hide(&t);
        let page = t
            .services
            .share_preview(ShareKind::Note, &t.note, &[])
            .unwrap();
        let page = format!("{page:?}");
        assert!(page.contains(DOTS), "{page}");
        assert!(!page.contains(MARKER) && !page.contains(&id), "{page}");

        assert!(t.services.search(MARKER, None).unwrap().is_empty());
        let hits = t.services.search("word", None).unwrap();
        assert!(hits[0].snippet.contains(DOTS), "{}", hits[0].snippet);
        assert!(!hits[0].snippet.contains(&id));

        let made = t.services.notes_promote(&t.note).unwrap();
        let doc = t.services.docs_read(&made.doc.id).unwrap();
        let doc = format!("{doc:?}");
        assert!(doc.contains(DOTS) && !doc.contains(MARKER) && !doc.contains(&id));
        t.services
            .notes_unpromote(&made.note.id, &made.doc.id)
            .unwrap();
        assert_eq!(t.services.note_secret_value(&t.note, &id).unwrap(), MARKER);

        t.services.notes_delete(&t.note).unwrap();
        let trash = format!("{:?}", t.services.trash_list().unwrap());
        assert!(!trash.contains(&id) && !trash.contains(MARKER), "{trash}");
    }

    #[test]
    fn what_agents_wrote_about_the_words_is_masked_when_they_become_secret() {
        let t = setup();
        t.services
            .agent_run(
                &t.scope,
                "note_append",
                json!({"id": t.note, "text": MARKER, "idempotency_key": "x"}),
            )
            .unwrap();
        let logged = |t: &Setup| serde_json::to_string(&t.services.agent_activity_list().unwrap());
        assert!(logged(&t).unwrap().contains(MARKER));
        hide(&t);
        assert!(!logged(&t).unwrap().contains(MARKER));
    }

    const PASSWORD: &str = "a long password";

    #[test]
    fn an_export_has_secrets_only_when_asked() {
        let t = setup();
        let id = hide(&t);
        let folder = std::env::temp_dir().join(format!("pewit-secrets-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let without = t.services.export_all(&folder, None).unwrap();
        let with = t.services.export_all(&folder, Some(PASSWORD)).unwrap();
        assert_eq!((without.secrets, with.secrets), (0, 1));
        let text = |path: &str| {
            std::fs::read_to_string(Path::new(path).join("pewit-export.json")).unwrap()
        };
        assert!(!text(&without.path).contains(MARKER) && text(&without.path).contains(DOTS));
        assert!(!text(&with.path).contains(MARKER) && text(&with.path).contains(&id));

        let (plain, _, _docs) = docs_fixture();
        plain
            .import_from(Path::new(&without.path), true, None)
            .unwrap();
        assert!(plain.notes_get(&t.note).unwrap().body.contains(DOTS));
        // The wrong password imports nothing; none at all brings the note, with dots.
        let (full, _, _more) = docs_fixture();
        let wrong = full.import_from(Path::new(&with.path), true, Some("another password"));
        assert_eq!(wrong, Err(ArchiveError::WrongPassword));
        assert!(full.notes_get(&t.note).is_err());
        let preview = full
            .import_from(Path::new(&with.path), false, None)
            .unwrap();
        assert_eq!(preview.secrets, 1);
        let (dots, _, _third) = docs_fixture();
        dots.import_from(Path::new(&with.path), true, None).unwrap();
        assert!(dots.notes_get(&t.note).unwrap().body.contains(DOTS));
        assert_eq!(
            t.services.export_all(&folder, Some("short")),
            Err(ArchiveError::ShortPassword)
        );
        full.import_from(Path::new(&with.path), true, Some(PASSWORD))
            .unwrap();
        assert_eq!(full.note_secret_value(&t.note, &id).unwrap(), MARKER);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    /// The files that read notes, and what keeps a private one back there. A new one belongs in this list only once its way
    /// out goes through `leaving`, or shows notes to nobody but the person.
    const READERS: [(&str, &str); 17] = [
        ("commands/notes.rs", "Pewit's own windows"),
        ("native/note_window.rs", "Pewit's own window for the note"),
        ("services/agent_reminders.rs", "may_leave(Agent)"),
        ("services/agent_shares.rs", "leaving(Agent)"),
        ("services/agent_tools.rs", "leaving(Agent), search_open"),
        ("services/agent_writes.rs", "leaving(Agent)"),
        ("services/archive.rs", "leaving(Export)"),
        ("services/note_secrets.rs", "the secrets of a note"),
        ("services/notes.rs", "the notes themselves"),
        ("services/promote.rs", "leaving(Doc)"),
        ("services/share.rs", "leaving(Link)"),
        ("store/db.rs", "takes old ones out of the Trash"),
        ("store/notes.rs", "the notes themselves"),
        ("store/reminders.rs", "the title, in Pewit's own windows"),
        ("store/search.rs", "gives no words of a private note"),
        ("store/secrets.rs", "the secrets of a note"),
        ("store/trash.rs", "gives no words of a private note"),
    ];

    #[test]
    fn every_file_that_reads_notes_is_known() {
        fn walk(dir: &Path, root: &Path, found: &mut Vec<String>) {
            for entry in std::fs::read_dir(dir).unwrap().map(Result::unwrap) {
                let path = entry.path();
                if path.is_dir() {
                    walk(&path, root, found);
                } else if path.extension().is_some_and(|end| end == "rs") {
                    let text = std::fs::read_to_string(&path).unwrap();
                    let code = text.split("#[cfg(test)]\nmod ").next().unwrap_or_default();
                    let reads = [
                        "notes_get(",
                        "notes_list(",
                        "notes_popped(",
                        "notes::",
                        "notes_store::",
                        "FROM notes",
                        "JOIN notes",
                    ];
                    let reads = code
                        .lines()
                        .filter(|line| !line.trim_start().starts_with("//"))
                        .any(|line| reads.iter().any(|word| line.contains(word)));
                    if reads {
                        let name = path.strip_prefix(root).unwrap();
                        found.push(name.to_string_lossy().into_owned());
                    }
                }
            }
        }
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut found = Vec::new();
        walk(&root, &root, &mut found);
        // No readers: these name the commands or this file, or are tests.
        let others = [
            "commands/mod.rs",
            "lib.rs",
            "services/journeys.rs",
            "services/note_outlet.rs",
        ];
        found.retain(|name| !others.contains(&name.as_str()));
        found.sort();
        let known: Vec<&str> = READERS.iter().map(|(file, _)| *file).collect();
        assert_eq!(found, known);
    }
}
