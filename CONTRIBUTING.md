# Contributing to the job gateway

Thank you for helping build this. Read this file in full before your first change. It is short on purpose, and every rule in it is enforced at review.

## The three rules that are never bent

1. **Only push to `dev`, through a pull request.** Never push to `main`, never open a pull request into `main`, and never force-push a shared branch. `main` is the stable release and only the project owner merges `dev` into it.
2. **Nothing alien.** Every page, component and control you add must look and behave like it already belongs to this dashboard: the same design system, the same components, the same words. A screen that looks like it came from another product will not be merged, however well it works.
3. **No broken code, no failing checks.** Everything you send must already work on your own machine, and every check below must pass before you open the pull request. No pull request is merged while any check fails.

## Before you start

- Read [`README.md`](README.md) (what the gateway does and how to run it), [`PRODUCT.md`](PRODUCT.md) (who it is for and its principles) and [`DESIGN.md`](DESIGN.md) (the design system). For dashboard work also read [`dashboard/AGENTS.md`](dashboard/AGENTS.md).
- If you use an AI coding agent, point it at [`AGENTS.md`](AGENTS.md) first. You are still responsible for every line it writes: read it, run it and check it as if you wrote it yourself.
- For anything bigger than a small fix, open an issue or ask in the team chat first, so two people do not build the same thing and the owner can agree the approach.

## Setting up

Follow "Setup" and "Dashboard" in the README. On Windows, run every command with `npm.cmd` instead of `npm`: PowerShell's default policy blocks `npm.ps1` ("running scripts is disabled on this system"). In Command Prompt, macOS and Linux plain `npm` works.

Use your own WhatsApp (a second number is best), your own Telegram keys, your own `.env` and your own data. Nothing from another person's machine is ever shared.

## How to contribute, step by step

Start every piece of work from the latest `dev`:

```powershell
git fetch origin
```

```powershell
git switch -c feature/short-description origin/dev
```

Name branches `feature/...`, `fix/...` or `docs/...`, in kebab-case. Make small commits with clear messages that say what changed and why, in plain words (for example "Show a site's last sweep time on the Gateway page"). Keep one pull request to one change.

Before you push, bring in anything new on `dev` and fix conflicts on your branch:

```powershell
git fetch origin
```

```powershell
git rebase origin/dev
```

Then push your branch and open a pull request **into `dev`**:

```powershell
git push -u origin feature/short-description
```

```powershell
gh pr create --base dev
```

`dev` is the default branch, so GitHub also suggests it when you open the pull request on the website. Check that the base says `dev` before you submit.

## Checks you must run before every pull request

Run all of them, read the whole output, and fix every error. "It worked on my machine" means every one of these passed on your machine.

In the project folder (the gateway):

```powershell
npm.cmd run typecheck
```

```powershell
npm.cmd run lint
```

```powershell
npm.cmd test
```

```powershell
npm.cmd run build
```

In `dashboard/`:

```powershell
npm.cmd run typecheck
```

```powershell
npm.cmd run lint
```

```powershell
npm.cmd run build
```

On a fresh clone, run the dashboard's `npm.cmd run build` before its `typecheck`: Next generates some route types (such as `RouteContext`) during the build, so the typecheck fails without them. CI runs them in that order.

Then try your change for real: start the gateway and the dashboard, use the feature the way a person would, and check the states around it (loading, empty, error, and what happens with a lot of data). Never weaken, skip or delete a test to make it pass; fix the cause.

## Testing and debugging beside your real gateway

Your real gateway holds your WhatsApp link, your chats and your jobs, and WhatsApp allows one live link per number. So never run a second copy of the gateway on its default port or its default data folder: it can corrupt or log out the real one. To test or debug, start a throwaway test gateway instead (agents and teammates included):

1. `npm run gateway:test` (add `-- --origin https://your-preview.vercel.app` to let a hosted dashboard pair with it; the default is the local dashboard at `http://127.0.0.1:4200`). It uses port 4198, makes its own empty database and test keys in a folder under your system's temp folder, and turns WhatsApp, Telegram, email, OCR, speech and meaning search off. It refuses ports 4100 and 4200 and any folder inside `data/`. Stop it with Ctrl+C. `npm run servers:stop` does not touch it (it only stops ports 4100 and 4200), so stop it by its own process.
2. Pair a browser with it from the dashboard's Gateway page. The pairing code is printed in the terminal where it runs.
3. `npm run gateway:test:seed` adds test jobs (website jobs with drafts in each state, chat jobs and email jobs) to that test gateway only. It refuses any folder that is not a test gateway's. Only the website jobs may ever be copied to the hosted site; the seed lets you check that.
4. Add `-- --fresh` to `npm run gateway:test` to start again from an empty database.

Real feeds are still read when you add a site it supports (one request), so add test sites sparingly. Before a hosted test, remove the test gateway from your account on the Gateway page ("Not using it any more").

## Design rules for anything you can see

The dashboard has one look, described in [`DESIGN.md`](DESIGN.md). Follow it exactly.

- **Use the existing pieces.** Every block of content is a module (hairline border, a bold head with the small red tab). Controls come from `dashboard/src/components/ui/` (Button, Input, Select, Dialog, Popover, Tooltip and so on). Do not write a new button, field or dialog by hand, and do not add another component library. If a component needs a new look, add a variant to it and describe it in `DESIGN.md`.
- **Reuse every component that already exists; never make a second version of it.** Before building anything, look in `dashboard/src/components/` and `dashboard/src/components/ui/`. If the dashboard already has it (the `Pager` for paging, `Module`, `StatusBadge`, `TimeAgo`, `SourceMultiSelect`, `CopyCommand`, `FormField`, the media dialog and so on), use that one, so the same thing never looks or behaves two ways on the site. If it does not quite fit, extend the existing component (a prop or a variant) instead of writing your own.
- **Colours, type and shapes come from the system only:** white ground, ink, the grays, and red only in the places `DESIGN.md` lists. Noto Sans JP at the listed sizes, tabular numbers for counts and times, square corners (2 px at most), no shadows, lucide line icons. No new colours, fonts, gradients, rounded cards or decorative effects.
- **Match the copy.** Plain, short sentences in the same voice as the rest of the dashboard. Status always says its word; colour is never the only signal.
- **Responsive and accessible.** Check every page you touch at 390, 768, 1024, 1280 and 1920 px wide: no sideways scrolling, nothing cut off or off screen. Everything works by keyboard, has a visible focus ring and a label a screen reader can read.
- **Put screenshots in the pull request** at every width listed under "Pull requests and review", so the reviewer can see it fits.

## Code rules

- TypeScript strict, no `any`. Files in kebab-case, components in PascalCase, hooks named `useSomething`.
- Gateway layers go routes, controllers, services, models. Keep routes and controllers thin; logic lives in services.
- Validate every request body, query and param with Zod. Errors use the shared error helper and the `{ message, code }` shape; success responses are `{ data: ... }`.
- Dashboard: server components by default, `"use client"` only where needed, and never import server-only code into a client component. Forms use React Hook Form with Zod and show errors next to each field.
- A new or changed endpoint is documented in the README route table and in [`docs/agent-guide.md`](docs/agent-guide.md) (a test checks the guide lists every route). A new MCP tool or event is documented there too.
- Database changes come with a migration in `prisma/migrations/` that adds columns without rebuilding a table, and `npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script` must report an empty migration afterwards.
- New behaviour comes with tests.
- Make the code look like one person wrote the whole project: follow the patterns already in the file you are changing.

## Dependencies

Do not add a package unless it is needed. If it is, say why in the pull request, pin the exact version (no `^` or `~`), check that it is maintained and not deprecated, and run `npm audit`. Anything that touches WhatsApp or Telegram sessions needs the owner's agreement first.

## Secrets and private data

- Never commit `.env` files, API keys, app passwords, the `data/` folder, WhatsApp or Telegram session files, or any real messages, contacts, job posts or screenshots of them. Put new settings in `.env.example` with a comment and an empty value.
- Never paste a key, password or someone's private messages into an issue, a pull request, a chat or an AI tool.
- The gateway only reads. Do not add anything that sends WhatsApp or Telegram messages, or that sends data off the user's computer, without the owner's agreement.

## Pull requests and review

Your pull request description says what changed and why, how you tested it (which checks you ran and what you tried by hand), screenshots for anything visible, and any follow-up left for later.

**Every pull request that changes anything on screen needs, in its description:**

- **A description of what you changed**, page by page: what was there before, what is there now, and where to look for it.
- **Screenshots of every place your change shows up**, so the reviewer can see it without running your branch. Take them at each of these widths: **390 px (phone), 768 px (tablet), 1024 px (small laptop), 1280 px (laptop) and 1920 px (wide screen)**, and label each one with its page and width. Include the states you touched (empty, loading, error, filled, a dialog or menu open), not only the happy path.
- The screenshots are how the reviewer checks that the page is responsive and looks right on every device width: no sideways scrolling, nothing cut off or off screen, nothing overlapping, text and buttons not breaking oddly. A pull request without them is sent back.
- Use test or sample data in screenshots, never real messages, contacts, job posts or email addresses (see "Secrets and private data"). Blur anything real that you cannot avoid.

- No pull request is merged while any check fails, or while review comments are still open.
- The owner reviews and merges every pull request into `dev`. Expect questions and requests for changes; they are about the code, not about you.
- Watch your pull request's labels. A red **changes requested** label means a reviewer (a person or the review bot) asked for changes; you are also @mentioned in a comment, so you get an email. Fix the points and push: the label turns into a yellow **ready for re-review** until the reviewer looks again. Both go once the review is approved or dismissed.
- Keep your branch up to date with `dev` until it is merged.

## Ownership

This project is not open source. All rights are reserved by the project owner, and there is no licence that lets anyone copy, share or reuse it outside this team. Do not publish the code or any part of it, or use it in another project, without the owner's written permission.
