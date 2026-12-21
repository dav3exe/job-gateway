# Notes for testers

Thank you for testing Job Gateway. Please read this before you install it.

## What it is

Job Gateway runs on your computer. It reads the WhatsApp groups, Telegram chats, job websites and job alert emails **you choose**, finds the job posts in them, and gives your AI agent (or you, on the dashboard) one list of jobs.

## What it reads, and where that goes

- It reads only the chats, websites and inboxes you choose on the dashboard.
- Everything it reads is kept on **your computer**: on Windows in `%APPDATA%\Job Gateway`, on a Mac in `~/Library/Application Support/Job Gateway`. It is not uploaded anywhere.
- The dashboard website stores your sign-in (your Google account's email), the name of each computer you paired, and the job websites you add with the jobs, drafts and application forms from them. Jobs from your chats and emails are never sent to it: it reads those straight from the app on your computer, in your browser. The privacy policy on the website (`/privacy`) lists everything it keeps.
- It never sends a message and never applies to anything by itself. Your AI agent works through the jobs the way you tell it, and by default asks you to approve anything before it is sent.

## The WhatsApp risk

WhatsApp is read through an unofficial library, linked like WhatsApp Web. WhatsApp can restrict numbers that use unofficial clients. **A second number is safest.** WhatsApp is optional: you can use only Telegram, websites or email alerts.

## Installing

Download the app from the dashboard (after you sign in) or from the latest release. The app is not signed yet, so the first open shows a warning. The steps for Windows and Mac are on the download page.

## How long messages are kept

On the dashboard's **Gateway** page, **Message history** sets how long the app keeps messages before deleting them: never, 30 days, 90 days, 6 months or 1 year (a new install starts at 90 days). It tells you how many messages it will delete before you save. Chats are kept, and so are posts of jobs you shortlisted, applied to or contacted.

## Removing it

1. In the app, **Delete all data** removes everything it saved (chats, jobs, links and keys). Then unlink it in WhatsApp (Settings, Linked devices) and Telegram (Settings, Devices).
2. Uninstall the app: on Windows in Settings, Apps; on a Mac, drag Job Gateway from Applications to the Bin.

## Reporting a problem

Open an issue at https://github.com/dav3exe/job-gateway/issues with what you did, what happened and your system (Windows, Apple Silicon Mac or Intel Mac). Never paste keys, codes or passwords into an issue.

This is a test version, provided as it is, with no promise that it works without problems. All rights reserved.
