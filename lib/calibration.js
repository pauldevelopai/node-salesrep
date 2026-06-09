// calibration.js — Layer 4, the loop that makes SalesRep a product, not a static
// FAQ. The editor reviews the junior's coached answers and flags each
// right / wrong / refine. wrong + refine turn the editor's correction into a NEW
// playbook entry, so retrieval sharpens over time.

import { COLLECTIONS, VERDICTS, nowIso } from './store.js';
import { addEntry } from './playbook.js';
import { parseJson, smartChat } from './prompt.js';

const CORRECTION_SYSTEM = `A newsroom editor has reviewed an answer that SalesRep gave a junior salesperson and is correcting it. Turn the editor's correction into ONE clean PLAYBOOK ENTRY in the editor's voice that would make the coach get it right next time.

Return ONLY JSON: {"topic": one of [buyer_types, pricing, objections, scripts, seasonal, bundling, accounts], "text": "the entry"}.
Keep real names/numbers/phrases. One actionable idea. If the correction has no reusable content, return {"text": ""}.`;

export async function listForReview(host, { includeReviewed = false, limit = 50 } = {}) {
  let rows = (await host.store.list(COLLECTIONS.ACTIVITY)).map((r) => r.value).filter(Boolean);
  if (!includeReviewed) rows = rows.filter((a) => !a.editor_reviewed);
  rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return rows.slice(0, limit);
}

export async function recordVerdict(host, { activityId, verdict, note = '' }) {
  if (!VERDICTS.includes(verdict)) return { ok: false, message: 'Verdict must be right, wrong, or refine.' };
  const activity = await host.store.get(COLLECTIONS.ACTIVITY, activityId);
  if (!activity) return { ok: false, message: 'That coaching answer was not found.' };

  activity.editor_reviewed = true;
  activity.editor_verdict = verdict;
  activity.editor_note = String(note || '').trim() || null;
  activity.reviewed_at = nowIso();
  await host.store.put(COLLECTIONS.ACTIVITY, activity.id, activity);
  await host.log.run({ op: 'calibration_verdict', verdict });

  // wrong / refine with an editor note → fold the correction back into the playbook.
  let newEntry = null;
  if ((verdict === 'wrong' || verdict === 'refine') && activity.editor_note) {
    const ctx = [
      activity.business_name ? `Business: ${activity.business_name}` : null,
      activity.message_in ? `Junior asked: ${activity.message_in}` : null,
      `SalesRep answered: ${activity.message_out}`,
      `Editor's correction (${verdict}): ${activity.editor_note}`,
    ].filter(Boolean).join('\n');
    try {
      const r = await smartChat(host, [{ role: 'user', content: ctx }], { system: CORRECTION_SYSTEM, maxTokens: 400 });
      const obj = parseJson(r.text);
      if (obj && obj.text && obj.text.trim()) {
        newEntry = await addEntry(host, { topic: obj.topic, text: obj.text, source_session_id: `calibration:${activity.id}` });
      }
    } catch { /* correction distill is best-effort; the verdict is still recorded */ }
  }
  return { ok: true, activity, newEntry };
}

// Pilot-criteria scoreboard: of reviewed answers, share that are right-or-refine.
export async function summary(host) {
  const rows = (await host.store.list(COLLECTIONS.ACTIVITY)).map((r) => r.value).filter(Boolean);
  const reviewed = rows.filter((a) => a.editor_reviewed);
  const counts = { right: 0, wrong: 0, refine: 0 };
  for (const a of reviewed) if (counts[a.editor_verdict] !== undefined) counts[a.editor_verdict]++;
  const pending = rows.length - reviewed.length;
  const good = counts.right + counts.refine;
  return {
    total: rows.length,
    reviewed: reviewed.length,
    pending,
    counts,
    good_pct: reviewed.length ? Math.round((good / reviewed.length) * 100) : null,
  };
}
