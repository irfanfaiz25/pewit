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

## Notch panel manual checklist (Phase 1 onward)

Run with `pnpm dev` or the built app, on a Mac with a notch, then repeat on an external display.

- [ ] Collapsed: the panel is invisible on the notch and the menu bar items next to it still click.
- [ ] Hover the notch: the strip opens; move away: it closes after a short delay.
- [ ] Hover works while another app is in front (Pewit inactive).
- [ ] The first click opens the panel (no extra click needed); `Esc` and a click elsewhere close it.
- [ ] After `Esc` with the pointer still on the notch, the panel stays closed until the pointer leaves and returns.
- [ ] Open and close are smooth (no jump or flash at the start or the end of the animation).
- [ ] The top corners flow into the menu bar (concave) in peek and expanded, in Paper and Ink.
- [ ] Over a full-screen app and on another Desktop (Mission Control) the panel still appears.
- [ ] Sleep and wake, lid close and open, and changing the display resolution keep the panel on the notch.
- [ ] Idle memory and CPU (Activity Monitor, including the WebKit helper processes) are noted in the PR.
