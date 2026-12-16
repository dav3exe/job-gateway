# UI redesign plan (draft, 9 Dec 2026)

**Status:** being written page by page from Dave's instructions. Pages not listed yet are still to come.

## What this is

The dashboard is moving to the simpler layout of the **"Job gateway · Mockup 1"** artifact (https://claude.ai/artifact/VynHpscxDCffS3KxJzcg9K), because people found the current dense UI scary. Each page will be built by a different teammate, working with their own AI model, so each page section below is meant to stand on its own.

## Rules for every page

- **Build on the current code**, not on the mockup's HTML. The mockup shows layout and wording only; data, routes, server actions, Zod schemas and the gateway API stay as they are in the repo. Where the mockup shows something the code cannot back yet, raise it before inventing data.
- **Keep our design system**: tokens, the Module component (red tab header), the shadcn/ui components in `dashboard/src/components/ui/`, square corners, ink, red only where `DESIGN.md` allows it. The mockup already uses the same look; follow the layout, not any one-off style.
- **Reuse every component that already exists; never invent a second version** (also in `CONTRIBUTING.md`, Design rules). If the dashboard already has it (`Pager`, `Module`, `StatusBadge`, `TimeAgo`, `SourceMultiSelect`, `CopyCommand`, `FormField`, the media dialog, everything in `components/ui/`), use it; if it does not quite fit, add a prop or variant to it. The same thing must never look or behave two ways on the site.
- **The top nav bar and top status bar stay as they are in the current code**, except that Home and Jobs are now two tabs, as in the mockup (Dave, 12 Dec). Do not copy the mockup's nav styling or its "WhatsApp connected · Agent working" bar.
- **Any agent, any provider.** Name Claude Code only as an example ("Claude Code, Codex or any agent that can run commands"). The mockup still says "Open Claude Code" and shows the old `whatsapp-gateway` MCP name and a fixed folder path; do not copy those. The MCP server is `job-gateway`.
- **Width: one wide column for every page** (Dave, 11 Dec, replacing the 9 Dec split): every page uses the width Messages and Search had (1536 px), so the pages line up when moving between them.
- **The page shell: the mockup's look is the rule** (Dave, 9 Dec, evening). Every rebuilt page wraps its content in the `page-shell` class: the mockup's grey page behind white modules, a 1536 px column on every page (Dave, 11 Dec: the width Messages and Search had; it replaced the 1280 px column and the separate `is-wide`), 24 px between modules, its roomier rows and its text sizes (reading text 15 px, notes 13, labels 12, module heads 15, page title 32 px, 26 on phones). Details in `DESIGN.md`, Layout, "Page shell". This replaces "keep today's sizes": follow the mockup's sizes and spacing, still with our tokens, components, red rules and square corners. The Gateway page is the first one in it.
- **Every page responsive**: check 390, 768, 1024, 1280 and 1920 px; no sideways scroll; loading, empty and error states; keyboard and focus as today.
- PRs go into `dev`; run gateway and dashboard tsc, lint, tests and builds before asking for review. Each PR describes what changed, page by page, with screenshots of every changed place at 390, 768, 1024, 1280 and 1920 px (see `CONTRIBUTING.md`, Pull requests and review).

## Who does what, and in what order

Four people. Pages that link to each other or share data go to the same person, so each person can work without waiting on another.

| Person | Pages | Why together |
| --- | --- | --- |
| **Dave** | Gateway (server) milestone, the **Gateway page** and the **Sources page** | Sources and Gateway are tied: per-source instructions are edited in Gateway's "For" dropdown and Sources links into it; Connect Telegram opens Gateway's checklist; Sources needs the new pictures, logos, per-inbox instructions and chat counts, all from Dave's own milestone. It is the most technical page. |
| **Hamzat** | **Home**, the new **Jobs** page, and the onboarding UI (Home's First visit, onboarding step 3 docs) | Home and Jobs share data, components and links ("See all", count tiles, job rows). First visit is the onboarding. |
| **Trinity** | **Search** and **Messages** | Search opens results in Messages ("Show in the chat"); both show messages, voice notes and chat pictures. |
| **Seyi** | The **shared pieces** first, then the **Agent** page | The shared pieces are small and everyone needs them, so they come first and fast. The Agent page is light and links out to Jobs and Gateway only by URL. |

**Order, so nobody waits:**
1. **Day one, at the same time:** Seyi builds the shared pieces (below) and opens a small PR for them alone; Dave publishes the **shape** of the new gateway data (field names and routes for pictures, logos, chat last message, jobs this week, `since` counts) in this file before building it. Hamzat and Trinity start on layout with today's components.
2. As soon as the shared-pieces PR is merged, everyone switches to it. The source picture component falls back to today's icon, so pages work and can be merged before Dave's pictures exist; they light up when his milestone lands.
3. Pages merge in any order; none needs another page to be finished, only the agreed URLs below.

**Links agreed up front** (each page builds its own side; the target page reads these):
- Jobs: `/jobs?status=<status>&job=<id>` and `/jobs?view=opportunities`
- Messages: `/messages?chat=<id>&message=<id>` and the filters `?filter=all|groups|yours|voice`
- Gateway: `/gateway#setup` (checklist), `/gateway#setup-telegram` (its Telegram line), `/gateway?for=<general|whatsapp|telegram|web|email|chat:<id>|site:<id>|inbox:<id>>#instructions`
- Agent: `/agent?status=<status>` and `/agent#approval`

**The onboarding pieces are shared between Hamzat and Dave:** Hamzat owns the step components (used by Home's First visit); Dave's Gateway page shows the same checklist with them. Hamzat puts them in `components/` early so Dave can reuse them.

**Teammates work on the dashboard UI only.** Do not change the gateway (`src/`, `prisma/`, the API or the MCP server). Everything the new UI needs from the gateway is built first in Dave's milestone below; if a page still needs something from the gateway, ask Dave instead of adding it.

### Dave's milestone (first, right after this plan)

Gateway work the new pages depend on, built and merged before the UI work uses it, even before any page can show it:

1. **Source pictures.** For every watched chat: the WhatsApp group, contact or channel picture (Baileys `profilePictureUrl(jid, 'preview')`, channels from `newsletterMetadata`), and the Telegram group or channel photo (`chat.photo.small`). For every job website: its logo, fetched from the site itself (`<link rel="icon">`, else `/favicon.ico`), never through a third-party favicon service. Stored on this computer (for example `data/avatars/`), refreshed about daily (WhatsApp links expire), missing or hidden pictures recorded as none, and served through an owner-only route (for example `GET /api/chats/:id/picture` and `GET /api/sources/:id/logo`, short cache). Each chat and site in the API says whether it has a picture, so the UI knows when to fall back to the icon. Routes go in the README table and `docs/agent-guide.md`; tests for fetching, fallback and the owner-only rule.
2. **Instructions and Sending choice per alert inbox** (`instructions` and `sendPolicy` on the email account, a migration that only adds columns, included in `GET /api/instructions` and `effectiveSendPolicy`), so every source can be given instructions.
3. **Chat list data for Messages and Sources.** `GET /api/chats` returns `messageCount` only. The new chat list needs each chat's **last message (a short preview) and its time**, and Sources' "N jobs this week" needs **jobs found in that chat in the last 7 days**. Add them to the chat list response (checked in `src/services/chat.service.ts`, 9 Dec).
4. **Counts for a time window, for Home's summary line** ("7 new jobs arrived overnight… since yesterday it applied 2 and skipped 5"). `GET /api/jobs/summary` returns totals only (checked in `job-query.service.ts`). Add an optional `since` (for example jobs created, and decisions made, since a time) so Home can say what changed since the owner's last visit or since yesterday.
5. **The setup-script test from onboarding step 3** (runs `npm run setup` on an empty folder: keys generated, nothing printed, an existing `.env` left alone). It lives in the gateway's `tests/`, so it is Dave's, not the Home person's.
6. **Check, not yet confirmed:** the Gateway "For" dropdown lists every watched source, but `GET /api/instructions` only returns sources that already have instructions. Loading a source with none (from the chats and sources lists) and saving through the existing `PATCH /api/chats/:id` and `PATCH /api/sources/:id` looks enough, but this has not been tried. Confirm before the editor is built.
7. Anything else a page turns out to need from the gateway: the teammate asks Dave; it is added here.

### The data shape (published 9 Dec, before it is built)

Build against these names now. Until Dave's milestone is merged the fields are missing, so treat a missing field as "none" (optional chaining, and optional calls ending in `.catch(() => null)`, as today). Fields are only ever added, never renamed. Items under **Open** are not decided yet: do not build on them.

**1. Pictures and logos** (Sources, Messages, Gateway "For" dropdown)
- Gateway, owner key only (the agent key gets 403):
  - `GET /api/chats/:id/picture`: the chat's picture (group, channel or contact photo). `GET /api/sources/:id/logo`: the website's logo. Both answer the image with `Cache-Control: private, max-age=300`, or 404 `NOT_FOUND` when there is none.
  - Each chat adds `hasPicture: boolean` and `pictureUpdatedAt: string | null`; each source adds `hasLogo: boolean` and `logoUpdatedAt: string | null`.
  - Only watched chats get pictures (see Open, b). Alert inboxes have no picture; they keep the envelope icon.
- Dashboard, the only URLs the browser uses (session-checked, like `/media/[messageId]`): `/pictures/chats/[id]` and `/pictures/sources/[id]`, with `?v=<pictureUpdatedAt>` (or `logoUpdatedAt`) so a refreshed picture is not served from the cache. A 404 passes through.
- The shared source picture component (Seyi) takes the chat or site with its `platform`, `type` and `hasPicture` or `hasLogo` and its updated time, shows the picture when there is one, and falls back to today's icon when there is none or the image fails to load. It works before the milestone: no field means the icon.

**2. Chat list** (`GET /api/chats` and `GET /api/chats/:id`, each chat adds)
- `lastMessage: { id, type, preview, sentAt, fromMe, isForwarded } | null`: the newest stored message. `preview` is its first 120 characters (text, else text read from the image, else the voice transcript), or null when it has none (then show the type word, for example "Voice note"). Null for unwatched chats, which store no messages.
- `lastMessageAt: string | null`: when that message was sent (kept on the chat, indexed, so the list can sort by it).
- `jobCount: number`: jobs and leads found in this chat, duplicates left out.
- `week: { jobs: number, leads: number }`: jobs (`kind=job`) and leads (`kind=opportunity`) whose post was sent in the chat in the last 7 days, duplicates left out (by post time, not when the gateway found them: a chat caught up from its history did not post all of it this week; changed 9 Dec after trying it on real data). Both counts include leads picked out of a digest in this chat.
- New query options: `sort=recent` (newest message first, chats with none last; the default stays `created`), `type` accepting several values (`type=group,channel` for the Groups filter), and `suggested=true` (unwatched chats whose name contains jobs, job, hiring, talent, careers, vacancies or recruit; each such chat adds `matchedWord`, for the "jobs" tag on Sources).
- The list response adds `total`: how many chats match the filters across all pages (for "407" and "3 watched").

**3. Messages** (`GET /api/messages` and `GET /api/chats/:id/messages`, each message adds)
- `job: { id, title, status } | null`: the job or lead this message became, for "Became a job: …" (title is the job's role, else null).
- `media.seconds: number | null`: a voice note's length, from WhatsApp and Telegram, for the "0:42" before it plays. Null for notes stored before the milestone.

**4. Alert inboxes: instructions, Sending and their jobs**
- Today a job from an alert email does not record which inbox it came from, so neither per-inbox Sending nor "177 jobs" per inbox can work. The migration (columns only) adds `EmailAccount.instructions`, `EmailAccount.sendPolicy` and `JobPost.emailAccountId` (kept as null when the inbox is removed; its jobs stay).
- `PATCH /api/email-accounts/:id` (owner only, as now) accepts `instructions` and `sendPolicy`. Each inbox adds `instructions`, `sendPolicy`, `effectiveSendPolicy` and `jobCount`.
- A job adds `post.inboxId: string | null`. An email job's `effectiveSendPolicy` follows its inbox, then Alert emails, then General.
- `GET /api/instructions` adds `inboxes: [{ id, instructions, sendPolicy, effectiveSendPolicy }]` for inboxes with their own instructions or Sending, **without the address**: agents never see inbox addresses (they join on `post.inboxId`). The dashboard takes names and addresses from the owner-only `GET /api/email-accounts`.
- Jobs found before the milestone cannot be matched to their inbox: their `inboxId` is null (they follow Alert emails), and an inbox's `jobCount` counts from the milestone on.

**5. Home's summary line** (`GET /api/jobs/summary`)
- New optional `since=<ISO time>`. The response then adds `since: { at, created, decided: { shortlisted, applied, skipped } }`: jobs found after that time (duplicates left out), and jobs decided after it, by their current status. A job shortlisted and then applied counts once, as applied. Home keeps the owner's last visit itself (in the browser), not the gateway.

**6. The Gateway "For" dropdown** (Dave's page)
- No new route if item 6 of the milestone holds: the list comes from `GET /api/chats?monitored=true`, `GET /api/sources` and `GET /api/email-accounts`, and saving uses `PUT /api/instructions/:platform`, `PATCH /api/chats/:id`, `PATCH /api/sources/:id` and `PATCH /api/email-accounts/:id`.

**Decided (Dave, 9 Dec, evening)**
- **a. Sender names in Messages: yes.** Messages show who sent each post ("Seun: Applied…" in the chat list, "Kemi" on a bubble). This needs gateway work in Dave's milestone: store the sender's display name for messages in watched chats only (WhatsApp `pushName`, Telegram first and last name), never their phone number or id, and add `senderName: string | null` to each message and to the chat list's `lastMessage`. Until it lands, show no sender label (your own messages say "You").
- **b. Unwatched chats on Sources: the default.** Suggested and All chats show the app's icon and no "Active …" line; nothing more is stored about chats that are not watched.

## Home page (Hamzat)

**Follow the mockup's Home page** (both "Daily use" and "First visit" states), with these differences:

1. **Gateway box: keep ours.** Do not use the mockup's Gateway box (WhatsApp / Your agent / Email alerts / Last job found). Keep the information our current Gateway module on the Jobs page shows (`dashboard/src/app/(app)/page.tsx`, the `Module title="Gateway"` with a Details link to `/gateway`):
   - WhatsApp state, **only when it is not connected** (connection is already in the top bar, so it is not repeated)
   - Last job found
   - Agent last decided
   - Drafts to approve (link to the drafts waiting, or "None waiting")
   - Jobs stored (jobs and reposts)
2. **Home lives at `/`**, under its own **Home** nav tab, before Jobs, as in the mockup (Dave, 12 Dec, replacing the 9 Dec choice of keeping it under the "Jobs" label, which mixed Home and the jobs list into one tab): it replaces what `/` shows today. The full jobs list and selected job (today's `/`) move to the new Jobs page at `/jobs` (see below), where "See all" links.
3. **The "Needs you" bar can be closed.** The owner may want to ignore it (for example a draft email to review). Add a close button (accessible name such as "Dismiss"); dismissing hides that item only. A new item that needs the owner shows the bar again. Remember dismissals per item in the browser (cookie or local storage), not in the gateway.
4. **Everything else follows the mockup:** greeting and one-line summary of what changed (the dashboard stores no owner name, so the greeting has no name, e.g. "Good morning.", unless Dave adds a name setting; the "since yesterday" counts need item 4 of Dave's milestone), the five counts (New, Shortlisted, Applied, Skipped, Duplicates), New jobs (a few rows, then "See all"), What your agent did (recent decisions with their reasons).

### First visit = our onboarding

The mockup's "First visit" Home ("Welcome. Let's find your first jobs." with the Get set up steps and the three empty-state cards) **is our onboarding**, and must run on what is already built, not on mock data:

- **Already built (merged in PR #6):**
  - `GET /api/onboarding` (owner key): every setup step's state, worked out from stored data. Steps: `whatsapp`, `chats`, `inboxes` (optional), `sites` (optional), `instructions`, `agent`.
  - `GET /api/session/link-code` + dashboard route `/api/link-code`: the WhatsApp QR code as SVG, never cached.
  - `LinkWhatsAppDialog` (`dashboard/src/components/link-whatsapp-dialog.tsx`): the QR dialog with live states.
  - `SetupChecklist` (`dashboard/src/components/setup-checklist.tsx`), currently on the Gateway page, with Hide/Show checklist (cookie `setup_hidden`) and a count on the Gateway tab.
  - `CopyCommand` for the agent command; the Telegram login line while Telegram is off.
- **Join them into the mockup's flow:** the Link WhatsApp step opens our QR dialog; Choose chats uses the real chat list and Watch action (the mockup's suggested chats come from chat names mentioning jobs, hiring or talent); Connect your AI agent uses our wording (any agent) and the real `agent:wait` command, and turns Done when an agent is listening (as `/api/onboarding` reports). Keep the instructions step (it is required in our onboarding even though the mockup shows three steps) and the optional inboxes and sites steps, or fold them into "More places to look"; keep the state words (Done, Needs you, Waiting, Optional) and the progress count.
- **When Home shows First visit:** until the first job arrives (`/api/onboarding` `firstJob`). Changed while building it (10 Dec): "not complete" would also cover an owner with hundreds of jobs who has not written instructions yet, so once jobs exist Home shows Daily use and any required step still left appears in the Needs you bar, linking to the checklist on the Gateway page. The checklist also stays on the Gateway page (Dave, 9 Dec), hideable and shown again from there, and goes away by itself once setup is complete.
- **Finish onboarding while there:** whatever the flow still lacks can be completed in this work, in our design. Known open items (onboarding step 3 in `PLAN.md`): README quick start and CONTRIBUTING setup section, and DESIGN.md entries for the checklist, the First visit flow and the QR dialog. (The setup-script test is gateway code, so it is in Dave's milestone.)

## Jobs page (new; Hamzat)

The mockup splits today's `/` into Home and a separate Jobs page. **We have no Jobs page yet: create it**, at **`/jobs`**, built by whoever builds Home (the two share data and components).

**Follow the mockup's Jobs page as it is, and make all of it work with real data**, with one difference:

- **No keyboard hint bar.** Remove the strip under the list ("J K move · S shortlist · A applied · X skip · U undo"). The dashboard has no keyboard shortcuts today, and none are added.

What "functional" means here, using what already exists (today's `/` page, `dashboard/src/app/(app)/page.tsx`, does all of this in the dense layout; move it, do not rewrite it):

- **Jobs / Opportunities tabs** with live counts (`gateway.summary(kind)`).
- **Status filter** New, Shortlisted, Applied, Skipped, Duplicates with counts, and the **"From all sources" picker** (the existing `SourceMultiSelect`). Filters, the selected job and paging live in the URL, as today.
- **List** of jobs with time, title, company, place and source (chat, website, alert email or "Forwarded by you"), with paging when there are more than one page.
- **Selected job** on the right (stacked under the list on phones): title, company, place; **Shortlist, Mark applied, Skip** (the existing `setJobStatus` server action, with the pressed state showing the current status); the full post; text read from a flyer, marked "may contain errors", with **Open the original flyer** (the existing media dialog); Apply via, Deadline, Found in, Found. "Not decided yet" or the decision in the module header.
- **Opportunities tab:** the mockup's simple "Leads to reach out to" list (source, contact, To contact / Contacted / Replied), backed by `kind=opportunity`. Approving drafts moves to the Agent page in the mockup; keep a link from a lead with a draft waiting to where it can be approved, so nothing becomes unreachable.
- **Links in:** Home's "See all" opens `/jobs` with that status, and a job row on Home opens `/jobs` with that job selected. Home's five count tiles switch Home's own list in place instead (Dave, 12 Dec, replacing "the tiles open `/jobs`").
- **Nav:** the "Jobs" tab opens `/jobs` and is current there; Home has its own tab at `/` (Dave, 12 Dec).
- Loading, empty ("No new jobs" with what fills the list) and error states, as on today's page.

## Agent page (Seyi)

Today the Agent page only lists the agent's decisions. The mockup makes it the place to **work with your agent and see what it is doing**. **Follow the mockup's Agent page ("Your agent") and keep everything it adds**, running on real data (no sample data):

- **Waiting for your approval:** drafts the agent wrote that need the owner (`draft=pending`), showing For (the job), To, Subject and the editable text, with **Approve and let it send** and **Ask for changes**. Use the existing draft flow: `approveDraft` (edited text becomes the text to send) and `sendDraftBack` (with a note) in `dashboard/src/app/(app)/actions.ts`, and the existing `DraftPanel` component, restyled to the mockup's layout rather than rewritten; it already handles the version check (the agent changed the draft while you read it). When several drafts wait, show them one after another or as a short list with a count, as the mockup's "1 email" tag suggests. Nothing waiting: a short empty state, no empty box.
- **What your agent follows:** a summary of the general instructions, the Sending setting in words ("Draft only, you approve" or "May send"), and which platforms add their own, from `GET /api/instructions`, with **Edit on Gateway** linking to the instructions editor there. No editing on this page.
- **Every decision:** the mockup's table (Decision, Job, The agent's reason, When, Undo) with the All, Applied, Shortlisted and Skipped filters (today's filters, kept in the URL).
  - **Paginated, 20 decisions per page**, with the existing `Pager` component (`dashboard/src/components/pager.tsx`), exactly as other paged lists use it. Today's page loads up to 200 at once; replace that with real paging through the gateway's cursor.
  - **Undo** puts the job back to New through the existing `setJobStatus` action, with the usual feedback; the row then leaves the list.
  - A job title opens it on the Jobs page (`/jobs` with that job selected).
  - On phones the table stacks into rows, as today's Agent table does.
- Loading, empty and error states for each block.

## Search page (Trinity)

**Follow the mockup's Search page ("Find an old post") and make it work**, with these differences:

- **Keep search by meaning.** The mockup suggests word matching; we keep the current search by meaning (`gateway.search`, `GET /api/search`, MiniLM embeddings), which already covers post text, text read from flyers, voice note transcripts, and jobs from websites and alert emails.
- **Results line shows only the count**, e.g. "4 results". Drop "matching words, not meaning" and any other text about how matching works.
- **Design a resting state.** The mockup has no view for an empty search box. Build one that fits the mockup's calm style, with existing components: the search box and source tabs as usual, and below them a short line on what can be found (posts, flyer text, voice notes, website and email jobs, by meaning, so other words for the same thing still match) and two or three example searches the owner can click. No empty boxes or blank panels.
- Everything else as in the mockup:
  - one search box with the red **Search** button;
  - source tabs **Everywhere, WhatsApp, Telegram, Websites, Emails** (the existing `platform` filter; kept in the URL);
  - results on the left (title, source, time, a short excerpt, words from the query highlighted where they appear), the selected result on the right with the post in its chat context where there is one;
  - **Open the job** when the result is or became a job (opens `/jobs` with it selected), **Show in the chat** for a message (opens it on Messages);
  - on phones the selected result stacks under the list.
- Keep today's states: the message when search by meaning is off on the gateway (models not downloaded), and the no-match message, reworded in the new voice. Today's "In" role picker is not in the mockup; leave it out unless the source tabs cannot cover what people use it for.

## Messages page (Trinity)

**Follow the mockup's chat design**: a chat list on the left (filters, "Find a chat", each chat with its picture, name, last message and time), and the selected chat on the right as a conversation (message bubbles with sender, text and time, day separators such as "Yesterday" and "Today", flyer text inside the message marked "may contain errors", and "Became a job: …" linking to the job on `/jobs`). Map our current data onto it (`gateway.messages`, chats from `gateway.chats`); it is meant to feel like a chat app people already know. "Chat settings" opens that chat on Sources. On phones, the list and the conversation are two views (list first, a back control from the chat).

**Filters (the four buttons):**
- **All:** every watched chat.
- **Groups:** groups **and channels** (WhatsApp and Telegram).
- **Yours:** what you sent to yourself (your second WhatsApp number and Telegram Saved Messages, role `self`).
- **Voice:** the voice notes that have come in, from every chat.

**Chat pictures instead of icons.** The mockup uses a generic icon per chat only because it is a mockup. Show each chat's real picture (group, channel or contact photo) and fall back to today's icon when there is none. This needs gateway work, since nothing stores pictures today. Both libraries support it (checked in the installed type definitions, not tried yet):
- WhatsApp groups and contacts: Baileys `sock.profilePictureUrl(jid, 'preview')`. Channels: `newsletterMetadata('jid', jid)` has a `picture`. WhatsApp returns signed links that expire, and some people hide their photo from non-contacts, so the gateway should download the small picture, keep it on this computer (for example under `data/avatars/`), refresh it now and then (daily), and fall back to the icon when there is none.
- Telegram: every chat has `chat.photo` with `small` (160×160) and `big`; download `small` with the client.
- Only for watched chats (data minimisation: unwatched chats keep only name and type). Serve them to the dashboard through an owner-only route (for example `GET /api/chats/:id/picture`, cached briefly), like media today, never as a public link. New route: add it to the README route table and `docs/agent-guide.md` (a test checks the guide names every route).

**Voice notes:**
- **Look:** as in the mockup's "Your notes and forwards" chat: a bubble with a play button, a progress bar and the length (0:42), then "Transcript · may contain errors" and the text, then the time.
- **Transcript collapsed by default:** show about two lines, then **"See more…"**; clicking it shows the full transcript and the button becomes **"See less"**. Use one shared component for this.
- **Keep how voice notes play today:** the existing player (`audio-player.tsx`, `voice-note.tsx`) and its **player bar that stays at the bottom of the screen** while a note plays and you move around. Do not replace it with an in-bubble-only player; the bubble's play button starts the existing player.
- Loading, empty ("No messages in this view yet" with what fills it) and error states as today; paging as today, with the existing `Pager` or the current scrolling pattern.

## Sources page (Dave)

**Keep the mockup's layout:** the page split into three tabs, **Chats**, **Job websites** and **Job alert emails** (each with its count, and "N needs you" in red when one needs the owner), so the owner sees one kind of source at a time. Keep its Watching / Suggested / All chats blocks, the "Good to know" side box and the Telegram side box. **But everything today's Sources page can do must still be there and work** (today's code: `dashboard/src/app/(app)/sources/`). The mockup dropped a lot; it all comes back, restyled to fit the new layout, not rebuilt.

### Everywhere on this page

- **Agent instructions for every source, set from the Gateway page.** Every watched chat, job website and alert inbox must have its own instructions and Sending choice, working as today (Speak, the polish wand, "follows the level above"). **Changed by Dave (9 Dec): they are no longer edited through a script icon beside each source here.** They are edited in the single "Instructions for your agent" editor on the Gateway page, whose "For" dropdown lists General, each platform and every watched source with its icon. On this page each source only shows, in words, whether it has its own instructions or Sending choice ("Own instructions", "Agent drafts for you" or "May send") as a link that opens the Gateway editor with that source already chosen (for example `/gateway?for=chat:<id>#instructions`). Today inboxes have no instructions at all; giving each inbox its own is gateway work in Dave's milestone (below).
- **Buttons keep our current style.** The mockup's black "Stop watching" button with red text is not used; keep today's red-and-white button (the existing `ChatWatchButton` and the site and inbox controls).
- **Real pictures instead of generic icons**, falling back to today's icon when there is none or it fails to load:
  - Chats (watched, suggested and all chats): the chat's profile or group picture (same gateway work as on the Messages page).
  - Job websites: the **website's logo**. The gateway fetches it once from the site itself (its `<link rel="icon">`, else `/favicon.ico`), keeps it on this computer and serves it through an owner-only route. Do not use a third-party favicon service (it would hand the owner's list of job sites to someone else).
  - **Clicking a website's logo opens the website** in a new tab.

### Chats tab

- Each row shows **the platform icon and the type word, as today** (for example the WhatsApp or Telegram icon with "Group" or "Channel", the existing `SourceTag`), not the mockup's "WhatsApp group" / "Telegram channel" text.
- Keep from today: the message count or "Waiting for its first message" (with its tooltip), "N jobs this week" from the mockup where the data allows, Watch / Stop watching, your own chats ("Your second number", Saved Messages) shown but not removable, "Find a chat" with the app filter (`SourceMultiSelect`).
- **Paging:** the mockup's place for it is fine, but chats have no newer or older, so the buttons say **Previous** and **More**, as today (the existing `Pager` with `backLabel="Previous"`, `forwardLabel="More"`).
- **Connect Telegram** (side box) opens the Gateway page at the setup checklist's Telegram line, which has the steps and the `telegram:login` command to copy (Telegram login still happens in a terminal, with the gateway stopped; logging in from the browser is a later milestone, not part of this work). Never a dead button.

### Job websites tab

The mockup's rows and "Add a website" form are close to ours and fine. Bring back what it dropped:
- **The sweep bar**: today's time-to-next-sweep bar and state words (due, overdue, never swept, paused, needs you), from the existing `SiteSweep`, alongside the interval picker and **Sweep now**.
- **The agent's note**: the button that shows what the agent wrote after its last sweep (`lastCheckNote`), as today.
- **Stop / Watch and Remove** (remove asks for a second click to confirm; jobs found there are kept), from `JobSiteControls`.
- The site address link (with its full address on hover), the job count, "added by agent", "Looking for: …", the sweep summary line, and the All / Need attention / Paused filter once there are enough sites.
- The "Needs you" note under a site that asked for a sign-in, as in the mockup.

### Job alert emails tab

Use the mockup's rows and its "Add an inbox" form layout, but bring back what it dropped:
- **Edit** (the existing dialog: senders, a new app password, mail server and port), **Stop checking / Check**, and **Remove** with its confirm click, from `EmailInboxControls`. "Fix sign-in" from the mockup opens the same Edit dialog at the password.
- Each inbox's mail server, the senders it reads, last checked or the failure in words.
- **App password help, short:** replace the mockup's long line ("Use an app password, not your normal one (Google Account › Security › App passwords)…") with a short hint that carries the link, as today: "Not your normal password. For Gmail, create one at **myaccount.google.com/apppasswords**" (the red link, the one allowed by `DESIGN.md`). A small question-mark icon beside the "App password" label may open a popover (existing `Popover`) with one or two lines on what an app password is and the same link; the link stays visible either way, so the owner can go straight there.
- The mail server line set from the address, with **Change** (today's `MailServerSection`), the senders box prefilled with the defaults, and the note that emails stay unread and nothing is sent, moved or deleted.

## Gateway page (Dave)

**Follow the mockup's Gateway page**: Connections and "Instructions for your agent" side by side at the top, then the three folding sections (What it can capture, How to start an agent, Good to know). Differences:

- **The setup checklist moves here, in this page's style.** Bring today's "Set up your gateway" checklist (`SetupChecklist`, with Hide / Show checklist and its own disappearing once setup is complete and the first job has arrived) onto this page, sized and laid out like the page's other blocks (one column or the page's width, not spread across the screen). It is the same flow as Home's First visit, so both read from `/api/onboarding` and use the same step components.
- **Connections: keep today's information and icons**, in the mockup's layout. Today's block shows, each with its platform icon: WhatsApp (connected and how many chats watched, or the state in red), Telegram (connected and watching, or off with how to turn it on), Alert emails (each inbox with when it was last checked, or failing), Job sites (watched and how many need attention, linking to Sources), Your agent (listening, how many watchers and since when, or "No agent listening" with how to start one), Last message (relative and full time) and Jobs stored (jobs plus duplicates). Do not shorten these to the mockup's one-word values.
- **What it can capture:** keep the accordion and the table as in the mockup, with **the app's icon before its name** in the App column (WhatsApp icon then "WhatsApp", Telegram icon then "Telegram", email icon then "Email").
- **Instructions for your agent: one editor with a "For" dropdown.** Keep the mockup's dropdown (not radio buttons), with:
  - **less space between the "For" label and the dropdown** than the mockup has;
  - every option with its icon: General ("Everything"), each platform (WhatsApp, Telegram, Job websites, Alert emails), and **every watched source** (each chat, each job website, each alert inbox), grouped under their platform;
  - this one editor replaces the script icon beside each source on the Sources page (Dave, 9 Dec): choosing a source loads its instructions and Sending choice; `/gateway?for=<source>` opens it with that source chosen;
  - keep everything today's `InstructionsEditor` does: Speak and live dictation, the polish wand, waiting up to 3 minutes for the agent's tidied version, "Keep my words", the Sending choice per level including "Follow the level above" (General has no follow), and Save.
- **How to start an agent:** any-agent wording (Claude Code as one example), the `agent:wait` command with the copy button, never "the Monitor tool" as if every agent had one.
- **Good to know:** keep it, carrying exactly today's points.

## Do not lose (checked against today's dashboard, 9 Dec)

The mockup does not show these, but today's dashboard has them and they must survive the redesign. Each page owner checks the items for their page before asking for review.

**Jobs and Home**
- **The agent's note on the selected job** ("Agent note", `job.note`): why the agent shortlisted or skipped it. The mockup's selected job has no note; put it back.
- **Undo on job actions**: the current status shows as a pressed button and clicking it again undoes it (`JobActions`).
- **Opportunity actions**: Mark contacted, They replied, Not interested, and the lead's contact as a link (or "Not found yet"). The mockup's lead list only shows a tag; the actions come back on the selected lead.
- **Drafts**: the "Drafts waiting for you" list and its counts move to the Agent page; every place that shows a job with a draft waiting links there.
- **Job details**: apply route (link or email), deadline, the source line (including "from a digest in …" for leads), flyer image and its text, voice notes attached to a post.
- **Duplicates** keep their filter and count.
- **On phones, choosing a job scrolls to its details** (`RevealOnSmallScreens`).

**Every page**
- **Live refresh**: pages refresh every minute and when you come back to the tab (`AutoRefresh` in the layout). New pages must not break it (state in the URL, not only in memory).
- **Top bar and nav badges** (the Sources sweep count, the Gateway setup count, the status icons with their hover and screen-reader text). The layout is not changed.
- **The bottom audio player** that keeps playing while you move between pages.
- **Loading skeletons** (`loading.tsx` and the Suspense fallbacks), the error page, and the login page.
- **Tolerating an older gateway**: optional calls end in `.catch(() => null)` so a page still loads when a route is missing.
- **Security**: every page, server action and route handler calls `requireSession()`; the gateway client stays server-only; anything the browser loads from the gateway (media, the QR code, and the new pictures and logos) goes through a dashboard route that checks the session, like `/media/[messageId]` and `/api/link-code`. Never send the API key to the browser.
- **Accessibility already built in**: focus returns to the opener after a dialog closes, `aria-pressed` on decision buttons, tooltips reachable by keyboard, status in words not only colour.

**Messages**: the difference between your own notes and things you forwarded (show "Forwarded" on forwarded items, as the mockup does).
**Sources**: the back-to-top button on long lists, and the jump to the first unwatched chat after paging (`ScrollToHash`).
**Error page fix while here**: it tells the owner to start the "WhatsApp AI Gateway" scheduled task, which is switched off; it should give the start command (`npm.cmd start` in the gateway folder) instead.

## Shared pieces to build once, before the pages split

The mockup brings a few new pieces that several pages need. Build each once, as a shared component, before the page work starts, so five people do not make five versions: the page header (big title and one or two intro lines), the source picture with icon fallback (chats and websites), the tab row used on Jobs and Sources, the count tiles, the collapsible text ("See more… / See less"), and the dismissible "Needs you" bar. Seyi builds these first, in one small PR, and everyone reuses them (see "Order, so nobody waits").
