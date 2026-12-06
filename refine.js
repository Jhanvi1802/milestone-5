/* ============================================================
   refine.js - guardrails + instruction-driven editing

   Three jobs, all pure functions so they can be tested in Node:

   1. GUARDRAILS  check(kind, doc, ctx) - the brief's hard limits,
      evaluated live on whatever the human has edited. Approval stays
      locked while any guardrail fails. The most important one: every
      quote must still exist, word for word, in the real reviews.

   2. RULES       applyRules(kind, text, instruction) - a deterministic
      instruction interpreter. Works offline, no API key. It says what
      it understood, and says so plainly when it did not.

   3. CLAUDE      claudeRewrite(kind, text, instruction, apiKey) - optional
      free-form rewriting through the Anthropic Messages API, called
      straight from the browser with the user's own key. The result goes
      through the same guardrails as a hand edit.
   ============================================================ */
(function (root) {
  'use strict';

  var LIMITS = { pulseWords: 250, bullets: 6, sources: 2, quotes: 3, actions: 3 };
  var SUBJECT_PREFIX = 'Weekly Product Pulse + Customer Clarification';

  /* ---------- small helpers ---------- */
  function words(s) {
    return (String(s).replace(/[#*>|\-]/g, ' ').match(/[A-Za-z0-9₹%.,']+/g) || []).length;
  }
  function norm(s) {
    return String(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/\s+/g, ' ').trim();
  }
  function trimTo(t, max) {
    t = t.replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    var cut = t.slice(0, max), sp = cut.lastIndexOf(' ');
    return cut.slice(0, sp > 30 ? sp : max).replace(/[.\s]+$/, '') + '...';
  }

  /* ---------- parsing the two documents ---------- */
  function splitSections(md) {
    var lines = md.split('\n'), head = [], parts = [], cur = null;
    lines.forEach(function (l) {
      var h = l.match(/^##\s+(.*)$/);
      if (h) { cur = { title: h[1], body: [] }; parts.push(cur); }
      else if (cur) cur.body.push(l); else head.push(l);
    });
    return { head: head.join('\n'), parts: parts };
  }
  function joinSections(s) {
    var out = [s.head.replace(/\s+$/, '')];
    s.parts.forEach(function (p) { out.push('## ' + p.title + '\n' + p.body.join('\n').replace(/\s+$/, '')); });
    return out.join('\n\n') + '\n';
  }
  function findPart(s, re) {
    for (var i = 0; i < s.parts.length; i++) if (re.test(s.parts[i].title)) return s.parts[i];
    return null;
  }
  function pulseQuotes(md) {
    var re = /^>\s*"(.+)"\s*$/gm, m, out = [];
    while ((m = re.exec(md))) out.push(m[1]);
    return out;
  }
  function pulseActions(md) {
    var s = splitSections(md), p = findPart(s, /three things|actions?|could do/i);
    if (!p) return [];
    return p.body.filter(function (l) { return /^\d+\.\s/.test(l); });
  }
  function parseExplainer(md) {
    var lines = md.split('\n'), title = '', bullets = [], sources = [], checked = '', inSrc = false;
    lines.forEach(function (l) {
      var t = l.match(/^#\s+(.*)$/);
      if (t && !title) { title = t[1].trim(); return; }
      if (/^\s*sources\s*:/i.test(l)) { inSrc = true; return; }
      var lc = l.match(/last checked:\s*([^_*\n]+)/i);
      if (lc) { checked = lc[1].trim(); return; }
      var b = l.match(/^\s*[-*]\s+(.*)$/);
      if (!b) return;
      if (inSrc) {
        var link = b[1].match(/\[([^\]]*)\]\(([^)]+)\)/);
        if (link) sources.push({ label: link[1], url: link[2] });
        else if (/^https?:\/\//.test(b[1].trim())) sources.push({ label: b[1].trim(), url: b[1].trim() });
      } else bullets.push(b[1].trim());
    });
    return { title: title, bullets: bullets, sources: sources, lastChecked: checked };
  }
  function buildExplainer(p) {
    return '# ' + p.title + '\n\n' +
      p.bullets.map(function (b) { return '- ' + b; }).join('\n') + '\n\nSources:\n' +
      p.sources.map(function (s) { return '- [' + s.label + '](' + s.url + ')'; }).join('\n') +
      '\n\n_Last checked: ' + p.lastChecked + '_\n';
  }

  /* ---------- 1. GUARDRAILS ---------- */
  function item(id, label, ok, detail) { return { id: id, label: label, ok: !!ok, detail: detail || '' }; }

  function checkPulse(md, ctx) {
    var out = [], w = words(md), s = splitSections(md);
    out.push(item('words', 'At most ' + LIMITS.pulseWords + ' words', w <= LIMITS.pulseWords, w + ' words'));
    var need = [[/top themes/i, 'Top themes'], [/what users said/i, 'Quotes'],
                [/key observation/i, 'Key observation'], [/three things|actions?|could do/i, 'Action ideas']];
    var missing = need.filter(function (n) { return !findPart(s, n[0]); }).map(function (n) { return n[1]; });
    out.push(item('sections', 'Has all four sections', !missing.length,
      missing.length ? 'Missing: ' + missing.join(', ') : 'themes, quotes, observation, actions'));
    var acts = pulseActions(md).length;
    out.push(item('actions', 'Exactly ' + LIMITS.actions + ' action ideas', acts === LIMITS.actions, acts + ' found'));
    var qs = pulseQuotes(md);
    out.push(item('quotecount', 'Exactly ' + LIMITS.quotes + ' user quotes', qs.length === LIMITS.quotes, qs.length + ' found'));
    var bad = [];
    if (ctx && ctx.reviews) {
      var hay = ctx.reviews.map(function (r) { return norm(r.t); });
      qs.forEach(function (q, i) {
        var core = norm(q.replace(/\.{3}$/, '').replace(/…$/, ''));
        if (core.length < 12) { bad.push(i + 1); return; }
        if (!hay.some(function (h) { return h.indexOf(core) !== -1; })) bad.push(i + 1);
      });
    }
    out.push(item('verbatim', 'Every quote is word-for-word from a real review', !bad.length,
      bad.length ? 'Quote ' + bad.join(', ') + ' not found in the reviews' : 'checked against ' +
        (ctx && ctx.reviews ? ctx.reviews.length.toLocaleString() : 0) + ' reviews'));
    return out;
  }

  function checkExplainer(md) {
    var p = parseExplainer(md), out = [];
    out.push(item('bullets', 'Between 1 and ' + LIMITS.bullets + ' bullet points',
      p.bullets.length >= 1 && p.bullets.length <= LIMITS.bullets, p.bullets.length + ' bullets'));
    var okUrls = p.sources.filter(function (s) { return /^https:\/\//.test(s.url); }).length;
    out.push(item('sources', 'Exactly ' + LIMITS.sources + ' official source links',
      p.sources.length === LIMITS.sources && okUrls === LIMITS.sources, p.sources.length + ' links'));
    out.push(item('checked', 'Carries a "Last checked" date', /\d/.test(p.lastChecked),
      p.lastChecked ? p.lastChecked : 'missing'));
    var advice = /\b(you should|we recommend|i recommend|must invest|best (fund|broker|app)|guaranteed?|buy now|sell now)\b/i;
    var hit = p.bullets.filter(function (b) { return advice.test(b); }).length;
    out.push(item('tone', 'Neutral, facts-only tone (no advice)', !hit, hit ? hit + ' bullet(s) read as advice' : 'no advice wording'));
    out.push(item('title', 'Names the charge it explains', p.title.length >= 3, p.title || 'missing title'));
    return out;
  }

  function checkEmail(e) {
    var subjOk = String(e.subject || '').indexOf(SUBJECT_PREFIX) === 0;
    var recips = (e.to || []).filter(function (a) { return /^[^\s@]+@[^\s@]+$/.test(a); });
    return [
      item('subject', 'Subject starts "' + SUBJECT_PREFIX + '"', subjOk, e.subject || 'empty'),
      item('recips', 'At least one valid recipient', recips.length > 0 && recips.length === (e.to || []).length,
        (e.to || []).length + ' recipient(s)')
    ];
  }

  function check(kind, doc, ctx) {
    if (kind === 'pulse') return checkPulse(doc, ctx);
    if (kind === 'explainer') return checkExplainer(doc);
    return checkEmail(doc);
  }

  /* ---------- 2. RULES (offline instruction interpreter) ---------- */
  var FOCUS = {
    support: [
      'Publish a **live status and expected wait time** in chat support, so users know when a human will reply.',
      'Give support agents the **order and ledger context** on screen, so users are not asked twice.',
      'Track **first-reply time** weekly and escalate any ticket open longer than a day.'],
    reliability: [
      'Show **order status in real time** (placed, pending, executed, failed) with the reason, never a silent hang.',
      'Add **automatic retry and a clear failure reason** for stuck orders, with a one-tap resubmit.',
      'Alert the team when **order failures or app crashes** cross a threshold, before reviews pile up.'],
    charges: [
      'Show a **pre-trade cost breakdown** on the order screen: brokerage, STT, stamp duty, exchange, SEBI and GST as separate lines.',
      'Add a **"why was I charged this?"** link on every contract note, deep-linked to the matching pricing row.',
      'Route charge-pattern reviews to a **support macro** built from the explainer below, so the answer never varies.']
  };
  var STATUTORY_PLAIN = 'Government and exchange levies are charged **on top of brokerage**: STT, stamp duty, exchange transaction charges and the SEBI turnover fee. Exact rates are on the pricing page.';

  function ordinal(s) {
    var m = String(s).match(/\b([1-6])\b/); if (m) return +m[1];
    var map = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, last: -1 };
    var w = String(s).toLowerCase().match(/\b(first|second|third|fourth|fifth|sixth|last)\b/);
    return w ? map[w[1]] : 0;
  }
  function clean(s) { return String(s).replace(/^["'“‘]+|["'”’]+$/g, '').trim(); }

  function rulesPulse(md, ins) {
    var s = splitSections(md), notes = [], t = ins.toLowerCase(), changed = false;
    var qPart = findPart(s, /what users said/i), oPart = findPart(s, /key observation/i), aPart = findPart(s, /three things|actions?|could do/i);

    var m;
    if ((m = t.match(/(?:remove|delete|drop)\s+(?:the\s+)?(\w+\s+)?quote\s*(\d)?/))) {
      var n = ordinal((m[1] || '') + ' ' + (m[2] || ''));
      var blocks = qPart ? qPart.body.join('\n').trim().split(/\n\s*\n/) : [];
      if (n === -1) n = blocks.length;
      if (n >= 1 && n <= blocks.length) {
        blocks.splice(n - 1, 1); qPart.body = ['', blocks.join('\n\n')]; changed = true;
        notes.push('Removed quote ' + n + '. The checklist will now flag that you need 3 quotes.');
      } else notes.push('There is no quote ' + n + '.');
    }
    if ((m = t.match(/(?:replace|change|set|rewrite)\s+(?:the\s+)?(\w+\s+)?action\s*(\d)?\s*(?:to|with|:)\s*(.+)$/)) ||
        (m = t.match(/\baction\s*(\d)\s*[:=]\s*(.+)$/))) {
      var txt, num;
      if (m.length === 4) { num = ordinal((m[1] || '') + ' ' + (m[2] || '')); txt = ins.slice(ins.toLowerCase().lastIndexOf(m[3].slice(0, 12))); }
      else { num = +m[1]; txt = ins.slice(ins.toLowerCase().lastIndexOf(m[2].slice(0, 12))); }
      txt = clean(txt);
      if (num >= 1 && num <= 3 && aPart && txt) {
        var idx = 0;
        aPart.body = aPart.body.map(function (l) {
          if (/^\d+\.\s/.test(l)) { idx++; if (idx === num) return num + '. ' + txt; } return l;
        });
        changed = true; notes.push('Replaced action ' + num + '.');
      } else notes.push('Say which action (1-3) and what it should become.');
    }
    if ((m = t.match(/focus(?:ed)?(?:\s+the)?(?:\s+actions?)?\s+on\s+(support|reliability|execution|charges?|fees?|pricing|cost)/))) {
      var key = /support/.test(m[1]) ? 'support' : /reliab|exec/.test(m[1]) ? 'reliability' : 'charges';
      if (aPart) {
        aPart.body = [''].concat(FOCUS[key].map(function (a, i) { return (i + 1) + '. ' + a; }));
        changed = true; notes.push('Rewrote the three actions to focus on ' + key + '.');
      }
    }
    if ((m = t.match(/(?:add|append)\s+(?:a\s+)?(?:note|line|sentence)\s*[:\-]?\s*(.+)$/)) && oPart) {
      var add = clean(ins.slice(ins.toLowerCase().indexOf(m[1].slice(0, 12))));
      oPart.body = [oPart.body.join('\n').trim() + ' ' + add]; changed = true;
      notes.push('Added your note to the key observation.');
    }
    if ((m = t.match(/(?:rewrite|change|set)\s+(?:the\s+)?(?:key\s+)?observation\s*(?:to|:)\s*(.+)$/)) && oPart) {
      oPart.body = [clean(ins.slice(ins.toLowerCase().indexOf(m[1].slice(0, 12))))]; changed = true;
      notes.push('Replaced the key observation.');
    }
    if (/\b(shorter|shorten|trim|concise|tighten|cut)\b/.test(t) && !changed) {
      var did = false;
      if (qPart) {
        qPart.body = qPart.body.map(function (l) {
          var q = l.match(/^>\s*"(.+)"\s*$/);
          if (!q) return l;
          var core = q[1].replace(/\.{3}$/, ''), nt = trimTo(core, Math.max(55, core.length - 28));
          if (nt.length < q[1].length) { did = true; return '> "' + nt + '"'; } return l;
        });
      }
      if (!did && oPart) {
        var sent = oPart.body.join(' ').trim().split(/(?<=[.!?])\s+/);
        if (sent.length > 1) { sent.pop(); oPart.body = [sent.join(' ')]; did = true; }
      }
      if (did) { changed = true; notes.push('Tightened the quotes (they stay word-for-word prefixes of the real review).'); }
      else notes.push('Already as short as the structure allows.');
    }
    var out = joinSections(s);
    return { text: out, changed: changed && out !== md, notes: notes };
  }

  function rulesExplainer(md, ins) {
    var p = parseExplainer(md), t = ins.toLowerCase(), notes = [], changed = false, m;
    if ((m = t.match(/(?:remove|delete|drop)\s+(?:the\s+)?(\w+\s+)?(?:bullet|point)\s*(\d)?/))) {
      var n = ordinal((m[1] || '') + ' ' + (m[2] || '')); if (n === -1) n = p.bullets.length;
      if (n >= 1 && n <= p.bullets.length) { p.bullets.splice(n - 1, 1); changed = true; notes.push('Removed bullet ' + n + '.'); }
      else notes.push('There is no bullet ' + n + '.');
    }
    if ((m = t.match(/(?:replace|change|set|rewrite)\s+(?:the\s+)?(\w+\s+)?(?:bullet|point)\s*(\d)?\s*(?:to|with|:)\s*(.+)$/))) {
      var k = ordinal((m[1] || '') + ' ' + (m[2] || '')); if (k === -1) k = p.bullets.length;
      var txt = clean(ins.slice(ins.toLowerCase().lastIndexOf(m[3].slice(0, 12))));
      if (k >= 1 && k <= p.bullets.length && txt) { p.bullets[k - 1] = txt; changed = true; notes.push('Replaced bullet ' + k + '.'); }
      else notes.push('Say which bullet (1-' + p.bullets.length + ') and the new wording.');
    }
    if ((m = t.match(/\badd\s+(?:a\s+)?(?:bullet|point)\s*[:\-]?\s*(.+)$/))) {
      if (p.bullets.length >= LIMITS.bullets) notes.push('Already at the ' + LIMITS.bullets + '-bullet limit. Remove or merge one first.');
      else { p.bullets.push(clean(ins.slice(ins.toLowerCase().indexOf(m[1].slice(0, 12))))); changed = true; notes.push('Added a bullet.'); }
    }
    if ((m = t.match(/(?:change|set|rename)\s+(?:the\s+)?title\s*(?:to|:)\s*(.+)$/))) {
      p.title = clean(ins.slice(ins.toLowerCase().indexOf(m[1].slice(0, 8)))); changed = true; notes.push('Renamed the title.');
    }
    if (/\b(simpl(e|ify)|plain|layman|easier|less technical|customer[- ]friendly)\b/.test(t) || /\b(shorter|shorten|concise|tighten)\b/.test(t)) {
      var i = p.bullets.findIndex(function (b) { return /\bSTT\b/.test(b); });
      if (i >= 0 && p.bullets[i] !== STATUTORY_PLAIN) { p.bullets[i] = STATUTORY_PLAIN; changed = true;
        notes.push('Replaced the rate-heavy levies bullet with a plain one that points to the pricing page.'); }
      else if (!changed) notes.push('Nothing left to simplify.');
    }
    return { text: buildExplainer(p), changed: changed, notes: notes };
  }

  function rulesEmail(e, ins) {
    var t = ins.toLowerCase(), notes = [], out = JSON.parse(JSON.stringify(e)), changed = false, m;
    if ((m = t.match(/subject\s*(?:to|:|=)\s*(.+)$/))) {
      out.subject = clean(ins.slice(ins.toLowerCase().indexOf(m[1].slice(0, 8)))); changed = true; notes.push('Changed the subject.');
    }
    var mails = ins.match(/[^\s,;<>]+@[^\s,;<>]+/g);
    if (mails) {
      if (/\b(add|cc|also)\b/.test(t)) out.to = out.to.concat(mails.filter(function (x) { return out.to.indexOf(x) < 0; }));
      else out.to = mails;
      changed = true; notes.push('Recipients are now ' + out.to.join(', ') + '.');
    }
    if ((m = t.match(/(?:add|set)\s+(?:an?\s+)?(?:intro|note|greeting|opening)\s*[:\-]?\s*(.+)$/))) {
      out.note = clean(ins.slice(ins.toLowerCase().indexOf(m[1].slice(0, 8)))); changed = true; notes.push('Added an opening note.');
    }
    if (/(?:remove|delete|clear)\s+(?:the\s+)?(?:intro|note|greeting|opening)/.test(t)) { out.note = ''; changed = true; notes.push('Cleared the opening note.'); }
    return { text: out, changed: changed, notes: notes };
  }

  function HELP(kind) {
    return {
      pulse: 'Try: "make it shorter", "remove quote 2", "focus actions on support", "replace action 3 with ...", "add note: ...".',
      explainer: 'Try: "simplify", "remove bullet 4", "replace bullet 2 with ...", "add bullet ...".',
      email: 'Try: "subject: Weekly Product Pulse + Customer Clarification - ...", "to a@b.com, c@d.com", "add intro: ...".'
    }[kind];
  }

  function applyRules(kind, doc, instruction) {
    var r = kind === 'pulse' ? rulesPulse(doc, instruction)
          : kind === 'explainer' ? rulesExplainer(doc, instruction) : rulesEmail(doc, instruction);
    if (!r.changed && !r.notes.length) r.notes.push('I could not map that to an edit offline. ' + HELP(kind) +
      ' For free-form requests, add a Claude API key below.');
    if (!r.changed && r.notes.length && !/^Say|^There is|^Already|^Nothing/.test(r.notes[0])) r.notes.push(HELP(kind));
    return r;
  }

  /* ---------- 3. CLAUDE (optional, free-form) ---------- */
  var RULES_TEXT = {
    pulse: 'This is a weekly product pulse in markdown. HARD RULES: at most 250 words in total; keep the headings ' +
      '"Top themes", "What users said", "Key observation" and "Three things we could do"; exactly 3 quotes and ' +
      'exactly 3 numbered actions; every quote must stay word-for-word from the original (you may shorten it only by ' +
      'cutting the end and adding "..."); never invent numbers, quotes or reviews.',
    explainer: 'This is a customer-facing fee explainer in markdown. HARD RULES: at most 6 bullet points; neutral, ' +
      'facts-only tone with no advice; keep exactly the two links under "Sources:" unchanged; keep the line ' +
      '"_Last checked: ..._"; never invent or change a rate, fee or figure - you may only reword, reorder, merge or drop.'
  };
  function claudeRewrite(kind, text, instruction, apiKey) {
    var system = 'You edit a document for a product manager. ' + RULES_TEXT[kind] +
      ' Apply ONLY the requested change. Return the complete revised markdown and nothing else - no preface, no code fence.';
    return fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-opus-5-5', max_tokens: 4000, output_config: { effort: 'low' }, system: system,
        messages: [{ role: 'user', content: 'DOCUMENT:\n' + text + '\n\nREQUESTED CHANGE: ' + instruction }]
      })
    }).then(function (res) {
      return res.json().then(function (j) {
        if (!res.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + res.status));
        if (j.stop_reason === 'refusal') throw new Error('The model declined this request.');
        var txt = (j.content || []).filter(function (b) { return b.type === 'text'; })
          .map(function (b) { return b.text; }).join('').trim();
        txt = txt.replace(/^```(?:markdown|md)?\s*/i, '').replace(/\s*```$/, '');
        if (!txt) throw new Error('Empty response.');
        return txt + '\n';
      });
    });
  }

  var API = {
    LIMITS: LIMITS, SUBJECT_PREFIX: SUBJECT_PREFIX, words: words, check: check,
    applyRules: applyRules, claudeRewrite: claudeRewrite,
    parseExplainer: parseExplainer, buildExplainer: buildExplainer, pulseQuotes: pulseQuotes, HELP: HELP
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Refine = API;
})(typeof window !== 'undefined' ? window : globalThis);
