# Roadmap

What Pewit is going to do, and in what order. This page changes as needs and ideas change; the
detailed tasks of the work that is next live in [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md).

## How this page works

- **Columns.** **Now** is the current beta, **Next** is up to 1.0, **Later** is after 1.0, **Ideas** is
  everything not decided. Every new idea starts in Ideas.
- **Cards.** Each item has an ID (`R-001`), the problem it solves, for whom, the proposal, a size
  (S under a day, M a few days, L a week or more), a confidence, a status and links (decisions `D-`,
  known issues `KI-`, GitHub issues `#`).
- **Priority** is `impact × confidence ÷ effort`, each from 1 to 3 (impact: how often and how much it
  helps; confidence: how sure we are it is the right fix; effort: S 1, M 2, L 3). The score orders a
  column; it does not decide alone.
- **Moving a card** between columns needs one sentence of why, in the card. A card enters the
  implementation plan as tasks with acceptance criteria only when it is next.
- **Review** every two weeks and after each release, using the beta findings
  ([`UX_REVIEW.md`](UX_REVIEW.md)) and the GitHub issues (`bug`, `ux`, `idea`).
- **Done** cards move to the bottom with the release that shipped them.

## Now: the beta (`1.0.0-beta.3` to `beta.5`)

| ID    | Problem                                                                | Proposal                                                                                          | Size | I×C÷E | Status        | Links      |
| ----- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---- | ----- | ------------- | ---------- |
| R-001 | Clicking a reminder notification does not open the item                | A notification delegate that opens the panel on the item                                          | M    | 3×2÷2 | Planned       | KI-039, 9A |
| R-002 | A todo with a time ("tomorrow 9am") does not remind you                | The time makes a reminder (bell in the preview, a setting to turn off)                            | M    | 3×3÷2 | Done (9A)     | 9A         |
| R-003 | Overdue todos pile up; no quick "move to tomorrow"                     | Row action and shortcut, and a morning "move N overdue to today"                                  | S    | 3×3÷1 | Done (9A)     | 9A         |
| R-004 | The peek strip covers menu bar items beside the notch                  | Slimmer peek, or peek only by shortcut (setting)                                                  | M    | 2×2÷2 | Partly (9A)   | KI-002, 9A |
| R-005 | The sticky panel shows at every start, even when you hid it            | Remember its visibility; in "Both" the shortcut follows the last panel                            | S    | 2×3÷1 | Done (9A)     | KI-034, 9A |
| R-006 | A daily standup (yesterday, today, blockers) is written by hand        | **Check-in**: scheduled, built from your todos, editable, Copy                                    | L    | 3×3÷3 | Done (beta.4) | 9B         |
| R-007 | Updating means the terminal or a new download                          | In-app updater with its own key, opt-in, stable and beta channels                                 | M    | 3×3÷2 | Done (beta.7) | 9C, D-061  |
| R-017 | The first beta feedback (16 items): window bugs, managing tasks, notes | Phase 10: smart paste, steps, note colours and editor, pop-out notes, repeat series, notch island | L    | 3×3÷3 | Done (beta.6) | 10, D-062  |

## Next: up to 1.0

| ID    | Problem                                                                                     | Proposal                                                                                 | Size | I×C÷E | Status  | Links                    |
| ----- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---- | ----- | ------- | ------------------------ |
| R-008 | macOS warns on first open; Screen Recording may be asked after updates                      | Developer ID signing and notarization (Apple account)                                    | M    | 3×3÷2 | Planned | D-056, 9E                |
| R-009 | The README does not show what Pewit looks like                                              | Screenshots and a short GIF of the notch, the scan and a check-in                        | S    | 2×3÷1 | Planned | 9D                       |
| R-010 | The name and domain are not secured                                                         | Trademark search, buy the domain                                                         | S    | 2×3÷1 | Planned | KI-017, 9D               |
| R-031 | Checks, releases and the update feed wait for GitHub's macOS machines                       | Fewer and shorter macOS jobs, with the same checks (tasks in the plan)                   | M    | 3×3÷2 | Built   | D-145                    |
| R-032 | The notch's banners leave no room for the list, and the dock hides its names (U-023, U-024) | One layout and one language of ticks for the whole notch                                 | L    | 3×3÷3 | Built   | D-148                    |
| R-033 | Test findings go to developers in a slide deck, and nobody is told what was fixed           | Findings: picture and one sentence, one link, "fixed" from the developer, check again    | L    | 3×3÷3 | beta.18 | Phase 19, D-155          |
| R-034 | The open panel is a flat black block that ends abruptly                                     | The panel fades from the notch into dark glass; solid black stays a choice               | M    | 2×2÷2 | beta.19 | Phase 20, D-167          |
| R-035 | Prayer times need another app or a web page                                                 | Official times of the city, stored on the Mac, in a tab, on Home and as a quiet reminder | M    | 3×3÷2 | beta.19 | Phase 20, D-168          |
| R-036 | A look at yourself before a meeting needs Photo Booth or the call itself                    | A mirror in the notch, one click, also beside Join                                       | M    | 2×2÷2 | beta.19 | Phase 20, D-170          |
| R-037 | A developer who cannot repeat a finding has to ask in a chat                                | Ask or say "intended" on the page; the tester replies in Pewit                           | L    | 3×3÷3 | beta.21 | Phase 21, D-179          |
| R-038 | One picture does not show the steps to a problem                                            | Up to six pictures; numbers and text on them                                             | L    | 3×2÷3 | beta.21 | Phase 21, D-176          |
| R-039 | What cannot wait looks like everything else, and the state is typed by hand into a chat     | "Urgent", a summary to paste, a testing session                                          | M    | 3×3÷2 | beta.21 | Phase 21, D-175          |
| R-040 | A prayer's time can end unnoticed, or fall inside a meeting                                 | A question before it ends; a word before the meeting                                     | M    | 3×3÷2 | beta.21 | Phase 21, D-177, D-178   |
| R-041 | A crash leaves the person looking for files in a hidden folder                              | Pewit notices it and offers the report to copy                                           | S    | 3×3÷1 | beta.21 | Phase 21, KI-062         |
| R-042 | An AI agent gets findings only by copy and paste                                            | MCP tools: read findings, mark "ready to check"; never "done"                            | M    | 3×2÷2 | Planned | Phase 22, D-202          |
| R-043 | In Ramadan imsak and Maghrib matter most, and on Friday Dzuhur is Jumat                     | A countdown to both in Ramadan; "Jumat" on Fridays                                       | M    | 2×2÷2 | Planned | Phase 22, D-205          |
| R-044 | Writing code and lists in notes and docs fights the person                                  | Blocks and keys as in Notion, on plain Markdown                                          | L    | 3×3÷3 | beta.21 | Phase 21, D-180          |
| R-045 | An open note and long song titles have no room                                              | A note as wide as the panel; titles that can be read to the end                          | M    | 3×2÷2 | beta.21 | Phase 21, KI-064, KI-065 |
| R-046 | A tall picture is tiny on the card, and small text in any picture cannot be read            | A card shaped by the picture; zoom in Pewit and on the page; larger copies               | M    | 3×3÷2 | Planned | Phase 22, D-203          |
| R-047 | Editing a todo fills the list with empty fields                                             | A todo on the whole panel, saved by itself                                               | M    | 3×3÷2 | Planned | Phase 22, D-198          |
| R-048 | A password in a note is read by every agent that may see the Space                          | Private notes, secret text, then sealed with a key in the Keychain                       | L    | 3×2÷3 | Planned | Phase 22, D-199 to D-201 |
| R-049 | An agent cannot read a long note, steps or reminders                                        | A second round of tools, in groups a person can judge                                    | L    | 3×3÷3 | Planned | Phase 22, D-202          |
| R-050 | Some faults only show in motion                                                             | A recording of 30 s in a finding                                                         | L    | 2×2÷3 | Planned | Phase 22, D-204          |

## Later: after 1.0

| ID    | Problem                                                                            | Proposal                                                                                         | Size | I×C÷E | Status           | Links               |
| ----- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---- | ----- | ---------------- | ------------------- |
| R-011 | A doc cannot be shared except by exporting a file                                  | Share a Markdown doc: a link or a formatted copy (first network feature)                         | L    | 2×2÷3 | Done             | D-078, Phase 11     |
| R-018 | The shared page cuts words in tables, has dead links and plain code                | Tables, anchors, file links, contents, callouts, syntax highlighting, download and print         | L    | 3×3÷3 | Partly (beta.10) | Phase 12            |
| R-019 | A shared link cannot be extended, kept in sync, or hold linked docs                | Extend, sync, bundles, QR, share a checklist, ticks inside Pewit                                 | L    | 2×2÷3 | Done (beta.11)   | Phase 13            |
| R-012 | AI agents (APX) cannot read or add todos and notes                                 | A local MCP server (stdio and a socket, read-only first, writes opt-in)                          | L    | 3×2÷3 | Done             | Phase 14, D-098     |
| R-013 | Only the last scan is kept                                                         | A short local list of recent scans                                                               | S    | 2×2÷1 | Idea             |                     |
| R-014 | Recurring work ("every Friday: send report") can only be a reminder                | Recurring todos (the reminder repeat rules, applied to a todo)                                   | M    | 2×2÷2 | Done             | 10H, D-072          |
| R-015 | A checklist written in a note cannot become todos                                  | Turn `- [ ]` lines of a note into todos                                                          | S    | 2×3÷1 | Done (beta.6)    | 10F, D-062          |
| R-016 | Weekly reviews and end-of-day logs                                                 | More Check-in templates on the same engine                                                       | S    | 2×3÷1 | Idea             | after R-006         |
| R-021 | Formatting needs Markdown typed by hand; tables are hard; marks show while writing | Floating toolbar, `/` menu, table tools, marks shown only where the cursor is (Markdown on disk) | L    | 3×3÷3 | Done             | Phase 15, D-099     |
| R-020 | Some people want a true WYSIWYG editor                                             | Reconsider a document-model editor (Tiptap, Milkdown) after Phase 15 is used                     | L    | 2×2÷3 | Idea             | after Phase 15      |
| R-022 | The notch panel is plain and says little while closed                              | Island shell: informative pill, height per tab, dock, glow, floating pill, Home "Now"            | L    | 3×3÷3 | Done (beta.12)   | Phase 16, D-100     |
| R-023 | No view of what coding agents are doing or using                                   | AI usage and live agent status from local logs, against a budget the person sets                 | L    | 3×2÷3 | Done (beta.13)   | Phase 17, D-100     |
| R-024 | Small daily tools live in other apps                                               | Clipboard, screenshot and file shelves, timers (each an optional module)                         | L    | 2×2÷3 | Planned          | Phase 18, D-100     |
| R-025 | A newly added agent can read but not write until Changes is found                  | Access level at creation, Connect screen, connected status, setup again, new token               | M    | 3×3÷2 | Done (beta.12)   | Phase 16, D-101     |
| R-026 | ChatGPT and other remote clients cannot connect (no server URL)                    | Local HTTP endpoint with OAuth or a tunnel; conflicts with D-094                                 | L    | 2×2÷3 | Idea             | spike, new decision |
| R-027 | Agent commands need approval at the terminal                                       | Approve or deny from the island; needs a security design first                                   | L    | 2×2÷3 | Idea             | after Phase 17      |
| R-028 | Music controls                                                                     | Done, not released: three looks (D-143), through `mediaremote-adapter`                           | M    | 2×1÷2 | Planned          | Phase 18E           |
| R-029 | Pewit is macOS only                                                                | Windows version (about 3 to 5 weeks for an MVP, 8 to 12 for parity)                              | XL   | 2×2÷3 | Idea             | later               |
| R-030 | Eight settings tabs are crowded and more are coming                                | Settings sidebar with search, groups and status lines, in the current window size                | M    | 3×3÷2 | Done (beta.12)   | Phase 16A, D-102    |

## Ideas

Not decided; ordered only when they are discussed. From the earlier plan: context auto-detection (git branch,
active app, URL), context-based reminders, AI quick actions, shelf (drag and drop), dev glance (ports, CI, PRs),
focus timer and worklog, sync, an iOS companion, the Mac App Store as its own project (D-011, D-048).

## Done

| ID  | What                                                                                                      | Release                  |
| --- | --------------------------------------------------------------------------------------------------------- | ------------------------ |
| -   | The MVP feature set (Phases 0 to 8), copy notice after a scan, lapwing icons, one instance, one Dock tile | `1.0.0-beta.1`, `beta.2` |
