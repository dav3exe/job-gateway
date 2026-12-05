# Session handoff (5 Dec 2026)

For the next session working on this project. Read this, then `PLAN.md` (sections from "Sources and agent write API" on) and `README.md`.

## Where things stand

- Branch `feature/gateway-m0-m3`. Last pushed commit: `e074d29` (live times on the dashboard).
- **This session's work is NOT committed.** Tolu has not yet said to commit it. It covers three milestones (below). Ask before committing; commits are in Tolu's name only, no Claude attribution lines (see global CLAUDE.md).
- Running when this was written: gateway (`npm.cmd start` in the project root) and dashboard (`npm.cmd start` in `dashboard/`) in visible terminal tabs, both on the new builds. The scheduled task "WhatsApp AI Gateway" is **Disabled** by Tolu's choice; do not re-enable it unasked.
- Checks at hand-off: gateway `tsc --noEmit`, `eslint .` clean, **141/141 tests pass**, `npm run build` ok; dashboard `tsc`, eslint and `next build` ok. Dashboard checked in the browser pane (Sources page chat list, no console errors).

## Milestones done this session (uncommitted)

1. **Chat picker.** Sources page "Chats" module: watched chats first, then other groups (and Telegram channels) with "Watch for jobs" / "Stop watching" (owner key only, via `PATCH /api/chats/:id`). Gateway fix: `TARGET_GROUP_NAME` now applies only when a group is first seen, so it no longer re-watches a group the owner stopped (test in `tests/integration/ingest.test.ts`). The buttons were **not clicked in the live app** (that would really start or stop capturing Tolu's groups); the API is covered by tests.
2. **Telegram** (`src/telegram/`, `scripts/telegram-login.ts`, `src/lib/media-router.ts`). Library `@mtcute/node` 0.32.8 pinned. GramJS was tried first but is archived; its fork teleproto was rejected as too new (single maintainer, own crypto lib) for something holding an account session. Session encrypted in `AuthState` (`telegram:session`), `MemoryStorage` only (no plain session file). Only groups and channels; private chats are never stored. Catch-up on start via `getHistory(minId)` for watched chats (100 max each). Chat ids `tg:<id>`; `ChatDto.platform`. **Never run against a real Telegram account**: needs Tolu's API id and hash from my.telegram.org, then `npm.cmd run telegram:login` (gateway stopped), then `TELEGRAM_ENABLED=true`. Edits and deletes from Telegram are not captured.
3. **Job alert emails** (`src/email/`). IMAP via `imapflow` 2.12.2 + `mailparser` 3.15.0 (pinned; 15-day-old releases chosen over a 3-day-old one). Reads only `EMAIL_ALERT_SENDERS`, with BODY.PEEK (stays unread). Parser maps LinkedIn `/jobs/view/<id>` and Indeed `?jk=` links to one job each. **Tested only on synthetic HTML**; default sender addresses are a guess. Needs a Gmail app password in `.env` and `EMAIL_ALERTS_ENABLED=true`.

## What Tolu has to do (cannot be done by Claude)

- Telegram: create the app at my.telegram.org, put `TELEGRAM_API_ID` / `TELEGRAM_API_HASH` in `.env`, run `npm.cmd run telegram:login` and type the phone, code and 2FA password themself.
- Email: create a Gmail app password and put it in `.env` with `EMAIL_IMAP_USER`; check the alert sender addresses.
- Restart the other agent session so its MCP server picks up `AGENT_API_KEY` and the tools `report_job`, `list_sources`, `add_source`, `report_source_check` (if not done since 2 Dec).

## Next steps (in order)

1. Ask Tolu to commit (and push) this session's work; suggested commits: chat picker; Telegram; email alerts; docs.
2. With Tolu present: log in to Telegram and watch one group; confirm messages, photos and catch-up arrive. Read one real LinkedIn and one Indeed alert email (with Tolu's OK) and adjust `alert-parser.ts` and the default senders.
3. Smaller open items: backfill when a WhatsApp group is newly watched (needs an anchor message id stored for unwatched chats); search by meaning over website and email jobs (embeddings live on `Message`); push new jobs live via SSE instead of the 60 s refresh; Telegram edits/deletes; the dashboard Messages page has no Telegram-specific filter.
4. Pre-existing: `npm audit` reports 3 high (Prisma's `effect` dependency); the suggested fix downgrades Prisma to 6, so it was left alone.

## Working rules Tolu set (also saved in project memory)

- Run servers and long commands (installs, tests, builds) in **visible terminal tabs**, and keep the dashboard open in the browser pane while working.
- **Vet every install or update** for supply-chain risk (name, repo, maintainers, age, `deprecated`, audit, install scripts), pin exact versions, and warn before adding anything that touches account sessions.
- Plain wording, no emojis, no dashes as punctuation; one milestone at a time unless told otherwise (this session Tolu said to work through all of them).
