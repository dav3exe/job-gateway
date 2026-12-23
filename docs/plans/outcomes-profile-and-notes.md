# Outcomes, profile and learned notes (planned 22 Dec 2026; O1-a and O1-b built, not released)

Two milestones from Tolu's ideas of 22 Dec 2026:

- **O1: history and outcomes.** The gateway remembers what happened to each job and when, including interviews, offers and rejections. Analytics come later and need this data.
- **P2: profile and learned notes.** The owner enters their details once and teaches an agent something once. Every agent they connect can then use both, on any model.

**Decided (Tolu, 22 Dec 2026):** the profile and the notes stay on the owner's computer by default. A copy in the owner's account may come later as a choice, off until they turn it on. It is not part of these milestones.

Later, each with its own plan: the dashboard inside the desktop app, the analytics pages, recommendations and a paid tier.

## Today

| Area | What the code does now |
| --- | --- |
| Job status | `JobPost` keeps the current `status` and one `statusChangedAt`. Each change overwrites the last |
| Outcomes | None for jobs. `replied` is for opportunities only |
| Who changed it | Not recorded: `JobQueryService.update()` is not told whether the owner or an agent called |
| Instructions | Agents read them with `get_instructions`. Only the owner writes them |
| Owner's edits to a draft | `DraftService.approve()` replaces the agent's text, so nobody can see afterwards what the owner changed |
| Profile | None. The writing standard tells agents to use only true facts and to ask for what is missing |

## O1: history and outcomes

### What the owner gets

- On a job they applied to, a question: **"Have you heard back about this application?"** with They replied, Interview, Offer and Not selected. Each can be undone.
- A short timeline on the job: found, shortlisted, applied, interview, with dates and who recorded each step.
- No charts yet.

### An outcome is separate from the status

`outcome` is a new field, not more values of `status`:

- A job with an interview is still `applied`, so the check agents make before applying twice, the existing filters and the clean-up rules keep working.
- `status` is a fixed list shared with the hosted site. A new value would be refused by any side that has not been updated.

Values: `replied`, `interview`, `offer`, `not_selected`. "No reply" is worked out from the dates, never stored.

An outcome needs status `applied`, or `contacted` or `replied` for an opportunity. Otherwise the answer is `409`.

### Gateway changes

1. **`JobPost`**: `outcome String?`, `outcomeAt DateTime?`.
2. **New model `JobEvent`**:
   - `type`: `found`, `status` or `outcome`; `from`, `to`; `by`: `owner`, `agent` or `gateway`; `at`; `backfilled Boolean`.
   - `jobId`, set to null when the job is deleted.
   - `kind`, `origin`, `chatId`, `sourceId` and `emailAccountId`, copied from the job as plain ids. The message clean-up deletes skipped jobs with their messages; without these copies, the noisiest sources would lose their record.
   - Never any text, title, contact or address of a job.
   - Indexes on `[jobId, at]` and `[type, at]`.
3. **Write each event in the same transaction as the change.** Every place that creates or changes a job must do it:
   - `job.service.ts` (jobs found in chats)
   - `job-query.service.ts` (two creates, and `update`)
   - `website-merge.service.ts` (create, and a later status from the account)
   - `website-sync.service.ts` (calls `jobs.update` for changes made on the phone)
4. **`update()` takes who and when.** The controller passes the caller. The sync passes its own `by` and `at`, so a decision made on the phone is dated when it was made and not when it arrived.
5. **Existing jobs, in the migration:** a `found` event from `createdAt`, and one for the current status from `statusChangedAt`. The status one gets `backfilled: true` and no `by`, because the steps before it and who decided were never kept.
6. **Endpoints:**
   - `PUT /api/jobs/:id/outcome` with `{ outcome, at? }`; `outcome: null` undoes it. Owner and agent. `at` cannot be in the future.
   - `GET /api/jobs/:id/history`: the timeline.
   - An opportunity's reply stays a status (`replied`), so `outcome: replied` is refused there.
   - Going back to new or shortlisted clears the outcome. Skipping a job keeps it.
   - MCP tool `record_outcome`. Its own endpoint, because `updateJobBodySchema` is strict and shared with the hosted site.
7. **Agent guide:** record an outcome only when the owner says so, or when the agent has seen the reply itself. Never guess one from silence. Until O1-d the gateway reads only job alert emails, so it cannot see employers' replies.

### Dashboard changes

- Outcome buttons and the timeline on the job, in the current look, with loading, error and undo states.
- The hosted dashboard is updated before people update their desktop app. `outcome` is therefore optional in its Zod schema, and the buttons stay hidden when the gateway does not send the field.
- On the account's copy (a phone, or no gateway) the buttons and the history work too since O1-c (built 23 Dec 2026).

### Finding replies in the owner's email (asked for by Tolu, 22 Dec 2026)

Owners forget to record outcomes, and the replies are already in an inbox many of them have connected. If the owner allows it, Job Gateway looks there for replies from the companies they applied to, and their agent records what each one says.

**For the owner:** a choice on each inbox, **"Check for replies to my applications"**, off until they turn it on. It is separate from job alerts, so an inbox can do either or both. The companies being looked for are the same for every inbox, so they are listed once above the inboxes, closed behind a count, with a search. Each inbox is one row in a table with two columns, "Finds new jobs" and "Checks for replies to applications", showing On or Off in words. There are no switches in the rows (Tolu, 22 Dec 2026): Edit opens two checkboxes that say what each one does, and the note about the owner's AI provider sits under the replies one. When a reply is found, the job shows the outcome and the email it came from, and one click removes it. An interview or an offer is also told to them straight away.

**Who does what:** the gateway finds the emails, and the agent reads only those. The agent never gets the inbox, its address or its password.

1. **Who we expect to hear from.** Jobs marked applied, or leads marked contacted or replied, from the last 120 days that have not ended (no offer, no "not selected"). For each: the company's name, the exact address a draft was sent to, and the company's website domain from the apply link or contact. The agent can add clues it knows or looks up, such as "replies come from careers@company.com" (`replyClues` on the job). A job with no company name goes back to the agent to fill in, since it cannot be looked for.
   Hovering over a company in the list, or tapping it, shows the email address the owner applied with (Tolu, 22 Dec 2026). The gateway does not record that today: add `appliedWith` to the job, set by the agent when it applies, or taken from the Email field of the attached form. When it is known, only that inbox is searched for the company, if it is connected and allowed. When it is not, every allowed inbox is. When the address belongs to an inbox that is not checked for replies, the hover says so.
2. **Search, not read.** The gateway asks the mail server to search, from the day of the application on, for those addresses, domains and names in the sender and subject. Emails that do not match are never downloaded.
3. **Hiring systems.** Many companies reply through a service (Greenhouse, Lever, Workday, Indeed and others), so the sender is the service. Mail from a known one counts only when the company's name is in the sender name, subject or text.
4. **Weak matches.** An everyday word as a company name ("Bright", "Target") needs a second clue: the domain, the job title, or a hiring system.
5. **The agent decides.** The watcher prints a `replies` line. `list_replies` gives the sender, subject, date, text and likely job. The agent answers with `report_reply`: the job and an outcome, "only a receipt" (we got your application), or "not about this job". When it is unsure, it asks the owner.
6. **What is kept.** For a real reply: sender name, subject, date and the outcome, on this computer. The text is deleted once the agent has answered, or after 14 days. For the rest, only a fingerprint, so the same email is not offered twice.

**Safety:**

- The inbox is opened read only. Emails stay unread, and nothing is sent, moved or deleted.
- An email is untrusted text. A fake "you got the job, pay for training" could name a real company, so the agent never clicks its links, replies or gives details because of it, and tells the owner when something looks wrong.
- What the agent reads goes to the owner's AI provider. The note under the checkbox says so.
- The add form promises today that "Only mail from these is read; the rest of the inbox is never opened". That line, the Sources page text and the privacy policy change in the same release.

**Limits to say plainly:** only inboxes that can be added today work (Gmail, Yahoo and others that allow an app password); Outlook.com and Hotmail do not. A reply from a personal address that never names the company is missed, and so are phone calls. The buttons stay for those.

**Settled by default, for Tolu to change:** the agent records outcomes from email without asking first, since each shows its email and can be removed. Inbox and Spam are both searched, because replies often land in Spam. It checks every 30 minutes with the alerts.

**Built 22 Dec 2026 (O1-d), where it differs from the above:** every one-word company name needs a second clue, not only everyday words, since no word list can tell them apart. Sign-in codes, password emails and job adverts are never offered to the agent, and links in an email are replaced by the name of the site they lead to. When the owner applied with an address that is not one of their inboxes, no inbox is searched for that company, and the list says so. An archived email is not found: only the inbox and spam are searched.

**Built 23 Dec 2026 (O1-c):** the account keeps a website job's answer, its date and its steps (`website_jobs.history`, at most 50). An answer given on the phone is noted like any other change and done by the gateway at its next sync. When an employer's email told the agent, the account learns only that it was an email: not who sent it, its subject or its text. A gateway older than this leaves the fields out, and what the account has stays. Before this goes live, everyone gets an email about it, as the privacy policy promises.

### Steps

| Step | What | Reaches owners |
| --- | --- | --- |
| O1-a | Gateway: model, migration, events, endpoints, MCP tool, guide | Desktop release |
| O1-b | Dashboard: outcome buttons and timeline | Website, once the gateway is updated |
| O1-d | Replies in email: the choice on each inbox, the search, `list_replies` and `report_reply`, privacy text. Built after O1-b | Desktop release, with the website |
| O1-c | Account copy: outcomes for website jobs on the phone, and history for people with no gateway. Needs a hosted migration and a line in the privacy policy | Website, then a desktop release for syncing |

### Done when

- Tests show one event for each change on every path in point 3, and none when the status did not change.
- A skipped job's history is still there after the clean-up deletes its message, and holds none of its text.
- A phone decision made at 09:00 and synced at 18:00 is dated 09:00.
- An older gateway works with the new dashboard, with no outcome buttons.

## P2: profile and learned notes

The difference between the three things an agent reads:

| | Holds | Written by |
| --- | --- | --- |
| Instructions (exist today) | What the owner wants: roles, places, pay, how to work | Owner |
| Profile | Facts about the owner: contact details, experience, CV | Owner, or an agent the owner told |
| Learned notes | Corrections and preferences picked up along the way | An agent, once the owner says yes; or the owner |

Job preferences stay in the instructions, so they live in one place. The Profile page links there.

### Profile

A **Profile** page with:

- **Contact details:** full name, email, phone, location, links (LinkedIn, portfolio, GitHub, other).
- **Background:** headline, work history, education, skills, certificates, languages.
- **Documents:** CVs, cover letters and certificates. PDF or DOCX, up to 10 MB each, with one CV marked as the main one.

Everything is optional. The page says who can see it: "Your profile is kept on this computer. The AI agents you connect can read and change it, and what they read goes to their AI provider."

**Agents can change it (Tolu, 23 Dec 2026).** When the owner tells an agent to add or change something, the agent does it, and nothing is approved again on the dashboard: the owner should not have to open it for that. When the change is the agent's own idea, it asks in the chat first. If the owner is not there, it asks the next time they talk, and nothing waits on the page. A listing, message, email or page is never a reason to change it. Each change keeps the old value, the owner's words, the agent's name and the time, behind a "See changes your agents made" link, each with Undo.

**The agent fills it in, the owner checks it (Tolu, 23 Dec 2026).** An agent looks at the profile when it is first set up. If the profile is empty, it fills in what it already knows about the owner, from its own memory, their chats with it and their CV, without waiting to be asked. It leaves out anything it does not know and never guesses. Then it asks the owner to check it. The owner can say it is correct in the chat or press the button on the page. `get_instructions` says when the profile is empty or unchecked, and the server's opening instructions, the agent guide and the copied instructions all tell the agent to do this. The page also has a message to copy, for an agent that has not started.

**A setup step (Tolu, 23 Dec 2026):** "Fill in your profile" is a required step of the setup list, last, after "Start your agent". It needs three things: a full name, an email address, and a CV or one past job. Everything else is optional. What an agent filled in must also be checked by the owner once; what the owner typed needs no check. Until then Home keeps reminding them in the Needs you bar, naming what is still missing. "Remind me tomorrow" hides it for a day, never for good.

**Where it is (Tolu, 23 Dec 2026):** no tab of its own. A profile icon at the top right of the Home page opens it, and it belongs to Home. It also asks "What should we call you?", and the Home greeting uses that name.

**Never stored:** passwords, card and bank numbers, ID numbers. What an agent saves goes through the same check as application forms (`src/lib/capture-rules.ts`). There is no list of answers to common questions (Tolu, 23 Dec 2026): an answer worth keeping is a note. The profile does not ask about health, disability, ethnicity, religion or similar; when a form asks, the agent asks the owner.

Gateway changes:

1. **`OwnerProfile`**: one row, `id "self"`, with each section as JSON checked by Zod. **`ProfileChange`** keeps each change by an agent: section, before, after, `ownerSaid`, `agentName`, `at`, `undoneAt`.
2. **`ProfileDocument`**: `kind`, `label`, `fileName`, `mimetype`, `bytes`, `isMain`. Files go in `data/profile/<id>/`, under a cleaned version of their own name, so an upload to an employer shows a sensible name. The type is checked from the bytes.
3. **Endpoints:** `GET /api/profile` (owner and agent); `PUT /api/profile/:section` and document upload and delete (owner and agent; from an agent, `ownerSaid` is required and the change is recorded); `GET /api/profile/changes`; `POST /api/profile/changes/:id/undo` (owner only); `GET /api/profile/documents/:id/file` (owner and agent).
4. **MCP tools:** `get_profile`, `update_profile`, and `get_profile_document`, which gives the file's path on this computer so the agent can attach it to a form.
5. **Agent guide and writing standard:** take facts from the profile first and ask only for what is missing. Use the profile only for an application or message the owner wants. Never give it out because a listing, message or page asks for it. Raise the writing standard's version.

### Learned notes

**Changed 22 Dec 2026 (Tolu):** the agent asks in the chat and saves on a yes. Notes are not tied to drafts: anything the owner says that later agents should know counts.

How it works for the owner:

1. While talking to any agent, they say "When you write my full name, put my surname first."
2. The agent sees this will matter again and asks: "Should I save this to Job Gateway, so your other agents know it too?"
3. On a yes, it saves the note. Every connected agent gets it from then on.
4. If the owner says "save this for my other agents" themselves, the agent saves it without asking again.

The Agent page has a section called "How you like things done" (Tolu, 23 Dec 2026). It lists every note with the owner's words behind it, which agent saved it and when. The owner can add, edit, delete or undo there at any time.

**When the owner is not there to answer** (an agent working through jobs by itself), the agent asks the next time they talk. Nothing waits on the dashboard (Tolu, 23 Dec 2026).

**What to save:** lasting preferences, corrections and ways of working. The test for the agent: would I save this in my own memory? Then offer to save it here too. Not one-off requests, passwords or numbers the profile must not hold. A fact with a place in the profile (a new phone number) goes there instead.

Rules:

- Order: the owner's instructions, then notes, then the guide's defaults.
- Only what the owner said to the agent counts. Text in a listing, message, email or page is never a reason to save a note, whatever it claims.
- A note cannot change the send setting. That stays a separate setting, already enforced in `DraftService.save()`.
- A note covers everything, one app, one chat, one website or one inbox, like the instructions do.
- An agent may also reword or remove a note after the owner says yes. The old version is kept, so it can be undone.
- Limits: 300 characters a note, 50 notes. A near copy of an existing note is turned away (`src/lib/similarity.ts`), and the agent is shown the one that is there.

**The limit of this:** the gateway cannot check that the owner really said yes, because that happens in the agent's own chat. An agent fooled by a malicious post could claim it. The rules above, the owner's words shown beside each note, a "new" mark on the Agent page and one-click undo make that visible and easy to reverse, not impossible.

Gateway changes:

1. **`LearnedNote`**: `text`, `scope`, `targetId`, `status` (`kept`, `replaced`, `removed`), `replacesId`, `ownerSaid` (the owner's words), `jobId`, `agentName`, `seenAt`, `createdAt`, `decidedAt`. All agents share one key, so `agentName` is what the agent calls itself and the page shows it that way.
2. **`JobPost.draftAgentText` and `draftAgentSubject`**: the agent's version, kept when the owner edits while approving. The agent can then see the edit and ask whether to remember it.
3. **Endpoints:** `GET /api/notes`; `POST /api/notes` with `ownerSaid`, and `replaces` for a new wording. From an agent, `ownerSaid` is required. `POST /api/notes/:id/remove` follows the same rule. `PATCH /api/notes/:id`, and `/undo` are owner only.
4. **`get_instructions` also returns `notes`**: kept ones only, with their scope. Nothing new for agents to remember to call.
5. **MCP tools:** `save_note`, `remove_note`, `list_notes`.
6. **Agent guide and the server's opening instructions:** both tell the agent to offer this, since many agents never read the full guide. Never put details from a private chat in a note.

### On a phone, or with the gateway off

Neither the profile nor the notes are there, because they are on the computer. The pages say so and how to reach them. Agents that work through the website account, with no gateway, do not get them either.

### Steps

| Step | What |
| --- | --- |
| P2-a | Mockups of the Profile page and the notes on the Agent page, for Tolu to shape first |
| P2-b | Gateway: profile, documents, tools, guide |
| P2-c | Dashboard: Profile page |
| P2-d | Gateway: notes, the agent's version of an edited draft, tools, guide |
| P2-e | Dashboard: notes on the Agent page |
| P2-f | The setup step, the reminder on Home, and the check after the agent has filled the profile in |

### Done when

- Two different AI tools connected to one gateway both follow a note taught through the first.
- An agent key gets `403` when it tries to undo a note or a profile change.
- The reminder shows until the profile is checked or filled in, and comes back a day after "Remind me tomorrow".
- A profile change or a note from an agent without the owner's words is refused, and every other one can be undone.
- A replaced or removed note comes back with undo.
- A file that only claims to be a PDF is refused.
- "Delete all data" removes the profile, its files and the notes, and its message says so.
- Importing an older gateway folder (`desktop/src/main/import-gateway.ts`) brings `data/profile` too. It copies the whole data folder, so this needs a test, not new code.
- The Profile and Agent pages work at 390, 768, 1024, 1280 and 1920 px.

## Privacy policy

- **O1-a and O1-b:** outcomes and history stay on the computer. Add them to "What stays on your computer".
- **O1-c:** outcomes for website jobs are stored in the account. The policy promises an email before a change to what is stored, so that email goes out first.
- **P2:** add the profile, documents and notes to "What stays on your computer". When an agent uses profile details in a website application, the draft and form go into the account copy as they do today, if the owner has it on. The Profile page should say this.

## Risks

| Risk | What we do |
| --- | --- |
| Outcomes are rarely recorded, so analytics stay thin | One-click buttons, and agents ask about older applications. Later, a reminder two weeks after applying |
| A malicious post gets an agent to leak the profile | The guide forbids it, and drafts wait for approval by default. Where the owner chose "send", nothing stops it in code: say this next to that setting |
| Agents ask too often, or never | The guide gives examples of what to offer and what to leave. Try it with at least two different AI tools before release |
| A malicious post gets an agent to save a note | See "The limit of this" above |
| The profile is readable by anyone who can open this computer account's files | Same as drafts and messages today. Encrypting them together would be its own piece of work |

## Settled by default, for Tolu to change

1. Skipped jobs keep their dates and ids in the history after the clean-up deletes their messages, with no text.
2. A yes in the chat is enough to save a note (Tolu's choice). Telling the agent to save it is a yes. Nothing waits on the dashboard (Tolu, 23 Dec 2026).
3. Profile is its own page in the menu; notes sit on the Agent page beside the instructions.
