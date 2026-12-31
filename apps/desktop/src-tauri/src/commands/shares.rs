//! Commands for links to shared docs, notes and todo lists (D-078). Thin: the rules and the talking to the share service
//! are in `services/share.rs`. Each change tells every window, so the "Shared" marks and the list in Settings
//! read again.

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::{DataServices, changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::share::{BundleOffer, Share, ShareKind, ShareQr};
use crate::domain::share_list::ListOffer;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::Manager;

use crate::scheduler::debounce::{Debouncer, Next};
use crate::services::{FindingsLink, FindingsOffer, Services, StillShown};

/// How long saves must stop before linked items are brought up to date.
const SYNC_QUIET: Duration = Duration::from_secs(15);
/// How long to wait before trying again when something is still waiting (a link inside its minute, no
/// connection). Short enough that a save is online within about a minute (D-089).
const SYNC_PAUSE: Duration = Duration::from_secs(30);

/// Keeps links that update themselves in sync (13C). Managed by Tauri; saves poke it.
pub struct ShareSync(Debouncer);

/// Starts the sync thread. It does nothing, and sends nothing, while no link has the switch on.
pub fn start_share_sync(app: &AppHandle, services: Arc<Services>) -> ShareSync {
    let app = app.clone();
    ShareSync(Debouncer::start(
        "share-sync",
        SYNC_QUIET,
        SYNC_PAUSE,
        move || match services.shares_sync() {
            Ok(report) => {
                if !report.touched.is_empty() {
                    share_changed(&app, report.touched);
                }
                if report.waiting {
                    Next::Again
                } else {
                    Next::Done
                }
            }
            Err(error) => {
                eprintln!("could not keep shared links up to date: {error}");
                Next::Done
            }
        },
    ))
}

/// An item was saved (or Pewit started): check the links that update themselves once things are quiet.
pub(crate) fn sync_soon(app: &AppHandle) {
    if let Some(sync) = app.try_state::<ShareSync>() {
        sync.0.poke();
    }
}

/// How long a change of a finding waits before readers hear of it: a click right after it is in the same request.
const FINDINGS_QUIET: Duration = Duration::from_secs(2);
/// How often links of findings are looked at when nothing happens: their end and their pictures are due after days.
const FINDINGS_LOOK: Duration = Duration::from_secs(6 * 60 * 60);
/// How many pictures of a new link arrived, for the window that waits for it.
const SHARE_PROGRESS: &str = "share://progress";

#[derive(Clone, Serialize)]
struct ShareProgress {
    done: usize,
    total: usize,
}

/// Looks after links that show findings (D-162). Managed by Tauri; a change of a finding or of such a link pokes it.
pub struct FindingsSync(Debouncer);

/// Starts its thread. It makes no request while nothing is due, and none at all without a live link of findings.
pub fn start_findings_sync(app: &AppHandle, services: Arc<Services>) -> FindingsSync {
    let app = app.clone();
    FindingsSync(Debouncer::start(
        "findings-sync",
        FINDINGS_QUIET,
        SYNC_PAUSE,
        move || match services.share_findings_pass() {
            Ok(report) => {
                if !report.touched.is_empty() {
                    share_changed(&app, report.touched);
                    // An agent's reply may have left with it, and its Undo ends (D-212).
                    changed(&app, Entity::Agent, vec![]);
                }
                if report.waiting {
                    Next::Again
                } else if report.live {
                    Next::After(FINDINGS_LOOK)
                } else {
                    Next::Done
                }
            }
            Err(error) => {
                eprintln!("could not look after the links of findings: {error}");
                Next::After(FINDINGS_LOOK)
            }
        },
    ))
}

/// A finding, its project or a link of findings changed (or Pewit started).
pub(crate) fn findings_soon(app: &AppHandle) {
    if let Some(sync) = app.try_state::<FindingsSync>() {
        sync.0.poke();
    }
    // A link may need its answers from now on, or not any more.
    answers_soon(app);
}

/// How long a reason to ask for answers waits for others. Not long: the person may be looking.
const ANSWERS_QUIET: Duration = Duration::from_millis(500);

/// Asks for the answers of developers (D-159). Managed by Tauri.
pub struct AnswersWatch {
    watch: Debouncer,
    /// The person looks at the findings now, so it is asked sooner than its time.
    asked: Arc<AtomicBool>,
}

/// Starts its thread. Without a link that needs it there is no request and no timer.
pub fn start_answers_watch(app: &AppHandle, services: Arc<Services>) -> AnswersWatch {
    let app = app.clone();
    let asked = Arc::new(AtomicBool::new(false));
    let looking = Arc::clone(&asked);
    let watch = Debouncer::start("findings-answers", ANSWERS_QUIET, SYNC_PAUSE, move || {
        let quiet = crate::native::island::low_power();
        match services.share_answers_check(looking.swap(false, Ordering::SeqCst), quiet) {
            Ok(report) => {
                if !report.findings.is_empty() {
                    changed(&app, Entity::Finding, report.findings);
                } else if report.owed {
                    findings_soon(&app);
                }
                if !report.gone.is_empty() {
                    share_changed(&app, report.gone);
                }
                crate::native::notify::findings_answered(&app, &report.ready, &report.wrote);
                report.next.map_or(Next::Done, Next::After)
            }
            Err(error) => {
                eprintln!("could not read the answers of developers: {error}");
                Next::After(FINDINGS_LOOK)
            }
        }
    });
    AnswersWatch { watch, asked }
}

/// Looks whether answers are due (after a start, a wake or a change of a link).
pub(crate) fn answers_soon(app: &AppHandle) {
    if let Some(answers) = app.try_state::<AnswersWatch>() {
        answers.watch.poke();
    }
}

/// How long after a wake the service is asked: before that there is often no Wi-Fi yet, and a try that fails puts the next one
/// off.
const WAKE_GRACE: Duration = Duration::from_secs(10);

/// The Mac woke or was unlocked. Timers stand still while it sleeps, so ends, pictures and answers may be overdue, and a
/// download of prayer times may have been given up.
pub(crate) fn after_wake(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(WAKE_GRACE);
        app.state::<DataServices>().0.share_answers_afresh();
        findings_soon(&app);
        super::prayer_after_wake(&app);
    });
}

/// The person opened the findings: their answers are asked for now, at most every 15 seconds.
#[tauri::command]
pub fn findings_look(app: AppHandle) {
    if let Some(answers) = app.try_state::<AnswersWatch>() {
        answers.asked.store(true, Ordering::SeqCst);
        answers.watch.poke();
    }
}

fn share_changed(app: &AppHandle, ids: Vec<String>) {
    changed(app, Entity::Share, ids);
}

/// Retries the take-backs the share service has not confirmed (a deleted item's links, or ones removed while
/// offline), without making the caller wait: deleting a doc or note must not depend on the network. Does
/// nothing, and makes no request, when there is nothing waiting.
pub(crate) fn flush_in_background(app: &AppHandle) {
    let services = Arc::clone(&app.state::<DataServices>().0);
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || match services.shares_flush() {
        Ok(_) => share_changed(&app, Vec::new()),
        Err(error) => eprintln!("could not take back shared links: {error}"),
    });
}

#[tauri::command]
pub async fn shares_list(app: AppHandle) -> Result<Vec<Share>, AppError> {
    run(&app, |s| s.shares_list()).await
}

#[tauri::command]
pub async fn share_create(
    app: AppHandle,
    kind: ShareKind,
    item_id: String,
    expires_in_days: u32,
    include_doc_ids: Option<Vec<String>>,
) -> Result<Share, AppError> {
    let include = include_doc_ids.unwrap_or_default();
    let share = run(&app, move |s| {
        s.share_create_with(kind, &item_id, expires_in_days, &include)
    })
    .await?;
    share_changed(&app, vec![share.id.clone()]);
    Ok(share)
}

/// What a link of the findings of a project or a Space would show (D-157). Nothing is sent.
#[tauri::command]
pub async fn share_findings_offer(
    app: AppHandle,
    kind: ShareKind,
    item_id: String,
) -> Result<FindingsOffer, AppError> {
    run(&app, move |s| s.share_findings_offer(kind, &item_id)).await
}

/// Makes a link of findings. It can take a while with many pictures, so it says how far it is (`share://progress`).
#[tauri::command]
pub async fn share_findings_create(
    app: AppHandle,
    kind: ShareKind,
    item_id: String,
    link: FindingsLink,
) -> Result<Share, AppError> {
    let window = app.clone();
    let made = run(&app, move |s| {
        s.share_findings_create(kind, &item_id, link, &|done, total| {
            let _ = window.emit(SHARE_PROGRESS, ShareProgress { done, total });
        })
    })
    .await;
    match made {
        Ok(share) => {
            share_changed(&app, vec![share.id.clone()]);
            findings_soon(&app);
            Ok(share)
        }
        Err(error) => {
            // What could not be taken back at once is tried again.
            flush_in_background(&app);
            Err(error)
        }
    }
}

/// Lets readers of a link mark findings as fixed, or stops that.
#[tauri::command]
pub async fn share_set_answers(app: AppHandle, id: String, on: bool) -> Result<Share, AppError> {
    let share = run(&app, move |s| s.share_set_answers(&id, on)).await?;
    share_changed(&app, vec![share.id.clone()]);
    findings_soon(&app);
    Ok(share)
}

/// Lets readers of a link write about findings, or stops that (D-179).
#[tauri::command]
pub async fn share_set_writing(app: AppHandle, id: String, on: bool) -> Result<Share, AppError> {
    let share = run(&app, move |s| s.share_set_writing(&id, on)).await?;
    share_changed(&app, vec![share.id.clone()]);
    findings_soon(&app);
    Ok(share)
}

/// What live links still show of this finding that was just covered or removed.
#[tauri::command]
pub async fn share_uncovered(app: AppHandle, finding_id: String) -> Result<StillShown, AppError> {
    run(&app, move |s| s.share_uncovered(&finding_id)).await
}

/// "Update link" for every live link that shows this finding.
#[tauri::command]
pub async fn share_update_finding(app: AppHandle, finding_id: String) -> Result<(), AppError> {
    let updated = run(&app, move |s| s.share_update_finding(&finding_id)).await;
    findings_soon(&app);
    let ids = updated?.into_iter().map(|share| share.id).collect();
    share_changed(&app, ids);
    Ok(())
}

#[tauri::command]
pub async fn share_update(app: AppHandle, id: String) -> Result<Share, AppError> {
    let share = run(&app, move |s| s.share_update(&id)).await;
    // Also when it failed: a list of findings that did not arrive is sent again.
    findings_soon(&app);
    let share = share?;
    share_changed(&app, vec![share.id.clone()]);
    Ok(share)
}

/// The docs that a doc links to, which can travel with it in one link (13D). Nothing is sent.
#[tauri::command]
pub async fn share_bundle_offer(app: AppHandle, item_id: String) -> Result<BundleOffer, AppError> {
    run(&app, move |s| s.share_bundle_offer(&item_id)).await
}

/// What a new link would show, as the payload text the page reads (13G). Nothing is sent.
#[tauri::command]
pub async fn share_preview(
    app: AppHandle,
    kind: ShareKind,
    item_id: String,
    include_doc_ids: Option<Vec<String>>,
) -> Result<String, AppError> {
    let include = include_doc_ids.unwrap_or_default();
    run(&app, move |s| s.share_preview(kind, &item_id, &include)).await
}

/// The open todos of a Space, which can be shared as a list (13E). Nothing is sent.
#[tauri::command]
pub async fn share_list_offer(app: AppHandle, space_id: String) -> Result<ListOffer, AppError> {
    run(&app, move |s| s.share_list_offer(&space_id)).await
}

/// Keeps a link for 1, 7 or 30 more days from now. What the link shows is not changed.
#[tauri::command]
pub async fn share_extend(
    app: AppHandle,
    id: String,
    expires_in_days: u32,
) -> Result<Share, AppError> {
    let share = run(&app, move |s| s.share_extend(&id, expires_in_days)).await?;
    findings_soon(&app);
    share_changed(&app, vec![share.id.clone()]);
    Ok(share)
}

/// Turns "Update automatically when I save" on or off for a link.
#[tauri::command]
pub async fn share_set_auto_sync(app: AppHandle, id: String, on: bool) -> Result<Share, AppError> {
    let share = run(&app, move |s| s.share_set_auto_sync(&id, on)).await?;
    share_changed(&app, vec![share.id.clone()]);
    if on {
        sync_soon(&app);
    }
    Ok(share)
}

#[tauri::command]
pub async fn share_revoke(app: AppHandle, id: String) -> Result<(), AppError> {
    let shared_id = id.clone();
    run(&app, move |s| s.share_revoke(&id)).await?;
    share_changed(&app, vec![shared_id]);
    Ok(())
}

/// Puts a live link on the clipboard. `false` when the clipboard refused it.
#[tauri::command]
pub async fn share_copy_link(app: AppHandle, id: String) -> Result<bool, AppError> {
    let link = run(&app, move |s| s.share_link(&id)).await?;
    Ok(crate::native::capture::copy_to_clipboard(&link))
}

/// Puts the link with its title (`Plan: https://…`) on the clipboard, for a chat.
#[tauri::command]
pub async fn share_copy_link_text(app: AppHandle, id: String) -> Result<bool, AppError> {
    let text = run(&app, move |s| s.share_link_text(&id)).await?;
    Ok(crate::native::capture::copy_to_clipboard(&text))
}

/// Puts a text with the link under it on the clipboard: the summary of a project or Space (D-186).
#[tauri::command]
pub async fn share_copy_with_text(
    app: AppHandle,
    id: String,
    text: String,
) -> Result<bool, AppError> {
    let text = run(&app, move |s| s.share_text_with_link(&id, &text)).await?;
    Ok(crate::native::capture::copy_to_clipboard(&text))
}

/// The QR code of a live link, for the window to draw. It holds the key: it is shown, never stored or logged.
#[tauri::command]
pub async fn share_qr(app: AppHandle, id: String) -> Result<ShareQr, AppError> {
    run(&app, move |s| s.share_qr(&id)).await
}

#[tauri::command]
pub async fn shares_enabled(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.shares_enabled()).await
}

#[tauri::command]
pub async fn shares_set_enabled(app: AppHandle, enabled: bool) -> Result<(), AppError> {
    run(&app, move |s| s.shares_set_enabled(enabled)).await?;
    if enabled {
        sync_soon(&app);
        findings_soon(&app);
    }
    Ok(())
}
