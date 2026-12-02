# WhatsApp AI Gateway

A local, read-only service that links to a WhatsApp account as a linked device, stores messages from chosen chats in SQLite, and serves them to AI agents through a local API. It never sends messages.

It uses [Baileys](https://github.com/WhiskeySockets/Baileys) 7.0.0, an **unofficial** WhatsApp Web library. It can break when WhatsApp changes, and using it carries some risk of the number being restricted. It is not a Meta product.

## What it captures

| Source | Status | Notes |
| --- | --- | --- |
| 1:1 chats | supported | Live, after being offline, and from history. |
| Groups | supported | Text and image posts. Images are downloaded and read with local OCR. |
| Channels | unverified | Not observed. Do not rely on it. |

Only **monitored** chats have their messages stored. Every other chat is listed (so it can be picked) but its messages are dropped.

- A group whose name contains `TARGET_GROUP_NAME` is monitored automatically with role `job_source`.
- Your other number is monitored with role `self`, either from `SELF_SEED_FILE` or when it sends the `SELF_MARKER` phrase ("testing 1 2 3").

## Setup (Windows, PowerShell)

PowerShell blocks `npm.ps1` on this machine, so the commands use `npm.cmd`.

```powershell
npm.cmd install
copy .env.example .env
```

Fill in `.env`: `AUTH_ENCRYPTION_KEY` and `API_KEY` (generator commands are in `.env.example`), `TARGET_GROUP_NAME`, and optionally `SELF_SEED_FILE`. Then create the database:

```powershell
npm.cmd run db:deploy
```

Start it and scan the QR code (WhatsApp > Linked devices > Link a device):

```powershell
npm.cmd run dev
```

On first link WhatsApp sends recent history. Messages from monitored chats are stored. To ask the phone for older messages of the job group, set `BACKFILL_PAGES` (for example 20) and restart once. The phone must be online.

See what is stored:

```powershell
npm.cmd run chats
```

## Local API

Base URL `http://127.0.0.1:4100/api`. Every request needs `Authorization: Bearer <API_KEY>`. Success is `{ "data": ... }`; errors are `{ "message", "code" }` with codes `UNAUTHORIZED` (401), `VALIDATION_ERROR` (400), `NOT_FOUND` (404), `WHATSAPP_UNAVAILABLE` (503), `INTERNAL_ERROR` (500).

The API binds to this machine only. Binding anywhere else requires `ALLOW_REMOTE=true`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | `{ status, whatsapp, lastMessageReceivedAt }` |
| GET | `/capabilities` | Support status per source type |
| GET | `/chats` | Chats. Query: `type`, `role` (`job_source`, `self`, `none`), `monitored`, `cursor`, `limit` |
| GET | `/chats/:id` | One chat |
| PATCH | `/chats/:id` | Body `{ "monitored": bool, "role": "job_source" \| "self" \| null }` |
| GET | `/chats/:id/messages` | One chat's messages. Query: `q`, `type`, `forwarded`, `after`, `before`, `cursor`, `limit` |
| DELETE | `/chats/:id/messages?confirm=true` | Delete that chat's stored messages |
| GET | `/messages` | Messages from all monitored chats. Query: `q` (searches text and image text), `chatId`, `role`, `type`, `forwarded`, `after`, `before`, `cursor`, `limit` |
| GET | `/messages/:id/media` | The downloaded image or document file (404 until downloaded) |
| GET | `/jobs` | Job posts. Query: `status` (`new`, `shortlisted`, `skipped`, `applied`, `duplicate`; default: all except duplicates), `source` (`job_source`, `self`), `cursor`, `limit` |
| GET | `/jobs/:id` | One job post |
| PATCH | `/jobs/:id` | Body `{ "status": "shortlisted" \| "skipped" \| "applied" \| "new", "note": string, "extracted": { ... } }` |
| POST | `/session/logout` | Body `{ "confirm": "LOGOUT" }`. Unlinks the device and stops the gateway |

Lists are newest first. `limit` is 1 to 200 (default 50). Pass the returned `nextCursor` as `cursor` for the next page; `null` means the end. `after` and `before` are ISO 8601 times. `q` is a case-insensitive text search (ASCII letters).

A message looks like this:

```json
{
  "id": "cmx...",
  "chatId": "cmx...",
  "chatRole": "job_source",
  "waMessageId": "3A69...",
  "type": "text",
  "text": "Backend Developer at Acme. Apply: https://acme.example/jobs/1",
  "links": ["https://acme.example/jobs/1"],
  "emails": [],
  "isForwarded": false,
  "fromMe": false,
  "quotedWaMessageId": null,
  "sentAt": "2026-12-02T11:19:03.000Z",
  "receivedAt": "2026-12-02T14:20:07.000Z",
  "origin": "history",
  "editedAt": null,
  "deletedAt": null,
  "media": null
}
```

`origin` is `live`, `offline` (caught up after the gateway was off) or `history`. WhatsApp identifiers (phone numbers, JIDs) are not returned. Messages also carry `ocrText` (text read from an image), `mediaStatus` and `mediaUrl`.

### Media, OCR and jobs

- **Media.** Images and documents from monitored chats are downloaded to `MEDIA_DIR` (default `data/media`, git-ignored), up to `MEDIA_MAX_MB`. Audio and video are not downloaded. The download key is stored encrypted and never returned.
- **OCR.** Images are read with local Tesseract (`tesseract.js` with the bundled English model). Nothing is downloaded at runtime and no image leaves the machine. Set `OCR_ENABLED=false` to turn it off.
- **Jobs.** Posts in the job group, and forwarded posts from the self number, become job entries when their text (caption plus image text) looks like a job: enough job words, or a job word plus a link or email. The filter is deliberately generous; the job session marks non-jobs `skipped`. An exact repost (same text after normalising case, spacing and emoji) is marked `duplicate` and points at the original with `duplicateOfId`. Reworded reposts are not caught.
- **Older media.** Messages stored before M4 had no download key. On start, the gateway asks the phone to resend recent messages of monitored chats so their keys can be attached (for 1:1 chats under both identities, which is what made the self chat answer). The newest message of each chat is the anchor and is not resent.

A job looks like this:

```json
{
  "id": "cmx...",
  "status": "new",
  "note": null,
  "extracted": null,
  "duplicateOfId": null,
  "post": {
    "messageId": "cmx...",
    "source": "job_source",
    "type": "image",
    "text": "caption, if any",
    "ocrText": "WE ARE HIRING\nBackend Developer ...",
    "links": [],
    "emails": ["careers@acme.example"],
    "isForwarded": false,
    "sentAt": "2026-12-02T11:19:03.000Z",
    "deletedAt": null,
    "mediaUrl": "/api/messages/cmx.../media"
  }
}
```

### Examples (PowerShell)

```powershell
$h = @{ Authorization = "Bearer $env:GATEWAY_API_KEY" }
Invoke-RestMethod -Headers $h "http://127.0.0.1:4100/api/messages?role=job_source&limit=50"
Invoke-RestMethod -Headers $h "http://127.0.0.1:4100/api/messages?role=self&forwarded=true"
Invoke-RestMethod -Headers $h "http://127.0.0.1:4100/api/messages?q=developer&after=2026-12-01T00:00:00Z"
```

## Development

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

Tests run against a temporary copy of the migrated database. `tests/fixtures/` holds redacted payloads captured from real Baileys 7.0.0 events; tests named "synthetic" use hand-written payloads for events not yet captured.

## Security and recovery

- `.env`, `data/` (the database with the encrypted session, and downloaded media) and `spike/data/` are git-ignored. Never commit them.
- The WhatsApp session is encrypted with `AUTH_ENCRYPTION_KEY`. Losing the key means scanning the QR code again.
- The SQLite file itself is not encrypted. Keep device encryption (BitLocker) on.
- Logs carry counts and internal ids, not message text or phone numbers. `BAILEYS_LOG_LEVEL` above `silent` can print raw identifiers.
- **Stop collecting:** stop the process. **Unlink:** `POST /api/session/logout`, or phone > Linked devices > Log out. **Start over:** delete `data/gateway.db`, run `npm.cmd run db:deploy`, start, scan again.
- If the gateway says "Logged out", the device was removed on the phone. Restart and scan a new QR code.
