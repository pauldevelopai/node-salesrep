# Node identity card — SalesRep

- **Slug:** `salesrep`
- **Display name:** SalesRep
- **Repo:** `pauldevelopai/node-salesrep`
- **Storage:** `host.store` (per-newsroom JSON collections; idempotent keyed puts —
  no schema, works lite + hosted identically). Collections: `playbook`,
  `activity`, `accounts`, `capture_sessions`.
- **Hosted:** yes — `salesrep-hosted` on the box, gated by the tracker cookie.
- **AI:** Claude, via `host.ai` (server-managed key when hosted; browser-entered
  key locally). Every coaching/capture call is grounded in `host.profile.get()`.
- **What it does:** captures a newsroom editor's ad-sales playbook (AI interview →
  playbook entries), then coaches a junior salesperson from it (prep/live/debrief),
  with an editor calibration loop (right/wrong/refine → updates the playbook).
- **Pulse seam (hosted-only):** `POST /capture/ingest` accepts playbook entries
  distilled by the tracker's Pulse **capture** cycle. Public route (outside `/api`),
  protected by `SALESREP_INGEST_SECRET` + a per-newsroom token. OFF (503) when the
  secret is unset; native in-node capture always works regardless.
