# Context for the job-application session

From the WhatsApp AI Gateway session. Updated 2 Dec 2026 for Milestone 4 (jobs list, image text, media files). Read this to know where job posts come from and how to work through them.

## What the gateway is

A local service on Tolu's Windows PC (`C:\Users\PC\Documents\WEB DEV\PERSONAL PROJECTS\whatsapp-ai-gateway`). It is linked to Tolu's main WhatsApp number as a linked device and only reads. It never sends messages and does not apply to jobs. Applying is your job, done the way Tolu has already told you.

## The two sources

1. **The job group, "Reerac Group 5"** (`source: "job_source"`). People paste job openings there, as text or as image flyers. Third-party listings.
2. **Tolu's own second number** (`source: "self"`). From it Tolu forwards jobs found elsewhere (`isForwarded: true`) and sends personal context (notes, preferences). Treat `self` messages as Tolu speaking directly.

## Easiest: the MCP tools

If the `whatsapp-gateway` MCP server is registered (see the project README), use its tools instead of HTTP:

- `list_jobs` with `status: "new"` for jobs you have not handled yet
- `get_job` for one job
- `get_media` with a job's `post.messageId` to see the original flyer image yourself
- `update_job` to record `status`, `note` and `extracted`
- `list_messages` with `role: "self", forwarded: false` for Tolu's own notes
- `search_messages` to search by meaning, for example "remote backend roles" with `role: "job_source"`, or "what salary does Tolu want" with `role: "self"`
- `gateway_status` to check it is up

Voice notes are transcribed locally: their text is in `transcript` (English, can be imperfect).

The HTTP details below are the same thing underneath.

## Connecting

The gateway runs in the background (Windows scheduled task "WhatsApp AI Gateway", started at logon). If a request cannot connect, ask Tolu to start it (`Start-ScheduledTask -TaskName 'WhatsApp AI Gateway'`).

- Base URL: `http://127.0.0.1:4100/api` (this machine only)
- Header: `Authorization: Bearer <API_KEY>`. The key is the `API_KEY` line in the project's `.env`. Read it from there; do not print it or copy it elsewhere.
- Success is `{ "data": ... }`; errors are `{ "message", "code" }`. Lists return `{ items, nextCursor }`; pass `&cursor=<nextCursor>` for the next page until it is `null`.

## The workflow

**1. Get the jobs you have not handled yet:**

```
GET /api/jobs?status=new&limit=200
```

Each item:

```json
{
  "id": "job id, use it in PATCH",
  "status": "new",
  "note": null,
  "extracted": null,
  "post": {
    "source": "job_source | self",
    "type": "text | image | ...",
    "text": "post text or image caption",
    "ocrText": "text read from the image flyer, or null",
    "links": ["https://..."],
    "emails": ["jobs@example.com"],
    "isForwarded": false,
    "sentAt": "2026-12-02T11:19:03.000Z",
    "deletedAt": null,
    "mediaUrl": "/api/messages/<id>/media, or null"
  }
}
```

- Read `text` and `ocrText` together. Image text comes from local OCR and can have small errors (for example "Node. js"); check names, emails and links carefully before using them.
- If `mediaUrl` is set, you can fetch the original image or document with the same auth header (`GET http://127.0.0.1:4100<mediaUrl>`) and look at it yourself. Do this when the OCR text looks garbled or a detail matters.
- `links` and `emails` are pulled from both texts automatically.
- If `deletedAt` is set, the poster deleted it; skip it.

**2. Record what you did, so the gateway never offers it again:**

```
PATCH /api/jobs/<id>
{ "status": "applied", "note": "Applied via company site", "extracted": { "role": "...", "company": "...", "deadline": "2026-12-15" } }
```

- `status`: `shortlisted`, `skipped`, `applied`, or back to `new`.
- `note`: free text, up to 2000 characters (why skipped, where applied).
- `extracted`: what you worked out, as flat fields (strings, numbers, booleans, null, or lists of strings; up to 40 fields). Stored as given.

**3. Tolu's own context:**

```
GET /api/messages?role=self&forwarded=false&limit=200
```

## What to know (as of 2 Dec 2026)

- **41 new jobs**: 40 from the group (31 text posts, 9 flyers read with OCR) and 1 forwarded from the self number. 1 exact repost is marked `duplicate` and hidden from the default list (`GET /api/jobs?status=duplicate` shows it).
- The job filter is deliberately generous: some entries may be chatter or adverts. Mark those `skipped`.
- Reposts are marked `duplicate` when the text is the same, the specific apply link is the same, or at least 80% of the words match. Heavily reworded reposts can still slip through; compare company plus role before applying twice.
- For a long-running watcher, `GET /api/events` streams `job.created` events (ids only); otherwise just check `status=new` when you start.
- Tolu's history in the group starts on 1 Dec 2026; there is nothing older to fetch.
- The self number's older forwarded images (November) were read but contain no job words, links or emails, so they are not in the jobs list. They are available through `GET /api/messages?role=self&type=image` with their `ocrText` and `mediaUrl` if Tolu says one of them matters.
- One group image (the newest post as of the last restart) has no image text yet; it will be read once the gateway gets its download key.
- New posts are processed within seconds while the gateway runs. Posts sent while it was off are caught up on restart.
- No phone numbers or WhatsApp identifiers are returned, on purpose.
