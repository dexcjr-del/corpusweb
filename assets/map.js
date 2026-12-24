/* Corpus Web Collision Map — renders data/corpus-map-snapshot.json (static, read-only export). */
(function () {
  "use strict";

  var TIERS = ["DOCUMENTED", "ATTESTED", "ASSERTED", "CANDIDATE"];
  var TIER_COLOR = { DOCUMENTED: "#f2c14e", ATTESTED: "#5ab0ff", ASSERTED: "#c39bff", CANDIDATE: "#aab4c8" };
  var TIER_LABEL = { DOCUMENTED: "Verified", ATTESTED: "Cited", ASSERTED: "Claimed", CANDIDATE: "New Lead", SOVEREIGN: "Core Anchor", CORPUS_FACT: "Fact", PROMOTED: "Approved", NEGATIVE: "Counter-case" };
  var SVGNS = "http://www.w3.org/2000/svg";

  // Fixed, non-overlapping layout (viewBox 0 0 1000 720). Silas sits at the crown.
  var POS = {
    silas:         { x: 500, y: 150, rx: 150, ry: 92 },
    science:       { x: 175, y: 215, rx: 128, ry: 80 },
    history:       { x: 825, y: 215, rx: 128, ry: 80 },
    confessionals: { x: 175, y: 535, rx: 128, ry: 80 },
    music:         { x: 825, y: 535, rx: 128, ry: 80 },
    sigil:         { x: 500, y: 585, rx: 140, ry: 84 }
  };

  var state = { data: null, tier: "ALL", selected: null, pathPairs: [] };

  function $(id) { return document.getElementById(id); }
  function el(name, attrs, text) {
    var n = document.createElementNS(SVGNS, name);
    if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text != null) n.textContent = text;
    return n;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) { return (typeof n === "number") ? n.toLocaleString("en-US") : (n == null ? "—" : String(n)); }
  function corpusName(id) {
    var lm = (state.data.landmasses || []).find(function (l) { return l.id === id; });
    if (lm) return lm.name;
    if (id === "external") return "External reference (held at home)";
    return id;
  }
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
  function formatEtTime(utcStr, fallbackEt) {
    try {
      if (utcStr) {
        var dt = new Date(utcStr);
        if (!isNaN(dt.getTime())) {
          return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hour12: true }).format(dt) + " ET";
        }
      }
    } catch (e) {}
    return fallbackEt || "";
  }
  function badge(tier, extra) {
    var k = String(tier || "CANDIDATE").toUpperCase();
    var exp = extra || TIER_EXPLAIN[k] || "Evidence grade shown on every item.";
    return '<span class="badge ' + esc(k) + '" data-grade-explain="' + esc(exp) + '" title="' + esc(exp) + '" tabindex="0">' + esc(TIER_LABEL[k] || tier) + "</span>";
  }
  function visibleBridges() {
    return (state.data.bridges || []).filter(function (b) {
      return POS[b.from_corpus] && POS[b.to_corpus] && (state.tier === "ALL" || b.tier === state.tier);
    });
  }
  function safeUrl(u) { return (typeof u === "string" && /^https:\/\//.test(u)) ? u : null; }

  // ------------------------------------------------------------- counters
  function hydrateFromCache() {
    try {
      var cached = JSON.parse(localStorage.getItem("cw_snapshot_cache_v1") || "null");
      if (!cached) return;
      if (cached.graded != null && $("c-scout")) $("c-scout").textContent = fmt(cached.graded) + (cached.gradedTotal ? " / " + fmt(cached.gradedTotal) : "");
      if (cached.silasVerified != null && $("c-silas-edges")) $("c-silas-edges").textContent = fmt(cached.silasVerified);
      if (cached.silasTotal != null && $("c-silas-sub")) $("c-silas-sub").textContent = "of " + fmt(cached.silasTotal) + " Silas edges · " + fmt(cached.silasOpen || 0) + " open";
      if (cached.bridges != null && $("c-bridges")) $("c-bridges").textContent = fmt(cached.bridges);
      if (cached.themes != null && $("c-themes")) $("c-themes").textContent = fmt(cached.themes);
      if (cached.corpora != null && $("c-corpora")) $("c-corpora").textContent = fmt(cached.corpora);
      if (cached.ungraded != null && $("c-candidates")) $("c-candidates").textContent = fmt(cached.ungraded);
      if (cached.lastUpdateEt && $("header-cadence-text")) {
        $("header-cadence-text").textContent = "Updated every 30 minutes · Last update " + cached.lastUpdateEt;
      }
      if (cached.lastUpdateEt && $("c-stamp")) {
        $("c-stamp").textContent = "Updated every 30 minutes · Last update " + cached.lastUpdateEt + " · refreshing…";
      }
    } catch (e) {}
  }

  function renderCounters() {
    var d = state.data, c = d.counters, s = d.silas.counts;
    var etTime = formatEtTime(d.generated_at_utc, d.generated_at_et);
    if ($("header-cadence-text")) {
      $("header-cadence-text").textContent = "Updated every 30 minutes" + (etTime ? " · Last update " + etTime : "");
    }
    $("c-scout").textContent = fmt(c.web_scout_facts_graded) + " / " + fmt(c.web_scout_facts_total);
    if ($("c-scout-sub")) $("c-scout-sub").textContent = "Human-graded facts with citations";
    $("c-silas-edges").textContent = fmt(s.edges_verified);
    $("c-silas-sub").textContent = "of " + fmt(s.edges) + " Silas edges · " + fmt(s.edges_open) + " open";
    $("c-bridges").textContent = fmt(c.cross_corpus_bridges);
    var tc = d.bridge_tier_counts || {};
    var drawn = (d.bridges || []).filter(function (b) { return POS[b.from_corpus] && POS[b.to_corpus]; }).length;
    $("c-bridges-sub").textContent = fmt(tc.DOCUMENTED || 0) + " verified · " + fmt(tc.ATTESTED || 0) + " cited · " +
      fmt(tc.ASSERTED || 0) + " claimed · " + fmt(tc.CANDIDATE || 0) + " new leads (" + drawn + " mapped)";
    $("c-themes").textContent = fmt(s.themes_verified);
    $("c-themes-sub").textContent = fmt(s.themes_public_listed) + " public-safe listed · " + fmt(s.parse_occurrences) + " Hebrew/Greek parses";
    $("c-corpora").textContent = fmt(c.landmasses);
    $("c-candidates").textContent = fmt(c.web_candidates_ungraded);
    if ($("c-candidates-sub")) $("c-candidates-sub").textContent = fmt(c.web_candidates_ungraded) + " leads in the examination queue";
    (function () {
      var fullEt = d.generated_at_et || etTime || "—";
      var ageMin = d.generated_at_utc ? Math.max(0, Math.round((Date.now() - Date.parse(d.generated_at_utc)) / 60000)) : 0;
      var isStale = ageMin > 90;
      var ageLbl = ageMin >= 120 ? Math.round(ageMin / 60) + "h old" : ageMin + "m old";
      var stampEl = $("c-stamp");
      if (!stampEl) return;
      stampEl.classList.toggle("is-stale", isStale);
      stampEl.innerHTML = '<strong>Data as of ' + esc(fullEt) + '</strong>' +
        (isStale ? ' <span class="cw-stale-badge">Stale · ' + esc(ageLbl) + '</span>' : ' · Updated every 30 minutes') +
        ' · Read-only public archive snapshot';
    })();
    try {
      localStorage.setItem("cw_snapshot_cache_v1", JSON.stringify({
        generated_at_utc: d.generated_at_utc,
        generated_at_et: d.generated_at_et,
        lastUpdateEt: etTime,
        graded: c.web_scout_facts_graded,
        gradedTotal: c.web_scout_facts_total,
        silasVerified: s.edges_verified,
        silasTotal: s.edges,
        silasOpen: s.edges_open,
        bridges: c.cross_corpus_bridges,
        themes: s.themes_verified,
        themesPublic: s.themes_public_listed,
        parses: s.parse_occurrences,
        corpora: c.landmasses,
        ungraded: c.web_candidates_ungraded
      }));
    } catch (e) {}
  }

  function renderTierCounts() {
    var all = (state.data.bridges || []).filter(function (b) { return POS[b.from_corpus] && POS[b.to_corpus]; });
    document.querySelectorAll("[data-count-for]").forEach(function (n) {
      var t = n.getAttribute("data-count-for");
      var k = t === "ALL" ? all.length : all.filter(function (b) { return b.tier === t; }).length;
      n.textContent = "(" + k + ")";
    });
  }

  // ------------------------------------------------------------- map
  function starfield() {
    var g = $("stars");
    var seed = 7;
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    for (var i = 0; i < 160; i++) {
      g.appendChild(el("circle", { cx: (rnd() * 1000).toFixed(1), cy: (rnd() * 720).toFixed(1), r: (rnd() * 1.3 + 0.3).toFixed(2), fill: "#ffffff", opacity: (rnd() * 0.6 + 0.15).toFixed(2) }));
    }
  }

  function defs() {
    var defs = $("map-defs");
    (state.data.landmasses || []).forEach(function (l) {
      var rg = el("radialGradient", { id: "grad-" + l.id, cx: "50%", cy: "45%", r: "60%" });
      rg.appendChild(el("stop", { offset: "0%", "stop-color": l.color, "stop-opacity": "0.55" }));
      rg.appendChild(el("stop", { offset: "60%", "stop-color": l.color, "stop-opacity": "0.18" }));
      rg.appendChild(el("stop", { offset: "100%", "stop-color": l.color, "stop-opacity": "0.02" }));
      defs.appendChild(rg);
      var f = el("filter", { id: "glow-" + l.id, x: "-40%", y: "-40%", width: "180%", height: "180%" });
      f.appendChild(el("feGaussianBlur", { stdDeviation: l.sovereign ? "14" : "9" }));
      defs.appendChild(f);
    });
    var af = el("filter", { id: "arc-glow", x: "-20%", y: "-20%", width: "140%", height: "140%" });
    af.appendChild(el("feGaussianBlur", { stdDeviation: "3" }));
    defs.appendChild(af);
  }

  function pairKey(a, b) { return [a, b].sort().join("|"); }

  function arcPath(a, b, bend) {
    var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    var dx = b.x - a.x, dy = b.y - a.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = -dy / len, ny = dx / len;
    // bend away from the map centre so arcs stay readable
    var cx = 500, cy = 380;
    if ((mx + nx - cx) * (mx - cx) + (my + ny - cy) * (my - cy) < (mx - nx - cx) * (mx - cx) + (my - ny - cy) * (my - cy)) { nx = -nx; ny = -ny; }
    var qx = mx + nx * bend, qy = my + ny * bend;
    return { d: "M" + a.x + " " + a.y + " Q" + qx.toFixed(1) + " " + qy.toFixed(1) + " " + b.x + " " + b.y, lx: (mx + qx) / 2, ly: (my + qy) / 2 };
  }

  function renderArcs() {
    var g = $("arcs");
    g.innerHTML = "";
    var groups = {};
    visibleBridges().forEach(function (b) {
      var k = pairKey(b.from_corpus, b.to_corpus);
      (groups[k] = groups[k] || []).push(b);
    });
    var keys = Object.keys(groups).sort();
    keys.forEach(function (k, idx) {
      var list = groups[k];
      var parts = k.split("|");
      var a = POS[parts[0]], b = POS[parts[1]];
      var best = TIERS.find(function (t) { return list.some(function (x) { return x.tier === t; }); }) || "CANDIDATE";
      var bend = 40 + (idx % 3) * 22;
      var p = arcPath(a, b, bend);
      var grp = el("g", { "class": "arc-group", "data-pair": k });
      var color = TIER_COLOR[best];
      var width = Math.min(2 + list.length * 0.7, 6);
      grp.appendChild(el("path", { d: p.d, "class": "arc", stroke: color, "stroke-width": width + 5, opacity: "0.22", filter: "url(#arc-glow)" }));
      var main = el("path", { d: p.d, "class": "arc", stroke: color, "stroke-width": width, opacity: best === "CANDIDATE" ? "0.85" : "0.95" });
      if (best === "CANDIDATE") main.setAttribute("stroke-dasharray", "7 7");
      grp.appendChild(main);
      grp.appendChild(el("circle", { cx: p.lx.toFixed(1), cy: p.ly.toFixed(1), r: 14, "class": "arc-count-badge", stroke: color }));
      grp.appendChild(el("text", { x: p.lx.toFixed(1), y: (p.ly + 4.5).toFixed(1), "class": "arc-count-text" }, String(list.length)));
      var hit = el("path", { d: p.d, "class": "arc-hit", tabindex: "0", role: "button" });
      var label = corpusName(parts[0]) + " ↔ " + corpusName(parts[1]) + ": " + list.length + " bridge" + (list.length === 1 ? "" : "s");
      hit.setAttribute("aria-label", label);
      grp.appendChild(el("title", null, label));
      hit.addEventListener("click", function () { selectPair(k); });
      hit.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectPair(k); } });
      grp.appendChild(hit);
      if (state.selected && state.selected.type === "pair" && state.selected.key === k) main.classList.add("selected");
      if (state.pathPairs && state.pathPairs.indexOf(k) !== -1) { main.classList.add("path-active"); grp.classList.add("path-active"); }
      if (state.selected && state.selected.type === "bridge") {
        var sb = state.data.bridges.find(function (x) { return x.id === state.selected.id; });
        if (sb && pairKey(sb.from_corpus, sb.to_corpus) === k) main.classList.add("selected");
      }
      if (state.selected && state.selected.type === "land") {
        if (parts.indexOf(state.selected.id) === -1) grp.classList.add("dim");
      }
      g.appendChild(grp);
    });
    var empty = $("map-empty");
    if (!keys.length) {
      empty.hidden = false;
      empty.textContent = state.tier === "ALL" ? "No cross-corpus bridges in this snapshot." :
        "No " + TIER_LABEL[state.tier] + " bridges in this snapshot. Nothing is hidden or upgraded — this tier is simply empty right now.";
    } else {
      empty.hidden = true;
    }
  }

  function landStatLine(l) {
    var s = l.stats || [];
    if (l.id === "silas") {
      var n = s.find(function (x) { return x.label === "Nodes"; });
      var p = s.find(function (x) { return x.label === "Hebrew/Greek parses"; });
      return fmt(n && n.value) + " nodes · " + fmt(p && p.value) + " parses";
    }
    return s.length ? fmt(s[0].value) + " " + s[0].label.toLowerCase() : "";
  }

  function renderLands() {
    var g = $("lands");
    g.innerHTML = "";
    var vis = visibleBridges();
    (state.data.landmasses || []).forEach(function (l) {
      var p = POS[l.id];
      if (!p) return;
      var grp = el("g", { "class": "land", tabindex: "0", role: "button", "data-id": l.id });
      grp.setAttribute("aria-label", l.name + " landmass. " + landStatLine(l) + ". Open details.");
      grp.appendChild(el("ellipse", { cx: p.x, cy: p.y, rx: p.rx + 14, ry: p.ry + 14, fill: l.color, "class": "halo", filter: "url(#glow-" + l.id + ")" }));
      grp.appendChild(el("ellipse", { cx: p.x, cy: p.y, rx: p.rx, ry: p.ry, fill: "url(#grad-" + l.id + ")", stroke: l.color, "class": "body" }));
      var y0 = p.y;
      if (l.sovereign) {
        grp.appendChild(el("rect", { x: p.x - 62, y: p.y - p.ry + 12, width: 124, height: 22, rx: 11, "class": "sovereign-badge" }));
        grp.appendChild(el("text", { x: p.x, y: p.y - p.ry + 27.5, "text-anchor": "middle", "class": "sovereign-badge-text" }, "Core Anchor"));
        y0 = p.y + 8;
      }
      grp.appendChild(el("text", { x: p.x, y: y0 - 8, "text-anchor": "middle", "class": "ln-name" }, l.name));
      grp.appendChild(el("text", { x: p.x, y: y0 + 14, "text-anchor": "middle", "class": "ln-sub" }, l.subtitle || ""));
      var nb = vis.filter(function (b) { return b.from_corpus === l.id || b.to_corpus === l.id; }).length;
      grp.appendChild(el("text", { x: p.x, y: y0 + 36, "text-anchor": "middle", "class": "ln-stat" }, landStatLine(l)));
      grp.appendChild(el("text", { x: p.x, y: y0 + 55, "text-anchor": "middle", "class": "ln-stat" }, nb + " visible bridge" + (nb === 1 ? "" : "s")));
      if (state.selected && state.selected.type === "land" && state.selected.id === l.id) grp.classList.add("selected");
      if (state.selected && state.selected.type === "land" && state.selected.id !== l.id) {
        var linked = vis.some(function (b) { return (b.from_corpus === state.selected.id && b.to_corpus === l.id) || (b.to_corpus === state.selected.id && b.from_corpus === l.id); });
        if (!linked) grp.classList.add("dim");
      }
      grp.addEventListener("click", function () { selectLand(l.id); });
      grp.addEventListener("dblclick", function () { document.dispatchEvent(new CustomEvent("corpusweb:dive", { detail: { id: l.id } })); });
      grp.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectLand(l.id); } });
      g.appendChild(grp);
    });

    var ul = $("landmass-list");
    ul.innerHTML = "";
    (state.data.landmasses || []).forEach(function (l) {
      var li = document.createElement("li");
      var b = document.createElement("button");
      b.type = "button";
      b.innerHTML = '<i style="background:' + esc(l.color) + '"></i>' + esc(l.name) + (l.sovereign ? " · sovereign" : "");
      b.setAttribute("aria-pressed", state.selected && state.selected.type === "land" && state.selected.id === l.id ? "true" : "false");
      b.addEventListener("click", function () { selectLand(l.id); });
      li.appendChild(b);
      ul.appendChild(li);
    });
  }

  // ------------------------------------------------------------- inspector
  function bridgeTitle(b) {
    if (b.from_label === b.to_label) return b.from_label;
    return b.from_label + " ↔ " + b.to_label;
  }
  function bridgeRoute(b) { return corpusName(b.from_corpus) + " ↔ " + corpusName(b.to_corpus); }

  function bridgeButton(b) {
    return '<li><button type="button" data-bridge="' + esc(b.id) + '"><span class="badge-row">' + badge(b.tier) +
      '</span><strong>' + esc(bridgeTitle(b)) + '</strong><span class="bl-route">' + esc(bridgeRoute(b)) + "</span></button></li>";
  }

  function bindBridgeButtons(root) {
    root.querySelectorAll("[data-bridge]").forEach(function (btn) {
      btn.addEventListener("click", function () { selectBridge(btn.getAttribute("data-bridge")); });
    });
  }

  function renderDefaultInspector() {
    $("insp-kicker").textContent = "HOW TO READ THIS MAP";
    $("insp-close").hidden = true;
    var d = state.data;
    var html = "<h2>" + ((d.landmasses || []).length || 0) + " corpora, one map</h2>" +
      "<p>Each landmass is a separate corpus. Its evidence stays in its own store — nothing is merged. A numbered circle on a line counts the bridges between those two corpora.</p>" +
      "<h3>Proof tiers</h3><div class=\"badge-row\">" + TIERS.map(badge).join("") + "</div>" +
      "<p class=\"muted\">Use the filter at the top to isolate one tier. Proposed store edges stay <strong>New Lead</strong> until editorial review grades them.</p>" +
      "<h3>Silas is sovereign</h3><p class=\"callout\">" + esc(d.silas.proof_standard) + "</p>" +
      "<p class=\"muted\">Tap the gold <strong>Silas</strong> landmass to see its real counts, verified themes, and every bridge that touches it.</p>";
    $("insp-body").innerHTML = html;
  }

  function renderLandInspector(id) {
    var d = state.data;
    var l = d.landmasses.find(function (x) { return x.id === id; });
    if (!l) return renderDefaultInspector();
    $("insp-kicker").textContent = l.sovereign ? "Core Anchor LANDMASS" : "CORPUS LANDMASS";
    $("insp-close").hidden = false;
    var html = "<h2>" + esc(l.name) + "</h2>";
    html += '<div class="badge-row">' + (l.sovereign ? '<span class="badge SOVEREIGN">Core Anchor</span>' : "") + '<span class="muted">' + esc(l.subtitle || "") + "</span></div>";
    html += "<p>" + esc(l.blurb || "") + "</p>";
    if (l.sovereign) html += '<p class="callout">' + esc(d.silas.proof_standard) + "</p>";
    html += '<div class="stat-grid">' + (l.stats || []).map(function (s) {
      return '<div class="stat"><b>' + esc(fmt(s.value)) + "</b><span>" + esc(s.label) + "</span></div>";
    }).join("") + "</div>";
    if (l.claims_by_grade) {
      html += "<h3>Store grades on record</h3><dl class=\"kv\">" + Object.keys(l.claims_by_grade).map(function (k) {
        return "<dt>" + esc(k) + "</dt><dd>" + esc(fmt(l.claims_by_grade[k])) + "</dd>";
      }).join("") + "</dl>";
    }
    if (l.id === "silas" && l.detail) {
      html += "<h3>Original-language parses</h3><dl class=\"kv\">" + Object.keys(l.detail.parse_by_corpus || {}).map(function (k) {
        return "<dt>" + esc(k === "OSHB" ? "OSHB (Hebrew OT)" : k === "MorphGNT" ? "MorphGNT (Greek NT)" : k) + "</dt><dd>" + esc(fmt(l.detail.parse_by_corpus[k])) + "</dd>";
      }).join("") + "</dl>";
    }
    if (typeof l.candidates_targeted === "number") {
      html += '<p class="muted">' + fmt(l.candidates_targeted) + ' intake candidates name this corpus as their target — all <strong>New Lead</strong>.</p>';
    }
    if (l.sample_entities && l.sample_entities.length) {
      html += "<h3>Sample entities</h3><p class=\"muted\">" + l.sample_entities.map(esc).join(" · ") + "</p>";
    }

    var touching = (d.bridges || []).filter(function (b) { return b.from_corpus === id || b.to_corpus === id; });
    var shown = touching.filter(function (b) { return state.tier === "ALL" || b.tier === state.tier; });
    html += "<h3>Cross-corpus bridges (" + shown.length + (state.tier !== "ALL" ? " · " + esc(TIER_LABEL[state.tier]) : "") + ")</h3>";
    html += shown.length ? '<ul class="bridge-list">' + shown.map(bridgeButton).join("") + "</ul>" : '<p class="muted">No bridges at this tier.</p>';
    var ext = touching.filter(function (b) { return !(POS[b.from_corpus] && POS[b.to_corpus]); });
    if (ext.length && state.tier === "ALL") {
      html += '<p class="muted">' + ext.length + " bridge" + (ext.length === 1 ? "" : "s") + " from this corpus point to an external reference held at home; listed above, not drawn on the map.</p>";
    }

    if (l.id === "silas") {
      var leads = d.silas.candidate_leads || [];
      if (leads.length) {
        html += "<h3>Scout leads aimed at Silas (" + leads.length + ")</h3><ul class=\"bridge-list\">" + leads.map(function (c) {
          var u = safeUrl(c.url);
          return "<li><div style=\"padding:8px 10px;border:1px dashed rgba(170,180,200,.5);border-radius:10px\">" + badge("CANDIDATE") + " " +
            (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(c.title) + "</a>" : esc(c.title)) + "</div></li>";
        }).join("") + "</ul>";
      }
      var eng = d.discovery_engine || {};
      if (eng.present) {
        html += "<h3>Silas discovery sweeps</h3><dl class=\"kv\">" +
          "<dt>Open thematic-edge leads</dt><dd>" + esc(fmt(eng.silas_open_thematic_leads)) + "</dd>" +
          "<dt>Rare cross-book lemma leads</dt><dd>" + esc(fmt(eng.silas_rare_lemma_leads)) + "</dd>" +
          "<dt>Rare lemma co-occurrence leads</dt><dd>" + esc(fmt(eng.silas_cooccurrence_leads)) + "</dd></dl>" +
          '<p class="muted">All engine leads are New Lead until editorial review grades them.</p>';
      }
      var themes = d.silas.public_themes || [];
      html += "<h3>Verified Silas themes (" + themes.length + " public-safe of " + fmt(d.silas.counts.themes_verified) + ")</h3>";
      html += '<label class="muted" for="theme-search">Search themes</label><input type="search" class="theme-search" id="theme-search" placeholder="e.g. Galatians, Enoch, spirit">';
      html += '<ul class="theme-list" id="theme-list">' + themes.map(function (t) { return "<li>" + esc(t.name) + "</li>"; }).join("") + "</ul>";
      html += '<p class="muted">' + fmt(d.silas.counts.themes_withheld_personal_or_internal) + " themes are personal or internal desk notes and are not published.</p>";
    }
    $("insp-body").innerHTML = html;
    bindBridgeButtons($("insp-body"));
    var ts = $("theme-search");
    if (ts) ts.addEventListener("input", function () {
      var q = ts.value.trim().toLowerCase();
      $("theme-list").innerHTML = (state.data.silas.public_themes || []).filter(function (t) { return !q || t.name.toLowerCase().indexOf(q) !== -1; })
        .map(function (t) { return "<li>" + esc(t.name) + "</li>"; }).join("") || '<li class="muted">No themes match.</li>';
    });
  }

  function renderBridgeInspector(id) {
    var b = state.data.bridges.find(function (x) { return x.id === id; });
    if (!b) return renderDefaultInspector();
    $("insp-kicker").textContent = "COLLISION BRIDGE";
    $("insp-close").hidden = false;
    var html = "<h2>" + esc(bridgeTitle(b)) + "</h2>";
    html += '<div class="badge-row">' + badge(b.tier) + "</div>";
    html += "<p><strong>" + esc(bridgeRoute(b)) + "</strong></p>";
    var whyText = String(b.why || "").trim();
    if (/exact normalized name match|diagnostic collision|text similarity mints no weight/i.test(whyText)) {
      var fn = (state.data.landmasses || []).find(function (l) { return l.id === b.from_corpus; });
      var tn = (state.data.landmasses || []).find(function (l) { return l.id === b.to_corpus; });
      whyText = "Shared name spotted across " + (fn ? fn.name : b.from_corpus) + " and " + (tn ? tn.name : b.to_corpus) + " — queued as an unexamined lead for independent review (name similarity alone never counts as proof).";
    } else {
      whyText = whyText.replace(/\s*\(QC\s+REQ-\d+\)/gi, "").replace(/\bcandidate\b/gi, "new").replace(/\battested\b/gi, "cited").replace(/\basserted\b/gi, "claimed");
    }
    html += "<h3>Why they collided</h3><p>" + esc(whyText || "No rationale recorded.") + "</p>";
    html += "<h3>Shared entity / concept</h3><p>" + esc(b.from_label) + (b.from_label !== b.to_label ? " ↔ " + esc(b.to_label) : "") + (b.kind ? ' <span class="muted">(' + esc(b.kind) + ")</span>" : "") + "</p>";
    html += "<h3>Proof status</h3><p>" + esc(b.tier_reason || "") + "</p>";
    html += '<dl class="kv">';
    if (b.store_grade) html += "<dt>Store grade</dt><dd>" + esc(b.store_grade) + "</dd>";
    if (b.store_status) html += "<dt>Store status</dt><dd>" + esc(b.store_status) + "</dd>";
    html += "<dt>Source</dt><dd>" + esc(b.source || "") + "</dd>";
    if (b.also_found_by) html += "<dt>Also found by</dt><dd>" + esc(b.also_found_by) + "</dd>";
    html += "</dl>";
    if (b.evidence && b.evidence.length) {
      html += "<h3>Matched rows</h3><dl class=\"kv\">" + b.evidence.map(function (e) {
        return "<dt>" + esc(corpusName(e.corpus)) + "</dt><dd>" + esc(e.matched_term || "") + ' <span class="muted">' + esc(e.source || "") + "</span></dd>";
      }).join("") + "</dl>";
    }
    if (b.touches_silas) html += '<p class="callout">Touches Silas: this bridge is a finding about a relationship between corpora. It never promotes anything inside Silas.</p>';
    html += '<p><button type="button" class="tier-btn" data-pair-back="' + esc(pairKey(b.from_corpus, b.to_corpus)) + '">← All bridges on this line</button></p>';
    $("insp-body").innerHTML = html;
    var back = $("insp-body").querySelector("[data-pair-back]");
    if (back) back.addEventListener("click", function () { selectPair(back.getAttribute("data-pair-back")); });
  }

  function renderPairInspector(k) {
    var parts = k.split("|");
    var list = visibleBridges().filter(function (b) { return pairKey(b.from_corpus, b.to_corpus) === k; });
    $("insp-kicker").textContent = "COLLISION LINE";
    $("insp-close").hidden = false;
    var html = "<h2>" + esc(corpusName(parts[0])) + " ↔ " + esc(corpusName(parts[1])) + "</h2>";
    html += "<p>" + list.length + " bridge" + (list.length === 1 ? "" : "s") + (state.tier !== "ALL" ? " at " + esc(TIER_LABEL[state.tier]) : "") + ". Tap one for the plain-English reason and its source.</p>";
    html += list.length ? '<ul class="bridge-list">' + list.map(bridgeButton).join("") + "</ul>" : '<p class="muted">No bridges on this line at this tier.</p>';
    $("insp-body").innerHTML = html;
    bindBridgeButtons($("insp-body"));
  }

  function renderInspector() {
    var s = state.selected;
    var copyBtn = $("insp-copy-link");
    if (copyBtn) copyBtn.hidden = !s;
    if (window.__CORPUSWEB_EXPLORER__ && typeof window.__CORPUSWEB_EXPLORER__.renderInspector === "function") {
      if (window.__CORPUSWEB_EXPLORER__.renderInspector(s)) return;
    }
    if (!s) return renderDefaultInspector();
    if (s.type === "land") return renderLandInspector(s.id);
    if (s.type === "bridge") return renderBridgeInspector(s.id);
    if (s.type === "pair") return renderPairInspector(s.key);
  }

  // ------------------------------------------------------------- ticker
  function renderTicker() {
    var d = state.data;
    var list = visibleBridges().slice().sort(function (a, b) {
      return TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || (b.touches_silas - a.touches_silas);
    });
    var undrawn = (d.bridges || []).filter(function (b) { return !(POS[b.from_corpus] && POS[b.to_corpus]) && (state.tier === "ALL" || b.tier === state.tier); });
    var ol = $("ticker-list");
    var items = list.concat(undrawn);
    ol.innerHTML = items.map(function (b) {
      return '<li><button type="button" data-bridge="' + esc(b.id) + '"><span class="tk-top"><span class="tk-route">' + esc(bridgeRoute(b)) + "</span>" + badge(b.tier) +
        '</span><span class="tk-shared">' + esc(bridgeTitle(b)) + "</span></button></li>";
    }).join("") || '<li class="muted">No bridges at this tier.</li>';
    bindBridgeButtons(ol);
    $("ticker-note").textContent = items.length + " shown" + (state.tier !== "ALL" ? " · filter " + TIER_LABEL[state.tier] : "") +
      " · " + (d.recent_candidates || []).length + " newest intake candidates listed in snapshot, all New Lead";
  }

  // ------------------------------------------------------------- selection + filter
  function rerender() { renderArcs(); renderLands(); renderInspector(); renderTicker(); }
  function emitSelect(opts) {
    document.dispatchEvent(new CustomEvent("corpusweb:select", { detail: { selected: state.selected, silent: !!(opts && opts.silent) } }));
  }
  function selectLand(id, opts) { state.selected = { type: "land", id: id, tab: (opts && opts.tab) || "overview" }; rerender(); if (!(opts && opts.noScroll)) scrollInspector(); emitSelect(opts); }
  function selectBridge(id, opts) { state.selected = { type: "bridge", id: id }; rerender(); if (!(opts && opts.noScroll)) scrollInspector(); emitSelect(opts); }
  function selectPair(k, opts) { state.selected = { type: "pair", key: k }; rerender(); if (!(opts && opts.noScroll)) scrollInspector(); emitSelect(opts); }
  function clearSelection(opts) { state.selected = null; rerender(); emitSelect(opts); }
  function scrollInspector() {
    if (window.matchMedia("(max-width: 1100px)").matches) $("inspector").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function setTier(t, push) {
    state.tier = t;
    document.querySelectorAll(".tier-btn[data-tier]").forEach(function (b) {
      var on = b.getAttribute("data-tier") === t;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    if (push) {
      var u = new URL(window.location.href);
      if (t === "ALL") u.searchParams.delete("tier"); else u.searchParams.set("tier", t.toLowerCase());
      history.replaceState(null, "", u.toString());
    }
    rerender();
    document.dispatchEvent(new CustomEvent("corpusweb:tier", { detail: { tier: t } }));
  }

  function init() {
    hydrateFromCache();
    starfield();
    fetch("data/corpus-map-snapshot.json", { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("snapshot HTTP " + r.status);
      return r.json();
    }).then(function (d) {
      state.data = d;
      defs();
      renderCounters();
      renderTierCounts();
      document.querySelectorAll(".tier-btn[data-tier]").forEach(function (b) {
        b.addEventListener("click", function () { setTier(b.getAttribute("data-tier"), true); });
      });
      $("insp-close").addEventListener("click", function () {
        if (window.__CORPUSWEB_FRACTAL__ && window.__CORPUSWEB_FRACTAL__.state().path.length) {
          window.__CORPUSWEB_FRACTAL__.universe();
        }
        clearSelection();
      });
      var q = (new URLSearchParams(window.location.search).get("tier") || "ALL").toUpperCase();
      if (TIERS.indexOf(q) === -1) q = "ALL";
      var focus = new URLSearchParams(window.location.search).get("corpus");
      if (focus && POS[focus]) state.selected = { type: "land", id: focus };
      setTier(q, false);
      $("footer-honesty").textContent = (d.honesty_notes || []).join(" ")
        .replace(/Local House Nemo/gi, "editorial review")
        .replace(/\bNemo\b/gi, "editorial review")
        .replace(/CANDIDATE\s*—\s*UNGRADED/gi, "New Lead (ungraded)")
        .replace(/\bCANDIDATE\b/g, "New Lead")
        .replace(/\bATTESTED\b/g, "Cited")
        .replace(/\bASSERTED\b/g, "Claimed")
        .replace(/\bDOCUMENTED\b/g, "Verified")
        .replace(/\b[a-z0-9_-]+\.db\b/gi, "corpus archive");
      window.__CORPUSWEB_MAP__ = {
        data: d,
        tier: function () { return state.tier; },
        selected: function () { return state.selected; },
        setTier: setTier,
        selectLand: selectLand,
        selectBridge: selectBridge,
        selectPair: selectPair,
        clearSelection: clearSelection,
        rerender: rerender,
        setPathHighlight: function (pairs) {
          state.pathPairs = (pairs || []).map(function (p) { return pairKey(p[0], p[1]); });
          renderArcs();
        },
        corpusName: corpusName,
        badge: badge,
        fmt: fmt,
        esc: esc,
        safeUrl: safeUrl,
        pairKey: pairKey,
        POS: POS,
        TIER_LABEL: TIER_LABEL
      };
      document.dispatchEvent(new CustomEvent("corpusweb:snapshot", { detail: d }));
    }).catch(function (e) {
      $("c-stamp").textContent = "Snapshot unavailable: " + e.message;
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
