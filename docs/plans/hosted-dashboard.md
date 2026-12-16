# Plan: hosted dashboard, gateway on the user's computer

Status: planned 12 Dec 2026, not started. Nothing here is built yet except the throwaway test described under "What the test showed".

## Goal

Anyone can sign up on our website and use the dashboard there, while everything private stays on their own computer:

- **We host:** the public website (landing page, pricing, docs, blog), accounts, billing, the download page and the dashboard's code.
- **The user's computer runs:** the gateway, installed as a desktop app for Windows and macOS. It keeps every message, job, draft, WhatsApp and Telegram session and inbox password in its own SQLite database. Their AI agents keep talking to it locally over MCP and the REST API, as they do now.
- **The browser joins them:** the hosted dashboard page fetches data straight from the gateway on `http://127.0.0.1:4100`. Data goes gateway to browser and never passes through our servers.

We never hold anyone's chats. That is the promise the whole design has to keep.

## What the test showed (12 Dec 2026)

A throwaway server on `127.0.0.1:4199` (scratchpad only, not in the repository) stood in for the gateway. It allowed one origin (`https://example.com`, playing our hosted site), required a pairing secret, and checked the `Host` header. Tested from Tolu's real Chrome 159 and with curl:

| Test | Result |
| --- | --- |
| Allowed site with the secret | 200, data returned |
| Allowed site, no or wrong secret | 401 |
| Other site (`example.org`), even with the secret | Preflight refused (403); the page could not read anything |
| Other site, `no-cors` mode | The request **still reached the server** (no `Origin` header), got 401, and the page could not read the answer |
| Faked `Host` header (DNS rebinding) | 421 |

Chrome showed a permission prompt ("this site wants to access other apps and services on this device") once per site, and the requests only went through after Tolu clicked Allow. The in-app Claude browser pane blocks these requests outright, so it is no use for testing this.

Lessons:

1. **The secret is the real lock.** Any site can still send a request to localhost; it just cannot read the reply. Every route needs a secret, and no GET may change anything.
2. The origin allowlist and the `Host` check are still needed on top of it.
3. Every user meets the Chrome prompt once. The dashboard must explain it before it appears and help them if they click Block.

Tested on a Mac on 13 and 14 Dec 2026, see "Mac results" below. Not tested yet: Brave, phones, Apple Silicon.

### Mac results (13 and 14 Dec 2026)

Chloe's Intel MacBook Pro (MacBookPro16,2), macOS 15.8.

**H0 spike (13 Dec):** the window, menu bar icon and .dmg worked, but the gateway did not start, because `onnxruntime-node` has no Intel Mac build. Fixed in PR #94: the gateway starts with search by meaning off.

**Browsers**

| Browser | Support | What was tested |
| --- | --- | --- |
| Chrome | Supported | Paired with the installed app from the hosted dashboard (`job-gateway-one.vercel.app`), which then read the gateway |
| Edge | Supported | Not tested in Edge itself on a Mac; the connect screen was checked in Chrome with Edge's user agent |
| Safari 18.6 | Not supported | Blocks an `https` page from calling `http://127.0.0.1` as insecure content, with no permission prompt. The connect screen says to use Chrome or Edge |
| Firefox 161 | Not supported | The connect screen says to use Chrome or Edge. Whether it blocks the call was not tested |

**Desktop app (14 Dec),** built with `npm run dist` and installed from the .dmg, test data only:

| Check | Result |
| --- | --- |
| Size | .dmg 333 MB, installed app 947 MB |
| First start | Works. The first time it was opened nothing happened; the second time it took about a minute. Later starts took 7 seconds |
| Menu bar icon | Clear in dark mode and in light mode. The menu bar stayed dark in light mode because of the wallpaper, so it has not been seen on a light bar |
| Pairing from the hosted dashboard in Chrome, after Google sign-in | Works |
| Save a job and read it back | Works |
| Pause and resume (WhatsApp, not linked) | Works |
| Closing the window, then Open, Open data folder and Quit from the menu | Works |
| Opening the app again (Finder, Dock) while it runs in the menu bar | Did nothing: macOS sends "activate", and the app only listened for Windows' second-instance. Fixed in this branch: it shows the window, except for the activation at launch, so a copy started hidden at sign-in stays hidden |
| Start when I sign in | **Fails.** macOS answers "Unable to set login item: Operation not permitted", and the switch goes back to off without saying why. The likely cause, not confirmed, is that the app is not signed (H7) |
| Model download in the app | Works: the speech models (766 MB) in under 3 minutes; the search model is skipped. |
| Voice notes to text | The packaged speech code and models work, run directly rather than through WhatsApp, with computer-spoken recordings: an English Ogg/Opus note came back as the right text, and a French one was marked `fr` and not transcribed |
| Delete all data | Works. Cancel keeps everything; the downloaded models are kept on purpose |

**Downloaded copy (14 Dec):** macOS blocks it. The unsigned .dmg was downloaded in Safari (from a local server, which adds the same quarantine flag as a website) and opened without a warning. The app copied from it did not open: "“Job Gateway” Not Opened. Apple could not verify “Job Gateway” is free of malware that may harm your Mac or compromise your privacy.", with only Done and Move to Bin. Right-click then Open showed the same message. **Open Anyway works:** after one blocked attempt, System Settings, Privacy & Security, Security showed "“Job Gateway” was blocked to protect your Mac" with an Open Anyway button; after clicking it and confirming with the Mac password, the same downloaded copy started, gateway included (macOS ran it from a temporary location, App Translocation, because it had not been moved). So testers have a way in, but it takes several steps in System Settings that most people would not find: Apple signing and notarisation (H7) still need to come before a Mac release.

## How the gateway and dashboard work today

- The gateway (`src/app.ts`) is Express on `127.0.0.1:4100`. Every `/api` route needs `Authorization: Bearer <key>`: the owner key or the agent key (`src/middleware/api-key.ts`). `/api/guide` and `/api/setup-guide` are open. There is no CORS and no `Host` check, which is fine today because only local programs call it.
- The dashboard (`dashboard/`, Next.js) calls the gateway **from its server**: `dashboard/src/lib/gateway.ts` is `server-only`, adds the owner key, and is used by Server Components and server actions. The key never reaches the browser.
- Media and pictures go through dashboard routes (`dashboard/src/app/media`, `dashboard/src/app/pictures`) that proxy the gateway.
- The dashboard has its own local password login (`npm run set-password`).

**The big consequence:** a dashboard hosted on Vercel cannot reach `127.0.0.1` on the user's machine from its server. All data fetching and every action has to move into the browser. That is the largest piece of work in this plan, and it touches every page the team is redesigning.

## The desktop app (Electron)

Tolu's requirement: one installer for Windows and macOS, and the user must always be able to see what the gateway is doing and switch it off. Nothing should run quietly in the background without the user knowing.

### Why Electron

The gateway is already Node.js, and Electron runs Node in its main process, so the gateway code moves in almost unchanged. It builds Windows and macOS installers from one codebase (electron-builder: NSIS `.exe` for Windows, `.dmg` for macOS) and has a standard auto-update path (electron-updater). Tauri gives smaller installers, but it would need the Node gateway shipped as a separate sidecar binary, which brings back the hard packaging problems Electron solves for us.

### How it runs

- The Electron main process starts the gateway in an Electron `utilityProcess`, so a gateway crash does not take the window down, and the app can restart it.
- **Native modules must work under Electron's Node version.** The production install has three (checked 12 Dec 2026 with `npm ls --omit=dev` and a search for `.node` files): `better-sqlite3` (Prisma's SQLite adapter, needs a rebuild for Electron), `onnxruntime-node` (from `@huggingface/transformers`) and `sharp` (from both `@huggingface/transformers` and Baileys). The other `.node` files in `node_modules` belong to development tools. Each must be built for Windows x64, macOS arm64 and macOS x64. The new speech model adds a fourth, `sherpa-onnx-node` (see "Speech to text"), which ships ready-built packages for all three and carries its own ONNX Runtime. This is the riskiest step and goes first (milestone H0).
- The local models (embeddings, speech to text, OCR data) are large. Download them on first use instead of putting them in the installer, with a progress bar and a size shown up front.
- Data lives in the operating system's app data folder (`%APPDATA%` on Windows, `~/Library/Application Support` on macOS), not next to the program.

### What the window shows (the "control panel")

A small window plus a tray (Windows) or menu bar (macOS) icon that is always visible while the gateway runs. It is a control panel, not a second dashboard:

- **Status at the top:** Running, Paused or Stopped, in words and colour, with one big Pause / Resume button and a Quit button that really stops everything.
- **Connections:** WhatsApp, Telegram and each alert inbox: connected, paused or needs attention, with a Pause button for each.
- **What it reads:** the list of chats, websites and inboxes it is watching, so the user can see exactly what is collected. Unwatched chats are named as "metadata only".
- **Activity log in plain words:** "Read 3 new messages in Lagos Tech Jobs", "Swept jobs.example.com, 2 new listings", "Agent marked a job as applied". Counts and names only, never message text, so the log is safe to show and screenshot.
- **Who can reach it:** agents that used it recently, and **paired browsers** (name, paired on, last used) with a Remove button each.
- **Pairing:** the pairing code appears here (see below).
- **Settings:** start at login (**off by default**, asked during first run), where the data is stored, and **Delete all my data** (with a clear confirm) that wipes the database, sessions and media.
- **Closing the window** only hides it, and says so the first time ("Job Gateway is still running. Quit it from the tray icon."). Quitting stops the gateway and the icon disappears, so the icon always tells the truth.

### Signing and trust

- **macOS:** apps outside the App Store must be signed with an Apple Developer ID and notarised, or Gatekeeper blocks them. Needs a paid Apple Developer account and a Mac (or a macOS CI runner) to build and sign.
- **Windows:** unsigned installers get a SmartScreen warning. A code signing certificate reduces it; reputation builds over time. Check current certificate options and prices before buying (not verified here).
- Auto-updates must be signed too, or users cannot trust them.

## Speech to text

Dictation in Chrome and Edge uses the browser's speech recognition, which sends the audio to Google. Everywhere else, and for voice notes, the gateway uses a local model: Whisper tiny.en (`src/lib/models.ts`, 42 MB). Users who do not want their voice sent to Google, and users whose agent is down, depend on that local model, so it has to be good.

### What the test showed (12 Dec 2026)

Three clips of Tolu reading known text (about 17 seconds each: dictation instructions, a job post with tech words, Nigerian names and places), run on Tolu's laptop (Intel i5-10300H, 16 GB RAM, CPU only, 4 threads). Each model ran in its own process. Test files are in `spike/data/stt-compare` (ignored by git).

| Model | Words wrong (clip 1 / 2 / 3) | Average | Time per clip | Memory | Download |
| --- | --- | --- | --- | --- | --- |
| Whisper tiny.en (today) | 61% / 61% / 75% | 66% | about 1.4 s | 0.55 GB | 42 MB |
| **Parakeet Unified EN 0.6B**, int8, through `sherpa-onnx-node` | 23% / 9% / 28% | **20%** | about 2 s | 0.97 GB | 663 MB |
| Whisper large-v3-turbo, q8, through transformers.js | 23% / 11% / 39% | 24% | about 13 s | 2.7 GB | 1.09 GB |

On the Nigerian names clip, Parakeet got Chiamaka, Paystack, Ikeja, Victoria Island and Abuja right; turbo wrote "SpaceTag" and "Liketja"; tiny.en wrote "Peace Talk" and "San Diego City". The scoring counts style differences ("front-end" against "frontend", "Do not" against "Don't") as errors, which raises every score a little. One speaker, quiet room, English only: other accents and noise will differ, and turbo was not tested on Yoruba or Hausa.

### The line-up

Decided by Tolu on 12 Dec 2026: **one local engine, Parakeet Unified EN 0.6B** (NVIDIA Open Model License, commercial use allowed), for both dictation and voice notes. Whisper tiny.en is removed (too inaccurate) and Whisper large-v3-turbo is not used (too slow on CPU). Voice notes are transcribed all the time, so the engine matters more than dictation alone suggests.

| Where | Engine |
| --- | --- |
| Voice notes (WhatsApp, Telegram) | Parakeet, always local |
| Dictation, any browser | Parakeet, local |
| Dictation in Chrome or Edge, if the user chooses it | Google, through the browser (audio goes to Google); stays as an option |

**Voice notes in other languages.** Voice notes come from other people, so the owner's own language says nothing about the next note. Parakeet is English only, and given French or Yoruba it writes English-sounding nonsense rather than failing. That nonsense would go through job detection and search and could create false jobs. So:

1. **Check the language of each voice note first,** with the spoken language identification in `sherpa-onnx-node` (the same package as Parakeet). It uses a small multilingual Whisper model only to detect the language, not to transcribe. Its size and accuracy are checked at the start of S1; if it is not good enough, S1 ships without it and says so.
2. **English goes to Parakeet.** Nigerian Pidgin and English mixed with other languages will usually be detected as English and go to Parakeet too; there is no better engine for them today.
3. **Anything else is saved as "Voice note in <language>, not transcribed",** shown plainly on the dashboard and to agents, so nothing is made up.
4. **Translation is the agent's job.** The gateway stores the transcript in its original language with the detected language; the agent translates when it reads it. No translation model on the computer.

Considered and left out for now:

- **Whisper large-v3-turbo** (MIT): the only option found that lists Yoruba and Hausa, but about 13 s for 17 s of speech and 2.7 GB of memory on Tolu's laptop. Not used.
- **Qwen3 ASR** (0.6B, 1.7B; Apache 2.0): 30 languages, none African; runs through Python and a GPU (CUDA, vLLM), with no ONNX or GGUF build for Node.
- **Cohere Transcribe 2 Nano** (450M; Apache 2.0): 14 languages (English, French, German, Italian, Spanish, Portuguese, Greek, Dutch, Polish, Chinese, Japanese, Korean, Vietnamese, Arabic), none of the Nigerian languages. Released December 2026 with no ONNX build yet. **The first candidate for other languages (S2)** once one appears and it passes the same test as Parakeet; it can also remove "um"s.

Text clean-up when the agent is down is a separate question: it needs a small local language model, which none of these provides.

### What changes

- Parakeet replaces Whisper tiny.en in `src/services/transcription.service.ts` and `src/lib/models.ts`, for dictation and voice notes. It runs through `sherpa-onnx-node` (k2-fsa, Apache 2.0, checked 12 Dec 2026: published since May 2024, no install scripts, `npm audit` clean), pinned exactly.
- The model (663 MB) is downloaded by `npm run models:download` today, and on first use in the desktop app, with its size shown.
- One model loaded at a time, shared by dictation and voice notes, as today.
- Voice notes gain a detected language and a "not transcribed: other language" state, shown on the dashboard and in the API.
- The dashboard's dictation setting and the desktop control panel show which engine is in use and whether audio leaves the computer.

## Pairing a browser with the gateway

Each browser that uses the hosted dashboard gets its own secret, so one can be removed without touching the others.

1. The user signs in on our site and opens "Connect your gateway".
2. The page calls `POST /api/pair/start` on the gateway (allowed origin only, no secret yet). The gateway shows a 6 digit code **in its own window** and nowhere else.
3. The user types the code into the page, which sends it with `POST /api/pair/confirm`. Typing it proves the person at the browser can see the gateway's window, so a random site cannot pair itself silently.
4. The gateway returns a long random secret for that browser and stores only its hash, with a name ("Chrome on Tolu's laptop"), the time and the origin.
5. The browser keeps the secret. The page tells our server only the gateway's random id and name, for the account's list of gateways. Never the secret.

Rules: the code expires after 2 minutes, allows 5 tries, and one pairing can run at a time. Pairing routes are rate limited. The secret is compared in constant time. Removing a browser in the control panel or the dashboard deletes its hash at once.

## Gateway changes

1. **`Host` check** on every request, including the open guide routes: only `127.0.0.1:<port>`, `localhost:<port>` and `[::1]:<port>`. Anything else gets 421. This blocks DNS rebinding.
2. **CORS allowlist** from a new env value `DASHBOARD_ORIGINS` (our hosted origin, plus `http://127.0.0.1:4200` for local development). Exact matches only, never `*`. Preflights answer 204 with `Vary: Origin`, the allowed methods and headers, `Access-Control-Max-Age`, and `Access-Control-Allow-Private-Network: true` when Chrome asks for it. A request with an `Origin` not on the list gets 403. Requests without `Origin` (agents, MCP, curl) are unchanged. Write it as our own small middleware, as the test server did, rather than adding the `cors` package.
3. **A third kind of caller: paired browsers.** A new Prisma model (for example `DashboardDevice`: id, name, secret hash, origin, created, last used) and `requireApiKey` accepting owner key, agent key or a device secret. Browsers get the owner's permissions, since the dashboard needs them. "Delete all data" and "unlink WhatsApp" ask for confirmation in the gateway window as well.
4. **No changes on GET.** Audit all GET routes in `src/routes/index.ts` (not checked yet) and add a test that fails if a GET route writes.
5. **Media and pictures:** an `<img>` cannot send an `Authorization` header. The gateway issues short-lived signed URLs (HMAC, about 60 seconds, bound to one file) that the dashboard puts in `src`.
6. **Event stream (`/api/events`):** `EventSource` cannot send headers. The dashboard reads the stream with `fetch` and a streaming reader, with the secret in the header. No secrets in query strings.
7. **Status for the control panel:** an in-process feed of the plain-words activity log above.

The `Host` check, CORS and the GET audit are worth doing now, even before hosting, because they also harden today's local setup.

## Dashboard changes

1. **Two parts of one Next.js app on Vercel:** the public site (`www`, can carry analytics and ads) and the app (`app.` subdomain, **no third-party scripts at all**). The paired secret sits in the browser, so any script injected into the app's origin could read the user's gateway. The app gets a strict Content Security Policy: `connect-src 'self' http://127.0.0.1:4100 http://localhost:4100`, no inline scripts, no outside script hosts.
2. **Move data fetching to the browser.** Replace the server-only `gateway.ts` with a browser client that adds the device secret, reuses the Zod schemas in `dashboard/src/schemas/gateway.schema.ts`, and runs through TanStack React Query (stable keys, invalidated after each mutation). Server actions that call the gateway become client mutations. This touches every page, so it has to be planned with the redesign owners (Home and Jobs, Search and Messages, Sources, Agent, shared pieces).
3. **Accounts on our side:** Google sign-in only (Tolu's choice, 13 Dec 2026; email and password came first and were replaced the same day), then a `jose` JWT in an httpOnly cookie (`sameSite: lax`, `secure` in production). Neon Postgres (Tolu's choice, 13 Dec 2026; the plan first said MongoDB Atlas) holds users and their gateways list (id, name, paired on, last seen as reported by the browser). Nothing else. The local `set-password` login stays for people who run the dashboard themselves.
4. **Connection screen,** shown until the gateway answers:
   - Not installed: download links.
   - Not running: "Open Job Gateway", with how to start it.
   - Before the first connection: explain Chrome's prompt and ask them to choose Allow.
   - Blocked: how to reset it in site settings. (Telling "blocked" apart from "not running" may be possible with the Permissions API; check in H0.)
   - Not paired: the pairing steps above.
   - Connected: the dashboard.
5. **Phones:** the dashboard works only on the computer running the gateway. A phone version would need an end-to-end encrypted relay through our server, which is out of scope here; it is planned as M1 in [`mobile.md`](mobile.md), after a website-only mode that needs no gateway.

## Milestones

Each is one or more small PRs into `dev`.

| # | Milestone | Done when |
| --- | --- | --- |
| H0 | **Feasibility spike:** an Electron shell that runs the current gateway with rebuilt native modules on Windows and macOS; the localhost test in Edge, Firefox, Safari and Brave; whether "blocked" can be told apart from "not running" | Both installers start the gateway and read a real job; browser matrix recorded in this file |
| H1 | **Gateway hardening:** `Host` check, CORS allowlist, GET audit, tests (Vitest + Supertest) | Tests prove a wrong host, a wrong origin and a missing secret all fail |
| H2 | **Pairing and device secrets** | A browser pairs with a code, works, and stops working the moment it is removed |
| H3 | **Desktop control panel:** status, connections, activity log, paired browsers, pause, quit, delete all data, start at login **Done 12 Dec 2026** (PR for `feature/h3-desktop-panel`): the window in the dashboard's look, checked at 480 to 1920 px; the gateway sends the pairing code to the window over the process channel. Model download in the app added the same day. Still to come: Telegram login in the app, recent agents beyond "listening". | A new user can see everything the gateway reads and stop it in one click |
| H4 | **Browser data layer in the dashboard,** page by page **Done 13 Dec 2026** (PRs #72 to #82): a "Connect this browser" screen pairs the browser and keeps its secret in local storage; every page (Home, Jobs, Messages, Search, Agent, Sources, Gateway) and the top bar read the gateway from the browser with TanStack React Query, and every action calls it directly. Pictures, voice notes and documents load through file links (an expired link is renewed; a voice note resumes where it was). Live updates come from `/api/events` read with `fetch` (a paired browser's stream does not count as an agent listening). Dictation and transcription go straight to the gateway. The dashboard's proxy routes and its server gateway client are gone, and it no longer holds the gateway's key. | Every page works with the gateway called only from the browser |
| H5 | **Signed media URLs and fetch-based event stream** **Gateway side done 12 Dec 2026** (PR for `feature/h5-file-links`): `POST /api/file-links` and 60-second HMAC links at `/api/files/...`; `/api/events` tested with `fetch`, an `Authorization` header and the dashboard's origin. The dashboard uses them since H4 (13 Dec 2026), and the file routes send the safety headers the dashboard proxy used to (nosniff; anything that could run scripts is a sandboxed download). | Images and live updates work in the hosted app |
| H6 | **Accounts, `app.` subdomain, CSP, connection screen** on a Vercel preview. **CSP done 13 Dec 2026:** set per request in `dashboard/src/proxy.ts` with a nonce and `'strict-dynamic'` (`lib/csp.ts`); the gateway origin is allowed for `connect-src`, `img-src`, `media-src` and `frame-src`, styles allow inline attributes. Nonces cannot go on prerendered shells, so `cacheComponents` (Partial Prerendering) is off and every page renders per request; a hash-based CSP with SRI was tried first and broke hydration (Next's inline scripts). Zod runs `jitless` (`instrumentation-client.ts`) so its eval probe is not reported. **Connection screen done 13 Dec 2026** (Chrome's local network prompt and the Blocked state). **Accounts built 13 Dec 2026, not yet on a preview:** Tolu chose **Neon Postgres** (with Prisma and Neon's adapter) over MongoDB Atlas; `AUTH_MODE=accounts` turns on Google sign-in (only Google, changed from email and password the same day), each account lists the gateways its browsers paired with (by the gateway's own `gatewayId`), pairings are kept per account in the browser and removed on sign-out. Vercel project at `job-gateway-one.vercel.app`, in `HOSTED_DASHBOARD_ORIGINS` (desktop app). Still to do: a Google OAuth client and its Vercel env vars, `db:deploy` against Neon (Tolu), then the end-to-end check. The `app.` subdomain waits for a domain. | A new user goes from Google sign-in to a working dashboard on the preview |
| H7 | **Signing, notarisation, auto-update, download page** | Signed installers on both systems update themselves |

| S1 | **Parakeet:** replaces Whisper tiny.en for dictation and voice notes, with a language check on voice notes. Does not depend on hosting and can be done any time **Done 12 Dec 2026** (PR for `feature/s1-parakeet`): voice notes checked with Whisper tiny, transcribed in 30 s pieces; 5 stored English notes transcribed, a silent one marked `nn`; about 2 GB peak memory. | A dictation and an English WhatsApp voice note are both transcribed by Parakeet; a voice note in another language is marked "not transcribed" with its language |
| S2 | **Other languages:** add Cohere Transcribe 2 Nano (or a better engine) once it runs from Node and passes the same test | A French voice note is transcribed in French |

Later: licence check tied to the account, phone access through an encrypted relay, a small local language model for clean-up when the agent is down, a model for Yoruba, Hausa and Igbo voice notes.

## Risks

| Risk | Fallback |
| --- | --- |
| Native modules will not rebuild for Electron on one system | Run the gateway on a plain Node binary shipped inside the app instead of Electron's Node |
| Safari or Firefox blocks `https` to `http://127.0.0.1` | Support Chrome and Edge first and say so on the download page; or the gateway's window opens the dashboard locally for those users |
| Chrome's prompt confuses people and they click Block | The explainer before it, and the "Blocked" screen with reset steps |
| Port 4100 is taken on a user's computer | The port stays fixed at 4100 (the app's CSP and browser client name it); the control panel says clearly what holds it. A port choice can come later with a matching CSP |
| **Our own hosted code is the trust anchor.** A bad commit or a compromised deploy of the app could read every paired gateway and send the data to our server through `'self'`. CSP cannot stop that. | Protected `main` and deploy pipeline with required review, no deploy from laptops, published build hashes; later, an option to load the dashboard from the desktop app itself so a user does not have to trust our live deploy. The "we never hold your chats" promise depends on this and should say so in the privacy policy |
| An injected script in the app origin steals a device secret | No third-party scripts on `app.`, strict CSP, secrets removable from the gateway window |
| Moving fetching to the browser clashes with the redesign | Agree the order with the redesign owners before H4; do one page end to end first |
| WhatsApp bans numbers or Baileys breaks | Unchanged from `PLAN.md` section 10 |
| Signing costs (Apple account, Windows certificate) | Budget them before H7 |
| Parakeet's 663 MB download or 1 GB of memory is too much on some computers | Say the sizes before downloading; transcription can be switched off, as it can today |
| Voice notes in Yoruba, Hausa or Igbo stay untranscribed, since no engine found covers them well | Mark them clearly; revisit when a model that covers them runs from Node |

## Decisions for Tolu

1. The domain names for the public site and the app.
2. ~~Whether we support only Chrome and Edge at launch if Safari or Firefox fail in H0.~~ Chrome and Edge only for now, 13 Dec 2026.
3. ~~When H4 starts relative to the UI redesign.~~ Done 13 Dec 2026, by Dave alone after the redesign.
4. Whether S1 goes in before the desktop app work, since it helps today's users too.
