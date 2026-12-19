# Public test release (milestone R1)

Status: planned 14 Dec 2026, waiting for Tolu's review. Kept separate from auto-update (`auto-update.md`, U1); R1 comes first, and U1 uses the releases R1 makes.

**Goal:** people who are not contributors can download Job Gateway for Windows or Mac from the Gateway page, install it, sign in on the hosted dashboard, and know what they are testing.

## How it works

1. **A version tag starts a release.** Pushing `desktop-v0.2.0` runs a GitHub Action:
   - on a Windows runner, the installer;
   - on a macOS runner, a `.dmg` for Apple Silicon (arm64) and one for Intel (x64).
2. **The files go into a draft GitHub Release** on `dav3exe/job-gateway` (public, so no account is needed to download). Tolu checks the draft and presses Publish; nothing is public before that. The workflow uses its own `GITHUB_TOKEN` (contents: write), no personal token.
3. **Fixed file names** (`Job-Gateway-Setup.exe`, `Job-Gateway-mac-arm64.dmg`, `Job-Gateway-mac-x64.dmg`), so the links `https://github.com/dav3exe/job-gateway/releases/latest/download/<file>` always give the newest version.
4. **The Gateway page** gets a "Download the app" section: Windows and Mac buttons, the version, the size (about 320 MB), and the first-open steps for an unsigned app.

## Work

| # | Step | Where |
| --- | --- | --- |
| 1 | Version 0.2.0, fixed `artifactName` per platform, Mac targets arm64 and x64. | `desktop/package.json` |
| 2 | Mac ad-hoc signing instead of none (`identity: null` today), so a downloaded app can open on Apple Silicon. Chloe confirmed the Open Anyway route on 14 Dec; she rechecks it on the first draft release. | `desktop/package.json` |
| 3 | Release workflow on tag: build on Windows and macOS runners, upload to a draft release with release notes. | `.github/workflows/desktop-release.yml` |
| 4 | **First screen after sign-in.** A signed-in user whose browser has no gateway already gets "Connect this browser" (`components/connect-gateway.tsx`) instead of the dashboard. It becomes two steps: **1. Install the Job Gateway app** (Windows and Mac buttons, their own system first, version, size, first-open steps) and **2. Pair this browser** (as now). When no gateway answers, step 1 leads; when one answers, it folds to "Already installed". | `dashboard/src/components/` |
| 4b | The same download section on the Gateway page, for later installs and other computers. Both responsive at 390 to 1920 px. | `dashboard/src/app/(app)/gateway/` |
| 5 | A tester page: what the app reads, that everything stays on their computer, the WhatsApp risk (unofficial client, use a spare number), how to uninstall and remove the data, where to report problems. Linked from the download section. | dashboard + `docs/testers.md` |
| 6 | Docs: how to cut a release (bump, tag, check the draft, publish). | `README.md` |

## Release-day email to every user (Tolu, 19 Dec 2026)

On release day, once the new desktop version is published and the hosted site is live, every user gets one email that welcomes them to the app, highlights what is new in this release, and tells them to update their gateway.

- **How:** the Admin page's News email tab already does this (`docs/plans/mobile.md`, "News and updates"). The admin writes the headline, a line under it, the New and Fixed lists, the desktop version and a notes link, sends themselves a test, then sends it to everyone. Only people with a gateway see the update box, which links to the newest release; the rest read it as a welcome and a tour of what is new.
- **The words:** open with the welcome, then the few changes people will notice (website jobs on the phone with no gateway, the phone bar and notifications, the gateway reading job sites itself, writing checks on drafts and filled forms shown before approval, the Agent page's skills and notices), then one line each for who must act: owners with a gateway update it from the notes link; everyone else needs nothing. Plain words, no hype, no dashes as punctuation, only changes that shipped.
- **Who gets it:** accounts with "News and updates" on (it is on by default; anyone who turned it off is not emailed, which keeps it inside what they agreed to). Tolu decides before the day whether people who switched news off should still get a one-time service notice about the update; the default is no.
- **When it arrives:** it goes out with the daily run, not at the moment the admin presses Send, and a run sends at most 250 emails (Brevo's free plan is 300 a day). With more users than that, the rest follow on the next days' runs. Send it after the release is live, never before: the update link must work.
- **Order on the day:** (1) Production keys and `db:deploy` on the live database, (2) `dev` into `main`, (3) check sign-in and website jobs live, (4) desktop release published, (5) send the test email to Tolu and read it on a phone and a computer, (6) send it to everyone, (7) remove the test gateway from Tolu's account.
- **Not yet decided:** the final wording (Tolu reads the draft first), and a second reminder for gateway owners who have not updated after a week.

## What Chloe found (14 Dec 2026)

On her Mac a downloaded build shows "Job Gateway Not Opened: Apple could not verify..." with only Done and Move to Bin, and right-click then Open no longer gets past it (macOS 15 removed that). That dialog is the unnotarized-app one, not "damaged", so it should pass with **System Settings, Privacy & Security, Open Anyway** (shown after one failed open), then the Mac password. **Confirmed by Chloe the same day: Open Anyway works and the app opens.** It is a long first open, accepted for the test (Tolu, 14 Dec). The download section shows these steps in order, with a picture of where Open Anyway sits, so testers get through it without help. Signing with an Apple Developer account, which removes the steps, stays out of R1.

## Before inviting anyone (Tolu)

- **Google sign-in:** in Google Cloud Console, the OAuth consent screen must be **In production**. While it is in "Testing", only listed emails (up to 100) can sign in. Tolu checks it; I cannot see it from here.
- **Free plans:** Neon and Vercel are on free plans. Fine for a small group; watch usage.

## Testing

- The workflow runs on a test tag first and makes a draft. Then I install the Windows file from the draft on this PC over the current app and check that the data stays and the gateway runs.
- **Chloe (Mac only):** download both `.dmg` files from the draft, open them on her Mac, and report what macOS shows and which steps get past it.
- The Gateway page section at every width, signed in and in local mode.
- Typecheck, lint, tests and build for the dashboard and desktop.

## Not in R1

- Code signing (Windows certificate, Apple Developer account at 99 USD a year).
- Auto-update (U1).
- Linux builds.
