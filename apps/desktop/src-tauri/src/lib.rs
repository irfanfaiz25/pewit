//! Pewit core. Layers (see `docs/ARCHITECTURE.md`): commands -> domain -> store, plus native.

#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used, clippy::panic))]

mod app_state;
mod commands;
mod domain;
mod native;
mod scheduler;
mod services;
mod store;

use tauri::Manager;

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
    let restored = match store::backup::apply_pending(data_dir, now_ms) {
        Ok(restored) => restored,
        Err(error) => {
            eprintln!("a staged restore could not be applied: {error:?}");
            false
        }
    };
    let connection = store::db::open(data_dir, now_ms)?;
    // The docs folder the user chose in Settings (applied at this start), else the default one.
    let docs_root = app_state::docs_root(
        data_dir,
        store::prefs::stored_docs_folder(&connection).as_deref(),
    );
    let services = std::sync::Arc::new(
        services::Services::new(
            connection,
            clock,
            std::sync::Arc::new(services::UuidV7),
            store::docfiles::DocFiles::new(docs_root.clone()),
        )
        .with_pictures(store::pictures::PictureFiles::new(data_dir))
        .with_share_transport(std::sync::Arc::new(services::HttpTransport::new(
            domain::share::default_host(),
        )))
        .with_prayer_source(std::sync::Arc::new(services::MyQuran::new()))
        .with_calendar(std::sync::Arc::new(native::calendar::EventKit))
        .with_ramadan(std::sync::Arc::new(native::hijri::UmmAlQura))
        .with_enclave(std::sync::Arc::new(native::enclave::SecureEnclave::new(
            &native::locale::preferred_language(),
        ))),
    );
    // Before anything looks after the links: what the service has may be newer than this database.
    if restored {
        eprintln!("restored the database from a backup");
        if let Err(error) = services.share_findings_restored() {
            eprintln!("could not hold the links of findings: {error}");
        }
    }
    // Housekeeping must never stop the app from starting.
    if let Err(error) = services.purge_deleted() {
        eprintln!("could not purge old deleted items: {error}");
    }
    if let Err(error) = services.ensure_default_spaces(&native::locale::preferred_language()) {
        eprintln!("could not create the first Spaces: {error}");
    }
    handle.manage(commands::DataServices(std::sync::Arc::clone(&services)));
    // Take-backs of shared links that could not reach the service last time are retried now. Nothing is sent
    // when none is waiting (so a Pewit that never shared makes no request).
    commands::flush_in_background(handle);
    // Links that update themselves are checked soon after start, then whenever a doc or note is saved.
    handle.manage(commands::start_share_sync(
        handle,
        std::sync::Arc::clone(&services),
    ));
    commands::sync_soon(handle);
    // Links of findings: what could not be sent last time, and an end or a picture that is due.
    handle.manage(commands::start_findings_sync(
        handle,
        std::sync::Arc::clone(&services),
    ));
    // What developers answered to them: soon after start, when the Mac wakes, and then every few minutes.
    handle.manage(commands::start_answers_watch(
        handle,
        std::sync::Arc::clone(&services),
    ));
    commands::findings_soon(handle);
    let woken = handle.clone();
    native::screen_watch::on_back(move || commands::after_wake(&woken));
    // Nobody sees the mirror: the camera goes off (D-170).
    let unseen = handle.clone();
    let vault = std::sync::Arc::clone(&services);
    native::screen_watch::on_away(move || {
        native::camera::stop(&unseen);
        // Nor what is being recorded: what is there is kept, and none starts by itself.
        native::recording::unseen(&unseen);
        // The next secret asks for Touch ID again (D-210).
        vault.secrets_close();
        // Secrets that are shown are hidden again (D-200).
        let _ = tauri::Emitter::emit(&unseen, commands::SCREEN_AWAY, ());
    });
    // Prayer times: what is not stored yet. No request while they are off or without a city.
    handle.manage(commands::start_prayer_sync(
        handle,
        std::sync::Arc::clone(&services),
    ));
    commands::prayer_soon(handle);
    // A meeting that was moved, for Home and the message about a prayer in it.
    handle.manage(commands::start_calendar_watch(handle));
    if restored {
        commands::draw_missing_pictures(handle);
    }
    handle.manage(native::backup::DataDir(data_dir.to_path_buf()));
    // The local MCP socket for AI agents (D-094) runs only while Settings → AI access is on.
    handle.manage(native::mcp::McpControl::default());
    if services.agents_enabled().unwrap_or(false)
        && let Err(error) = commands::apply_agents_switch(handle, true)
    {
        eprintln!("could not open the socket for AI agents: {error}");
    }
    native::backup::start(std::sync::Arc::clone(&services), data_dir.to_path_buf());
    handle.manage(native::docs_folder::ActiveDocsRoot(docs_root.clone()));
    native::docs_watch::start(handle, docs_root);
    native::usage_watch::start(handle);
    native::music::start(handle);
    native::updater::start_daily_check(handle);
    Ok(services)
}

pub fn run() {
    #[cfg(debug_assertions)]
    exit_with_parent();

    let result = tauri::Builder::default()
        .plugin(tauri_nspanel::init())
        .plugin(native::shortcut::plugin())
        .plugin(native::login::plugin())
        .plugin(native::updater::plugin())
        .manage(native::perf::Latency::default())
        .manage(native::island::IslandState::default())
        .manage(native::music::Music::default())
        .manage(native::updater::Pending::default())
        .manage(native::finding_card::Retake::default())
        .manage(native::zoom::Zoomed::default())
        .manage(native::recording::Recordings::default())
        .manage(native::taking::Hint::default())
        .manage(native::archive::PendingImport::default())
        .manage(native::docs_folder::PendingMove::default())
        .setup(|app| {
            let handle = app.handle();
            // The notch layout tells whether this Mac has a notch, which decides the panels.
            let layout = native::notch::prepare(handle)?;
            // The island (D-073) needs to know whether anyone can see the screen.
            native::island::init(handle);
            native::notices::listen();
            native::screen_watch::watch();
            let data_dir = app_state::data_dir(handle)?;
            // One Pewit per data folder: a second copy would share the database, the shortcut and
            // the reminders (D-052). A lock that cannot be taken for another reason is only logged.
            std::fs::create_dir_all(&data_dir)?;
            match native::instance::acquire(&data_dir) {
                Ok(native::instance::Instance::Only(lock)) => {
                    app.manage(lock);
                    // Whether the last run ended by itself, and a mark for this one.
                    native::last_run::begin(&data_dir);
                }
                Ok(native::instance::Instance::Taken) => {
                    eprintln!("Pewit is already running; this copy quits.");
                    std::process::exit(0);
                }
                Err(error) => eprintln!("could not lock the data folder: {error}"),
            }
            // From here on a panic leaves a report in the data folder (never sent anywhere).
            native::crashlog::install(data_dir.clone());
            native::last_run::watch_exceptions();
            // The preferences live in the database, so it is opened first.
            let services = match open_data(handle, &data_dir) {
                Ok(services) => services,
                Err(error) => {
                    // A database from a newer Pewit is explained in a window and left alone, not a crash.
                    if native::startup_error::is_newer_database(error.as_ref()) {
                        let indonesian = native::locale::preferred_language().starts_with("id");
                        native::startup_error::show_newer_database(indonesian);
                        native::last_run::leave();
                        std::process::exit(0);
                    }
                    return Err(error);
                }
            };
            // Where the floating pill was left (a Mac without a notch), read before the services move.
            let pill_offset = services.notch_pill_offset_get().unwrap_or(0.0);
            // How the notch looks on a Mac without one (D-137), set before the layout is placed.
            native::glass::set_background(services.notch_background_get().unwrap_or_default());
            native::notch::set_style(services.notch_style_get().unwrap_or_default());
            let state = app_state::AppState::new(services, &data_dir, |prefs| {
                domain::placement::effective_panels(prefs.mode, layout.has_notch)
            });
            let panels = state.panels;
            app.manage(state);
            if panels.notch {
                let layout = native::notch::place_pill(handle, layout, pill_offset);
                native::notch::create(handle, layout)?;
                native::notch::watch_displays(handle);
            }
            if panels.sticky {
                native::sticky::create(handle)?;
                native::activation::watch(handle);
            }
            // Reminders that were due while Pewit was closed fire as soon as it starts (once each, marked late). Only now,
            // because the panels decide who draws the message about them.
            let services = std::sync::Arc::clone(&app.state::<commands::DataServices>().0);
            app.manage(scheduler::start(
                services,
                std::sync::Arc::new(domain::clock::SystemClock),
                std::sync::Arc::new(native::notify::SystemNotifier::new(handle.clone())),
            ));
            native::shortcut::register(handle);
            // The notes that were popped out when Pewit quit open again (D-071).
            native::note_window::restore(handle);
            native::capture::sweep_on_start();
            native::notify::last_stop_soon(handle);
            #[cfg(debug_assertions)]
            native::export::selftest(handle);
            native::tray::create(handle, &native::locale::preferred_language());
            // The Pewit window only exists for the first-run setup and for Settings; it is opened
            // from the menu bar icon after that.
            if !app.state::<app_state::AppState>().prefs().onboarded {
                native::main_window::open(handle);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            native::notch::notch_layout,
            native::notch::notch_set_state,
            native::notch::notch_set_body,
            native::notch::notch_float_to,
            native::glass::notch_glass_get,
            native::glass::notch_glass_shape,
            native::glass::notch_background_get,
            native::glass::notch_background_set,
            native::notch::notch_style_get,
            native::notch::notch_style_set,
            native::notch::notch_hover_get,
            native::notch::notch_hover_set,
            native::notch::notch_swipe_get,
            native::notch::notch_swipe_set,
            native::notch::island_modules_get,
            native::notch::island_modules_set,
            native::sticky::sticky_state,
            native::sticky::sticky_resize,
            native::sticky::sticky_settle,
            native::sticky::sticky_set_pinned,
            native::sticky::sticky_set_size,
            native::sticky::sticky_hide,
            native::sticky::sticky_show,
            native::island::island_show,
            native::island::island_ready,
            native::island::island_finished,
            native::island::island_alerts_get,
            native::island::island_alerts_set,
            native::island::island_status_get,
            native::island::island_status_set,
            native::island::island_mascot_get,
            native::island::island_mascot_set,
            native::island::island_mascot_quiet,
            native::island::island_mascot_preview,
            native::island::island_activity,
            native::perf::perf_report_visible,
            native::shortcut::shortcut_state,
            native::shortcut::shortcut_set,
            native::shortcut::capture_shortcut_state,
            native::shortcut::capture_shortcut_set,
            native::shortcut::new_note_shortcut_state,
            native::shortcut::new_note_shortcut_set,
            native::shortcut::finding_shortcut_state,
            native::shortcut::finding_shortcut_set,
            native::finding_card::finding_capture,
            native::finding_card::finding_capture_recording,
            native::finding_card::finding_card_open,
            native::finding_card::finding_add_picture,
            native::finding_card::finding_picture_add,
            native::finding_card::finding_picture_take,
            native::finding_card::finding_recording_take,
            native::taking::taking_now,
            native::recording::record_start,
            native::recording::record_here,
            native::recording::record_choose,
            native::recording::record_now,
            native::recording::record_end,
            native::finding_card::finding_card_room,
            native::finding_card::finding_card_close,
            native::finding_card::finding_retake,
            native::finding_card::finding_return,
            native::zoom::zoom_look,
            native::zoom::zoom_shown,
            native::zoom::zoom_picture,
            native::zoom::zoom_draw,
            native::zoom::zoom_close,
            native::testing::testing_get,
            native::testing::testing_start,
            native::testing::testing_finish,
            native::testing::testing_close,
            native::browser::finding_browser_page,
            native::browser::open_automation_settings,
            native::camera::camera_access,
            native::camera::camera_ask,
            native::camera::open_camera_settings,
            commands::findings_list,
            commands::findings_any,
            commands::findings_get,
            commands::findings_save,
            commands::findings_discard,
            commands::findings_act,
            commands::findings_act_all,
            commands::findings_set_urgent,
            commands::findings_reply,
            commands::findings_look,
            commands::findings_delete,
            commands::findings_restore,
            commands::findings_picture,
            commands::findings_recording,
            commands::findings_cut_recording,
            commands::findings_remove_recording,
            commands::findings_bytes,
            commands::projects_list,
            commands::projects_create,
            commands::projects_rename,
            commands::projects_delete,
            native::login::login_state,
            native::login::login_set,
            native::panel_mode::panel_mode_get,
            native::panel_mode::panel_mode_set,
            native::editor::editor_open,
            native::editor::reader_open,
            native::editor::paste_plain,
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
            commands::checkin_templates_list,
            commands::checkin_templates_create,
            commands::checkin_templates_update,
            commands::checkin_templates_delete,
            commands::checkins_overview,
            commands::checkins_start,
            commands::checkins_update_draft,
            commands::checkins_render,
            commands::checkins_save,
            commands::checkins_discard,
            commands::todo_time_reminder_get,
            commands::todo_time_reminder_set,
            commands::todos_list,
            commands::todos_counts,
            commands::todos_parse,
            commands::todos_create,
            commands::todos_quick_add,
            commands::todos_update,
            commands::todos_postpone,
            commands::todos_carry_over,
            commands::todos_set_flags,
            commands::todos_set_done,
            commands::todos_delete,
            commands::todos_restore,
            commands::todos_move,
            commands::todos_duplicate,
            commands::todos_bulk,
            commands::todos_sorts_get,
            commands::todos_sort_set,
            commands::todos_done_hidden_get,
            commands::todos_done_hidden_set,
            commands::todos_parse_paste,
            commands::todos_create_many,
            commands::steps_list,
            commands::steps_counts,
            commands::steps_add,
            commands::steps_rename,
            commands::steps_set_done,
            commands::steps_reorder,
            commands::steps_delete,
            commands::steps_restore,
            commands::steps_to_tasks,
            commands::trash_list,
            commands::trash_restore,
            commands::trash_delete_now,
            commands::notes_list,
            commands::notes_create,
            commands::notes_update,
            commands::notes_set_pinned,
            commands::notes_set_color,
            commands::notes_set_private,
            commands::note_secret_add,
            commands::note_secret_show,
            commands::note_secret_copy,
            commands::note_secret_settle,
            commands::note_secret_ask,
            commands::secret_notice_get,
            commands::secret_notice_set,
            commands::secret_ask_get,
            commands::secret_ask_set,
            native::backup::backups_replace,
            commands::todos_snapshot,
            commands::todos_restore_edit,
            commands::series_badges,
            commands::todos_set_repeat,
            commands::todos_skip,
            commands::todos_unskip,
            commands::todos_update_series,
            commands::notes_get,
            native::note_window::notes_pop_out,
            native::note_window::notes_pop_in,
            native::note_window::notes_put_away,
            native::note_window::note_window_new,
            native::note_window::spaces_set_shown,
            native::note_window::note_window_set_on_top,
            commands::notes_promote,
            commands::notes_unpromote,
            commands::notes_delete,
            commands::notes_restore,
            commands::shares_list,
            commands::share_create,
            commands::share_findings_offer,
            commands::share_findings_create,
            commands::share_set_answers,
            commands::share_set_writing,
            commands::share_uncovered,
            commands::share_update_finding,
            commands::share_update,
            commands::share_extend,
            commands::share_bundle_offer,
            commands::share_list_offer,
            commands::share_preview,
            commands::share_set_auto_sync,
            commands::share_copy_link_text,
            commands::share_copy_with_text,
            commands::share_qr,
            commands::share_revoke,
            commands::share_copy_link,
            commands::shares_enabled,
            commands::agents_enabled,
            commands::agents_helper_path,
            commands::agents_set_enabled,
            commands::agents_list,
            commands::agents_news,
            commands::agents_news_seen,
            commands::agent_create,
            commands::agent_rotate,
            commands::agent_set_spaces,
            commands::agent_revoke,
            commands::agent_forget,
            commands::agent_set_tools,
            commands::agent_activity_list,
            commands::agent_activity_undo,
            commands::agent_approvals_list,
            commands::agent_approval_approve,
            commands::agent_approval_deny,
            commands::shares_set_enabled,
            commands::now_list,
            commands::prayer_get,
            commands::prayer_set,
            commands::prayer_places,
            commands::prayer_update,
            commands::prayer_retry,
            commands::prayer_mark,
            commands::prayer_later,
            commands::prayer_pause,
            commands::prayer_ramadan,
            commands::calendar_state,
            commands::calendar_enabled_set,
            commands::calendar_next,
            commands::calendar_join,
            commands::usage_enabled_get,
            commands::usage_enabled_set,
            commands::usage_budgets_get,
            commands::usage_budgets_set,
            commands::usage_summary,
            commands::usage_sessions,
            commands::usage_status,
            commands::usage_rescan,
            commands::usage_sources_get,
            commands::usage_sources_set,
            commands::usage_source_pick,
            commands::usage_sources_detect,
            commands::usage_claude_link_get,
            commands::usage_claude_link_set,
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
            commands::timer_get,
            commands::timer_act,
            native::music::music_get,
            native::music::music_set,
            native::music::music_art,
            native::music::music_act,
            native::main_window::settings_open,
            native::onboarding::onboarding_done,
            native::onboarding::onboarding_finish,
            native::about::app_about,
            native::about::app_last_stop,
            native::about::app_restart,
            native::updater::updater_state,
            native::updater::updater_set,
            native::updater::updater_check,
            native::updater::updater_install,
            native::updater::updater_skip,
            native::updater::updater_seen,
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
        .build(tauri::generate_context!());

    let result = result.map(|app| {
        app.run(|handle, event| {
            // A click on the Dock icon brings the panel back (item 14).
            if let tauri::RunEvent::Reopen { .. } = event {
                native::panels::reopen(handle);
                return;
            }
            if matches!(event, tauri::RunEvent::Exit) {
                native::music::stop(handle);
                native::last_run::leave();
                native::secret_clipboard::leave();
            }
            if matches!(event, tauri::RunEvent::Ready) {
                // macOS ignores an activation made while the app is still finishing its launch, so
                // it is asked a moment later.
                let handle = handle.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(300));
                    let again = handle.clone();
                    let _ = handle.run_on_main_thread(move || native::panels::reveal(&again));
                });
            }
        });
    });

    if let Err(error) = result {
        eprintln!("Pewit failed to start: {error}");
        std::process::exit(1);
    }
}
