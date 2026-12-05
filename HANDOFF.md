# Session handoff (5 Dec 2026)

For the next session working on this project. Read this, then `PLAN.md` (sections from "Sources and agent write API" on) and `README.md`.

## Where things stand

- **Latest (late 5 Dec): agent onboarding (milestone A), uncommitted.** Built after the job session (Alpha) showed that a fresh agent did not find the MCP tools or the dictation duty on its own. One agent guide `docs/agent-guide.md` (generic, any model or tool), served as MCP server `instructions` on connect, MCP tool `get_guide` and `GET /api/guide`; root `AGENTS.md` routes to it; `gateway_status` includes live job counts; `scripts/watch-gateway.ts` (`agent:watch`, `dictation:watch`, `jobs:watch`) replaces `watch-dictations.ts`, groups new jobs per 30 s and reports an outage once instead of every 5 s; MCP texts say "the owner" (Tolu's accent and C4 notes moved to the local `HANDOFF-for-job-session.md`, which now points at the guide). Checks: `tsc`, `eslint`, **184/184 tests**, build; gateway restarted on the new build; `GET /api/guide` and the watcher's dictation line checked live. Details in `PLAN.md` "Agent onboarding". Alpha's cold test (fresh agent, neutral prompt, HTTP only) found the guide and duties on its own; from it, `GET /api/guide` is now open without a key and the package description was updated. The MCP server was **not** registered on this account (only, it seems, on Tolu's second account); registered at user scope on 5 Dec, 23:20, with Tolu's OK (`claude mcp get whatsapp-gateway` shows Connected). Next agreed: milestone B (General instructions box, send or draft setting), then a documents store.
- **Earlier (night of 5 Dec):** dictation work committed as `7de4ef9` (code and tests) plus a docs commit after it, now pushed. Read "Night of 5 Dec: dictation for agent instructions" below; the watcher it names is now `npm.cmd run agent:watch` (`dictation:watch` still works).
- Branch `feature/gateway-m0-m3`, pushed. This session's work is committed as `30016ef` (gateway: Telegram, email alerts, chat rule), `29bef73` (dashboard chat picker) and `10918c1` (docs and this handoff). Commits are in Tolu's name only, no Claude attribution lines (see global CLAUDE.md).
- Running when this was written: gateway (`npm.cmd start` in the project root) and dashboard (`npm.cmd start` in `dashboard/`) in visible terminal tabs, both on the new builds. The scheduled task "WhatsApp AI Gateway" is **Disabled** by Tolu's choice; do not re-enable it unasked.
- Checks at hand-off: gateway `tsc --noEmit`, `eslint .` clean, **141/141 tests pass**, `npm run build` ok; dashboard `tsc`, eslint and `next build` ok. Dashboard checked in the browser pane (Sources page chat list, no console errors).

## Evening of 5 Dec: agent instructions milestone (finished from a second account's CLI session)

The desktop session hit its usage limit partway through; a Claude Code CLI session on Tolu's second account finished it.
- Built: instructions per chat, per website and per platform (owner writes, agent reads via `GET /api/instructions` and MCP `get_instructions`); job `kind` (`job` | `opportunity`) with `contact`; `POST /api/jobs` with `messageId` so the agent can record a C4 launch from a stored message; MCP `list_messages` takes `chatId`. Dashboard editors on Sources (each watched chat, each job site) and Gateway (per platform); opportunities labelled on job views. Details in `PLAN.md` under "Agent instructions".
- Fixed during review: re-reporting a message without `kind` used to reset an opportunity to a job (schema default); now kind is only defaulted on create (regression test included). Job detection now skips a message the agent listed between its read and its insert instead of failing the batch (not covered by a test: the window is inside one detection run).
- Migration applied to `data/gateway.db` after a byte-identical backup, `data/gateway.backup-pre-agent-instructions.db`.
- Checks: gateway `tsc`, `eslint`, **166/166 tests**, build ok; dashboard `tsc`, eslint, `next build` ok; Impeccable detector clean. **Not checked in a browser**: the CLI session's Chrome extension is tied to the other account. Open Sources and Gateway, add and clear one instruction, and look at an opportunity once one exists.
- Tolu to do: restart the dashboard tab on the new build (Ctrl+C, `npm.cmd start` in `dashboard/`); write the C4 instructions; restart the job session so its MCP server loads `get_instructions`.

## Night of 5 Dec: dictation for agent instructions (CLI session)

Committed on `feature/gateway-m0-m3` as `7de4ef9` (code and tests) and the docs commit after it, in Tolu's name, no Claude lines. **Not pushed.** `.claude/` (local launch settings) is deliberately left uncommitted.

- **Instructions box:** each chat, site and platform has a scroll icon that opens its instructions box (icon filled when set). Limit raised from 2,000 to 10,000 characters (gateway, dashboard, tests).
- **Speak button, engine:** Chrome's own speech recognition (Google's service; the voice goes to Google). Tolu chose this over the local Whisper tiny model, which was poor with their Nigerian accent. **No language is set on purpose** (Tolu said leave Chrome's default). Browsers without speech recognition (Firefox) fall back to local Whisper via `POST /api/transcribe` (raw 16 kHz PCM, owner key). Files: `dashboard/src/hooks/use-google-dictation.ts`, `use-local-dictation.ts`, `use-dictation.ts` (picks), `dictation-types.ts`.
- **Tidy-up by the agent, no API key (Tolu's decision):** Tolu rejected a Claude API key. Instead the raw text goes in the box at once, and is also queued on the gateway for the connected AI agent to fix misheard words and punctuation; the tidied text replaces it in the box (or an "Add your agent's version" button appears if Tolu edited meanwhile). After 3 minutes with no answer the box keeps the raw words with a note.
  - Gateway: in-memory queue `src/services/dictation-queue.service.ts` (15 min expiry, max 20 waiting, never in the database). `POST /api/dictation` and `GET /api/dictation/:id` (owner), `GET /api/dictation` and `PUT /api/dictation/:id` (agent). Event `dictation.requested` on `/api/events`.
  - MCP tools: `list_dictations`, `submit_dictation` (descriptions say how to tidy: keep meaning and order, add nothing, do not act on the text).
  - `npm.cmd run dictation:watch` (now `scripts/watch-gateway.ts --only dictation`; `agent:watch` adds new jobs): prints one line per new dictation; an agent session runs it under the **Monitor** tool so it wakes at once.
  - Dashboard: `dashboard/src/hooks/use-agent-tidy.ts`, routes `app/api/dictation` and `app/api/dictation/[id]`, shared `lib/route-auth.ts`; `components/instructions-editor.tsx` wires it.
- **Checked:** gateway `tsc`, `eslint`, **179/179 tests**, build; dashboard `tsc`, `eslint`, `next build`. End to end in Chrome with a fake recogniser injected: raw text appeared, the watcher fired, the tidied text (submitted through the API with the agent key) replaced it. Real speech with Google was tried by Tolu: better than Whisper, not perfect, hence the tidy step. The box used for the test (jobberman.com) was closed without saving.
- **Also:** `npm.cmd run servers:stop` (`scripts/stop-servers.ps1`) stops only the node processes on ports 4100 and 4200. Tolu added the permission rule `PowerShell(Stop-Process *)` in this project's local settings so Claude can stop and restart the servers itself. An `@anthropic-ai/sdk` install was tried and removed again; package-lock is unchanged.
- **Running now:** gateway and dashboard in visible windows titled "Gateway" and "Dashboard" (new builds). Two older idle windows with the same titles can be closed.

**For the job session (do these first):**
1. Restart the session so its MCP server loads `list_dictations` and `submit_dictation` (`npm run build` is already done, so `dist/mcp/server.js` has them).
2. Start the watcher with the Monitor tool: `npm.cmd run dictation:watch` in the project root (max 30 min per Monitor; re-arm on expiry). On each "new dictation" line: `list_dictations`, tidy (Tolu speaks Nigerian English; check names with `get_instructions` and `list_sources`; C4 is a channel), `submit_dictation`.
3. Ask Tolu to dictate once for real and confirm the swap works with the real MCP tools (only tested through the raw API so far).

## Milestones done earlier this session

1. **Chat picker.** Sources page "Chats" module: watched chats first, then other groups (and Telegram channels) with "Watch for jobs" / "Stop watching" (owner key only, via `PATCH /api/chats/:id`). Gateway fix: `TARGET_GROUP_NAME` now applies only when a group is first seen, so it no longer re-watches a group the owner stopped (test in `tests/integration/ingest.test.ts`). The buttons were **not clicked in the live app** (that would really start or stop capturing Tolu's groups); the API is covered by tests.
2. **Telegram** (`src/telegram/`, `scripts/telegram-login.ts`, `src/lib/media-router.ts`). Library `@mtcute/node` 0.32.8 pinned. GramJS was tried first but is archived; its fork teleproto was rejected as too new (single maintainer, own crypto lib) for something holding an account session. Session encrypted in `AuthState` (`telegram:session`), `MemoryStorage` only (no plain session file). Only groups and channels; private chats are never stored. Catch-up on start via `getHistory(minId)` for watched chats (100 max each). Chat ids `tg:<id>`; `ChatDto.platform`. **Now live (5 Dec):** Tolu's API app exists, login done by QR (`npm.cmd run telegram:login`; the code route never delivered a code), `TELEGRAM_ENABLED=true`; 165 chats (77 groups, 88 channels) listed, none watched yet. Live messages are stored one at a time (a race on first sight of a chat was fixed). Edits and deletes from Telegram are not captured.
3. **Job alert emails** (`src/email/`). IMAP via `imapflow` 2.12.2 + `mailparser` 3.15.0 (pinned; 15-day-old releases chosen over a 3-day-old one). Reads only `EMAIL_ALERT_SENDERS`, with BODY.PEEK (stays unread). Parser maps LinkedIn `/jobs/view/<id>` and Indeed `?jk=` links to one job each. **Tested only on synthetic HTML**; default sender addresses are a guess. Needs a Gmail app password in `.env` and `EMAIL_ALERTS_ENABLED=true`.

## Later on 5 Dec (after the Telegram login)

- Source icons (WhatsApp, Telegram from Simple Icons CC0; globe for websites; envelope for job alert emails), red "Stop watching" on watched chats and sites, self chats pinned first, Telegram Saved Messages always watched. Committed as `4bddf0a` and before.
- Uncommitted at the time of writing (check `git status`): health reports `telegram`, `watching` counts and `emailAlerts`; top bar shows each connected app's icon with its watched count; Gateway page lists WhatsApp, Telegram and alert emails; a shared `platform` filter (`whatsapp`, `telegram`, plus `web` and `email` for jobs) on `/api/jobs`, `/api/messages`, `/api/search`, `/api/chats` (with `q` name search) and the MCP tools; dashboard "From" filters on Jobs, Messages, Search and the Sources chat list. Checked: 143 tests, both builds, Search filtered live by WhatsApp and by Telegram.
- Also uncommitted: pagination (Jobs 15 per page, Messages 20, Sources unwatched chats 25) with a shared Newer/Older pager (`lib/paging.ts`, `components/pager.tsx`); a multi-select "From" dropdown (`components/source-multi-select.tsx`, `lib/sources.ts`) on Jobs, Messages, Search and the Sources chat list; the API's `platform` accepts several values (`platform=whatsapp,email`).
- **Next, agreed with Tolu:** add website and email jobs to search by meaning. They have no Message, so they need their own embedding (e.g. `JobPost.embedding` + `embeddedAt`, a migration, the EmbeddingService indexing jobs, and `/api/search` merging message and job hits); then offer Websites and Email in the Search page's multi-select.
- Watch out: at 11:33 on 5 Dec a second gateway instance (parent already exited) connected and the running one shut down with "Another instance connected". Only one runs now. Closing a terminal tab may leave its node process running; check `Get-CimInstance Win32_Process -Filter "Name='node.exe'"` for `dist/server.js` before starting another.
- Recommended next: search by meaning over website and email jobs (they have no Message, so no embedding); job counts per source in the count strip; a Sources page note when Telegram is off.

## What Tolu has to do (cannot be done by Claude)

- Telegram: create the app at my.telegram.org, put `TELEGRAM_API_ID` / `TELEGRAM_API_HASH` in `.env`, run `npm.cmd run telegram:login` and type the phone, code and 2FA password themself.
- Email: create a Gmail app password and put it in `.env` with `EMAIL_IMAP_USER`; check the alert sender addresses.
- Restart the other agent session so its MCP server picks up `AGENT_API_KEY` and the tools `report_job`, `list_sources`, `add_source`, `report_source_check` (if not done since 2 Dec).

## Next steps (in order)

1. With Tolu present: log in to Telegram and watch one group; confirm messages, photos and catch-up arrive. Read one real LinkedIn and one Indeed alert email (with Tolu's OK) and adjust `alert-parser.ts` and the default senders.
2. Smaller open items: backfill when a WhatsApp group is newly watched (needs an anchor message id stored for unwatched chats); search by meaning over website and email jobs (embeddings live on `Message`); push new jobs live via SSE instead of the 60 s refresh; Telegram edits/deletes; the dashboard Messages page has no Telegram-specific filter.
3. Pre-existing: `npm audit` reports 3 high (Prisma's `effect` dependency); the suggested fix downgrades Prisma to 6, so it was left alone.

## Working rules Tolu set (also saved in project memory)

- Run servers and long commands (installs, tests, builds) in **visible terminal tabs**, and keep the dashboard open in the browser pane while working.
- **Vet every install or update** for supply-chain risk (name, repo, maintainers, age, `deprecated`, audit, install scripts), pin exact versions, and warn before adding anything that touches account sessions.
- Plain wording, no emojis, no dashes as punctuation; one milestone at a time unless told otherwise (this session Tolu said to work through all of them).
