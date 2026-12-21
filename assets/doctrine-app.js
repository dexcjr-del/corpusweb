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
    collisions: [],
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
  async function fetchJson(url, opts) {
    const r = await fetch(url, Object.assign({ cache: "no-cache" }, opts || {}));
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
    if (!r.ok) {
      const err = new Error((data && (data.error || data.message)) || ("HTTP " + r.status));
      err.status = r.status;
      err.data = data;
      throw err;
    }
    return data;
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
    return null;
  }

  async function initDataMode(explicitBase) {
    const candidate = explicitBase !== undefined ? explicitBase : detectInitialApiBase();
    if (candidate) {
      try {
        const health = await fetchJson(candidate + "/health");
        STATE.apiBase = candidate;
        STATE.live = true;
        STATE.health = health;
        updateModeUI();
        // Probe ops quietly (local/Tailscale only)
        fetchJson(candidate + "/ops").then(() => {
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
        // Fall through cleanly to static snapshot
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
      lbl.textContent = "LIVE SWARM";
      pill.title = "Connected to live Bee API: " + STATE.apiBase;
    } else {
      pill.classList.remove("live");
      lbl.textContent = "SNAPSHOT";
      pill.title = "Reading static doctrine snapshot (click to connect live Bee API)";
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
    draw();
  }

  function layoutLandmasses() {
    const list = STATE.landmasses;
    if (!list.length) return;
    const cx = 0, cy = 0;
    const count = list.length;
    const rx = Math.min(STATE.w * 0.36, 360);
    const ry = Math.min(STATE.h * 0.31, 230);
    STATE.landmassPts = list.map((lm, i) => {
      const ang = (i / count) * Math.PI * 2 - Math.PI / 2;
      // Subtle organic ring radius offset so it feels like a star-map archipelago
      const wobble = (i % 2 === 0 ? 1.0 : 0.78);
      const x = cx + Math.cos(ang) * rx * wobble;
      const y = cy + Math.sin(ang) * ry * wobble;
      const weight = Math.max(1, (lm.subject_count || 0) * 2 + (lm.claim_count || 0) * 0.35);
      const r = Math.max(28, Math.min(62, 22 + Math.sqrt(weight) * 3.1));
      // Deterministic inner stars for visual richness (zero idle motion)
      const stars = [];
      const sc = Math.min(34, Math.max(8, Math.round(Math.sqrt(weight) * 2.2)));
      for (let k = 0; k < sc; k++) {
        const ga = k * 2.39996;
        const rr = Math.sqrt((k + 0.5) / sc) * (r * 0.76);
        const graded = k < Math.round((lm.graded_count || 0) / Math.max(1, (lm.claim_count || 1) + (lm.graded_count || 0)) * sc);
        stars.push({ dx: Math.cos(ga) * rr, dy: Math.sin(ga) * rr, graded, sz: graded ? 2.1 : 1.35 });
      }
      return { lm, x, y, r, stars };
    });
  }

  /**
   * Restores the ORIGINAL dense circular Collision cluster packing (commit b807881):
   * golden-angle phyllotaxis disk + crisp spring-repulsion settle, zero idle jitter.
   */
  function layoutDenseCircularCluster(nodes, edges, isFocus) {
    const ns = nodes.map((n, i) => {
      const depthScore = (n.child_count || 0) * 3 + Math.min(30, (n.claim_count || 0) * 0.45) + (n.kind === "sub_corpus" ? 6 : 0);
      const isStub = n.enrichment_state === "stub" || ((n.claim_count || 0) === 0 && (n.child_count || 0) === 0);
      const radius = isFocus && n.id === STATE.focusSubjectId
        ? 18
        : Math.max(6.5, Math.min(17, 6.5 + Math.sqrt(Math.max(0, depthScore)) * 2.1));
      let x = 0, y = 0;
      if (isFocus && n.id === STATE.focusSubjectId) {
        x = 0; y = 0;
      } else {
        // Original b807881 dense circular phyllotaxis
        const ga = i * 2.39996;
        const rr = isFocus ? (86 + (i % 2) * 28) : (18 + Math.sqrt(i + 0.5) * 26);
        x = Math.cos(ga) * rr;
        y = Math.sin(ga) * rr;
      }
      return Object.assign({}, n, { x, y, vx: 0, vy: 0, r: radius, isStub });
    });

    const byId = {};
    ns.forEach((n, i) => { byId[n.id] = i; });
    const edgeIdx = [];
    (edges || []).forEach(e => {
      const a = byId[e.source_id], b = byId[e.target_id];
      if (a !== undefined && b !== undefined && a !== b) edgeIdx.push([a, b, e]);
    });

    // Tight circular force settle (b807881 feel — dense, readable, zero overlap, zero idle motion)
    const iters = ns.length > 120 ? 110 : 180;
    for (let it = 0; it < iters; it++) {
      const k = 1 - it / iters;
      for (let i = 0; i < ns.length; i++) {
        const a = ns[i];
        // Gentle radial gravity toward dense circle center
        a.vx -= a.x * 0.0085 * k;
        a.vy -= a.y * 0.0085 * k;
        for (let j = i + 1; j < ns.length; j++) {
          const b = ns[j];
          let dx = a.x - b.x, dy = a.y - b.y;
          let dist = Math.hypot(dx, dy) || 0.01;
          const minDist = a.r + b.r + 12;
          if (dist < minDist * 1.9) {
            const push = (dist < minDist ? (minDist - dist) * 0.28 : (180 / (dist * dist + 20))) * k;
            const ux = dx / dist, uy = dy / dist;
            a.vx += ux * push; a.vy += uy * push;
            b.vx -= ux * push; b.vy -= uy * push;
          }
        }
      }
      for (const [ai, bi] of edgeIdx) {
        const a = ns[ai], b = ns[bi];
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const target = isFocus ? 96 : 64;
        const pull = (dist - target) * 0.018 * k;
        const ux = dx / dist, uy = dy / dist;
        a.vx += ux * pull; a.vy += uy * pull;
        b.vx -= ux * pull; b.vy -= uy * pull;
      }
      for (const a of ns) {
        if (isFocus && a.id === STATE.focusSubjectId) { a.x = 0; a.y = 0; a.vx = 0; a.vy = 0; continue; }
        a.vx *= 0.82; a.vy *= 0.82;
        a.x += a.vx; a.y += a.vy;
      }
    }

    STATE.clusterNodes = ns;
    STATE.clusterEdges = edges || [];
  }

  function fitView() {
    STATE.ox = STATE.w / 2;
    STATE.oy = STATE.h / 2;
    if (STATE.depth === "landmass") {
      STATE.scale = Math.min(STATE.w / 900, STATE.h / 600, 1.08);
      if (STATE.scale < 0.65) STATE.scale = 0.65;
    } else {
      let maxR = 140;
      for (const n of STATE.clusterNodes) {
        const d = Math.hypot(n.x, n.y) + n.r + 36;
        if (d > maxR) maxR = d;
      }
      const pad = Math.min(STATE.w, STATE.h) * 0.44;
      STATE.scale = Math.max(0.55, Math.min(1.65, pad / maxR));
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

  function draw() {
    ctx.clearRect(0, 0, STATE.w, STATE.h);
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

    // Cross-corpus graded collision arcs
    (STATE.collisions || []).forEach(c => {
      const sCorpus = (c.source_id || "").split(":")[0];
      const tCorpus = (c.target_id || "").split(":")[0];
      const a = byCorpus[sCorpus === "halflife" ? "half-life" : sCorpus];
      const b = byCorpus[tCorpus === "halflife" ? "half-life" : tCorpus];
      if (!a || !b || a === b) return;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const cx = mx * 0.65, cy = my * 0.65;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(cx, cy, b.x, b.y);
      ctx.strokeStyle = c.is_graded ? "rgba(247, 120, 186, 0.52)" : "rgba(247, 120, 186, 0.24)";
      ctx.lineWidth = c.is_graded ? 1.6 : 1.0;
      if (!c.is_graded) ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.restore();
    });

    // 12 Topical Corpus Landmasses
    STATE.landmassPts.forEach(p => {
      const hovered = STATE.hoveredId === p.lm.corpus_id;
      const col = p.lm.color || corpusColor(p.lm.corpus_id);

      // Outer nebula halo
      const grad = ctx.createRadialGradient(p.x, p.y, p.r * 0.15, p.x, p.y, p.r * 1.45);
      grad.addColorStop(0, hexRgba(col, hovered ? 0.34 : 0.22));
      grad.addColorStop(0.65, hexRgba(col, hovered ? 0.12 : 0.06));
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Landmass boundary ring
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(8, 12, 22, 0.62)";
      ctx.fill();
      ctx.lineWidth = hovered ? 2.1 : 1.2;
      ctx.strokeStyle = hexRgba(col, hovered ? 0.92 : 0.56);
      ctx.stroke();

      // Inner star scatter
      p.stars.forEach(st => {
        ctx.beginPath();
        ctx.arc(p.x + st.dx, p.y + st.dy, st.sz, 0, Math.PI * 2);
        ctx.fillStyle = st.graded ? "#f2c86b" : hexRgba(col, 0.78);
        ctx.fill();
      });

      // Labels
      ctx.textAlign = "center";
      ctx.font = "600 13px 'Cormorant Garamond', Georgia, serif";
      ctx.fillStyle = hovered ? "#fff7e6" : "#f1e9d8";
      ctx.fillText(p.lm.name, p.x, p.y + p.r + 16);

      ctx.font = "10px ui-monospace, Menlo, monospace";
      ctx.fillStyle = "rgba(207, 197, 177, 0.78)";
      ctx.fillText(p.lm.subject_count + " subj · " + p.lm.claim_count + " claims", p.x, p.y + p.r + 29);
    });
  }

  function drawCluster() {
    const byId = {};
    STATE.clusterNodes.forEach(n => { byId[n.id] = n; });

    // Subtle circular cluster boundary ring
    let maxR = 110;
    STATE.clusterNodes.forEach(n => {
      const d = Math.hypot(n.x, n.y) + n.r + 18;
      if (d > maxR) maxR = d;
    });
    const col = corpusColor(STATE.activeCorpus);
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, maxR, 0, Math.PI * 2);
    ctx.strokeStyle = hexRgba(col, 0.16);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.stroke();
    ctx.restore();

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

    // Collision membership lookup
    const colNodeIds = new Set();
    STATE.clusterEdges.forEach(e => {
      if (e.is_collision) { colNodeIds.add(e.source_id); colNodeIds.add(e.target_id); }
    });

    // Nodes (dense circular collision dots)
    STATE.clusterNodes.forEach(n => {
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

      // Clean non-cluttered labels
      const showLabel = hovered || selected || isRich || isCol || STATE.clusterNodes.length <= 24 || STATE.scale > 1.1;
      if (showLabel) {
        ctx.font = (selected || hovered || isRich ? "600 11.5px " : "10.5px ") + "Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = (selected || hovered) ? "#fff7e6" : (n.isStub ? "rgba(207, 197, 177, 0.65)" : "#e8e0cf");
        const label = n.name.length > 26 ? n.name.slice(0, 24) + "…" : n.name;
        ctx.fillText(label, n.x, n.y + n.r + 13);
      }
    });
  }

  function screenToWorld(px, py) {
    return { x: (px - STATE.ox) / STATE.scale, y: (py - STATE.oy) / STATE.scale };
  }

  function hitTest(px, py) {
    const w = screenToWorld(px, py);
    if (STATE.depth === "landmass") {
      for (const p of STATE.landmassPts) {
        if (Math.hypot(w.x - p.x, w.y - p.y) <= p.r + 8) {
          return { type: "landmass", corpus_id: p.lm.corpus_id, lm: p.lm };
        }
      }
      return null;
    }
    let best = null, bd = 18 / STATE.scale;
    for (const n of STATE.clusterNodes) {
      const d = Math.hypot(w.x - n.x, w.y - n.y);
      if (d <= n.r + bd && (!best || d < best.d)) best = { type: "node", node: n, d };
    }
    return best;
  }

  /* ---------------- Depth & Navigation ---------------- */
  async function enterLandmassDepth() {
    STATE.depth = "landmass";
    STATE.focusSubjectId = null;
    STATE.focusSubjectName = null;
    $("#tab-landmass").classList.add("active");
    $("#tab-landmass").setAttribute("aria-selected", "true");
    $("#tab-cluster").classList.remove("active");
    $("#tab-cluster").setAttribute("aria-selected", "false");
    $("#cluster-bar").hidden = true;
    $("#focus-bar").hidden = true;
    if (!STATE.heroDismissed) $("#hero-card").hidden = false;
    updateHud();
    fitView();
  }

  async function enterClusterDepth(corpusId, focusSubjectId) {
    if (corpusId) STATE.activeCorpus = corpusId;
    STATE.depth = "cluster";
    $("#tab-landmass").classList.remove("active");
    $("#tab-landmass").setAttribute("aria-selected", "false");
    $("#tab-cluster").classList.add("active");
    $("#tab-cluster").setAttribute("aria-selected", "true");
    $("#cluster-bar").hidden = false;
    $("#hero-card").hidden = true;
    const sel = $("#corpus-select");
    if (sel && sel.value !== STATE.activeCorpus) sel.value = STATE.activeCorpus;

    if (focusSubjectId) {
      STATE.focusSubjectId = focusSubjectId;
      const data = await apiGetFocus(focusSubjectId, STATE.includeUngraded);
      const center = (data.nodes || []).find(n => n.id === focusSubjectId);
      STATE.focusSubjectName = center ? center.name : focusSubjectId;
      $("#focus-label").textContent = STATE.focusSubjectName;
      $("#focus-bar").hidden = false;
      layoutDenseCircularCluster(data.nodes || [], data.edges || [], true);
    } else {
      STATE.focusSubjectId = null;
      STATE.focusSubjectName = null;
      $("#focus-bar").hidden = true;
      const data = await apiGetCluster(STATE.activeCorpus, STATE.includeUngraded);
      STATE.clusterData = data;
      layoutDenseCircularCluster(data.nodes || [], data.edges || [], false);
    }
    updateHud();
    fitView();
  }

  function updateHud() {
    const hud = $("#sky-hud");
    if (!hud) return;
    const h = STATE.health && STATE.health.counts;
    if (STATE.depth === "landmass") {
      hud.textContent = (h ? (h.corpora + " CORPORA · " + fmt(h.subjects) + " SUBJECTS · " + fmt(h.claims) + " CLAIMS · " + h.edges_collisions + " COLLISIONS") : "12 CORPORA");
    } else if (STATE.focusSubjectId) {
      hud.textContent = "FOCUS EGO-GRAPH · " + STATE.clusterNodes.length + " NEIGHBORS · " + STATE.clusterEdges.length + " EDGES";
    } else {
      const lm = STATE.landmasses.find(l => l.corpus_id === STATE.activeCorpus);
      hud.textContent = (lm ? lm.name.toUpperCase() : STATE.activeCorpus.toUpperCase()) + " CLUSTER · " + STATE.clusterNodes.length + " NODES · " + STATE.clusterEdges.length + " EDGES";
    }
  }

  /* ---------------- Subject Card Pop-Up + Dig Further (B2 / B6) ---------------- */
  async function openSubjectCard(subjectId, corpusHint) {
    STATE.selectedId = subjectId;
    STATE.activeCardClaimsShown = 25;
    draw();
    try {
      const card = await apiGetSubject(subjectId, corpusHint);
      STATE.activeCard = card;
      renderSubjectCard(card);
    } catch (err) {
      console.error("Failed to open subject card:", err);
    }
  }

  function closeSubjectCard() {
    STATE.activeCard = null;
    STATE.selectedId = null;
    $("#subject-card").hidden = true;
    $("#sheet-backdrop").hidden = true;
    draw();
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
  async function openOpsModal() {
    const modal = $("#ops-modal");
    const body = $("#ops-body");
    modal.hidden = false;
    body.innerHTML = '<p class="muted-text">Loading latest D8 drift audit from Bee…</p>';
    try {
      const ops = await fetchJson(STATE.apiBase + "/ops");
      const s = ops.summary || {};
      const f = ops.findings || {};
      body.innerHTML =
        '<div class="prov-line">Run #' + esc(ops.run_id) + ' · ' + esc(fmtTime(ops.ts)) + ' · Status: ' + esc(ops.status) + ' · Graded material mutated: ' + esc(String(s.graded_material_mutated)) + '</div>' +
        '<div class="ops-kpis">' +
        '<div class="ops-kpi"><b>' + fmt(s.same_corpus_duplicates) + '</b><span>Same-corpus dupes</span></div>' +
        '<div class="ops-kpi"><b>' + fmt(s.duplicate_candidates_count) + '</b><span>Cross-corpus matches</span></div>' +
        '<div class="ops-kpi"><b>' + fmt(s.ungraded_edge_backlog) + '</b><span>Ungraded edges</span></div>' +
        '<div class="ops-kpi"><b>' + fmt(s.superseded_nodes) + '</b><span>Superseded (Conf.)</span></div>' +
        '<div class="ops-kpi"><b>' + fmt(s.promotion_candidates_count) + '</b><span>Promotion queue</span></div>' +
        '<div class="ops-kpi"><b>' + fmt(s.demotion_candidates_count) + '</b><span>Demotion watch</span></div>' +
        '</div>' +
        '<div class="sc-section"><h3>Duplicate / Cross-Corpus Candidates</h3>' +
        ((f.duplicate_candidates || []).map(d => (
          '<div class="source-item"><strong>' + esc(d.keep_name) + ' ↔ ' + esc(d.merge_name) + '</strong>' +
          '<div class="prov-line">' + esc((d.corpora || []).join(" / ")) + ' · ' + esc(d.reason) + ' · same_corpus=' + esc(String(d.same_corpus)) + '</div></div>'
        )).join("") || '<p class="muted-text">None.</p>') + '</div>' +
        '<div class="sc-section"><h3>Ungraded Edge Backlog</h3>' +
        ((f.ungraded_edges || []).map(u => (
          '<div class="source-item"><strong>' + esc(u.source_id) + ' → ' + esc(u.target_id) + '</strong>' +
          '<div class="prov-line">' + esc(u.kind) + ' · ' + esc(u.rationale || "") + '</div></div>'
        )).join("") || '<p class="muted-text">Empty backlog.</p>') + '</div>';
    } catch (err) {
      body.innerHTML = '<p class="muted-text">Ops audit unavailable: ' + esc(err.message) + '</p>';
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
      const hit = hitTest(ev.clientX - r.left, ev.clientY - r.top);
      const hid = hit ? (hit.type === "landmass" ? hit.corpus_id : hit.node.id) : null;
      if (hid !== STATE.hoveredId) {
        STATE.hoveredId = hid;
        canvas.style.cursor = hid ? "pointer" : "grab";
        draw();
      }
    });

    canvas.addEventListener("pointerup", (ev) => {
      activePointers.delete(ev.pointerId);
      canvas.classList.remove("dragging");
      if (drag && !moved) {
        const r = canvas.getBoundingClientRect();
        const hit = hitTest(ev.clientX - r.left, ev.clientY - r.top);
        if (hit && hit.type === "landmass") {
          enterClusterDepth(hit.corpus_id);
        } else if (hit && hit.type === "node") {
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

    // Stream panel toggle & filter chips
    const ws = $(".workspace");
    const streamBtn = $("#btn-stream-toggle");
    function setStreamOpen(open) {
      ws.classList.toggle("stream-collapsed", !open);
      streamBtn.classList.toggle("active", open);
      streamBtn.setAttribute("aria-pressed", String(open));
      setTimeout(resizeCanvas, 30);
    }
    if (window.innerWidth <= 1100) setStreamOpen(false);
    streamBtn.addEventListener("click", () => setStreamOpen(ws.classList.contains("stream-collapsed")));
    $("#btn-stream-close").addEventListener("click", () => setStreamOpen(false));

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
    await initDataMode(explicitApi);
    const lmData = await apiGetLandmass();
    STATE.landmasses = (lmData.landmasses || []).filter(l => l.corpus_id !== "confessionals");
    STATE.collisions = lmData.collisions || [];

    const sel = $("#corpus-select");
    sel.innerHTML = STATE.landmasses.map(l =>
      '<option value="' + esc(l.corpus_id) + '">' + esc(l.name) + ' (' + l.subject_count + ')</option>'
    ).join("");
    if (STATE.landmasses.some(l => l.corpus_id === "music")) STATE.activeCorpus = "music";
    else if (STATE.landmasses.length) STATE.activeCorpus = STATE.landmasses[0].corpus_id;

    resizeCanvas();
    await refreshStream();
    await enterLandmassDepth();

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
      openOpsModal
    };
  }

  bindCanvasEvents();
  bindUIEvents();
  boot().catch(err => {
    console.error("Corpus Web boot failed:", err);
    $("#sky-hud").textContent = "BOOT ERROR: " + err.message;
  });
})();
