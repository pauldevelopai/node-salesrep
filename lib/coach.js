// coach.js — Layer 3. The junior salesperson's coach. Three modes:
//   prep    — "I'm going to see X, brief me"
//   live    — short answers to objections / pricing mid-meeting
//   debrief — log what happened + get the next step
//
// Every answer is RETRIEVED from the editor's playbook and grounded in the shared
// newsroom profile, then logged to the `activity` store so the editor can calibrate
// it later (Layer 4). Uses the fast/cheap default model — this is a field tool.

import { COLLECTIONS, MODES, newId, nowIso } from './store.js';
import { retrieve, formatEntriesForPrompt } from './playbook.js';
import { newsroomBlock } from './prompt.js';

const SYSTEM_BASE = `You are SalesRep — a sales coach for a JUNIOR salesperson at a small newsroom selling advertising. You speak ONLY from the editor's captured playbook (given below) plus the newsroom context. The playbook is how THIS editor sells; honour it over generic sales advice.

Hard rules:
- Ground every answer in the playbook entries provided. If they don't cover the question, say so plainly and give your best general steer in one line — do not invent prices, business names, or facts the playbook doesn't contain.
- Be brief and usable in the field: short sentences, concrete words the junior can actually say.
- Never over-promise. You coach; you don't close the deal.`;

const MODE_GUIDE = {
  prep: `MODE: PREP. The junior is about to visit a business. Give a tight brief: (1) what to open with, (2) the value angle to push for this kind of buyer, (3) 1–2 objections likely to come up and the editor's counter, (4) a price/bundle steer if the playbook supports one. Use headings or short bullets. Under 180 words.`,
  live: `MODE: LIVE. The junior is IN the meeting and needs an answer in seconds. Reply in 1–3 short sentences — exactly what to say or do next. No preamble.`,
  debrief: `MODE: DEBRIEF. The junior is reporting what happened after a visit. Acknowledge it in one line, then give the single best NEXT STEP (who/what/when) based on the playbook. Under 90 words.`,
};

export async function coach(host, { mode, business = '', message = '', junior = '' }) {
  const m = MODES.includes(mode) ? mode : 'live';
  const msg = String(message || '').trim();
  const biz = String(business || '').trim();
  if (!msg && !biz) return { ok: false, message: 'Tell me the business or your question first.' };

  const query = [biz, msg].filter(Boolean).join(' — ');
  const entries = await retrieve(host, query, { limit: m === 'prep' ? 10 : 6 });
  const nb = await newsroomBlock(host);
  const playbook = formatEntriesForPrompt(entries);

  const user = [
    biz ? `Business: ${biz}` : null,
    msg ? `Junior says: ${msg}` : null,
    `\n## Editor's playbook (retrieved)\n${playbook}`,
  ].filter(Boolean).join('\n');

  const r = await host.ai.chat(
    [{ role: 'user', content: user }],
    { system: `${SYSTEM_BASE}\n\n${MODE_GUIDE[m]}${nb}`, maxTokens: m === 'prep' ? 600 : 350 },
  );
  const answer = (r.text || '').trim() || 'I don’t have anything in the playbook for that yet — capture a bit more with the editor.';

  // Log to activity (feeds the calibration loop).
  const activity = {
    id: newId('act_'),
    junior_id: String(junior || '').trim() || null,
    mode: m,
    business_name: biz || null,
    message_in: msg || null,
    message_out: answer,
    retrieved_entries: entries.map((e) => e.id),
    outcome_logged_at: m === 'debrief' ? nowIso() : null,
    outcome_text: m === 'debrief' ? msg : null,
    created_at: nowIso(),
    editor_reviewed: false,
    editor_verdict: null,
    editor_note: null,
  };
  await host.store.put(COLLECTIONS.ACTIVITY, activity.id, activity);
  await host.log.run({ op: 'coach', mode: m, retrieved: entries.length });

  return { ok: true, answer, mode: m, used: entries.length, activity_id: activity.id };
}
