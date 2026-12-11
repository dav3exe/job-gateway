# Agents: where to start

This project is a local job gateway: it reads chosen WhatsApp and Telegram chats, website sources and job alert emails (from the inboxes the owner adds on the dashboard's Sources page; agents never see or change them), and serves one jobs list to AI agents over a REST API and an MCP server.

- **Using the gateway** (an agent that works through jobs, records opportunities or tidies dictations for its owner): read [`docs/agent-guide.md`](docs/agent-guide.md). It covers connecting (MCP or HTTP), the owner's instructions, every tool and endpoint, events and the rules. A running gateway serves the same guide at `GET /api/guide`, and the MCP server as the tool `get_guide`.
- **Setting it up** (on a computer where it is not installed yet, or has stopped working; or when the owner asks you to connect and nothing answers): read [`docs/setup-guide.md`](docs/setup-guide.md). You run the commands, hand the owner the steps only they can do (their phone, passwords and choices), connect, then carry on with the agent guide.
- **Changing this code:** read [`README.md`](README.md), then [`PLAN.md`](PLAN.md), and on the owner's computer the local `HANDOFF.md` (latest state and what is next; it is not in the repository). The dashboard has its own notes in [`dashboard/AGENTS.md`](dashboard/AGENTS.md).
