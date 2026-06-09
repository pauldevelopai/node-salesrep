// prompt.js — newsroom grounding shared by every AI call.
//
// STANDARD (see CLAUDE.md): ground every coaching/capture call in the shared
// newsroom profile so output fits THIS newsroom's real context (location,
// audience, what they're about) instead of a generic chatbot answer.

export async function newsroomBlock(host) {
  let p = null;
  try { p = host.profile ? await host.profile.get() : null; } catch { p = null; }
  if (!p || !Object.keys(p).length) return '';
  const bits = [];
  if (p.name) bits.push(`Newsroom: ${p.name}`);
  if (p.country || p.location) bits.push(`Location: ${p.location || p.country}`);
  if (p.audience) bits.push(`Audience: ${p.audience}`);
  if (p.about) bits.push(`About: ${p.about}`);
  if (Array.isArray(p.beats) && p.beats.length) bits.push(`Beats: ${p.beats.join(', ')}`);
  if (!bits.length) return '';
  return `\n\n## This newsroom\n${bits.join('\n')}\n(Use this context; do not invent facts about the newsroom.)`;
}

// Capture distillation + calibration corrections want a stronger model than the
// fast default coach model. Sonnet works on the box's shared key; some keys lack
// access to it, so fall back to the host's default model rather than 404-ing.
export async function smartChat(host, messages, { system, maxTokens } = {}) {
  const smart = process.env.SALESREP_SMART_MODEL || 'claude-sonnet-4-6';
  try {
    return await host.ai.chat(messages, { system, maxTokens, model: smart });
  } catch (e) {
    if (/does not exist|do not have access|model|404/i.test(e.message || '')) {
      return host.ai.chat(messages, { system, maxTokens }); // host default model
    }
    throw e;
  }
}

// Best-effort JSON extraction from a model reply (handles ```json fences / prose).
export function parseJson(text) {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1] : text;
  const start = raw.search(/[[{]/);
  if (start === -1) return null;
  // Walk to the matching final bracket.
  const open = raw[start];
  const close = open === '[' ? ']' : '}';
  const end = raw.lastIndexOf(close);
  if (end <= start) return null;
  try { return JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
}
