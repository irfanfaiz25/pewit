# Privacy

Pewit is made to keep what you write on your own Mac. This page says exactly what it stores, what
it can reach, and how you can check it yourself. It is the long form of the promises in
[SECURITY.md](SECURITY.md).

## The short version

- Everything stays on your Mac. The app has **no account, no analytics, no telemetry** and no
  crash upload.
- The app makes **one kind of network request**: the update check described below, only when you ask for it or switch the daily check on. Nothing else, and nothing about you is sent.
- It asks for **Screen Recording** only the first time you read text from the screen, and
  **Notifications** only for reminders.
- Your docs are plain `.md` files in a folder you can open with any app.

## What Pewit stores, and where

| What                                      | Where                                                                                  |
| ----------------------------------------- | -------------------------------------------------------------------------------------- |
| Spaces, todos, notes, reminders, settings | One SQLite file in `~/Library/Application Support/app.pewit.desktop/`                  |
| Daily backups (the last 7)                | `backups/` in the same folder                                                          |
| Crash reports (only if Pewit crashes)     | `logs/` in the same folder, the newest 10; shown in Settings, About; never sent        |
| Docs                                      | `~/Documents/Pewit/` by default, or the folder you choose in Settings                  |
| Web view caches                           | `~/Library/WebKit/app.pewit.desktop` and `~/Library/Caches/app.pewit.desktop` (system) |
| A picture of the screen area you select   | A temporary file made only to read it, deleted at once, whatever happens next          |

What you export (Settings, Data) goes where you choose.

## What can leave your Mac

**Nothing is sent by Pewit.** Things that look like contact with the outside, and are not:

- **Open link.** When a QR code or a text holds a web link and you press "Open link", Pewit asks macOS to
  open it in your default browser. The browser then connects, not Pewit. Only `http` and `https`
  links can be opened.
- **Copying.** With "Copy what is read" on, the text of a scan is put on the clipboard. Other apps
  (a clipboard manager, for example) can see the clipboard. Turn the setting off if that matters to
  you.
- **Reminders** are notifications made on your Mac by macOS.
- **Launch at login** is off until you turn it on.

## Permissions

| Permission       | When it is asked                   | Why                                                                            |
| ---------------- | ---------------------------------- | ------------------------------------------------------------------------------ |
| Screen Recording | The first time you read the screen | To read text or a QR code in the area you select. Nothing is recorded or kept. |
| Notifications    | The first time you add a reminder  | To show the reminder when it is due                                            |
| Login item       | Only if you turn it on in Settings | To start Pewit when you log in                                                 |

Pewit does not ask for Accessibility, Full Disk Access, contacts, location, camera or microphone.

## Installing and updating

The app itself does not update itself yet. The install command (`scripts/install.sh`) and Homebrew
download from GitHub Releases, and so GitHub sees that download like any other. Each download is
checked against its SHA-256 before it is installed.

**The update check is the only network request Pewit makes** (D-061). It is a plain GET of one small
file from GitHub Releases that names the latest version, with no data about you or your Mac in it
(GitHub sees your IP address and the app's user agent, like any download). It happens only when you
press "Check for updates" in Settings, About, or after you switch on "Check once a day" (off by
default). Nothing is installed without your click, and the download is checked against Pewit's own
signing key before it is used. A build without that key makes no request at all.

## Check it yourself

- **Read the code.** It is open source. There is no HTTP client in the app (`cargo tree` shows none), and
  its content policy only allows its own local files (`src-tauri/tauri.conf.json`; the tests in
  `apps/desktop/src/lib/security.test.ts` keep it that way).
- **Watch the network.** A tool such as Little Snitch, or `sudo lsof -i -a -p $(pgrep -x pewit)`,
  should show no connection from Pewit.
- **Look at your data.** The database and the backups are ordinary SQLite files; the docs are text files.

## Deleting your data

Quit Pewit, then remove `~/Library/Application Support/app.pewit.desktop` and, if you want, your docs
folder (`~/Documents/Pewit` by default). With Homebrew, `brew uninstall --zap --cask pewit` removes
the app data and caches (not your docs folder). The install command's `--uninstall` removes the app
and leaves your data.

## Questions

Open an issue in the [repository](https://github.com/irfanfaiz25/pewit/issues). Please do not put
private data in an issue.
