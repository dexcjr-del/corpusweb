/* Corpus Web — Pass 4: Interactive Helix (Double-Helix DNA) & Living Cell Views.
   Forward-compatible with D.dna ({ version, cells, bonds, strands }) when exported
   from SQLite, and otherwise synthesizes strictly from live corpus-map-snapshot.json
   (D.bridges, D.fractal.nodes, D.fractal.links, D.fractal.weather_report).
   Zero fabricated data. */
(function () {
  "use strict";

  var ANCHOR_CORPORA = { silas: true, history: true, science: true };
  var ECHO_CORPORA = { confessionals: true, music: true, sigil: true, external: true };
  var TIER_RANK = { DOCUMENTED: 4, ATTESTED: 3, ASSERTED: 2, CANDIDATE: 1, NEGATIVE: 0 };
  var TIER_COLORS = {
    DOCUMENTED: "#f2c14e",
    ATTESTED: "#38d9c0",
    ASSERTED: "#b28dff",
    CANDIDATE: "#e0a458",
    NEGATIVE: "#e06c75"
  };

  var D = null;
  var MODEL = null; // { sourceMode, strands, strandMap, nodeMap, adjMap, hubIds }
  var STATE = {
    mode: "atlas", // "atlas" | "helix" | "cell"
    renderMode: "3d", // "3d" | "2d"
    strandId: "all-bridges",
    tierFilter: "ALL",
    selectedRungId: null,
    cellId: null,
    cellTrail: [] // [{ id, name, corpus }]
  };
  var activeHelix3D = null;
  var activeCell3D = null;
  function destroyHelix3D() {
    if (activeHelix3D) { try { activeHelix3D.destroy(); } catch (_) {} activeHelix3D = null; }
  }
  function destroyCell3D() {
    if (activeCell3D) { try { activeCell3D.destroy(); } catch (_) {} activeCell3D = null; }
  }

  function $(id) { return document.getElementById(id); }
  function M() { return window.__CORPUSWEB_MAP__; }
  function FR() { return window.__CORPUSWEB_FRACTAL__; }
  function EX() { return window.__CORPUSWEB_EXPLORER__; }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function cleanPublicText(s) {
    return String(s == null ? "" : s)
      .replace(/\b[a-z0-9_-]+\.db\b/gi, "corpus store")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function corpusColor(c) {
    if (D && D.landmasses) {
      for (var i = 0; i < D.landmasses.length; i++) {
        if (D.landmasses[i].id === c) return D.landmasses[i].color;
      }
    }
    var fallbacks = {
      silas: "#f2c14e",
      science: "#3fd27a",
      history: "#ff9f43",
      music: "#ff6fb5",
      sigil: "#b28dff",
      confessionals: "#4cc9f0",
      external: "#9aa8c7"
    };
    return fallbacks[c] || "#c2cae0";
  }

  function corpusName(c) {
    if (D && D.landmasses) {
      for (var i = 0; i < D.landmasses.length; i++) {
        if (D.landmasses[i].id === c) return D.landmasses[i].name;
      }
    }
    if (c === "external") return "External / Frontier";
    return c || "Unknown";
  }

  function badge(tier) {
    var t = String(tier || "CANDIDATE").toUpperCase();
    var cls = t === "NEGATIVE" ? "badge-negative" : "badge-" + t.toLowerCase();
    var label = t === "NEGATIVE" ? "0 ROWS · NEGATIVE CHECK" : t;
    return '<span class="badge ' + cls + '">' + esc(label) + "</span>";
  }

  function truncate(s, max) {
    var str = String(s || "");
    return str.length > max ? str.slice(0, max - 1) + "…" : str;
  }

  function announce(msg) {
    var el = $("cw-live-status");
    if (!el) return;
    el.textContent = "";
    setTimeout(function () { el.textContent = msg; }, 20);
  }

  function setHash(hashStr, replace) {
    var next = hashStr ? "#" + hashStr : "";
    if (window.location.hash === next) return;
    var u = window.location.pathname + window.location.search + next;
    try {
      if (replace) history.replaceState(null, "", u);
      else history.pushState(null, "", u);
    } catch (_) {
      window.location.hash = next;
    }
  }

  // ------------------------------------------------------------- 1. FORWARD-COMPATIBLE DNA MODEL
  function findNodeMatch(nodeList, corpus, label) {
    var target = String(label || "").trim().toLowerCase();
    if (!target) return null;
    var best = null;
    for (var i = 0; i < nodeList.length; i++) {
      var n = nodeList[i];
      if (corpus && n.corpus !== corpus) continue;
      var nm = String(n.name || "").trim().toLowerCase();
      if (nm === target) return n;
      if (!best && nm.indexOf(target) !== -1) best = n;
      if (!best && target.indexOf(nm) !== -1 && nm.length >= 4) best = n;
    }
    return best;
  }

  function deriveBondType(kind, tier, scope) {
    var k = String(kind || "").toLowerCase();
    var t = String(tier || "").toUpperCase();
    if (t === "NEGATIVE") return "CONTRADICTS";
    if (k.indexOf("weather") !== -1) return "WEATHER";
    if (k.indexOf("claim") !== -1 && t === "DOCUMENTED") return "CORROBORATES";
    if (k.indexOf("collision") !== -1 || k.indexOf("shared-name") !== -1) return "ECHOES";
    if (k.indexOf("lineage") !== -1 || k.indexOf("citation") !== -1 || k.indexOf("text") !== -1) return "DERIVES_FROM";
    if (scope === "cross" || k.indexOf("bridge") !== -1) return "BRIDGE";
    return "ECHOES";
  }

  function orientEndpoints(aCorpus, aLabel, aNodeId, aRef, bCorpus, bLabel, bNodeId, bRef) {
    var aIsAnchor = !!ANCHOR_CORPORA[aCorpus];
    var bIsAnchor = !!ANCHOR_CORPORA[bCorpus];
    var aIsEcho = !!ECHO_CORPORA[aCorpus];
    var bIsEcho = !!ECHO_CORPORA[bCorpus];

    // Prefer Anchor (Silas/History/Science) on left rail, Echo (Confessionals/Music/Sigil) on right rail
    if (bIsAnchor && !aIsAnchor) {
      return {
        left: { corpus: bCorpus, label: bLabel, nodeId: bNodeId, ref: bRef, rail: "anchor" },
        right: { corpus: aCorpus, label: aLabel, nodeId: aNodeId, ref: aRef, rail: aIsEcho ? "echo" : "anchor" }
      };
    }
    return {
      left: { corpus: aCorpus, label: aLabel, nodeId: aNodeId, ref: aRef, rail: aIsAnchor ? "anchor" : "echo" },
      right: { corpus: bCorpus, label: bLabel, nodeId: bNodeId, ref: bRef, rail: bIsEcho ? "echo" : "anchor" }
    };
  }

  function buildModel(data) {
    var fNodes = (data.fractal && data.fractal.nodes) || [];
    var fLinks = (data.fractal && data.fractal.links) || [];
    var bridges = data.bridges || [];
    var nodeMap = {};
    var i;

    for (i = 0; i < fNodes.length; i++) {
      nodeMap[fNodes[i].id] = fNodes[i];
    }

    // Build adjacency map from fractal links AND bridges
    var adjMap = {};
    function addEdge(fromId, toId, edgeObj) {
      if (!fromId || !toId || fromId === toId) return;
      if (!adjMap[fromId]) adjMap[fromId] = [];
      // Deduplicate by target + label + tier
      for (var k = 0; k < adjMap[fromId].length; k++) {
        var ex = adjMap[fromId][k];
        if (ex.targetId === toId && ex.label === edgeObj.label) return;
      }
      adjMap[fromId].push(edgeObj);
    }

    for (i = 0; i < fLinks.length; i++) {
      var l = fLinks[i];
      var na = nodeMap[l.a];
      var nb = nodeMap[l.b];
      if (!na || !nb) continue;
      var bType = deriveBondType(l.kind, l.tier, l.scope);
      addEdge(l.a, l.b, {
        id: l.id,
        targetId: l.b,
        targetName: nb.name || l.b,
        targetCorpus: nb.corpus,
        tier: String(l.tier || "CANDIDATE").toUpperCase(),
        bondType: bType,
        scope: l.scope || "internal",
        kind: l.kind || "link",
        label: l.label || bType,
        why: l.why || "",
        sources: l.sources || [],
        bridgeId: null
      });
      addEdge(l.b, l.a, {
        id: l.id,
        targetId: l.a,
        targetName: na.name || l.a,
        targetCorpus: na.corpus,
        tier: String(l.tier || "CANDIDATE").toUpperCase(),
        bondType: bType,
        scope: l.scope || "internal",
        kind: l.kind || "link",
        label: l.label || bType,
        why: l.why || "",
        sources: l.sources || [],
        bridgeId: null
      });
    }

    // Parse Trainer's live D.dna v1 spine (if present) without replacing canonical bridge/weather strands
    var dnaStrands = [];
    var dnaMeta = null;
    if (data.dna && Array.isArray(data.dna.strands) && data.dna.strands.length) {
      var dnaCellMap = {};
      (data.dna.cells || []).forEach(function (c) {
        dnaCellMap[c.id] = c;
        if (!nodeMap[c.id]) {
          nodeMap[c.id] = {
            id: c.id,
            name: c.title || c.label || c.name || c.id,
            corpus: c.corpus || "external",
            kind: "dna-cell",
            grade: c.proof_tier || "CANDIDATE",
            summary: c.summary || "",
            source_url: c.source_url || null
          };
        }
      });
      var dnaBondMap = {};
      (data.dna.bonds || []).forEach(function (bo) {
        dnaBondMap[bo.id] = bo;
        var fc = dnaCellMap[bo.from_cell || bo.left_cell_id || bo.from_cell_id];
        var tc = dnaCellMap[bo.to_cell || bo.right_cell_id || bo.to_cell_id];
        if (fc && tc && fc.id !== tc.id) {
          var bt = bo.bond_type || bo.type || deriveBondType(bo.kind, bo.tier, "cross");
          var bTier = String(bo.tier || bo.proof_tier || "CANDIDATE").toUpperCase();
          var bScore = bo.score != null ? (bo.score <= 1 ? Math.round(bo.score * 100) : Math.round(bo.score)) : null;
          addEdge(fc.id, tc.id, {
            id: bo.id,
            targetId: tc.id,
            targetName: tc.title || tc.name || tc.id,
            targetCorpus: tc.corpus || "external",
            tier: bTier,
            bondType: bt,
            scope: fc.corpus !== tc.corpus ? "cross" : "internal",
            kind: "dna-bond",
            label: bo.matched_term || bt,
            why: bo.evidence_quote || bo.why || "",
            sources: fc.source_url ? [fc.source_url] : [],
            bridgeId: bo.bridge_id || null,
            score: bScore
          });
          addEdge(tc.id, fc.id, {
            id: bo.id,
            targetId: fc.id,
            targetName: fc.title || fc.name || fc.id,
            targetCorpus: fc.corpus || "external",
            tier: bTier,
            bondType: bt,
            scope: fc.corpus !== tc.corpus ? "cross" : "internal",
            kind: "dna-bond",
            label: bo.matched_term || bt,
            why: bo.evidence_quote || bo.why || "",
            sources: tc.source_url ? [tc.source_url] : [],
            bridgeId: bo.bridge_id || null,
            score: bScore
          });
        }
      });

      dnaStrands = data.dna.strands.map(function (st) {
        var rawRungs = st.rung_bond_ids || st.rungs || st.bond_ids || [];
        var rungs = rawRungs.map(function (r, idx) {
          var bond = typeof r === "string" ? dnaBondMap[r] : r;
          if (!bond) return null;
          var lc = dnaCellMap[bond.from_cell || bond.left_cell_id || bond.from_cell_id] || {};
          var rc = dnaCellMap[bond.to_cell || bond.right_cell_id || bond.to_cell_id] || {};
          // Respect cell.rail ("ANCHOR" vs "ECHO") when orienting left/right
          if (lc.rail === "ECHO" && rc.rail === "ANCHOR") {
            var tmp = lc; lc = rc; rc = tmp;
          }
          var rawScore = bond.collision_score != null ? bond.collision_score : bond.score;
          var normScore = rawScore != null ? (rawScore <= 1 ? Math.round(rawScore * 100) : Math.round(rawScore)) : null;
          return {
            id: bond.id || (st.id + ":rung:" + idx),
            tier: String(bond.tier || bond.proof_tier || "CANDIDATE").toUpperCase(),
            bondType: bond.bond_type || bond.type || deriveBondType(bond.kind, bond.tier, "cross"),
            score: normScore,
            term: bond.matched_term || bond.label || bond.motif || bond.bond_type || "",
            why: bond.evidence_quote || bond.why || "",
            tierReason: bond.tier_reason || "",
            source: bond.source || lc.source_url || rc.source_url || "",
            evidence: bond.evidence || [],
            bridgeId: bond.bridge_id || null,
            left: {
              corpus: lc.corpus || bond.left_corpus || "silas",
              label: lc.title || lc.label || lc.name || bond.left_label || "Anchor",
              nodeId: lc.fractal_node_id || lc.id || null,
              ref: lc.source_url || lc.citation || lc.ref || null
            },
            right: {
              corpus: rc.corpus || bond.right_corpus || "sigil",
              label: rc.title || rc.label || rc.name || bond.right_label || "Echo",
              nodeId: rc.fractal_node_id || rc.id || null,
              ref: rc.source_url || rc.citation || rc.ref || null
            }
          };
        }).filter(Boolean);
        return {
          id: st.id,
          name: st.title || st.name || st.id,
          subtitle: st.motif ? ("Live SQLite DNA motif strand: " + st.motif + " (" + rungs.length + " graded bonds)") : (st.subtitle || ""),
          rungs: rungs,
          isDnaSpine: true
        };
      }).filter(function (st) { return st.rungs.length > 0; });

      dnaStrands.sort(function (a, b) { return b.rungs.length - a.rungs.length; });
      dnaMeta = {
        cells: (data.dna.cells || []).length,
        bonds: (data.dna.bonds || []).length,
        strands: dnaStrands.length
      };
    }

    // Synthesize strictly from live snapshot data (bridges + fractal links + weather_report)
    var bridgeRungs = bridges.map(function (b) {
      // Try matching fractal link or fractal nodes for real cell jumping
      var fromNode = findNodeMatch(fNodes, b.from_corpus, b.from_label) || nodeMap[b.from_corpus] || null;
      var toNode = findNodeMatch(fNodes, b.to_corpus, b.to_label) || nodeMap[b.to_corpus] || null;

      // Also record bridge connectivity into adjMap so Cell View reflects bridges directly
      if (fromNode && toNode && fromNode.id !== toNode.id) {
        var bType = deriveBondType(b.kind, b.tier, "cross");
        addEdge(fromNode.id, toNode.id, {
          id: b.id,
          targetId: toNode.id,
          targetName: toNode.name || b.to_label,
          targetCorpus: toNode.corpus,
          tier: String(b.tier || "CANDIDATE").toUpperCase(),
          bondType: bType,
          scope: "cross",
          kind: b.kind || "bridge",
          label: b.from_label + " ↔ " + b.to_label,
          why: b.why || "",
          sources: b.source ? [b.source] : [],
          bridgeId: b.id,
          score: b.collision_score != null ? b.collision_score : null
        });
        addEdge(toNode.id, fromNode.id, {
          id: b.id,
          targetId: fromNode.id,
          targetName: fromNode.name || b.from_label,
          targetCorpus: fromNode.corpus,
          tier: String(b.tier || "CANDIDATE").toUpperCase(),
          bondType: bType,
          scope: "cross",
          kind: b.kind || "bridge",
          label: b.to_label + " ↔ " + b.from_label,
          why: b.why || "",
          sources: b.source ? [b.source] : [],
          bridgeId: b.id,
          score: b.collision_score != null ? b.collision_score : null
        });
      }

      var oriented = orientEndpoints(
        b.from_corpus, b.from_label, fromNode ? fromNode.id : null, b.from_ref,
        b.to_corpus, b.to_label, toNode ? toNode.id : null, b.to_ref
      );

      var sharedTerm = (String(b.from_label || "").toLowerCase() === String(b.to_label || "").toLowerCase())
        ? b.from_label
        : (b.kind ? String(b.kind).replace(/[_-]/g, " ") : "bridge");

      return {
        id: b.id,
        tier: String(b.tier || "CANDIDATE").toUpperCase(),
        bondType: deriveBondType(b.kind, b.tier, "cross"),
        score: b.collision_score != null ? b.collision_score : null,
        term: sharedTerm,
        why: b.why || "",
        tierReason: b.tier_reason || "",
        source: b.source || "",
        evidence: b.evidence || [],
        storeGrade: b.store_grade || null,
        storeStatus: b.store_status || null,
        origin: b.origin || null,
        touchesSilas: !!b.touches_silas,
        bridgeId: b.id,
        left: oriented.left,
        right: oriented.right
      };
    });

    bridgeRungs.sort(function (a, b) {
      var tr = (TIER_RANK[b.tier] || 0) - (TIER_RANK[a.tier] || 0);
      if (tr !== 0) return tr;
      var sc = (b.score != null ? b.score : -1) - (a.score != null ? a.score : -1);
      if (sc !== 0) return sc;
      return String(a.id).localeCompare(String(b.id));
    });

    var silasRungs = bridgeRungs.filter(function (r) {
      return r.touchesSilas || r.left.corpus === "silas" || r.right.corpus === "silas";
    });

    var scoredRungs = bridgeRungs.filter(function (r) { return r.score != null; });

    // Real DOCUMENTED & ATTESTED fractal links spine
    var docLinks = fLinks.filter(function (l) {
      var t = String(l.tier || "").toUpperCase();
      return t === "DOCUMENTED" || t === "ATTESTED" || t === "ASSERTED";
    });
    docLinks.sort(function (a, b) {
      return (TIER_RANK[String(b.tier || "").toUpperCase()] || 0) - (TIER_RANK[String(a.tier || "").toUpperCase()] || 0);
    });
    var docRungs = docLinks.slice(0, 24).map(function (l) {
      var na = nodeMap[l.a] || { id: l.a, name: l.a, corpus: "music" };
      var nb = nodeMap[l.b] || { id: l.b, name: l.b, corpus: "music" };
      var oriented = orientEndpoints(
        na.corpus, na.name || l.a, na.id, null,
        nb.corpus, nb.name || l.b, nb.id, null
      );
      return {
        id: "flink:" + l.id,
        tier: String(l.tier || "DOCUMENTED").toUpperCase(),
        bondType: deriveBondType(l.kind, l.tier, l.scope),
        score: null,
        term: l.label || l.kind || "claim",
        why: l.why || "",
        tierReason: "Recorded in live corpus fractal links (" + (l.tier_label || l.tier) + ").",
        source: (l.sources || []).join(" · "),
        evidence: (l.sources || []).map(function (s) {
          return { corpus: na.corpus, source: s, matched_term: l.label || na.name };
        }),
        bridgeId: null,
        left: oriented.left,
        right: oriented.right
      };
    });

    // Weather Honesty Check strand: real negative zero-checks + real weather links
    var weatherRungs = [];
    var wr = data.fractal && data.fractal.weather_report;
    if (wr) {
      var negChecks = [
        { id: "wx-neg-haarp", term: "HAARP", found: !!wr.haarp_found, note: "Zero rows in any corpus store mention HAARP. Recorded as an honest negative check rather than an invented link." },
        { id: "wx-neg-cloud", term: "Cloud seeding", found: !!wr.cloud_seeding_found, note: "Zero rows in any corpus store mention cloud seeding." },
        { id: "wx-neg-chemtrails", term: "Chemtrails", found: !!wr.chemtrails_found, note: "Zero rows in any corpus store mention chemtrails." }
      ];
      negChecks.forEach(function (nc) {
        weatherRungs.push({
          id: nc.id,
          tier: nc.found ? "CANDIDATE" : "NEGATIVE",
          bondType: "CONTRADICTS",
          score: null,
          term: nc.term + " · 0 rows",
          why: nc.note,
          tierReason: (wr.notes || []).join(" "),
          source: "weather_report · honesty verification",
          evidence: [],
          bridgeId: null,
          isNegative: !nc.found,
          left: { corpus: "science", label: "Science / History check", nodeId: "history:domain:weather-forecasting", ref: null },
          right: { corpus: "confessionals", label: nc.term + " query", nodeId: "conf:weather", ref: null }
        });
      });

      var wxLinks = fLinks.filter(function (l) { return l.kind === "weather-bridge"; });
      wxLinks.forEach(function (l) {
        var na = nodeMap[l.a] || { id: l.a, name: l.a, corpus: "confessionals" };
        var nb = nodeMap[l.b] || { id: l.b, name: l.b, corpus: "history" };
        var oriented = orientEndpoints(
          na.corpus, na.name || l.a, na.id, null,
          nb.corpus, nb.name || l.b, nb.id, null
        );
        weatherRungs.push({
          id: "wxlink:" + l.id,
          tier: String(l.tier || "CANDIDATE").toUpperCase(),
          bondType: "WEATHER",
          score: null,
          term: l.label || "weather link",
          why: l.why || "Live weather-related episode linked to History / Time Weather forecasting domain.",
          tierReason: "Verified live cross-link in weather_report (CANDIDATE until graded).",
          source: (l.sources || []).join(" · "),
          evidence: (l.sources || []).map(function (s) {
            return { corpus: na.corpus, source: s, matched_term: na.name || l.label };
          }),
          bridgeId: null,
          left: oriented.left,
          right: oriented.right
        });
      });
    }

    var strands = [
      {
        id: "all-bridges",
        name: "All Verified Bridges",
        subtitle: "All " + bridgeRungs.length + " live cross-corpus bridges sorted by proof tier and collision score.",
        rungs: bridgeRungs
      },
      {
        id: "silas-anchor",
        name: "Silas Sovereign Strand",
        subtitle: silasRungs.length + " live bridges pairing primary Silas scripture anchors against cultural & confessional echoes.",
        rungs: silasRungs
      },
      {
        id: "top-collisions",
        name: "Top Scored Collisions",
        subtitle: scoredRungs.length + " discovery-engine shared-name collisions with live scores (84–92) and matched evidence rows.",
        rungs: scoredRungs
      },
      {
        id: "documented-claims",
        name: "Documented Claim Spine",
        subtitle: "Top " + docRungs.length + " live DOCUMENTED, ATTESTED & ASSERTED claim bonds across the corpus stores.",
        rungs: docRungs
      }
    ];

    if (weatherRungs.length) {
      strands.push({
        id: "weather-honesty",
        name: "Weather Honesty Check",
        subtitle: "Honest negative checks (HAARP 0 · Cloud seeding 0 · Chemtrails 0) alongside " + (weatherRungs.length - 3) + " real weather cross-links.",
        rungs: weatherRungs
      });
    }

    return finalizeModel("snapshot-live", strands, nodeMap, adjMap);
  }

  function finalizeModel(sourceMode, strands, nodeMap, adjMap, dnaStrands, dnaMeta) {
    var strandMap = {};
    strands.forEach(function (st) { strandMap[st.id] = st; });
    (dnaStrands || []).forEach(function (st) { strandMap[st.id] = st; });

    // Rank top hub cells by cross-corpus connectivity + total bonds
    var hubIds = Object.keys(adjMap).sort(function (a, b) {
      var ea = adjMap[a] || [];
      var eb = adjMap[b] || [];
      var ca = ea.filter(function (x) { return x.scope === "cross"; }).length;
      var cb = eb.filter(function (x) { return x.scope === "cross"; }).length;
      var sa = ca * 4 + ea.length;
      var sb = cb * 4 + eb.length;
      return sb - sa;
    }).slice(0, 24);

    return {
      sourceMode: sourceMode,
      strands: strands,
      dnaStrands: dnaStrands || [],
      dnaMeta: dnaMeta || null,
      strandMap: strandMap,
      nodeMap: nodeMap,
      adjMap: adjMap,
      hubIds: hubIds
    };
  }

  function getStrandsForNode(nodeId) {
    if (!MODEL || !nodeId) return [];
    var hits = [];
    MODEL.strands.forEach(function (st) {
      var matchRung = null;
      for (var i = 0; i < st.rungs.length; i++) {
        var r = st.rungs[i];
        if (r.left.nodeId === nodeId || r.right.nodeId === nodeId) {
          matchRung = r;
          break;
        }
      }
      if (matchRung) hits.push({ strand: st, rung: matchRung });
    });
    return hits;
  }

  // ------------------------------------------------------------- 2. MODE SWITCHING
  function setMode(mode, opts) {
    opts = opts || {};
    if (mode !== "atlas" && mode !== "helix" && mode !== "cell") mode = "atlas";
    STATE.mode = mode;

    // Update segmented switcher buttons
    var btns = document.querySelectorAll("#cw-mode-switcher .mode-btn");
    btns.forEach(function (btn) {
      var active = btn.getAttribute("data-mode") === mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    // Toggle stage surfaces
    var mapSvg = $("map-svg");
    var mapEmpty = $("map-empty");
    var landList = $("landmass-list");
    var drillNav = $("drill-nav");
    var tierBar = $("tier-bar");
    var helixStage = $("helix-stage");
    var cellStage = $("cell-stage");
    var zoomBar = document.querySelector(".zoom-controls");

    if (mapSvg) mapSvg.hidden = mode !== "atlas";
    if (landList) landList.hidden = mode !== "atlas";
    if (mapEmpty && mode !== "atlas") mapEmpty.hidden = true;
    if (drillNav) drillNav.hidden = mode !== "atlas";
    if (tierBar) tierBar.hidden = mode !== "atlas";
    if (zoomBar) zoomBar.hidden = mode !== "atlas";
    if (helixStage) helixStage.hidden = mode !== "helix";
    if (cellStage) cellStage.hidden = mode !== "cell";

    document.body.setAttribute("data-cw-mode", mode);

    if (mode === "helix") {
      if (opts.strandId && MODEL && MODEL.strandMap[opts.strandId]) {
        STATE.strandId = opts.strandId;
      }
      if (opts.rungId) {
        STATE.selectedRungId = opts.rungId;
      }
      renderHelixView();
      if (!opts.silent) {
        var h = STATE.strandId === "all-bridges" && !STATE.selectedRungId
          ? "view=helix"
          : "helix=" + encodeURIComponent(STATE.strandId) + (STATE.selectedRungId ? "&rung=" + encodeURIComponent(STATE.selectedRungId) : "");
        setHash(h, !!opts.replace);
      }
      announce("Switched to Helix DNA view: " + (MODEL && MODEL.strandMap[STATE.strandId] ? MODEL.strandMap[STATE.strandId].name : ""));
    } else if (mode === "cell") {
      var targetId = opts.cellId || STATE.cellId || pickDefaultCellId();
      openCell(targetId, { silent: !!opts.silent, replace: !!opts.replace, resetTrail: !!opts.resetTrail });
    } else {
      // Back to Atlas
      if (!opts.silent && (
        window.location.hash.indexOf("#view=helix") === 0 ||
        window.location.hash.indexOf("#helix=") === 0 ||
        window.location.hash.indexOf("#view=cell") === 0 ||
        window.location.hash.indexOf("#cell=") === 0
      )) {
        setHash("", !!opts.replace);
      }
      announce("Switched to Atlas collision map view");
    }
  }

  function pickDefaultCellId() {
    if (!MODEL) return "silas";
    if (MODEL.nodeMap["silas:node:person:The-serpent"]) return "silas:node:person:The-serpent";
    if (MODEL.hubIds && MODEL.hubIds.length) return MODEL.hubIds[0];
    return "silas";
  }

  // ------------------------------------------------------------- 3. HELIX VIEW (DOUBLE-HELIX SVG)
  function renderHelixView() {
    var stage = $("helix-stage");
    if (!stage || !MODEL) return;

    var strand = MODEL.strandMap[STATE.strandId] || MODEL.strands[0];
    if (!strand) return;
    STATE.strandId = strand.id;

    // Count rungs per tier for filter bar
    var counts = { ALL: strand.rungs.length, DOCUMENTED: 0, ATTESTED: 0, ASSERTED: 0, CANDIDATE: 0, NEGATIVE: 0 };
    strand.rungs.forEach(function (r) {
      if (counts[r.tier] != null) counts[r.tier]++;
    });

    var filteredRungs = strand.rungs.filter(function (r) {
      return STATE.tierFilter === "ALL" || r.tier === STATE.tierFilter;
    });

    // Ensure selected rung exists in filtered list or pick first for inspector if inspector is blank
    var activeRung = null;
    if (STATE.selectedRungId) {
      activeRung = filteredRungs.find(function (r) { return r.id === STATE.selectedRungId; }) || null;
    }

    // Build Strand selector pills
    var strandPillsHtml = MODEL.strands.map(function (st) {
      var active = st.id === strand.id;
      return '<button type="button" class="helix-strand-pill' + (active ? " active" : "") + '" data-strand-id="' + esc(st.id) + '" aria-pressed="' + (active ? "true" : "false") + '">' +
        '<span>' + esc(st.name) + '</span>' +
        '<span class="helix-pill-count">' + st.rungs.length + '</span>' +
      '</button>';
    }).join("");

    // Build Tier filter pills
    var tierOrder = ["ALL", "DOCUMENTED", "ATTESTED", "ASSERTED", "CANDIDATE"];
    if (counts.NEGATIVE > 0) tierOrder.push("NEGATIVE");
    var tierBtnsHtml = tierOrder.map(function (t) {
      var active = STATE.tierFilter === t;
      var label = t === "ALL" ? "All" : (t === "NEGATIVE" ? "0-Row Checks" : t);
      return '<button type="button" class="helix-tier-btn ht-' + t.toLowerCase() + (active ? " active" : "") + '" data-helix-tier="' + t + '" aria-pressed="' + (active ? "true" : "false") + '">' +
        (t !== "ALL" ? '<i class="swatch"></i>' : "") +
        esc(label) + ' <span class="tier-count">' + counts[t] + '</span>' +
      '</button>';
    }).join("");

    // Summary strip
    var summaryParts = [filteredRungs.length + " of " + strand.rungs.length + " rungs"];
    if (counts.DOCUMENTED) summaryParts.push(counts.DOCUMENTED + " DOCUMENTED");
    if (counts.ATTESTED) summaryParts.push(counts.ATTESTED + " ATTESTED");
    if (counts.ASSERTED) summaryParts.push(counts.ASSERTED + " ASSERTED");
    if (counts.CANDIDATE) summaryParts.push(counts.CANDIDATE + " CANDIDATE");
    if (counts.NEGATIVE) summaryParts.push(counts.NEGATIVE + " NEGATIVE CHECKS");

    destroyHelix3D();

    // Optional compact selector for live D.dna motif strands
    var dnaSelectHtml = "";
    if (MODEL.dnaStrands && MODEL.dnaStrands.length) {
      var isDnaSelected = !!strand.isDnaSpine;
      var dnaOpts = MODEL.dnaStrands.map(function (ds) {
        return '<option value="' + esc(ds.id) + '"' + (ds.id === strand.id ? " selected" : "") + '>' +
          esc(ds.name + " (" + ds.rungs.length + ")") +
        '</option>';
      }).join("");
      dnaSelectHtml =
        '<select id="helix-dna-select" class="cw-select helix-dna-select' + (isDnaSelected ? " active" : "") + '" aria-label="Select live SQLite DNA motif strand">' +
          '<option value="">DNA Spine Motifs (' + MODEL.dnaStrands.length + ')…</option>' +
          dnaOpts +
        '</select>';
    }

    var badgeText = MODEL.dnaMeta
      ? ("Live D.dna · " + MODEL.dnaMeta.cells + " Cells · " + MODEL.dnaMeta.strands + " Strands")
      : "Live Snapshot · DNA Ready";

    var use3D = STATE.renderMode === "3d" && !!window.__CORPUSWEB_HELIX3D__;
    var bodyHtml = use3D
      ? '<div id="helix-3d-host" class="helix-3d-host"></div>'
      : '<div class="helix-2d-bar">' +
          '<span class="helix-2d-note">2D Schematic View</span>' +
          '<div class="h3d-dim-toggle" role="group" aria-label="Switch between 3D and 2D view">' +
            '<button type="button" class="h3d-dim-btn" data-helix-dim="3d" aria-pressed="false">3D</button>' +
            '<button type="button" class="h3d-dim-btn active" data-helix-dim="2d" aria-pressed="true">2D</button>' +
          '</div>' +
        '</div>' +
        '<div class="helix-canvas-scroll">' + buildHelixSvg(filteredRungs, activeRung ? activeRung.id : null) + '</div>';

    stage.innerHTML =
      '<div class="helix-controls">' +
        '<div class="helix-strand-bar" role="group" aria-label="Select DNA strand">' + strandPillsHtml + dnaSelectHtml + '</div>' +
        '<div class="helix-filter-row">' +
          '<div class="helix-tier-bar" role="group" aria-label="Filter helix rungs by proof tier">' + tierBtnsHtml + '</div>' +
          '<span class="helix-source-badge">' + esc(badgeText) + '</span>' +
        '</div>' +
        '<div class="helix-summary-strip">' +
          '<strong>' + esc(strand.name) + '</strong>' +
          '<span class="helix-summary-sep" aria-hidden="true">·</span>' +
          '<span>' + esc(summaryParts.join(" · ")) + '</span>' +
          '<span class="helix-summary-sub">' + esc(strand.subtitle) + '</span>' +
        '</div>' +
      '</div>' +
      bodyHtml;

    // Bind strand pills
    stage.querySelectorAll("[data-strand-id]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        STATE.strandId = btn.getAttribute("data-strand-id");
        STATE.tierFilter = "ALL";
        STATE.selectedRungId = null;
        renderHelixView();
        setHash("helix=" + encodeURIComponent(STATE.strandId));
        var st = MODEL.strandMap[STATE.strandId];
        if (st && st.rungs.length) selectHelixRung(st.rungs[0].id, true);
      });
    });

    // Bind DNA spine motif selector
    var dnaSel = $("helix-dna-select");
    if (dnaSel) {
      dnaSel.addEventListener("change", function () {
        if (!dnaSel.value) return;
        STATE.strandId = dnaSel.value;
        STATE.tierFilter = "ALL";
        STATE.selectedRungId = null;
        renderHelixView();
        setHash("helix=" + encodeURIComponent(STATE.strandId));
        var st = MODEL.strandMap[STATE.strandId];
        if (st && st.rungs.length) selectHelixRung(st.rungs[0].id, true);
      });
    }

    // Bind tier filter buttons
    stage.querySelectorAll("[data-helix-tier]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        STATE.tierFilter = btn.getAttribute("data-helix-tier");
        renderHelixView();
      });
    });

    if (use3D) {
      var host3d = $("helix-3d-host");
      var initRungId = activeRung ? activeRung.id : (filteredRungs.length ? filteredRungs[0].id : null);
      activeHelix3D = window.__CORPUSWEB_HELIX3D__.mountHelix3D(host3d, {
        rungs: filteredRungs,
        activeRungId: initRungId,
        corpusColor: corpusColor,
        corpusName: corpusName,
        onSelectRung: function (rid) { selectHelixRung(rid, false); },
        onSwitch2D: function () {
          STATE.renderMode = "2d";
          renderHelixView();
        }
      });
    } else {
      // Bind 2D -> 3D button
      stage.querySelectorAll('[data-helix-dim="3d"]').forEach(function (btn) {
        btn.addEventListener("click", function () {
          STATE.renderMode = "3d";
          renderHelixView();
        });
      });

      // Bind 2D rung clicks
      stage.querySelectorAll("[data-rung-id]").forEach(function (el) {
        var activate = function (e) {
          if (e.target && e.target.closest && e.target.closest("[data-cell-jump]")) return;
          selectHelixRung(el.getAttribute("data-rung-id"), false);
        };
        el.addEventListener("click", activate);
        el.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(e); }
        });
      });

      // Bind 2D nucleotide endpoint clicks -> jump to Cell View
      stage.querySelectorAll("[data-cell-jump]").forEach(function (el) {
        var jump = function (e) {
          e.stopPropagation();
          var nid = el.getAttribute("data-cell-jump");
          if (nid) setMode("cell", { cellId: nid });
        };
        el.addEventListener("click", jump);
        el.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); jump(e); }
        });
      });
    }

    // Sync inspector with active rung (or first rung so inspector is immediately informative)
    if (activeRung) {
      renderRungInspector(activeRung, strand);
    } else if (filteredRungs.length) {
      STATE.selectedRungId = filteredRungs[0].id;
      highlightActiveRungSvg(STATE.selectedRungId);
      renderRungInspector(filteredRungs[0], strand);
    } else {
      renderEmptyHelixInspector(strand);
    }
  }

  function buildHelixSvg(rungs, activeRungId) {
    if (!rungs.length) {
      return '<div class="helix-empty">No rungs match the <strong>' + esc(STATE.tierFilter) + '</strong> proof tier in this strand. Select <strong>All</strong> to view every live rung.</div>';
    }

    var W = 900;
    var topPad = 74;
    var rowH = 56;
    var bottomPad = 48;
    var H = Math.max(360, topPad + rungs.length * rowH + bottomPad);

    var cx = W / 2;
    var amp = 148; // horizontal amplitude of the twin rails
    var freq = 0.56; // gentle sinusoidal twist

    // Sample smooth twin rails
    var railA = [];
    var railB = [];
    var steps = Math.max(60, rungs.length * 10);
    var yStart = topPad - 22;
    var yEnd = topPad + (rungs.length - 1) * rowH + 26;
    for (var s = 0; s <= steps; s++) {
      var t = s / steps;
      var y = yStart + t * (yEnd - yStart);
      var phase = ((y - topPad) / rowH) * freq;
      var xL = cx - amp * (0.72 + 0.28 * Math.cos(phase));
      var xR = cx + amp * (0.72 + 0.28 * Math.cos(phase));
      // Add subtle twisting wave offset
      var wave = Math.sin(phase) * 28;
      railA.push((xL + wave).toFixed(1) + "," + y.toFixed(1));
      railB.push((xR - wave).toFixed(1) + "," + y.toFixed(1));
    }

    var defs =
      '<defs>' +
        '<linearGradient id="hx-rail-anchor" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="#f2c14e" stop-opacity="0.9"/>' +
          '<stop offset="50%" stop-color="#3fd27a" stop-opacity="0.7"/>' +
          '<stop offset="100%" stop-color="#ff9f43" stop-opacity="0.9"/>' +
        '</linearGradient>' +
        '<linearGradient id="hx-rail-echo" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="#4cc9f0" stop-opacity="0.9"/>' +
          '<stop offset="50%" stop-color="#b28dff" stop-opacity="0.75"/>' +
          '<stop offset="100%" stop-color="#ff6fb5" stop-opacity="0.9"/>' +
        '</linearGradient>' +
        '<filter id="hx-glow" x="-30%" y="-30%" width="160%" height="160%">' +
          '<feGaussianBlur stdDeviation="3.5" result="b"/>' +
          '<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>' +
        '</filter>' +
      '</defs>';

    // Header labels for the two rails
    var headerSvg =
      '<g class="hx-rail-headers">' +
        '<text x="' + (cx - amp - 18) + '" y="26" text-anchor="end" class="hx-rail-kicker hx-anchor-kicker">VERIFIED ANCHOR RAIL</text>' +
        '<text x="' + (cx - amp - 18) + '" y="43" text-anchor="end" class="hx-rail-sub">Silas · History · Science</text>' +
        '<text x="' + cx + '" y="34" text-anchor="middle" class="hx-rail-mid">BASE-PAIR RUNGS</text>' +
        '<text x="' + (cx + amp + 18) + '" y="26" text-anchor="start" class="hx-rail-kicker hx-echo-kicker">WITNESS &amp; ECHO RAIL</text>' +
        '<text x="' + (cx + amp + 18) + '" y="43" text-anchor="start" class="hx-rail-sub">Confessionals · Music · Pop / Culture</text>' +
      '</g>';

    // Twin sinusoidal backbone paths
    var railsSvg =
      '<g class="hx-backbones" aria-hidden="true">' +
        '<polyline points="' + railA.join(" ") + '" fill="none" stroke="url(#hx-rail-anchor)" stroke-width="5" stroke-opacity="0.18" filter="url(#hx-glow)"/>' +
        '<polyline points="' + railA.join(" ") + '" fill="none" stroke="url(#hx-rail-anchor)" stroke-width="2.4" stroke-linecap="round"/>' +
        '<polyline points="' + railB.join(" ") + '" fill="none" stroke="url(#hx-rail-echo)" stroke-width="5" stroke-opacity="0.18" filter="url(#hx-glow)"/>' +
        '<polyline points="' + railB.join(" ") + '" fill="none" stroke="url(#hx-rail-echo)" stroke-width="2.4" stroke-linecap="round"/>' +
      '</g>';

    // Build rungs
    var rungsSvg = rungs.map(function (r, idx) {
      var y = topPad + idx * rowH;
      var phase = idx * freq;
      var wave = Math.sin(phase) * 28;
      var xL = cx - amp * (0.72 + 0.28 * Math.cos(phase)) + wave;
      var xR = cx + amp * (0.72 + 0.28 * Math.cos(phase)) - wave;
      var colL = corpusColor(r.left.corpus);
      var colR = corpusColor(r.right.corpus);
      var tierCol = TIER_COLORS[r.tier] || TIER_COLORS.CANDIDATE;
      var isActive = r.id === activeRungId;
      var isDashed = r.tier === "CANDIDATE";
      var isNeg = r.tier === "NEGATIVE";

      var lineMarkup = "";
      if (isNeg) {
        // Broken crimson/slate rung with gap in center
        var gapL = cx - 44;
        var gapR = cx + 44;
        lineMarkup =
          '<line x1="' + xL.toFixed(1) + '" y1="' + y + '" x2="' + gapL + '" y2="' + y + '" stroke="' + tierCol + '" stroke-width="2.4" stroke-dasharray="5 4" stroke-opacity="0.85"/>' +
          '<line x1="' + gapR + '" y1="' + y + '" x2="' + xR.toFixed(1) + '" y2="' + y + '" stroke="' + tierCol + '" stroke-width="2.4" stroke-dasharray="5 4" stroke-opacity="0.85"/>';
      } else {
        lineMarkup =
          '<line class="hx-rung-glow" x1="' + xL.toFixed(1) + '" y1="' + y + '" x2="' + xR.toFixed(1) + '" y2="' + y + '" stroke="' + tierCol + '" stroke-width="' + (isActive ? 7 : 4) + '" stroke-opacity="' + (isActive ? 0.34 : 0.14) + '" ' + (isDashed ? 'stroke-dasharray="7 5"' : "") + '/>' +
          '<line class="hx-rung-line" x1="' + xL.toFixed(1) + '" y1="' + y + '" x2="' + xR.toFixed(1) + '" y2="' + y + '" stroke="' + tierCol + '" stroke-width="' + (isActive ? 3.2 : 2.3) + '" ' + (isDashed ? 'stroke-dasharray="7 5"' : "") + '/>';
      }

      // Center pill text: score badge if present, else concise term
      var pillText = r.score != null
        ? truncate(r.term, 18) + " · " + r.score
        : (isNeg ? "0 ROWS · BREAK" : truncate(r.term, 22));
      var pillW = Math.min(200, Math.max(88, pillText.length * 6.8 + 22));

      var leftNodeAttr = r.left.nodeId
        ? ' data-cell-jump="' + esc(r.left.nodeId) + '" tabindex="0" role="button" aria-label="Inspect cell ' + esc(r.left.label) + ' (' + esc(corpusName(r.left.corpus)) + ')"'
        : "";
      var rightNodeAttr = r.right.nodeId
        ? ' data-cell-jump="' + esc(r.right.nodeId) + '" tabindex="0" role="button" aria-label="Inspect cell ' + esc(r.right.label) + ' (' + esc(corpusName(r.right.corpus)) + ')"'
        : "";

      return (
        '<g class="hx-rung' + (isActive ? " active" : "") + ' tier-' + r.tier.toLowerCase() + '" data-rung-id="' + esc(r.id) + '" tabindex="0" role="button" aria-label="Rung: ' + esc(r.left.label) + ' paired with ' + esc(r.right.label) + ', tier ' + esc(r.tier) + '">' +
          '<rect class="hx-rung-hit" x="12" y="' + (y - 24) + '" width="' + (W - 24) + '" height="48" rx="10"/>' +
          lineMarkup +
          // Center rung badge
          '<g class="hx-rung-pill">' +
            '<rect x="' + (cx - pillW / 2).toFixed(1) + '" y="' + (y - 12) + '" width="' + pillW.toFixed(1) + '" height="24" rx="12" fill="#090f1f" stroke="' + tierCol + '" stroke-width="' + (isActive ? 1.8 : 1.1) + '" stroke-opacity="' + (isActive ? 0.95 : 0.65) + '"/>' +
            '<text x="' + cx + '" y="' + (y + 4) + '" text-anchor="middle" class="hx-pill-text" fill="' + (isActive ? "#ffffff" : "#e9eefc") + '">' + esc(pillText) + '</text>' +
          '</g>' +
          // Left nucleotide endpoint
          '<g class="hx-nucleotide"' + leftNodeAttr + '>' +
            '<title>' + esc(r.left.label + " (" + corpusName(r.left.corpus) + ")" + (r.left.nodeId ? " — click to inspect Cell" : "")) + '</title>' +
            '<circle cx="' + xL.toFixed(1) + '" cy="' + y + '" r="16" fill="transparent"/>' +
            '<circle cx="' + xL.toFixed(1) + '" cy="' + y + '" r="' + (isActive ? 8.5 : 7) + '" fill="' + colL + '" stroke="#060a16" stroke-width="2"/>' +
            '<text x="' + (xL - 16).toFixed(1) + '" y="' + (y - 2) + '" text-anchor="end" class="hx-ep-label">' + esc(truncate(r.left.label, 24)) + '</text>' +
            '<text x="' + (xL - 16).toFixed(1) + '" y="' + (y + 12) + '" text-anchor="end" class="hx-ep-corpus" fill="' + colL + '">' + esc(corpusName(r.left.corpus)) + '</text>' +
          '</g>' +
          // Right nucleotide endpoint
          '<g class="hx-nucleotide"' + rightNodeAttr + '>' +
            '<title>' + esc(r.right.label + " (" + corpusName(r.right.corpus) + ")" + (r.right.nodeId ? " — click to inspect Cell" : "")) + '</title>' +
            '<circle cx="' + xR.toFixed(1) + '" cy="' + y + '" r="16" fill="transparent"/>' +
            '<circle cx="' + xR.toFixed(1) + '" cy="' + y + '" r="' + (isActive ? 8.5 : 7) + '" fill="' + colR + '" stroke="#060a16" stroke-width="2"/>' +
            '<text x="' + (xR + 16).toFixed(1) + '" y="' + (y - 2) + '" text-anchor="start" class="hx-ep-label">' + esc(truncate(r.right.label, 24)) + '</text>' +
            '<text x="' + (xR + 16).toFixed(1) + '" y="' + (y + 12) + '" text-anchor="start" class="hx-ep-corpus" fill="' + colR + '">' + esc(corpusName(r.right.corpus)) + '</text>' +
          '</g>' +
        '</g>'
      );
    }).join("");

    return '<svg id="helix-svg" class="helix-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Interactive double-helix DNA strand of paired corpus evidence">' +
      defs + headerSvg + railsSvg + '<g class="hx-rungs">' + rungsSvg + '</g></svg>';
  }

  function highlightActiveRungSvg(rungId) {
    var svg = $("helix-svg");
    if (!svg) return;
    svg.querySelectorAll(".hx-rung").forEach(function (g) {
      g.classList.toggle("active", g.getAttribute("data-rung-id") === rungId);
    });
  }

  function selectHelixRung(rungId, silent) {
    if (!MODEL) return;
    var strand = MODEL.strandMap[STATE.strandId];
    if (!strand) return;
    var rung = strand.rungs.find(function (r) { return r.id === rungId; });
    if (!rung) return;
    STATE.selectedRungId = rung.id;
    highlightActiveRungSvg(rung.id);
    if (activeHelix3D && activeHelix3D.setActiveRung) activeHelix3D.setActiveRung(rung.id);
    renderRungInspector(rung, strand);
    if (!silent) {
      setHash("helix=" + encodeURIComponent(strand.id) + "&rung=" + encodeURIComponent(rung.id));
      if (window.matchMedia("(max-width: 1100px)").matches && $("inspector")) {
        $("inspector").scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }

  function renderEmptyHelixInspector(strand) {
    $("insp-kicker").textContent = "HELIX STRAND";
    $("insp-close").hidden = true;
    $("insp-copy-link").hidden = false;
    $("insp-body").innerHTML =
      '<h2>' + esc(strand.name) + '</h2>' +
      '<p class="muted">' + esc(strand.subtitle) + '</p>' +
      '<p class="callout">No rungs match the active proof-tier filter. Choose <strong>All</strong> above to inspect every live base pair on this strand.</p>';
  }

  function renderRungInspector(r, strand) {
    $("insp-kicker").textContent = r.isNegative ? "NEGATIVE HONESTY CHECK" : "HELIX RUNG PROVENANCE";
    $("insp-close").hidden = true;
    $("insp-copy-link").hidden = false;

    var colL = corpusColor(r.left.corpus);
    var colR = corpusColor(r.right.corpus);

    var html =
      '<div class="bridge-endpoints">' +
        '<button type="button" class="ep-card" data-hx-cell="' + esc(r.left.nodeId || "") + '" data-hx-corpus="' + esc(r.left.corpus) + '" style="--ep-col:' + esc(colL) + '">' +
          '<span class="ep-corpus">ANCHOR · ' + esc(corpusName(r.left.corpus)) + '</span>' +
          '<strong>' + esc(r.left.label) + '</strong>' +
          (r.left.ref ? '<code class="ep-ref">' + esc(r.left.ref) + '</code>' : "") +
        '</button>' +
        '<span class="ep-arrow" aria-hidden="true">⇄</span>' +
        '<button type="button" class="ep-card" data-hx-cell="' + esc(r.right.nodeId || "") + '" data-hx-corpus="' + esc(r.right.corpus) + '" style="--ep-col:' + esc(colR) + '">' +
          '<span class="ep-corpus">ECHO · ' + esc(corpusName(r.right.corpus)) + '</span>' +
          '<strong>' + esc(r.right.label) + '</strong>' +
          (r.right.ref ? '<code class="ep-ref">' + esc(r.right.ref) + '</code>' : "") +
        '</button>' +
      '</div>';

    html += '<div class="prov-badges">' + badge(r.tier) +
      '<span class="meta-pill">' + esc(r.bondType) + '</span>';
    if (r.score != null) {
      html += '<span class="score-pill big">Collision Score ' + esc(r.score) + '/100</span>';
    }
    if (r.storeGrade) html += '<span class="meta-pill">Grade: ' + esc(r.storeGrade) + '</span>';
    html += '</div>';

    if (r.score != null) {
      html += '<div class="score-meter"><div class="score-meter-fill" style="width:' + Math.min(100, Math.max(0, r.score)) + '%"></div></div>';
    }

    // Action buttons: Inspect Left Cell, Inspect Right Cell, View on Atlas
    html += '<div class="dossier-actions">';
    if (r.left.nodeId) {
      html += '<button type="button" class="btn-dive-big" data-hx-cell="' + esc(r.left.nodeId) + '">◎ Inspect Left Cell</button>';
    }
    if (r.right.nodeId) {
      html += '<button type="button" class="btn-outline" data-hx-cell="' + esc(r.right.nodeId) + '">◎ Inspect Right Cell</button>';
    }
    html += '<button type="button" class="btn-outline" data-hx-atlas="' + esc(r.bridgeId || r.left.nodeId || "") + '" data-hx-atlas-kind="' + (r.bridgeId ? "bridge" : "node") + '">✦ View on Atlas</button>';
    html += '</div>';

    if (r.why) {
      html += '<div class="prov-section"><h3>Evidence &amp; Rationale</h3><p>' + esc(cleanPublicText(r.why)) + '</p></div>';
    }
    if (r.tierReason) {
      html += '<div class="prov-section"><h3>Proof-Tier Standard</h3><p class="muted">' + esc(cleanPublicText(r.tierReason)) + '</p></div>';
    }

    if (r.evidence && r.evidence.length) {
      var byCorpus = {};
      r.evidence.forEach(function (ev) {
        var c = ev.corpus || "other";
        byCorpus[c] = byCorpus[c] || [];
        byCorpus[c].push(ev);
      });
      html += '<div class="prov-section"><h3>Matched Citations (' + r.evidence.length + ')</h3>';
      Object.keys(byCorpus).forEach(function (c) {
        html += '<div class="ev-group"><div class="ev-group-head"><i style="background:' + esc(corpusColor(c)) + '"></i><strong>' + esc(corpusName(c)) + '</strong> <small>(' + byCorpus[c].length + ')</small></div>';
        html += '<ul class="ev-list">' + byCorpus[c].map(function (ev) {
          return '<li><mark class="ev-term">' + esc(ev.matched_term || "") + '</mark><span class="ev-src">' + esc(cleanPublicText(ev.source || "")) + '</span></li>';
        }).join("") + '</ul></div>';
      });
      html += '</div>';
    }

    html += '<dl class="kv">' +
      '<dt>Strand</dt><dd>' + esc(strand.name) + '</dd>' +
      '<dt>Rung ID</dt><dd><code>' + esc(r.id) + '</code></dd>' +
      (r.source ? '<dt>Source</dt><dd>' + esc(cleanPublicText(r.source)) + '</dd>' : "") +
      '</dl>';

    var body = $("insp-body");
    body.innerHTML = html;

    body.querySelectorAll("[data-hx-cell]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var nid = btn.getAttribute("data-hx-cell");
        if (nid) setMode("cell", { cellId: nid });
      });
    });
    body.querySelectorAll("[data-hx-atlas]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var target = btn.getAttribute("data-hx-atlas");
        var kind = btn.getAttribute("data-hx-atlas-kind");
        setMode("atlas", { silent: true });
        if (kind === "bridge" && target && M()) {
          if (FR() && FR().state().path.length) FR().universe();
          M().selectBridge(target);
        } else if (target && FR()) {
          FR().teleport(target);
        }
      });
    });
  }

  // ------------------------------------------------------------- 4. LIVING CELL VIEW (SVG)
  function openCell(nodeId, opts) {
    opts = opts || {};
    if (!MODEL) return;
    var node = MODEL.nodeMap[nodeId] || MODEL.nodeMap[pickDefaultCellId()];
    if (!node) return;

    STATE.cellId = node.id;

    // Update breadcrumb trail
    if (opts.resetTrail) {
      STATE.cellTrail = [{ id: node.id, name: node.name || node.id, corpus: node.corpus }];
    } else {
      var existingIdx = STATE.cellTrail.findIndex(function (x) { return x.id === node.id; });
      if (existingIdx >= 0) {
        STATE.cellTrail = STATE.cellTrail.slice(0, existingIdx + 1);
      } else {
        STATE.cellTrail.push({ id: node.id, name: node.name || node.id, corpus: node.corpus });
        if (STATE.cellTrail.length > 8) STATE.cellTrail = STATE.cellTrail.slice(-8);
      }
    }

    renderCellView(node);

    if (!opts.silent) {
      setHash("cell=" + encodeURIComponent(node.id), !!opts.replace);
    }
    announce("Inspecting living cell: " + (node.name || node.id) + " in " + corpusName(node.corpus));
  }

  function renderCellView(node) {
    var stage = $("cell-stage");
    if (!stage || !MODEL) return;

    var edges = (MODEL.adjMap[node.id] || []).slice();
    edges.sort(function (a, b) {
      var sc = (b.scope === "cross" ? 1 : 0) - (a.scope === "cross" ? 1 : 0);
      if (sc !== 0) return sc;
      var tr = (TIER_RANK[b.tier] || 0) - (TIER_RANK[a.tier] || 0);
      if (tr !== 0) return tr;
      return String(a.targetName).localeCompare(String(b.targetName));
    });

    // Breadcrumb trail
    var trailHtml = STATE.cellTrail.map(function (step, idx) {
      var isLast = idx === STATE.cellTrail.length - 1;
      return (idx > 0 ? '<span class="cell-trail-sep" aria-hidden="true">→</span>' : "") +
        '<button type="button" class="cell-trail-btn' + (isLast ? " active" : "") + '" data-trail-id="' + esc(step.id) + '" style="--c-col:' + esc(corpusColor(step.corpus)) + '">' +
          '<i class="cell-dot"></i>' + esc(truncate(step.name, 22)) +
        '</button>';
    }).join("");

    // Hub quick switcher options
    var hubOptions = MODEL.hubIds.map(function (hid) {
      var hn = MODEL.nodeMap[hid];
      if (!hn) return "";
      var cnt = (MODEL.adjMap[hid] || []).length;
      return '<option value="' + esc(hid) + '"' + (hid === node.id ? " selected" : "") + '>' +
        esc((hn.name || hid) + " · " + corpusName(hn.corpus) + " (" + cnt + " ports)") +
      '</option>';
    }).join("");

    destroyCell3D();
    var use3D = STATE.renderMode === "3d" && !!window.__CORPUSWEB_HELIX3D__;
    var cellBodyHtml = use3D
      ? '<div id="cell-3d-host" class="cell-3d-host"></div>'
      : '<div class="helix-2d-bar">' +
          '<span class="helix-2d-note">2D Schematic View</span>' +
          '<div class="h3d-dim-toggle" role="group" aria-label="Switch between 3D and 2D view">' +
            '<button type="button" class="h3d-dim-btn" data-cell-dim="3d" aria-pressed="false">3D</button>' +
            '<button type="button" class="h3d-dim-btn active" data-cell-dim="2d" aria-pressed="true">2D</button>' +
          '</div>' +
        '</div>' +
        '<div class="cell-canvas-wrap">' + buildCellSvg(node, edges) + '</div>';

    stage.innerHTML =
      '<div class="cell-controls">' +
        '<div class="cell-trail" role="navigation" aria-label="Cell traversal breadcrumb">' +
          '<span class="cell-trail-kicker">CELL WALK:</span>' +
          trailHtml +
        '</div>' +
        '<div class="cell-switcher-row">' +
          '<label class="cell-hub-label" for="cell-hub-select">Jump to hub cell:</label>' +
          '<select id="cell-hub-select" class="cw-select cell-hub-select">' +
            '<option value="">Select a connected hub…</option>' + hubOptions +
          '</select>' +
          '<span class="cell-port-summary">' + edges.length + ' live membrane ' + (edges.length === 1 ? "port" : "ports") + '</span>' +
        '</div>' +
      '</div>' +
      cellBodyHtml;

    // Bind breadcrumb buttons
    stage.querySelectorAll("[data-trail-id]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openCell(btn.getAttribute("data-trail-id"));
      });
    });

    // Bind hub select
    var sel = $("cell-hub-select");
    if (sel) {
      sel.addEventListener("change", function () {
        if (sel.value) openCell(sel.value);
      });
    }

    if (use3D) {
      var cellHost = $("cell-3d-host");
      activeCell3D = window.__CORPUSWEB_HELIX3D__.mountCell3D(cellHost, {
        node: node,
        edges: edges,
        corpusColor: corpusColor,
        corpusName: corpusName,
        onHopCell: function (tid) { openCell(tid); },
        onSwitch2D: function () {
          STATE.renderMode = "2d";
          renderCellView(node);
        }
      });
    } else {
      stage.querySelectorAll('[data-cell-dim="3d"]').forEach(function (btn) {
        btn.addEventListener("click", function () {
          STATE.renderMode = "3d";
          renderCellView(node);
        });
      });

      // Bind 2D membrane port clicks -> hop to neighboring cell!
      stage.querySelectorAll("[data-port-target]").forEach(function (el) {
        var hop = function () {
          var tid = el.getAttribute("data-port-target");
          if (tid) openCell(tid);
        };
        el.addEventListener("click", hop);
        el.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); hop(); }
        });
      });
    }

    renderCellInspector(node, edges);
  }

  function buildCellSvg(node, edges) {
    var W = 820;
    var H = 600;
    var cx = W / 2;
    var cy = H / 2;
    var col = corpusColor(node.corpus);
    var memR = 196;
    var nucR = 76;

    // Limit visual ports to 14 radially so labels stay super clean (all remaining shown in inspector)
    var visibleEdges = edges.slice(0, 14);

    var defs =
      '<defs>' +
        '<radialGradient id="cell-cytoplasm" cx="50%" cy="50%" r="50%">' +
          '<stop offset="0%" stop-color="' + col + '" stop-opacity="0.22"/>' +
          '<stop offset="62%" stop-color="' + col + '" stop-opacity="0.06"/>' +
          '<stop offset="100%" stop-color="' + col + '" stop-opacity="0.01"/>' +
        '</radialGradient>' +
        '<radialGradient id="cell-nucleus-grad" cx="42%" cy="38%" r="60%">' +
          '<stop offset="0%" stop-color="#ffffff" stop-opacity="0.28"/>' +
          '<stop offset="45%" stop-color="' + col + '" stop-opacity="0.48"/>' +
          '<stop offset="100%" stop-color="#070c1b" stop-opacity="0.95"/>' +
        '</radialGradient>' +
        '<filter id="cell-glow" x="-40%" y="-40%" width="180%" height="180%">' +
          '<feGaussianBlur stdDeviation="8" result="b"/>' +
          '<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>' +
        '</filter>' +
      '</defs>';

    // Membrane rings
    var membraneSvg =
      '<g class="cell-membrane" aria-hidden="true">' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + (memR + 22) + '" fill="none" stroke="' + col + '" stroke-opacity="0.12" stroke-width="1" stroke-dasharray="3 8"/>' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + memR + '" fill="url(#cell-cytoplasm)" stroke="' + col + '" stroke-opacity="0.45" stroke-width="2.2"/>' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + (memR - 10) + '" fill="none" stroke="' + col + '" stroke-opacity="0.18" stroke-width="1"/>' +
      '</g>';

    // Radial filaments + clickable membrane ports
    var portsSvg = visibleEdges.map(function (ed, idx) {
      var angle = -Math.PI / 2 + (idx / Math.max(1, visibleEdges.length)) * Math.PI * 2;
      var px = cx + Math.cos(angle) * memR;
      var py = cy + Math.sin(angle) * memR;
      var nx = cx + Math.cos(angle) * (nucR + 4);
      var ny = cy + Math.sin(angle) * (nucR + 4);
      var lx = cx + Math.cos(angle) * (memR + 30);
      var ly = cy + Math.sin(angle) * (memR + 30);

      var tCol = corpusColor(ed.targetCorpus);
      var tierCol = TIER_COLORS[ed.tier] || TIER_COLORS.CANDIDATE;
      var isDashed = ed.tier === "CANDIDATE";
      var anchor = Math.cos(angle) > 0.2 ? "start" : (Math.cos(angle) < -0.2 ? "end" : "middle");
      var yShift = Math.abs(Math.cos(angle)) <= 0.2 ? (Math.sin(angle) < 0 ? -10 : 14) : 0;

      return (
        '<g class="cell-port" data-port-target="' + esc(ed.targetId) + '" tabindex="0" role="button" aria-label="Hop to ' + esc(ed.targetName) + ' via ' + esc(ed.bondType) + ' (' + esc(ed.tier) + ')">' +
          '<title>' + esc(ed.targetName + " (" + corpusName(ed.targetCorpus) + ") · " + ed.bondType + " · " + ed.tier) + '</title>' +
          '<line class="cell-filament" x1="' + nx.toFixed(1) + '" y1="' + ny.toFixed(1) + '" x2="' + px.toFixed(1) + '" y2="' + py.toFixed(1) + '" stroke="' + tierCol + '" stroke-width="2" stroke-opacity="0.62" ' + (isDashed ? 'stroke-dasharray="6 4"' : "") + '/>' +
          '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="22" fill="transparent"/>' +
          '<circle class="cell-port-ring" cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="13" fill="#080e1d" stroke="' + tierCol + '" stroke-width="2.2" ' + (isDashed ? 'stroke-dasharray="4 3"' : "") + '/>' +
          '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="6" fill="' + tCol + '"/>' +
          '<text x="' + lx.toFixed(1) + '" y="' + (ly + yShift - 2).toFixed(1) + '" text-anchor="' + anchor + '" class="cell-port-name">' + esc(truncate(ed.targetName, 22)) + '</text>' +
          '<text x="' + lx.toFixed(1) + '" y="' + (ly + yShift + 12).toFixed(1) + '" text-anchor="' + anchor + '" class="cell-port-meta" fill="' + tCol + '">' + esc(ed.bondType + " · " + corpusName(ed.targetCorpus)) + '</text>' +
        '</g>'
      );
    }).join("");

    if (!visibleEdges.length) {
      portsSvg =
        '<text x="' + cx + '" y="' + (cy + memR + 34) + '" text-anchor="middle" class="cell-empty-note">' +
          'No direct fractal links or bridges recorded on this leaf cell yet. Pick a hub cell above to walk membrane ports.' +
        '</text>';
    }

    // Central Nucleus
    var nameLines = wrapLabel(node.name || node.id, 16);
    var nucleusSvg =
      '<g class="cell-nucleus">' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + (nucR + 6) + '" fill="' + col + '" fill-opacity="0.16" filter="url(#cell-glow)"/>' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + nucR + '" fill="url(#cell-nucleus-grad)" stroke="' + col + '" stroke-width="2.6"/>' +
        '<text x="' + cx + '" y="' + (cy - 26) + '" text-anchor="middle" class="cell-nuc-corpus" fill="' + col + '">' + esc(corpusName(node.corpus).toUpperCase()) + '</text>' +
        nameLines.map(function (ln, idx) {
          return '<text x="' + cx + '" y="' + (cy - 4 + idx * 19) + '" text-anchor="middle" class="cell-nuc-name">' + esc(ln) + '</text>';
        }).join("") +
        '<text x="' + cx + '" y="' + (cy + 38) + '" text-anchor="middle" class="cell-nuc-kind">' + esc((node.kind || "node") + " · " + edges.length + " ports") + '</text>' +
      '</g>';

    return '<svg id="cell-svg" class="cell-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Living cell diagram for ' + esc(node.name || node.id) + '">' +
      defs + membraneSvg + '<g class="cell-ports">' + portsSvg + '</g>' + nucleusSvg + '</svg>';
  }

  function wrapLabel(text, maxChars) {
    var words = String(text || "").split(/\s+/);
    var lines = [];
    var cur = "";
    for (var i = 0; i < words.length; i++) {
      var next = cur ? cur + " " + words[i] : words[i];
      if (next.length <= maxChars) cur = next;
      else {
        if (cur) lines.push(cur);
        cur = words[i].slice(0, maxChars);
      }
      if (lines.length === 2) break;
    }
    if (cur && lines.length < 2) lines.push(cur);
    return lines.length ? lines : [truncate(text, maxChars)];
  }

  function renderCellInspector(node, edges) {
    $("insp-kicker").textContent = "LIVING CELL INSPECTOR";
    $("insp-close").hidden = true;
    $("insp-copy-link").hidden = false;

    var col = corpusColor(node.corpus);
    var strands = getStrandsForNode(node.id);
    var crossCount = edges.filter(function (e) { return e.scope === "cross"; }).length;

    var html =
      '<div class="cell-insp-head" style="--c-col:' + esc(col) + '">' +
        '<span class="cell-insp-corpus">' + esc(corpusName(node.corpus)) + ' · ' + esc(node.kind || "node") + '</span>' +
        '<h2>' + esc(node.name || node.id) + '</h2>' +
        (node.subtitle ? '<p class="muted">' + esc(cleanPublicText(node.subtitle)) + '</p>' : "") +
      '</div>';

    html += '<div class="prov-badges">' +
      '<span class="meta-pill">' + edges.length + ' membrane ports</span>' +
      '<span class="meta-pill">' + crossCount + ' cross-corpus</span>' +
      (node.children && node.children.length ? '<span class="meta-pill">' + node.children.length + ' child nodes</span>' : "") +
    '</div>';

    html += '<div class="dossier-actions">' +
      (strands.length ? '<button type="button" class="btn-dive-big" data-cell-open-helix="' + esc(strands[0].strand.id) + '" data-cell-open-rung="' + esc(strands[0].rung.id) + '">🧬 Open in Helix</button>' : "") +
      '<button type="button" class="btn-outline" data-cell-open-atlas="' + esc(node.id) + '">✦ View on Atlas</button>' +
    '</div>';

    // Strands passing through this cell
    html += '<div class="prov-section"><h3>Strands Passing Through This Cell (' + strands.length + ')</h3>';
    if (strands.length) {
      html += '<div class="cell-strand-list">' + strands.map(function (hit) {
        return '<button type="button" class="cell-strand-jump" data-cell-open-helix="' + esc(hit.strand.id) + '" data-cell-open-rung="' + esc(hit.rung.id) + '">' +
          '<strong>🧬 ' + esc(hit.strand.name) + '</strong>' +
          '<small>' + esc(hit.rung.left.label + " ⇄ " + hit.rung.right.label) + ' · ' + esc(hit.rung.tier) + '</small>' +
        '</button>';
      }).join("") + '</div>';
    } else {
      html += '<p class="muted">No cross-corpus helix strand currently routes through this specific cell.</p>';
    }
    html += '</div>';

    // Membrane Ports list (all connected bonds with hop buttons)
    html += '<div class="prov-section"><h3>Membrane Ports (' + edges.length + ')</h3>';
    if (edges.length) {
      html += '<ul class="cell-port-list">' + edges.map(function (ed) {
        return '<li>' +
          '<button type="button" class="cell-port-item" data-hop-cell="' + esc(ed.targetId) + '">' +
            '<span class="cell-port-item-top">' +
              '<i style="background:' + esc(corpusColor(ed.targetCorpus)) + '"></i>' +
              '<strong>' + esc(ed.targetName) + '</strong>' +
              badge(ed.tier) +
            '</span>' +
            '<span class="cell-port-item-sub">' + esc(ed.bondType + " · " + corpusName(ed.targetCorpus) + (ed.label ? " · " + ed.label : "")) + '</span>' +
            (ed.why ? '<span class="cell-port-item-why">' + esc(cleanPublicText(truncate(ed.why, 130))) + '</span>' : "") +
          '</button>' +
        '</li>';
      }).join("") + '</ul>';
    } else {
      html += '<p class="muted">No direct membrane ports recorded on this node.</p>';
    }
    html += '</div>';

    html += '<dl class="kv">' +
      '<dt>Cell ID</dt><dd><code>' + esc(node.id) + '</code></dd>' +
      '<dt>Corpus</dt><dd>' + esc(corpusName(node.corpus)) + '</dd>' +
      '<dt>Kind</dt><dd>' + esc(node.kind || "node") + '</dd>' +
      '</dl>';

    var body = $("insp-body");
    body.innerHTML = html;

    body.querySelectorAll("[data-hop-cell]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openCell(btn.getAttribute("data-hop-cell"));
      });
    });
    body.querySelectorAll("[data-cell-open-helix]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setMode("helix", {
          strandId: btn.getAttribute("data-cell-open-helix"),
          rungId: btn.getAttribute("data-cell-open-rung")
        });
      });
    });
    body.querySelectorAll("[data-cell-open-atlas]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var nid = btn.getAttribute("data-cell-open-atlas");
        setMode("atlas", { silent: true });
        if (FR() && nid) FR().teleport(nid);
      });
    });
  }

  // ------------------------------------------------------------- 5. PUBLIC HELPERS & BOOT
  function openBridgeInHelix(bridgeId) {
    if (!MODEL) return;
    // Find best strand containing this bridge (prefer all-bridges)
    var stId = "all-bridges";
    for (var i = 0; i < MODEL.strands.length; i++) {
      if (MODEL.strands[i].rungs.some(function (r) { return r.bridgeId === bridgeId || r.id === bridgeId; })) {
        stId = MODEL.strands[i].id;
        break;
      }
    }
    setMode("helix", { strandId: stId, rungId: bridgeId });
  }

  function openNodeInHelix(nodeId) {
    var hits = getStrandsForNode(nodeId);
    if (hits.length) {
      setMode("helix", { strandId: hits[0].strand.id, rungId: hits[0].rung.id });
    } else {
      setMode("helix", { strandId: "all-bridges" });
    }
  }

  function findBestCellForBridge(bridgeId) {
    if (!MODEL) return pickDefaultCellId();
    var all = MODEL.strandMap["all-bridges"];
    if (all) {
      var r = all.rungs.find(function (x) { return x.bridgeId === bridgeId || x.id === bridgeId; });
      if (r) return r.left.nodeId || r.right.nodeId || pickDefaultCellId();
    }
    return pickDefaultCellId();
  }

  function wireModeSwitcher() {
    var sw = $("cw-mode-switcher");
    if (!sw) return;
    sw.querySelectorAll(".mode-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var m = btn.getAttribute("data-mode");
        setMode(m);
      });
    });
  }

  function boot(data) {
    if (!data) return;
    D = data;
    MODEL = buildModel(data);
    wireModeSwitcher();

    // Let explorer's hash route run if a helix/cell hash is already present on load
    var raw = (window.location.hash || "").replace(/^#/, "");
    if (raw === "view=helix" || raw.indexOf("helix=") === 0 || raw === "view=cell" || raw.indexOf("cell=") === 0) {
      applyHelixHash(raw);
    }
  }

  function applyHelixHash(raw) {
    if (!MODEL) return false;
    var parts = raw.split("&");
    var main = parts[0];
    var extra = {};
    parts.slice(1).forEach(function (kv) {
      var idx = kv.indexOf("=");
      if (idx > 0) extra[decodeURIComponent(kv.slice(0, idx))] = decodeURIComponent(kv.slice(idx + 1));
    });

    if (main === "view=helix") {
      setMode("helix", { strandId: "all-bridges", silent: true });
      return true;
    }
    if (main.indexOf("helix=") === 0) {
      var sid = decodeURIComponent(main.slice(6));
      setMode("helix", { strandId: sid, rungId: extra.rung || null, silent: true });
      return true;
    }
    if (main === "view=cell") {
      setMode("cell", { cellId: pickDefaultCellId(), silent: true });
      return true;
    }
    if (main.indexOf("cell=") === 0) {
      var cid = decodeURIComponent(main.slice(5));
      setMode("cell", { cellId: cid, silent: true });
      return true;
    }
    return false;
  }

  window.__CORPUSWEB_HELIX__ = {
    setMode: setMode,
    getMode: function () { return STATE.mode; },
    openBridgeInHelix: openBridgeInHelix,
    openNodeInHelix: openNodeInHelix,
    openCell: function (id) { setMode("cell", { cellId: id }); },
    findBestCellForBridge: findBestCellForBridge,
    applyHash: applyHelixHash,
    model: function () { return MODEL; }
  };

  document.addEventListener("corpusweb:snapshot", function (e) { boot(e.detail); });
  if (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.data) boot(window.__CORPUSWEB_MAP__.data);
})();
