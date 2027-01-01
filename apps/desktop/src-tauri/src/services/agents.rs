//! AI agents that read Pewit through the local MCP server (Phase 14B, D-094): the master switch, one token per
//! agent with the Spaces it may see, and checking a token when a call comes in.

use std::collections::BTreeSet;

use aes_gcm::aead::Generate;
use serde::Serialize;
use ts_rs::TS;

use super::Services;
use crate::domain::agent::{self, AgentTool, ToolError};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::store::agents::{self as store, AgentRow};

/// The settings key of the master switch (Settings → AI access). Off when absent.
const ENABLED_KEY: &str = "agents.enabled";
/// "new" from the update that let agents read more (migration 0029), when there were agents, until the person has read it.
const NEWS_KEY: &str = "agents.reads_more";
/// `last_used_at` is written at most this often, so a busy agent does not write on every call.
const TOUCH_EVERY_MS: i64 = 60_000;

/// An agent as Settings shows it. The token is never part of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Agent {
    pub id: String,
    pub name: String,
    /// The Spaces it may see.
    pub space_ids: Vec<String>,
    /// The write tools turned on for it (14D); none at first.
    pub tools: Vec<AgentTool>,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number | null")]
    pub last_used_at: Option<i64>,
    pub revoked: bool,
}

/// A new agent and its token, which is shown this once and never again.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewAgentToken {
    pub agent: Agent,
    pub token: String,
}

impl From<AgentRow> for Agent {
    fn from(row: AgentRow) -> Self {
        Self {
            id: row.id,
            name: row.name,
            space_ids: row.spaces,
            tools: row
                .tools
                .iter()
                .filter_map(|name| AgentTool::parse(name))
                .collect(),
            created_at: row.created_at,
            last_used_at: row.last_used_at,
            revoked: row.revoked_at.is_some(),
        }
    }
}

/// Who is calling and what they may see, for one call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentScope {
    pub agent_id: String,
    pub name: String,
    /// Spaces that exist, are not archived and were chosen for this agent.
    pub spaces: BTreeSet<String>,
    /// This is the agent's first call ever: the server tells the windows, so Settings can say it connected.
    pub first_use: bool,
}

impl AgentScope {
    pub fn sees(&self, space_id: &str) -> bool {
        self.spaces.contains(space_id)
    }
}

impl Services {
    pub fn agents_enabled(&self) -> Result<bool, AppError> {
        Ok(self.settings_get(ENABLED_KEY)?.as_deref() == Some("true"))
    }

    pub fn agents_set_enabled(&self, enabled: bool) -> Result<(), AppError> {
        self.settings_set(ENABLED_KEY, if enabled { "true" } else { "false" })
    }

    /// Whether the person still has to be told that their agents read more since an update (D-211).
    pub fn agents_news(&self) -> Result<bool, AppError> {
        Ok(self.settings_get(NEWS_KEY)?.as_deref() == Some("new"))
    }

    pub fn agents_news_seen(&self) -> Result<(), AppError> {
        self.settings_set(NEWS_KEY, "seen")
    }

    /// Every agent, revoked ones too (so Settings can show them until they are removed).
    pub fn agents_list(&self) -> Result<Vec<Agent>, AppError> {
        self.read(|conn, _| Ok(store::list(conn)?.into_iter().map(Agent::from).collect()))
    }

    /// Makes an agent with a fresh token and no write tools. The Spaces must exist; at least one is needed.
    #[cfg(test)]
    pub fn agent_create(
        &self,
        name: &str,
        space_ids: &[String],
    ) -> Result<NewAgentToken, AppError> {
        self.agent_create_with_tools(name, space_ids, &[])
    }

    /// Makes an agent with a fresh token and these write tools already on, in one step, so a new agent can do what it
    /// was meant to as soon as it connects (D-101).
    pub fn agent_create_with_tools(
        &self,
        name: &str,
        space_ids: &[String],
        tools: &[AgentTool],
    ) -> Result<NewAgentToken, AppError> {
        let name = agent::clean_name(name).ok_or_else(|| {
            AppError::invalid(
                Field::Name,
                if name.trim().is_empty() {
                    Reason::Empty
                } else {
                    Reason::TooLong
                },
            )
        })?;
        let bytes = <[u8; agent::TOKEN_BYTES]>::generate();
        let token = agent::token_from_bytes(&bytes);
        let spaces = self.known_spaces(space_ids)?;
        let created = self.write(|tx, moment, ids| {
            let id = ids.new_id();
            store::insert(tx, &id, &name, &agent::token_hash(&token), moment.now_ms)?;
            store::set_spaces(tx, &id, &spaces)?;
            let names: Vec<&str> = tools.iter().map(|tool| tool.as_str()).collect();
            if !names.is_empty() {
                crate::store::agent_activity::set_tools(tx, &id, &names)?;
            }
            store::get(tx, &id)?.ok_or(AppError::Storage)
        })?;
        Ok(NewAgentToken {
            agent: created.into(),
            token,
        })
    }

    /// Replaces an agent's token (one that was lost or leaked): the old one is refused from its next call, and a new
    /// agent with the same name, Spaces and write tools is made, all in one step. Its token is shown once.
    pub fn agent_rotate(&self, id: &str) -> Result<NewAgentToken, AppError> {
        let bytes = <[u8; agent::TOKEN_BYTES]>::generate();
        let token = agent::token_from_bytes(&bytes);
        let created = self.write(|tx, moment, ids| {
            let old = store::get(tx, id)?.ok_or(AppError::not_found(Entity::Agent))?;
            if old.revoked_at.is_some() {
                return Err(AppError::not_found(Entity::Agent));
            }
            store::revoke(tx, id, moment.now_ms)?;
            let new_id = ids.new_id();
            store::insert(
                tx,
                &new_id,
                &old.name,
                &agent::token_hash(&token),
                moment.now_ms,
            )?;
            store::set_spaces(tx, &new_id, &old.spaces)?;
            let tools: Vec<&str> = old.tools.iter().map(String::as_str).collect();
            if !tools.is_empty() {
                crate::store::agent_activity::set_tools(tx, &new_id, &tools)?;
            }
            store::get(tx, &new_id)?.ok_or(AppError::Storage)
        })?;
        // Links the old token asked for and nobody approved yet are denied with it.
        let now_ms = self.moment().now_ms;
        self.approvals
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .deny_agent(id, now_ms);
        Ok(NewAgentToken {
            agent: created.into(),
            token,
        })
    }

    /// Changes which Spaces an agent may see (at least one).
    pub fn agent_set_spaces(&self, id: &str, space_ids: &[String]) -> Result<Agent, AppError> {
        let spaces = self.known_spaces(space_ids)?;
        self.write(|tx, _, _| {
            let found = store::get(tx, id)?.ok_or(AppError::not_found(Entity::Agent))?;
            if found.revoked_at.is_some() {
                return Err(AppError::invalid(Field::Space, Reason::Expired));
            }
            store::set_spaces(tx, id, &spaces)?;
            store::get(tx, id)?
                .map(Agent::from)
                .ok_or(AppError::Storage)
        })
    }

    /// Takes an agent's token back at once; its next call is refused.
    pub fn agent_revoke(&self, id: &str) -> Result<Agent, AppError> {
        let agent = self.write(|tx, moment, _| {
            store::revoke(tx, id, moment.now_ms)?;
            store::get(tx, id)?
                .map(Agent::from)
                .ok_or(AppError::not_found(Entity::Agent))
        })?;
        // Links it asked for and nobody approved yet are denied with it.
        let now_ms = self.moment().now_ms;
        self.approvals
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .deny_agent(id, now_ms);
        Ok(agent)
    }

    /// An agent's scope by its id, as a call would see it now; `None` when it is revoked or gone.
    pub(super) fn agent_scope_of(&self, id: &str) -> Result<Option<AgentScope>, AppError> {
        self.read(|conn, _| {
            let Some(row) = store::get(conn, id)?.filter(|row| row.revoked_at.is_none()) else {
                return Ok(None);
            };
            let live: BTreeSet<String> = self.spaces_live(conn)?.into_iter().collect();
            Ok(Some(AgentScope {
                agent_id: row.id,
                name: row.name,
                spaces: row
                    .spaces
                    .into_iter()
                    .filter(|space| live.contains(space))
                    .collect(),
                first_use: false,
            }))
        })
    }

    /// Removes a revoked agent from the list.
    pub fn agent_forget(&self, id: &str) -> Result<(), AppError> {
        self.write(|tx, _, _| {
            if store::delete_revoked(tx, id)? == 0 {
                return Err(AppError::invalid(Field::Name, Reason::Invalid));
            }
            Ok(())
        })
    }

    /// Who a token belongs to and what it may see. Unknown and revoked tokens get the same answer.
    pub fn agent_authenticate(&self, token: &str) -> Result<AgentScope, ToolError> {
        if !agent::looks_like_token(token) {
            return Err(ToolError::unauthorized());
        }
        let hash = agent::token_hash(token);
        let (row, live) = self
            .read(|conn, _| {
                let row = store::by_token_hash(conn, &hash)?;
                let live: BTreeSet<String> = self.spaces_live(conn)?.into_iter().collect();
                Ok((row, live))
            })
            .map_err(|_| ToolError::internal())?;
        let row = row
            .filter(|found| found.revoked_at.is_none())
            .ok_or_else(ToolError::unauthorized)?;
        let first_use = row.last_used_at.is_none();
        let now = self.moment().now_ms;
        if row.last_used_at.is_none_or(|at| now - at >= TOUCH_EVERY_MS) {
            // Only a hint for Settings: a failure here must not fail the call.
            let _ = self.write(|tx, moment, _| Ok(store::touch(tx, &row.id, moment.now_ms)?));
        }
        Ok(AgentScope {
            agent_id: row.id,
            name: row.name,
            spaces: row
                .spaces
                .into_iter()
                .filter(|space| live.contains(space))
                .collect(),
            first_use,
        })
    }

    /// The ids of the Spaces that are not archived.
    fn spaces_live(&self, conn: &rusqlite::Connection) -> Result<Vec<String>, AppError> {
        Ok(crate::store::spaces::list(conn, false)?
            .into_iter()
            .map(|space| space.id)
            .collect())
    }

    /// The given Spaces, each once, after checking that they exist; at least one.
    fn known_spaces(&self, space_ids: &[String]) -> Result<Vec<String>, AppError> {
        let chosen: BTreeSet<&String> = space_ids.iter().collect();
        if chosen.is_empty() {
            return Err(AppError::invalid(Field::Space, Reason::Empty));
        }
        let all: BTreeSet<String> = self
            .spaces_list(true)?
            .into_iter()
            .map(|space| space.id)
            .collect();
        if chosen.iter().any(|id| !all.contains(*id)) {
            return Err(AppError::not_found(Entity::Space));
        }
        Ok(chosen.into_iter().cloned().collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::agent::ErrorCode;
    use crate::domain::model::NewSpace;
    use crate::services::testing::fixture;

    fn space(services: &Services, name: &str) -> String {
        services
            .spaces_create(NewSpace {
                name: name.into(),
                color: None,
            })
            .unwrap()
            .id
    }

    #[test]
    fn the_switch_is_off_until_turned_on() {
        let (services, _) = fixture();
        assert!(!services.agents_enabled().unwrap());
        services.agents_set_enabled(true).unwrap();
        assert!(services.agents_enabled().unwrap());
        services.agents_set_enabled(false).unwrap();
        assert!(!services.agents_enabled().unwrap());
    }

    #[test]
    fn a_new_agent_gets_a_token_once_that_opens_only_its_spaces() {
        let (services, _) = fixture();
        let work = space(&services, "Work");
        let _home = space(&services, "Home");
        let made = services
            .agent_create(" APX ", std::slice::from_ref(&work))
            .unwrap();
        assert_eq!(made.agent.name, "APX");
        assert!(agent::looks_like_token(&made.token));
        // The token is not kept anywhere readable.
        assert!(!format!("{:?}", services.agents_list().unwrap()).contains(&made.token));

        let scope = services.agent_authenticate(&made.token).unwrap();
        assert_eq!(scope.name, "APX");
        assert_eq!(scope.spaces, BTreeSet::from([work]));
        assert!(services.agents_list().unwrap()[0].last_used_at.is_some());
    }

    #[test]
    fn only_the_first_call_ever_is_a_first_use() {
        let (services, _) = fixture();
        let work = space(&services, "Work");
        let made = services
            .agent_create("APX", std::slice::from_ref(&work))
            .unwrap();
        assert!(services.agents_list().unwrap()[0].last_used_at.is_none());
        assert!(services.agent_authenticate(&made.token).unwrap().first_use);
        assert!(!services.agent_authenticate(&made.token).unwrap().first_use);
    }

    #[test]
    fn an_agent_can_be_made_with_its_write_tools_already_on() {
        let (services, _) = fixture();
        let work = space(&services, "Work");
        let made = services
            .agent_create_with_tools(
                "APX",
                std::slice::from_ref(&work),
                &[AgentTool::TodoAdd, AgentTool::NoteAdd, AgentTool::TodoAdd],
            )
            .unwrap();
        // Once each, and nothing else.
        assert_eq!(
            made.agent.tools.iter().copied().collect::<BTreeSet<_>>(),
            BTreeSet::from([AgentTool::TodoAdd, AgentTool::NoteAdd])
        );
        assert_eq!(services.agents_list().unwrap()[0].tools, made.agent.tools);
        // A plain create still starts with none.
        let plain = services.agent_create("Other", &[work]).unwrap();
        assert!(plain.agent.tools.is_empty());
    }

    #[test]
    fn a_new_token_keeps_the_name_spaces_and_tools_and_ends_the_old_one() {
        let (services, _) = fixture();
        let work = space(&services, "Work");
        let old = services
            .agent_create_with_tools("APX", std::slice::from_ref(&work), &[AgentTool::TodoAdd])
            .unwrap();
        let new = services.agent_rotate(&old.agent.id).unwrap();

        assert_ne!(new.token, old.token);
        assert_ne!(new.agent.id, old.agent.id);
        assert_eq!(new.agent.name, "APX");
        assert_eq!(new.agent.space_ids, vec![work.clone()]);
        assert_eq!(new.agent.tools, vec![AgentTool::TodoAdd]);
        assert!(!new.agent.revoked);

        // The old token is refused the same way as any unknown one; the new one works and is a first use.
        assert_eq!(
            services.agent_authenticate(&old.token).unwrap_err().code,
            ErrorCode::Unauthorized
        );
        let scope = services.agent_authenticate(&new.token).unwrap();
        assert!(scope.first_use);
        assert_eq!(scope.spaces, BTreeSet::from([work]));

        let all = services.agents_list().unwrap();
        assert_eq!(all.len(), 2);
        assert!(all.iter().find(|a| a.id == old.agent.id).unwrap().revoked);
    }

    #[test]
    fn a_revoked_or_unknown_agent_has_no_new_token() {
        let (services, _) = fixture();
        let work = space(&services, "Work");
        let made = services.agent_create("APX", &[work]).unwrap();
        services.agent_revoke(&made.agent.id).unwrap();
        assert_eq!(
            services.agent_rotate(&made.agent.id).unwrap_err(),
            AppError::not_found(Entity::Agent)
        );
        assert_eq!(
            services.agent_rotate("nope").unwrap_err(),
            AppError::not_found(Entity::Agent)
        );
        assert_eq!(services.agents_list().unwrap().len(), 1);
    }

    #[test]
    fn a_revoked_or_unknown_token_is_refused_the_same_way() {
        let (services, _) = fixture();
        let work = space(&services, "Work");
        let made = services.agent_create("APX", &[work]).unwrap();
        services.agent_revoke(&made.agent.id).unwrap();
        let revoked = services.agent_authenticate(&made.token).unwrap_err();
        let unknown = services
            .agent_authenticate(&agent::token_from_bytes(&[9; agent::TOKEN_BYTES]))
            .unwrap_err();
        assert_eq!(revoked, unknown);
        assert_eq!(revoked.code, ErrorCode::Unauthorized);
        assert_eq!(
            services.agent_authenticate("garbage").unwrap_err().code,
            ErrorCode::Unauthorized
        );
        // Revoked agents stay listed until they are removed.
        assert!(services.agents_list().unwrap()[0].revoked);
        services.agent_forget(&made.agent.id).unwrap();
        assert!(services.agents_list().unwrap().is_empty());
    }

    #[test]
    fn an_archived_space_leaves_the_scope_until_it_comes_back() {
        let (services, _) = fixture();
        let work = space(&services, "Work");
        // The last open Space cannot be archived, so keep another one.
        let _home = space(&services, "Home");
        let made = services
            .agent_create("APX", std::slice::from_ref(&work))
            .unwrap();
        services.spaces_set_archived(&work, true).unwrap();
        assert!(
            services
                .agent_authenticate(&made.token)
                .unwrap()
                .spaces
                .is_empty()
        );
        services.spaces_set_archived(&work, false).unwrap();
        assert!(
            services
                .agent_authenticate(&made.token)
                .unwrap()
                .sees(&work)
        );
    }

    #[test]
    fn names_and_spaces_are_checked() {
        let (services, _) = fixture();
        let work = space(&services, "Work");
        assert_eq!(
            services
                .agent_create("  ", std::slice::from_ref(&work))
                .unwrap_err(),
            AppError::invalid(Field::Name, Reason::Empty)
        );
        assert_eq!(
            services.agent_create("APX", &[]).unwrap_err(),
            AppError::invalid(Field::Space, Reason::Empty)
        );
        assert_eq!(
            services.agent_create("APX", &["nope".into()]).unwrap_err(),
            AppError::not_found(Entity::Space)
        );
        let made = services
            .agent_create("APX", std::slice::from_ref(&work))
            .unwrap();
        let home = space(&services, "Home");
        let changed = services
            .agent_set_spaces(&made.agent.id, &[home.clone(), home.clone()])
            .unwrap();
        assert_eq!(changed.space_ids, vec![home]);
        services.agent_revoke(&made.agent.id).unwrap();
        assert!(services.agent_set_spaces(&made.agent.id, &[work]).is_err());
    }

    #[test]
    fn two_agents_have_two_tokens() {
        let (services, _) = fixture();
        let work = space(&services, "Work");
        let one = services
            .agent_create("APX", std::slice::from_ref(&work))
            .unwrap();
        let two = services.agent_create("Other", &[work]).unwrap();
        assert_ne!(one.token, two.token);
        services.agent_revoke(&one.agent.id).unwrap();
        assert!(services.agent_authenticate(&two.token).is_ok());
    }
}
