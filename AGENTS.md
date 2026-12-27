# AGENTS.md

Canonical instructions for any AI agent or human contributor working in this repository.
`CLAUDE.md` imports this file; keep project rules here, not there.

## Project

**Pewit** (named after the lapwing, a small bird; see D-008) is a lightweight macOS
companion that lives in the notch (or as a floating sticky panel on Macs without one).
It holds todos, notes, markdown docs, a screen text/QR reader and reminders, grouped by
**Spaces** (user-defined contexts such as "Office", "Lunasin", "Personal").

- Audience: the author first, later developers and non-developers (open source or paid).
- Principles: seamless, light, local-first, private by default, keyboard-first, accessible.
- Status: see the latest entry in `docs/WORKLOG.md` and the phase checklist in `docs/IMPLEMENTATION_PLAN.md`.

## Docs map

| File                          | Read it when                                                        |
| ----------------------------- | ------------------------------------------------------------------- |
| `docs/PRODUCT.md`             | You need scope, user stories, acceptance criteria, non-goals        |
| `docs/ARCHITECTURE.md`        | You touch structure, IPC, storage, native code                      |
| `DESIGN.md`                   | You touch any UI, copy, motion or color                             |
| `docs/IMPLEMENTATION_PLAN.md` | You pick up work; it holds phases, tasks and exit criteria          |
| `docs/ROADMAP.md`             | You add an idea or decide what comes after the current phase        |
| `docs/UX_REVIEW.md`           | You change a journey, or run the review at the end of a beta        |
| `docs/SECURITY.md`            | You touch permissions, files, rendering, release or dependencies    |
| `docs/TESTING.md`             | You add a feature or fix a bug                                      |
| `docs/DECISIONS.md`           | You want to change something already decided                        |
| `docs/WORKLOG.md`             | You want to know what was done lately, or you finish a session      |
| `docs/KNOWN_ISSUES.md`        | You find a problem you will not fix now, or pick what to fix        |
| `docs/ENGINEERING.md`         | You need the detailed standards behind the rules below              |
| `docs/RELEASING.md`           | You cut a release or change a version number                        |
| `docs/MCP.md`                 | You touch the AI agent (MCP) server, its tools, tokens or limits    |
| `docs/ISLAND.md`              | You touch the notch island, its motion, modules or AI usage         |
| `docs/FINDINGS.md`            | You touch findings: capture card, pictures, their links and answers |
| `docs/PRAYER_TIMES.md`        | You touch prayer times: their source, storage, rules and reminders  |
| `docs/DEVELOPMENT.md`         | You run, test or build the app from source                          |

## Stack

- Shell: **Tauri v2** (Rust core, system WebView). Not Electron.
- UI: **React 19 + TypeScript (strict) + Vite**, Tailwind CSS v4 with design tokens, Radix primitives, Lucide icons.
- State: Zustand for UI state; data comes from Rust through typed IPC (`tauri-specta` bindings).
- Storage: SQLite via `rusqlite` in Rust (app data dir). Docs are plain `.md` files on disk.
- Native macOS: `tauri-nspanel` for the notch/sticky panels, a small Swift bridge (`swift-rs`) for Vision OCR/QR.
- Editor: CodeMirror 6 (markdown). Rendering: `markdown-it` + DOMPurify.
- Design: "Paper & Ink", two themes (Paper light, Ink dark), system fonts only (SF Pro, New York via `ui-serif`, SF Mono). See `DESIGN.md`.
- Package manager: **pnpm**. Node 22+ LTS for tooling. Rust stable.

## Repository layout (target)

```
apps/desktop/
  src/                 React UI
    app/               windows: notch, sticky, settings, onboarding
    features/          spaces, todos, notes, docs, capture, reminders
    components/ui/     design-system primitives (only place raw styles live)
    lib/               ipc bindings, i18n, utils
    styles/tokens.css  design tokens (generated from DESIGN.md values)
  src-tauri/
    src/
      commands/        IPC command handlers (thin)
      domain/          business logic, pure and unit-tested
      store/           SQLite repositories + migrations
      native/          macOS panel, notch geometry, Swift bridge
      scheduler/       reminder engine
    swift/             Swift package for Vision OCR/QR
docs/
```

## Commands (available after Phase 0)

```
pnpm install
pnpm dev               # run the app with hot reload
pnpm check             # typecheck + lint + format check (TS) and cargo clippy + fmt check
pnpm test              # vitest (UI/domain) + cargo test (Rust)
pnpm build             # production .app / .dmg
```

## Rules

1. **Local-first, no network.** The only network requests are the opt-in update check (D-061),
   the share links a person makes (D-078) and prayer times once a city is picked (D-168), all from Rust. Adding another (sync) needs an entry in `docs/DECISIONS.md` first.
2. **No telemetry or analytics**, ever, without explicit opt-in and a decision entry.
3. **Least privilege.** Tauri capabilities list only what a window needs. macOS permissions
   (Screen Recording, Notifications) are requested at the moment of first use, never at launch.
4. **Never render untrusted HTML.** Markdown output always goes through DOMPurify.
5. **Design tokens only.** No raw hex, px font sizes or ad-hoc shadows in feature code; use
   tokens from `DESIGN.md` / `tokens.css`.
6. **i18n from day one.** Every user-facing string goes through the i18n layer (EN + ID).
7. **Accessible by default.** Every action reachable by keyboard; every control has a label;
   respect Reduce Motion and Increase Contrast.
8. **Performance budget** (see `docs/PRODUCT.md`) is a requirement, not a goal. Check it on PRs
   that touch startup, panels or lists.
9. **Thin commands, pure domain.** IPC handlers validate input and call `domain/`. No SQL in
   commands, no business logic in React components.
10. **Errors are values.** No `unwrap()`/`expect()` on user-reachable paths in Rust; return
    typed errors that map to friendly, translated messages in the UI.
11. **Dependencies need a reason.** Prefer the platform and existing deps. Note why in the PR.
12. **Migrations are append-only.** Never edit a shipped migration; add a new one.
13. **Follow `docs/ENGINEERING.md`** (standards, review checklist, release rules).
14. **Keep the record.** Every decision goes in `docs/DECISIONS.md` (new D-number, with why and
    alternatives) and every working session or meaningful change gets an entry in
    `docs/WORKLOG.md`. Update the affected docs (`PRODUCT`, `ARCHITECTURE`, `DESIGN`, plan
    checkboxes) in the same change as the code, never later.

## Git and PRs

- Conventional Commits in English: `feat(todos): add quick capture`, `fix(notch): ...`.
- Branch per task: `feat/<scope>-<short-name>`, `fix/...`, `docs/...`, `chore/...`.
- PR description in English: what, why, how it was tested, screenshots for UI.
- Do **not** add AI agents or models as contributors or co-authors in commits or PRs.

## Definition of done

- Meets the acceptance criteria of its task in `docs/IMPLEMENTATION_PLAN.md`.
- `pnpm check` and `pnpm test` pass; new logic has tests (see `docs/TESTING.md`).
- Works in light and dark, with keyboard only, and with Reduce Motion on.
- Strings translated (EN + ID). Docs updated if behavior or structure changed.
