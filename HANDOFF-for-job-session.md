# Context for the job-application session

From the WhatsApp AI Gateway session. Updated 2 Dec 2026, when the local API went live (Milestone 3). Read this to know where job posts come from and how to fetch them.

## What the gateway is

A local service on Tolu's Windows PC (`C:\Users\PC\Documents\WEB DEV\PERSONAL PROJECTS\whatsapp-ai-gateway`). It is linked to Tolu's main WhatsApp number as a linked device and only reads. It never sends messages and does not apply to jobs. Applying is your job, done the way Tolu has already told you.

## The two sources

1. **The job group, "Reerac Group 5"** (`chatRole: "job_source"`). People paste job openings there. Treat these as third-party listings.
2. **Tolu's own second number** (`chatRole: "self"`). Tolu sends from it:
   - **forwarded job posts** found elsewhere (`isForwarded: true`), and
   - **personal context**: notes about themselves and their preferences.
   Treat `self` messages as Tolu speaking directly.

No other chats are stored.

## How to read them

The gateway must be running (`npm.cmd run dev` in the project folder). If a request fails to connect, ask Tolu to start it.

- Base URL: `http://127.0.0.1:4100/api` (this machine only)
- Auth header: `Authorization: Bearer <API_KEY>`. The key is the `API_KEY` line in the project's `.env` file. Read it from there; do not print it or copy it anywhere else.

Main calls:

```
GET /api/messages?role=job_source&limit=200                 all job-group posts, newest first
GET /api/messages?role=self&forwarded=true&limit=200        jobs Tolu forwarded
GET /api/messages?role=self&forwarded=false&limit=200       Tolu's own notes and context
GET /api/messages?role=job_source&after=2026-12-02T12:00:00Z   only posts newer than a time
GET /api/messages?q=developer                               text search (case-insensitive)
GET /api/health                                             is WhatsApp connected?
```

Responses are `{ "data": { "items": [...], "nextCursor": "..." | null } }`. If `nextCursor` is not null, call again with `&cursor=<nextCursor>` for the next page. Errors are `{ "message", "code" }`.

Each item:

```json
{
  "id": "stable id, use it to remember what you have already handled",
  "chatRole": "job_source | self",
  "type": "text | image | video | audio | document | ...",
  "text": "full post text, or the caption for media, or null",
  "links": ["https://..."],
  "emails": ["jobs@example.com"],
  "isForwarded": true,
  "sentAt": "2026-12-02T11:19:03.000Z",
  "origin": "live | offline | history",
  "editedAt": null,
  "deletedAt": null
}
```

## What to know about the data (as of 2 Dec 2026)

- **44 job-group posts**, from 1 Dec 09:26 UTC (Tolu's history in that group starts there) to now. 33 are text, 10 are images, 1 is another type. 20 contain a link and 11 an email.
- **37 self messages**, from 5 Nov. 30 are forwarded, but most of those are images, audio or video.
- **Image posts: only the caption is stored, not the image.** A flyer with no caption has `text: null`, so the job details in it are not available yet. Tell Tolu if such a post looks relevant. Reading text from images is planned.
- Posts can be apply-by-link, apply-by-email, or neither. `links` and `emails` are pulled from the text automatically; always check `text` too.
- The same job can be posted more than once. Use `id` to track what you have handled, and compare company plus role to spot reposts.
- If a post was deleted for everyone, `deletedAt` is set and `text` is null. Skip it.
- New posts arrive within seconds while the gateway runs. Posts sent while it was off are caught up when it restarts (`origin: "offline"`).
- No phone numbers or WhatsApp identifiers are returned, on purpose.

## Planned (not built yet)

- Structured job extraction (role, company, location, deadline, how to apply) and a `/api/jobs` list with statuses, so you can mark a job as applied in the gateway.
- Text extraction from image flyers.
