//! Commands for Settings → AI access (Phase 14B, D-094): the master switch that starts and stops the local MCP socket,
//! and the agents with their tokens and Spaces. Thin: the rules are in `services/agents.rs`, the socket in
//! `native/mcp.rs`.

use std::sync::Arc;

use tauri::{AppHandle, Manager};

use super::{DataServices, changed, run};
use crate::domain::agent::AgentTool;
use crate::domain::approval::Approval;
use crate::domain::error::{AppError, Entity};
use crate::domain::island::{IslandKind, agent_notice, agent_reply_notice, share_ask_notice};
use crate::native::backup::DataDir;
use crate::native::mcp::{ChangeHook, McpControl};
use crate::scheduler::Scheduler;
use crate::services::{Agent, AgentActivity, AgentChange, NewAgentToken};

/// A reminder may ring at another time now, and so may the one of a todo that was changed, moved or completed: without this
/// the scheduler would notice up to five minutes later.
fn scheduler_too(app: &AppHandle, entity: Entity) {
    match entity {
        Entity::Todo => super::todos::reminders_may_have_changed(app),
        Entity::Reminder => app.state::<Scheduler>().poke(),
        _ => {}
    }
}

/// What happens after an agent changed something: every window reloads the item, Settings reloads the activity log,
/// and the agent's first change of the day is said in the island (once a day per agent, D-096).
fn change_hook(app: &AppHandle) -> ChangeHook {
    let app = app.clone();
    Arc::new(move |change: &AgentChange| {
        if change.entity == Entity::Agent {
            // The agent's first call: Settings reloads the list and shows "Connected".
            changed(&app, Entity::Agent, vec![change.id.clone()]);
            return;
        }
        let language = crate::native::locale::preferred_language();
        if let Some(title) = &change.asks_to_share {
            // A request waits for the person: say so, and when the island cannot, bring Settings forward instead,
            // so a request never times out unseen while someone is at the Mac.
            let (title, detail) = share_ask_notice(&language, &change.agent_name, title);
            if !crate::native::island::post(&app, IslandKind::Agent, &title, &detail, None) {
                crate::native::main_window::open(&app);
            }
            changed(&app, Entity::Agent, vec![change.id.clone()]);
            return;
        }
        changed(&app, change.entity, vec![change.id.clone()]);
        scheduler_too(&app, change.entity);
        changed(&app, Entity::Agent, vec![]);
        // A reply goes to somebody else, so the first of a day is said even when the agent changed something before it.
        let notice = if change.first_reply_today {
            Some(agent_reply_notice(&language, &change.agent_name))
        } else {
            change
                .first_today
                .then(|| agent_notice(&language, &change.agent_name))
        };
        if let Some((title, detail)) = notice {
            // Only the island: the activity log is the record, so no notification waits when it cannot show.
            crate::native::island::post(&app, IslandKind::Agent, &title, &detail, None);
        }
    })
}

/// Starts or stops the socket to match the switch. A socket that cannot be made is reported, not fatal.
pub(crate) fn apply_agents_switch(app: &AppHandle, on: bool) -> Result<(), AppError> {
    let services = Arc::clone(&app.state::<DataServices>().0);
    let Some(dir) = app.try_state::<DataDir>() else {
        return Ok(());
    };
    let control = app.state::<McpControl>();
    control
        .set(on, &services, &dir.0, change_hook(app))
        .map_err(AppError::storage)
}

/// Where the `pewit-mcp` helper is, for the agent's MCP settings: next to Pewit's own binary inside the app.
#[tauri::command]
pub fn agents_helper_path() -> Result<String, AppError> {
    let exe = std::env::current_exe().map_err(AppError::storage)?;
    let dir = exe.parent().ok_or(AppError::Storage)?;
    Ok(dir.join("pewit-mcp").to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn agents_enabled(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.agents_enabled()).await
}

/// Turns AI access on or off. Off removes the socket at once; tokens are kept.
#[tauri::command]
pub async fn agents_set_enabled(app: AppHandle, enabled: bool) -> Result<(), AppError> {
    run(&app, move |s| s.agents_set_enabled(enabled)).await?;
    apply_agents_switch(&app, enabled)
}

#[tauri::command]
pub async fn agents_list(app: AppHandle) -> Result<Vec<Agent>, AppError> {
    run(&app, |s| s.agents_list()).await
}

/// Whether to say that agents of before an update read more now.
#[tauri::command]
pub async fn agents_news(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.agents_news()).await
}

#[tauri::command]
pub async fn agents_news_seen(app: AppHandle) -> Result<(), AppError> {
    run(&app, |s| s.agents_news_seen()).await
}

/// Makes an agent with the write tools it needs already on; the answer holds its token, shown once.
#[tauri::command]
pub async fn agent_create(
    app: AppHandle,
    name: String,
    space_ids: Vec<String>,
    tools: Option<Vec<AgentTool>>,
) -> Result<NewAgentToken, AppError> {
    let tools = tools.unwrap_or_default();
    run(&app, move |s| {
        s.agent_create_with_tools(&name, &space_ids, &tools)
    })
    .await
}

/// Replaces an agent's token with a new one (same name, Spaces and tools); the old one stops working.
#[tauri::command]
pub async fn agent_rotate(app: AppHandle, id: String) -> Result<NewAgentToken, AppError> {
    let made = run(&app, move |s| s.agent_rotate(&id)).await?;
    changed(&app, Entity::Agent, vec![]);
    Ok(made)
}

#[tauri::command]
pub async fn agent_set_spaces(
    app: AppHandle,
    id: String,
    space_ids: Vec<String>,
) -> Result<Agent, AppError> {
    run(&app, move |s| s.agent_set_spaces(&id, &space_ids)).await
}

#[tauri::command]
pub async fn agent_revoke(app: AppHandle, id: String) -> Result<Agent, AppError> {
    run(&app, move |s| s.agent_revoke(&id)).await
}

#[tauri::command]
pub async fn agent_forget(app: AppHandle, id: String) -> Result<(), AppError> {
    run(&app, move |s| s.agent_forget(&id)).await
}

/// Turns an agent's write tools on (the ones given) and off (the rest).
#[tauri::command]
pub async fn agent_set_tools(
    app: AppHandle,
    id: String,
    tools: Vec<AgentTool>,
) -> Result<Agent, AppError> {
    run(&app, move |s| s.agent_set_tools(&id, &tools)).await
}

/// The newest changes agents made.
#[tauri::command]
pub async fn agent_activity_list(app: AppHandle) -> Result<Vec<AgentActivity>, AppError> {
    run(&app, |s| s.agent_activity_list()).await
}

/// Takes one change back, then tells the windows (a deleted note also closes its window and takes its links back).
#[tauri::command]
pub async fn agent_activity_undo(app: AppHandle, id: String) -> Result<AgentActivity, AppError> {
    let (activity, entity) = run(&app, move |s| s.agent_activity_undo(&id)).await?;
    if entity == Entity::Note {
        crate::native::note_window::close(&app, &activity.item_id);
    }
    if matches!(entity, Entity::Note | Entity::Doc) {
        // Links of a removed doc or note are taken back from the share service in the background.
        super::flush_in_background(&app);
    }
    changed(&app, entity, vec![activity.item_id.clone()]);
    scheduler_too(&app, entity);
    changed(&app, Entity::Agent, vec![]);
    Ok(activity)
}

/// The links agents asked for that wait for an answer.
#[tauri::command]
pub async fn agent_approvals_list(app: AppHandle) -> Result<Vec<Approval>, AppError> {
    run(&app, |s| Ok(s.agent_approvals())).await
}

/// The person approves a link an agent asked for: it is made now (this needs internet).
#[tauri::command]
pub async fn agent_approval_approve(app: AppHandle, id: String) -> Result<Approval, AppError> {
    let result = run(&app, move |s| s.agent_approval_approve(&id)).await;
    // Approved or not, the request left the list.
    changed(&app, Entity::Agent, vec![]);
    let approval = result?;
    changed(&app, Entity::Share, vec![]);
    Ok(approval)
}

/// The person says no to a link an agent asked for.
#[tauri::command]
pub async fn agent_approval_deny(app: AppHandle, id: String) -> Result<(), AppError> {
    run(&app, move |s| s.agent_approval_deny(&id)).await?;
    changed(&app, Entity::Agent, vec![]);
    Ok(())
}
