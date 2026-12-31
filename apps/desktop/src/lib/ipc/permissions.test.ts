// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * KI-041: each window may call only the commands of Pewit that its page needs. The permission files
 * (`build.rs`, `permissions/*.toml`, `capabilities/*.json`) are read as they are and resolved to a
 * list of commands per window; the lists below say what each page really calls (found by reading
 * its code). A command added to a window, or one a window loses, fails here first, not for a user.
 */

const tauriDir = join(__dirname, '..', '..', '..', 'src-tauri');
const read = (...path: string[]) => readFileSync(join(tauriDir, ...path), 'utf8');

const snake = (permission: string) => permission.replace(/^allow-/, '').replaceAll('-', '_');

/** The commands `build.rs` registers with the permission system. */
function manifestCommands(): string[] {
  const body = /COMMANDS: &\[&str\] = &\[([\s\S]*?)\];/.exec(read('build.rs'))?.[1] ?? '';
  return [...body.matchAll(/"([a-z0-9_]+)"/g)].map((match) => match[1] ?? '').sort();
}

/** The commands handed to `generate_handler!` in `lib.rs`. */
function handlerCommands(): string[] {
  const list = /generate_handler!\[([\s\S]*?)\]\)/.exec(read('src', 'lib.rs'))?.[1] ?? '';
  return list
    .split(',')
    .map((entry) => entry.trim().split('::').pop() ?? '')
    .filter(Boolean)
    .sort();
}

/** Permission sets: name -> the permissions inside. */
function sets(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const file of readdirSync(join(tauriDir, 'permissions')).filter((file) =>
    file.endsWith('.toml'),
  )) {
    const text = read('permissions', file);
    const id = /identifier = "([^"]+)"/.exec(text)?.[1];
    const list = /permissions = \[([\s\S]*?)\]/.exec(text)?.[1] ?? '';
    if (id)
      map.set(
        id,
        [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? ''),
      );
  }
  return map;
}

interface Capability {
  identifier: string;
  windows: string[];
  webviews?: string[];
  permissions: string[];
}

function capabilities(): Capability[] {
  return readdirSync(join(tauriDir, 'capabilities'))
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(read('capabilities', file)) as Capability);
}

/** The commands a capability allows, with sets opened up; `core:` permissions are returned apart. */
function resolve(capability: Capability): { commands: string[]; core: string[] } {
  const known = sets();
  const commands = new Set<string>();
  const core: string[] = [];
  const add = (permission: string) => {
    if (permission.startsWith('core:')) core.push(permission);
    else if (known.has(permission)) known.get(permission)?.forEach(add);
    else commands.add(snake(permission));
  };
  capability.permissions.forEach(add);
  return { commands: [...commands].sort(), core: core.sort() };
}

const DATA = [
  ...['create', 'list', 'move', 'set_archived', 'update'].map((c) => `spaces_${c}`),
  ...[
    'counts',
    'create',
    'delete',
    'list',
    'move',
    'parse',
    'postpone',
    'carry_over',
    'quick_add',
    'restore',
    'set_done',
    'set_flags',
    'update',
    'duplicate',
    'bulk',
    'sorts_get',
    'sort_set',
    'done_hidden_get',
    'done_hidden_set',
    'parse_paste',
    'create_many',
    'set_repeat',
    'skip',
    'unskip',
    'update_series',
    'snapshot',
    'restore_edit',
  ].map((c) => `todos_${c}`),
  'series_badges',
  ...[
    'list',
    'counts',
    'add',
    'rename',
    'set_done',
    'reorder',
    'delete',
    'restore',
    'to_tasks',
  ].map((c) => `steps_${c}`),
  ...[
    'create',
    'delete',
    'list',
    'promote',
    'restore',
    'set_color',
    'set_pinned',
    'set_private',
    'unpromote',
    'update',
    'pop_out',
    'pop_in',
  ].map((c) => `notes_${c}`),
  ...['create', 'delete', 'done', 'list', 'parse', 'quick_add', 'restore', 'snooze', 'update'].map(
    (c) => `reminders_${c}`,
  ),
  ...[
    'list',
    'any',
    'act',
    'act_all',
    'set_urgent',
    'reply',
    'look',
    'delete',
    'restore',
    'picture',
  ].map((c) => `findings_${c}`),
  'share_copy_with_text',
  ...['add', 'show', 'copy', 'settle', 'ask'].map((c) => `note_secret_${c}`),
  'backups_replace',
  'finding_retake',
  'finding_return',
  'zoom_look',
  'testing_get',
  'testing_start',
  'testing_finish',
  'testing_close',
  ...['list', 'create', 'rename', 'delete'].map((c) => `projects_${c}`),
  'finding_capture',
  'finding_capture_recording',
  'finding_card_open',
  'finding_add_picture',
  'search',
  'spaces_set_shown',
  'checkin_templates_list',
  ...['discard', 'overview', 'render', 'save', 'start', 'update_draft'].map((c) => `checkins_${c}`),
];
const DOCS = ['create', 'delete', 'list', 'read', 'rename', 'restore', 'save'].map(
  (c) => `docs_${c}`,
);
const DOC_EXPORT = ['copy_rich_text', 'export_markdown', 'export_pdf', 'reader_print'];
const SETTINGS = [
  'agent_activity_list',
  'agent_activity_undo',
  'agent_approval_approve',
  'agent_approval_deny',
  'agent_approvals_list',
  'agent_create',
  'agent_forget',
  'agent_set_tools',
  'agent_revoke',
  'agent_rotate',
  'agent_set_spaces',
  'agents_enabled',
  'agents_helper_path',
  'agents_list',
  'agents_news',
  'agents_news_seen',
  'agents_set_enabled',
  'app_about',
  'app_last_stop',
  'app_restart',
  'appearance_set',
  'archive_export',
  'archive_import_apply',
  'archive_import_cancel',
  'archive_import_preview',
  'backups_create',
  'backups_list',
  'backups_restore',
  'trash_list',
  'trash_restore',
  'trash_delete_now',
  'capture_auto_copy_get',
  'capture_auto_copy_set',
  'checkin_templates_create',
  'checkin_templates_delete',
  'checkin_templates_list',
  'checkin_templates_update',
  'copy_text',
  'todo_time_reminder_get',
  'todo_time_reminder_set',
  'secret_notice_get',
  'secret_notice_set',
  'secret_ask_get',
  'secret_ask_set',
  'updater_check',
  'updater_install',
  'updater_set',
  'updater_skip',
  'updater_state',
  'capture_shortcut_set',
  'capture_shortcut_state',
  'new_note_shortcut_set',
  'new_note_shortcut_state',
  'finding_shortcut_set',
  'finding_shortcut_state',
  'findings_bytes',
  'docs_folder_apply',
  'docs_folder_cancel',
  'docs_folder_preview',
  'docs_folder_reset',
  'docs_folder_state',
  'island_alerts_get',
  'island_alerts_set',
  'island_status_get',
  'island_status_set',
  'island_mascot_get',
  'island_mascot_set',
  'island_mascot_preview',
  'notch_background_get',
  'notch_background_set',
  'notch_style_get',
  'notch_style_set',
  'notch_hover_get',
  'notch_hover_set',
  'notch_swipe_get',
  'notch_swipe_set',
  'island_modules_get',
  'island_modules_set',
  'login_set',
  'login_state',
  'onboarding_done',
  'onboarding_finish',
  'panel_mode_get',
  'panel_mode_set',
  'shortcut_set',
  'shortcut_state',
  'calendar_state',
  'calendar_enabled_set',
  'music_get',
  'music_set',
  'usage_enabled_get',
  'usage_enabled_set',
  'usage_budgets_get',
  'usage_budgets_set',
  'usage_summary',
  'usage_sessions',
  'usage_status',
  'usage_rescan',
  'usage_sources_get',
  'usage_sources_set',
  'usage_source_pick',
  'usage_sources_detect',
  'usage_claude_link_get',
  'usage_claude_link_set',
  'prayer_get',
  'prayer_set',
  'prayer_places',
  'prayer_update',
  'prayer_retry',
  'prayer_pause',
  'prayer_ramadan',
];
const SHARE = [
  'shares_list',
  'share_create',
  'share_findings_offer',
  'share_findings_create',
  'share_set_answers',
  'share_set_writing',
  'share_update',
  'share_extend',
  'share_bundle_offer',
  'share_list_offer',
  'share_preview',
  'share_revoke',
  'share_copy_link',
  'share_copy_link_text',
  'share_qr',
  'shares_enabled',
];
const PANEL = [
  ...DATA,
  ...DOCS,
  ...SHARE,
  'appearance_get',
  'capture_text',
  'copy_text',
  'editor_open',
  'open_link',
  'open_screen_recording_settings',
  'paste_plain',
  'perf_report_visible',
  'reader_open',
  'settings_open',
  'island_show',
];
const EVENTS = ['core:event:allow-listen', 'core:event:allow-unlisten'];

/** What each window's page calls, and the plain permissions of the window itself. */
const EXPECTED: Record<string, { commands: string[]; core: string[] }> = {
  main: {
    commands: [
      ...SETTINGS,
      'appearance_get',
      'spaces_list',
      'spaces_update',
      'shares_list',
      'share_update',
      'share_extend',
      'share_set_auto_sync',
      'share_set_answers',
      'share_set_writing',
      'share_revoke',
      'share_copy_link',
      'share_copy_link_text',
      'share_qr',
      'shares_enabled',
      'shares_set_enabled',
    ],
    core: EVENTS,
  },
  notch: {
    commands: [
      ...PANEL,
      'island_finished',
      'island_ready',
      'notch_layout',
      'notch_set_state',
      'notch_set_body',
      'notch_glass_get',
      'notch_glass_shape',
      'notch_float_to',
      'now_list',
      'island_status_get',
      'island_mascot_get',
      'island_mascot_quiet',
      'island_activity',
      'notch_hover_get',
      'notch_swipe_get',
      'island_modules_get',
      'calendar_state',
      'calendar_next',
      'calendar_join',
      'usage_enabled_get',
      'usage_enabled_set',
      'usage_budgets_get',
      'usage_summary',
      'usage_sessions',
      'usage_status',
      'record_now',
      'record_end',
      'timer_get',
      'timer_act',
      // Prayer times: read, another try, and the answer to a question. What is chosen is chosen in Settings.
      'prayer_get',
      'prayer_retry',
      'prayer_mark',
      'prayer_later',
      'prayer_ramadan',
      'music_get',
      'music_art',
      'music_act',
      // The update in the notch (D-141): read, install, skip, the answer to the daily check.
      'updater_state',
      'updater_set',
      'updater_install',
      'updater_skip',
      'updater_seen',
      'app_restart',
      // The mirror (D-170): only the notch has one.
      'camera_access',
      'camera_ask',
      'open_camera_settings',
    ],
    core: EVENTS,
  },
  sticky: {
    commands: [
      ...PANEL,
      'sticky_hide',
      'sticky_resize',
      'sticky_set_pinned',
      'sticky_set_size',
      'sticky_settle',
      'sticky_show',
      'sticky_state',
    ],
    core: [...EVENTS, 'core:window:allow-start-dragging'],
  },
  'editor-*': {
    commands: [
      ...DOC_EXPORT,
      ...SHARE,
      'appearance_get',
      'copy_text',
      'docs_read',
      'docs_rename',
      'docs_save',
      'open_link',
      'paste_plain',
      'reader_open',
    ],
    core: [...EVENTS, 'core:window:allow-destroy', 'core:window:allow-set-title'],
  },
  'note-*': {
    commands: [
      'appearance_get',
      'copy_text',
      'note_window_new',
      'note_window_set_on_top',
      'notes_get',
      'notes_put_away',
      'notes_set_color',
      'notes_set_private',
      'notes_update',
      ...['add', 'show', 'copy', 'settle', 'ask'].map((c) => `note_secret_${c}`),
      'backups_replace',
      'share_update',
      'open_link',
      'paste_plain',
    ],
    core: [...EVENTS, 'core:window:allow-set-title', 'core:window:allow-start-dragging'],
  },
  'finding-*': {
    commands: [
      'appearance_get',
      'findings_get',
      'findings_reply',
      'findings_save',
      'findings_discard',
      'findings_picture',
      'finding_picture_add',
      'finding_picture_take',
      'finding_recording_take',
      'findings_recording',
      'findings_cut_recording',
      'findings_remove_recording',
      'share_uncovered',
      'share_update_finding',
      'finding_card_room',
      'finding_card_close',
      'zoom_look',
      'finding_browser_page',
      'testing_get',
      'open_automation_settings',
      'projects_list',
      'projects_create',
      'spaces_list',
      'open_screen_recording_settings',
    ],
    core: [...EVENTS, 'core:window:allow-start-dragging'],
  },
  // Choosing what is recorded, and the bar beside it (D-214).
  'record-*': {
    commands: [
      'appearance_get',
      ...['start', 'here', 'choose', 'now', 'end'].map((c) => `record_${c}`),
    ],
    core: EVENTS,
  },
  // The hint about the keys 1 and 2 (D-215).
  taking: { commands: ['appearance_get', 'taking_now'], core: EVENTS },
  // The viewer (D-203): what it was opened with, and nothing by its id.
  'zoom-*': {
    commands: ['appearance_get', 'zoom_shown', 'zoom_picture', 'zoom_draw', 'zoom_close'],
    core: [],
  },
  'reader-*': {
    commands: [
      ...DOC_EXPORT,
      'appearance_get',
      'copy_text',
      'docs_read',
      'docs_save',
      'editor_open',
      'open_link',
    ],
    core: [...EVENTS, 'core:window:allow-destroy', 'core:window:allow-set-title'],
  },
};

describe('permissions of the windows', () => {
  it('registers exactly the commands the app handles', () => {
    expect(manifestCommands()).toEqual(handlerCommands());
  });

  it('gives each window exactly the commands its page needs', () => {
    for (const capability of capabilities()) {
      const [window] = capability.windows;
      expect(capability.windows, capability.identifier).toHaveLength(1);
      const expected = EXPECTED[window ?? ''];
      expect(expected, `no expectation for the window ${window}`).toBeDefined();
      const { commands, core } = resolve(capability);
      expect(commands, `${window}: commands`).toEqual([...(expected?.commands ?? [])].sort());
      expect(core, `${window}: plain permissions`).toEqual([...(expected?.core ?? [])].sort());
    }
  });

  it('has a capability for every window and no other', () => {
    const windows = capabilities().flatMap((capability) => capability.windows);
    expect(windows.sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it('never uses a wildcard for every window or webview', () => {
    for (const capability of capabilities()) {
      expect(capability.windows).not.toContain('*');
      expect(capability.webviews ?? []).not.toContain('*');
    }
  });

  it('hands every command to some window, and only commands that exist', () => {
    const all = new Set(manifestCommands());
    const given = new Set(capabilities().flatMap((capability) => resolve(capability).commands));
    expect([...given].filter((command) => !all.has(command))).toEqual([]);
    expect([...all].filter((command) => !given.has(command))).toEqual([]);
  });

  it('keeps the expectations themselves free of duplicates', () => {
    for (const [window, { commands }] of Object.entries(EXPECTED)) {
      expect(new Set(commands).size, window).toBe(commands.length);
    }
  });
});
