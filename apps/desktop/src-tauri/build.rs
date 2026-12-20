//! Registers Pewit's own commands with the permission system, so a window can call a command only
//! when its capability (`capabilities/`) allows it (KI-041). Keep this list equal to the commands
//! in `generate_handler!` in `src/lib.rs`; `src/lib/ipc/contract.test.ts` checks that it is.

/// Every command of Pewit that the page may call.
const COMMANDS: &[&str] = &[
    "notch_layout",
    "notch_set_state",
    "notch_set_dock",
    "notch_float_to",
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
    "perf_report_visible",
    "shortcut_state",
    "shortcut_set",
    "capture_shortcut_state",
    "capture_shortcut_set",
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
    "series_get",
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
    "notes_get",
    "notes_pop_out",
    "notes_pop_in",
    "note_window_set_on_top",
    "notes_promote",
    "notes_unpromote",
    "notes_delete",
    "notes_restore",
    "shares_list",
    "share_create",
    "share_update",
    "share_extend",
    "share_bundle_offer",
    "share_list_offer",
    "share_preview",
    "share_set_auto_sync",
    "share_copy_link_text",
    "share_qr",
    "share_revoke",
    "share_copy_link",
    "shares_enabled",
    "shares_set_enabled",
    "agents_enabled",
    "agents_helper_path",
    "agents_set_enabled",
    "agents_list",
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
    "usage_summary",
    "usage_sessions",
    "usage_status",
    "usage_rescan",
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

fn main() -> Result<(), Box<dyn std::error::Error>> {
    ensure_helper()?;
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )?;
    Ok(())
}
