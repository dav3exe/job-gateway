---
version: 1
slug: "dashboard-src-app-login"
primary_target: "dashboard/src/app/login"
related_targets: ["dashboard/src/app/testers","dashboard/src/app/versions"]
---

# Front door (dashboard/src/app/login, plus /testers and /versions)

Scope: the hosted dashboard's signed-out front door (accounts mode) and its two public reading pages. Visitor mode: Persuade for the front door, Read for /testers and /versions.
Audience and job: job seekers in any field, new to the product, arriving from a shared link. They sign up, install the desktop app if they want chats and alert emails, and connect this browser to it. Returning owners sign in from the top bar.
Proof: a labelled Sample list of jobs from mixed fields with the agent's decisions. No real data, no invented claims or numbers.
Constraints: established world (DESIGN.md); copy clear to a first-time user with no repeated lines; Google button carries Google's G mark; logo once, in the top bar.

## Direction contract

THESIS: Getting started is one ruled checklist the visitor can finish top to bottom, sign up first; it refuses the long scroll of explanation boxes with sign-in at the bottom.
OWN-WORLD: The dashboard's world unchanged: white modules on #F2F2F2, ink #111 top bar, red #E60012 only for the current step's number and the one primary button, Noto Sans JP, hairlines, square corners, no shadows.
STORY: The visitor learns what Job Gateway does in one line, signs up with Google in the first viewport, sees what their list will look like, then installs and connects when they want chats and email.
FIRST VIEWPORT: 56 px ink bar with the JG mark and "Job Gateway" left, Notes for testers, Versions and Sign in right. Headline and one lead line. Two columns from 1024 px: "Get set up" checklist (sign up open with the red Google button, then Install the desktop app with the download for the visitor's own system, its first-open steps and a link to the other system, then Connect) and the Sample jobs module. On phones the checklist comes first.
FORM: Setup checklist, third card of the second hand. seed:b12c3d09b798e3ae. Signature: the current step's number turns red and a finished step folds to one ticked line.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
