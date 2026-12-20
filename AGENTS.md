# Agents: where to start

This project is a local job gateway: it reads chosen WhatsApp and Telegram chats, website sources and job alert emails (from the inboxes the owner adds on the dashboard's Sources page; agents never see or change them), and serves one jobs list to AI agents over a REST API and an MCP server.

- **Using the gateway** (an agent that works through jobs, records opportunities or tidies dictations for its owner): read [`docs/agent-guide.md`](docs/agent-guide.md). It covers connecting (MCP or HTTP), the owner's instructions, every tool and endpoint, events and the rules. A running gateway serves the same guide at `GET /api/guide`, and the MCP server as the tool `get_guide`.
- **Setting it up** (on a computer where it is not installed yet, or has stopped working; or when the owner asks you to connect and nothing answers): read [`docs/setup-guide.md`](docs/setup-guide.md). You run the commands, hand the owner the steps only they can do (their phone, passwords and choices), connect, then carry on with the agent guide.
- **Changing this code:** read [`README.md`](README.md), then [`PLAN.md`](PLAN.md), and on the owner's computer the local `HANDOFF.md` (latest state and what is next; it is not in the repository). The dashboard has its own notes in [`dashboard/AGENTS.md`](dashboard/AGENTS.md). Follow the rules below while you do.

## Rules for any agent changing this code

These hold for every coding agent and tool working in this repository, whichever model runs it.

### Branches, commits and pull requests

- `dev` is the integration branch and `main` is the stable release. Cut every branch from `origin/dev` and open every pull request into `dev` (`gh pr create --base dev`). Never commit or push straight to `dev` or `main`.
- Never merge with `--admin` or any other way past the branch rules. A pull request merges only when CI is green, and only when the owner asks for it to be merged.
- Commits are made in the owner's name, with the git identity this repository is already set up with. Do not change `user.name` or `user.email`, and do not add `Co-Authored-By` lines, "Generated with" lines or any other AI attribution to commits or pull request text.
- Keep commits small, with messages that say what changed and why.
- Before opening a pull request, run the type check, lint, tests and build that apply to what you changed, and say in the pull request what you ran and what it showed.

### The owner's live gateway

- The owner's installed desktop app is the live gateway: it serves `127.0.0.1:4100` and keeps its data in the system's app data folder (`%APPDATA%\Job Gateway` on Windows). Never start, restart or stop it, never run the repository's own gateway beside it, and never read or write its data folder or the repository's `data/` folder.
- `npm run servers:stop` stops ports 4100 and 4200, which includes the live gateway: do not run it while the desktop app is open.
- To test with a gateway connected, use a throwaway one: `npm run gateway:test` (port 4198, its own empty database) and `npm run gateway:test:seed` for test jobs, as described in [`CONTRIBUTING.md`](CONTRIBUTING.md) under "Testing and debugging beside your real gateway". Never turn WhatsApp or Telegram on in a test gateway, and stop it by its own process id.
- New gateway features reach the owner only through a desktop release. Do not tag a release, merge `dev` into `main` or touch signing keys unless the owner asks.

### Public repository, private details

- This repository is public. Never put the owner's own data in commits, docs, code comments, test fixtures or pull request text: which job sites, chats or inboxes they watch, job counts, sweep results, names, phone numbers or messages. Write such things generically. Specifics go only in the local, git-ignored `HANDOFF.md`.
- Check a change for such details before you commit it. Editing them out afterwards still leaves them in the history.
- The code is all rights reserved. Do not add a `LICENSE` file, a `license` field in `package.json`, or suggest an open source licence.

### Secrets and environment variables

- Never print, paste or commit the contents of `.env` or any key, token, session or password file. Show `.env.example` instead.
- When a change needs a new environment variable, add the key to `.env` and `.env.example` with a comment above it saying what it is, where to get it and its format. Leave secret values empty for the owner to fill in.

### Dependencies

- Before adding or updating any package, check the exact name (no look-alikes), its repository and maintainers, whether it is deprecated or archived, recent ownership changes, `npm audit` findings and its install scripts (`npm view <pkg> version repository.url maintainers time.modified deprecated`). Pin exact versions and keep the lockfile.
- Ask the owner first before adding anything that touches account sessions or credentials (WhatsApp, Telegram, email).

### Dashboard work

- Controls come from shadcn/ui on Radix, never hand-built.
- Every page you change must work at phone, tablet, laptop and wide widths (390, 768, 1024, 1280 and 1920 px): no sideways page scroll, nothing cut off or off screen.
