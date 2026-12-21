(function () {
  "use strict";

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const CORPUS_FALLBACK_COLORS = {
    "conspiracy": "#d2a8ff",
    "cryptids": "#3fb950",
    "extraterrestrial-life": "#58a6ff",
    "half-life": "#d29922",
    "high-strangeness": "#79c0ff",
    "music": "#f778ba",
    "occult": "#ff7b72",
    "paranormal": "#a371f7",
    "religion": "#f0883e",
    "science": "#2ea043",
    "sigil": "#bc8cff",
    "web": "#8b949e"
  };

  const STATE = {
    apiBase: null,         // null => static snapshot mode
    live: false,
    opsAvailable: false,
    health: null,
    landmasses: [],
    topicalLandmasses: [],
    collisions: [],
    collisionPairs: [],
    discoveries: [],
    webConstellation: null,
    webConstellationPt: null,
    pairArcs: [],
    parallaxStars: [],
    hoveredDot: null,
    hoveredPair: null,
    hoveredConstellation: false,
    activeRail: "stream",
    prevVisitIso: null,
    visitRecorded: false,
    exampleTimer: null,
    depth: "landmass",     // "landmass" | "cluster"
    activeCorpus: "music",
    includeUngraded: false,
    focusSubjectId: null,
    focusSubjectName: null,
    clusterData: null,     // { nodes, edges }
    clusterCache: {},      // corpus_id -> cluster payload
    subjectCardsCache: {}, // corpus_id -> map of cards (static fallback)
    searchIndex: null,     // static fallback search index
    streamCat: "all",
    streamData: { banners: [], events: [] },
    streamRenderedCount: 40,
    activeCard: null,
    activeCardClaimsShown: 25,
    pollTimer: null,
    // Canvas camera
    scale: 1,
    ox: 0,
    oy: 0,
    w: 900,
    h: 600,
    dpr: 1,
    landmassPts: [],       // laid out landmass positions
    clusterNodes: [],      // laid out dense circular nodes
    clusterEdges: [],
    hoveredId: null,
    selectedId: null,
    heroDismissed: false
  };

  /* ---------------- Utilities ---------------- */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function fmt(n) {
    return Number(n || 0).toLocaleString();
  }

  function fmtTime(iso) {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return String(iso);
      return d.toLocaleString("en-US", {
        month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
        timeZone: "America/New_York"
      }) + " ET";
    } catch (_) {
      return String(iso);
    }
  }

  function gradeClass(g) {
    const u = String(g || "CANDIDATE").toUpperCase();
    if (u === "DOCUMENTED") return "g-documented";
    if (u === "ATTESTED") return "g-attested";
    if (u === "ASSERTED") return "g-asserted";
    return "g-candidate";
  }

  function gradeLabel(g) {
    const u = String(g || "CANDIDATE").toUpperCase();
    if (u === "DOCUMENTED" || u === "ATTESTED" || u === "ASSERTED") return u;
    return "CANDIDATE — UNGRADED";
  }

  function corpusColor(cid) {
    const lm = STATE.landmasses.find(l => l.corpus_id === cid);
    return (lm && lm.color) || CORPUS_FALLBACK_COLORS[cid] || "#94a3b8";
  }

  function hexRgba(hex, a) {
    let h = String(hex || "#94a3b8").replace("#", "");
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    const n = parseInt(h, 16) || 0x94a3b8;
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }

  function normalizeText(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const v0 = new Array(b.length + 1);
    const v1 = new Array(b.length + 1);
    for (let i = 0; i <= b.length; i++) v0[i] = i;
    for (let i = 0; i < a.length; i++) {
      v1[0] = i + 1;
      for (let j = 0; j < b.length; j++) {
        const cost = a[i] === b[j] ? 0 : 1;
        v1[j + 1] = Math.min(v1[j] + 1, v0[j + 1] + 1, v0[j] + cost);
      }
      for (let j = 0; j <= b.length; j++) v0[j] = v1[j];
    }
    return v0[b.length];
  }

  /* ---------------- API Layer (Live + Static Fallback) ---------------- */
  async function fetchJson(url, opts, timeoutMs) {
    const controller = timeoutMs ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const merged = Object.assign({}, opts || {}, controller ? { signal: controller.signal } : {});
      const r = await fetch(url, merged);
      if (!r.ok) {
        let msg = "HTTP " + r.status;
        try { const j = await r.json(); if (j.error) msg = j.error; } catch (_) {}
        const err = new Error(msg);
        err.status = r.status;
        throw err;
      }
      return await r.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function detectInitialApiBase() {
    const params = new URLSearchParams(window.location.search);
    const qApi = params.get("api");
    if (qApi) return qApi.replace(/\/+$/, "");
    if (window.CORPUSWEB_API_BASE) return String(window.CORPUSWEB_API_BASE).replace(/\/+$/, "");
    try {
      const saved = localStorage.getItem("corpusweb.apiBase");
      if (saved) return saved.replace(/\/+$/, "");
    } catch (_) {}
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1" || host === "100.119.81.116" || host.endsWith(".ts.net")) {
      return "http://100.119.81.116:8890/api/corpus-web";
    }
    // Fix 1: Default public live API probe (falls back cleanly to static snapshot if tunnel rule is not yet active)
    return "https://api.corpusweb.org/api/corpus-web";
  }

  async function initDataMode(explicitBase) {
    const candidate = explicitBase !== undefined ? explicitBase : detectInitialApiBase();
    if (candidate) {
      try {
        const health = await fetchJson(candidate + "/health", {}, 2600);
        STATE.apiBase = candidate;
        STATE.live = true;
        STATE.health = health;
        updateModeUI();
        // Probe Drift Collector ops endpoint quietly (local/Tailscale only)
        fetchJson(candidate + "/ops", {}, 2500).then(() => {
          STATE.opsAvailable = true;
          const btn = $("#btn-ops");
          if (btn) btn.hidden = false;
        }).catch(() => {
          STATE.opsAvailable = false;
          const btn = $("#btn-ops");
          if (btn) btn.hidden = true;
        });
        return;
      } catch (_) {
        // Fall through cleanly to static snapshot (zero uncaught errors)
      }
    }
    STATE.apiBase = null;
    STATE.live = false;
    STATE.opsAvailable = false;
    const btn = $("#btn-ops");
    if (btn) btn.hidden = true;
    STATE.health = await fetchJson("data/doctrine/health.json");
    updateModeUI();
  }

  function updateModeUI() {
    const pill = $("#mode-pill");
    const lbl = $("#mode-label");
    if (!pill || !lbl) return;
    if (STATE.live) {
      pill.classList.add("live");
      lbl.textContent = "LIVE";
      pill.title = "Connected to live Bee swarm API: " + STATE.apiBase;
    } else {
      pill.classList.remove("live");
      lbl.textContent = "SNAPSHOT";
      pill.title = "Static doctrine snapshot fallback (default live probe: api.corpusweb.org)";
    }
    renderFooterStats();
  }

  async function apiGetLandmass() {
    if (STATE.live) return fetchJson(STATE.apiBase + "/graph?depth=landmass");
    return fetchJson("data/doctrine/landmass.json");
  }

  async function apiGetCluster(corpusId, includeUngraded) {
    if (STATE.live) {
      return fetchJson(
        STATE.apiBase + "/graph?depth=cluster&corpus=" + encodeURIComponent(corpusId) +
        "&include_ungraded=" + (includeUngraded ? "1" : "0") + "&limit=240"
      );
    }
    if (!STATE.clusterCache[corpusId]) {
      STATE.clusterCache[corpusId] = await fetchJson("data/doctrine/clusters/" + encodeURIComponent(corpusId) + ".json");
    }
    const raw = STATE.clusterCache[corpusId];
    const edges = (raw.edges || []).filter(e => includeUngraded || e.is_graded);
    return Object.assign({}, raw, { edges });
  }

  async function apiGetFocus(subjectId, includeUngraded) {
    if (STATE.live) {
      return fetchJson(
        STATE.apiBase + "/graph?focus=" + encodeURIComponent(subjectId) +
        "&include_ungraded=" + (includeUngraded ? "1" : "0")
      );
    }
    // Build neighborhood ego graph from cached subject card + corpus cluster
    const card = await apiGetSubject(subjectId);
    const cl = await apiGetCluster(card.corpus_id, includeUngraded);
    const neighborIds = new Set([card.id]);
    const edges = [];
    (card.edges_out || []).concat(card.edges_in || []).forEach(e => {
      if (!includeUngraded && !e.is_graded) return;
      edges.push(e);
      if (e.source_id) neighborIds.add(e.source_id);
      if (e.target_id) neighborIds.add(e.target_id);
    });
    const nodes = [];
    const seen = new Set();
    function addNode(n) {
      if (!n || !n.id || seen.has(n.id)) return;
      seen.add(n.id);
      nodes.push(n);
    }
    addNode({
      id: card.id, name: card.name, kind: card.kind, original_kind: card.original_kind,
      corpus_id: card.corpus_id, grade: card.grade, enrichment_state: card.enrichment_state,
      contested: card.contested, child_count: (card.children || []).length,
      claim_count: (card.claims || []).length, gap_count: (card.known_gaps || []).length
    });
    (card.children || []).forEach(ch => {
      addNode({
        id: ch.id, name: ch.name, kind: ch.kind, original_kind: ch.original_kind,
        corpus_id: card.corpus_id, grade: ch.grade, enrichment_state: ch.enrichment_state,
        child_count: (ch.children || []).length, claim_count: ch.claim_count || 0, gap_count: 0
      });
      edges.push({ source_id: card.id, target_id: ch.id, kind: "contains", is_graded: 1, is_collision: 0 });
    });
    (cl.nodes || []).forEach(n => { if (neighborIds.has(n.id)) addNode(n); });
    return { mode: "focus", focus_id: card.id, nodes, edges };
  }

  async function apiGetSubject(subjectId, corpusHint) {
    if (STATE.live) {
      return fetchJson(STATE.apiBase + "/subjects/" + encodeURIComponent(subjectId));
    }
    // Static fallback: look in corpusHint first, then scan search index to find corpus_id
    let cid = corpusHint;
    if (!cid) {
      const idx = await ensureStaticSearchIndex();
      const found = (idx.subjects || []).find(s => s.id === subjectId);
      if (found) cid = found.corpus_id;
    }
    if (!cid) cid = STATE.activeCorpus;
    if (!STATE.subjectCardsCache[cid]) {
      STATE.subjectCardsCache[cid] = await fetchJson("data/doctrine/subjects/" + encodeURIComponent(cid) + ".json");
    }
    if (STATE.subjectCardsCache[cid][subjectId]) return STATE.subjectCardsCache[cid][subjectId];
    // Fallback across all loaded corpora
    for (const lm of STATE.landmasses) {
      const c = lm.corpus_id;
      if (!STATE.subjectCardsCache[c]) {
        STATE.subjectCardsCache[c] = await fetchJson("data/doctrine/subjects/" + encodeURIComponent(c) + ".json");
      }
      if (STATE.subjectCardsCache[c][subjectId]) return STATE.subjectCardsCache[c][subjectId];
    }
    throw new Error("Subject not found in snapshot: " + subjectId);
  }

  async function apiGetStream(category) {
    if (STATE.live) {
      return fetchJson(STATE.apiBase + "/stream?category=" + encodeURIComponent(category || "all") + "&limit=80");
    }
    const data = await fetchJson("data/doctrine/stream.json");
    if (!category || category === "all") return data;
    return {
      category,
      banners: data.banners || [],
      events: (data.events || []).filter(e => e.category === category)
    };
  }

  async function ensureStaticSearchIndex() {
    if (!STATE.searchIndex) {
      STATE.searchIndex = await fetchJson("data/doctrine/search_index.json");
    }
    return STATE.searchIndex;
  }

  async function apiSearch(q) {
    if (STATE.live) {
      return fetchJson(STATE.apiBase + "/search?q=" + encodeURIComponent(q));
    }
    const idx = await ensureStaticSearchIndex();
    const ql = normalizeText(q);
    if (!ql) return { query: q, total_matches: 0, subjects: [], claims: [], sources: [], did_you_mean: [], can_add_to_graph: false };

    const subjects = (idx.subjects || []).filter(s => {
      const hay = normalizeText(s.name + " " + (s.aliases || []).join(" ") + " " + s.summary + " " + s.corpus_id);
      return hay.includes(ql);
    }).slice(0, 12);

    const claims = (idx.claims || []).filter(c => {
      const hay = normalizeText(c.statement + " " + c.subject_name + " " + c.source);
      return hay.includes(ql);
    }).slice(0, 10);

    const sources = (idx.sources || []).filter(s => {
      const hay = normalizeText(s.label + " " + (s.store || "") + " " + (s.url || ""));
      return hay.includes(ql);
    }).slice(0, 8);

    // Near-miss / fuzzy dedupe ("Did you mean...")
    const didYouMean = [];
    if (subjects.length < 3) {
      const scored = [];
      for (const s of (idx.subjects || [])) {
        const names = [s.name].concat(s.aliases || []);
        let bestDist = 99;
        for (const nm of names) {
          const nn = normalizeText(nm);
          if (!nn) continue;
          const d = levenshtein(ql, nn);
          const ratio = d / Math.max(ql.length, nn.length, 1);
          if (ratio <= 0.36 && d < bestDist) bestDist = d;
        }
        if (bestDist < 99 && !subjects.some(x => x.id === s.id)) {
          scored.push({ s, bestDist });
        }
      }
      scored.sort((a, b) => a.bestDist - b.bestDist);
      scored.slice(0, 4).forEach(x => didYouMean.push(x.s));
    }

    const total = subjects.length + claims.length + sources.length;
    return {
      query: q,
      total_matches: total,
      subjects,
      claims,
      sources,
      did_you_mean: didYouMean,
      can_add_to_graph: total === 0
    };
  }

  /* ---------------- Canvas Engine (Continuous Zoom + Dense Circular b807881 Packing) ---------------- */
  const canvas = $("#doctrine-canvas");
  const ctx = canvas.getContext("2d");

  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    STATE.w = Math.max(300, rect.width);
    STATE.h = Math.max(360, rect.height);
    STATE.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(STATE.w * STATE.dpr);
    canvas.height = Math.round(STATE.h * STATE.dpr);
    ctx.setTransform(STATE.dpr, 0, 0, STATE.dpr, 0, 0);
    layoutLandmasses();
    if (STATE.depth === "cluster" && STATE.clusterAllNodes) { layoutCleanCluster(); fitView(); return; }
    draw();
  }

  function initParallaxStars() {
    if (STATE.parallaxStars.length) return;
    let seed = 133742;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const tints = ["#fff7e6", "#d8e9ff", "#f2d59b", "#e8d8ff", "#cfe3ff"];
    const layers = [
      { count: 120, parallax: 0.10, minR: 0.45, maxR: 1.05, alpha: 0.34 },
      { count: 75,  parallax: 0.24, minR: 0.85, maxR: 1.55, alpha: 0.54 },
      { count: 38,  parallax: 0.44, minR: 1.15, maxR: 2.10, alpha: 0.76 },
    ];
    const out = [];
    layers.forEach(layer => {
      for (let i = 0; i < layer.count; i++) {
        out.push({
          nx: rand(),
          ny: rand(),
          r: layer.minR + rand() * (layer.maxR - layer.minR),
          alpha: layer.alpha * (0.55 + rand() * 0.45),
          parallax: layer.parallax,
          color: tints[Math.floor(rand() * tints.length)],
        });
      }
    });
    STATE.parallaxStars = out;
  }

  function gradeDotStyle(grade) {
    const g = String(grade || "CANDIDATE").toUpperCase();
    if (g === "DOCUMENTED") return { fill: "#f2c86b", glow: "rgba(242, 200, 107, 0.75)", halo: true };
    if (g === "ATTESTED")   return { fill: "#58a6ff", glow: "rgba(88, 166, 255, 0.65)",  halo: true };
    if (g === "ASSERTED")   return { fill: "#bc8cff", glow: "rgba(188, 140, 255, 0.55)", halo: true };
    return { fill: "rgba(148, 163, 184, 0.58)", glow: null, halo: false };
  }

  function layoutLandmasses() {
    initParallaxStars();
    const topical = STATE.landmasses.filter(l => l.corpus_id !== "web" && l.corpus_id !== "confessionals");
    STATE.topicalLandmasses = topical;
    if (!topical.length) return;

    const count = topical.length;
    const rx = Math.min(STATE.w * 0.37, 390);
    const ry = Math.min(STATE.h * 0.29, 215);
    const baseY = 34;

    STATE.landmassPts = topical.map((lm, i) => {
      const ang = (i / count) * Math.PI * 2 - Math.PI / 2 + 0.14;
      const wobble = (i % 2 === 0 ? 1.02 : 0.76);
      const x = Math.cos(ang) * rx * wobble;
      const y = baseY + Math.sin(ang) * ry * wobble;
      const weight = Math.max(1, (lm.subject_count || 0) * 2.2 + (lm.claim_count || 0) * 0.32 + (lm.graded_count || 0) * 0.5);
      const r = Math.max(36, Math.min(76, 28 + Math.sqrt(weight) * 3.3));

      const pNodes = lm.preview_nodes || [];
      const groups = new Map();
      pNodes.forEach(pn => {
        const key = pn.kinship || pn.original_kind || "subject";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(pn);
      });
      const groupKeys = Array.from(groups.keys());
      const gCount = Math.max(1, groupKeys.length);
      const dots = [];

      groupKeys.forEach((gk, gi) => {
        const members = groups.get(gk);
        const gAng = (gi / gCount) * Math.PI * 2 + (i * 0.7);
        const gDist = gCount === 1 ? 0 : r * (gCount <= 3 ? 0.34 : 0.44);
        const gcx = Math.cos(gAng) * gDist;
        const gcy = Math.sin(gAng) * gDist;
        const localSpread = gCount === 1 ? r * 0.66 : r * 0.30;

        members.forEach((pn, mi) => {
          const ga = mi * 2.39996 + gi * 0.9;
          const rr = members.length === 1 ? 0 : Math.sqrt((mi + 0.4) / members.length) * localSpread;
          const dx = Math.max(-r * 0.80, Math.min(r * 0.80, gcx + Math.cos(ga) * rr));
          const dy = Math.max(-r * 0.80, Math.min(r * 0.80, gcy + Math.sin(ga) * rr));
          const w = Math.max(0, pn.weight || ((pn.claim_count || 0) + (pn.child_count || 0)));
          const sz = Math.max(2.0, Math.min(6.0, 2.0 + Math.sqrt(w) * 1.15));
          const st = gradeDotStyle(pn.best_grade || pn.grade);
          dots.push({
            id: pn.id,
            name: pn.name,
            corpus_id: lm.corpus_id,
            grade: pn.best_grade || pn.grade || "CANDIDATE",
            weight: w,
            claim_count: pn.claim_count || 0,
            child_count: pn.child_count || 0,
            kinship: gk,
            dx, dy, sz,
            fill: st.fill,
            glow: st.glow,
            halo: st.halo,
          });
        });
      });

      const lobes = [
        { ox: -r * 0.22, oy: -r * 0.14, lr: r * 1.15 },
        { ox:  r * 0.24, oy:  r * 0.12, lr: r * 1.05 },
        { ox:  0,        oy: -r * 0.18, lr: r * 0.92 },
      ];
      return { lm, x, y, r, dots, lobes };
    });

    const wc = STATE.webConstellation;
    if (wc) {
      const cy = -ry - 68;
      const spanX = Math.min(220, rx * 0.62);
      const nodes = wc.preview_nodes || [];
      const stars = nodes.map((pn, idx) => {
        const t = nodes.length <= 1 ? 0.5 : idx / (nodes.length - 1);
        const sx = (t - 0.5) * spanX * 2;
        const sy = cy - Math.sin(t * Math.PI) * 20;
        return {
          id: pn.id,
          name: pn.name,
          corpus_id: "web",
          grade: pn.best_grade || pn.grade || "CANDIDATE",
          x: sx,
          y: sy,
          sz: 3.1,
        };
      });
      STATE.webConstellationPt = {
        x: 0,
        y: cy - 8,
        rx: spanX + 28,
        ry: 32,
        wc,
        stars,
      };
    } else {
      STATE.webConstellationPt = null;
    }
  }

  /* ---------------- Clean cluster layout: sub-cells, spacious rings, full-viewport fit ---------------- */
  const CLUSTER_GROUP_AT = 13;   // more than 12 direct children -> group into sub-cells
  const CLUSTER_PAGE = 12;       // at most 12 nodes per view inside a sub-cell
  const FAMILY_OF = {
    person: "people", symbol: "symbols", motif: "symbols", tradition: "symbols",
    work: "works", external_reference: "refs", boundary: "refs"
  };
  function familyLabel(fam, corpus) {
    if (fam === "people") return corpus === "music" ? "Artists" : "People";
    if (fam === "symbols") return "Symbols & Motifs";
    if (fam === "works") return "Works";
    if (fam === "refs") return "Cross-Corpus References";
    const s = String(fam || "subjects").replace(/_/g, " ");
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function clusterDegrees() {
    const deg = {};
    const ids = new Set((STATE.clusterAllNodes || []).map(n => n.id));
    (STATE.clusterAllEdges || []).forEach(e => {
      deg[e.source_id] = (deg[e.source_id] || 0) + 1;
      deg[e.target_id] = (deg[e.target_id] || 0) + 1;
      if (!ids.has(e.source_id) || !ids.has(e.target_id) || e.is_collision) {
        if (ids.has(e.source_id)) deg[e.source_id] += 2;
        if (ids.has(e.target_id)) deg[e.target_id] += 2;
      }
    });
    return deg;
  }

  function clusterGroups() {
    const all = STATE.clusterAllNodes || [];
    if (STATE.focusSubjectId || all.length <= CLUSTER_GROUP_AT) return null;
    const fams = {};
    all.forEach(n => {
      const f = FAMILY_OF[n.original_kind] || n.original_kind || "subjects";
      (fams[f] = fams[f] || []).push(n);
    });
    let keys = Object.keys(fams);
    if (keys.length < 2) {
      // One kind only: split into balanced orbital groups of <= 12.
      const deg = clusterDegrees();
      const sorted = all.slice().sort((a, b) => (deg[b.id] || 0) - (deg[a.id] || 0) || String(a.name).localeCompare(String(b.name)));
      const parts = Math.ceil(sorted.length / CLUSTER_PAGE);
      const size = Math.ceil(sorted.length / parts);
      const groups = [];
      for (let p = 0; p < parts; p++) {
        const members = sorted.slice(p * size, (p + 1) * size);
        groups.push({ key: "part" + p, label: "Group " + (p + 1), members });
      }
      return groups;
    }
    return keys.map(k => ({ key: k, label: familyLabel(k, STATE.activeCorpus), members: fams[k] }))
      .sort((a, b) => b.members.length - a.members.length);
  }

  function decorateNode(n) {
    const depthScore = (n.child_count || 0) * 3 + Math.min(30, (n.claim_count || 0) * 0.45) + (n.kind === "sub_corpus" ? 6 : 0);
    const isStub = n.enrichment_state === "stub" || ((n.claim_count || 0) === 0 && (n.child_count || 0) === 0);
    const radius = STATE.focusSubjectId && n.id === STATE.focusSubjectId
      ? 22
      : Math.max(11, Math.min(22, 11 + Math.sqrt(Math.max(0, depthScore)) * 2.2));
    return Object.assign({}, n, { x: 0, y: 0, r: radius, isStub });
  }

  /** Spacious layout in screen pixels (world units == CSS px at fit scale 1). */
  function spaciousPlace(items, W, H) {
    const n = items.length;
    if (!n) return;
    const topPad = 118, botPad = 64, sidePad = 70;
    const aw = Math.max(240, W * 0.86 - sidePad * 0.4);
    const ah = Math.max(220, (H - topPad - botPad) * 0.92);
    const cx = 0, cy = (topPad - botPad) / 2;
    if (n === 1) { items[0].x = cx; items[0].y = cy; return; }
    const focus = STATE.focusSubjectId ? items.find(it => it.id === STATE.focusSubjectId) : null;
    let ring = items;
    if (focus) {
      focus.x = cx; focus.y = cy;
      ring = items.filter(it => it !== focus);
    }
    const m = ring.length;
    if (!m) return;
    // Choose rows x cols that best match the available aspect ratio.
    const aspect = aw / ah;
    let best = null;
    for (let rows = 1; rows <= m; rows++) {
      const cols = Math.ceil(m / rows);
      const sx = aw / cols, sy = ah / rows;
      const spacing = Math.min(sx, sy);
      const score = spacing - Math.abs(Math.log((cols / rows) / aspect)) * 18;
      if (!best || score > best.score) best = { rows, cols, sx, sy, score };
    }
    if (focus) {
      // Neighbours on an ellipse around the focused subject.
      const rx = aw / 2 - 40, ry = ah / 2 - 30;
      ring.forEach((it, i) => {
        const a = -Math.PI / 2 + (i / m) * Math.PI * 2;
        it.x = cx + Math.cos(a) * rx * 0.82;
        it.y = cy + Math.sin(a) * ry * 0.82;
      });
      return;
    }
    const { rows, cols, sx, sy } = best;
    ring.forEach((it, i) => {
      const row = Math.floor(i / cols), col = i % cols;
      const inRow = Math.min(cols, m - row * cols);
      it.x = cx + (col - (inRow - 1) / 2) * sx;
      it.y = cy + (row - (rows - 1) / 2) * sy;
    });
  }

  function layoutCleanCluster() {
    const W = STATE.w || 1200, H = STATE.h || 700;
    const groups = clusterGroups();
    STATE.clusterGroupList = groups;
    let visible, edges;
    const allEdges = STATE.clusterAllEdges || [];
    if (groups && !STATE.clusterGroup) {
      // Sub-cell overview
      STATE.clusterPages = 1; STATE.clusterPage = 0;
      visible = groups.map(g => ({
        id: "group:" + g.key, name: g.label, isGroup: true, groupKey: g.key,
        memberCount: g.members.length, child_count: 0, claim_count: 0,
        corpus_id: STATE.activeCorpus, x: 0, y: 0,
        r: Math.max(34, Math.min(64, 30 + Math.sqrt(g.members.length) * 7)),
        isStub: false
      }));
      edges = [];
    } else {
      let pool = STATE.clusterAllNodes || [];
      if (groups && STATE.clusterGroup) {
        const g = groups.find(x => x.key === STATE.clusterGroup);
        if (g) pool = g.members; else STATE.clusterGroup = null;
      }
      const deg = clusterDegrees();
      pool = pool.slice().sort((a, b) => (deg[b.id] || 0) - (deg[a.id] || 0) || String(a.name).localeCompare(String(b.name)));
      const pages = Math.max(1, Math.ceil(pool.length / CLUSTER_PAGE));
      STATE.clusterPages = pages;
      if (STATE.clusterPage >= pages) STATE.clusterPage = pages - 1;
      if (STATE.clusterPage < 0) STATE.clusterPage = 0;
      visible = pool.slice(STATE.clusterPage * CLUSTER_PAGE, STATE.clusterPage * CLUSTER_PAGE + CLUSTER_PAGE).map(decorateNode);
      const ids = new Set(visible.map(v => v.id));
      edges = allEdges.filter(e => ids.has(e.source_id) && ids.has(e.target_id));
    }
    spaciousPlace(visible, W, H);
    visible.forEach(v => { v.degree = 0; });
    const deg = clusterDegrees();
    visible.forEach(v => { v.degree = v.isGroup ? v.memberCount : (deg[v.id] || 0); });
    STATE.clusterNodes = visible;
    STATE.clusterEdges = edges;
  }

  function layoutDenseCircularCluster(nodes, edges, isFocus) {
    STATE.clusterAllNodes = (nodes || []).slice();
    STATE.clusterAllEdges = (edges || []).slice();
    layoutCleanCluster();
  }

  function fitView() {
    STATE.ox = STATE.w / 2;
    STATE.oy = STATE.h / 2;
    if (STATE.depth === "landmass") {
      let minX = -320, maxX = 320, minY = -280, maxY = 280;
      if (STATE.landmassPts.length) {
        minX = Infinity; maxX = -Infinity; minY = Infinity; maxY = -Infinity;
        for (const p of STATE.landmassPts) {
          minX = Math.min(minX, p.x - p.r - 58);
          maxX = Math.max(maxX, p.x + p.r + 58);
          minY = Math.min(minY, p.y - p.r - 24);
          maxY = Math.max(maxY, p.y + p.r + 48);
        }
        if (STATE.webConstellationPt) {
          const wp = STATE.webConstellationPt;
          minX = Math.min(minX, wp.x - wp.rx - 20);
          maxX = Math.max(maxX, wp.x + wp.rx + 20);
          minY = Math.min(minY, wp.y - 44);
        }
      }
      const bw = Math.max(300, maxX - minX);
      const bh = Math.max(260, maxY - minY);
      const padTop = 58, padBottom = 46, padSide = 28;
      const availW = Math.max(200, STATE.w - padSide * 2);
      const availH = Math.max(200, STATE.h - padTop - padBottom);
      STATE.scale = Math.max(0.42, Math.min(availW / bw, availH / bh, 1.08));
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      STATE.ox = STATE.w / 2 - cx * STATE.scale;
      STATE.oy = padTop + availH / 2 - cy * STATE.scale;
    } else {
      // Cluster layout is computed in CSS pixels for the current canvas, so fit = scale 1.
      STATE.scale = 1;
    }
    syncZoomSlider();
    draw();
  }

  function syncZoomSlider() {
    const sl = $("#zoom-slider");
    if (!sl) return;
    const v = STATE.depth === "landmass"
      ? Math.round(Math.max(60, Math.min(134, STATE.scale * 100)))
      : Math.round(Math.max(136, Math.min(260, 136 + STATE.scale * 55)));
    sl.value = String(v);
  }

  function drawParallaxSky() {
    if (!STATE.parallaxStars.length) initParallaxStars();
    const panX = STATE.ox - STATE.w / 2;
    const panY = STATE.oy - STATE.h / 2;
    ctx.save();
    for (let i = 0; i < STATE.parallaxStars.length; i++) {
      const s = STATE.parallaxStars[i];
      let x = (s.nx * STATE.w + panX * s.parallax) % STATE.w;
      let y = (s.ny * STATE.h + panY * s.parallax) % STATE.h;
      if (x < 0) x += STATE.w;
      if (y < 0) y += STATE.h;
      ctx.globalAlpha = s.alpha;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawFourPointStar(cx, cy, outerR, innerR) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function draw() {
    ctx.clearRect(0, 0, STATE.w, STATE.h);
    drawParallaxSky();

    ctx.save();
    ctx.translate(STATE.ox, STATE.oy);
    ctx.scale(STATE.scale, STATE.scale);

    if (STATE.depth === "landmass") {
      drawLandmasses();
    } else {
      drawCluster();
    }
    ctx.restore();
  }

  function drawLandmasses() {
    const byCorpus = {};
    STATE.landmassPts.forEach(p => { byCorpus[p.lm.corpus_id] = p; });
    if (STATE.webConstellationPt) {
      byCorpus["web"] = {
        x: STATE.webConstellationPt.x,
        y: STATE.webConstellationPt.y,
        r: 22,
        lm: { corpus_id: "web", name: "Cross-Corpus Web", color: "#f2d59b" }
      };
    }

    const activeHoverCorpus = STATE.hoveredConstellation
      ? "web"
      : (STATE.hoveredDot ? STATE.hoveredDot.corpus_id : STATE.hoveredId);

    // Fix 4: Luminous, weighted curved cross-corpus collision arcs + persistent discovery gem badges
    STATE.pairArcs = [];
    (STATE.collisionPairs || []).forEach((pair, idx) => {
      const a = byCorpus[pair.corpus_a];
      const b = byCorpus[pair.corpus_b];
      if (!a || !b || a === b) return;

      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const bend = (idx % 2 === 0 ? 1 : -1) * Math.min(68, dist * 0.22);
      const cx = mx - (dy / dist) * bend;
      const cy = my + (dx / dist) * bend;

      const midX = 0.25 * a.x + 0.5 * cx + 0.25 * b.x;
      const midY = 0.25 * a.y + 0.5 * cy + 0.25 * b.y;
      const count = pair.graded_count || 1;
      const isPairHovered = STATE.hoveredPair && STATE.hoveredPair.corpus_a === pair.corpus_a && STATE.hoveredPair.corpus_b === pair.corpus_b;
      const isConnectedHover = activeHoverCorpus && (pair.corpus_a === activeHoverCorpus || pair.corpus_b === activeHoverCorpus);
      const dimmed = activeHoverCorpus && !isConnectedHover && !isPairHovered;

      const colA = a.lm.color || "#f2c86b";
      const colB = b.lm.color || "#f778ba";
      const baseW = 1.4 + Math.min(4, count) * 0.85;
      const alphaScale = dimmed ? 0.22 : (isConnectedHover || isPairHovered ? 1.0 : 0.78);

      ctx.save();
      const bloomGrad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      bloomGrad.addColorStop(0, hexRgba(colA, 0.24 * alphaScale));
      bloomGrad.addColorStop(0.5, "rgba(247, 120, 186, " + (0.36 * alphaScale).toFixed(3) + ")");
      bloomGrad.addColorStop(1, hexRgba(colB, 0.24 * alphaScale));
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(cx, cy, b.x, b.y);
      ctx.strokeStyle = bloomGrad;
      ctx.lineWidth = baseW * (isConnectedHover || isPairHovered ? 4.4 : 3.2);
      ctx.lineCap = "round";
      ctx.stroke();

      const coreGrad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      coreGrad.addColorStop(0, hexRgba(colA, 0.88 * alphaScale));
      coreGrad.addColorStop(0.5, "rgba(255, 198, 229, " + (0.96 * alphaScale).toFixed(3) + ")");
      coreGrad.addColorStop(1, hexRgba(colB, 0.88 * alphaScale));
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(cx, cy, b.x, b.y);
      ctx.strokeStyle = coreGrad;
      ctx.lineWidth = baseW * (isConnectedHover || isPairHovered ? 1.35 : 1.0);
      ctx.stroke();

      const gemR = isPairHovered || isConnectedHover ? 10.5 : 8.5;
      const gemGlow = ctx.createRadialGradient(midX, midY, 1, midX, midY, gemR * 2.1);
      gemGlow.addColorStop(0, "rgba(247, 120, 186, " + (0.68 * alphaScale).toFixed(3) + ")");
      gemGlow.addColorStop(1, "rgba(247, 120, 186, 0)");
      ctx.fillStyle = gemGlow;
      ctx.beginPath();
      ctx.arc(midX, midY, gemR * 2.1, 0, Math.PI * 2);
      ctx.fill();

      drawFourPointStar(midX, midY, gemR, gemR * 0.42);
      ctx.fillStyle = dimmed ? "rgba(247, 168, 208, 0.45)" : "#ffe3f2";
      ctx.fill();

      ctx.font = "700 9px ui-monospace, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#180b16";
      ctx.fillText(String(count), midX, midY + 0.5);
      ctx.restore();

      STATE.pairArcs.push({ pair, midX, midY, gemR: gemR + 4 });
    });

    // Fix 2 & 3: 11 Translucent Nebula Landmasses (ZERO opaque dark disks — Milky Way shines through!)
    STATE.landmassPts.forEach(p => {
      const hovered = STATE.hoveredId === p.lm.corpus_id || (STATE.hoveredDot && STATE.hoveredDot.corpus_id === p.lm.corpus_id);
      const col = p.lm.color || corpusColor(p.lm.corpus_id);
      const liftY = hovered ? -2.5 : 0;
      const py = p.y + liftY;

      ctx.save();
      ctx.globalCompositeOperation = "screen";
      p.lobes.forEach((lb, li) => {
        const lx = p.x + lb.ox;
        const ly = py + lb.oy;
        const lr = lb.lr * (hovered ? 1.12 : 1.0);
        const grad = ctx.createRadialGradient(lx, ly, lr * 0.06, lx, ly, lr);
        const peak = (li === 0 ? 0.24 : 0.16) * (hovered ? 1.45 : 1.0);
        grad.addColorStop(0, hexRgba(col, Math.min(0.42, peak)));
        grad.addColorStop(0.48, hexRgba(col, peak * 0.42));
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, py, p.r, 0, Math.PI * 2);
      ctx.lineWidth = hovered ? 1.6 : 0.85;
      ctx.strokeStyle = hexRgba(col, hovered ? 0.88 : 0.34);
      if (!hovered) ctx.setLineDash([2, 5]);
      ctx.stroke();
      ctx.restore();

      p.dots.forEach(dt => {
        const dx = p.x + dt.dx;
        const dy = py + dt.dy;
        const dotHovered = STATE.hoveredDot && STATE.hoveredDot.id === dt.id;
        const sz = dotHovered ? dt.sz * 1.45 : dt.sz;
        if (dt.halo || dotHovered) {
          const hg = ctx.createRadialGradient(dx, dy, 0.4, dx, dy, sz * 2.8);
          hg.addColorStop(0, dotHovered ? "rgba(255, 246, 223, 0.85)" : dt.glow);
          hg.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(dx, dy, sz * 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(dx, dy, sz, 0, Math.PI * 2);
        ctx.fillStyle = dotHovered ? "#fffdf5" : dt.fill;
        ctx.fill();
      });

      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.shadowColor = "rgba(4, 6, 12, 0.92)";
      ctx.shadowBlur = 8;
      ctx.font = hovered ? "700 17px 'Cormorant Garamond', Georgia, serif" : "600 15.5px 'Cormorant Garamond', Georgia, serif";
      ctx.fillStyle = hovered ? "#fffaf0" : "#f5eedf";
      ctx.fillText(p.lm.name, p.x, py + p.r + 18);

      ctx.shadowBlur = 4;
      ctx.font = "10px ui-monospace, Menlo, monospace";
      ctx.fillStyle = hovered ? "rgba(242, 213, 155, 0.92)" : "rgba(207, 197, 177, 0.68)";
      ctx.fillText(p.lm.subject_count + " subj · " + p.lm.claim_count + " claims", p.x, py + p.r + 32);
      ctx.restore();
    });

    // Fix 5: Cross-Corpus Web orbital constellation crown (NO dark circle, NEVER "0 claims")
    if (STATE.webConstellationPt) {
      const wp = STATE.webConstellationPt;
      const hovered = STATE.hoveredConstellation;
      ctx.save();

      ctx.beginPath();
      ctx.ellipse(wp.x, wp.y + 10, wp.rx, wp.ry, 0, Math.PI * 1.06, Math.PI * 1.94);
      ctx.strokeStyle = hovered ? "rgba(242, 213, 155, 0.78)" : "rgba(217, 184, 120, 0.34)";
      ctx.lineWidth = hovered ? 1.8 : 1.0;
      ctx.setLineDash([3, 6]);
      ctx.stroke();
      ctx.setLineDash([]);

      if (wp.stars.length > 1) {
        ctx.beginPath();
        wp.stars.forEach((st, idx) => {
          if (idx === 0) ctx.moveTo(st.x, st.y);
          else ctx.lineTo(st.x, st.y);
        });
        ctx.strokeStyle = hovered ? "rgba(247, 198, 224, 0.68)" : "rgba(217, 184, 120, 0.32)";
        ctx.lineWidth = 1.0;
        ctx.stroke();
      }

      wp.stars.forEach(st => {
        const sg = ctx.createRadialGradient(st.x, st.y, 0.5, st.x, st.y, hovered ? 11 : 8);
        sg.addColorStop(0, "rgba(242, 213, 155, 0.85)");
        sg.addColorStop(1, "rgba(242, 213, 155, 0)");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(st.x, st.y, hovered ? 11 : 8, 0, Math.PI * 2);
        ctx.fill();

        drawFourPointStar(st.x, st.y, hovered ? 4.4 : 3.4, 1.5);
        ctx.fillStyle = "#fff5dc";
        ctx.fill();
      });

      ctx.textAlign = "center";
      ctx.shadowColor = "rgba(4, 6, 12, 0.95)";
      ctx.shadowBlur = 8;
      ctx.font = "600 13px ui-monospace, Menlo, monospace";
      ctx.fillStyle = hovered ? "#fff6df" : "#e8cd92";
      ctx.fillText("✦ CROSS-CORPUS WEB ✦", wp.x, wp.y - 26);

      ctx.font = "10.5px ui-monospace, Menlo, monospace";
      ctx.fillStyle = hovered ? "#ffd3ea" : "rgba(207, 197, 177, 0.78)";
      ctx.fillText(
        wp.wc.subject_count + " cross-corpus subjects · " + wp.wc.graded_collisions + " graded collisions",
        wp.x,
        wp.y - 11
      );
      ctx.restore();
    }
  }

  function drawCluster() {
    const byId = {};
    STATE.clusterNodes.forEach(n => { byId[n.id] = n; });

    const col = corpusColor(STATE.activeCorpus);

    // Edges
    STATE.clusterEdges.forEach(e => {
      const a = byId[e.source_id], b = byId[e.target_id];
      if (!a || !b) return;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      if (e.is_collision) {
        ctx.strokeStyle = e.is_graded ? "rgba(247, 120, 186, 0.85)" : "rgba(247, 120, 186, 0.35)";
        ctx.lineWidth = e.is_graded ? 2.1 : 1.2;
        ctx.setLineDash([5, 4]);
      } else if (!e.is_graded) {
        ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
      } else {
        ctx.strokeStyle = "rgba(217, 184, 120, 0.42)";
        ctx.lineWidth = 1.3;
      }
      ctx.stroke();
      ctx.restore();
    });

    // Hovered / selected node: its connecting lines come to the top layer
    const hot = STATE.hoveredId || STATE.selectedId;
    if (hot) {
      STATE.clusterEdges.forEach(e => {
        if (e.source_id !== hot && e.target_id !== hot) return;
        const a = byId[e.source_id], b = byId[e.target_id];
        if (!a || !b) return;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = "rgba(255, 226, 160, 0.95)";
        ctx.lineWidth = 2.4 / Math.sqrt(STATE.scale);
        ctx.stroke();
        ctx.restore();
      });
    }

    // Collision membership lookup
    const colNodeIds = new Set();
    STATE.clusterEdges.forEach(e => {
      if (e.is_collision) { colNodeIds.add(e.source_id); colNodeIds.add(e.target_id); }
    });

    // Nodes (hovered node painted last so it sits on the top layer)
    const paintOrder = STATE.clusterNodes.slice().sort((a, b) =>
      ((a.id === STATE.hoveredId || a.id === STATE.selectedId) ? 1 : 0) - ((b.id === STATE.hoveredId || b.id === STATE.selectedId) ? 1 : 0));
    paintOrder.forEach(n => {
      const hovered = STATE.hoveredId === n.id;
      const selected = STATE.selectedId === n.id;
      const nCol = corpusColor(n.corpus_id || STATE.activeCorpus);
      const isRich = (n.child_count || 0) > 0 || (n.claim_count || 0) >= 5 || n.kind === "sub_corpus";
      const isCol = colNodeIds.has(n.id);

      // Rich mini-corpus halo
      if (isRich || selected || hovered) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + (selected ? 6 : 4), 0, Math.PI * 2);
        ctx.fillStyle = hexRgba(selected ? "#f2d59b" : nCol, selected ? 0.28 : 0.16);
        ctx.fill();
      }

      // Known gap dashed outer ring (honest emptiness)
      if ((n.gap_count || 0) > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(240, 136, 62, 0.72)";
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.restore();
      }

      // Collision glowing pink ring
      if (isCol) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 5, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(247, 120, 186, 0.85)";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Core node dot
      if (n.isGroup) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fillStyle = hexRgba(nCol, 0.16);
        ctx.fill();
        ctx.lineWidth = hovered ? 3 : 2;
        ctx.strokeStyle = hexRgba(nCol, hovered ? 1 : 0.8);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(n.x, n.y, Math.max(4, n.r - 7), 0, Math.PI * 2);
        ctx.strokeStyle = hexRgba(nCol, 0.45);
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
        // member preview dots inside the sub-cell
        const dots = Math.min(n.memberCount, 12);
        for (let i = 0; i < dots; i++) {
          const a = -Math.PI / 2 + (i / dots) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(n.x + Math.cos(a) * n.r * 0.66, n.y + Math.sin(a) * n.r * 0.66, Math.max(2.5, 4 / Math.sqrt(STATE.scale)), 0, Math.PI * 2);
          ctx.fillStyle = hexRgba(nCol, 0.85);
          ctx.fill();
        }
        ctx.font = "600 " + Math.round(Math.max(15, n.r * 0.5)) + "px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#fff4fb";
        ctx.fillText(String(n.memberCount), n.x, n.y + 1);
        ctx.textBaseline = "alphabetic";
        return;
      }
      // Core node dot
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fillStyle = n.isStub ? hexRgba(nCol, 0.36) : hexRgba(nCol, 0.90);
      ctx.fill();
      ctx.lineWidth = selected ? 2.2 : (n.contested ? 1.8 : 1.0);
      ctx.strokeStyle = selected ? "#fff6df" : (n.contested ? "#f0883e" : (n.isStub ? hexRgba(nCol, 0.7) : "rgba(255,255,255,0.45)"));
      ctx.stroke();

      // +N folded child badge
      if ((n.child_count || 0) > 0) {
        ctx.font = "bold 9px ui-monospace, Menlo, monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#04060c";
        ctx.fillText("+" + n.child_count, n.x, n.y + 3);
      }

    });
    drawClusterLabels(colNodeIds);
  }

  /* ---------- HARD ZERO-OVERLAP LABEL ENGINE (screen space) ---------- */
  const LABEL_PAD = 8;
  function labelLayer() {
    let layer = document.getElementById("cluster-labels");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "cluster-labels";
      layer.setAttribute("aria-hidden", "true");
      canvas.parentElement.appendChild(layer);
    }
    return layer;
  }
  function rectsOverlap(a, b, pad) {
    return !(a.x + a.w + pad <= b.x || b.x + b.w + pad <= a.x || a.y + a.h + pad <= b.y || b.y + b.h + pad <= a.y);
  }
  function rectHitsCircle(rc, c, pad) {
    const nx = Math.max(rc.x, Math.min(c.x, rc.x + rc.w));
    const ny = Math.max(rc.y, Math.min(c.y, rc.y + rc.h));
    return Math.hypot(c.x - nx, c.y - ny) < c.r + pad;
  }
  function drawClusterLabels(colNodeIds) {
    const layer = labelLayer();
    layer.innerHTML = "";
    STATE.clusterLabelRects = [];
    if (STATE.depth !== "cluster") { layer.hidden = true; return; }
    layer.hidden = false;
    const k = STATE.scale;
    const circles = STATE.clusterNodes.map(n => ({
      id: n.id,
      x: STATE.ox + n.x * k,
      y: STATE.oy + n.y * k,
      r: (n.r + 6) * k
    }));
    const prio = n => {
      if (n.id === STATE.hoveredId) return 0;
      if (n.id === STATE.selectedId) return 1;
      if (n.isGroup) return 2;
      if (colNodeIds && colNodeIds.has(n.id)) return 3;
      return 4;
    };
    const order = STATE.clusterNodes.slice().sort((a, b) => prio(a) - prio(b) || (b.degree || 0) - (a.degree || 0));
    const placed = [];
    const chrome = [];
    ["#cluster-bar", "#focus-bar", ".depth-bar", "#sky-hud", ".zoom-controls", "#stage-legend", "#cluster-pager"].forEach(sel => {
      const elm = document.querySelector(sel);
      if (!elm || elm.hidden || elm.offsetParent === null) return;
      const a = elm.getBoundingClientRect(), c = canvas.getBoundingClientRect();
      if (a.width && a.height) chrome.push({ x: a.left - c.left, y: a.top - c.top, w: a.width, h: a.height });
    });
    order.forEach(n => {
      const forced = n.id === STATE.hoveredId || n.id === STATE.selectedId;
      const full = String(n.isGroup ? n.name + " · " + n.memberCount : n.name);
      const text = forced ? full : (full.length > 22 ? full.slice(0, 21).trimEnd() + "…" : full);
      const elm = document.createElement("div");
      elm.className = "cl-label" + (forced ? " top" : "") + (n.isGroup ? " group" : "") + (n.isStub && !n.isGroup ? " stub" : "");
      elm.textContent = text;
      elm.dataset.node = n.id;
      elm.style.visibility = "hidden";
      layer.appendChild(elm);
      const w = elm.offsetWidth, h = elm.offsetHeight;
      const c = circles.find(q => q.id === n.id);
      const clampX = xx => Math.max(6, Math.min(STATE.w - w - 6, xx));
      const candidates = [
        { x: clampX(c.x - w / 2), y: c.y + c.r + 6 },
        { x: clampX(c.x - w / 2), y: c.y - c.r - 6 - h },
        { x: c.x + c.r + 8, y: c.y - h / 2 },
        { x: c.x - c.r - 8 - w, y: c.y - h / 2 },
      ];
      const nodeOnScreen = c.x + c.r > 0 && c.x - c.r < STATE.w && c.y + c.r > 0 && c.y - c.r < STATE.h;
      let chosen = null;
      for (const cand of candidates) {
        const rc = { x: cand.x, y: cand.y, w, h };
        const inside = rc.x >= 4 && rc.y >= 4 && rc.x + w <= STATE.w - 4 && rc.y + h <= STATE.h - 4;
        if ((!inside || !nodeOnScreen) && !forced) continue;
        const hitsLabel = placed.some(p => rectsOverlap(rc, p, LABEL_PAD));
        const hitsNode = circles.some(q => q.id !== n.id && rectHitsCircle(rc, q, 2));
        const hitsChrome = chrome.some(p => rectsOverlap(rc, p, 4));
        if (!hitsLabel && !hitsNode && (!hitsChrome || forced)) { chosen = rc; break; }
        if (forced && !chosen) chosen = rc;
      }
      if (!chosen) { layer.removeChild(elm); return; }
      elm.style.left = chosen.x + "px";
      elm.style.top = chosen.y + "px";
      elm.style.visibility = "visible";
      if (forced) layer.appendChild(elm);
      placed.push(chosen);
      STATE.clusterLabelRects.push(Object.assign({ id: n.id, text }, chosen));
    });
  }


  function screenToWorld(px, py) {
    return { x: (px - STATE.ox) / STATE.scale, y: (py - STATE.oy) / STATE.scale };
  }

  function hitTest(px, py) {
    const w = screenToWorld(px, py);
    if (STATE.depth === "landmass") {
      for (let i = STATE.pairArcs.length - 1; i >= 0; i--) {
        const pa = STATE.pairArcs[i];
        if (Math.hypot(w.x - pa.midX, w.y - pa.midY) <= pa.gemR + 4) {
          return { type: "pair", pair: pa.pair };
        }
      }
      for (let i = STATE.landmassPts.length - 1; i >= 0; i--) {
        const p = STATE.landmassPts[i];
        for (let j = p.dots.length - 1; j >= 0; j--) {
          const dt = p.dots[j];
          if (Math.hypot(w.x - (p.x + dt.dx), w.y - (p.y + dt.dy)) <= dt.sz + 4.5) {
            return { type: "preview_dot", dot: dt, lm: p.lm };
          }
        }
      }
      if (STATE.webConstellationPt) {
        const wp = STATE.webConstellationPt;
        if (Math.abs(w.x - wp.x) <= wp.rx + 10 && Math.abs(w.y - wp.y) <= wp.ry + 18) {
          return { type: "web_constellation", wc: wp.wc };
        }
      }
      for (let i = STATE.landmassPts.length - 1; i >= 0; i--) {
        const p = STATE.landmassPts[i];
        if (Math.hypot(w.x - p.x, w.y - p.y) <= p.r + 14) {
          return { type: "landmass", corpus_id: p.lm.corpus_id, lm: p.lm };
        }
      }
      return null;
    }
    for (let i = STATE.clusterNodes.length - 1; i >= 0; i--) {
      const n = STATE.clusterNodes[i];
      if (Math.hypot(w.x - n.x, w.y - n.y) <= (n.r || 8) + 6) return { type: "node", node: n };
    }
    return null;
  }

  function updateCanvasTooltip(hit, px, py) {
    const tip = $("#canvas-tooltip");
    if (!tip) return;
    if (!hit || STATE.depth !== "landmass") {
      tip.hidden = true;
      return;
    }
    let html = "";
    if (hit.type === "pair") {
      const p = hit.pair;
      html = '<div class="ct-title">' + esc(p.name_a) + ' ↔ ' + esc(p.name_b) + '</div>' +
        '<div class="ct-sub">' + p.graded_count + ' graded collision' + (p.graded_count === 1 ? '' : 's') + ' · click to inspect</div>' +
        (p.sample_edge ? '<div class="ct-arc-row">' + esc(p.sample_edge.source_name) + ' ↔ ' + esc(p.sample_edge.target_name) + '</div>' : '');
    } else if (hit.type === "preview_dot") {
      const d = hit.dot;
      html = '<div class="ct-title">' + esc(d.name) + '</div>' +
        '<div class="ct-sub">' + esc(hit.lm.name) + ' · ' + esc(d.grade) + ' · ' + d.claim_count + ' claims · ' + d.child_count + ' children</div>' +
        '<div class="ct-arc-row">Click to open subject card &amp; focus</div>';
    } else if (hit.type === "web_constellation") {
      const wc = hit.wc;
      const connected = (STATE.collisionPairs || []).filter(p => p.corpus_a === "web" || p.corpus_b === "web");
      html = '<div class="ct-title">Cross-Corpus Web</div>' +
        '<div class="ct-sub">' + wc.subject_count + ' cross-corpus subjects · ' + wc.graded_collisions + ' graded collisions</div>' +
        (connected.length ? '<div class="ct-arcs">' + connected.map(p => {
          const other = p.corpus_a === "web" ? p.name_b : p.name_a;
          return '<div class="ct-arc-row">Cross-Corpus Web ↔ ' + esc(other) + ' — ' + p.graded_count + ' graded collision' + (p.graded_count === 1 ? '' : 's') + '</div>';
        }).join("") + '</div>' : '');
    } else if (hit.type === "landmass") {
      const lm = hit.lm;
      const connected = (STATE.collisionPairs || []).filter(p => p.corpus_a === lm.corpus_id || p.corpus_b === lm.corpus_id);
      html = '<div class="ct-title">' + esc(lm.name) + '</div>' +
        '<div class="ct-sub">' + lm.subject_count + ' subjects · ' + lm.claim_count + ' claims · ' + lm.graded_count + ' graded</div>' +
        (connected.length ? '<div class="ct-arcs">' + connected.map(p => {
          const other = p.corpus_a === lm.corpus_id ? p.name_b : p.name_a;
          return '<div class="ct-arc-row">' + esc(lm.name) + ' ↔ ' + esc(other) + ' — ' + p.graded_count + ' graded collision' + (p.graded_count === 1 ? '' : 's') + '</div>';
        }).join("") + '</div>' : '<div class="ct-sub" style="margin-top:4px">Click to zoom into dense collision cluster</div>');
    }
    if (!html) { tip.hidden = true; return; }
    tip.innerHTML = html;
    tip.hidden = false;
    const left = Math.min(STATE.w - 312, Math.max(12, px + 16));
    const top = Math.min(STATE.h - 140, Math.max(12, py + 16));
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  function syncUrl(opts) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("subject");
      url.searchParams.delete("corpus");
      if (opts && opts.subject) {
        url.searchParams.set("subject", opts.subject);
      } else if (opts && opts.corpus) {
        url.searchParams.set("corpus", opts.corpus);
      }
      window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
    } catch (_) {}
  }

  function inferCorpusFromSubjectId(subjectId) {
    if (!subjectId) return null;
    const prefix = String(subjectId).split(":")[0];
    if (prefix === "halflife") return "half-life";
    if (STATE.landmasses.some(l => l.corpus_id === prefix)) return prefix;
    return null;
  }

  function enterClusterGroup(key) {
    STATE.clusterGroup = key || null;
    STATE.clusterPage = 0;
    STATE.hoveredId = null;
    layoutCleanCluster();
    fitView();
    updateHud();
    syncClusterNav();
  }

  function syncClusterNav() {
    const back = document.getElementById("btn-back-groups");
    if (back) {
      const groups = STATE.clusterGroupList;
      const g = groups && STATE.clusterGroup ? groups.find(x => x.key === STATE.clusterGroup) : null;
      back.hidden = !(STATE.depth === "cluster" && g);
      if (g) back.textContent = "← All groups";
    }
    let pager = document.getElementById("cluster-pager");
    if (!pager) {
      pager = document.createElement("div");
      pager.id = "cluster-pager";
      pager.innerHTML = '<button type="button" class="mini-btn" data-pg="-1">‹ Prev</button><span id="cluster-pager-text"></span><button type="button" class="mini-btn" data-pg="1">Next ›</button>';
      (document.getElementById("cluster-bar") || canvas.parentElement).appendChild(pager);
      pager.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-pg]");
        if (!b) return;
        STATE.clusterPage += Number(b.dataset.pg);
        layoutCleanCluster();
        fitView();
        syncClusterNav();
      });
    }
    const show = STATE.depth === "cluster" && (STATE.clusterPages || 1) > 1;
    pager.hidden = !show;
    if (show) {
      const groups = STATE.clusterGroupList;
      const g = groups && STATE.clusterGroup ? groups.find(x => x.key === STATE.clusterGroup) : null;
      pager.querySelector("#cluster-pager-text").textContent = (g ? g.label + " · " : "") + "Page " + (STATE.clusterPage + 1) + " / " + STATE.clusterPages;
      pager.querySelector('[data-pg="-1"]').disabled = STATE.clusterPage <= 0;
      pager.querySelector('[data-pg="1"]').disabled = STATE.clusterPage >= STATE.clusterPages - 1;
    }
  }

  /* ---------------- Depth Transitions ---------------- */
  async function enterLandmassDepth(skipUrlSync) {
    STATE.depth = "landmass";
    STATE.focusSubjectId = null;
    $("#tab-landmass").classList.add("active");
    $("#tab-landmass").setAttribute("aria-selected", "true");
    $("#tab-cluster").classList.remove("active");
    $("#tab-cluster").setAttribute("aria-selected", "false");
    $("#cluster-bar").hidden = true;
    $("#focus-bar").hidden = true;
    if (!STATE.heroDismissed) $("#hero-card").hidden = false;
    if (!skipUrlSync && !STATE.activeCard) syncUrl({});
    layoutLandmasses();
    fitView();
    updateHud();
    syncClusterNav();
    const ll = document.getElementById("cluster-labels");
    if (ll) ll.hidden = true;
  }

  async function enterClusterDepth(corpusId, focusSubjectId, skipUrlSync) {
    STATE.depth = "cluster";
    STATE.clusterGroup = null;
    STATE.clusterPage = 0;
    STATE.selectedId = null;
    STATE.activeCorpus = corpusId || STATE.activeCorpus || "music";
    STATE.focusSubjectId = focusSubjectId || null;
    $("#tab-landmass").classList.remove("active");
    $("#tab-landmass").setAttribute("aria-selected", "false");
    $("#tab-cluster").classList.add("active");
    $("#tab-cluster").setAttribute("aria-selected", "true");
    $("#cluster-bar").hidden = false;
    $("#hero-card").hidden = true;
    const tip = $("#canvas-tooltip");
    if (tip) tip.hidden = true;
    const sel = $("#corpus-select");
    if (sel && sel.value !== STATE.activeCorpus) sel.value = STATE.activeCorpus;

    const data = STATE.focusSubjectId
      ? await apiGetFocus(STATE.focusSubjectId, STATE.includeUngraded)
      : await apiGetCluster(STATE.activeCorpus, STATE.includeUngraded);

    STATE.clusterNodes = data.nodes || [];
    STATE.clusterEdges = data.edges || [];
    layoutDenseCircularCluster(STATE.clusterNodes, STATE.clusterEdges, Boolean(STATE.focusSubjectId));
    fitView();

    if (STATE.focusSubjectId) {
      const center = STATE.clusterNodes.find(n => n.id === STATE.focusSubjectId);
      $("#focus-label").textContent = center ? center.name : STATE.focusSubjectId;
      $("#focus-bar").hidden = false;
      if (!skipUrlSync) syncUrl({ subject: STATE.focusSubjectId });
    } else {
      $("#focus-bar").hidden = true;
      if (!skipUrlSync && !STATE.activeCard) syncUrl({ corpus: STATE.activeCorpus });
    }
    updateHud();
    syncClusterNav();
  }

  function updateHud() {
    const hud = $("#sky-hud");
    if (!hud) return;
    if (STATE.depth === "landmass") {
      const totSubj = STATE.landmasses.reduce((s, l) => s + (l.subject_count || 0), 0);
      const totClaims = STATE.landmasses.reduce((s, l) => s + (l.claim_count || 0), 0);
      const topicalN = STATE.topicalLandmasses.length || STATE.landmasses.length;
      hud.textContent = "OBSERVATORY · " + topicalN + " CORPORA + WEB · " + fmt(totSubj) + " SUBJECTS · " + fmt(totClaims) + " CLAIMS · " + STATE.discoveries.length + " GRADED COLLISIONS";
    } else {
      const lm = STATE.landmasses.find(l => l.corpus_id === STATE.activeCorpus);
      const groups = STATE.clusterGroupList;
      const g = groups && STATE.clusterGroup ? groups.find(x => x.key === STATE.clusterGroup) : null;
      if (groups && !STATE.clusterGroup) {
        hud.textContent = "CLUSTER · " + (lm ? lm.name.toUpperCase() : STATE.activeCorpus.toUpperCase()) + " · " + (STATE.clusterAllNodes || []).length + " NODES IN " + groups.length + " GROUPS · CLICK A GROUP TO OPEN";
      } else {
        hud.textContent = (STATE.focusSubjectId ? "FOCUS · " : "CLUSTER · ") + (lm ? lm.name.toUpperCase() : STATE.activeCorpus.toUpperCase()) + (g ? " › " + g.label.toUpperCase() : "") + " · " + STATE.clusterNodes.length + " SHOWN · " + STATE.clusterEdges.length + " EDGES";
      }
    }
  }

  /* ---------------- Subject Card (B2, B6, Fix 8 URL) ---------------- */
  async function openSubjectCard(subjectId, corpusHint) {
    try {
      const card = await apiGetSubject(subjectId, corpusHint || inferCorpusFromSubjectId(subjectId) || STATE.activeCorpus);
      STATE.activeCard = card;
      renderSubjectCard(card);
      $("#subject-card").hidden = false;
      if (window.innerWidth <= 760) $("#sheet-backdrop").hidden = false;
      syncUrl({ subject: card.id });
    } catch (err) {
      console.error("Failed to open subject card:", err);
    }
  }

  function closeSubjectCard() {
    STATE.activeCard = null;
    $("#subject-card").hidden = true;
    $("#sheet-backdrop").hidden = true;
    if (STATE.depth === "cluster") syncUrl({ corpus: STATE.activeCorpus });
    else syncUrl({});
  }

  function renderChildTree(children) {
    if (!children || !children.length) return "";
    return '<ul class="child-tree">' + children.map(ch => {
      const nested = ch.children && ch.children.length ? renderChildTree(ch.children) : "";
      return '<li>' +
        '<button type="button" class="child-btn" data-open-subject="' + esc(ch.id) + '">' +
        '<span><strong>' + esc(ch.name) + '</strong> <small style="color:var(--muted)">(' + esc(ch.original_kind || ch.kind) + ')</small></span>' +
        '<span class="gchip ' + gradeClass(ch.grade) + '">' + esc(gradeLabel(ch.grade)) + '</span>' +
        '</button>' + nested + '</li>';
    }).join("") + '</ul>';
  }

  function renderSubjectCard(c) {
    const cardEl = $("#subject-card");
    const chips = [
      '<span class="gchip ' + gradeClass(c.grade) + '">' + esc(gradeLabel(c.grade)) + '</span>',
      '<span class="gchip g-corpus">' + esc(c.corpus_id) + '</span>',
      '<span class="gchip g-corpus">' + esc(c.original_kind || c.kind) + '</span>'
    ];
    if (c.contested) chips.push('<span class="gchip g-contested">CONTESTED</span>');
    $("#sc-chips").innerHTML = chips.join("");
    $("#sc-name").textContent = c.name;
    $("#sc-id").textContent = c.id;

    const digBtn = $("#sc-dig-btn");
    const digStatus = $("#sc-dig-status");
    const isDigging = c.enrichment_state === "digging" || Boolean(c.active_dig);
    digBtn.disabled = false;
    digBtn.textContent = isDigging ? "Digging…" : "Dig further";
    if (isDigging) {
      digStatus.hidden = false;
      digStatus.className = "sc-dig-status";
      digStatus.textContent = "Dig queued / digging — swarm worker is gathering candidate claims through triage…";
    } else {
      digStatus.hidden = true;
    }

    const focusBtn = $("#sc-focus-btn");
    focusBtn.textContent = STATE.focusSubjectId === c.id ? "Exit focus" : "Focus neighborhood";

    const sections = [];

    // Summary
    sections.push('<div class="sc-section"><h3>Summary</h3><p class="sc-summary">' +
      esc(c.summary || "Stub subject — click Dig further to queue local swarm enrichment.") + '</p></div>');

    // Enrichment state & timestamps (B8 Time is a dimension)
    sections.push(
      '<div class="sc-meta-grid">' +
      '<div><span>Enrichment state</span><strong>' + esc(c.enrichment_state || "stub") + '</strong></div>' +
      '<div><span>Last enriched</span><strong>' + esc(fmtTime(c.last_enriched_at || c.updated_at)) + '</strong></div>' +
      '<div><span>Claims</span><strong>' + fmt((c.claims || []).length) + '</strong></div>' +
      '<div><span>Attention score</span><strong>' + esc(c.attention_score != null ? Number(c.attention_score).toFixed(1) : "1.0") + '</strong></div>' +
      '</div>'
    );

    // Contested positions (B2: never silently merged!)
    if (c.contested && c.contested_positions && c.contested_positions.length) {
      sections.push(
        '<div class="sc-section"><h3>Contested Positions (' + c.contested_positions.length + ')</h3>' +
        '<div class="contested-grid">' +
        c.contested_positions.map(p => (
          '<div class="contested-pos">' +
          '<div class="contested-pos-head"><strong>' + esc(p.position) + '</strong>' +
          '<span class="gchip ' + gradeClass(p.grade) + '">' + esc(gradeLabel(p.grade)) + '</span></div>' +
          '<p>' + esc(p.summary) + '</p>' +
          (p.source ? '<div class="prov-line">Source: ' + esc(p.source) + '</div>' : '') +
          '</div>'
        )).join("") + '</div></div>'
      );
    }

    // Nested child subjects (D1/D3 deep nesting)
    if (c.children && c.children.length) {
      sections.push(
        '<div class="sc-section"><h3>Nested Child Subjects (' + c.children.length + ')</h3>' +
        renderChildTree(c.children) + '</div>'
      );
    }

    // Known Gaps (each with "Dig into this gap" button — B6)
    if (c.known_gaps && c.known_gaps.length) {
      sections.push(
        '<div class="sc-section"><h3>Known Gaps (' + c.known_gaps.length + ')</h3>' +
        c.known_gaps.map(g => (
          '<div class="gap-item">' +
          '<p>' + esc(g.text || g) + '</p>' +
          '<button type="button" class="gap-dig-btn" data-dig-gap="' + esc(g.text || g) + '">Dig into this gap</button>' +
          '</div>'
        )).join("") + '</div>'
      );
    }

    // Graded Edges (In & Out — B5 provenance + grade timestamp)
    const allEdges = []
      .concat((c.edges_out || []).map(e => Object.assign({ _dir: "out" }, e)))
      .concat((c.edges_in || []).map(e => Object.assign({ _dir: "in" }, e)));
    if (allEdges.length) {
      sections.push(
        '<div class="sc-section"><h3>Typed Edges (' + allEdges.length + ')</h3>' +
        allEdges.map(e => {
          const otherId = e._dir === "out" ? e.target_id : e.source_id;
          const otherName = e._dir === "out" ? (e.target_name || otherId) : (e.source_name || otherId);
          const arrow = e._dir === "out" ? "→" : "←";
          return '<div class="edge-item">' +
            '<div class="edge-item-head">' +
            '<button type="button" class="edge-link" data-open-subject="' + esc(otherId) + '">' +
            esc(e.kind) + ' ' + arrow + ' ' + esc(otherName) + '</button>' +
            '<span class="gchip ' + gradeClass(e.grade) + '">' + esc(gradeLabel(e.grade)) + '</span>' +
            '</div>' +
            (e.rationale ? '<div style="font-size:12px;color:var(--ivory-dim)">' + esc(e.rationale) + '</div>' : '') +
            '<div class="prov-line">Graded: ' + esc(fmtTime(e.graded_at || e.created_at)) +
            (e.is_collision ? ' · CROSS-CORPUS COLLISION' : '') + '</div>' +
            '</div>';
        }).join("") + '</div>'
      );
    }

    // Claims touching this node (windowed + grade chips + 1-click source provenance)
    const claims = c.claims || [];
    if (claims.length) {
      const slice = claims.slice(0, STATE.activeCardClaimsShown);
      sections.push(
        '<div class="sc-section"><h3>Claims (' + fmt(claims.length) + ')</h3>' +
        slice.map(cl => {
          const src = (cl.sources && cl.sources[0]) || null;
          const srcHtml = src && src.url
            ? '<a href="' + esc(src.url) + '" target="_blank" rel="noopener noreferrer">' + esc(src.label || src.url) + ' ↗</a>'
            : esc((src && src.label) || (cl.provenance && cl.provenance.store) || "corpus store");
          return '<div class="claim-item">' +
            '<div class="claim-item-head">' +
            '<span class="gchip ' + gradeClass(cl.grade) + '">' + esc(gradeLabel(cl.grade)) + '</span>' +
            '<span class="prov-line">' + esc(fmtTime(cl.created_at || cl.updated_at)) + '</span>' +
            '</div>' +
            '<div style="font-size:12.5px;color:var(--ivory)">' + esc(cl.statement) + '</div>' +
            (cl.evidence && cl.evidence !== cl.statement ? '<div style="font-size:11.5px;color:var(--ivory-dim)">' + esc(cl.evidence.slice(0, 220)) + '</div>' : '') +
            '<div class="prov-line">Source: ' + srcHtml + '</div>' +
            '</div>';
        }).join("") +
        (claims.length > slice.length
          ? '<button type="button" class="mini-btn" id="btn-more-claims">Show more claims (' + (claims.length - slice.length) + ' remaining)</button>'
          : '') +
        '</div>'
      );
    }

    // Sources & Provenance (B5)
    if (c.sources && c.sources.length) {
      sections.push(
        '<div class="sc-section"><h3>Provenance &amp; Sources (' + c.sources.length + ')</h3>' +
        c.sources.map(s => (
          '<div class="source-item">' +
          (s.url
            ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.label || s.url) + ' ↗</a>'
            : '<strong>' + esc(s.label || s.store || "Source") + '</strong>') +
          '<div class="prov-line">' + esc([s.store, s.table ? (s.table + "#" + s.rowid) : "", s.date].filter(Boolean).join(" · ")) + '</div>' +
          '</div>'
        )).join("") + '</div>'
      );
    }

    // Recent Changes (B8 Time is a dimension)
    if (c.recent_changes && c.recent_changes.length) {
      sections.push(
        '<div class="sc-section"><h3>Recent Changes</h3>' +
        c.recent_changes.slice(0, 5).map(rc => (
          '<div class="source-item">' +
          '<div class="edge-item-head"><strong>' + esc(rc.title) + '</strong><span class="prov-line">' + esc(fmtTime(rc.ts)) + '</span></div>' +
          '<div style="font-size:11.5px;color:var(--ivory-dim)">' + esc(rc.detail) + '</div>' +
          '</div>'
        )).join("") + '</div>'
      );
    }

    $("#sc-body").innerHTML = sections.join("");
    cardEl.hidden = false;
    $("#sheet-backdrop").hidden = window.innerWidth > 768;

    // Bind dynamic clicks inside card
    $$("[data-open-subject]", cardEl).forEach(btn => {
      btn.addEventListener("click", () => openSubjectCard(btn.getAttribute("data-open-subject")));
    });
    $$("[data-dig-gap]", cardEl).forEach(btn => {
      btn.addEventListener("click", () => triggerDig(c.id, btn.getAttribute("data-dig-gap")));
    });
    const moreBtn = $("#btn-more-claims", cardEl);
    if (moreBtn) {
      moreBtn.addEventListener("click", () => {
        STATE.activeCardClaimsShown += 30;
        renderSubjectCard(STATE.activeCard);
      });
    }
  }

  async function triggerDig(subjectId, gapText) {
    const statusBox = $("#sc-dig-status");
    const digBtn = $("#sc-dig-btn");
    statusBox.hidden = false;
    statusBox.className = "sc-dig-status";

    if (!STATE.live) {
      statusBox.innerHTML = 'Live swarm writes require the Bee API. <button type="button" class="edge-link" id="open-api-from-dig">Connect Live API →</button>';
      const b = $("#open-api-from-dig");
      if (b) b.addEventListener("click", openApiModal);
      return;
    }

    digBtn.disabled = true;
    digBtn.textContent = "Digging…";
    statusBox.textContent = "Filing dig into intake queue…";
    try {
      const res = await fetchJson(STATE.apiBase + "/dig", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(gapText ? { subject_id: subjectId, gap: gapText } : { subject_id: subjectId })
      });
      statusBox.textContent = "Dig queued / digging (" + res.job_id + ")" + (gapText ? " for gap: " + gapText : "") + " — waiting for swarm worker…";
      await refreshStream();
      pollJob(res.job_id, async (job) => {
        digBtn.disabled = false;
        digBtn.textContent = "Dig further";
        statusBox.className = "sc-dig-status done";
        if (job.status === "no_new_findings") {
          statusBox.textContent = "Dig complete: no new candidate claims found (" + (job.result_summary || "honest empty return") + ").";
        } else {
          statusBox.textContent = "Dig complete: +" + (job.candidates_added || 0) + " CANDIDATE — UNGRADED claim(s) returned. " + (job.result_summary || "");
        }
        await refreshStream();
        if (STATE.activeCard && STATE.activeCard.id === subjectId) {
          const updated = await apiGetSubject(subjectId);
          STATE.activeCard = updated;
          renderSubjectCard(updated);
          // Re-show completion banner after re-render
          const sb = $("#sc-dig-status");
          sb.hidden = false;
          sb.className = "sc-dig-status done";
          sb.textContent = "Dig complete: +" + (job.candidates_added || 0) + " CANDIDATE — UNGRADED claim(s) added via triage.";
        }
      });
    } catch (err) {
      digBtn.disabled = false;
      digBtn.textContent = "Dig further";
      statusBox.textContent = "Dig request failed: " + err.message;
    }
  }

  function pollJob(jobId, onComplete) {
    let attempts = 0;
    const tick = async () => {
      attempts++;
      try {
        const job = await fetchJson(STATE.apiBase + "/jobs/" + encodeURIComponent(jobId));
        if (job.status !== "queued" && job.status !== "running") {
          onComplete(job);
          return;
        }
      } catch (_) {}
      if (attempts < 30) setTimeout(tick, 1500);
    };
    setTimeout(tick, 1200);
  }

  /* ---------------- Living Activity Stream & Banners (B3) ---------------- */
  async function refreshStream() {
    try {
      const data = await apiGetStream(STATE.streamCat);
      STATE.streamData = data;
      STATE.streamRenderedCount = 40;
      renderBanners(data.banners || []);
      renderStreamList();
      const badge = $("#stream-badge");
      if (badge) badge.textContent = String((data.events || []).length);
    } catch (err) {
      console.error("Stream load error:", err);
    }
  }

  function renderBanners(banners) {
    const strip = $("#discovery-banners");
    if (!strip) return;
    if (!banners.length) { strip.hidden = true; return; }
    strip.hidden = false;
    strip.innerHTML = banners.map(b => {
      const isPromo = b.category === "promotions";
      return '<button type="button" class="banner-pill ' + (isPromo ? "promotion" : "discovery") + '" data-banner-subject="' + esc(b.subject_id || "") + '">' +
        '<span class="banner-tag">' + (isPromo ? "Promotion" : "Graded Discovery") + '</span>' +
        '<span>' + esc(b.title) + '</span>' +
        '<span class="gchip ' + gradeClass(b.grade) + '">' + esc(gradeLabel(b.grade)) + '</span>' +
        (b.is_seeded ? '<span class="seeded-tag">Seeded from real data</span>' : '') +
        '</button>';
    }).join("");
    $$("[data-banner-subject]", strip).forEach(btn => {
      btn.addEventListener("click", () => {
        const sid = btn.getAttribute("data-banner-subject");
        if (sid) openSubjectCard(sid);
      });
    });
  }

  function renderStreamList() {
    const listEl = $("#stream-list");
    if (!listEl) return;
    const evs = (STATE.streamData && STATE.streamData.events) || [];
    if (!evs.length) {
      listEl.innerHTML = '<div class="muted-text" style="padding:12px">No events in this filter yet.</div>';
      return;
    }
    const slice = evs.slice(0, STATE.streamRenderedCount);
    listEl.innerHTML = slice.map(ev => (
      '<article class="ev-card cat-' + esc(ev.category) + '">' +
      '<div class="ev-head">' +
      '<span class="ev-cat">' + esc(ev.category) + '</span>' +
      '<span class="gchip ' + gradeClass(ev.grade) + '">' + esc(gradeLabel(ev.grade)) + '</span>' +
      (ev.is_seeded ? '<span class="seeded-tag">Seeded</span>' : '') +
      '<span class="ev-ts">' + esc(fmtTime(ev.ts)) + '</span>' +
      '</div>' +
      '<div class="ev-title">' + esc(ev.title) + '</div>' +
      '<div class="ev-detail">' + esc(ev.detail) + '</div>' +
      (ev.subject_id ? '<button type="button" class="ev-open-btn" data-stream-subject="' + esc(ev.subject_id) + '">Inspect subject →</button>' : '') +
      '</article>'
    )).join("") + (evs.length > slice.length
      ? '<button type="button" class="mini-btn" id="btn-stream-more" style="margin-top:4px">Load older events (' + (evs.length - slice.length) + ')</button>'
      : '');

    $$("[data-stream-subject]", listEl).forEach(b => {
      b.addEventListener("click", () => openSubjectCard(b.getAttribute("data-stream-subject")));
    });
    const more = $("#btn-stream-more", listEl);
    if (more) {
      more.addEventListener("click", () => {
        STATE.streamRenderedCount += 40;
        renderStreamList();
      });
    }
  }

  /* ---------------- Search (Subjects + Claims + Sources) + Add to the Graph (B4 / B7) ---------------- */
  let searchDebounce = null;
  const searchInput = $("#doctrine-search");
  const searchResults = $("#search-results");

  async function runSearch(q) {
    const term = (q || "").trim();
    if (!term) { searchResults.hidden = true; searchResults.innerHTML = ""; return; }
    try {
      const res = await apiSearch(term);
      renderSearchResults(term, res);
    } catch (err) {
      searchResults.hidden = false;
      searchResults.innerHTML = '<div class="sr-miss"><p>Search error: ' + esc(err.message) + '</p></div>';
    }
  }

  function renderSearchResults(term, res) {
    const parts = [];

    // Near-miss "Did you mean..." BEFORE any add flow (B4)
    if (res.did_you_mean && res.did_you_mean.length) {
      parts.push('<div class="sr-didyoumean"><div class="sr-group-title" style="padding:0 0 4px;margin:0">Did you mean… (dedupe check)</div>' +
        res.did_you_mean.map(s => (
          '<button type="button" class="sr-item" data-sr-subject="' + esc(s.id) + '" data-sr-corpus="' + esc(s.corpus_id || "") + '">' +
          '<div class="sr-item-top"><span class="sr-item-name">' + esc(s.name) + '</span>' +
          '<span class="gchip ' + gradeClass(s.grade) + '">' + esc(gradeLabel(s.grade)) + '</span></div>' +
          '<div class="sr-item-sub">' + esc(s.corpus_id) + ' · ' + esc(s.summary || "Open existing subject") + '</div>' +
          '</button>'
        )).join("") + '</div>');
    }

    if (res.subjects && res.subjects.length) {
      parts.push('<div class="sr-group-title">Subjects (' + res.subjects.length + ')</div>' +
        res.subjects.map(s => (
          '<button type="button" class="sr-item" data-sr-subject="' + esc(s.id) + '" data-sr-corpus="' + esc(s.corpus_id || "") + '">' +
          '<div class="sr-item-top"><span class="sr-item-name">' + esc(s.name) + '</span>' +
          '<span class="gchip ' + gradeClass(s.grade) + '">' + esc(gradeLabel(s.grade)) + '</span></div>' +
          '<div class="sr-item-sub">' + esc(s.corpus_id) + (s.summary ? ' · ' + esc(s.summary) : '') + '</div>' +
          '</button>'
        )).join(""));
    }

    if (res.claims && res.claims.length) {
      parts.push('<div class="sr-group-title">Claims (' + res.claims.length + ')</div>' +
        res.claims.map(c => (
          '<button type="button" class="sr-item" data-sr-subject="' + esc(c.subject_id || c.parent_id || "") + '" data-sr-corpus="' + esc(c.corpus_id || "") + '">' +
          '<div class="sr-item-top"><span class="sr-item-name">' + esc(c.subject_name || c.corpus_id || "Claim") + '</span>' +
          '<span class="gchip ' + gradeClass(c.grade) + '">' + esc(gradeLabel(c.grade)) + '</span></div>' +
          '<div class="sr-item-sub">' + esc(c.statement) + '</div>' +
          '</button>'
        )).join(""));
    }

    if (res.sources && res.sources.length) {
      parts.push('<div class="sr-group-title">Sources &amp; Provenance (' + res.sources.length + ')</div>' +
        res.sources.map(s => (
          '<button type="button" class="sr-item" data-sr-subject="' + esc(s.subject_id || "") + '" data-sr-corpus="' + esc(s.corpus_id || "") + '">' +
          '<div class="sr-item-top"><span class="sr-item-name">' + esc(s.label || s.store || s.url) + '</span>' +
          '<span class="gchip g-corpus">' + esc(s.corpus_id || "source") + '</span></div>' +
          '<div class="sr-item-sub">' + esc(s.subject_name || s.url || "") + '</div>' +
          '</button>'
        )).join(""));
    }

    // B7: Search-miss -> Add this to the graph (also offered if no exact subject match)
    const exactMatch = (res.subjects || []).some(s => normalizeText(s.name) === normalizeText(term));
    if (res.total_matches === 0 || !exactMatch) {
      parts.push(
        '<div class="sr-miss">' +
        '<p>' + (res.total_matches === 0
          ? 'No direct match for “' + esc(term) + '”.'
          : 'Not seeing the exact subject you meant?') + ' File it into intake — triage dedupes first and routes new research.</p>' +
        '<button type="button" class="btn-gold" id="btn-add-to-graph" data-term="' + esc(term) + '">Add “' + esc(term) + '” to the graph</button>' +
        '<div id="sr-add-feedback"></div>' +
        '</div>'
      );
    }

    searchResults.innerHTML = parts.join("");
    searchResults.hidden = false;

    $$("[data-sr-subject]", searchResults).forEach(btn => {
      btn.addEventListener("click", async () => {
        const sid = btn.getAttribute("data-sr-subject");
        const cid = btn.getAttribute("data-sr-corpus");
        searchResults.hidden = true;
        if (cid && STATE.depth === "landmass") {
          await enterClusterDepth(cid);
        }
        if (sid) openSubjectCard(sid, cid);
      });
    });

    const addBtn = $("#btn-add-to-graph", searchResults);
    if (addBtn) {
      addBtn.addEventListener("click", () => submitAddToGraph(addBtn.getAttribute("data-term")));
    }
  }

  async function submitAddToGraph(term) {
    const fb = $("#sr-add-feedback");
    const btn = $("#btn-add-to-graph");
    if (!fb) return;

    if (!STATE.live) {
      fb.innerHTML = '<div class="sr-add-result">Snapshot mode is read-only. Connect the live Bee API to queue intake seeds. <button type="button" class="edge-link" id="open-api-from-add">Connect Live API →</button></div>';
      const b = $("#open-api-from-add");
      if (b) b.addEventListener("click", openApiModal);
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = "Routing through triage…"; }
    try {
      const res = await fetchJson(STATE.apiBase + "/add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ term })
      });
      await refreshStream();
      if (res.status === "already_here" && res.existing_subject) {
        const ex = res.existing_subject;
        fb.innerHTML = '<div class="sr-add-result dedupe">' +
          '<strong>Already here as ' + esc(ex.name) + '</strong> (dedupe caught via <code>' + esc(res.matched_via || "alias") + '</code> — zero duplicate created). ' +
          '<button type="button" class="edge-link" id="btn-open-deduped">Open ' + esc(ex.name) + ' →</button>' +
          '</div>';
        const ob = $("#btn-open-deduped");
        if (ob) ob.addEventListener("click", () => { searchResults.hidden = true; openSubjectCard(ex.id, ex.corpus_id); });
      } else {
        fb.innerHTML = '<div class="sr-add-result">' +
          '<strong>Queued for research</strong> (<code>' + esc(res.job_id) + '</code>) · Triage route: <strong>' + esc(res.route) + '</strong> → <strong>' + esc(res.target_corpus || "web") + '</strong>. ' +
          '<span id="add-job-live-state">Swarm worker running…</span>' +
          '</div>';
        pollJob(res.job_id, async (job) => {
          const st = $("#add-job-live-state");
          if (st) st.textContent = "Done: " + (job.result_summary || ("+" + (job.candidates_added || 0) + " candidate claims staged."));
          await refreshStream();
        });
      }
    } catch (err) {
      fb.innerHTML = '<div class="sr-add-result">Intake error: ' + esc(err.message) + '</div>';
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Add “" + term + "” to the graph"; }
    }
  }

  /* ---------------- Local Ops / Drift Audit Modal (B8 / D8) ---------------- */
  /* ---------------- Fix 6: Since You Were Last Here ---------------- */
  function initSinceLastVisit() {
    if (STATE.visitRecorded) return;
    try {
      STATE.prevVisitIso = localStorage.getItem("cw_last_visit");
      localStorage.setItem("cw_last_visit", new Date().toISOString());
    } catch (_) {
      STATE.prevVisitIso = null;
    }
    STATE.visitRecorded = true;
  }

  function renderSinceStrip() {
    const strip = $("#since-strip");
    if (!strip) return;
    const kicker = $("#since-kicker");
    const summaryEl = $("#since-summary");
    const chipsEl = $("#since-chips");

    const isFirstVisit = !STATE.prevVisitIso;
    const nowMs = Date.now();
    const cutoffMs = isFirstVisit ? (nowMs - 7 * 24 * 3600 * 1000) : Date.parse(STATE.prevVisitIso);
    const streamEvents = (STATE.streamData && STATE.streamData.events) || [];

    const events = streamEvents.filter(ev => {
      const t = Date.parse(ev.ts || ev.created_at || "");
      return Number.isFinite(t) && t >= cutoffMs;
    });

    const newDiscoveries = (STATE.discoveries || []).filter(d => {
      const t = Date.parse(d.created_at || "");
      return Number.isFinite(t) && t >= cutoffMs;
    });

    let newSubjects = 0, completedDigs = 0, promotions = 0;
    const chips = [];
    const seenIds = new Set();

    newDiscoveries.forEach(d => {
      if (chips.length < 6 && !seenIds.has(d.source_id)) {
        seenIds.add(d.source_id);
        const targetCorp = d.source_corpus === "web" ? d.target_corpus : d.source_corpus;
        const targetSubj = d.source_corpus === "web" ? d.target_id : d.source_id;
        chips.push({
          label: "✦ " + (d.source_name || d.source_id) + " ↔ " + (d.target_name || d.target_id),
          subjectId: targetSubj,
          corpusId: targetCorp,
          cls: "disc",
        });
      }
    });

    events.forEach(ev => {
      const cat = ev.category || "";
      const et = ev.event_type || "";
      if (cat === "intake" || et.includes("add") || et.includes("new")) newSubjects++;
      else if (cat === "enrichment" || et.includes("dig")) completedDigs++;
      else if (cat === "promotions" || et.includes("promot")) promotions++;

      if (ev.subject_id && chips.length < 6 && !seenIds.has(ev.subject_id)) {
        seenIds.add(ev.subject_id);
        chips.push({
          label: (ev.title || ev.subject_id).slice(0, 34),
          subjectId: ev.subject_id,
          corpusId: ev.corpus_id || inferCorpusFromSubjectId(ev.subject_id),
          cls: cat === "promotions" ? "promo" : (cat === "discoveries" ? "disc" : ""),
        });
      }
    });

    const parts = [];
    if (newDiscoveries.length) parts.push(newDiscoveries.length + " graded discoveries");
    if (newSubjects) parts.push(newSubjects + " new subjects");
    if (completedDigs) parts.push(completedDigs + " completed digs");
    if (promotions) parts.push(promotions + " promotions");

    if (isFirstVisit) {
      kicker.textContent = "FIRST VISIT · LAST 7 DAYS";
      summaryEl.textContent = parts.length
        ? "First visit — showing the last 7 days: " + parts.join(" · ") + "."
        : "First visit — showing the last 7 days of Observatory activity.";
    } else {
      kicker.textContent = "SINCE YOUR LAST VISIT";
      const prevLabel = fmtTime(STATE.prevVisitIso);
      summaryEl.textContent = parts.length
        ? "Since your last visit (" + prevLabel + "): " + parts.join(" · ") + "."
        : "Quiet since your last visit (" + prevLabel + ") — nothing new yet.";
    }

    chipsEl.innerHTML = chips.map(c =>
      '<button type="button" class="since-chip ' + c.cls + '" data-sid="' + esc(c.subjectId) + '" data-cid="' + esc(c.corpusId || "") + '">' + esc(c.label) + '</button>'
    ).join("");

    chipsEl.querySelectorAll(".since-chip").forEach(btn => {
      btn.addEventListener("click", async () => {
        const sid = btn.getAttribute("data-sid");
        const cid = btn.getAttribute("data-cid") || inferCorpusFromSubjectId(sid) || "music";
        await enterClusterDepth(cid, sid);
        await openSubjectCard(sid, cid);
      });
    });

    strip.hidden = false;
  }

  /* ---------------- Fix 7: Permanent Discoveries Rail ---------------- */
  function renderDiscoveriesRail(filterPair) {
    const list = $("#discoveries-list");
    const badge = $("#discoveries-badge");
    const items = STATE.discoveries || [];
    if (badge) badge.textContent = String(items.length);
    if (!list) return;

    const shown = filterPair
      ? items.filter(d => {
          const pk = [d.source_corpus, d.target_corpus].sort().join("|");
          const fk = [filterPair.corpus_a, filterPair.corpus_b].sort().join("|");
          return pk === fk;
        })
      : items;

    if (!shown.length) {
      list.innerHTML = '<p class="muted-text" style="padding:12px">No graded cross-corpus collisions recorded yet.</p>';
      return;
    }

    list.innerHTML = (filterPair ? '<button type="button" class="mini-btn" id="btn-disc-show-all" style="margin-bottom:6px">← Show all ' + items.length + ' discoveries</button>' : '') +
      shown.map(d => {
        const focusCorpus = d.source_corpus === "web" ? d.target_corpus : d.source_corpus;
        const focusSubject = d.source_corpus === "web" ? d.target_id : d.source_id;
        return '<article class="disc-card">' +
          '<div class="disc-head">' +
            '<span class="disc-kind">' + esc(d.kind || "collision") + '</span>' +
            '<span class="gchip ' + gradeClass(d.grade) + '">' + esc(gradeLabel(d.grade)) + '</span>' +
          '</div>' +
          '<div class="disc-pair">' +
            '<span>' + esc(d.source_name || d.source_id) + '</span>' +
            '<span class="disc-arrow">↔</span>' +
            '<span>' + esc(d.target_name || d.target_id) + '</span>' +
          '</div>' +
          '<div class="disc-corpora">' + esc(d.source_corpus_name || d.source_corpus) + ' ↔ ' + esc(d.target_corpus_name || d.target_corpus) + '</div>' +
          '<p class="disc-rationale">' + esc(d.rationale || "Graded cross-corpus collision.") + '</p>' +
          '<div class="disc-actions">' +
            '<span class="disc-corpora">' + esc(fmtTime(d.created_at)) + '</span>' +
            '<button type="button" class="disc-focus-btn" data-sid="' + esc(focusSubject) + '" data-cid="' + esc(focusCorpus) + '">Focus pair in graph →</button>' +
          '</div>' +
        '</article>';
      }).join("");

    const allBtn = $("#btn-disc-show-all");
    if (allBtn) allBtn.addEventListener("click", () => renderDiscoveriesRail(null));

    list.querySelectorAll(".disc-focus-btn").forEach(btn => {
      btn.addEventListener("click", async () => {
        const sid = btn.getAttribute("data-sid");
        const cid = btn.getAttribute("data-cid") || "music";
        await enterClusterDepth(cid, sid);
        await openSubjectCard(sid, cid);
      });
    });
  }

  /* ---------------- Fix 9: Drift Collector Modal (No Verdict Language) ---------------- */
  async function openOpsModal() {
    const modal = $("#ops-modal");
    const body = $("#ops-body");
    modal.hidden = false;
    body.innerHTML = '<p class="muted-text">Loading latest D8 drift collector telemetry from Bee…</p>';
    try {
      const data = await fetchJson(STATE.apiBase + "/ops");
      const s = data.summary || {};
      const f = data.findings || {};
      body.innerHTML =
        '<div class="collector-note"><strong>One audit, two instruments (D8):</strong> ' +
          esc(data.collector_note || "Bee drift collector telemetry feeding Prowler's daily drift audit (audit of record). No drift verdict is issued here.") +
        '</div>' +
        '<div class="ops-kpis">' +
          '<div class="kpi"><span class="kpi-n">' + fmt(s.duplicate_candidates_count) + '</span><span class="kpi-l">Duplicate candidates</span></div>' +
          '<div class="kpi"><span class="kpi-n">' + fmt(s.same_corpus_duplicates) + '</span><span class="kpi-l">Same-corpus dupes</span></div>' +
          '<div class="kpi"><span class="kpi-n">' + fmt(s.ungraded_edge_backlog) + '</span><span class="kpi-l">Ungraded edge backlog</span></div>' +
          '<div class="kpi"><span class="kpi-n">' + fmt(s.superseded_nodes) + '</span><span class="kpi-l">Superseded (Conf dupes)</span></div>' +
          '<div class="kpi"><span class="kpi-n">' + fmt(s.promotion_candidates_count) + '</span><span class="kpi-l">Promotion queue</span></div>' +
          '<div class="kpi"><span class="kpi-n">' + fmt(s.source_rot_count) + '</span><span class="kpi-l">Source rot claims</span></div>' +
        '</div>' +
        '<p class="muted-text">Collector run #' + data.run_id + ' · ' + esc(fmtTime(data.ts)) + ' · Instrument: <code>' + esc(data.instrument || "drift_collector") + '</code> · Audit of record: <strong>' + esc(data.audit_of_record || "Prowler daily drift audit") + '</strong> · Graded material mutated: <strong>' + String(Boolean(s.graded_material_mutated)) + '</strong>.</p>' +
        '<div class="sc-section"><h3>Duplicate Candidates (Merge-Ready IDs)</h3>' +
        ((f.duplicate_candidates || []).slice(0, 12).map(d => (
          '<div class="claim-box"><div class="claim-stmt">' + esc(d.a_name) + ' ↔ ' + esc(d.b_name) + ' (' + esc(d.reason) + ')</div>' +
          '<div class="prov-line">' + esc(d.a_id) + ' · ' + esc(d.b_id) + '</div></div>'
        )).join("") || '<p class="muted-text">None detected.</p>') + '</div>' +
        '<div class="sc-section"><h3>Ungraded Edge Backlog</h3>' +
        ((f.ungraded_edges || []).slice(0, 12).map(u => (
          '<div class="claim-box"><div class="claim-stmt">' + esc(u.source_id) + ' → ' + esc(u.target_id) + '</div>' +
          '<div class="prov-line">' + esc(u.kind) + ' · ' + esc(u.rationale || "") + '</div></div>'
        )).join("") || '<p class="muted-text">Empty backlog.</p>') + '</div>';
    } catch (err) {
      body.innerHTML = '<p class="muted-text">Drift collector unavailable: ' + esc(err.message) + '</p>';
    }
  }

  function openApiModal() {
    const modal = $("#api-modal");
    $("#api-modal-status").textContent = STATE.live
      ? "Currently connected to live Bee API: " + STATE.apiBase
      : "Currently running in read-only Static Snapshot mode. Enter your Tailscale or Cloudflare Tunnel API URL (e.g. https://api.corpusweb.org/api/corpus-web) to enable live Dig further & Add to the graph.";
    $("#api-url-input").value = STATE.apiBase || "https://api.corpusweb.org/api/corpus-web";
    modal.hidden = false;
  }

  function renderFooterStats() {
    const el = $("#footer-stats");
    if (!el || !STATE.health) return;
    const c = STATE.health.counts || {};
    const d = STATE.health.confessionals_dedupe || {};
    el.innerHTML =
      '<strong>' + fmt(c.corpora) + '</strong> topical corpora · <strong>' + fmt(c.subjects) + '</strong> subjects · <strong>' + fmt(c.claims) + '</strong> active claims · <strong>' + fmt(c.edges_collisions) + '</strong> cross-corpus collisions. ' +
      'The Confessionals corpus is retired: <strong>' + fmt(d.total_confessionals_episodes_in_snapshot) + '</strong> episodes scanned from read-only <code>conf.db</code>, <strong>' + fmt(d.total_duplicates_superseded) + '</strong> duplicates superseded (<strong>' + fmt(d.reloaded_episodes_caught) + '</strong> Reloaded + <strong>' + fmt(d.other_duplicate_episodes_caught) + '</strong> exact repeats), and <strong>' + fmt(d.unique_episodes_routed) + '</strong> unique accounts routed into topical corpora at <code>CANDIDATE — UNGRADED</code>.';
  }

  /* ---------------- Pointer, Wheel & Touch Interactions ---------------- */
  function bindCanvasEvents() {
    let drag = null, moved = false;
    const activePointers = new Map();
    let pinchStartDist = 0, pinchStartScale = 1;

    canvas.addEventListener("pointerdown", (ev) => {
      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      canvas.setPointerCapture(ev.pointerId);
      if (activePointers.size === 1) {
        drag = { x: ev.clientX, y: ev.clientY, ox: STATE.ox, oy: STATE.oy };
        moved = false;
        canvas.classList.add("dragging");
      } else if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        pinchStartScale = STATE.scale;
        drag = null;
      }
    });

    canvas.addEventListener("pointermove", (ev) => {
      if (activePointers.has(ev.pointerId)) {
        activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      }
      if (activePointers.size === 2 && pinchStartDist > 10) {
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        applyZoomFactor((pinchStartScale * (dist / pinchStartDist)) / STATE.scale, STATE.w / 2, STATE.h / 2);
        return;
      }
      if (drag) {
        const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        STATE.ox = drag.ox + dx;
        STATE.oy = drag.oy + dy;
        draw();
        return;
      }
      const r = canvas.getBoundingClientRect();
      const px = ev.clientX - r.left, py = ev.clientY - r.top;
      const hit = hitTest(px, py);
      const hid = hit
        ? (hit.type === "landmass" ? hit.corpus_id
          : hit.type === "preview_dot" ? hit.lm.corpus_id
          : hit.type === "web_constellation" ? "web"
          : hit.type === "pair" ? (hit.pair.corpus_a + "|" + hit.pair.corpus_b)
          : hit.node.id)
        : null;
      const nextDot = hit && hit.type === "preview_dot" ? hit.dot : null;
      const nextPair = hit && hit.type === "pair" ? hit.pair : null;
      const nextWeb = Boolean(hit && hit.type === "web_constellation");

      if (
        hid !== STATE.hoveredId ||
        nextDot !== STATE.hoveredDot ||
        nextPair !== STATE.hoveredPair ||
        nextWeb !== STATE.hoveredConstellation
      ) {
        STATE.hoveredId = hid;
        STATE.hoveredDot = nextDot;
        STATE.hoveredPair = nextPair;
        STATE.hoveredConstellation = nextWeb;
        canvas.style.cursor = hit ? "pointer" : "grab";
        draw();
      }
      updateCanvasTooltip(hit, px, py);
    });

    canvas.addEventListener("pointerleave", () => {
      const tip = $("#canvas-tooltip");
      if (tip) tip.hidden = true;
    });

    canvas.addEventListener("pointerup", (ev) => {
      activePointers.delete(ev.pointerId);
      canvas.classList.remove("dragging");
      if (drag && !moved) {
        const r = canvas.getBoundingClientRect();
        const hit = hitTest(ev.clientX - r.left, ev.clientY - r.top);
        if (hit && hit.type === "pair") {
          renderDiscoveriesRail(hit.pair);
          if (typeof window.__CW_SET_RAIL__ === "function") window.__CW_SET_RAIL__("discoveries");
        } else if (hit && hit.type === "preview_dot") {
          enterClusterDepth(hit.dot.corpus_id, hit.dot.id).then(() => openSubjectCard(hit.dot.id, hit.dot.corpus_id));
        } else if (hit && hit.type === "web_constellation") {
          enterClusterDepth("web");
        } else if (hit && hit.type === "landmass") {
          enterClusterDepth(hit.corpus_id);
        } else if (hit && hit.type === "node" && hit.node.isGroup) {
          enterClusterGroup(hit.node.groupKey);
        } else if (hit && hit.type === "node") {
          STATE.selectedId = hit.node.id;
          openSubjectCard(hit.node.id, hit.node.corpus_id || STATE.activeCorpus);
        }
      }
      drag = null;
    });

    canvas.addEventListener("pointercancel", (ev) => {
      activePointers.delete(ev.pointerId);
      drag = null;
      canvas.classList.remove("dragging");
    });

    canvas.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      const r = canvas.getBoundingClientRect();
      const f = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
      applyZoomFactor(f, ev.clientX - r.left, ev.clientY - r.top);
    }, { passive: false });
  }

  function applyZoomFactor(factor, px, py) {
    const ns = Math.max(0.45, Math.min(3.5, STATE.scale * factor));
    // Continuous zoom crossfade between Observatory landmasses and Dense Circular Cluster (B1)
    if (STATE.depth === "landmass" && ns >= 1.38) {
      const hit = hitTest(px, py);
      enterClusterDepth(hit && hit.type === "landmass" ? hit.corpus_id : STATE.activeCorpus);
      return;
    }
    if (STATE.depth === "cluster" && !STATE.focusSubjectId && ns <= 0.48) {
      if (STATE.clusterGroup) { enterClusterGroup(null); return; }
      enterLandmassDepth();
      return;
    }
    STATE.ox = px - (px - STATE.ox) * (ns / STATE.scale);
    STATE.oy = py - (py - STATE.oy) * (ns / STATE.scale);
    STATE.scale = ns;
    syncZoomSlider();
    draw();
  }

  /* ---------------- UI Event Wiring ---------------- */
  function bindUIEvents() {
    $("#tab-landmass").addEventListener("click", () => enterLandmassDepth());
    $("#tab-cluster").addEventListener("click", () => enterClusterDepth(STATE.activeCorpus));
    $("#btn-back-landmass").addEventListener("click", () => enterLandmassDepth());
    const bbg = $("#btn-back-groups");
    if (bbg) bbg.addEventListener("click", () => enterClusterGroup(null));
    $("#btn-enter-cluster").addEventListener("click", () => enterClusterDepth("music"));
    $("#btn-dismiss-hero").addEventListener("click", () => { STATE.heroDismissed = true; $("#hero-card").hidden = true; });

    $("#corpus-select").addEventListener("change", (ev) => enterClusterDepth(ev.target.value));
    $("#toggle-ungraded-edges").addEventListener("change", (ev) => {
      STATE.includeUngraded = ev.target.checked;
      enterClusterDepth(STATE.activeCorpus, STATE.focusSubjectId);
    });
    $("#btn-exit-focus").addEventListener("click", () => enterClusterDepth(STATE.activeCorpus, null));

    $("#btn-zoom-in").addEventListener("click", () => applyZoomFactor(1.22, STATE.w / 2, STATE.h / 2));
    $("#btn-zoom-out").addEventListener("click", () => applyZoomFactor(1 / 1.22, STATE.w / 2, STATE.h / 2));
    $("#btn-zoom-fit").addEventListener("click", () => fitView());
    $("#zoom-slider").addEventListener("input", (ev) => {
      const v = Number(ev.target.value);
      if (v >= 136 && STATE.depth === "landmass") {
        enterClusterDepth(STATE.activeCorpus);
      } else if (v < 134 && STATE.depth === "cluster" && !STATE.focusSubjectId) {
        enterLandmassDepth();
      } else {
        STATE.scale = STATE.depth === "landmass" ? v / 100 : Math.max(0.55, (v - 136) / 55);
        draw();
      }
    });

    // Subject card actions
    $("#sc-close").addEventListener("click", closeSubjectCard);
    $("#sheet-backdrop").addEventListener("click", closeSubjectCard);
    $("#sc-dig-btn").addEventListener("click", () => {
      if (STATE.activeCard) triggerDig(STATE.activeCard.id, null);
    });
    $("#sc-focus-btn").addEventListener("click", () => {
      if (!STATE.activeCard) return;
      if (STATE.focusSubjectId === STATE.activeCard.id) {
        enterClusterDepth(STATE.activeCorpus, null);
        $("#sc-focus-btn").textContent = "Focus neighborhood";
      } else {
        enterClusterDepth(STATE.activeCard.corpus_id || STATE.activeCorpus, STATE.activeCard.id);
        $("#sc-focus-btn").textContent = "Exit focus";
      }
    });

    // Copy shareable link button (Fix 8)
    const copyBtn = $("#sc-copy-btn");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        if (!STATE.activeCard) return;
        syncUrl({ subject: STATE.activeCard.id });
        const link = window.location.href;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(link);
          }
        } catch (_) {}
        copyBtn.textContent = "Copied!";
        copyBtn.classList.add("copied");
        setTimeout(() => {
          copyBtn.textContent = "Copy link";
          copyBtn.classList.remove("copied");
        }, 1600);
      });
    }

    // Dismiss Since You Were Last Here strip (Fix 6)
    const sinceDismiss = $("#btn-since-dismiss");
    if (sinceDismiss) {
      sinceDismiss.addEventListener("click", () => { $("#since-strip").hidden = true; });
    }

    // Crown Search example pills + rotating placeholder (Fix 8)
    const exampleQueries = ["crossroads soul-deal", "Taylor Swift", "abductions"];
    let exIdx = 0;
    if (STATE.exampleTimer) clearInterval(STATE.exampleTimer);
    STATE.exampleTimer = setInterval(() => {
      if (document.activeElement === searchInput || searchInput.value.trim()) return;
      exIdx = (exIdx + 1) % exampleQueries.length;
      searchInput.placeholder = "Try: " + exampleQueries[exIdx] + " — search subjects, claims & sources…";
    }, 4500);
    $$(".se-pill").forEach(pill => {
      pill.addEventListener("click", () => {
        const q = pill.getAttribute("data-q") || "";
        searchInput.value = q;
        searchInput.focus();
        runSearch(q);
      });
    });

    // Right rail manager: Activity Stream vs Permanent Discoveries Rail (Fix 7)
    const ws = $(".workspace");
    const streamBtn = $("#btn-stream-toggle");
    const discBtn = $("#btn-discoveries-toggle");
    const streamPanel = $("#activity-stream");
    const discPanel = $("#discoveries-panel");

    function setRightRail(which) {
      STATE.activeRail = which;
      const open = Boolean(which);
      ws.classList.toggle("stream-collapsed", !open);
      if (streamPanel) streamPanel.hidden = which !== "stream";
      if (discPanel) discPanel.hidden = which !== "discoveries";
      if (streamBtn) {
        streamBtn.classList.toggle("active", which === "stream");
        streamBtn.setAttribute("aria-pressed", String(which === "stream"));
      }
      if (discBtn) {
        discBtn.classList.toggle("active", which === "discoveries");
        discBtn.setAttribute("aria-pressed", String(which === "discoveries"));
      }
      setTimeout(resizeCanvas, 30);
    }
    window.__CW_SET_RAIL__ = setRightRail;

    if (window.innerWidth <= 1100) setRightRail(null);
    else setRightRail("stream");

    streamBtn.addEventListener("click", () => setRightRail(STATE.activeRail === "stream" ? null : "stream"));
    $("#btn-stream-close").addEventListener("click", () => setRightRail(null));
    if (discBtn) {
      discBtn.addEventListener("click", () => {
        renderDiscoveriesRail(null);
        setRightRail(STATE.activeRail === "discoveries" ? null : "discoveries");
      });
    }
    const discClose = $("#btn-discoveries-close");
    if (discClose) discClose.addEventListener("click", () => setRightRail(null));
    const heroDisc = $("#btn-open-discoveries");
    if (heroDisc) {
      heroDisc.addEventListener("click", () => {
        renderDiscoveriesRail(null);
        setRightRail("discoveries");
      });
    }

    $$(".sf-chip").forEach(ch => {
      ch.addEventListener("click", () => {
        $$(".sf-chip").forEach(x => x.classList.remove("active"));
        ch.classList.add("active");
        STATE.streamCat = ch.getAttribute("data-cat");
        refreshStream();
      });
    });

    // Search
    searchInput.addEventListener("input", () => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => runSearch(searchInput.value), 160);
    });
    searchInput.addEventListener("focus", () => {
      if (searchInput.value.trim()) runSearch(searchInput.value);
    });
    document.addEventListener("click", (ev) => {
      if (!ev.target.closest(".search-wrap")) searchResults.hidden = true;
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "/" && document.activeElement !== searchInput && document.activeElement.tagName !== "INPUT") {
        ev.preventDefault();
        searchInput.focus();
      } else if (ev.key === "Escape") {
        searchResults.hidden = true;
        $("#ops-modal").hidden = true;
        $("#api-modal").hidden = true;
      }
    });

    // Ops & API modals
    $("#btn-ops").addEventListener("click", openOpsModal);
    $("#ops-close").addEventListener("click", () => { $("#ops-modal").hidden = true; });
    $("#ops-modal").addEventListener("click", (ev) => { if (ev.target.id === "ops-modal") $("#ops-modal").hidden = true; });

    $("#mode-pill").addEventListener("click", openApiModal);
    $("#api-modal-close").addEventListener("click", () => { $("#api-modal").hidden = true; });
    $("#api-btn-connect").addEventListener("click", async () => {
      const url = $("#api-url-input").value.trim().replace(/\/+$/, "");
      if (!url) return;
      try { localStorage.setItem("corpusweb.apiBase", url); } catch (_) {}
      $("#api-modal").hidden = true;
      await boot(url);
    });
    $("#api-btn-snapshot").addEventListener("click", async () => {
      try { localStorage.removeItem("corpusweb.apiBase"); } catch (_) {}
      $("#api-modal").hidden = true;
      await boot(null);
    });

    window.addEventListener("resize", resizeCanvas);
  }

  /* ---------------- Boot ---------------- */
  async function boot(explicitApi) {
    initSinceLastVisit();
    await initDataMode(explicitApi);
    const lmData = await apiGetLandmass();
    STATE.landmasses = (lmData.landmasses || []).filter(l => l.corpus_id !== "confessionals");
    STATE.collisions = lmData.collisions || [];
    STATE.collisionPairs = lmData.collision_pairs || [];
    STATE.discoveries = lmData.discoveries || STATE.collisions.filter(c => c.is_graded);
    STATE.webConstellation = lmData.web_constellation || null;

    const sel = $("#corpus-select");
    sel.innerHTML = STATE.landmasses.map(l =>
      '<option value="' + esc(l.corpus_id) + '">' + esc(l.name) + ' (' + l.subject_count + ')</option>'
    ).join("");
    if (STATE.landmasses.some(l => l.corpus_id === "music")) STATE.activeCorpus = "music";
    else if (STATE.landmasses.length) STATE.activeCorpus = STATE.landmasses[0].corpus_id;

    resizeCanvas();
    await refreshStream();
    renderDiscoveriesRail(null);
    renderSinceStrip();

    // Fix 8: Resolve cold deep links (?subject=<id> or ?corpus=<id> or #subject=...)
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams((window.location.hash || "").replace(/^#/, ""));
    const deepSubject = params.get("subject") || hashParams.get("subject");
    const deepCorpus = params.get("corpus") || hashParams.get("corpus");

    if (deepSubject) {
      let targetCorpus = inferCorpusFromSubjectId(deepSubject);
      if (!targetCorpus) {
        try {
          const card = await apiGetSubject(deepSubject, null);
          targetCorpus = card.corpus_id || "music";
        } catch (_) {
          targetCorpus = "music";
        }
      }
      await enterClusterDepth(targetCorpus, deepSubject, true);
      await openSubjectCard(deepSubject, targetCorpus);
    } else if (deepCorpus && STATE.landmasses.some(l => l.corpus_id === deepCorpus)) {
      await enterClusterDepth(deepCorpus, null, true);
    } else {
      await enterLandmassDepth(true);
    }

    // Live polling every 25s when connected to Bee API
    if (STATE.pollTimer) clearInterval(STATE.pollTimer);
    if (STATE.live) {
      STATE.pollTimer = setInterval(() => refreshStream(), 25000);
    }

    // Expose safe test/debug hook
    window.__CORPUS_WEB__ = {
      state: STATE,
      openSubjectCard,
      enterClusterDepth,
      enterLandmassDepth,
      triggerDig,
      submitAddToGraph,
      runSearch,
      openOpsModal,
      renderDiscoveriesRail,
      renderSinceStrip,
      setRightRail: window.__CW_SET_RAIL__
    };
  }

  bindCanvasEvents();
  bindUIEvents();
  boot().catch(err => {
    console.error("Corpus Web boot failed:", err);
    $("#sky-hud").textContent = "BOOT ERROR: " + err.message;
  });
})();
