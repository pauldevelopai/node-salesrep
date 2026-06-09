// SalesRep — dashboard JS. Plain vanilla, relative API paths.
//
// Four tabs: Coach (junior) · Playbook · Capture · Calibration (editor). The
// API-KEY UX (mountKeyUI) is copied verbatim from the GROUNDED node template —
// first-run gate + always-available Settings modal; nobody edits .env by hand.

(function () {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  let META = { topics: [], topicLabels: {} };
  let coachMode = 'prep';
  let captureSession = null;

  async function boot() {
    $('#app').style.display = 'block';
    wireTabs();
    wireCoach();
    wirePlaybook();
    wireCapture();
    try { META = await fetchJson('api/salesrep/meta'); } catch { /* defaults */ }
    fillTopicSelects();
    await refreshStatus();
    loadPlaybook();
    loadSessions();
    loadCalibration();
    mountKeyUI({ onConfigured: () => {} });
  }

  // ─── Tabs ────────────────────────────────────────────────────────
  function wireTabs() {
    $('#tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]'); if (!b) return;
      const tab = b.dataset.tab;
      $$('#tabs button').forEach((x) => x.classList.toggle('active', x === b));
      $$('section.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + tab));
      if (tab === 'playbook') loadPlaybook();
      if (tab === 'calibration') loadCalibration();
      if (tab === 'capture') loadSessions();
    });
  }

  function fillTopicSelects() {
    const topics = META.topics || [];
    const opts = topics.map((t) => `<option value="${t}">${esc(META.topicLabels[t] || t)}</option>`).join('');
    $('#pb-topic').innerHTML = opts;
    $('#cap-focus').innerHTML = '<option value="">Anything</option>' + opts;
  }

  async function refreshStatus() {
    let s; try { s = await fetchJson('api/salesrep/status'); } catch { return; }
    const pb = s.playbook || {}; const cal = s.calibration || {};
    const good = cal.good_pct == null ? '—' : cal.good_pct + '%';
    $('#kpis').innerHTML = `
      <span class="kpi"><b>${pb.total || 0}</b> playbook entries</span>
      <span class="kpi"><b>${cal.pending || 0}</b> awaiting review</span>
      <span class="kpi"><b>${good}</b> right-or-refine</span>
      ${s.ingestEnabled ? '<span class="kpi">Pulse capture: <b>on</b></span>' : ''}`;
  }

  // ─── Coach ───────────────────────────────────────────────────────
  function wireCoach() {
    $('#coach-mode').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-mode]'); if (!b) return;
      coachMode = b.dataset.mode;
      $$('#coach-mode button').forEach((x) => x.classList.toggle('sel', x === b));
      const lbl = { prep: "Who are you seeing? (and anything you know)", live: "What did they just say?", debrief: "What happened on the visit?" };
      $('#coach-msg-label').textContent = lbl[coachMode];
    });
    $('#coach-btn').addEventListener('click', askCoach);
  }

  async function askCoach() {
    const business = $('#coach-biz').value.trim();
    const message = $('#coach-msg').value.trim();
    const junior = $('#coach-junior').value.trim();
    const status = $('#coach-status');
    if (!business && !message) { status.textContent = 'Tell me the business or your question.'; return; }
    $('#coach-btn').disabled = true; status.textContent = 'Thinking…'; $('#coach-answer').innerHTML = '';
    try {
      const r = await postJson('api/coach', { mode: coachMode, business, message, junior });
      if (!r.ok) { status.textContent = r.message || 'Could not answer.'; return; }
      status.textContent = `From ${r.used} playbook ${r.used === 1 ? 'entry' : 'entries'}.`;
      $('#coach-answer').innerHTML = `<div class="answer">${esc(r.answer)}</div>`;
      refreshStatus();
    } catch (e) { status.textContent = 'Network error: ' + e.message; }
    finally { $('#coach-btn').disabled = false; }
  }

  // ─── Playbook ────────────────────────────────────────────────────
  function wirePlaybook() {
    $('#pb-add-btn').addEventListener('click', addEntry);
  }

  async function addEntry() {
    const topic = $('#pb-topic').value;
    const text = $('#pb-text').value.trim();
    const status = $('#pb-add-status');
    if (!text) { status.textContent = 'Type the entry first.'; return; }
    $('#pb-add-btn').disabled = true; status.textContent = 'Saving…';
    try {
      const r = await postJson('api/playbook', { topic, text });
      if (!r.ok) { status.textContent = r.message || 'Could not save.'; return; }
      $('#pb-text').value = ''; status.textContent = 'Added.';
      loadPlaybook(); refreshStatus();
    } catch (e) { status.textContent = 'Network error: ' + e.message; }
    finally { $('#pb-add-btn').disabled = false; }
  }

  async function loadPlaybook() {
    const box = $('#pb-list');
    let r; try { r = await fetchJson('api/playbook'); } catch { box.innerHTML = '<span class="empty">Could not load.</span>'; return; }
    const entries = (r.entries || []);
    const st = r.stats || { byTopic: {} };
    $('#pb-topics').innerHTML = (META.topics || []).map((t) =>
      `<span class="chip">${esc(META.topicLabels[t] || t)} <b>${st.byTopic[t] || 0}</b></span>`).join('');
    $('#pb-count').textContent = `(${st.total || 0})`;
    if (!entries.length) { box.innerHTML = '<span class="empty">No entries yet. Run a capture session, or add one by hand.</span>'; return; }
    box.innerHTML = entries.map(renderEntry).join('');
    box.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', onEntryAct));
  }

  function renderEntry(e) {
    const cls = e.status === 'superseded' ? ' superseded' : (e.status === 'flagged' ? ' flagged' : '');
    return `<div class="entry${cls}" data-id="${e.id}">
      <span class="badge">${esc(META.topicLabels[e.topic] || e.topic)}</span>
      <span class="entry-text">${esc(e.text)}</span>
      <div class="meta">${e.source_session_id ? (String(e.source_session_id).startsWith('calibration') ? 'from calibration' : (String(e.source_session_id).startsWith('pulse') ? 'from Pulse capture' : 'from a capture session')) : 'added by hand'}${e.editor_edited_at ? ' · edited' : ''}${e.status !== 'active' ? ' · ' + e.status : ''}</div>
      <div class="acts">
        <button class="ghost" data-act="edit">Edit</button>
        ${e.status !== 'flagged' ? '<button class="ghost" data-act="flag">Flag</button>' : '<button class="ghost" data-act="unflag">Unflag</button>'}
        ${e.status !== 'superseded' ? '<button class="ghost" data-act="retire">Retire</button>' : '<button class="ghost" data-act="restore">Restore</button>'}
      </div>
    </div>`;
  }

  async function onEntryAct(ev) {
    const btn = ev.currentTarget;
    const wrap = btn.closest('.entry'); const id = wrap.dataset.id; const act = btn.dataset.act;
    if (act === 'edit') return editEntry(wrap, id);
    const status = { flag: 'flagged', unflag: 'active', retire: 'superseded', restore: 'active' }[act];
    if (!status) return;
    await postJson('api/playbook/update', { id, status });
    loadPlaybook(); refreshStatus();
  }

  function editEntry(wrap, id) {
    const cur = wrap.querySelector('.entry-text').textContent;
    wrap.querySelector('.acts').style.display = 'none';
    const ed = document.createElement('div');
    ed.innerHTML = `<textarea style="margin-top:0.4rem">${esc(cur)}</textarea>
      <div style="margin-top:0.4rem"><button class="primary" data-save>Save</button> <button class="ghost" data-cancel>Cancel</button></div>`;
    wrap.appendChild(ed);
    ed.querySelector('[data-save]').addEventListener('click', async () => {
      const text = ed.querySelector('textarea').value.trim();
      if (text) await postJson('api/playbook/update', { id, text });
      loadPlaybook();
    });
    ed.querySelector('[data-cancel]').addEventListener('click', () => loadPlaybook());
  }

  // ─── Capture ─────────────────────────────────────────────────────
  function wireCapture() {
    $('#cap-start-btn').addEventListener('click', startCapture);
    $('#cap-send-btn').addEventListener('click', sendCapture);
    $('#cap-distill-btn').addEventListener('click', distillCapture);
  }

  async function startCapture() {
    const focus = $('#cap-focus').value || null;
    const status = $('#cap-status');
    $('#cap-start-btn').disabled = true; status.textContent = 'Starting…';
    try {
      const r = await postJson('api/capture/start', { topicFocus: focus });
      captureSession = r.session.id;
      $('#cap-start').style.display = 'none';
      $('#cap-convo').style.display = 'block';
      $('#cap-thread').innerHTML = '';
      addBubble('q', r.question);
    } catch (e) { status.textContent = 'Network error: ' + e.message; }
    finally { $('#cap-start-btn').disabled = false; }
  }

  async function sendCapture() {
    const ta = $('#cap-answer'); const answer = ta.value.trim();
    const status = $('#cap-send-status');
    if (!answer) { status.textContent = 'Type your answer first.'; return; }
    addBubble('a', answer); ta.value = '';
    $('#cap-send-btn').disabled = true; status.textContent = 'SalesRep is thinking…';
    try {
      const r = await postJson('api/capture/turn', { sessionId: captureSession, answer });
      if (!r.ok) { status.textContent = r.message || 'Error.'; return; }
      addBubble('q', r.question); status.textContent = '';
    } catch (e) { status.textContent = 'Network error: ' + e.message; }
    finally { $('#cap-send-btn').disabled = false; }
  }

  async function distillCapture() {
    const status = $('#cap-send-status');
    if (!captureSession) return;
    $('#cap-distill-btn').disabled = true; status.textContent = 'Turning this into playbook entries…';
    try {
      const r = await postJson('api/capture/distill', { sessionId: captureSession });
      if (!r.ok) { status.textContent = r.message || 'Nothing to save yet.'; return; }
      status.textContent = `Added ${r.count} ${r.count === 1 ? 'entry' : 'entries'} to the playbook.`;
      loadPlaybook(); loadSessions(); refreshStatus();
    } catch (e) { status.textContent = 'Network error: ' + e.message; }
    finally { $('#cap-distill-btn').disabled = false; }
  }

  function addBubble(kind, text) {
    const d = document.createElement('div');
    d.className = 'msg ' + kind; d.textContent = text;
    $('#cap-thread').appendChild(d);
    d.scrollIntoView({ block: 'nearest' });
  }

  async function loadSessions() {
    const box = $('#cap-sessions');
    let r; try { r = await fetchJson('api/capture/sessions'); } catch { return; }
    const s = r.sessions || [];
    box.innerHTML = s.length ? s.map((x) =>
      `<div class="entry"><span class="status-line">${new Date(x.run_at).toLocaleString()}</span> — ${x.entries_produced || 0} entries ${x.status === 'pulse' ? '<span class="badge">Pulse</span>' : ''}${x.status === 'open' ? '<span class="badge">in progress</span>' : ''}</div>`).join('')
      : '<span class="empty">No sessions yet.</span>';
  }

  // ─── Calibration ─────────────────────────────────────────────────
  async function loadCalibration() {
    const box = $('#cal-list');
    let r; try { r = await fetchJson('api/calibration'); } catch { box.innerHTML = '<span class="empty">Could not load.</span>'; return; }
    const c = r.summary || {};
    $('#cal-scoreboard').innerHTML = `
      <div><div class="big">${c.good_pct == null ? '—' : c.good_pct + '%'}</div><div class="status-line">right or refine</div></div>
      <div><div class="big">${c.pending || 0}</div><div class="status-line">awaiting review</div></div>
      <div><div class="big">${c.reviewed || 0}</div><div class="status-line">reviewed</div></div>
      <div><span class="verdict right">${c.counts?.right || 0} right</span> <span class="verdict refine">${c.counts?.refine || 0} refine</span> <span class="verdict wrong">${c.counts?.wrong || 0} wrong</span></div>`;
    const items = r.items || [];
    $('#cal-count').textContent = `(${items.length})`;
    if (!items.length) { box.innerHTML = '<span class="empty">Nothing to review. As the junior uses the coach, answers land here.</span>'; return; }
    box.innerHTML = items.map(renderReview).join('');
    box.querySelectorAll('[data-verdict]').forEach((b) => b.addEventListener('click', onVerdict));
  }

  function renderReview(a) {
    return `<div class="entry" data-id="${a.id}">
      <div><span class="badge">${esc(a.mode)}</span> ${a.business_name ? '<b>' + esc(a.business_name) + '</b>' : ''}</div>
      ${a.message_in ? `<div class="meta">Junior: ${esc(a.message_in)}</div>` : ''}
      <div class="answer" style="margin-top:0.4rem">${esc(a.message_out)}</div>
      <label>Correction (needed for Refine / Wrong)</label>
      <textarea data-note placeholder="What should it have said?"></textarea>
      <div class="acts" style="margin-top:0.5rem">
        <button class="ghost" data-verdict="right">✓ Right</button>
        <button class="ghost" data-verdict="refine">~ Refine</button>
        <button class="ghost" data-verdict="wrong">✗ Wrong</button>
        <span class="status-line" data-vstatus></span>
      </div>
    </div>`;
  }

  async function onVerdict(ev) {
    const btn = ev.currentTarget; const wrap = btn.closest('.entry');
    const id = wrap.dataset.id; const verdict = btn.dataset.verdict;
    const note = wrap.querySelector('[data-note]').value.trim();
    const vstatus = wrap.querySelector('[data-vstatus]');
    if ((verdict === 'wrong' || verdict === 'refine') && !note) { vstatus.textContent = 'Add a correction so the playbook can learn.'; return; }
    wrap.querySelectorAll('button').forEach((b) => (b.disabled = true)); vstatus.textContent = 'Saving…';
    try {
      const r = await postJson('api/calibration/verdict', { activityId: id, verdict, note });
      if (!r.ok) { vstatus.textContent = r.message || 'Error.'; wrap.querySelectorAll('button').forEach((b) => (b.disabled = false)); return; }
      vstatus.textContent = r.newEntry ? 'Saved — added a playbook entry.' : 'Saved.';
      setTimeout(() => { loadCalibration(); refreshStatus(); loadPlaybook(); }, 600);
    } catch (e) { vstatus.textContent = 'Network error: ' + e.message; }
  }

  // ─── Reusable API-key UX (copied verbatim from node-template) ─────
  function mountKeyUI(opts = {}) {
    const PROVIDERS = { anthropic: { label: 'Anthropic (Claude)', link: 'https://console.anthropic.com/', hint: 'sk-ant-…' },
                        openai:    { label: 'OpenAI (GPT)',       link: 'https://platform.openai.com/api-keys', hint: 'sk-…' } };
    let picked = 'anthropic';

    const style = document.createElement('style');
    style.textContent = `
      #gk-ov{position:fixed;inset:0;background:rgba(20,20,18,.45);display:none;align-items:center;justify-content:center;z-index:9999;padding:1rem}
      #gk-ov.open{display:flex}
      #gk-card{background:#fff;border:1px solid #e5e3da;border-radius:12px;max-width:440px;width:100%;padding:1.6rem 1.7rem;font-family:inherit;box-shadow:0 10px 40px rgba(0,0,0,.18)}
      #gk-card h2{margin:0 0 .35rem;font-size:1.2rem}
      #gk-card p{color:#6b6b66;font-size:.9rem;margin:.2rem 0 1rem}
      .gk-prov{display:flex;gap:.5rem;margin:.5rem 0 1rem}
      .gk-prov button{flex:1;padding:.6rem;border:1px solid #e5e3da;background:#fff;border-radius:8px;cursor:pointer;font-family:inherit;font-size:.9rem}
      .gk-prov button.sel{border-color:#1d4e8a;background:#eef3f8;font-weight:600}
      #gk-key{width:100%;padding:.6rem .75rem;border:1px solid #e5e3da;border-radius:8px;font-family:inherit;font-size:.95rem}
      #gk-msg{font-size:.85rem;margin:.6rem 0 0;min-height:1.1em}
      #gk-msg.err{color:#8a2c2c}#gk-msg.ok{color:#2c6b35}
      .gk-row{display:flex;gap:.5rem;align-items:center;margin-top:1rem}
      .gk-row .gk-save{background:#1d4e8a;color:#fff;border:none;padding:.6rem 1.1rem;border-radius:8px;cursor:pointer;font-family:inherit;font-weight:500}
      .gk-row .gk-save:disabled{background:#9a9a93}
      .gk-row .gk-ghost{background:none;border:1px solid #e5e3da;color:#1c1c1a;padding:.55rem .9rem;border-radius:8px;cursor:pointer;font-family:inherit;font-size:.88rem}
      .gk-row .gk-spacer{flex:1}
      .gk-link{font-size:.8rem;color:#1d4e8a}`;
    document.head.appendChild(style);

    const ov = document.createElement('div');
    ov.id = 'gk-ov';
    ov.innerHTML = `<div id="gk-card">
      <h2 id="gk-title">Add your AI key</h2>
      <p id="gk-sub">Paste your key below — it's saved on this computer only, never uploaded. Nothing to edit by hand.</p>
      <div id="gk-body">
        <div class="gk-prov" id="gk-prov"></div>
        <input type="text" id="gk-key" placeholder="Paste your key" autocomplete="off" />
        <p class="gk-link" id="gk-getlink"></p>
        <p id="gk-msg"></p>
      </div>
      <div class="gk-row" id="gk-actions"></div>
    </div>`;
    document.body.appendChild(ov);

    const el = (id) => ov.querySelector('#' + id);
    const setMsg = (t, kind) => { const m = el('gk-msg'); m.textContent = t || ''; m.className = kind || ''; };
    const renderProviders = () => {
      el('gk-prov').innerHTML = Object.entries(PROVIDERS).map(([k, v]) =>
        `<button data-p="${k}" class="${k === picked ? 'sel' : ''}">${v.label}</button>`).join('');
      el('gk-prov').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        picked = b.dataset.p; renderProviders();
        el('gk-key').placeholder = 'Paste your key (' + PROVIDERS[picked].hint + ')';
        el('gk-getlink').innerHTML = `Don't have one? <a href="${PROVIDERS[picked].link}" target="_blank" rel="noopener">Get a ${PROVIDERS[picked].label} key</a>`;
      }));
      el('gk-key').placeholder = 'Paste your key (' + PROVIDERS[picked].hint + ')';
      el('gk-getlink').innerHTML = `Don't have one? <a href="${PROVIDERS[picked].link}" target="_blank" rel="noopener">Get a ${PROVIDERS[picked].label} key</a>`;
    };

    async function save(required) {
      const key = el('gk-key').value.trim();
      if (!key) { setMsg('Paste your key first.', 'err'); return; }
      const btn = el('gk-savebtn'); btn.disabled = true; const old = btn.textContent; btn.textContent = 'Checking…';
      setMsg('Checking the key with ' + PROVIDERS[picked].label + '…', '');
      try {
        const r = await postJson('api/setup', { provider: picked, apiKey: key });
        if (!r.ok) { setMsg(r.message || 'Could not save the key.', 'err'); return; }
        if (r.warning) { setMsg(r.warning, 'ok'); }
        else { setMsg(r.verified ? '✓ Key works. Saved.' : '✓ Saved.', 'ok'); }
        if (typeof opts.onConfigured === 'function') opts.onConfigured();
        setTimeout(() => { if (required) location.reload(); else close(); }, r.warning ? 1400 : 750);
      } catch (e) { setMsg('Network error: ' + e.message, 'err'); }
      finally { btn.disabled = false; btn.textContent = old; }
    }

    async function removeKey() {
      if (!confirm('Remove the saved key from this computer? You can paste a new one any time.')) return;
      await postJson('api/setup', { provider: null, apiKey: null });
      location.reload();
    }

    function close() { ov.classList.remove('open'); }

    async function open(mode) {
      const status = await fetchJson('api/setup').catch(() => ({}));
      renderProviders();
      el('gk-key').value = '';
      setMsg('', '');
      if (status.serverManaged) {
        el('gk-title').textContent = 'AI key';
        el('gk-sub').textContent = 'When you use this online, the key is managed by Grounded — there’s nothing to set here.';
        el('gk-body').style.display = 'none';
        el('gk-actions').innerHTML = '<div class="gk-spacer"></div><button class="gk-ghost" id="gk-close">Close</button>';
        el('gk-close').addEventListener('click', close);
      } else {
        el('gk-body').style.display = 'block';
        const configured = !!status.configured;
        el('gk-title').textContent = configured ? 'Change your AI key' : 'Add your AI key';
        el('gk-sub').textContent = configured
          ? `A ${status.activeProvider === 'openai' ? 'OpenAI' : 'Anthropic'} key is set. Paste a new one to replace it — saved on this computer only.`
          : 'Paste your key below — saved on this computer only, never uploaded. Nothing to edit by hand.';
        picked = status.activeProvider === 'openai' ? 'openai' : 'anthropic';
        renderProviders();
        const required = mode === 'required';
        el('gk-actions').innerHTML =
          '<button class="gk-save" id="gk-savebtn">Test &amp; save</button>'
          + (configured ? '<button class="gk-ghost" id="gk-remove">Remove key</button>' : '')
          + '<div class="gk-spacer"></div>'
          + (required ? '' : '<button class="gk-ghost" id="gk-close">Close</button>');
        el('gk-savebtn').addEventListener('click', () => save(required));
        el('gk-key').addEventListener('keydown', (e) => { if (e.key === 'Enter') save(required); });
        if (el('gk-remove')) el('gk-remove').addEventListener('click', removeKey);
        if (el('gk-close')) el('gk-close').addEventListener('click', close);
      }
      ov.classList.add('open');
      setTimeout(() => el('gk-key') && el('gk-key').focus(), 50);
    }

    const trigger = document.getElementById('key-settings');
    if (trigger) trigger.addEventListener('click', (e) => { e.preventDefault(); open('settings'); });

    fetchJson('api/setup').then((s) => {
      if (s && !s.configured && !s.serverManaged) open('required');
      else if (typeof opts.onConfigured === 'function') opts.onConfigured();
    }).catch(() => {});
  }

  // ─── Helpers ──
  async function fetchJson(url) { const r = await fetch(url); return r.json(); }
  async function postJson(url, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return r.json();
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  boot();
})();
