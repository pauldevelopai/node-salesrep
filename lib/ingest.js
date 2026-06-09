// ingest.js — the Pulse capture seam (hosted-only).
//
// The tracker's Pulse "capture" cycle lets the editor answer a SalesRep capture
// instrument via the public Pulse page; the tracker distils those answers into
// playbook entries and POSTs them here. This route is mounted OUTSIDE /api (so the
// tracker-cookie gate doesn't bounce a server-to-server call) and protected two
// ways (gotcha #4):
//   1. a shared SALESREP_INGEST_SECRET — endpoint is OFF (503) if it's unset, so a
//      local install (no secret) never exposes it; native capture is the local path.
//   2. a per-newsroom token in the body — base64url("<newsroom_id>:<secret>") — whose
//      secret must match, and whose newsroom_id scopes the host so one tenant can't
//      write into another's playbook.

import { COLLECTIONS, newId, nowIso } from './store.js';
import { addEntry } from './playbook.js';

export function ingestEnabled() {
  return !!(process.env.SALESREP_INGEST_SECRET && process.env.SALESREP_INGEST_SECRET.length >= 8);
}

// Verify the token and return the scoped newsroom id, or null.
export function newsroomIdFromToken(token) {
  if (!ingestEnabled()) return null;
  try {
    const decoded = Buffer.from(String(token || ''), 'base64url').toString('utf8');
    const idx = decoded.lastIndexOf(':');
    if (idx === -1) return null;
    const newsroomId = decoded.slice(0, idx);
    const secret = decoded.slice(idx + 1);
    if (!newsroomId || secret !== process.env.SALESREP_INGEST_SECRET) return null;
    return newsroomId;
  } catch { return null; }
}

// Write distilled entries into the (already newsroom-scoped) host's playbook, and
// log a capture_session row for traceability.
export async function ingestEntries(host, { entries = [], cycle = null } = {}) {
  const saved = [];
  const sessionId = newId('pulse_');
  for (const item of Array.isArray(entries) ? entries : []) {
    const e = await addEntry(host, { topic: item.topic, text: item.text, source_session_id: sessionId });
    if (e) saved.push(e);
  }
  await host.store.put(COLLECTIONS.SESSIONS, sessionId, {
    id: sessionId,
    run_at: nowIso(),
    topic_focus: null,
    transcript: [],
    entries_produced: saved.length,
    status: 'pulse',
    source: 'pulse',
    cycle: cycle || null,
  });
  await host.log.run({ op: 'pulse_ingest', entries: saved.length, cycle: cycle || null });
  return { count: saved.length, entries: saved };
}
