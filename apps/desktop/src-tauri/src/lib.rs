//! Pewit core. Layers (see `docs/ARCHITECTURE.md`): commands -> domain -> store, plus native.
//! Phase 1 adds the native notch panel (spike). `app_info` proves the IPC path end to end.

#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used, clippy::panic))]

mod app_state;
mod commands;
mod domain;
mod native;
mod scheduler;
mod services;
mod store;

use serde::Serialize;
use tauri::Manager;

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct AppInfo {
    pub name: &'static str,
    pub version: &'static str,
}

/// Static facts about this build. Pure, so it is trivially testable.
pub fn app_info_value() -> AppInfo {
    AppInfo {
        name: "Pewit",
        version: env!("CARGO_PKG_VERSION"),
    }
}

#[tauri::command]
fn app_info() -> AppInfo {
    app_info_value()
}

/// Development only: exit when the process that started the app (cargo, through `tauri dev`) dies.
/// If `tauri dev` is killed hard, nothing tells the app to stop, and it would be left running
/// after its terminal is gone. Release builds are started by the system and do not do this.
#[cfg(debug_assertions)]
fn exit_with_parent() {
    let parent = std::os::unix::process::parent_id();
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(std::time::Duration::from_secs(1));
            if std::os::unix::process::parent_id() != parent {
                std::process::exit(0);
            }
        }
    });
}

/// Opens the database, brings it up to date, and prepares the first run.
fn open_data(
    handle: &tauri::AppHandle,
    data_dir: &std::path::Path,
) -> Result<std::sync::Arc<services::Services>, Box<dyn std::error::Error>> {
    let clock = std::sync::Arc::new(domain::clock::SystemClock);
    let now_ms = domain::clock::Clock::now_ms(clock.as_ref());
    // A restore chosen in Settings is applied here, before the database is opened.
    match store::backup::apply_pending(data_dir, now_ms) {
        Ok(true) => eprintln!("restored the database from a backup"),
        Ok(false) => {}
        Err(error) => eprintln!("a staged restore could not be applied: {error:?}"),
    }
    let connection = store::db::open(data_dir, now_ms)?;
    // The docs folder the user chose in Settings (applied at this start), else the default one.
    let docs_root = app_state::docs_root(
        data_dir,
        store::prefs::stored_docs_folder(&connection).as_deref(),
    );
    let services = std::sync::Arc::new(services::Services::new(
        connection,
        clock.clone(),
        std::sync::Arc::new(services::UuidV7),
        store::docfiles::DocFiles::new(docs_root.clone()),
    ));
    // Housekeeping must never stop the app from starting.
    if let Err(error) = services.purge_deleted() {
        eprintln!("could not purge old deleted items: {error}");
    }
    if let Err(error) = services.ensure_default_spaces(&native::locale::preferred_language()) {
        eprintln!("could not create the first Spaces: {error}");
    }
    handle.manage(commands::DataServices(std::sync::Arc::clone(&services)));
    handle.manage(native::backup::DataDir(data_dir.to_path_buf()));
    native::backup::start(std::sync::Arc::clone(&services), data_dir.to_path_buf());
    // Reminders that were due while Pewit was closed fire as soon as it starts (once each, marked late).
    handle.manage(scheduler::start(
        std::sync::Arc::clone(&services),
        clock,
        std::sync::Arc::new(native::notify::SystemNotifier::new(handle.clone())),
    ));
    handle.manage(native::docs_folder::ActiveDocsRoot(docs_root.clone()));
    native::docs_watch::start(handle, docs_root);
    Ok(services)
}

pub fn run() {
    #[cfg(debug_assertions)]
    exit_with_parent();

    let result = tauri::Builder::default()
        .plugin(tauri_nspanel::init())
        .plugin(native::shortcut::plugin())
        .plugin(native::login::plugin())
        .plugin(tauri_plugin_notification::init())
        .manage(native::perf::Latency::default())
        .manage(native::archive::PendingImport::default())
        .manage(native::docs_folder::PendingMove::default())
        .setup(|app| {
            let handle = app.handle();
            // The notch layout tells whether this Mac has a notch, which decides the panels.
            let layout = native::notch::prepare(handle)?;
            let data_dir = app_state::data_dir(handle)?;
            // The preferences live in the database, so it is opened first.
            let services = open_data(handle, &data_dir)?;
            let state = app_state::AppState::new(services, &data_dir, |prefs| {
                domain::placement::effective_panels(prefs.mode, layout.has_notch)
            });
            let panels = state.panels;
            app.manage(state);
            if panels.notch {
                native::notch::create(handle, layout)?;
                native::notch::watch_displays(handle);
            }
            if panels.sticky {
                native::sticky::create(handle)?;
            }
            native::shortcut::register(handle);
            native::capture::sweep_on_start();
            #[cfg(debug_assertions)]
            native::export::selftest(handle);
            native::tray::create(handle, &native::locale::preferred_language());
            // Launched from a shell, macOS can leave the app hidden; bring the main window up.
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            native::notch::notch_layout,
            native::notch::notch_set_state,
            native::sticky::sticky_state,
            native::sticky::sticky_resize,
            native::sticky::sticky_settle,
            native::sticky::sticky_set_pinned,
            native::sticky::sticky_hide,
            native::perf::perf_report_visible,
            native::shortcut::shortcut_state,
            native::shortcut::shortcut_set,
            native::shortcut::capture_shortcut_state,
            native::shortcut::capture_shortcut_set,
            native::login::login_state,
            native::login::login_set,
            native::panel_mode::panel_mode_get,
            native::panel_mode::panel_mode_set,
            native::editor::editor_open,
            native::editor::reader_open,
            native::export::export_markdown,
            native::export::copy_rich_text,
            native::export::reader_print,
            native::export::export_pdf,
            commands::docs_list,
            commands::docs_create,
            commands::docs_read,
            commands::docs_save,
            commands::docs_rename,
            commands::docs_delete,
            commands::docs_restore,
            commands::spaces_list,
            commands::spaces_create,
            commands::spaces_update,
            commands::spaces_move,
            commands::spaces_set_archived,
            commands::todos_list,
            commands::todos_counts,
            commands::todos_parse,
            commands::todos_create,
            commands::todos_quick_add,
            commands::todos_update,
            commands::todos_set_done,
            commands::todos_delete,
            commands::todos_restore,
            commands::todos_move,
            commands::notes_list,
            commands::notes_create,
            commands::notes_update,
            commands::notes_set_pinned,
            commands::notes_promote,
            commands::notes_unpromote,
            commands::notes_delete,
            commands::notes_restore,
            commands::reminders_list,
            commands::reminders_parse,
            commands::reminders_quick_add,
            commands::reminders_create,
            commands::reminders_update,
            commands::reminders_snooze,
            commands::reminders_done,
            commands::reminders_delete,
            commands::reminders_restore,
            commands::search,
            native::onboarding::onboarding_done,
            native::onboarding::onboarding_finish,
            native::about::app_about,
            native::about::app_restart,
            native::appearance::appearance_get,
            native::appearance::appearance_set,
            native::docs_folder::docs_folder_state,
            native::docs_folder::docs_folder_preview,
            native::docs_folder::docs_folder_apply,
            native::docs_folder::docs_folder_reset,
            native::docs_folder::docs_folder_cancel,
            native::archive::archive_export,
            native::archive::archive_import_preview,
            native::archive::archive_import_apply,
            native::archive::archive_import_cancel,
            native::backup::backups_list,
            native::backup::backups_create,
            native::backup::backups_restore,
            native::capture::capture_text,
            native::capture::capture_auto_copy_get,
            native::capture::capture_auto_copy_set,
            native::capture::copy_text,
            native::capture::open_link,
            native::capture::open_screen_recording_settings
        ])
        .run(tauri::generate_context!());

    if let Err(error) = result {
        eprintln!("Pewit failed to start: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_reports_name_and_crate_version() {
        let info = app_info_value();
        assert_eq!(info.name, "Pewit");
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
    }
}
