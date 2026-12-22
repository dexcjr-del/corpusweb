/* Corpus Web — Unified Collision & Evidence Engine (Pass 9)
   Split-Stage Radial Collision Ring + Side-by-Side Collision Dossier.
   Wired 100% to live data/corpus-map-snapshot.json (bridges + cross-corpus evidence bonds).
   Zero fabricated data, zero academic proof-tier jargon, event-only motion. */
(function () {
  "use strict";

  var SVGNS = "http://www.w3.org/2000/svg";

  var TIER_META = {
    DOCUMENTED: { label: "Verified",  color: "#f2c14e", rank: 4, meter: 4, desc: "Directly verified against primary sources" },
    ATTESTED:   { label: "Cited",     color: "#5ab0ff", rank: 3, meter: 3, desc: "Supported by named citations across corpora" },
    ASSERTED:   { label: "Claimed",   color: "#c39bff", rank: 2, meter: 2, desc: "Recorded claim awaiting independent verification" },
    CANDIDATE:  { label: "New Lead",  color: "#e0a458", rank: 1, meter: 1, desc: "Active cross-corpus lead open for review" },
    NEGATIVE:   { label: "Counter-case", color: "#e06c75", rank: 0, meter: 1, desc: "Documented counter-example or boundary case" }
  };

  var D = null;
  var LAND_MAP = {};
  var ITEMS = []; // Unified list of curated bridges + cross-corpus DNA evidence signals
  var STATE = {
    scope: "all",       // "all" | "bridges" | "signals"
    corpus: "ALL",      // corpus id or "ALL"
    tier: "ALL",        // tier key or "ALL"
    query: "",
    selectedId: null,
    hoveredCorpus: null,
    hoveredPairKey: null
  };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function cleanPublicText(s) {
    return String(s == null ? "" : s)
      .replace(/Local House Nemo/gi, "editorial review")
      .replace(/\bNemo\b/g, "editorial review")
      .replace(/\b[a-z0-9_-]+\.db\b/gi, "corpus archive")
      .replace(/\bCANDIDATE\s*[—-]\s*UNGRADED\b/gi, "New Lead")
      .replace(/\bATTESTED\b/g, "Cited")
      .replace(/\bASSERTED\b/g, "Claimed")
      .replace(/\bCANDIDATE\b/g, "New Lead")
      .replace(/\bDOCUMENTED\b/g, "Verified")
      .replace(/\bAttested\b/g, "Cited")
      .replace(/\bAsserted\b/g, "Claimed")
      .replace(/\bCandidate\b/gi, "New Lead")
      .replace(/\bAttested\b/gi, "Cited")
      .replace(/\bAsserted\b/gi, "Claimed")
      .replace(/\s*\(QC\s+REQ-\d+\)/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function tierInfo(tier) {
    var key = String(tier || "CANDIDATE").toUpperCase();
    return TIER_META[key] || TIER_META.CANDIDATE;
  }

  function pairKey(a, b) {
    return a < b ? (a + "__" + b) : (b + "__" + a);
  }

  function corpusInfo(id) {
    if (LAND_MAP[id]) return LAND_MAP[id];
    var cleanName = String(id || "External")
      .replace(/[-_]/g, " ")
      .replace(/\b\w/g, function (m) { return m.toUpperCase(); });
    return {
      id: id,
      name: id === "external" ? "External Reference" : cleanName,
      color: "#8fa3c7",
      blurb: "Connected reference corpus in the live snapshot."
    };
  }

  function buildDataset(snap) {
    D = snap;
    LAND_MAP = {};
    (snap.landmasses || []).forEach(function (lm) {
      LAND_MAP[lm.id] = lm;
    });

    var list = [];

    // 1. Flagship Curated Cross-Corpus Bridges
    (snap.bridges || []).forEach(function (b) {
      var fromC = b.from_corpus || "external";
      var toC = b.to_corpus || "external";
      if (fromC === toC) return;
      var tKey = String(b.tier || "CANDIDATE").toUpperCase();
      var ti = tierInfo(tKey);
      list.push({
        id: b.id,
        itemType: "bridge",
        fromCorpus: fromC,
        toCorpus: toC,
        pair: pairKey(fromC, toC),
        fromLabel: cleanPublicText(b.from_label || b.from_ref || corpusInfo(fromC).name),
        toLabel: cleanPublicText(b.to_label || b.to_ref || corpusInfo(toC).name),
        fromRef: b.from_ref || "",
        toRef: b.to_ref || "",
        kind: cleanPublicText(String(b.kind || "Cross-Corpus Bridge").replace(/[-_]/g, " ")),
        tier: tKey,
        tierLabel: ti.label,
        tierColor: ti.color,
        tierRank: ti.rank,
        meter: ti.meter,
        why: cleanPublicText(b.why || "Cross-corpus conceptual junction identified across independent archives."),
        reason: cleanPublicText(b.tier_reason || ti.desc),
        source: cleanPublicText(b.source || "Live corpus snapshot"),
        matchedTerm: "",
        score: ti.rank / 4,
        touchesSilas: !!(b.touches_silas || fromC === "silas" || toC === "silas"),
        rawBridge: b
      });
    });

    // 2. Live Cross-Corpus Evidence Bonds (from D.dna.bonds + D.dna.cells)
    var dna = snap.dna || {};
    var cellMap = {};
    (dna.cells || []).forEach(function (c) {
      if (c && c.id) cellMap[c.id] = c;
    });
    (dna.bonds || []).forEach(function (bd) {
      var ca = cellMap[bd.from_cell];
      var cb = cellMap[bd.to_cell];
      if (!ca || !cb) return;
      var fromC = ca.corpus;
      var toC = cb.corpus;
      if (!fromC || !toC || fromC === toC) return;
      if (!LAND_MAP[fromC] || !LAND_MAP[toC]) return;
      var tKey = String(bd.tier || "CANDIDATE").toUpperCase();
      var ti = tierInfo(tKey);
      var quote = cleanPublicText(bd.evidence_quote || "");
      var term = cleanPublicText(bd.matched_term || "");
      list.push({
        id: bd.id,
        itemType: "signal",
        fromCorpus: fromC,
        toCorpus: toC,
        pair: pairKey(fromC, toC),
        fromLabel: cleanPublicText(ca.title || ca.label || ca.subject || corpusInfo(fromC).name),
        toLabel: cleanPublicText(cb.title || cb.label || cb.subject || corpusInfo(toC).name),
        fromRef: ca.id || "",
        toRef: cb.id || "",
        kind: cleanPublicText(String(bd.bond_type || "Evidence Signal").toLowerCase().replace(/_/g, " ")),
        tier: tKey,
        tierLabel: ti.label,
        tierColor: ti.color,
        tierRank: ti.rank,
        meter: ti.meter,
        why: quote || ("Shared textual signal across " + corpusInfo(fromC).name + " and " + corpusInfo(toC).name + (term ? (' around "' + term + '"') : "") + "."),
        reason: ti.desc,
        source: "Cross-corpus evidence index",
        matchedTerm: term,
        evidenceQuote: quote,
        bondType: bd.bond_type || "",
        score: typeof bd.score === "number" ? bd.score : 0.5,
        touchesSilas: (fromC === "silas" || toC === "silas"),
        rawBridge: null
      });
    });

    // Sort: Flagship bridges first, then highest trust rank, then Silas-linked, then score
    list.sort(function (a, b) {
      if (a.itemType !== b.itemType) return a.itemType === "bridge" ? -1 : 1;
      if (b.tierRank !== a.tierRank) return b.tierRank - a.tierRank;
      if (a.touchesSilas !== b.touchesSilas) return a.touchesSilas ? -1 : 1;
      return (b.score || 0) - (a.score || 0);
    });

    ITEMS = list;
    if (!STATE.selectedId && ITEMS.length) {
      STATE.selectedId = ITEMS[0].id;
    }
  }

  function getFilteredItems() {
    var q = String(STATE.query || "").trim().toLowerCase();
    return ITEMS.filter(function (it) {
      if (STATE.scope === "bridges" && it.itemType !== "bridge") return false;
      if (STATE.scope === "signals" && it.itemType !== "signal") return false;
      if (STATE.corpus !== "ALL" && it.fromCorpus !== STATE.corpus && it.toCorpus !== STATE.corpus) return false;
      if (STATE.tier !== "ALL" && it.tier !== STATE.tier) return false;
      if (q) {
        var hay = (
          it.fromLabel + " " + it.toLabel + " " +
          corpusInfo(it.fromCorpus).name + " " + corpusInfo(it.toCorpus).name + " " +
          it.why + " " + it.kind + " " + it.matchedTerm + " " + it.tierLabel
        ).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function renderProofMeter(item) {
    var segs = "";
    for (var i = 1; i <= 4; i++) {
      var on = i <= item.meter;
      segs += '<span class="ce-meter-seg' + (on ? " on" : "") + '" style="' + (on ? ("background:" + item.tierColor) : "") + '"></span>';
    }
    return (
      '<div class="ce-proof-meter" title="' + esc(item.reason) + '">' +
        '<span class="ce-proof-label" style="color:' + item.tierColor + '">' + esc(item.tierLabel) + '</span>' +
        '<span class="ce-meter-bars" aria-hidden="true">' + segs + '</span>' +
        '<span class="ce-proof-score">' + item.meter + '/4</span>' +
      '</div>'
    );
  }

  function buildRadialSvg(filtered, activeItem) {
    var W = 560, H = 560, cx = 280, cy = 280;
    var outerR = 204, innerR = 186, ribbonR = 180, labelR = 224;

    // Collect participating corpora in current filtered set (fallback to all colliding corpora if empty)
    var sourceList = filtered.length ? filtered : ITEMS;
    var corpusCounts = {};
    var pairMap = {};

    sourceList.forEach(function (it) {
      if (!LAND_MAP[it.fromCorpus] && it.fromCorpus !== "external") return;
      if (!LAND_MAP[it.toCorpus] && it.toCorpus !== "external") return;
      corpusCounts[it.fromCorpus] = (corpusCounts[it.fromCorpus] || 0) + 1;
      corpusCounts[it.toCorpus] = (corpusCounts[it.toCorpus] || 0) + 1;
      var pk = it.pair;
      if (!pairMap[pk]) {
        pairMap[pk] = {
          key: pk,
          a: it.fromCorpus < it.toCorpus ? it.fromCorpus : it.toCorpus,
          b: it.fromCorpus < it.toCorpus ? it.toCorpus : it.fromCorpus,
          items: [],
          topTier: it.tier,
          topRank: it.tierRank
        };
      }
      pairMap[pk].items.push(it);
      if (it.tierRank > pairMap[pk].topRank) {
        pairMap[pk].topRank = it.tierRank;
        pairMap[pk].topTier = it.tier;
      }
    });

    var corpusIds = Object.keys(corpusCounts).sort(function (a, b) {
      if (a === "silas") return -1;
      if (b === "silas") return 1;
      return (corpusCounts[b] || 0) - (corpusCounts[a] || 0);
    });

    if (!corpusIds.length) {
      return '<div class="ce-ring-empty">No collisions match the current filter. Clear filters to view the full ring.</div>';
    }

    var totalWeight = corpusIds.reduce(function (acc, id) { return acc + Math.max(2, corpusCounts[id]); }, 0);
    var gapAngle = Math.min(0.085, (Math.PI * 2 * 0.22) / Math.max(1, corpusIds.length));
    var availAngle = Math.PI * 2 - gapAngle * corpusIds.length;

    // Place Silas centered at top (-PI/2)
    var firstSpan = (Math.max(2, corpusCounts[corpusIds[0]]) / totalWeight) * availAngle;
    var cursor = -Math.PI / 2 - firstSpan / 2;

    var arcs = {};
    corpusIds.forEach(function (cid) {
      var span = (Math.max(2, corpusCounts[cid]) / totalWeight) * availAngle;
      var start = cursor;
      var end = cursor + span;
      var mid = (start + end) / 2;
      arcs[cid] = { id: cid, start: start, end: end, mid: mid, count: corpusCounts[cid], info: corpusInfo(cid) };
      cursor = end + gapAngle;
    });

    function polar(r, ang) {
      return { x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r };
    }

    function arcPath(rOuter, rInner, a0, a1) {
      var large = (a1 - a0) > Math.PI ? 1 : 0;
      var p0 = polar(rOuter, a0), p1 = polar(rOuter, a1);
      var p2 = polar(rInner, a1), p3 = polar(rInner, a0);
      return [
        "M", p0.x.toFixed(2), p0.y.toFixed(2),
        "A", rOuter, rOuter, 0, large, 1, p1.x.toFixed(2), p1.y.toFixed(2),
        "L", p2.x.toFixed(2), p2.y.toFixed(2),
        "A", rInner, rInner, 0, large, 0, p3.x.toFixed(2), p3.y.toFixed(2),
        "Z"
      ].join(" ");
    }

    var activePairKey = activeItem ? activeItem.pair : null;
    var pairs = Object.keys(pairMap).map(function (k) { return pairMap[k]; });
    // Draw non-active ribbons first, active ribbon on top
    pairs.sort(function (a, b) {
      var aAct = a.key === activePairKey ? 1 : 0;
      var bAct = b.key === activePairKey ? 1 : 0;
      if (aAct !== bAct) return aAct - bAct;
      return a.items.length - b.items.length;
    });

    var ribbonsHtml = "";
    pairs.forEach(function (pr) {
      var aa = arcs[pr.a], ab = arcs[pr.b];
      if (!aa || !ab) return;
      var pA = polar(ribbonR, aa.mid);
      var pB = polar(ribbonR, ab.mid);
      var isAct = pr.key === activePairKey;
      var isDim = !!(activePairKey && !isAct);
      var tInfo = tierInfo(pr.topTier);
      var strokeW = Math.min(11, 2.1 + Math.sqrt(pr.items.length) * 1.45);
      var dash = pr.topTier === "CANDIDATE" && !isAct ? ' stroke-dasharray="5 4"' : "";
      var op = isAct ? "0.95" : (isDim ? "0.18" : "0.52");
      var dStr = "M " + pA.x.toFixed(1) + " " + pA.y.toFixed(1) + " Q " + cx + " " + cy + " " + pB.x.toFixed(1) + " " + pB.y.toFixed(1);
      var titleTxt = corpusInfo(pr.a).name + " ↔ " + corpusInfo(pr.b).name + " (" + pr.items.length + " collision" + (pr.items.length === 1 ? "" : "s") + ")";

      ribbonsHtml +=
        '<path class="ce-ribbon' + (isAct ? " active" : "") + '" data-pair="' + esc(pr.key) + '" data-first-id="' + esc(pr.items[0].id) + '"' +
        ' d="' + dStr + '" fill="none" stroke="' + tInfo.color + '" stroke-width="' + (isAct ? (strokeW + 1.8).toFixed(1) : strokeW.toFixed(1)) + '"' +
        ' stroke-opacity="' + op + '" stroke-linecap="round"' + dash + ' tabindex="0" role="button" aria-label="' + esc(titleTxt) + '">' +
        '<title>' + esc(titleTxt) + '</title></path>';
    });

    var arcsHtml = "";
    var labelsHtml = "";
    corpusIds.forEach(function (cid) {
      var a = arcs[cid];
      var isSelectedCorpus = STATE.corpus === cid;
      var isActiveEnd = activeItem && (activeItem.fromCorpus === cid || activeItem.toCorpus === cid);
      var isDim = !!(activeItem && !isActiveEnd && STATE.corpus === "ALL");
      var fillOp = (isSelectedCorpus || isActiveEnd) ? "0.96" : (isDim ? "0.38" : "0.82");

      arcsHtml +=
        '<path class="ce-arc' + (isSelectedCorpus ? " filtered" : "") + (isActiveEnd ? " active" : "") + '"' +
        ' data-corpus="' + esc(cid) + '" d="' + arcPath(outerR, innerR, a.start, a.end) + '"' +
        ' fill="' + esc(a.info.color || "#8fa3c7") + '" fill-opacity="' + fillOp + '"' +
        ' stroke="' + (isActiveEnd ? "#fff6df" : "rgba(8,12,24,0.85)") + '" stroke-width="' + (isActiveEnd ? "1.6" : "1") + '"' +
        ' tabindex="0" role="button" aria-label="Filter collisions for ' + esc(a.info.name) + ' (' + a.count + ')">' +
        '<title>' + esc(a.info.name) + ' · ' + a.count + ' collisions</title></path>';

      var lp = polar(labelR, a.mid);
      var cosA = Math.cos(a.mid);
      var anchor = Math.abs(cosA) < 0.18 ? "middle" : (cosA > 0 ? "start" : "end");
      var shortName = a.info.name.length > 17 ? (a.info.name.slice(0, 16) + "…") : a.info.name;
      labelsHtml +=
        '<text class="ce-arc-label' + (isActiveEnd || isSelectedCorpus ? " active" : "") + '" data-corpus="' + esc(cid) + '"' +
        ' x="' + lp.x.toFixed(1) + '" y="' + (lp.y + 4).toFixed(1) + '" text-anchor="' + anchor + '">' +
        esc(shortName) + ' <tspan class="ce-arc-cnt">(' + a.count + ')</tspan></text>';
    });

    var hubTitle = activeItem
      ? (corpusInfo(activeItem.fromCorpus).name.split(" ")[0] + " ↔ " + corpusInfo(activeItem.toCorpus).name.split(" ")[0])
      : (filtered.length + " Collisions");
    var hubSub = activeItem
      ? (activeItem.tierLabel + " · " + (activeItem.itemType === "bridge" ? "Bridge" : "Signal"))
      : (corpusIds.length + " colliding corpora");

    return (
      '<svg class="ce-ring-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Cross-corpus radial collision ring">' +
        '<defs>' +
          '<radialGradient id="ce-hub-glow" cx="50%" cy="50%" r="50%">' +
            '<stop offset="0%" stop-color="rgba(242,193,78,0.14)"/>' +
            '<stop offset="100%" stop-color="rgba(10,15,30,0)"/>' +
          '</radialGradient>' +
        '</defs>' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + (innerR - 4) + '" fill="url(#ce-hub-glow)" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + (outerR + 8) + '" fill="none" stroke="rgba(255,255,255,0.04)" stroke-width="1" stroke-dasharray="2 6"/>' +
        '<g class="ce-ribbons">' + ribbonsHtml + '</g>' +
        '<g class="ce-arcs">' + arcsHtml + '</g>' +
        '<g class="ce-labels">' + labelsHtml + '</g>' +
        '<g class="ce-hub" data-action="clear-corpus" role="button" tabindex="0" aria-label="Reset corpus filter">' +
          '<circle cx="' + cx + '" cy="' + cy + '" r="54" fill="rgba(8,12,24,0.88)" stroke="rgba(242,193,78,0.28)" stroke-width="1"/>' +
          '<text x="' + cx + '" y="' + (cy - 4) + '" text-anchor="middle" class="ce-hub-main">' + esc(hubTitle) + '</text>' +
          '<text x="' + cx + '" y="' + (cy + 14) + '" text-anchor="middle" class="ce-hub-sub">' + esc(hubSub) + '</text>' +
        '</g>' +
      '</svg>'
    );
  }

  function renderDossierHtml(item) {
    if (!item) {
      return '<div class="ce-dossier-empty">Select any collision ribbon or item from the queue to inspect why these two corpora collide.</div>';
    }
    var cA = corpusInfo(item.fromCorpus);
    var cB = corpusInfo(item.toCorpus);
    var canDiveA = !!LAND_MAP[item.fromCorpus];
    var canDiveB = !!LAND_MAP[item.toCorpus];

    return (
      '<article class="ce-dossier-card">' +
        '<div class="ce-dossier-top">' +
          '<div class="ce-pair-pills">' +
            '<span class="ce-corpus-pill" style="--c:' + esc(cA.color) + '">' + esc(cA.name) + '</span>' +
            '<span class="ce-pair-arrow" aria-hidden="true">↔</span>' +
            '<span class="ce-corpus-pill" style="--c:' + esc(cB.color) + '">' + esc(cB.name) + '</span>' +
          '</div>' +
          renderProofMeter(item) +
        '</div>' +

        '<div class="ce-dossier-meta">' +
          '<span class="ce-meta-chip">' + (item.itemType === "bridge" ? "⚡ Cross-Corpus Bridge" : "◈ Evidence Signal") + '</span>' +
          '<span class="ce-meta-chip">' + esc(item.kind) + '</span>' +
          (item.matchedTerm ? ('<span class="ce-meta-chip ce-meta-gold">Shared term: ' + esc(item.matchedTerm) + '</span>') : '') +
        '</div>' +

        '<div class="ce-ab-grid">' +
          '<div class="ce-side-card" style="--c:' + esc(cA.color) + '">' +
            '<span class="ce-side-kicker">SIDE A · ' + esc(cA.name.toUpperCase()) + '</span>' +
            '<h3 class="ce-side-title">' + esc(item.fromLabel) + '</h3>' +
            '<p class="ce-side-blurb">' + esc(cleanPublicText(cA.blurb || "")) + '</p>' +
            (canDiveA ? ('<button type="button" class="ce-mini-btn" data-dive-corpus="' + esc(item.fromCorpus) + '">◎ Dive into Micro-Cell</button>') : '') +
          '</div>' +
          '<div class="ce-side-card" style="--c:' + esc(cB.color) + '">' +
            '<span class="ce-side-kicker">SIDE B · ' + esc(cB.name.toUpperCase()) + '</span>' +
            '<h3 class="ce-side-title">' + esc(item.toLabel) + '</h3>' +
            '<p class="ce-side-blurb">' + esc(cleanPublicText(cB.blurb || "")) + '</p>' +
            (canDiveB ? ('<button type="button" class="ce-mini-btn" data-dive-corpus="' + esc(item.toCorpus) + '">◎ Dive into Micro-Cell</button>') : '') +
          '</div>' +
        '</div>' +

        '<div class="ce-why-box">' +
          '<span class="ce-why-kicker">WHY THESE TWO CORPORA COLLIDE</span>' +
          '<p class="ce-why-text">' + esc(item.why) + '</p>' +
          '<p class="ce-why-sub"><strong>Evidence status:</strong> ' + esc(item.reason) + ' · <span>Source: ' + esc(item.source) + '</span></p>' +
        '</div>' +
        ((window.__CORPUSWEB_DEPTH__ && window.__CORPUSWEB_DEPTH__.renderCollisionEnrichmentHtml) ? window.__CORPUSWEB_DEPTH__.renderCollisionEnrichmentHtml(item) : "") +

        '<div class="ce-actions">' +
          '<button type="button" class="ce-btn-primary" data-jump-universe="' + esc(item.id) + '">✦ Jump into 3D Universe on this Collision</button>' +
          '<button type="button" class="ce-btn-ghost" data-copy-collision="' + esc(item.id) + '">Copy Collision Link</button>' +
        '</div>' +
      '</article>'
    );
  }

  function render() {
    var host = $("collisions-stage");
    if (!host || !D) return;

    var filtered = getFilteredItems();
    var activeItem = filtered.find(function (x) { return x.id === STATE.selectedId; }) || filtered[0] || null;
    if (activeItem) STATE.selectedId = activeItem.id;

    var bridgeCount = ITEMS.filter(function (x) { return x.itemType === "bridge"; }).length;
    var signalCount = ITEMS.filter(function (x) { return x.itemType === "signal"; }).length;

    // Build corpus options sorted by name
    var corpusOpts = '<option value="ALL">All corpora</option>';
    (D.landmasses || []).forEach(function (lm) {
      var sel = STATE.corpus === lm.id ? " selected" : "";
      corpusOpts += '<option value="' + esc(lm.id) + '"' + sel + '>' + esc(lm.name) + '</option>';
    });

    var queueHtml = filtered.slice(0, 60).map(function (it) {
      var isSel = activeItem && it.id === activeItem.id;
      var cA = corpusInfo(it.fromCorpus), cB = corpusInfo(it.toCorpus);
      return (
        '<button type="button" class="ce-queue-item' + (isSel ? " active" : "") + '" data-select-id="' + esc(it.id) + '">' +
          '<span class="ce-q-dot" style="background:' + it.tierColor + '" aria-hidden="true"></span>' +
          '<span class="ce-q-main">' +
            '<span class="ce-q-pair">' + esc(cA.name) + ' ↔ ' + esc(cB.name) + '</span>' +
            '<span class="ce-q-labels">' + esc(it.fromLabel) + ' · ' + esc(it.toLabel) + '</span>' +
          '</span>' +
          '<span class="ce-q-badge" style="color:' + it.tierColor + '">' + esc(it.tierLabel) + '</span>' +
        '</button>'
      );
    }).join("");

    host.innerHTML =
      '<div class="ce-shell">' +
        '<div class="ce-filter-bar">' +
          '<div class="ce-scope-pills" role="group" aria-label="Collision source">' +
            '<button type="button" class="ce-pill' + (STATE.scope === "all" ? " active" : "") + '" data-scope="all">All Collisions <span>' + ITEMS.length + '</span></button>' +
            '<button type="button" class="ce-pill' + (STATE.scope === "bridges" ? " active" : "") + '" data-scope="bridges">Flagship Bridges <span>' + bridgeCount + '</span></button>' +
            '<button type="button" class="ce-pill' + (STATE.scope === "signals" ? " active" : "") + '" data-scope="signals">Evidence Signals <span>' + signalCount + '</span></button>' +
          '</div>' +
          '<div class="ce-filter-controls">' +
            '<select id="ce-corpus-select" class="cw-select" aria-label="Filter collisions by corpus">' + corpusOpts + '</select>' +
            '<select id="ce-tier-select" class="cw-select" aria-label="Filter collisions by trust level">' +
              '<option value="ALL"' + (STATE.tier === "ALL" ? " selected" : "") + '>All trust levels</option>' +
              '<option value="DOCUMENTED"' + (STATE.tier === "DOCUMENTED" ? " selected" : "") + '>Verified</option>' +
              '<option value="ATTESTED"' + (STATE.tier === "ATTESTED" ? " selected" : "") + '>Cited</option>' +
              '<option value="ASSERTED"' + (STATE.tier === "ASSERTED" ? " selected" : "") + '>Claimed</option>' +
              '<option value="CANDIDATE"' + (STATE.tier === "CANDIDATE" ? " selected" : "") + '>New Lead</option>' +
            '</select>' +
            '<input type="search" id="ce-search-input" class="ce-search" placeholder="Filter collisions…" value="' + esc(STATE.query) + '" aria-label="Filter collisions by keyword">' +
          '</div>' +
        '</div>' +

        '<div class="ce-split">' +
          '<section class="ce-ring-panel" aria-label="Cross-Corpus Collision Ring">' +
            '<div class="ce-panel-head">' +
              '<div><span class="ce-kicker">RADIAL COLLISION MATRIX</span><h2>Where Corpora Intersect</h2></div>' +
              (STATE.corpus !== "ALL"
                ? ('<button type="button" class="ce-reset-chip" data-action="clear-corpus">Filtered: ' + esc(corpusInfo(STATE.corpus).name) + ' ✕</button>')
                : '<span class="ce-hint">Click any arc to filter · Click any ribbon to inspect</span>') +
            '</div>' +
            '<div class="ce-ring-wrap">' + buildRadialSvg(filtered, activeItem) + '</div>' +
          '</section>' +

          '<section class="ce-dossier-panel" aria-label="Side-by-Side Collision Dossier">' +
            renderDossierHtml(activeItem) +
            '<div class="ce-queue-wrap">' +
              '<div class="ce-queue-head">' +
                '<span class="ce-kicker">COLLISION QUEUE</span>' +
                '<span class="ce-queue-count">' + filtered.length + ' matching</span>' +
              '</div>' +
              '<div class="ce-queue-list" role="listbox" aria-label="Matching cross-corpus collisions">' +
                (queueHtml || '<div class="ce-dossier-empty">No collisions match your filters.</div>') +
              '</div>' +
            '</div>' +
          '</section>' +
        '</div>' +
      '</div>';

    bindEvents(host, filtered, activeItem);
  }

  function bindEvents(host, filtered, activeItem) {
    host.querySelectorAll("[data-scope]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        STATE.scope = btn.getAttribute("data-scope") || "all";
        render();
      });
    });

    var cSel = $("ce-corpus-select");
    if (cSel) cSel.addEventListener("change", function () {
      STATE.corpus = cSel.value || "ALL";
      render();
    });

    var tSel = $("ce-tier-select");
    if (tSel) tSel.addEventListener("change", function () {
      STATE.tier = tSel.value || "ALL";
      render();
    });

    var qInp = $("ce-search-input");
    if (qInp) qInp.addEventListener("input", function () {
      STATE.query = qInp.value || "";
      render();
      var fresh = $("ce-search-input");
      if (fresh) { fresh.focus(); try { fresh.setSelectionRange(fresh.value.length, fresh.value.length); } catch (_) {} }
    });

    host.querySelectorAll("[data-corpus]").forEach(function (el) {
      var pick = function () {
        var cid = el.getAttribute("data-corpus");
        STATE.corpus = (STATE.corpus === cid) ? "ALL" : cid;
        render();
      };
      el.addEventListener("click", pick);
      el.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pick(); } });
    });

    host.querySelectorAll("[data-first-id]").forEach(function (el) {
      var pick = function () {
        STATE.selectedId = el.getAttribute("data-first-id");
        render();
      };
      el.addEventListener("click", pick);
      el.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pick(); } });
    });

    host.querySelectorAll("[data-action='clear-corpus']").forEach(function (el) {
      el.addEventListener("click", function () {
        STATE.corpus = "ALL";
        render();
      });
    });

    host.querySelectorAll("[data-select-id]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        STATE.selectedId = btn.getAttribute("data-select-id");
        var picked = ITEMS.find(function (x) { return x.id === STATE.selectedId; });
        if (picked && window.__CORPUSWEB_DEPTH__ && window.__CORPUSWEB_DEPTH__.recordCollisionStep) {
          window.__CORPUSWEB_DEPTH__.recordCollisionStep(picked);
        }
        render();
      });
    });

    host.querySelectorAll("[data-ce-filter-query]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        STATE.query = btn.getAttribute("data-ce-filter-query") || "";
        STATE.scope = "all";
        STATE.corpus = "ALL";
        render();
      });
    });

    host.querySelectorAll("[data-ce-jump-id]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var jid = btn.getAttribute("data-ce-jump-id");
        if (jid && ITEMS.some(function (x) { return x.id === jid; })) {
          STATE.selectedId = jid;
          STATE.scope = "all";
          STATE.corpus = "ALL";
          STATE.tier = "ALL";
          STATE.query = "";
          var picked = ITEMS.find(function (x) { return x.id === jid; });
          if (picked && window.__CORPUSWEB_DEPTH__ && window.__CORPUSWEB_DEPTH__.recordCollisionStep) {
            window.__CORPUSWEB_DEPTH__.recordCollisionStep(picked);
          }
          render();
        }
      });
    });

    host.querySelectorAll("[data-dive-corpus]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cid = btn.getAttribute("data-dive-corpus");
        if (window.__CORPUSWEB_HELIX__ && window.__CORPUSWEB_HELIX__.setMode) {
          window.__CORPUSWEB_HELIX__.setMode("cell", { cellId: cid, resetTrail: true });
        }
      });
    });

    host.querySelectorAll("[data-jump-universe]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-jump-universe");
        var it = ITEMS.find(function (x) { return x.id === id; }) || activeItem;
        if (it && window.__CORPUSWEB_EXPLORER__ && typeof window.__CORPUSWEB_EXPLORER__.jumpToUniverseCollision === "function") {
          window.__CORPUSWEB_EXPLORER__.jumpToUniverseCollision(it);
        } else if (window.__CORPUSWEB_HELIX__ && window.__CORPUSWEB_HELIX__.setMode) {
          window.__CORPUSWEB_HELIX__.setMode("atlas");
        }
      });
    });

    host.querySelectorAll("[data-copy-collision]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-copy-collision");
        var url = window.location.origin + window.location.pathname + "?lens=collisions&bridge=" + encodeURIComponent(id);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).catch(function () {});
        }
        btn.textContent = "Copied Link ✓";
        setTimeout(function () { btn.textContent = "Copy Collision Link"; }, 1800);
      });
    });
  }

  window.__CORPUSWEB_COLLISIONS__ = {
    mount: function (snap) {
      buildDataset(snap);
    },
    render: render,
    selectCollision: function (id) {
      if (id && ITEMS.some(function (x) { return x.id === id; })) {
        STATE.selectedId = id;
        STATE.scope = "all";
        STATE.corpus = "ALL";
        STATE.tier = "ALL";
        STATE.query = "";
      }
      render();
    },
    filterByCorpus: function (cid) {
      STATE.corpus = cid || "ALL";
      STATE.query = "";
      render();
    },
    filterByQuery: function (q, cid) {
      STATE.query = String(q || "").trim();
      STATE.corpus = cid || "ALL";
      STATE.scope = "all";
      render();
    },
    getItems: function () { return ITEMS; }
  };
})();
