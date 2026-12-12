# Setup guide: getting the job gateway working on a computer

For any AI agent asked to set up the job gateway, connect to it, or find out why it stopped working, on a computer where you have never seen it before. You do the commands. The person you work for does anything that needs their phone, their passwords, their accounts or their choices. Go through the steps in order. Check each one before doing it, because it may be done already, and running a step again is safe.

Once the gateway runs and you are connected, [`agent-guide.md`](agent-guide.md) covers the daily work. A running gateway serves both guides at `GET /api/guide` and `GET /api/setup-guide`, and the MCP server through `get_guide` and `get_setup_guide`. The MCP server answers those two even before setup; its other tools then say the gateway is not set up yet.

## How to work with the person

- **Say what is happening, in plain words.** Before a step that takes a while (installing, downloading models), say so. After each step, say what is done and what comes next.
- **Hand over what only they can do, one step at a time.** Say exactly what to do, where, and what they will see when it worked. Then wait for them to say it is done, and check it yourself (each step below says how).
- **Secrets never pass through the chat.** Never ask the person to paste a password, an app password, a Telegram code or a key to you, and never print a value from `.env` or `dashboard/.env.local`. They type secrets into their own terminal or into the dashboard. If you need a key in a command, read it from `.env` into a variable (step 6 shows how).
- **Ask before changing anything outside the project folder**, for example their agent app's MCP settings or a task that starts the gateway at logon.
- **Never create accounts, accept terms or solve CAPTCHAs** for them.

## Commands on Windows

In PowerShell, write `npm.cmd` wherever this guide says `npm`. PowerShell's default policy blocks `npm.ps1` ("running scripts is disabled on this system"), and `npm.cmd` runs the same thing without changing any policy. In Command Prompt, macOS and Linux, plain `npm` works.

## 0. Find out where things stand

Run these from the project folder (the one with this project's `package.json`, whose `name` is the gateway's), and start at the first step that is not done:

| Check | Done when | Otherwise |
| --- | --- | --- |
| `node -v` | `v22.12` or newer | Step 1 |
| `node_modules/` and `dashboard/node_modules/` exist | both there | Step 2 |
| `.env` exists, and `dist/server.js` exists | both there | Step 2, but first read "If `.env` is missing" below |
| The keys are set: the key check below says `Keys set` | it does | "Repairing the keys" below |
| `dashboard/.env.local` has a line starting `DASHBOARD_PASSWORD_HASH_B64=` with a value | it does (check only that the line has a value; never print it) | Step 2 |
| The gateway address (below) + `/api/health` answers | any HTTP answer, even `401`, means the gateway is running | Step 4 |
| `http://127.0.0.1:4200` answers | the dashboard's sign-in page | Step 4 |
| `job-gateway` is in your app's MCP server list (in Claude Code, `claude mcp list`) | listed, and its tools such as `gateway_status` are in your session | Step 6 |

These commands read the settings the way `npm start` does: `.env`, except that a variable already set in your shell wins. They print no secret, and work the same in bash and PowerShell. The key check names any key that is missing or not valid (`AUTH_ENCRYPTION_KEY` must be 32 bytes in base64, the other two at least 32 characters):

```
node --env-file-if-exists=.env -e "const e=process.env;const bad=['API_KEY','AGENT_API_KEY'].filter(k=>(e[k]||'').length<32);if(Buffer.from(e.AUTH_ENCRYPTION_KEY||'','base64').length!==32)bad.unshift('AUTH_ENCRYPTION_KEY');console.log(bad.length?'Missing or not valid: '+bad.join(', '):'Keys set')"
```

The gateway address, from `HOST` and `PORT` (default `http://127.0.0.1:4100`):

```
node --env-file-if-exists=.env -e "const e=process.env;const h=e.HOST||'127.0.0.1';process.stdout.write('http://'+(h==='0.0.0.0'?'127.0.0.1':h.includes(':')?'['+h+']':h)+':'+(e.PORT||'4100'))"
```

**Repairing the keys.** `npm run setup` fills every key whose line in `.env` is empty (`API_KEY=`) and keeps any key that has a value, so it cannot fix a key that is set but not valid, or one with no line at all. Work through these in order, since running setup with an empty `AUTH_ENCRYPTION_KEY` line makes a new encryption key:

1. Check whether your shell sets any of these settings. A variable set in the shell, even to an empty value, wins over `.env`. This prints only the names, never a value:

   ```
   node -e "const s=['AUTH_ENCRYPTION_KEY','API_KEY','AGENT_API_KEY','HOST','PORT','DATABASE_URL'].filter(k=>k in process.env);console.log(s.length?'Set in this shell: '+s.join(', '):'None set in this shell')"
   ```

   Unset each one it names (`unset NAME` in bash, `Remove-Item Env:NAME` in PowerShell), unless the person set it on purpose, then run the key check again.
2. `AUTH_ENCRYPTION_KEY` first, and only if the key check named it: a valid encryption key stays as it is, even when another key needs repair. If the database (`data/gateway.db`, or the file `DATABASE_URL` names) does not exist yet, make its line just `AUTH_ENCRYPTION_KEY=`, adding the line if there is none. If the database exists, do not run setup or replace the key yourself: the saved WhatsApp and Telegram links and the alert inbox app passwords are encrypted with it. Ask the person for the original value (a backup of `.env`) and put it on that line. Only if there is none, and the person agrees to link again, make the line `AUTH_ENCRYPTION_KEY=`; after setup, do "Starting the links over" below.
3. `API_KEY` and `AGENT_API_KEY`, each only if the key check named it: make its line just `API_KEY=` (or `AGENT_API_KEY=`), adding the line if there is none.
4. Run `npm run setup` once the encryption key line holds a value (the valid one it had, or the original from the person) or the person agreed to a new one. A new `API_KEY` also has to reach the dashboard: in `dashboard/.env.local`, delete only the `GATEWAY_API_KEY=` line, run `npm run setup-env` in the dashboard folder (it copies the new key and keeps the password), and restart the dashboard. A new `AGENT_API_KEY` needs your MCP server restarted (a new session, or reconnect it).

Restart the gateway after any change to `.env` (step 4).

**If `.env` is missing but the gateway was set up before** (`data/gateway.db` exists): stop and ask the person to restore `.env` from a backup first. Setup would make new keys, and the saved links and inbox passwords would be lost, since they are encrypted with the old `AUTH_ENCRYPTION_KEY`. The dashboard would also keep the old `API_KEY` and get `401`. If there is no backup and the person agrees to start those over, run setup. Then, in `dashboard/.env.local`, delete only the `GATEWAY_API_KEY=` line, run `npm run setup-env` in the dashboard folder (it copies the new key and keeps the password), and restart the dashboard if it is running, since it reads its key only when it starts. Then do "Starting the links over".

**Starting the links over** (only after a new `AUTH_ENCRYPTION_KEY`). The gateway cannot read the old WhatsApp link with a new key and stops at start, so neither a restart nor **Link WhatsApp** shows a QR code. With the person's agreement, stop the gateway (close its terminal; with autostart on, `npm run autostart:remove`), then run this in the project folder. It copies the database first, then removes only the saved links (the `AuthState` table: WhatsApp and Telegram); jobs, messages and settings stay:

```
node --env-file-if-exists=.env -e "const fs=require('fs');const f=(process.env.DATABASE_URL||'file:./data/gateway.db').replace(/^file:/,'').split('?')[0];const b=f+'.before-reset-'+Date.now();fs.copyFileSync(f,b);const db=new (require('better-sqlite3'))(f);console.log('Removed '+db.prepare('DELETE FROM AuthState').run().changes+' saved link entries from '+f+'. Copy kept at '+b)"
```

It resets the database the gateway uses (`DATABASE_URL`, read as `npm start` reads it; `data/gateway.db` by default). Then start the gateway (by hand, since a new QR code has to be scanned; install autostart again afterwards if it was on): WhatsApp shows a new QR code (step 5), Telegram needs `npm run telegram:login` again, and the person enters each alert inbox's app password again on the dashboard's Sources page.

## 1. Prerequisites (the person)

- **Node.js 22.12 or newer.** The LTS version from https://nodejs.org is best. Installing it needs the person, since it needs admin rights on most computers. Open a new terminal afterwards so `node` is found.
- **Git**, if the project is not already on the computer.
- Install problems with `better-sqlite3` (errors that mention `node-gyp` or a compiler) mean no prebuilt copy fits this computer, and it needs build tools. The person installs them: on Windows, "Visual Studio Build Tools" with "Desktop development with C++"; on macOS, `xcode-select --install`; on Linux, `build-essential` and `python3`.

## 2. Install and set up (you, then the person for the password)

```
npm install
npm run setup
```

`npm run setup` does it all, and is safe to run again:

1. It creates `.env` from `.env.example` and generates the secret keys (`AUTH_ENCRYPTION_KEY`, `API_KEY`, `AGENT_API_KEY`), never showing them.
2. It creates the database and builds the gateway (`dist/`).
3. It installs the dashboard and writes `dashboard/.env.local`.
4. It asks the person to choose the dashboard password.

`npm run setup` first checks the Node.js version and stops with what to install if it is too old. At the end it says whether the local models are missing (below).

**The password is the person's.** It is typed with hidden characters, so it needs a real terminal. Run from a shell with no terminal (most agents' shells), setup does everything else, skips the password and says so. Then hand it over:

> Open a terminal in the project's `dashboard` folder and run `npm run set-password` (`npm.cmd run set-password` in PowerShell). Choose a password of at least 10 characters and type it twice. This is the password you will sign in to the dashboard with. Tell me when it says it is saved.

Check: `dashboard/.env.local` now has a value for `DASHBOARD_PASSWORD_HASH_B64`.

**Local models (optional, recommended).** Voice note transcription, dictation and search by meaning use local models, about 790 MB, downloaded once from Hugging Face (transcription needs about 2 GB of free memory while it runs):

```
npm run models:download
```

Without them the gateway still runs, but those two features answer `FEATURE_UNAVAILABLE`.

## 3. Choose the sources (ask the person)

Ask the person where their jobs come from, and set up only those:

| Source | What it needs | Who |
| --- | --- | --- |
| **WhatsApp groups** | Linking their WhatsApp as a linked device (a QR code, in step 5). Optional: in `.env`, `TARGET_GROUP_NAME` is part of a job group's name, so that group is watched as soon as it is seen. **Not wanted?** Set `WHATSAPP_ENABLED=false` in `.env`: no QR code is asked for, and the checklist marks WhatsApp (and, with Telegram off too, choosing chats) as optional. | Person scans; you can set `TARGET_GROUP_NAME` and `WHATSAPP_ENABLED` once they tell you |
| **Telegram groups and channels** | An API id and hash from https://my.telegram.org ("API development tools"), in `.env` as `TELEGRAM_API_ID` and `TELEGRAM_API_HASH`. Then, with the gateway stopped, `npm run telegram:login` in their own terminal (a QR code to scan from Telegram on the phone, then their two-step password if they have one). Then `TELEGRAM_ENABLED=true` in `.env`. | Person: the account, the keys (they paste them into `.env` themselves) and the login. You: `TELEGRAM_ENABLED`. |
| **Job alert emails** (LinkedIn, Indeed, The HR Hub) | An inbox the alerts arrive in, with an app password (for Gmail: 2-Step Verification on, then https://myaccount.google.com/apppasswords). Added on the dashboard in step 5. Outlook.com and Hotmail cannot be added. | Person |
| **Job websites** | The sites to search and what to look for there. You can add them with `add_source` once connected, or the person adds them on the dashboard. | Either |

The dashboard's setup checklist counts **Link WhatsApp** as required while WhatsApp is on, and **Choose chats to watch** while WhatsApp or Telegram is on. For someone who only uses alert emails or job sites, set `WHATSAPP_ENABLED=false` (and leave Telegram off), and both become optional.

Changes to `.env` take effect only when the gateway starts. If it is already running, ask the person to restart it after you change a setting, or restart it yourself if you started it (step 4).

Tell the person that WhatsApp is read through an unofficial library, which carries some risk of the number being restricted. A second number is safest. The gateway only reads: it never sends a message and never applies to anything.

## 4. Start the gateway and the dashboard

The gateway must keep running for jobs to arrive. Only **one copy** may run: two copies fight over the WhatsApp link, and one stops with "Another instance connected". Check step 0's health check before starting one.

Ask the person to run each one in a terminal of its own that they keep open:

> Open a terminal in the project folder and run `npm start`. Leave that window open: closing it stops the gateway.
>
> Open a second terminal in the project's `dashboard` folder and run `npm run build`, then `npm start`. Leave it open too.

You can start them yourself as background commands instead, but they stop when your session ends, so say so.

**Keeping the gateway running without a window** (recommended once setup works): ask the person first, since it starts a program whenever they log in, then stop any gateway that is running and run `npm run autostart:install`. On Windows it registers a scheduled task, on macOS a LaunchAgent, and on Linux a systemd user service. Each starts the gateway when they log in and restarts it after a crash. `npm run autostart:status` checks it; `npm run autostart:remove` undoes it. On Linux without a systemd user session (containers, WSL) it cannot be installed: keep the terminal.

Check: `/api/health` answers, and http://127.0.0.1:4200 shows the sign-in page. Ask the person to open it and sign in with their password.

## 5. The setup checklist on the dashboard (mostly the person)

The dashboard's Gateway page starts with **Set up your gateway**: a checklist with the real state of each step. Go through it with the person:

| Step | What to do | Who |
| --- | --- | --- |
| Link WhatsApp | On the checklist, press **Link WhatsApp**. On the phone: WhatsApp > Settings > Linked devices > Link a device, then scan the code. | Person |
| Choose chats to watch | On the Sources page, press "Watch for jobs" on each job group or channel. You can help them find candidates: `GET /api/chats?suggested=true` (your key) lists unwatched chats whose names mention jobs, hiring, careers and similar. Read out the names; they choose. Watching starts from that moment. A quiet group shows as waiting until its next message. | Person chooses, you can suggest |
| Add an alert email inbox (optional) | On the Sources page, "Add an alert email inbox": the address, the app password and the alert senders (already filled in). | Person |
| Add a job site (optional) | Paste a site on the Sources page with what to look for, or tell you and you add it with `add_source`. | Either |
| Tell your agent what you want | On the Gateway page, write **General**: the roles they want, what to avoid, how you should work, and whether you may send applications yourself or draft them for approval ("I approve first" is the default). They can type it or press Speak. You can talk it through with them in the chat, but only they can save it: you cannot write instructions. | Person |
| Start your agent | You: step 7 (the watcher). The step turns done once you are listening. | You |

You can read the same checklist: `gateway_status` has it as `setup` (HTTP `GET /api/onboarding`). Each step has a `state`: `done`, `needs_you` (the person's turn), `waiting` (on something outside, such as a quiet group's first message or you starting the watcher) or `optional`. Use it to say what is left and to check each hand-off. `quietChats` names watched chats with no message yet: tell the person they start once a new message arrives there. Setup is `complete` when the required steps are done and a first job has arrived.

## 6. Connect to the gateway

**MCP (preferred).** Look for `job-gateway` in your app's MCP server list. If it is missing, ask the person before adding it, since it changes their app's settings. Then register it with the absolute path to the project folder (`dist/` must exist; it is built in step 2). If you registered it before setup, restart it now (a new session, or reconnect it), since it reads the keys only when it starts:

```
claude mcp add --scope user job-gateway -- node "<path to the project>/dist/mcp/server.js"
```

That is Claude Code's command. Other apps take the same `node <path>/dist/mcp/server.js` in their MCP settings. The server reads the agent key from the project's `.env` by itself.

Most apps load an MCP server's tools only when a session starts. After registering, tell the person:

> I've added the gateway's tools. They load in a new session: start a new session in this project folder and say "connect to the job gateway". It will pick up from here.

**HTTP, meanwhile or instead.** No registration is needed. Read the agent key into a variable without printing it. Node reads `.env` the way `npm start` does, so quoted values work and a value set in your shell wins, as it does for a gateway started from this shell. If the key is missing or too short, the command says so and the request is not sent: see "Repairing the keys" in step 0. Do not use `API_KEY` instead: that is the owner's key, with owner-only rights.

```bash
KEY=$(node --env-file-if-exists=.env -e "const k=process.env.AGENT_API_KEY||'';if(k.length>=32){process.stdout.write(k)}else{console.error('AGENT_API_KEY is missing or too short: see Repairing the keys in docs/setup-guide.md.');process.exit(1)}") &&
BASE=$(node --env-file-if-exists=.env -e "const e=process.env;const h=e.HOST||'127.0.0.1';process.stdout.write('http://'+(h==='0.0.0.0'?'127.0.0.1':h.includes(':')?'['+h+']':h)+':'+(e.PORT||'4100'))") &&
curl -sf -H "Authorization: Bearer $KEY" "$BASE/api/health"
```

```powershell
$key = node --env-file-if-exists=.env -e "const k=process.env.AGENT_API_KEY||'';if(k.length>=32){process.stdout.write(k)}else{console.error('AGENT_API_KEY is missing or too short: see Repairing the keys in docs/setup-guide.md.');process.exit(1)}"
if ($LASTEXITCODE -eq 0) {
  $base = node --env-file-if-exists=.env -e "const e=process.env;const h=e.HOST||'127.0.0.1';process.stdout.write('http://'+(h==='0.0.0.0'?'127.0.0.1':h.includes(':')?'['+h+']':h)+':'+(e.PORT||'4100'))"
  Invoke-RestMethod -Headers @{ Authorization = "Bearer $key" } "$base/api/health"
}
```

## 7. Stay in the loop

Now follow [`agent-guide.md`](agent-guide.md): "At the start of every run", then "Listening for events" and "Keeping the owner informed". In short:

1. Read the instructions (`get_instructions`) and the status (`gateway_status`).
2. Start the watcher, `npm run agent:wait`, in the project folder **as a background command that wakes you when it exits**. Never run it under a tool with a time limit. Each time it exits, handle what it printed and start it again.
3. Work through what is waiting, and tell the person what needs them.

The loop lasts as long as your session. When the session ends, nothing listens, and the dashboard shows "No agent listening". Before you stop, tell the person:

> To keep me working on your jobs, leave this session open. To start again later, open your agent in this project folder and say "connect to the job gateway".

## When something is wrong

| What you see | What it means | What to do |
| --- | --- | --- |
| A call cannot connect, or the watcher prints `gateway not reachable` | The gateway is not running | Tell the person, and ask them to start it (step 4). With autostart, `npm run autostart:status` says whether it is set up, and the end of `data/logs/gateway.log` says why it stopped. Start the watcher again. When the gateway is back, the watcher prints `gateway back` with any jobs waiting as "new", and exits to wake you. If the gateway was already back when you started the watcher, it prints no such line: catch up straight away. Either way, catch up (`list_jobs` with status `new`, `list_dictations`, and the drafts) and tell the person it is running again. |
| The gateway stops with "Another instance connected" | Two copies are running | Keep one. Without autostart, `npm run servers:stop` stops every copy; then start one (step 4). With autostart on, run `npm run autostart:remove`, then `npm run servers:stop`, then `npm run autostart:install`, and check that `npm run autostart:status` reports it running. (A supervisor that stopped for good, such as after "Another instance connected", does not come back by itself.) |
| The gateway says "Logged out" and stops | The WhatsApp link was removed on the phone | The person starts the gateway again and scans a new code (step 5). |
| `401 UNAUTHORIZED` | The keys in `.env` changed after your MCP server started | Restart the session, or reconnect the MCP server. |
| `403 FORBIDDEN` | An owner-only action | The person does it on the dashboard. |
| `503 FEATURE_UNAVAILABLE` | Voice note transcription or search by meaning is off (`TRANSCRIPTION_ENABLED` or `SEMANTIC_SEARCH_ENABLED` is `false` in `.env`), or its local model is missing | Read the error message and check that setting. If it is `false`, the owner turned it off: ask before turning it on. If it is on, run `npm run models:download`. Either way, restart the gateway afterwards. |
| Tools named in the agent guide are missing | The session started before they existed | Start a new session. |
| "running scripts is disabled on this system" | PowerShell blocked `npm.ps1` | Use `npm.cmd`. |
| An alert inbox fails (`emailAlerts.failing` in `/api/health`) | A wrong app password, or IMAP turned off | The person checks it on the Sources page (Edit). |
