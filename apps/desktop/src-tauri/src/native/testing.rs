//! The testing session (21I, D-190) for the pages, the menu bar and the scheduler. What it is, is in
//! `domain/findings/session.rs`; here is only what needs to know whether a card is open, and who has to be told.

use tauri::AppHandle;

use super::{finding_card, island, tray};
use crate::commands::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::findings::session::TestingSession;

/// Asks the Findings tab where the next findings go.
const START_EVENT: &str = "findings://testing";

/// Every page looks again, and so does the menu bar (`commands::changed`).
pub fn tell(app: &AppHandle) {
    changed(app, Entity::Finding, vec![]);
}

/// Brings the session up to date with an open card, before one opens or closes.
pub async fn settle(app: &AppHandle) {
    let open = finding_card::any_open(app);
    if let Err(error) = run(app, move |s| s.testing_session(open)).await {
        eprintln!("could not look at the testing session: {error}");
    }
}

/// The words of the menu bar follow the session.
pub fn tray_soon(app: &AppHandle) {
    let app = app.clone();
    let open = finding_card::any_open(&app);
    tauri::async_runtime::spawn(async move {
        match run(&app, move |s| s.testing_is_on(open)).await {
            Ok(on) => tray::show_testing(&app, on),
            Err(error) => eprintln!("could not look at the testing session: {error}"),
        }
    });
}

/// The menu bar item: ends the session that is on and shows what it found, or asks where to start one.
pub fn from_menu(app: &AppHandle) {
    let app = app.clone();
    let open = finding_card::any_open(&app);
    tauri::async_runtime::spawn(async move {
        let done = run(&app, move |s| {
            let on = s.testing_is_on(open)?;
            if on {
                s.testing_finish()?;
            }
            Ok(on)
        })
        .await;
        match done {
            Ok(ended) => {
                if ended {
                    tell(&app);
                }
                island::open_panel(&app, START_EVENT, !ended);
            }
            Err(error) => eprintln!("could not change the testing session: {error}"),
        }
    });
}

/// The session, or the end of the last one until it is put away.
#[tauri::command]
pub async fn testing_get(app: AppHandle) -> Result<Option<TestingSession>, AppError> {
    let open = finding_card::any_open(&app);
    run(&app, move |s| s.testing_session(open)).await
}

#[tauri::command]
pub async fn testing_start(
    app: AppHandle,
    space_id: String,
    project_id: Option<String>,
) -> Result<TestingSession, AppError> {
    let session = run(&app, move |s| s.testing_start(space_id, project_id)).await?;
    tell(&app);
    Ok(session)
}

#[tauri::command]
pub async fn testing_finish(app: AppHandle) -> Result<Option<TestingSession>, AppError> {
    let end = run(&app, |s| s.testing_finish()).await?;
    tell(&app);
    Ok(end)
}

/// Puts the end of a session away.
#[tauri::command]
pub async fn testing_close(app: AppHandle) -> Result<(), AppError> {
    run(&app, |s| s.testing_close()).await?;
    tell(&app);
    Ok(())
}
