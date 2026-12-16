# Better agent writing, no "AI slop" (milestone Q1, planned 16 Dec 2026)

Tolu's milestone from `docs/plans/skills-and-admin.md`. Agents write applications and outreach in the owner's name, so the text should read like the owner wrote it, say only what is true, and never carry the tells that make a recruiter stop reading.

## Today

- Agents write a draft and save it with `save_draft` (`PUT /api/jobs/:id/draft`, `src/services/draft.service.ts`). Where the send setting is "I approve first", the owner reads it on the Agent page and approves it, edits it, or sends it back with a note. Where it is "Agent sends", the agent sends it and records it as sent.
- The owner's own instructions (`get_instructions`) can say how to write, but most owners will not think to, and nothing checks the draft itself.

## What Q1 adds

### 1. A writing standard every agent gets

A short, fixed standard written by us, served with `get_instructions` (a new `writing` field: the text and a version) and in the agent guide, so every agent reads it before writing. The owner's own instructions still win where they say something different (their tone, their sign-off). In plain words, it says:

- Write as the owner, to one real person. Plain, short sentences; their tone, not a template.
- Use only facts that are true: from the job post, the owner's instructions, and what the owner has told you. Never invent experience, numbers, names or links. If something needed is missing, ask the owner instead of filling the gap.
- Say why this owner fits this job in one or two concrete points, not a list of adjectives.
- No stock openers or closers, no flattery, no hype words, no "not only X but also Y", no strings of three for rhythm, no dashes as punctuation, no emojis, no headings or bold in a message.
- Fill every blank: no "[Company]", "[Your name]" or "Dear Hiring Manager" where a name is known.
- Keep it short: a message a person reads in under a minute.

### 2. A check on every draft

When an agent saves a draft, the gateway checks the text on this computer (simple rules, no AI model, nothing leaves the machine) and returns what it found with the draft (`draft.checks`), in the `save_draft` answer and wherever the job is read.

- **Must fix** (the draft cannot be approved or marked sent until it is rewritten; the agent gets a clear 409 that lists them): unfilled placeholders ("[Company]", "{name}", "<insert ...>", "Lorem ipsum"), leftovers from a chat ("As an AI", "Here is a draft", "I hope this helps", "Certainly!"). (A one-line email or form application was planned here; it is a "worth a look" instead, so a short note the owner writes is never blocked.)
- **Worth a look** (shown, not blocking): stock openers and closers ("I am writing to express my interest", "I hope this message finds you well", "I look forward to hearing from you at your earliest convenience"), overused AI words (delve, leverage, passionate, synergy, tapestry, seamless, cutting-edge, game-changer, testament, dynamic, thrilled), hype and claims ("perfect fit", "highly motivated", "proven track record", "rockstar"), "not only ... but also", dashes used as punctuation, emojis, three or more exclamation marks, more than about 250 words for a message (400 for a cover letter), and "Dear Hiring Manager" when the post names a person.
- Each finding says which rule, quotes the words (at most a few), and gives a one-line hint ("Say what you did instead: 'I built X for Y'").
- The phrase lists are our own, kept in one file (`src/lib/writing-checks.ts`) with tests, easy to extend.

### 3. The agent fixes before the owner sees it

The guide tells agents: after `save_draft`, read `draft.checks`; fix every Must fix and anything Worth a look that is really there, then save again. Most drafts should reach the owner with no findings.

### 4. The owner sees the findings

On the Agent page (and the job's page), a draft with findings shows them under the text: the rule, the quoted words highlighted in the draft, and the hint. **Send back with these** fills the send-back note with the findings, so asking for a rewrite is one click. A draft with Must fix findings cannot be approved (the button says why). Where the agent sends on its own, the findings show on the sent message, so the owner learns what their agent tends to do and can add a line to their instructions.

## Not in Q1

- No AI model judging the writing: rules only, so it is fast, free, explainable and private. A model-based review could come later as a skill (S1), for example our cleaned copy of the MIT-licensed `humanizer` skill, credited to its author.
- No checking whether the facts are true: the gateway cannot know the owner's history. The standard tells agents not to invent, and the owner approves.

## Files

- Gateway: `src/lib/writing-checks.ts` (rules and lists), `src/lib/writing-standard.ts` (the standard text and version), `src/services/draft.service.ts` (run checks on save; refuse approve and mark sent with Must fix findings), `src/services/job-dto.ts` (`draft.checks`), `src/services/instructions.service.ts` (`writing`), `src/mcp/server.ts` (tool descriptions), `docs/agent-guide.md`.
- The checks are worked out when the draft is saved and stored with it (a `draftChecks` JSON column, migration), so the list never changes under the owner's eyes and old drafts keep what they had.
- Dashboard: the draft panel (`dashboard/src/components/draft-panel.tsx`), its schema, and the Send back note.
- Tests: each rule finds what it should and leaves ordinary sentences alone (a set of good and bad examples); Must fix blocks approve and mark sent; `get_instructions` returns the standard.

## Order of work

1. Rules and tests. 2. Store and return checks; block on Must fix. 3. Standard in `get_instructions` and the guide. 4. Dashboard panel. 5. Docs. One PR into `dev`.
