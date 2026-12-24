/* Corpus Web — Pass 2 Interactive Explorer
 * Global Search & Filters, Tabbed Landmass Dossiers, Bridge Provenance,
 * Evidence Matrix, Cross-Corpus Path Tracer, Scout/Candidate Tabs,
 * and Shareable Deep Links with Browser History.
 * Pure client-side reads from data/corpus-map-snapshot.json. Zero fabricated data.
 */
(function () {
  "use strict";

  var D = null;
  var INDEX = [];
  var ACTIVE_SEARCH_IDX = -1;
  var CURRENT_MODAL = null;
  var CURRENT_HASH_SUPPRESS = false;

  var GRADE_COLORS = {
    DOCUMENTED: "#f2c14e",
    ATTESTED: "#5ab0ff",
    SCHOLARLY: "#68d8b5",
    MEASURED: "#3fd27a",
    ASSERTED: "#c39bff",
    PATTERN: "#ff9f43",
    REPORTED: "#9aa8c7",
    CANDIDATE: "#b5bfd4"
  };

  function $(id) { return document.getElementById(id); }
  function M() { return window.__CORPUSWEB_MAP__; }
  function FR() { return window.__CORPUSWEB_FRACTAL__; }
  function HX() { return window.__CORPUSWEB_HELIX__; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) { return typeof n === "number" ? n.toLocaleString("en-US") : String(n == null ? "—" : n); }
  function safeUrl(u) { return (typeof u === "string" && /^https:\/\//.test(u)) ? u : null; }
  function corpusName(id) { return M() ? M().corpusName(id) : id; }
  function corpusColor(id) {
    if (!D) return "#c9a86a";
    var lm = (D.landmasses || []).find(function (l) { return l.id === id; });
    return lm ? lm.color : "#b5bfd4";
  }
  function badge(tier) {
    var t = tier || "CANDIDATE";
    var lbl = (M() && M().TIER_LABEL && M().TIER_LABEL[t]) || t;
    return '<span class="badge ' + esc(t) + '">' + esc(lbl) + "</span>";
  }
  function plainTier(tier) {
    var t = String(tier || "CANDIDATE").toUpperCase().replace(/\s*—\s*UNGRADED/i, "").trim();
    var map = { DOCUMENTED: "Verified", ATTESTED: "Cited", ASSERTED: "Claimed", CANDIDATE: "New Lead", SOVEREIGN: "Core Anchor", CORPUS_FACT: "Fact", FACT: "Fact", PROMOTED: "Approved" };
    return map[t] || t;
  }
  function wikiUrl(label) {
    var clean = String(label || "").replace(/\s*—.*$/, "").trim().slice(0, 80);
    return "https://en.wikipedia.org/w/index.php?search=" + encodeURIComponent(clean);
  }
  function cleanPublicText(s) {
    if (!s) return "";
    return String(s)
      .replace(/\bBee(?:'s)?\s+discovery engine\b/gi, "Discovery engine")
      .replace(/(?:\/(?:home|Users)\/[^\s·,;)]+|\b[a-z0-9_.-]+\.(?:db|sqlite3?|jsonl)\b)/gi, "")
      .replace(/\b(?:[a-z0-9-]+\.ts\.net|100\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  }
  function humanKindLabel(k) {
    var s = String(k || "item").toLowerCase();
    if (s === "micro_corpus") return "Archive";
    if (s === "sub_corpus") return "Sub-archive";
    if (s === "scout_fact") return "Graded Fact";
    if (s === "candidate") return "Queued Lead";
    return s.replace(/_/g, " ");
  }
  function sanitizePublicSubtitle(s) {
    if (!s) return "";
    var parts = String(s).split(/\s*[·|]\s*/).map(function (p) { return p.trim(); }).filter(Boolean);
    var kept = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (/\.(?:db|sqlite3?|jsonl)\b/i.test(p)) continue;
      if (/\/(?:home|Users)\//i.test(p)) continue;
      if (/\b(?:sqlite|\.ts\.net|100\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/i.test(p)) continue;
      if (/^(?:(?:subject|node):[a-z0-9_-]+:|(?:nodes|works|id\s+\d+|\d+\s+rows)$)/i.test(p)) continue;
      p = p.replace(/\bmicro_corpus\b/gi, "Archive")
           .replace(/\bsub_corpus\b/gi, "Sub-archive")
           .replace(/\bCORPUS_FACT\b/g, "Graded Fact");
      if (p) kept.push(p);
    }
    return kept.join(" · ");
  }
  function logSearchMiss(rawQ) {
    var term = String(rawQ || "").trim();
    if (term.length < 2) return;
    try {
      var key = "cw_search_misses_v1";
      var list = JSON.parse(localStorage.getItem(key) || "[]");
      if (!Array.isArray(list)) list = [];
      var low = term.toLowerCase();
      var nowIso = new Date().toISOString();
      var found = false;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && String(list[i].q || "").toLowerCase() === low) {
          list[i].count = (list[i].count || 1) + 1;
          list[i].last_at_utc = nowIso;
          found = true;
          break;
        }
      }
      if (!found) list.unshift({ q: term, count: 1, last_at_utc: nowIso });
      localStorage.setItem(key, JSON.stringify(list.slice(0, 100)));
    } catch (e) {}
  }
  function shortDate(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  // ------------------------------------------------------------- deep links & history
  function setHash(hashStr, replace) {
    if (CURRENT_HASH_SUPPRESS) return;
    var next = hashStr ? ("#" + hashStr.replace(/^#/, "")) : "";
    if (window.location.hash === next) return;
    var u = window.location.pathname + window.location.search + next;
    if (replace) history.replaceState({ hash: next }, "", u);
    else history.pushState({ hash: next }, "", u);
  }

  function currentShareUrl() {
    return window.location.href;
  }

  function copyShareLink(btn) {
    var url = currentShareUrl();
    function done() {
      var prev = btn.textContent;
      btn.textContent = "Copied ✓";
      btn.classList.add("copied");
      setTimeout(function () {
        btn.textContent = prev;
        btn.classList.remove("copied");
      }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(function () {
        fallbackCopy(url);
        done();
      });
    } else {
      fallbackCopy(url);
      done();
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (_) {}
    document.body.removeChild(ta);
  }

  function applyHashRoute(fromHistory) {
    if (!D || !M()) return;
    var raw = (window.location.hash || "").replace(/^#/, "");
    if (!raw) {
      closeModal(true);
      if (HX() && HX().getMode() !== "atlas") HX().setMode("atlas", { silent: true });
      return;
    }
    CURRENT_HASH_SUPPRESS = true;
    try {
      var parts = raw.split("&");
      var main = parts[0];
      var extra = {};
      parts.slice(1).forEach(function (kv) {
        var idx = kv.indexOf("=");
        if (idx > 0) extra[decodeURIComponent(kv.slice(0, idx))] = decodeURIComponent(kv.slice(idx + 1));
      });

      if (main === "view=atlas") {
        closeModal(true);
        if (HX() && HX().getMode() !== "atlas") HX().setMode("atlas", { silent: true });
        if (FR() && FR().state().path.length) FR().universe();
        syncAtlasDisplay(true);
      } else if (main === "collisions" || main === "view=collisions" || main === "view=helix" || main.indexOf("helix=") === 0) {
        closeModal(true);
        if (HX()) HX().setMode("collisions", { silent: true, bridgeId: extra.bridge || "", corpusId: extra.corpus || "" });
      } else if (main === "view=cell" || main.indexOf("cell=") === 0) {
        closeModal(true);
        if (HX()) HX().applyHash(raw);
      } else if (main === "matrix") {
        openMatrixModal(true);
      } else if (main.indexOf("path=") === 0) {
        var pair = decodeURIComponent(main.slice(5)).split("__");
        openPathTracerModal(pair[0] || "", pair[1] || "", true);
      } else if (main.indexOf("landmass=") === 0) {
        closeModal(true);
        if (HX() && HX().getMode() !== "atlas") HX().setMode("atlas", { silent: true });
        if (FR() && FR().state().path.length) FR().universe();
        var lid = decodeURIComponent(main.slice(9));
        if ((D.landmasses || []).some(function (l) { return l.id === lid; })) {
          M().selectLand(lid, { silent: true, tab: extra.tab || "overview", noScroll: fromHistory });
        }
      } else if (main.indexOf("bridge=") === 0) {
        closeModal(true);
        if (HX() && HX().getMode() !== "atlas") HX().setMode("atlas", { silent: true });
        if (FR() && FR().state().path.length) FR().universe();
        var bid = decodeURIComponent(main.slice(7));
        if ((D.bridges || []).some(function (b) { return b.id === bid; })) {
          M().selectBridge(bid, { silent: true, noScroll: fromHistory });
        }
      } else if (main.indexOf("pair=") === 0) {
        closeModal(true);
        if (HX() && HX().getMode() !== "atlas") HX().setMode("atlas", { silent: true });
        if (FR() && FR().state().path.length) FR().universe();
        var pp = decodeURIComponent(main.slice(5)).split("__");
        if (pp.length === 2) {
          M().selectPair(M().pairKey(pp[0], pp[1]), { silent: true, noScroll: fromHistory });
        }
      } else if (main.indexOf("node=") === 0) {
        closeModal(true);
        if (HX() && HX().getMode() !== "atlas") HX().setMode("atlas", { silent: true });
        var nid = decodeURIComponent(main.slice(5));
        if (FR() && FR().nodes() && FR().nodes()[nid]) {
          FR().teleport(nid);
        }
      }
    } finally {
      CURRENT_HASH_SUPPRESS = false;
    }
  }

  // ------------------------------------------------------------- helpers for matching fractal nodes
  function findFractalNode(corpus, label) {
    if (!FR() || !FR().nodes) return null;
    var nodes = FR().nodes();
    var target = String(label || "").trim().toLowerCase();
    if (!target) return null;
    var best = null;
    var keys = Object.keys(nodes);
    for (var i = 0; i < keys.length; i++) {
      var n = nodes[keys[i]];
      if (corpus && n.corpus !== corpus) continue;
      var nm = String(n.name || "").trim().toLowerCase();
      if (nm === target) return n;
      if (!best && nm.indexOf(target) !== -1) best = n;
      if (!best && target.indexOf(nm) !== -1 && nm.length >= 4) best = n;
    }
    return best;
  }

  function findFractalLinkForBridge(b) {
    if (!FR() || !FR().links) return null;
    var links = FR().links();
    for (var i = 0; i < links.length; i++) {
      if (links[i].bridge_ref === b.id) return links[i];
    }
    var nA = findFractalNode(b.from_corpus, b.from_label);
    var nB = findFractalNode(b.to_corpus, b.to_label);
    if (nA) return { a: nA.id, b: nB ? nB.id : null };
    if (nB) return { a: nB.id, b: null };
    return null;
  }

  function jumpToNode(nodeId) {
    closeModal(true);
    if (FR() && FR().nodes() && FR().nodes()[nodeId]) {
      FR().teleport(nodeId);
      setHash("node=" + encodeURIComponent(nodeId));
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------- bar & stacked chart renderers
  function renderBarChart(entries, color, opts) {
    if (!entries || !entries.length) return '<p class="muted">No breakdown data available.</p>';
    var max = 0;
    var total = 0;
    entries.forEach(function (e) { if (e.value > max) max = e.value; total += e.value; });
    if (!max) return '<p class="muted">All counts are zero.</p>';
    var showPct = opts && opts.showPct;
    return '<div class="bar-chart">' + entries.map(function (e) {
      var w = Math.max(2, Math.round((e.value / max) * 100));
      var pct = total ? Math.round((e.value / total) * 100) : 0;
      var c = e.color || color || "#f2c14e";
      return '<div class="bar-row">' +
        '<div class="bar-meta"><span class="bar-label">' + esc(e.label) + '</span>' +
        '<span class="bar-val">' + esc(fmt(e.value)) + (showPct ? ' <small>(' + pct + '%)</small>' : "") + '</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + w + '%;background:' + esc(c) + '"></div></div>' +
        '</div>';
    }).join("") + "</div>";
  }

  function renderStackedBar(obj) {
    var keys = Object.keys(obj || {}).filter(function (k) { return obj[k] > 0; });
    if (!keys.length) return '<p class="muted">No graded claims recorded yet.</p>';
    var total = keys.reduce(function (s, k) { return s + obj[k]; }, 0);
    keys.sort(function (a, b) { return obj[b] - obj[a]; });
    var segs = keys.map(function (k) {
      var pct = (obj[k] / total) * 100;
      var col = GRADE_COLORS[k.toUpperCase()] || "#8fa2c9";
      return '<div class="stack-seg" style="width:' + pct.toFixed(2) + '%;background:' + col + '" title="' + esc(k + ": " + fmt(obj[k]) + " (" + Math.round(pct) + "%)") + '"></div>';
    }).join("");
    var legend = keys.map(function (k) {
      var col = GRADE_COLORS[k.toUpperCase()] || "#8fa2c9";
      var pct = Math.round((obj[k] / total) * 100);
      return '<span class="stack-leg-item"><i style="background:' + col + '"></i><strong>' + esc(k) + '</strong> ' + fmt(obj[k]) + ' <small>(' + pct + '%)</small></span>';
    }).join("");
    return '<div class="stack-wrap"><div class="stack-bar" role="img" aria-label="Grade breakdown">' + segs + '</div><div class="stack-legend">' + legend + '</div></div>';
  }

  // ------------------------------------------------------------- 1. GLOBAL SEARCH & FILTERS
  function buildSearchIndex() {
    INDEX = [];
    if (!D) return;

    (D.landmasses || []).forEach(function (l) {
      INDEX.push({
        type: "landmass",
        id: l.id,
        title: l.name,
        subtitle: l.subtitle || "Corpus landmass",
        corpus: l.id,
        kind: "landmass",
        tier: l.sovereign ? "DOCUMENTED" : "ALL",
        searchText: (l.name + " " + (l.subtitle || "") + " " + (l.blurb || "")).toLowerCase()
      });
    });

    (D.bridges || []).forEach(function (b) {
      var lbl = b.from_label === b.to_label ? b.from_label : (b.from_label + " ↔ " + b.to_label);
      INDEX.push({
        type: "bridge",
        id: b.id,
        title: lbl,
        subtitle: corpusName(b.from_corpus) + " ↔ " + corpusName(b.to_corpus) + (b.collision_score != null ? " · Score " + b.collision_score : ""),
        corpus: b.from_corpus,
        corpus2: b.to_corpus,
        kind: "bridge",
        tier: b.tier || "CANDIDATE",
        searchText: (lbl + " " + (b.why || "") + " " + b.from_corpus + " " + b.to_corpus + " " + (b.from_ref || "") + " " + (b.to_ref || "")).toLowerCase()
      });
    });

    ((D.fractal && D.fractal.nodes) || []).forEach(function (n) {
      var safeCite = sanitizePublicSubtitle(n.cite || "");
      INDEX.push({
        type: "node",
        id: n.id,
        title: cleanPublicText(n.name || n.id),
        subtitle: sanitizePublicSubtitle(corpusName(n.corpus) + " · " + humanKindLabel(n.kind || "node") + (safeCite ? " · " + safeCite : "")),
        corpus: n.corpus || "other",
        kind: n.kind || "node",
        tier: n.tier || "CANDIDATE",
        searchText: ((n.name || "") + " " + (n.subtitle || "") + " " + safeCite + " " + (n.desc || "") + " " + (n.note || "") + " " + (n.meaning || "") + " " + (n.role || "") + " " + (n.era || "") + " " + ((n.phenomena || []).join(" "))).toLowerCase()
      });
    });

    ((D.silas && D.silas.public_themes) || []).forEach(function (t) {
      INDEX.push({
        type: "theme",
        id: t.id,
        title: t.name,
        subtitle: "Silas · Verified public theme",
        corpus: "silas",
        kind: "theme",
        tier: "DOCUMENTED",
        searchText: (t.name + " " + t.id + " silas theme").toLowerCase()
      });
    });

    ((D.silas && D.silas.candidate_leads) || []).forEach(function (c) {
      INDEX.push({
        type: "silas_lead",
        id: c.id,
        title: c.title,
        subtitle: "Silas · New Lead",
        corpus: "silas",
        kind: "candidate",
        tier: "CANDIDATE",
        url: safeUrl(c.url),
        searchText: (c.title + " silas lead").toLowerCase()
      });
    });

    (D.scout_facts || []).forEach(function (sf) {
      var outcome = String(sf.graded_outcome || sf.status || "").trim();
      var isGradedFact = outcome === "CORPUS_FACT" || outcome === "Fact" || outcome.toUpperCase() === "FACT";
      var corpLabel = sf.target_corpus ? corpusName(sf.target_corpus) : "General archive";
      INDEX.push({
        type: "scout_fact",
        id: sf.id,
        title: cleanPublicText(sf.title),
        subtitle: sanitizePublicSubtitle("Graded fact · " + corpLabel + (isGradedFact ? " · Verified Fact" : "")),
        corpus: sf.target_corpus || "other",
        kind: "scout_fact",
        tier: isGradedFact ? "CORPUS_FACT" : "CANDIDATE",
        url: safeUrl(sf.url),
        searchText: (sf.title + " " + corpLabel + " " + (sf.target_corpus || "") + " " + outcome).toLowerCase()
      });
    });

    (D.recent_candidates || []).forEach(function (rc) {
      INDEX.push({
        type: "candidate",
        id: rc.id,
        title: rc.title,
        subtitle: "Recent candidate · " + (rc.target_corpus || "unassigned") + " · " + (rc.channel || ""),
        corpus: rc.target_corpus || "other",
        kind: "candidate",
        tier: rc.tier || "CANDIDATE",
        url: safeUrl(rc.url),
        searchText: (rc.title + " " + (rc.target_corpus || "") + " " + (rc.channel || "")).toLowerCase()
      });
    });

    populateSearchFilterOptions();
  }

  function populateSearchFilterOptions() {
    var cSel = $("cw-filter-corpus");
    var kSel = $("cw-filter-kind");
    if (!cSel || !kSel) return;

    cSel.innerHTML = '<option value="ALL">All corpora</option>' +
      (D.landmasses || []).map(function (l) {
        return '<option value="' + esc(l.id) + '">' + esc(l.name) + "</option>";
      }).join("");

    var kinds = {};
    INDEX.forEach(function (it) { if (it.kind) kinds[it.kind] = (kinds[it.kind] || 0) + 1; });
    var sortedKinds = Object.keys(kinds).sort(function (a, b) { return kinds[b] - kinds[a]; });
    kSel.innerHTML = '<option value="ALL">All kinds</option>' +
      sortedKinds.map(function (k) {
        return '<option value="' + esc(k) + '">' + esc(k.replace(/_/g, " ")) + " (" + kinds[k] + ")</option>";
      }).join("");
  }

  function normSearchStr(s) {
    return String(s || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function editDistanceMax(a, b, maxD) {
    if (Math.abs(a.length - b.length) > maxD) return maxD + 1;
    var prev = [], curr = [];
    for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      curr[0] = i;
      var rowMin = curr[0];
      for (var k = 1; k <= b.length; k++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(k - 1) ? 0 : 1;
        curr[k] = Math.min(prev[k] + 1, curr[k - 1] + 1, prev[k - 1] + cost);
        if (curr[k] < rowMin) rowMin = curr[k];
      }
      if (rowMin > maxD) return maxD + 1;
      var tmp = prev; prev = curr; curr = tmp;
    }
    return prev[b.length];
  }

  var SEARCH_ALIASES = {
    "book of the law": ["thelema", "crowley"],
    "liber al": ["thelema", "crowley"],
    "aleister": ["crowley", "thelema"],
    "john dee": ["enochian", "crowley"],
    "knights templar": ["templar"],
    "solomon temple": ["solomon"],
    "king solomon": ["solomon"]
  };

  function getWatchedTopics() {
    try { return JSON.parse(localStorage.getItem("cw_watched_topics") || "[]"); } catch (e) { return []; }
  }
  function saveWatchedTopics(list) {
    try { localStorage.setItem("cw_watched_topics", JSON.stringify(list.slice(0, 20))); } catch (e) {}
  }

  function humanTypeLabel(t) {
    if (t === "scout_fact") return "Graded Fact";
    if (t === "candidate") return "Queued Lead";
    if (t === "silas_lead") return "Silas Lead";
    if (t === "landmass") return "Corpus";
    if (t === "bridge") return "Bridge";
    if (t === "theme") return "Theme";
    return String(t || "Item").replace(/_/g, " ");
  }

  function runSearch() {
    var inp = $("cw-search-input");
    var box = $("cw-search-results");
    var clr = $("cw-search-clear");
    if (!inp || !box) return;

    var rawQ = inp.value.trim();
    var q = normSearchStr(rawQ);
    var corpus = $("cw-filter-corpus").value;
    var kind = $("cw-filter-kind").value;
    var tier = $("cw-filter-tier").value;
    clr.hidden = !rawQ && corpus === "ALL" && kind === "ALL" && tier === "ALL";

    if (!rawQ && corpus === "ALL" && kind === "ALL" && tier === "ALL") {
      box.hidden = true;
      inp.setAttribute("aria-expanded", "false");
      ACTIVE_SEARCH_IDX = -1;
      return;
    }

    var terms = q ? q.split(/\s+/).filter(Boolean) : [];
    var aliasTerms = SEARCH_ALIASES[q] || [];
    var matches = [];
    var fuzzyUsed = false;

    for (var i = 0; i < INDEX.length; i++) {
      var it = INDEX[i];
      if (!it._normText) it._normText = normSearchStr(it.searchText + " " + it.title);
      if (corpus !== "ALL" && it.corpus !== corpus && it.corpus2 !== corpus) continue;
      if (kind !== "ALL" && it.kind !== kind) continue;
      if (tier !== "ALL" && it.tier !== tier && !(tier === "ATTESTED" && it.tier === "CORPUS_FACT")) continue;
      if (terms.length) {
        var ok = true;
        for (var j = 0; j < terms.length; j++) {
          if (it._normText.indexOf(terms[j]) === -1) { ok = false; break; }
        }
        if (!ok && aliasTerms.length) {
          ok = aliasTerms.some(function (at) { return it._normText.indexOf(at) !== -1; });
        }
        if (!ok) continue;
      }
      var score = 0;
      if (it.type === "landmass") score += 40;
      else if (it.type === "bridge") score += 30;
      else if (it.type === "theme") score += 20;
      else if (it.type === "scout_fact") score += 16;
      var normTitle = normSearchStr(it.title);
      if (q && normTitle.indexOf(q) === 0) score += 50;
      else if (q && normTitle.indexOf(q) !== -1) score += 25;
      matches.push({ item: it, score: score });
    }

    // Fuzzy fallback on titles if exact/alias yielded 0 results
    if (!matches.length && terms.length) {
      var mainTerm = terms.find(function (t) { return t.length >= 4; }) || terms[0];
      if (mainTerm && mainTerm.length >= 4) {
        var maxDist = mainTerm.length >= 7 ? 2 : 1;
        for (var fi = 0; fi < INDEX.length; fi++) {
          var fit = INDEX[fi];
          if (corpus !== "ALL" && fit.corpus !== corpus && fit.corpus2 !== corpus) continue;
          if (kind !== "ALL" && fit.kind !== kind) continue;
          if (tier !== "ALL" && fit.tier !== tier && !(tier === "ATTESTED" && fit.tier === "CORPUS_FACT")) continue;
          var titleWords = normSearchStr(fit.title).split(/\s+/);
          var hit = false;
          for (var wi = 0; wi < titleWords.length; wi++) {
            var w = titleWords[wi];
            if (w.length < 4) continue;
            if (w.indexOf(mainTerm) === 0 || editDistanceMax(mainTerm, w, maxDist) <= maxDist) {
              hit = true;
              break;
            }
          }
          if (hit) {
            fuzzyUsed = true;
            matches.push({ item: fit, score: fit.type === "bridge" ? 28 : (fit.type === "scout_fact" ? 20 : 12) });
          }
        }
      }
    }

    matches.sort(function (a, b) { return b.score - a.score; });
    var total = matches.length;
    var shown = matches.slice(0, 40);
    ACTIVE_SEARCH_IDX = -1;

    if (!shown.length) {
      logSearchMiss(rawQ);
      // Graceful empty-results state (I3 & B6): watch subject, queue activity, and verified archive highlights
      var relatedCorpora = ["occult", "ancient-history", "apocrypha-myth", "deep-history", "religion"];
      if (/music|song|sound|band/i.test(rawQ)) relatedCorpora = ["music", "pop", "sigil"];
      else if (/ufo|uap|alien|craft/i.test(rawQ)) relatedCorpora = ["uap-strangeness", "science", "consciousness"];
      else if (/bible|hebrew|greek|scripture|gospel/i.test(rawQ)) relatedCorpora = ["silas", "religion", "apocrypha-myth"];

      var nearest = [];
      for (var ni = 0; ni < INDEX.length && nearest.length < 5; ni++) {
        var nit = INDEX[ni];
        if ((nit.type === "bridge" || nit.type === "scout_fact" || nit.type === "theme") &&
            (relatedCorpora.indexOf(nit.corpus) !== -1 || relatedCorpora.indexOf(nit.corpus2) !== -1)) {
          nearest.push(nit);
        }
      }
      var byCorp = (D && D.counters && D.counters.web_candidates_by_target_corpus) || {};
      var queueChips = relatedCorpora
        .filter(function (cid) { return byCorp[cid]; })
        .slice(0, 3)
        .map(function (cid) { return esc(corpusName(cid)) + " (" + fmt(byCorp[cid]) + " queued)"; })
        .join(" · ");

      var watched = getWatchedTopics();
      var alreadyWatched = watched.some(function (w) { return w.toLowerCase() === rawQ.toLowerCase(); });

      box.innerHTML =
        '<div class="sr-empty-rich">' +
          '<div class="sr-empty-head">' +
            '<strong>No verified entries yet for “' + esc(rawQ) + '” — watch this subject.</strong>' +
            '<p class="muted">This topic is not yet indexed in the 18 public archives. You can watch it on this browser or explore nearby graded subjects below.</p>' +
          '</div>' +
          '<div class="sr-watch-row">' +
            '<button type="button" class="sr-watch-btn" id="sr-watch-btn" ' + (alreadyWatched ? 'disabled' : '') + '>' +
              (alreadyWatched ? '✓ Watching “' + esc(rawQ) + '” on this browser' : '+ Watch “' + esc(rawQ) + '”') +
            '</button>' +
            '<span class="sr-watch-note" id="sr-watch-note">' +
              (alreadyWatched ? "Saved locally — we'll highlight it if it appears in a future snapshot." : "Saved locally in your browser — highlights automatically if ingested later.") +
            '</span>' +
          '</div>' +
          (queueChips ? '<div class="sr-queue-line"><strong>In the examination queue on related corpora:</strong> ' + queueChips + '</div>' : '') +
          (nearest.length
            ? '<div class="sr-nearest-head">Explore verified highlights from related archives</div><ul class="sr-list">' +
                nearest.map(function (nit, idx) {
                  return '<li><button type="button" class="sr-item" role="option" data-sr-near="' + idx + '">' +
                    '<span class="sr-top"><span class="sr-type">' + esc(humanTypeLabel(nit.type)) + '</span>' +
                    (nit.tier && nit.tier !== "ALL" ? badge(nit.tier) : "") + '</span>' +
                    '<strong class="sr-title">' + esc(nit.title) + '</strong>' +
                    '<span class="sr-sub">' + esc(nit.subtitle) + '</span>' +
                    '</button></li>';
                }).join("") + '</ul>'
            : '') +
        '</div>';

      var watchBtn = $("sr-watch-btn");
      if (watchBtn && rawQ) {
        watchBtn.addEventListener("click", function () {
          var list = getWatchedTopics();
          if (!list.some(function (w) { return w.toLowerCase() === rawQ.toLowerCase(); })) {
            list.unshift(rawQ);
            saveWatchedTopics(list);
          }
          watchBtn.disabled = true;
          watchBtn.textContent = "✓ Watching “" + rawQ + "” on this browser";
          var note = $("sr-watch-note");
          if (note) note.textContent = "Saved locally — we'll highlight it if it appears in a future snapshot.";
        });
      }
      box.querySelectorAll("[data-sr-near]").forEach(function (btn, idx) {
        btn.addEventListener("click", function () { activateSearchItem(nearest[idx]); });
      });
    } else {
      box.innerHTML = '<div class="sr-head"><span>' + fmt(total) + ' match' + (total === 1 ? "" : "es") +
        (fuzzyUsed ? " (fuzzy match)" : "") + (total > 40 ? " · showing top 40" : "") +
        '</span><span class="muted">Click any item to drill down · Esc to close</span></div>' +
        '<ul class="sr-list">' + shown.map(function (m, idx) {
          var it = m.item;
          return '<li><button type="button" class="sr-item" role="option" data-sr-idx="' + idx + '">' +
            '<span class="sr-top"><span class="sr-type">' + esc(humanTypeLabel(it.type)) + '</span>' +
            (it.tier && it.tier !== "ALL" ? badge(it.tier) : "") + '</span>' +
            '<strong class="sr-title">' + esc(it.title) + '</strong>' +
            '<span class="sr-sub">' + esc(it.subtitle) + '</span>' +
            '</button></li>';
        }).join("") + "</ul>";

      box.querySelectorAll(".sr-item").forEach(function (btn, idx) {
        btn.addEventListener("click", function () {
          activateSearchItem(shown[idx].item);
        });
      });
    }

    box.hidden = false;
    inp.setAttribute("aria-expanded", "true");
    announce(matches.length + " search result" + (matches.length === 1 ? "" : "s") + " for " + rawQ);
    box._shown = shown;
  }

  function closeSearch() {
    var box = $("cw-search-results");
    var inp = $("cw-search-input");
    if (box) box.hidden = true;
    if (inp) inp.setAttribute("aria-expanded", "false");
    ACTIVE_SEARCH_IDX = -1;
  }

  function activateSearchItem(it) {
    closeSearch();
    if (!it) return;
    if (it.type === "landmass") {
      if (FR() && FR().state().path.length) FR().universe();
      M().selectLand(it.id);
    } else if (it.type === "bridge") {
      if (FR() && FR().state().path.length) FR().universe();
      M().selectBridge(it.id);
    } else if (it.type === "node") {
      jumpToNode(it.id);
    } else if (it.type === "theme") {
      var fn = findFractalNode("silas", it.title);
      if (fn) jumpToNode(fn.id);
      else {
        if (FR() && FR().state().path.length) FR().universe();
        M().selectLand("silas", { tab: "breakdown" });
      }
    } else if (it.type === "silas_lead") {
      if (FR() && FR().state().path.length) FR().universe();
      M().selectLand("silas", { tab: "leads" });
    } else if (it.type === "scout_fact") {
      switchBottomTab("scout");
      var el = $("explorer-bottom");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      var sfInput = $("scout-search");
      if (sfInput) { sfInput.value = it.title.slice(0, 32); sfInput.dispatchEvent(new Event("input")); }
    } else if (it.type === "candidate") {
      switchBottomTab("candidates");
      var el2 = $("explorer-bottom");
      if (el2) el2.scrollIntoView({ behavior: "smooth", block: "start" });
      var rcInput = $("cand-search");
      if (rcInput) { rcInput.value = it.title.slice(0, 32); rcInput.dispatchEvent(new Event("input")); }
    }
  }

  function wireSearch() {
    var inp = $("cw-search-input");
    var clr = $("cw-search-clear");
    if (!inp) return;

    inp.addEventListener("input", runSearch);
    inp.addEventListener("focus", function () {
      if (inp.value.trim() || $("cw-filter-corpus").value !== "ALL" || $("cw-filter-kind").value !== "ALL" || $("cw-filter-tier").value !== "ALL") runSearch();
    });
    $("cw-filter-corpus").addEventListener("change", runSearch);
    $("cw-filter-kind").addEventListener("change", runSearch);
    $("cw-filter-tier").addEventListener("change", runSearch);

    clr.addEventListener("click", function () {
      inp.value = "";
      $("cw-filter-corpus").value = "ALL";
      $("cw-filter-kind").value = "ALL";
      $("cw-filter-tier").value = "ALL";
      clr.hidden = true;
      closeSearch();
      inp.focus();
    });

    inp.addEventListener("keydown", function (e) {
      var box = $("cw-search-results");
      if (!box || box.hidden) return;
      var btns = box.querySelectorAll(".sr-item");
      if (e.key === "ArrowDown") {
        e.preventDefault();
        ACTIVE_SEARCH_IDX = Math.min(btns.length - 1, ACTIVE_SEARCH_IDX + 1);
        highlightSearchIdx(btns);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        ACTIVE_SEARCH_IDX = Math.max(0, ACTIVE_SEARCH_IDX - 1);
        highlightSearchIdx(btns);
      } else if (e.key === "Enter" && ACTIVE_SEARCH_IDX >= 0 && box._shown && box._shown[ACTIVE_SEARCH_IDX]) {
        e.preventDefault();
        activateSearchItem(box._shown[ACTIVE_SEARCH_IDX].item);
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeSearch();
        inp.blur();
      }
    });

    document.addEventListener("click", function (e) {
      var bar = $("cw-search-bar");
      if (bar && !bar.contains(e.target)) closeSearch();
    });

    document.addEventListener("keydown", function (e) {
      var tag = (document.activeElement && document.activeElement.tagName || "").toLowerCase();
      var inField = tag === "input" || tag === "textarea" || tag === "select" || (document.activeElement && document.activeElement.isContentEditable);

      if (e.key === "Escape") {
        if (CURRENT_MODAL) { e.preventDefault(); closeModal(false); return; }
        if (HX() && HX().closeOverlays && HX().closeOverlays()) { e.preventDefault(); return; }
        var sr = $("cw-search-results");
        if (sr && !sr.hidden) { e.preventDefault(); closeSearch(); if (document.activeElement === inp) inp.blur(); return; }
        var fr = FR();
        if (fr && fr.state && fr.state().path.length > 0) { e.preventDefault(); fr.up(); return; }
        if (M() && M().selected && M().selected()) { e.preventDefault(); M().clearSelection(); return; }
        return;
      }

      if (inField || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "1") {
        if (HX()) { e.preventDefault(); HX().setMode("atlas"); }
      } else if (e.key === "2") {
        if (HX()) { e.preventDefault(); HX().setMode("cell"); }
      } else if (e.key === "3") {
        if (HX()) { e.preventDefault(); HX().setMode("collisions"); }
      } else if (e.key === "/") {
        e.preventDefault();
        inp.focus();
        inp.select();
      } else if (e.key === "?") {
        e.preventDefault();
        if (CURRENT_MODAL === "KEYBOARD SHORTCUTS") closeModal(false);
        else openShortcutsModal();
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        openMatrixModal(false);
      } else if (e.key === "p" || e.key === "P") {
        e.preventDefault();
        openPathTracerModal("music", "silas", false);
      } else if (e.key === "f" || e.key === "F" || e.key === "0") {
        if (FR() && FR().resetCamera) { e.preventDefault(); FR().resetCamera(false); announce("Map view reset to 100%"); }
      } else if (e.key === "+" || e.key === "=") {
        if (FR() && FR().zoomIn) { e.preventDefault(); FR().zoomIn(); }
      } else if (e.key === "-" || e.key === "_") {
        if (FR() && FR().zoomOut) { e.preventDefault(); FR().zoomOut(); }
      } else if (e.key === "[") {
        if (HX() && HX().getMode && HX().getMode() === "helix" && HX().stepRung && HX().stepRung(-1)) { e.preventDefault(); return; }
        if (stepInspector(-1)) e.preventDefault();
      } else if (e.key === "]") {
        if (HX() && HX().getMode && HX().getMode() === "helix" && HX().stepRung && HX().stepRung(1)) { e.preventDefault(); return; }
        if (stepInspector(1)) e.preventDefault();
      }
    });
  }

  function highlightSearchIdx(btns) {
    btns.forEach(function (b, i) {
      b.classList.toggle("active", i === ACTIVE_SEARCH_IDX);
      if (i === ACTIVE_SEARCH_IDX) b.scrollIntoView({ block: "nearest" });
    });
  }

  // ------------------------------------------------------------- 2. RICH TABBED LANDMASS DOSSIER
  function renderWeatherHonestyCard() {
    var wr = D && D.fractal && D.fractal.weather_report;
    if (!wr) return "";
    var negBadges = [
      { label: "HAARP mentions", found: wr.haarp_found },
      { label: "Cloud seeding", found: wr.cloud_seeding_found },
      { label: "Chemtrails", found: wr.chemtrails_found }
    ].map(function (x) {
      return '<span class="honesty-pill ' + (x.found ? "found" : "absent") + '">' + esc(x.label) + ": <strong>" + (x.found ? "Found" : "0 rows") + "</strong></span>";
    }).join("");

    var termEntries = Object.keys(wr.confessionals_term_hits || {}).map(function (k) {
      return { label: k, value: wr.confessionals_term_hits[k] };
    }).sort(function (a, b) { return b.value - a.value; });

    var html = '<div class="honesty-card">';
    html += '<div class="honesty-card-head"><span class="badge DOCUMENTED">HONEST NEGATIVE RESULT</span><strong>Weather &amp; Geoengineering Audit</strong></div>';
    html += '<div class="honesty-pills">' + negBadges + "</div>";
    if (wr.notes && wr.notes.length) {
      html += '<ul class="honesty-notes">' + wr.notes.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") + "</ul>";
    }
    if (termEntries.length) {
      html += '<h4>Confessionals weather term hits</h4>' + renderBarChart(termEntries, "#5ab0ff");
    }
    var quickLinks = [];
    if (wr.history_weather_node) quickLinks.push('<button type="button" class="chip-btn" data-jump-node="' + esc(wr.history_weather_node) + '">History: Weather forecasting →</button>');
    if (wr.science_weather_node) quickLinks.push('<button type="button" class="chip-btn" data-jump-node="' + esc(wr.science_weather_node) + '">Science: Spiral structure →</button>');
    if (quickLinks.length) html += '<div class="chip-row">' + quickLinks.join("") + "</div>";
    html += "</div>";
    return html;
  }

  function renderBridgeCard(b) {
    var lbl = b.from_label === b.to_label ? b.from_label : (b.from_label + " ↔ " + b.to_label);
    var route = corpusName(b.from_corpus) + " ↔ " + corpusName(b.to_corpus);
    return '<li><button type="button" class="rich-bridge-btn" data-open-bridge="' + esc(b.id) + '">' +
      '<div class="rb-top">' + badge(b.tier) +
      (b.collision_score != null ? '<span class="score-pill">Score ' + esc(b.collision_score) + '/100</span>' : "") +
      '</div>' +
      '<strong class="rb-title">' + esc(lbl) + '</strong>' +
      '<span class="rb-route">' + esc(route) + (b.origin ? ' · ' + esc(b.origin) : "") + '</span>' +
      (b.why ? '<span class="rb-why">' + esc(cleanPublicText(b.why)) + '</span>' : "") +
      '</button></li>';
  }

  function renderLandDossier(id, activeTab) {
    var l = (D.landmasses || []).find(function (x) { return x.id === id; });
    if (!l) return false;
    var tab = activeTab || "overview";
    var touching = (D.bridges || []).filter(function (b) { return b.from_corpus === id || b.to_corpus === id; });
    var tier = M().tier();
    var shownBridges = touching.filter(function (b) { return tier === "ALL" || b.tier === tier; });

    var sfMatches = (D.scout_facts || []).filter(function (x) { return x.target_corpus === id || (id === "history" && x.target_corpus === "half-life"); });
    var rcMatches = (D.recent_candidates || []).filter(function (x) { return x.target_corpus === id || (id === "history" && x.target_corpus === "half-life"); });
    var silasLeads = id === "silas" ? (D.silas.candidate_leads || []) : [];
    var leadsCount = silasLeads.length + sfMatches.length + rcMatches.length;

    $("insp-kicker").textContent = l.sovereign ? "CORE ANCHOR CORPUS" : "CORPUS SUMMARY";
    $("insp-close").hidden = false;
    $("insp-copy-link").hidden = false;

    var html = '<div class="dossier-head">';
    html += '<h2><span class="corpus-dot" style="background:' + esc(l.color) + '"></span>' + esc(l.name) + "</h2>";
    html += '<p class="dossier-sub">' + esc(l.subtitle || "") + "</p>";
    html += '<div class="dossier-actions">' +
      '<button type="button" class="btn-dive-big" data-dive-cell="' + esc(l.id) + '">◎ Dive Inside Cell →</button>' +
      '<button type="button" class="btn-outline" data-trace-from="' + esc(l.id) + '">⇄ Trace path</button>' +
      '</div>';
    html += '<div class="dossier-tabs" role="tablist" aria-label="Landmass dossier sections">' +
      '<button type="button" class="d-tab' + (tab === "overview" ? " active" : "") + '" role="tab" aria-selected="' + (tab === "overview") + '" data-dtab="overview">Overview</button>' +
      '<button type="button" class="d-tab' + (tab === "breakdown" ? " active" : "") + '" role="tab" aria-selected="' + (tab === "breakdown") + '" data-dtab="breakdown">Breakdown</button>' +
      '<button type="button" class="d-tab' + (tab === "bridges" ? " active" : "") + '" role="tab" aria-selected="' + (tab === "bridges") + '" data-dtab="bridges">Bridges <small>' + shownBridges.length + '</small></button>' +
      '<button type="button" class="d-tab' + (tab === "leads" ? " active" : "") + '" role="tab" aria-selected="' + (tab === "leads") + '" data-dtab="leads">Leads <small>' + leadsCount + '</small></button>' +
      '</div></div>';

    html += '<div class="dossier-panel">';

    if (tab === "overview") {
      if (l.sovereign) {
        html += '<p class="callout">Sovereign corpus with its own manuscript proof standard. A Cross-Corpus Web edge touching Silas never promotes anything inside Silas.</p>';
      }
      html += '<p class="dossier-blurb">' + esc(l.blurb || "") + "</p>";
      if (l.stats && l.stats.length) {
        html += '<div class="kpi-grid">' + l.stats.map(function (st) {
          return '<div class="kpi-card"><strong>' + esc(fmt(st.value)) + '</strong><span>' + esc(st.label) + '</span></div>';
        }).join("") + "</div>";
      }
      if (typeof l.candidates_targeted === "number") {
        html += '<p class="muted">' + fmt(l.candidates_targeted) + ' incoming leads name this corpus as their target — all <strong>New Lead</strong>.</p>';
      }
      if (id === "science" || id === "history" || id === "confessionals") {
        html += renderWeatherHonestyCard();
      }
      if (id === "silas" && D.discovery_engine && D.discovery_engine.present) {
        var eng = D.discovery_engine;
        html += '<h3>Silas discovery sweeps</h3><div class="kpi-grid">' +
          '<div class="kpi-card"><strong>' + fmt(eng.silas_open_thematic_leads) + '</strong><span>Open thematic leads</span></div>' +
          '<div class="kpi-card"><strong>' + fmt(eng.silas_rare_lemma_leads) + '</strong><span>Rare lemma leads</span></div>' +
          '<div class="kpi-card"><strong>' + fmt(eng.silas_cooccurrence_leads) + '</strong><span>Co-occurrence leads</span></div>' +
          '</div><p class="muted">All automated leads remain New Lead until editorial review.</p>';
      }
    } else if (tab === "breakdown") {
      if (id === "silas" && l.detail) {
        var det = l.detail;
        if (det.parse_by_corpus) {
          var oshb = det.parse_by_corpus.OSHB || 0;
          var mgnt = det.parse_by_corpus.MorphGNT || 0;
          var pTot = oshb + mgnt || 1;
          var oPct = Math.round((oshb / pTot) * 100);
          var gPct = 100 - oPct;
          html += '<h3>Original-Language Parse Split (' + fmt(oshb + mgnt) + ')</h3>';
          html += '<div class="split-bar-wrap">' +
            '<div class="stack-bar"><div class="stack-seg" style="width:' + oPct + '%;background:#f2c14e"></div><div class="stack-seg" style="width:' + gPct + '%;background:#5ab0ff"></div></div>' +
            '<div class="stack-legend">' +
            '<span class="stack-leg-item"><i style="background:#f2c14e"></i><strong>OSHB Hebrew OT</strong> ' + fmt(oshb) + ' <small>(' + oPct + '%)</small></span>' +
            '<span class="stack-leg-item"><i style="background:#5ab0ff"></i><strong>MorphGNT Greek NT</strong> ' + fmt(mgnt) + ' <small>(' + gPct + '%)</small></span>' +
            '</div></div>';
        }
        if (det.nodes_by_kind) {
          var nk = Object.keys(det.nodes_by_kind).map(function (k) { return { label: k, value: det.nodes_by_kind[k] }; }).sort(function (a, b) { return b.value - a.value; });
          html += '<h3>Nodes by Kind (' + fmt(D.silas.counts.nodes) + ')</h3>' + renderBarChart(nk, "#f2c14e", { showPct: true });
        }
        if (det.texts_by_version) {
          var tv = Object.keys(det.texts_by_version).map(function (k) { return { label: k, value: det.texts_by_version[k] }; }).sort(function (a, b) { return b.value - a.value; });
          html += '<h3>Texts by Version (' + fmt(D.silas.counts.texts) + ')</h3>' + renderBarChart(tv, "#68d8b5");
        }
        if (det.verified_edges_by_class) {
          var ve = Object.keys(det.verified_edges_by_class).map(function (k) { return { label: k.replace(/_/g, " "), value: det.verified_edges_by_class[k] }; }).sort(function (a, b) { return b.value - a.value; }).slice(0, 12);
          html += '<h3>Verified Edges by Class (top 12)</h3>' + renderBarChart(ve, "#c39bff");
        }
        var themes = (D.silas && D.silas.public_themes) || [];
        html += '<h3>Public-Safe Verified Themes (' + themes.length + ' of ' + fmt(D.silas.counts.themes_verified) + ')</h3>';
        html += '<input type="search" class="theme-search" id="dossier-theme-search" placeholder="Filter 63 Silas themes (e.g. Genesis, Enoch, Spirit)…">';
        html += '<ul class="clickable-theme-list" id="dossier-theme-list">' + themes.map(function (t) {
          return '<li><button type="button" class="theme-chip-btn" data-theme-name="' + esc(t.name) + '"><span>' + esc(t.name) + '</span><small>Inspect →</small></button></li>';
        }).join("") + '</ul>';
        html += '<p class="muted">' + fmt(D.silas.counts.themes_withheld_personal_or_internal) + ' personal or internal desk themes are withheld from public view.</p>';
      } else if (id === "confessionals" && l.episodes_by_account) {
        var ep = Object.keys(l.episodes_by_account).map(function (k) { return { label: k.replace(/-/g, " "), value: l.episodes_by_account[k] }; }).sort(function (a, b) { return b.value - a.value; });
        html += '<h3>Episodes by Account Type</h3>' + renderBarChart(ep, l.color, { showPct: true });
        html += '<p class="muted">Dive into Confessionals to browse all 1,890 fractal nodes grouped by phenomenon and weather terms.</p>';
      } else {
        if (l.claims_by_grade) {
          html += '<h3>Claims by Grade</h3>' + renderStackedBar(l.claims_by_grade);
        }
        if (l.sample_entities && l.sample_entities.length) {
          html += '<h3>Sample Entities (click to jump into graph)</h3><div class="chip-row">' +
            l.sample_entities.map(function (ent) {
              return '<button type="button" class="chip-btn" data-sample-entity="' + esc(ent) + '" data-sample-corpus="' + esc(l.id) + '">' + esc(ent) + ' →</button>';
            }).join("") + '</div>';
        }
        if (!l.claims_by_grade && (!l.sample_entities || !l.sample_entities.length)) {
          html += '<p class="muted">No additional breakdown metrics recorded in this snapshot.</p>';
        }
      }
    } else if (tab === "bridges") {
      html += '<h3>Cross-Corpus Bridges (' + shownBridges.length + (tier !== "ALL" ? " · " + esc(tier) : "") + ')</h3>';
      html += shownBridges.length
        ? '<ul class="rich-bridge-list">' + shownBridges.map(renderBridgeCard).join("") + "</ul>"
        : '<p class="muted">No cross-corpus bridges touch ' + esc(l.name) + (tier !== "ALL" ? " at the " + esc(tier) + " tier" : " in this snapshot") + '.</p>';
    } else if (tab === "leads") {
      if (silasLeads.length) {
        html += '<h3>Silas New Leads (' + silasLeads.length + ')</h3><ul class="lead-list">' + silasLeads.map(function (c) {
          var u = safeUrl(c.url);
          return '<li class="lead-card"><div class="lead-top">' + badge("CANDIDATE") + '<span class="muted">' + esc(shortDate(c.ingested_at)) + '</span></div>' +
            '<p class="lead-title">' + esc(c.title) + '</p>' +
            (u ? '<a class="lead-link" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Open source ↗</a>' : "") + '</li>';
        }).join("") + "</ul>";
      }
      if (sfMatches.length) {
        html += '<h3>Scout Facts Targeting ' + esc(l.name) + ' (' + sfMatches.length + ')</h3><ul class="lead-list">' + sfMatches.slice(0, 20).map(function (sf) {
          var u = safeUrl(sf.url);
          return '<li class="lead-card"><div class="lead-top"><span class="badge ATTESTED">' + esc(sf.graded_outcome || "GRADED") + '</span><span class="muted">' + esc(shortDate(sf.graded_at)) + '</span></div>' +
            '<p class="lead-title">' + esc(sf.title) + '</p>' +
            (u ? '<a class="lead-link" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Source ↗</a>' : "") + '</li>';
        }).join("") + "</ul>";
      }
      if (rcMatches.length) {
        html += '<h3>Recent Candidates Targeting ' + esc(l.name) + ' (' + rcMatches.length + ')</h3><ul class="lead-list">' + rcMatches.map(function (rc) {
          var u = safeUrl(rc.url);
          return '<li class="lead-card"><div class="lead-top">' + badge(rc.tier || "CANDIDATE") + '<span class="muted">' + esc(rc.channel || "") + ' · ' + esc(shortDate(rc.ingested_at)) + '</span></div>' +
            '<p class="lead-title">' + esc(rc.title) + '</p>' +
            (u ? '<a class="lead-link" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Source ↗</a>' : "") + '</li>';
        }).join("") + "</ul>";
      }
      if (!silasLeads.length && !sfMatches.length && !rcMatches.length) {
        html += '<p class="muted">No scout facts or recent leads directly target ' + esc(l.name) + ' in the current snapshot slice.</p>';
      }
    }

    html += "</div>";
    var body = $("insp-body");
    body.innerHTML = html;

    // Bind dossier events
    body.querySelectorAll("[data-dtab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var nextTab = btn.getAttribute("data-dtab");
        renderLandDossier(id, nextTab);
        setHash("landmass=" + encodeURIComponent(id) + (nextTab !== "overview" ? "&tab=" + encodeURIComponent(nextTab) : ""), true);
      });
    });
    body.querySelectorAll("[data-dive-cell]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cid = btn.getAttribute("data-dive-cell");
        if (HX() && HX().setMode) HX().setMode("cell", { cellId: cid, resetTrail: true });
        else if (HX() && HX().openCell) HX().openCell(cid);
      });
    });
    body.querySelectorAll("[data-dive]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cid = btn.getAttribute("data-dive");
        if (HX() && HX().setMode) HX().setMode("cell", { cellId: cid, resetTrail: true });
        else if (FR()) FR().dive(cid);
      });
    });
    body.querySelectorAll("[data-open-bridge]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        M().selectBridge(btn.getAttribute("data-open-bridge"));
      });
    });
    body.querySelectorAll("[data-jump-node]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        jumpToNode(btn.getAttribute("data-jump-node"));
      });
    });
    body.querySelectorAll("[data-sample-entity]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var ent = btn.getAttribute("data-sample-entity");
        var corp = btn.getAttribute("data-sample-corpus");
        var node = findFractalNode(corp, ent);
        if (node) jumpToNode(node.id);
        else {
          var inp = $("cw-search-input");
          if (inp) { inp.value = ent; inp.focus(); runSearch(); }
        }
      });
    });
    body.querySelectorAll("[data-theme-name]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var tName = btn.getAttribute("data-theme-name");
        var node = findFractalNode("silas", tName);
        if (node) jumpToNode(node.id);
        else {
          var inp = $("cw-search-input");
          if (inp) { inp.value = tName.split("—")[0].trim(); inp.focus(); runSearch(); }
        }
      });
    });
    var tSearch = $("dossier-theme-search");
    if (tSearch) {
      tSearch.addEventListener("input", function () {
        var q = tSearch.value.trim().toLowerCase();
        var list = $("dossier-theme-list");
        var filtered = (D.silas.public_themes || []).filter(function (t) { return !q || t.name.toLowerCase().indexOf(q) !== -1; });
        list.innerHTML = filtered.map(function (t) {
          return '<li><button type="button" class="theme-chip-btn" data-theme-name="' + esc(t.name) + '"><span>' + esc(t.name) + '</span><small>Inspect →</small></button></li>';
        }).join("") || '<li class="muted">No themes match "' + esc(q) + '".</li>';
        list.querySelectorAll("[data-theme-name]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var tName = btn.getAttribute("data-theme-name");
            var node = findFractalNode("silas", tName);
            if (node) jumpToNode(node.id);
            else { var inp = $("cw-search-input"); if (inp) { inp.value = tName.split("—")[0].trim(); inp.focus(); runSearch(); } }
          });
        });
      });
    }
    if (window.__CORPUSWEB_DEPTH__ && window.__CORPUSWEB_DEPTH__.enhanceLandDossier) {
      window.__CORPUSWEB_DEPTH__.enhanceLandDossier(id, body);
    }
    return true;
  }

  // ------------------------------------------------------------- 3. DEEP BRIDGE PROVENANCE DRAWER
  function renderBridgeProvenance(id) {
    var b = (D.bridges || []).find(function (x) { return x.id === id; });
    if (!b) return false;

    $("insp-kicker").textContent = "BRIDGE PROVENANCE & EVIDENCE";
    $("insp-close").hidden = false;
    $("insp-copy-link").hidden = false;

    var fromColor = corpusColor(b.from_corpus);
    var toColor = corpusColor(b.to_corpus);
    var fLink = findFractalLinkForBridge(b);

    var bList = getSteppableBridges();
    var bIdx = bList.findIndex(function (x) { return x.id === id; });
    var html = renderStepperBar("Bridge", bIdx, bList.length) + '<div class="bridge-endpoints">' +
      '<button type="button" class="ep-card" data-ep-corpus="' + esc(b.from_corpus) + '" data-ep-label="' + esc(b.from_label) + '" style="--ep-col:' + esc(fromColor) + '">' +
        '<span class="ep-corpus">' + esc(corpusName(b.from_corpus)) + '</span>' +
        '<strong>' + esc(b.from_label) + '</strong>' +
        (b.from_ref ? '<code class="ep-ref">' + esc(b.from_ref) + '</code>' : "") +
      '</button>' +
      '<span class="ep-arrow" aria-hidden="true">↔</span>' +
      '<button type="button" class="ep-card" data-ep-corpus="' + esc(b.to_corpus) + '" data-ep-label="' + esc(b.to_label) + '" style="--ep-col:' + esc(toColor) + '">' +
        '<span class="ep-corpus">' + esc(corpusName(b.to_corpus)) + '</span>' +
        '<strong>' + esc(b.to_label) + '</strong>' +
        (b.to_ref ? '<code class="ep-ref">' + esc(b.to_ref) + '</code>' : "") +
      '</button>' +
    '</div>';

    // Prominent badge strip
    html += '<div class="prov-badges">' + badge(b.tier);
    if (b.collision_score != null) {
      html += '<span class="score-pill big">Collision Score ' + esc(b.collision_score) + '/100</span>';
    }
    if (b.origin) html += '<span class="meta-pill">' + esc(b.origin) + '</span>';
    if (b.store_grade) html += '<span class="meta-pill">Grade: ' + esc(b.store_grade) + '</span>';
    if (b.store_status) html += '<span class="meta-pill">Status: ' + esc(b.store_status) + '</span>';
    html += '</div>';

    if (b.collision_score != null) {
      html += '<div class="score-meter"><div class="score-meter-fill" style="width:' + Math.min(100, Math.max(0, b.collision_score)) + '%"></div></div>';
    }

    // Primary actions
    html += '<div class="dossier-actions">';
    if (fLink && fLink.a) {
      html += '<button type="button" class="btn-dive-big" data-jump-node="' + esc(fLink.a) + '">⊕ View inside corpus graph →</button>';
    } else if (M().POS[b.from_corpus]) {
      html += '<button type="button" class="btn-dive-big" data-dive="' + esc(b.from_corpus) + '">⊕ Dive into ' + esc(corpusName(b.from_corpus)) + ' →</button>';
    }
    html += '<button type="button" class="btn-outline" data-trace-pair="' + esc(b.from_corpus) + '|' + esc(b.to_corpus) + '">⇄ Trace route</button>';
    html += '<button type="button" class="btn-outline btn-dna-action" data-open-helix-bridge="' + esc(b.id) + '">🧬 Open in Helix</button>';
    html += '<button type="button" class="btn-outline btn-dna-action" data-open-cell-bridge="' + esc(b.id) + '">◎ Inspect Cell</button>';
    html += '</div>';

    // Plain-English why & tier_reason
    html += '<div class="prov-section"><h3>Why they collided</h3><p>' + esc(cleanPublicText(b.why || "No rationale recorded.")) + '</p></div>';
    if (b.tier_reason) {
      html += '<div class="prov-section"><h3>Proof tier rationale</h3><p class="muted">' + esc(cleanPublicText(b.tier_reason)) + '</p></div>';
    }

    // Grouped evidence by corpus
    if (b.evidence && b.evidence.length) {
      var byCorpus = {};
      b.evidence.forEach(function (ev) {
        var c = ev.corpus || "other";
        byCorpus[c] = byCorpus[c] || [];
        byCorpus[c].push(ev);
      });
      html += '<div class="prov-section"><h3>Matched Evidence (' + b.evidence.length + ' rows)</h3>';
      Object.keys(byCorpus).forEach(function (c) {
        html += '<div class="ev-group"><div class="ev-group-head"><i style="background:' + esc(corpusColor(c)) + '"></i><strong>' + esc(corpusName(c)) + '</strong> <small>(' + byCorpus[c].length + ')</small></div>';
        html += '<ul class="ev-list">' + byCorpus[c].map(function (ev) {
          return '<li><mark class="ev-term">' + esc(ev.matched_term || "") + '</mark><span class="ev-src">' + esc(ev.source || "") + '</span></li>';
        }).join("") + '</ul></div>';
      });
      html += '</div>';
    }

    // Metadata KV
    html += '<dl class="kv">' +
      '<dt>Bridge ID</dt><dd><code>' + esc(b.id) + '</code></dd>' +
      (b.kind ? '<dt>Kind</dt><dd>' + esc(b.kind.replace(/_/g, " ")) + '</dd>' : "") +
      (b.source ? '<dt>Source</dt><dd>' + esc(cleanPublicText(b.source)) + '</dd>' : "") +
      (b.also_found_by ? '<dt>Also found by</dt><dd>' + esc(cleanPublicText(b.also_found_by)) + '</dd>' : "") +
      '</dl>';

    if (b.touches_silas) {
      html += '<p class="callout">Touches Silas: this bridge records a cross-corpus relationship. It never promotes anything inside Silas.</p>';
    }

    html += '<p class="back-row"><button type="button" class="btn-outline" data-pair-back="' + esc(M().pairKey(b.from_corpus, b.to_corpus)) + '">← All bridges on this line</button></p>';

    var body = $("insp-body");
    body.innerHTML = html;

    body.querySelectorAll("[data-ep-corpus]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var corp = btn.getAttribute("data-ep-corpus");
        var lbl = btn.getAttribute("data-ep-label");
        var node = findFractalNode(corp, lbl);
        if (node) jumpToNode(node.id);
        else if (M().POS[corp]) M().selectLand(corp);
      });
    });
    body.querySelectorAll("[data-jump-node]").forEach(function (btn) {
      btn.addEventListener("click", function () { jumpToNode(btn.getAttribute("data-jump-node")); });
    });
    body.querySelectorAll("[data-dive]").forEach(function (btn) {
      btn.addEventListener("click", function () { if (FR()) FR().dive(btn.getAttribute("data-dive")); });
    });
    body.querySelectorAll("[data-pair-back]").forEach(function (btn) {
      btn.addEventListener("click", function () { M().selectPair(btn.getAttribute("data-pair-back")); });
    });
    body.querySelectorAll("[data-trace-pair]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var parts = btn.getAttribute("data-trace-pair").split("|");
        openPathTracerModal(parts[0], parts[1]);
      });
    });
    body.querySelectorAll("[data-open-helix-bridge]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (HX()) HX().openBridgeInHelix(btn.getAttribute("data-open-helix-bridge"));
      });
    });
    body.querySelectorAll("[data-open-cell-bridge]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (HX()) HX().openCell(HX().findBestCellForBridge(btn.getAttribute("data-open-cell-bridge")));
      });
    });
    return true;
  }

  function renderPairDossier(key) {
    var parts = key.split("|");
    var tier = M().tier();
    var list = (D.bridges || []).filter(function (b) {
      return M().pairKey(b.from_corpus, b.to_corpus) === key && (tier === "ALL" || b.tier === tier);
    });
    $("insp-kicker").textContent = "COLLISION LINE";
    $("insp-close").hidden = false;
    $("insp-copy-link").hidden = false;

    var html = '<h2>' + esc(corpusName(parts[0])) + ' ↔ ' + esc(corpusName(parts[1])) + '</h2>';
    html += '<p class="muted">' + list.length + ' bridge' + (list.length === 1 ? "" : "s") + (tier !== "ALL" ? ' at ' + esc(tier) : '') + '. Click any bridge for provenance, score, and matched evidence rows.</p>';
    html += '<div class="dossier-actions">' +
      (M().POS[parts[0]] ? '<button type="button" class="btn-outline" data-open-land="' + esc(parts[0]) + '">' + esc(corpusName(parts[0])) + ' dossier</button>' : "") +
      (M().POS[parts[1]] ? '<button type="button" class="btn-outline" data-open-land="' + esc(parts[1]) + '">' + esc(corpusName(parts[1])) + ' dossier</button>' : "") +
      '</div>';
    html += list.length ? '<ul class="rich-bridge-list">' + list.map(renderBridgeCard).join("") + '</ul>' : '<p class="muted">No bridges on this line at the current tier filter.</p>';

    var body = $("insp-body");
    body.innerHTML = html;
    body.querySelectorAll("[data-open-bridge]").forEach(function (btn) {
      btn.addEventListener("click", function () { M().selectBridge(btn.getAttribute("data-open-bridge")); });
    });
    body.querySelectorAll("[data-open-land]").forEach(function (btn) {
      btn.addEventListener("click", function () { M().selectLand(btn.getAttribute("data-open-land")); });
    });
    return true;
  }

  // ------------------------------------------------------------- 4. PROOF-TIER MATRIX MODAL
  var LAST_FOCUS_EL = null;

  function announce(msg) {
    var el = $("cw-live-status");
    if (!el) return;
    el.textContent = "";
    setTimeout(function () { el.textContent = msg; }, 20);
  }

  function getSteppableBridges() {
    if (!D || !D.bridges) return [];
    var tier = (M() && M().tier) ? M().tier() : "ALL";
    return D.bridges.filter(function (b) { return tier === "ALL" || b.tier === tier; });
  }

  function getSteppableNodes() {
    var fr = FR();
    if (!fr || !fr.state || !fr.kids) return [];
    var st = fr.state();
    if (!st.focus) return [];
    var parentId = st.path.length ? st.path[st.path.length - 1] : null;
    if (!parentId) return [];
    return fr.kids(parentId) || [];
  }

  function renderStepperBar(label, idx, total) {
    if (total <= 1 || idx < 0) return "";
    return '<div class="stepper-bar" role="group" aria-label="Step through ' + esc(label) + 's">' +
      '<button type="button" class="step-btn" data-step="-1" title="Previous ' + esc(label.toLowerCase()) + ' ([)" aria-label="Previous ' + esc(label.toLowerCase()) + '">‹ Prev</button>' +
      '<span class="step-pos">' + esc(label) + ' <strong>' + (idx + 1) + '</strong> / ' + total + ' <kbd>[</kbd> <kbd>]</kbd></span>' +
      '<button type="button" class="step-btn" data-step="1" title="Next ' + esc(label.toLowerCase()) + ' (])" aria-label="Next ' + esc(label.toLowerCase()) + '">Next ›</button>' +
    '</div>';
  }

  function stepInspector(dir) {
    if (!D || CURRENT_MODAL) return false;
    var fr = FR();
    if (fr && fr.state && fr.state().focus) {
      var list = getSteppableNodes();
      var cur = fr.state().focus;
      var i = list.indexOf(cur);
      if (i >= 0 && list.length > 1) {
        var nextId = list[(i + dir + list.length) % list.length];
        fr.teleport(nextId);
        var n = fr.nodes && fr.nodes()[nextId];
        announce("Node " + (((i + dir + list.length) % list.length) + 1) + " of " + list.length + (n ? ": " + n.name : ""));
        return true;
      }
    }
    var sel = M() && M().selected ? M().selected() : null;
    if (!sel) return false;
    if (sel.type === "bridge") {
      var bridges = getSteppableBridges();
      var bi = bridges.findIndex(function (x) { return x.id === sel.id; });
      if (bi >= 0 && bridges.length > 1) {
        var nb = bridges[(bi + dir + bridges.length) % bridges.length];
        M().selectBridge(nb.id);
        announce("Bridge " + (((bi + dir + bridges.length) % bridges.length) + 1) + " of " + bridges.length + ": " + nb.from_label);
        return true;
      }
    } else if (sel.type === "land") {
      var lands = D.landmasses || [];
      var li = lands.findIndex(function (x) { return x.id === sel.id; });
      if (li >= 0 && lands.length > 1) {
        var nl = lands[(li + dir + lands.length) % lands.length];
        M().selectLand(nl.id);
        announce("Landmass " + (((li + dir + lands.length) % lands.length) + 1) + " of " + lands.length + ": " + nl.name);
        return true;
      }
    }
    return false;
  }

  function injectNodeStepper() {
    var fr = FR();
    if (!fr || !fr.state || !fr.state().focus) return;
    var focusId = fr.state().focus;
    var body = $("insp-body");
    if (!body) return;
    if (!body.querySelector(".stepper-bar")) {
      var list = getSteppableNodes();
      var idx = list.indexOf(focusId);
      if (idx >= 0 && list.length > 1) {
        body.insertAdjacentHTML("afterbegin", renderStepperBar("Node", idx, list.length));
      }
    }
    if (!body.querySelector(".node-dna-actions")) {
      var dnaBar = '<div class="dossier-actions node-dna-actions">' +
        '<button type="button" class="btn-outline btn-dna-action" data-node-inspect-cell="' + esc(focusId) + '">◎ Inspect Cell</button>' +
        '<button type="button" class="btn-outline btn-dna-action" data-node-open-helix="' + esc(focusId) + '">🧬 Open in Helix</button>' +
      '</div>';
      var anchor = body.querySelector(".stepper-bar");
      if (anchor) anchor.insertAdjacentHTML("afterend", dnaBar);
      else body.insertAdjacentHTML("afterbegin", dnaBar);
      body.querySelectorAll("[data-node-inspect-cell]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (HX()) HX().openCell(btn.getAttribute("data-node-inspect-cell"));
        });
      });
      body.querySelectorAll("[data-node-open-helix]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (HX()) HX().openNodeInHelix(btn.getAttribute("data-node-open-helix"));
        });
      });
    }
  }

  function openModal(kicker, title, bodyHtml, hashStr, silent) {
    var bd = $("cw-modal");
    if (!bd) return;
    LAST_FOCUS_EL = document.activeElement;
    $("cw-modal-kicker").textContent = kicker;
    $("cw-modal-title").textContent = title;
    $("cw-modal-body").innerHTML = bodyHtml;
    var copyBtn = $("cw-modal-copy");
    if (copyBtn) copyBtn.hidden = !hashStr;
    bd.hidden = false;
    CURRENT_MODAL = kicker;
    if (!silent && hashStr) setHash(hashStr);
    var closeBtn = $("cw-modal-close");
    if (closeBtn) setTimeout(function () { closeBtn.focus(); }, 10);
    announce(title + " dialog opened");
  }

  function closeModal(silent) {
    var bd = $("cw-modal");
    if (!bd || bd.hidden) return;
    bd.hidden = true;
    CURRENT_MODAL = null;
    if (!silent && (window.location.hash === "#matrix" || window.location.hash.indexOf("#path=") === 0)) {
      setHash("");
    }
    if (LAST_FOCUS_EL && typeof LAST_FOCUS_EL.focus === "function") {
      try { LAST_FOCUS_EL.focus(); } catch (_) {}
    }
    LAST_FOCUS_EL = null;
  }

  function openShortcutsModal() {
    var rows = [
      ["1  /  2  /  3", "Switch view mode: 1 = Atlas, 2 = Helix DNA Strand, 3 = Living Cell"],
      ["/", "Focus global search across 2,366 nodes, bridges, themes & leads"],
      ["Esc", "Close open modal, search results, fractal level, or inspector"],
      ["[  ]", "Step to previous / next bridge, landmass, or sibling fractal node"],
      ["f  or  0", "Fit / reset map zoom and pan to 100%"],
      ["+  /  −", "Zoom map in or out smoothly"],
      ["m", "Open Evidence Matrix (corpus pairs × proof tiers)"],
      ["p", "Open Cross-Corpus Path Tracer"],
      ["?", "Toggle this keyboard shortcuts reference"]
    ];
    var html = '<p class="muted">Navigate the Collision Map without taking your hands off the keyboard. On iPad and trackpads, pinch to zoom, double-tap background sky to zoom/fit, and swipe down on drawer handles to dismiss.</p>' +
      '<dl class="shortcuts-grid">' +
      rows.map(function (r) {
        return '<div class="shortcut-row"><dt><kbd>' + esc(r[0]) + '</kbd></dt><dd>' + esc(r[1]) + '</dd></div>';
      }).join("") +
      '</dl>';
    openModal("KEYBOARD SHORTCUTS", "Navigation & Accessibility Controls", html, "", true);
  }

  function wireSwipeDismiss(containerEl, handleEl, onDismiss) {
    if (!containerEl || !handleEl) return;
    var startY = null, dy = 0;
    handleEl.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1) return;
      startY = e.touches[0].clientY;
      dy = 0;
      containerEl.style.transition = "none";
    }, { passive: true });
    handleEl.addEventListener("touchmove", function (e) {
      if (startY == null || e.touches.length !== 1) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      if (dy > 6) containerEl.style.transform = "translateY(" + Math.min(dy, 220) + "px)";
    }, { passive: true });
    handleEl.addEventListener("touchend", function () {
      if (startY == null) return;
      containerEl.style.transition = "";
      containerEl.style.transform = "";
      if (dy > 70) onDismiss();
      startY = null; dy = 0;
    });
  }

  function openMatrixModal(silent) {
    if (!D) return;
    var pairMap = {};
    (D.bridges || []).forEach(function (b) {
      var k = M().pairKey(b.from_corpus, b.to_corpus);
      if (!pairMap[k]) pairMap[k] = { a: k.split("|")[0], b: k.split("|")[1], DOCUMENTED: 0, ATTESTED: 0, ASSERTED: 0, CANDIDATE: 0, total: 0, fractalCross: 0 };
      var t = b.tier || "CANDIDATE";
      if (pairMap[k][t] != null) pairMap[k][t]++;
      pairMap[k].total++;
    });

    // Also count cross-corpus fractal links
    var nodes = (FR() && FR().nodes) ? FR().nodes() : {};
    ((D.fractal && D.fractal.links) || []).forEach(function (l) {
      if (l.scope !== "cross") return;
      var na = nodes[l.a], nb = nodes[l.b];
      if (!na || !nb || na.corpus === nb.corpus) return;
      var k = M().pairKey(na.corpus, nb.corpus);
      if (!pairMap[k]) pairMap[k] = { a: k.split("|")[0], b: k.split("|")[1], DOCUMENTED: 0, ATTESTED: 0, ASSERTED: 0, CANDIDATE: 0, total: 0, fractalCross: 0 };
      pairMap[k].fractalCross++;
    });

    var rows = Object.keys(pairMap).map(function (k) { return pairMap[k]; })
      .sort(function (x, y) { return (y.total + y.fractalCross) - (x.total + x.fractalCross); });

    var html = '<div class="matrix-legend">' +
      '<div>' + badge("DOCUMENTED") + '<p>Primary-source or direct verified store citation.</p></div>' +
      '<div>' + badge("ATTESTED") + '<p>Corroborated across independent public records.</p></div>' +
      '<div>' + badge("ASSERTED") + '<p>Explicitly claimed by a source; awaiting corroboration.</p></div>' +
      '<div>' + badge("CANDIDATE") + '<p>Shared name, motif, or automated lead awaiting editorial review.</p></div>' +
    '</div>';

    html += '<div class="matrix-table-wrap"><table class="matrix-table">' +
      '<thead><tr><th>Corpus Pair</th><th>Verified</th><th>Cited</th><th>Claimed</th><th>New Lead</th><th>Bridges</th><th>Graph Links</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var pk = M().pairKey(r.a, r.b);
        function cell(n, cls) {
          if (!n) return '<td class="m-zero">0</td>';
          return '<td><button type="button" class="m-cell ' + cls + '" data-matrix-pair="' + esc(pk) + '">' + fmt(n) + '</button></td>';
        }
        return '<tr>' +
          '<th scope="row"><button type="button" class="m-pair-btn" data-matrix-pair="' + esc(pk) + '">' +
            '<i style="background:' + esc(corpusColor(r.a)) + '"></i>' + esc(corpusName(r.a)) +
            ' <span class="muted">↔</span> ' +
            '<i style="background:' + esc(corpusColor(r.b)) + '"></i>' + esc(corpusName(r.b)) +
          '</button></th>' +
          cell(r.DOCUMENTED, "t-doc") +
          cell(r.ATTESTED, "t-att") +
          cell(r.ASSERTED, "t-ass") +
          cell(r.CANDIDATE, "t-can") +
          cell(r.total, "t-tot") +
          '<td class="m-graph">' + fmt(r.fractalCross) + '</td>' +
        '</tr>';
      }).join("") +
      '</tbody></table></div>';
    html += '<p class="muted" style="margin-top:12px">Click any non-zero cell or corpus pair to close the matrix and inspect every bridge on that collision line.</p>';

    openModal("PROOF-TIER MATRIX", "Corpus Pairs × Proof Tiers", html, "matrix", silent);

    $("cw-modal-body").querySelectorAll("[data-matrix-pair]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var pk = btn.getAttribute("data-matrix-pair");
        closeModal(true);
        if (FR() && FR().state().path.length) FR().universe();
        M().selectPair(pk);
      });
    });
  }

  // ------------------------------------------------------------- 5. CROSS-CORPUS PATH TRACER (BFS)
  function buildTraversalGraph() {
    var adj = {};
    function addEdge(u, v, meta) {
      if (!u || !v || u === v) return;
      adj[u] = adj[u] || [];
      adj[v] = adj[v] || [];
      adj[u].push({ to: v, meta: meta });
      adj[v].push({ to: u, meta: meta });
    }

    var nodes = (FR() && FR().nodes) ? FR().nodes() : {};
    // Connect fractal links
    ((D.fractal && D.fractal.links) || []).forEach(function (l) {
      addEdge(l.a, l.b, {
        kind: l.scope === "cross" ? "cross-corpus link" : "internal link",
        tier: l.tier || "CANDIDATE",
        why: l.why || "",
        sources: l.sources || [],
        bridge_ref: l.bridge_ref || null
      });
    });

    // Connect bridges between corpora AND to matching fractal nodes
    (D.bridges || []).forEach(function (b) {
      addEdge("corpus:" + b.from_corpus, "corpus:" + b.to_corpus, {
        kind: "bridge",
        bridgeId: b.id,
        label: b.from_label === b.to_label ? b.from_label : (b.from_label + " ↔ " + b.to_label),
        tier: b.tier || "CANDIDATE",
        why: cleanPublicText(b.why || ""),
        sources: b.source ? [cleanPublicText(b.source)] : []
      });
      // Link corpus hub to matching nodes if present
      var na = findFractalNode(b.from_corpus, b.from_label);
      var nb = findFractalNode(b.to_corpus, b.to_label);
      if (na) addEdge("corpus:" + b.from_corpus, na.id, { kind: "belongs to corpus", tier: na.tier || "CANDIDATE", why: na.name + " is inside " + corpusName(b.from_corpus) });
      if (nb) addEdge("corpus:" + b.to_corpus, nb.id, { kind: "belongs to corpus", tier: nb.tier || "CANDIDATE", why: nb.name + " is inside " + corpusName(b.to_corpus) });
    });

    // Connect nodes to their corpus hub lightly so node -> corpus -> bridge -> corpus -> node works
    Object.keys(nodes).forEach(function (nid) {
      var n = nodes[nid];
      if (n.parent && nodes[n.parent]) {
        addEdge(nid, n.parent, { kind: "hierarchy", tier: n.tier || "CANDIDATE", why: n.name + " sits inside " + nodes[n.parent].name });
      }
      if (n.level === 0 && n.corpus) {
        addEdge(nid, "corpus:" + n.corpus, { kind: "corpus hub", tier: "DOCUMENTED", why: corpusName(n.corpus) + " corpus root" });
      }
    });

    return adj;
  }

  function runBfs(startId, endId) {
    if (!startId || !endId || startId === endId) return null;
    var adj = buildTraversalGraph();
    var s = adj[startId] ? startId : (adj["corpus:" + startId] ? "corpus:" + startId : null);
    var t = adj[endId] ? endId : (adj["corpus:" + endId] ? "corpus:" + endId : null);
    if (!s || !t) return null;

    var q = [[s]];
    var prev = {};
    prev[s] = true;
    var edgesTaken = {};

    while (q.length) {
      var path = q.shift();
      var cur = path[path.length - 1];
      if (cur === t) {
        var hops = [];
        for (var i = 0; i < path.length - 1; i++) {
          var key = path[i] + "->" + path[i + 1];
          hops.push({ from: path[i], to: path[i + 1], meta: edgesTaken[key] });
        }
        return hops;
      }
      if (path.length > 7) continue;
      var nbrs = adj[cur] || [];
      for (var j = 0; j < nbrs.length; j++) {
        var nxt = nbrs[j].to;
        if (!prev[nxt]) {
          prev[nxt] = true;
          edgesTaken[cur + "->" + nxt] = nbrs[j].meta;
          q.push(path.concat([nxt]));
        }
      }
    }
    return null;
  }

  function resolveEndpointLabel(id) {
    if (id.indexOf("corpus:") === 0) {
      var cid = id.slice(7);
      return { name: corpusName(cid), corpus: cid, isCorpus: true, rawId: cid };
    }
    var nodes = (FR() && FR().nodes) ? FR().nodes() : {};
    if (nodes[id]) {
      return { name: nodes[id].name, corpus: nodes[id].corpus, isCorpus: false, rawId: id };
    }
    return { name: id, corpus: null, isCorpus: false, rawId: id };
  }

  function openPathTracerModal(fromVal, toVal, silent) {
    if (!D) return;
    var nodes = (FR() && FR().nodes) ? FR().nodes() : {};
    var corpusOpts = (D.landmasses || []).map(function (l) {
      return '<option value="' + esc(l.id) + '">' + esc(l.name) + ' (corpus)</option>';
    }).join("");
    var nodeOpts = Object.keys(nodes).slice(0, 600).map(function (nid) {
      var n = nodes[nid];
      return '<option value="' + esc(nid) + '">' + esc(n.name) + ' · ' + esc(corpusName(n.corpus)) + '</option>';
    }).join("");

    var html = '<form class="pt-form" id="pt-form">' +
      '<div class="pt-inputs">' +
        '<label><span>Start (corpus or node ID)</span><input type="text" id="pt-from" list="pt-datalist" value="' + esc(fromVal || "music") + '" placeholder="e.g. music, silas, or node id"></label>' +
        '<label><span>Destination (corpus or node ID)</span><input type="text" id="pt-to" list="pt-datalist" value="' + esc(toVal || "silas") + '" placeholder="e.g. silas, music, history"></label>' +
        '<button type="submit" class="btn-dive-big">Trace Path</button>' +
      '</div>' +
      '<datalist id="pt-datalist">' + corpusOpts + nodeOpts + '</datalist>' +
      '<div class="pt-presets"><span class="muted">Quick routes:</span>' +
        '<button type="button" class="chip-btn" data-pt-preset="music|silas">Music → Silas</button>' +
        '<button type="button" class="chip-btn" data-pt-preset="sigil|silas">Pop / Culture → Silas</button>' +
        (function () {
          var ids = {};
          ((D && D.landmasses) || []).forEach(function (l) { ids[l.id] = l.name || l.id; });
          if (ids["confessionals"]) {
            return '<button type="button" class="chip-btn" data-pt-preset="confessionals|history">Confessionals → History</button>' +
              '<button type="button" class="chip-btn" data-pt-preset="music|confessionals">Music → Confessionals</button>';
          }
          var pick = ["cryptids", "occult", "history", "science", "religion"].filter(function (k) { return ids[k]; });
          var out = "";
          if (pick[0] && ids["history"]) out += '<button type="button" class="chip-btn" data-pt-preset="' + esc(pick[0]) + '|history">' + esc(ids[pick[0]]) + ' → History</button>';
          if (ids["music"] && pick[1]) out += '<button type="button" class="chip-btn" data-pt-preset="music|' + esc(pick[1]) + '">Music → ' + esc(ids[pick[1]]) + '</button>';
          return out;
        })() +
      '</div>' +
    '</form><div id="pt-output" class="pt-output"></div>';

    var hashStr = (fromVal && toVal) ? ("path=" + encodeURIComponent(fromVal) + "__" + encodeURIComponent(toVal)) : "path=music__silas";
    openModal("CROSS-CORPUS PATH TRACER", "Trace Routes Across Corpora & Nodes", html, hashStr, silent);

    function executeTrace(a, b, pushHash) {
      var out = $("pt-output");
      if (!out) return;
      if (pushHash && a && b) setHash("path=" + encodeURIComponent(a) + "__" + encodeURIComponent(b), true);
      var hops = runBfs(a.trim(), b.trim());
      if (!hops || !hops.length) {
        M().setPathHighlight([]);
        out.innerHTML = '<div class="honesty-card"><strong>No recorded path found</strong><p class="muted">No chain of bridges or graph links currently connects <strong>' + esc(a) + '</strong> and <strong>' + esc(b) + '</strong> in this snapshot. (For example, Science currently has 0 cross-corpus bridges.)</p></div>';
        return;
      }

      // Highlight corpus pairs on SVG map
      var pairs = [];
      hops.forEach(function (h) {
        var fa = resolveEndpointLabel(h.from);
        var fb = resolveEndpointLabel(h.to);
        if (fa.corpus && fb.corpus && fa.corpus !== fb.corpus) pairs.push([fa.corpus, fb.corpus]);
      });
      M().setPathHighlight(pairs);

      out.innerHTML = '<div class="pt-summary"><strong>' + hops.length + ' hop' + (hops.length === 1 ? "" : "s") + ' found</strong>' +
        (pairs.length ? ' · <span class="muted">Route highlighted on the Collision Map</span>' : "") + '</div>' +
        '<ol class="pt-hops">' + hops.map(function (h, idx) {
          var fa = resolveEndpointLabel(h.from);
          var fb = resolveEndpointLabel(h.to);
          var m = h.meta || {};
          return '<li class="pt-hop">' +
            '<div class="pt-hop-head"><span class="pt-step">Hop ' + (idx + 1) + '</span>' + badge(m.tier || "CANDIDATE") + '<span class="muted">' + esc(m.kind || "") + '</span></div>' +
            '<div class="pt-hop-nodes">' +
              '<button type="button" class="chip-btn" data-pt-jump="' + esc(h.from) + '">' + esc(fa.name) + '</button>' +
              '<span class="ep-arrow">→</span>' +
              '<button type="button" class="chip-btn" data-pt-jump="' + esc(h.to) + '">' + esc(fb.name) + '</button>' +
            '</div>' +
            (m.label ? '<p class="pt-hop-label"><strong>' + esc(m.label) + '</strong></p>' : "") +
            (m.why ? '<p class="muted">' + esc(m.why) + '</p>' : "") +
            (m.sources && m.sources.length ? '<p class="pt-sources">Sources: ' + esc(m.sources.join(" · ")) + '</p>' : "") +
            (m.bridgeId ? '<button type="button" class="btn-outline" data-pt-bridge="' + esc(m.bridgeId) + '">Inspect bridge provenance →</button>' : "") +
          '</li>';
        }).join("") + "</ol>";

      out.querySelectorAll("[data-pt-jump]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var target = btn.getAttribute("data-pt-jump");
          closeModal(true);
          if (target.indexOf("corpus:") === 0) {
            if (FR() && FR().state().path.length) FR().universe();
            M().selectLand(target.slice(7));
          } else {
            jumpToNode(target);
          }
        });
      });
      out.querySelectorAll("[data-pt-bridge]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var bid = btn.getAttribute("data-pt-bridge");
          closeModal(true);
          if (FR() && FR().state().path.length) FR().universe();
          M().selectBridge(bid);
        });
      });
    }

    $("pt-form").addEventListener("submit", function (e) {
      e.preventDefault();
      executeTrace($("pt-from").value, $("pt-to").value, true);
    });
    $("cw-modal-body").querySelectorAll("[data-pt-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = btn.getAttribute("data-pt-preset").split("|");
        $("pt-from").value = p[0];
        $("pt-to").value = p[1];
        executeTrace(p[0], p[1], true);
      });
    });

    executeTrace(fromVal || "music", toVal || "silas", false);
  }

  // ------------------------------------------------------------- 6. BOTTOM EXPLORER TABS
  function switchBottomTab(tabName) {
    ["bridges", "scout", "candidates"].forEach(function (t) {
      var btn = $("tab-" + t);
      var panel = $("panel-" + t);
      var on = t === tabName;
      if (btn) { btn.classList.toggle("active", on); btn.setAttribute("aria-selected", on ? "true" : "false"); }
      if (panel) panel.hidden = !on;
    });
  }

  function renderBottomTabs() {
    if (!D) return;
    var bCount = (D.bridges || []).length;
    var sCount = (D.scout_facts || []).length;
    var cCount = (D.recent_candidates || []).length;

    if ($("tab-count-bridges")) $("tab-count-bridges").textContent = fmt(bCount);
    if ($("tab-count-scout")) $("tab-count-scout").textContent = fmt(sCount);
    if ($("tab-count-candidates")) $("tab-count-candidates").textContent = fmt(cCount);

    // Scout Facts Panel
    var sp = $("panel-scout");
    if (sp) {
      var sfAll = D.scout_facts || [];
      sp.innerHTML = '<div class="subtab-controls">' +
        '<input type="search" id="scout-search" class="cw-search-input" placeholder="Filter ' + fmt(sfAll.length) + ' graded facts by title, corpus, or outcome…">' +
        '<span class="muted">' + fmt(D.counters.web_scout_facts_graded) + ' graded of ' + fmt(D.counters.web_scout_facts_total) + ' total</span>' +
        '</div><ol class="explorer-grid" id="scout-grid"></ol>';

      function drawScout(q) {
        var filtered = sfAll.filter(function (sf) {
          if (!q) return true;
          return (sf.title + " " + (sf.target_corpus || "") + " " + (sf.graded_outcome || "")).toLowerCase().indexOf(q) !== -1;
        });
        $("scout-grid").innerHTML = filtered.map(function (sf) {
          var u = safeUrl(sf.url);
          return '<li class="exp-card">' +
            '<div class="exp-card-top"><span class="badge ATTESTED">' + esc(sf.graded_outcome || sf.status || "GRADED") + '</span><span class="meta-pill">' + esc(sf.target_corpus || "unassigned") + '</span><span class="muted">' + esc(shortDate(sf.graded_at)) + '</span></div>' +
            '<p class="exp-card-title">' + esc(sf.title) + '</p>' +
            (u ? '<a class="lead-link" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Open source ↗</a>' : "") +
          '</li>';
        }).join("") || '<li class="muted">No scout facts match.</li>';
      }
      drawScout("");
      $("scout-search").addEventListener("input", function () { drawScout($("scout-search").value.trim().toLowerCase()); });
    }

    // Recent Candidates Panel
    var cp = $("panel-candidates");
    if (cp) {
      var rcAll = D.recent_candidates || [];
      var byCh = Object.keys((D.counters && D.counters.web_candidates_by_channel) || {}).map(function (k) {
        return { label: k.replace(/_/g, " "), value: D.counters.web_candidates_by_channel[k] };
      }).sort(function (a, b) { return b.value - a.value; });
      var byCorp = Object.keys((D.counters && D.counters.web_candidates_by_target_corpus) || {}).map(function (k) {
        return { label: k, value: D.counters.web_candidates_by_target_corpus[k] };
      }).sort(function (a, b) { return b.value - a.value; }).slice(0, 10);

      cp.innerHTML = '<div class="cand-charts">' +
        '<div class="cand-chart-box"><h3>Intake by Channel (' + fmt(D.counters.web_candidates_total) + ' total)</h3>' + renderBarChart(byCh, "#5ab0ff") + '</div>' +
        '<div class="cand-chart-box"><h3>Top Target Corpora (ungraded intake)</h3>' + renderBarChart(byCorp, "#c39bff") + '</div>' +
      '</div>' +
      '<div class="subtab-controls">' +
        '<input type="search" id="cand-search" class="cw-search-input" placeholder="Filter ' + fmt(rcAll.length) + ' newest candidates…">' +
        '<span class="muted">All items below are <strong>New Lead</strong></span>' +
      '</div><ol class="explorer-grid" id="cand-grid"></ol>';

      function drawCand(q) {
        var filtered = rcAll.filter(function (rc) {
          if (!q) return true;
          return (rc.title + " " + (rc.target_corpus || "") + " " + (rc.channel || "")).toLowerCase().indexOf(q) !== -1;
        });
        $("cand-grid").innerHTML = filtered.map(function (rc) {
          var u = safeUrl(rc.url);
          return '<li class="exp-card candidate-card">' +
            '<div class="exp-card-top">' + badge(rc.tier || "CANDIDATE") + '<span class="meta-pill">' + esc(rc.target_corpus || "unassigned") + '</span><span class="muted">' + esc((rc.channel || "").replace(/_/g, " ")) + ' · ' + esc(shortDate(rc.ingested_at)) + '</span></div>' +
            '<p class="exp-card-title">' + esc(rc.title) + '</p>' +
            (u ? '<a class="lead-link" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Open source ↗</a>' : "") +
          '</li>';
        }).join("") || '<li class="muted">No recent candidates match.</li>';
      }
      drawCand("");
      $("cand-search").addEventListener("input", function () { drawCand($("cand-search").value.trim().toLowerCase()); });
    }
  }

  // ------------------------------------------------------------- boot & global event wiring
  function boot(data) {
    D = data;
    buildSearchIndex();
    renderBottomTabs();

    // Wire bottom tab buttons
    ["bridges", "scout", "candidates"].forEach(function (t) {
      var btn = $("tab-" + t);
      if (btn) btn.addEventListener("click", function () { switchBottomTab(t); });
    });

    // Wire Matrix & Path Tracer buttons
    if ($("btn-matrix")) $("btn-matrix").addEventListener("click", function () { openMatrixModal(false); });
    if ($("btn-path-tracer")) $("btn-path-tracer").addEventListener("click", function () { openPathTracerModal("music", "silas", false); });
    if ($("btn-shortcuts")) $("btn-shortcuts").addEventListener("click", function () { openShortcutsModal(); });

    // Delegate [data-step] clicks for Prev / Next stepping in Inspector
    document.addEventListener("click", function (e) {
      var sb = e.target.closest && e.target.closest("[data-step]");
      if (sb) stepInspector(parseInt(sb.getAttribute("data-step"), 10) || 1);
    });

    // Focus trap inside #cw-modal
    var modalBackdrop = $("cw-modal");
    if (modalBackdrop) {
      modalBackdrop.addEventListener("keydown", function (e) {
        if (e.key !== "Tab" || modalBackdrop.hidden) return;
        var focusables = modalBackdrop.querySelectorAll('a[href], button:not([disabled]):not([hidden]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])');
        if (!focusables.length) return;
        var first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      });
    }

    // Touch swipe-to-dismiss on modal & inspector handles
    wireSwipeDismiss(document.querySelector(".cw-modal"), $("modal-handle"), function () { closeModal(false); });
    wireSwipeDismiss($("inspector"), $("insp-handle"), function () { if (M() && M().clearSelection) M().clearSelection(); });

    // Wire Modal close & Copy Link
    if ($("cw-modal-close")) $("cw-modal-close").addEventListener("click", function () { closeModal(false); });
    if ($("cw-modal")) $("cw-modal").addEventListener("click", function (e) { if (e.target === $("cw-modal")) closeModal(false); });
    if ($("cw-modal-copy")) $("cw-modal-copy").addEventListener("click", function () { copyShareLink($("cw-modal-copy")); });
    if ($("insp-copy-link")) $("insp-copy-link").addEventListener("click", function () { copyShareLink($("insp-copy-link")); });

    // Global delegate for [data-trace-from] inside node or landmass inspector
    document.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest("[data-trace-from]");
      if (btn) {
        var fromId = btn.getAttribute("data-trace-from");
        openPathTracerModal(fromId, fromId === "silas" ? "music" : "silas", false);
      }
    });

    // Sync selection -> URL hash
    document.addEventListener("corpusweb:select", function (e) {
      if (e.detail && e.detail.silent) return;
      var s = e.detail && e.detail.selected;
      if (!s) { setHash(""); return; }
      if (s.type === "land") setHash("landmass=" + encodeURIComponent(s.id) + (s.tab && s.tab !== "overview" ? "&tab=" + encodeURIComponent(s.tab) : ""));
      else if (s.type === "bridge") setHash("bridge=" + encodeURIComponent(s.id));
      else if (s.type === "pair") setHash("pair=" + encodeURIComponent(s.key.replace("|", "__")));
    });

    document.addEventListener("corpusweb:node", function (e) {
      if (e.detail && e.detail.id) {
        setHash("node=" + encodeURIComponent(e.detail.id));
        setTimeout(injectNodeStepper, 0);
      }
    });

    window.addEventListener("popstate", function () { applyHashRoute(true); });
    window.addEventListener("hashchange", function () { applyHashRoute(true); });

    // Pass 9: Mount Unified Collision & Evidence Engine + update live nav counts
    if (window.__CORPUSWEB_DEPTH__ && typeof window.__CORPUSWEB_DEPTH__.boot === "function") {
      window.__CORPUSWEB_DEPTH__.boot(data);
    }
    if (window.__CORPUSWEB_COLLISIONS__ && typeof window.__CORPUSWEB_COLLISIONS__.mount === "function") {
      window.__CORPUSWEB_COLLISIONS__.mount(data);
    }
    var navMeta = $("nav-live-meta");
    if (navMeta && data && data.counters) {
      navMeta.textContent = (data.counters.landmasses || 18) + " Corpora · " + (data.counters.cross_corpus_bridges || 0) + " Bridges";
    }

    // Pass 7/7b: Mount 3D Orbital Brain as the Atlas view
    initAtlasOrbital(data);

    // Apply initial query-param or hash route after fractal.js finishes booting
    setTimeout(function () {
      var qp = new URLSearchParams(window.location.search || "");
      var lens = (qp.get("lens") || "").toLowerCase();
      var bridgeParam = qp.get("bridge") || "";
      var corpusParam = qp.get("corpus") || "";
      var qParam = qp.get("q") || qp.get("subject") || "";
      if (lens === "collisions" || lens === "collision" || lens === "connections") {
        if (HX()) HX().setMode("collisions", { silent: true, bridgeId: bridgeParam, corpusId: corpusParam });
      } else if (lens === "cell" || lens === "microcell") {
        if (HX()) HX().setMode("cell", { silent: true, cellId: corpusParam || undefined, resetTrail: true });
      } else if (corpusParam && !window.location.hash) {
        if (M() && M().selectLand) M().selectLand(corpusParam, { silent: true });
      } else if (qParam && !window.location.hash) {
        var si = $("cw-search-input");
        if (si) {
          si.value = qParam;
          si.dispatchEvent(new Event("input", { bubbles: true }));
        }
      } else {
        applyHashRoute(true);
      }
    }, 65);
  }

  /* ========================================================================
   * PASS 7: 3D ORBITAL BRAIN ATLAS FOLD-IN (zero extra tabs or drawers)
   * ======================================================================== */
  var ORBITAL_HANDLE = null;

  // Pass 7b: Atlas is always the 3D Orbital Brain. The classic 2D SVG atlas is retired;
  // #map-svg is only shown for fractal drill-downs (Dive in) inside a corpus.
  function syncAtlasDisplay(isAtlasMode) {
    if (typeof isAtlasMode === "undefined") {
      isAtlasMode = !HX() || HX().getMode() === "atlas";
    }
    var orbStage = $("atlas-orbital-stage");
    var mapSvg = $("map-svg");
    var zoomBar = document.querySelector(".zoom-controls, [aria-label='Map zoom and pan controls']");
    var drilled = !!(FR() && FR().state && FR().state().path && FR().state().path.length > 0);
    var showOrbital = isAtlasMode && !drilled && !!ORBITAL_HANDLE;
    var showDrillSvg = isAtlasMode && drilled;

    if (orbStage) orbStage.hidden = isAtlasMode ? (drilled || !ORBITAL_HANDLE) : true;
    if (mapSvg) {
      mapSvg.style.display = showDrillSvg ? "" : "none";
      if (showDrillSvg) mapSvg.removeAttribute("hidden"); else mapSvg.setAttribute("hidden", "");
    }
    if (zoomBar) { zoomBar.hidden = !showDrillSvg; zoomBar.style.display = showDrillSvg ? "" : "none"; }
    if (ORBITAL_HANDLE) ORBITAL_HANDLE.setActive(showOrbital);
  }

  function renderOrbitalParticleInspector(pt, nodeLinks) {
    if (!pt) return;
    var kicker = $("insp-kicker");
    var body = $("insp-body");
    var closeBtn = $("insp-close");
    var copyBtn = $("insp-copy-link");
    if (!body) return;

    if (kicker) kicker.textContent = pt.isDna ? "LEARN MORE · LIVING CELL" : "LEARN MORE · CORPUS ITEM";
    if (closeBtn) closeBtn.hidden = false;
    if (copyBtn) copyBtn.hidden = true;

    var links = Array.isArray(nodeLinks) ? nodeLinks : [];
    var badges =
      '<span class="badge" style="border-color:' + esc(pt.color) + ';color:' + esc(pt.color) + '">' + esc(corpusName(pt.corpus)) + '</span>' +
      (pt.tier ? '<span class="badge ' + esc(pt.tier) + '">' + esc(plainTier(pt.tier)) + '</span>' : '') +
      (pt.isDna && pt.rail ? '<span class="badge">' + esc(pt.rail === "ANCHOR" ? "Core Anchor" : "Real-World Echo") + '</span>' : '');

    var safeSrc = M() && M().safeUrl ? M().safeUrl(pt.sourceUrl) : "";

    var linksHtml = "";
    if (links.length) {
      linksHtml = '<h3>Connected Links (' + links.length + ')</h3><ul class="bridge-list">' +
        links.slice(0, 12).map(function (lk) {
          var other = (lk.a && lk.a.id === pt.id) ? lk.b : lk.a;
          var oTitle = other ? other.title : (lk.label || lk.id);
          var oCorp = other ? corpusName(other.corpus) : "";
          return '<li><button type="button" data-orb-jump="' + esc(other ? other.id : "") + '">' +
            '<strong>' + esc(oTitle) + '</strong>' +
            '<span class="bl-route">' + esc((oCorp ? oCorp + " · " : "") + plainTier(lk.tier || "CANDIDATE")) + (lk.label ? ' · ' + esc(lk.label) : '') + '</span>' +
          '</button></li>';
        }).join("") + '</ul>';
    } else {
      linksHtml = '<p class="muted">No direct cross-links recorded for this item yet — enter its cell to explore its surrounding corpus.</p>';
    }

    body.innerHTML =
      '<h2>' + esc(pt.title) + '</h2>' +
      '<div class="badge-row">' + badges + '</div>' +
      (pt.subtitle ? '<p>' + esc(cleanPublicText(pt.subtitle)) + '</p>' : '') +
      '<div class="orb-insp-actions">' +
        '<button type="button" class="btn-dive-big" data-orb-cell="' + esc(pt.id) + '">◎ Enter Cell →</button>' +
        '<button type="button" class="btn-outline" data-orb-helix="' + esc(pt.id) + '">⇄ Connections</button>' +
        '<button type="button" class="btn-outline" data-orb-land="' + esc(pt.clusterId) + '">✦ Corpus Summary</button>' +
        (safeSrc ? '<a class="btn-outline" href="' + esc(safeSrc) + '" target="_blank" rel="noopener noreferrer">Read Source ↗</a>' : '') +
        '<a class="btn-outline" href="' + esc(wikiUrl(pt.title)) + '" target="_blank" rel="noopener noreferrer">Wikipedia ↗</a>' +
      '</div>' +
      linksHtml +
      '<details class="cw-audit-details"><summary>Audit &amp; provenance</summary>' +
        '<dl class="kv"><dt>Record ID</dt><dd><code>' + esc(pt.id) + '</code></dd>' +
        '<dt>Corpus</dt><dd>' + esc(corpusName(pt.corpus)) + '</dd>' +
        '<dt>Kind</dt><dd>' + esc(pt.kind || "item") + '</dd></dl>' +
      '</details>';

    body.querySelectorAll("[data-orb-cell]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-orb-cell");
        if (HX() && HX().openCell) HX().openCell(id);
      });
    });
    body.querySelectorAll("[data-orb-helix]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-orb-helix");
        if (HX() && HX().openNodeInHelix) HX().openNodeInHelix(id);
        else if (HX() && HX().setMode) HX().setMode("helix");
      });
    });
    body.querySelectorAll("[data-orb-land]").forEach(function (b) {
      b.addEventListener("click", function () {
        var cid = b.getAttribute("data-orb-land");
        if (M() && M().selectLand) M().selectLand(cid);
      });
    });
    body.querySelectorAll("[data-orb-jump]").forEach(function (b) {
      b.addEventListener("click", function () {
        var nid = b.getAttribute("data-orb-jump");
        if (nid && ORBITAL_HANDLE) {
          ORBITAL_HANDLE.setSelectedNode(nid);
          if (HX() && HX().openCell) HX().openCell(nid);
        }
      });
    });
  }

  function pushOrbitalFilter() {
    if (!ORBITAL_HANDLE) return;
    var qEl = $("cw-search-input");
    var cEl = $("cw-filter-corpus");
    var kEl = $("cw-filter-kind");
    var tEl = $("cw-filter-tier");
    var tierVal = (tEl && tEl.value !== "ALL") ? tEl.value : ((M() && M().tier) ? M().tier() : "ALL");
    ORBITAL_HANDLE.setFilter({
      query: qEl ? qEl.value : "",
      corpus: cEl ? cEl.value : "ALL",
      kind: kEl ? kEl.value : "ALL",
      tier: tierVal
    });
  }

  function initAtlasOrbital(snapshot) {
    var host = $("atlas-orbital-stage");
    if (!host || !window.__CORPUSWEB_HELIX3D__ || !window.__CORPUSWEB_HELIX3D__.mountOrbitalBrain3D) return;
    if (ORBITAL_HANDLE) { ORBITAL_HANDLE.destroy(); ORBITAL_HANDLE = null; }

    ORBITAL_HANDLE = window.__CORPUSWEB_HELIX3D__.mountOrbitalBrain3D(host, {
      snapshot: snapshot,
      onSelectCluster: function (clusterId) {
        if (M() && M().selectLand) M().selectLand(clusterId);
      },
      onSelectNode: function (pt, nodeLinks) {
        renderOrbitalParticleInspector(pt, nodeLinks);
      },
      onDblClickCluster: function (clusterId) {
        if (HX() && HX().setMode) HX().setMode("cell", { cellId: clusterId, resetTrail: true });
      },
      onDblClickNode: function (pt) {
        if (pt && HX() && HX().openCell) HX().openCell(pt.id);
      },
    });

    // Wire existing search & filter controls into 3D particle dimming
    ["cw-search-input", "cw-filter-corpus", "cw-filter-kind", "cw-filter-tier"].forEach(function (id) {
      var el = $(id);
      if (el && !el.dataset.orbWired) {
        el.dataset.orbWired = "1";
        el.addEventListener(id === "cw-search-input" ? "input" : "change", pushOrbitalFilter);
      }
    });
    var clearBtn = $("cw-search-clear");
    if (clearBtn && !clearBtn.dataset.orbWired) {
      clearBtn.dataset.orbWired = "1";
      clearBtn.addEventListener("click", function () { setTimeout(pushOrbitalFilter, 0); });
    }
    document.addEventListener("corpusweb:tier", pushOrbitalFilter);

    // Sync with landmass list buttons, inspector close, and fractal drilldown
    var landList = $("landmass-list");
    if (landList && !landList.dataset.orbWired) {
      landList.dataset.orbWired = "1";
      landList.addEventListener("click", function () {
        setTimeout(function () {
          var sel = M() && M().selected ? M().selected() : null;
          if (ORBITAL_HANDLE) ORBITAL_HANDLE.setSelectedCluster(sel && sel.type === "land" ? sel.id : null);
        }, 10);
      });
    }
    var inspClose = $("insp-close");
    if (inspClose && !inspClose.dataset.orbWired) {
      inspClose.dataset.orbWired = "1";
      inspClose.addEventListener("click", function () {
        if (ORBITAL_HANDLE) ORBITAL_HANDLE.setSelectedCluster(null);
        setTimeout(function () { syncAtlasDisplay(); }, 20);
      });
    }
    document.addEventListener("corpusweb:dive", function () {
      setTimeout(function () { syncAtlasDisplay(); }, 20);
    });
    if (!document.documentElement.dataset.orbFractalWired) {
      document.documentElement.dataset.orbFractalWired = "1";
      // Any fractal navigation (inspector Dive buttons, crumbs, Up, Universe, ?dive=)
      document.addEventListener("corpusweb:fractal-render", function () { syncAtlasDisplay(); });
    }
    var btnUni = $("btn-universe");
    if (btnUni && !btnUni.dataset.orbWired) {
      btnUni.dataset.orbWired = "1";
      btnUni.addEventListener("click", function () {
        setTimeout(function () { syncAtlasDisplay(); }, 20);
      });
    }
    var btnDive = $("btn-dive");
    if (btnDive && !btnDive.dataset.orbWired) {
      btnDive.dataset.orbWired = "1";
      btnDive.addEventListener("click", function () {
        setTimeout(function () { syncAtlasDisplay(); }, 30);
      });
    }

    syncAtlasDisplay();
  }

  function jumpToUniverseCollision(item) {
    if (!item) return;
    if (FR() && FR().state && FR().state().path && FR().state().path.length) {
      FR().universe();
    }
    if (HX() && HX().setMode) {
      HX().setMode("atlas", { silent: true });
    }
    syncAtlasDisplay(true);
    if (item.itemType === "bridge" && M() && typeof M().selectBridge === "function") {
      M().selectBridge(item.id, { silent: true });
    }
    setTimeout(function () {
      if (ORBITAL_HANDLE && typeof ORBITAL_HANDLE.spotlightBridge === "function") {
        ORBITAL_HANDLE.spotlightBridge(item);
      }
    }, 40);
  }

  window.__CORPUSWEB_EXPLORER__ = {
    syncAtlasDisplay: syncAtlasDisplay,
    jumpToNode: jumpToNode,
    jumpToUniverseCollision: jumpToUniverseCollision,
    orbital: function () { return ORBITAL_HANDLE; },
    renderInspector: function (sel) {
      if (!D || !sel) return false;
      if (sel.type === "land") return renderLandDossier(sel.id, sel.tab || "overview");
      if (sel.type === "bridge") return renderBridgeProvenance(sel.id);
      if (sel.type === "pair") return renderPairDossier(sel.key);
      return false;
    },
    openMatrix: openMatrixModal,
    openPathTracer: openPathTracerModal,
    openShortcuts: openShortcutsModal,
    step: stepInspector
  };

  wireSearch();
  document.addEventListener("corpusweb:snapshot", function (e) { boot(e.detail); });
  if (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.data) boot(window.__CORPUSWEB_MAP__.data);
})();
