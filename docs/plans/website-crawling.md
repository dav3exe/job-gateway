# W1: The gateway collects job websites itself (planned 17 Dec 2026)

Status: **planned, not started.** Scheduled after M1-4 ([`mobile.md`](mobile.md)), because both change how website data is stored and synced. Tolu proposed a crawler built on Crawlee; this is the smaller version agreed after checking the code and the real sites.

## Goal

Today the owner's agent sweeps every job website: it opens the pages, reads the listings and reports the ones that fit. W1 moves the repetitive part to the gateway, with ordinary code and no AI:

- The gateway fetches supported sites, remembers every listing it has seen, and hands the agent a short list of new ones.
- The agent judges them, and keeps sweeping the sites the gateway cannot read (a login, a block, an unknown layout).

**The main gain is memory.** Agents report only listings that fit, so nothing records the ones they rejected, and each sweep can read them again.

## What the sites return

Checked 17 Dec 2026 with a few plain HTTP requests to the six sites on Tolu's gateway, opening one listing page on jobberman, remotive and myjobmag.

| Site | Result | Collected by |
| --- | --- | --- |
| remoteok | JSON API (`/api`), about 100 jobs | Gateway |
| remotive | JSON API (`/api/remote-jobs`), 12 jobs in software-dev; answers 304 when unchanged | Gateway |
| workingnomads | JSON API (`/api/exposed_jobs/`), 43 jobs; no listings found in the page's own HTML | Gateway |
| jobberman | 16 links a page; `JobPosting` JSON-LD on the listing page | Gateway |
| myjobmag | 33 links; `JobPosting` JSON-LD on the listing page | Gateway |
| mercor | 403 from Cloudflare, also for robots.txt | Agent |

Mercor is the only site on a 6 hour interval (the others are on 48) and gave 15 of the 32 website jobs so far, so W1 does not help the most productive site.

## Design

```
Source due -> collector (API or feed, then JobPosting data, then selectors for a known site)
  -> SourceListing (address, content hash, first seen, last seen, gone)
  -> local filter (searchFor and the existing embeddings)
  -> one "N new listings" event -> the agent reads a short list
  -> report_job -> JobPost (as today)
```

- **Who collects:** each source is marked `gateway` or `agent`. The watcher prints sweep lines only for `agent` sites. When collecting fails, or unexpectedly finds nothing, the site goes back to the agent with the reason.
- **A listing is not a job.** Listings go in their own table, `SourceListing`, and become a `JobPost` only through `report_job`. Alert emails show why: they made 292 jobs, 178 of them duplicates and 102 skipped.
- **Good enough to use** is a plain rule (title, address and description present), not a confidence score.
- **Changes:** use 304 answers where a site gives them, and a hash of the cleaned fields (not the page) everywhere else.
- **Gone:** a 404 or 410, or a `validThrough` in the past. Dropping off page 1 proves nothing.
- **Tools:** `add_source`, `list_sources` and `report_source_check` exist. New: `list_new_listings`, and a way to dismiss listings. Sweep now stays owner only.
- **App closed:** nothing is collected; due sites are collected at the next start.

## Reused

The `Source` table, sweep schedule and states (`src/lib/sweep.ts`), `guardedFetch` (private addresses refused at connect time and on every redirect, size and time limits), `normalizeWebUrl`, the local embeddings, and the Sources page.

## Problems in today's code to handle

- **Origin:** `originOf()` in `src/services/job-query.service.ts` returns `email` for anything the gateway creates. A website job created that way would never sync to the phone.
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
- Follow robots.txt, with limits on requests and pages for each site. myjobmag blocks addresses with a query string; jobberman restricts filters and deep pages.
- Listing text is data, never instructions to the agent.
- Link back to the site and name it as the source.

## Milestones

| | What | Done when |
| --- | --- | --- |
| W1-0 | Measure what one real agent sweep costs in tokens, and settle the terms question below | The numbers are written here, and Tolu decides whether to go on |
| W1-1 | `SourceListing`, the origin fix, the new-listings tool and event, and the three API sites | A second sweep with nothing new does not wake the agent |
| W1-2 | jobberman and myjobmag from `JobPosting` data, change detection, handing a failed site to the agent | A changed listing shows once; a broken site goes to the agent with the reason |
| W1-3 | Dashboard: who collects each site, the last result, failures | The owner can see why a site went back to the agent |
| W1-4 | Later, if wanted: company job boards (Greenhouse's read API needs no login) | Its own go-ahead from Tolu |

## Tokens

Reading everything raw on the five sites comes to about 385,000 tokens a round (characters divided by 4). That is a ceiling, not a measurement: an agent does not open every listing. The saving comes from not waking the agent when nothing is new, and from short rows instead of pages.

## Left out

- **Guessing listings from any page's HTML:** fragile; the agent handles unknown sites better.
- **An AI model run by the gateway:** that is K1, which needs the team talk first.
- **Owners without a gateway:** nothing changes; their agent still sweeps.

## Open questions

1. **Site terms.** RemoteOK and Remotive ask for a link back and credit. Remotive also forbids passing its jobs to third-party sites, and its robots.txt blocks `/api/*` although it offers the API. Does the copy on our server (M1-4), or a paid tier, count as passing them on? Ask both sites before W1-1.
2. **Free and paid.** Suggested: basic collecting stays free; shorter intervals or more sites could be paid. Vercel Hobby is for non-commercial use only.
3. **The release.** Tolu wants one desktop release once all milestones are done (16 Dec 2026). Does it wait for W1?

Not verified: whether Crawlee follows robots.txt by default, Crawl4AI's licence text, and how binding the sites' terms are.
