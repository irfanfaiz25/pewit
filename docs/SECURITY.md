# Security and privacy

## Promises to users

The long form, with where each thing is stored and how to check it, is [PRIVACY.md](PRIVACY.md).

1. Your data stays on your Mac. The only network request is the update check (D-061): a GET of a small JSON file, only when you ask or switch the daily check on, made from Rust (the web views cannot reach the network), and the update is verified against Pewit's own key before it is installed.
2. No telemetry, analytics or crash upload. If Pewit crashes it writes a report to a folder on your Mac (shown in About); it is never sent, and you decide whether to share it.
3. Screen captures for OCR/QR are processed on-device and deleted immediately.
4. Docs are plain files you own; export everything at any time.

## Threat model (MVP)

| Threat                                                                | Mitigation                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Malicious markdown/HTML in a doc (XSS in the WebView)                 | `markdown-it` with raw HTML off, then DOMPurify (`features/docs/render/sanitize.ts`, 40 attack cases tested); strict CSP; the only `dangerouslySetInnerHTML` is in `RenderedMarkdown.tsx`                                                                          |
| WebView gaining wide system access                                    | Tauri capabilities per window, minimal allowlist, and per window only the commands of Pewit its page needs (D-046); no shell plugin; FS access only via Rust commands scoped to app data + docs root                                                               |
| Path traversal via doc names / import files                           | Slugify names; resolve and verify every path stays under docs root; reject symlinks out of root (`store/docfiles.rs`, tested)                                                                                                                                      |
| Corrupt or hostile import file                                        | Schema validation, size limits, dry-run summary before writing; import inside a transaction                                                                                                                                                                        |
| Data loss (crash, force quit, bad migration)                          | SQLite WAL + transactions; atomic file writes; backup before migrations; daily backups                                                                                                                                                                             |
| Leaking screen content                                                | Temp captures in app-private dir, deleted in a `finally` path; result kept only if saved                                                                                                                                                                           |
| Supply chain                                                          | Lockfiles committed; weekly `cargo deny` (advisories, licenses, sources) + `pnpm audit` + license check of the shipped JavaScript (`audit.yml`); few, well-known deps; Dependabot                                                                                  |
| Tampered updates                                                      | Tauri updater with signature verification; HTTPS only; signing key never in the repo                                                                                                                                                                               |
| Share links (D-078): the server or its storage is breached            | The server holds only AES-256-GCM ciphertext and the SHA-256 of a delete token; the key is in the link's fragment and never reaches it; objects expire in at most 31 days                                                                                          |
| Share links: a link is guessed                                        | Ids are 16 random bytes (128 bits) and the content needs the 256-bit key as well; creation is rate limited                                                                                                                                                         |
| Share links: script injected through a shared doc (XSS in the viewer) | Markdown with raw HTML off, then DOMPurify; CSP `default-src 'none'` with only same-origin scripts, styles and connections; no third-party requests; `Referrer-Policy: no-referrer`                                                                                |
| Share links: abuse of the service (storage, spam)                     | 1 MiB limit, 10 creations a minute per IP, expiry in at most 30 days, abuse report link; the service cannot read content, so it is judged by reports and size                                                                                                      |
| Share links: a token or key leaks into logs                           | The Worker never logs bodies, tokens or the fragment (it does not receive it); Pewit never prints a link, key, token or text (the only message is a fixed sentence plus an error that names no content), and a crash report carries none of them (reviewed in 11E) |
| Secrets in the repo                                                   | `.gitignore` for keys/certs; secret scanning in CI; signing via CI secrets                                                                                                                                                                                         |

## Content Security Policy (baseline)

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data:; connect-src ipc: http://ipc.localhost; object-src 'none';
base-uri 'none'; frame-src 'none'; form-action 'none'
```

## The shared page (D-078, D-086)

**Preview before sharing (D-093):** `share_preview` only reads: it builds the payload and returns it to the window that asked; nothing is encrypted, stored or sent. The preview draws it with the shared page's code, which sanitizes with DOMPurify like the page does, on its own DOMPurify instance so the app's sanitizer is unchanged. It is drawn in a shadow root, not an iframe (the CSP keeps `frame-src 'none'`), and every link click inside it is stopped except moves between the docs of a bundle, so a previewed doc can never navigate the app's window.

**Ticking tasks in the reading view (D-092):** the reader window may now save its doc (`docs_save`, nothing else new). It only ever saves the text it read with one character inside a task's brackets changed, and always with the hash it read, so it cannot overwrite an edit made elsewhere. The boxes come out of the sanitizer `disabled`; the page enables those outside quotes after rendering.

**A shared list of todos (D-091):** the list page is built from DOM nodes with `textContent`, never from HTML or markdown, so a todo's title is only ever text. The payload is checked field by field before anything is shown (keys of 16 hex digits and unique, dates and times in their exact shape, 1 to 500 items); anything else is "incomplete". Only titles, due dates, done and starred are sent: notes, steps and ids stay on the Mac.

**Links between the docs of a bundle (D-090):** the sanitizer lets through exactly `?doc=` and one or two digits as an in-page address, and nothing else of that shape (no extra query, no path, no other scheme). The page decides what each one does: a number that names a doc the link carries switches doc in place; any other number becomes plain text. The query holds no secret; the key stays in the `#fragment`, which every address the page writes keeps. The size of what is decrypted is still bounded by the 1 MiB plaintext limit, and a payload with more than 20 docs, or docs not numbered in order, is refused as incomplete.

The page that opens a share link runs under its own policy, set by the Worker:

```
default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self';
base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

No inline script or style, no other host, no frames, no forms. The page makes no request but its own origin (checked in
Chromium and WebKit by `pnpm --filter share test:e2e`). Layers, in order: no raw HTML in markdown, DOMPurify with the
author's `id`, `name` and `style` removed, then only things the page makes itself (ids, classes, handlers, spans from
the highlighter after its output is checked for plain spans with the same text). The key stays in the URL fragment and
is never written into a link the page makes or prints. Tests: a hostile corpus through the whole pipeline
(`test/viewer/security.test.ts`) and in real browsers (`e2e/viewer.spec.ts`). Review of Phase 12 (tables, anchors,
callouts, highlighting, download, print, preferences): no new request, no new policy source, no new storage beyond one
preferences key; the dependency added is `highlight.js` (D-084).

## macOS permissions

| Permission       | When requested                   | Why                       |
| ---------------- | -------------------------------- | ------------------------- |
| Notifications    | First time a reminder is created | Deliver reminders         |
| Screen Recording | First capture                    | OCR/QR on a screen region |
| Login item       | Only if the user enables it      | Launch at login           |

No Accessibility, Full Disk Access, contacts, location, camera or microphone.

## Private API note

Pewit uses Tauri's `macos-private-api` (transparent notch panel) and a `tauri-nspanel` private
selector (see `DECISIONS.md`, D-011). Consequences: no Mac App Store; distribute signed and
notarized with Developer ID, and re-test the panel after every major macOS release.

## Release checklist

- [x] CSP and capabilities reviewed; no unused plugins enabled (D-043; pinned by `lib/security.test.ts`).
- [ ] All file paths validated under allowed roots (tests exist).
- [ ] Sanitizer tests with known XSS payloads pass.
- [x] `cargo deny` and `pnpm audit` clean (or documented exceptions in `deny.toml`, KI-040).
- [ ] Hardened runtime, Developer ID signing, notarization, stapled ticket.
- [ ] Updater public key embedded; private key only in CI secrets.
- [ ] Privacy statement published and matches behavior.
