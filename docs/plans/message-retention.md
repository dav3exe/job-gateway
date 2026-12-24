# Message history setting on the dashboard (milestone D1, planned 16 Dec 2026)

Asked for by Tolu on 16 Dec 2026: owners should see, and choose, when old messages are deleted, instead of it being a hidden setting in the env file.

## Today

- `RETENTION_DAYS` in the gateway's `.env` (default 0, off). Only someone who edits the env file can see or change it.
- When it is above 0, `RetentionService.sweep()` (`src/services/retention.service.ts`) runs a minute after start and then every 24 hours (`src/server.ts`). It deletes messages older than the window, with their job rows (cascade), and media files no message points to. Chats stay. Posts of jobs marked `shortlisted`, `applied`, `contacted` or `replied` are kept (`KEEP_JOB_STATUSES` in `src/models/message.model.ts`).
- `DELETE /api/chats/:id/messages` purges one chat (owner only, needs a confirm query), keeping the same posts the sweep keeps. No dashboard button.
- Nothing tells the owner when a sweep ran or what it deleted.
- The hosted dashboard reads the gateway from the browser and stores no messages itself, so this is a gateway setting only.

## What the owner gets

A **Message history** card on the Gateway page:

- **Keep messages for:** Forever, 30 days, 90 days, 6 months, 1 year (a shadcn Select).
- One plain line on what is always kept: chats, and posts of jobs you shortlisted, applied to or contacted.
- **Before saving a shorter window:** "This will delete about 1,240 messages and 85 files now." Saving opens a confirm dialog (shadcn AlertDialog) whenever something would be deleted. Choosing Forever, or a longer window, saves without a confirm.
- **Status line:** "Last cleaned 15 Dec, 09:12: 320 messages and 12 files deleted. Next: 16 Dec, 09:12." Or "Never cleaned" when it has not run.
- **Clean now** button for when a sweep is due but the owner wants it straight away (same confirm).
- Loading, error and toast states like the other Gateway page cards. Responsive at 390, 768, 1024, 1280 and 1920 px.

Agents cannot read or change this setting (owner only, like purge).

## Gateway changes

1. **Store the setting in the database.** New model `GatewaySetting` (one row, `id "gateway"`): `retentionDays Int?`, `lastSweepAt DateTime?`, `lastSweepMessages Int?`, `lastSweepFiles Int?`, `updatedAt`. `retentionDays` null means "not set on the dashboard yet": use `RETENTION_DAYS` from the env file, so existing installs behave as before until the owner picks something. 0 means keep forever. Migration added.
2. **Service.** `RetentionSettingsService`: `get()` (effective days, where it came from, last sweep, next sweep), `preview(days)` (counts what a sweep with that window would delete now, using the same filter as `sweep()`, so the two cannot drift: move the filter into one shared function), `set(days)`, `runNow()`.
3. **Kept statuses.** Add `contacted` and `replied` to `KEEP_JOB_STATUSES`, so opportunities the agent already reached out to are kept as a record too, matching what the card says.
4. **Scheduler.** Always schedule the daily check in `src/server.ts`; each run reads the current setting, so a change on the dashboard takes effect without a restart. Saves the result to `GatewaySetting`. Guard against two sweeps at once (Clean now during a scheduled one).
5. **Endpoints** (owner key or paired browser only; Zod on everything; `{ data }` and `{ message, code }`):
   - `GET /api/settings/retention`: `{ days, source: "dashboard" | "env", keeps: [...], lastSweep: { at, messages, files } | null, nextSweepAt }`
   - `GET /api/settings/retention/preview?days=90`: `{ messages, files }`
   - `PUT /api/settings/retention` `{ days }`: `days` is 0 or one of the offered values (30, 90, 182, 365); anything else is 400.
   - `POST /api/settings/retention/run`: runs a sweep now, returns `{ messages, files }`; 409 if one is already running.
6. **Events.** Emit `retention.swept` on the events stream so an open dashboard refreshes its status line.

## Dashboard changes

- `dashboard/src/app/(app)/gateway/`: a `message-history-card.tsx` component on the Gateway page.
- A `useRetention` hook with React Query: one key family `['retention']`, preview keyed by days, invalidated after save and Clean now. Reads go straight from the browser to the gateway with the paired secret, like the other pages.
- Zod schema for the response mirroring the gateway's.

## Docs and tests

- README (`RETENTION_DAYS` section), `.env.example` comment: the env value is only the starting default; the dashboard setting wins once saved.
- `docs/testers.md`: where to find the setting.
- Tests: settings service (env fallback, 0, set), preview counts equal what sweep deletes, kept statuses survive, the PUT validation, owner-only (agent key gets 403), Clean now while a sweep runs gets 409.

## Decisions made while planning (say if you want them changed)

- **Existing installs keep their current behaviour** (whatever `RETENTION_DAYS` says, usually Forever) until the owner picks a window. No data is deleted by the update itself.
- **New installs start at 90 days**, shown on the card so it is never a surprise. Your note said we should not keep messages forever; 90 days keeps recent job posts searchable.
- **Fixed choices, not any number of days**, so the card stays simple.
- **Per chat delete (purge) stays API only** in this milestone; a button on a chat in Messages can come later.

## Order of work

1. Gateway: model, migration, shared filter, service, kept statuses, scheduler, endpoints, events, tests.
2. Dashboard: hook, schema, card on the Gateway page, width checks.
3. Docs.
4. One PR into `dev`.

## As built (16 Dec 2026)

- The "Forever" choice is labelled **Never delete** (Tolu asked that it always be offered, even though new installs start at 90 days).
- The choices are a dropdown (the dashboard's Select), as Tolu asked; it was radio buttons for a moment.
- The confirm is inline in the card ("Saving deletes 714 messages and 281 files now. They cannot be brought back." with Delete and save, Cancel), not a dialog.
- No `retention.swept` event: the agent's watcher would wake for something only the owner cares about. The card asks again every 3 seconds while a clean-up runs instead.
- **Clean now** has no confirm of its own: it only deletes what the daily clean-up would delete anyway with the window already saved.
- Saving and Clean now wait up to 2 minutes in the browser, since a first clean-up of a long history can take a while.
- Existing gateways are told apart from new installs by the migration: it adds the settings row only where the `Chat` table has rows.
