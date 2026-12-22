---
name: Job gateway
description: Local job dashboard that puts new jobs, the agent's decisions, search and gateway health on one screen of ruled modules.
colors:
  ink: "#111111"
  red: "#e60012"
  red-deep: "#b8000e"
  ground: "#ffffff"
  paper: "#f2f2f2"
  line: "#d0d0d6"
  line-soft: "#e0e0e0"
  muted: "#6e6e6e"
  faint: "#8a8a90"
  page: "#f7f8fa"
typography:
  page-title:
    fontFamily: "Noto Sans JP, Segoe UI, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.25
  display:
    fontFamily: "Noto Sans JP, Segoe UI, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.333
    fontFeature: "tnum"
  headline:
    fontFamily: "Noto Sans JP, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.375
  title:
    fontFamily: "Noto Sans JP, Segoe UI, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Noto Sans JP, Segoe UI, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  body-dense:
    fontFamily: "Noto Sans JP, Segoe UI, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  meta:
    fontFamily: "Noto Sans JP, Segoe UI, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.333
  label:
    fontFamily: "Noto Sans JP, Segoe UI, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.5
    letterSpacing: "0.02em"
rounded:
  none: "0px"
  sm: "2px"
spacing:
  "1": "4px"
  "1.5": "6px"
  "2": "8px"
  "2.5": "10px"
  "3": "12px"
  "4": "16px"
  "6": "24px"
components:
  module:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  module-head:
    typography: "{typography.title}"
    padding: "12px 16px"
  count-module:
    backgroundColor: "{colors.ground}"
    typography: "{typography.display}"
    padding: "8px"
  button:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.sm}"
    padding: "6px 14px"
    height: "36px"
  button-hover:
    backgroundColor: "{colors.paper}"
  button-pressed:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
  button-primary:
    backgroundColor: "{colors.red}"
    textColor: "{colors.ground}"
    typography: "{typography.title}"
    rounded: "{rounded.sm}"
    padding: "6px 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.red-deep}"
  field:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "6px 10px"
    height: "36px"
  badge-new:
    backgroundColor: "{colors.red}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    padding: "1px 6px"
    width: "76px"
  badge-shortlisted:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    padding: "1px 6px"
    width: "76px"
  badge-applied:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    padding: "1px 6px"
    width: "76px"
  badge-skipped:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    padding: "1px 6px"
    width: "76px"
  badge-duplicate:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    padding: "1px 6px"
    width: "76px"
  nav-tab:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    typography: "{typography.body}"
    padding: "0 10px"
    height: "40px"
  nav-tab-active:
    backgroundColor: "{colors.red}"
    textColor: "{colors.ground}"
  filter-tab:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.meta}"
    rounded: "{rounded.none}"
    padding: "4px 10px"
  filter-tab-active:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
  row-link:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    padding: "8px 10px"
  row-link-hover:
    backgroundColor: "{colors.paper}"
  row-link-selected:
    backgroundColor: "{colors.paper}"
---

# Design System: Job gateway

## Overview

**Creative North Star: "The Red-Tabbed Module Mosaic"**

The dashboard is one working sheet, not a set of pages with hero areas. Everything Tolu needs for the job hunt (new jobs, the job they are judging, what the agent decided, search, and gateway health) is tiled as hairline-ruled modules on a white ground, each headed by a small red tab. The density is deliberate and borrowed from Japanese high-density web pages: small text, tight leading, tabular numerals, thin rules instead of cards, and no air spent on decoration. Since 9 Dec 2026 the redesigned pages sit in the page shell (Layout): a grey page behind the white modules, more room between and inside them, and text one step larger (15 px reading text). It rejects the airy SaaS dashboard of four stat cards over one table.

Ink carries the structure: the top bar, the pressed state, the selected row's ring, the focus ring, and the border of a module that is in use. Red is a utility signal, never a surface colour; it marks where a module starts, which tab you are on, the one primary action, what is new, and what is broken. Grays fill and rule. Corners are square or nearly square (2 px at most), there are no elevation shadows, and motion is limited to colour changes: hover fills fade in and out over 200 ms, borders change in 150 ms.

**Key Characteristics:**
- White ground, ink structure, red only as a small signal.
- Every block of content is a module: 1 px hairline border, a 13 px bold head with a 4 px red tab.
- 12-column mosaic at desktop width, one column below it.
- Tabular numerals on every count, time and score.
- Status always carries its word; colour is never the only cue.
- Square geometry, no elevation, colour transitions only (hover fills fade over 200 ms ease-out).

## Colors

A near-monochrome system of ink, white and cool grays, with one saturated utility red used in small, countable places.

### Primary
- **Signal Red** (red): the module-head tab, the active top-nav tab, the primary button, the NEW badge and NEW count, and the alarm family described below. Also the text-selection highlight.
- **Pressed Red** (red-deep): hover state of the primary button only.

### Neutral
- **Ink** (ink): all body text, the top bar, the pressed and selected states, the active filter tab, the focus ring, and the border of an active module.
- **Page** (page, #F7F8FA): the page behind the modules, so white modules stand apart from it (pages in the page shell; see Layout).
- **Ground** (ground): every module surface, and the text colour on ink and red fills.
- **Paper** (paper): quiet fills: row hover and selected row, the OCR and transcript boxes, code snippets, the skipped badge, button hover, and the sign-in page backdrop.
- **Rule** (line): module borders, module-head underline, field borders, table header rules.
- **Soft Rule** (line-soft): row separators inside a module, and the divider above the agent note.
- **Muted** (muted): secondary text: labels in definition lists, timestamps, meta lines, notes, empty-state copy, placeholders. Passes contrast on both white and paper.
- **Faint** (faint): only on the ink top bar (the "last message" time and the loading text) and as a non-text stroke (field hover border, the dashed duplicate badge border). Never as text on white.

The top-nav tab hover uses a literal dark gray (#2a2a2a) that is not a token; treat it as part of the nav tab, not as a palette colour.

### Named Rules
**The Countable Red Rule.** Red appears only in these places: the 4 px module-head tab, the active nav tab, the Admin link in the top bar while its page is open (admins only; it sits beside Sign out, 16 Dec 2026), the one primary button in a view, NEW (its badge, the red bar on the New count module, and the New count numeral only when it is above zero), text selection, the Stop watching button of every watched chat and the Stop checking button of every alert email inbox that is on, on the Sources page (red means watched; Tolu's choice on 5 Dec 2026, names stay ink; job sites have no red button since the compact rows of 10 Dec 2026: Stop watching is in their More menu, and on or off reads from the state word and the Watch button), the myaccount.google.com/apppasswords link (underlined on hover and keyboard focus) in the App password hint of the inbox form (Tolu's choice on 6 Dec 2026, the only red link), the 4 px bar before "Needs you" in the Needs you bar and before the "Needs you:" or "Failing:" note under a job site or alert inbox on Sources (the note's title is red too, its sentence ink), the "· N needs you" text on a filter tab (only when N is above 0, always with its words; white on the current tab), the setup checklist's step links (Choose chats, Add an inbox, Add a site, Write them: icon and words in ink, red on hover and keyboard focus; Tolu, 10 Dec 2026), the title of the section a link has just led to (it fades to red, holds about half a second, and fades back to ink; Tolu, 10 Dec 2026), the track of a switch that is on (the Chat apps switches on Sources; Tolu, 11 Dec 2026), and the alarm family. Nothing else is red: no other red links, and no red headings, icons, fills or borders outside this list.

**The Alarm Rule.** Red text means something is broken or needs action, and it always says so in words: WhatsApp not connected (text and the square in the top bar), a capture source that is not working, a deleted post, a form or search error, and the border of an invalid field. It is never used for emphasis or for a merely unusual value.

**The Ink Means In-Use Rule.** Ink, not red, shows what is selected or pressed: the pressed decision button, the active filter tab, the selected row's ring, and the border of the active module.

### Source icons
Each chat, job and message shows where it came from with a small ink glyph (14 px, 12 px in dense rows): WhatsApp and Telegram marks from Simple Icons (CC0), filled ink with the white ground showing through, and lucide's Globe for websites. They label the source only and never brand the dashboard. An alert inbox on Sources shows its email service's real logo in colour instead (Gmail, Outlook, Yahoo Mail, iCloud Mail, Proton Mail, Zoho Mail; Tolu, 10 Dec 2026), found by its mail server or else its address: a bundled 64 px PNG (`dashboard/public/email-services/`) inside the 32 px picture box on white with 4 px padding, like a job site's logo; any other service, or a logo that fails to load, shows the lucide Mail envelope. Next to the glyph, one word says the kind: group, channel or contact.

## Typography

**Body Font:** Noto Sans JP (weights 400, 500, 700, loaded with next/font as `--font-noto-sans-jp`), falling back to Segoe UI, then system-ui.

**Character:** One family at small sizes, with weight doing the hierarchy work. Bold 700 marks titles, labels and counts; 500 marks navigation and quiet links; 400 is reading text.

### Hierarchy
Sizes changed on 9 Dec 2026 (Tolu): the redesigned pages take the mockup's sizes, one step larger than before. Pages not yet rebuilt keep the older sizes (in brackets) until they move into the page shell.
- **Page title** (700, 32 px from 640 px, 26 px below, line height 1.25): the page's one title, with one or two intro lines in 16 px muted under it.
- **Display** (700, 32 px at 640 px and up, 22 px below, tabular): the count numerals in the count strip only (Tolu, 10 Dec 2026: as large as the mockup's).
- **Headline** (700, 16 px, 1.375): the selected job's title. The largest text in a module.
- **Title** (700, 15 px [13], 1.3): module heads, buttons, and bold row titles.
- **Body** (400, 14 px, 1.5): the base size set on body; nav tabs (500) and form fields.
- **Body dense** (400, 15 px [13], 1.5): definition lists, post text, OCR text, transcripts, table cells, empty states. Most reading text in modules sits here.
- **Meta** (400, 13 px [12]): timestamps, source lines, table header labels, filter tabs, head links (500), status messages.
- **Label** (700, 12 px [11], letter-spacing 0.02em for badges): status badges, the "Read from the image. May contain errors." captions, the "Agent note" label, and the short count labels on phones.

### Named Rules
**The Page Header Rule.** A page opens with at most one page header: its title in Page title (700, 26 px on phones, 32 px from 640 px, `text-[1.625rem] sm:text-[2rem]`) and one or two intro lines in 16 px muted. The page title is the largest text anywhere; nothing else on a page comes near it (Dave, 9 Dec 2026, replacing the Display-size header of earlier that day).

**The Tabular Numbers Rule.** Every count, time, date and match score uses tabular numerals (the `num` utility), so columns of numbers line up and do not shift as values change.

**The Honest Caption Rule.** Machine-read text (OCR and voice transcripts) always sits in a paper box under an 11 px bold muted caption that says it may contain errors.

## Layout

### Page shell (the rule since 9 Dec 2026)
Every redesigned page wraps its content in the `page-shell` class (`globals.css`): the grey page colour behind white modules, a centred column of 1536 px at most on every page (Tolu, 11 Dec 2026: the width Messages and Search had, which replaced the 1280 px column the other pages used; `is-wide` is gone), or 896 px with `is-narrow` on the steps that stand on their own (Get started, Connect this browser, adding or editing a skill), so the title and modules sit together in the middle of the screen (Chloe, 17 Dec 2026). The pages in the top menu keep the full width with a gateway, without one, and while it is off, so nothing jumps between them (Tolu, 17 Dec 2026); the Gateway page is the Connect step until this browser is connected, 32 px above the content and 16 px at the sides from 640 px (16 px above and 8 px at the sides on phones), and 24 px between modules (16 px on phones). Inside it, text takes the sizes above (reading text 15 px, notes 13, labels 12) and module heads 15 px with 12 by 16 px padding; rows and module bodies pad 12 by 16 px. The page opens with its page title and intro line (`PageHeader`). Sizes written elsewhere in this file for components (filter tabs, the Needs you bar, buttons, rows) are the older ones; inside the shell each takes one step up the same way (13 px to 15, 12 to 13, 11 to 12), so a component needs no size of its own for the shell. Each page moves into the shell when it is rebuilt; once all have, these become the defaults everywhere and the scope goes.

Older pages, until they move: an 8 px outer padding and an 8 px gap between modules. Below 1024 px everything stacks in one column; at 1024 px (`lg`) the page becomes a 12-column grid.

- **Home (`/`):** in the page shell (normal width), under its own Home nav tab (Tolu, 12 Dec 2026: Home and Jobs are separate tabs, as in the mockup). Daily use: the page header greets by the time of day ("Good evening.", no name) over the summary line (jobs found in the last 24 hours, how many wait for the agent, and what the agent applied to, shortlisted and skipped in that time, counts in bold ink), with "Go to new jobs" at the right; the Needs you bar (drafts waiting first, then a failing alert inbox, then setup: "Setup is not finished" with Finish setup only while no chat, alert inbox or job site is set up; otherwise each open step as itself: WhatsApp not linked (Link WhatsApp), no general instructions (Write them), no agent running (Start one); Tolu, 12 Dec 2026), the count strip for jobs (each count switches Home's list to that status in place, `/?show=<status>`, and is current while shown; Tolu, 12 Dec 2026), then the list (8 columns: New jobs, or the shortlist with a note when nothing is new, or the chosen count; the newest five as Jobs page rows, then "See all N … jobs" opening `/jobs` with that status; a row opens that job on `/jobs`; an empty New says "Nothing new right now", or links to setup only when no source is set up) beside a 4-column stack of What your agent did (the latest decisions: badge and time, the title and company, the agent's reason on two lines) and the Gateway module (13 px text, like the reasons above it: WhatsApp only when not connected, last job found, agent last decided, drafts to approve, jobs stored). First visit (until the first job arrives): "Welcome. Let's find your first jobs.", the setup checklist without its Hide button, with the suggested chats to start with under the required steps while choosing chats still needs the owner, then three equal modules (New jobs, What your agent did, More places to look) saying what will fill them. An older link to `/` with a filter or a job (anything but `show`) goes to `/jobs` with the same address.
- **Jobs page (`/jobs`):** in the page shell. At desktop width the page is exactly the height left under the top bar, so it never scrolls: the list and the job scroll inside their modules. The page header (`PageHeader`, "Jobs" and one intro line), then a `TabRow` for Jobs and Opportunities with their counts (plus "Drafts to approve" while any wait), then the status filters as a joined `TabRow` with counts beside the From picker. Below them, the job list (5 columns) beside the Selected job module (7 columns). The list's head shows how many are in the view ("5 jobs"); the Selected job head shows "Not decided yet" or the job's status badge. Rows show time, title, and a meta line (source glyph, company, place, where it was found), with a 28 px ruled chevron box at the right as a hint (not a second control). Opportunities filter by To contact, Shortlisted, Contacted, Replied, Not interested and Duplicates; each view's count adds up only its filters (not duplicates), so a count never points at an empty list. **Never an empty New list (Tolu, 12 Dec 2026):** `/jobs` opened without a status (the nav tab, the Jobs and Opportunities tabs) shows New (To contact), or the shortlist when nothing is new, with a muted line under the list head ("Nothing new right now, so here is your shortlist."); every link that means a status names it (`?status=new` too), so a chosen New is kept. When New is empty and nothing is shortlisted, or New was chosen, one full-width module "Nothing new right now" replaces the list and Selected job (`jobs/caught-up.tsx`): one line (everything decided, or nothing new from the picked sources; when the last job was found), then "What you can do next" as row links (16 px line icon, bold step over a muted detail, the ruled chevron box), built only from real counts: set up where jobs come from (only when no chat, alert inbox or job site is set up; then "add more places to look" is left out), else tell your agent what you want (general instructions not written), start your agent (none listening or working), work through the shortlist, approve drafts, follow up on applied jobs, look over skipped jobs, and add more places to look. **Setup is mentioned only when there is nowhere to read jobs from** (Tolu, 12 Dec 2026): an empty list on Jobs or Opportunities links to the checklist ("Set up where jobs come from") only then; an empty To contact says what a lead is (from any source: a chat, a website or an alert email) and links "Tell your agent what leads to look for" to the instructions editor.
- **Gateway:** in the page shell, under its page title and intro line: the setup checklist while setup is unfinished (12; a plain list, one row per step: its state in words, a small tick and "Done" in ink for finished steps, "Needs you" in red, then the step's name, one short muted detail, and its action at the right end; the required steps first, which its count is about, then the optional ones under a small muted "Optional" heading), then Connections (5) beside Instructions for your agent (7), then three folding modules at full width: What it can capture (its table grouped by app, the app's icon and name heading each group), How to start an agent (open by itself while no agent listens) and Good to know. Connections is a list of rows, the source with its icon on the left in muted and how it stands at the right end in bold, one line per answer: each alert inbox is just its address (ending in "…" when it does not fit; its hint, on hover or keyboard focus, gives the full address and when it was last checked), with "Off" in muted when switched off; a failing inbox says "Failing:" in red, its reason in full on hover; an agent acting now reads "Working · last action just now" (and "· listening" when its watcher is connected too); no agent reads "No agent listening" in red with a "How to start one" link. Its last line, in muted meta, counts the jobs stored and says when the last message came. The Telegram row carries the id `setup-telegram` and, while Telegram is off, its login command.
- **Agent:** in the page shell, under its page title and intro line: Waiting for your approval (only when drafts wait), What your agent follows, From the Job Gateway team (only with a paired gateway and a live notice: title, text, and one muted line with when it came, plus "Your agent has read it" once it has, never a label), Skills for your agent (accounts only), and Every decision, whose filter tabs sit inside the module over its table. Below about 48 rem of table width each decision stacks into a row instead of scrolling sideways. Each skill is one ruled row (name, one muted line) on a native `<details>` that opens on what it does in plain words and its version. With a paired gateway, skills the agent has are listed under "Your agent has", the rest under "You can add" (12 px bold muted on paper; no headings until one is added). Each row has at most one small outlined button, always at its right on every width: Add, Remove, Update or Try again (while Update shows, Remove is an underlined line inside the opened row). No status labels or badges (Chloe, 18 Dec 2026: "Didn't work" and "You said no" beside the buttons were hated): one ink sentence under the row only while the agent has to ask the owner or after something did not work, and a no from the owner shows nothing. A small chevron after the name opens the row, since a plus beside Add reads as adding. Without a paired gateway there are no buttons, and one muted line under the intro says how to get them. A copied skill's credit is one muted 12 px line at the foot, underlined only on hover and focus: never a button or an icon, so the original does not look like something to install. The foot of the box asks "Know a skill that should be here?" with Suggest a skill, which opens a short form in place (S3); what this person suggested is listed above it under "You suggested", each with one muted sentence on where it stands, the team's reason included. No labels there either.
- **Admin (`/admin`, admins only):** one tool on screen at a time, few words (Chloe, 19 Dec 2026): the title, then joined filter tabs kept in the URL (`?tab=`): Skills, Suggestions and Notices with counts, and News email. One centred column (`is-narrow`), no intro line and no "how it works" text. The tab names the module, so its head is for screen readers only (`Module headHidden`). Each tab has at most one red button: Add a skill beside the title on Skills, Write a notice (then Send to every agent) on Notices. Hidden tabs stay mounted, so a half-written form survives a switch. News email is a plain form (headline, a line under it, New and Fixed one item a line, desktop version, notes link) with Send me a test and Send to everyone… as default buttons; Send to everyone opens a dialog whose own Send to everyone is red. Its last email shows above the form, with how many got it and how many are still to go. Skills is a ruled table of Name (with one muted line), Status and Last changed. One status a skill, never two (Chloe, 17 Dec 2026: two versions with badges in one corner read as a pile): what owners see decides it, and an unpublished change is one muted line under it, "Changes not published yet". The whole row opens it, on the changes when there are some. Skill states borrow the job badges' looks: Published is ink, Draft is outlined, Retired is paper. Below about 36 rem of table width each row stacks. Suggestions shows the ten newest that wait for an answer, then a link to all of them. Notices (A2) lists each live one as its title and last day with an outlined Withdraw; its text opens on a native `<details>`. The form (title, message, how long to show it) stays closed behind Write a notice, and the last five that ended are folded under Past notices.
- **Admin, suggestions (`/admin/suggestions`):** one centred column: To answer, Accepted, Added and Declined tabs with counts, then each suggestion as a ruled row (name and time, why, the link in full) with outlined Accept and Decline… under it. Decline asks for a reason in place. Accept opens Add a skill with the name and link filled in; until its files are saved, Accepted offers Add its files.
- **Admin, one skill (`/admin/skills/...`):** a back link over the title, then where the version stands as plain words ("These changes are not published yet. Owners still see the published version."), with Published and Changes not published yet tabs only when both exist, then two columns: what owners see and the files their agent gets (7), always in full as plain monospaced text, beside (5) the checks before publishing and where it came from. Each check is one run of text, a bold term and its rule, with no lines between. Publish is the red button and works once all eight are ticked; what still blocks it is listed above the checks, in ink.
- **Admin, add or edit a skill:** one centred column and one box with three numbered parts, opened in turn (Chloe, 17 Dec 2026: every field at once was too much, and a step bar hid the rest): Add the files, Describe it for owners, Say where it came from. The open part has an ink number, a finished one a tick, one muted line of what was entered and Change, and a later one is muted and closed. Nothing is marked wrong before you press Continue or Save. Empty, the first part is a dashed place to drop files, with Choose files and Paste the text instead; after that each file is one row (name, line count) that opens on its text, one at a time. Continue is the red button until the last part, where it is Save draft; a draft being edited can be saved from any part.
- **Sources:** in the page shell, under its page title ("Where your jobs come from") and intro line: a joined `TabRow` choosing the kind of source (Chats, Job websites, Job alert emails, each led by its 16 px line icon, speech bubble, globe and envelope as in the mockup, so the kind is known at a glance (Tolu, 11 Dec 2026), and each with its count and "· N needs you" when a site needs attention or an inbox fails; the tab lives in the address as `?tab=sites|inboxes`, and older `#job-sites` and `#alert-inboxes` links move to their tab). Chats: Watching, Suggested (only when there are any) and All chats stacked in 8 columns beside Good to know and Telegram in 4; below 1024 px one column in which Good to know and Telegram come after Suggested and before the long All chats list (side by side from 640 px). On phones the tabs use shorter words (Websites, Alert emails) so they share one line, and a watched chat's count and button take a line of their own under its name, lined up with it (this week's count only; the message count joins from 640 px). Stacked job site and inbox rows indent their details to line up with the name past the 32 px picture. Each chat row is its picture (32 px `SourcePicture`; unwatched chats keep the app icon), the bold name over a muted meta line (the `SourceTag`, its role, its message count, and its instructions link), then "N jobs this week" and its button at the right end. Job websites and Job alert emails are one full-width module each: its add form sits closed behind an "Add a website" or "Add an inbox" button at the top of the module (open while the list is empty, and opened by a link to `#add-site` or `#add-inbox`), with the sweep summary beside the button on Job websites, then the list, then the note on how the source is used. Each source shows whether it has its own agent instructions in words ("Own instructions", "May send", "Agent drafts for you", or a muted "Add instructions"), as a link to the Gateway page's editor with that source chosen.
- **Search (`/search`):** the page shell. The page header, the search box with the red Search button, and the source tabs (Everywhere, WhatsApp, Telegram, Websites, Emails) as a joined `TabRow`, each led by its mark (layers for Everywhere, the app glyphs, globe, envelope), white on the current tab (Tolu, 11 Dec 2026). Below 640 px the four app tabs show their mark alone (44 px wide; the word stays for screen readers) so all five fit one row; Everywhere keeps its word. Before a search, one module says what can be found and offers example searches as small buttons. With results, the Results module (30 rem at most, its count on the first line) sits beside the Selected module: a message shown as a bubble under its chat's picture and name with Show in the chat (and Open the job when it became one), or a job with its post and Open the job. Below `lg` the selected result stacks under the list and choosing one scrolls to it. Words of the search are bold where they appear in a result.
- **Messages (`/messages`):** the page shell. The page header, then the Chats module (26 rem at most) beside the open conversation. The Chats module holds the joined filter tabs (All, Groups, Yours, Voice, each led by its icon: layers, people, phone, microphone; Tolu, 11 Dec 2026), "Find a chat" and the chat rows; the conversation module is headed by the chat's name with Chat settings at the right. Below `lg` they are two views: the chat list until a chat is chosen, then the conversation with an "All chats" back link. On phones and tablets (below 1024 px) a chosen chat is the whole view (Tolu, 11 Dec 2026): the page title stays only for screen readers, Back is the first row (a 24 px arrow and a short bold "Back" over a 44 px target, above the module, never beside the picture), the chat's picture and details start from the module's left edge, and the scrolling messages have a full `line` rule along their top edge under the page bar, so bubbles passing under it read as behind an edge, not half loaded.
- **Sign in:** one module, 384 px wide, centred on a paper ground.

At `lg` the Jobs page fills the window (`page-shell is-fitted`): 16 px between header, tabs and modules, both tab rows on one line, and 16 px kept at the bottom, or 64 px while a voice note plays. The selected job shows in full, so the page scrolls only by what a long job needs. The job list never sets the page's height: it is as tall as the job beside it, at most the window, scrolls inside its module and stays in view (sticky under the top bar). The job panel shows only what the owner acts on: title and place, the link to the job, the decision (its buttons while the job is new or shortlisted, else folded under Change status), how the application went (four answers, one line once answered) and a draft waiting for them. Once something was sent, See your application stands beside Open the job page (what they posted, what you sent), its icon a picture or a document; it opens over the page with a download for each. The post, history and details are tabs, one at a time (`ui/tabs.tsx`: the chosen tab bold over a 3 px ink rule). Picking another job while scrolled down brings its top back into view (Tolu, 22 Dec 2026). Below `lg`, picking a job scrolls the Selected job module into view (smoothly, or instantly under reduced motion).

The top bar is ink. At 640 px and up the brand, nav tabs and connection state sit on one line, with the connection state and Sign out at the right. Below 640 px the brand and connection state share the first line and the nav tabs take one horizontally scrollable row beneath (scrollbar hidden).

Internal rhythm uses 4, 6, 8, 10, 12 and 16 px steps: module heads pad 6 by 10 px, rows 8 by 10 px, module bodies 8 or 12 px.

Loading shows the page's own shape, so the layout does not jump when data arrives, and it shimmers so it reads as loading (Tolu, 19 Dec 2026). `components/skeleton.tsx` has the pieces (`Skel` bars, `SkelRows`, `SkelModule` with its real title, `SkelHeader`, `SkelPage`) and `components/page-skeletons.tsx` the pages: `RouteSkeleton` picks one from the path and from where the data comes from. Most pages have two shapes, **gateway** (this browser reads the paired gateway) and **website** (website jobs from our server, with no gateway or a copy of it: the Agent key module, other module titles, no From filter, one Sources list with no tabs); Messages, Search and Gateway show the Connect screen's shape to a browser that is not paired. Every wait for one page uses it (the route's loading file, the layout's Suspense, the gateway gate, each page's own queries), so one page always loads the same way. A placeholder is a pale square bar (`.skeleton`) with a soft light band drifting across it, 1.5 s, paint only; with reduced motion it stays still. Titles that never change are real text; anything that varies (the greeting, intro lines, counts, names) is a bar. Conditional blocks (the Home Needs-you bar, the Agent approval module) are left out, never reserved, so a missing block does not leave a hole. When a page gains or loses a module, change its skeleton in the same pull request.

### Named Rules
**The One Screen Rule.** At desktop width the Jobs view fits without page scroll: long content scrolls inside its own module.

## Elevation & Depth

The system is flat. There are no elevation shadows anywhere; depth and grouping come from 1 px hairline borders, paper fills, and the ink border on an active module. The only box-shadow in the build is a 1 px inset ink ring on the selected list row, which acts as a border that does not shift the row's layout.

### Named Rules
**The Hairline Not Shadow Rule.** Separate things with a 1 px rule (line for module edges, line-soft between rows), never with a drop shadow or a raised card.

## Shapes

Square geometry. Modules, badges, filter tabs, nav tabs, rows and image frames have square corners. Buttons and fields take a 2 px radius, the maximum anywhere. The recurring mark is the 4 by 14 px red bar before each module title; the count modules repeat it as a 4 by 12 px bar (red for New, ink for the other statuses). The connection indicator is an 8 px square, not a dot. Icons are lucide line icons at 1.5 px stroke and 16 px size.

## Components

Built from shadcn/ui-style components in `dashboard/src/components/ui/` (Button, Input, Textarea, Label, Tooltip, Popover, Checkbox, Dialog, RadioGroup, Select), on Radix primitives, restyled to this system: no shadcn default (rounded corners, shadows, soft colours) is kept. Use them for every new control instead of hand-written markup, and add a variant to them rather than one-off classes.

### Modules
The dashboard's one container, and its signature.
- **Shape:** square corners, 1 px line border, ground background, no padding of its own (the body sets 8 or 12 px).
- **Head:** 13 px bold title with 6 by 10 px padding and a line underline, led by the 4 px red tab. An optional head link (12 px, 500, muted) sits at the far right. An optional aside (`aside` prop: 12 px muted tabular text or a status badge, such as "7 jobs" or "Not decided yet") sits at the far right too, before the head link when both are present.
- **Active:** the border turns ink (150 ms ease-out) when the module is the Selected job module with a job in it, when it is the active count module, or whenever anything inside it has keyboard focus.

### Page header
`components/page-header.tsx` (`PageHeader`). One per page, the first thing in its page shell, above its modules: the page title (Page title size, see The Page Header Rule) and one or two intro lines in 16 px muted text, capped at 42 rem wide. An optional link sits at the right, level with the intro, in bold ink underlined with a lucide ArrowUpRight ("Go to new jobs"). It is not a hero: no background, border, picture or extra height; the page shell gives the room above it and its gap the room below.

### Count modules
`components/count-tiles.tsx` (`CountTiles`), the only way to draw them.
- One module split into equal cells by 1 px line rules (as in the mockup; Tolu, 10 Dec 2026), one cell per count at every width: a short bold label with its 4 by 12 px bar (red for New, ink for the rest), then the count in bold tabular numerals, 32 px from 640 px and 22 px below, 16 px padding (10 by 8 px on phones). Each cell is a link that filters the job list; hover fades in paper, and the current filter gets paper and the 1 px inset ink ring. The New numeral turns red only when there are new jobs. On phones the labels shorten (Short, Skip, Dupes).

### Needs you bar
`components/needs-you-bar.tsx` (`NeedsYouBar`). One thing waiting on the owner, above the page's modules.
- A module without a head, one row (wrapping on phones): "Needs you" in 13 px bold led by the 4 px red bar, the sentence saying what waits (13 px, with " · N more" in muted when several wait), the action as the view's primary button, and an icon Dismiss button (lucide X).
- Dismiss hides that item in this browser only (a cookie, like Hide checklist). Each item has its own key, so a new item, or the same draft rewritten, shows the bar again.

### Source pictures
`components/source-picture.tsx` (`SourcePicture`). A watched chat's picture or a job site's logo: square, a 1 px line border, cropped to fill, at 16, 32 or 40 px. With no picture, or one that fails to load, it shows the platform icon instead (in a paper box with the same border at 32 and 40 px, bare at 16 px), so a row never shows a broken image. It takes the chat (`hasPicture`, `pictureUpdatedAt`) or the site (`hasLogo`, `logoUpdatedAt`) and loads the picture from the session-checked dashboard routes `/pictures/chats/[id]` and `/pictures/sources/[id]`, never straight from the gateway.

### Expandable text
`components/expandable-text.tsx` (`ExpandableText`). Long text such as a voice note transcript, folded to 2 lines with "See more…" under it (12 px medium, ink, underlined); open, it reads "See less". The button only appears when the text is cut off, carries `aria-expanded`, and screen readers get the whole text either way.

### Buttons
`ui/button.tsx` (variants `default`, `primary`, `ghost` (no border or fill until hovered, for an icon-only helper such as the polish wand, and a quiet Cancel) and `text`, sizes `default`, `icon`, `sm` and `text`; `text` is underlined words with no box, as in "See more…"; `asChild` keeps a link a link).
- **Shape:** 2 px radius, 1 px ink border, 36 px minimum height, 6 by 14 px padding, 13 px bold, optional 16 px icon with a 6 px gap.
- **Default:** white with ink text; hover fills paper.
- **Primary:** red fill and border with white text; hover goes to red-deep. Used for Shortlist, Search on the search page, Sign in, and the first draft's Approve and let it send on the Agent page (later drafts get the default button).
- **Open the original flyer:** a default button with lucide Image that opens the flyer in the media dialog (the same dialog as image thumbnails on Messages), under the text read from it.
- **Pressed (aria-pressed):** ink fill with white text. The decision buttons show the job's current status as pressed, and a pressed Shortlist drops its red.
- **Icon (size icon):** 36 px square, for a button holding only an icon (dialog Close, player controls).
- **Small (size sm):** 32 px tall, 4 by 10 px padding, 12 px bold, for buttons repeated on every row of a long list (the job sites' Sweep now, Stop watching and Remove).
- **Disabled / busy:** 60% opacity with a progress cursor.
- **Transitions:** background, border and text colour at 200 ms ease-out, so hover fades in and out.

### Inputs / Fields
`ui/input.tsx`, `ui/textarea.tsx` and `ui/label.tsx`; the select trigger shares the same field classes.
- **Style:** 1 px line border, white, 2 px radius, 36 px minimum height, 6 by 10 px padding, inherits the 14 px body font. Placeholder in muted at full opacity.
- **Hover:** border goes faint.
- **Focus:** border goes ink and the 2 px ink focus ring is drawn inside the field (offset -1 px), so a parent with hidden overflow can never cut it off; 3 px of ink on every side.
- **Error:** `aria-invalid` turns the border red, with the error text in red below.

### Status badges
- **Style:** 11 px bold, letter-spacing 0.02em, 1 by 6 px padding, 76 px minimum width, centred, square.
- **New:** red fill, white text. **Shortlisted:** ink fill, white text. **Applied:** ink outline, ink text. **Skipped:** paper fill, muted text. **Duplicate:** dashed faint outline, muted text.
- **Redundancy:** in a list filtered to one status, a row's badge is hidden when it matches that status.
- **Leads:** an opportunity (a lead to reach out to) reads in outreach words: New shows "To contact" and Skipped shows "Not interested" (`StatusBadge` with `kind="opportunity"`); the look stays the same.
- **Answers** (22 Dec 2026): on a job you applied to, how it went takes the status badge's place: Interview and Offer in ink (as Shortlisted), They replied outlined (as Applied), Not selected on paper (as Skipped). Shortlist and Mark contacted are red only while the job is new or shortlisted.

### Navigation
- **The bar stays reachable (Tolu, 11 Dec 2026):** the top bar is sticky (`components/sticky-header.tsx`, z-index 30: above the voice player and Back to top, under dialogs, menus and hints). From 768 px it is always pinned. Below 768 px (two rows, 88 px) it slides up out of sight while scrolling down and back on the first scroll up (8 px threshold, 200 ms, instant under reduced motion); it always shows near the top of the page and whenever something in it has keyboard focus. Links to a section stop below it (`scroll-padding-top`: 48 px from 768 px, 12 px on phones).
- **Top bar by width (Tolu, 11 Dec 2026):** from 768 px everything is one 40 px line: brand, tabs, then the app and agent icons and Sign out at the right. Below 1024 px the "last message" time leaves the bar (the Gateway page says it) and Sign out is a lucide LogOut icon (its words in the hint and for screen readers). Below 768 px the bar is two rows: the brand with the status icons and the Sign out icon, then the seven tabs as equal columns running edge to edge, each a 16 px line icon (House, Briefcase, Bot, Search, MessageSquare, Inbox, Cable) over an 11 px label (10 px with no side padding below 390 px), 48 px tall, so all seven fit from 320 px with nothing scrolled out of sight; a tab's count sits at its icon's top right.
- **Top-nav tabs:** white 14 px medium text on the ink bar, 40 px tall, 10 px side padding (6 px from 768 to 1023 px so seven tabs fit the one-line bar, 14 px from 1280 px). Hover darkens to #2a2a2a; the current page (`aria-current="page"`) fills red. A tab can carry a count badge (Sources: job sites that need you), a red box with white bold tabular numerals; on the current tab, which is already red, the badge turns ink so it stays visible. The agent indicator in the top bar is lucide Bot alone in a 22 px box (lucide draws it 16 of 24 units tall, so it stands 16 px high, level with the 16 px filled WhatsApp and Telegram marks), with no words beside it (Tolu, 11 Dec 2026): while an agent works (it made a call in the last 90 s), the small red circle at its bottom right (ringed in ink) holds a white turning arc, lucide LoaderCircle, held still under reduced motion (Tolu, 11 Dec 2026); while agents only listen, the circle shows their count in white; with none, the robot turns red-soft (#ff5c66, only on the ink bar) with a line through it from top left to bottom right. The words are in its hint and for screen readers. WhatsApp and Telegram show the same way, each as its 16 px light mark alone with a mark hanging off its bottom right, mostly outside the icon so the icon stays whole (Tolu, 11 Dec 2026; laid over the corner was tried and turned down): connected, the number of chats watched in 10 px bold white numerals with no background (a 1 px ink edge keeps them readable where they touch the icon), placed by their left edge so one digit and two start the same distance from the icon; paused, two separate white pause bars, edged the same way (a filled glyph that small read as a stop square); any other state (connecting, disconnected, logged out), the 8 px red square ringed in ink. The status icons sit 20 px apart so a two-digit count clears the next icon. Each links to Chat apps on Sources, and its hint says the state in words (paused: since when). The agent's count circle and the switch are the only round shapes in the system.
- **Filter tabs:** `components/tab-row.tsx` (`TabRow`), the only way to draw them. 12 px medium, 1 px line border, 4 by 10 px padding, square; the current filter fills ink with white text. Tabs stand 4 px apart, or share their borders as one strip (`joined`). A tab can lead with a 16 px icon (`icon`), 6 px before its label, drawn in the current text colour so it turns white on the current tab (lucide at 1.5 px stroke, or `SourceIcon` with `tone="current"`); Sources, Search and Messages use it. A tab can show its count in tabular numerals ("Chats 12") and, when something in it waits on the owner, "· N needs you" in bold red (white on the current tab).
- **Skip link:** hidden above the viewport, drops in at the top left on focus as a white box with an ink border.

### Switches
- **Style:** shadcn/ui's Switch on Radix (`components/ui/switch.tsx`), a 36 by 20 px pill track with a 14 px round white knob. On: the track is red; off: white. The track's outline is light grey on red (line, #D0D0D6) and darker when off (muted, #6E6E6E, 3:1 against the page), fading with the fill over 200 ms; the knob's is faint grey (#8A8A90) in both states (Tolu, 11 Dec 2026, after ink outlines read too bold). The hit area is widened to 40 px tall. It acts at once, with no Save: a short status line under the row says what happened ("Pausing…", "Connecting…", then the result, which clears after 8 s; an error stays, in red, and the switch moves back).
- **Where:** the Chat apps module on Sources (right column, under Good to know; id `chat-apps`): one row per app (WhatsApp, then Telegram), the app's mark, its name in bold over a muted state line ("On · watching 2 chats", "Paused 5 min ago · not reading new messages"), the switch at the right end. Off pauses reading without unlinking; on catches up. A paused WhatsApp adds one ink line: turn it on again within about two weeks, or WhatsApp may unlink the device. No switch where there is nothing to pause: WhatsApp off in .env or unlinked says so; Telegram not connected shows Connect Telegram. Gateway's Connections and Home's Gateway box say "Paused" in ink (not red: it is the owner's choice, not a fault), with a link to the switch.

### Page controls
- **Pager** (`components/pager.tsx`, every paged list): "Newer · Page n · Older" (or Previous · More) under the list, on a line-soft rule. A direction with no page keeps its button in place, greyed (line border, muted words) and disabled with a not-allowed cursor, so the controls never jump or vanish at either end (Tolu, 11 Dec 2026). A list that fits on one page shows no pager.

### List rows
- **Style:** a grid row with 8 by 10 px padding, 10 px column gap and a line-soft bottom rule. Job rows show time (12 px muted, tabular), a bold title over a 12 px muted meta line (both truncated), and a badge when it is not redundant.
- **Hover:** paper fill, fading in and out over 200 ms.
- **Selected (`aria-current="true"`):** paper fill plus a 1 px inset ink ring.

### Arriving at a section
Every link to a section of a page that has `ScrollToHash` (the Gateway page's `#setup`, `#setup-telegram`, `#agent`, `#instructions` with or without `?for=`, `#start-agent`; Sources' sections), from another page or from the same one, plain anchor or router link (the top bar's agent icon), glides to it (`ScrollToHash`), opens it if it is folded, puts the cursor in its box when it has one (`data-hash-focus`: the instructions box), and its module title fades to red, holds about half a second and fades back to ink (0.54 s in, 0.54 s red, 0.72 s out; `.module-head.is-arrived`), so the owner sees where they landed.

### Folding modules
`components/folding-module.tsx` (`FoldingModule`): a module whose body folds away, on a native `<details>`. The head is the usual red-tabbed module head with a 16 px lucide Plus (closed) or Minus (open) at its right end, a paper fill on hover, and no underline while closed. A link to its id, or to anything inside it, opens it (`ScrollToHash` without an id follows the address, including later `#` links on the page).

### Instructions for your agent
One module holds the instructions editor for every level, with as little text as it can: a For row (`instructions-row`: the word in a 72 px muted column, the select beside it at its own width) and a Sending row (the same column, then its radio buttons on one line, wrapping on phones: "Same as WhatsApp (I approve first)", "I approve first", "Agent sends") around the instructions box, whose label is for screen readers only, then Save, Speak (its tooltip says where the voice goes) and the polish wand as a bare icon (`ghost` button). The For select (`ui/select.tsx` with `SelectGroup`, `SelectLabel` and `SelectSeparator`: 11 px bold muted group headings, a line-soft rule between groups) lists General, the four apps and every watched chat, job website and alert inbox, each with its source icon. The choice lives in the address (`/gateway?for=chat:<id>`). While the box holds unsaved text or work in progress, the select is disabled with a muted line saying to save or cancel first. The form below it is `InstructionsForm`. It is the only place instructions are edited: the Sources page links each source here (`/gateway?for=chat:<id>#instructions`).

### Overlays and choices
- **Tooltip:** ink box, white 12 px medium text, 4 by 8 px padding, 2 px radius, no shadow, 20 rem wide at most, opening after 300 ms on hover or keyboard focus. Used for hints that were once `title` text; anything a hint says is also available to screen readers, because a tooltip does not open on tap.
- **Popover and Select list:** white panel with a 1 px ink border, no shadow, 4 px below its trigger and aligned to its start. Rows are 36 px tall with a paper hover; the chosen select row has a tick.
- **Checkbox and Radio:** 16 px; checkbox square (2 px radius) with a muted edge, solid ink with a white tick when ticked; radio a circle with an ink edge and an ink dot when chosen. Arrow keys move within a radio group.
- **Dialog:** ink at 70% over the page, a centred white box with an ink border, up to 64 rem wide and 92% of the screen tall, a head with the title and an icon Close button. Esc, a click outside and Close all close it; the page behind is locked and focus returns to what opened it.

### Job site rows
Built to stay scannable with many sites: sites that need attention sort first (needs you, overdue, never swept, due, then on schedule by next due time, then paused), and from 6 sites filter tabs (All, Need attention, Paused) sit under the summary line. Each site is one short row ("Compact B", Tolu, 10 Dec 2026), so a long list stays short and the buttons line up. From 56 rem of list width (laptops, 1024 px and up) the list is a table with fixed columns: Site (24 px `SourcePicture` logo that opens the site, the name in 14 px bold, then one 12 px muted meta line, cut off with an ellipsis: address · N jobs · added by agent · what to look for), Sweep, Every, Last sweep, and the actions. Sweep is a 20 px progress ring with the state word and its timing on one line: the ring fills clockwise from the top towards the next sweep, in ink, full and red when the site needs you, empty while paused, on a line-soft track; the word is red only for Overdue, Never swept and Needs you, and its timing is muted ("next in 3 h 20 min", "by 9 h 56 min", "sign in on the site", "not being swept"). Every is the inline interval select. Last sweep is "16 h ago" and a note icon (lucide NotepadText) that opens the agent's full note in a popover. The actions are two fixed-width buttons, the same on every row: Sweep now (96 px; Watch when the site is off; disabled while a sweep is due) and a 32 px More button (lucide Ellipsis) whose menu holds the site's agent instructions (a link to the Gateway page with that site chosen, with "Own instructions" or "None of its own yet"), Stop watching, and Remove…, which turns the menu into the confirm question (Remove, Keep; jobs found there are kept). Below 56 rem each site is two lines: the logo, name and meta line with Sweep now and More at the right, then the sweep (starting under the logo) with the interval select under Sweep now and the note icon under More; phones leave out the last-sweep time and shorten the timing of a site on schedule to whole hours ("in 26 h", or "in 40 min" under an hour). Each row has one status line under the meta line for the result of its actions. A site that needs you has a note under its row (indented to the name on a laptop): the 4 px red bar, "Needs you:" in red bold and the agent's note in ink. An alert inbox that fails has the same note, titled "Failing:", and a "Fix sign-in" button (default style, so the red Stop checking stays the row's one red button) that opens its Edit dialog with the cursor in the new password field.

### Conversations
- **Chat rows:** a list row with the 32 px source picture, the chat's name in bold with the newest message's time at the right (11 px muted, tabular), and the newest message's first words under it (12 px muted, one line), led by "You:", the sender's name or "Forwarded:" when that applies.
- **Bubbles:** messages in a conversation read oldest to newest, in a pane on the page grey (as in the mockup; Tolu, 11 Dec 2026) that opens scrolled to the newest. Each is a box with a 1 px line border and square corners, at most 34 rem or 88% wide: other people's on the left on white, yours on the right on paper, led by an 11 px bold muted "You" or the sender's name (and "Forwarded" on anything forwarded). The time sits at the foot on the right (11 px muted, tabular). A message linked to by id gets a 1 px inset ink ring.
- **Inside a bubble:** a flyer's picture, then its read text in a machine-read box (white inside your own paper bubbles), folded with See more; a voice note's player with its length, then its transcript folded to two lines; "Became a job: …" in bold underline links to the job.
- **Day labels:** "Today", "Yesterday" or the date, 11 px bold muted in a small white box with a line border, centred over the day's messages (as in the mockup).

### Machine-read text boxes
- Paper fill, 8 px padding, an 11 px bold muted caption that says the text may contain errors, then 13 px text with preserved line breaks.

### Emails
`dashboard/src/lib/email-template.ts`, the only way to draw them: the dashboard's look in what mail apps can show. A 600 px column on the page grey: the ink bar (the 56 px logo in a thin grey outline, so its black square shows on the bar, "Job Gateway" in white bold, a short muted label at the right), then one white module with a line border, its head led by the 4 by 14 px red tab with an optional muted aside, a 22 px bold headline, 15 px text, rows ruled like list rows with a muted meta line and the job badges (Waiting in ink, NEW in red), a count strip like the count modules, and one red button (a second is white with an ink border). The footer is 12 px muted: why the email came, Turn these emails off and Notification settings, then the site's address. Tables and inline styles only; the system font (Segoe UI, Helvetica, Arial), since mail apps drop web fonts.

### Focus
- Every focusable element gets a 2 px ink outline at 2 px offset. Fields, and controls that can sit at the edge of a clipped container (radio and checkbox), draw it inside their own box instead, so it is never cut off and is the same on every side. The text selection colour is red with white text.

## Do's and Don'ts

### Do:
- **Do** put every new block of content in a module: 1 px line border, 13 px bold head with the 4 px red tab.
- **Do** lay new desktop views on the 12-column grid with 8 px gaps, stacking to one column below 1024 px.
- **Do** show selection and pressed states in ink (fill, ring or module border), never in red.
- **Do** use tabular numerals for every count, time, date and score.
- **Do** pair every status colour with its word, and every red alarm with a sentence that says what is wrong.
- **Do** keep transitions to colour and border changes, fading every hover fill (rows, menu items, tabs, buttons) in and out over 200 ms ease-out, and zero them under reduced motion.
- **Do** use lucide line icons at 16 px with a 1.5 px stroke.

### Don't:
- **Don't** use red outside the Countable Red Rule list: no red links, headings, icons, decorative fills or highlights.
- **Don't** add more than one primary (red) button to a view.
- **Don't** use drop shadows or raised cards; the only shadow is the 1 px inset ink ring on a selected row.
- **Don't** round corners beyond 2 px.
- **Don't** set faint as text on a white or paper ground.
- **Don't** add WhatsApp branding or WhatsApp green.
- **Don't** build the stat-cards-over-one-table dashboard layout.
