// store.js — thin helpers over host.store for SalesRep's four collections.
//
// We use host.store (keyed JSON values) rather than host.db tables because every
// SalesRep record mutates (playbook entries get edited/superseded, activity gets a
// verdict, accounts update) and the lite host.db has no UPDATE. A keyed put() is
// naturally idempotent and works identically local + hosted. See CLAUDE.md.

export const COLLECTIONS = {
  PLAYBOOK: 'playbook',
  ACTIVITY: 'activity',
  ACCOUNTS: 'accounts',
  SESSIONS: 'capture_sessions',
};

export const TOPICS = ['buyer_types', 'pricing', 'objections', 'scripts', 'seasonal', 'bundling', 'accounts'];
export const TOPIC_LABELS = {
  buyer_types: 'Buyer types',
  pricing: 'Pricing',
  objections: 'Objections',
  scripts: 'Scripts that work',
  seasonal: 'Seasonal patterns',
  bundling: 'Bundling',
  accounts: 'Accounts',
};
export const MODES = ['prep', 'live', 'debrief'];
export const VERDICTS = ['right', 'wrong', 'refine'];

// Short, sortable, collision-resistant id. (Date is fine in Node — the Date
// restriction only applies to Workflow scripts.)
export function newId(prefix = '') {
  return `${prefix}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export const nowIso = () => new Date().toISOString();

// list a collection's values (newest first by created/captured time when present).
export async function listValues(host, collection) {
  const rows = (await host.store.list(collection)).map((r) => r.value).filter(Boolean);
  rows.sort((a, b) => String(b.captured_at || b.created_at || b.run_at || '').localeCompare(String(a.captured_at || a.created_at || a.run_at || '')));
  return rows;
}
