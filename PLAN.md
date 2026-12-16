# Job Gateway (formerly WhatsApp AI Gateway): revised plan

Reviewed 2 Dec 2026 against the original handoff (`whatsapp_ai_gateway_handoff.md`). Versions below were checked with `npm view` on that date. Nothing has been built or run yet.

## 1. The decision in one paragraph

Build a local Node + TypeScript service on **Baileys 7.0.0 (pinned exactly)** behind a small adapter interface, storing data in **SQLite through Prisma 7.10.1**, and exposing it through an **Express REST API** written in your usual layered style. Baileys is the only route that can even attempt all three sources (1:1 chats, existing groups, Channels) from a local machine. It is unofficial, it can break, and it carries a real risk of the number being restricted, so the first milestone is a throwaway spike that proves or disproves each source before any app code is written. Meta's official route (Cloud API coexistence) stays as a documented fallback for 1:1 chats only.

## 1b. Primary use case (added 2 Dec 2026)

The first real consumer is Tolu's own job search. Job openings are pasted into one WhatsApp group (the "reerac" group). Agents in another session read new posts through this gateway, pick the ones that fit, and help apply. The gateway stays general so other people can use it later.

What this changes:
- **Groups matter most.** Channels drop to "nice to have". The M0 spike tags the target group and checks that full post text and links arrive.
- **Monitoring starts with one group.** The allowlist begins with that group only.
- **The AI layer is a job pipeline, not general summaries:** extract (role, company, location or remote, deadline, how to apply: link or email, requirements) → match against Tolu's profile → shortlist with a reason and a score.
- **Second source: Tolu's other number ("self" contact).** Tolu forwards jobs found elsewhere, plus personal context, from their second number. It is identified once by a marker message ("testing 1 2 3"), and both its LID and phone JID are kept. In M2 this becomes a `role` on the chat (`job_source` for the group, `self` for the other number) instead of a file.
- **Scope boundary: the gateway does not apply.** Applying is handled by the other session. This project's job ends at serving clean, structured job details (text, links, emails, forwarded flag, source, time) to that session through the API.
- **Posts may be image flyers.** If the spike shows many images, media download and OCR/vision move up from M5 into M4.
- **Duplicates.** The same job is often reposted. Deduplicate extracted jobs by apply link or by company + role.
- **Agent access.** The other session's agents are the API's first client, so the MCP server (M5) is worth bringing forward once M3 is done.

## 2. What the handoff got right, and what changes

Kept: Baileys spike first, allowlist by default, API before dashboard, pluggable AI, no Redis/Docker/vector DB, no sending in v1, localhost plus auth.

Changed or added:

| # | Handoff says | Change | Why |
| --- | --- | --- | --- |
| 1 | "Baileys, subject to validation" | Pin `7.0.0` exactly (no `^`). | 7.0.0 became `latest` on 1 Dec 2026 after a long RC run with breaking changes (LID identity, new auth key types). It is one day old. A caret would pull untested patches into an unofficial protocol client. |
| 2 | Sender stored as "sender ID" | Store `senderJid`, `senderLid` and `senderPhone` as separate, nullable fields. Never use the phone number as identity. | v7 introduces LIDs. Group senders can arrive as a LID with no phone number. A schema keyed on phone numbers will break or create duplicate people. |
| 3 | Prisma, version unspecified | Pin `prisma` and `@prisma/client` to `7.10.1`, with `@prisma/adapter-better-sqlite3`. | `npm i prisma` today installs `8.0.0-rc.36` because Prisma tagged an RC as `latest`. Prisma 7 needs a driver adapter for SQLite. |
| 4 | Official Cloud API "may be preferable" | Fallback only, for 1:1 chats. | Coexistence needs a public HTTPS webhook (breaks "local only" without a tunnel), history sync happens once within 24h of onboarding, and I found no evidence it covers your existing groups or followed Channels. |
| 5 | Channels "investigate separately" | Make it a pass/fail spike test, reported through a `/api/capabilities` endpoint. | I found no evidence that followed-channel posts arrive on `messages.upsert`. Some Baileys-based projects filter out `@newsletter` JIDs, and one notes there is no retroactive sync. Treat Channels as unsupported until the spike shows otherwise. |
| 6 | Session state "persisted securely" | DB-backed auth store, encrypted at rest with a key from `.env`. | Confirmed in the 7.0.0 README and type docs: `useMultiFileAuthState` is not endorsed for production, and every key update must be saved. Session keys are full account access. |
| 7 | Tests for "malformed events" | Capture real, redacted event payloads during the spike and commit them as test fixtures. | Normalization tests should run against real shapes, not invented ones. |
| 8 | Unmonitored chats unclear | Unmonitored chats are discovered (JID, name, type) but their message content is dropped, not stored. | You need to see a chat to select it, but storing everything and filtering later breaks data minimisation. |
| 9 | "Processing queue" | No queue until Milestone 4, and then a DB table (`ai_jobs`) polled by an in-process worker. | One process, one machine. A table gives retries and status without Redis. |
| 10 | REST is the agent interface | Add an MCP server over the same services as a later milestone. | Your consumers are AI agents. MCP lets Claude and other agents call `search_messages` directly. It reuses the service layer, so it costs little once the API exists. |

## 3. Capability matrix (current evidence)

| Source | Baileys 7.0.0 (unofficial) | Cloud API coexistence (official) |
| --- | --- | --- |
| Existing 1:1 chats, new messages | Expected to work (core use case). **Verify in spike.** | Supported via webhooks after onboarding. Needs public HTTPS endpoint. |
| Existing 1:1 history | Partial: whatever history sync delivers on link. **Measure, do not promise.** | One history sync, once, within 24h of onboarding (how far back: check Meta's docs). |
| Existing groups | Expected to work; senders may be LIDs. **Verify in spike.** | No evidence found for existing groups. Treat as **unsupported, unverified**. |
| Followed Channels | **Unknown.** No evidence posts arrive as message events. | No evidence found. Treat as **unsupported**. |
| Edits, deletes, reactions | Events exist in Baileys; reliability **unverified**. | Partial, per webhook type. |
| Account risk | Real. Unofficial client; number can be restricted. | None (official), but costs and BSP setup apply. |
| Local-only hosting | Yes. Outbound connection only. | No, without a tunnel. |

Rule for the code: a source is reported as `supported` only after the spike has a captured fixture for it. Everything else is `unverified` or `unsupported`, and the API says so.

## 4. Stack (pinned)

| Layer | Choice | Version guidance |
| --- | --- | --- |
| Runtime | Node | 24 (installed: v24.14.0). Baileys needs >= 20. |
| Language | TypeScript, strict, no `any` | Latest 5.x at setup. |
| WhatsApp | `@whiskeysockets/baileys` | `7.0.0` exact. The README installs `@whiskeysockets/baileys` (same maintainers as `baileys`). The package is ESM (`"type": "module"`), so the project is ESM too. `printQRInTerminal` is removed; render the QR from `connection.update`. |
| HTTP | Express | 5.x. |
| DB | SQLite via Prisma | `prisma` / `@prisma/client` `7.10.1`, `@prisma/adapter-better-sqlite3`. |
| Validation | Zod | One schema per input, plus one for the normalized event. |
| Logging | pino with `redact` paths | Local service, so pino is fine here (your serverless rule does not apply). |
| Tests | Vitest + Supertest | Real SQLite test DB, fake WhatsApp adapter. |

**Deviation from your default backend stack:** SQLite + Prisma instead of MongoDB + Mongoose. Reason: local-first, single file, nothing else to run, easy backup, and you already use Prisma on Ziki. If you would rather stay on Mongo, it works with a local `mongod`, but it adds a server to install and keep running.

**Deviation from your auth rule:** a bearer API key instead of bcrypt + JWT cookie. Reason: the callers are agents and scripts, not browsers, and there are no user accounts. Everything else (`{ data }`, `{ message, code }`, Zod on every input, one error helper) stays as you write it.

## 5. Project structure

Your layered convention (routes, controllers, services, models), with the WhatsApp client as its own adapter folder.

```text
job-gateway/
  spike/                      # Milestone 0 only. Throwaway. Not imported by src/.
    connect.ts
    FINDINGS.md
  prisma/
    schema.prisma
    migrations/
  src/
    config/
      env.ts                  # Zod-validated env, fails fast at startup
    lib/
      logger.ts               # pino with redaction
      errors.ts               # AppError + shared error helper
      crypto.ts               # AES-256-GCM for auth state
      prisma.ts               # client with better-sqlite3 adapter
    whatsapp/
      whatsapp-adapter.ts     # interface: connect, disconnect, logout, onEvent, status
      baileys-adapter.ts      # the only file that imports Baileys
      baileys-auth-store.ts   # DB-backed auth state
      normalize.ts            # Baileys message -> NormalizedEvent
    schemas/
      normalized-event.schema.ts
      chat.schema.ts
      message.schema.ts
    models/                   # Prisma data access, nothing else
      chat.model.ts
      message.model.ts
      participant.model.ts
    services/
      ingest.service.ts       # allowlist check, idempotent upsert, edits, deletes
      chat.service.ts
      message.service.ts
      session.service.ts      # status, logout/revoke
    controllers/
    routes/
    middleware/
      api-key.ts
      validate.ts
    app.ts                    # Express app (no listen), used by tests
    server.ts                 # listen on 127.0.0.1, start adapter, graceful shutdown
  tests/
    fixtures/                 # redacted real payloads from the spike
    unit/
    integration/
  .env.example
  .gitignore                  # .env, *.db, data/, spike/auth/
```

Key boundary: `baileys-adapter.ts` and `normalize.ts` are the only files that know Baileys exists. If Baileys breaks or you move to the official API, only `src/whatsapp/` changes.

## 6. Initial database schema

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "sqlite"
}

enum ChatType {
  individual
  group
  channel
}

model Chat {
  id         String    @id @default(cuid())
  jid        String    @unique
  type       ChatType
  name       String?
  monitored  Boolean   @default(false)
  createdAt  DateTime  @default(now())
  updatedAt  DateTime  @updatedAt
  messages   Message[]

  @@index([monitored])
}

model Participant {
  id          String   @id @default(cuid())
  jid         String   @unique   // primary identity as seen by WhatsApp
  lid         String?  @unique
  phone       String?            // only if WhatsApp provides it
  displayName String?
  updatedAt   DateTime @updatedAt
}

model Message {
  id               String    @id @default(cuid())
  chatId           String
  chat             Chat      @relation(fields: [chatId], references: [id], onDelete: Cascade)
  waMessageId      String
  senderJid        String?
  senderLid        String?
  fromMe           Boolean
  type             String    // text, image, video, audio, document, sticker, reaction, unsupported
  text             String?   // text or caption
  quotedWaMessageId String?
  sentAt           DateTime  // WhatsApp timestamp, UTC
  receivedAt       DateTime  @default(now())
  editedAt         DateTime?
  deletedAt        DateTime? // "deleted for everyone": keep row, clear text
  media            Json?     // { mimetype, size, fileName } metadata only, no download in v1
  processingStatus String    @default("none")

  @@unique([chatId, waMessageId])
  @@index([chatId, sentAt, id])
  @@index([sentAt, id])
}

model AuthState {
  key       String   @id
  value     String   // encrypted JSON
  updatedAt DateTime @updatedAt
}
```

Notes:
- `@@unique([chatId, waMessageId])` is the idempotency guard. Ingest uses `upsert`, so a duplicate event is a no-op, not an error.
- `sentAt + id` gives a stable cursor for pagination.
- `type` stays a string until the spike tells us which types really arrive, then it becomes an enum.
- `AiResult` and `AiJob` are added in Milestone 4, not now.
- Prisma 7 config details (generator name, `prisma.config.ts`, where the URL lives) must be checked against the 7.10.1 docs at setup, not taken from this sketch.

## 7. API contract (v1)

All routes need `Authorization: Bearer <API_KEY>`. Success is `{ data }`. Errors are `{ message, code }`.

| Method | Path | Purpose | Notes |
| --- | --- | --- | --- |
| GET | `/api/health` | Process and WhatsApp connection status | `{ status, whatsapp: "connected" \| "connecting" \| "logged_out", lastEventAt }` |
| GET | `/api/capabilities` | Per-source support status | `individual`, `group`, `channel` each `supported` \| `unverified` \| `unsupported` |
| GET | `/api/chats` | Known chats | Query: `type`, `monitored`, `cursor`, `limit` (default 50, max 200) |
| PATCH | `/api/chats/:id` | Turn monitoring on or off | Body: `{ monitored: boolean }` |
| GET | `/api/chats/:id/messages` | Messages for one chat | `cursor`, `limit`, `before`, `after` |
| GET | `/api/messages` | Search across monitored chats | `q`, `chatId`, `type`, `after`, `before`, `cursor`, `limit` |
| DELETE | `/api/chats/:id/messages` | Purge stored messages for a chat | Retention control |
| POST | `/api/session/logout` | Unlink the device and wipe auth state | Stop-collection switch |

List response: `{ data: { items: [...], nextCursor: string | null } }`. Error codes: `UNAUTHORIZED` (401), `VALIDATION_ERROR` (400), `NOT_FOUND` (404), `WHATSAPP_UNAVAILABLE` (503), `INTERNAL_ERROR` (500).

`/api/messages/latest` from the handoff is dropped: it is `/api/messages` with no filters. `/api/ai/*` comes in Milestone 4.

## 8. Security and privacy model

- **Binding:** `HOST=127.0.0.1` by default. Startup refuses `0.0.0.0` unless `ALLOW_REMOTE=true` is set.
- **Host and website checks (H1, 12 Dec 2026):** requests must be addressed to a loopback name (421 otherwise, against DNS rebinding); a request with an `Origin` header is refused (403) unless that exact origin is in `DASHBOARD_ORIGINS`, whose preflights also allow Chrome's private network access. GET routes never write; `tests/integration/get-read-only.test.ts` calls every GET route and checks no table changed. With `ALLOW_REMOTE=true` the host check is off.
- **Paired browsers (H2, 12 Dec 2026):** `POST /api/pair/start` and `/confirm` give a browser on an allowed origin its own secret after the owner types a code shown only on this computer (terminal now, the desktop window in H3). Secrets are stored hashed in `DashboardDevice`, act as the owner, and are looked up on every request so removal is immediate; last use is kept in memory so a GET never writes. `GET /api/devices` and `DELETE /api/devices/:id` are owner only.
- **API auth:** one long random key in `.env`, compared with `crypto.timingSafeEqual`. No key, no start.
- **Session secrets:** Baileys auth state encrypted with AES-256-GCM, key in `.env`. Never logged. `.gitignore` covers `.env`, `*.db`, `data/`, `spike/auth/`.
- **At rest:** the SQLite file is not encrypted. Rely on Windows BitLocker/device encryption for the disk; note this in the README.
- **Logs:** pino `redact` on message text, captions, JIDs and phone numbers. Log event type, chat id (internal cuid) and counts only.
- **Minimisation:** unmonitored chats store metadata only. No media download in v1. Configurable retention (`RETENTION_DAYS`) with a daily purge.
- **AI:** off by default. When on, only monitored chats, only explicit jobs, and the provider is named in each stored result. Do not send private messages to a cloud model whose retention terms you have not read.
- **Consent:** tell the people in groups you monitor. This is their data too.
- **Revoke:** `POST /api/session/logout` plus "Linked devices > Log out" on the phone.

## 9. Milestones

One at a time, with review between each.

### M0: Feasibility spike (1 to 2 days, throwaway code in `spike/`)
Do this on a spare number first if you have one, then link the real business number.
- [ ] Install `@whiskeysockets/baileys@7.0.0` exactly. Read the 7.0.0 README and migration notes.
- [ ] Link with QR or pairing code. Restart the script and confirm the session survives.
- [ ] Log redacted event names and counts for every event Baileys emits.
- [ ] Receive a 1:1 message. Save the redacted payload as a fixture.
- [ ] Receive a group message. Record whether the sender is a LID, a phone JID, or both.
- [ ] Follow a channel and wait for a post. Record exactly which event (if any) carries it.
- [ ] Edit, delete and react to a message. Record which events arrive.
- [ ] Measure what history sync delivers on first link.
- [ ] Drop the network for 2 minutes, confirm reconnect without relinking.
- [ ] Leave it running 24 hours.

**Done when:** `spike/FINDINGS.md` (now `docs/spike-findings.md`; the spike code was removed on 13 Dec 2026) answers each item above with yes, no or partial plus evidence, and the capability matrix is updated from it. If 1:1 or groups fail, stop and decide on the fallback before M1.

### M1: Connection service (built together with M2 on 2 Dec 2026)
- [x] Project setup, strict TS, ESLint, env schema, logger with redaction.
- [x] `WhatsappAdapter` interface and `BaileysAdapter`.
- [x] Encrypted DB auth store.
- [x] Reconnect with backoff; stop on `loggedOut` and report it. (Code written; a real drop is not tested yet.)
- [x] Graceful shutdown on SIGINT/SIGTERM.

**Done when:** restart keeps the session, a network drop reconnects, logout is detected, logs contain no text or JIDs. `tsc`, lint and build pass.

### M2: Ingestion and storage
- [x] Prisma schema and first migration (`altJid` and `role` on Chat, `isForwarded` and `origin` on Message; sender is `senderJid`/`senderAltJid` as Baileys gives them).
- [x] `normalize.ts` with Zod-validated output; unknown types become `unsupported`, never crash.
- [x] Ingest: discover chat, drop content if unmonitored, insert once if monitored, apply edits and deletes. Accepts live (`notify`), offline (`append`) and history.
- [x] Target group marked by name from history chats or the group list; self contact by marker or the spike's `targets.json`.
- [x] Tests: 28 passing (real redacted fixtures plus labelled synthetic ones for edit, delete, reaction, Long timestamps).
- [x] Live check (2 Dec): linked fresh; history stored 81 messages. Reerac Group 5 (job_source): 44 (33 text, 10 image, 1 unsupported), only 1 to 2 Dec 2026. Self: 37 (5 Nov to 2 Dec, 30 forwarded). 96 chats discovered, 2 monitored, other chats' messages not stored. 4 edits/deletes pointed at messages older than the sync and were counted, not applied.
- [x] Backfill (`BACKFILL_PAGES`, `BackfillService`, 3 tests). Live run 2 Dec: the phone answered the on-demand request for the group (syncType ON_DEMAND, timestamp sent in milliseconds) with 2 system stubs and 1 empty message, nothing older than 1 Dec 09:26 UTC. So the account's history in that group starts there (likely the join date). Backfill is off by default (`BACKFILL_PAGES=0`).
- Known gap: if one person ends up as two chat rows (LID and phone JID seen separately before WhatsApp links them), they are not merged automatically; a warning is logged.

**Done when:** replaying every fixture twice gives the same row count; all tests pass.

### M3: REST API (done 2 Dec 2026)
- [x] Endpoints in section 7 with API key middleware, Zod validation, cursor pagination. Added: `GET /chats/:id`, `role` and `forwarded` filters, `links`/`emails` pulled from text, confirmation required on purge and logout. JIDs are not returned.
- [x] Integration tests (21 API tests, 52 total): success, bad input, no key, missing chat, oversized limit, pagination with no repeats, monitoring off hides messages. Auth and monitored-filter tests were checked by breaking the code and watching them fail.
- [x] README: setup, linking, API with examples, limitations, recovery. Handoff for the job session updated with the live API.
- Not done: rate limiting (local only, single caller) and a restore-from-backup procedure.

**Done when:** the handoff's acceptance criteria 1 to 9 are met, with Channels reported honestly.

### M4 as built (2 Dec 2026): media, local OCR and jobs list

Reshaped from the original AI layer below: the job session is already an AI agent, so the gateway does not call a model. It supplies what the agent cannot get itself.

- [x] Media references kept encrypted (`mediaHandle`); images and documents from monitored chats downloaded to `data/media` (10 MB cap); audio and video skipped.
- [x] Local OCR with tesseract.js 7.0.0 and the bundled English model (`@tesseract.js-data/eng`), no runtime download.
- [x] `JobPost` table: generous job filter, exact-repost detection, statuses set by the job session; `GET/PATCH /api/jobs`, `GET /api/messages/:id/media`, `ocrText` on messages and in search.
- [x] Old media: the phone resends recent messages on request so keys can be attached. The self chat only answered when asked under its phone JID, so 1:1 chats are asked under both identities.
- [x] Tests: 71 (real OCR on a synthetic flyer, media download with a fake server, detection rules, jobs API). Key rules checked by breaking them.
- [x] Live (2 Dec): group 9/10 flyers read, self 19/19 images read; 41 new jobs + 1 duplicate.
- Known gaps: the newest message used as the resend anchor is not resent; reworded reposts are not detected; OCR misreads small details.
- Deviation from your stack: tesseract.js is a new dependency (local OCR was your choice). Data-fix: one message reset for re-checking after an ordering bug was fixed (backup in `data/gateway.backup-pre-ocr-recheck.db`).

### M4 (original plan, superseded): AI layer
- [ ] `AiProvider` interface; first provider (cloud or local, your call then).
- [ ] `ai_jobs` table with an in-process worker; `AiResult` linked to source message ids.
- [ ] Job post extraction first (see 1b): a `JobPost` table linked to the source message, with a status of `new` → `shortlisted` / `skipped` → `approved` → `applied` (set by a person or an approved agent action, never automatically).
- [ ] Matching against a profile file Tolu keeps locally (skills, roles wanted, locations, salary floor).
- [ ] `GET /api/jobs?status=`, `PATCH /api/jobs/:id` for status changes. General summaries come after.

### M5 progress (2 Dec 2026)
- [x] Chat merge when a LID chat and a phone-JID chat are the same person.
- [x] Retention sweep (`RETENTION_DAYS`, off by default; shortlisted/applied jobs kept).
- [x] Reworded-repost detection (same specific link, or 80% word overlap, last 30 days). Dry run on live data: 0 of 41 existing jobs affected.
- [x] Live events stream `GET /api/events` (ids only).
- [x] MCP server (`dist/mcp/server.js`, 6 tools), checked with the SDK client against live data.
- [x] Windows scheduled task + supervisor script; crash restart checked live. Logon start not checked (needs a sign-out).
- [x] Voice transcription (Whisper tiny.en, q8) and search by meaning (MiniLM-L6-v2, q8), downloaded once with approval on 2 Dec (65 MB). Live: 5 of 6 voice notes transcribed (the 5 Nov one had expired on WhatsApp), 73 of 81 messages indexed. `GET /api/search`, MCP `search_messages`.
- [x] Download errors no longer carry media URLs into logs or the database (`safeReason`); the one stored error was cleaned. One older log line in `data/logs/gateway.log` still contains a media URL (local, git-ignored).
- Decision: semantic similarity is not used for duplicate detection (same-template posts for different roles score high, and hiding a real job is worse than showing a repost).
- [x] Dashboard (2 Dec): Next.js 16.5 App Router in `dashboard/`, chosen through the impeccable design process (PRODUCT.md, direction roll, decision page; Tolu picked "High-Density Modules" over the assigned Departures Board). Sign-in with bcrypt hash + jose session cookie, proxy.ts plus per-page session checks, server-only gateway client, Server Actions for status. Gateway gained `GET /api/jobs/summary` and `sort=decided`.
- Fixed 2 Dec: the gateway task stopped with 0xC000013A because Windows Terminal (the default console) ignored `-WindowStyle Hidden` and showed an empty window, which got closed. The task now runs `conhost.exe --headless`, so there is no window. The script path is relative because conhost mangles a doubly quoted path with spaces.
- Observed: the job session marked 40 jobs `skipped` with notes through the API on 2 Dec (15:35 to 15:41 UTC).

### M5: Agent access and extras (original list)
- MCP server exposing `list_chats`, `search_messages`, `get_messages`, `summarize_chat` over the same services.
- SSE stream for live messages.
- Media download with retention, transcription.
- Embeddings and search, once there is enough data.
- Dashboard.

### Sources and agent write API (2 Dec 2026)

- `Source` model: websites agents search (url, what to look for, on/off, last searched and a note). Chat sources stay as monitored rows of `Chat`.
- `JobPost` can now come from a website: `messageId` is optional, with `url` (unique, normalised), `text`, `postedAt`, `sourceId` and `createdBy`. Repost detection compares chat and web jobs both ways.
- Agents create jobs with `POST /api/jobs` (safe to repeat per url) and manage sources; `AGENT_API_KEY` separates them from the owner key, and owner-only routes refuse it.
- Dashboard: Sources page (paste a site, turn it on or off, remove it, see watched chats); website jobs show the site name and "found by agent".
- Not covered yet: search by meaning does not include website jobs (embeddings live on messages). Telegram, choosing chats in the dashboard and job alert emails are the next milestones.

### Chat picker and Telegram (5 Dec 2026)

- Sources page lists watched chats and other groups (WhatsApp and Telegram) with Watch / Stop watching (owner key only). `TARGET_GROUP_NAME` now applies only on first discovery, so it no longer re-watches a group you stopped.
- Telegram via `@mtcute/node` 0.32.8 (GramJS is archived; its fork teleproto was judged too new for account access). Session encrypted in AuthState, memory storage only; groups and channels only, private chats never stored; catch-up via history on start; media through `mediaRouter`.
- Not done: backfilling a newly watched WhatsApp group (needs an anchor message, none is stored for unwatched chats); Telegram edits and deletes are not captured; Telegram has not been tried against a real account yet (needs Tolu's API id and login).

### Job alert emails (5 Dec 2026)

- `EmailAlertService` reads alert mail over IMAP (app password), only from `EMAIL_ALERT_SENDERS`, with BODY.PEEK; `alert-parser.ts` maps LinkedIn `/jobs/view/<id>` and Indeed `?jk=` links to one job each, titled by link text; jobs go through `JobQueryService.create` with `createdBy: "gateway"`. Last read UID kept encrypted in AuthState; first run looks back 14 days.
- Not done: tested only on synthetic emails (no real alert email was read); default sender addresses are a best guess and must be checked; UIDVALIDITY changes are not handled (would re-read recent mail; harmless because create is idempotent per url).

### Agent instructions per source and per platform (requested and built 5 Dec 2026)

Tolu wants to tell the agent how to treat each source, in their own words, and have the agent follow it.

- **Per chat or channel** (WhatsApp group, Telegram channel or group, Saved Messages) and **per website source**: an optional free-text "Instructions for the agent". Example from Tolu: Telegram channel "C4" posts new Web3 project launches, not job posts; a new project is still a job opportunity (its team is not full yet), so the agent should read every message there, pick out newly launched projects, and record them as opportunities (with the project's X account or email) for Tolu to reach out to directly, rather than as applications.
- **Per platform** (WhatsApp, Telegram, Websites, Email) on the Gateway page: optional standing instructions, e.g. "only index WhatsApp jobs at night".
- Shape: `instructions` (nullable text) on Chat and Source, plus a small `PlatformSettings` table (platform, instructions); owner edits them in the dashboard (RHF + Zod); agents read them through the API and MCP (`list_sources`, `list_messages`/`list_jobs` items carry their source's instructions, and a `get_instructions` tool returns platform-wide ones). Agents may not edit them.
- Likely also needs a job kind beyond "job post", e.g. `kind: opportunity` with a contact (X handle, email), so leads like C4's show apart from applications.

As built (5 Dec 2026):
- `instructions` on Chat and Source, `PlatformSetting` (platform, instructions), `JobPost.kind` (`job` | `opportunity`, default `job`) and `JobPost.contact`; migration `20261205200000_agent_instructions` (adds columns only; backup `data/gateway.backup-pre-agent-instructions.db`).
- Agents read everything in one call, `GET /api/instructions` (MCP `get_instructions`), and join on a job's new `post.chatId` or its `sourceId`, instead of instructions being repeated on every job and message. Owner writes: `PATCH /api/chats/:id`, `PATCH /api/sources/:id` (403 for the agent key when `instructions` is sent), `PUT /api/instructions/:platform`.
- `POST /api/jobs` also takes `messageId` (a message in a watched chat), so the agent can record a C4 launch the job filter did not pick up; repeating it updates kind, contact, note and extracted, never status. `GET /api/jobs?kind=`, `PATCH /api/jobs/:id` takes `kind` and `contact`. MCP `list_messages` takes `chatId`.
- Dashboard: one `InstructionsEditor` (RHF + Zod) under each watched chat and in each job site row (Sources), and per platform (Gateway); opportunities read "Opportunity" in their source line and show Kind and a Contact link on the selected job.
- Tests: `tests/integration/agent-instructions.test.ts` (19).
- Not done: the agent following instructions in practice (needs the job session restarted so its MCP server loads `get_instructions`); a jobs filter for kind on the dashboard; instructions for unwatched chats are not shown (they are only offered on watched ones).

### Agent onboarding (milestone A, 5 Dec 2026)

Why: the job session, started without hints, did not find the new MCP tools or the dictation duty by itself. Any agent, on any model or tool, should learn how to connect and what to do as soon as it connects.

- One guide, `docs/agent-guide.md`, written for any agent and owner-neutral: connecting (generic MCP stdio config, Claude Code as one example, HTTP), what to do every run, duties (new jobs, opportunities, website sources, dictations within 3 minutes, the owner's notes), events and their payloads, every MCP tool and HTTP endpoint, rules (no accounts or CAPTCHAs; send only when the owner's instructions allow, otherwise draft and ask).
- Served three ways: MCP server `instructions` on connect (a short version that works without the guide), MCP tool `get_guide` (reads the file, so it works with the gateway stopped), and `GET /api/guide` (`{ data: { format: "markdown", guide } }`). Root `AGENTS.md` routes agents that open this folder (using vs developing).
- `gateway_status` now includes live job counts per status, so no counts need to be written into docs, and the project folder (`project.folder`), which the server instructions also name, so an agent working elsewhere can run the watcher.
- Cold tests by the job session (HTTP, then MCP, fresh Sonnet sessions, neutral prompt): both found the guide and duties unprompted. Fixes from them: `GET /api/guide` open without a key; package description; the project folder above; the guide explains leads inside digest posts (one `report_job` per lead with `url`, since a `messageId` carries one record).
- `src/agent-watcher.ts`: `agent:watch` (dictations and new jobs), `dictation:watch`, `jobs:watch`. New jobs are grouped into one line per 30 seconds; on start and reconnect it reports what is already waiting.
- MCP tool texts say "the owner" instead of Tolu's name; Tolu-specific notes (accent, C4, paths) live in the local `HANDOFF-for-job-session.md`.
- Tests: `tests/integration/agent-guide.test.ts`: the route, the MCP handshake carries instructions and `get_guide` works without the gateway, and the guide names every MCP tool and every API route (fails when one is added without docs).
- Next (milestone B, agreed order): a General instructions box returned first by `get_instructions`, and an explicit setting for whether the agent may send or must draft for approval. Later: a documents store (CV versions, pitch) the agent can fetch by name.

### General instructions and the send setting (milestone B, 5 Dec 2026)

- General instructions live in the `PlatformSetting` row `general` (no new table); `PUT /api/instructions/general`; `GET /api/instructions` returns `general` first, then platforms, chats, sources.
- `sendPolicy` (`draft` | `send` | null) on Chat, Source and PlatformSetting (migration `20261205233000_general_instructions_send_policy`, columns only; backup `data/gateway.backup-pre-send-policy.db`). Null follows the level above: chat or site, then its platform (sites follow `web`), then general, then `draft`. Every level in the response carries `effectiveSendPolicy`, so agents need not work it out. Owner key only (403 for the agent key on chats, sources and platforms). Chats and sites with only a send setting are listed too, so their `instructions` can be null.
- MCP server instructions, `get_instructions` description and the guide tell agents to read general first and to send only where `effectiveSendPolicy` is `send`; otherwise draft and ask.
- Dashboard: a General row on the Gateway page; every instructions box has a Sending choice (Follow the level above, Draft only I approve, Agent may send; General has no Follow). Rows show "agent drafts for you" or "may send".
- Tests: 4 new in `tests/integration/agent-instructions.test.ts` (inheritance at every level, keep-or-clear on save, agent key refused, bad value 400); the MCP handshake test checks the new rules are in the server instructions. 189/189.
- Not done: saving from the dashboard was not clicked in the live app (it would change Tolu's real settings); the API paths it calls are covered by tests.

### Opportunities flow (6 Dec 2026)

Why: opportunities could be recorded, but a draft (the default send setting) had nowhere to go, there were no outreach statuses, no Opportunities view, and leads from a digest lost their chat.

- Statuses `contacted` and `replied` (opportunities only, 400 on a job; a kind change back to job is refused while one is set). `GET /api/jobs/summary?kind=` counts one kind and adds `drafts: { pending, approved }`.
- One draft per job (fields on JobPost: channel, to, subject, text, status, note, version and times; migration `20261206010000_opportunity_outreach`, columns only; backup `data/gateway.backup-pre-outreach.db`). `PUT /api/jobs/:id/draft` (both keys; resets any approval, raises the version), `POST .../draft/approve` and `.../draft/changes` (owner only, version-checked in one statement, 409 when stale; edited text becomes the text to send), `POST .../draft/sent` (version-checked). Events `draft.approved` and `draft.changes_requested`; `agent:watch` prints them and catches up on reconnect.
- `report_job` takes `fromMessageId` with `url`: a lead from one line of a digest keeps the digest's chat (name, platform filter, send setting); several leads share one message.
- Each job carries `effectiveSendPolicy`, resolved by one shared function (`src/lib/send-policy.ts`) also used by `GET /api/instructions`: a digest lead follows its chat, a website job its source.
- MCP: `save_draft`, `mark_draft_sent`, `list_jobs` `draft` filter, new statuses; server instructions and the guide describe the draft and approve flow.
- Dashboard: Jobs / Opportunities switch with per-kind counts, "Drafts to approve" in the Gateway box (links to a list of drafts waiting), a draft panel on the selected job (Approve, Edit then approve, Send back with a note; one primary button per view), outreach buttons for opportunities, Contacted and Replied badges.
- Tests: `tests/integration/opportunities.test.ts` (13: digest leads, send setting per job, outreach statuses, the whole draft flow, agent key refused, stale approval 409, re-save resets approval, edits kept, send back, sent records). 202/202.
- Not done: no real opportunity or draft exists yet, so the draft panel has not been seen with live data; the acceptance test is the job session recording real C4 leads and drafting one for Tolu to approve. Optional and not built (Tolu's call): refusing an agent's `contacted` or `applied` when the setting is draft and no approved draft exists.

### shadcn/ui components (planned and built 6 Dec 2026)

Why: the dashboard's controls are hand-built, so keyboard, focus, touch and hover behaviour depend on someone remembering to ask for them. shadcn/ui (Tolu's default stack) brings that behaviour with the component. **The dashboard must look exactly as it does now**: shadcn components are copied into `dashboard/src/components/ui/` and restyled to the existing tokens (square corners up to 2px, ink, no shadows, red only where DESIGN.md allows it).

**What changes (inventory, 6 Dec 2026):**
- Hover hints, today the browser's `title` text (no touch or keyboard): connection status icons in the top bar, truncated site links (Sources), the instructions icon, the polish wand, full dates on relative times, the voice note link. Become **Tooltip** (shows on hover and keyboard focus). Hints that carry information also stay available as screen-reader text, since a tooltip does not open on tap.
- The "From" source picker (custom popover with checkboxes) becomes **Popover** + **Checkbox**.
- The image and document viewer (custom overlay with its own scroll lock, Esc and outside click) becomes **Dialog** (focus trap, scroll lock, Esc and return of focus built in).
- The Sending choice (native radios) becomes **RadioGroup**; the Search page's role picker (native select) becomes **Select**.
- `.btn` / `.btn-primary` / pressed buttons (17 files) become a **Button** with variants that reproduce today's styles exactly; `.field` inputs and textareas (9 files) become **Input** / **Textarea**; **Label** for form labels. The existing `FormField` component keeps its job and uses them.
- Not changing: page layouts, the Module frames, colours and type, icons (lucide, already in use), React Hook Form + Zod, server actions, the gateway.

**Packages** (each vetted before install: name, repository, maintainers, age, deprecated, audit, install scripts; exact versions pinned):
- Only the Radix primitives used, not the all-in-one `radix-ui` package (55 sub-packages): `@radix-ui/react-tooltip` 1.4.1, `react-popover` 1.3.1, `react-dialog` 1.3.1, `react-radio-group` 1.5.1, `react-select` 2.4.1, `react-checkbox` 1.4.1, `react-slot` 1.5.0 (all released 12 Oct 2026; the newest Radix release is 2 days old, so not used).
- `class-variance-authority` 0.7.1, `clsx` 2.1.1, `tailwind-merge` 3.7.1 (19 Nov 2026; newer ones are under 2 weeks old), `tw-animate-css` 1.4.0.
- The `shadcn` CLI 4.23.0 (27 Oct 2026) runs once with npx to set up `components.json` and copy components; it is not a dependency of the app. If it rewrites files it should not (globals.css, layout), those edits are reverted by hand.

**Steps** (each reviewed by Tolu on the dev server before the next):
1. Setup and the parts with the biggest gain: `components.json`, `lib/utils.ts` (`cn`), theme variables mapped onto the existing colour tokens in `globals.css`, then **Tooltip** (with its provider in the app layout), **Popover + Checkbox** (source picker) and **Dialog** (media viewer).
2. **Button**, **Input**, **Textarea**, **Label**, **RadioGroup**, **Select** across every page.
3. Clean-up: remove the old hand-written CSS classes and overlay code nothing uses any more; update DESIGN.md (component list) and README.

**Checking:** every page compared with how it looks today, at desktop and phone width, by keyboard (Tab, Enter, Space, Esc, arrows in the radio group and select), and on touch width for tooltips; Impeccable's detector on the changed files. Full checks (gateway and dashboard tsc, eslint, tests, both builds) once Tolu is satisfied with each step.

**Cost:** about one milestone in three reviewable steps; roughly 25 files touched in `dashboard/` and none in the gateway. Risk is mainly small visual differences (spacing, focus rings), which show up on the dev server.

As built (6 Dec 2026, each step done by a Sonnet subagent and reviewed here, then tried by Tolu on the dev server):
- Step 1: setup, Tooltip (connection icons, cut-off links, the voice note link, the instructions icon, the polish wand, every relative time), Popover + Checkbox (the "From" picker), Dialog (media viewer). Review found the viewer no longer returned focus to its opener (it is opened by our own button, not a Radix trigger); fixed by remembering the focused element on open.
- Step 2: Button (16 files), Input / Textarea / Label, RadioGroup (Sending, through an RHF Controller), Select (Search "In", with a hidden field so `role=` is still submitted). Fixed the clipped focus edge on fields: the 2 px outline was drawn outside the field and the instructions editor's slide-open wrapper (`overflow: hidden`) cut off its left and right; it is now drawn inside (offset -1 px).
- Step 3: the old `.btn` and `.field` CSS removed (the last two `.field` users, the live dictation box and the "From" trigger, moved to the shared field classes); no dead code found; `.icon-btn` kept for the instructions toggle. The radio's focus ring is drawn inside it for the same reason as the fields; the checkbox needed no change (its popover does not clip).
- Packages, all pinned and vetted: `@radix-ui/react-tooltip` 1.4.1, `-popover` 1.3.1, `-dialog` 1.3.1, `-checkbox` 1.4.1, `-slot` 1.5.0, `-radio-group` 1.5.1, `-select` 2.4.1, `class-variance-authority` 0.7.1, `clsx` 2.1.1, `tailwind-merge` 3.7.1. `npm audit --omit=dev`: 0 before and after each step.

### Onboarding (planned 8 Dec 2026; steps 1 and 2 built 9 Dec, step 3 next)

Agreed in the team meetings of 7 Dec 2026: a new user must never land on a blank dashboard, and their sources should be set up straight after they first sign in. Today a first run means seven terminal steps from the README, the WhatsApp QR code only appears in the gateway's terminal, and the dashboard then shows empty modules with no hint of what to do.

**First value (the moment onboarding works towards):** within about ten minutes of signing in, a real job from the user's own chat or inbox is on the Jobs page, with their agent's first decision on it.

**Who:** developers first (Tolu's friends testing it), later people with less technical background. Steps say what they do and why in one line each; nothing is hidden behind a tutorial mode, and every step can be skipped.

**Step 1: setup in one command, and linking from the browser (gateway)**
- `npm run setup` (new script): copies `.env.example` to `.env` if there is none, generates `AUTH_ENCRYPTION_KEY`, `API_KEY` and `AGENT_API_KEY` with the system's secure random source (never printed), runs the database migrations, then runs the dashboard's `setup-env` and asks for the dashboard password. The README quick start becomes three commands: install, setup, start.
- WhatsApp QR in the browser: the adapter keeps the latest QR code in memory only; `GET /api/session/qr` (owner key only, `Cache-Control: no-store`, never logged) returns the link state and the QR as an SVG image, which changes every 20 seconds or so. Needs one new package to draw the QR as SVG (`qrcode`, to be vetted and pinned like every dependency).
- `GET /api/onboarding` (owner only at first; open to the agent key since 11 Dec 2026, so an agent can guide the owner through setup): one status per step, worked out from data that already exists, so nothing new is stored except "checklist hidden": WhatsApp linked, chats watched (and which watched groups have no message yet), alert inboxes, job sites, general instructions written, an agent listening, and the first job stored.
- Telegram stays a terminal step for now (its login needs the gateway stopped); the checklist shows the exact command. Moving it into the browser is a later milestone.

**Step 2: the checklist and the empty states (dashboard)**
- A "Set up your gateway" module at the top of the Jobs page while setup is not finished, in the existing module style: six rows, each with its state in words (Done, Waiting, Needs you, Optional), one line on why it matters, and one action.
  1. Link WhatsApp: opens a dialog with the QR code, the steps on the phone (WhatsApp, Linked devices, Link a device), the advice to use a second number, and live states (waiting for scan, linking, linked, code expired: new one shown).
  2. Choose chats to watch: goes to Sources. A watched group with no stored message yet says "Waiting for its first message": WhatsApp only lets the gateway fetch older posts once a group has a new one, so a quiet group would otherwise look broken.
  3. Add an alert email inbox (optional): the legal way to get LinkedIn, Indeed and The HR Hub jobs flowing on day one, without the gateway reading their sites.
  4. Add a job site (optional): Sources, with the add form.
  5. Tell your agent what you want: the General instructions box (roles, location, remote or onsite, seniority, pay, what to skip). Without it the agent has nothing to judge jobs against.
  6. Start your agent: the wait command with a copy button; the row turns Done when the dashboard sees an agent listening.
- "3 of 6 done" progress; Hide checklist (it can be shown again from the Gateway page); it disappears by itself once the required steps are done and the first job has arrived.
- Every empty module gets a first-use message instead of blank space: what will appear there, why it matters, and the step that fills it (Jobs, Agent decisions, Messages, Search, Sources).

**Step 3: docs and tests**
- README quick start, CONTRIBUTING setup section, DESIGN.md (the checklist module and the QR dialog).
- Tests: the onboarding status for each step, the QR route refused for the agent key and never cached, and the setup script on an empty folder (keys generated, nothing printed, an existing `.env` left alone).

**Out of scope:** Telegram login in the browser, accounts for more than one person, and adding LinkedIn or Indeed as sites the gateway reads (the team still has to check the legal side; alert emails cover them meanwhile). Suggested job sites wait for that check too.

**Design:** built in the current design system. If Chloe's mockup arrives, the checklist and dialog take its look in a later pass; the flow and the data behind it stay.

**Risks:** the QR code links a WhatsApp account, so it is served only to the owner key on this computer, never stored or logged, and gone once linked. A user who skips everything still gets a dashboard that says what each empty area is for.

**Cost:** about one milestone in three reviewable steps; roughly 15 to 20 files and one new package.

As built (steps 1 and 2, 9 Dec 2026), with what differs from the plan above:
- `npm run setup` (`scripts/setup.ts`, keys from `src/lib/env-setup.ts`, never printed); `GET /api/onboarding` and the QR route, named `GET /api/session/link-code` (owner only, `no-store`). **No new package:** the QR is drawn as SVG by `src/lib/qr-svg.ts` with the encoder that already ships inside `qrcode-terminal`.
- **The checklist lives on the Gateway page**, not the Jobs page; the Gateway tab carries a count of required steps left, and an empty Jobs list links to it. Four required steps (WhatsApp, chats, instructions, agent) and two optional (inboxes, sites). A Telegram line with the login command shows while Telegram is not connected.
- **Hide checklist** is remembered in a dashboard cookie (`setup_hidden`, this browser only) instead of in the gateway, so no migration was needed. Hidden, it shrinks to its progress line with Show checklist and the tab count goes away; it still disappears by itself once setup is complete.
- First-use messages on Jobs, Agent decisions, Messages and Search; Sources already had them. A watched group with no message says "Waiting for its first message".
- Wording: Claude Code is named only as an example of an agent, everywhere (dashboard, README, agent guide, MCP instructions, watcher).
- Tests: `tests/integration/onboarding.test.ts` (9), `tests/unit/env-setup.test.ts` (3).
- Step 3 still to do: README quick start and CONTRIBUTING setup, DESIGN.md (checklist and QR dialog), and a test of the setup script on an empty folder.

### Renamed to Job Gateway (9 Dec 2026)

The gateway no longer centres on WhatsApp, so the project, the folder, the GitHub repository (`dav3exe/job-gateway`) and the MCP server (`job-gateway`; tools are `mcp__job-gateway__*`) were renamed. MCP clients must register it again under the new name and path. The Windows scheduled task keeps its old name "WhatsApp AI Gateway" (it is switched off).

### UI redesign (planned 9 Dec 2026, not started)

The dashboard moves to the simpler layout of the "Job gateway · Mockup 1" artifact, page by page, split between teammates; the full plan is `docs/ui-redesign-plan.md`. Teammates change the dashboard only.

**Tolu's milestone, first:** the gateway work the new pages need: (1) source pictures (WhatsApp and Telegram chat pictures, job website logos), stored locally and served owner-only; (2) instructions and a Sending choice per alert inbox; (3) each chat's last message, its time and jobs this week in the chat list; (4) job counts since a given time for Home's summary; (5) the setup-script test from onboarding step 3. Full list in the plan. Then Tolu builds the Gateway page. Onboarding step 3 is done by whoever builds Home (its First visit state is the onboarding).

### Security audit (planned 12 Dec 2026, not started)

A full security audit of the whole codebase with the `security-audit` skill (Cloudflare's, installed in `~/.claude/skills/security-audit`), in its **full audit mode**: all six phases and the report files it defines. Asked for by Tolu on 12 Dec 2026, now that the gateway is public on GitHub and heading for other users.

- **Why now:** the repository is public, CodeRabbit's trial ran out (it falls back to a rate-limited free plan around 23 Dec), and GitHub's own scanning (CodeQL, secret scanning, Dependabot security updates) is off. Nothing reviews the code for vulnerabilities at the moment.
- **Scope:** the gateway (`src/`, `prisma/`, `scripts/`), the dashboard (`dashboard/`), the MCP server, and the GitHub Actions workflows. Areas to cover at least: owner and agent API keys and what each may reach; the dashboard login, session cookie and `requireSession()` on every page, action and route; Zod validation of every body, query and param; the owner-only media, picture and logo routes (path handling, no other user's or chat's files); `guarded-fetch` and site-logo fetching (SSRF, redirects, sizes); job site sweeps and reported URLs; alert inbox app passwords (encryption at rest, never in logs or responses); WhatsApp (Baileys) and Telegram session files; secrets in logs, errors and the agent guide; the event stream; dependencies (`npm audit` for gateway and dashboard).
- **Rules:** look only. Read the code and run it only inside the skill's sandbox rules; never probe or attack a live site, the owner's accounts, WhatsApp or Telegram. Its two validator scripts (`validate-findings.cjs`, `validate-coverage-ledger.cjs`) refuse native Windows: run them under WSL, or say plainly that they could not run.
- **After the report:** Tolu reads the findings first. Fixes go in small PRs into `dev`, one per finding or close group, each with a test that fails without the fix. Nothing in the report that names a real secret, address or chat is committed or published.
- **Done when:** the report and its coverage ledger exist, every finding is triaged (fix, accept with a reason, or false positive), and the fixes Tolu chose are merged.

### Hosted dashboard and desktop app (planned 12 Dec 2026, in progress)

The dashboard moves to our own hosted site with accounts, while the gateway becomes an Electron desktop app for Windows and macOS that keeps all data on the user's computer and shows what it is doing. The browser reads the local gateway directly after pairing. The same plan replaces the local speech model: Parakeet Unified EN replaces Whisper tiny.en for dictation and voice notes (20% of words wrong on Tolu's test clips, against 66%), with a language check so voice notes in other languages are marked instead of turned into nonsense (milestone S1, done 12 Dec 2026; other languages later in S2). H1 (host and website checks) and H2 (pairing) are done too, and H4 (13 Dec 2026): every dashboard page reads and changes the gateway from the browser with its paired secret, so the dashboard server holds no gateway key. Full plan, test results and milestones H0 to H7 and S1: [`docs/plans/hosted-dashboard.md`](docs/plans/hosted-dashboard.md).

### Search by meaning on Intel Macs (14 Dec 2026; scheduled 16 Dec as Tolu's milestone I1 in `docs/plans/skills-and-admin.md`)

**Why it is off:** search by meaning runs the MiniLM model through onnxruntime-node (via `@huggingface/transformers`). onnxruntime-node 1.30.0 has builds for darwin-arm64, linux-arm64/x64 and win32-arm64/x64 only, so on an Intel Mac `isSemanticSearchSupported()` (`src/lib/models.ts`) is false and search answers 501 FEATURE_UNSUPPORTED (#94, #97). Text search and voice notes (sherpa-onnx) work there.

**Route to try (Tolu):** the WebAssembly build of ONNX Runtime (onnxruntime-web) on computers with no native build.

1. **Spike first** on an Intel Mac (Chloe): load MiniLM with transformers.js on its WASM backend in Node, embed real posts, and compare the vectors with the native build's on Windows. Time embedding a post and a search. Check memory use, and which onnxruntime-web version it needs (vet it before adding).
2. If good enough: in `src/lib/models.ts`, use the WASM backend where there is no native build and make `isSemanticSearchSupported()` true there; keep the native build everywhere else.
3. Pack the WASM files into the desktop app so it works offline.
4. Keep embeddings comparable across backends, or re-embed on switch.
5. Remove the Intel Mac notes from the download dialog, release notes and setup guide; update the 501 test.

Not chosen: an older onnxruntime-node with Intel Mac builds (held back from security fixes), or building onnxruntime ourselves (too much upkeep).

### Tolu's notes for later (16 Dec 2026, not scheduled)

Ideas Tolu has been keeping for the hosted site (https://job-gateway-one.vercel.app). None is planned yet; each needs its own plan before work starts.

**Agents**

- **Better agent output, no "AI slop".** How the gateway can raise the quality of what connected agents write (applications, outreach). Starting points: a writing standard served with `get_instructions` or `get_guide` (plain words, no stock phrases, facts only from the owner's profile and the job post), the owner's approve or send back flow that already exists for drafts, and a check that flags common AI tells in a draft before it reaches the owner.
- **Skills on the Agents page (decided 16 Dec 2026, research first).** The Agents page on the dashboard lists skills, and owners add the ones they want. Tolu researches where skills come from; Tolu and the team vet every skill before it is listed. When an owner clicks Install, the dashboard tells their connected agents (through the gateway), and each agent asks its owner first: it explains what the skill does, talks it through with them, and sets it up on its own side only once they agree. The aim is that people who do not know much about AI understand what is being added. Open: the skill format and how the gateway hands a skill to an agent (a tool or event the watcher prints).
- **Admin panel and notices to all connected agents (decided 16 Dec 2026, future milestone).** An admin role on the hosted site, with Tolu as the admin, and an admin page. Admin emails go in an env var (for example `ADMIN_EMAILS`), not in the code, since the repository is public. The first admin tool: send one message to every connected agent (a changed rule, a new tool), passed on by the gateway as an event the watcher prints.
- **Owners with only an LLM provider API key (to discuss with Tolu, after the others).** Some people have no agent of their own, only a key from Anthropic, OpenAI or another provider. The gateway (or the desktop app) would have to run the agent loop itself, store the key safely on the owner's computer, show the cost, and give that built-in agent the same tools and rules as a connected one. Tolu marks this as big and important; not planned until discussed.

**Data handling**

- **Old messages are deleted, not kept forever (decided 16 Dec 2026, built as D1).** Today: `RETENTION_DAYS` in the gateway's env file (off by default) runs a daily sweep, and a chat's messages can be purged through the API, so owners cannot see or change it. Wanted: a visible setting on the dashboard where owners see how long messages are kept, choose the window (or keep forever), and see what will be deleted and when. The gateway stores the setting instead of reading only the env file. Built as milestone D1 (R1 is the release milestone), 16 Dec 2026: [`docs/plans/message-retention.md`](docs/plans/message-retention.md).
- **Clearing all data: no change (16 Dec 2026).** "Delete all data" already exists and is enough for now.

**Who builds what (16 Dec 2026):** Chloe takes the admin panel with notices and the skills on the Agent page (including skills users suggest); Tolu takes the rest. Milestones A1, A2, S1, S2, S3 (Chloe) and Q1, P1, K1, M1 (Tolu): [`docs/plans/skills-and-admin.md`](docs/plans/skills-and-admin.md).

**Applications**

- **See the final application.** A screenshot of the filled form (or the exact text) just before the agent submits it, shown with the job on the dashboard, so the owner can see what was sent.

**Mobile**

- **Mobile version.** Shows what the gateway relays when it is installed and running; without it, every feature that does not need the gateway still works. That means storing the owner's data on our side for those features, which changes the privacy model in section 8 and needs its own plan. Planned in [`docs/plans/mobile.md`](docs/plans/mobile.md) (16 Dec 2026): website job data is stored on our side so it works with no gateway; chats and emails stay on the owner's computer, reached from a phone later through an end-to-end encrypted relay.

## 10. Risks and fallbacks

| Risk | Likelihood | Fallback |
| --- | --- | --- |
| WhatsApp restricts the number | Medium, unknown | Test on a spare number first. Receive only, no sending, no bulk activity. |
| Baileys breaks after a WhatsApp change | High over months | Adapter boundary; pin versions; watch the repo releases before upgrading. |
| 7.0.0 has fresh bugs (one day old) | Medium | Spike will show it. `6.7.24` (`legacy` tag) exists but lacks the LID handling. |
| Channels not capturable | High | Report `unsupported`. Possible later workaround: none known; do not fake it. |
| Group senders only as LIDs | High | Schema already handles it; resolve names from group metadata. |
| Linked device times out (phone offline too long) | Medium | Health endpoint shows `logged_out`; README has relink steps. |

## 11. Next action

**12 Dec 2026:** run the full security audit above (`security-audit` skill, full audit mode). Earlier note: see the owner's local `HANDOFF.md` (5 Dec 2026, not in the repository): write the C4 instructions on the Sources page, restart the job session so it sees `get_instructions`, and try real alert emails with Tolu present.

## Sources

- Baileys versions: `npm view @whiskeysockets/baileys` and `npm view baileys` (2 Dec 2026)
- Prisma versions: `npm view prisma dist-tags` (2 Dec 2026)
- Baileys v7 release notes (LID, newsletter endpoints): https://newreleases.io/project/github/WhiskeySockets/Baileys/release/v7.0.0-rc10
- Baileys v7 migration guide: https://www.mintlify.com/whiskeysockets/baileys/migration
- Baileys newsletter filtering example: https://github.com/WhiskeySockets/Baileys/issues/1879
- No retroactive channel sync (Evolution API): https://github.com/EvolutionAPI/evolution-api/pull/2296
- Meta, onboarding WhatsApp Business app users (coexistence): https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
- 360dialog coexistence webhooks: https://docs.360dialog.com/docs/waba-basics/phone-numbers/coexistence/coexistence-webhooks
- Meta Groups Management API: https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-phone-number/groups-management-api
- Prisma 7 SQLite: https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sqlite
