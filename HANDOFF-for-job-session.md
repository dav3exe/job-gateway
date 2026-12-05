# Context for the job-application session

From the WhatsApp AI Gateway session. **Updated 5 Dec 2026.** The gateway now reads WhatsApp and Telegram, takes jobs agents report from websites, and can read job alert emails. Read this to know where jobs come from, how to work through them, and what you may and may not do.

## What the gateway is

A local service on Tolu's Windows PC (`C:\Users\PC\Documents\WEB DEV\PERSONAL PROJECTS\whatsapp-ai-gateway`). It reads Tolu's chats as Tolu's own linked account and **never sends anything**: no WhatsApp or Telegram messages, and alert emails stay unread. It does not apply to jobs. Applying is your job, done the way Tolu has told you. Tolu watches and steers your work on a local dashboard (http://127.0.0.1:4200).

## Where jobs come from

Every job has `post.platform` and `post.source`:

| `post.platform` | `post.source` | What it is |
| --- | --- | --- |
| `whatsapp` | `job_source` | Posts in watched WhatsApp groups (today: "Reerac Group 5"). Third-party listings, text or image flyers. |
| `whatsapp` | `self` | Tolu's second number: forwards (`isForwarded: true`) and notes. Treat `self` as Tolu speaking directly. |
| `telegram` | `job_source` | Posts in watched Telegram groups and channels (today: 10, mostly Web3 and remote job channels). |
| `telegram` | `self` | Tolu's Telegram **Saved Messages**: forwards and notes, like the WhatsApp second number. |
| `web` | `website` | Jobs **you** (or Tolu) reported from a website, with `post.url` and often a `sourceId`. |
| `email` | `website` | Jobs read from LinkedIn or Indeed **alert emails** (off until Tolu sets it up). |

`post.chatName` names the group, channel or site. Other people's Telegram DMs are never stored.

**As of 5 Dec 2026:** 322 `new` jobs (nearly all from Telegram channels), 79 skipped, 1 shortlisted, 254 reposts marked `duplicate` and hidden by default. Expect many Telegram jobs per day.

## Use the MCP tools

The `whatsapp-gateway` MCP server (see the project README) wraps the API. It reads `AGENT_API_KEY` from the project's `.env`, so everything you create is recorded as `createdBy: "agent"`. **If you do not see the tools below, restart your session** so the MCP server reloads.

| Tool | Use |
| --- | --- |
| `gateway_status` | Is the gateway up, which apps are connected |
| `list_jobs` | Jobs by `status` (`new` = not handled yet), `source`, `platform` (`whatsapp`, `telegram`, `web`, `email`; one or several, comma-separated), `sourceId`; paginated with `cursor` |
| `get_job` | One job with its full text and image text |
| `update_job` | Record `status` (`shortlisted`, `skipped`, `applied`, or back to `new`), `note`, `extracted` |
| `report_job` | Record a job you found on a **website**: `url`, `title`, `description` (the listing text), optional `company`, `location`, `postedAt`, `sourceId`, `status`, `note`, `extracted`. Safe to repeat: the same listing url returns the stored job. A repost of a job already listed comes back as `duplicate` with `duplicateOfId`; record your action on that original with `update_job`. |
| `list_sources` | Websites to search, each with `searchFor` (what Tolu wants there), `enabled`, and when it was last searched |
| `add_source` | Add a job website (fails with CONFLICT if it exists) |
| `report_source_check` | After searching a source: a short note (how many jobs reported, or why you could not) |
| `list_messages` | Raw messages; `role: "self", forwarded: false` gives Tolu's own notes; filter with `platform` |
| `search_messages` | Search by meaning across WhatsApp and Telegram posts, flyer text, voice transcripts **and website and email jobs** (job results come back as `job` items). Filter with `role` and `platform` (one or several of `whatsapp`, `telegram`, `web`, `email`). |
| `get_media` | The original flyer image of a post (`post.messageId`), when the image text is unclear |

## Workflow

1. **Chat jobs:** `list_jobs` with `status: "new"` (filter by `platform` if you like). Read `post.text` and `post.ocrText` together; image text comes from local OCR and can have small errors, so check names, emails and links (use `get_media` when it matters). Voice notes are transcribed locally (`transcript`, English, can be imperfect). Then `update_job` with what you did and why.
2. **Website sources:** `list_sources`, then for each enabled source search the site for what `searchFor` says, `report_job` each fitting listing with that `sourceId`, and finish with `report_source_check`.
3. **Tolu's own context:** `list_messages` with `role: "self", forwarded: false` (WhatsApp notes and Telegram Saved Messages), or `search_messages` with `role: "self"`, for example "what salary does Tolu want".

## Rules

- **Never create accounts, accept terms or solve CAPTCHAs** on a website. If a site needs a login, stop, ask Tolu to sign in, and say so in `report_source_check`.
- Before applying, compare company plus role with jobs already `applied`: reposts are caught when the text is the same, the specific apply link is the same, or about 80% of the words match, but heavily reworded ones can slip through.
- The job filter is deliberately generous: chatter, adverts and courses end up as jobs too. Mark those `skipped` with a short note.
- Some Telegram channels are not job boards. **C4** posts newly launched Web3 projects rather than job posts. Tolu treats a new project as an opportunity (its team is not complete yet) and reaches out directly (email, X) rather than applying. Until per-source instructions exist in the gateway, for C4 posts: note the project, its X account or email in `extracted`, and mark it `shortlisted` with a note "new project, reach out" instead of skipping it.
- Your key cannot unlink devices, delete stored messages, remove sources or change which chats are watched. Those are Tolu's.
- No phone numbers or chat identifiers are returned, on purpose.

## HTTP (same thing underneath)

- Base URL `http://127.0.0.1:4100/api`, header `Authorization: Bearer <AGENT_API_KEY>` from the project's `.env`. Read it there; never print it or copy it elsewhere.
- Success is `{ "data": ... }`; errors are `{ "message", "code" }`. Lists return `{ items, nextCursor }`; pass `cursor` for the next page until it is `null`.
- `GET /api/jobs?status=new&platform=telegram`, `PATCH /api/jobs/<id>`, `POST /api/jobs`, `GET /api/sources`, `POST /api/sources/<id>/checks`, `GET /api/search?q=...&platform=web,email`.
- `GET /api/events` streams `job.created` events (ids only) for a long-running watcher.

## Running

The gateway and dashboard run in terminal tabs Tolu starts (`npm.cmd start` in the project folder and in `dashboard/`). The background scheduled task is currently **disabled** by Tolu's choice. If a call cannot connect, ask Tolu to start the gateway.

## Coming next (not built yet)

Per-source and per-platform **instructions for you**, written by Tolu on the dashboard (for example the C4 rule above, or "only index WhatsApp at night"), delivered through the API and MCP.
