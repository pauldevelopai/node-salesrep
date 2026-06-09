// capture.js — Layer 1. A conversational AI interviewer that surfaces the editor's
// ad-sales playbook over short, repeatable sessions, plus a distiller that turns a
// session transcript into structured playbook entries.
//
// This is the NATIVE capture path — always available, local + hosted. (The tracker
// can ALSO push distilled entries via the Pulse seam in lib/ingest.js; this does
// not depend on that.)

import { COLLECTIONS, TOPICS, TOPIC_LABELS, newId, nowIso } from './store.js';
import { addEntry } from './playbook.js';
import { newsroomBlock, parseJson, smartChat } from './prompt.js';

const INTERVIEWER_SYSTEM = `You are SalesRep's capture interviewer. You are interviewing the EDITOR of a small newsroom about how they sell advertising, so their tacit playbook can be written down and used to coach a junior salesperson.

Your job: draw out the editor's real, specific judgement — not generic sales advice. Cover, over time: buyer types (who to call), pricing logic, common objections + what works against them, opening scripts that have landed, seasonal patterns, and how they bundle community/non-sales messaging into ad packages.

Rules:
- Ask ONE focused question at a time. Keep it short and concrete.
- Follow up for specifics: real business types, real numbers, real phrases the editor uses. "Tell me the actual words you'd say."
- React briefly to what they said before asking the next thing — make it feel like a conversation, not a form.
- If an answer is thin, probe once; don't interrogate.
- Never lecture or give the editor advice. You are extracting THEIR knowledge.
- Keep each turn under 60 words.`;

const DISTILL_SYSTEM = `You convert a captured interview with a newsroom editor into discrete PLAYBOOK ENTRIES — each a single, self-contained statement of the editor's sales judgement, written in their voice, that a junior salesperson could act on.

Return ONLY a JSON array. Each item: {"topic": one of [${TOPICS.join(', ')}], "text": "the entry"}.

Rules:
- One idea per entry. Split compound answers.
- Concrete and usable: keep real business names, numbers, prices, seasons, exact phrasings the editor gave.
- Write as guidance the junior can follow ("When X, do Y because Z"), not as a transcript quote.
- Drop pleasantries, hedging, and anything that isn't reusable sales knowledge.
- 3–12 entries typically. If the interview has almost no usable content, return [].`;

async function getSession(host, id) {
  return host.store.get(COLLECTIONS.SESSIONS, id);
}

export async function listSessions(host) {
  const rows = (await host.store.list(COLLECTIONS.SESSIONS)).map((r) => r.value).filter(Boolean);
  rows.sort((a, b) => String(b.run_at).localeCompare(String(a.run_at)));
  return rows;
}

export async function startSession(host, { topicFocus = null } = {}) {
  const focus = TOPICS.includes(topicFocus) ? topicFocus : null;
  const session = {
    id: newId('cap_'),
    run_at: nowIso(),
    topic_focus: focus,
    transcript: [],
    entries_produced: 0,
    status: 'open',
  };
  const nb = await newsroomBlock(host);
  const focusLine = focus
    ? `Start by focusing on: ${TOPIC_LABELS[focus]}.`
    : `Start with whichever area is most useful — buyer types is a good opener.`;
  const r = await smartChat(
    host,
    [{ role: 'user', content: `Begin the interview. ${focusLine} Greet the editor in one short line, then ask your first question.` }],
    { system: INTERVIEWER_SYSTEM + nb, maxTokens: 220 },
  );
  const question = (r.text || '').trim() || 'To start: which kinds of local businesses do you sell to most often?';
  session.transcript.push({ role: 'assistant', content: question });
  await host.store.put(COLLECTIONS.SESSIONS, session.id, session);
  return { session, question };
}

export async function turn(host, { sessionId, answer }) {
  const session = await getSession(host, sessionId);
  if (!session) return { ok: false, message: 'That capture session was not found.' };
  const text = String(answer || '').trim();
  if (!text) return { ok: false, message: 'Type your answer first.' };
  session.transcript.push({ role: 'user', content: text });

  const nb = await newsroomBlock(host);
  const messages = session.transcript.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
  const r = await smartChat(host, messages, { system: INTERVIEWER_SYSTEM + nb, maxTokens: 220 });
  const question = (r.text || '').trim() || 'Got it. What else matters when you sell?';
  session.transcript.push({ role: 'assistant', content: question });
  await host.store.put(COLLECTIONS.SESSIONS, session.id, session);
  await host.log.run({ op: 'capture_turn', session: session.id });
  return { ok: true, question, turns: session.transcript.filter((m) => m.role === 'user').length };
}

// Distil a session's transcript into playbook entries and save them.
export async function distill(host, { sessionId }) {
  const session = await getSession(host, sessionId);
  if (!session) return { ok: false, message: 'That capture session was not found.' };
  const convo = session.transcript.map((m) => `${m.role === 'assistant' ? 'INTERVIEWER' : 'EDITOR'}: ${m.content}`).join('\n');
  if (!convo.trim()) return { ok: false, message: 'Nothing has been captured in this session yet.' };

  const r = await smartChat(
    host,
    [{ role: 'user', content: `Here is the interview. Produce the playbook entries.\n\n${convo}` }],
    { system: DISTILL_SYSTEM, maxTokens: 1600 },
  );
  const arr = parseJson(r.text) || [];
  const saved = [];
  for (const item of Array.isArray(arr) ? arr : []) {
    const e = await addEntry(host, { topic: item.topic, text: item.text, source_session_id: session.id });
    if (e) saved.push(e);
  }
  session.entries_produced = (session.entries_produced || 0) + saved.length;
  session.status = 'distilled';
  session.distilled_at = nowIso();
  await host.store.put(COLLECTIONS.SESSIONS, session.id, session);
  await host.log.run({ op: 'capture_distill', session: session.id, entries: saved.length });
  return { ok: true, entries: saved, count: saved.length };
}
