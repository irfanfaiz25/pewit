# Decisions

Short ADR-style log. Newest last. To change a decision, add a new entry that supersedes it.

## D-001: MVP first, roadmap after release (2026-12-14, accepted)

Ship a small, tested, secure v1.0 of the core features before planning anything beyond it.
**Why:** real usage should drive the roadmap; avoids scope creep.

## D-002: Tauri v2 + React instead of Electron or pure SwiftUI (2026-12-14, accepted, pending Phase 1 spike)

**Why:** the app is always on, so memory and size matter (Electron is too heavy); the author
already knows React/TS, so UI work is fast; native gaps (notch panel, Vision) are covered by
`tauri-nspanel` and a small Swift bridge.
**Revisit if:** the notch spike cannot meet the latency budget or feels non-native; then the
notch layer moves to SwiftUI while keeping the rest.

## D-003: Local-first, no network in the MVP (2026-12-14, accepted)

SQLite for structured data, plain `.md` files for docs. No accounts, no sync.
**Why:** privacy, speed, trust for future non-developer users, nothing to host.

## D-004: Spaces are manual in the MVP (2026-12-14, accepted)

Automatic context detection (git repo, branch, active app) comes after v1.0.
**Why:** manual Spaces work for non-developers too; auto-detection is a power feature to add on top.

## D-005: Design direction "Quiet Glass" with amber accent (2026-12-14, superseded by D-006)

Two options were mocked up: A "Quiet Glass" (graphite and amber) and B "Paper & Ink"
(cream, serif titles, terracotta). B was preferred as more distinctive.

## D-006: Design direction "Paper & Ink", two themes (2026-12-14, accepted)

One design language with two themes: Paper (light) and Ink (dark, warm graphite from A).
Same shapes, type and layout; one clay accent; Space pills and pastel note cards; black notch
strip holding the tabs on its flanks. Theme follows the system, overridable in Settings.
See `DESIGN.md`. **Why:** distinctive and approachable for non-developers while staying calm
enough for daily developer use; one language avoids two products in one app.

## D-007: System fonts only (2026-12-14, accepted)

SF Pro (sans), New York via `ui-serif` (titles), SF Mono (details). No bundled font files.
**Why:** lighter installer, no loading flash, native look, no licensing. macOS-only for now;
a fallback serif is needed if other platforms are ever added.

## D-008: Product name is "Pewit" (2026-12-14, accepted)

Another name for the lapwing, a small bird, so it keeps the "perch" feeling. The codename
"Perch" was dropped because at least 6 Mac apps with that name already exist in Productivity and
Developer Tools, overlapping our features (sticky notes, reminders, notch, shelf). Quick checks
found no Mac or iOS App Store app named Pewit. `pewit.dev`, `.io` and `.co` looked free;
`pewit.com` and `pewit.app` are registered. Bundle ID is `app.pewit.desktop`; the repository is
`pewit`. **Not done yet:** trademark search, domain purchase. **Why now:** renaming after a
signed release would make macOS treat it as a different app.

## Open

- License: MIT (max adoption) vs AGPL/open-core (protects a paid version). Decide before going public.
- Minimum macOS version: proposed 14 Sonoma.
