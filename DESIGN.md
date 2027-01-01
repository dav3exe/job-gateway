---
name: Job gateway
description: Local job dashboard that puts new jobs, the agent's decisions, search and gateway health on one screen of ruled modules.
colors:
  ink: "#111111"
  red: "#e60012"
  red-deep: "#b8000e"
  red-tint: "#fdecee"
  ground: "#ffffff"
  paper: "#f3f3f6"
  line: "#dedee4"
  line-soft: "#ebebef"
  edge: "#c2c2ca"
  muted: "#63636b"
  faint: "#8a8a90"
  page: "#f6f6f8"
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
    typography: "{typography.headline}"
    padding: "8px 20px"
    height: "52px"
  button:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "6px 16px"
    height: "40px"
  button-primary:
    backgroundColor: "{colors.red}"
    textColor: "{colors.ground}"
    rounded: "{rounded.sm}"
    padding: "6px 16px"
    height: "40px"
  field:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "6px 12px"
    height: "40px"
  badge:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    padding: "2px 8px"
  badge-new:
    backgroundColor: "{colors.red-tint}"
    textColor: "{colors.red-deep}"
  row-link:
    backgroundColor: "{colors.ground}"
    padding: "12px 20px"
---

# Design System: Job gateway

## Overview
Redrawn on 23 Dec 2026 (Tolu: "stop the website from looking like someone was learning CSS in the 90s"; keep it square, keep the colours). Where an older note below disagrees with this section or with the component sections, the newer rule wins.

White boxes with a faint edge on a cool grey page, under an ink top bar. Square corners, one size of control, plenty of room, and text that does the work lines used to do.

**What changed, and why**
- **No red mark on every box.** When everything is marked, nothing is. A red edge along the top of a module now means one thing: something in here waits for you.
- **Edges went quiet.** Black outlines around buttons, badges, chevrons and pictures are gone. An edge darkens when you point at it.
- **One height.** Buttons, fields, selects and rows of tabs are 40 px, so a line of controls lines up.
- **Each thing shows once.** A suggested chat is not repeated under Other chats, a zero is not counted, a label is not said twice.
- **Folded until wanted.** Drafts open one at a time; what is needed now and then (message history, how things work, technical details) sits under its name.
- **It says what to do.** Plain words for a first-time user, no commands or settings-file names outside the fold for people who run the code.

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
**The Countable Red Rule.** Red appears only here: the edge of a module that waits for the owner, the mark under the current tab in the top bar, the one primary button in a view, New (its badge and its count above zero), counts in the top bar, a switch that is on, text selection, and the alarm family below. "Stop watching" is quiet since 23 Dec 2026: a list of red buttons read as a list of alarms.

**The Alarm Rule.** Red text (red-deep) means something is broken or needs action, and it always says so in words. Never for emphasis.

**The Ink Means In-Use Rule.** Ink shows what is selected or pressed: the current filter, the chosen count, the pressed decision button.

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

- **Home (`/`):** the greeting and one line on what is new, the Needs you bar, the counts, then the newest 8 jobs (5 on phones) beside the last 5 things the agent did. The profile icon is at the top right.
- **Jobs (`/jobs`):** Jobs, Opportunities and Drafts to approve, then the statuses, then where from; the list (5 columns) beside the job (7). The page fits the window from 1024 px; the list scrolls inside its module. Below 1024 px the list and the job are two views, as on Messages: opening a job starts at its top, and Back finds the list where it was left (`hooks/use-list-place.ts`, `components/back-link.tsx`). Search results work the same way.
- **Replies on Jobs:** an employer's email shows on the job it is about, in the place of "Have you heard back", with the same four answers under it (Tolu, 1 Jan 2027). Jobs with a new reply come first under Applied, marked New reply, and the Applied filter carries a red count. Emails that name no company are one row with a red edge on top of the list; it opens them in the job panel, one at a time. Nothing about replies is a tab or a page of its own.
- **Agent (`/agent`):** four pages behind one larger switcher (`TabRow size="page"`, `?view=`; Tolu, 23 Dec 2026), one column each: Its work (drafts, one open at a time with the job's facts beside it, then decisions as ruled rows, 10 a page, Undo on each), Instructions (what the owner wants, then how they like things done), Skills (categories as tiles, four to a row, each with a line drawing that plays on ink when pointed at and glides to the top of the category's own page; inside, skills are plain tiles with one ink bar that slides along their tops; a link, not a second switcher, opens the skills the agent has; empty categories are left out; Tolu, 27 Dec 2026) and Notifications. A red count on Its work says how many drafts wait. A link that names only a section (`/agent#notifications`) opens its page.
- **Gateway (`/gateway`):** the setup steps still open, how to start an agent while none runs, connections, the phone copy, then folds. Optional steps already done are left out. Last of all, for every account with or without a gateway, one muted line under a rule (`account-section.tsx`): Your account, the email, and Delete my account… as underlined words, quiet on purpose (Tolu, 23 Dec 2026). It opens a dialog that says what is deleted and needs DELETE typed before its red button works.
- **Not found (`app/not-found.tsx`, any address that does not exist):** a big 404 with the robot as its 0, "This page doesn't exist", the address that was asked for, and one red Go to Home (Tolu, 23 Dec 2026). Signed in, the top bar stays, so no other links are listed. The robot's eyes look left, then right, once. Anyone who is not an admin sees it at `/admin` too.
- **Admin (`/admin`, admins only):** one tool on screen at a time, few words (Chloe, 19 Dec 2026): the title, then joined filter tabs kept in the URL (`?tab=`): Skills, Suggestions and Notices with counts, and News email. One centred column (`is-narrow`), no intro line and no "how it works" text. The tab names the module, so its head is for screen readers only (`Module headHidden`). Each tab has at most one red button: Add a skill beside the title on Skills, Write a notice (then Send to every agent) on Notices. Hidden tabs stay mounted, so a half-written form survives a switch. News email is a plain form (headline, a line under it, New and Fixed one item a line, desktop version, notes link) with Send me a test and Send to everyone… as default buttons; Send to everyone opens a dialog whose own Send to everyone is red. Its last email shows above the form, with how many got it and how many are still to go. Skills is a ruled table of Name (with one muted line), Status and Last changed. One status a skill, never two (Chloe, 17 Dec 2026: two versions with badges in one corner read as a pile): what owners see decides it, and an unpublished change is one muted line under it, "Changes not published yet". The whole row opens it, on the changes when there are some. Skill states borrow the job badges' looks: Published is ink, Draft is outlined, Retired is paper. Below about 36 rem of table width each row stacks. Suggestions shows the ten newest that wait for an answer, then a link to all of them. Notices (A2) lists each live one as its title and last day with an outlined Withdraw; its text opens on a native `<details>`. The form (title, message, how long to show it) stays closed behind Write a notice, and the last five that ended are folded under Past notices.
- **Admin, suggestions (`/admin/suggestions`):** one centred column: To answer, Accepted, Added and Declined tabs with counts, then each suggestion as a ruled row (name and time, why, the link in full) with outlined Accept and Decline… under it. Decline asks for a reason in place. Accept opens Add a skill with the name and link filled in; until its files are saved, Accepted offers Add its files.
- **Admin, one skill (`/admin/skills/...`):** a back link over the title, then where the version stands as plain words ("These changes are not published yet. Owners still see the published version."), with Published and Changes not published yet tabs only when both exist, then two columns: what owners see and the files their agent gets (7), always in full as plain monospaced text, beside (5) the checks before publishing and where it came from. Each check is one run of text, a bold term and its rule, with no lines between. Publish is the red button and works once all eight are ticked; what still blocks it is listed above the checks, in ink.
- **Admin, add or edit a skill:** one centred column and one box with three numbered parts, opened in turn (Chloe, 17 Dec 2026: every field at once was too much, and a step bar hid the rest): Add the files, Describe it for owners, Say where it came from. The open part has an ink number, a finished one a tick, one muted line of what was entered and Change, and a later one is muted and closed. Nothing is marked wrong before you press Continue or Save. Empty, the first part is a dashed place to drop files, with Choose files and Paste the text instead; after that each file is one row (name, line count) that opens on its text, one at a time. Continue is the red button until the last part, where it is Save draft; a draft being edited can be saved from any part.
- **Sources (`/sources`):** Chats, Job websites and Email inboxes as tabs. Chats: the ones watched, suggested ones, then the others, beside the chat apps and a fold on how watching works. A website says Next in 9 h, Due now, Late, Not searched yet or Needs you, over a bar that fills as the next search gets closer; "sweep" is a word for the code only.
- **Search (`/search`):** a 48 px field with the red button, where to look, then examples or results beside what the chosen one says.
- **Messages (`/messages`):** the chats beside the conversation, white bubbles without outlines on the page grey. Below 1024 px they are two views.
- **Sign in:** what it does in one large line, then getting started beside an example list. The local dashboard's own sign-in is one module, 384 px wide.

At `lg` the Jobs page fills the window (`page-shell is-fitted`): 16 px between header, tabs and modules, both tab rows on one line, and 16 px kept at the bottom, or 64 px while a voice note plays. The selected job shows in full, so the page scrolls only by what a long job needs. The job list never sets the page's height: it is as tall as the job beside it, at most the window, scrolls inside its module and stays in view (sticky under the top bar). The job panel shows only what the owner acts on: title and place, the link to the job, the decision (its buttons while the job is new or shortlisted, else folded under Change status), how the application went (four answers, one line once answered) and a draft waiting for them. Once something was sent, See your application stands beside Open the job page (what they posted, what you sent), its icon a picture or a document; it opens over the page with a download for each. The post, history and details are tabs, one at a time (`ui/tabs.tsx`: the chosen tab bold over a 3 px ink rule). Picking another job while scrolled down brings its top back into view (Tolu, 22 Dec 2026). Below `lg`, picking a job scrolls the Selected job module into view (smoothly, or instantly under reduced motion).

The top bar is ink. At 640 px and up the brand, nav tabs and connection state sit on one line, with the connection state and Sign out at the right. Below 640 px the brand and connection state share the first line and the nav tabs take one horizontally scrollable row beneath (scrollbar hidden).

Internal rhythm uses 4, 6, 8, 10, 12 and 16 px steps: module heads pad 6 by 10 px, rows 8 by 10 px, module bodies 8 or 12 px.

Loading shows the page's own shape, so the layout does not jump when data arrives, and it shimmers so it reads as loading (Tolu, 19 Dec 2026). `components/skeleton.tsx` has the pieces (`Skel` bars, `SkelRows`, `SkelModule` with its real title, `SkelHeader`, `SkelPage`) and `components/page-skeletons.tsx` the pages: `RouteSkeleton` picks one from the path and from where the data comes from. Most pages have two shapes, **gateway** (this browser reads the paired gateway) and **website** (website jobs from our server, with no gateway or a copy of it: the Agent key module, other module titles, no From filter, one Sources list with no tabs); Messages, Search and Gateway show the Connect screen's shape to a browser that is not paired. Every wait for one page uses it (the route's loading file, the layout's Suspense, the gateway gate, each page's own queries), so one page always loads the same way. A placeholder is a pale square bar (`.skeleton`) with a soft light band drifting across it, 1.5 s, paint only; with reduced motion it stays still. Titles that never change are real text; anything that varies (the greeting, intro lines, counts, names) is a bar. Conditional blocks (the Home Needs-you bar, the Agent approval module) are left out, never reserved, so a missing block does not leave a hole. When a page gains or loses a module, change its skeleton in the same pull request.

### Named Rules
**The One Screen Rule.** At desktop width the Jobs view fits without page scroll: long content scrolls inside its own module.

## Elevation & Depth
Flat. Modules are set apart by a 1 px edge and the grey page, never by a shadow. Only what floats has one: menus, selects, hints and dialogs, so they read as above the page.

## Motion
Quiet, short, and only where it says something (23 Dec 2026).
- **The mark moves.** One mark slides between the tabs of a row: red under the top bar, ink behind filters, an ink bar over Home's counts (`hooks/use-sliding-mark.ts`, 320 ms). This is the one gesture of the site.
- **Folds open to their own height** and their chevron turns (260 ms; Chrome and Edge, elsewhere they simply open).
- **Arrivals.** A job that comes in while the list is open gets a wash of red that fades (`hooks/use-arrivals.ts`). A count that changes rolls in (`components/count.tsx`).
- **Pages settle** over their loading shape by opacity alone (220 ms), so nothing moves under a pointer. Menus and dialogs grow in and leave faster.
- **Choices come and go.** What depends on a checkbox fades while it opens to its own height, and out the same way (`components/reveal.tsx`, 360 ms). A hint is one short line ending in "… Read more", and the rest opens the same way (`components/read-more.tsx`).
- **Answers.** A button moves 1 px when pressed and shows a running line while it works; a row's chevron leans towards where it leads.
- Easing is `--ease-land` (0.16, 1, 0.3, 1). Nothing bounces, nothing loops except work in progress. With reduced motion everything lands at once.

## Shapes
Square. Modules, badges, tabs, rows and pictures have square corners; buttons and fields take 2 px, the maximum anywhere. Only switches, radio buttons and busy dots are round. Icons are lucide line icons, 1.5 to 1.75 px stroke, 16 to 20 px.

## Components

Built from shadcn/ui-style components in `dashboard/src/components/ui/` (Button, Input, Textarea, Label, Tooltip, Popover, Checkbox, Dialog, RadioGroup, Select), on Radix primitives, restyled to this system: no shadcn default (rounded corners, shadows, soft colours) is kept. Use them for every new control instead of hand-written markup, and add a variant to them rather than one-off classes.

### Modules
`components/module.tsx` (`Module`): white, square, 1 px line. The head is a 16 px bold title in 52 px with 20 px at the sides, a soft rule under it, and at most a muted count or a quiet link at the right. `needsOwner` adds the 3 px red edge along the top. Everything inside keeps the same 20 px sides.

### Page header
`components/page-header.tsx` (`PageHeader`). One per page, the first thing in its page shell, above its modules: the page title (Page title size, see The Page Header Rule) and one or two intro lines in 16 px muted text, capped at 42 rem wide. An optional link sits at the right, level with the intro, in bold ink underlined with a lucide ArrowUpRight ("Go to new jobs"). It is not a hero: no background, border, picture or extra height; the page shell gives the room above it and its gap the room below.

### Count modules
`components/count-tiles.tsx` (`CountTiles`), on Home only: New, Shortlisted, Applied, Skipped in one module, a muted label over a 34 px number (24 px on phones). An ink bar along the top slides to the chosen one. New is red above zero.

### Needs you bar
`components/needs-you-bar.tsx` (`NeedsYouBar`): a module with the red edge, "Needs you" in small red words, what waits in a sentence, then its one red button and a way to put it off. One thing at a time; how many wait after it is said beside the label.

### Source pictures
`components/source-picture.tsx` (`SourcePicture`). A watched chat's picture or a job site's logo: square, a 1 px line border, cropped to fill, at 16, 32 or 40 px. With no picture, or one that fails to load, it shows the platform icon instead (in a paper box with the same border at 32 and 40 px, bare at 16 px), so a row never shows a broken image. It takes the chat (`hasPicture`, `pictureUpdatedAt`) or the site (`hasLogo`, `logoUpdatedAt`) and loads the picture from the session-checked dashboard routes `/pictures/chats/[id]` and `/pictures/sources/[id]`, never straight from the gateway.

### Expandable text
`components/expandable-text.tsx` (`ExpandableText`). Long text such as a voice note transcript, folded to 2 lines with "See more…" under it (12 px medium, ink, underlined); open, it reads "See less". The button only appears when the text is cut off, carries `aria-expanded`, and screen readers get the whole text either way.

### Buttons
`ui/button.tsx`, with a `variant` and a `size`; `asChild` keeps a link a link.
- **Default:** white, `edge` outline that turns ink on hover, 500 weight, 40 px. **Primary:** red, bold, one per view. **Ghost:** no outline, for a quiet action in a list. **Text:** underlined words.
- **Small** (32 px) for buttons repeated on every row. **Icon** is a 40 px square.
- **Pressed:** ink with white text. **Working:** `aria-busy` runs a thin line along the bottom edge.

### Inputs / Fields
`ui/input.tsx`, `ui/textarea.tsx` and `ui/label.tsx`; the select trigger shares the same field classes.
- **Style:** 1 px line border, white, 2 px radius, 36 px minimum height, 6 by 10 px padding, inherits the 14 px body font. Placeholder in muted at full opacity.
- **Hover:** border goes faint.
- **Focus:** border goes ink and the 2 px ink focus ring is drawn inside the field (offset -1 px), so a parent with hidden overflow can never cut it off; 3 px of ink on every side.
- **Error:** `aria-invalid` turns the border red, with the error text in red below.

### Status badges
A word on a quiet fill, 12 px, 500 weight, no outline and no fixed width. New is red on a red wash. Shortlisted, Replied, Interview and Offer are white on ink. Applied and They replied are ink on paper; Skipped, Duplicate and Not selected are muted on paper. In a list filtered to one status the badge is left out.

### Navigation
The top bar is ink, 56 px, with the JG mark and name, the seven pages in light grey (white when current, over the sliding red mark), and at the right how things stand. "No agent running" is said in words from 1024 px, because it is the one state that stops everything. Below 768 px the pages are seven equal columns, icon over label, in a second row.

Rows of filters (`TabRow`) are a grey strip with an ink block that slides to the current one; counts are muted, zeros are left out. Choosing one never reloads or moves the page (Tolu, 23 Dec 2026): it only changes the address, which these pages read in the browser (`useAddress`), and only that tab's own data is fetched. The page keeps its height (`lib/hold-place.ts`), so a shorter tab cannot throw the reader up. Rows on their way out fade to half. The admin area makes its pages on the server (`fromServer`) and still stays where it is.

### Switches
- **Style:** shadcn/ui's Switch on Radix (`components/ui/switch.tsx`), a 36 by 20 px pill track with a 14 px round white knob. On: the track is red; off: white. The track's outline is light grey on red (line, #D0D0D6) and darker when off (muted, #6E6E6E, 3:1 against the page), fading with the fill over 200 ms; the knob's is faint grey (#8A8A90) in both states (Tolu, 11 Dec 2026, after ink outlines read too bold). The hit area is widened to 40 px tall. It acts at once, with no Save: a short status line under the row says what happened ("Pausing…", "Connecting…", then the result, which clears after 8 s; an error stays, in red, and the switch moves back).
- **Where:** the Chat apps module on Sources (right column, under Good to know; id `chat-apps`): one row per app (WhatsApp, then Telegram), the app's mark, its name in bold over a muted state line ("On · watching 2 chats", "Paused 5 min ago · not reading new messages"), the switch at the right end. Off pauses reading without unlinking; on catches up. A paused WhatsApp adds one ink line: turn it on again within about two weeks, or WhatsApp may unlink the device. No switch where there is nothing to pause: WhatsApp off in .env or unlinked says so; Telegram not connected shows Connect Telegram. Gateway's Connections and Home's Gateway box say "Paused" in ink (not red: it is the owner's choice, not a fault), with a link to the switch.

### Page controls
- **Pager** (`components/pager.tsx`, every paged list): "Newer · Page n · Older" (or Previous · More) under the list, on a line-soft rule. A direction with no page keeps its button in place, greyed (line border, muted words) and disabled with a not-allowed cursor, so the controls never jump or vanish at either end (Tolu, 11 Dec 2026). A list that fits on one page shows no pager.

### List rows
12 by 20 px, a bold 15 px title over a 13 px muted line, a soft rule between, and a plain chevron that leans on hover. Hover fills paper. The selected row takes the filter strip's grey (#e9e9ee) and its chevron turns ink.

### Arriving at a section
Every link to a section of a page that has `ScrollToHash` (the Gateway page's `#setup`, `#setup-telegram`, `#agent`, `#start-agent`; the Agent page's `#instructions` with or without `?for=`; Sources' sections), from another page or from the same one, plain anchor or router link (the top bar's agent icon), glides to it (`ScrollToHash`), opens it if it is folded, puts the cursor in its box when it has one (`data-hash-focus`: the instructions box), and its module title fades to red, holds about half a second and fades back to ink (0.54 s in, 0.54 s red, 0.72 s out; `.module-head.is-arrived`), so the owner sees where they landed.

### Folding modules
`components/folding-module.tsx` (`FoldingModule`): native `<details>` with a chevron that turns, and the current setting as a muted word at the right ("Kept 90 days"). Several in a row go in `.stacked-folds`, which joins them into one list.

### Instructions for your agent
One module holds the instructions editor for every level, with as little text as it can: "These instructions are for" with the select beside it, the instructions box, then "When your agent writes an application or message" over its choices, one a line ("Same as WhatsApp (…)", "I check it before it goes out", "My agent can send it without asking"), whose label is for screen readers only, then Save, Speak (its tooltip says where the voice goes) and the polish wand as a bare icon (`ghost` button). The For select (`ui/select.tsx` with `SelectGroup`, `SelectLabel` and `SelectSeparator`: 11 px bold muted group headings, a line-soft rule between groups) lists Everything, the four apps and every watched chat, job website and alert inbox, each with its source icon. The choice lives in the address (`/agent?view=instructions&for=chat:<id>`). While the box holds unsaved text or work in progress, the select is disabled with a muted line saying to save or cancel first. The form below it is `InstructionsForm`. It is the only place instructions are edited: the Sources page links each source here (`/agent?view=instructions&for=chat:<id>#instructions`).

### Overlays and choices
- **Tooltip:** ink box, white 12 px medium text, 4 by 8 px padding, 2 px radius, no shadow, 20 rem wide at most, opening after 300 ms on hover or keyboard focus. Used for hints that were once `title` text; anything a hint says is also available to screen readers, because a tooltip does not open on tap. The one exception is the list of companies the owner is waiting to hear from (Sources, Email inboxes): a list that is only read, so its rows have no box and no hover colour, and one note opens at once to the right of the pointer, moves with it, and opens on a tap too.
- **Popover and Select list:** white panel with a 1 px ink border, no shadow, 4 px below its trigger and aligned to its start. Rows are 36 px tall with a paper hover; the chosen select row has a tick.
- **Checkbox and Radio:** 16 px; checkbox square (2 px radius) with a muted edge, solid ink with a white tick when ticked; radio a circle with an ink edge and an ink dot when chosen. Arrow keys move within a radio group.
- **Dialog:** ink at 70% over the page, a centred white box with an ink border, up to 64 rem wide and 92% of the screen tall, a head with the title and an icon Close button. Esc, a click outside and Close all close it; the page behind is locked and focus returns to what opened it.

### Job site rows
Built to stay scannable with many sites (redrawn 23 Dec 2026): sites that need attention sort first (needs you, late, not searched yet, due, then by the next search, then paused), and from 6 sites filter tabs (All, Need attention, Paused) sit above the list. The title shares its row with Add a website; under it one red line links to what needs the owner, or a muted one says all is up to date. Each row (`site-row.tsx`, laid out by `.site-row` in `globals.css`) has the logo and name over the address and job count, then the time in words with the interval editable beside it ("Next in 4 h · every 6 h", "Late by 5 h", "Not searched yet", "Needs you", "Paused") over a 4 px bar that fills towards the next search: ink, full and red when the site is late or needs the owner, empty before its first search, no bar while paused. Then what was last found there as one muted line that opens on press, and one thing to do: Search now, Watch again, or Open the website. More (a bare ··· button) holds who reads the site, its instructions, Stop watching and Remove…. A part with nothing to say is left out, so no row has a hole. Stacked on a phone, where the one action is underlined words; one line from 56 rem of list width, where it is a small button. A site that needs the owner says what is wrong in ink, with Open the website and Search again. An alert inbox that fails has the same note, titled "Failing:", and a "Fix sign-in" button (default style, so the red Stop checking stays the row's one red button) that opens its Edit dialog with the cursor in the new password field.

### Conversations
- **Chat rows:** a list row with the 32 px source picture, the chat's name in bold with the newest message's time at the right (11 px muted, tabular), and the newest message's first words under it (12 px muted, one line), led by "You:", the sender's name or "Forwarded:" when that applies.
- **Bubbles:** messages in a conversation read oldest to newest, in a pane on the page grey (as in the mockup; Tolu, 11 Dec 2026) that opens scrolled to the newest. Each is a box with a 1 px line border and square corners, at most 34 rem or 88% wide: other people's on the left on white, yours on the right on paper, led by an 11 px bold muted "You" or the sender's name (and "Forwarded" on anything forwarded). The time sits at the foot on the right (11 px muted, tabular). A message linked to by id gets a 1 px inset ink ring.
- **Inside a bubble:** a flyer's picture, then its read text in a machine-read box (white inside your own paper bubbles), folded with See more; a voice note's player with its length, then its transcript folded to two lines; "Became a job: …" in bold underline links to the job.
- **Day labels:** "Today", "Yesterday" or the date, 11 px bold muted in a small white box with a line border, centred over the day's messages (as in the mockup).

### Machine-read text boxes
- Paper fill, 8 px padding, an 11 px bold muted caption that says the text may contain errors, then 13 px text with preserved line breaks.

### Emails
`dashboard/src/lib/email-template.ts`, the only way to draw them: the dashboard's look in what mail apps can show (redrawn 23 Dec 2026). The ink bar with the JG mark (`public/brand/jg-mark-email.png`, drawn on the bar's own ink) and the name, then one white module that opens on its headline (25 px, 28 px where there is room). A 3 px red line under the bar only when something waits for the owner. Then 16 px text, jobs and drafts as ruled rows (each one link, with a muted line under its title), the count strip, and parts with a 16 px bold title over a soft rule. Buttons fill the width on a phone and fit their words on a computer: one red, a second white. It is 640 px at most. On a phone nothing is added outside the module, because mail apps already leave room at the sides. The headline says what the email is about, once: no label, no second heading, no badge that repeats it. The footer is 13 px muted: why it came, Turn these emails off and Choose your emails (neither on the welcome, which is sent once), then the site. Tables and inline styles, with one small style block for wide screens; the system font, since mail apps drop web fonts.

### Approving a draft
Approve can be undone for 5 seconds; nothing reaches the gateway until they pass, and closing the tab leaves the draft waiting. Where the buttons were, a box with a 1 px ink border: "Approving this message in N seconds" in bold, one line, a 3 px ink bar that empties and Undo, then "Approved" and who it goes to. On the Agent page the approved draft keeps its place and the next one opens only from "Open the next draft", so no second click lands on another Approve (Tolu, 27 Dec 2026).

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
