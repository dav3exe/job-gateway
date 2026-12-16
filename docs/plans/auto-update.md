# Desktop auto-update (milestone U1)

Status: built 14 Dec 2026 (PR into dev). Tested on Windows against a local update server: 0.2.0 found 0.2.1, downloaded it, Restart to update installed it and the gateway came back with all its data. The Mac check (step 5b) still needs a test on a Mac. First release with updates: 0.2.1 (the 0.2.0 build was never published).

**Goal:** someone who installed Job Gateway once gets every later version without reinstalling. The app finds the new version, downloads it in the background, and installs it the next time it quits (or at once, when the person clicks Restart to update). Their data and links stay as they are, as they do today when a new installer runs over the old one.

## How it works

1. **Each release has a version.** `desktop/package.json` goes from `0.1.0` to `0.2.0`, `0.2.1` and so on. The version is the only thing an update compares.
2. **Releases live on GitHub Releases** of `dav3exe/job-gateway`. The repo is public, so the app can download from it without a token. Each release holds the installer, its `.blockmap` (for downloading only what changed) and `latest.yml`, which names the version, the file and its SHA-512.
3. **The app checks `latest.yml`** a minute after it starts and then every 6 hours. If the version is newer, it downloads the update, checks the SHA-512, and keeps it until the app quits.
4. **Installing:** on Quit, or on **Restart to update**, the gateway stops cleanly (as Quit does now), the new version installs over the old one, and the app starts again. The app's own migrator updates the database on that start, as it does for any new build.

The library is **electron-updater** (same project and maintainers as electron-builder, which already builds our installer).

## Work

| # | Step | Where |
| --- | --- | --- |
| 1 | Vet and add `electron-updater` 6.8.11, pinned exactly (checked 14 Dec: maintainers develar and onegoldfishh, the electron-builder maintainers; updated 6 Dec 2026; no install scripts; 8 small dependencies). | `desktop/package.json` |
| 2 | `publish` config: GitHub, `dav3exe/job-gateway`, `releaseType: draft`. | `desktop/package.json` |
| 3 | `updater.ts` in the main process: check on start and every 6 h, only in the installed app (not when run from the project); download in the background; install on quit. Errors go to the Activity list in plain words, never as a dialog. | `desktop/src/main/` |
| 4 | Quit and update together: the existing `will-quit` handler stops the gateway first, then hands over to the installer. Tested so the gateway is never killed mid-write. | `desktop/src/main/main.ts` |
| 5 | An **Updates** row under "On this computer": the version, then "Up to date", "Downloading 42%" or "Version 0.2.1 is ready" with a **Restart to update** button, plus **Check now**. The tray menu gets "Restart to update" when one is ready. | `desktop/src/renderer/` |
| 5b | **Mac: Check for updates (Tolu, 14 Dec).** An unsigned Mac app cannot install updates itself, so on a Mac the same Updates row checks the latest release (on start, every 6 h, and with **Check for updates**) and, when there is a newer version, shows "Version 0.2.1 is available" with **Download update**. That opens the right `.dmg` (Apple Silicon or Intel) in the browser, and the row shows the steps: quit Job Gateway, open the download, drag the app onto Applications and choose Replace, then Open Anyway once more in Privacy & Security. Data in `~/Library/Application Support/Job Gateway` is kept. The tray and a system notification say when a new version is found. Chloe tests the replace on her Mac. | `desktop/src/main/updater.ts`, `desktop/src/renderer/` |
| 6 | Releases come from R1 (`public-release.md`): its workflow already makes draft GitHub Releases. U1 adds `latest.yml` and the `.blockmap` to them (`publish` config) so the app can check them. | `.github/workflows/desktop-release.yml` |
| 7 | Docs: how to release (bump, tag, check the draft, publish), in the README and `docs/plans/hosted-dashboard.md`. | docs |

## Testing

- **Before any real release:** a local test server stands in for GitHub (`dev-app-update.yml` points the app at it). Install 0.2.0, put 0.2.1 on the server, and check that the app finds it, downloads it, shows Restart to update, and comes back as 0.2.1 with the same messages, jobs, WhatsApp and Telegram links and keys.
- **Mac (Chloe):** with 0.2.0 installed, publish 0.2.1; the app says it is available, Download update opens the right file, replacing the app keeps all data, and the version shows 0.2.1 after Open Anyway.
- **Failure cases:** no internet; a file with a wrong SHA-512 (it must refuse it); quitting halfway through a download; an update while a pairing code is showing.
- **Then for real:** release 0.2.0 from the workflow, install it, publish 0.2.1, and watch this PC update itself.
- The usual checks (typecheck, lint, build, tests) and the window at every width.

## Decisions for Tolu

1. **Install timing.** Recommended: download quietly, install on the next quit, and show Restart to update so you can do it now. The other option is asking before every download.
2. **Draft releases.** Recommended: the workflow makes drafts and you publish by hand, so nothing reaches users by accident.
3. **Code signing (later, not in U1).** Unsigned Windows updates work, but a first install shows a SmartScreen warning. A Windows certificate costs money every year. **macOS cannot auto-update unsigned apps at all:** that needs an Apple Developer account (99 USD a year), and Chloe would test it on her Mac. On a Mac, U1 finds new versions and hands over the download (step 5b); the person replaces the app themselves until it is signed.

## Risks

- **Size.** The installer is about 320 MB. The blockmap lets an update download only the changed parts, but a change to Electron or a large native module still means a big download.
- **A broken release reaches everyone.** Drafts and the test on this PC first are the guard. Going back means publishing a fixed higher version; electron-updater does not downgrade.
- **Database changes** run on the first start of the new version. Every migration must work on a real copy of Tolu's database before release, as the import test did.
