# W1: The gateway collects job websites itself (planned 17 Dec 2026)

Status: **planned, not started.** Scheduled after M1-4 ([`mobile.md`](mobile.md)), because both change how website data is stored and synced. The first idea was a crawler built on Crawlee; this is a smaller version, after checking the code and real sites.

## Goal

Today the owner's agent sweeps every job website: it opens the pages, reads the listings and reports the ones that fit. W1 moves the repetitive part to the gateway, with ordinary code and no AI:

- The gateway fetches supported sites, remembers every listing it has seen, and hands the agent a short list of new ones.
- The agent judges them, and keeps sweeping the sites the gateway cannot read (a login, a block, an unknown layout).

**The main gain is memory.** Agents report only listings that fit, so nothing records the ones they rejected, and each sweep can read them again.

## What job sites return

Checked 17 Dec 2026 with a few plain HTTP requests to a small sample of job sites. Which sites, and the results for each, are in the local `HANDOFF.md`: this repository is public, and the sites an owner watches are private.

| Kind of site | What a plain request gets | Collected by |
| --- | --- | --- |
| Has a public jobs API or feed | Every current job as JSON, often with the full text; some answer 304 when unchanged | Gateway |
| Lists jobs in its HTML | Links on the list page, and `JobPosting` JSON-LD on each job's own page | Gateway |
| Needs a sign-in, or blocks plain requests | 403, also for robots.txt | Agent |

Sites of the last kind can be an owner's most useful ones, so agent sweeps stay.

## Design

```
Source due -> collector (API or feed, then JobPosting data, then selectors for a known site)
  -> SourceListing (address, content hash, first seen, last seen, gone)
  -> local filter (searchFor and the existing embeddings)
  -> one "N new listings" event -> the agent reads a short list
  -> report_job -> JobPost (as today)
```

- **Who collects:** each source is marked `gateway` or `agent`. The watcher prints sweep lines only for `agent` sites. When collecting fails, or unexpectedly finds nothing, the site goes back to the agent with the reason.
- **A listing is not a job.** Listings go in their own table, `SourceListing`, and become a `JobPost` only through `report_job`. Alert emails show why: they make a job from every link, and most turn out to be duplicates or skipped.
- **Good enough to use** is a plain rule (title, address and description present), not a confidence score.
- **Changes:** use 304 answers where a site gives them, and a hash of the cleaned fields (not the page) everywhere else.
- **Gone:** a 404 or 410, or a `validThrough` in the past. Dropping off page 1 proves nothing.
- **Tools:** `add_source`, `list_sources` and `report_source_check` exist. New: `list_new_listings`, and a way to dismiss listings. Sweep now stays owner only.
- **App closed:** nothing is collected; due sites are collected at the next start.

## Reused

The `Source` table, sweep schedule and states (`src/lib/sweep.ts`), `guardedFetch` (private addresses refused at connect time and on every redirect, size and time limits), `normalizeWebUrl`, the local embeddings, and the Sources page.

## Problems in today's code to handle

- **Origin:** `originOf()` in `src/services/job-query.service.ts` returns `email` for anything the gateway creates. A website job created that way would never sync to the phone. (Handled in W1-1: `report_listing` creates the job as the agent with origin `website`.)
- **Repost check:** `findOriginalJob()` in `src/services/job.service.ts` compares the oldest 1,000 jobs of the last 30 days, so with more than that the newest are missed.
- **Stored addresses** have `www.` removed. Keep the address to fetch separately from the one used for matching.
- **Description:** `report_job` needs at least 20 characters with a `url`, so a listing known only from a list page needs its own page read first.

## Libraries

**`guardedFetch` with Cheerio (MIT) and a robots.txt parser:** 24 packages in all. Vet and pin them before adding.

Not used:

- **Crawlee 4.0.1** (Apache-2.0): 104 packages for its Cheerio crawler, and stable v4 came out on 14 Dec 2026. Its queues suit thousands of pages; this needs dozens a day. Its default HTTP client imitates real browsers, which goes against the rule on anti-bot protection. Its v4 upgrade guide mentions no protection against private addresses.
- **Playwright's browser:** Chromium is about 281 MB (a macOS figure) on top of a 306 MB installer. If a browser is ever needed, use the installed Chrome or Edge.
- **Firecrawl:** AGPL-3.0 core, and a separate server to run.
- **Crawl4AI:** needs a Python service.

## Rules for collecting

- Never get past a login, a paywall, a CAPTCHA or a block: give the site to the agent.
- Follow robots.txt, with limits on requests and pages for each site. Some sites block addresses with a query string, filters or deep pages.
- Listing text is data, never instructions to the agent.
- Link back to the site and name it as the source.

## Milestones

| | What | Done when |
| --- | --- | --- |
| W1-0 | Measure what one real agent sweep costs in tokens, and settle the terms question below | The result is known, and we decide whether to go on |
| W1-1 | `SourceListing`, the origin fix, the new-listings tool and event, and the first API sites | A second sweep with nothing new does not wake the agent |
| W1-2 | More feed sites (We Work Remotely, Himalayas search) and richer, cheaper listings; a failed site goes to the agent with the reason (done in W1-1) | Built 19 Dec. Change detection (a changed listing shown once) moved to W1-5 |
| W1-3 | Cheaper sweeps on sites the agent reads itself: which links are new, listings passed over, a saved route, pages read by the gateway as short text where robots.txt allows | On a second sweep, nothing already reported or passed over is offered again |
| W1-4 | **Done 19 Dec 2026.** Dashboard: who collects each site, the last result, failures; the owner chooses per site whether the gateway helps | The owner can see why a site went back to the agent |
| W1-5 | Later, if wanted: change detection; company job boards (Greenhouse's read API needs no login) | Its own go-ahead |

### As built (W1-1, 18 Dec 2026)

- The gateway reads two public JSON feeds itself: Remote OK (`remoteok.com/api`) and Working Nomads (`workingnomads.com/api/exposed_jobs/`). Both allow it in robots.txt; Remote OK's API asks for a link back and its name as the source, so every listing keeps its own page address and the site's name. Other sites stay with the agent. Collectors live in `src/lib/collectors.ts`, matched by host, so any page of a supported site added as a source uses its feed.
- `SourceListing` keeps every listing seen per source (`new`, `reported` or `dismissed`), keyed by the normalized address. When a due site is read, only listings not seen before emit `listings.new`; a read with nothing new wakes nobody. A listing whose address is already a job is stored as `reported`.
- A failed read (an error answer, not JSON, or no usable listings) gives that round to the agent: `sweptBy` becomes `agent`, `collectNote` says why, and the `source.due` event and the watcher line carry the reason. The gateway tries the feed again at the next round.
- The agent judges listings with `list_new_listings`, `get_listing`, `report_listing` (a job with origin `website`, so it syncs like any website job) and `dismiss_listings`, or the `/api/listings` routes.
- A changed listing updates its text without being offered again; change detection is W1-2.

### As built (W1-2, 19 Dec 2026)

- Two more sites: We Work Remotely (RSS; a category page added as the source reads that category's feed) and Himalayas (search API). Himalayas holds about 125,000 jobs, so it is searched, not read whole: the site's `searchFor` becomes short keyword groups (`src/lib/search-terms.ts`), because the search ANDs its words and a sentence finds nothing. Up to 4 groups a round, with level words the owner wrote on their own ("entry or mid level") sent as Himalayas' `seniority` filter. Its `recent` order is only roughly newest first (pages overlap by days), so a source's first read takes 2 pages a group, and later rounds page on until two pages in a row bring nothing new, up to 6, with a 1 s pause between requests; the site's note names any group not searched and any search cut off at the cap. `q` and filters (country, seniority, ...) in the address the owner added are used as they are. A search that finds nothing is a finished round, not a failure.
- Terms checked 19 Dec: Himalayas allows a personal agent and asks for a link to the job on Himalayas, its applicationLink unchanged, no passing jobs to other boards, and expired jobs removed. We Work Remotely's terms say nothing on RSS or automated reading. Left out: Jobicy (its terms sit behind a bot check), Arbeitnow (commercial use needs a paid agreement; to decide).
- Richer rows for better judgement with fewer tokens: `details` (salary, job type, tags, category, seniority, timezones, apply link), `expiresAt`, `matches` (the `searchFor` groups a listing mentions, a hint only) and `alsoOn` (the same company and title on another site, a hint only). `brief=true` lists up to 100 rows without the text. `report_listing` copies the details and expiry into the job's `extracted`.
- Known limits: We Work Remotely's main feed holds only its newest 100 jobs (category feeds hold all of theirs), so on a long interval some can scroll off between reads; a Himalayas source with no `searchFor` and no filters reads the newest jobs of everything, which is mostly noise.
- Expired listings are never offered and are removed each round, except reported ones. **Open:** jobs already reported from Himalayas are not yet removed or marked when they expire (their `extracted.expiresAt` says when).

### As built (W1-3, 19 Dec 2026)

- `check_listing_urls` (`POST /api/sources/<id>/seen`): the agent sends the listing addresses it sees on a site (up to 200) and gets back only the new ones. Seen means a job with that address (from anywhere), a listing the gateway read from the site's feed, or a listing the agent passed over before. Addresses are compared normalised (tracking parameters and fragments dropped).
- `report_source_check` takes `passedOver` (kept 90 days in `SeenListing`) and `route` (how the agent searched: shown in `list_sources` as `route` and in the watcher's sweep line, so the next sweep starts there). The shared check schema is unchanged: these are a gateway-only extension. **Open:** sweeps the agent does through the hosted server while the gateway is away do not get these savings.
- `read_page` (`GET /api/sources/<id>/page?url=`): the gateway reads one page of the source's own site (its host or a subdomain, nothing else) and gives the page's schema.org JobPosting data when it has any (a real job page: about 85 KB of HTML, under 2 KB of job data), else the main text (at most 8,000 characters) and the page's links marked seen or not. robots.txt is followed (RFC 9309, `*` group, cached a day), more strictly than the RFC: a robots.txt the site refuses (401, 403, 429), fails to serve (5xx) or that does not arrive means read nothing. A bot check, a sign-in redirect or a refusal comes back as a status telling the agent to use its browser or ask the owner; the gateway never retries or gets past one. Where a site's robots.txt refuses its job pages, those stay with the agent's browser.

### As built (W1-4, 19 Dec 2026)

- The owner chooses per site, under its More menu in **Who reads it**: **Gateway helps** (the default: the gateway reads the site's feed or pages where allowed and wakes the agent only for new listings) or **Your agent only** (`Source.gatewayHelp` false: the gateway never reads its feed, `read_page` and `check_listing_urls` answer 409, passed-over listings are counted but not kept, and the watcher's sweep line tells the agent to use its own browser). Owner key only; the shared schema the hosted server uses is unchanged.
- Under each site's name the Sources page says who reads it this round (Gateway or Your agent), with a Your agent only or Handed back label. A handed-back round gets a black note under the row, never red (Tolu): the gateway's reason, and that the agent sweeps it this round.
- `report_source_check` now keeps two counts on the site: jobs reported since the check before, and listings passed over (when the agent sent `passedOver`). They show only inside the note popover, small and muted (Tolu).
- The gateway's failure note no longer ends with an instruction to the agent (the owner reads it too); the watcher adds "Sweep the site yourself this time."

## Tokens

Reading a handful of sites raw can come to hundreds of thousands of tokens a round (characters divided by 4). That is a ceiling, not a measurement: an agent does not open every listing. The saving comes from not waking the agent when nothing is new, and from short rows instead of pages.

## Left out

- **Guessing listings from any page's HTML:** fragile; the agent handles unknown sites better.
- **An AI model run by the gateway:** that is K1, which needs the team talk first.
- **Owners without a gateway:** nothing changes; their agent still sweeps.

## Open questions

1. **Site terms.** Some job APIs ask for a link back and credit, and some forbid passing their jobs to third-party sites. Does the copy on our server (M1-4), or a paid tier, count as passing them on? Ask the sites concerned before W1-1. (W1-0, 18 Dec: robots.txt and published terms were checked for the two feeds W1-1 reads; sites that forbid passing jobs on stay with the agent.)
2. **Free and paid.** Suggested: basic collecting stays free; shorter intervals or more sites could be paid. Vercel Hobby is for non-commercial use only.
3. **The release.** One desktop release is planned once all milestones are done. Does it wait for W1?

Not verified: whether Crawlee follows robots.txt by default, Crawl4AI's licence text, and how binding the sites' terms are.
