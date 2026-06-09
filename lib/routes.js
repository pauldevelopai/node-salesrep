// routes.js — SalesRep's app surface, mounted on the express app the runtime
// returns (alongside the standard /api/* handlers).
//
//   Local  (index.js):         mountAppRoutes(app, () => host)
//   Hosted (server-hosted.js): mountAppRoutes(app, hostFor)   // per-request host
//
// getHost(req) returns the host for THIS request — a fixed lite host locally, or a
// per-request newsroom-scoped Postgres host online. ALWAYS go through the host
// interface (host.store / host.ai / host.log / host.profile) so the same code runs
// both ways — never touch fs/pg/express state in here.

import { TOPICS, TOPIC_LABELS, MODES, VERDICTS } from './store.js';
import * as capture from './capture.js';
import * as playbook from './playbook.js';
import { coach } from './coach.js';
import * as calibration from './calibration.js';
import { ingestEnabled, newsroomIdFromToken, ingestEntries } from './ingest.js';

export function mountAppRoutes(app, getHost) {
  const wrap = (fn) => async (req, res) => {
    let host;
    try {
      host = getHost(req);
      res.json(await fn(req, host));
    } catch (err) {
      console.error('route error:', err);
      res.status(500).json({ ok: false, error: err.message || 'route error' });
      try { await host?.log?.error?.({ op: req.path, error: err, context: { method: req.method } }); }
      catch { /* swallow */ }
    }
  };

  // ─── Dashboard status (header KPIs) ──────────────────────────────
  app.get('/api/salesrep/status', wrap(async (_req, host) => {
    const [pb, cal] = await Promise.all([playbook.stats(host), calibration.summary(host)]);
    return {
      ok: true,
      hosted: !!process.env.GROUNDED_HOSTED,
      ingestEnabled: ingestEnabled(),
      playbook: pb,
      calibration: cal,
      topics: TOPICS.map((t) => ({ key: t, label: TOPIC_LABELS[t] })),
    };
  }));

  // ─── Layer 1: Capture interview ──────────────────────────────────
  app.post('/api/capture/start', wrap((req, host) => capture.startSession(host, { topicFocus: req.body?.topicFocus })));
  app.post('/api/capture/turn', wrap((req, host) => capture.turn(host, { sessionId: req.body?.sessionId, answer: req.body?.answer })));
  app.post('/api/capture/distill', wrap((req, host) => capture.distill(host, { sessionId: req.body?.sessionId })));
  app.get('/api/capture/sessions', wrap(async (_req, host) => ({ ok: true, sessions: await capture.listSessions(host) })));

  // ─── Layer 2: Playbook ───────────────────────────────────────────
  app.get('/api/playbook', wrap(async (_req, host) => ({
    ok: true,
    entries: await playbook.listEntries(host, { includeArchived: true }),
    stats: await playbook.stats(host),
  })));
  app.post('/api/playbook', wrap(async (req, host) => {
    const e = await playbook.addEntry(host, { topic: req.body?.topic, text: req.body?.text });
    return e ? { ok: true, entry: e } : { ok: false, message: 'Type the entry first.' };
  }));
  app.post('/api/playbook/update', wrap(async (req, host) => {
    const { id, text, topic, status } = req.body || {};
    const patch = {};
    if (typeof text === 'string') patch.text = text.trim();
    if (TOPICS.includes(topic)) patch.topic = topic;
    if (['active', 'flagged', 'superseded'].includes(status)) patch.status = status;
    if (!id || !Object.keys(patch).length) return { ok: false, message: 'Nothing to update.' };
    const e = await playbook.updateEntry(host, id, patch);
    return e ? { ok: true, entry: e } : { ok: false, message: 'Entry not found.' };
  }));

  // ─── Layer 3: Coach (junior, web) ────────────────────────────────
  app.post('/api/coach', wrap((req, host) => coach(host, {
    mode: req.body?.mode, business: req.body?.business, message: req.body?.message, junior: req.body?.junior,
  })));

  // ─── Layer 4: Calibration (editor) ───────────────────────────────
  app.get('/api/calibration', wrap(async (req, host) => ({
    ok: true,
    items: await calibration.listForReview(host, { includeReviewed: req.query?.all === '1' }),
    summary: await calibration.summary(host),
  })));
  app.post('/api/calibration/verdict', wrap((req, host) => calibration.recordVerdict(host, {
    activityId: req.body?.activityId, verdict: req.body?.verdict, note: req.body?.note,
  })));

  // ─── Shared newsroom profile (the cross-node layer) ──────────────
  app.get('/api/profile', wrap(async (_req, host) => ({ ok: true, profile: host.profile ? await host.profile.get() : null })));
  app.post('/api/profile', wrap(async (req, host) => {
    if (!host.profile) return { ok: false, message: 'Profile not available.' };
    const patch = {};
    for (const k of ['name', 'location', 'country', 'audience', 'about']) {
      if (typeof req.body?.[k] === 'string') patch[k] = req.body[k].trim();
    }
    return { ok: true, profile: await host.profile.set(patch) };
  }));

  // ─── PUBLIC: Pulse capture ingest (OUTSIDE /api on purpose) ───────
  // Health check — lets `curl /capture/ingest` confirm wiring without a token.
  app.get('/capture/ingest', (_req, res) => res.json({ enabled: ingestEnabled() }));
  // The tracker's Pulse capture cycle POSTs distilled entries here.
  app.post('/capture/ingest', async (req, res) => {
    try {
      if (!ingestEnabled()) return res.status(503).json({ ok: false, error: 'ingest_disabled' });
      const { token, entries, cycle } = req.body || {};
      const newsroomId = newsroomIdFromToken(token);
      if (!newsroomId) return res.status(403).json({ ok: false, error: 'bad_token' });
      if (!Array.isArray(entries) || !entries.length) return res.status(400).json({ ok: false, error: 'no_entries' });
      // Scope the host to the token's newsroom (gotcha #4: set req.user before getHost).
      req.user = { id: newsroomId, email: null };
      const host = getHost(req);
      const out = await ingestEntries(host, { entries, cycle });
      res.json({ ok: true, ...out });
    } catch (e) {
      console.error('[ingest] failed:', e.message);
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  // Expose constants the UI uses for labels/validation.
  app.get('/api/salesrep/meta', (_req, res) => res.json({ topics: TOPICS, topicLabels: TOPIC_LABELS, modes: MODES, verdicts: VERDICTS }));
}
