# Developing Pewit

How to run, test and build Pewit from source. The user-facing overview is in the [README](../README.md).

Requirements: macOS 14 or later (a notch Mac to see the notch; other Macs get a floating pill),
Xcode Command Line Tools (`xcode-select --install`), Rust (`rustup`, stable), Node 22 or later and
pnpm 11 (`corepack enable` or `npm i -g pnpm`).

```sh
git clone https://github.com/irfanfaiz25/pewit.git && cd pewit
pnpm install
pnpm dev          # runs the app with hot reload (the first build takes a minute or two)
                  # a development build shares links through share-dev.pewit.my.id, never the real service
```

Keyboard: **Control+Option+Space** opens and closes the panel from any app (the notch, or the sticky
note on a Mac without a notch). Esc closes it.

What to try, with the app running:

1. Move the pointer onto the notch at the top center of the screen: a strip slides out
   (hover peek).
2. Click it: the panel opens. Press `Esc` or click anywhere else to close it.
3. Type a todo in the bar at the bottom (try `call vendor tomorrow 9am`) and press Enter. Data is
   stored in a local SQLite file; a debug build (`pnpm dev`) uses its own folder, `app.pewit.desktop.dev` beside the real one (D-080), so it never touches the installed app's data; `PEWIT_DATA_DIR=<folder>` (debug builds) picks another folder.
4. Settings: the sticky or notch panel has a Settings button (or use the menu bar icon, Open the Pewit window).
   Switch Look (System, Paper, Ink) and Language (English, Indonesia) there.

The sticky note (a floating panel you can drag, resize and pin) is shown automatically on a Mac without
a notch. To see it on a notch Mac, run a development build with `PEWIT_FORCE_NO_NOTCH=1 pnpm dev`.

Tests and checks:

```sh
pnpm check        # types, lint, formatting, cargo fmt, clippy
pnpm test         # Vitest (UI) and cargo test (Rust)
pnpm format       # fix formatting
pnpm --filter desktop build:mcp   # the pewit-mcp helper for AI agents (tauri build runs it too; D-095)
```

Build an app you can double click:

```sh
pnpm --filter desktop tauri build --bundles app
open apps/desktop/src-tauri/target/release/bundle/macos/Pewit.app
```

The build is unsigned and meant for your own Mac. A copy downloaded from elsewhere is blocked by
Gatekeeper: right click the app and choose Open the first time.

Release builds and versions: [RELEASING.md](RELEASING.md).

Reading text or a QR code from the screen (the scan button in the open panel) needs the **Screen
Recording** permission. **Which app needs it depends on how you start Pewit:**

| You start Pewit with                 | Allow this app in System Settings, Privacy and Security, Screen & System Audio Recording                    |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `pnpm dev` in a terminal             | the **terminal app** (iTerm, Terminal, ...). Pewit is its child, so Pewit itself never appears in the list. |
| `Pewit.app` (double click or `open`) | **Pewit**                                                                                                   |

Steps: turn the switch on, choose "Quit & Reopen" when macOS asks (or quit the app yourself and open
it again), then click the scan button again. macOS only reads the permission when an app starts.

If Pewit is missing from the list (for example you removed it): open `Pewit.app` and click scan once,
macOS adds it and asks again. If it still does not appear, press `+` in the list and add
`Pewit.app` (Cmd+Shift+G pastes a path), or reset it and retry:
`tccutil reset ScreenCapture app.pewit.desktop`. A rebuilt unsigned `Pewit.app` can look like a new
app to macOS, so you may have to allow it again after each build (KI-026); a signed release does not.

Troubleshooting:

- **"Found another Vite dev process" / "A Pewit dev server is already running (PID ...)" / port 1420
  is busy**: a dev server from an earlier `pnpm dev` is still running. `pnpm dev` starts Vite
  through `apps/desktop/scripts/dev-web.mjs`, which stops leftovers whose owner is gone, and both
  the dev server and the debug app now exit by themselves when `tauri dev` dies (even when it is
  killed hard or the terminal is closed). If you still get the message, another `pnpm dev` is
  alive in some terminal tab: stop it there with Ctrl+C, or `kill <PID>`. "Port 1420 is used by
  another program" means something else holds the port: `lsof -nP -iTCP:1420 -sTCP:LISTEN`.
  Leftover app processes: `pkill -x pewit`.
- The app does not show a window when started from a script: run `open <path to Pewit.app>` again.

Manual native checklist (what CI cannot test) is in `docs/TESTING.md`. Known gaps are in
`docs/KNOWN_ISSUES.md`.
