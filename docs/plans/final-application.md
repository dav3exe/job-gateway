# See the final application (milestone P1, planned 16 Dec 2026)

Tolu's milestone from `docs/plans/skills-and-admin.md`. When an agent applies through a form on a website, the owner should see exactly what went in: before it is submitted where the send setting is "I approve first", and as a record afterwards.

## Today

- An agent that applies through a form saves a draft with `channel: "form"` and a text it writes itself (`save_draft`, `src/services/draft.service.ts`). The owner approves that text, but never sees the form: which fields the agent filled, with what, which CV it attached, or the page it was on.
- Files the gateway stores today are chat media (`MEDIA_DIR`, `data/media`), chat pictures and source logos. The dashboard shows them through short-lived signed links (`src/lib/file-links.ts`, kinds `message-media`, `chat-picture`, `source-logo`).
- The message clean-up (`src/services/retention.service.ts`) deletes every file in the media folder that no message points to. Anything P1 stores must therefore live in its own folder, or the next sweep would delete it.
- Request bodies are capped at 64 KB of JSON (`src/app.ts`), so a screenshot cannot go through the normal routes.

## What P1 adds

### 1. A record of the filled form: a "capture"

A capture belongs to a job's draft and holds:

- `stage`: `before_submit` (the form filled in, not sent yet) or `after_submit` (the page that says it went through, optional).
- `pageUrl`: the page the form is on.
- `fields`: what the agent entered, as a list of `{ label, value }` in the order on the page. A file upload is a field too, with the file's name as the value ("CV: tolu-david-cv.pdf").
- `screenshot` (optional): one PNG, JPEG or WebP image of the page, full length where the browser allows it. Up to 5 MB.

Fields are the main record: small, searchable and readable on a phone. The screenshot shows what the field list cannot (the layout, a checkbox, a dropdown the agent picked). An agent should send both where it can, and fields alone where it cannot take a screenshot.

A capture belongs to one draft version: saving the draft again (a new version) clears its captures, as it clears an approval, so the owner never approves an old form. Approving or marking sent keeps them. One capture per stage: attaching again replaces it.

### 2. How agents attach it

- **MCP:** a new tool `attach_application` with `id` (the job), `version` (the draft version), `stage`, `pageUrl`, `fields` and an optional `screenshotPath`: the path of the image file on this computer. The MCP server runs on the same computer as the agent's browser, so it reads the file itself and uploads it. The agent never has to put the image's bytes into a tool call, which would cost far more than the image is worth. The MCP server accepts only a PNG, JPEG or WebP file, checked by its first bytes, not its name, and up to 5 MB.
- **HTTP:** `PUT /api/jobs/:id/draft/capture` with `{ version, stage, pageUrl, fields }`, then, for a screenshot, `PUT /api/jobs/:id/draft/capture/<stage>/screenshot` with the raw image as the body and `Content-Type: image/png` (or `image/jpeg`, `image/webp`). That one route takes up to 5 MB; every other route keeps the 64 KB limit.
- Both answer with the job, whose `draft.captures` now holds the capture (without the image itself).
- Wrong version: `409 CONFLICT`, as for approvals. Not an image, the wrong type or too big: `400` or `413` with a clear message.

### 3. When the owner approves first

- For a `form` draft, the agent fills the form, does **not** submit, saves the draft (its text says what it is applying for and anything the owner should know) and attaches the `before_submit` capture.
- A `form` draft cannot be approved until it has a `before_submit` capture: approve answers `409` with "Your agent has not attached the filled form yet." Otherwise the owner would approve a form they have not seen, which is the thing P1 exists to stop. The dashboard says so in place of the Approve button.
- After approval, the agent submits exactly that form, then may attach the `after_submit` page, then calls `mark_draft_sent` as today.
- If the agent has to change anything in the form after approval (the page reloaded, a field was cleared), it must not submit: it fills it in again, attaches a new `before_submit` capture and saves the draft again, which asks the owner again.

### 4. When the agent sends itself

It fills the form, takes the `before_submit` capture, submits, records the draft with `status: "sent"` and attaches the captures. Nothing waits for the owner, but the record is there.

### 5. What the owner sees

In the draft panel (job details and the Agent page), under the message:

- **Filled form:** the site and page (the host as a link to `pageUrl`), the fields as a two-column list (label, value; long values wrap), and the screenshot as a thumbnail. Pressing it opens the full image in a dialog that locks the page behind it and scrolls on its own; Esc, a click outside or Close shuts it.
- **After submitting:** the same for the `after_submit` capture, when there is one.
- A `form` draft without a capture says "Waiting for your agent to attach the filled form" instead of Approve.
- Images load through the existing signed links, with a new kind `application-capture` (owner only, 60 seconds, one file per link).

### 6. Storage, privacy and clean-up

- Screenshots go in their own folder next to the media folder (`data/applications`), named by a random id, never by anything from the page. The message clean-up never looks there.
- A new table `ApplicationCapture` (job, draft version, stage, page URL, fields as JSON, file name, type, size, time), deleted with its job. On start, and after every message clean-up, the gateway removes files in `data/applications` that no capture points to (for example after a chat and its jobs were removed).
- Jobs the owner applied to are kept by the message clean-up already (`applied` is one of the kept statuses), so their captures stay as long as the job does.
- Delete all data (the desktop app) already empties the whole data folder except the models, so captures go with it.
- Everything stays on the owner's computer; the hosted dashboard only shows it through the signed links, like chat images.
- A capture can hold personal details (phone, address, the CV's name). The agent key reads the fields back through the job, as it reads the draft; the screenshot itself is served to the owner only.
- The guide's rules get one line: never fill in, capture or record a password, a card number or a government ID; if a form asks for one, stop and ask the owner. The gateway also drops any field whose label says password, card number, CVV, PIN or SSN, and says so in its answer.

### 7. What P1 does not do

- The gateway does not drive the browser or take screenshots itself; the agent does, with its own browser tools.
- No video or step-by-step recording of the agent filling the form.
- No check that the form the agent submits matches the capture: the guide asks agents to submit exactly what was approved, as with messages today.

## Files

- `prisma/schema.prisma` and a migration: `ApplicationCapture`.
- `src/services/capture.service.ts` (new): attach, replace, clear on a new draft version, orphan clean-up; `src/lib/image-type.ts` (new): image type from the first bytes.
- `src/services/draft.service.ts`: clear captures on save; refuse approval of a `form` draft without a `before_submit` capture.
- `src/services/job-dto.ts`: `draft.captures` (`stage`, `pageUrl`, `fields`, `hasScreenshot`, `createdAt`).
- `src/controllers/job.controller.ts`, `src/routes/index.ts`, `src/app.ts`: the two routes, the 5 MB raw body on the screenshot route only.
- `src/lib/file-links.ts` and its controller: kind `application-capture`, owner only.
- `src/mcp/server.ts`: `attach_application`, reading and checking the file before uploading.
- `src/server.ts`: the applications folder and the clean-up on start and after sweeps.
- `docs/agent-guide.md`, `docs/agent-instructions.md`, `README.md`: the flow, the tool, the routes and the rule about passwords and cards.
- Dashboard: `src/schemas/gateway.schema.ts` (`draft.captures`), `src/components/draft-capture.tsx` (new: fields, thumbnail and full-size dialog from shadcn), `src/components/draft-panel.tsx` (show it; the waiting message for `form` drafts), `src/lib/gateway-browser.ts` (the new file kind).

## Tests

- Attach fields and a screenshot, read them back; replacing a stage; a new draft version clears both; approve and sent keep them.
- Approval of a `form` draft is refused without a `before_submit` capture and allowed with one; other channels are not affected.
- Wrong version (409), not an image (400, checked by bytes: a text file named `.png` is refused), too big (413), unknown job (404); the 5 MB limit applies only to the screenshot route.
- Password and card fields are dropped and reported.
- The message clean-up leaves `data/applications` alone; the orphan clean-up removes only files with no capture.
- Signed links for `application-capture` work for the owner only and expire.
- MCP: `attach_application` refuses a missing file, a non-image and one over 5 MB before uploading anything.
- Dashboard: the capture block at 390, 768, 1024, 1280 and 1920 px, the dialog's scroll lock and keyboard closing.

## Order of work

1. Table, migration, capture service, routes and tests.
2. Approval rule for `form` drafts.
3. Signed links and the dashboard block.
4. MCP tool, guide and docs.
5. One PR into `dev`.

## As built (16 Dec 2026)

- A capture with a field labelled like a password, a card or bank number or an ID number is **refused as a whole** (400, naming the fields), instead of having those fields dropped as planned, so nothing secret is ever stored and the agent learns to leave them out.
- Screenshot checks live in `src/lib/screenshot.ts` (shared by the gateway and the MCP server); the byte check reuses `sniffImage` from `src/lib/image-type.ts`.
- The hourly clean-up of screenshots no capture points to skips files under ten minutes old, so an upload being saved is never removed.
- `attach_application` checks the screenshot file (full path, exists, under 5 MB, really an image) before it sends anything, then attaches the fields and uploads the image.
