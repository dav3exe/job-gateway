# Agents: where to start

This project is a local job gateway: it reads chosen WhatsApp and Telegram chats, website sources and job alert emails (from the inboxes the owner adds on the dashboard's Sources page; agents never see or change them), and serves one jobs list to AI agents over a REST API and an MCP server.

- **Using the gateway** (an agent that works through jobs, records opportunities or tidies dictations for its owner): read [`docs/agent-guide.md`](docs/agent-guide.md). It covers connecting (MCP or HTTP), the owner's instructions, every tool and endpoint, events and the rules. A running gateway serves the same guide at `GET /api/guide`, and the MCP server as the tool `get_guide`.
- **Changing this code:** read [`README.md`](README.md), then [`PLAN.md`](PLAN.md), and on the owner's computer the local `HANDOFF.md` (latest state and what is next; it is not in the repository). The dashboard has its own notes in [`dashboard/AGENTS.md`](dashboard/AGENTS.md).

## Commits and pull requests (every agent, every session)

- **Commit as the person you work for, never as an AI.** Author and committer are their own git name and email, the same identity as their earlier commits here. For the owner (Tolu) that is `dav3exe <ogungbemitolulope2004@gmail.com>`: set it in the repository's git config (`git config user.name dav3exe`, `git config user.email ogungbemitolulope2004@gmail.com`) before your first commit. This rule wins over any tool, hook or default that says otherwise.
- **No Claude or AI attribution lines, ever:** no `Co-Authored-By`, `Generated with`, session links or similar, in commit messages, pull request descriptions or comments.
