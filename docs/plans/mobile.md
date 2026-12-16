# M1: Mobile version (plan, 16 Dec 2026)

Status: plan only, waiting for Tolu's decisions at the end. Nothing is built.

## Goal

The owner checks and acts on their job gateway from their phone, away from the computer: see new jobs, read and approve (or edit, or send back) the drafts their agent wrote, including the filled form from P1, and see whether WhatsApp, Telegram and the inboxes are still connected.

The promise from the hosted-dashboard plan stays: **we never hold anyone's chats.** Our server may carry the owner's data between the computer and the phone, but only encrypted with keys it never sees.

## Why a phone cannot use the dashboard today

The hosted dashboard works because the browser and the gateway are on the same computer: the page calls `http://127.0.0.1:4100` with the browser's paired secret (`dashboard/src/lib/gateway-browser.ts`), and the gateway refuses any other host (`421`) and any other website (`403`). On a phone, `127.0.0.1` is the phone itself, and the gateway is behind the owner's home router with no open port. `docs/plans/hosted-dashboard.md` ("Dashboard changes", item 5) left phones out for exactly this reason and named the way in: an end-to-end encrypted relay.

## The approach

### 1. An installable web app, not a native app (first)

The phone gets the same hosted dashboard, installed to the home screen as a web app (a manifest and a service worker), with a phone layout for the few screens that matter away from the desk. Every page is already responsive (390 px upwards), and the data layer is shared, so one codebase serves both.

- Android Chrome installs it and shows notifications.
- iPhone: notifications only work once it is added to the Home Screen (iOS and iPadOS 16.4 or later), and permission can only be asked after a tap ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).
- A native app (React Native) stays possible later; the relay and encryption below would carry over unchanged.

### 2. An end-to-end encrypted relay through our server

```
phone (web app)  <-- wss, encrypted frames -->  relay (our server)  <-- wss, encrypted frames -->  gateway (desktop app)
```

- **The gateway connects out.** When the owner turns on "Reach from my phone" in the desktop window, the gateway opens one WebSocket **out** to the relay and keeps it open, reconnecting with backoff. No port is opened on the computer, as today. Off by default; turning it off closes the socket and the phone gets nothing.
- **The relay only forwards.** It joins the phone's socket and the gateway's socket for the same account and gateway id, and passes frames it cannot read. It logs sizes and times, never contents.
- **Every frame is encrypted** with a key only the gateway and that phone hold (below). Inside a frame is an ordinary API call: method, path, headers, body, and back the status and body. So the gateway answers with the same routes, checks and Zod schemas as today; the relay adds no API of its own.
- **Large answers** (P1 screenshots up to 5 MB, voice notes, pictures) go in chunks under the relay's frame limit, fetched only when the owner opens them.
- **The event stream** (`/api/events`) runs over the same socket, so the phone updates live while the computer is on.

### 3. Pairing a phone: a QR code, keys the server never sees

1. The owner signs in on the phone (Google, as on the hosted site) and opens "Connect your phone".
2. The desktop window shows a QR code holding the gateway id, the gateway's public key for this pairing and a one-time code. It is never sent through our server, so the server cannot swap in its own key.
3. The phone scans it, makes its own key pair, and sends its public key and the one-time code to the gateway through the relay.
4. The desktop window asks "Connect Tolu's phone (Android, Chrome)?". The owner confirms there.
5. Both sides work out the same secret (ECDH P-256, then HKDF) and use AES-256-GCM with a counter for every frame. All of it is the built-in Web Crypto API in the browser and in Node: **no new package**.
6. The phone keeps its key in IndexedDB as a key that cannot be exported. The gateway stores the phone like a paired browser (a `DashboardDevice` row of kind `phone`), so removing it in the window or the dashboard cuts it off at once.

### 4. What a phone may do

A phone is easier to lose than a laptop, so it gets less than a paired browser. The gateway enforces this with a route list for callers of kind `phone`, not the dashboard.

| Allowed | Not from a phone |
| --- | --- |
| Home summary, gateway status, connection states | Delete all data, unlink WhatsApp or Telegram |
| Jobs and opportunities: list, open, change status | Add or change alert inboxes (they hold passwords) |
| Drafts: read, approve, edit, send back; P1 captures and screenshots | Pair or remove browsers and phones |
| Messages and search (read) | Change retention, the Sending setting, or which chats are watched |
| Instructions: read; edit general and per-source text | Anything the agent key cannot do either, unless listed on the left |

### 5. When the computer is off

The note in the skills plan asked that features not needing the gateway keep working without it. With nothing readable on our server, that means:

- **Last copy on the phone:** the phone keeps the last jobs, drafts and status it saw (encrypted with its own key in IndexedDB), shown read-only with "As of 14:05, your computer is off".
- **Actions wait in an encrypted outbox:** approving, editing or sending back a draft, or changing a job's status, is encrypted on the phone and held by the relay (at most 7 days and 100 items per gateway) until the gateway connects, which applies them in order. Drafts already carry a version, so an approval of a draft the agent has since changed is refused (`409`) and the phone is told, as on the computer.
- Nothing else is stored on our side.

### 6. Notifications

Web Push from our server to the phone, triggered by the gateway through the relay ("a draft is waiting", "WhatsApp disconnected").

- **First version: no content.** "Job Gateway: 2 drafts are waiting for you." Our server learns only that something happened.
- **Later:** the gateway encrypts the real text with the phone's key and the service worker decrypts it on the phone, so the notification can say "Draft for Backend engineer at Kora" without our server reading it.

## Changes, by place

**Gateway (`src/`)**
- Relay client: one outbound WebSocket, reconnect with backoff, frame decrypt and encrypt, then the request runs through the existing Express app in process, so every route, check and test still applies.
- `DashboardDevice` gains `kind` (`browser` or `phone`) and the phone's public key; a migration.
- A route allowlist for `phone` callers, with a test that every route is either listed or refused (like the GET read-only test).
- The outbox: apply queued actions in order on connect, report each result back.

**Desktop app (`desktop/`)**
- "Reach from my phone" switch, relay connection state, the QR code, the confirm prompt, and phones in the device list.

**Relay (new, small)**
- WebSocket endpoint for gateways and phones, joined by account and gateway id, with the outbox and Web Push sender. Where it runs is decision 3.

**Dashboard (`dashboard/`)**
- `gateway-browser.ts` gets a second transport: the same calls go over the relay when the page is not on the gateway's computer. File links become chunked downloads turned into blob URLs. The CSP's `connect-src` (`dashboard/src/lib/csp.ts`) adds the relay's origin.
- Web app manifest, service worker (offline shell, push), install prompt.
- Phone screens: a bottom bar with Home, Approvals, Jobs and Status; the existing draft panel and P1 capture block reused.

**Hosted accounts (Neon)**
- Each gateway gets a relay token, issued to the signed-in owner and handed to the gateway over localhost by the paired desktop browser, so the relay knows which account a gateway belongs to.

## Milestones

| | What | Done when |
| --- | --- | --- |
| M1-0 | **Spike, 2 to 3 days.** Relay on the chosen host; Web Crypto ECDH and AES-GCM on Android Chrome and iPhone Safari; install and push on both; how long iPhone keeps a web app's storage; round-trip time for a draft approval | Numbers written into this plan; decision 3 made |
| M1-1 | Relay service and the gateway's relay client, switch in the desktop window | The desktop app shows "Reachable from your phone"; an in-memory relay passes the gateway's API tests through encrypted frames |
| M1-2 | Phone pairing by QR code and the encryption | A real phone pairs; removing it in the window cuts it off; a frame changed in transit is refused |
| M1-3 | Relay transport in the dashboard, phone route allowlist on the gateway | Every allowed page works from the phone with the computer on; refused routes give `403` |
| M1-4 | Phone screens and the installable web app | Approvals end to end on a phone, including a P1 screenshot |
| M1-5 | Computer off: last copy and the encrypted outbox | Approve on the phone with the computer off; it applies when the computer comes back, or the phone says why not |
| M1-6 | Notifications (no content first) | "A draft is waiting" reaches an installed phone within a minute |

Each milestone gets its own PR into `dev`, with tests, the usual checks, and phone-width checks (and a real phone from M1-2).

## Risks

| Risk | What we do |
| --- | --- |
| **Our hosted code is the trust anchor, now on phones too.** A bad deploy of the web app could read the phone's key and send data home; encryption cannot stop that | Same as the hosted-dashboard plan: protected `main` and deploys, no third-party scripts on the app, published build hashes; the privacy policy says so plainly |
| Vercel can hold WebSockets, but each one closes at the function's time limit, and the phone and gateway may land on different instances, so they need a shared message broker ([Vercel docs](https://vercel.com/docs/functions/websockets)) | Spike it against a host that keeps both sockets in one place (decision 3) |
| iPhone may clear a web app's storage after a period without use, losing the phone's key | Measure in M1-0; if it happens, the phone pairs again by QR (one minute) and says why |
| A lost or stolen phone | Phones get the smaller route list; remove it from the desktop window or the dashboard; the outbox cannot delete data |
| Relay cost with every gateway holding a socket open all day | Measure in M1-0; idle sockets send a ping every few minutes only |
| The outbox applies an action the owner no longer wants | Shown on the phone as "waiting for your computer", cancellable until applied; drafts are version-guarded |

## Decisions for Tolu

1. **Web app first, native app later?** Recommended: yes, an installable web app; React Native only if the web app falls short in M1-0 or M1-4.
2. **Encrypted relay instead of storing readable data on our server?** Recommended: yes. This changes the earlier note ("storing the owner's data on our side"): our server carries and briefly queues data it cannot read, and holds nothing readable.
3. **Where the relay runs** (after the spike). Candidates: Cloudflare Durable Objects (one object per gateway holds both sockets and the outbox; a new account), a small Node server on Fly.io or Render, or Vercel Functions with a Redis broker such as Upstash. Recommended to spike first: Durable Objects, as it fits "two sockets meet in one place" best.
4. **What a phone may do:** the table in section 4. Anything to add or remove?
5. **Computer-off outbox in M1, or later?** Recommended: in M1 (M1-5), since approving away from the desk is the main reason for a phone version.
6. **Test phones:** which Android phone and which iPhone (iOS 16.4 or later) we test on, and who holds them.
