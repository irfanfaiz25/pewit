//! The read-only tools an agent can call (Phase 14B, D-094; more since 22G, D-211; `docs/MCP.md`). Reminders are in
//! `agent_reminders.rs` and findings in `agent_findings.rs`. Each one calls the same service methods
//! the commands use, then keeps only what the agent's scope allows. An item outside the scope is `not_found`,
//! exactly like an id that never existed.

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use super::Services;
use super::agent_writes::{text_hash, todo_json};
use super::agents::AgentScope;
use super::note_outlet::{Outlet, leaving};
use crate::domain::agent::{self, AgentTool, ToolError};
use crate::domain::civil;
use crate::domain::error::AppError;
use crate::domain::model::{
    Doc, RepeatKind, SearchHit, SearchKind, SeriesRule, Todo, TodoQuery, TodoStep, TodoView,
};
use crate::domain::share::ShareKind;
use crate::store::{agent_activity, todos};

/// Search results per call, at most and by default.
const MAX_SEARCH: usize = 50;
const DEFAULT_SEARCH: usize = 20;

pub(super) fn args<T: DeserializeOwned + Default>(value: Value) -> Result<T, ToolError> {
    if value.is_null() {
        return Ok(T::default());
    }
    serde_json::from_value(value)
        .map_err(|error| ToolError::invalid(format!("The arguments are not valid: {error}.")))
}

/// What a service error means to an agent: never a path or a storage detail.
pub(super) fn tool_error(error: AppError) -> ToolError {
    match error {
        AppError::NotFound { .. } => ToolError::not_found(),
        AppError::Invalid { .. } => ToolError::invalid("A value is not valid."),
        _ => ToolError::internal(),
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Debug, Default, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Status {
    #[default]
    Open,
    Done,
    All,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct TodosArgs {
    space_id: Option<String>,
    #[serde(default)]
    status: Status,
    due_from: Option<String>,
    due_to: Option<String>,
    cursor: Option<String>,
    limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct ListArgs {
    space_id: Option<String>,
    cursor: Option<String>,
    limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct SearchArgs {
    query: String,
    space_id: Option<String>,
    limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct IdArgs {
    id: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct ReadArgs {
    id: String,
    #[serde(default)]
    offset: usize,
}

pub(super) fn date(text: Option<&str>, name: &str) -> Result<(), ToolError> {
    match text {
        Some(value) if civil::parse_date(value).is_none() => Err(ToolError::invalid(format!(
            "{name} must be a date written YYYY-MM-DD."
        ))),
        _ => Ok(()),
    }
}

/// The days in a week's bit mask (bit 0 is Monday), as words.
pub(super) fn weekdays(mask: u8) -> Vec<&'static str> {
    ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
        .into_iter()
        .enumerate()
        .filter(|(day, _)| mask & (1 << day) != 0)
        .map(|(_, name)| name)
        .collect()
}

pub(super) fn step_json(step: &TodoStep) -> Value {
    json!({"id": step.id, "title": step.title, "done": step.done_at.is_some()})
}

/// How a todo comes again.
fn rule_json(rule: &SeriesRule) -> Value {
    match rule {
        SeriesRule::Dates { dates } => json!({"kind": "dates", "dates": dates}),
        SeriesRule::Weekly { days, start, end } => {
            json!({"kind": "weekly", "weekdays": weekdays(*days), "start": start, "end": end})
        }
        SeriesRule::Monthly { days, start, end } => {
            json!({"kind": "monthly", "days": days, "start": start, "end": end})
        }
    }
}

/// How a reminder comes again; nothing when it does not.
pub(super) fn repeat_json(repeat: RepeatKind, days: u8) -> Value {
    match repeat {
        RepeatKind::None => Value::Null,
        RepeatKind::Weekly => json!({"kind": "weekly", "weekdays": weekdays(days)}),
        other => json!({"kind": other}),
    }
}

impl Services {
    /// Runs one tool for an agent. Unknown tools are `invalid`; the answer is JSON for the helper to pass on.
    pub fn agent_call(
        &self,
        scope: &AgentScope,
        tool: &str,
        input: Value,
    ) -> Result<Value, ToolError> {
        match tool {
            "spaces_list" => {
                args::<NoArgs>(input)?;
                self.tool_spaces(scope)
            }
            "todos_list" => self.tool_todos(scope, args(input)?),
            "todos_search" => self.tool_search(scope, args(input)?, SearchKind::Todo),
            "todo_read" => self.tool_todo(scope, args(input)?),
            "notes_list" => self.tool_notes(scope, args(input)?),
            "notes_search" => self.tool_search(scope, args(input)?, SearchKind::Note),
            "note_read" => self.tool_note(scope, args(input)?),
            "docs_list" => self.tool_docs(scope, args(input)?),
            "docs_search" => self.tool_search(scope, args(input)?, SearchKind::Doc),
            "docs_read" => self.tool_doc(scope, args(input)?),
            "reminders_list" => self.tool_reminders(scope, args(input)?),
            "findings_list" => self.tool_findings(scope, &args(input)?),
            "finding_read" => self.tool_finding(scope, &args(input)?),
            "finding_picture" => self.tool_finding_picture(scope, &args(input)?),
            "shares_list" => {
                args::<NoArgs>(input)?;
                self.tool_shares(scope)
            }
            _ => Err(ToolError::invalid("There is no tool with that name.")),
        }
    }

    /// A reading tool with a switch is refused while that is off.
    pub(super) fn require_tool(
        &self,
        scope: &AgentScope,
        tool: AgentTool,
    ) -> Result<(), ToolError> {
        let on = self
            .read(|conn, _| {
                Ok(agent_activity::has_tool(
                    conn,
                    &scope.agent_id,
                    tool.as_str(),
                )?)
            })
            .map_err(tool_error)?;
        if on {
            Ok(())
        } else {
            Err(ToolError::forbidden())
        }
    }

    /// The one Space asked for (if in scope), or every Space in scope.
    pub(super) fn chosen_spaces(
        &self,
        scope: &AgentScope,
        space_id: Option<&str>,
    ) -> Result<Vec<String>, ToolError> {
        match space_id {
            Some(id) if scope.sees(id) => Ok(vec![id.to_string()]),
            Some(_) => Err(ToolError::not_found()),
            None => Ok(scope.spaces.iter().cloned().collect()),
        }
    }

    fn tool_spaces(&self, scope: &AgentScope) -> Result<Value, ToolError> {
        let spaces: Vec<Value> = self
            .spaces_list(false)
            .map_err(tool_error)?
            .into_iter()
            .filter(|space| scope.sees(&space.id))
            .map(|space| json!({"id": space.id, "name": space.name, "color": space.color}))
            .collect();
        Ok(json!({ "items": spaces }))
    }

    fn tool_todos(&self, scope: &AgentScope, query: TodosArgs) -> Result<Value, ToolError> {
        date(query.due_from.as_deref(), "due_from")?;
        date(query.due_to.as_deref(), "due_to")?;
        let mut todos: Vec<Todo> = Vec::new();
        for space in self.chosen_spaces(scope, query.space_id.as_deref())? {
            todos.extend(
                self.todos_list(&TodoQuery {
                    space_id: Some(space),
                    view: TodoView::All,
                    include_done: query.status != Status::Open,
                })
                .map_err(tool_error)?,
            );
        }
        let within = |todo: &Todo| {
            let done = todo.done_at.is_some();
            let status = match query.status {
                Status::Open => !done,
                Status::Done => done,
                Status::All => true,
            };
            // Dates are YYYY-MM-DD, so text order is date order. A range leaves out undated todos.
            let from = query
                .due_from
                .as_deref()
                .is_none_or(|from| todo.due_date.as_deref().is_some_and(|due| due >= from));
            let to = query
                .due_to
                .as_deref()
                .is_none_or(|to| todo.due_date.as_deref().is_some_and(|due| due <= to));
            status && from && to
        };
        let items: Vec<Value> = todos
            .iter()
            .filter(|todo| within(todo) && scope.sees(&todo.space_id))
            .map(todo_json)
            .collect();
        let (items, next) = agent::page(&items, query.cursor.as_deref(), query.limit)?;
        Ok(json!({ "items": items, "next": next }))
    }

    fn tool_notes(&self, scope: &AgentScope, query: ListArgs) -> Result<Value, ToolError> {
        let mut items: Vec<Value> = Vec::new();
        for space in self.chosen_spaces(scope, query.space_id.as_deref())? {
            for note in self.notes_list(Some(&space)).map_err(tool_error)? {
                if !scope.sees(&note.space_id) {
                    continue;
                }
                let Some(note) = leaving(note, Outlet::Agent) else {
                    continue;
                };
                let (text, truncated) = agent::cut(&note.body, agent::NOTE_PREVIEW_CHARS);
                items.push(json!({
                    "id": note.id,
                    "space_id": note.space_id,
                    "title": note.title,
                    "updated_at": note.updated_at,
                    "untrusted_content": text,
                    "truncated": truncated,
                }));
            }
        }
        let (items, next) = agent::page(&items, query.cursor.as_deref(), query.limit)?;
        Ok(json!({ "items": items, "next": next }))
    }

    /// One todo with all that is in it.
    fn tool_todo(&self, scope: &AgentScope, query: IdArgs) -> Result<Value, ToolError> {
        let found = self.todos_snapshot(&query.id).map_err(tool_error)?;
        if !scope.sees(&found.todo.space_id) {
            return Err(ToolError::not_found());
        }
        let mut answer = todo_json(&found.todo);
        answer["steps"] = found.steps.iter().map(step_json).collect();
        answer["reminder"] = found.reminder.map_or(Value::Null, |reminder| {
            json!({
                "id": reminder.id,
                "date": reminder.date,
                "time": reminder.time,
                "repeat": repeat_json(reminder.repeat, reminder.repeat_days),
                "updated_at": reminder.updated_at,
            })
        });
        answer["repeat"] = found
            .series
            .map_or(Value::Null, |series| rule_json(&series.rule));
        // A hundred long steps leave less room for the note.
        let (note, cut) = agent::fitting(&found.todo.notes, &answer);
        answer["untrusted_content"] = json!(note);
        if cut {
            answer["truncated"] = json!(true);
        }
        Ok(answer)
    }

    /// One note, page by page.
    fn tool_note(&self, scope: &AgentScope, query: ReadArgs) -> Result<Value, ToolError> {
        let note = self.notes_get(&query.id).map_err(tool_error)?;
        let hash = text_hash(&note.body);
        let note = leaving(note, Outlet::Agent)
            .filter(|note| scope.sees(&note.space_id))
            .ok_or_else(ToolError::not_found)?;
        let (text, next_offset) = agent::chunk(&note.body, query.offset, agent::DOC_CHUNK_CHARS);
        Ok(json!({
            "id": note.id,
            "space_id": note.space_id,
            "title": note.title,
            "updated_at": note.updated_at,
            "hash": hash,
            "untrusted_content": text,
            "next_offset": next_offset,
        }))
    }

    /// The docs, the one that changed last first.
    fn tool_docs(&self, scope: &AgentScope, query: ListArgs) -> Result<Value, ToolError> {
        let mut docs: Vec<Doc> = Vec::new();
        for space in self.chosen_spaces(scope, query.space_id.as_deref())? {
            docs.extend(self.docs_list(Some(&space)).map_err(tool_error)?);
        }
        docs.retain(|doc| scope.sees(&doc.space_id));
        docs.sort_by(|a, b| {
            b.updated_at
                .cmp(&a.updated_at)
                .then_with(|| a.id.cmp(&b.id))
        });
        let (docs, next) = agent::page(&docs, query.cursor.as_deref(), query.limit)?;
        let items: Vec<Value> = docs
            .iter()
            .map(|doc| {
                json!({
                    "id": doc.id,
                    "space_id": doc.space_id,
                    "title": doc.title,
                    "updated_at": doc.updated_at,
                })
            })
            .collect();
        Ok(json!({ "items": items, "next": next }))
    }

    fn tool_search(
        &self,
        scope: &AgentScope,
        query: SearchArgs,
        kind: SearchKind,
    ) -> Result<Value, ToolError> {
        let text = query.query.trim();
        if text.is_empty() || text.chars().count() > agent::MAX_QUERY_CHARS {
            return Err(ToolError::invalid(format!(
                "query must have 1 to {} characters.",
                agent::MAX_QUERY_CHARS
            )));
        }
        let limit = query.limit.unwrap_or(DEFAULT_SEARCH);
        if limit == 0 || limit > MAX_SEARCH {
            return Err(ToolError::invalid(format!(
                "The limit must be from 1 to {MAX_SEARCH}."
            )));
        }
        // One search per Space in scope, so hits in Spaces the agent cannot see never crowd out the ones it can.
        let mut hits: Vec<SearchHit> = Vec::new();
        for space in self.chosen_spaces(scope, query.space_id.as_deref())? {
            hits.extend(
                self.search_open(text, &space, kind, limit)
                    .map_err(tool_error)?
                    .into_iter()
                    .filter(|hit| scope.sees(&hit.space_id)),
            );
        }
        hits.truncate(limit);
        // A todo comes as it does in the list, so the agent knows whether it is done.
        let items = self
            .read(|conn, _| {
                let mut items = Vec::with_capacity(hits.len());
                for hit in &hits {
                    let mut item = match kind {
                        SearchKind::Todo => match todos::get(conn, &hit.id)? {
                            Some(todo) => todo_json(&todo),
                            None => continue,
                        },
                        _ => json!({"id": hit.id, "space_id": hit.space_id, "title": hit.title}),
                    };
                    item["untrusted_content"] = json!(hit.snippet);
                    items.push(item);
                }
                Ok(items)
            })
            .map_err(tool_error)?;
        Ok(json!({ "items": items }))
    }

    fn tool_doc(&self, scope: &AgentScope, query: ReadArgs) -> Result<Value, ToolError> {
        let doc = self.docs_get(&query.id).map_err(tool_error)?;
        if !scope.sees(&doc.space_id) {
            return Err(ToolError::not_found());
        }
        let content = self.docs_read(&query.id).map_err(tool_error)?;
        let (text, next_offset) =
            agent::chunk(&content.content, query.offset, agent::DOC_CHUNK_CHARS);
        Ok(json!({
            "id": doc.id,
            "space_id": doc.space_id,
            "title": doc.title,
            "updated_at": doc.updated_at,
            "untrusted_content": text,
            "next_offset": next_offset,
        }))
    }

    fn tool_shares(&self, scope: &AgentScope) -> Result<Value, ToolError> {
        let shares = self.shares_list().map_err(tool_error)?;
        let items: Vec<Value> = shares
            .into_iter()
            .filter(|share| {
                let space = match share.kind {
                    ShareKind::Todos | ShareKind::Findings => Some(share.item_id.clone()),
                    ShareKind::Project => self
                        .projects_get(&share.item_id)
                        .ok()
                        .map(|project| project.space_id),
                    ShareKind::Doc => self.docs_get(&share.item_id).ok().map(|doc| doc.space_id),
                    ShareKind::Note => self
                        .notes_get(&share.item_id)
                        .ok()
                        .and_then(|note| leaving(note, Outlet::Agent))
                        .map(|note| note.space_id),
                };
                space.is_some_and(|space| scope.sees(&space))
            })
            .map(|share| {
                // Never the link, its key or its delete token: only what Settings shows.
                json!({
                    "id": share.id,
                    "kind": share.kind,
                    "title": share.title,
                    "expires_at": share.expires_at,
                    "state": share.state,
                })
            })
            .collect();
        Ok(json!({ "items": items }))
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::domain::agent::{AgentTool, ErrorCode};
    use crate::domain::model::{NewDoc, NewNote, NewSpace, NewTodo};
    use crate::services::share::testing::FakeService;
    use crate::services::testing::docs_fixture;
    use crate::store::docfiles::testing::TempDocs;

    struct Setup {
        services: Services,
        work: String,
        home: String,
        scope: AgentScope,
        _docs: TempDocs,
    }

    fn setup() -> Setup {
        let (services, clock, docs) = docs_fixture();
        let services = services.with_share_transport(FakeService::new(clock.now_ms_for_test()));
        let space = |name: &str| {
            services
                .spaces_create(NewSpace {
                    name: name.into(),
                    color: None,
                })
                .unwrap()
                .id
        };
        let work = space("Work");
        let home = space("Home");
        let scope = AgentScope {
            agent_id: "a".into(),
            name: "APX".into(),
            spaces: BTreeSet::from([work.clone()]),
            first_use: false,
        };
        Setup {
            services,
            work,
            home,
            scope,
            _docs: docs,
        }
    }

    impl Setup {
        fn call(&self, tool: &str, input: Value) -> Result<Value, ToolError> {
            self.services.agent_call(&self.scope, tool, input)
        }

        fn todo(&self, space: &str, title: &str, due: Option<&str>) -> String {
            self.services
                .todos_create(NewTodo {
                    space_id: space.into(),
                    title: title.into(),
                    notes: None,
                    due_date: due.map(Into::into),
                    due_time: None,
                })
                .unwrap()
                .id
        }

        fn note(&self, space: &str, body: &str) -> String {
            self.services
                .notes_create(NewNote {
                    space_id: space.into(),
                    title: Some("N".into()),
                    body: Some(body.into()),
                })
                .unwrap()
                .id
        }

        fn doc(&self, space: &str, title: &str, content: &str) -> String {
            self.services
                .docs_create(NewDoc {
                    space_id: space.into(),
                    title: title.into(),
                    content: Some(content.into()),
                })
                .unwrap()
                .id
        }
    }

    fn titles(value: &Value) -> Vec<String> {
        value["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|item| item["title"].as_str().unwrap_or_default().to_string())
            .collect()
    }

    #[test]
    fn only_the_spaces_in_scope_are_listed() {
        let t = setup();
        let listed = t.call("spaces_list", Value::Null).unwrap();
        let items = listed["items"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["id"], t.work.as_str());
        assert_eq!(items[0]["name"], "Work");
    }

    #[test]
    fn todos_are_filtered_by_status_and_due_range_and_never_leave_the_scope() {
        let t = setup();
        t.todo(&t.work, "Send report", Some("2026-12-17"));
        t.todo(&t.work, "Plan", Some("2026-12-30"));
        t.todo(&t.work, "Someday", None);
        let done = t.todo(&t.work, "Done one", None);
        t.services.todos_set_done(&done, true).unwrap();
        t.todo(&t.home, "Secret", Some("2026-12-17"));

        let open = t.call("todos_list", json!({})).unwrap();
        let mut names = titles(&open);
        names.sort();
        assert_eq!(names, vec!["Plan", "Send report", "Someday"]);

        let ranged = t
            .call(
                "todos_list",
                json!({"due_from": "2026-12-16", "due_to": "2026-12-20"}),
            )
            .unwrap();
        assert_eq!(titles(&ranged), vec!["Send report"]);
        assert_eq!(
            titles(&t.call("todos_list", json!({"status": "done"})).unwrap()),
            vec!["Done one"]
        );
        assert_eq!(
            titles(&t.call("todos_list", json!({"status": "all"})).unwrap()).len(),
            4
        );

        assert_eq!(
            t.call("todos_list", json!({"space_id": t.home}))
                .unwrap_err()
                .code,
            ErrorCode::NotFound
        );
        assert_eq!(
            t.call("todos_list", json!({"due_from": "17/12/2026"}))
                .unwrap_err()
                .code,
            ErrorCode::Invalid
        );
        assert_eq!(
            t.call("todos_list", json!({"status": "later"}))
                .unwrap_err()
                .code,
            ErrorCode::Invalid
        );
    }

    #[test]
    fn lists_are_paged() {
        let t = setup();
        for index in 0..5 {
            t.todo(&t.work, &format!("T{index}"), None);
        }
        let first = t.call("todos_list", json!({"limit": 2})).unwrap();
        assert_eq!(first["items"].as_array().unwrap().len(), 2);
        let next = first["next"].as_str().unwrap().to_string();
        let second = t
            .call("todos_list", json!({"limit": 2, "cursor": next}))
            .unwrap();
        assert_eq!(second["items"].as_array().unwrap().len(), 2);
        let last = t
            .call("todos_list", json!({"limit": 2, "cursor": "4"}))
            .unwrap();
        assert!(last["next"].is_null());
    }

    #[test]
    fn notes_come_back_as_untrusted_content_cut_to_size() {
        let t = setup();
        t.note(&t.work, &"a".repeat(agent::NOTE_PREVIEW_CHARS + 5));
        t.note(&t.home, "secret");
        let listed = t.call("notes_list", Value::Null).unwrap();
        let items = listed["items"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(
            items[0]["untrusted_content"]
                .as_str()
                .unwrap()
                .chars()
                .count(),
            agent::NOTE_PREVIEW_CHARS
        );
        assert_eq!(items[0]["truncated"], true);
    }

    #[test]
    fn search_finds_only_in_scope_and_only_its_kind() {
        let t = setup();
        t.note(&t.work, "budget for the offsite");
        t.note(&t.home, "budget at home");
        t.doc(&t.work, "Budget plan", "# Budget\n\nThe offsite budget.\n");
        t.doc(&t.home, "Home budget", "budget\n");
        t.todo(&t.work, "budget todo", None);

        let notes = t.call("notes_search", json!({"query": "budget"})).unwrap();
        assert_eq!(notes["items"].as_array().unwrap().len(), 1);
        let docs = t.call("docs_search", json!({"query": "budget"})).unwrap();
        assert_eq!(titles(&docs), vec!["Budget plan"]);
        assert!(docs["items"][0]["untrusted_content"].is_string());

        assert_eq!(
            t.call("docs_search", json!({"query": "  "}))
                .unwrap_err()
                .code,
            ErrorCode::Invalid
        );
        assert_eq!(
            t.call("docs_search", json!({"query": "x", "space_id": t.home}))
                .unwrap_err()
                .code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn a_doc_is_read_in_chunks_and_a_doc_out_of_scope_does_not_exist() {
        let t = setup();
        let mine = t.doc(&t.work, "Plan", "# Plan\n\nShip it.\n");
        let hidden = t.doc(&t.home, "Diary", "private\n");

        let read = t.call("docs_read", json!({"id": mine})).unwrap();
        assert_eq!(read["title"], "Plan");
        assert_eq!(read["untrusted_content"], "# Plan\n\nShip it.\n");
        assert!(read["next_offset"].is_null());

        let out_of_scope = t.call("docs_read", json!({"id": hidden})).unwrap_err();
        let missing = t
            .call("docs_read", json!({"id": "no-such-doc"}))
            .unwrap_err();
        assert_eq!(out_of_scope, missing);
        assert_eq!(missing.code, ErrorCode::NotFound);

        let big = t.doc(&t.work, "Big", &"x".repeat(agent::DOC_CHUNK_CHARS + 10));
        let first = t.call("docs_read", json!({"id": big})).unwrap();
        assert_eq!(first["next_offset"], agent::DOC_CHUNK_CHARS);
        let rest = t
            .call(
                "docs_read",
                json!({"id": big, "offset": agent::DOC_CHUNK_CHARS}),
            )
            .unwrap();
        assert_eq!(rest["untrusted_content"].as_str().unwrap().len(), 10);
    }

    #[test]
    fn shares_are_listed_for_items_in_scope_without_their_link() {
        let t = setup();
        let mine = t.doc(&t.work, "Plan", "plan\n");
        let hidden = t.doc(&t.home, "Diary", "private\n");
        t.services.shares_set_enabled(true).unwrap();
        t.services.share_create(ShareKind::Doc, &mine, 7).unwrap();
        t.services.share_create(ShareKind::Doc, &hidden, 7).unwrap();

        let listed = t.call("shares_list", json!({})).unwrap();
        assert_eq!(titles(&listed), vec!["Plan"]);
        let text = listed.to_string();
        assert!(!text.contains("https://"));
        assert!(!text.contains("#"));
    }

    /// The helper lists its tools from `mcp-helper/tools.json` and speaks `APP_PROTOCOL`: both must match the app.
    #[test]
    fn the_helper_lists_exactly_the_tools_the_app_serves_and_speaks_its_protocol() {
        let t = setup();
        let listed: Vec<Value> =
            serde_json::from_str(include_str!("../../mcp-helper/tools.json")).unwrap();
        let names: Vec<&str> = listed
            .iter()
            .map(|tool| tool["name"].as_str().unwrap())
            .collect();
        assert_eq!(names, agent::TOOL_NAMES.to_vec());
        // The write tools are exactly the ones the app knows as writes.
        for tool in AgentTool::ALL {
            assert!(names.contains(&tool.as_str()));
        }
        for name in names {
            // Any answer but "no such tool" means the app knows it (some need arguments or a switch).
            if let Err(error) = t.services.agent_run(&t.scope, name, json!({})) {
                assert_ne!(error.message, "There is no tool with that name.", "{name}");
            }
        }
        let helper = include_str!("../../mcp-helper/src/lib.rs");
        assert!(helper.contains(&format!(
            "pub const APP_PROTOCOL: u32 = {};",
            agent::PROTOCOL_VERSION
        )));
    }

    #[test]
    fn unknown_tools_and_arguments_are_refused() {
        let t = setup();
        assert_eq!(
            t.call("todo_delete", json!({})).unwrap_err().code,
            ErrorCode::Invalid
        );
        assert_eq!(
            t.call("spaces_list", json!({"extra": 1})).unwrap_err().code,
            ErrorCode::Invalid
        );
        assert_eq!(
            t.call("todos_list", json!({"limit": 1000}))
                .unwrap_err()
                .code,
            ErrorCode::Invalid
        );
    }

    #[test]
    fn an_agent_with_no_spaces_sees_nothing() {
        let mut t = setup();
        t.todo(&t.work, "Send report", None);
        t.scope.spaces.clear();
        assert!(
            t.call("todos_list", json!({})).unwrap()["items"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        assert!(
            t.call("spaces_list", json!({})).unwrap()["items"]
                .as_array()
                .unwrap()
                .is_empty()
        );
    }
}
