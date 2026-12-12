# H0 spike: the gateway as a desktop app

Throwaway test code for milestone H0 of [`docs/plans/hosted-dashboard.md`](../../docs/plans/hosted-dashboard.md). It answers one question: can an Electron app start the gateway, load its native parts (`better-sqlite3`, `sharp`, `onnxruntime-node`, `sherpa-onnx-node`), and store and read a job, on Windows and on macOS? It is not the real app.

The app keeps its own data in a separate folder and uses port 4150, so it never touches a gateway already running on the computer. WhatsApp, Telegram and email are switched off in it.

## For the Mac tester

Thank you for helping. This takes about 20 minutes, most of it waiting for downloads. You do not need an Apple developer account.

**You need:** a Mac (Apple Silicon or Intel), Git, and Node.js 22.12 or newer (Node 24 recommended; check with `node -v`, install from nodejs.org if needed). About 3 GB of free disk space.

**1. Get the code**

```bash
git clone https://github.com/dav3exe/job-gateway.git
cd job-gateway
git switch spike/h0-desktop
```

(If you already have the repository: `git fetch origin` then `git switch spike/h0-desktop`.)

**2. Install**

```bash
npm install
cd spike/h0-desktop
npm install
npm run setup
```

The first `npm install` is for the gateway itself, the second for the desktop test. `npm run setup` compiles the gateway into the test app.

**3. Quick check (no window)**

```bash
npm run check
```

It runs every check, saves a report and quits. The last line printed starts with `H0-REPORT`. Copy that whole line and send it to Tolu.

**4. See the window and the menu bar icon**

```bash
npm start
```

A window lists each check with OK or FAILED. A green square appears in the menu bar. Please check, and note what happens:

- Closing the window: does the app keep running, with the icon still in the menu bar?
- Clicking the icon: does the menu show **Show**, **Open data folder** and **Quit**?
- **Quit**: does the icon disappear?

**5. Build and install the real app**

```bash
npm run dist
```

This makes a `.dmg` file in `spike/h0-desktop/release/`. Open it, drag the app into Applications, then open it from Applications. Because it is not signed, macOS may refuse the first time: if so, right-click the app, choose **Open**, then **Open** again. Tell Tolu whether you had to do that.

The window should say "All checks passed". Then click **Open data folder** and send Tolu the file `h0-report.json` from that folder (it is in `~/Library/Application Support/Job Gateway (H0 spike)/gateway/`). It holds no personal data, only test results.

**6. Safari test (5 minutes)**

This checks whether a website can talk to an app on your Mac, which the hosted dashboard will need.

1. In a terminal, from `spike/h0-desktop`, run `node browser-test/server.mjs` and leave it running.
2. In Safari, turn on the Develop menu if it is not there: Safari > Settings > Advanced > "Show features for web developers".
3. Open `https://example.com`, then Develop > Show JavaScript Console.
4. Paste this and press Enter:

   ```js
   fetch('http://127.0.0.1:4199/api/jobs', { headers: { Authorization: 'Bearer h0-browser-test-only' } }).then(r => r.text()).then(t => console.log('RESULT', t), e => console.log('ERROR', String(e)))
   ```

5. Send Tolu what it prints (a line starting `RESULT` or `ERROR`), and say whether Safari showed any pop-up asking for permission, and what it said. Also send the lines the terminal printed.

Stop the server with Ctrl+C when done. The same test can be run in Chrome and Firefox on the Mac if they are installed.

**7. Clean up (optional)**

Delete the app from Applications, and the folder `~/Library/Application Support/Job Gateway (H0 spike)`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run setup` | Compiles the gateway from the repository's `src/` into `app/` (does not touch the repository's own `dist/`) |
| `npm start` | Opens the app from source, with its window and tray or menu bar icon |
| `npm run check` | Runs all checks without a window, prints `H0-REPORT {...}`, saves `h0-report.json` and quits |
| `npm run dist` | Builds the installer: `.exe` on Windows, `.dmg` on macOS (unsigned) |

## Results so far (Windows, 12 Dec 2026)

Tolu's laptop, Windows 11, Intel i5-10300H, Electron 45.7.0 (Node 24.23.0).

| Check | From source | Installed app |
| --- | --- | --- |
| Database migrations (14) with `better-sqlite3` in Electron's main process | OK | OK |
| `better-sqlite3` 13.2.0 in a utility process | OK | OK |
| `sharp` | OK | OK |
| `onnxruntime-node` | OK | OK |
| `sherpa-onnx-node` 2.0.4 | OK | OK |
| Gateway starts in a utility process and answers `/api/health` | OK, about 2 s (24 s on a cold first start) | OK, 24 s on first start |
| Job stored through the API and read back | OK | OK |

Findings:

- **`better-sqlite3` 12.11.1 (what the gateway uses today) does not compile for Electron 45:** its C++ calls V8 functions that Electron 45's newer V8 no longer has. **`better-sqlite3` 13.2.0 works** and needs no rebuild at all: it moved to Node-API and ships ready-built files for Windows, macOS (Intel and Apple Silicon) and Linux. Prisma's adapter (`@prisma/adapter-better-sqlite3` 7.10.1) asks for `^12.6.0`, so the spike forces 13.2.0 with an npm `overrides` entry, and Prisma works with it here. The real app needs that override, or a Prisma release that allows 13.
- Prisma's CLI is not in the app: the main process applies the migration SQL files itself and records them in `_desktop_migrations`.
- **Size:** the installer is 319 MB and the installed folder 1.1 GB; installing took about 2.5 minutes. To shrink it: turn on asar, drop other platforms' prebuilt files and development files, and leave the speech and search models out (downloaded on first use, as planned).
- First start is slow (24 s before the API answers), later starts take about 2 s. Probably Windows scanning the new files; check again with asar on.
- The installer is unsigned, so Windows SmartScreen will warn on other computers.
- Build tools only (not in the app): `npm audit` flags `tar`, `glob` and `minimatch` in electron-builder's and @electron/rebuild's dependencies. The app's own dependencies audit clean.
