# The daily email for people who use the desktop app

**Problem.** The daily email only knows the website jobs kept in someone's account. Jobs found by the desktop app stay on its computer, so most people have daily emails on and never get one.

**What changes.** The app tells the website three numbers: new jobs, drafts waiting, applications sent, since the last daily email. Never a job's name, company, link or text, and nothing about chats or emails. The email shows the numbers and says the jobs are on that computer.

1. **When.** Once in the hour before the daily run (17:00 UTC), at a minute that differs between gateways, and once when 20 hours have passed since the last time, so a computer that is off in the evening still counts. Nothing polls: see the Neon row in `mobile.md`.
2. **How.** `POST /api/daily-counts` with the gateway's account link token, the one it renews daily. It asks first with an empty body; the answer is `{ on, since }`. The app sends numbers only when `on` (the owner's "A daily summary of new jobs"), counted from `since` (their last daily run).
3. **On the website.** One JSON column on the saved gateway, emptied when the owner turns the email off. The daily run uses numbers counted from that account's last run and at most a day old, so a job is never announced twice. A gateway that keeps a copy of its website jobs already counts those, so the two are not added together.
4. **Order.** The website first, then a desktop release: an older app sends nothing, and a newer one against an older website gets a 404 and tries again the next day.

**Not in it.** Job names in the email, replies to applications, and a separate switch: the existing one decides.
