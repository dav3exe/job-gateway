# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Gateway: Node.js + TypeScript, Express 5, Prisma 7 + SQLite, Baileys 7 (unofficial WhatsApp Web client). Dashboard: Next.js App Router (chosen by Tolu on 2 Dec 2026), in `dashboard/`, talking to the gateway's local API from the server side.

## Users

One user: Tolu, a full-stack developer looking for work. They use the dashboard on their own Windows PC, both for quick checks at the desk during the day and for longer sessions working through many posts. Jobs on the dashboard: triage new job posts (shortlist, skip, mark applied), review what their AI job-application agent did and why, search and read old posts, flyers and voice notes, and check that the gateway is connected and healthy.

## Product Purpose

A local, read-only gateway linked to Tolu's WhatsApp as a linked device. It captures job openings pasted into one WhatsApp group (Reerac Group 5) and jobs Tolu forwards from their second number, reads flyer images (local OCR) and voice notes (local Whisper), and turns them into a jobs list. A separate AI agent session reads that list (API or MCP) and applies to suitable jobs. Success: no relevant job is missed, nothing is applied to twice, and Tolu can see and steer what the agent does in minutes.

## Positioning

Everything runs on Tolu's machine: WhatsApp messages, images, voice notes, OCR, transcription and search never leave it. The gateway only reads; applying is the agent's job, and every decision (new, shortlisted, skipped, applied, with a note) is recorded and visible.

## Operating Context

- Gateway runs as a Windows scheduled task at logon; API on 127.0.0.1:4100 with a Bearer API key.
- The job agent marks statuses with notes; on 2 Dec 2026 it skipped 40 of 41 jobs in one session.
- Posts arrive as text, image flyers, forwarded messages and voice notes; reposts are flagged as duplicates.
- Sources: `job_source` (the group, third-party listings) and `self` (Tolu's own second number: forwarded jobs and personal notes).

## Capabilities and Constraints

- Read-only: never sends WhatsApp messages.
- Statuses: new, shortlisted, skipped, applied, duplicate (duplicate set only by the gateway).
- Search by text and by meaning (local MiniLM embeddings); OCR text and voice transcripts can contain errors.
- Channels are unverified and not captured.
- Baileys is unofficial; the account could be restricted. The product is not affiliated with WhatsApp or Meta.
- Single user, localhost only; no multi-tenant accounts.

## Brand Commitments

Name "Job Gateway" (first called "WhatsApp AI Gateway"). No logo, no brand assets. It must not imitate WhatsApp's or Meta's branding (logo, green, chat-bubble look), because it is not their product. Small monochrome WhatsApp and Telegram marks may appear only as labels naming where a post came from (decided 5 Dec 2026); never as the dashboard's own identity, never in brand colours.

## Evidence on Hand

Real local data only: stored messages, job posts, agent notes, flyer images and transcripts in `data/` (private; never published or shown outside the dashboard). No testimonials, customers or metrics exist; none may be invented.

## Product Principles

1. Tolu stays in control: every agent decision is visible, explainable by its note, and reversible.
2. Nothing leaves the machine.
3. Speed of triage matters more than decoration: a new job should be judged in seconds.
4. Be honest about uncertainty: OCR, transcripts and duplicate detection can be wrong, and the interface says so.

## Accessibility & Inclusion

No product-specific need stated; WCAG 2.2 AA as the floor, keyboard-operable triage.
