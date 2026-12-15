use tauri::AppHandle;

use super::run;
use crate::domain::error::AppError;
use crate::domain::model::SearchHit;

#[tauri::command]
pub async fn search(
    app: AppHandle,
    query: String,
    space_id: Option<String>,
) -> Result<Vec<SearchHit>, AppError> {
    run(&app, move |s| s.search(&query, space_id.as_deref())).await
}
