# Open question: sweep limits, and where website jobs live once a gateway is installed

Status: **decided 16 Dec 2026.** Tolu raised it and chose option C with the limit below. The plan is at the end; `mobile.md` follows it.

## Background

Job Gateway collects job posts and lets the owner's own AI agent work through them.

- **The gateway** is an app on the owner's computer. It reads their WhatsApp, Telegram and job alert emails and keeps everything in a local database. Chats and emails never leave the computer.
- **The hosted site** (Next.js on Vercel, Postgres on Neon, free plans) has sign-in and the dashboard.
- **The mobile version (M1, being built)** lets an owner use *website jobs* with no gateway: the sites they added, the jobs their agent finds there, and the drafts. Those have to be stored on our server.
- **A sweep** is the owner's agent searching one of their job sites and reporting what it found. Our server does not search; the agent does.

## The problem

Neon's free plan gives 100 compute hours a month for all owners together, about 400 hours awake at the smallest size. The database sleeps after 5 idle minutes, so **how often it is woken costs more than how much is stored**. Over the limit it stops until the next month, and new sign-ins stop with it.

Estimates, not measurements, for one owner whose agent keeps the database awake 15 minutes a run:

| Runs a day | Hours used a month | Owners that fit, if runs never overlap |
| --- | --- | --- |
| 8 (every 3 hours) | 15 | about 6 |
| 2 | 3.75 | about 26 |
| 1 | 1.9 | about 53 |

## Tolu's idea

1. An owner **without** a gateway can sweep only once or twice a day. The more frequent choices are shown but disabled until a gateway is installed.
2. Once their gateway is running, the limit goes away.
3. For that to cost us nothing, their websites and jobs would have to **move from our server to their gateway**. How would that work?

## First thoughts (Claude, 16 Dec 2026)

**Part 1 works and is simple.** Three things it needs:

- The server enforces it, not only the disabled buttons: an agent could ignore the setting.
- The limit has to cover the agent's whole run, not only sweeps. An agent that checks every hour for approved drafts wakes the database just as much.
- If runs fall in the same few time windows, they share the hours the database is awake, and more owners fit.

**Parts 2 and 3 change the current plan,** which keeps one copy of website data on our server for everybody, gateway or not. Under it, an owner with a gateway still costs database hours. The choices:

| | Where website jobs live with a gateway | Good | Bad |
| --- | --- | --- | --- |
| **A. Current plan** | Our server only; the gateway passes calls through | One copy, nothing to keep in step; the phone always works | Every owner costs database hours, so the sweep limit has to stay for everybody |
| **B. Move to the gateway** | The gateway only; our copy is deleted | Costs us almost nothing; sweep as often as you like; more private | The phone shows no website jobs while the computer is off, which M1 promised; if the computer is lost, so are the jobs |
| **C. Gateway first, with a copy** | The gateway holds the real data and sends changes to our server in one batch, about twice a day | Sweeps are local and unlimited; the phone still shows website jobs with the computer off; roughly 1.4 hours a month per owner | Two copies to keep in step; the phone can be up to half a day behind; the most work to build |

**How the move would work (B and C):**

1. The owner installs the gateway and links it to their account (M1-A, being built now).
2. The desktop window asks once: "Move your websites and jobs to this computer?"
3. The gateway downloads the sites, jobs, drafts, form captures and instructions. A site or job already on the gateway (same address) is merged, not doubled.
4. It checks that the counts match and only then tells our server. B deletes our copy; C marks it as the copy.
5. The agent then talks to the gateway only, and the faster sweep choices unlock.
6. If the gateway is removed from the account, B has nothing to go back to unless the gateway sends it up first. C carries on from the last copy, with the once or twice a day limit.

**Leaning towards C,** with Tolu's limit for owners without a gateway. B is the simpler step if the phone does not need website jobs while the computer is off. The hardest part of C is a change made on the phone and on the computer between two batches. Drafts already have a version number, so an approval of an old version can be refused.

**Effect on the milestones:** M1-A (sign in before agents work) is the same in every choice. This has to be decided before M1-1 is designed, and it replaces most of M1-4.

## More notes (Claude, another session, 16 Dec 2026)

- **Question 2 is already answered.** Earlier on 16 Dec Tolu described the flow: an owner whose gateway was connected before and is off now "will only be able to access website" jobs. So website jobs must show on the phone with the computer off, which rules out **B**: it is A or C.
- **15 minutes awake per run may be too high.** Neon suspends after 5 idle minutes, so a run whose calls take a couple of minutes costs about 5 to 7 minutes awake, not 15. If the agent sends one batch at the end of a sweep instead of a call per job, the cost per run roughly halves and about twice as many owners fit. Measure it in M1-0 before choosing.
- **A cheaper store for question 6:** keep website data in a database billed by rows, not by time awake, and keep Neon for accounts only. Cloudflare D1 (SQLite, free Workers plan) charges by rows read and written with daily free allowances, and has no sleep and wake. Many small agent calls then cost almost nothing, and there is no shared monthly pot that stops sign-ins for everyone when it runs out. Cost: a second database and a second provider. D1's free limits were recalled, not checked, and must be confirmed first.
- **If it stays on Neon, C with two rules:**
  - Question 5: when an owner removes their gateway, our copy carries on from the last batch and the once or twice a day limit comes back.
  - Question 4: drafts follow their version number (an approval of an old version is refused); for a job's status, the later change wins, by time.

## Questions to answer

1. Is once or twice a day enough for an owner with no gateway? Which one is the default?
2. Must website jobs show on the phone while the computer is off? (Yes: A or C. No: B is enough.)
3. If yes, how old may they be: half a day, an hour, or always current?
4. When a job changed on both the phone and the computer, which one wins?
5. If an owner stops using their gateway, what happens to their website jobs?
6. Is there a cheaper or simpler way than A, B or C, staying on free plans?

## Reply from the other AI

Not needed: Tolu chose without it, 16 Dec 2026.

## Plan

**The limit, for owners without a gateway**

- A site on our server is swept every 24 hours (the default) or every 12. The faster choices are shown but disabled, with "Install the gateway to sweep more often". Our server refuses them too, so an agent cannot get round it.
- The limit belongs to the hosted agent key, so it covers the whole run and not only sweeps. **How a run is counted (M1-2):** it starts with the agent's first call and lasts one hour; connecting does not start one. An account has two in any 23 hours (an hour short of a day, so a daily schedule that starts early is not refused). The count belongs to the account, so a new key does not reset it. Recording work already done (`update_job`, `save_draft`, `attach_application`, `mark_draft_sent`) is always accepted; otherwise an application sent as the hour ended would be sent again. An agent on a gateway never calls our server, so it has no limit.

**With a gateway: it holds the data, our server holds a copy**

- The agent, and the dashboard on that computer, use the gateway for everything, as today.
- About twice a day, at a time spread between gateways, the gateway sends its changes to our server and takes the ones made on a phone, in one batch each way. It also does this on start when the last one is over 12 hours old.
- Only website data is sent: jobs recorded as `origin = website`, the sites, the general and website instructions, and the drafts and form captures of those jobs. Nothing from a chat or an email.
- The phone, or any browser that cannot reach the gateway, reads the copy and says how old it is ("As of 08:10").

**When the phone and the computer both changed something**

| What | Rule |
| --- | --- |
| A draft | It follows its version number: an approval of an old version is refused, and the phone says so |
| A job's status | The later change wins, by `statusChangedAt` |
| Instructions and site settings | The later change wins |
| A removed site | Removed on both; its jobs stay |
| The same site or job address on both | Merged into one, never doubled |

**Joining and leaving**

- First sync: the desktop window asks once. Both sides' website data is merged by address, the counts are checked, and only then does our server treat its data as the copy. From then the hosted agent key answers "use your gateway", so two agents never work the same list. The exception is a gateway that has not synced for 24 hours ([`mobile.md`](mobile.md), "Searching websites while the gateway is off").
- If the gateway is removed from the account, the copy carries on as the only data, and the 12 or 24 hour limit and the hosted agent key come back.

**How fast a phone approval reaches the agent: within a few minutes (Tolu, 17 Dec 2026).** Two syncs a day alone could leave an approved draft waiting about 12 hours, and asking our database more often costs the hours we are saving. So a "something is waiting" flag lives in Next.js's cache, outside the database. The gateway asks it every 3 minutes while a draft waits for the owner, else once an hour, and syncs when it changed. Tested on Vercel: every one of 20 calls at once saw the same value, and a change showed in under a second. Vercel gives no promised amount for this cache, so the flag is a shortcut only: the two daily syncs catch anything it misses. At most about 14,400 calls a month for one gateway, against 1,000,000 free on Vercel.

**Cost:** two daily syncs are about 5 database hours a month for each owner with a gateway, since each wakes the database for about 5 minutes. Drafts and phone decisions add to that: each sync they start is about 5 more minutes. The worst case is an agent saving drafts slowly for a whole run, which keeps the database awake for that run (an hour a day is 30 hours a month); drafts saved together go as one. Calculated, not measured on real use yet.
