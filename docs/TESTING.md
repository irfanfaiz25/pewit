# Testing strategy

## Pyramid

| Level            | Tool                                                                                                         | Covers                                                                   | Target                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------ |
| Rust unit        | `cargo test`                                                                                                 | `domain/` rules: dates, recurrence, ordering, export format, path safety | >= 85% lines in `domain/`      |
| Rust integration | `cargo test` + temp SQLite / temp dirs                                                                       | Repositories, migrations, docs files, import/export round-trip           | Every repository and migration |
| UI unit          | Vitest + Testing Library                                                                                     | Components, hooks, keyboard handling, i18n keys present                  | Critical components            |
| E2E              | WebdriverIO + `tauri-driver`, or Playwright against the dev WebView where driver support is missing on macOS | Core user flows                                                          | Flows below                    |
| Manual           | Checklist per release                                                                                        | Notch behavior, permissions, sleep/wake, multi-display                   | Every release                  |

All tests run against temporary databases and folders. Tests never touch the real app data
directory or the real docs folder.

## Core E2E flows

1. First run: onboarding -> create Space -> add todo -> complete -> undo.
2. Quick add with natural date (EN and ID) -> appears in Today/Upcoming correctly.
3. Note -> promote to doc -> edit -> file exists on disk with the same content.
4. External edit of a doc while open -> conflict prompt -> no data loss.
5. Reminder fires -> click opens item -> snooze -> fires again.
6. Export all -> wipe -> import -> identical data.

## Manual checklist (native behavior)

- [ ] Notch panel over a full-screen app, on every Desktop/Space.
- [ ] Collapsed notch panel does not block menu bar items.
- [ ] External monitor without notch falls back to sticky.
- [ ] Sleep 10 min with a reminder due in 5 -> fires on wake as missed.
- [ ] Time zone change -> reminders keep wall-clock time.
- [ ] Screen Recording denied -> clear message + button to System Settings.
- [ ] Light/dark switch while open; Reduce Motion; Increase Contrast; VoiceOver pass.

## Bugs

Every bug fix starts with a failing test at the lowest level that can show it.
