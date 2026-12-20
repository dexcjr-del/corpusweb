/* Corpus Web — The Claim-Sky Observatory (North Star static candidate, Observatory reference restyle)
 * Export-fed ONLY from ./data/*.json. Zero external fetches, zero synthetic edges,
 * zero duplicated ticker loops, zero fake idle animation (no requestAnimationFrame loop). */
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

  /* Observatory Grade Palette — Gold / Silver-blue / Violet / Muted Slate */
  const GRADE_STYLE = {
    DOCUMENTED: { hex: "#f4cd74", rgb: "244,205,116", badge: "badge-documented", label: "DOCUMENTED", name: "Gold" },
    ATTESTED:   { hex: "#b3d0fa", rgb: "179,208,250", badge: "badge-attested",   label: "ATTESTED",   name: "Silver-blue" },
    ASSERTED:   { hex: "#bda2f6", rgb: "189,162,246", badge: "badge-asserted",   label: "ASSERTED",   name: "Violet" },
    UNGRADED:   { hex: "#8b93a6", rgb: "139,147,166", badge: "badge-ungraded",   label: "UNGRADED",   name: "Slate" }
  };

  /* Design space: 1440 × 718 (the sky stage at a 1440×900 viewport) */
  const DW = 1440, DH = 718;
  const SERIF = '"Cormorant Garamond", Georgia, "Times New Roman", serif';

  /* Constellation regions — delicate dashed sky-chart polygons in design space */
  const REGIONS = {
    science: {
      roman: "II", name: "SCIENCE", sub: "empirics · measurement · papers",
      poly: [[590, 128], [720, 104], [856, 126], [846, 206], [712, 226], [584, 196]],
      label: [600, 100], align: "left", tint: "rgba(170, 200, 230, 0.035)"
    },
    confessionals: {
      roman: "I", name: "CONFESSIONALS", sub: "testimony · accounts · records",
      poly: [[470, 300], [640, 262], [830, 282], [912, 380], [896, 530], [790, 640], [610, 664], [470, 600], [424, 450]],
      label: [612, 238], align: "left", tint: "rgba(150, 170, 220, 0.025)"
    },
    sigil: {
      roman: "III", name: "SIGIL", sub: "symbols · texts · lineages",
      poly: [[930, 150], [1064, 128], [1204, 156], [1228, 246], [1150, 312], [1000, 304], [922, 236]],
      label: [936, 124], align: "left", tint: "rgba(190, 170, 235, 0.035)"
    },
    music: {
      roman: "IV", name: "MUSIC", sub: "works · provenance · threads",
      poly: [[960, 424], [1076, 384], [1206, 404], [1236, 482], [1176, 552], [1036, 556], [950, 498]],
      label: [936, 392], align: "left", tint: "rgba(170, 190, 240, 0.035)"
    },
    "half-life": {
      roman: "V", name: "HALF-LIFE", sub: "timelines · cases · endurance",
      poly: [[1000, 608], [1120, 576], [1250, 598], [1272, 672], [1190, 708], [1050, 700], [986, 656]],
      label: [1000, 572], align: "left", tint: "rgba(220, 196, 140, 0.035)"
    }
  };

  /* Outer-rim reference / boundary corpora (labels only; content stays home) */
  const BOUNDARY = {
    disclosure:   { name: "DISCLOSURE (bound)", x: 452, y: 214 },
    silas:        { name: "SILAS (ref)",        x: 872, y: 80 },
    heavenswatch: { name: "HEAVENSWATCH (ref)", x: 1300, y: 372 }
  };

  /* Three floating real-claim callouts (claim ids resolved from data/claims.json) */
  const CALLOUTS = [
    { id: "science:claim/1", dx: 26, dy: -50 },
    { id: "music:claim/12", dx: 26, dy: 22 },
    { id: "sigil:claim/13", dx: -250, dy: 26 }
  ];

  const state = {
    manifest: null, graph: null, edges: [], claims: [], events: [], exhibit: null,
    nodePos: Object.create(null), nodesById: Object.create(null), claimsByNode: Object.create(null),
    claimStars: [], edgesByNode: Object.create(null), gradedClaims: [], sortedEvents: [],
    showAssoc: true, showUngraded: true, selected: null, tickerTier: "ALL",
    skyImg: null, fontsReady: false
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

  function hash01(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return (h >>> 0) / 4294967296;
  }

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
    return el("span", { class: "badge " + st.badge, "data-grade-tier": tier, "data-raw-grade": raw, text: label });
  }

  function loadJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (res) {
      if (!res.ok) throw new Error(url + " HTTP " + res.status);
      return res.json();
    });
  }

  function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  function centroid(poly) {
    let x = 0, y = 0;
    for (const p of poly) { x += p[0]; y += p[1]; }
    return [x / poly.length, y / poly.length];
  }

  /* Pull a point toward the polygon centroid until it sits inside (with margin) */
  function keepInside(x, y, poly, margin) {
    const c = centroid(poly);
    for (let k = 0; k < 24; k++) {
      if (pointInPoly(x, y, poly)) {
        if (!margin) return [x, y];
        /* margin check: also require small offsets inside */
        if (pointInPoly(x + margin, y, poly) && pointInPoly(x - margin, y, poly) && pointInPoly(x, y + margin, poly) && pointInPoly(x, y - margin, poly)) return [x, y];
      }
      x = c[0] + (x - c[0]) * 0.9;
      y = c[1] + (y - c[1]) * 0.9;
    }
    return [x, y];
  }

  function polyBounds(poly) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of poly) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    return [x0, y0, x1, y1];
  }

  /* Deterministic layout: nodes spread evenly inside their constellation polygon */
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
      const count = nodes.length;
      if (REGIONS[corpus]) {
        const reg = REGIONS[corpus];
        const b = polyBounds(reg.poly);
        const c = centroid(reg.poly);
        const rx = (b[2] - b[0]) * 0.5, ry = (b[3] - b[1]) * 0.5;
        for (let i = 0; i < count; i++) {
          const n = nodes[i];
          const frac = count === 1 ? 0 : Math.sqrt((i + 0.5) / count);
          const angle = i * goldenAngle + hash01(n.id) * 0.6;
          const jitter = 0.92 + hash01(n.id + ":j") * 0.12;
          let x = c[0] + Math.cos(angle) * rx * frac * 0.98 * jitter;
          let y = c[1] + Math.sin(angle) * ry * frac * 0.98 * jitter;
          const p = keepInside(x, y, reg.poly, 8);
          state.nodePos[n.id] = { x: p[0], y: p[1], node: n, corpus };
        }
      } else if (BOUNDARY[corpus]) {
        const bz = BOUNDARY[corpus];
        for (let i = 0; i < count; i++) {
          const n = nodes[i];
          const a = i * goldenAngle + hash01(n.id);
          const r = count === 1 ? 0 : 7 + Math.sqrt(i / count) * 16;
          state.nodePos[n.id] = { x: bz.x + Math.cos(a) * r, y: bz.y + 22 + Math.sin(a) * r * 0.6, node: n, corpus };
        }
      } else {
        for (let i = 0; i < count; i++) {
          const n = nodes[i];
          state.nodePos[n.id] = { x: 720 + i * 6, y: 40, node: n, corpus };
        }
      }
    }

    for (const c of state.claims) {
      const tier = classifyGrade(c.grade);
      const links = Array.isArray(c.links) ? c.links : [];
      for (const lid of links) (state.claimsByNode[lid] = state.claimsByNode[lid] || []).push(c);
      let x, y, anchorNode = null;
      for (const lid of links) { if (state.nodePos[lid]) { anchorNode = state.nodePos[lid]; break; } }
      const reg = REGIONS[c.corpus];
      if (anchorNode) {
        const a = hash01(c.id + ":a") * Math.PI * 2;
        const d = tier === "UNGRADED" ? 2 + hash01(c.id + ":d") * 7 : 4 + hash01(c.id + ":d") * 8;
        x = anchorNode.x + Math.cos(a) * d;
        y = anchorNode.y + Math.sin(a) * d;
      } else if (reg) {
        const b = polyBounds(reg.poly);
        x = b[0] + hash01(c.id + ":x") * (b[2] - b[0]);
        y = b[1] + hash01(c.id + ":y") * (b[3] - b[1]);
      } else { x = 720; y = 60; }
      if (reg) { const p = keepInside(x, y, reg.poly, 4); x = p[0]; y = p[1]; }
      state.claimStars.push({ claim: c, tier, x, y, anchorId: anchorNode ? anchorNode.node.id : null });
    }

    for (const e of state.edges) {
      (state.edgesByNode[e.source] = state.edgesByNode[e.source] || []).push(e);
      (state.edgesByNode[e.target] = state.edgesByNode[e.target] || []).push(e);
    }
  }

  /* ---------- Sky chart drawing helpers (design space) ---------- */
  function tracePoly(ctx, poly) {
    ctx.beginPath();
    ctx.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
    ctx.closePath();
  }

  function drawRegions(ctx, k) {
    for (const key of Object.keys(REGIONS)) {
      const reg = REGIONS[key];
      ctx.save();
      tracePoly(ctx, reg.poly);
      ctx.fillStyle = reg.tint;
      ctx.fill();
      ctx.setLineDash([3.2 / k, 4.2 / k]);
      ctx.strokeStyle = "rgba(222, 206, 170, 0.46)";
      ctx.lineWidth = 0.8 / k;
      ctx.stroke();
      /* vertex ticks — tiny chart dots at polygon corners */
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(226, 208, 168, 0.55)";
      for (const p of reg.poly) { ctx.beginPath(); ctx.arc(p[0], p[1], 1.1 / Math.sqrt(k), 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();

      const lx = reg.label[0], ly = reg.label[1];
      ctx.save();
      ctx.textAlign = reg.align;
      ctx.textBaseline = "alphabetic";
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = 8;
      ctx.fillStyle = "rgba(236, 226, 206, 0.92)";
      ctx.font = "500 " + (19 / Math.sqrt(k)) + "px " + SERIF;
      const title = reg.roman + "  ·  " + reg.name;
      ctx.save();
      /* letterspacing */
      drawSpaced(ctx, title, lx, ly, 2.2 / Math.sqrt(k), reg.align);
      ctx.restore();
      ctx.fillStyle = "rgba(196, 186, 166, 0.78)";
      ctx.font = "italic 400 " + (14 / Math.sqrt(k)) + "px " + SERIF;
      ctx.fillText(reg.sub, lx, ly + 17 / Math.sqrt(k));
      ctx.restore();
    }

    for (const bk of Object.keys(BOUNDARY)) {
      const bz = BOUNDARY[bk];
      ctx.save();
      ctx.textAlign = "center";
      ctx.shadowColor = "rgba(0,0,0,0.85)"; ctx.shadowBlur = 6;
      ctx.fillStyle = "rgba(190, 184, 170, 0.72)";
      ctx.font = "500 " + (12 / Math.sqrt(k)) + "px " + SERIF;
      drawSpaced(ctx, bz.name, bz.x, bz.y, 1.6, "center");
      ctx.restore();
    }
  }

  function drawSpaced(ctx, text, x, y, spacing, align) {
    const chars = Array.from(text);
    let total = 0;
    for (const ch of chars) total += ctx.measureText(ch).width + spacing;
    total -= spacing;
    let cx = align === "center" ? x - total / 2 : (align === "right" ? x - total : x);
    const prev = ctx.textAlign;
    ctx.textAlign = "left";
    for (const ch of chars) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing; }
    ctx.textAlign = prev;
  }

  /* RA/DEC coordinate grid + degree ticks + compass rose (screen space, fixed to viewport) */
  function drawSkyGrid(ctx, w, h) {
    ctx.save();
    ctx.strokeStyle = "rgba(196, 206, 230, 0.065)";
    ctx.lineWidth = 1;
    const cols = 8, rows = 5;
    for (let i = 1; i < cols; i++) {
      const x = Math.round(w * i / cols) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, 58); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let j = 1; j < rows; j++) {
      const y = Math.round(58 + (h - 58) * j / rows) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    /* degree ticks along top (below header), left, right edges */
    ctx.strokeStyle = "rgba(214, 200, 170, 0.28)";
    for (let x = 0; x <= w; x += 15) {
      const major = (x % 90) === 0;
      ctx.beginPath(); ctx.moveTo(x + 0.5, 58); ctx.lineTo(x + 0.5, 58 + (major ? 8 : 4)); ctx.stroke();
    }
    for (let y = 58; y <= h; y += 15) {
      const major = ((y - 58) % 90) === 0;
      ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(major ? 8 : 4, y + 0.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(w, y + 0.5); ctx.lineTo(w - (major ? 8 : 4), y + 0.5); ctx.stroke();
    }
    ctx.fillStyle = "rgba(206, 196, 176, 0.55)";
    ctx.font = "500 9.5px " + SERIF;
    ctx.textAlign = "left";
    drawSpaced(ctx, "RA 04h 12m", 16, 76, 1.2, "left");
    ctx.textAlign = "right";
    drawSpaced(ctx, "RA 11h 37m", w - 18, 76, 1.2, "right");
    ctx.save();
    ctx.translate(14, 262); ctx.rotate(-Math.PI / 2); ctx.textAlign = "center";
    drawSpaced(ctx, "DEC −18° 24′", 0, 0, 1.2, "center");
    ctx.restore();
    ctx.save();
    ctx.translate(w - 12, 560); ctx.rotate(-Math.PI / 2); ctx.textAlign = "center";
    drawSpaced(ctx, "DEC −32° 06′", 0, 0, 1.2, "center");
    ctx.restore();

    /* compass rose on right edge */
    const cx = w - 34, cy = h * 0.47, R = 15;
    ctx.strokeStyle = "rgba(214, 196, 156, 0.42)";
    ctx.fillStyle = "rgba(226, 208, 168, 0.55)";
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.55, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - R - 5); ctx.lineTo(cx + 3, cy); ctx.lineTo(cx, cy + R + 5); ctx.lineTo(cx - 3, cy); ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - R - 5, cy); ctx.lineTo(cx, cy - 3); ctx.lineTo(cx + R + 5, cy); ctx.lineTo(cx, cy + 3); ctx.closePath();
    ctx.stroke();
    ctx.font = "600 9px " + SERIF;
    ctx.textAlign = "center";
    ctx.fillText("N", cx, cy - R - 9);
    ctx.restore();
  }

  function drawDiffractionStar(ctx, x, y, tier, r, k, selected) {
    const st = GRADE_STYLE[tier];
    const haloR = r * 4.2;
    const g = ctx.createRadialGradient(x, y, 0, x, y, haloR);
    g.addColorStop(0, "rgba(" + st.rgb + ",0.55)");
    g.addColorStop(0.35, "rgba(" + st.rgb + ",0.18)");
    g.addColorStop(1, "rgba(" + st.rgb + ",0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, haloR, 0, Math.PI * 2); ctx.fill();

    const arm = r * (tier === "DOCUMENTED" ? 4.2 : 3.6) * (selected ? 1.35 : 1);
    const col = selected ? "255,255,255" : st.rgb;
    ctx.lineWidth = Math.max(0.6, 0.9 / Math.sqrt(k));
    let lg = ctx.createLinearGradient(x - arm, y, x + arm, y);
    lg.addColorStop(0, "rgba(" + col + ",0)"); lg.addColorStop(0.5, "rgba(" + col + ",0.85)"); lg.addColorStop(1, "rgba(" + col + ",0)");
    ctx.strokeStyle = lg;
    ctx.beginPath(); ctx.moveTo(x - arm, y); ctx.lineTo(x + arm, y); ctx.stroke();
    lg = ctx.createLinearGradient(x, y - arm, x, y + arm);
    lg.addColorStop(0, "rgba(" + col + ",0)"); lg.addColorStop(0.5, "rgba(" + col + ",0.85)"); lg.addColorStop(1, "rgba(" + col + ",0)");
    ctx.strokeStyle = lg;
    ctx.beginPath(); ctx.moveTo(x, y - arm); ctx.lineTo(x, y + arm); ctx.stroke();

    /* 4-point star body */
    const s = r * 1.25;
    ctx.fillStyle = selected ? "#ffffff" : st.hex;
    ctx.beginPath();
    ctx.moveTo(x, y - s * 1.4); ctx.quadraticCurveTo(x, y, x + s * 1.4, y); ctx.quadraticCurveTo(x, y, x, y + s * 1.4);
    ctx.quadraticCurveTo(x, y, x - s * 1.4, y); ctx.quadraticCurveTo(x, y, x, y - s * 1.4);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fffaf0";
    ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fill();
  }

  /* ---------- Observatory Canvas Controller ---------- */
  function ObservatoryMap(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.scale = 1; this.fitScale = 1;
    this.ox = 0; this.oy = 0;
    this.w = 0; this.h = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderedEdgesAudit = [];
    this.calloutAnchors = [];
    this.bind();
    this.resize(true);
  }

  ObservatoryMap.prototype.resize = function (resetFit) {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.w = Math.max(320, Math.floor(rect.width));
    this.h = Math.max(320, Math.floor(rect.height));
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    if (resetFit) this.fit(); else this.draw();
  };

  ObservatoryMap.prototype.fit = function () {
    this.fitScale = Math.min(this.w / DW, this.h / DH);
    this.scale = this.fitScale;
    this.ox = (this.w - DW * this.scale) / 2;
    this.oy = (this.h - DH * this.scale) / 2;
    this.draw();
  };

  ObservatoryMap.prototype.zoomBy = function (factor) {
    const px = this.w * 0.62, py = this.h * 0.5;
    const next = Math.max(this.fitScale * 0.5, Math.min(this.fitScale * 6, this.scale * factor));
    this.ox = px - (px - this.ox) * (next / this.scale);
    this.oy = py - (py - this.oy) * (next / this.scale);
    this.scale = next;
    this.draw();
  };

  ObservatoryMap.prototype.arcControl = function (a, b, bendScale) {
    const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
    const dx = b.x - a.x, dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const bend = Math.min(90, dist * (bendScale || 0.16));
    return { cx: mx - (dy / dist) * bend, cy: my + (dx / dist) * bend };
  };

  ObservatoryMap.prototype.toScreen = function (x, y) {
    return [this.ox + x * this.scale, this.oy + y * this.scale];
  };

  ObservatoryMap.prototype.drawScene = function (ctx, opts) {
    /* opts: {k, mini} — draws in design space; k = current scale relative to design px */
    const k = this.scale;
    const mini = opts && opts.mini;
    drawRegions(ctx, k);

    /* REAL EDGES ONLY from edges.json — zero simulated/random/decorative edges */
    const renderedAudit = [];
    const edgeList = state.edges;
    /* recorded hairlines first (under), then proposals, then collisions */
    const order = { store_association: 0, graded_store_edge: 1, collision: 2 };
    const sorted = edgeList.slice().sort(function (a, b) { return order[a.edge_class] - order[b.edge_class]; });
    for (const e of sorted) {
      const a = state.nodePos[e.source];
      const b = state.nodePos[e.target];
      if (!a || !b) continue;
      const isCollision = e.edge_class === "collision";
      const isProposal = e.edge_class === "graded_store_edge";
      const isRecorded = e.edge_class === "store_association";
      const isSel = !mini && state.selected && state.selected.type === "edge" && state.selected.item.id === e.id;
      const styleName = isCollision ? "collision_marked" : (isProposal ? "dashed_proposal" : "solid_recorded");
      renderedAudit.push({ id: e.id, source: e.source, target: e.target, edge_class: e.edge_class, status: e.status, grade: e.grade, style: styleName });

      if (isRecorded && !state.showAssoc && !isSel && !mini) continue;

      ctx.save();
      if (isRecorded) {
        ctx.setLineDash([]);
        ctx.strokeStyle = isSel ? "rgba(244, 220, 160, 0.95)" : "rgba(226, 206, 164, 0.05)";
        ctx.lineWidth = (isSel ? 1.8 : 0.45) / k;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      } else if (isProposal) {
        const q = this.arcControl(a, b, 0.14);
        ctx.setLineDash([5 / k, 4 / k]);
        ctx.strokeStyle = isSel ? "#ffffff" : "rgba(180, 212, 255, 0.45)";
        ctx.lineWidth = (isSel ? 2 : 0.9) / k;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(q.cx, q.cy, b.x, b.y); ctx.stroke();
      } else if (isCollision) {
        const q = this.arcControl(a, b, 0.22);
        ctx.setLineDash([]);
        ctx.strokeStyle = "rgba(227, 163, 124, 0.16)";
        ctx.lineWidth = 4 / k;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(q.cx, q.cy, b.x, b.y); ctx.stroke();
        ctx.strokeStyle = isSel ? "#ffffff" : "rgba(236, 184, 146, 0.88)";
        ctx.lineWidth = (isSel ? 2 : 1.2) / k;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(q.cx, q.cy, b.x, b.y); ctx.stroke();
        if (!mini) {
          const mx = 0.25 * a.x + 0.5 * q.cx + 0.25 * b.x;
          const my = 0.25 * a.y + 0.5 * q.cy + 0.25 * b.y;
          const name = e.id.split("/").pop().toUpperCase();
          const text = "COLLISION · " + name;
          ctx.font = "500 " + (11 / Math.sqrt(k)) + "px " + SERIF;
          const tw = ctx.measureText(text).width + 14;
          const th = 17 / Math.sqrt(k);
          const lx = mx - tw / 2 + (name === "OUROBOROS" ? 0 : 0), ly = my - th / 2;
          ctx.fillStyle = "rgba(8, 9, 15, 0.72)";
          ctx.strokeStyle = "rgba(227, 163, 124, 0.55)";
          ctx.lineWidth = 0.8 / k;
          roundRect(ctx, lx, ly, tw, th, 4 / k);
          ctx.fill(); ctx.stroke();
          ctx.fillStyle = "#f1cdb4";
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(text, lx + tw / 2, ly + th / 2 + 0.5);
          ctx.textBaseline = "alphabetic"; ctx.textAlign = "start";
          e._labelBox = [lx, ly, tw, th];
        }
      }
      ctx.restore();
    }
    if (!mini) this.renderedEdgesAudit = renderedAudit;

    /* Boundary / reference node pinpoints */
    for (const id of Object.keys(state.nodePos)) {
      const p = state.nodePos[id];
      if (REGIONS[p.corpus]) continue;
      ctx.fillStyle = "rgba(200, 196, 186, 0.55)";
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.3 / Math.sqrt(k), 0, Math.PI * 2); ctx.fill();
    }

    /* Ungraded claims — delicate star-dust pinpoints */
    if (state.showUngraded || mini) {
      for (const s of state.claimStars) {
        if (s.tier !== "UNGRADED") continue;
        const h1 = hash01(s.claim.id + ":dust");
        const alpha = 0.27 + h1 * 0.11;
        const r = (0.65 + hash01(s.claim.id + ":r") * 0.45) / Math.sqrt(k);
        ctx.fillStyle = "rgba(214, 216, 228, " + alpha.toFixed(3) + ")";
        ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
      }
    }

    /* Graded claims — luminous 4-point diffraction stars */
    for (const s of state.claimStars) {
      if (s.tier === "UNGRADED") continue;
      const isSel = !mini && state.selected && state.selected.type === "claim" && state.selected.item.id === s.claim.id;
      const r = (isSel ? 3.6 : 2.5) / Math.sqrt(k);
      drawDiffractionStar(ctx, s.x, s.y, s.tier, r, k, isSel);
    }
  };

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  ObservatoryMap.prototype.draw = function () {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    drawSkyGrid(ctx, this.w, this.h);
    ctx.translate(this.ox, this.oy);
    ctx.scale(this.scale, this.scale);
    this.drawScene(ctx, {});
    this.positionCallouts();
    this.drawCalloutLeaders(ctx);
    ctx.restore();
    const zl = $("#zoom-level");
    if (zl) zl.textContent = Math.round(this.scale / this.fitScale * 100) + "%";
  };

  ObservatoryMap.prototype.starFor = function (claimId) {
    for (const s of state.claimStars) if (s.claim.id === claimId) return s;
    return null;
  };

  ObservatoryMap.prototype.drawCalloutLeaders = function (ctx) {
    const k = this.scale;
    for (const c of this.calloutAnchors) {
      const s = c.star;
      ctx.save();
      ctx.strokeStyle = "rgba(" + GRADE_STYLE[s.tier].rgb + ",0.55)";
      ctx.lineWidth = 0.7 / k;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(c.ax, c.ay); ctx.stroke();
      ctx.restore();
    }
  };

  ObservatoryMap.prototype.positionCallouts = function () {
    this.calloutAnchors = [];
    const placed = [];
    const rail = $(".tool-rail").getBoundingClientRect();
    const stageR = this.canvas.getBoundingClientRect();
    const obstacles = [[0, 0, this.w, 62]];
    for (const sel of [".hero", ".grades-card", ".tool-rail", ".sky-hud", ".zoom-ctl"]) {
      const r = $(sel).getBoundingClientRect();
      obstacles.push([r.left - stageR.left - 6, r.top - stageR.top - 6, r.right - stageR.left + 6, r.bottom - stageR.top + 6]);
    }
    const hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    for (const spec of CALLOUTS) {
      const node = $('.callout[data-claim-id="' + spec.id + '"]');
      const s = this.starFor(spec.id);
      if (!node || !s) continue;
      const p = this.toScreen(s.x, s.y);
      const cw = node.offsetWidth, ch = node.offsetHeight;
      const cands = [[spec.dx, spec.dy], [26, -ch - 22], [-cw - 26, -ch - 22], [26, 22], [-cw - 26, 22], [-cw / 2, -ch - 30], [-cw / 2, 30], [26, -ch / 2], [-cw - 26, -ch / 2]];
      let left = p[0] + spec.dx, top = p[1] + spec.dy, found = false;
      for (const c of cands) {
        const L = p[0] + c[0], T = p[1] + c[1];
        const box = [L, T, L + cw, T + ch];
        if (L < 12 || T < 64 || L + cw > this.w - 76 || T + ch > this.h - 8) continue;
        if (obstacles.some(function (o) { return hits(box, o); })) continue;
        if (placed.some(function (o) { return hits(box, o); })) continue;
        left = L; top = T; found = true; break;
      }
      if (!found) {
        left = Math.max(12, Math.min(left, this.w - 76 - cw));
        top = Math.max(64, Math.min(top, this.h - 8 - ch));
      }
      placed.push([left - 8, top - 8, left + cw + 8, top + ch + 8]);
      node.style.left = Math.round(left) + "px";
      node.style.top = Math.round(top) + "px";
      /* leader anchor: nearest point on the callout box */
      const ax = Math.max(left, Math.min(p[0], left + cw));
      const ay = Math.max(top, Math.min(p[1], top + ch));
      this.calloutAnchors.push({ star: s, ax: (ax - this.ox) / this.scale, ay: (ay - this.oy) / this.scale });
    }
  };

  ObservatoryMap.prototype.pick = function (px, py) {
    const wx = (px - this.ox) / this.scale, wy = (py - this.oy) / this.scale;
    let best = null, bd = 11 / this.scale;
    for (const s of state.claimStars) {
      if (s.tier === "UNGRADED" && !state.showUngraded) continue;
      const d = Math.hypot(s.x - wx, s.y - wy) / (s.tier === "UNGRADED" ? 1.6 : 1);
      if (d < bd) { bd = d; best = { type: "claim", item: s.claim, pos: s }; }
    }
    if (best) return best;
    bd = 8 / this.scale;
    for (const id of Object.keys(state.nodePos)) {
      const p = state.nodePos[id];
      const d = Math.hypot(p.x - wx, p.y - wy);
      if (d < bd) { bd = d; best = { type: "node", item: p.node, pos: p }; }
    }
    if (best) return best;
    let bestEdge = null, ed = 6 / this.scale;
    for (const e of state.edges) {
      const a = state.nodePos[e.source], b = state.nodePos[e.target];
      if (!a || !b) continue;
      if (e.edge_class === "store_association") {
        if (!state.showAssoc) continue;
        const vx = b.x - a.x, vy = b.y - a.y;
        const L2 = vx * vx + vy * vy || 1;
        let t = ((wx - a.x) * vx + (wy - a.y) * vy) / L2;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(a.x + t * vx - wx, a.y + t * vy - wy);
        if (d < ed) { ed = d; bestEdge = e; }
      } else {
        const q = this.arcControl(a, b, e.edge_class === "collision" ? 0.22 : 0.14);
        for (let i = 0; i <= 16; i++) {
          const t = i / 16;
          const x = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * q.cx + t * t * b.x;
          const y = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * q.cy + t * t * b.y;
          const d = Math.hypot(x - wx, y - wy);
          if (d < ed) { ed = d; bestEdge = e; }
        }
      }
    }
    if (bestEdge) return { type: "edge", item: bestEdge };
    return null;
  };

  ObservatoryMap.prototype.focusPoint = function (x, y, zoom) {
    this.scale = this.fitScale * (zoom || 1.85);
    this.ox = this.w * 0.62 - x * this.scale;
    this.oy = this.h * 0.5 - y * this.scale;
    this.draw();
  };

  ObservatoryMap.prototype.bind = function () {
    const self = this;
    let drag = null, moved = false;
    this.canvas.addEventListener("pointerdown", function (ev) {
      drag = { x: ev.clientX, y: ev.clientY, ox: self.ox, oy: self.oy };
      moved = false;
      self.canvas.classList.add("dragging");
      self.canvas.setPointerCapture(ev.pointerId);
    });
    this.canvas.addEventListener("pointermove", function (ev) {
      if (!drag) return;
      const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      self.ox = drag.ox + dx; self.oy = drag.oy + dy;
      self.draw();
    });
    this.canvas.addEventListener("pointerup", function (ev) {
      self.canvas.classList.remove("dragging");
      if (drag && !moved) {
        const r = self.canvas.getBoundingClientRect();
        selectItem(self.pick(ev.clientX - r.left, ev.clientY - r.top));
      }
      drag = null;
    });
    this.canvas.addEventListener("wheel", function (ev) {
      ev.preventDefault();
      const r = self.canvas.getBoundingClientRect();
      const px = ev.clientX - r.left, py = ev.clientY - r.top;
      const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
      const next = Math.max(self.fitScale * 0.5, Math.min(self.fitScale * 6, self.scale * factor));
      self.ox = px - (px - self.ox) * (next / self.scale);
      self.oy = py - (py - self.oy) * (next / self.scale);
      self.scale = next;
      self.draw();
    }, { passive: false });
    window.addEventListener("resize", function () { self.resize(true); });
  };

  /* ---------- Overview thumbnail ---------- */
  function drawOverview() {
    const cv = $("#overview-canvas");
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = cv.clientWidth || 150, h = cv.clientHeight || 110;
    cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr);
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#04060c"; ctx.fillRect(0, 0, w, h);
    if (state.skyImg) {
      const iw = state.skyImg.naturalWidth, ih = state.skyImg.naturalHeight;
      const sc = Math.max(w / iw, h / ih);
      ctx.drawImage(state.skyImg, (w - iw * sc) / 2, (h - ih * sc) / 2, iw * sc, ih * sc);
    }
    const s = Math.min(w / DW, h / DH);
    ctx.translate((w - DW * s) / 2, (h - DH * s) / 2);
    ctx.scale(s, s);
    const savedScale = state.map ? state.map.scale : 1;
    const fake = { scale: s * 1.0, arcControl: ObservatoryMap.prototype.arcControl, drawScene: ObservatoryMap.prototype.drawScene };
    /* draw simplified: regions + stars */
    for (const key of Object.keys(REGIONS)) {
      tracePoly(ctx, REGIONS[key].poly);
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = "rgba(222, 206, 170, 0.5)"; ctx.lineWidth = 1.2 / s * s;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const e of state.edges) {
      if (e.edge_class === "store_association") continue;
      const a = state.nodePos[e.source], b = state.nodePos[e.target];
      if (!a || !b) continue;
      ctx.strokeStyle = e.edge_class === "collision" ? "rgba(236,184,146,0.8)" : "rgba(180,212,255,0.45)";
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    for (const st of state.claimStars) {
      if (st.tier === "UNGRADED") {
        ctx.fillStyle = "rgba(196,202,220,0.28)";
        ctx.fillRect(st.x - 1, st.y - 1, 2, 2);
      }
    }
    for (const st of state.claimStars) {
      if (st.tier === "UNGRADED") continue;
      ctx.fillStyle = GRADE_STYLE[st.tier].hex;
      ctx.beginPath(); ctx.arc(st.x, st.y, 3.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  /* ---------- Inspector ---------- */
  function selectItem(sel) {
    state.selected = sel;
    const panel = $("#inspector");
    const body = $("#inspector-body");
    body.innerHTML = "";
    if (!sel) {
      panel.hidden = true;
      if (state.map) state.map.draw();
      return;
    }
    panel.hidden = false;
    if (sel.type === "claim") {
      const c = sel.item;
      body.appendChild(el("h4", { text: c.subject || c.id }));
      body.appendChild(el("div", { class: "inspector-meta" }, [
        gradeBadge(c.grade),
        el("span", { class: "badge badge-neutral", text: c.corpus }),
        el("span", { class: "badge badge-neutral", text: c.display_label || "CLAIM" })
      ]));
      body.appendChild(el("p", { class: "inspector-text", text: c.statement || c.evidence || "" }));
      if (c.evidence && c.evidence !== c.statement) body.appendChild(el("p", { class: "inspector-text muted", text: "Basis: " + c.evidence }));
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
        e.edge_class === "collision" ? el("span", { class: "badge badge-collision", text: "COLLISION" }) : gradeBadge(e.grade),
        el("span", { class: "badge badge-neutral", text: e.edge_class }),
        el("span", { class: "badge badge-neutral", text: "status: " + (e.status || "recorded") })
      ]));
      if (e.rationale) body.appendChild(el("p", { class: "inspector-text", text: e.rationale }));
      body.appendChild(el("div", { class: "inspector-code", text: e.id }));
    }
    if (state.map) state.map.draw();
  }

  function openClaim(c) {
    const s = state.claimStars.find(function (x) { return x.claim.id === c.id; });
    selectItem({ type: "claim", item: c, pos: s });
    if (s && state.map) state.map.focusPoint(s.x, s.y, 1.85);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------- Counters ---------- */
  function renderCounters() {
    const m = state.manifest;
    const corporaCount = Array.isArray(state.graph.corpora) ? state.graph.corpora.length : Object.keys(m.counts.claims_by_corpus || {}).length;
    const pairs = [
      ["corpora", corporaCount], ["nodes", m.counts.nodes], ["claims", m.counts.claims],
      ["edges", m.counts.edges], ["events", m.counts.events], ["collisions", m.counts.collisions]
    ];
    for (const [key, val] of pairs) {
      const cell = $('.counter-cell[data-counter="' + key + '"]');
      const numEl = $("#cnt-" + key);
      if (cell) cell.setAttribute("data-value", String(val));
      if (numEl) numEl.textContent = fmt(val);
    }
    const tierCounts = { DOCUMENTED: 0, ATTESTED: 0, ASSERTED: 0, UNGRADED: 0 };
    for (const s of state.claimStars) tierCounts[s.tier]++;
    $("#leg-doc").textContent = fmt(tierCounts.DOCUMENTED);
    $("#leg-att").textContent = fmt(tierCounts.ATTESTED);
    $("#leg-ass").textContent = fmt(tierCounts.ASSERTED);
    $("#leg-ung").textContent = fmt(tierCounts.UNGRADED);
    $("#instr-doc").textContent = fmt(tierCounts.DOCUMENTED);
    $("#instr-att").textContent = fmt(tierCounts.ATTESTED);
    $("#instr-ass").textContent = fmt(tierCounts.ASSERTED);
    $("#cnt-claims-hero").textContent = fmt(m.counts.claims);
    $("#instr-ungraded").textContent = fmt(tierCounts.UNGRADED) + " ungraded · slate";
    const ec = m.counts.edges_by_class || {};
    $("#leg-rec").textContent = fmt(ec.store_association || 0);
    $("#leg-prop").textContent = fmt(ec.graded_store_edge || 0);
    $("#leg-col").textContent = fmt(ec.collision || 0);
    return { pairs, tierCounts };
  }

  /* ---------- Graded-Findings Ticker — single pass, zero duplicates ---------- */
  function renderTicker() {
    const rail = $("#ticker-rail");
    rail.innerHTML = "";
    const list = state.gradedClaims.filter(function (item) { return state.tickerTier === "ALL" || item.tier === state.tickerTier; });
    $("#ticker-summary").textContent = fmt(list.length) + " graded claims shown · single-pass · zero duplicates";
    for (const item of list) {
      const c = item.claim;
      rail.appendChild(el("button", {
        type: "button", class: "ticker-card", "data-claim-id": c.id, "data-grade-tier": item.tier,
        title: c.statement || c.id,
        onclick: function () { openClaim(c); }
      }, [
        gradeBadge(c.grade),
        el("span", { class: "ticker-text", text: c.statement || c.subject || c.id }),
        el("span", { class: "ticker-corpus", text: c.corpus })
      ]));
    }
  }

  /* ---------- Crawl Log — strictly newest-first ---------- */
  function renderCrawlRail() {
    const listEl = $("#crawl-list");
    listEl.innerHTML = "";
    const sorted = state.events.slice().sort(function (a, b) {
      const ta = a.occurred_at_utc ? Date.parse(a.occurred_at_utc) : -1;
      const tb = b.occurred_at_utc ? Date.parse(b.occurred_at_utc) : -1;
      if (ta !== tb) return tb - ta;
      return (b.seq || 0) - (a.seq || 0);
    });
    state.sortedEvents = sorted;
    $("#crawl-summary").textContent = "newest first";
    for (const ev of sorted) {
      const ts = ev.occurred_at_utc ? ev.occurred_at_utc.replace("T", " ").replace("Z", " UTC") : ("seq #" + ev.seq + " · untimed");
      listEl.appendChild(el("li", { class: "crawl-item", "data-seq": String(ev.seq), "data-utc": ev.occurred_at_utc || "" }, [
        el("span", { class: "crawl-dot k-" + ev.kind, "aria-hidden": "true" }),
        el("span", { class: "crawl-time", text: ts }),
        el("div", { class: "crawl-main", title: (ev.label || "") + (ev.detail ? " · " + ev.detail : "") + (ev.grade ? " · " + ev.grade : "") }, [
          el("span", { class: "crawl-label", text: ev.label || ev.kind }),
          el("span", { class: "crawl-kind", text: ev.kind })
        ])
      ]));
    }
  }

  /* ---------- Callouts ---------- */
  function prettyStatement(c) {
    return String(c.statement || c.subject || c.id).replace(/\s+—\s+/g, " · ").replace(/_/g, " ");
  }

  function renderCallouts() {
    const root = $("#callouts");
    root.innerHTML = "";
    for (const spec of CALLOUTS) {
      const s = state.claimStars.find(function (x) { return x.claim.id === spec.id; });
      if (!s || s.tier === "UNGRADED") continue;
      const c = s.claim;
      root.appendChild(el("button", {
        type: "button", class: "callout", "data-claim-id": c.id, "data-tier": s.tier,
        title: c.statement,
        onclick: function () { selectItem({ type: "claim", item: c, pos: s }); }
      }, [
        el("span", { class: "callout-title", text: prettyStatement(c) }),
        el("span", { class: "callout-meta", text: GRADE_STYLE[s.tier].name + " · " + c.grade + " · " + c.corpus })
      ]));
    }
  }

  /* ---------- Header search (live over exported claims) ---------- */
  function bindSearch() {
    const input = $("#sky-search");
    const box = $("#search-results");
    function run() {
      const q = input.value.trim().toLowerCase();
      box.innerHTML = "";
      if (!q) { box.hidden = true; return; }
      const hits = state.claimStars.filter(function (s) {
        const c = s.claim;
        return ((c.statement || "") + " " + (c.subject || "") + " " + (c.object || "") + " " + c.id).toLowerCase().includes(q);
      });
      hits.sort(function (a, b) { return (a.tier === "UNGRADED") - (b.tier === "UNGRADED"); });
      box.hidden = false;
      if (!hits.length) { box.appendChild(el("div", { class: "sr-empty", text: "No exported claim matches “" + input.value.trim() + "”." })); return; }
      for (const s of hits.slice(0, 30)) {
        const c = s.claim;
        box.appendChild(el("button", { type: "button", class: "sr-item", role: "option", onclick: function () { box.hidden = true; openClaim(c); } }, [
          el("div", { class: "sr-top" }, [gradeBadge(c.grade), el("span", { class: "sr-corpus", text: c.corpus })]),
          el("div", { class: "sr-text", text: c.statement || c.id })
        ]));
      }
      if (hits.length > 30) box.appendChild(el("div", { class: "sr-empty", text: fmt(hits.length) + " matches · showing first 30" }));
    }
    input.addEventListener("input", run);
    input.addEventListener("focus", run);
    document.addEventListener("keydown", function (ev) {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); input.focus(); input.select(); }
      if (ev.key === "Escape") { box.hidden = true; }
    });
    document.addEventListener("pointerdown", function (ev) {
      if (!box.contains(ev.target) && ev.target !== input) box.hidden = true;
    });
  }

  /* ---------- Below-the-fold sections ---------- */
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
        el("p", { class: "muted", style: "margin:0 0 8px 0;", text: x.store_echoes_note || "" }),
        el("ul", { class: "exhibit-list" }, echoItems)
      ])
    ]);
    root.appendChild(el("div", { class: "exhibit-grid" }, [claimsCard, rightCol]));
  }

  function renderEdgesLedger() {
    const wrap = $("#edges-table-wrap");
    wrap.innerHTML = "";
    const interesting = state.edges.filter(function (e) { return e.edge_class === "collision" || e.edge_class === "graded_store_edge"; });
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
        el("td", {}, [e.edge_class === "collision" ? el("span", { class: "badge badge-collision", text: "COLLISION" }) : el("span", { class: "badge badge-neutral", text: "PROPOSAL" })]),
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

  function renderClaimsLedger() {
    const corpusSel = $("#claims-corpus-filter");
    const tierSel = $("#claims-tier-filter");
    const searchEl = $("#claims-search");
    const wrap = $("#claims-table-wrap");
    if (corpusSel.options.length === 1) {
      for (const c of state.graph.corpora) corpusSel.appendChild(el("option", { value: c, text: c }));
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
          onclick: function () { openClaim(c); }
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
        wrap.appendChild(el("p", { class: "muted", style: "padding:8px 12px;margin:0;", text: "Showing first " + fmt(shown.length) + " of " + fmt(filtered.length) + " matching claims. Refine filters to narrow." }));
      }
    }
    corpusSel.addEventListener("change", drawTable);
    tierSel.addEventListener("change", drawTable);
    searchEl.addEventListener("input", drawTable);
    drawTable();
  }

  function renderAbout() {
    const m = state.manifest;
    const grid = $("#about-grid");
    grid.innerHTML = "";
    grid.appendChild(el("div", { class: "about-card" }, [
      el("h3", { text: "Export-Fed Static Architecture" }),
      el("p", { text: m.feed_model }),
      el("p", { text: "Exporter: " + m.exporter + " · Generated: " + m.generated_at }),
      el("p", { text: "Sources unchanged after export: " + String(m.sources_unchanged_after_export) })
    ]));
    const withheldLis = (m.withheld || []).map(function (w) { return el("li", { text: w.rows + " rows (" + w.source + "): " + w.reason }); });
    grid.appendChild(el("div", { class: "about-card" }, [
      el("h3", { text: "Fence Audit & Withheld Stores" }),
      el("p", { text: "Fence audit: " + m.fence_audit.result + " (" + m.fence_audit.violation_count + " violations across " + m.fence_audit.rules.length + " rules)." }),
      el("p", { text: "Stores never opened: " + (m.stores_not_opened || []).join(", ") }),
      el("ul", {}, withheldLis)
    ]));
    grid.appendChild(el("div", { class: "about-card" }, [
      el("h3", { text: "How Grading Works — Observatory Honesty & Pace Rule" }),
      el("p", { text: "Every claim is a star colored by its home corpus grade, shown verbatim: Gold = DOCUMENTED / measured / scholarly; Silver-blue = ATTESTED / reported / pattern; Violet = ASSERTED; Slate = UNGRADED. Nothing ungraded is styled as graded." }),
      el("p", { text: "Connected lines are real exported edges only: solid hairlines are recorded associations, dashed arcs are unaccepted proposals, and highlighted arcs mark the two cross-corpus collisions." }),
      el("p", { text: "Liveness is real or labeled absent: MAP IDLE reflects the exact manifest export timestamp, with zero sped-up timelapse or ambient fake motion." })
    ]));
  }

  function setPressed(btn, on) {
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }

  /* ---------- Bootstrap ---------- */
  Promise.all([
    loadJSON(EXPORTS.manifest), loadJSON(EXPORTS.graph), loadJSON(EXPORTS.edges),
    loadJSON(EXPORTS.claims), loadJSON(EXPORTS.events), loadJSON(EXPORTS.exhibit)
  ]).then(function (res) {
    state.manifest = res[0];
    state.graph = res[1];
    state.edges = res[2].edges || [];
    state.claims = res[3].claims || [];
    state.events = res[4].events || [];
    state.exhibit = res[5];

    buildLayout();

    const seenIds = new Set();
    state.gradedClaims = [];
    const tierOrder = { DOCUMENTED: 0, ATTESTED: 1, ASSERTED: 2 };
    for (const s of state.claimStars) {
      if (s.tier === "UNGRADED" || seenIds.has(s.claim.id)) continue;
      seenIds.add(s.claim.id);
      state.gradedClaims.push(s);
    }
    state.gradedClaims.sort(function (a, b) { return tierOrder[a.tier] - tierOrder[b.tier] || (a.claim.id < b.claim.id ? -1 : 1); });

    const stampText = "last export: " + state.manifest.generated_at;
    $("#hero-status").lastChild.textContent = "MAP IDLE · " + stampText;

    const counterSummary = renderCounters();
    renderCallouts();
    state.map = new ObservatoryMap($("#observatory-canvas"));
    renderTicker();
    renderCrawlRail();
    renderExhibit();
    renderEdgesLedger();
    renderClaimsLedger();
    renderAbout();
    bindSearch();

    $("#footer-meta").textContent =
      "corpusweb.org · export generated " + state.manifest.generated_at +
      " · " + fmt(state.manifest.counts.nodes) + " nodes · " + fmt(state.manifest.counts.claims) + " claims · " +
      fmt(state.manifest.counts.edges) + " edges · " + fmt(state.manifest.counts.collisions) + " collisions · " +
      "fence audit " + state.manifest.fence_audit.result + " (" + state.manifest.fence_audit.violation_count + " violations)";
    $("#deck-stamp").textContent = "MAP IDLE · " + state.manifest.generated_at.slice(0, 10);

    const sky = new Image();
    sky.onload = function () { state.skyImg = sky; drawOverview(); };
    sky.src = "assets/milky-way-sky.jpg";

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { state.fontsReady = true; state.map.draw(); drawOverview(); });
    }

    /* Tools */
    $("#tool-link").addEventListener("click", function () {
      state.showAssoc = !state.showAssoc;
      setPressed(this, state.showAssoc);
      state.map.draw();
    });
    $("#tool-grade").addEventListener("click", function () {
      state.showUngraded = !state.showUngraded;
      setPressed(this, state.showUngraded);
      state.map.draw();
    });
    $("#tool-pan").addEventListener("click", function () { state.map.canvas.focus && state.map.canvas.focus(); });
    $("#zoom-in").addEventListener("click", function () { state.map.zoomBy(1.25); });
    $("#zoom-out").addEventListener("click", function () { state.map.zoomBy(1 / 1.25); });
    $("#zoom-reset").addEventListener("click", function () { state.map.fit(); });
    $("#btn-explore").addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
      state.map.fit();
      const first = state.gradedClaims[0];
      if (first) selectItem({ type: "claim", item: first.claim, pos: first });
    });
    $("#inspector-clear").addEventListener("click", function () { selectItem(null); });

    document.querySelectorAll(".filter-chip").forEach(function (btn) {
      btn.addEventListener("click", function () {
        document.querySelectorAll(".filter-chip").forEach(function (b) { b.classList.toggle("active", b === btn); });
        state.tickerTier = btn.getAttribute("data-tier");
        renderTicker();
      });
    });

    /* Nav active state on click */
    document.querySelectorAll(".nav-link").forEach(function (a) {
      a.addEventListener("click", function () {
        document.querySelectorAll(".nav-link").forEach(function (b) { b.classList.toggle("active", b === a); });
      });
    });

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
      crawlOrder: state.sortedEvents.map(function (e) { return { seq: e.seq, occurred_at_utc: e.occurred_at_utc, kind: e.kind }; }),
      tickerIds: state.gradedClaims.map(function (s) { return s.claim.id; }),
      callouts: CALLOUTS.map(function (c) { return c.id; }),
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
  });
})();
