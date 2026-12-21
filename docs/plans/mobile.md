# M1: Mobile version (plan, 16 Dec 2026)

Status: M1-0 (checks) done and M1-A built, 16 Dec 2026. Changed the same day: with a gateway, website data lives on the gateway and our server keeps a copy ([`website-sweeps-and-storage.md`](website-sweeps-and-storage.md)). Earlier, the plan was rewritten after Tolu explained what the mobile version is for (below); the first draft put the relay first.

## Goal

The owner uses Job Gateway on their phone, **with or without a gateway running**:

| The owner's situation | What they get, on the phone or any browser |
| --- | --- |
| Never connected a gateway | Website jobs only, with a lasting note: "Connect your gateway to get jobs from WhatsApp, Telegram and email" and the download link |
| Connected a gateway before, and it is off now | Website jobs only; the WhatsApp, Telegram and email parts say the gateway is off and when it was last seen |
| Gateway connected now | Everything. On the computer running it, as today; on a phone, once the relay exists (M1-6, later) |

Website jobs means: the job sites the owner added, the jobs their agent finds on them, the drafts and form applications for those jobs (P1), and the instructions for websites.

Tolu's choices (16 Dec 2026):

- **Website data is stored on our server** for an owner with no gateway. With a gateway, the gateway holds it and our server keeps a copy, updated about twice a day, so the phone still shows it when the computer is off.
- **The owner's own agent connects to our server** when there is no gateway; our server does not run an agent itself (that is K1, later) and pays for no AI.
- **Website-only mode first; the relay later** (M1-6), with its design kept in this plan.
- **Agents work only for an owner signed in with Google on our site,** with or without a gateway (section "Signed in before agents work").
- **No paid services.** Everything runs on free plans (Vercel Hobby, Neon free, Cloudflare free for the relay later). Vercel Hobby is for non-commercial use only, so this changes if the site ever charges money.

## What each page shows

Tolu, 17 Dec 2026. Every page follows the same three situations, so no page shows an error, or a box that cannot work, only because the gateway is off.

| Page | Gateway running, on its computer | Gateway off, or a phone | Never had a gateway |
| --- | --- | --- | --- |
| Home, Jobs | Everything | Website jobs from the copy, and how old it is | Website jobs |
| Agent | Everything | Website drafts to approve, instructions, skills, website decisions | The same, with the agent key |
| Sources | Everything | Websites work; chats and alert emails say they are on the gateway | Websites; chats and alert emails need the app |
| Search, Messages | Everything | Only that the gateway is off, when it was last seen and how to start it; no search box | Only that they need the app, and the download |
| Gateway | Everything | Off, when it was last seen, how to start it or connect this browser | The download, and connecting this browser |

- **The switch is automatic.** A paired browser whose gateway does not answer shows the copy by itself, with a line saying so, and goes back when the gateway answers. The owner does not have to press anything.
- **With no copy** (the owner has not turned it on, or its first sync has not ended) there is nothing to show: every page says the gateway is off and when it was last seen, in the same words.
- **Only website data is in the copy.** Chats, alert emails and the jobs found in them never show while the gateway is off.
- **Same width and order with or without a gateway,** so a page does not jump when the gateway goes off.

### Searching websites while the gateway is off

The agent key on our server answers "use your gateway" while a gateway holds the data, so two agents never work the same list. That must not stop the searches when the gateway stays off:

- **When:** the gateway has not synced for 24 hours (two missed syncs). The owner can then use an agent key on our server, and the Agent page shows it.
- **How often:** the limit for owners without a gateway, once a day, or twice while a website is set to every 12 hours.
- **When the gateway is back:** it takes in what was found, joined by address and never doubled, and the key answers "use your gateway" again from that sync.
- **The agent has to run somewhere.** Our server does not search. An agent on the computer that is off finds nothing, and the page says so.

## What changes for privacy

The promise becomes: **your chats and emails never leave your computer; website job data is kept on our server (a copy, once you have a gateway).**

- Kept on our server: the owner's job sites, the listings found there (public anyway), their status, the owner's instructions for websites and the general instructions, and drafts, form applications and screenshots for website jobs. Drafts and form captures hold the owner's name, email and CV details, so they are personal data, and the privacy policy says so.
- Never on our server: WhatsApp and Telegram messages, chat jobs and leads, alert emails and email jobs, inbox passwords, sessions, media, voice notes, search vectors. Unchanged from today.
- A gateway run from the code with no account (its own local dashboard and `set-password`) keeps everything local as today, websites included. The desktop app needs a signed-in account before agents work (below).

## Signed in before agents work

Tolu, 16 Dec 2026: an owner signs in with Google on our site before their agents can start working.

Today this is not so: the desktop app makes the agent key on the computer (`desktop/src/main/keys.ts`) and Copy agent instructions hands it out with no account involved; Google sign-in only guards the hosted dashboard. The change:

- **No gateway:** already covered. The agent key is made on the Agent page, which needs Google sign-in, and stops working when the key or the account is removed.
- **The desktop app:** the gateway is linked to a signed-in account before Copy agent instructions works and before the gateway accepts its agent key. Until then the window says "Sign in on the website to start your agent" with a button that opens the dashboard's connect page.
- **How the link is made** (changed while building M1-A): as its own step, not with the pairing confirmation, because a browser can pair on the sign-in page before anyone is signed in. When a signed-in, paired browser loads the dashboard and the gateway says it has no account, our server gives the page a signed token (the account id, the gateway id, an expiry) and the page passes it to the gateway. The gateway checks it against our server's public key, which ships with the app. Browsers paired before this link by themselves the same way. No password or Google token reaches the gateway.
- **The token only says "signed in".** It opens no data. Syncing website data with our server (M1-4) needs its own key.
- **Staying linked:** the gateway renews the token with our server every day. If the account is deleted or the gateway removed from it, our server answers `410 LINK_REMOVED` and agents stop at that renewal (within about a day), with a note in the window. Any other failure (no internet, our server down, a free-plan limit reached) is never taken as a removal: agents keep working for 7 days on the last good token, so a network drop does not stop local chat work.
- **Running from the code** (`npm run dev` with your own `.env`, for development or self-hosting) stays as today: no account needed.
- **The owner key and paired browsers are unchanged**; only the agent key waits for sign-in.

## Where website data lives once there is a gateway

**On the gateway, with a copy on our server** (decided 16 Dec 2026; it replaces "always on our server, one copy"). The rules, the limits and what happens when both sides change something are in [`website-sweeps-and-storage.md`](website-sweeps-and-storage.md), "Plan". In short:

- **Agents and the dashboard on that computer** use the gateway for everything, as today. Nothing is forwarded.
- **The gateway syncs** website data with our server about twice a day, in one batch each way. It uses a key of its own, not the account link token.
- **A phone** reads the copy and says how old it is.
- **The first sync** happens only after the owner says yes in the desktop window.

**What counts as a website job: its origin must be recorded, never guessed.** The first version of this plan said "`messageId`, `originMessageId` and `emailAccountId` all empty". That is wrong and would break the privacy promise: on Tolu's gateway it matches 249 jobs, and 217 of them are old email alert jobs saved before inboxes were recorded (M1-0, below). The two links are also cleared when a message or an inbox is deleted, so a chat lead or an email job can turn into a "website job" later. The rule instead:

- `JobPost` gets an `origin` column (`chat`, `email`, `website`), set once when the job is created and never changed by a deletion.
- For jobs already there, the migration sets `website` only when the job has a `sourceId` and no message, origin message or inbox; `chat` or `email` where a link or `createdBy = gateway` shows it.
- Anything left over (for example a job whose website was removed) counts as private and stays on the computer.
- Only `origin = website` is ever sent to our server, with a test for each case above.

## Agents with no gateway

The owner's agent (Claude Code or any other) connects to our server instead of a local gateway:

- **An agent key per account**, made on the dashboard's Agent page, shown once, stored hashed, removable, rate limited. It can do what the gateway's agent key does for websites, and nothing the owner alone does (approving drafts, removing sites).
- **The same tools and routes**, so the guide and the agent's habits carry over: a remote MCP server over HTTP on our site with the website tools (`get_instructions`, `list_sources`, `report_job`, `report_source_check`, `list_jobs`, `get_job`, `update_job`, `save_draft`, `mark_draft_sent`, `attach_application`, `check_writing`, `get_guide`), and the same REST routes under `/api/v1`. Shapes and errors match the gateway's (`{ data }`, `{ message, code }`).
- **No watcher.** The local watcher (`npm run agent:wait`) waits on the gateway's event stream, which a hosted-only owner does not have. Their agent runs on a schedule instead, once a day, or twice while an enabled website is set to every 12 hours (our server refuses more), and checks approved drafts and due sites at the start of each run. The guide says so.
- **Copy agent instructions** on the hosted Agent page gives the remote MCP config with the key; installing a gateway later switches the agent to the local config, after the first sync has brought the website data to the gateway.

## On the phone

**As built (M1-5, 18 Dec 2026):**

- **Email first (Brevo).** `services/notifications.service.ts` sends through Brevo's API with `fetch` (no SDK): one email when website drafts start waiting (it waits 90 seconds after an agent's save, and the last save of a run tells about all of them), and a daily summary at 17:00 UTC from Vercel's cron (`vercel.json`, `/api/cron/daily`, checked with `CRON_SECRET`) with the day's new website jobs (up to five listed), drafts still waiting and what was applied to; nothing on an empty day. Each kind is on by default and switches off on the Agent page or from the link in its email (`/unsubscribe`, signed token, and the one-click headers Gmail and Yahoo expect).
- **The emails look like the site** (`lib/email-template.ts`): the ink bar with the logo (served from the site's `/logo.png`), one module with the red tab, ruled rows, the red button. Tables and inline styles only, in the system font. Mail is sent from an authenticated domain of the owner's (DKIM and DMARC pass); a free Gmail sender gets rewritten by Brevo.
- **News and updates:** an admin writes it on the Admin page (headline, a line under it, New and Fixed lists, a desktop version, a notes link), sends themselves a test, then sends it to everyone with news emails on. It is kept (`announcements`) and goes out with the daily run after the summaries; a run sends at most 250 emails in all (Brevo's free plan is 300 a day). Only people with a gateway see the desktop update box. Email only, no push.
- **Web Push on top.** `public/sw.js` only shows notifications and opens their page (no fetch handler, so nothing is cached on a shared phone); `app/manifest.ts` and `public/app-icons/` make the site installable. The VAPID keys come from `npm run make-push-keys`. On an iPhone in Safari the Agent page shows the Add to Home Screen steps instead of the button.
- **What triggers a notice:** an agent's draft saved through `/api/v1` or the remote MCP server, and a gateway's sync batch (drafts its agent wrote reach the copy there). A gateway with no copy on our server sends nothing here: its data never leaves the computer.
- **Not built yet:** the phone bar.

The plan before Tolu's decision on 18 Dec:

- **An installable web app:** the same hosted dashboard added to the home screen (a manifest and a service worker), not a native app. Every page is already responsive from 390 px; the phone gets a bottom bar with Home, Approvals, Jobs and Status.
- **Notifications for website drafts** come straight from our server (Web Push), since the data is there: "Draft for Backend engineer at Kora is waiting". Android Chrome shows them once allowed; on an iPhone only after the app is added to the Home Screen, iOS 16.4 or later, and only after the owner taps to allow ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).
- A native app (React Native) stays possible later; the hosted API and the relay would carry over.

## Changes, by place

**Hosted site (`dashboard/`, Neon through Prisma)**
- New tables, all with `userId`: `WebsiteSource`, `WebsiteJob` (with the draft fields and version, as `JobPost`), `ApplicationCapture` for website jobs, `Instructions` (general, web, per site), `AgentKey` (hash, name, last used), `PushSubscription`. Every query is scoped by the signed-in user or the agent key's user; another user's record is `404`. Addresses are unique per user, and ids are the same kind of text id the gateway makes, so a record keeps its id when it syncs. Repost detection on our server sees website jobs only.
- `/api/v1` routes and the remote MCP endpoint, validated with the gateway's Zod schemas (moved to a shared folder both import, so the two never drift).
- Built in M1-1: at most 100 sites and 5,000 jobs per account, so one account cannot fill the free database.
- Screenshots in a private Vercel Blob store (free plan), served to the owner only. At most 2 MB each on our server (the gateway keeps its 5 MB), and deleted 30 days after the application is sent; the fields stay.
- `attach_application` works differently here: the gateway's tool takes `screenshotPath`, a file on the agent's computer, which a server cannot read. The hosted tool saves the fields and returns an upload link that works once and expires in minutes, and the agent sends the file to it with its shell. An agent with no shell attaches the fields only.

**As built (screenshots, 18 Dec 2026):** `@vercel/blob` 2.9.0, always given `BLOB_READ_WRITE_TOKEN` (so it never looks for Vercel's own sign-in); without the token screenshots are off and the fields still attach. Files go to `<VERCEL_ENV>/screenshots/<user>/<random>.<ext>`, private, and the dashboard reads them through `GET /api/captures/<id>/screenshot` (owner only, others `404`). Agents send them with their key to `PUT /api/v1/jobs/<id>/draft/capture/<stage>/screenshot?version=<n>` (the gateway's address), or through the one-time link hosted `attach_application` returns (`/api/screenshot-uploads`, signed, 10 minutes, once). Checks: the bytes must be PNG, JPEG or WebP, at most 2 MB (well under Vercel's 4.5 MB request limit). Uploads stop at 1,500 a month in production and 100 in previews and local runs (`blob_usage`, one atomic update): Vercel's free plan cuts Blob off for 30 days past 2,000 uploads and lists, and that allowance is the whole Vercel account's, whichever store or database a deployment uses. Each account also has 30 a day (`screenshot_days`, counted per upload). Views are not counted: each one the browser has not kept is a read, and the plan allows 10,000 of those a month. New fields, a new draft, a gateway's sync replacing the captures, or stopping a copy delete the file after the rows go. The daily cron deletes screenshots 30 days after the application was sent, or 60 days after they came if it never was, and files no capture points to (one listing a day, which sees the first 1,000 files). Deleting is free on Vercel's plans.
- Writing checks (`src/lib/writing-checks.ts`) and the form-approval rule from P1 run here too, from the shared code.
- Dashboard: the three states above, banners, website pages reading the gateway when the browser can reach it, and our server when it cannot. No page merges the two.

**Gateway (`src/`)**
- Account link: verify and store the signed account token from pairing, renew it daily, refuse the agent key (`401`, saying the owner must sign in) when the desktop app's gateway has no valid link, with the 7-day offline allowance.
- When linked to an account: sync website data with our server about twice a day, after the owner's yes.
- Unpaired: unchanged.

**Desktop app (`desktop/`)**
- The sign-in state ("Sign in on the website to start your agent"), Copy agent instructions locked until linked.
- The "keep a copy for your phone" prompt, and the last sync in the status list.

## M1-0 results (16 Dec 2026)

**Remote MCP with a key: works.** Tested with Claude Code 2.1.349 against a throwaway local server written as a Next.js route would be (Request in, Response out, nothing kept between calls), with the MCP package we already pin (`@modelcontextprotocol/sdk` 1.32.2, its `WebStandardStreamableHTTPServerTransport`). No new package is needed.

| Test | Result |
| --- | --- |
| Right key in an `Authorization` header | Connected; the tool call returned its text |
| Wrong key | `401`, shown as a failed server that names the rejected header |
| GET on the endpoint | `405`, and Claude Code carried on |
| Protocol version | Claude Code first tries the 2026-07-28 revision, gets `400`, then connects with 2025-11-25, the newest our package speaks |

Not tested: over HTTPS on Vercel (M1-2's preview does that), and agents other than Claude Code. The endpoint must refuse a wrong `Origin` with `403` ([MCP spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)).

**Free-plan limits** (read 16 Dec 2026)

| Service | Free per month | When it runs out |
| --- | --- | --- |
| [Neon](https://neon.com/docs/introduction/plans) | 1 GB storage, 100 compute hours (400 hours awake at the smallest size), 5 GB out; sleeps after 5 idle minutes | Storage: writes fail. Compute: suspended until next month, connections fail with `53000`. Transfer: suspended, HTTP `402` |
| [Vercel Hobby](https://vercel.com/docs/plans/hobby) | 1 million function calls, 4 CPU hours, 100 GB out; requests and answers up to 4.5 MB; cron jobs at most once a day | Usually a 30-day wait; Vercel can also [pause the team](https://vercel.com/docs/limits/fair-use-guidelines) |
| [Vercel Blob](https://vercel.com/docs/vercel-blob/usage-and-pricing) | 1 GB, 2,000 uploads and lists, 10,000 reads, 10 GB out | No access to files for 30 days |
| Web Push | No price or quota found in the pages read | |

**What that allows** (estimates, not measurements, apart from the job sizes):

- **Database storage is not a problem.** Website jobs on Tolu's gateway hold about 700 characters each. At 100 jobs a month and 3 KB each with indexes, an owner adds about 0.3 MB a month.
- **Database hours are the tightest limit.** 400 hours is about 13 hours awake a day. An agent run every 3 hours that keeps the database awake 15 minutes costs 2 hours a day, so **about 6 owners with agents, if their runs never overlap**; overlapping runs allow more. One caller every 5 minutes or less would use up the whole month alone.
- **Screenshots:** at most 2 MB and two per application, so 1 GB holds about 250 applications at the largest size. Deleting them after 30 days makes that about 250 applications a month for all owners together. The uploads allow 1,000.
- The service must say "The free plan's monthly limit is used up" for `53000` and `402`, not a plain `500`.

**The Hobby plan's terms** allow "personal or non-commercial use" only ([terms](https://vercel.com/legal/terms)). Charging for the site means moving to a paid plan first.

**Packages** (nothing installed yet)

| Package | Finding |
| --- | --- |
| `@vercel/blob` 2.9.0 | Vercel's own, Apache-2.0, no install scripts; private stores need 2.3 or later. Fine for M1-1 |
| `web-push` 4.0.0 | One maintainer (a Mozilla address), MPL-2.0, no install scripts. Compared with 3.6.7: a move to ES modules and newer dependencies. Check again before M1-5 |
| `mcp-handler` 2.6.0 | Published the day it was checked, and not needed. Not used |

**Phones: not tested.** On paper, Android Chrome needs HTTPS, a manifest and 192 and 512 px icons ([web.dev](https://web.dev/articles/install-criteria)); an iPhone needs iOS 16.4, the Home Screen and a tap to allow. Apple's page is from 2023, so this is confirmed on a real iPhone before M1-5.

## Milestones

| | What | Done when |
| --- | --- | --- |
| M1-0 | **Done 16 Dec 2026, except installing on phones.** Free-plan limits for Neon (storage), Vercel Hobby (functions, Blob, bandwidth) and Web Push; Claude Code connecting to a remote MCP server over HTTP with a key; any MCP package vetted before use; installing the web app on Android and iPhone | Numbers and results written here; any limit that would cost money flagged to Tolu before building |
| M1-A | **Built 16 Dec 2026, not released:** needs `ACCOUNT_LINK_PRIVATE_KEY` on Vercel and the site live before a desktop release. Sign-in before agents work: account token at pairing, daily renewal, desktop window state, agent key refused until linked | A fresh desktop install refuses the agent until the owner signs in and pairs; removing the gateway from the account stops the agent at the next renewal |
| M1-1 | **Built 16 Dec 2026; screenshots 18 Dec;** the hosted tables are not in the live database yet. In three PRs: **(a)** the `origin` column in the gateway; **(b)** the schemas, writing checks and P1 rules shared by both sides; **(c)** the hosted website store and `/api/v1`, with sites swept every 12 or 24 hours. Screenshots come after (c), as they need `@vercel/blob` and a Blob store | Integration tests for every route, including another user's records giving `404`; old email jobs and leads with deleted messages are never `website` |
| M1-2 | **Built 16 Dec 2026.** Agent keys and the remote MCP endpoint; guide for agents with no gateway. One key per account, with `add_source` among the tools. The Agent page opens without a gateway, for the key only | An agent with no gateway sweeps a site, reports a job, saves a draft; the owner approves it (through the API: the screen comes with M1-3). Done with Claude Code against a local production build and the Neon preview branch; not yet over HTTPS on Vercel |
| M1-3 | **Built 17 Dec 2026.** An account with no gateway gets the whole dashboard for job websites from our server: websites, instructions, jobs, approving drafts, and the agent key. One source per browser: paired = the gateway; a gateway in the account but this browser not paired = the connect page, with when it was last seen and a way to remove it from the account; no gateway = our server. When a paired gateway is off, the page says so and when it was last seen. **Left for M1-4:** showing our server's website jobs beside or instead of the gateway's. Until then a person who adds a gateway does not see the website jobs they had without it (they stay stored, and show again if the gateway is removed) | A new account with no gateway uses website jobs end to end; with a gateway off, the page says so. Done against a local production build, the Neon preview branch and a throwaway gateway |
| M1-4 | **Built 17 Dec 2026.** The gateway's sync: its own key, the first sync, two batches a day, the rules for changes on both sides. The yes to keeping a copy is asked on the dashboard in a paired, signed-in browser, not in the app's window as first planned: only that browser can prove both the account and the gateway | Tolu's website jobs show on the phone with the computer off; a status changed on the phone reaches the gateway; no chat or email job is ever sent |
| M1-5 | **Notifications built 18 Dec 2026 (phone bar not yet).** Tolu, 18 Dec: no app-store app; people use the website on their phone. Email through Brevo comes first (on by default; a draft waiting, and a daily summary of new website jobs), Web Push is offered on top (the site can be added to the home screen as a web app; on an iPhone that is the only way to get notifications, and the Agent page says so). Brevo's free plan, about 300 emails a day, with a free sender address until there is a domain (those emails often land in spam) | Approve a website draft on a phone's browser from the link in an email or a notification |
| M1-6 | **Later:** the relay, for chat and email data on the phone while the gateway runs (next section) | Its own go-ahead from Tolu |

Each milestone gets its own PR into `dev`, with tests, the usual checks, and the widths check (390 to 1920 px), plus a real phone from M1-5.

## Later (M1-6): the relay for the full experience on a phone

How we currently intend to do it when it is time. Nothing here is built in M1-0 to M1-5.

**Why it is needed.** Chat and email data stays on the owner's computer. The hosted dashboard reaches it only from the same computer (`http://127.0.0.1:4100`, with the browser's paired secret); a phone cannot, and the gateway is behind the owner's router with no open port.

**The shape.**

```
phone (web app)  <-- wss, encrypted frames -->  relay (our server)  <-- wss, encrypted frames -->  gateway (desktop app)
```

- **The gateway connects out.** When the owner turns on "Reach from my phone" in the desktop window, the gateway opens one WebSocket out to the relay and keeps it open, reconnecting with backoff. No port is opened on the computer. Off by default; turning it off cuts the phone off.
- **The relay only forwards.** It joins the phone's and the gateway's sockets for the same account and gateway id and passes frames it cannot read. It logs sizes and times, never contents.
- **Every frame is encrypted** with a key only the gateway and that phone hold. Inside a frame is an ordinary API call (method, path, headers, body; back the status and body), run through the existing Express app, so every route, check and Zod schema still applies.
- **Large answers** (screenshots up to 5 MB, voice notes, pictures) go in chunks under the relay's frame limit, fetched only when opened. The event stream (`/api/events`) runs over the same socket.
- **In the dashboard,** `dashboard/src/lib/gateway-browser.ts` gets a second transport for the same calls; file links become chunked downloads shown as blob URLs; the CSP's `connect-src` (`dashboard/src/lib/csp.ts`) adds the relay.

**Pairing a phone: a QR code, keys the server never sees.**

1. Signed in on the phone, the owner opens "Connect your phone".
2. The desktop window shows a QR code with the gateway id, the gateway's public key for this pairing and a one-time code. It never passes through our server, so the server cannot swap in its own key.
3. The phone scans it, makes its own key pair, and sends its public key and the code to the gateway through the relay.
4. The desktop window asks "Connect Tolu's phone (Android, Chrome)?" and the owner confirms there.
5. Both sides derive the same key (ECDH P-256, then HKDF) and use AES-256-GCM with a counter per frame. All built-in Web Crypto, in the browser and in Node: no new package.
6. The phone keeps its key in IndexedDB as non-exportable. The gateway stores the phone as a `DashboardDevice` of kind `phone`, removable at once from the window or the dashboard.

**What a phone may do over the relay.** A phone is easier to lose than a laptop, so the gateway enforces a route list for `phone` callers.

| Allowed | Not from a phone |
| --- | --- |
| Home summary, gateway status, connection states | Delete all data, unlink WhatsApp or Telegram |
| Chat and email jobs and leads: list, open, change status | Add or change alert inboxes (they hold passwords) |
| Their drafts: read, approve, edit, send back | Pair or remove browsers and phones |
| Messages and search (read) | Change retention, the Sending setting, or which chats are watched |
| Instructions for chats and inboxes: read and edit | |

**When the computer is off.** The phone shows the last chat and email data it saw (encrypted with its own key on the phone, read-only, "As of 14:05, your computer is off"). Approvals and status changes made then are encrypted on the phone and held by the relay (at most 7 days and 100 items per gateway) until the gateway reconnects and applies them in order; a draft that changed since is refused (`409`) and the phone is told. Website data needs none of this: it is on our server already.

**Notifications for chat and email drafts.** First with no content ("2 drafts are waiting"); later the gateway encrypts the text with the phone's key and the service worker decrypts it, so our server never reads it.

**Where the relay runs.** Vercel Functions can hold WebSockets, but each closes at the function's time limit, and the phone and gateway may land on different instances, which would need a separate message broker ([Vercel docs](https://vercel.com/docs/functions/websockets)). Cloudflare Durable Objects fit better: one object per gateway holds both sockets and the queue. They are on Cloudflare's free Workers plan, where going over a limit makes requests fail instead of billing ([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing)); the hibernation API keeps idle sockets from counting as running time. To confirm in a short spike when M1-6 starts, with a new free Cloudflare account.

**Relay steps when it is time:** spike (host, Web Crypto on Android Chrome and iPhone Safari, how long an iPhone keeps a web app's storage, round-trip time); relay and the gateway's client; QR pairing and encryption; the phone route list; computer-off queue; chat notifications.

## Risks

| Risk | What we do |
| --- | --- |
| Our server now holds personal data (drafts, form captures, screenshots) | Scoped by user everywhere with `404` for others; screenshots private with short links; deleting the account deletes it all; the privacy policy says what is kept |
| Free-plan limits run out as users grow | Measured in "M1-0 results"; Tolu decides before anything is paid. No free plan bills, but each can stop: Neon suspends the database until the next month, Blob refuses access for 30 days, and Vercel can pause the whole team, which does not resume on its own. Neon or Vercel stopping would take the existing dashboard and sign-in down too |
| Something calls the hosted database every few minutes and uses up Neon's monthly compute | Nothing polls the database: the notices route (A2) is answered from the CDN cache, gateways renew once a day at a random time, any later wait route must not query in a loop. The dashboard's one-minute refresh (`auto-refresh.tsx`) stays for the gateway only and reads it in the browser, from the owner's own gateway; it no longer re-renders the server parts every minute (they look the account up in the database), only when a tab is back after ten minutes (`lib/refresh-rules.ts`, 19 Dec 2026). Website data loads when a page opens, when the owner comes back to the tab, and after a change |
| A chat or email job is uploaded as a website job | The recorded `origin` above; anything unclear stays on the computer |
| The account token's signing key leaks, letting anyone link a gateway to any account | The private key lives only in Vercel's encrypted env; tokens are short-lived and bound to one gateway id; the app can carry a second public key so the key can be replaced |
| Our server is down and agents stop | 7 days of offline allowance on the last good token; the window says what is happening |
| An agent key leaks | Hashed, shown once, removable on the Agent page, rate limited, website routes only, never approves |
| A change on the phone and one on the computer clash, or the copy is old | Drafts follow their version number, otherwise the later change wins; the phone shows how old the copy is |
| Two copies of the API (gateway and hosted) drift apart | Shared Zod schemas and shared writing-check code; one contract test suite run against both |
| A hosted-only agent has no watcher, so approved drafts wait until its next run | The guide tells owners to schedule it; web push tells the owner, not the agent. A hosted wait route can come later |
| Our hosted code is the trust anchor (from the hosted-dashboard plan), now also for website data | Protected `main` and deploys, no third-party scripts on the app, published build hashes |
| Relay later: iPhone clears a web app's storage after a time unused, losing the phone's key | Measured in the M1-6 spike; the phone pairs again by QR and says why |

## Decisions for Tolu

1. **General instructions are on our server too,** since an agent with no gateway needs them; with a gateway they sync like the website ones. Recommended: yes.
2. **Copying an existing gateway's website data to our server** happens only after the owner says yes in the desktop window. Recommended: yes, asked once.
3. **A desktop gateway with no account:** agents do not start until the owner signs in (above). A gateway run from the code with its own `.env` keeps everything local, websites included, with no account. Recommended: yes.
4. **Agents with no gateway run on a schedule** (no watcher) for now. Recommended: yes; a hosted wait route later if owners need faster replies.
5. **Test phones:** iPhone first, on Tolu's iPhone 13 (decided 16 Dec 2026; check it shows iOS 16.4 or later). Android is tested afterwards, before it is called supported; the phone is not chosen yet.
6. **How fast a phone approval reaches the agent** once a gateway holds the data: decided 17 Dec 2026, within a few minutes, through a flag outside the database ([`website-sweeps-and-storage.md`](website-sweeps-and-storage.md)).
