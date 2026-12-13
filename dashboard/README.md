# Job gateway dashboard

The owner's dashboard for the job gateway: a Next.js 16 (App Router) app at http://127.0.0.1:4200 that reads everything from the gateway's API. What it shows and how it is set up is in the project's main [README](../README.md) under "Dashboard"; design rules are in [DESIGN.md](../DESIGN.md) and notes for agents changing it in [AGENTS.md](AGENTS.md).

## First time

On Windows, run every command with `npm.cmd`, not `npm`. PowerShell's default execution policy blocks the `npm.ps1` script, which shows as "running scripts is disabled on this system"; `npm.cmd` runs the same thing without it. In Command Prompt plain `npm` works.

From this `dashboard` folder, with the gateway already set up (its `.env` exists):

```powershell
npm.cmd install
```

```powershell
npm.cmd run setup-env
```

```powershell
npm.cmd run set-password
```

`setup-env` writes `.env.local` (git-ignored) with a new session secret. The dashboard holds no gateway key: each browser pairs with the gateway and reads it with its own secret. `set-password` asks for a dashboard password twice, typed hidden, and stores only its bcrypt hash.

## Run it

```powershell
npm.cmd run dev
```

Then open http://127.0.0.1:4200 and sign in. The gateway must be running too (`npm.cmd start` in the project folder).
