# SalesRep — the ad-sales capture + coaching Node

SalesRep captures a newsroom editor's tacit ad-sales playbook and uses it to coach
a junior salesperson. Built on the GROUNDED node runtime; runs **locally**
(one-command install) AND **hosted** (online, multi-tenant) from one set of
handlers. This file is the orientation map — read it before changing things.

## The four layers (concept → code)
1. **Capture** — `lib/capture.js`: a conversational AI interviewer (`POST
   /api/capture/turn`) that walks the editor through their playbook over short
   sessions, plus a distiller (`POST /api/capture/distill`) that turns a session
   transcript into structured **playbook entries**. Sessions logged to the
   `capture_sessions` store.
2. **Playbook (model of the editor)** — `lib/playbook.js` + the `playbook` store.
   Each entry: `{id, captured_at, topic, text, source_session_id, status,
   editor_edited_at}`. `topic` ∈ buyer_types | pricing | objections | scripts |
   seasonal | bundling | accounts. Editor can edit / supersede / flag. Retrieval
   (`retrieve()`) is keyword + topic scored in JS (v1 — no pgvector yet; the seam
   is here when we add embeddings).
3. **Coach** — `lib/coach.js` (`POST /api/coach`): modes `prep` / `live` /
   `debrief`. Retrieves relevant playbook entries, grounds the prompt in
   `host.profile.get()` (newsroom location/audience/about) + the entries, returns a
   short field answer, and logs the interaction to the `activity` store.
4. **Calibration** — `lib/calibration.js`: `GET /api/calibration` (un-reviewed
   activity) + `POST /api/calibration/verdict` (`right`/`wrong`/`refine` + note).
   `wrong`/`refine` write a corrective playbook entry so the model sharpens. **This
   loop is the product — never thin it.**

## Storage — `host.store`, NOT a table (deliberate)
The lite `host.db` JSON engine has no UPDATE; playbook entries, verdicts and
account state all mutate, so everything lives in **`host.store`** (keyed `put()` is
idempotent and works lite + hosted identically). Collections: `playbook`,
`activity`, `accounts`, `capture_sessions`. If we later add pgvector retrieval,
embeddings go in a Postgres table on the hosted side only, merged with the store at
read time — the store stays the source of truth.

## Pulse capture seam (hosted-only) — `lib/ingest.js`
Capture can also be driven by the tracker's **Pulse** engine: the editor answers a
SalesRep *capture* cycle via the Pulse public page, the tracker distils the answers
into playbook entries and **POSTs them to `POST /capture/ingest`** here. That route
is mounted **outside `/api`** (so the auth gate doesn't bounce a server-to-server
call) and is protected two ways: a shared `SALESREP_INGEST_SECRET` (endpoint
**OFF/503 if unset**) **and** a per-newsroom token in the body
(`base64url("<newsroom_id>:<secret>")`) that scopes the host and blocks one tenant
writing into another. Native in-node capture (`/api/capture/*`) always works and
needs none of this — Pulse is an additive path, not a dependency.

## Must-haves (kept from the template — do NOT remove)
- **No-cache app shell** in `server-hosted.js`'s `mountRoutes` (else the
  chrome-injected `index.html` caches and UI updates don't show).
- **Browser key UX** — `mountKeyUI()` in `public/app.js` + live-validating
  `postSetup` in `lib/handlers.js`. Users never edit `.env`.
- **`getSetupStatus` returns `configured:true` when `GROUNDED_HOSTED`.**
- **Ground every AI call in `host.profile.get()`** and contribute newsroom facts
  back with `host.profile.set()`.
- **Relative paths** in `public/`; never hand-write nav — `chrome.js` injects it.
- Handlers/routes touch only the host interface (`host.store`/`host.ai`/
  `host.log`/`host.profile`) — never `fs`/`pg`/`express` directly.

## Hosted "newsroom" is an EMAIL
`createHostedServer` scopes each request with `newsroom = user.email`. Never
headline it raw — guard `nr && !/@/.test(nr) ? nr : null` before putting it in an
`<h1>`. Identity belongs in the chrome's small "Hi, <name>" bar.

## GET handlers get no query params
The runtime's GET `wrap` passes `req.body` (`{}`), so `?foo=` never arrives. Read
inputs from POST bodies (all the real SalesRep actions are POSTs).

## Deps & deploy
Runtime pinned to `#v0.14.0` (check `package.json`). Hosted: `nodes.json` entry in
the `nodes` repo, then `cd /home/ubuntu/nodes && bash deploy-node.sh salesrep
<port>`; paste the printed Caddy block; `sudo systemctl restart caddy`. Update an
already-hosted instance: `cd /home/ubuntu/node-salesrep && git pull --ff-only &&
pm2 restart salesrep-hosted`. See `nodes/ADD_A_NODE.md` + `nodes/HANDOVER.md`.
