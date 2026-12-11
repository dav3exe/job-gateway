# Plan: agent onboarding on a new computer

Status: done. All seven PRs (#44 to #47, #49 to #51) were merged into `dev` on 11 Dec 2026. This file stays as the record of what was missing and how it was fixed.

## Goal

An AI agent that starts with a fresh context, on someone else's computer, works out on its own what to do. It installs and sets up the gateway, guides the person through the steps only they can do, connects, and then stays in the loop for as long as its session is open.

## What was missing (review of 11 Dec 2026)

Once the gateway is set up and running, the onboarding is good: `docs/agent-guide.md`, the MCP server's instructions, the coverage test and the `agent:wait` watcher. Before that point, and around it, these were missing:

1. **No setup path for agents.** `AGENTS.md` routes agents only to "using" or "changing the code". The guide assumes the gateway already runs. `npm run setup` (`scripts/setup.ts`) exists but no doc mentions it. Nothing gives the whole order of steps.
2. **The MCP server crashes before setup.** `src/mcp/server.ts` parses `API_KEY` at startup, so with no `.env` the client only shows a failed server, and `get_guide` is unreachable too.
3. **No hand-offs, and no progress the agent can see.** The person must set the dashboard password (an interactive prompt inside `npm run setup`), scan the WhatsApp QR code, run `telegram:login`, create app passwords and write instructions. Nothing tells the agent to stop and hand those over. `GET /api/onboarding` is owner-only, so the agent cannot follow the checklist.
4. **WhatsApp is required in practice.** The README calls it optional, but `src/server.ts` always starts Baileys and the setup checklist marks WhatsApp as required.
5. **Windows only, and no way to keep it running.** The README describes a scheduled task that nothing creates. macOS and Linux have no way to keep the gateway running, so on a new computer it stops when its terminal closes.
6. **Gaps in the loop.** "Start the watcher" is not one of the numbered steps in the MCP server's instructions. Nothing says what to do when the watcher reports the gateway is down, or when to tell the person something in chat. The guide and the dashboard disagree on which folder the agent runs in.
7. **Smaller.** The README's "Live events" lists only 2 of 6 events. `engines` says Node 20, but the scripts use newer Node features.

## The pull requests

All go into `dev` (see `CONTRIBUTING.md`). PR 1 creates `docs/setup-guide.md`, and PRs 2 to 6 each add to it, so their branches start from PR 1's branch and contain its commits. Their base is `dev` anyway, so CI and review run on them. Until PR 1 is merged, their diffs also show PR 1's changes. PRs 2 to 6 do not depend on each other.

**Keeping them up to date without force-pushing.** When PR 1's branch changes, fetch it by name, so it arrives even in a clone of one branch: `git fetch origin +docs/agent-setup-guide:refs/remotes/origin/docs/agent-setup-guide`. Then merge it into each of PRs 2 to 6 with `git merge origin/docs/agent-setup-guide`. Once PR 1 is merged into `dev`, merge `dev` into each of them instead: `git fetch origin +dev:refs/remotes/origin/dev`, then `git merge origin/dev`. After a squash merge, `docs/setup-guide.md` (and other files PR 1 changed) can conflict where the branch added to them. Resolve it by keeping `dev`'s text plus the branch's own additions, then `git add` the file and `git commit`. Then run the checks and push normally.

(Rebasing instead would need a force-push. Only do that if the owner asks for it: after a squash merge, use `git rebase --onto origin/dev <PR 1's last commit> <branch>`, not a plain `git rebase origin/dev`, which replays PR 1's original commits and stops on a conflict in the setup guide.)

**Merging is the owner's call.** Sessions get the PRs to pass every check and answer every review comment, and do not merge them.

| # | Branch | What | Status |
| --- | --- | --- | --- |
| 0 | `claude/pensive-archimedes-cm9neb` | This plan | #44 merged |
| 1 | `docs/agent-setup-guide` | `docs/setup-guide.md`, the agent-facing setup runbook: prerequisites, steps in order, who does each step (agent or person) and what to tell the person, then connecting and the loop. Also: a third route in `AGENTS.md`; the README's Setup section uses `npm run setup`; the README's events table is completed; the agent guide and MCP instructions make "start the watcher" a numbered step and say what to do on an outage and when to report to the person in chat; the folder wording is made consistent. | #45 merged |
| 2 | `fix/mcp-before-setup` | The MCP server starts without `.env` or keys. `get_guide` and a new `get_setup_guide` work. Every other tool answers "setup is not done" and names the next step. The setup guide is also served at `GET /api/setup-guide`. Tests. | #46 merged |
| 3 | `feature/agent-setup-status` | The agent key may read `GET /api/onboarding` (step states, no secrets), and `gateway_status` includes it as `setup`, so the agent can see what the person still has to do. Guide and tests. | #47 merged |
| 4 | `feature/whatsapp-optional` | `WHATSAPP_ENABLED` (default `true`, so nothing changes for existing installs). When it is `false`, Baileys is not started, health reports WhatsApp as `off`, the setup checklist marks WhatsApp as optional and "Off", and the dashboard shows it as off. Tests. | #49 merged |
| 5 | `feature/keep-running` | `npm run autostart:install` and `autostart:remove`: a Windows scheduled task (the one the README described), a macOS LaunchAgent, and a Linux systemd user unit. Includes `scripts/run-gateway.sh`, the macOS and Linux version of the restart loop, which stops for good on exit code 3. `servers:stop` works outside Windows. README section. | #51 merged |
| 6 | `fix/setup-prerequisites` | `engines` raised to the real minimum Node version. `npm run setup` checks the Node version first. With no terminal for the person to type in (an agent's shell), it skips the password prompt and says to hand it to the person. It also offers `models:download`. Tests. | #50 merged |

## Taking over

- Read this file, then fetch the branches above by name (`git fetch origin +<branch>:refs/remotes/origin/<branch>; the `+` also takes a branch that was rewritten`) and look at them. A row whose PR exists but is not ticked here may be half-done: read its commits.
- Each PR description lists what was tested and what was not (Windows and macOS could not be run in the cloud session that wrote these).
- Run the checks in `CONTRIBUTING.md` before pushing. When a PR is opened or merged, update its row here.
