# SalesRep

A **GROUNDED Node** that turns a newsroom editor's tacit ad-sales playbook into a
coach for a junior salesperson. The editor is captured once (a structured AI
interview), and from then on a junior can ask — in the field — "I'm walking into
the pharmacy in ten minutes, what do I open with?" and get an answer grounded in
how *this editor* actually sells.

Runs **on the newsroom's own machine** or **online** (hosted, multi-tenant).

## What it does (v1)
- **Capture** — a short, repeatable AI interview that surfaces the editor's
  playbook (buyer types, pricing logic, objections, scripts, seasonal patterns,
  community-messaging bundling) and distils it into structured **playbook entries**.
- **Playbook** — every captured entry, editable by the editor (edit / supersede /
  flag). This is the model of the editor's judgement the coach retrieves from.
- **Coach** — a web chat for the junior with three modes: **prep** ("brief me on
  X"), **live** (short answers to objections + pricing mid-meeting), **debrief**
  (log what happened). Grounded in the playbook + the shared newsroom profile.
- **Calibration** — the editor reviews the junior's coached answers weekly and
  flags each **right / wrong / refine**; wrong + refine update the playbook. The
  loop is the product — without it SalesRep is a static FAQ.

WhatsApp delivery for the junior is deferred (the coach is web-first in v1).

## Run it locally
One line in your computer's built-in terminal — nothing to install by hand:

**macOS**
```bash
curl -fsSL https://grounded.developai.co.za/nodes/salesrep/mac | bash
```
**Windows** (PowerShell)
```powershell
irm https://grounded.developai.co.za/nodes/salesrep/windows | iex
```
The first time, it asks for an AI key (it shows you where to get one); the key and
your playbook stay on your computer.

Or from a clone:
```bash
npm install
npm start        # → http://localhost:3000
```

## What it gives you for free (via the shared runtime)
Local + hosted boots from one set of handlers, tracker-cookie auth when hosted, a
per-newsroom data store, the GROUNDED nav + feedback chrome, and the "run it
locally" footer with step-by-step instructions.

Everything you need to extend it is in **`CLAUDE.md`**.

By **Develop AI** · part of [Grounded](https://grounded.developai.co.za).
