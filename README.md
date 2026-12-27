# Pewit

> A quiet macOS companion that lives in your notch.

Pewit keeps the small things of your work one shortcut away: todos, notes, markdown docs,
reminders and a reader for text or QR codes on your screen. Everything is grouped into **Spaces**
(for example "Office", "Personal"), and everything stays on your Mac.

It lives in the notch of a MacBook, or as a small sticky note on a Mac without one.

**Status:** beta. It is used daily by its author; expect rough edges and read the
[known issues](docs/KNOWN_ISSUES.md).

## What it does

- **Todos** with quick add that reads dates and times: `call vendor tomorrow 9am`, `rapat jumat depan`.
- **Reminders** that repeat (daily, weekdays, chosen days), snooze, and fire again after a sleep.
- **Notes** and **markdown docs**: plain `.md` files in a folder you choose, with an editor, a reading
  view, PDF export and search across everything.
- **Screen reader:** select a region of the screen to copy its text, or open the QR code it holds.
- **Findings:** select something that is wrong on the screen, draw on it, write one sentence, and keep the list by project,
  with the address of the page it was on.
- **Spaces** to keep each part of your life apart, switched with `⌘1` to `⌘9`.
- Keyboard first (the full list is in Settings, Shortcuts), VoiceOver friendly, English and Indonesian,
  light (Paper) and dark (Ink).
- Daily backups, and export of everything to a folder and back.

## Privacy

Pewit works on your Mac. It uses the network for three things only: the update check, when you ask for it (or switch on the daily
check), shared links, when you share something (encrypted on your Mac first), and prayer times, once you switch them on and pick a city. It has **no accounts, no analytics and
no telemetry**, and a crash report stays in a folder on your Mac. Your data is a SQLite file and
plain `.md` files you can open with any app. Screen Recording permission is asked only when you
first read text from the screen or take a finding. A picture taken to read text is deleted right after; a finding keeps its picture on
your Mac. A browser is asked for the address of its page only after you allow it on the card of a finding.
Details, and how to check it yourself: [docs/PRIVACY.md](docs/PRIVACY.md).

## Install

Requires macOS 14 (Sonoma) or later, Apple silicon.

**With one command** (Terminal):

```sh
curl -fsSL https://raw.githubusercontent.com/irfanfaiz25/pewit/main/scripts/install.sh | bash
```

It downloads the DMG from the [Releases](https://github.com/irfanfaiz25/pewit/releases) page, checks
its SHA-256 (and stops if it differs), copies Pewit to Applications and opens it. Running it again
updates Pewit. Options go after `bash -s --`: `--version 1.0.0-beta.1` for a given version,
`--dir "$HOME/Applications"` for another folder, `--uninstall` to remove the app (your data stays).
Read the [script](scripts/install.sh) first if you like; it is short.

**With Homebrew:**

```sh
brew install --cask irfanfaiz25/pewit/pewit
brew upgrade --cask pewit   # when there is a new version
```

**By hand:**

1. Download `Pewit_<version>_aarch64.dmg` from the Releases page, and check it against the `.sha256`
   file next to it (`shasum -a 256 -c <file>.sha256`).
2. Open the DMG and drag Pewit to Applications.
3. Pewit is **not yet signed with an Apple Developer ID** (D-050), so macOS blocks the first launch of a
   file downloaded in a browser ("Pewit" Not Opened). Open System Settings, Privacy and Security, scroll to the
   message about Pewit and choose **Open Anyway**. (The command and Homebrew do not need this step.)
   Version 1.0.0-beta.1 shows "damaged and can't be opened" instead when downloaded in a browser: use the command or
   Homebrew for it, or install a newer version.

Then press **Control+Option+Space** from any app to open the panel. Esc closes it.

Because the app is unsigned, macOS may ask for the Screen Recording permission again after an update.

## Build it yourself

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): `pnpm install`, then `pnpm dev`. The stack is Tauri v2
(Rust) with React and TypeScript.

## Documentation

- [Product spec](docs/PRODUCT.md), [design system](DESIGN.md), [architecture](docs/ARCHITECTURE.md)
- [Development](docs/DEVELOPMENT.md), [releasing](docs/RELEASING.md), [testing strategy](docs/TESTING.md),
  [engineering standards](docs/ENGINEERING.md), [agent and contributor guide](AGENTS.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md), [worklog](docs/WORKLOG.md),
  [decisions](docs/DECISIONS.md), [known issues](docs/KNOWN_ISSUES.md), [changelog](CHANGELOG.md)
- [Privacy](docs/PRIVACY.md) and [security](docs/SECURITY.md)

## License

The code is licensed under the [Apache License 2.0](LICENSE). The name "Pewit", the logo and the app icon
are not part of that license; see [TRADEMARKS.md](TRADEMARKS.md).
