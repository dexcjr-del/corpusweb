/* Corpus Web — Collision Graph tab.
 * Restores the v1 "Graph" view (force-laid, corpus-colored dots) from dexcjr-del/corpusweb commit b807881
 * (assets/app.js blob 386f2ec0, GraphView + renderGraphView) as an alternate tab beside the v2 Observatory.
 * Reads ONLY the static JSON exports under ./data/ that the v2 site already ships (graph.json, edges.json, claims.json).
 * Layout settles once when the tab opens or a filter changes; nothing animates while idle (real pace only).
 */
(function () {
  "use strict";

  /* v1 corpus colors, unchanged from b807881 */
  var COLORS = { sigil: "#f0abfc", music: "#7dd3fc", science: "#86efac", confessionals: "#fdba74", "half-life": "#fcd34d",
    disclosure: "#64748b", silas: "#a5b4fc", heavenswatch: "#94a3b8" };
  function color(c) { return COLORS[c] || "#cbd5e1"; }
  function fmt(n) { return (n || 0).toLocaleString("en-US"); }
  function $(s, r) { return (r || document).querySelector(s); }
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k.indexOf("on") === 0) e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function loadJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); });
  }

  var G = { loaded: false, loading: null, gv: null, enabled: {} };

  /* ---------------- view switch (Observatory | Collision Graph) ---------------- */
  var OBS_ONLY = ["#observatory-canvas", "#sky-hud", "#hero", "#grade-legend", "#callouts", ".tool-rail", ".zoom-ctl", "#inspector"];

  function setView(view, opts) {
    opts = opts || {};
    var graph = view === "graph";
    var panel = $("#collision-graph");
    if (!panel) return;
    document.body.classList.toggle("view-graph", graph);
    panel.hidden = !graph;
    OBS_ONLY.forEach(function (sel) {
      var n = $(sel); if (!n) return;
      if (graph) { if (!n.hasAttribute("data-cg-prev-hidden")) n.setAttribute("data-cg-prev-hidden", n.hidden ? "1" : "0"); n.hidden = true; }
      else if (n.hasAttribute("data-cg-prev-hidden")) { n.hidden = n.getAttribute("data-cg-prev-hidden") === "1"; n.removeAttribute("data-cg-prev-hidden"); }
    });
    document.querySelectorAll(".view-tab").forEach(function (b) {
      var on = b.getAttribute("data-view") === (graph ? "graph" : "observatory");
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    if (graph) {
      ensureLoaded().then(function () {
        if (!G.gv) return;
        G.gv.resize();
        if (!G.gv.laidOut) G.gv.rebuild(); else G.gv.draw();
      });
    } else {
      window.dispatchEvent(new Event("resize"));
    }
    if (opts.hash !== false) {
      var h = graph ? "#collision-graph" : "#observatory";
      if (location.hash !== h) history.replaceState(null, "", h);
    }
    if (opts.scroll !== false) window.scrollTo({ top: 0, behavior: "instant" in document.documentElement.style ? "instant" : "auto" });
  }

  function ensureLoaded() {
    if (G.loaded) return Promise.resolve();
    if (G.loading) return G.loading;
    var status = $("#cg-status");
    if (status) status.textContent = "Loading exported graph…";
    G.loading = Promise.all([loadJSON("data/graph.json"), loadJSON("data/edges.json"), loadJSON("data/claims.json")])
      .then(function (r) { buildGraph(r[0], r[1], r[2]); G.loaded = true; })
      .catch(function (e) {
        if (status) status.textContent = "Graph export failed to load: " + e.message;
        console.error("Collision Graph:", e);
      });
    return G.loading;
  }

  /* ---------------- graph build (v1 renderGraphView) ---------------- */
  function buildGraph(graph, edgesDoc, claimsDoc) {
    G.graph = graph;
    G.nodes = graph.nodes;
    G.edges = edgesDoc.edges || edgesDoc;
    G.claims = claimsDoc.claims || [];
    G.byId = {}; G.nodes.forEach(function (n) { G.byId[n.id] = n; });
    G.claimsByNode = {};
    G.claims.forEach(function (c) { (c.links || []).forEach(function (id) { (G.claimsByNode[id] = G.claimsByNode[id] || []).push(c); }); });
    G.collisions = graph.collisions || [];
    G.collisionMembers = {};
    G.collisions.forEach(function (cl) { (cl.members || []).forEach(function (m) { G.collisionMembers[m] = cl; }); });

    /* corpus legend + filters, counts from graph.json nodes */
    var fs = $("#cg-corpora");
    var corpora = {};
    G.nodes.forEach(function (n) { corpora[n.corpus] = (corpora[n.corpus] || 0) + 1; });
    fs.querySelectorAll("label").forEach(function (l) { l.remove(); });
    Object.keys(corpora).sort().forEach(function (c) {
      G.enabled[c] = true;
      var cb = el("input", { type: "checkbox", "data-corpus": c }); cb.checked = true;
      cb.addEventListener("change", function () { G.enabled[c] = cb.checked; G.gv.rebuild(); });
      var sw = el("i", { "class": "cg-swatch", "aria-hidden": "true" }); sw.style.background = color(c); sw.style.color = color(c);
      fs.appendChild(el("label", { title: c + ": " + fmt(corpora[c]) + " exported nodes" }, [cb, sw, el("span", { "class": "cg-cname", text: c }), el("span", { "class": "cg-ccount", text: fmt(corpora[c]) })]));
    });

    /* collision leads list (graph.json collisions, candidate-grade) */
    var cl = $("#cg-collisions");
    cl.innerHTML = "";
    G.collisions.forEach(function (c) {
      var li = el("li", {}, [el("button", { type: "button", "class": "cg-coll-btn", title: "Focus this collision",
        onclick: function () { G.gv.focusCollision(c); } }, [
        el("b", { text: c.entity }), " ", el("span", { "class": "cg-coll-meta", text: c.corpora.join(" ↔ ") + " · " + c.lead_state })])]);
      cl.appendChild(li);
    });
    if (!G.collisions.length) cl.appendChild(el("li", { "class": "cg-muted", text: "No collisions in this export." }));
    var cc = $("#cg-coll-count"); if (cc) cc.textContent = String(G.collisions.length);

    var nodes = G.nodes.map(function (n) {
      return { id: n.id, label: n.label, corpus: n.corpus, kind: n.kind, color: color(n.corpus), raw: n,
        collision: !!G.collisionMembers[n.id],
        r: n.kind === "episode" ? 3 : (n.kind === "phenomenon" || n.kind === "place" ? 7 : 6) };
    });
    var edges = G.edges.map(function (e) { return { id: e.id, source: e.source, target: e.target, kind: e.kind, edge_class: e.edge_class, raw: e }; });
    G.gv = new GraphView($("#cg-canvas"), $("#cg-inspector-body"), nodes, edges, { inspect: inspectGraph, filter: function (n) { return G.enabled[n.corpus] !== false; } });

    $("#cg-search").addEventListener("input", function () { G.gv.search = this.value.trim().toLowerCase(); G.gv.draw(); });
    $("#cg-assoc").addEventListener("change", function () { G.gv.assoc = this.checked; G.gv.rebuild(); });
    $("#cg-reset").addEventListener("click", function () {
      G.gv.search = ""; $("#cg-search").value = "";
      G.gv.assoc = false; $("#cg-assoc").checked = false;
      Object.keys(G.enabled).forEach(function (c) { G.enabled[c] = true; });
      fs.querySelectorAll("input").forEach(function (cb) { cb.checked = true; });
      G.gv.selected = null; showHint();
      G.gv.rebuild();
    });
    $("#cg-inspector-close").addEventListener("click", function () { G.gv.select(null); showHint(); });
    var st = $("#cg-status"); if (st) st.textContent = "";
  }

  function showHint() {
    var b = $("#cg-inspector-body");
    b.innerHTML = "";
    b.appendChild(el("p", { "class": "cg-muted", text: "Click a dot or an edge to inspect it. Scroll to zoom, drag to pan. Hover a dot to see its name and corpus." }));
  }

  function badge(text, cls) { return el("span", { "class": "badge " + (cls || "badge-neutral"), text: text }); }
  function gradeBadge(g) {
    var k = String(g || "").toUpperCase();
    var cls = k === "DOCUMENTED" ? "badge-documented" : k === "ATTESTED" ? "badge-attested" : k === "ASSERTED" ? "badge-asserted" : k === "UNGRADED" ? "badge-ungraded" : "badge-neutral";
    return badge(g, cls);
  }

  /* v1 inspectGraph, restyled to the Observatory inspector */
  function inspectGraph(body, item, type) {
    $("#cg-inspector").hidden = false;
    if (!item) { showHint(); return; }
    body.innerHTML = "";
    if (type === "node") {
      var n = item.raw;
      body.appendChild(el("h4", { text: n.label }));
      var sw = el("i", { "class": "cg-swatch", "aria-hidden": "true" }); sw.style.background = color(n.corpus);
      body.appendChild(el("div", { "class": "inspector-meta" }, [el("span", { "class": "badge badge-neutral cg-corpus-badge" }, [sw, " " + n.corpus]), badge(n.kind)]));
      var lead = G.collisionMembers[n.id];
      if (lead) body.appendChild(el("p", { "class": "inspector-text" }, [badge("COLLISION LEAD", "badge-collision"), " “" + lead.entity + "” across " + lead.corpora.join(" ↔ ") + " — " + lead.layer + " (lead state " + lead.lead_state + ")"]));
      if (n.summary) body.appendChild(el("p", { "class": "inspector-text", text: n.summary }));
      if (n.detail) body.appendChild(el("p", { "class": "inspector-text cg-muted", text: n.detail }));
      var dl = el("dl", { "class": "cg-kv" });
      Object.keys(n.meta || {}).forEach(function (k) { dl.appendChild(el("dt", { text: k.replace(/_/g, " ") })); dl.appendChild(el("dd", { text: String(n.meta[k]) })); });
      if (n.provenance) { dl.appendChild(el("dt", { text: "provenance" })); dl.appendChild(el("dd", { text: [n.provenance.store, n.provenance.table, n.provenance.rowid != null ? "row " + n.provenance.rowid : n.provenance.key].filter(Boolean).join(" · ") })); }
      body.appendChild(dl);
      var inc = G.edges.filter(function (e) { return e.source === n.id || e.target === n.id; });
      var graded = inc.filter(function (e) { return e.edge_class !== "store_association"; });
      body.appendChild(el("div", { "class": "cg-sub", text: "GRADED EDGES (" + graded.length + ")" }));
      var ul = el("ul", { "class": "cg-list" });
      graded.forEach(function (e) {
        var other = G.byId[e.source === n.id ? e.target : e.source];
        ul.appendChild(el("li", {}, [el("button", { type: "button", "class": "cg-link", text: e.kind + " → " + (other ? other.label : "?") + " [" + e.grade + ", " + e.status + "]",
          onclick: function () { G.gv.selectEdge(e.id); } })]));
      });
      if (!graded.length) ul.appendChild(el("li", { "class": "cg-muted", text: "None." }));
      body.appendChild(ul);
      if (inc.length - graded.length) body.appendChild(el("p", { "class": "cg-muted cg-small", text: (inc.length - graded.length) + " recorded episode associations." }));
      var cs = G.claimsByNode[n.id] || [];
      body.appendChild(el("div", { "class": "cg-sub", text: "CLAIMS TOUCHING THIS NODE (" + cs.length + ")" }));
      var cu = el("ul", { "class": "cg-list" });
      cs.slice(0, 40).forEach(function (c) { cu.appendChild(el("li", {}, [badge("CLAIM", "badge-neutral"), " " + c.statement + " ", gradeBadge(c.grade)])); });
      if (cs.length > 40) cu.appendChild(el("li", { "class": "cg-muted", text: "… " + (cs.length - 40) + " more" }));
      if (!cs.length) cu.appendChild(el("li", { "class": "cg-muted", text: "None." }));
      body.appendChild(cu);
      body.appendChild(el("div", { "class": "inspector-code", text: "ID: " + n.id }));
    } else {
      var e = item.raw;
      var s = G.byId[e.source], t = G.byId[e.target];
      body.appendChild(el("h4", { text: "Edge · " + e.kind }));
      body.appendChild(el("div", { "class": "inspector-meta" }, [gradeBadge(e.grade), badge("status: " + e.status), badge(e.edge_class.replace(/_/g, " "), e.edge_class === "collision" ? "badge-collision" : "badge-neutral")]));
      body.appendChild(el("dl", { "class": "cg-kv" }, [
        el("dt", { text: "from" }), el("dd", { text: s ? s.label + " (" + s.corpus + ")" : e.source }),
        el("dt", { text: "to" }), el("dd", { text: t ? t.label + " (" + t.corpus + ")" : e.target }),
        el("dt", { text: "corpus" }), el("dd", { text: e.corpus })]));
      if (e.rationale) body.appendChild(el("p", { "class": "inspector-text", text: e.rationale }));
      if (e.edge_class !== "store_association") body.appendChild(el("p", {}, [badge("PROPOSED CONNECTION — NOT A FINDING", "badge-neutral")]));
      body.appendChild(el("div", { "class": "inspector-code", text: "ID: " + e.id }));
    }
  }

  /* ---------------- canvas graph (v1 GraphView) ---------------- */
  function GraphView(canvas, side, nodes, edges, opts) {
    this.canvas = canvas; this.ctx = canvas.getContext("2d"); this.side = side; this.allNodes = nodes; this.allEdges = edges;
    this.opts = opts || {}; this.scale = 1; this.ox = 0; this.oy = 0; this.search = ""; this.assoc = false; this.hover = null;
    this.byId = {}; nodes.forEach(function (n) { this.byId[n.id] = n; }, this);
    this.bind(); this.resize();
  }
  GraphView.prototype.resize = function () {
    var dpr = window.devicePixelRatio || 1, r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(this.w * dpr); this.canvas.height = Math.round(this.h * dpr); this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.nodes) { if (!this.userMoved) this.fit(); else this.draw(); }
  };
  GraphView.prototype.rebuild = function () {
    var self = this;
    var vis = this.allNodes.filter(function (n) { return !self.opts.filter || self.opts.filter(n); });
    var ids = {}; vis.forEach(function (n) { ids[n.id] = n; });
    var edges = this.allEdges.filter(function (e) {
      if (!ids[e.source] || !ids[e.target]) return false;
      if (e.edge_class === "store_association" && !self.assoc) return false;
      return true;
    });
    if (!this.assoc) {
      var linked = {}; edges.forEach(function (e) { linked[e.source] = linked[e.target] = 1; });
      vis = vis.filter(function (n) { return n.kind !== "episode" || linked[n.id] || (self.search && n.label.toLowerCase().indexOf(self.search) >= 0); });
    }
    this.nodes = vis; this.edges = edges;
    this.layout();
    this.laidOut = true; this.userMoved = false;
    this.fit();
    var st = $("#cg-stats");
    if (st) {
      var drawnCol = edges.filter(function (e) { return e.edge_class === "collision"; }).length;
      var drawnGraded = edges.filter(function (e) { return e.edge_class === "graded_store_edge"; }).length;
      st.textContent = fmt(vis.length) + " nodes and " + fmt(edges.length) + " edges drawn · " + drawnGraded + " graded proposal edges · " + drawnCol + " collision edges" +
        (this.assoc ? "" : " · episode associations hidden (episodes appear when linked or searched)") +
        " · export totals: " + fmt(this.allNodes.length) + " nodes, " + fmt(this.allEdges.length) + " edges.";
    }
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
    if (!this.nodes || !this.nodes.length || !this.w) { if (this.nodes) this.draw(); return; }
    var xs = this.nodes.map(function (n) { return n.x; }), ys = this.nodes.map(function (n) { return n.y; });
    var minx = Math.min.apply(null, xs), maxx = Math.max.apply(null, xs), miny = Math.min.apply(null, ys), maxy = Math.max.apply(null, ys);
    var sx = (this.w - 80) / Math.max(1, maxx - minx), sy = (this.h - 110) / Math.max(1, maxy - miny);
    this.scale = Math.min(sx, sy, 2.5);
    this.ox = this.w / 2 - ((minx + maxx) / 2) * this.scale; this.oy = this.h / 2 - ((miny + maxy) / 2) * this.scale + 14;
    this.draw();
  };
  GraphView.prototype.draw = function () {
    if (!this.nodes || !this.w) return;
    var c = this.ctx, self = this;
    c.clearRect(0, 0, this.w, this.h);
    c.save(); c.translate(this.ox, this.oy); c.scale(this.scale, this.scale);
    var vis = {}; this.nodes.forEach(function (n) { vis[n.id] = n; });
    var selNode = this.selected && this.selected.type === "node" ? this.selected.item : null;
    var near = {};
    if (selNode) this.edges.forEach(function (e) { if (e.source === selNode.id) near[e.target] = 1; if (e.target === selNode.id) near[e.source] = 1; });
    /* non-collision edges first, collision edges on top */
    var ordered = this.edges.filter(function (e) { return e.edge_class !== "collision"; }).concat(this.edges.filter(function (e) { return e.edge_class === "collision"; }));
    ordered.forEach(function (e) {
      var a = vis[e.source], b = vis[e.target]; if (!a || !b) return;
      var sel = self.selected && self.selected.type === "edge" && self.selected.item === e;
      var touch = selNode && (e.source === selNode.id || e.target === selNode.id);
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y);
      if (e.edge_class === "store_association") { c.strokeStyle = "rgba(190,200,220,0.22)"; c.lineWidth = 0.6 / self.scale; }
      else if (e.edge_class === "collision") {
        c.strokeStyle = sel ? "#fff" : "#f0abfc"; c.lineWidth = 2.6 / self.scale; c.setLineDash([6 / self.scale, 4 / self.scale]);
        c.shadowColor = "#f0abfc"; c.shadowBlur = 10;
      } else {
        c.strokeStyle = sel ? "#fff" : (touch ? "rgba(240,212,154,0.95)" : "rgba(214,200,255,0.8)"); c.lineWidth = (touch ? 2.4 : 1.8) / self.scale;
      }
      c.stroke(); c.setLineDash([]); c.shadowBlur = 0;
    });
    var s = this.search;
    this.nodes.forEach(function (n) {
      var hit = s && n.label.toLowerCase().indexOf(s) >= 0;
      var sel = selNode === n;
      var hov = self.hover === n;
      var dim = (s && !hit) || (selNode && !sel && !near[n.id]);
      c.beginPath(); c.arc(n.x, n.y, n.r + (hit ? 3 : 0), 0, Math.PI * 2);
      c.fillStyle = n.color; c.globalAlpha = dim ? 0.22 : 1;
      c.shadowColor = n.color; c.shadowBlur = n.kind === "episode" ? 3 : 9;
      c.fill(); c.shadowBlur = 0;
      if (n.collision) { c.beginPath(); c.arc(n.x, n.y, n.r + 5 / Math.sqrt(self.scale), 0, Math.PI * 2); c.setLineDash([3 / self.scale, 3 / self.scale]); c.strokeStyle = "#f0abfc"; c.lineWidth = 1.6 / self.scale; c.stroke(); c.setLineDash([]); }
      if (n.kind === "boundary") { c.setLineDash([3 / self.scale, 3 / self.scale]); c.strokeStyle = "#fca5a5"; c.lineWidth = 2 / self.scale; c.stroke(); c.setLineDash([]); }
      if (sel || hov) { c.lineWidth = 2.5 / self.scale; c.strokeStyle = "#fff"; c.stroke(); }
      var showLabel = hit || sel || hov || n.collision || (n.kind !== "episode" && self.scale > 0.55) || self.scale > 1.8;
      if (showLabel && !dim) {
        c.fillStyle = "#ece4d3"; c.font = 11 / self.scale + "px system-ui, sans-serif";
        var lab = n.label.length > 42 ? n.label.slice(0, 40) + "…" : n.label;
        c.fillText(lab, n.x + n.r + 3 / self.scale, n.y + 4 / self.scale);
      }
      c.globalAlpha = 1;
    });
    c.restore();
  };
  GraphView.prototype.toWorld = function (px, py) { return [(px - this.ox) / this.scale, (py - this.oy) / this.scale]; };
  GraphView.prototype.pick = function (px, py) {
    if (!this.nodes) return null;
    var w = this.toWorld(px, py), best = null, bd = Infinity;
    this.nodes.forEach(function (n) { var d = Math.hypot(n.x - w[0], n.y - w[1]); if (d < Math.max(n.r + 6, 10) && d < bd) { bd = d; best = n; } });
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
    if (p) this.opts.inspect(this.side, p.item, p.type); else showHint();
    this.draw();
  };
  GraphView.prototype.selectEdge = function (id) {
    var e = this.edges.filter(function (x) { return x.id === id; })[0] || this.allEdges.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    if (e.edge_class === "store_association" && !this.assoc) { this.assoc = true; var cb = $("#cg-assoc"); if (cb) cb.checked = true; this.rebuild(); }
    if (this.edges.indexOf(e) < 0) this.rebuild();
    this.select({ type: "edge", item: e });
  };
  GraphView.prototype.centerOn = function (pts, scale) {
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var cx = (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2, cy = (Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2;
    this.scale = scale; this.ox = this.w / 2 - cx * this.scale; this.oy = this.h / 2 - cy * this.scale; this.userMoved = true;
  };
  GraphView.prototype.focus = function (id) {
    var n = this.byId[id]; if (!n) return;
    if (this.nodes.indexOf(n) < 0) {
      if (n.kind === "episode" && !this.assoc) { this.assoc = true; var cb = $("#cg-assoc"); if (cb) cb.checked = true; }
      var old = this.search; this.search = n.label.toLowerCase(); this.rebuild(); this.search = old;
    }
    if (this.nodes.indexOf(n) < 0) return;
    this.centerOn([n], 1.6);
    this.select({ type: "node", item: n });
  };
  GraphView.prototype.focusCollision = function (cl) {
    var self = this;
    var members = (cl.members || []).map(function (m) { return self.byId[m]; }).filter(Boolean);
    members.forEach(function (m) { if (G.enabled[m.corpus] === false) { G.enabled[m.corpus] = true; var cb = $('#cg-corpora input[data-corpus="' + m.corpus + '"]'); if (cb) cb.checked = true; } });
    if (members.some(function (m) { return self.nodes.indexOf(m) < 0; })) this.rebuild();
    var pts = members.filter(function (m) { return self.nodes.indexOf(m) >= 0; });
    if (!pts.length) return;
    var edge = this.edges.filter(function (e) { return e.edge_class === "collision" && cl.members.indexOf(e.source) >= 0 && cl.members.indexOf(e.target) >= 0; })[0];
    var span = Math.max(Math.abs(pts[0].x - pts[pts.length - 1].x), Math.abs(pts[0].y - pts[pts.length - 1].y), 1);
    this.centerOn(pts, Math.max(0.8, Math.min(2.2, Math.min(this.w, this.h) * 0.45 / span)));
    if (edge) this.select({ type: "edge", item: edge }); else this.select({ type: "node", item: pts[0] });
  };
  GraphView.prototype.bind = function () {
    var self = this, drag = null, moved = false;
    var tip = $("#cg-tip");
    this.canvas.addEventListener("pointerdown", function (ev) { drag = { x: ev.clientX, y: ev.clientY, ox: self.ox, oy: self.oy }; moved = false; self.canvas.setPointerCapture(ev.pointerId); self.canvas.classList.add("dragging"); });
    this.canvas.addEventListener("pointermove", function (ev) {
      var r = self.canvas.getBoundingClientRect();
      if (drag) {
        var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) { moved = true; self.userMoved = true; }
        self.ox = drag.ox + dx; self.oy = drag.oy + dy; self.draw();
        if (tip) tip.hidden = true;
        return;
      }
      var p = self.pick(ev.clientX - r.left, ev.clientY - r.top);
      var hn = p && p.type === "node" ? p.item : null;
      self.canvas.style.cursor = p ? "pointer" : "grab";
      if (tip) {
        if (hn) {
          tip.hidden = false;
          tip.innerHTML = "";
          var sw = el("i", { "class": "cg-swatch", "aria-hidden": "true" }); sw.style.background = hn.color;
          tip.appendChild(sw); tip.appendChild(document.createTextNode(" " + hn.label + " · " + hn.corpus + " · " + hn.kind + (hn.collision ? " · collision lead" : "")));
          tip.style.left = Math.min(self.w - 20, ev.clientX - r.left + 14) + "px";
          tip.style.top = (ev.clientY - r.top + 16) + "px";
        } else tip.hidden = true;
      }
      if (hn !== self.hover) { self.hover = hn; self.draw(); }
    });
    this.canvas.addEventListener("pointerleave", function () { if (tip) tip.hidden = true; if (self.hover) { self.hover = null; self.draw(); } });
    this.canvas.addEventListener("pointerup", function (ev) {
      self.canvas.classList.remove("dragging");
      if (drag && !moved) { var r = self.canvas.getBoundingClientRect(); self.select(self.pick(ev.clientX - r.left, ev.clientY - r.top)); }
      drag = null;
    });
    this.canvas.addEventListener("wheel", function (ev) {
      ev.preventDefault();
      var r = self.canvas.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
      var f = ev.deltaY < 0 ? 1.12 : 1 / 1.12, ns = Math.max(0.1, Math.min(6, self.scale * f));
      self.ox = px - (px - self.ox) * (ns / self.scale); self.oy = py - (py - self.oy) * (ns / self.scale); self.scale = ns; self.userMoved = true; self.draw();
    }, { passive: false });
    window.addEventListener("resize", function () { if (document.body.classList.contains("view-graph")) self.resize(); });
  };

  /* ---------------- wiring ---------------- */
  function init() {
    var tabs = document.querySelectorAll(".view-tab");
    if (!tabs.length) return;
    tabs.forEach(function (b) {
      b.addEventListener("click", function () { setView(b.getAttribute("data-view")); });
      b.addEventListener("keydown", function (ev) {
        if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
        ev.preventDefault();
        var next = b.getAttribute("data-view") === "graph" ? "observatory" : "graph";
        setView(next);
        var t = $('.view-tab[data-view="' + next + '"]'); if (t) t.focus();
      });
    });
    /* v2 nav links point at page sections: leaving the graph view first keeps those anchors reachable */
    document.querySelectorAll(".nav-link").forEach(function (a) {
      a.addEventListener("click", function () {
        if (!document.body.classList.contains("view-graph")) return;
        var target = a.getAttribute("data-section");
        setView("observatory", { hash: false, scroll: false });
        if (target && target !== "observatory") { var s = document.getElementById(target); if (s) setTimeout(function () { s.scrollIntoView(); }, 0); }
      }, true);
    });
    var brand = $(".brand"); if (brand) brand.addEventListener("click", function () { if (document.body.classList.contains("view-graph")) setView("observatory"); }, true);
    window.addEventListener("hashchange", function () {
      var want = location.hash === "#collision-graph" || location.hash === "#graph" ? "graph" : "observatory";
      if ((want === "graph") !== document.body.classList.contains("view-graph")) setView(want, { hash: false });
    });
    showHint();
    if (location.hash === "#collision-graph" || location.hash === "#graph") setView("graph", { hash: false });
    window.__CORPUSWEB_GRAPH_TAB__ = { get state() { return G; }, setView: setView, colors: COLORS };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
