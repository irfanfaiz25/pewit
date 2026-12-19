use tauri::AppHandle;

use super::run;
use crate::domain::error::AppError;
use crate::domain::now::NowList;

/// The most rows the Home tab asks for.
const MAX_ROWS: usize = 20;

/// What needs the person now, most urgent first (D-100). Reads only.
#[tauri::command]
pub async fn now_list(app: AppHandle, limit: Option<u32>) -> Result<NowList, AppError> {
    let limit = limit.map_or(5, |n| n as usize).min(MAX_ROWS);
    run(&app, move |s| s.now_list(limit)).await
}
