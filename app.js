/* ============================================================
   app.js - renders the page, hosts the editor, drives the
   approval-gated MCP calls with the text the human actually edited.
   The analysis runs live on every load; nothing here is canned.
   ============================================================ */
(function () {
  'use strict';

  var A = window.Pipeline.run();
  var R = window.Refine;
  var GEN_PULSE = window.Generators.weeklyPulse(A);
  var GEN_FEE = window.Generators.feeExplainer(A);
  var CTX = { reviews: window.REVIEWS };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function inline(raw) {
    return esc(raw).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/(^|[\s(])_([^_]+)_(?=$|[\s).,])/g, '$1<i>$2</i>');
  }
  function md(src) {
    var out = [], inUl = false, inOl = false, inQ = false;
    function close() { if (inUl) { out.push('</ul>'); inUl = false; } if (inOl) { out.push('</ol>'); inOl = false; } }
    String(src).split('\n').forEach(function (line) {
      if (!/^>/.test(line)) inQ = false;
      var h = line.match(/^(#{1,3})\s+(.*)$/), u = line.match(/^-\s+(.*)$/), o = line.match(/^\d+\.\s+(.*)$/), q = line.match(/^>\s?(.*)$/);
      if (h) { close(); out.push('<h3>' + inline(h[2]) + '</h3>'); }
      else if (u) { if (inOl) { out.push('</ol>'); inOl = false; } if (!inUl) { out.push('<ul>'); inUl = true; } out.push('<li>' + inline(u[1]) + '</li>'); }
      else if (o) { if (inUl) { out.push('</ul>'); inUl = false; } if (!inOl) { out.push('<ol>'); inOl = true; } out.push('<li>' + inline(o[1]) + '</li>'); }
      else if (q) { close(); if (inQ) { out[out.length - 1] = out[out.length - 1].replace(/<\/p>$/, '<br><span class="by">' + inline(q[1]) + '</span></p>'); } else { out.push('<p class="q">' + inline(q[1]) + '</p>'); inQ = true; } return; }
      else if (!line.trim()) { close(); }
      else { close(); out.push('<p>' + inline(line) + '</p>'); }
    });
    close(); return out.join('');
  }
  function stars(n) { return '<span class="stars" aria-label="' + n + ' star">' + '★'.repeat(n) + '☆'.repeat(5 - n) + '</span>'; }
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  function copy(text) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('Copied to clipboard'); }, function () { toast('Copy failed'); });
    else toast('Copy not available in this browser');
  }

  /* ---------- theme toggle ---------- */
  var root = document.documentElement;
  try { var saved = localStorage.getItem('pp-theme'); if (saved) root.setAttribute('data-theme', saved);
    else if (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) root.setAttribute('data-theme', 'dark'); } catch (e) {}
  $('themebtn').addEventListener('click', function () {
    var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next); try { localStorage.setItem('pp-theme', next); } catch (e) {}
  });
  $('jump').addEventListener('click', function () { $('approve').scrollIntoView(); });

  /* ---------- hero stats (count-up) ---------- */
  var m = A.meta;
  var weeks = Math.round((new Date(m.window_end) - new Date(m.window_start)) / 6048e5);
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  [[m.total_reviews, '', 'reviews read'], [weeks, ' weeks', m.window_start + ' to ' + m.window_end],
   [A.themes.length, ' themes', 'top ' + A.top.length + ' shown below'], [A.feeIssue.count, ' reviews', 'name the same charge']
  ].forEach(function (s) {
    var d = el('div', 'stat'), v = el('div', 'v', ''); d.appendChild(v); d.appendChild(el('div', 'k', s[2]));
    $('stats').appendChild(d);
    var target = s[0], suffix = s[1] || '';
    if (reduce) { v.textContent = target.toLocaleString() + suffix; return; }
    var t0 = performance.now();
    (function tick(t) { var p = Math.min(1, (t - t0) / 900), e = 1 - Math.pow(1 - p, 3);
      v.textContent = Math.round(target * e).toLocaleString() + suffix; if (p < 1) requestAnimationFrame(tick); })(t0);
  });

  /* ---------- 1. themes (master-detail) ---------- */
  $('s1sub').textContent = A.analysed.toLocaleString() + ' detailed reviews grouped';
  var maxC = A.themes[0].count, selTheme = A.themes[0].name;
  function renderThemes() {
    var box = $('themes'); box.innerHTML = '';
    A.themes.forEach(function (t, i) {
      var b = el('button', 'trow' + (t.name === selTheme ? ' sel' : ''));
      b.setAttribute('aria-pressed', t.name === selTheme);
      var w = Math.round(100 * t.count / maxC), neg = Math.round(w * t.negRate / 100);
      b.innerHTML = '<div class="t1">' + esc(t.name) + (i < 3 ? ' <span class="chip">Top ' + (i + 1) + '</span>' : '') +
        '<span class="c">' + t.count + '</span></div>' +
        '<div class="bar" style="width:' + w + '%"><i class="neg" style="width:' + t.negRate + '%"></i><i class="pos" style="width:' + (100 - t.negRate) + '%"></i></div>' +
        '<div class="t2"><span>' + t.negRate + '% unhappy</span><span>' + t.share + '% of all detailed reviews</span></div>';
      b.addEventListener('click', function () { selTheme = t.name; renderThemes(); renderEvidence(); });
      box.appendChild(b);
    });
  }
  function prettyKw(src) { return src.replace(/\\b/g, '').replace(/\(\?:.*?\)/g, '').replace(/[\\?()|*+^$]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 22); }
  function renderEvidence() {
    var th = A.themes.filter(function (x) { return x.name === selTheme; })[0];
    var quote = A.quotes.filter(function (q) { return q.theme === selTheme; })[0];
    var pool = (A.buckets[selTheme] || []).filter(function (r) { return r.r <= 2 && r.t.length >= 50 && r.t.length <= 260; })
      .sort(function (a, b) { return b.u - a.u; }).slice(0, 4);
    if (quote) { pool = pool.filter(function (r) { return r.i !== quote.id; }); pool.unshift({ i: quote.id, r: quote.rating, d: quote.date, u: quote.upvotes, t: quote.text, pick: true, _hits: [] }); pool = pool.slice(0, 4); }
    var h = '<h3>' + esc(selTheme) + '</h3><div class="sub">' + th.count + ' reviews, ' + th.negRate + '% from unhappy users. These are real reviews, quoted word for word.</div>';
    pool.forEach(function (r) {
      var kws = (r._hits || []).slice(0, 5).map(function (s) { return '<span>' + esc(prettyKw(s)) + '</span>'; }).join('');
      h += '<div class="rv' + (r.pick ? ' pick' : '') + '"><p>"' + esc(r.t) + '"</p><div class="m">' + stars(r.r) + '<span>' + r.d +
        '</span><span>' + r.u + ' found this helpful</span>' + (r.pick ? '<span class="chip">Used in the pulse</span>' : '') + '</div>' +
        (kws ? '<div class="kw" title="Words that placed this review in the theme">' + kws + '</div>' : '') + '</div>';
    });
    $('evidence').innerHTML = h;
  }
  renderThemes(); renderEvidence();

  /* ---------- 2. fee ---------- */
  var chargeTheme = A.themes.filter(function (x) { return x.name.indexOf('Charges') === 0; })[0];
  var kinds = A.chargeKinds.slice(0, 5), kmax = kinds[0].count;
  $('feebars').innerHTML = '<div style="font-size:12px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--ink3);margin-bottom:6px">Reviews naming each charge</div>' +
    kinds.map(function (k, i) {
      return '<div class="frow' + (i === 0 ? ' win' : '') + '"><span>' + esc(k.label) + (i === 0 ? ' <span class="chip amber">Picked</span>' : '') +
        '</span><div class="tr"><i style="width:' + Math.max(4, Math.round(100 * k.count / kmax)) + '%"></i></div><span class="n">' + k.count + '</span></div>';
    }).join('');
  var ex = (A.feeIssue.examples || []).slice(0, 2).map(function (r) { return '<blockquote>"' + esc(r.t.length > 170 ? r.t.slice(0, 170).replace(/\s+\S*$/, '') + '...' : r.t) + '"</blockquote>'; }).join('');
  $('feecallout').innerHTML = '<span class="chip amber">Fee confusion found</span><h3>' + esc(A.feeIssue.label) + '</h3>' +
    '<p>Of <b>' + chargeTheme.count + '</b> reviews about charges, <b>' + A.feeIssue.count + '</b> name this one, and <b>' + A.feeIssue.negative +
    '</b> of those come from users who rated the app 1 or 2 stars. Nothing else comes close.</p>' + ex;

  /* ---------- 3. documents + editor state ---------- */
  var DEFAULT_TO = ['product-team@internal', 'support-leads@internal'];
  var DOCS = {
    pulse: { gen: GEN_PULSE.markdown, cur: GEN_PULSE.markdown, hist: [], fut: [] },
    explainer: { gen: GEN_FEE.markdown, cur: GEN_FEE.markdown, hist: [], fut: [] },
    email: { gen: { to: DEFAULT_TO.slice(), subject: 'Weekly Product Pulse + Customer Clarification - ' + GEN_PULSE.date, note: '' }, hist: [], fut: [] }
  };
  DOCS.email.cur = JSON.parse(JSON.stringify(DOCS.email.gen));
  var active = 'pulse', ran = false;
  var TITLES = { pulse: 'Weekly pulse', explainer: 'Fee explainer', email: 'Email draft' };
  var CHIPS = {
    pulse: ['Make it shorter', 'Focus actions on support', 'Focus actions on reliability', 'Remove quote 2', 'Add note: Support volume is rising week on week.'],
    explainer: ['Simplify', 'Remove bullet 6', 'Add bullet ...'],
    email: ['Add intro: Hi team, quick read before standup.', 'Subject: Weekly Product Pulse + Customer Clarification - ' + GEN_PULSE.date]
  };

  function emailBody() {
    var e = DOCS.email.cur, p = R.parseExplainer(DOCS.explainer.cur);
    return (e.note ? e.note + '\n\n' : '') + DOCS.pulse.cur.replace(/\s+$/, '') +
      '\n\n---\n\n## Reusable support snippet - ' + p.title + '\n\n' +
      p.bullets.map(function (b) { return '- ' + b; }).join('\n') + '\n\nSources:\n' +
      p.sources.map(function (s) { return '- ' + s.label + ': ' + s.url; }).join('\n') +
      '\n\nLast checked: ' + p.lastChecked + '\n';
  }
  function docArgs() {
    var p = R.parseExplainer(DOCS.explainer.cur);
    return { date: GEN_PULSE.date, top_themes: A.top.map(function (t) { return t.name; }), weekly_pulse: DOCS.pulse.cur,
      identified_fee_issue: p.title, explanation_bullets: p.bullets, source_links: p.sources.map(function (s) { return s.url; }) };
  }
  function mailArgs() { var e = DOCS.email.cur; return { to: e.to, subject: e.subject, body: emailBody() }; }

  function allChecks() {
    return { pulse: R.check('pulse', DOCS.pulse.cur, CTX), explainer: R.check('explainer', DOCS.explainer.cur, CTX), email: R.check('email', DOCS.email.cur, CTX) };
  }
  function failing(c) { var n = []; ['pulse', 'explainer', 'email'].forEach(function (k) { c[k].forEach(function (x) { if (!x.ok) n.push({ k: k, x: x }); }); }); return n; }

  function isEdited(k) { return JSON.stringify(DOCS[k].cur) !== JSON.stringify(DOCS[k].gen); }
  function snapshot(k) { return typeof DOCS[k].cur === 'string' ? DOCS[k].cur : JSON.stringify(DOCS[k].cur); }
  function restore(k, s) { DOCS[k].cur = typeof DOCS[k].gen === 'string' ? s : JSON.parse(s); }
  function pushHist(k) { var s = snapshot(k), h = DOCS[k].hist; if (h[h.length - 1] !== s) { h.push(s); if (h.length > 60) h.shift(); } DOCS[k].fut = []; }

  function renderCounter() {
    var c = $('counter');
    if (active === 'pulse') { var w = R.words(DOCS.pulse.cur); c.textContent = w + ' / ' + R.LIMITS.pulseWords + ' words'; c.className = 'counter ' + (w <= R.LIMITS.pulseWords ? 'ok' : 'bad'); }
    else if (active === 'explainer') { var n = R.parseExplainer(DOCS.explainer.cur).bullets.length; c.textContent = n + ' / ' + R.LIMITS.bullets + ' bullets'; c.className = 'counter ' + (n <= R.LIMITS.bullets && n > 0 ? 'ok' : 'bad'); }
    else { c.textContent = (DOCS.email.cur.to || []).length + ' recipient(s)'; c.className = 'counter ok'; }
  }
  function renderChecks(c) {
    var list = c[active], bad = list.filter(function (x) { return !x.ok; }).length;
    $('checks').innerHTML = list.map(function (x) {
      return '<div class="ck ' + (x.ok ? 'ok' : 'no') + '"><i>' + (x.ok ? '✓' : '✕') + '</i><div>' + esc(x.label) + '<small>' + esc(x.detail) + '</small></div></div>';
    }).join('');
    var s = $('ckstat'); s.textContent = bad ? bad + ' to fix' : 'All pass'; s.className = 'chip' + (bad ? ' red' : '');
  }
  function renderPreview() {
    var pv = $('preview');
    if (active === 'pulse') pv.innerHTML = '<div class="doc">' + md(DOCS.pulse.cur) + '</div>';
    else if (active === 'explainer') pv.innerHTML = '<div class="doc">' + md(DOCS.explainer.cur) + '</div>';
    else {
      var e = DOCS.email.cur;
      pv.innerHTML = '<div class="mail"><div class="mailh"><label>To</label><div>' + esc((e.to || []).join(', ')) + '</div><label>Subject</label><div><b>' + esc(e.subject) +
        '</b></div><label>Status</label><div><span class="chip amber">Draft - never sent</span></div></div><div class="mailb doc">' + md(emailBody()) + '</div></div>';
    }
  }
  function renderTabs(c) {
    ['pulse', 'explainer', 'email'].forEach(function (k) {
      var t = $('tab-' + k), bad = c[k].some(function (x) { return !x.ok; });
      t.setAttribute('aria-selected', k === active); t.querySelector('.dot').className = 'dot' + (bad ? ' bad' : '');
      t.tabIndex = k === active ? 0 : -1;
    });
  }
  function renderActions() {
    var box = $('toolcalls'); box.innerHTML = '';
    function clip(o) { var c = JSON.parse(JSON.stringify(o)); if (c.weekly_pulse) c.weekly_pulse = c.weekly_pulse.slice(0, 160) + '... [' + o.weekly_pulse.length + ' chars]';
      if (c.body) c.body = c.body.slice(0, 160) + '... [' + o.body.length + ' chars]'; return JSON.stringify(c, null, 2); }
    [{ ico: '☰', t: 'Log this week to the team doc', tool: 'append_to_doc', d: 'Appends the update and the fee explanation as one dated entry.', a: docArgs() },
     { ico: '✉', t: 'Draft the email to product + support', tool: 'create_email_draft', d: 'Writes a draft only. It is never sent.', a: mailArgs() }
    ].forEach(function (c) {
      var d = el('div', 'card act');
      d.innerHTML = '<div class="ah"><div class="ico">' + c.ico + '</div><div><h4>' + c.t + '</h4></div><span class="chip blue" data-status style="margin-left:auto">' + (ran ? 'Done' : 'Not run') + '</span></div>' +
        '<p>' + c.d + '</p><details><summary>See exactly what ' + c.tool + ' will write</summary><pre class="json">' + esc(clip(c.a)) + '</pre></details>';
      box.appendChild(d);
    });
  }
  function renderGate(c) {
    var f = failing(c), blk = $('block'), ok = $('allok');
    if (f.length) {
      blk.innerHTML = '<b>' + f.length + ' check' + (f.length > 1 ? 's' : '') + ' must pass before you can approve.</b> ' +
        f.slice(0, 3).map(function (z) { return '<a data-fix="' + z.k + '">' + esc(z.x.label) + '</a>'; }).join(' &middot; ');
      blk.classList.add('show'); ok.classList.remove('show');
      Array.prototype.forEach.call(blk.querySelectorAll('[data-fix]'), function (a) { a.addEventListener('click', function () { setActive(a.getAttribute('data-fix')); $('edit').scrollIntoView(); }); });
    } else { blk.classList.remove('show'); ok.classList.add('show'); }
    $('approve-btn').disabled = !(f.length === 0 && $('ack').checked && $('approver').value.trim().length >= 2);
    $('s4sub').textContent = ran ? 'Ran - edit again to re-run' : (f.length ? 'Blocked by checks' : 'Ready for approval');
  }

  function renderAll() {
    var c = allChecks(), k = active, d = DOCS[k];
    $('edtitle').textContent = TITLES[k];
    var isEmail = k === 'email';
    $('editor').style.display = isEmail ? 'none' : 'block'; $('mailfields').style.display = isEmail ? 'grid' : 'none';
    if (!isEmail && document.activeElement !== $('editor')) $('editor').value = d.cur;
    if (isEmail) {
      var e = d.cur;
      if (document.activeElement !== $('m-to')) $('m-to').value = (e.to || []).join(', ');
      if (document.activeElement !== $('m-sub')) $('m-sub').value = e.subject;
      if (document.activeElement !== $('m-note')) $('m-note').value = e.note || '';
    }
    $('edited').style.display = isEdited(k) ? 'inline-flex' : 'none';
    $('undo').disabled = !d.hist.length; $('redo').disabled = !d.fut.length; $('resetdoc').disabled = !isEdited(k);
    renderCounter(); renderChecks(c); renderPreview(); renderTabs(c); renderActions(); renderGate(c);
  }
  function renderChips() {
    var box = $('qchips'); box.innerHTML = '';
    CHIPS[active].forEach(function (t) { var b = el('button', 'qchip', t.length > 46 ? t.slice(0, 44) + '...' : t); b.type = 'button';
      b.addEventListener('click', function () { $('instr').value = t; $('instr').focus(); }); box.appendChild(b); });
    $('instr').placeholder = { pulse: 'e.g. make it shorter, or focus the actions on support', explainer: 'e.g. simplify, or remove bullet 4', email: 'e.g. add intro: Hi team..., or change the recipients' }[active];
  }
  function setActive(k) { active = k; $('say').className = 'say'; renderChips(); renderAll(); }
  ['pulse', 'explainer', 'email'].forEach(function (k) { $('tab-' + k).addEventListener('click', function () { setActive(k); }); });
  var order = ['pulse', 'explainer', 'email'];
  document.querySelector('.tabs').addEventListener('keydown', function (e) {
    var i = order.indexOf(active); if (e.key === 'ArrowRight') i = (i + 1) % 3; else if (e.key === 'ArrowLeft') i = (i + 2) % 3; else return;
    setActive(order[i]); $('tab-' + order[i]).focus();
  });

  /* ---- editing ---- */
  function markEdited() { if (ran) { ran = false; stale(true); } }
  function stale(on) {
    var s = document.getElementById('stalebar');
    if (on && !s) { s = el('div', 'res info stale show'); s.id = 'stalebar'; s.innerHTML = '<div class="ic">i</div><div>You changed the text after publishing. Approve again to log the new version.</div>'; $('mcpout').insertBefore(s, $('mcpout').firstChild); }
    else if (!on && s) s.remove();
  }
  $('editor').addEventListener('input', function () { if (DOCS[active]._base == null) DOCS[active]._base = DOCS[active].cur; DOCS[active].cur = $('editor').value; markEdited(); var c = allChecks(); renderCounter(); renderChecks(c); renderPreview(); renderTabs(c); renderActions(); renderGate(c); $('edited').style.display = isEdited(active) ? 'inline-flex' : 'none'; $('resetdoc').disabled = !isEdited(active); });
  $('editor').addEventListener('change', function () { var d = DOCS[active]; if (d._base != null && d._base !== d.cur) { var cur = d.cur; d.cur = d._base; pushHist(active); d.cur = cur; } d._base = null; renderAll(); });
  function emailInput() {
    var e = DOCS.email.cur;
    e.to = $('m-to').value.split(/[,;\s]+/).filter(Boolean); e.subject = $('m-sub').value; e.note = $('m-note').value;
    markEdited(); var c = allChecks(); renderCounter(); renderChecks(c); renderPreview(); renderTabs(c); renderActions(); renderGate(c);
  }
  ['m-to', 'm-sub', 'm-note'].forEach(function (id) {
    $(id).addEventListener('input', function () { if (DOCS.email._base == null) DOCS.email._base = snapshot('email'); emailInput(); });
    $(id).addEventListener('change', function () { var d = DOCS.email; if (d._base && d._base !== snapshot('email')) { var s = d._base; d.hist.push(s); d.fut = []; } d._base = null; renderAll(); });
  });
  $('undo').addEventListener('click', function () { $('editor').blur(); var d = DOCS[active]; if (!d.hist.length) return; d.fut.push(snapshot(active)); restore(active, d.hist.pop()); markEdited(); renderAll(); });
  $('redo').addEventListener('click', function () { $('editor').blur(); var d = DOCS[active]; if (!d.fut.length) return; d.hist.push(snapshot(active)); restore(active, d.fut.pop()); markEdited(); renderAll(); });
  $('resetdoc').addEventListener('click', function () { $('editor').blur(); pushHist(active); DOCS[active].cur = JSON.parse(JSON.stringify(DOCS[active].gen)); markEdited(); renderAll(); toast('Back to the generated version (Undo brings your edit back)'); });

  /* ---- instruction box ---- */
  function say(kind, html) { var s = $('say'); s.className = 'say show ' + kind; s.innerHTML = html; }
  var busy = false;
  function apply() {
    if (busy) return;
    var ins = $('instr').value.trim(); if (!ins) { say('warn', 'Type what you want changed, or tap one of the suggestions.'); return; }
    var key = $('apikey').value.trim(), kind = active, d = DOCS[kind];
    if (key && kind !== 'email') {
      busy = true; $('apply').disabled = true; $('apply').textContent = 'Thinking...'; say('ok', 'Asking Claude...');
      R.claudeRewrite(kind, d.cur, ins, key).then(function (txt) {
        pushHist(kind); d.cur = txt; markEdited(); $('editor').value = txt; renderAll();
        var bad = R.check(kind, txt, CTX).filter(function (x) { return !x.ok; });
        say(bad.length ? 'warn' : 'ok', bad.length ? 'Claude edited it, but <b>' + bad.length + ' check' + (bad.length > 1 ? 's' : '') + ' now fail</b>: ' + esc(bad.map(function (x) { return x.label; }).join('; ')) + '. Undo, or adjust and ask again.' : 'Done. Every check still passes. Use Undo if it is not what you wanted.');
        $('instr').value = '';
      }).catch(function (err) { say('err', 'Could not reach Claude: ' + esc(err.message || String(err)) + '. Your text is unchanged.'); })
        .then(function () { busy = false; $('apply').disabled = false; $('apply').textContent = 'Apply'; });
      return;
    }
    var r = R.applyRules(kind, d.cur, ins);
    if (r.changed) {
      pushHist(kind); d.cur = r.text; markEdited(); renderAll(); $('instr').value = '';
      var bad2 = R.check(kind, d.cur, CTX).filter(function (x) { return !x.ok; });
      say(bad2.length ? 'warn' : 'ok', '<b>Done.</b> ' + esc(r.notes.join(' ')) + (bad2.length ? ' <br>Heads up: ' + esc(bad2.map(function (x) { return x.label; }).join('; ')) + ' needs fixing before you can approve.' : ''));
    } else say('warn', esc(r.notes.join(' ')));
  }
  $('apply').addEventListener('click', apply);
  $('instr').addEventListener('keydown', function (e) { if (e.key === 'Enter') apply(); });

  /* ---------- 4. approval ---------- */
  var ack = $('ack'), approver = $('approver'), abtn = $('approve-btn');
  function recheckGate() { renderGate(allChecks()); }
  ack.addEventListener('change', recheckGate); approver.addEventListener('input', recheckGate);

  function showResult(title, res, extra) {
    var ok = res.isError !== true, d = el('div', 'res ' + (ok ? 'ok' : 'err'));
    d.appendChild(el('div', 'ic', ok ? '✓' : '✕'));
    var t = el('div'); t.appendChild(document.createTextNode(title)); var s = el('small', null, res.content[0].text); t.appendChild(s); d.appendChild(t);
    $('mcpout').appendChild(d);
  }
  function renderOutputs() {
    var st = window.MCP.getState(); if (!st.doc && !st.draft) return;
    var views = [];
    if (st.doc) views.push(['Team doc', st.doc, 'product-pulse-doc.md']);
    if (st.docEntry) views.push(['Logged entry (JSON)', JSON.stringify(st.docEntry, null, 2), 'doc-entry.json']);
    if (st.draft) views.push(['Email draft', st.draft, 'email-draft.txt']);
    views.push(['Approval log', st.audit.map(function (a) { return JSON.stringify(a); }).join('\n'), 'mcp-audit.log']);
    var tabs = el('div', 'otabs'), pane = el('pre', 'out'), cur = 0;
    function show(i) { cur = i; Array.prototype.forEach.call(tabs.querySelectorAll('button[data-i]'), function (b) { b.classList.toggle('on', +b.getAttribute('data-i') === i); }); pane.textContent = views[i][1]; }
    views.forEach(function (v, i) { var b = el('button', '', v[0]); b.setAttribute('data-i', i); b.addEventListener('click', function () { show(i); }); tabs.appendChild(b); });
    tabs.appendChild(el('span', 'sp'));
    var cb = el('button', '', 'Copy'); cb.addEventListener('click', function () { copy(views[cur][1]); });
    var db = el('button', '', 'Download'); db.addEventListener('click', function () { download(views[cur][2], views[cur][1]); });
    tabs.appendChild(cb); tabs.appendChild(db);
    $('mcpout').appendChild(tabs); $('mcpout').appendChild(pane); show(0);
  }
  function setStatus(txt, cls) { Array.prototype.forEach.call(document.querySelectorAll('[data-status]'), function (b) { b.textContent = txt; b.className = 'chip ' + cls; b.setAttribute('data-status', ''); b.style.marginLeft = 'auto'; }); }

  abtn.addEventListener('click', function () {
    var c = allChecks(); if (failing(c).length) { renderGate(c); return; }
    var who = approver.value.trim(); $('mcpout').innerHTML = ''; stale(false);
    showResult('Logged to the team doc', window.MCP.callTool('append_to_doc', Object.assign({ approved: true, approved_by: who }, docArgs())));
    showResult('Email draft created - not sent', window.MCP.callTool('create_email_draft', Object.assign({ approved: true, approved_by: who }, mailArgs())));
    renderOutputs(); ran = true; ack.checked = false; renderActions(); setStatus('Done', 'blue'); renderGate(allChecks());
    toast('Published: doc logged, email drafted (not sent)');
  });
  $('tryunapproved').addEventListener('click', function () {
    $('mcpout').innerHTML = '';
    showResult('Blocked - no approval', window.MCP.callTool('append_to_doc', docArgs()));
    showResult('Blocked - no approval', window.MCP.callTool('create_email_draft', mailArgs()));
    var n = el('div', 'res info'); n.appendChild(el('div', 'ic', 'i'));
    var t = el('div'); t.innerHTML = '<b>That is the safety check working.</b><small>Both actions were refused and nothing was written. The same rule is enforced inside the MCP server, not just on this page.</small>';
    n.appendChild(t); $('mcpout').appendChild(n);
  });
  $('resetbtn').addEventListener('click', function () {
    window.MCP.reset(); $('mcpout').innerHTML = ''; ack.checked = false; approver.value = ''; ran = false; renderAll(); toast('Reset - nothing is logged');
  });

  /* ---------- chrome: scroll-spy, reveal, footer ---------- */
  var links = {}; Array.prototype.forEach.call(document.querySelectorAll('.steps a'), function (a) { links[a.getAttribute('data-s')] = a; });
  if ('IntersectionObserver' in window) {
    var spy = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { Object.keys(links).forEach(function (k) { links[k].classList.toggle('on', k === e.target.id); }); } }); }, { rootMargin: '-45% 0px -50% 0px' });
    var rev = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); rev.unobserve(e.target); } }); }, { threshold: 0.06 });
    Array.prototype.forEach.call(document.querySelectorAll('section.blk'), function (s) { spy.observe(s); rev.observe(s); });
  } else Array.prototype.forEach.call(document.querySelectorAll('.reveal'), function (s) { s.classList.add('in'); });

  $('foot').innerHTML = 'Student case study for a product-management assignment. <b>Not affiliated with or endorsed by Groww.</b> Reviews are public Google Play content, quoted verbatim; reviewer names are not used. ' +
    'Charge figures are taken from Groww\'s published pricing and help pages on the date shown and can change - check the linked source before relying on them. No email is ever sent.';

  renderChips(); renderAll();
})();
