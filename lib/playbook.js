// playbook.js — Layer 2, the model of the editor's judgement.
//
// CRUD over the `playbook` store + retrieval. v1 retrieval is keyword + topic
// scored in plain JS so it runs identically on a laptop and hosted with zero extra
// infra. retrieve() is the seam where pgvector/embeddings slot in later (hosted
// only) — keep its signature stable.

import { COLLECTIONS, TOPICS, newId, nowIso, listValues } from './store.js';

const STOPWORDS = new Set('the a an and or of to for in on with at by from is are be i you we they them it this that what how when who why my our your their about into out as so if then just need want help'.split(' '));

function tokenize(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

export async function listEntries(host, { topic = null, includeArchived = false } = {}) {
  let rows = await listValues(host, COLLECTIONS.PLAYBOOK);
  if (!includeArchived) rows = rows.filter((e) => e.status !== 'superseded');
  if (topic) rows = rows.filter((e) => e.topic === topic);
  return rows;
}

export async function addEntry(host, { topic, text, source_session_id = null, status = 'active' }) {
  const t = TOPICS.includes(topic) ? topic : 'accounts';
  const entry = {
    id: newId('pb_'),
    captured_at: nowIso(),
    topic: t,
    text: String(text || '').trim(),
    source_session_id,
    status,
    editor_edited_at: null,
  };
  if (!entry.text) return null;
  await host.store.put(COLLECTIONS.PLAYBOOK, entry.id, entry);
  return entry;
}

export async function updateEntry(host, id, patch = {}) {
  const cur = await host.store.get(COLLECTIONS.PLAYBOOK, id);
  if (!cur) return null;
  const next = { ...cur, ...patch, editor_edited_at: nowIso() };
  await host.store.put(COLLECTIONS.PLAYBOOK, id, next);
  return next;
}

// Retrieve the most relevant ACTIVE entries for a query. Topic-weighted keyword
// overlap; a small recency tiebreak. Returns up to `limit` entries.
export async function retrieve(host, query, { limit = 8, topicHint = null } = {}) {
  const entries = await listEntries(host, { includeArchived: false });
  if (!entries.length) return [];
  const qTokens = new Set(tokenize(query));
  if (!qTokens.size && !topicHint) return entries.slice(0, limit);

  const scored = entries.map((e) => {
    const eTokens = tokenize(e.text);
    let overlap = 0;
    for (const w of eTokens) if (qTokens.has(w)) overlap++;
    let score = overlap;
    if (topicHint && e.topic === topicHint) score += 2;
    // Light bias toward pricing/objections/scripts when a junior is in a live ask.
    if (e.status === 'flagged') score -= 0.5;
    return { e, score };
  });
  scored.sort((a, b) => b.score - a.score || String(b.e.captured_at).localeCompare(String(a.e.captured_at)));
  const hits = scored.filter((s) => s.score > 0).slice(0, limit).map((s) => s.e);
  // If nothing matched on keywords, fall back to most-recent so the coach still
  // has the editor's voice to work from rather than answering generically.
  return hits.length ? hits : entries.slice(0, Math.min(limit, 5));
}

export function formatEntriesForPrompt(entries) {
  if (!entries.length) return '(No playbook entries captured yet.)';
  return entries.map((e, i) => `[${i + 1}] (${e.topic}) ${e.text}`).join('\n');
}

export async function stats(host) {
  const entries = await listEntries(host, { includeArchived: true });
  const byTopic = {};
  for (const t of TOPICS) byTopic[t] = 0;
  let active = 0;
  for (const e of entries) {
    if (e.status !== 'superseded') { byTopic[e.topic] = (byTopic[e.topic] || 0) + 1; }
    if (e.status === 'active') active++;
  }
  return { total: entries.filter((e) => e.status !== 'superseded').length, active, byTopic };
}
