//! Registers Pewit's own commands with the permission system, so a window can call a command only
//! when its capability (`capabilities/`) allows it (KI-041). Keep this list equal to the commands
//! in `generate_handler!` in `src/lib.rs`; `src/lib/ipc/contract.test.ts` checks that it is.

/// Every command of Pewit that the page may call.
const COMMANDS: &[&str] = &[
    "timer_get",
    "timer_act",
    "music_get",
    "music_set",
    "music_art",
    "music_act",
    "notch_layout",
    "notch_set_state",
    "notch_set_body",
    "notch_float_to",
    "notch_glass_get",
    "notch_glass_shape",
    "notch_background_get",
    "notch_background_set",
    "notch_style_get",
    "notch_style_set",
    "notch_hover_get",
    "notch_hover_set",
    "notch_swipe_get",
    "notch_swipe_set",
    "island_modules_get",
    "island_modules_set",
    "sticky_state",
    "sticky_resize",
    "sticky_settle",
    "sticky_set_pinned",
    "sticky_set_size",
    "sticky_hide",
    "sticky_show",
    "island_show",
    "island_ready",
    "island_finished",
    "island_alerts_get",
    "island_alerts_set",
    "island_status_get",
    "island_status_set",
    "island_mascot_get",
    "island_mascot_set",
    "island_mascot_quiet",
    "island_mascot_preview",
    "island_activity",
    "perf_report_visible",
    "shortcut_state",
    "shortcut_set",
    "capture_shortcut_state",
    "capture_shortcut_set",
    "new_note_shortcut_state",
    "new_note_shortcut_set",
    "finding_shortcut_state",
    "finding_shortcut_set",
    "finding_capture",
    "finding_capture_recording",
    "finding_card_open",
    "finding_add_picture",
    "finding_picture_add",
    "finding_picture_take",
    "finding_recording_take",
    "taking_now",
    "record_start",
    "record_here",
    "record_choose",
    "record_now",
    "record_end",
    "finding_card_room",
    "finding_card_close",
    "finding_retake",
    "finding_return",
    "zoom_look",
    "zoom_shown",
    "zoom_picture",
    "zoom_draw",
    "zoom_close",
    "testing_get",
    "testing_start",
    "testing_finish",
    "testing_close",
    "finding_browser_page",
    "open_automation_settings",
    "camera_access",
    "camera_ask",
    "open_camera_settings",
    "findings_list",
    "findings_any",
    "findings_get",
    "findings_save",
    "findings_discard",
    "findings_act",
    "findings_act_all",
    "findings_set_urgent",
    "findings_reply",
    "findings_look",
    "findings_delete",
    "findings_restore",
    "findings_picture",
    "findings_recording",
    "findings_cut_recording",
    "findings_remove_recording",
    "findings_bytes",
    "projects_list",
    "projects_create",
    "projects_rename",
    "projects_delete",
    "login_state",
    "login_set",
    "panel_mode_get",
    "panel_mode_set",
    "editor_open",
    "reader_open",
    "export_markdown",
    "copy_rich_text",
    "reader_print",
    "export_pdf",
    "docs_list",
    "docs_create",
    "docs_read",
    "docs_save",
    "docs_rename",
    "docs_delete",
    "docs_restore",
    "spaces_list",
    "spaces_create",
    "spaces_update",
    "spaces_move",
    "spaces_set_archived",
    "checkin_templates_list",
    "checkin_templates_create",
    "checkin_templates_update",
    "checkin_templates_delete",
    "checkins_overview",
    "checkins_start",
    "checkins_update_draft",
    "checkins_render",
    "checkins_save",
    "checkins_discard",
    "updater_state",
    "updater_set",
    "updater_check",
    "updater_install",
    "updater_skip",
    "updater_seen",
    "todo_time_reminder_get",
    "todo_time_reminder_set",
    "todos_list",
    "todos_counts",
    "todos_parse",
    "todos_create",
    "todos_quick_add",
    "todos_update",
    "todos_postpone",
    "todos_carry_over",
    "todos_set_flags",
    "todos_set_done",
    "todos_delete",
    "todos_restore",
    "todos_move",
    "todos_duplicate",
    "todos_bulk",
    "todos_sorts_get",
    "todos_sort_set",
    "todos_done_hidden_get",
    "todos_done_hidden_set",
    "todos_parse_paste",
    "todos_create_many",
    "todos_snapshot",
    "todos_restore_edit",
    "series_badges",
    "todos_set_repeat",
    "todos_skip",
    "todos_unskip",
    "todos_update_series",
    "steps_list",
    "steps_counts",
    "steps_add",
    "steps_rename",
    "steps_set_done",
    "steps_reorder",
    "steps_delete",
    "steps_restore",
    "steps_to_tasks",
    "trash_list",
    "trash_restore",
    "trash_delete_now",
    "notes_list",
    "notes_create",
    "notes_update",
    "notes_set_pinned",
    "notes_set_color",
    "notes_set_private",
    "note_secret_add",
    "note_secret_show",
    "note_secret_copy",
    "note_secret_settle",
    "note_secret_ask",
    "secret_notice_get",
    "secret_notice_set",
    "secret_ask_get",
    "secret_ask_set",
    "backups_replace",
    "notes_get",
    "notes_pop_out",
    "notes_pop_in",
    "notes_put_away",
    "note_window_new",
    "spaces_set_shown",
    "note_window_set_on_top",
    "notes_promote",
    "notes_unpromote",
    "notes_delete",
    "notes_restore",
    "shares_list",
    "share_create",
    "share_findings_offer",
    "share_findings_create",
    "share_set_answers",
    "share_set_writing",
    "share_uncovered",
    "share_update_finding",
    "share_update",
    "share_extend",
    "share_bundle_offer",
    "share_list_offer",
    "share_preview",
    "share_set_auto_sync",
    "share_copy_link_text",
    "share_copy_with_text",
    "share_qr",
    "share_revoke",
    "share_copy_link",
    "shares_enabled",
    "shares_set_enabled",
    "agents_enabled",
    "agents_helper_path",
    "agents_set_enabled",
    "agents_list",
    "agents_news",
    "agents_news_seen",
    "agent_create",
    "agent_rotate",
    "agent_set_spaces",
    "agent_revoke",
    "agent_forget",
    "agent_set_tools",
    "agent_activity_list",
    "agent_activity_undo",
    "agent_approvals_list",
    "agent_approval_approve",
    "agent_approval_deny",
    "now_list",
    "calendar_state",
    "calendar_enabled_set",
    "calendar_next",
    "calendar_join",
    "usage_enabled_get",
    "usage_enabled_set",
    "usage_budgets_get",
    "usage_budgets_set",
    "prayer_get",
    "prayer_set",
    "prayer_places",
    "prayer_update",
    "prayer_retry",
    "prayer_mark",
    "prayer_later",
    "prayer_pause",
    "prayer_ramadan",
    "usage_summary",
    "usage_sessions",
    "usage_status",
    "usage_rescan",
    "usage_sources_get",
    "usage_sources_set",
    "usage_source_pick",
    "usage_sources_detect",
    "usage_claude_link_get",
    "usage_claude_link_set",
    "reminders_list",
    "reminders_parse",
    "reminders_quick_add",
    "reminders_create",
    "reminders_update",
    "reminders_snooze",
    "reminders_done",
    "reminders_delete",
    "reminders_restore",
    "search",
    "settings_open",
    "onboarding_done",
    "onboarding_finish",
    "app_about",
    "app_last_stop",
    "app_restart",
    "appearance_get",
    "appearance_set",
    "docs_folder_state",
    "docs_folder_preview",
    "docs_folder_apply",
    "docs_folder_reset",
    "docs_folder_cancel",
    "archive_export",
    "archive_import_preview",
    "archive_import_apply",
    "archive_import_cancel",
    "backups_list",
    "backups_create",
    "backups_restore",
    "capture_text",
    "capture_auto_copy_get",
    "capture_auto_copy_set",
    "copy_text",
    "paste_plain",
    "open_link",
    "open_screen_recording_settings",
];

/// Tauri's `externalBin` needs `binaries/pewit-mcp-<target>` to exist before the app builds. A release build must carry
/// the real helper (made by `scripts/build-mcp.mjs`, which `tauri build` runs first), so a missing or fake one stops
/// it. A debug build (`cargo test`, clippy, `tauri dev`) gets a small script in its place that says how to build it.
fn ensure_helper() -> Result<(), Box<dyn std::error::Error>> {
    let target = std::env::var("TARGET")?;
    let path = std::path::Path::new("binaries").join(format!("pewit-mcp-{target}"));
    println!("cargo:rerun-if-changed={}", path.display());
    let release = std::env::var("PROFILE").as_deref() == Ok("release");
    let is_machine_code = std::fs::read(&path)
        .ok()
        .and_then(|bytes| bytes.get(..4).map(<[u8]>::to_vec))
        .is_some_and(|magic| {
            matches!(
                magic.as_slice(),
                [0xcf, 0xfa, 0xed, 0xfe] | [0xca, 0xfe, 0xba, 0xbe]
            )
        });
    if release {
        if !is_machine_code {
            return Err(format!(
                "{} is missing or not a built helper: run `pnpm --filter desktop build:mcp` first",
                path.display()
            )
            .into());
        }
        return Ok(());
    }
    if !path.exists() {
        std::fs::create_dir_all("binaries")?;
        std::fs::write(
            &path,
            "#!/bin/sh\necho 'pewit-mcp was not built: run pnpm --filter desktop build:mcp' >&2\nexit 1\n",
        )?;
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))?;
    }
    Ok(())
}

/// The vendored `mediaremote-adapter` (D-142, D-143): what the music module reads the system's Now Playing with.
const ADAPTER: &str = "vendor/mediaremote-adapter";
/// Same as `minimumSystemVersion` in `tauri.conf.json`.
const MIN_MACOS: &str = "-mmacosx-version-min=14.0";

/// Runs a build tool and turns a failure into an error that shows what it said.
fn tool(command: &mut std::process::Command) -> Result<(), Box<dyn std::error::Error>> {
    let output = command.output()?;
    if output.status.success() {
        return Ok(());
    }
    Err(format!(
        "{command:?} failed: {}",
        String::from_utf8_lossy(&output.stderr)
    )
    .into())
}

/// The Objective-C files directly in `folder`, in a stable order.
fn sources(folder: &str) -> Result<Vec<std::path::PathBuf>, std::io::Error> {
    let mut files = Vec::new();
    for entry in std::fs::read_dir(std::path::Path::new(ADAPTER).join("src").join(folder))? {
        let path = entry?.path();
        if path.extension().is_some_and(|ext| ext == "m") {
            files.push(path);
        }
    }
    files.sort();
    Ok(files)
}

/// When the newest file under `path` changed.
fn newest(path: &std::path::Path) -> std::io::Result<std::time::SystemTime> {
    let info = std::fs::metadata(path)?;
    let mut latest = info.modified()?;
    if info.is_dir() {
        for entry in std::fs::read_dir(path)? {
            latest = latest.max(newest(&entry?.path())?);
        }
    }
    Ok(latest)
}

/// Whether both built files exist and are newer than the source and this script.
fn is_built(library: &std::path::Path, client: &std::path::Path) -> std::io::Result<bool> {
    let source = newest(ADAPTER.as_ref())?.max(newest("build.rs".as_ref())?);
    let built = |path: &std::path::Path| {
        std::fs::metadata(path)
            .and_then(|info| info.modified())
            .is_ok_and(|at| at > source)
    };
    Ok(built(library) && built(client))
}

/// Builds the adapter from its vendored source: `binaries/MediaRemoteAdapter.framework` (with the Perl script that
/// loads it in its Resources) and the test client. Tauri copies and signs both (`tauri.conf.json`: `frameworks` and
/// `externalBin`). A build that is up to date is left alone. It needs only `clang`, which linking Rust on a Mac needs too, and it takes about a second.
fn build_adapter() -> Result<(), Box<dyn std::error::Error>> {
    use std::os::unix::fs::symlink;
    println!("cargo:rerun-if-changed={ADAPTER}");
    println!("cargo:rerun-if-changed=build.rs");
    if std::env::var("PROFILE").as_deref() != Ok("release") {
        // A debug build runs without a bundle, so it is told where the built files are.
        println!(
            "cargo:rustc-env=PEWIT_ADAPTER_DIR={}/binaries",
            std::env::var("CARGO_MANIFEST_DIR")?
        );
    }
    let target = std::env::var("TARGET")?;
    let framework = std::path::Path::new("binaries").join("MediaRemoteAdapter.framework");
    let client = std::path::Path::new("binaries").join(format!("pewit-nowplaying-test-{target}"));
    let version = framework.join("Versions/A");
    let library = version.join("MediaRemoteAdapter");
    if is_built(&library, &client)? {
        return Ok(());
    }
    if framework.exists() {
        std::fs::remove_dir_all(&framework)?;
    }
    let resources = version.join("Resources");
    std::fs::create_dir_all(&resources)?;

    let include = format!("-I{ADAPTER}/include");
    let src = format!("-I{ADAPTER}/src");
    let common = [
        "-arch",
        "arm64",
        "-arch",
        "x86_64",
        "-fobjc-arc",
        "-O2",
        "-w",
        MIN_MACOS,
    ];
    tool(
        std::process::Command::new("clang")
            .args(common)
            .args(["-dynamiclib", "-fvisibility=default"])
            .args([&include, &src])
            .args(sources("adapter")?)
            .args(sources("private")?)
            .args(sources("utility")?)
            .args(["-framework", "Foundation", "-framework", "AppKit"])
            .args(["-framework", "UniformTypeIdentifiers"])
            .args([
                "-install_name",
                "@rpath/MediaRemoteAdapter.framework/Versions/A/MediaRemoteAdapter",
            ])
            .arg("-o")
            .arg(&library),
    )?;
    std::fs::copy(
        std::path::Path::new(ADAPTER).join("bin/mediaremote-adapter.pl"),
        resources.join("mediaremote-adapter.pl"),
    )?;
    std::fs::copy(
        std::path::Path::new(ADAPTER).join("LICENSE"),
        resources.join("LICENSE"),
    )?;
    std::fs::write(
        resources.join("Info.plist"),
        concat!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n",
            "<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" ",
            "\"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n",
            "<plist version=\"1.0\"><dict>\n",
            "<key>CFBundleIdentifier</key><string>app.pewit.mediaremote-adapter</string>\n",
            "<key>CFBundleName</key><string>MediaRemoteAdapter</string>\n",
            "<key>CFBundleExecutable</key><string>MediaRemoteAdapter</string>\n",
            "<key>CFBundlePackageType</key><string>FMWK</string>\n",
            "<key>CFBundleShortVersionString</key><string>1.0</string>\n",
            "<key>CFBundleVersion</key><string>1</string>\n",
            "</dict></plist>\n",
        ),
    )?;
    symlink("A", framework.join("Versions/Current"))?;
    symlink(
        "Versions/Current/MediaRemoteAdapter",
        framework.join("MediaRemoteAdapter"),
    )?;
    symlink("Versions/Current/Resources", framework.join("Resources"))?;
    // An ad-hoc signature, for debug builds. A release is signed again with the app's identity by Tauri.
    tool(
        std::process::Command::new("codesign")
            .args(["--force", "--sign", "-"])
            .arg(&framework),
    )?;

    // Only `test` starts it: a silent player that proves the adapter can read what plays when nothing else does.
    tool(
        std::process::Command::new("clang")
            .args(common)
            .args([&include, &src])
            .args(sources("test")?)
            .args(["-framework", "Foundation", "-framework", "MediaPlayer"])
            .args(["-framework", "AppKit"])
            .arg("-o")
            .arg(&client),
    )
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    ensure_helper()?;
    build_adapter()?;
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )?;
    Ok(())
}
