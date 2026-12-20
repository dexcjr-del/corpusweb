/* Corpus Web — North Star static build (Landmasses structure + Observatory language)
 * Export-fed ONLY from ./data/*.json. Zero external fetches, zero synthetic edges,
 * zero duplicated ticker loops, zero fake idle animation. */
(function () {
  "use strict";

  const EXPORTS = {
    manifest: "data/manifest.json",
    graph: "data/graph.json",
    edges: "data/edges.json",
    claims: "data/claims.json",
    events: "data/events.json",
    exhibit: "data/exhibits/mandela-polaroid-orbs.json"
  };

  /* Observatory Grade Palette — Gold / Blue / Violet / Muted Slate */
  const GRADE_STYLE = {
    DOCUMENTED: { hex: "#f0c351", glow: "rgba(240,195,81,0.55)", badge: "badge-documented", label: "DOCUMENTED" },
    ATTESTED:   { hex: "#5da9ff", glow: "rgba(93,169,255,0.55)", badge: "badge-attested",   label: "ATTESTED" },
    ASSERTED:   { hex: "#b07cff", glow: "rgba(176,124,255,0.55)", badge: "badge-asserted",   label: "ASSERTED" },
    UNGRADED:   { hex: "#7b8ba5", glow: "rgba(123,139,165,0.22)", badge: "badge-ungraded",   label: "UNGRADED" }
  };

  /* Deterministic Landmasses geometry around central hub (0, 0) */
  const LANDMASSES = {
    confessionals: {
      name: "CONFESSIONALS",
      cx: -315, cy: 10, rx: 195, ry: 155, seed: 11,
      fill: "rgba(52, 84, 138, 0.14)", stroke: "rgba(124, 166, 230, 0.42)",
      subtitle: "Testimony & episodes"
    },
    science: {
      name: "SCIENCE",
      cx: -35, cy: -195, rx: 118, ry: 76, seed: 23,
      fill: "rgba(42, 118, 126, 0.15)", stroke: "rgba(104, 198, 206, 0.42)",
      subtitle: "Empirical anomalies"
    },
    sigil: {
      name: "SIGIL",
      cx: 265, cy: -140, rx: 145, ry: 105, seed: 37,
      fill: "rgba(96, 68, 152, 0.16)", stroke: "rgba(170, 140, 235, 0.45)",
      subtitle: "Motifs & symbolism"
    },
    music: {
      name: "MUSIC",
      cx: 325, cy: 115, rx: 128, ry: 92, seed: 53,
      fill: "rgba(50, 108, 168, 0.15)", stroke: "rgba(110, 178, 240, 0.44)",
      subtitle: "Works & traditions"
    },
    "half-life": {
      name: "HALF-LIFE",
      cx: 20, cy: 192, rx: 142, ry: 82, seed: 71,
      fill: "rgba(136, 106, 48, 0.15)", stroke: "rgba(222, 184, 96, 0.44)",
      subtitle: "Compression & resistance"
    }
  };

  /* Outer-rim reference satellites for non-exported boundary corpora */
  const BOUNDARY_ZONES = {
    silas:        { name: "SILAS (ref)",        cx: -215, cy: -205, rx: 54, ry: 30, seed: 89 },
    disclosure:   { name: "DISCLOSURE (bound)", cx: -375, cy: -175, rx: 46, ry: 26, seed: 97 },
    heavenswatch: { name: "HEAVENSWATCH (ref)", cx: 138,  cy: -222, rx: 48, ry: 26, seed: 103 }
  };

  const state = {
    manifest: null,
    graph: null,
    edges: [],
    claims: [],
    events: [],
    exhibit: null,
    nodePos: Object.create(null),
    nodesById: Object.create(null),
    claimsByNode: Object.create(null),
    claimStars: [],
    edgesByNode: Object.create(null),
    gradedClaims: [],
    sortedEvents: [],
    showAssoc: true,
    showUngraded: true,
    selected: null,
    tickerTier: "ALL",
    bgStars: []
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function fmt(n) { return Number(n || 0).toLocaleString("en-US"); }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const k of Object.keys(attrs)) {
        if (k === "text") node.textContent = attrs[k];
        else if (k === "class") node.className = attrs[k];
        else if (k.startsWith("on")) node.addEventListener(k.slice(2), attrs[k]);
        else node.setAttribute(k, attrs[k]);
      }
    }
    if (children) {
      for (const c of children) {
        if (c == null) continue;
        node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
      }
    }
    return node;
  }

  /* Deterministic hash [0, 1) from string */
  function hash01(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return (h >>> 0) / 4294967296;
  }

  /* Map store grade verbatim into Observatory visual tier without ever hiding the store grade */
  function classifyGrade(rawGrade) {
    const g = String(rawGrade || "").trim().toUpperCase();
    if (!g || g.startsWith("UNGRADED") || g === "NONE" || g === "UNKNOWN") return "UNGRADED";
    if (g === "DOCUMENTED" || g === "MEASURED" || g === "SCHOLARLY") return "DOCUMENTED";
    if (g === "ATTESTED" || g.startsWith("ATTESTED") || g === "REPORTED" || g === "PATTERN") return "ATTESTED";
    if (g === "ASSERTED") return "ASSERTED";
    return "UNGRADED";
  }

  function gradeBadge(rawGrade) {
    const tier = classifyGrade(rawGrade);
    const st = GRADE_STYLE[tier];
    const raw = String(rawGrade || "UNGRADED").trim();
    const label = (raw.toUpperCase() === tier || raw.toUpperCase().startsWith(tier + " ")) ? raw : (tier + " · " + raw);
    return el("span", {
      class: "badge " + st.badge,
      "data-grade-tier": tier,
      "data-raw-grade": raw,
      text: label
    });
  }

  function loadJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (res) {
      if (!res.ok) throw new Error(url + " HTTP " + res.status);
      return res.json();
    });
  }

  /* Organic landmass contour radius multiplier */
  function contourRadius(angle, seed) {
    return 1.0
      + 0.11 * Math.sin(angle * 3 + seed * 0.7)
      + 0.07 * Math.cos(angle * 5 - seed * 1.3)
      + 0.04 * Math.sin(angle * 7 + seed * 2.1);
  }

  function traceLandmass(ctx, lm, scaleFactor) {
    const steps = 72;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const r = contourRadius(a, lm.seed) * scaleFactor;
      const x = lm.cx + Math.cos(a) * lm.rx * r;
      const y = lm.cy + Math.sin(a) * lm.ry * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  /* Build deterministic coordinates for all 1,613 nodes & 2,218 claim stars */
  function buildLayout() {
    const byCorpus = Object.create(null);
    for (const n of state.graph.nodes) {
      state.nodesById[n.id] = n;
      (byCorpus[n.corpus] = byCorpus[n.corpus] || []).push(n);
    }

    const goldenAngle = 2.399963229728653;
    for (const corpus of Object.keys(byCorpus)) {
      const nodes = byCorpus[corpus];
      nodes.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
      const zone = LANDMASSES[corpus] || BOUNDARY_ZONES[corpus] || { cx: 0, cy: -270, rx: 45, ry: 25, seed: 13 };
      const count = nodes.length;
      for (let i = 0; i < count; i++) {
        const n = nodes[i];
        const frac = count === 1 ? 0 : Math.sqrt((i + 0.5) / count);
        const angle = i * goldenAngle + hash01(n.id) * 0.45;
        const cr = contourRadius(angle, zone.seed);
        const rad = frac * 0.84 * cr;
        const x = zone.cx + Math.cos(angle) * zone.rx * rad;
        const y = zone.cy + Math.sin(angle) * zone.ry * rad;
        state.nodePos[n.id] = { x, y, node: n, corpus };
      }
    }

    /* Index claims to nodes & compute star positions for every claim */
    for (const c of state.claims) {
      const tier = classifyGrade(c.grade);
      const links = Array.isArray(c.links) ? c.links : [];
      for (const lid of links) {
        (state.claimsByNode[lid] = state.claimsByNode[lid] || []).push(c);
      }

      let x, y, anchorNode = null;
      for (const lid of links) {
        if (state.nodePos[lid]) {
          anchorNode = state.nodePos[lid];
          break;
        }
      }
      if (anchorNode) {
        const a = hash01(c.id + ":a") * Math.PI * 2;
        const d = 3.5 + hash01(c.id + ":d") * 9.5;
        x = anchorNode.x + Math.cos(a) * d;
        y = anchorNode.y + Math.sin(a) * d;
      } else {
        const zone = LANDMASSES[c.corpus] || { cx: 0, cy: 0, rx: 100, ry: 80, seed: 19 };
        const a = hash01(c.id + ":ca") * Math.PI * 2;
        const r = Math.sqrt(hash01(c.id + ":cr")) * 0.78 * contourRadius(a, zone.seed);
        x = zone.cx + Math.cos(a) * zone.rx * r;
        y = zone.cy + Math.sin(a) * zone.ry * r;
      }
      state.claimStars.push({ claim: c, tier, x, y, anchorId: anchorNode ? anchorNode.node.id : null });
    }

    /* Index edges per node */
    for (const e of state.edges) {
      (state.edgesByNode[e.source] = state.edgesByNode[e.source] || []).push(e);
      (state.edgesByNode[e.target] = state.edgesByNode[e.target] || []).push(e);
    }

    /* Deterministic quiet background starfield (non-data celestial backdrop) */
    state.bgStars = [];
    for (let i = 0; i < 180; i++) {
      const k = "bgstar:" + i;
      state.bgStars.push({
        x: (hash01(k + "x") - 0.5) * 1650,
        y: (hash01(k + "y") - 0.5) * 1000,
        r: 0.45 + hash01(k + "r") * 0.9,
        a: 0.10 + hash01(k + "a") * 0.22
      });
    }
  }

  /* Observatory Canvas Controller */
  function ObservatoryMap(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.scale = 1;
    this.ox = 0;
    this.oy = 0;
    this.w = 0;
    this.h = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderedEdgesAudit = [];
    this.bind();
    this.resize(true);
  }

  ObservatoryMap.prototype.resize = function (resetFit) {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.w = Math.max(320, Math.floor(rect.width));
    this.h = Math.max(320, Math.floor(rect.height));
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    if (resetFit) this.fit();
    else this.draw();
  };

  ObservatoryMap.prototype.fit = function () {
    const worldW = 1080;
    const worldH = 660;
    this.scale = Math.min(this.w / worldW, this.h / worldH) * 0.85;
    this.ox = this.w * 0.5;
    this.oy = this.h * 0.50;
    this.draw();
  };

  ObservatoryMap.prototype.arcControl = function (a, b) {
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const bend = Math.min(72, dist * 0.16);
    return { cx: mx - (dy / dist) * bend, cy: my + (dx / dist) * bend };
  };

  ObservatoryMap.prototype.draw = function () {
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    /* Deep midnight radial gradient */
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, "#0c1428");
    bg.addColorStop(0.55, "#070c18");
    bg.addColorStop(1, "#04060c");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.translate(this.ox, this.oy);
    ctx.scale(this.scale, this.scale);

    /* Subtle celestial background dust */
    for (const s of state.bgStars) {
      ctx.fillStyle = "rgba(196, 214, 245, " + s.a.toFixed(2) + ")";
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    /* Observatory declination rings & meridian hairlines */
    ctx.strokeStyle = "rgba(120, 152, 204, 0.08)";
    ctx.lineWidth = 1 / this.scale;
    for (const r of [115, 245, 385, 520]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-560, 0); ctx.lineTo(560, 0);
    ctx.moveTo(0, -340); ctx.lineTo(0, 340);
    ctx.stroke();

    /* 5 Glowing Continents (Landmasses structure) */
    const claimsByCorpus = (state.manifest && state.manifest.counts && state.manifest.counts.claims_by_corpus) || {};
    const nodesByCorpus = (state.manifest && state.manifest.counts && state.manifest.counts.nodes_by_corpus) || {};
    for (const key of Object.keys(LANDMASSES)) {
      const lm = LANDMASSES[key];
      /* Outer atmospheric glow */
      const glow = ctx.createRadialGradient(lm.cx, lm.cy, lm.rx * 0.15, lm.cx, lm.cy, lm.rx * 1.25);
      glow.addColorStop(0, lm.fill);
      glow.addColorStop(1, "rgba(5, 7, 13, 0)");
      ctx.fillStyle = glow;
      traceLandmass(ctx, lm, 1.16);
      ctx.fill();

      /* Topographic contour tiers */
      for (const tier of [
        { sf: 1.0, fill: lm.fill, stroke: lm.stroke, lw: 1.35 },
        { sf: 0.78, fill: "rgba(255,255,255,0.015)", stroke: "rgba(148,178,224,0.13)", lw: 0.85 },
        { sf: 0.52, fill: "rgba(255,255,255,0.015)", stroke: "rgba(148,178,224,0.10)", lw: 0.7 }
      ]) {
        traceLandmass(ctx, lm, tier.sf);
        ctx.fillStyle = tier.fill;
        ctx.fill();
        ctx.strokeStyle = tier.stroke;
        ctx.lineWidth = tier.lw / this.scale;
        ctx.stroke();
      }

      /* Corpus cartouche label */
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(232, 240, 255, 0.88)";
      ctx.font = "600 " + (11.5 / Math.sqrt(this.scale)) + "px 'Iowan Old Style', Georgia, serif";
      ctx.fillText(lm.name, lm.cx, lm.cy - lm.ry - 14);
      ctx.fillStyle = "rgba(148, 174, 214, 0.68)";
      ctx.font = "500 " + (9.5 / Math.sqrt(this.scale)) + "px ui-monospace, monospace";
      const nc = nodesByCorpus[key] || 0;
      const cc = claimsByCorpus[key] || 0;
      ctx.fillText(fmt(nc) + " nodes · " + fmt(cc) + " claims", lm.cx, lm.cy - lm.ry - 2);
      ctx.textAlign = "start";
    }

    /* Outer-rim boundary / reference zones */
    for (const bk of Object.keys(BOUNDARY_ZONES)) {
      const bz = BOUNDARY_ZONES[bk];
      ctx.save();
      ctx.setLineDash([4 / this.scale, 4 / this.scale]);
      traceLandmass(ctx, bz, 1.0);
      ctx.fillStyle = "rgba(100, 116, 139, 0.08)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.34)";
      ctx.lineWidth = 1 / this.scale;
      ctx.stroke();
      ctx.restore();
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(148, 163, 184, 0.72)";
      ctx.font = "600 " + (8.5 / Math.sqrt(this.scale)) + "px ui-monospace, monospace";
      ctx.fillText(bz.name, bz.cx, bz.cy - bz.ry - 5);
      ctx.textAlign = "start";
    }

    /* REAL EDGES ONLY from edges.json — zero simulated/random/decorative edges */
    const renderedAudit = [];
    for (const e of state.edges) {
      const a = state.nodePos[e.source];
      const b = state.nodePos[e.target];
      if (!a || !b) continue;

      const isCollision = e.edge_class === "collision";
      const isProposal = e.edge_class === "graded_store_edge";
      const isRecorded = e.edge_class === "store_association";
      const isSel = state.selected && state.selected.type === "edge" && state.selected.item.id === e.id;

      const styleName = isCollision ? "collision_marked" : (isProposal ? "dashed_proposal" : "solid_recorded");
      renderedAudit.push({
        id: e.id,
        source: e.source,
        target: e.target,
        edge_class: e.edge_class,
        status: e.status,
        grade: e.grade,
        style: styleName
      });

      if (isRecorded && !state.showAssoc && !isSel) continue;

      ctx.save();
      if (isRecorded) {
        ctx.setLineDash([]);
        ctx.strokeStyle = isSel ? "rgba(240, 195, 81, 0.92)" : "rgba(148, 180, 224, 0.20)";
        ctx.lineWidth = (isSel ? 2.1 : 0.75) / this.scale;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (isProposal) {
        const q = this.arcControl(a, b);
        ctx.setLineDash([6 / this.scale, 4.5 / this.scale]);
        ctx.strokeStyle = isSel ? "#ffffff" : "rgba(116, 196, 255, 0.72)";
        ctx.lineWidth = (isSel ? 2.4 : 1.35) / this.scale;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(q.cx, q.cy, b.x, b.y);
        ctx.stroke();
      } else if (isCollision) {
        const q = this.arcControl(a, b);
        /* Outer collision halo */
        ctx.setLineDash([]);
        ctx.strokeStyle = "rgba(255, 107, 157, 0.28)";
        ctx.lineWidth = 6 / this.scale;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(q.cx, q.cy, b.x, b.y);
        ctx.stroke();

        /* Crisp collision arc */
        ctx.strokeStyle = isSel ? "#ffffff" : "#ff6b9d";
        ctx.lineWidth = (isSel ? 2.8 : 2.1) / this.scale;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(q.cx, q.cy, b.x, b.y);
        ctx.stroke();

        /* Collision midpoint diamond + label */
        const mx = 0.25 * a.x + 0.5 * q.cx + 0.25 * b.x;
        const my = 0.25 * a.y + 0.5 * q.cy + 0.25 * b.y;
        const dr = 5.5 / this.scale;
        ctx.fillStyle = "#ff6b9d";
        ctx.beginPath();
        ctx.moveTo(mx, my - dr); ctx.lineTo(mx + dr, my);
        ctx.lineTo(mx, my + dr); ctx.lineTo(mx - dr, my);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1 / this.scale;
        ctx.stroke();

        const colName = e.id.split("/").pop().toUpperCase();
        ctx.fillStyle = "#ffd1e1";
        ctx.font = "600 " + (9.5 / Math.sqrt(this.scale)) + "px ui-monospace, monospace";
        ctx.fillText("COLLISION · " + colName, mx + 9 / this.scale, my + 3 / this.scale);
      }
      ctx.restore();
    }
    this.renderedEdgesAudit = renderedAudit;

    /* Quiet anchor dots for nodes */
    for (const id of Object.keys(state.nodePos)) {
      const p = state.nodePos[id];
      const isSel = state.selected && state.selected.type === "node" && state.selected.item.id === id;
      const linkedClaims = state.claimsByNode[id];
      let tier = "UNGRADED";
      if (linkedClaims) {
        for (const c of linkedClaims) {
          const t = classifyGrade(c.grade);
          if (t === "DOCUMENTED") { tier = "DOCUMENTED"; break; }
          if (t === "ATTESTED" && tier !== "ATTESTED") tier = "ATTESTED";
          if (t === "ASSERTED" && tier === "UNGRADED") tier = "ASSERTED";
        }
      }
      if (tier === "UNGRADED" && !state.showUngraded && !isSel) continue;
      ctx.fillStyle = tier === "UNGRADED" ? "rgba(130, 148, 178, 0.32)" : GRADE_STYLE[tier].hex;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (isSel ? 4.5 : (tier === "UNGRADED" ? 1.15 : 2.1)) / Math.sqrt(this.scale), 0, Math.PI * 2);
      ctx.fill();
    }

    /* Every Claim is a Star — Ungraded first (subtle dust), then Graded (Observatory luminous stars) */
    if (state.showUngraded) {
      ctx.fillStyle = "rgba(123, 139, 165, 0.34)";
      for (const s of state.claimStars) {
        if (s.tier !== "UNGRADED") continue;
        ctx.fillRect(s.x - 0.7, s.y - 0.7, 1.4, 1.4);
      }
    }

    for (const s of state.claimStars) {
      if (s.tier === "UNGRADED") continue;
      const st = GRADE_STYLE[s.tier];
      const isSel = state.selected && state.selected.type === "claim" && state.selected.item.id === s.claim.id;
      const r = (isSel ? 5.2 : 3.0) / Math.sqrt(this.scale);

      /* Celestial halo */
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 3.4);
      g.addColorStop(0, st.glow);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r * 3.4, 0, Math.PI * 2);
      ctx.fill();

      /* Subtle 4-point observatory diffraction cross for DOCUMENTED gold stars */
      if (s.tier === "DOCUMENTED" || isSel) {
        ctx.strokeStyle = isSel ? "#ffffff" : "rgba(240, 195, 81, 0.55)";
        ctx.lineWidth = 0.85 / this.scale;
        const arm = r * 2.4;
        ctx.beginPath();
        ctx.moveTo(s.x - arm, s.y); ctx.lineTo(s.x + arm, s.y);
        ctx.moveTo(s.x, s.y - arm); ctx.lineTo(s.x, s.y + arm);
        ctx.stroke();
      }

      /* Star core */
      ctx.fillStyle = isSel ? "#ffffff" : st.hex;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    /* Central Observatory Hub (CORPUS WEB) — calm static luminance when MAP IDLE */
    const hubGlow = ctx.createRadialGradient(0, 0, 2, 0, 0, 54);
    hubGlow.addColorStop(0, "rgba(240, 195, 81, 0.42)");
    hubGlow.addColorStop(0.38, "rgba(93, 169, 255, 0.24)");
    hubGlow.addColorStop(1, "rgba(93, 169, 255, 0)");
    ctx.fillStyle = hubGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(240, 195, 81, 0.52)";
    ctx.lineWidth = 1.2 / this.scale;
    ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = "rgba(93, 169, 255, 0.34)";
    ctx.lineWidth = 0.9 / this.scale;
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.stroke();

    ctx.fillStyle = "#fef3c7";
    ctx.beginPath(); ctx.arc(0, 0, 6.2, 0, Math.PI * 2); ctx.fill();

    ctx.textAlign = "center";
    ctx.fillStyle = "#f8fafc";
    ctx.font = "600 " + (11 / Math.sqrt(this.scale)) + "px 'Iowan Old Style', Georgia, serif";
    ctx.fillText("CORPUS WEB", 0, 41);
    ctx.fillStyle = "rgba(159, 176, 204, 0.72)";
    ctx.font = "500 " + (8.5 / Math.sqrt(this.scale)) + "px ui-monospace, monospace";
    ctx.fillText("CENTRAL HUB", 0, 52);
    ctx.textAlign = "start";

    ctx.restore();
  };

  ObservatoryMap.prototype.pick = function (px, py) {
    const wx = (px - this.ox) / this.scale;
    const wy = (py - this.oy) / this.scale;

    /* 1. Graded claim stars first */
    let bestStar = null, bestD = 12 / this.scale;
    for (const s of state.claimStars) {
      if (s.tier === "UNGRADED" && !state.showUngraded) continue;
      const d = Math.hypot(s.x - wx, s.y - wy);
      const thresh = s.tier === "UNGRADED" ? 5 / this.scale : bestD;
      if (d < thresh && (!bestStar || d < bestStar.d)) {
        bestStar = { d, s };
      }
    }
    if (bestStar) return { type: "claim", item: bestStar.s.claim, pos: bestStar.s };

    /* 2. Nodes */
    let bestNode = null, nd = 9 / this.scale;
    for (const id of Object.keys(state.nodePos)) {
      const p = state.nodePos[id];
      const d = Math.hypot(p.x - wx, p.y - wy);
      if (d < nd) { nd = d; bestNode = p; }
    }
    if (bestNode) return { type: "node", item: bestNode.node, pos: bestNode };

    /* 3. Collisions & proposal arcs */
    let bestEdge = null, ed = 8 / this.scale;
    for (const e of state.edges) {
      if (e.edge_class === "store_association" && !state.showAssoc) continue;
      const a = state.nodePos[e.source], b = state.nodePos[e.target];
      if (!a || !b) continue;
      const q = e.edge_class === "store_association" ? { cx: (a.x + b.x) * 0.5, cy: (a.y + b.y) * 0.5 } : this.arcControl(a, b);
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        const x = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * q.cx + t * t * b.x;
        const y = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * q.cy + t * t * b.y;
        const d = Math.hypot(x - wx, y - wy);
        if (d < ed) { ed = d; bestEdge = e; }
      }
    }
    if (bestEdge) return { type: "edge", item: bestEdge };

    return null;
  };

  ObservatoryMap.prototype.focusPoint = function (x, y, zoom) {
    this.scale = zoom || 1.65;
    this.ox = this.w * 0.5 - x * this.scale;
    this.oy = this.h * 0.5 - y * this.scale;
    this.draw();
  };

  ObservatoryMap.prototype.bind = function () {
    const self = this;
    let drag = null, moved = false;
    this.canvas.addEventListener("pointerdown", function (ev) {
      drag = { x: ev.clientX, y: ev.clientY, ox: self.ox, oy: self.oy };
      moved = false;
      self.canvas.setPointerCapture(ev.pointerId);
    });
    this.canvas.addEventListener("pointermove", function (ev) {
      if (!drag) return;
      const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      self.ox = drag.ox + dx;
      self.oy = drag.oy + dy;
      self.draw();
    });
    this.canvas.addEventListener("pointerup", function (ev) {
      if (drag && !moved) {
        const r = self.canvas.getBoundingClientRect();
        const hit = self.pick(ev.clientX - r.left, ev.clientY - r.top);
        selectItem(hit);
      }
      drag = null;
    });
    this.canvas.addEventListener("wheel", function (ev) {
      ev.preventDefault();
      const r = self.canvas.getBoundingClientRect();
      const px = ev.clientX - r.left, py = ev.clientY - r.top;
      const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
      const next = Math.max(0.45, Math.min(5.5, self.scale * factor));
      self.ox = px - (px - self.ox) * (next / self.scale);
      self.oy = py - (py - self.oy) * (next / self.scale);
      self.scale = next;
      self.draw();
    }, { passive: false });
    window.addEventListener("resize", function () { self.resize(false); });
  };

  function selectItem(sel) {
    state.selected = sel;
    const body = $("#inspector-body");
    body.innerHTML = "";
    if (!sel) {
      body.appendChild(el("p", {
        class: "inspector-empty",
        text: "Select any star, landmass, or constellation arc to inspect its exact claim, store grade, and real edges. Drag to pan; scroll to zoom."
      }));
      if (state.map) state.map.draw();
      return;
    }

    if (sel.type === "claim") {
      const c = sel.item;
      body.appendChild(el("h4", { text: c.subject || c.id }));
      body.appendChild(el("div", { class: "inspector-meta" }, [
        gradeBadge(c.grade),
        el("span", { class: "badge badge-neutral", text: c.corpus }),
        el("span", { class: "badge badge-neutral", text: c.display_label || "CLAIM" })
      ]));
      body.appendChild(el("p", { class: "inspector-text", text: c.statement || c.evidence || "" }));
      if (c.evidence && c.evidence !== c.statement) {
        body.appendChild(el("p", { class: "inspector-text muted", text: "Basis: " + c.evidence }));
      }
      body.appendChild(el("div", { class: "inspector-code", text: "ID: " + c.id + " · source: " + (c.grade_source || "store") }));
    } else if (sel.type === "node") {
      const n = sel.item;
      const relEdges = state.edgesByNode[n.id] || [];
      const relClaims = state.claimsByNode[n.id] || [];
      body.appendChild(el("h4", { text: n.label || n.id }));
      body.appendChild(el("div", { class: "inspector-meta" }, [
        el("span", { class: "badge badge-neutral", text: n.corpus }),
        el("span", { class: "badge badge-neutral", text: n.kind || "node" }),
        el("span", { class: "badge badge-neutral", text: relEdges.length + " edges · " + relClaims.length + " claims" })
      ]));
      if (n.summary) body.appendChild(el("p", { class: "inspector-text", text: n.summary }));
      body.appendChild(el("div", { class: "inspector-code", text: n.id }));
    } else if (sel.type === "edge") {
      const e = sel.item;
      const src = state.nodesById[e.source], tgt = state.nodesById[e.target];
      body.appendChild(el("h4", { text: (src ? src.label : e.source) + " ↔ " + (tgt ? tgt.label : e.target) }));
      body.appendChild(el("div", { class: "inspector-meta" }, [
        e.edge_class === "collision"
          ? el("span", { class: "badge badge-collision", text: "COLLISION" })
          : gradeBadge(e.grade),
        el("span", { class: "badge badge-neutral", text: e.edge_class }),
        el("span", { class: "badge badge-neutral", text: "status: " + (e.status || "recorded") })
      ]));
      if (e.rationale) body.appendChild(el("p", { class: "inspector-text", text: e.rationale }));
      body.appendChild(el("div", { class: "inspector-code", text: e.id }));
    }

    if (state.map) state.map.draw();
  }

  /* Render all 6 Manifest Counters — exact match to manifest.counts.* */
  function renderCounters() {
    const m = state.manifest;
    const corporaCount = Array.isArray(state.graph.corpora)
      ? state.graph.corpora.length
      : Object.keys(m.counts.claims_by_corpus || {}).length;

    const pairs = [
      ["corpora", corporaCount],
      ["nodes", m.counts.nodes],
      ["claims", m.counts.claims],
      ["edges", m.counts.edges],
      ["events", m.counts.events],
      ["collisions", m.counts.collisions]
    ];

    for (const [key, val] of pairs) {
      const cell = $('.counter-cell[data-counter="' + key + '"]');
      const numEl = $("#cnt-" + key);
      if (cell) cell.setAttribute("data-value", String(val));
      if (numEl) numEl.textContent = fmt(val);
    }

    /* Update legend counts */
    const tierCounts = { DOCUMENTED: 0, ATTESTED: 0, ASSERTED: 0, UNGRADED: 0 };
    for (const s of state.claimStars) tierCounts[s.tier]++;
    $("#leg-doc").textContent = fmt(tierCounts.DOCUMENTED);
    $("#leg-att").textContent = fmt(tierCounts.ATTESTED);
    $("#leg-ass").textContent = fmt(tierCounts.ASSERTED);
    $("#leg-ung").textContent = fmt(tierCounts.UNGRADED);

    const ec = m.counts.edges_by_class || {};
    $("#leg-rec").textContent = fmt(ec.store_association || 0);
    $("#leg-prop").textContent = fmt(ec.graded_store_edge || 0);
    $("#leg-col").textContent = fmt(ec.collision || 0);
    $("#assoc-count").textContent = fmt(ec.store_association || 0);

    return { pairs, tierCounts };
  }

  /* Graded-Findings Ticker — single-pass real graded claims, ZERO duplicated-content loop */
  function renderTicker() {
    const rail = $("#ticker-rail");
    rail.innerHTML = "";
    const list = state.gradedClaims.filter(function (item) {
      return state.tickerTier === "ALL" || item.tier === state.tickerTier;
    });
    $("#ticker-summary").textContent = fmt(list.length) + " graded claims shown · single-pass · zero duplicates";

    for (const item of list) {
      const c = item.claim;
      const card = el("article", {
        class: "ticker-card",
        "data-claim-id": c.id,
        "data-grade-tier": item.tier,
        onclick: function () {
          selectItem({ type: "claim", item: c, pos: item });
          if (state.map) state.map.focusPoint(item.x, item.y, 1.85);
        }
      }, [
        el("div", { class: "ticker-card-top" }, [
          gradeBadge(c.grade),
          el("span", { class: "ticker-corpus", text: c.corpus })
        ]),
        el("p", { class: "ticker-text", text: c.statement || c.subject || c.id }),
        el("div", { class: "ticker-foot" }, [
          el("span", { text: c.display_label || "CLAIM" }),
          el("span", { text: c.id.slice(0, 26) })
        ])
      ]);
      rail.appendChild(card);
    }
  }

  /* Crawl Log Rail — strictly newest-first from events.json */
  function renderCrawlRail() {
    const listEl = $("#crawl-list");
    listEl.innerHTML = "";

    /* Sort newest-first: timed events descending by occurred_at_utc then seq desc;
     * untimed exported events after timed, descending by seq (never fabricating a time). */
    const sorted = state.events.slice().sort(function (a, b) {
      const ta = a.occurred_at_utc ? Date.parse(a.occurred_at_utc) : -1;
      const tb = b.occurred_at_utc ? Date.parse(b.occurred_at_utc) : -1;
      if (ta !== tb) return tb - ta;
      return (b.seq || 0) - (a.seq || 0);
    });
    state.sortedEvents = sorted;
    $("#crawl-summary").textContent = fmt(sorted.length) + " real exported events · newest first";

    for (const ev of sorted) {
      const ts = ev.occurred_at_utc
        ? ev.occurred_at_utc.replace("T", " ").replace("Z", " UTC")
        : ("seq #" + ev.seq + " · untimed");
      const li = el("li", {
        class: "crawl-item",
        "data-seq": String(ev.seq),
        "data-utc": ev.occurred_at_utc || ""
      }, [
        el("span", { class: "crawl-time", text: ts }),
        el("div", { class: "crawl-main" }, [
          el("span", { class: "crawl-label", text: ev.label || ev.kind }),
          el("div", { class: "crawl-detail" }, [
            el("span", { text: ev.kind }),
            ev.grade ? gradeBadge(ev.grade) : null,
            ev.detail ? el("span", { text: "· " + ev.detail }) : null
          ])
        ])
      ]);
      listEl.appendChild(li);
    }
  }

  /* Featured Mandela Seed Exhibit */
  function renderExhibit() {
    const x = state.exhibit;
    $("#exhibit-heading").textContent = x.title;
    const badges = $("#exhibit-badges");
    badges.innerHTML = "";
    badges.appendChild(el("span", { class: "badge badge-synth", text: x.scenario_label || "SYNTHETIC SCENARIO" }));
    badges.appendChild(gradeBadge(x.state));
    badges.appendChild(el("span", { class: "badge badge-neutral", text: "FINDINGS: " + fmt(x.findings_count) }));
    badges.appendChild(el("span", { class: "badge badge-neutral", text: "GRADE MUTATIONS: " + fmt(x.grade_mutations) }));

    const root = $("#exhibit-body");
    root.innerHTML = "";
    root.appendChild(el("div", { class: "exhibit-honesty", text: x.honesty_note }));

    /* Proposed intake claims table — exact true labels/grades */
    const claimsRows = (x.claims || []).map(function (c) {
      return el("tr", {}, [
        el("td", {}, [gradeBadge(c.grade)]),
        el("td", {}, [el("strong", { text: c.statement }), el("div", { class: "muted", text: c.display_label })]),
        el("td", { text: c.status || "proposed" }),
        el("td", { text: c.target_desk || "—" }),
        el("td", {}, [el("code", { text: c.source_ref || "" })])
      ]);
    });

    const claimsCard = el("div", { class: "exhibit-card" }, [
      el("h3", { text: "Proposed Intake Claims (" + (x.claims || []).length + " — none auto-written)" }),
      el("div", { class: "table-wrap" }, [
        el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Grade", "Proposed claim & label", "Status", "Target desk", "Source ref"].map(function (h) { return el("th", { text: h }); }))]),
          el("tbody", {}, claimsRows)
        ])
      ])
    ]);

    /* Trail hops + Home-store echoes */
    const hopItems = (x.edges || []).map(function (e) {
      return el("li", {}, [
        el("strong", { text: "Hop " + e.hop + " (" + e.kind + "): " }),
        document.createTextNode(e.note + " "),
        el("span", { class: "muted", text: "[" + e.source + " → " + e.target + "]" })
      ]);
    });

    const echoItems = (x.store_echoes || []).map(function (ec) {
      return el("li", {
        class: "echo-item",
        onclick: function () {
          const p = state.nodePos[ec.node];
          if (p && state.map) {
            selectItem({ type: "node", item: p.node, pos: p });
            state.map.focusPoint(p.x, p.y, 1.9);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }
      }, [
        el("span", { text: ec.title }),
        el("span", { class: "badge badge-neutral", text: "matched: " + (ec.matched_terms || []).join(", ") })
      ]);
    });

    const rightCol = el("div", { style: "display:flex;flex-direction:column;gap:14px;" }, [
      el("div", { class: "exhibit-card" }, [
        el("h3", { text: "Breadcrumb Trail (" + (x.nodes || []).length + " nodes · " + (x.edges || []).length + " hops)" }),
        el("ul", { class: "exhibit-list" }, hopItems)
      ]),
      el("div", { class: "exhibit-card" }, [
        el("h3", { text: "Home-Store Echoes (" + (x.store_echoes || []).length + " title matches only)" }),
        el("p", { class: "muted", style: "margin:0 0 8px 0;font-size:11.5px;", text: x.store_echoes_note || "" }),
        el("ul", { class: "exhibit-list" }, echoItems)
      ])
    ]);

    root.appendChild(el("div", { class: "exhibit-grid" }, [claimsCard, rightCol]));
  }

  /* Graded Edges & Collisions Ledger */
  function renderEdgesLedger() {
    const wrap = $("#edges-table-wrap");
    wrap.innerHTML = "";
    const interesting = state.edges.filter(function (e) {
      return e.edge_class === "collision" || e.edge_class === "graded_store_edge";
    });
    const rows = interesting.map(function (e) {
      const s = state.nodesById[e.source], t = state.nodesById[e.target];
      return el("tr", {
        style: "cursor:pointer;",
        onclick: function () {
          selectItem({ type: "edge", item: e });
          const ps = state.nodePos[e.source], pt = state.nodePos[e.target];
          if (ps && pt && state.map) {
            state.map.focusPoint((ps.x + pt.x) * 0.5, (ps.y + pt.y) * 0.5, 1.45);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }
      }, [
        el("td", {}, [
          e.edge_class === "collision"
            ? el("span", { class: "badge badge-collision", text: "COLLISION" })
            : el("span", { class: "badge badge-neutral", text: "PROPOSAL" })
        ]),
        el("td", {}, [el("strong", { text: (s ? s.label : e.source) + " ↔ " + (t ? t.label : e.target) })]),
        el("td", {}, [gradeBadge(e.grade)]),
        el("td", { text: e.status || "" }),
        el("td", { text: e.kind || "" }),
        el("td", { text: e.rationale || "" })
      ]);
    });

    wrap.appendChild(el("table", {}, [
      el("thead", {}, [el("tr", {}, ["Class", "Connected nodes", "Grade", "Status", "Kind", "Rationale"].map(function (h) { return el("th", { text: h }); }))]),
      el("tbody", {}, rows)
    ]));
  }

  /* Claims Explorer Table */
  function renderClaimsLedger() {
    const corpusSel = $("#claims-corpus-filter");
    const tierSel = $("#claims-tier-filter");
    const searchEl = $("#claims-search");
    const wrap = $("#claims-table-wrap");

    if (corpusSel.options.length === 1) {
      for (const c of state.graph.corpora) {
        corpusSel.appendChild(el("option", { value: c, text: c }));
      }
    }

    function drawTable() {
      const corp = corpusSel.value;
      const tier = tierSel.value;
      const q = searchEl.value.trim().toLowerCase();
      const filtered = state.claimStars.filter(function (s) {
        if (corp !== "ALL" && s.claim.corpus !== corp) return false;
        if (tier === "GRADED" && s.tier === "UNGRADED") return false;
        if (tier !== "ALL" && tier !== "GRADED" && s.tier !== tier) return false;
        if (q) {
          const hay = ((s.claim.subject || "") + " " + (s.claim.statement || "") + " " + (s.claim.id || "")).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const shown = filtered.slice(0, 200);
      const rows = shown.map(function (s) {
        const c = s.claim;
        return el("tr", {
          style: "cursor:pointer;",
          onclick: function () {
            selectItem({ type: "claim", item: c, pos: s });
            if (state.map) state.map.focusPoint(s.x, s.y, 1.85);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }, [
          el("td", {}, [gradeBadge(c.grade)]),
          el("td", { text: c.corpus }),
          el("td", {}, [el("strong", { text: c.subject || c.id }), el("div", { text: c.statement || "" })]),
          el("td", { text: c.display_label || "CLAIM" })
        ]);
      });

      wrap.innerHTML = "";
      wrap.appendChild(el("table", {}, [
        el("thead", {}, [el("tr", {}, ["Grade", "Corpus", "Claim", "Label"].map(function (h) { return el("th", { text: h }); }))]),
        el("tbody", {}, rows)
      ]));
      if (filtered.length > shown.length) {
        wrap.appendChild(el("p", {
          class: "muted",
          style: "padding:8px 12px;margin:0;font-size:11.5px;",
          text: "Showing first " + fmt(shown.length) + " of " + fmt(filtered.length) + " matching claims. Refine filters to narrow."
        }));
      }
    }

    corpusSel.addEventListener("change", drawTable);
    tierSel.addEventListener("change", drawTable);
    searchEl.addEventListener("input", drawTable);
    drawTable();
  }

  /* Export Honesty & Fence Audit Section */
  function renderAbout() {
    const m = state.manifest;
    const grid = $("#about-grid");
    grid.innerHTML = "";

    const card1 = el("div", { class: "about-card" }, [
      el("h3", { text: "Export-Fed Static Architecture" }),
      el("p", { text: m.feed_model }),
      el("p", { text: "Exporter: " + m.exporter + " · Generated: " + m.generated_at }),
      el("p", { text: "Sources unchanged after export: " + String(m.sources_unchanged_after_export) })
    ]);

    const withheldLis = (m.withheld || []).map(function (w) {
      return el("li", { text: w.rows + " rows (" + w.source + "): " + w.reason });
    });
    const card2 = el("div", { class: "about-card" }, [
      el("h3", { text: "Fence Audit & Withheld Stores" }),
      el("p", { text: "Fence audit: " + m.fence_audit.result + " (" + m.fence_audit.violation_count + " violations across " + m.fence_audit.rules.length + " rules)." }),
      el("p", { text: "Stores never opened: " + (m.stores_not_opened || []).join(", ") }),
      el("ul", {}, withheldLis)
    ]);

    const card3 = el("div", { class: "about-card" }, [
      el("h3", { text: "Observatory Honesty & Pace Rule" }),
      el("p", { text: "Every claim is a star colored by its home corpus grade (Gold = DOCUMENTED/measured/scholarly; Blue = ATTESTED/reported/pattern; Violet = ASSERTED; Slate = UNGRADED). Nothing ungraded is styled as graded." }),
      el("p", { text: "Liveness is real or labeled absent: MAP IDLE reflects the exact manifest export timestamp with zero sped-up timelapse or ambient fake motion." })
    ]);

    grid.appendChild(card1);
    grid.appendChild(card2);
    grid.appendChild(card3);
  }

  /* Bootstrap */
  Promise.all([
    loadJSON(EXPORTS.manifest),
    loadJSON(EXPORTS.graph),
    loadJSON(EXPORTS.edges),
    loadJSON(EXPORTS.claims),
    loadJSON(EXPORTS.events),
    loadJSON(EXPORTS.exhibit)
  ]).then(function (res) {
    state.manifest = res[0];
    state.graph = res[1];
    state.edges = res[2].edges || [];
    state.claims = res[3].claims || [];
    state.events = res[4].events || [];
    state.exhibit = res[5];

    buildLayout();

    /* Graded claims only for the ticker (0 ungraded, 0 duplicates) */
    const seenIds = new Set();
    state.gradedClaims = [];
    const tierOrder = { DOCUMENTED: 0, ATTESTED: 1, ASSERTED: 2 };
    for (const s of state.claimStars) {
      if (s.tier === "UNGRADED") continue;
      if (seenIds.has(s.claim.id)) continue;
      seenIds.add(s.claim.id);
      state.gradedClaims.push(s);
    }
    state.gradedClaims.sort(function (a, b) {
      return tierOrder[a.tier] - tierOrder[b.tier] || (a.claim.id < b.claim.id ? -1 : 1);
    });

    /* Stamp real liveness from manifest */
    const stampText = "last export: " + state.manifest.generated_at;
    $("#liveness-stamp").textContent = stampText;
    $("#map-idle-stamp").textContent = "MAP IDLE · " + stampText;

    const counterSummary = renderCounters();
    state.map = new ObservatoryMap($("#observatory-canvas"));
    renderTicker();
    renderCrawlRail();
    renderExhibit();
    renderEdgesLedger();
    renderClaimsLedger();
    renderAbout();

    $("#footer-meta").textContent =
      "corpusweb.org · export generated " + state.manifest.generated_at +
      " · " + fmt(state.manifest.counts.nodes) + " nodes · " +
      fmt(state.manifest.counts.claims) + " claims · " +
      fmt(state.manifest.counts.edges) + " edges · " +
      fmt(state.manifest.counts.collisions) + " collisions · " +
      "fence audit " + state.manifest.fence_audit.result + " (" + state.manifest.fence_audit.violation_count + " violations)";

    /* Wire controls */
    $("#toggle-assoc").addEventListener("change", function (ev) {
      state.showAssoc = ev.target.checked;
      state.map.draw();
    });
    $("#toggle-ungraded").addEventListener("change", function (ev) {
      state.showUngraded = ev.target.checked;
      state.map.draw();
    });
    $("#btn-reset-view").addEventListener("click", function () {
      state.map.fit();
    });
    $("#inspector-clear").addEventListener("click", function () {
      selectItem(null);
    });

    document.querySelectorAll(".filter-chip").forEach(function (btn) {
      btn.addEventListener("click", function () {
        document.querySelectorAll(".filter-chip").forEach(function (b) { b.classList.toggle("active", b === btn); });
        state.tickerTier = btn.getAttribute("data-tier");
        renderTicker();
      });
    });
    $("#ticker-prev").addEventListener("click", function () {
      $("#ticker-rail").scrollBy({ left: -320, behavior: "smooth" });
    });
    $("#ticker-next").addEventListener("click", function () {
      $("#ticker-rail").scrollBy({ left: 320, behavior: "smooth" });
    });

    /* Expose structured audit hook for automated House QC verification */
    window.__CORPUSWEB_AUDIT__ = {
      schema: "corpusweb.northstar.audit/1",
      generated_at: state.manifest.generated_at,
      liveness: { status: "MAP IDLE", stamp: stampText },
      manifestCounts: Object.fromEntries(counterSummary.pairs),
      starTiers: counterSummary.tierCounts,
      totalClaimStars: state.claimStars.length,
      totalNodes: state.graph.nodes.length,
      renderedEdgesCount: state.map.renderedEdgesAudit.length,
      renderedEdges: state.map.renderedEdgesAudit,
      crawlOrder: state.sortedEvents.map(function (e) {
        return { seq: e.seq, occurred_at_utc: e.occurred_at_utc, kind: e.kind };
      }),
      tickerIds: state.gradedClaims.map(function (s) { return s.claim.id; }),
      exhibit: {
        id: state.exhibit.exhibit_id,
        title: state.exhibit.title,
        scenario_label: state.exhibit.scenario_label,
        state: state.exhibit.state,
        claimsCount: (state.exhibit.claims || []).length,
        echoesCount: (state.exhibit.store_echoes || []).length
      }
    };
  }).catch(function (err) {
    console.error("Failed to load Corpus Web exports:", err);
    $("#inspector-body").textContent = "Error loading export data: " + err.message;
  });
})();
