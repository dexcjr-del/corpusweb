/* Corpus Web Observatory UX — Retention (B2), Subject of the Day (Q2), Public Activity (I1),
   60-Second Guided Dive (I2), Density Toggle (I5), State Persistence (Q1), Keyboard (Q3), Grade Popover (Q6). */
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) { return typeof n === "number" ? n.toLocaleString("en-US") : "—"; }

  var TIER_LABEL = {
    DOCUMENTED: "Verified",
    ATTESTED: "Cited",
    ASSERTED: "Claimed",
    CANDIDATE: "New Lead",
    SOVEREIGN: "Core Anchor",
    CORPUS_FACT: "Fact",
    PROMOTED: "Approved",
    NEGATIVE: "Counter-case"
  };

  var TIER_EXPLAIN = {
    DOCUMENTED: "Verified directly against primary manuscripts or cited records.",
    ATTESTED: "Supported by independent cited sources.",
    ASSERTED: "Claimed in a source and awaiting independent verification.",
    CANDIDATE: "Machine-found lead in the examination queue — not yet graded.",
    SOVEREIGN: "Core anchor archive with its own manuscript proof standard.",
    CORPUS_FACT: "Graded fact backed by cited evidence.",
    PROMOTED: "Approved after independent review.",
    NEGATIVE: "Documented counter-case or refuted claim."
  };

  function plainTier(t) {
    var k = String(t || "CANDIDATE").toUpperCase();
    return TIER_LABEL[k] || "Graded";
  }

  function etDateParts(d) {
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        month: "short",
        day: "numeric",
        year: "numeric"
      }).format(d || new Date());
    } catch (e) { return "Today"; }
  }

  function etDateKey(d) {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(d || new Date());
    } catch (e) { return "today"; }
  }

  function etTimeLabel(isoOrMs) {
    try {
      var dt = new Date(isoOrMs);
      if (isNaN(dt.getTime())) return "";
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true
      }).format(dt) + " ET";
    } catch (e) { return ""; }
  }

  function dailyIndex(len) {
    if (!len) return 0;
    var key = etDateKey();
    var h = 2166136261;
    for (var i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h) % len;
  }

  function extractSubjectTitle(fact) {
    if (!fact) return "Graded Subject";
    var rawSubj = (fact.subject && String(fact.subject).trim()) || (fact.entity && String(fact.entity).trim()) || "";
    if (rawSubj && rawSubj.length >= 3 && rawSubj.length <= 64 && !/\b(?:on|of|in|to|for|with|by|at|from|and|or|the|a|an)\s*$/i.test(rawSubj)) {
      return rawSubj;
    }
    var txt = String(fact.claim || fact.title || fact.summary || "")
      .replace(/^Claim:\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!txt) return "Graded Subject";

    // Prefer a complete noun phrase before a natural clause verb or separator
    var boundary = txt.match(/^(.{4,82}?)(?:\s+—|\s+–|:\s|,\s+(?:which|who|where|a\s|an\s|the\s|discovered|dated|published|founded)|\s+(?:is|was|were|are|has|have|had|links|connects|proposes|proposed|provides|analyzes|co-developed|contains|shares|mentions|cites|refers|explores|describes|uses|used)\b|\s+\()/i);
    var cand = boundary && boundary[1] ? boundary[1].trim() : txt;

    // If still long, trim cleanly at a word boundary
    if (cand.length > 82) {
      cand = cand.slice(0, 82).replace(/\s+\S*$/, "").trim();
    }
    // Strip dangling prepositions, articles, conjunctions, and unclosed quotes/punctuation
    var prev = "";
    while (cand && cand !== prev) {
      prev = cand;
      cand = cand
        .replace(/[,;:\-—–]+$/, "")
        .replace(/\s+(?:on|of|in|to|for|with|by|at|from|and|or|the|a|an|that|which|who|as|its|his|her|their|into|about|between)$/i, "")
        .trim();
    }
    // Remove unmatched trailing opening quote or single quote fragment
    var dblCount = (cand.match(/"/g) || []).length;
    if (dblCount % 2 === 1) cand = cand.replace(/"[^"]*$/, "").trim();
    var sglOpen = (cand.match(/['‘]/g) || []).length;
    var sglClose = (cand.match(/['’]/g) || []).length;
    if (cand.indexOf(" '") !== -1 && sglOpen > sglClose) cand = cand.replace(/\s+['‘][^'’]*$/, "").trim();

    return cand || "Graded Subject";
  }

  function corpusLabel(D, id) {
    if (!id) return "Archive";
    var lm = (D.landmasses || []).find(function (l) { return l.id === id; });
    return lm ? lm.name : String(id).replace(/-/g, " ");
  }

  function openFactInInspector(D, fact) {
    var title = extractSubjectTitle(fact);
    var body = $("insp-body");
    var kicker = $("insp-kicker");
    var closeBtn = $("insp-close");
    var copyBtn = $("insp-copy-link");
    if (!body) return;

    var tier = String(fact.tier || fact.grade || "ATTESTED").toUpperCase();
    var citeCount = fact.sources ? fact.sources.length : (fact.source_count || fact.citations || 0);
    var explain = citeCount > 1
      ? citeCount + " independent sources cite this."
      : (TIER_EXPLAIN[tier] || "Graded fact backed by cited evidence.");

    if (kicker) kicker.textContent = "GRADED SUBJECT · " + corpusLabel(D, fact.corpus || fact.target_corpus).toUpperCase();
    if (closeBtn) closeBtn.hidden = false;
    if (copyBtn) copyBtn.hidden = false;

    var sourcesHtml = "";
    var srcs = Array.isArray(fact.sources) ? fact.sources : (fact.source ? [fact.source] : []);
    if (srcs.length) {
      sourcesHtml = '<div class="cw-fact-sources"><h3>Cited Evidence</h3><ul>' +
        srcs.slice(0, 5).map(function (s) {
          var label = typeof s === "string" ? s : (s.title || s.name || s.url || "Source");
          var url = typeof s === "object" && s && /^https:\/\//.test(s.url || "") ? s.url : (/^https:\/\//.test(String(s)) ? String(s) : null);
          return url
            ? '<li><a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(label) + ' ↗</a></li>'
            : '<li>' + esc(label) + '</li>';
        }).join("") + '</ul></div>';
    }

    body.innerHTML =
      '<h2>' + esc(title) + '</h2>' +
      '<div class="badge-row">' +
        '<span class="badge ' + esc(tier) + '" data-grade-explain="' + esc(explain) + '" title="' + esc(explain) + '" tabindex="0">' + esc(plainTier(tier)) + (citeCount ? " · " + citeCount : "") + '</span>' +
        '<span class="badge CORPUS_FACT">' + esc(corpusLabel(D, fact.corpus || fact.target_corpus)) + '</span>' +
      '</div>' +
      '<p class="cw-grade-caption">' + esc(explain) + '</p>' +
      '<p>' + esc(fact.claim || fact.summary || fact.text || fact.title || "") + '</p>' +
      sourcesHtml +
      '<div class="orb-insp-actions">' +
        '<button type="button" class="btn-dive-big" id="cw-fact-search-btn">Search related items →</button>' +
        (fact.corpus ? '<button type="button" class="btn-outline" id="cw-fact-corpus-btn">Open ' + esc(corpusLabel(D, fact.corpus)) + '</button>' : '') +
      '</div>';

    var sBtn = $("cw-fact-search-btn");
    if (sBtn) {
      sBtn.addEventListener("click", function () {
        var inp = $("cw-search-input");
        if (inp) {
          inp.value = title;
          inp.focus();
          inp.dispatchEvent(new Event("input"));
        }
      });
    }
    var cBtn = $("cw-fact-corpus-btn");
    if (cBtn && fact.corpus) {
      cBtn.addEventListener("click", function () {
        if (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.selectLand) {
          window.__CORPUSWEB_MAP__.selectLand(fact.corpus);
        }
      });
    }
    if (window.matchMedia("(max-width: 1100px)").matches && $("inspector")) {
      $("inspector").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // ------------------------------------------------------------ B2: Since Your Last Visit
  function renderSinceLastVisit(D) {
    var kicker = $("since-kicker");
    var text = $("since-text");
    if (!kicker || !text) return;

    var c = D.counters || {};
    var cur = {
      visitedAt: Date.now(),
      snapshotUtc: D.generated_at_utc || "",
      snapshotEt: D.generated_at_et || "",
      graded: c.web_scout_facts_graded || 0,
      bridges: c.cross_corpus_bridges || 0,
      subjects: (D.fractal && D.fractal.nodes ? D.fractal.nodes.length : 0),
      ungraded: c.web_candidates_ungraded || 0
    };

    var prev = null;
    try { prev = JSON.parse(localStorage.getItem("cw_last_visit_v1") || "null"); } catch (e) {}

    if (prev && prev.visitedAt) {
      var dGraded = Math.max(0, cur.graded - (prev.graded || 0));
      var dBridges = Math.max(0, cur.bridges - (prev.bridges || 0));
      var dSubjects = Math.max(0, cur.subjects - (prev.subjects || 0));
      var dQueue = Math.max(0, cur.ungraded - (prev.ungraded || 0));
      var when = etTimeLabel(prev.visitedAt);

      kicker.textContent = "SINCE YOUR LAST VISIT" + (when ? " · " + when.toUpperCase() : "");
      if (dGraded || dBridges || dSubjects || dQueue) {
        var bits = [];
        if (dGraded) bits.push("+" + fmt(dGraded) + " graded fact" + (dGraded === 1 ? "" : "s"));
        if (dBridges) bits.push("+" + fmt(dBridges) + " bridge" + (dBridges === 1 ? "" : "s"));
        if (dSubjects) bits.push("+" + fmt(dSubjects) + " subject" + (dSubjects === 1 ? "" : "s"));
        if (dQueue) bits.push("+" + fmt(dQueue) + " queued lead" + (dQueue === 1 ? "" : "s"));
        text.innerHTML = "<strong>" + esc(bits.join(" · ")) + "</strong> added since you were last here.";
      } else {
        text.textContent = "You are caught up — no new graded changes since your last visit (" + (when || "earlier today") + ").";
      }
    } else {
      // First visit: show latest 30-minute snapshot diff in plain human words
      var g = D.growth || {};
      var d = g.delta || {};
      var muts = g.recent_mutations || [];
      var newLeads = 0;
      muts.forEach(function (m) {
        if (/web_candidates/i.test(String(m.id || m.label || "")) && typeof m.to === "number" && typeof m.from === "number") {
          newLeads += Math.max(0, m.to - m.from);
        }
      });
      kicker.textContent = "LATEST 30-MINUTE UPDATE";
      var summaryBits = [];
      if (d.nemo_promotions) summaryBits.push(fmt(d.nemo_promotions) + " graded");
      if (d.new_bridges) summaryBits.push(fmt(d.new_bridges) + " new bridge" + (d.new_bridges === 1 ? "" : "s"));
      if (newLeads) summaryBits.push(fmt(newLeads) + " new lead" + (newLeads === 1 ? "" : "s") + " queued");
      if (!summaryBits.length) summaryBits.push("Snapshot verified current");
      text.innerHTML = "<strong>" + esc(summaryBits.join(" · ")) + "</strong> in the " + esc(D.generated_at_et || "latest") + " update. Return visits track what is new for you.";
    }

    try { localStorage.setItem("cw_last_visit_v1", JSON.stringify(cur)); } catch (e) {}
  }

  // ------------------------------------------------------------ Q2: Subject of the Day
  function renderSubjectOfTheDay(D) {
    var kicker = $("sotd-kicker");
    var body = $("sotd-body");
    if (!body) return;

    var facts = (D.scout_facts || []).filter(function (f) { return f && (f.claim || f.title || f.subject); });
    if (!facts.length) {
      body.textContent = "No graded subjects available in this snapshot.";
      return;
    }

    var pick = facts[dailyIndex(facts.length)];
    var title = extractSubjectTitle(pick);
    var claim = String(pick.claim || pick.summary || pick.title || "");
    var tier = String(pick.tier || pick.grade || "ATTESTED").toUpperCase();

    if (kicker) kicker.textContent = "SUBJECT OF THE DAY · " + etDateParts().toUpperCase();
    body.innerHTML =
      '<button type="button" class="sotd-trigger" id="sotd-trigger">' +
        '<span class="sotd-top"><strong>' + esc(title) + '</strong><span class="badge ' + esc(tier) + '">' + esc(plainTier(tier)) + '</span></span>' +
        '<span class="sotd-excerpt">' + esc(claim.length > 118 ? claim.slice(0, 115) + "…" : claim) + '</span>' +
      '</button>';

    var btn = $("sotd-trigger");
    if (btn) btn.addEventListener("click", function () { openFactInInspector(D, pick); });
  }

  // ------------------------------------------------------------ I1: Observatory Activity
  function renderObservatoryActivity(D) {
    var list = $("activity-list");
    if (!list) return;

    var items = [];
    // 1. Top cited/verified bridge
    var bridges = (D.bridges || []).slice().sort(function (a, b) {
      var r = { DOCUMENTED: 0, ATTESTED: 1, ASSERTED: 2, CANDIDATE: 3 };
      return (r[a.tier] ?? 9) - (r[b.tier] ?? 9);
    });
    if (bridges[0]) {
      var b0 = bridges[0];
      items.push({
        label: "Bridge " + plainTier(b0.tier).toLowerCase() + ": " + (b0.from_label || corpusLabel(D, b0.from_corpus)) + " — " + corpusLabel(D, b0.from_corpus) + " ↔ " + corpusLabel(D, b0.to_corpus),
        onClick: function () {
          if (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.selectBridge) window.__CORPUSWEB_MAP__.selectBridge(b0.id);
        }
      });
    }

    // 2. Latest snapshot sweep delta
    var muts = (D.growth && D.growth.recent_mutations) || [];
    var leadDelta = 0;
    muts.forEach(function (m) {
      if (/web_candidates/i.test(String(m.id || m.label || "")) && typeof m.to === "number" && typeof m.from === "number") {
        leadDelta += Math.max(0, m.to - m.from);
      }
    });
    if (leadDelta > 0) {
      items.push({
        label: fmt(leadDelta) + " new leads added to examination queue · " + (D.generated_at_et || "latest sweep"),
        onClick: function () {
          var t = $("tab-candidates");
          if (t) t.click();
          if ($("explorer-bottom")) $("explorer-bottom").scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }

    // 3. Latest graded fact
    var facts = D.scout_facts || [];
    if (facts.length) {
      var f0 = facts[facts.length - 1];
      items.push({
        label: "Fact graded: " + extractSubjectTitle(f0) + " (" + corpusLabel(D, f0.corpus || f0.target_corpus) + ")",
        onClick: function () { openFactInInspector(D, f0); }
      });
    }

    list.innerHTML = items.slice(0, 3).map(function (it, i) {
      return '<li><button type="button" class="act-item" data-act-idx="' + i + '">' + esc(it.label) + '</button></li>';
    }).join("");

    list.querySelectorAll(".act-item").forEach(function (btn, idx) {
      btn.addEventListener("click", function () { if (items[idx] && items[idx].onClick) items[idx].onClick(); });
    });
  }

  // ------------------------------------------------------------ B2: Permanent Discoveries Rail
  function renderDiscoveriesRail(D) {
    var grid = $("discoveries-grid");
    var sub = $("discoveries-sub");
    if (!grid) return;

    var facts = (D.scout_facts || []).filter(function (f) { return f && (f.claim || f.title || f.subject); });
    // Take the 8 most recent distinct graded subjects
    var seen = {};
    var picks = [];
    for (var i = facts.length - 1; i >= 0 && picks.length < 8; i--) {
      var f = facts[i];
      var title = extractSubjectTitle(f);
      var key = title.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      picks.push({ fact: f, title: title });
    }

    if (sub) sub.textContent = "Showing " + picks.length + " recently graded subjects out of " + fmt(facts.length) + " graded facts — click any card to inspect.";

    grid.innerHTML = picks.map(function (p, idx) {
      var f = p.fact;
      var tier = String(f.tier || f.grade || "ATTESTED").toUpperCase();
      var corp = corpusLabel(D, f.corpus || f.target_corpus);
      var excerpt = String(f.claim || f.summary || f.title || "");
      if (excerpt.length > 120) excerpt = excerpt.slice(0, 117) + "…";
      var explain = TIER_EXPLAIN[tier] || "Graded fact backed by cited evidence.";
      return '<button type="button" class="disc-card" data-disc-idx="' + idx + '">' +
        '<div class="disc-top">' +
          '<span class="disc-corpus">' + esc(corp) + '</span>' +
          '<span class="badge ' + esc(tier) + '" data-grade-explain="' + esc(explain) + '" title="' + esc(explain) + '">' + esc(plainTier(tier)) + '</span>' +
        '</div>' +
        '<strong class="disc-title">' + esc(p.title) + '</strong>' +
        '<span class="disc-excerpt">' + esc(excerpt) + '</span>' +
      '</button>';
    }).join("");

    grid.querySelectorAll(".disc-card").forEach(function (btn, idx) {
      btn.addEventListener("click", function () {
        if (picks[idx]) openFactInInspector(D, picks[idx].fact);
      });
    });
  }

  // ------------------------------------------------------------ I5: Density Toggle (default OFF)
  function wireDensityToggle() {
    var cb = $("toggle-unexamined");
    if (!cb) return;

    var saved = false;
    try {
      var st = JSON.parse(localStorage.getItem("cw_state_v1") || "{}");
      saved = !!st.showUnexamined;
    } catch (e) {}
    cb.checked = saved;

    function apply(val) {
      var orb = window.__CORPUSWEB_EXPLORER__ && window.__CORPUSWEB_EXPLORER__.orbital && window.__CORPUSWEB_EXPLORER__.orbital();
      if (orb && typeof orb.setShowUnexamined === "function") {
        orb.setShowUnexamined(val);
      }
      try {
        var st = JSON.parse(localStorage.getItem("cw_state_v1") || "{}");
        st.showUnexamined = !!val;
        localStorage.setItem("cw_state_v1", JSON.stringify(st));
      } catch (e) {}
    }

    cb.addEventListener("change", function () { apply(cb.checked); });
    // Apply once orbital initializes
    setTimeout(function () { apply(cb.checked); }, 180);
    setTimeout(function () { apply(cb.checked); }, 700);
  }

  // ------------------------------------------------------------ I2: 60-Second Guided Dive
  function wireGuidedDive(D) {
    var trigger = $("btn-guided-dive");
    var bar = $("cw-dive-bar");
    var prog = $("cw-dive-progress");
    var titleEl = $("cw-dive-title");
    var descEl = $("cw-dive-desc");
    var prevBtn = $("cw-dive-prev");
    var nextBtn = $("cw-dive-next");
    var closeBtn = $("cw-dive-close");
    if (!bar) return;

    var bridges = (D.bridges || []).slice().sort(function (a, b) {
      var r = { DOCUMENTED: 0, ATTESTED: 1, ASSERTED: 2, CANDIDATE: 3 };
      return (r[a.tier] ?? 9) - (r[b.tier] ?? 9);
    });
    var topBridge = bridges[0];
    var facts = (D.scout_facts || []).filter(function (f) { return f && (f.claim || f.title || f.subject); });
    var sampleFact = facts[dailyIndex(facts.length)] || facts[0];

    var steps = [
      {
        title: "1. A Corpus Landmass (Silas)",
        desc: "Each nebula cloud is an archive landmass. Node color shows evidence grade (gold Verified, blue Cited); unexamined leads stay hidden until you toggle them on.",
        run: function () {
          var atlasBtn = $("mode-atlas");
          if (atlasBtn) atlasBtn.click();
          if (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.selectLand) {
            window.__CORPUSWEB_MAP__.selectLand("silas", { noScroll: true });
          }
        }
      },
      {
        title: "2. Its Strongest Cross-Corpus Bridge",
        desc: topBridge
          ? "Weighted luminous arcs connect independent archives — here is " + (topBridge.from_label || "our top bridge") + " (" + plainTier(topBridge.tier) + ")."
          : "Weighted luminous arcs connect independent archives by evidence strength.",
        run: function () {
          var atlasBtn = $("mode-atlas");
          if (atlasBtn) atlasBtn.click();
          if (topBridge && window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.selectBridge) {
            window.__CORPUSWEB_MAP__.selectBridge(topBridge.id, { noScroll: true });
          }
        }
      },
      {
        title: "3. Side-by-Side Collision Dossier",
        desc: "Switch to the Collisions lens to inspect evidence quotes, shared motifs, and two-hop threads side by side.",
        run: function () {
          var colBtn = $("mode-collisions");
          if (colBtn) colBtn.click();
        }
      },
      {
        title: "4. A Graded Subject Card — Back to the Map",
        desc: "Every subject card displays its exact grade and cited sources. You are back on the Universe map with your trail ready.",
        run: function () {
          var atlasBtn = $("mode-atlas");
          if (atlasBtn) atlasBtn.click();
          if (sampleFact) openFactInInspector(D, sampleFact);
        }
      }
    ];

    var stepIdx = -1;

    function showStep(i) {
      stepIdx = Math.max(0, Math.min(steps.length - 1, i));
      var st = steps[stepIdx];
      bar.hidden = false;
      if (prog) prog.textContent = "STEP " + (stepIdx + 1) + " OF " + steps.length;
      if (titleEl) titleEl.textContent = st.title;
      if (descEl) descEl.textContent = st.desc;
      if (prevBtn) prevBtn.disabled = stepIdx === 0;
      if (nextBtn) nextBtn.textContent = stepIdx === steps.length - 1 ? "Finish dive ✓" : "Next step →";
      st.run();
    }

    function stopDive() {
      stepIdx = -1;
      bar.hidden = true;
    }

    if (trigger) trigger.addEventListener("click", function () { showStep(0); });
    if (prevBtn) prevBtn.addEventListener("click", function () { if (stepIdx > 0) showStep(stepIdx - 1); });
    if (nextBtn) nextBtn.addEventListener("click", function () {
      if (stepIdx < steps.length - 1) showStep(stepIdx + 1);
      else stopDive();
    });
    if (closeBtn) closeBtn.addEventListener("click", stopDive);

    // Auto-start if ?tour=1 is in URL
    try {
      var q = new URLSearchParams(window.location.search);
      if (q.get("tour") === "1") {
        setTimeout(function () { showStep(0); }, 300);
      }
    } catch (e) {}

    window.__CORPUSWEB_DIVE_STOP__ = stopDive;
  }

  // ------------------------------------------------------------ Q6: Plain-language Grade Popover
  function wireGradePopover() {
    var pop = $("cw-grade-popover");
    if (!pop) return;

    function showFor(el) {
      var msg = el.getAttribute("data-grade-explain") || el.getAttribute("title");
      if (!msg) return;
      // Enhance "Cited · 4/4" style text with plain number translation
      var txt = (el.textContent || "").trim();
      var m = txt.match(/(\d+)\s*\/\s*(\d+)/);
      if (m) {
        msg = m[1] + " of " + m[2] + " independent sources cite this — " + msg;
      }
      pop.textContent = msg;
      pop.hidden = false;
      var rect = el.getBoundingClientRect();
      var pw = Math.min(280, window.innerWidth - 24);
      pop.style.maxWidth = pw + "px";
      var left = Math.max(12, Math.min(window.innerWidth - pw - 12, rect.left + rect.width * 0.5 - pw * 0.5));
      var top = rect.bottom + 8;
      if (top + 60 > window.innerHeight) top = Math.max(12, rect.top - 56);
      pop.style.left = left + "px";
      pop.style.top = top + "px";
    }

    function hide() { pop.hidden = true; }

    document.addEventListener("click", function (ev) {
      var b = ev.target.closest(".badge[data-grade-explain]");
      if (b) { showFor(b); return; }
      hide();
    });
    document.addEventListener("focusin", function (ev) {
      var b = ev.target.closest && ev.target.closest(".badge[data-grade-explain]");
      if (b) showFor(b); else hide();
    });
    window.addEventListener("scroll", hide, { passive: true });
  }

  // ------------------------------------------------------------ Q1 + Q3: State Persistence & Keyboard Basics
  function wirePersistenceAndKeys() {
    // Persist mode switches when user clicks lens buttons
    document.querySelectorAll(".mode-btn[data-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        try {
          var st = JSON.parse(localStorage.getItem("cw_state_v1") || "{}");
          st.mode = btn.getAttribute("data-mode");
          localStorage.setItem("cw_state_v1", JSON.stringify(st));
        } catch (e) {}
      });
    });

    // Restore saved lens mode if no explicit deep link in URL
    try {
      var q = new URLSearchParams(window.location.search);
      var hasExplicit = ["lens", "bridge", "corpus", "q", "node", "dive", "tour"].some(function (k) { return q.has(k); });
      if (!hasExplicit) {
        var st = JSON.parse(localStorage.getItem("cw_state_v1") || "{}");
        if (st.mode && st.mode !== "atlas") {
          var targetBtn = document.querySelector('.mode-btn[data-mode="' + st.mode + '"]');
          if (targetBtn) setTimeout(function () { targetBtn.click(); }, 250);
        }
      }
    } catch (e) {}

    // Q3: Global keyboard basics (/ focuses search, Esc closes dive/search/modal/inspector)
    document.addEventListener("keydown", function (ev) {
      var tag = (ev.target && ev.target.tagName) || "";
      var inpType = (ev.target && ev.target.type || "").toLowerCase();
      var inField = (tag === "INPUT" && inpType !== "checkbox" && inpType !== "radio" && inpType !== "button") || tag === "TEXTAREA" || tag === "SELECT" || (ev.target && ev.target.isContentEditable);

      if (ev.key === "/" && !inField && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        var inp = $("cw-search-input");
        if (inp) {
          ev.preventDefault();
          inp.focus();
          inp.select();
        }
      } else if (ev.key === "Escape") {
        var pop = $("cw-grade-popover");
        if (pop && !pop.hidden) pop.hidden = true;
        var diveBar = $("cw-dive-bar");
        if (diveBar && !diveBar.hidden && window.__CORPUSWEB_DIVE_STOP__) {
          window.__CORPUSWEB_DIVE_STOP__();
          return;
        }
        var sr = $("cw-search-results");
        if (sr && !sr.hidden) {
          sr.hidden = true;
          return;
        }
        var modal = $("cw-modal");
        if (modal && !modal.hidden) {
          var mClose = $("cw-modal-close");
          if (mClose) mClose.click();
          return;
        }
        var iClose = $("insp-close");
        if (iClose && !iClose.hidden) {
          iClose.click();
        }
      }
    });
  }

  function boot(D) {
    if (!D) return;
    renderSinceLastVisit(D);
    renderSubjectOfTheDay(D);
    renderObservatoryActivity(D);
    renderDiscoveriesRail(D);
    wireDensityToggle();
    wireGuidedDive(D);
    wireGradePopover();
    wirePersistenceAndKeys();
  }

  document.addEventListener("corpusweb:snapshot", function (e) { boot(e.detail); });
  if (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.data) {
    boot(window.__CORPUSWEB_MAP__.data);
  }
})();
