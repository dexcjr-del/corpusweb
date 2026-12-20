/* Corpus Web public site. Reads ONLY static JSON exports under ./data/. */
(function () {
  "use strict";
  var EXPORTS = {
    graph: "data/graph.json",
    edges: "data/edges.json",
    claims: "data/claims.json",
    exhibit: "data/exhibits/mandela-polaroid-orbs.json",
    events: "data/events.json",
    manifest: "data/manifest.json"
  };
  var COLORS = { sigil: "#f0abfc", music: "#7dd3fc", science: "#86efac", confessionals: "#fdba74", "half-life": "#fcd34d",
    disclosure: "#64748b", silas: "#a5b4fc", heavenswatch: "#94a3b8" };
  var DESK_COLORS = { memory_desk: "#f0abfc", paranormal_desk: "#7dd3fc", photography_desk: "#86efac" };
  var S = {};

  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "class") e.className = attrs[k];
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function badge(text, cls) { return el("span", { "class": "badge " + cls, text: text }); }
  function claimBadge() { return badge("CLAIM", "claim"); }
  function color(c) { return COLORS[c] || "#cbd5e1"; }
  function loadJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); });
  }
  function fmt(n) { return (n || 0).toLocaleString(); }

  Promise.all([loadJSON(EXPORTS.graph), loadJSON(EXPORTS.edges), loadJSON(EXPORTS.claims), loadJSON(EXPORTS.exhibit), loadJSON(EXPORTS.manifest), loadJSON(EXPORTS.events)])
    .then(function (r) {
      S.graph = r[0]; S.edges = r[1].edges; S.edgeMeta = r[1]; S.claims = r[2].claims; S.claimMeta = r[2]; S.exhibit = r[3]; S.manifest = r[4]; S.events = r[5];
      S.nodes = S.graph.nodes;
      S.byId = {}; S.nodes.forEach(function (n) { S.byId[n.id] = n; });
      S.claimsByNode = {};
      S.claims.forEach(function (c) { (c.links || []).forEach(function (id) { (S.claimsByNode[id] = S.claimsByNode[id] || []).push(c); }); });
      renderExhibit(); renderGraphView(); renderEdges(); renderClaims(); renderAbout();
      renderOpsMap(); renderDashboard(); startExportWatch();
      var m = S.manifest;
      $("#foot-meta").textContent = "Export generated " + m.generated_at + " · " + fmt(m.counts.nodes) + " nodes · " + fmt(m.counts.edges) +
        " edges · " + fmt(m.counts.claims) + " claims · fence audit " + m.fence_audit.result + " (" + m.fence_audit.violation_count + " violations) · export-fed only";
      var h = location.hash.replace("#", "");
      showView(h || "map");
    })
    .catch(function (e) {
      $("#main").prepend(el("div", { "class": "card", text: "Could not load the published exports: " + e.message }));
    });

  function showView(name) {
    var btn = $('.tabs button[data-view="' + name + '"]');
    if (!btn) return;
    document.querySelectorAll(".tabs button").forEach(function (b) { b.classList.toggle("active", b === btn); });
    document.querySelectorAll(".view").forEach(function (v) { v.classList.add("hidden"); });
    $("#view-" + name).classList.remove("hidden");
    if (name === "graph" && S.gv) { S.gv.resize(); S.gv.fit(); }
    if (name === "map" && S.ops) { S.ops.resize(); }
  }
  document.querySelectorAll(".tabs button").forEach(function (b) {
    b.addEventListener("click", function () { showView(b.dataset.view); history.replaceState(null, "", "#" + b.dataset.view); });
  });

  /* ---------------- seed exhibit ---------------- */
  function renderExhibit() {
    var x = S.exhibit, root = $("#view-exhibit");
    root.innerHTML = "";
    root.appendChild(el("h2", { text: x.title }));
    root.appendChild(el("p", {}, [badge(x.scenario_label || "SCENARIO", "synth"), " ", badge("State: " + x.state, "status"), " ",
      badge("Findings: " + x.findings_count, "status")]));
    root.appendChild(el("div", { "class": "card seed" }, [el("p", { text: x.honesty_note })]));
    var cv = el("canvas", { "class": "exhibit-canvas", id: "exhibit-canvas" });
    var side = el("aside", { "class": "inspector", id: "exhibit-inspector" }, [el("p", { "class": "muted", text: "Click a trail node or hop to inspect it." })]);
    root.appendChild(el("div", { "class": "graphwrap" }, [cv, side]));

    root.appendChild(el("h3", { text: "Proposed intake claims from this trail" }));
    var tb = el("tbody");
    x.claims.forEach(function (c) {
      tb.appendChild(el("tr", {}, [
        el("td", {}, [claimBadge()]),
        el("td", { text: c.statement }),
        el("td", {}, [badge(c.grade, "grade")]),
        el("td", {}, [badge(c.status, "status")]),
        el("td", { text: c.target_desk }),
        el("td", {}, [el("code", { text: c.source_ref })])
      ]));
    });
    root.appendChild(el("div", { "class": "tablewrap" }, [el("table", {}, [
      el("thead", {}, [el("tr", {}, ["", "Proposed claim", "Grade", "Status", "Target desk", "Source ref"].map(function (h) { return el("th", { text: h }); }))]), tb])]));
    root.appendChild(el("p", { "class": "muted small", text: "Intake policy: nothing is auto-written into any corpus. Every candidate needs desk and House QC review." }));

    if (x.hub_gravity_blocks && x.hub_gravity_blocks.length) {
      root.appendChild(el("h3", { text: "Hub-gravity guards" }));
      var ul = el("ul");
      x.hub_gravity_blocks.forEach(function (b) { ul.appendChild(el("li", { text: "Blocked bare hub “" + b.terms.join(", ") + "”: " + b.reason })); });
      root.appendChild(ul);
    }
    root.appendChild(el("h3", { text: "Home-store echoes (title matches only)" }));
    root.appendChild(el("p", { "class": "muted small", text: x.store_echoes_note }));
    var eu = el("ul", { "class": "list" });
    x.store_echoes.forEach(function (e) {
      eu.appendChild(el("li", { text: e.title + "  · matched: " + e.matched_terms.join(", "), onclick: function () { showView("graph"); S.gv && S.gv.focus(e.node); } }));
    });
    if (!x.store_echoes.length) eu.appendChild(el("li", { "class": "muted", text: "None." }));
    root.appendChild(eu);

    var nodes = x.nodes.map(function (n) {
      return { id: n.id, label: n.label, corpus: n.desk, color: DESK_COLORS[n.desk] || "#cbd5e1", kind: n.is_seed ? "seed" : "trail", raw: n, r: n.is_seed ? 13 : 8 };
    });
    var ids = {}; nodes.forEach(function (n) { ids[n.id] = n; });
    var edges = x.edges.filter(function (e) { return ids[e.source] && ids[e.target]; }).map(function (e, i) {
      return { id: "hop" + (e.hop || i), source: e.source, target: e.target, kind: e.kind, raw: e, exhibit: true };
    });
    drawExhibit = new GraphView(cv, side, nodes, edges, { exhibit: true, inspect: inspectExhibit });
  }
  var drawExhibit;
  function inspectExhibit(side, item, type) {
    side.innerHTML = "";
    if (type === "node") {
      var n = item.raw;
      side.appendChild(el("h3", { text: n.label }));
      side.appendChild(el("dl", { "class": "kv" }, [
        el("dt", { text: "Desk" }), el("dd", { text: n.desk }),
        el("dt", { text: "Depth" }), el("dd", { text: String(n.depth) }),
        el("dt", { text: "Seed" }), el("dd", { text: n.is_seed ? "yes" : "no" }),
        el("dt", { text: "Origin" }), el("dd", {}, [el("code", { text: n.origin || "" })]),
        el("dt", { text: "Source ref" }), el("dd", {}, [el("code", { text: n.source_ref || "" })]),
        el("dt", { text: "Store grade" }), el("dd", { text: n.store_grade_read_only || "none recorded" })
      ]));
    } else {
      var e = item.raw;
      side.appendChild(el("h3", { text: "Hop " + e.hop + " · " + e.kind }));
      side.appendChild(el("p", { text: e.note || "" }));
      side.appendChild(el("dl", { "class": "kv" }, [
        el("dt", { text: "From" }), el("dd", {}, [el("code", { text: e.source })]),
        el("dt", { text: "To" }), el("dd", { text: e.target_label || e.target }),
        el("dt", { text: "Source ref" }), el("dd", {}, [el("code", { text: e.source_ref || "" })]),
        el("dt", { text: "Query" }), el("dd", { text: (e.query_terms || []).join(" + ") })
      ]));
      side.appendChild(el("p", {}, [badge("WEB-LAYER TRAIL — NOT A FINDING", "status")]));
    }
  }

  /* ---------------- graph ---------------- */
  function renderGraphView() {
    var fs = $("#g-corpora");
    var corpora = {};
    S.nodes.forEach(function (n) { corpora[n.corpus] = (corpora[n.corpus] || 0) + 1; });
    S.enabled = {};
    Object.keys(corpora).sort().forEach(function (c) {
      S.enabled[c] = true;
      var cb = el("input", { type: "checkbox" }); cb.checked = true; cb.dataset.corpus = c;
      cb.addEventListener("change", function () { S.enabled[c] = cb.checked; S.gv.rebuild(); });
      var sw = el("span", { "class": "badge corpus", text: c }); sw.style.background = color(c);
      fs.appendChild(el("label", {}, [cb, " ", sw, " " + fmt(corpora[c])]));
    });
    var nodes = S.nodes.map(function (n) {
      return { id: n.id, label: n.label, corpus: n.corpus, kind: n.kind, color: color(n.corpus), raw: n,
        r: n.kind === "episode" ? 3 : (n.kind === "phenomenon" || n.kind === "place" ? 7 : 6) };
    });
    var edges = S.edges.map(function (e) { return { id: e.id, source: e.source, target: e.target, kind: e.kind, edge_class: e.edge_class, raw: e }; });
    S.gv = new GraphView($("#graph"), $("#inspector"), nodes, edges, { inspect: inspectGraph, filter: graphFilter });
    $("#g-search").addEventListener("input", function () { S.gv.search = this.value.trim().toLowerCase(); S.gv.draw(); });
    $("#g-assoc").addEventListener("change", function () { S.gv.assoc = this.checked; S.gv.rebuild(); });
    $("#g-reset").addEventListener("click", function () { S.gv.search = ""; $("#g-search").value = ""; S.gv.fit(); });
  }
  function graphFilter(n) { return S.enabled[n.corpus] !== false; }

  function inspectGraph(side, item, type) {
    side.innerHTML = "";
    if (type === "node") {
      var n = item.raw;
      side.appendChild(el("h3", { text: n.label }));
      var sw = badge(n.corpus, "corpus"); sw.style.background = color(n.corpus);
      side.appendChild(el("p", {}, [sw, " ", badge(n.kind, "status")]));
      if (n.summary) side.appendChild(el("p", { text: n.summary }));
      if (n.detail) side.appendChild(el("p", { "class": "muted", text: n.detail }));
      var dl = el("dl", { "class": "kv" });
      Object.keys(n.meta || {}).forEach(function (k) { dl.appendChild(el("dt", { text: k.replace(/_/g, " ") })); dl.appendChild(el("dd", { text: String(n.meta[k]) })); });
      if (n.provenance) { dl.appendChild(el("dt", { text: "provenance" })); dl.appendChild(el("dd", {}, [el("code", { text: [n.provenance.store, n.provenance.table, n.provenance.rowid != null ? "row " + n.provenance.rowid : n.provenance.key].filter(Boolean).join(" · ") })])); }
      side.appendChild(dl);
      var inc = S.edges.filter(function (e) { return e.source === n.id || e.target === n.id; });
      var graded = inc.filter(function (e) { return e.edge_class !== "store_association"; });
      side.appendChild(el("h3", { text: "Graded edges (" + graded.length + ")" }));
      var ul = el("ul", { "class": "list" });
      graded.forEach(function (e) {
        var other = S.byId[e.source === n.id ? e.target : e.source];
        ul.appendChild(el("li", { text: e.kind + " → " + (other ? other.label : "?") + " [" + e.grade + ", " + e.status + "]", onclick: function () { inspectGraph(side, { raw: e }, "edge"); } }));
      });
      if (!graded.length) ul.appendChild(el("li", { "class": "muted", text: "None." }));
      side.appendChild(ul);
      if (inc.length - graded.length) side.appendChild(el("p", { "class": "muted small", text: (inc.length - graded.length) + " recorded episode associations." }));
      var cs = S.claimsByNode[n.id] || [];
      side.appendChild(el("h3", { text: "Claims touching this node (" + cs.length + ")" }));
      var cu = el("ul", { "class": "list" });
      cs.slice(0, 40).forEach(function (c) {
        cu.appendChild(el("li", {}, [claimBadge(), " " + c.statement + " ", badge(c.grade, "grade")]));
      });
      if (!cs.length) cu.appendChild(el("li", { "class": "muted", text: "None." }));
      side.appendChild(cu);
    } else {
      var e = item.raw;
      var s = S.byId[e.source], t = S.byId[e.target];
      side.appendChild(el("h3", { text: "Edge · " + e.kind }));
      side.appendChild(el("p", {}, [badge("grade: " + e.grade, "grade"), " ", badge("status: " + e.status, "status"), " ", badge(e.edge_class.replace(/_/g, " "), "status")]));
      side.appendChild(el("dl", { "class": "kv" }, [
        el("dt", { text: "From" }), el("dd", { text: s ? s.label + " (" + s.corpus + ")" : e.source }),
        el("dt", { text: "To" }), el("dd", { text: t ? t.label + " (" + t.corpus + ")" : e.target }),
        el("dt", { text: "Corpus" }), el("dd", { text: e.corpus })
      ]));
      side.appendChild(el("p", { text: e.rationale || "" }));
      if (e.edge_class !== "store_association") side.appendChild(el("p", {}, [badge("PROPOSED CONNECTION — NOT A FINDING", "status")]));
    }
  }

  /* ---------------- graded edges table ---------------- */
  function renderEdges() {
    var root = $("#view-edges"); root.innerHTML = "";
    root.appendChild(el("h2", { text: "Graded edges" }));
    root.appendChild(el("p", { "class": "muted", text: S.edgeMeta.note }));
    var graded = S.edges.filter(function (e) { return e.edge_class !== "store_association"; });
    var tb = el("tbody");
    graded.forEach(function (e) {
      var s = S.byId[e.source], t = S.byId[e.target];
      tb.appendChild(el("tr", { "class": "clickable", onclick: function () { showView("graph"); S.gv.selectEdge(e.id); } }, [
        el("td", { text: s ? s.label : e.source }), el("td", { text: e.kind }), el("td", { text: t ? t.label : e.target }),
        el("td", {}, [badge(e.grade, "grade")]), el("td", {}, [badge(e.status, "status")]),
        el("td", {}, [badge(e.edge_class.replace(/_/g, " "), "status")]), el("td", { text: e.rationale || "" })
      ]));
    });
    root.appendChild(el("div", { "class": "tablewrap" }, [el("table", {}, [
      el("thead", {}, [el("tr", {}, ["From", "Kind", "To", "Grade", "Status", "Class", "Rationale"].map(function (h) { return el("th", { text: h }); }))]), tb])]));
    var assoc = S.edges.length - graded.length;
    root.appendChild(el("p", { "class": "muted small", text: graded.length + " graded edges shown. " + fmt(assoc) + " recorded episode→place associations are drawn in the graph when enabled." }));
    if (S.graph.collisions && S.graph.collisions.length) {
      root.appendChild(el("h3", { text: "Cross-corpus collisions / candidate leads" }));
      var ul = el("ul");
      S.graph.collisions.forEach(function (c) { ul.appendChild(el("li", { text: c.entity + " (" + c.type + ") across " + c.corpora.join(" ↔ ") + " — lead state " + c.lead_state + " — " + c.layer })); });
      root.appendChild(ul);
    }
  }

  /* ---------------- claims ---------------- */
  function renderClaims() {
    var root = $("#view-claims"); root.innerHTML = "";
    root.appendChild(el("h2", { text: "Claims" }));
    root.appendChild(el("p", { "class": "muted" }, [claimBadge(), " " + S.claimMeta.note]));
    var corpora = {}, grades = {};
    S.claims.forEach(function (c) { corpora[c.corpus] = 1; grades[c.grade] = 1; });
    var q = el("input", { type: "search", placeholder: "search claims…" });
    var cs = el("select", {}, [el("option", { value: "", text: "All corpora" })].concat(Object.keys(corpora).sort().map(function (c) { return el("option", { value: c, text: c }); })));
    var gs = el("select", {}, [el("option", { value: "", text: "All grades" })].concat(Object.keys(grades).sort().map(function (c) { return el("option", { value: c, text: c }); })));
    var info = el("span", { "class": "muted small" });
    root.appendChild(el("div", { "class": "toolbar" }, [el("label", {}, ["Search ", q]), cs, gs, info]));
    var tb = el("tbody");
    var pager = el("div", { "class": "pager" });
    root.appendChild(el("div", { "class": "tablewrap" }, [el("table", {}, [
      el("thead", {}, [el("tr", {}, ["", "Corpus", "Subject", "Predicate", "Object", "Grade", "Status", "Evidence"].map(function (h) { return el("th", { text: h }); }))]), tb])]));
    root.appendChild(pager);
    var page = 0, size = 100;
    function filtered() {
      var t = q.value.trim().toLowerCase();
      return S.claims.filter(function (c) {
        if (cs.value && c.corpus !== cs.value) return false;
        if (gs.value && c.grade !== gs.value) return false;
        if (t && (c.statement + " " + (c.evidence || "")).toLowerCase().indexOf(t) < 0) return false;
        return true;
      });
    }
    function draw() {
      var rows = filtered(); var pages = Math.max(1, Math.ceil(rows.length / size));
      if (page >= pages) page = pages - 1;
      tb.innerHTML = "";
      rows.slice(page * size, page * size + size).forEach(function (c) {
        var sw = badge(c.corpus, "corpus"); sw.style.background = color(c.corpus);
        tb.appendChild(el("tr", {}, [
          el("td", {}, [claimBadge()]), el("td", {}, [sw]), el("td", { text: String(c.subject) }),
          el("td", { text: String(c.predicate).replace(/_/g, " ") }), el("td", { text: String(c.object) }),
          el("td", {}, [badge(c.grade, "grade")]), el("td", {}, [badge(c.status, "status")]),
          el("td", { "class": "muted", text: c.evidence || "" })
        ]));
      });
      info.textContent = fmt(rows.length) + " claims";
      pager.innerHTML = "";
      var prev = el("button", { type: "button", text: "‹ Prev", onclick: function () { if (page > 0) { page--; draw(); } } });
      var next = el("button", { type: "button", text: "Next ›", onclick: function () { if (page < pages - 1) { page++; draw(); } } });
      pager.appendChild(prev); pager.appendChild(el("span", { "class": "muted small", text: "Page " + (page + 1) + " / " + pages })); pager.appendChild(next);
    }
    [q, cs, gs].forEach(function (i) { i.addEventListener("input", function () { page = 0; draw(); }); });
    draw();
  }

  /* ---------------- about ---------------- */
  function renderAbout() {
    var m = S.manifest, root = $("#view-about"); root.innerHTML = "";
    root.appendChild(el("h2", { text: "About the feed" }));
    root.appendChild(el("div", { "class": "card" }, [
      el("p", { text: "Corpus Web's corpora and connection graph live at home. This public site is a separate living sandbox fed only by published, fence-audited exports: the graph, graded edges, claims labeled as claims, and the seed exhibit. The page never reads the corpus stores." }),
      el("p", { text: "Grades are exported exactly as the home corpus recorded them and are never upgraded here. Cross-corpus edges are proposals awaiting review. A connection is a finding about a relationship, never a promotion inside a corpus." })
    ]));
    var stats = el("div", { "class": "grid cols3" });
    [[m.counts.nodes, "graph nodes"], [m.counts.edges, "edges"], [m.counts.claims, "claims (labeled as claims)"],
     [m.counts.exhibit_nodes, "seed exhibit nodes"], [m.fence_audit.violation_count, "fence-audit violations"], [Object.keys(m.files).length, "published files"]]
      .forEach(function (s) { stats.appendChild(el("div", { "class": "card" }, [el("div", { "class": "stat", text: fmt(s[0]) }), el("div", { "class": "statlabel", text: s[1] })])); });
    root.appendChild(stats);
    root.appendChild(el("h3", { text: "Export manifest" }));
    var dl = el("dl", { "class": "kv" });
    dl.appendChild(el("dt", { text: "generated" })); dl.appendChild(el("dd", { text: m.generated_at }));
    dl.appendChild(el("dt", { text: "exporter" })); dl.appendChild(el("dd", { text: m.exporter }));
    dl.appendChild(el("dt", { text: "fence audit" })); dl.appendChild(el("dd", { text: m.fence_audit.result }));
    dl.appendChild(el("dt", { text: "stores unchanged" })); dl.appendChild(el("dd", { text: String(m.sources_unchanged_after_export) }));
    root.appendChild(dl);
    var tb = el("tbody");
    Object.keys(m.files).sort().forEach(function (f) {
      tb.appendChild(el("tr", {}, [el("td", {}, [el("a", { href: f, text: f })]), el("td", { text: fmt(m.files[f].bytes) }), el("td", {}, [el("code", { text: m.files[f].sha256 })])]));
    });
    root.appendChild(el("div", { "class": "tablewrap" }, [el("table", {}, [el("thead", {}, [el("tr", {}, ["File", "Bytes", "SHA-256"].map(function (h) { return el("th", { text: h }); }))]), tb])]));
    root.appendChild(el("h3", { text: "Withheld from the public export" }));
    var ul = el("ul");
    (m.withheld || []).forEach(function (w) { ul.appendChild(el("li", { text: w.rows + " row(s) — " + w.reason })); });
    (m.stores_not_opened || []).forEach(function (s) { ul.appendChild(el("li", { text: s + " — not opened by the export" })); });
    root.appendChild(ul);
  }


  /* ================= Order #1287 ops-wall map ================= */
  var OPS_COLORS = COLORS;
  function gradeClass(g) {
    var u = String(g || "").toUpperCase();
    if (u.indexOf("DOCUMENTED") === 0) return "g-DOCUMENTED";
    if (u.indexOf("ATTESTED") === 0) return "g-ATTESTED";
    if (u.indexOf("ASSERTED") === 0) return "g-ASSERTED";
    if (u.indexOf("OPEN") === 0) return "g-OPEN";
    if (u.indexOf("PATTERN") === 0) return "g-PATTERN";
    return "g-OTHER";
  }
  function seededRandom(seed) { var x = seed >>> 0; return function () { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }

  function OpsMap(canvas, inspector) {
    this.canvas = canvas; this.ctx = canvas.getContext("2d"); this.inspector = inspector;
    this.scale = 1; this.ox = 0; this.oy = 0; this.pulse = null; this.drawing = null; this.selected = null;
    this.stars = null;
    this.bind(); this.resize(true); this.layout();
  }
  OpsMap.prototype.resize = function (skipDraw) {
    var dpr = window.devicePixelRatio || 1, r = this.canvas.getBoundingClientRect();
    this.w = r.width || 900; this.h = r.height || 520;
    this.canvas.width = this.w * dpr; this.canvas.height = this.h * dpr; this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.stars = null;
    if (!skipDraw && this.pts) { this.fit(); }
  };
  OpsMap.prototype.layout = function () {
    // Corpora as landmasses arranged around a central Corpus Web node.
    var groups = {};
    S.nodes.forEach(function (n) { if (n.kind === "episode") return; (groups[n.corpus] = groups[n.corpus] || []).push(n); });
    var order = ["confessionals", "sigil", "music", "science", "half-life", "silas", "heavenswatch", "disclosure"].filter(function (c) { return groups[c]; });
    Object.keys(groups).forEach(function (c) { if (order.indexOf(c) < 0) order.push(c); });
    var R = 330, pts = {}, lands = [];
    var episodeCounts = {};
    S.nodes.forEach(function (n) { if (n.kind === "episode") episodeCounts[n.corpus] = (episodeCounts[n.corpus] || 0) + 1; });
    var self = this;
    order.forEach(function (c, gi) {
      var a = -Math.PI / 2 + (gi / order.length) * Math.PI * 2;
      var cx = Math.cos(a) * R * 1.25, cy = Math.sin(a) * R * 0.82;
      var members = groups[c].slice().sort(function (p, q) {
        var kp = (p.kind === "phenomenon" || p.kind === "place") ? 0 : 1, kq = (q.kind === "phenomenon" || q.kind === "place") ? 0 : 1;
        return kp - kq || (p.id < q.id ? -1 : 1);
      });
      var rnd = seededRandom(gi * 7919 + 17);
      var rad = 26 + Math.sqrt(members.length) * 7.2;
      members.forEach(function (n, i) {
        var rr = Math.sqrt((i + 0.5) / members.length) * rad * 0.92;
        var b = i * 2.399963 + gi;
        var wob = 1 + (rnd() - 0.5) * 0.12;
        pts[n.id] = { id: n.id, x: cx + Math.cos(b) * rr * wob * 1.12, y: cy + Math.sin(b) * rr * wob * 0.9, node: n,
          r: n.kind === "episode" ? 1.7 : (n.kind === "phenomenon" || n.kind === "place" ? 4.2 : 3.2) };
      });
      lands.push({ corpus: c, cx: cx, cy: cy, r: rad, count: members.length, episodes: episodeCounts[c] || 0, angle: a });
    });
    this.pts = pts; this.lands = lands;
    this.arcs = S.edges.filter(function (e) { return e.edge_class !== "store_association" && pts[e.source] && pts[e.target]; });
    this.fit();
  };
  OpsMap.prototype.fit = function () {
    var xs = [], ys = [];
    this.lands.forEach(function (l) { xs.push(l.cx - l.r - 150, l.cx + l.r + 110); ys.push(l.cy - l.r - 40, l.cy + l.r + 50); });
    var minx = Math.min.apply(null, xs), maxx = Math.max.apply(null, xs), miny = Math.min.apply(null, ys), maxy = Math.max.apply(null, ys);
    this.scale = Math.min((this.w - 20) / (maxx - minx), (this.h - 20) / (maxy - miny));
    this.ox = this.w / 2 - ((minx + maxx) / 2) * this.scale; this.oy = this.h / 2 - ((miny + maxy) / 2) * this.scale;
    this.draw();
  };
  OpsMap.prototype.starfield = function () {
    if (this.stars) return this.stars;
    var rnd = seededRandom(1287), st = [];
    for (var i = 0; i < 260; i++) st.push([rnd() * this.w, rnd() * this.h, rnd() * 1.3 + 0.2, 0.25 + rnd() * 0.6]);
    this.stars = st; return st;
  };
  OpsMap.prototype.arcPath = function (a, b) {
    // quadratic arc bowed toward the central node
    var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    return { cx: mx * 0.45, cy: my * 0.45 };
  };
  OpsMap.prototype.draw = function () {
    var c = this.ctx, self = this;
    c.setTransform(window.devicePixelRatio || 1, 0, 0, window.devicePixelRatio || 1, 0, 0);
    c.fillStyle = "#02030a"; c.fillRect(0, 0, this.w, this.h);
    this.starfield().forEach(function (s) { c.globalAlpha = s[3]; c.fillStyle = "#dbeafe"; c.beginPath(); c.arc(s[0], s[1], s[2], 0, Math.PI * 2); c.fill(); });
    c.globalAlpha = 1;
    c.save(); c.translate(this.ox, this.oy); c.scale(this.scale, this.scale);
    // landmasses
    this.lands.forEach(function (l) {
      var col = OPS_COLORS[l.corpus] || "#94a3b8";
      var grd = c.createRadialGradient(l.cx, l.cy, l.r * 0.1, l.cx, l.cy, l.r * 1.25);
      grd.addColorStop(0, hexA(col, 0.20)); grd.addColorStop(0.7, hexA(col, 0.07)); grd.addColorStop(1, hexA(col, 0));
      c.fillStyle = grd; c.beginPath();
      var rnd = seededRandom(l.corpus.length * 131 + l.count);
      for (var i = 0; i <= 48; i++) {
        var t = (i / 48) * Math.PI * 2, wob = 1 + 0.08 * Math.sin(t * 3 + l.count) + 0.05 * Math.cos(t * 5 + l.r);
        var x = l.cx + Math.cos(t) * l.r * 1.2 * wob, y = l.cy + Math.sin(t) * l.r * 0.98 * wob;
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.closePath(); c.fill();
      c.strokeStyle = hexA(col, 0.35); c.lineWidth = 1 / self.scale; c.stroke();
    });
    // faint spokes from central node to each landmass (structure, not activity)
    this.lands.forEach(function (l) {
      c.beginPath(); c.moveTo(0, 0); c.lineTo(l.cx, l.cy); c.strokeStyle = "rgba(125,211,252,0.07)"; c.lineWidth = 1 / self.scale; c.stroke();
    });
    // points of light
    Object.keys(this.pts).forEach(function (id) {
      var p = self.pts[id], col = OPS_COLORS[p.node.corpus] || "#cbd5e1";
      var glow = p.r * 3.2;
      var g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, glow);
      g.addColorStop(0, hexA(col, p.node.kind === "episode" ? 0.55 : 0.9)); g.addColorStop(1, hexA(col, 0));
      c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, glow, 0, Math.PI * 2); c.fill();
      c.fillStyle = p.node.kind === "boundary" ? "#fca5a5" : "#f8fafc"; c.beginPath(); c.arc(p.x, p.y, p.r * 0.55, 0, Math.PI * 2); c.fill();
      if (self.selected && self.selected.id === id) { c.strokeStyle = "#fff"; c.lineWidth = 1.5 / self.scale; c.beginPath(); c.arc(p.x, p.y, p.r + 4, 0, Math.PI * 2); c.stroke(); }
    });
    // graded connection arcs: drawn fully; a newly exported arc draws progressively once, then stays
    var now = Date.now();
    this.arcs.forEach(function (e) {
      var a = self.pts[e.source], b = self.pts[e.target], q = self.arcPath(a, b);
      var progress = 1;
      if (self.drawing && self.drawing.ids[e.id] != null) {
        progress = Math.max(0, Math.min(1, (now - self.drawing.start) / 1400));
      }
      var col = e.edge_class === "collision" ? "#f0abfc" : (e.disclosure_boundary ? "#94a3b8" : "#a5f3fc");
      c.save();
      c.shadowColor = col; c.shadowBlur = 8;
      c.beginPath(); c.moveTo(a.x, a.y);
      if (progress < 1) partialQuad(c, a, q, b, progress); else c.quadraticCurveTo(q.cx, q.cy, b.x, b.y);
      c.strokeStyle = hexA(col, 0.9); c.lineWidth = (self.selected && self.selected.edge === e.id ? 3 : 1.6) / self.scale;
      if (e.status && String(e.status).indexOf("unaccepted") === 0) c.setLineDash([5 / self.scale, 3 / self.scale]);
      c.stroke(); c.restore(); c.setLineDash([]);
    });
    // landmass labels, pushed radially outward from the centre so they clear the landmasses
    this.lands.forEach(function (l) {
      var col = OPS_COLORS[l.corpus] || "#94a3b8";
      var dx = Math.cos(l.angle), dy = Math.sin(l.angle);
      var reach = l.r + 26 / self.scale;
      var lx = l.cx + dx * reach * 1.15, ly = l.cy + dy * reach;
      if (dy < -0.85 && l.corpus !== "disclosure") { ly = l.cy + l.r * 0.98 + 24 / self.scale; dx = 0; }
      if (l.corpus === "disclosure") { lx = l.cx; ly = l.cy + l.r + 30 / self.scale; c.textAlign = "center"; }
      else if (Math.abs(dx) < 0.35) { c.textAlign = "center"; ly += dy > 0 ? 10 / self.scale : -6 / self.scale; }
      else c.textAlign = dx > 0 ? "left" : "right";
      c.font = "600 " + (13 / self.scale) + "px ui-sans-serif, system-ui, sans-serif";
      c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 10;
      var name = l.corpus === "disclosure" ? "DISCLOSURE · BOUNDARY" : l.corpus.toUpperCase();
      c.fillText(name, lx, ly); c.shadowBlur = 0;
      c.fillStyle = "#94a3b8"; c.font = (10.5 / self.scale) + "px ui-sans-serif, system-ui, sans-serif";
      c.fillText(l.count.toLocaleString() + (l.corpus === "disclosure" ? " marker" : " points") + (l.episodes ? " · " + l.episodes.toLocaleString() + " episodes in Graph view" : ""), lx, ly + 13 / self.scale);
      c.textAlign = "start";
    });
    // central Corpus Web node
    var pulseR = 0;
    if (this.pulse) pulseR = Math.min(1, (now - this.pulse) / 1600);
    if (this.pulse && pulseR < 1) {
      c.beginPath(); c.arc(0, 0, 18 + pulseR * 60, 0, Math.PI * 2); c.strokeStyle = "rgba(125,211,252," + (1 - pulseR) + ")"; c.lineWidth = 2 / this.scale; c.stroke();
    }
    var cg = c.createRadialGradient(0, 0, 0, 0, 0, 46);
    cg.addColorStop(0, "rgba(186,230,253,0.95)"); cg.addColorStop(0.35, "rgba(56,189,248,0.45)"); cg.addColorStop(1, "rgba(56,189,248,0)");
    c.fillStyle = cg; c.beginPath(); c.arc(0, 0, 46, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#f0f9ff"; c.beginPath(); c.arc(0, 0, 9, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "rgba(186,230,253,0.8)"; c.lineWidth = 1.2 / this.scale; c.beginPath(); c.arc(0, 0, 15, 0, Math.PI * 2); c.stroke();
    c.fillStyle = "#e0f2fe"; c.textAlign = "center"; c.font = "700 " + (12 / this.scale) + "px ui-sans-serif, system-ui, sans-serif";
    c.fillText("CORPUS WEB", 0, 32 / this.scale + 12); c.textAlign = "start";
    c.restore();
  };
  function partialQuad(c, a, q, b, t) {
    // de Casteljau split: draw the curve up to parameter t
    var p01 = { x: a.x + (q.cx - a.x) * t, y: a.y + (q.cy - a.y) * t };
    var p12 = { x: q.cx + (b.x - q.cx) * t, y: q.cy + (b.y - q.cy) * t };
    var p = { x: p01.x + (p12.x - p01.x) * t, y: p01.y + (p12.y - p01.y) * t };
    c.quadraticCurveTo(p01.x, p01.y, p.x, p.y);
  }
  function hexA(hex, a) {
    var h = hex.replace("#", ""); if (h.length === 3) h = h.split("").map(function (x) { return x + x; }).join("");
    var n = parseInt(h, 16); return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  OpsMap.prototype.animateOnce = function () {
    // Runs only while a real newly-exported connection is drawing or the center is pulsing; then stops.
    var self = this;
    if (this.raf) return;
    var step = function () {
      self.draw();
      var now = Date.now();
      var active = (self.drawing && now - self.drawing.start < 1500) || (self.pulse && now - self.pulse < 1700);
      if (active) self.raf = requestAnimationFrame(step);
      else { self.raf = null; self.drawing = null; self.pulse = null; self.draw(); $("#map-status").textContent = "MAP IDLE · showing the last export"; }
    };
    this.raf = requestAnimationFrame(step);
  };
  OpsMap.prototype.pick = function (px, py) {
    var wx = (px - this.ox) / this.scale, wy = (py - this.oy) / this.scale, self = this;
    var best = null, bd = 12 / this.scale;
    Object.keys(this.pts).forEach(function (id) { var p = self.pts[id]; var d = Math.hypot(p.x - wx, p.y - wy); if (d < Math.max(bd, p.r + 3) && d < bd + p.r) { if (!best || d < best.d) best = { d: d, p: p }; } });
    if (best) return { type: "node", node: best.p.node };
    var be = null, bed = 7 / this.scale;
    this.arcs.forEach(function (e) {
      var a = self.pts[e.source], b = self.pts[e.target], q = self.arcPath(a, b);
      for (var i = 0; i <= 20; i++) {
        var t = i / 20, x = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * q.cx + t * t * b.x, y = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * q.cy + t * t * b.y;
        var d = Math.hypot(x - wx, y - wy); if (d < bed) { bed = d; be = e; }
      }
    });
    return be ? { type: "edge", edge: be } : null;
  };
  OpsMap.prototype.bind = function () {
    var self = this, drag = null, moved = false;
    this.canvas.addEventListener("pointerdown", function (ev) { drag = { x: ev.clientX, y: ev.clientY, ox: self.ox, oy: self.oy }; moved = false; self.canvas.setPointerCapture(ev.pointerId); });
    this.canvas.addEventListener("pointermove", function (ev) {
      if (!drag) return; var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      self.ox = drag.ox + dx; self.oy = drag.oy + dy; self.draw();
    });
    this.canvas.addEventListener("pointerup", function (ev) {
      if (drag && !moved) {
        var r = self.canvas.getBoundingClientRect(), hit = self.pick(ev.clientX - r.left, ev.clientY - r.top);
        self.selected = null;
        if (hit && hit.type === "node") { self.selected = { id: hit.node.id }; inspectGraph(self.inspector, { raw: hit.node }, "node"); }
        else if (hit && hit.type === "edge") { self.selected = { edge: hit.edge.id }; inspectGraph(self.inspector, { raw: hit.edge }, "edge"); }
        self.draw();
      }
      drag = null;
    });
    this.canvas.addEventListener("wheel", function (ev) {
      ev.preventDefault();
      var r = self.canvas.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
      var f = ev.deltaY < 0 ? 1.12 : 1 / 1.12, ns = Math.max(0.1, Math.min(8, self.scale * f));
      self.ox = px - (px - self.ox) * (ns / self.scale); self.oy = py - (py - self.oy) * (ns / self.scale); self.scale = ns; self.draw();
    }, { passive: false });
    window.addEventListener("resize", function () { self.resize(); });
  };

  function renderOpsMap() {
    S.ops = new OpsMap($("#opsmap"), $("#map-inspector"));
    var lg = $("#map-legend"); lg.innerHTML = "";
    S.ops.lands.forEach(function (l) {
      var d = el("span", { "class": "dot" }); d.style.background = color(l.corpus); d.style.color = color(l.corpus);
      lg.appendChild(el("div", { "class": "lg" }, [d, (l.corpus === "disclosure" ? "Disclosure (boundary only)" : l.corpus) + " · " + fmt(l.count)]));
    });
    lg.appendChild(el("div", { "class": "lg muted" }, ["— arc = graded connection (dashed = unaccepted)"]));
    lg.appendChild(el("div", { "class": "lg muted" }, ["◌ pink dashed arc = cross-corpus collision / candidate lead"]));
  }

  /* ================= bottom dashboard ================= */
  function counterValues() {
    var m = S.manifest.counts;
    var graded = S.edges.filter(function (e) { return e.edge_class !== "store_association"; }).length;
    return [[m.nodes, "points"], [graded, "graded arcs"], [m.claims, "claims"], [m.collisions, "candidate leads"],
      [S.exhibit.findings_count || 0, "findings"], [(S.events && S.events.counts.events) || 0, "work events"]];
  }
  function renderDashboard(changedIdx) {
    var box = $("#counters"); box.innerHTML = "";
    counterValues().forEach(function (cv, i) {
      var d = el("div", { "class": "counter" + (changedIdx && changedIdx[i] ? " changed" : "") }, [el("b", { text: fmt(cv[0]) }), el("span", { text: cv[1] })]);
      box.appendChild(d);
    });
    var le = S.manifest.generated_at;
    $("#le-value").textContent = le.replace("T", " ").replace(/([+-]\d\d:\d\d)$/, " UTC$1");
    // ticker: graded lines with the grade on the face
    var track = $("#ticker-track"); track.innerHTML = "";
    var lines = [];
    (S.graph.collisions || []).forEach(function (cl) { lines.push([cl.lead_state, "Candidate lead: " + cl.entity + " across " + cl.corpora.join(" ↔ ") + " (never a finding)"]); });
    S.edges.filter(function (e) { return e.edge_class === "graded_store_edge"; }).forEach(function (e) {
      var s = S.byId[e.source], t = S.byId[e.target];
      lines.push([e.grade, "Connection: " + (s ? s.label : e.source) + " ↔ " + (t ? t.label : e.target) + " · " + e.status]);
    });
    S.claims.filter(function (c) { return c.grade !== "UNGRADED"; }).forEach(function (c) { lines.push([c.grade, "CLAIM: " + c.statement]); });
    S.exhibit.claims.forEach(function (c) { lines.push([c.grade, "CLAIM (seed exhibit, synthetic scenario): " + c.statement]); });
    lines.forEach(function (ln) {
      var g = String(ln[0] || "UNGRADED").toUpperCase();
      track.appendChild(el("span", { "class": "tick" }, [el("span", { "class": "g " + gradeClass(g), text: g }), ln[1]]));
    });
    // crawl rail: real exported work events
    var list = $("#crawl-list"); list.innerHTML = "";
    var evs = (S.events && S.events.events) || [];
    if (!evs.length) list.appendChild(el("li", { "class": "muted", text: "No exported work events." }));
    evs.forEach(function (ev) {
      var label = ev.label.length > 150 ? ev.label.slice(0, 148) + "…" : ev.label;
      list.appendChild(el("li", {}, [el("span", { "class": "k", text: ev.kind.replace(/_/g, " ").toUpperCase() }),
        el("span", { "class": "g " + gradeClass(ev.grade), text: String(ev.grade).toUpperCase() }), " " + label,
        ev.occurred_at_utc ? el("span", { "class": "muted", text: " · " + ev.occurred_at_utc }) : null,
        ev.synthetic_scenario ? el("span", { "class": "syn", text: "[synthetic scenario]" }) : null]));
    });
  }

  /* ================= liveness: react only to a genuinely new export ================= */
  function startExportWatch() {
    var KEY = "corpusweb.lastSeenExport";
    var seen = null;
    try { seen = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { seen = null; }
    var current = snapshot();
    if (seen && seen.generated_at !== current.generated_at) applyNewExport(seen, current, true);
    remember(current);
    setInterval(function () {
      fetch(EXPORTS.manifest, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (m) {
        if (m.generated_at === S.manifest.generated_at) return; // quiet: nothing changes, map stays idle
        return Promise.all([loadJSON(EXPORTS.graph), loadJSON(EXPORTS.edges), loadJSON(EXPORTS.claims), loadJSON(EXPORTS.exhibit), loadJSON(EXPORTS.events)]).then(function (r) {
          var prev = snapshot();
          S.graph = r[0]; S.edges = r[1].edges; S.claims = r[2].claims; S.exhibit = r[3]; S.events = r[4]; S.manifest = m;
          S.nodes = S.graph.nodes; S.byId = {}; S.nodes.forEach(function (n) { S.byId[n.id] = n; });
          S.claimsByNode = {}; S.claims.forEach(function (c) { (c.links || []).forEach(function (id) { (S.claimsByNode[id] = S.claimsByNode[id] || []).push(c); }); });
          renderExhibit(); renderEdges(); renderClaims(); renderAbout();
          var cur = snapshot();
          applyNewExport(prev, cur, false);
          remember(cur);
          S.ops.layout(); renderDashboard(counterDelta(prev, cur));
          $("#foot-meta").textContent = "Export generated " + m.generated_at + " · " + fmt(m.counts.nodes) + " nodes · " + fmt(m.counts.edges) +
            " edges · " + fmt(m.counts.claims) + " claims · fence audit " + m.fence_audit.result + " (" + m.fence_audit.violation_count + " violations) · export-fed only";
        });
      }).catch(function () { /* export unreachable: keep showing the last export, idle */ });
    }, 60000);
  }
  function snapshot() {
    return { generated_at: S.manifest.generated_at,
      edges: S.edges.filter(function (e) { return e.edge_class !== "store_association"; }).map(function (e) { return e.id; }),
      counters: counterValues().map(function (c) { return c[0]; }) };
  }
  function remember(s) { try { localStorage.setItem("corpusweb.lastSeenExport", JSON.stringify(s)); } catch (e) {} }
  function counterDelta(prev, cur) { var d = {}; cur.counters.forEach(function (v, i) { if (!prev.counters || prev.counters[i] !== v) d[i] = true; }); return d; }
  function applyNewExport(prev, cur, fromStorage) {
    var old = {}; (prev.edges || []).forEach(function (id) { old[id] = 1; });
    var fresh = cur.edges.filter(function (id) { return !old[id]; });
    if (fresh.length) {
      var ids = {}; fresh.forEach(function (id) { ids[id] = 1; });
      S.ops.drawing = { ids: ids, start: Date.now() };
      S.ops.pulse = Date.now();
      $("#map-status").textContent = "NEW EXPORT · " + fresh.length + " new connection" + (fresh.length === 1 ? "" : "s") + " drawing";
      S.ops.animateOnce();
    }
  }

  function manualRailScroll() {
    ["#ticker-view", "#crawl-view"].forEach(function (sel) {
      var v = $(sel); if (!v) return;
      v.addEventListener("wheel", function (ev) { if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) { v.scrollLeft += ev.deltaY; ev.preventDefault(); } }, { passive: false });
    });
  }
  document.addEventListener("DOMContentLoaded", manualRailScroll);

  /* ---------------- canvas graph view ---------------- */
  function GraphView(canvas, side, nodes, edges, opts) {
    this.canvas = canvas; this.ctx = canvas.getContext("2d"); this.side = side; this.allNodes = nodes; this.allEdges = edges;
    this.opts = opts || {}; this.scale = 1; this.ox = 0; this.oy = 0; this.search = ""; this.assoc = false;
    this.byId = {}; nodes.forEach(function (n) { this.byId[n.id] = n; }, this);
    this.bind(); this.resize(); this.rebuild();
  }
  GraphView.prototype.resize = function () {
    var dpr = window.devicePixelRatio || 1, r = this.canvas.getBoundingClientRect();
    this.w = r.width || 800; this.h = r.height || 500;
    this.canvas.width = this.w * dpr; this.canvas.height = this.h * dpr; this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.nodes) this.draw();
  };
  GraphView.prototype.rebuild = function () {
    var self = this;
    var vis = this.allNodes.filter(function (n) { return !self.opts.filter || self.opts.filter(n); });
    var ids = {}; vis.forEach(function (n) { ids[n.id] = n; });
    var edges = this.allEdges.filter(function (e) {
      if (!ids[e.source] || !ids[e.target]) return false;
      if (!self.opts.exhibit && e.edge_class === "store_association" && !self.assoc) return false;
      return true;
    });
    if (!this.opts.exhibit && !this.assoc) {
      // hide orphaned episodes unless connected by a visible edge
      var linked = {}; edges.forEach(function (e) { linked[e.source] = linked[e.target] = 1; });
      vis = vis.filter(function (n) { return n.kind !== "episode" || linked[n.id] || (self.search && n.label.toLowerCase().indexOf(self.search) >= 0); });
    }
    this.nodes = vis; this.edges = edges;
    this.layout();
    this.fit();
    var st = $("#g-stats");
    if (st && !this.opts.exhibit) st.textContent = fmt(vis.length) + " nodes and " + fmt(edges.length) + " edges drawn" + (this.assoc ? "" : " (episode associations hidden; episodes appear when linked or searched)") + ".";
  };
  GraphView.prototype.layout = function () {
    var ns = this.nodes, n = ns.length;
    var groups = {}; ns.forEach(function (x) { (groups[x.corpus] = groups[x.corpus] || []).push(x); });
    var gk = Object.keys(groups), R = Math.max(220, Math.sqrt(n) * 26);
    gk.forEach(function (g, gi) {
      var a = (gi / gk.length) * Math.PI * 2, cx = Math.cos(a) * R, cy = Math.sin(a) * R;
      groups[g].forEach(function (x, i) {
        var rr = 30 + Math.sqrt(i) * 16, b = i * 2.39996;
        x.x = cx + Math.cos(b) * rr; x.y = cy + Math.sin(b) * rr; x.vx = 0; x.vy = 0;
      });
    });
    var idx = {}; ns.forEach(function (x, i) { idx[x.id] = i; });
    var E = this.edges.map(function (e) { return [idx[e.source], idx[e.target]]; });
    var iters = n > 900 ? 120 : 260;
    for (var it = 0; it < iters; it++) {
      var k = 1 - it / iters;
      for (var i = 0; i < n; i++) {
        var a1 = ns[i];
        for (var j = i + 1; j < n; j++) {
          var b1 = ns[j], dx = a1.x - b1.x, dy = a1.y - b1.y, d2 = dx * dx + dy * dy + 0.01;
          if (d2 > 90000) continue;
          var f = 900 / d2, d = Math.sqrt(d2);
          var fx = (dx / d) * f, fy = (dy / d) * f;
          a1.vx += fx; a1.vy += fy; b1.vx -= fx; b1.vy -= fy;
        }
        if (a1.corpus === groups && 0) {}
      }
      E.forEach(function (p) {
        var a2 = ns[p[0]], b2 = ns[p[1]]; if (!a2 || !b2) return;
        var dx = b2.x - a2.x, dy = b2.y - a2.y, d = Math.sqrt(dx * dx + dy * dy) + 0.01;
        var f = (d - 70) * 0.02;
        a2.vx += (dx / d) * f; a2.vy += (dy / d) * f; b2.vx -= (dx / d) * f; b2.vy -= (dy / d) * f;
      });
      for (var q = 0; q < n; q++) {
        var x = ns[q];
        x.vx -= x.x * 0.002; x.vy -= x.y * 0.002;
        x.x += Math.max(-20, Math.min(20, x.vx)) * k; x.y += Math.max(-20, Math.min(20, x.vy)) * k;
        x.vx *= 0.6; x.vy *= 0.6;
      }
    }
  };
  GraphView.prototype.fit = function () {
    if (!this.nodes.length) { this.draw(); return; }
    var xs = this.nodes.map(function (n) { return n.x; }), ys = this.nodes.map(function (n) { return n.y; });
    var minx = Math.min.apply(null, xs), maxx = Math.max.apply(null, xs), miny = Math.min.apply(null, ys), maxy = Math.max.apply(null, ys);
    var sx = (this.w - 80) / Math.max(1, maxx - minx), sy = (this.h - 80) / Math.max(1, maxy - miny);
    this.scale = Math.min(sx, sy, 2.5);
    this.ox = this.w / 2 - ((minx + maxx) / 2) * this.scale; this.oy = this.h / 2 - ((miny + maxy) / 2) * this.scale;
    this.draw();
  };
  GraphView.prototype.draw = function () {
    var c = this.ctx, self = this;
    c.clearRect(0, 0, this.w, this.h);
    c.save(); c.translate(this.ox, this.oy); c.scale(this.scale, this.scale);
    var vis = {}; this.nodes.forEach(function (n) { vis[n.id] = n; });
    this.edges.forEach(function (e) {
      var a = vis[e.source], b = vis[e.target]; if (!a || !b) return;
      var sel = self.selected && self.selected.type === "edge" && self.selected.item === e;
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y);
      if (e.edge_class === "store_association") { c.strokeStyle = "rgba(148,163,184,0.18)"; c.lineWidth = 0.6 / self.scale; }
      else if (e.edge_class === "collision") { c.strokeStyle = sel ? "#fff" : "#f0abfc"; c.lineWidth = 2.2 / self.scale; c.setLineDash([6 / self.scale, 4 / self.scale]); }
      else { c.strokeStyle = sel ? "#fff" : "rgba(196,181,253,0.85)"; c.lineWidth = (self.opts.exhibit ? 2 : 1.8) / self.scale; }
      c.stroke(); c.setLineDash([]);
    });
    var s = this.search;
    this.nodes.forEach(function (n) {
      var hit = s && n.label.toLowerCase().indexOf(s) >= 0;
      var sel = self.selected && self.selected.type === "node" && self.selected.item === n;
      c.beginPath(); c.arc(n.x, n.y, n.r + (hit ? 3 : 0), 0, Math.PI * 2);
      c.fillStyle = n.color; c.globalAlpha = s && !hit ? 0.25 : 1; c.fill();
      if (n.kind === "seed") { c.lineWidth = 2 / self.scale; c.strokeStyle = "#fff"; c.stroke(); }
      if (n.kind === "boundary") { c.setLineDash([3 / self.scale, 3 / self.scale]); c.strokeStyle = "#fca5a5"; c.lineWidth = 2 / self.scale; c.stroke(); c.setLineDash([]); }
      if (sel) { c.lineWidth = 3 / self.scale; c.strokeStyle = "#fff"; c.stroke(); }
      var showLabel = self.opts.exhibit || hit || sel || (n.kind !== "episode" && self.scale > 0.55) || self.scale > 1.8;
      if (showLabel) {
        c.fillStyle = "#e6ecf7"; c.font = (self.opts.exhibit ? 12 : 11) / self.scale + "px system-ui, sans-serif";
        var lab = n.label.length > 42 ? n.label.slice(0, 40) + "…" : n.label;
        c.fillText(lab, n.x + n.r + 3 / self.scale, n.y + 4 / self.scale);
      }
      c.globalAlpha = 1;
    });
    c.restore();
  };
  GraphView.prototype.toWorld = function (px, py) { return [(px - this.ox) / this.scale, (py - this.oy) / this.scale]; };
  GraphView.prototype.pick = function (px, py) {
    var w = this.toWorld(px, py), best = null, bd = Infinity;
    this.nodes.forEach(function (n) { var d = Math.hypot(n.x - w[0], n.y - w[1]); if (d < Math.max(n.r + 6 / 1, 10) && d < bd) { bd = d; best = n; } });
    if (best) return { type: "node", item: best };
    var vis = {}; this.nodes.forEach(function (n) { vis[n.id] = n; });
    var be = null, bed = 8 / this.scale;
    this.edges.forEach(function (e) {
      var a = vis[e.source], b = vis[e.target]; if (!a || !b || e.edge_class === "store_association") return;
      var dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
      var t = Math.max(0, Math.min(1, ((w[0] - a.x) * dx + (w[1] - a.y) * dy) / L));
      var d = Math.hypot(w[0] - (a.x + t * dx), w[1] - (a.y + t * dy));
      if (d < bed) { bed = d; be = e; }
    });
    return be ? { type: "edge", item: be } : null;
  };
  GraphView.prototype.select = function (p) {
    this.selected = p;
    if (p) this.opts.inspect(this.side, p.item, p.type);
    this.draw();
  };
  GraphView.prototype.selectEdge = function (id) {
    var e = this.allEdges.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    if (e.edge_class === "store_association") this.assoc = true;
    var drawn = this.edges.indexOf(e) >= 0;
    if (!drawn) this.rebuild();
    this.select({ type: "edge", item: e });
  };
  GraphView.prototype.focus = function (id) {
    var n = this.byId[id]; if (!n) return;
    var self = this;
    if (n.kind === "episode" && !this.assoc) {
      // show the episode by enabling associations
      this.assoc = true; var cb = $("#g-assoc"); if (cb) cb.checked = true;
    }
    if (this.nodes.indexOf(n) < 0) { var old = this.search; this.search = n.label.toLowerCase(); this.rebuild(); this.search = old; }
    setTimeout(function () {
      self.scale = 1.6; self.ox = self.w / 2 - n.x * self.scale; self.oy = self.h / 2 - n.y * self.scale;
      self.select({ type: "node", item: n });
    }, 30);
  };
  GraphView.prototype.bind = function () {
    var self = this, drag = null, moved = false;
    this.canvas.addEventListener("pointerdown", function (ev) { drag = { x: ev.clientX, y: ev.clientY, ox: self.ox, oy: self.oy }; moved = false; self.canvas.setPointerCapture(ev.pointerId); });
    this.canvas.addEventListener("pointermove", function (ev) {
      if (!drag) return;
      var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      self.ox = drag.ox + dx; self.oy = drag.oy + dy; self.draw();
    });
    this.canvas.addEventListener("pointerup", function (ev) {
      if (drag && !moved) { var r = self.canvas.getBoundingClientRect(); self.select(self.pick(ev.clientX - r.left, ev.clientY - r.top)); }
      drag = null;
    });
    this.canvas.addEventListener("wheel", function (ev) {
      ev.preventDefault();
      var r = self.canvas.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
      var f = ev.deltaY < 0 ? 1.12 : 1 / 1.12, ns = Math.max(0.1, Math.min(6, self.scale * f));
      self.ox = px - (px - self.ox) * (ns / self.scale); self.oy = py - (py - self.oy) * (ns / self.scale); self.scale = ns; self.draw();
    }, { passive: false });
    window.addEventListener("resize", function () { self.resize(); });
  };
})();
