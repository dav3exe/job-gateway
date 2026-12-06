---
version: 1
slug: "dashboard"
primary_target: "dashboard"
related_targets: []
---

# Dashboard (dashboard/)

Scope: the local job dashboard, all routes. Visitor mode: Operate.
Audience and job: Tolu alone, at their Windows PC, in short checks and long sessions; triage new jobs, review the agent's decisions, search posts, check gateway health.
Constraints: localhost only, no WhatsApp branding, sample-free (real local data only), honest about OCR and transcript uncertainty.

## Direction contract

THESIS: The whole job hunt on one screen: new jobs, the agent's decisions, gateway health and search tile as ruled modules. It refuses the airy SaaS dashboard of four stat cards over one table.

OWN-WORLD: White ground, ink #111111, utility red #E60012 only for module tabs, the active nav tab, the primary action and NEW. Grays #F2F2F2 fills, #E0E0E0 and #D0D0D6 hairlines, #6E6E6E secondary text. Noto Sans JP at 12 to 14 px with tight leading, tabular numerals, 1.5 px line icons, square corners (2 px max), no shadows.

STORY: Tolu sees what is new, what the agent decided and why, and whether WhatsApp is connected, without scrolling; judges a job from its text, image text and flyer; acts in one click; searches by meaning when looking for something.

FIRST VIEWPORT: Ink top bar with nav tabs (Jobs, Agent, Search, Messages, Gateway), the active tab red, connection state at right. A row of count modules and a gateway module. Below: New jobs module (5 of 12 columns), Selected job module (4 columns: flyer, image text, apply via, deadline, Shortlist in red, Applied, Skip), right column with Agent decisions and Search.

FORM: High-Density Modules, dealt challenger (competitive), chosen by Tolu over the assigned Departures Board. seed:17dec8c73692476f. Signature move: the red-tabbed module mosaic; selecting a row raises its module border to ink.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
