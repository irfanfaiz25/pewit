use tauri::{AppHandle, Manager};

use super::{changed, run};
use crate::domain::checkin::{
    Checkin, CheckinOverview, Draft, Format, NewTemplate, Template, TemplatePatch,
};
use crate::domain::error::{AppError, Entity};
use crate::scheduler::Scheduler;

/// A template change may move the next check-in: make the scheduler look again.
fn rearm(app: &AppHandle) {
    app.state::<Scheduler>().poke();
}

#[tauri::command]
pub async fn checkin_templates_list(app: AppHandle) -> Result<Vec<Template>, AppError> {
    run(&app, |s| s.checkin_templates_list()).await
}

#[tauri::command]
pub async fn checkin_templates_create(
    app: AppHandle,
    new: NewTemplate,
) -> Result<Template, AppError> {
    let template = run(&app, move |s| s.checkin_templates_create(new)).await?;
    changed(&app, Entity::Checkin, Vec::new());
    rearm(&app);
    Ok(template)
}

#[tauri::command]
pub async fn checkin_templates_update(
    app: AppHandle,
    id: String,
    patch: TemplatePatch,
) -> Result<Template, AppError> {
    let template = run(&app, move |s| s.checkin_templates_update(&id, patch)).await?;
    changed(&app, Entity::Checkin, Vec::new());
    rearm(&app);
    Ok(template)
}

#[tauri::command]
pub async fn checkin_templates_delete(app: AppHandle, id: String) -> Result<(), AppError> {
    run(&app, move |s| s.checkin_templates_delete(&id)).await?;
    changed(&app, Entity::Checkin, Vec::new());
    rearm(&app);
    Ok(())
}

#[tauri::command]
pub async fn checkins_overview(app: AppHandle) -> Result<CheckinOverview, AppError> {
    run(&app, |s| s.checkins_overview()).await
}

/// "Check in now": a draft of one template at this moment.
#[tauri::command]
pub async fn checkins_start(app: AppHandle, template_id: String) -> Result<Checkin, AppError> {
    let made = run(&app, move |s| s.checkins_start(&template_id)).await?;
    changed(&app, Entity::Checkin, vec![made.id.clone()]);
    Ok(made)
}

#[tauri::command]
pub async fn checkins_update_draft(
    app: AppHandle,
    id: String,
    draft: Draft,
) -> Result<Checkin, AppError> {
    let checkin = run(&app, move |s| s.checkins_update_draft(&id, draft)).await?;
    changed(&app, Entity::Checkin, vec![checkin.id.clone()]);
    Ok(checkin)
}

/// The check-in as text (in the template's format unless `format` is given).
#[tauri::command]
pub async fn checkins_render(
    app: AppHandle,
    id: String,
    format: Option<Format>,
    language: String,
) -> Result<String, AppError> {
    run(&app, move |s| s.checkins_render(&id, format, &language)).await
}

#[tauri::command]
pub async fn checkins_save(
    app: AppHandle,
    id: String,
    language: String,
) -> Result<Checkin, AppError> {
    let checkin = run(&app, move |s| s.checkins_save(&id, &language)).await?;
    changed(&app, Entity::Checkin, vec![checkin.id.clone()]);
    Ok(checkin)
}

#[tauri::command]
pub async fn checkins_discard(app: AppHandle, id: String) -> Result<(), AppError> {
    let done = id.clone();
    run(&app, move |s| s.checkins_discard(&id)).await?;
    changed(&app, Entity::Checkin, vec![done]);
    Ok(())
}
