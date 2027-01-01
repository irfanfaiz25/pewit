//! Commands for findings and their projects (D-155). Taking a picture and the card's window are in
//! `native/finding_card.rs`.

use tauri::AppHandle;
use tauri::ipc::Response;

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::findings::recording::Cut;
use crate::domain::findings::state::FindingAction;
use crate::domain::findings::{Finding, FindingInput, Project};
use crate::services::finding_pictures::PictureSize;

#[tauri::command]
pub async fn findings_list(app: AppHandle, space_id: String) -> Result<Vec<Finding>, AppError> {
    run(&app, move |s| s.findings_list(Some(&space_id))).await
}

/// Draws the pictures whose copies are missing, without making anyone wait: after a restored backup or an import.
pub(crate) fn draw_missing_pictures(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        match run(&app, |s| s.findings_draw_missing()).await {
            Ok(drawn) if drawn.is_empty() => {}
            Ok(drawn) => changed(&app, Entity::Finding, drawn),
            Err(error) => eprintln!("could not draw the missing pictures: {error}"),
        }
    });
}

/// Whether there is any finding in any Space: the tab shows from the first one on.
#[tauri::command]
pub async fn findings_any(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.findings_any()).await
}

#[tauri::command]
pub async fn findings_get(app: AppHandle, id: String) -> Result<Finding, AppError> {
    run(&app, move |s| s.findings_get(&id)).await
}

#[tauri::command]
pub async fn findings_save(
    app: AppHandle,
    id: String,
    input: FindingInput,
) -> Result<Finding, AppError> {
    let finding = run(&app, move |s| s.findings_save(&id, input)).await?;
    changed(&app, Entity::Finding, vec![finding.id.clone()]);
    Ok(finding)
}

#[tauri::command]
pub async fn findings_discard(app: AppHandle, id: String) -> Result<(), AppError> {
    let ids = vec![id.clone()];
    run(&app, move |s| s.findings_discard(&id)).await?;
    changed(&app, Entity::Finding, ids);
    Ok(())
}

#[tauri::command]
pub async fn findings_act(
    app: AppHandle,
    id: String,
    action: FindingAction,
) -> Result<Finding, AppError> {
    let finding = run(&app, move |s| s.findings_act(&id, &action)).await?;
    changed(&app, Entity::Finding, vec![finding.id.clone()]);
    Ok(finding)
}

#[tauri::command]
pub async fn findings_set_urgent(
    app: AppHandle,
    id: String,
    urgent: bool,
) -> Result<Finding, AppError> {
    let finding = run(&app, move |s| s.findings_set_urgent(&id, urgent)).await?;
    changed(&app, Entity::Finding, vec![finding.id.clone()]);
    Ok(finding)
}

/// Replies to what developers wrote about a finding (D-179).
#[tauri::command]
pub async fn findings_reply(app: AppHandle, id: String, text: String) -> Result<Finding, AppError> {
    let finding = run(&app, move |s| s.findings_reply(&id, &text)).await?;
    changed(&app, Entity::Finding, vec![finding.id.clone()]);
    Ok(finding)
}

/// An action for several ("Return all"). Returns those that changed.
#[tauri::command]
pub async fn findings_act_all(
    app: AppHandle,
    ids: Vec<String>,
    action: FindingAction,
) -> Result<Vec<String>, AppError> {
    let done = run(&app, move |s| s.findings_act_all(&ids, &action)).await?;
    if !done.is_empty() {
        changed(&app, Entity::Finding, done.clone());
    }
    Ok(done)
}

#[tauri::command]
pub async fn findings_delete(app: AppHandle, id: String) -> Result<(), AppError> {
    let ids = vec![id.clone()];
    run(&app, move |s| s.findings_delete(&id)).await?;
    crate::native::finding_card::close(&app, &ids[0]);
    changed(&app, Entity::Finding, ids);
    Ok(())
}

#[tauri::command]
pub async fn findings_restore(app: AppHandle, id: String) -> Result<Finding, AppError> {
    let finding = run(&app, move |s| s.findings_restore(&id)).await?;
    changed(&app, Entity::Finding, vec![finding.id.clone()]);
    Ok(finding)
}

/// The bytes of a picture (PNG or JPEG) by its own id, sent as they are: as text they would be a third bigger.
#[tauri::command]
pub async fn findings_picture(
    app: AppHandle,
    id: String,
    size: PictureSize,
) -> Result<Response, AppError> {
    run(&app, move |s| s.findings_picture(&id, size))
        .await
        .map(Response::new)
}

/// The file of a recording (MP4), to play it. `version` is the one the finding has (`Recording::version`).
#[tauri::command]
pub async fn findings_recording(
    app: AppHandle,
    id: String,
    version: String,
) -> Result<Response, AppError> {
    run(&app, move |s| s.findings_recording(&id, &version))
        .await
        .map(Response::new)
}

/// Cuts it. What is cut away is gone for good.
#[tauri::command]
pub async fn findings_cut_recording(
    app: AppHandle,
    id: String,
    version: String,
    cut: Cut,
) -> Result<Finding, AppError> {
    let finding = run(&app, move |s| s.findings_cut_recording(&id, &version, cut)).await?;
    changed(&app, Entity::Finding, vec![finding.id.clone()]);
    Ok(finding)
}

/// Takes it away for good; its first picture stays.
#[tauri::command]
pub async fn findings_remove_recording(
    app: AppHandle,
    id: String,
    version: String,
) -> Result<Finding, AppError> {
    let finding = run(&app, move |s| s.findings_remove_recording(&id, &version)).await?;
    changed(&app, Entity::Finding, vec![finding.id.clone()]);
    Ok(finding)
}

/// How much room the pictures take (Settings), in bytes.
#[tauri::command]
pub async fn findings_bytes(app: AppHandle) -> Result<u64, AppError> {
    run(&app, |s| Ok(s.findings_bytes())).await
}

#[tauri::command]
pub async fn projects_list(app: AppHandle) -> Result<Vec<Project>, AppError> {
    run(&app, |s| s.projects_list()).await
}

#[tauri::command]
pub async fn projects_create(
    app: AppHandle,
    space_id: String,
    name: String,
) -> Result<Project, AppError> {
    let project = run(&app, move |s| s.projects_create(&space_id, &name)).await?;
    changed(&app, Entity::Project, vec![project.id.clone()]);
    Ok(project)
}

#[tauri::command]
pub async fn projects_rename(
    app: AppHandle,
    id: String,
    name: String,
) -> Result<Project, AppError> {
    let project = run(&app, move |s| s.projects_rename(&id, &name)).await?;
    changed(&app, Entity::Project, vec![project.id.clone()]);
    Ok(project)
}

/// Its findings stay, without a project; its link is taken back.
#[tauri::command]
pub async fn projects_delete(app: AppHandle, id: String) -> Result<(), AppError> {
    let ids = vec![id.clone()];
    run(&app, move |s| s.projects_delete(&id)).await?;
    super::flush_in_background(&app);
    changed(&app, Entity::Project, ids);
    Ok(())
}
