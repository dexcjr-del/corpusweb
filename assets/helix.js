/* Corpus Web — Pass 6: 3D Research Workbench (Helix + Genome Browser + Base-Pair Ledger + Cell/Tissue Workbench).
   Wired natively to Trainer's live D.dna v1 spine (cells, bonds, strands) alongside
   live corpus-map-snapshot.json (D.bridges, D.fractal.nodes, D.fractal.links, D.fractal.weather_report).
   Zero fabricated data. */
(function () {
  "use strict";

  var ANCHOR_CORPORA = {
    silas: true, history: true, science: true,
    "half-life": true, "ancient-history": true, "deep-history": true,
    religion: true, "sacred-geometry": true
  };
  var TIER_RANK = { DOCUMENTED: 4, ATTESTED: 3, ASSERTED: 2, CANDIDATE: 1, NEGATIVE: 0 };
  var TIER_COLORS = {
    DOCUMENTED: "#f2c14e",
    ATTESTED: "#38d9c0",
    ASSERTED: "#b28dff",
    CANDIDATE: "#e0a458",
    NEGATIVE: "#e06c75"
  };

  var D = null;
  var MODEL = null;
  var STATE = {
    mode: "atlas",
    renderMode: "3d",
    strandId: "all-bridges",
    tierFilter: "ALL",
    selectedRungId: null,
    genomeBrowserOpen: false,
    genomeQuery: "",
    genomeScope: "all",
    genomeSort: "rungs",
    ledgerQuery: "",
    ledgerCorpus: "ALL",
    ledgerBondType: "ALL",
    ledgerSort: "helix",
    cellId: null,
    cellTrail: [],
    cellTopology: "1hop",
    portQuery: "",
    portBondType: "ALL",
    portGroupBy: "bondType",
    selectedPortKey: null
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

  function isHttpUrl(s) {
    return typeof s === "string" && /^https?:\/\//i.test(s.trim());
  }

  function highlightTermHtml(text, term) {
    var clean = cleanPublicText(text || "");
    if (!clean) return "";
    var t = String(term || "").trim();
    if (!t || t.length < 3) return esc(clean);
    var safeEsc = esc(clean);
    var pattern = t.replace(/[.*+?^()|[\]\\{}]/g, "\\$&").replace(/\$/g, "\\$");
    try {
      var re = new RegExp("(" + pattern + ")", "gi");
      return safeEsc.replace(re, '<mark class="ev-term">$1</mark>');
    } catch (_) {
      return safeEsc;
    }
  }

  function copyToClipboard(text, btn) {
    var done = function () {
      if (!btn) return;
      var orig = btn.getAttribute("data-orig-label") || btn.textContent;
      btn.setAttribute("data-orig-label", orig);
      btn.textContent = "Copied \u2713";
      btn.classList.add("copied");
      setTimeout(function () {
        btn.textContent = orig;
        btn.classList.remove("copied");
      }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () {
        fallbackCopy(text);
        done();
      });
    } else {
      fallbackCopy(text);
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
      "half-life": "#4ee1a0",
      occult: "#c77dff",
      "apocrypha-myth": "#ffbe55",
      religion: "#f6d57a",
      "deep-history": "#ff8e53",
      "ancient-history": "#ffa95e",
      "uap-strangeness": "#5ce1e6",
      consciousness: "#72efdd",
      "sacred-geometry": "#e9c46a",
      unassigned: "#8e9db8",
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
    var names = {
      "half-life": "Half-Life / Science",
      occult: "Occult",
      "apocrypha-myth": "Apocrypha & Myth",
      religion: "Religion",
      "deep-history": "Deep History",
      "ancient-history": "Ancient History",
      "uap-strangeness": "UAP & Strangeness",
      consciousness: "Consciousness",
      "sacred-geometry": "Sacred Geometry",
      unassigned: "Unassigned",
      external: "External / Frontier"
    };
    return names[c] || c || "Unknown";
  }

  function badge(tier) {
    var t = String(tier || "CANDIDATE").toUpperCase();
    var cls = t === "NEGATIVE" ? "badge-negative" : "badge-" + t.toLowerCase();
    var label = t === "NEGATIVE" ? "0 ROWS · NEGATIVE CHECK" : t;
    return '<span class="badge ' + cls + '">' + esc(label) + "</span>";
  }

  function truncate(s, max) {
    var str = String(s || "");
    return str.length > max ? str.slice(0, max - 1) + "\u2026" : str;
  }

  function announce(msg) {
    var el = $("cw-live-status");
    if (!el) return;
    el.textContent = "";
    setTimeout(function () { el.textContent = msg; }, 20);
  }

  function setHash(hashStr, replace) {
    var url = "#" + hashStr;
    try {
      if (replace) window.history.replaceState({ cwHash: hashStr }, "", url);
      else if (window.location.hash !== url) window.history.pushState({ cwHash: hashStr }, "", url);
    } catch (_) {
      window.location.hash = hashStr;
    }
  }

  function findNodeMatch(nodeList, corpus, label) {
    if (!label) return null;
    var low = String(label).toLowerCase().trim();
    var exact = null;
    var partial = null;
    for (var i = 0; i < nodeList.length; i++) {
      var n = nodeList[i];
      if (corpus && n.corpus !== corpus) continue;
      var nm = String(n.name || "").toLowerCase().trim();
      if (nm === low) { exact = n; break; }
      if (!partial && (nm.indexOf(low) >= 0 || low.indexOf(nm) >= 0) && nm.length >= 3) partial = n;
    }
    return exact || partial;
  }

  function deriveBondType(kind, tier, scope) {
    var k = String(kind || "").toLowerCase();
    if (k.indexOf("weather") >= 0) return "WEATHER";
    if (k.indexOf("contradict") >= 0 || k.indexOf("negative") >= 0) return "CONTRADICTS";
    if (k.indexOf("lineage") >= 0 || k.indexOf("derive") >= 0) return "DERIVES_FROM";
    if (k.indexOf("collision") >= 0 || k.indexOf("bridge") >= 0) {
      return (tier === "DOCUMENTED" || tier === "ATTESTED") ? "CORROBORATES" : "ECHOES";
    }
    if (scope === "cross") return "CORROBORATES";
    return "ECHOES";
  }

  function orientEndpoints(aCorpus, aLabel, aNodeId, aRef, bCorpus, bLabel, bNodeId, bRef) {
    var aAnchor = !!ANCHOR_CORPORA[aCorpus];
    var bAnchor = !!ANCHOR_CORPORA[bCorpus];
    var swap = false;
    if (!aAnchor && bAnchor) swap = true;
    else if (aAnchor && bAnchor && bCorpus === "silas" && aCorpus !== "silas") swap = true;
    var left = swap
      ? { corpus: bCorpus, label: bLabel, nodeId: bNodeId || null, ref: bRef || null }
      : { corpus: aCorpus, label: aLabel, nodeId: aNodeId || null, ref: aRef || null };
    var right = swap
      ? { corpus: aCorpus, label: aLabel, nodeId: aNodeId || null, ref: aRef || null }
      : { corpus: bCorpus, label: bLabel, nodeId: bNodeId || null, ref: bRef || null };
    return { left: left, right: right };
  }

  // ------------------------------------------------------------- 1. BUILD LIVE DNA MODEL
  function buildModel(data) {
    var fNodes = (data.fractal && data.fractal.nodes) || [];
    var fLinks = (data.fractal && data.fractal.links) || [];
    var bridges = data.bridges || [];

    var nodeMap = {};
    for (var i = 0; i < fNodes.length; i++) {
      nodeMap[fNodes[i].id] = fNodes[i];
    }

    var adjMap = {};
    function addEdge(fromId, toId, edgeObj) {
      if (!fromId || !toId || fromId === toId) return;
      adjMap[fromId] = adjMap[fromId] || [];
      for (var k = 0; k < adjMap[fromId].length; k++) {
        if (adjMap[fromId][k].targetId === toId && adjMap[fromId][k].bondType === edgeObj.bondType) return;
      }
      adjMap[fromId].push(edgeObj);
    }

    for (var li = 0; li < fLinks.length; li++) {
      var l = fLinks[li];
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
        bridgeId: null,
        score: null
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
        bridgeId: null,
        score: null
      });
    }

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
            rail: c.rail || null,
            grade: c.proof_tier || "CANDIDATE",
            summary: c.summary || "",
            source_url: c.source_url || null,
            isDnaCell: true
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
            sources: fc.source_url ? [fc.source_url] : (tc.source_url ? [tc.source_url] : []),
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
            sources: tc.source_url ? [tc.source_url] : (fc.source_url ? [fc.source_url] : []),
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
            term: bond.matched_term || st.motif || bond.label || bond.bond_type || "",
            why: bond.evidence_quote || bond.why || "",
            tierReason: bond.tier_reason || "Graded inside local SQLite DNA spine (" + String(bond.tier || "CANDIDATE").toUpperCase() + ").",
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
          motif: st.motif || "",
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

    var bridgeRungs = bridges.map(function (b) {
      var fromNode = findNodeMatch(fNodes, b.from_corpus, b.from_label) || nodeMap[b.from_corpus] || null;
      var toNode = findNodeMatch(fNodes, b.to_corpus, b.to_label) || nodeMap[b.to_corpus] || null;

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
          label: b.from_label + " \u2194 " + b.to_label,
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
          label: b.to_label + " \u2194 " + b.from_label,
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
        rungs: bridgeRungs,
        isCanonical: true
      },
      {
        id: "silas-anchor",
        name: "Silas Sovereign Strand",
        subtitle: silasRungs.length + " live bridges pairing primary Silas scripture anchors against cultural & confessional echoes.",
        rungs: silasRungs,
        isCanonical: true
      },
      {
        id: "top-collisions",
        name: "Top Scored Collisions",
        subtitle: scoredRungs.length + " discovery-engine shared-name collisions with live scores (84\u201392) and matched evidence rows.",
        rungs: scoredRungs,
        isCanonical: true
      },
      {
        id: "documented-claims",
        name: "Documented Claim Spine",
        subtitle: "Top " + docRungs.length + " live DOCUMENTED, ATTESTED & ASSERTED claim bonds across the corpus stores.",
        rungs: docRungs,
        isCanonical: true
      }
    ];

    if (weatherRungs.length) {
      strands.push({
        id: "weather-honesty",
        name: "Weather Honesty Check",
        subtitle: "Honest negative checks (HAARP 0 · Cloud seeding 0 · Chemtrails 0) alongside " + (weatherRungs.length - 3) + " real weather cross-links.",
        rungs: weatherRungs,
        isCanonical: true
      });
    }

    return finalizeModel(dnaMeta ? "dna-live" : "snapshot-live", strands, nodeMap, adjMap, dnaStrands, dnaMeta);
  }

  function enrichStrand(st) {
    var corporaSet = {};
    var tierCounts = { DOCUMENTED: 0, ATTESTED: 0, ASSERTED: 0, CANDIDATE: 0, NEGATIVE: 0 };
    var topScore = null;
    var terms = [];
    (st.rungs || []).forEach(function (r) {
      if (r.left && r.left.corpus) corporaSet[r.left.corpus] = true;
      if (r.right && r.right.corpus) corporaSet[r.right.corpus] = true;
      if (tierCounts[r.tier] != null) tierCounts[r.tier]++;
      if (r.score != null && (topScore == null || r.score > topScore)) topScore = r.score;
      if (r.term) terms.push(r.term);
      if (r.left && r.left.label) terms.push(r.left.label);
      if (r.right && r.right.label) terms.push(r.right.label);
    });
    st.corpora = Object.keys(corporaSet);
    st.corpusSpan = st.corpora.length;
    st.tierCounts = tierCounts;
    st.topScore = topScore;
    st.documentedCount = tierCounts.DOCUMENTED + tierCounts.ATTESTED;
    st.searchText = [
      st.name || "",
      st.motif || "",
      st.subtitle || "",
      st.corpora.map(corpusName).join(" "),
      st.corpora.join(" "),
      terms.slice(0, 24).join(" ")
    ].join(" ").toLowerCase();
    return st;
  }

  function finalizeModel(sourceMode, strands, nodeMap, adjMap, dnaStrands, dnaMeta) {
    var strandMap = {};
    var allStrands = [];
    strands.forEach(function (st) {
      enrichStrand(st);
      strandMap[st.id] = st;
      allStrands.push(st);
    });
    (dnaStrands || []).forEach(function (st) {
      enrichStrand(st);
      strandMap[st.id] = st;
      allStrands.push(st);
    });

    var hubIds = Object.keys(adjMap).sort(function (a, b) {
      var ea = adjMap[a] || [];
      var eb = adjMap[b] || [];
      var ca = ea.filter(function (x) { return x.scope === "cross"; }).length;
      var cb = eb.filter(function (x) { return x.scope === "cross"; }).length;
      return (cb * 4 + eb.length) - (ca * 4 + ea.length);
    }).slice(0, 24);

    var allCells = Object.keys(nodeMap).map(function (nid) {
      var n = nodeMap[nid];
      var eds = adjMap[nid] || [];
      var cross = eds.filter(function (x) { return x.scope === "cross"; }).length;
      var tier = String(n.grade || n.proof_tier || (eds[0] && eds[0].tier) || "CANDIDATE").toUpperCase();
      return {
        id: nid,
        name: n.name || nid,
        corpus: n.corpus || "external",
        kind: n.kind || "cell",
        tier: tier,
        bondCount: eds.length,
        crossCount: cross,
        searchText: ((n.name || "") + " " + corpusName(n.corpus) + " " + (n.corpus || "") + " " + (n.kind || "") + " " + nid).toLowerCase()
      };
    });
    allCells.sort(function (a, b) {
      var sa = a.crossCount * 5 + a.bondCount;
      var sb = b.crossCount * 5 + b.bondCount;
      if (sb !== sa) return sb - sa;
      return a.name.localeCompare(b.name);
    });

    return {
      sourceMode: sourceMode,
      strands: strands,
      dnaStrands: dnaStrands || [],
      allStrands: allStrands,
      dnaMeta: dnaMeta || null,
      strandMap: strandMap,
      nodeMap: nodeMap,
      adjMap: adjMap,
      hubIds: hubIds,
      allCells: allCells
    };
  }

  function getStrandsForNode(nodeId) {
    if (!MODEL || !nodeId) return [];
    var hits = [];
    MODEL.allStrands.forEach(function (st) {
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

  function buildTissueGraph(rootId) {
    var rootEdges = (MODEL.adjMap[rootId] || []).slice();
    rootEdges.sort(function (a, b) {
      var sc = (b.scope === "cross" ? 1 : 0) - (a.scope === "cross" ? 1 : 0);
      if (sc !== 0) return sc;
      var tr = (TIER_RANK[b.tier] || 0) - (TIER_RANK[a.tier] || 0);
      if (tr !== 0) return tr;
      return (b.score || 0) - (a.score || 0);
    });

    var hop1 = rootEdges.slice(0, 16);
    var seen = {};
    seen[rootId] = true;
    hop1.forEach(function (e) { seen[e.targetId] = true; });

    var hop2Candidates = [];
    var hop2Seen = {};
    var links2 = [];

    hop1.forEach(function (e1) {
      var nbrEdges = (MODEL.adjMap[e1.targetId] || []).slice();
      nbrEdges.sort(function (a, b) {
        var sc = (b.scope === "cross" ? 1 : 0) - (a.scope === "cross" ? 1 : 0);
        if (sc !== 0) return sc;
        return (TIER_RANK[b.tier] || 0) - (TIER_RANK[a.tier] || 0);
      });
      var addedForParent = 0;
      for (var i = 0; i < nbrEdges.length && addedForParent < 4; i++) {
        var e2 = nbrEdges[i];
        if (e2.targetId === rootId) continue;
        if (seen[e2.targetId]) {
          if (e1.targetId < e2.targetId) {
            links2.push({ from: e1.targetId, to: e2.targetId, tier: e2.tier });
          }
          continue;
        }
        if (!hop2Seen[e2.targetId]) {
          hop2Seen[e2.targetId] = true;
          var deg = (MODEL.adjMap[e2.targetId] || []).length;
          hop2Candidates.push({
            id: e2.targetId,
            name: e2.targetName,
            corpus: e2.targetCorpus,
            tier: e2.tier,
            bondType: e2.bondType,
            viaId: e1.targetId,
            viaName: e1.targetName,
            signal: (e2.scope === "cross" ? 20 : 0) + (TIER_RANK[e2.tier] || 0) * 5 + Math.min(deg, 15)
          });
          addedForParent++;
        }
      }
    });

    hop2Candidates.sort(function (a, b) { return b.signal - a.signal; });
    var hop2 = hop2Candidates.slice(0, 28);
    var hop2Ids = {};
    hop2.forEach(function (h) {
      hop2Ids[h.id] = true;
      links2.push({ from: h.viaId, to: h.id, tier: h.tier });
    });
    hop1.forEach(function (e1) {
      (MODEL.adjMap[e1.targetId] || []).forEach(function (e2) {
        if (hop2Ids[e2.targetId]) {
          var exists = links2.some(function (l) {
            return (l.from === e1.targetId && l.to === e2.targetId) || (l.from === e2.targetId && l.to === e1.targetId);
          });
          if (!exists) links2.push({ from: e1.targetId, to: e2.targetId, tier: e2.tier });
        }
      });
    });

    return { hop1: hop1, hop2: hop2, links2: links2 };
  }

  // ------------------------------------------------------------- 2. MODE SWITCHING
  function setMode(mode, opts) {
    opts = opts || {};
    if (!MODEL) return;
    if (mode !== "atlas" && mode !== "helix" && mode !== "cell") mode = "atlas";
    STATE.mode = mode;

    document.body.setAttribute("data-cw-mode", mode);

    var sw = $("cw-mode-switcher");
    if (sw) {
      sw.querySelectorAll(".mode-btn").forEach(function (b) {
        var active = b.getAttribute("data-mode") === mode;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", active ? "true" : "false");
      });
    }

    var mapSvg = $("map-svg");
    var landList = $("landmass-list");
    var mapEmpty = $("map-empty");
    var drillNav = $("drill-nav");
    var tierBar = document.querySelector(".tier-bar");
    var zoomBar = document.querySelector(".zoom-controls");
    var helixStage = $("helix-stage");
    var cellStage = $("cell-stage");

    var isAtlas = mode === "atlas";
    var orbStage = $("atlas-orbital-stage");
    if (EX() && typeof EX().syncAtlasDisplay === "function") {
      EX().syncAtlasDisplay(isAtlas);
    } else {
      var frDrilled = !!(window.__CORPUSWEB_FRACTAL__ && window.__CORPUSWEB_FRACTAL__.state && window.__CORPUSWEB_FRACTAL__.state().path.length > 0);
      var showDrillSvg = isAtlas && frDrilled;
      if (mapSvg) { mapSvg.style.display = showDrillSvg ? "" : "none"; if (showDrillSvg) mapSvg.removeAttribute("hidden"); else mapSvg.setAttribute("hidden", ""); }
      if (orbStage) orbStage.hidden = !(isAtlas && !frDrilled);
    }
    if (landList) landList.hidden = !isAtlas;
    if (mapEmpty && !isAtlas) mapEmpty.hidden = true;
    if (drillNav) drillNav.hidden = !isAtlas;
    if (tierBar) tierBar.hidden = !isAtlas;
    if (zoomBar) zoomBar.hidden = !isAtlas;
    if (helixStage) helixStage.hidden = mode !== "helix";
    if (cellStage) cellStage.hidden = mode !== "cell";

    if (mode !== "helix") { destroyHelix3D(); STATE.genomeBrowserOpen = false; }
    if (mode !== "cell") destroyCell3D();

    if (mode === "helix") {
      if (opts.strandId && MODEL.strandMap[opts.strandId]) {
        STATE.strandId = opts.strandId;
        STATE.tierFilter = "ALL";
        STATE.ledgerQuery = "";
        STATE.ledgerCorpus = "ALL";
        STATE.ledgerBondType = "ALL";
      }
      if (opts.rungId) STATE.selectedRungId = opts.rungId;
      renderHelixView();
      if (!opts.silent) {
        var h = STATE.strandId === "all-bridges" && !STATE.selectedRungId
          ? "view=helix"
          : ("helix=" + encodeURIComponent(STATE.strandId) + (STATE.selectedRungId ? "&rung=" + encodeURIComponent(STATE.selectedRungId) : ""));
        setHash(h, !!opts.replace);
      }
      announce("Double-Helix DNA Workbench: " + (MODEL.strandMap[STATE.strandId] ? MODEL.strandMap[STATE.strandId].name : ""));
    } else if (mode === "cell") {
      var targetId = opts.cellId || STATE.cellId || pickDefaultCellId();
      openCell(targetId, { silent: !!opts.silent, replace: !!opts.replace, resetTrail: !!opts.resetTrail });
    } else {
      if (M() && M().clearSelection && !opts.silent) {
        M().clearSelection();
      }
      announce("Atlas Collision Map view");
    }
  }

  function pickDefaultCellId() {
    if (!MODEL) return null;
    if (MODEL.nodeMap["silas:node:person:The-serpent"]) return "silas:node:person:The-serpent";
    if (MODEL.hubIds && MODEL.hubIds.length) return MODEL.hubIds[0];
    var keys = Object.keys(MODEL.nodeMap);
    return keys[0] || null;
  }

  // ------------------------------------------------------------- 3. HELIX WORKBENCH VIEW
  function getFilteredSortedRungs(strand) {
    var q = String(STATE.ledgerQuery || "").trim().toLowerCase();
    var list = (strand.rungs || []).map(function (r, idx) {
      return { rung: r, origIdx: idx };
    }).filter(function (item) {
      var r = item.rung;
      if (STATE.tierFilter !== "ALL" && r.tier !== STATE.tierFilter) return false;
      if (STATE.ledgerCorpus !== "ALL" && r.left.corpus !== STATE.ledgerCorpus && r.right.corpus !== STATE.ledgerCorpus) return false;
      if (STATE.ledgerBondType !== "ALL" && r.bondType !== STATE.ledgerBondType) return false;
      if (q) {
        var hay = [
          r.left.label, r.right.label, r.term, r.why, r.bondType,
          r.tier, corpusName(r.left.corpus), corpusName(r.right.corpus), r.source
        ].join(" ").toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });

    if (STATE.ledgerSort === "score") {
      list.sort(function (a, b) {
        var sa = a.rung.score != null ? a.rung.score : -1;
        var sb = b.rung.score != null ? b.rung.score : -1;
        if (sb !== sa) return sb - sa;
        return a.origIdx - b.origIdx;
      });
    } else if (STATE.ledgerSort === "tier") {
      list.sort(function (a, b) {
        var ta = TIER_RANK[a.rung.tier] || 0;
        var tb = TIER_RANK[b.rung.tier] || 0;
        if (tb !== ta) return tb - ta;
        var sa = a.rung.score != null ? a.rung.score : -1;
        var sb = b.rung.score != null ? b.rung.score : -1;
        if (sb !== sa) return sb - sa;
        return a.origIdx - b.origIdx;
      });
    }
    return list;
  }

  function renderGenomeBrowserCards() {
    var grid = $("gb-card-grid");
    var countEl = $("gb-match-count");
    if (!grid || !MODEL) return;

    var q = String(STATE.genomeQuery || "").trim().toLowerCase();
    var list = MODEL.allStrands.filter(function (st) {
      if (STATE.genomeScope === "canonical" && !st.isCanonical) return false;
      if (STATE.genomeScope === "dna" && !st.isDnaSpine) return false;
      if (q && st.searchText.indexOf(q) < 0) return false;
      return true;
    });

    list.sort(function (a, b) {
      if (STATE.genomeSort === "score") {
        var sa = a.topScore != null ? a.topScore : -1;
        var sb = b.topScore != null ? b.topScore : -1;
        if (sb !== sa) return sb - sa;
        return b.rungs.length - a.rungs.length;
      }
      if (STATE.genomeSort === "documented") {
        if (b.documentedCount !== a.documentedCount) return b.documentedCount - a.documentedCount;
        return b.rungs.length - a.rungs.length;
      }
      if (STATE.genomeSort === "span") {
        if (b.corpusSpan !== a.corpusSpan) return b.corpusSpan - a.corpusSpan;
        return b.rungs.length - a.rungs.length;
      }
      return b.rungs.length - a.rungs.length;
    });

    if (countEl) countEl.textContent = list.length + " of " + MODEL.allStrands.length + " strands";

    if (!list.length) {
      grid.innerHTML = '<div class="gb-empty">No strands match "' + esc(STATE.genomeQuery) + '". Try clearing the filter.</div>';
      return;
    }

    grid.innerHTML = list.map(function (st) {
      var active = st.id === STATE.strandId;
      var total = Math.max(1, st.rungs.length);
      var tc = st.tierCounts;
      var barSegs = ["DOCUMENTED", "ATTESTED", "ASSERTED", "CANDIDATE", "NEGATIVE"].map(function (tk) {
        if (!tc[tk]) return "";
        var pct = (tc[tk] / total) * 100;
        return '<span class="gb-bar-seg" style="width:' + pct.toFixed(1) + '%;background:' + TIER_COLORS[tk] + '" title="' + tk + ": " + tc[tk] + '"></span>';
      }).join("");

      var dots = st.corpora.slice(0, 6).map(function (c) {
        return '<i class="gb-c-dot" style="background:' + esc(corpusColor(c)) + '" title="' + esc(corpusName(c)) + '"></i>';
      }).join("");

      return '<button type="button" class="gb-card' + (active ? " active" : "") + '" data-gb-select="' + esc(st.id) + '">' +
        '<div class="gb-card-top">' +
          '<span class="gb-card-kind ' + (st.isCanonical ? "is-canon" : "is-dna") + '">' + (st.isCanonical ? "CANONICAL" : "DNA SPINE") + '</span>' +
          '<span class="gb-card-rungs">' + st.rungs.length + (st.rungs.length === 1 ? " rung" : " rungs") + '</span>' +
        '</div>' +
        '<strong class="gb-card-title">' + esc(st.name) + '</strong>' +
        '<div class="gb-card-meta">' +
          '<span class="gb-c-dots">' + dots + '<small>' + st.corpusSpan + (st.corpusSpan === 1 ? " corpus" : " corpora") + '</small></span>' +
          (st.topScore != null ? '<span class="gb-score-pill">' + st.topScore + '/100</span>' : '') +
        '</div>' +
        '<div class="gb-tier-bar" aria-label="Proof tier distribution">' + barSegs + '</div>' +
      '</button>';
    }).join("");

    grid.querySelectorAll("[data-gb-select]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var sid = btn.getAttribute("data-gb-select");
        STATE.strandId = sid;
        STATE.tierFilter = "ALL";
        STATE.ledgerQuery = "";
        STATE.ledgerCorpus = "ALL";
        STATE.ledgerBondType = "ALL";
        STATE.selectedRungId = null;
        STATE.genomeBrowserOpen = false;
        renderHelixView();
        setHash("helix=" + encodeURIComponent(STATE.strandId));
        var st = MODEL.strandMap[STATE.strandId];
        if (st && st.rungs.length) selectHelixRung(st.rungs[0].id, true);
      });
    });
  }

  function renderBasePairLedger(strand) {
    var listEl = $("bp-ledger-list");
    var countEl = $("bp-ledger-count");
    var clearBtn = $("bp-ledger-clear");
    if (!listEl || !strand) return;

    var matched = getFilteredSortedRungs(strand);
    var isFiltered = STATE.tierFilter !== "ALL" || STATE.ledgerCorpus !== "ALL" || STATE.ledgerBondType !== "ALL" || !!String(STATE.ledgerQuery || "").trim();

    if (countEl) {
      countEl.textContent = "Showing " + matched.length + " of " + strand.rungs.length + " base pairs";
    }
    if (clearBtn) clearBtn.hidden = !isFiltered;

    if (activeHelix3D && activeHelix3D.setVisibleRungIds) {
      if (!isFiltered) {
        activeHelix3D.setVisibleRungIds(null);
      } else {
        var idMap = {};
        matched.forEach(function (m) { idMap[m.rung.id] = true; });
        activeHelix3D.setVisibleRungIds(idMap);
      }
    }

    if (!matched.length) {
      listEl.innerHTML = '<div class="bp-empty">No base pairs match the current ledger filters. Adjust search, corpus, bond type, or proof tier above.</div>';
      return;
    }

    listEl.innerHTML = matched.map(function (item) {
      var r = item.rung;
      var active = r.id === STATE.selectedRungId;
      var colL = corpusColor(r.left.corpus);
      var colR = corpusColor(r.right.corpus);
      var quoteText = cleanPublicText(r.why || (r.evidence && r.evidence[0] && r.evidence[0].source) || "");
      return '<button type="button" class="bp-row' + (active ? " active" : "") + '" data-bp-rung="' + esc(r.id) + '">' +
        '<div class="bp-row-head">' +
          '<span class="bp-idx">#' + (item.origIdx + 1) + '</span>' +
          badge(r.tier) +
          '<span class="bp-bond-pill">' + esc(r.bondType) + '</span>' +
          (r.term ? '<span class="bp-term-chip">' + esc(truncate(r.term, 36)) + '</span>' : '') +
          (r.score != null ? '<span class="bp-score">' + esc(r.score) + '/100</span>' : '') +
        '</div>' +
        '<div class="bp-pair">' +
          '<div class="bp-cell"><i style="background:' + esc(colL) + '"></i><span><small>' + esc(corpusName(r.left.corpus)) + '</small><strong>' + esc(r.left.label) + '</strong></span></div>' +
          '<span class="bp-arrow" aria-hidden="true">\u21c4</span>' +
          '<div class="bp-cell"><i style="background:' + esc(colR) + '"></i><span><small>' + esc(corpusName(r.right.corpus)) + '</small><strong>' + esc(r.right.label) + '</strong></span></div>' +
        '</div>' +
        (quoteText ? '<p class="bp-snippet">' + highlightTermHtml(truncate(quoteText, 210), r.term) + '</p>' : '') +
      '</button>';
    }).join("");

    listEl.querySelectorAll("[data-bp-rung]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        selectHelixRung(btn.getAttribute("data-bp-rung"), false);
      });
    });
  }

  function renderHelixView() {
    var stage = $("helix-stage");
    if (!stage || !MODEL) return;

    var strand = MODEL.strandMap[STATE.strandId] || MODEL.strands[0];
    if (!strand) return;
    STATE.strandId = strand.id;

    var counts = { ALL: strand.rungs.length, DOCUMENTED: 0, ATTESTED: 0, ASSERTED: 0, CANDIDATE: 0, NEGATIVE: 0 };
    var corpusCounts = {};
    var bondCounts = {};
    strand.rungs.forEach(function (r) {
      if (counts[r.tier] != null) counts[r.tier]++;
      corpusCounts[r.left.corpus] = (corpusCounts[r.left.corpus] || 0) + 1;
      if (r.right.corpus !== r.left.corpus) {
        corpusCounts[r.right.corpus] = (corpusCounts[r.right.corpus] || 0) + 1;
      }
      bondCounts[r.bondType] = (bondCounts[r.bondType] || 0) + 1;
    });

    var activeRung = null;
    if (STATE.selectedRungId) {
      activeRung = strand.rungs.find(function (r) { return r.id === STATE.selectedRungId; }) || null;
    }
    if (!activeRung && strand.rungs.length) {
      activeRung = strand.rungs[0];
      STATE.selectedRungId = activeRung.id;
    }

    var strandPillsHtml = MODEL.strands.map(function (st) {
      var active = st.id === strand.id;
      return '<button type="button" class="helix-strand-pill' + (active ? " active" : "") + '" data-strand-id="' + esc(st.id) + '" aria-pressed="' + (active ? "true" : "false") + '">' +
        '<span>' + esc(st.name) + '</span>' +
        '<span class="helix-pill-count">' + st.rungs.length + '</span>' +
      '</button>';
    }).join("");

    var totalStrands = MODEL.allStrands.length;
    var browseBtnHtml =
      '<button type="button" id="btn-genome-browser" class="helix-strand-pill gb-trigger' + (STATE.genomeBrowserOpen || strand.isDnaSpine ? " active" : "") + '" aria-expanded="' + (STATE.genomeBrowserOpen ? "true" : "false") + '">' +
        '<span>\ud83e\uddec Browse ' + totalStrands + ' Strands</span>' +
        '<span class="helix-pill-count">' + (STATE.genomeBrowserOpen ? "\u25b4" : "\u25be") + '</span>' +
      '</button>';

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

    var badgeText = MODEL.dnaMeta
      ? ("Live D.dna · " + MODEL.dnaMeta.cells + " Cells · " + MODEL.dnaMeta.bonds + " Bonds · " + MODEL.dnaMeta.strands + " Motifs")
      : "Live Snapshot · DNA Ready";

    var corpusOpts = Object.keys(corpusCounts).sort(function (a, b) { return corpusCounts[b] - corpusCounts[a]; }).map(function (c) {
      return '<option value="' + esc(c) + '"' + (STATE.ledgerCorpus === c ? " selected" : "") + '>' + esc(corpusName(c) + " (" + corpusCounts[c] + ")") + '</option>';
    }).join("");

    var bondOpts = Object.keys(bondCounts).sort(function (a, b) { return bondCounts[b] - bondCounts[a]; }).map(function (bt) {
      return '<option value="' + esc(bt) + '"' + (STATE.ledgerBondType === bt ? " selected" : "") + '>' + esc(bt + " (" + bondCounts[bt] + ")") + '</option>';
    }).join("");

    var genomePanelHtml =
      '<section id="genome-browser-panel" class="gb-panel"' + (STATE.genomeBrowserOpen ? "" : " hidden") + ' aria-label="Genome Browser across all strands">' +
        '<div class="gb-head">' +
          '<div>' +
            '<span class="gb-kicker">GENOME BROWSER · ' + totalStrands + ' LIVE STRANDS</span>' +
            '<strong id="gb-match-count"></strong>' +
          '</div>' +
          '<button type="button" id="gb-close" class="insp-close" aria-label="Close Genome Browser">\u2715</button>' +
        '</div>' +
        '<div class="gb-controls">' +
          '<input type="search" id="gb-search" class="cw-search-input gb-search" value="' + esc(STATE.genomeQuery) + '" placeholder="Search ' + totalStrands + ' strands by motif, title, corpus, or term\u2026" autocomplete="off">' +
          '<div class="gb-scope-pills" role="group" aria-label="Filter strand source">' +
            '<button type="button" class="gb-pill' + (STATE.genomeScope === "all" ? " active" : "") + '" data-gb-scope="all">All (' + totalStrands + ')</button>' +
            '<button type="button" class="gb-pill' + (STATE.genomeScope === "canonical" ? " active" : "") + '" data-gb-scope="canonical">Canonical (' + MODEL.strands.length + ')</button>' +
            '<button type="button" class="gb-pill' + (STATE.genomeScope === "dna" ? " active" : "") + '" data-gb-scope="dna">DNA Spine (' + MODEL.dnaStrands.length + ')</button>' +
          '</div>' +
          '<div class="gb-sort-pills" role="group" aria-label="Sort strands">' +
            '<button type="button" class="gb-pill' + (STATE.genomeSort === "rungs" ? " active" : "") + '" data-gb-sort="rungs">Most Rungs</button>' +
            '<button type="button" class="gb-pill' + (STATE.genomeSort === "score" ? " active" : "") + '" data-gb-sort="score">Highest Score</button>' +
            '<button type="button" class="gb-pill' + (STATE.genomeSort === "documented" ? " active" : "") + '" data-gb-sort="documented">Most Documented</button>' +
            '<button type="button" class="gb-pill' + (STATE.genomeSort === "span" ? " active" : "") + '" data-gb-sort="span">Corpus Span</button>' +
          '</div>' +
        '</div>' +
        '<div id="gb-card-grid" class="gb-card-grid"></div>' +
      '</section>';

    destroyHelix3D();
    var use3D = STATE.renderMode === "3d" && !!window.__CORPUSWEB_HELIX3D__;
    var filteredFor2D = getFilteredSortedRungs(strand).map(function (x) { return x.rung; });

    var stageBodyHtml = use3D
      ? '<div id="helix-3d-host" class="helix-3d-host"></div>'
      : '<div class="helix-2d-bar">' +
          '<span class="helix-2d-note">2D Schematic View</span>' +
          '<div class="h3d-dim-toggle" role="group" aria-label="Switch between 3D and 2D view">' +
            '<button type="button" class="h3d-dim-btn" data-helix-dim="3d" aria-pressed="false">3D</button>' +
            '<button type="button" class="h3d-dim-btn active" data-helix-dim="2d" aria-pressed="true">2D</button>' +
          '</div>' +
        '</div>' +
        '<div class="helix-canvas-scroll">' + buildHelixSvg(filteredFor2D, activeRung ? activeRung.id : null) + '</div>';

    var ledgerHtml =
      '<section class="bp-ledger" id="bp-ledger" aria-label="Synchronized Base-Pair Evidence Ledger">' +
        '<div class="bp-ledger-head">' +
          '<div>' +
            '<span class="bp-kicker">SYNCHRONIZED BASE-PAIR LEDGER</span>' +
            '<span class="bp-count" id="bp-ledger-count"></span>' +
          '</div>' +
          '<button type="button" id="bp-ledger-clear" class="bp-clear-btn" hidden>Clear filters</button>' +
        '</div>' +
        '<div class="bp-ledger-filters">' +
          '<input type="search" id="bp-search" class="cw-search-input bp-search" value="' + esc(STATE.ledgerQuery) + '" placeholder="Filter base pairs by quote, cell, or matched term\u2026" autocomplete="off">' +
          '<select id="bp-corpus" class="cw-select" aria-label="Filter ledger by corpus">' +
            '<option value="ALL">All corpora</option>' + corpusOpts +
          '</select>' +
          '<select id="bp-bond" class="cw-select" aria-label="Filter ledger by bond type">' +
            '<option value="ALL">All bond types</option>' + bondOpts +
          '</select>' +
          '<select id="bp-sort" class="cw-select" aria-label="Sort ledger">' +
            '<option value="helix"' + (STATE.ledgerSort === "helix" ? " selected" : "") + '>Sort: Helix Order</option>' +
            '<option value="score"' + (STATE.ledgerSort === "score" ? " selected" : "") + '>Sort: Highest Score</option>' +
            '<option value="tier"' + (STATE.ledgerSort === "tier" ? " selected" : "") + '>Sort: Proof Tier</option>' +
          '</select>' +
        '</div>' +
        '<div class="bp-ledger-list" id="bp-ledger-list"></div>' +
      '</section>';

    stage.innerHTML =
      '<div class="helix-controls">' +
        '<div class="helix-strand-bar" role="group" aria-label="Select DNA strand">' + strandPillsHtml + browseBtnHtml + '</div>' +
        '<div class="helix-filter-row">' +
          '<div class="helix-tier-bar" role="group" aria-label="Filter helix rungs by proof tier">' + tierBtnsHtml + '</div>' +
          '<span class="helix-source-badge">' + esc(badgeText) + '</span>' +
        '</div>' +
        '<div class="helix-summary-strip">' +
          '<strong>' + esc(strand.name) + '</strong>' +
          '<span class="helix-summary-sep" aria-hidden="true">\u00b7</span>' +
          '<span>' + strand.rungs.length + ' rungs · ' + strand.corpusSpan + ' corpora' + (strand.topScore != null ? ' · Top ' + strand.topScore + '/100' : '') + '</span>' +
          '<span class="helix-summary-sub">' + esc(strand.subtitle) + '</span>' +
        '</div>' +
      '</div>' +
      genomePanelHtml +
      stageBodyHtml +
      ledgerHtml;

    stage.querySelectorAll("[data-strand-id]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        STATE.strandId = btn.getAttribute("data-strand-id");
        STATE.tierFilter = "ALL";
        STATE.ledgerQuery = "";
        STATE.ledgerCorpus = "ALL";
        STATE.ledgerBondType = "ALL";
        STATE.selectedRungId = null;
        STATE.genomeBrowserOpen = false;
        renderHelixView();
        setHash("helix=" + encodeURIComponent(STATE.strandId));
        var st = MODEL.strandMap[STATE.strandId];
        if (st && st.rungs.length) selectHelixRung(st.rungs[0].id, true);
      });
    });

    var gbTrigger = $("btn-genome-browser");
    var gbPanel = $("genome-browser-panel");
    var gbClose = $("gb-close");
    if (gbTrigger && gbPanel) {
      gbTrigger.addEventListener("click", function () {
        STATE.genomeBrowserOpen = !STATE.genomeBrowserOpen;
        gbPanel.hidden = !STATE.genomeBrowserOpen;
        gbTrigger.setAttribute("aria-expanded", STATE.genomeBrowserOpen ? "true" : "false");
        gbTrigger.querySelector(".helix-pill-count").textContent = STATE.genomeBrowserOpen ? "\u25b4" : "\u25be";
        if (STATE.genomeBrowserOpen) {
          renderGenomeBrowserCards();
          var inp = $("gb-search");
          if (inp) inp.focus();
        }
      });
    }
    if (gbClose && gbPanel) {
      gbClose.addEventListener("click", function () {
        STATE.genomeBrowserOpen = false;
        gbPanel.hidden = true;
        if (gbTrigger) {
          gbTrigger.setAttribute("aria-expanded", "false");
          gbTrigger.querySelector(".helix-pill-count").textContent = "\u25be";
        }
      });
    }
    var gbSearch = $("gb-search");
    if (gbSearch) {
      gbSearch.addEventListener("input", function () {
        STATE.genomeQuery = gbSearch.value;
        renderGenomeBrowserCards();
      });
    }
    stage.querySelectorAll("[data-gb-scope]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        STATE.genomeScope = btn.getAttribute("data-gb-scope");
        stage.querySelectorAll("[data-gb-scope]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        renderGenomeBrowserCards();
      });
    });
    stage.querySelectorAll("[data-gb-sort]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        STATE.genomeSort = btn.getAttribute("data-gb-sort");
        stage.querySelectorAll("[data-gb-sort]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        renderGenomeBrowserCards();
      });
    });
    if (STATE.genomeBrowserOpen) renderGenomeBrowserCards();

    stage.querySelectorAll("[data-helix-tier]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        STATE.tierFilter = btn.getAttribute("data-helix-tier");
        stage.querySelectorAll("[data-helix-tier]").forEach(function (b) {
          var on = b === btn;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        renderBasePairLedger(strand);
        if (!use3D) renderHelixView();
      });
    });

    var bpSearch = $("bp-search");
    var bpCorpus = $("bp-corpus");
    var bpBond = $("bp-bond");
    var bpSort = $("bp-sort");
    var bpClear = $("bp-ledger-clear");
    if (bpSearch) bpSearch.addEventListener("input", function () { STATE.ledgerQuery = bpSearch.value; renderBasePairLedger(strand); });
    if (bpCorpus) bpCorpus.addEventListener("change", function () { STATE.ledgerCorpus = bpCorpus.value; renderBasePairLedger(strand); });
    if (bpBond) bpBond.addEventListener("change", function () { STATE.ledgerBondType = bpBond.value; renderBasePairLedger(strand); });
    if (bpSort) bpSort.addEventListener("change", function () { STATE.ledgerSort = bpSort.value; renderBasePairLedger(strand); });
    if (bpClear) {
      bpClear.addEventListener("click", function () {
        STATE.tierFilter = "ALL";
        STATE.ledgerQuery = "";
        STATE.ledgerCorpus = "ALL";
        STATE.ledgerBondType = "ALL";
        if (bpSearch) bpSearch.value = "";
        if (bpCorpus) bpCorpus.value = "ALL";
        if (bpBond) bpBond.value = "ALL";
        stage.querySelectorAll("[data-helix-tier]").forEach(function (b) {
          var on = b.getAttribute("data-helix-tier") === "ALL";
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        renderBasePairLedger(strand);
      });
    }

    if (use3D) {
      var host3d = $("helix-3d-host");
      activeHelix3D = window.__CORPUSWEB_HELIX3D__.mountHelix3D(host3d, {
        rungs: strand.rungs,
        activeRungId: activeRung ? activeRung.id : null,
        corpusColor: corpusColor,
        corpusName: corpusName,
        onSelectRung: function (rid) { selectHelixRung(rid, false); },
        onSwitch2D: function () {
          STATE.renderMode = "2d";
          renderHelixView();
        }
      });
    } else {
      stage.querySelectorAll("[data-helix-dim]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (btn.getAttribute("data-helix-dim") === "3d") {
            STATE.renderMode = "3d";
            renderHelixView();
          }
        });
      });
      stage.querySelectorAll("[data-rung-id]").forEach(function (el) {
        var activate = function (e) {
          if (e.target && e.target.closest && e.target.closest("[data-jump-cell]")) return;
          selectHelixRung(el.getAttribute("data-rung-id"), false);
        };
        el.addEventListener("click", activate);
        el.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(e); }
        });
      });
      stage.querySelectorAll("[data-jump-cell]").forEach(function (el) {
        el.addEventListener("click", function (e) {
          e.stopPropagation();
          var cid = el.getAttribute("data-jump-cell");
          if (cid) setMode("cell", { cellId: cid });
        });
      });
    }

    renderBasePairLedger(strand);

    if (activeRung) {
      renderRungInspector(activeRung, strand);
    } else {
      renderEmptyHelixInspector(strand);
    }
  }

  function buildHelixSvg(rungs, activeRungId) {
    if (!rungs.length) {
      return '<div class="helix-empty">No rungs match the active filter in this strand.</div>';
    }
    var W = 780, cx = W / 2, amp = 112, topPad = 68, step = 68;
    var H = Math.max(360, topPad + rungs.length * step + 48);

    function yAt(i) { return topPad + i * step; }
    function phase(y) { return ((y - topPad) / step) * 0.78 + 0.35; }
    function xAnchor(y) { return cx - amp * Math.sin(phase(y)); }
    function xEcho(y) { return cx + amp * Math.sin(phase(y)); }

    var samples = Math.max(60, rungs.length * 10);
    var yEnd = yAt(rungs.length - 1) + 26;
    var dAnchor = [], dEcho = [];
    for (var s = 0; s <= samples; s++) {
      var yy = (topPad - 24) + (yEnd - (topPad - 24)) * (s / samples);
      var cmd = s === 0 ? "M" : "L";
      dAnchor.push(cmd + xAnchor(yy).toFixed(1) + "," + yy.toFixed(1));
      dEcho.push(cmd + xEcho(yy).toFixed(1) + "," + yy.toFixed(1));
    }

    var rungsSvg = rungs.map(function (r, idx) {
      var y = yAt(idx);
      var sinV = Math.sin(phase(y));
      var xL = cx - amp * sinV, xR = cx + amp * sinV;
      var leftX = Math.min(xL, xR), rightX = Math.max(xL, xR);
      var anchorIsLeft = xL <= xR;
      var tierColor = TIER_COLORS[r.tier] || "#8fa2c9";
      var colL = corpusColor(r.left.corpus), colR = corpusColor(r.right.corpus);
      var isAct = r.id === activeRungId;
      var dashed = (r.tier === "CANDIDATE" || r.isNegative) ? ' stroke-dasharray="5 4"' : "";
      var badgeTxt = r.isNegative ? "0 ROWS" : (r.score != null ? (r.score + "/100") : r.bondType);
      var pillW = Math.max(64, badgeTxt.length * 6.5 + 16);

      return '<g class="helix-rung' + (isAct ? " active" : "") + (r.isNegative ? " negative" : "") + '" data-rung-id="' + esc(r.id) + '" tabindex="0" role="button">' +
        '<line class="helix-rung-hit" x1="' + (leftX - 18).toFixed(1) + '" y1="' + y + '" x2="' + (rightX + 18).toFixed(1) + '" y2="' + y + '"/>' +
        '<line class="helix-rung-bar" x1="' + leftX.toFixed(1) + '" y1="' + y + '" x2="' + rightX.toFixed(1) + '" y2="' + y + '" stroke="' + tierColor + '" stroke-width="' + (isAct ? 4.2 : 2.6) + '"' + dashed + '/>' +
        '<g class="helix-mid-pill"><rect x="' + (cx - pillW / 2).toFixed(1) + '" y="' + (y - 11) + '" width="' + pillW.toFixed(1) + '" height="22" rx="11" fill="#0d1428" stroke="' + tierColor + '" stroke-width="' + (isAct ? 1.8 : 1.1) + '"/>' +
        '<text x="' + cx + '" y="' + (y + 3.5) + '" text-anchor="middle" class="helix-pill-txt">' + esc(badgeTxt) + '</text></g>' +
        '<g class="helix-node-end" ' + (r.left.nodeId ? 'data-jump-cell="' + esc(r.left.nodeId) + '"' : "") + '>' +
          '<circle cx="' + xL.toFixed(1) + '" cy="' + y + '" r="' + (isAct ? 9.5 : 7.5) + '" fill="' + esc(colL) + '" stroke="#0b1122" stroke-width="2"/>' +
          '<text x="' + (anchorIsLeft ? leftX - 16 : rightX + 16).toFixed(1) + '" y="' + (y - 2) + '" text-anchor="' + (anchorIsLeft ? "end" : "start") + '" class="helix-ep-label">' + esc(truncate(r.left.label, 24)) + '</text>' +
          '<text x="' + (anchorIsLeft ? leftX - 16 : rightX + 16).toFixed(1) + '" y="' + (y + 12) + '" text-anchor="' + (anchorIsLeft ? "end" : "start") + '" class="helix-ep-sub" fill="' + esc(colL) + '">' + esc(corpusName(r.left.corpus)) + '</text>' +
        '</g>' +
        '<g class="helix-node-end" ' + (r.right.nodeId ? 'data-jump-cell="' + esc(r.right.nodeId) + '"' : "") + '>' +
          '<circle cx="' + xR.toFixed(1) + '" cy="' + y + '" r="' + (isAct ? 9.5 : 7.5) + '" fill="' + esc(colR) + '" stroke="#0b1122" stroke-width="2"/>' +
          '<text x="' + (anchorIsLeft ? rightX + 16 : leftX - 16).toFixed(1) + '" y="' + (y - 2) + '" text-anchor="' + (anchorIsLeft ? "start" : "end") + '" class="helix-ep-label">' + esc(truncate(r.right.label, 24)) + '</text>' +
          '<text x="' + (anchorIsLeft ? rightX + 16 : leftX - 16).toFixed(1) + '" y="' + (y + 12) + '" text-anchor="' + (anchorIsLeft ? "start" : "end") + '" class="helix-ep-sub" fill="' + esc(colR) + '">' + esc(corpusName(r.right.corpus)) + '</text>' +
        '</g>' +
      '</g>';
    }).join("");

    return '<svg class="helix-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="2D Double-helix DNA schematic">' +
      '<defs><linearGradient id="hx-anchor-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f2c14e" stop-opacity=".95"/><stop offset="100%" stop-color="#ff9f43" stop-opacity=".75"/></linearGradient>' +
      '<linearGradient id="hx-echo-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#4cc9f0" stop-opacity=".95"/><stop offset="100%" stop-color="#b28dff" stop-opacity=".75"/></linearGradient></defs>' +
      '<path d="' + dAnchor.join(" ") + '" fill="none" stroke="url(#hx-anchor-grad)" stroke-width="3.6" stroke-linecap="round" opacity=".88"/>' +
      '<path d="' + dEcho.join(" ") + '" fill="none" stroke="url(#hx-echo-grad)" stroke-width="3.6" stroke-linecap="round" opacity=".88"/>' +
      rungsSvg + '</svg>';
  }

  function highlightActiveRungSvg(rungId) {
    var stage = $("helix-stage");
    if (!stage) return;
    stage.querySelectorAll(".helix-rung").forEach(function (el) {
      el.classList.toggle("active", el.getAttribute("data-rung-id") === rungId);
    });
    stage.querySelectorAll("[data-bp-rung]").forEach(function (el) {
      el.classList.toggle("active", el.getAttribute("data-bp-rung") === rungId);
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
    if (activeHelix3D && activeHelix3D.focusRung) activeHelix3D.focusRung(rung.id, { pauseSpin: true });
    renderRungInspector(rung, strand);
    if (!silent) {
      setHash("helix=" + encodeURIComponent(strand.id) + "&rung=" + encodeURIComponent(rung.id));
    }
  }

  function stepRung(dir) {
    if (!MODEL || STATE.mode !== "helix") return false;
    var strand = MODEL.strandMap[STATE.strandId];
    if (!strand) return false;
    var list = getFilteredSortedRungs(strand).map(function (x) { return x.rung; });
    if (!list.length) return false;
    var curIdx = list.findIndex(function (r) { return r.id === STATE.selectedRungId; });
    var nextIdx = curIdx < 0 ? 0 : (curIdx + dir + list.length) % list.length;
    selectHelixRung(list[nextIdx].id, false);
    return true;
  }

  function findRelatedRungs(rung, currentStrand) {
    if (!MODEL || !rung) return [];
    var termLow = String(rung.term || "").trim().toLowerCase();
    var leftId = rung.left && rung.left.nodeId;
    var rightId = rung.right && rung.right.nodeId;
    var hits = [];
    var seen = {};
    seen[rung.id] = true;

    MODEL.allStrands.forEach(function (st) {
      for (var i = 0; i < st.rungs.length; i++) {
        var r = st.rungs[i];
        if (seen[r.id]) continue;
        var matchReason = null;
        if (leftId && (r.left.nodeId === leftId || r.right.nodeId === leftId)) {
          matchReason = "Shared Anchor";
        } else if (rightId && (r.left.nodeId === rightId || r.right.nodeId === rightId)) {
          matchReason = "Shared Echo";
        } else if (termLow.length >= 3 && String(r.term || "").toLowerCase().indexOf(termLow) >= 0) {
          matchReason = "Shared Term";
        }
        if (matchReason) {
          seen[r.id] = true;
          hits.push({ strand: st, rung: r, reason: matchReason, sameStrand: st.id === currentStrand.id });
        }
      }
    });

    hits.sort(function (a, b) {
      if (a.sameStrand !== b.sameStrand) return a.sameStrand ? -1 : 1;
      return (TIER_RANK[b.rung.tier] || 0) - (TIER_RANK[a.rung.tier] || 0);
    });
    return hits.slice(0, 6);
  }

  function buildEvidenceBriefText(r, strand) {
    var lines = [
      "CORPUS WEB — EVIDENCE BRIEF",
      "Strand: " + strand.name + " (" + strand.id + ")",
      "Rung ID: " + r.id,
      "Proof Tier: " + r.tier + " | Bond: " + r.bondType + (r.score != null ? " | Collision Score: " + r.score + "/100" : ""),
      "Anchor (" + corpusName(r.left.corpus) + "): " + r.left.label + (r.left.ref ? " [" + r.left.ref + "]" : ""),
      "Echo (" + corpusName(r.right.corpus) + "): " + r.right.label + (r.right.ref ? " [" + r.right.ref + "]" : "")
    ];
    if (r.term) lines.push("Matched Term: " + r.term);
    if (r.why) lines.push("Evidence: " + cleanPublicText(r.why));
    if (r.tierReason) lines.push("Proof Standard: " + cleanPublicText(r.tierReason));
    if (r.source) lines.push("Source: " + cleanPublicText(r.source));
    lines.push("Deep Link: https://corpusweb.org/map.html#helix=" + encodeURIComponent(strand.id) + "&rung=" + encodeURIComponent(r.id));
    return lines.join("\n");
  }

  function renderEmptyHelixInspector(strand) {
    $("insp-kicker").textContent = "HELIX STRAND";
    $("insp-close").hidden = true;
    $("insp-copy-link").hidden = false;
    $("insp-body").innerHTML =
      '<h2>' + esc(strand.name) + '</h2>' +
      '<p class="muted">' + esc(strand.subtitle) + '</p>' +
      '<p class="callout">Select any rung in the 3D Helix or Base-Pair Ledger to inspect side-by-side citations and provenance.</p>';
  }

  function renderRungInspector(r, strand) {
    $("insp-kicker").textContent = r.isNegative ? "NEGATIVE HONESTY CHECK" : "RUNG PROVENANCE WORKBENCH";
    $("insp-close").hidden = true;
    $("insp-copy-link").hidden = false;

    var visible = getFilteredSortedRungs(strand).map(function (x) { return x.rung; });
    var pos = visible.findIndex(function (x) { return x.id === r.id; });
    var posLabel = pos >= 0 ? ("Rung " + (pos + 1) + " / " + visible.length) : ("Rung in " + strand.rungs.length);

    var colL = corpusColor(r.left.corpus);
    var colR = corpusColor(r.right.corpus);

    var html =
      '<div class="wb-stepper">' +
        '<button type="button" class="wb-step-btn" id="wb-prev-rung" title="Previous rung ([)">\u2039 Prev Rung</button>' +
        '<span class="wb-step-pos">' + esc(posLabel) + '</span>' +
        '<button type="button" class="wb-step-btn" id="wb-next-rung" title="Next rung (])">Next Rung \u203a</button>' +
      '</div>';

    html +=
      '<div class="bridge-endpoints wb-endpoints">' +
        '<div class="ep-card wb-ep-card" style="--ep-col:' + esc(colL) + '">' +
          '<span class="ep-corpus">ANCHOR · ' + esc(corpusName(r.left.corpus)) + '</span>' +
          '<strong>' + esc(r.left.label) + '</strong>' +
          (r.left.ref ? (isHttpUrl(r.left.ref)
            ? '<a class="ep-link" href="' + esc(r.left.ref) + '" target="_blank" rel="noopener noreferrer">Open source \u2197</a>'
            : '<code class="ep-ref">' + esc(cleanPublicText(r.left.ref)) + '</code>') : "") +
          (r.left.nodeId ? '<button type="button" class="wb-mini-cell-btn" data-hx-cell="' + esc(r.left.nodeId) + '">\u25ce Inspect Anchor Cell \u2192</button>' : '') +
        '</div>' +
        '<div class="ep-card wb-ep-card" style="--ep-col:' + esc(colR) + '">' +
          '<span class="ep-corpus">ECHO · ' + esc(corpusName(r.right.corpus)) + '</span>' +
          '<strong>' + esc(r.right.label) + '</strong>' +
          (r.right.ref ? (isHttpUrl(r.right.ref)
            ? '<a class="ep-link" href="' + esc(r.right.ref) + '" target="_blank" rel="noopener noreferrer">Open source \u2197</a>'
            : '<code class="ep-ref">' + esc(cleanPublicText(r.right.ref)) + '</code>') : "") +
          (r.right.nodeId ? '<button type="button" class="wb-mini-cell-btn" data-hx-cell="' + esc(r.right.nodeId) + '">\u25ce Inspect Echo Cell \u2192</button>' : '') +
        '</div>' +
      '</div>';

    html += '<div class="prov-badges">' + badge(r.tier) +
      '<span class="meta-pill">' + esc(r.bondType) + '</span>';
    if (r.term) html += '<span class="meta-pill">Term: ' + esc(r.term) + '</span>';
    if (r.score != null) html += '<span class="score-pill big">Score ' + esc(r.score) + '/100</span>';
    if (r.storeGrade) html += '<span class="meta-pill">Grade: ' + esc(r.storeGrade) + '</span>';
    html += '</div>';

    if (r.score != null) {
      html += '<div class="score-meter"><div class="score-meter-fill" style="width:' + Math.min(100, Math.max(0, r.score)) + '%"></div></div>';
    }

    html += '<div class="dossier-actions">' +
      '<button type="button" class="btn-dive-big" id="wb-copy-brief">Copy Evidence Brief</button>' +
      '<button type="button" class="btn-outline" data-hx-atlas="' + esc(r.bridgeId || r.left.nodeId || "") + '" data-hx-atlas-kind="' + (r.bridgeId ? "bridge" : "node") + '">\u2726 View on Atlas</button>' +
    '</div>';

    if (r.why) {
      html += '<div class="prov-section"><h3>Evidence &amp; Citation Quote</h3><p class="wb-quote">' + highlightTermHtml(r.why, r.term) + '</p></div>';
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

    var related = findRelatedRungs(r, strand);
    if (related.length) {
      html += '<div class="prov-section"><h3>Related Rungs (' + related.length + ')</h3><div class="wb-rel-list">' +
        related.map(function (item) {
          return '<button type="button" class="wb-rel-btn" data-rel-strand="' + esc(item.strand.id) + '" data-rel-rung="' + esc(item.rung.id) + '">' +
            '<span class="wb-rel-top">' + badge(item.rung.tier) + '<small>' + esc(item.reason) + ' · ' + esc(item.strand.name) + '</small></span>' +
            '<strong>' + esc(truncate(item.rung.left.label, 30)) + ' \u21c4 ' + esc(truncate(item.rung.right.label, 30)) + '</strong>' +
          '</button>';
        }).join("") +
      '</div></div>';
    }

    html += '<dl class="kv">' +
      '<dt>Strand</dt><dd>' + esc(strand.name) + '</dd>' +
      '<dt>Rung ID</dt><dd><code>' + esc(r.id) + '</code></dd>' +
      (r.source ? '<dt>Source</dt><dd>' + (isHttpUrl(r.source) ? '<a href="' + esc(r.source) + '" target="_blank" rel="noopener noreferrer">' + esc(truncate(r.source, 52)) + ' \u2197</a>' : esc(cleanPublicText(r.source))) + '</dd>' : "") +
    '</dl>';

    var body = $("insp-body");
    body.innerHTML = html;

    var prevBtn = $("wb-prev-rung");
    var nextBtn = $("wb-next-rung");
    if (prevBtn) prevBtn.addEventListener("click", function () { stepRung(-1); });
    if (nextBtn) nextBtn.addEventListener("click", function () { stepRung(1); });

    var copyBtn = $("wb-copy-brief");
    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        copyToClipboard(buildEvidenceBriefText(r, strand), copyBtn);
      });
    }

    body.querySelectorAll("[data-hx-cell]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var nid = btn.getAttribute("data-hx-cell");
        if (nid) setMode("cell", { cellId: nid });
      });
    });

    body.querySelectorAll("[data-rel-rung]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var sid = btn.getAttribute("data-rel-strand");
        var rid = btn.getAttribute("data-rel-rung");
        if (sid !== STATE.strandId) {
          STATE.strandId = sid;
          STATE.tierFilter = "ALL";
          STATE.ledgerQuery = "";
          STATE.ledgerCorpus = "ALL";
          STATE.ledgerBondType = "ALL";
          STATE.selectedRungId = rid;
          renderHelixView();
          setHash("helix=" + encodeURIComponent(sid) + "&rung=" + encodeURIComponent(rid));
        } else {
          selectHelixRung(rid, false);
        }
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

  // ------------------------------------------------------------- 4. LIVING CELL & TISSUE WORKBENCH
  function openCell(nodeId, opts) {
    opts = opts || {};
    if (!MODEL) return;
    var node = MODEL.nodeMap[nodeId] || MODEL.nodeMap[pickDefaultCellId()];
    if (!node) return;

    STATE.cellId = node.id;
    STATE.selectedPortKey = null;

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

  function renderPortMatrix(node, edges) {
    var host = $("cell-port-matrix");
    var countEl = $("pm-count");
    if (!host) return;

    var q = String(STATE.portQuery || "").trim().toLowerCase();
    var filtered = edges.filter(function (ed) {
      if (STATE.portBondType !== "ALL" && ed.bondType !== STATE.portBondType) return false;
      if (q) {
        var hay = (ed.targetName + " " + corpusName(ed.targetCorpus) + " " + ed.bondType + " " + ed.tier + " " + (ed.why || "")).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });

    if (countEl) countEl.textContent = filtered.length + " of " + edges.length + " membrane bonds";

    if (!filtered.length) {
      host.innerHTML = '<div class="bp-empty">No connections match this filter on the active cell.</div>';
      return;
    }

    var groups = {};
    filtered.forEach(function (ed) {
      var key = STATE.portGroupBy === "corpus" ? ed.targetCorpus : (ed.bondType || "BOND");
      groups[key] = groups[key] || [];
      groups[key].push(ed);
    });

    var keys = Object.keys(groups).sort(function (a, b) { return groups[b].length - groups[a].length; });

    host.innerHTML = keys.map(function (gk) {
      var items = groups[gk];
      var gTitle = STATE.portGroupBy === "corpus" ? corpusName(gk) : gk;
      var gDot = STATE.portGroupBy === "corpus" ? '<i class="pm-gdot" style="background:' + esc(corpusColor(gk)) + '"></i>' : '';
      return '<div class="pm-group">' +
        '<div class="pm-group-head">' + gDot + '<strong>' + esc(gTitle) + '</strong><span>' + items.length + '</span></div>' +
        '<div class="pm-rows">' +
          items.map(function (ed) {
            var pKey = ed.targetId + "::" + ed.bondType;
            var isSel = STATE.selectedPortKey === pKey;
            return '<div class="pm-row' + (isSel ? " active" : "") + '" data-pm-key="' + esc(pKey) + '" data-pm-target="' + esc(ed.targetId) + '">' +
              '<div class="pm-row-main">' +
                '<div class="pm-row-top">' +
                  '<i style="background:' + esc(corpusColor(ed.targetCorpus)) + '"></i>' +
                  '<strong>' + esc(ed.targetName) + '</strong>' +
                  '<span class="pm-corpus">' + esc(corpusName(ed.targetCorpus)) + '</span>' +
                  badge(ed.tier) +
                  '<span class="bp-bond-pill">' + esc(ed.bondType) + '</span>' +
                  (ed.score != null ? '<span class="bp-score">' + esc(ed.score) + '/100</span>' : '') +
                '</div>' +
                (ed.why ? '<p class="pm-why">' + esc(cleanPublicText(truncate(ed.why, 180))) + '</p>' : '') +
              '</div>' +
              '<div class="pm-row-actions">' +
                '<button type="button" class="pm-act-btn" data-pm-inspect="' + esc(pKey) + '">Inspect</button>' +
                '<button type="button" class="pm-act-btn primary" data-pm-hop="' + esc(ed.targetId) + '">Hop \u2192</button>' +
              '</div>' +
            '</div>';
          }).join("") +
        '</div>' +
      '</div>';
    }).join("");

    host.querySelectorAll("[data-pm-inspect]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var key = btn.getAttribute("data-pm-inspect");
        STATE.selectedPortKey = key;
        var ed = edges.find(function (x) { return (x.targetId + "::" + x.bondType) === key; });
        host.querySelectorAll(".pm-row").forEach(function (r) {
          r.classList.toggle("active", r.getAttribute("data-pm-key") === key);
        });
        if (ed && activeCell3D && activeCell3D.highlightTarget) {
          activeCell3D.highlightTarget(ed.targetId);
        }
        if (ed) renderCellInspector(node, edges, ed);
      });
    });

    host.querySelectorAll("[data-pm-hop]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openCell(btn.getAttribute("data-pm-hop"));
      });
    });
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

    var bondCounts = {};
    edges.forEach(function (e) { bondCounts[e.bondType] = (bondCounts[e.bondType] || 0) + 1; });
    var bondOpts = Object.keys(bondCounts).sort(function (a, b) { return bondCounts[b] - bondCounts[a]; }).map(function (bt) {
      return '<option value="' + esc(bt) + '"' + (STATE.portBondType === bt ? " selected" : "") + '>' + esc(bt + " (" + bondCounts[bt] + ")") + '</option>';
    }).join("");

    var trailHtml = STATE.cellTrail.map(function (step, idx) {
      var isLast = idx === STATE.cellTrail.length - 1;
      return (idx > 0 ? '<span class="cell-trail-sep" aria-hidden="true">\u2192</span>' : "") +
        '<button type="button" class="cell-trail-btn' + (isLast ? " active" : "") + '" data-trail-id="' + esc(step.id) + '">' +
          '<i class="cell-dot" style="background:' + esc(corpusColor(step.corpus)) + '"></i>' +
          esc(truncate(step.name, 22)) +
        '</button>';
    }).join("");

    var tissue = buildTissueGraph(node.id);
    var crossCount = edges.filter(function (e) { return e.scope === "cross"; }).length;

    destroyCell3D();
    var use3D = STATE.renderMode === "3d" && !!window.__CORPUSWEB_HELIX3D__;
    var cellBodyHtml = use3D
      ? '<div id="cell-3d-host" class="cell-3d-host"></div>'
      : '<div class="helix-2d-bar">' +
          '<span class="helix-2d-note">2D Cell Schematic</span>' +
          '<div class="h3d-dim-toggle" role="group" aria-label="Switch between 3D and 2D view">' +
            '<button type="button" class="h3d-dim-btn" data-cell-dim="3d" aria-pressed="false">3D</button>' +
            '<button type="button" class="h3d-dim-btn active" data-cell-dim="2d" aria-pressed="true">2D</button>' +
          '</div>' +
        '</div>' +
        '<div class="cell-canvas-wrap">' + buildCellSvg(node, edges) + '</div>';

    stage.innerHTML =
      '<div class="cell-controls">' +
        '<div class="cell-trail" aria-label="Cell walk trail"><span class="cell-trail-kicker">Cell Walk:</span>' + trailHtml + '</div>' +
        '<div class="cell-workbench-bar">' +
          '<div class="cell-picker-wrap">' +
            '<input type="search" id="cell-picker-input" class="cw-search-input cell-picker-input" placeholder="Jump to any of ' + MODEL.allCells.length + ' cells (514 DNA + 2,367 fractal)\u2026" autocomplete="off" aria-label="Search and jump to any cell">' +
            '<div id="cell-picker-results" class="cell-picker-results" hidden role="listbox"></div>' +
          '</div>' +
          '<div class="cell-topo-toggle" role="group" aria-label="Switch between 1-Hop Cell and 2-Hop Tissue">' +
            '<button type="button" class="topo-btn' + (STATE.cellTopology === "1hop" ? " active" : "") + '" data-cell-topo="1hop" aria-pressed="' + (STATE.cellTopology === "1hop" ? "true" : "false") + '">1-Hop Cell</button>' +
            '<button type="button" class="topo-btn' + (STATE.cellTopology === "2hop" ? " active" : "") + '" data-cell-topo="2hop" aria-pressed="' + (STATE.cellTopology === "2hop" ? "true" : "false") + '">2-Hop Tissue (' + tissue.hop2.length + ')</button>' +
          '</div>' +
          '<span class="cell-port-summary">' + edges.length + ' ports · ' + crossCount + ' cross-corpus</span>' +
        '</div>' +
      '</div>' +
      cellBodyHtml +
      '<section class="bp-ledger cell-matrix-section" aria-label="Grouped Port Matrix">' +
        '<div class="bp-ledger-head">' +
          '<div>' +
            '<span class="bp-kicker">GROUPED PORT MATRIX</span>' +
            '<span class="bp-count" id="pm-count"></span>' +
          '</div>' +
          '<div class="gb-scope-pills" role="group" aria-label="Group ports by">' +
            '<button type="button" class="gb-pill' + (STATE.portGroupBy === "bondType" ? " active" : "") + '" data-pm-group="bondType">By Bond Type</button>' +
            '<button type="button" class="gb-pill' + (STATE.portGroupBy === "corpus" ? " active" : "") + '" data-pm-group="corpus">By Corpus</button>' +
          '</div>' +
        '</div>' +
        '<div class="bp-ledger-filters">' +
          '<input type="search" id="pm-search" class="cw-search-input bp-search" value="' + esc(STATE.portQuery) + '" placeholder="Filter connected cells by name, corpus, or evidence\u2026" autocomplete="off">' +
          '<select id="pm-bond" class="cw-select" aria-label="Filter ports by bond type">' +
            '<option value="ALL">All bond types</option>' + bondOpts +
          '</select>' +
        '</div>' +
        '<div id="cell-port-matrix" class="pm-matrix"></div>' +
      '</section>';

    stage.querySelectorAll("[data-trail-id]").forEach(function (btn) {
      btn.addEventListener("click", function () { openCell(btn.getAttribute("data-trail-id")); });
    });

    stage.querySelectorAll("[data-cell-topo]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var topo = btn.getAttribute("data-cell-topo");
        if (topo !== STATE.cellTopology) {
          STATE.cellTopology = topo;
          renderCellView(node);
        }
      });
    });

    var pickerInp = $("cell-picker-input");
    var pickerBox = $("cell-picker-results");
    function renderPickerDropdown(query) {
      if (!pickerBox) return;
      var q = String(query || "").trim().toLowerCase();
      var matches = q
        ? MODEL.allCells.filter(function (c) { return c.searchText.indexOf(q) >= 0; }).slice(0, 18)
        : MODEL.allCells.slice(0, 14);
      if (!matches.length) {
        pickerBox.innerHTML = '<div class="cp-empty">No matching cells found.</div>';
      } else {
        pickerBox.innerHTML = matches.map(function (c) {
          return '<button type="button" class="cp-item' + (c.id === node.id ? " active" : "") + '" data-cp-id="' + esc(c.id) + '">' +
            '<i style="background:' + esc(corpusColor(c.corpus)) + '"></i>' +
            '<span class="cp-item-body"><strong>' + esc(truncate(c.name, 46)) + '</strong><small>' + esc(corpusName(c.corpus)) + ' · ' + c.tier + '</small></span>' +
            '<span class="cp-bonds">' + c.bondCount + ' bonds</span>' +
          '</button>';
        }).join("");
        pickerBox.querySelectorAll("[data-cp-id]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            pickerBox.hidden = true;
            openCell(btn.getAttribute("data-cp-id"), { resetTrail: true });
          });
        });
      }
      pickerBox.hidden = false;
    }
    if (pickerInp && pickerBox) {
      pickerInp.addEventListener("focus", function () { renderPickerDropdown(pickerInp.value); });
      pickerInp.addEventListener("input", function () { renderPickerDropdown(pickerInp.value); });
      pickerInp.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { pickerBox.hidden = true; pickerInp.blur(); }
      });
      document.addEventListener("click", function onDocClick(e) {
        if (!$("cell-picker-results")) { document.removeEventListener("click", onDocClick); return; }
        if (!pickerBox.contains(e.target) && e.target !== pickerInp) pickerBox.hidden = true;
      });
    }

    var pmSearch = $("pm-search");
    var pmBond = $("pm-bond");
    if (pmSearch) pmSearch.addEventListener("input", function () { STATE.portQuery = pmSearch.value; renderPortMatrix(node, edges); });
    if (pmBond) pmBond.addEventListener("change", function () { STATE.portBondType = pmBond.value; renderPortMatrix(node, edges); });
    stage.querySelectorAll("[data-pm-group]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        STATE.portGroupBy = btn.getAttribute("data-pm-group");
        stage.querySelectorAll("[data-pm-group]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        renderPortMatrix(node, edges);
      });
    });

    if (use3D) {
      var host3d = $("cell-3d-host");
      activeCell3D = window.__CORPUSWEB_HELIX3D__.mountCell3D(host3d, {
        node: node,
        edges: edges,
        viewMode: STATE.cellTopology,
        tissue: tissue,
        corpusColor: corpusColor,
        corpusName: corpusName,
        onHopCell: function (tid) { openCell(tid); },
        onSwitch2D: function () {
          STATE.renderMode = "2d";
          renderCellView(node);
        }
      });
    } else {
      stage.querySelectorAll("[data-cell-dim]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (btn.getAttribute("data-cell-dim") === "3d") {
            STATE.renderMode = "3d";
            renderCellView(node);
          }
        });
      });
      stage.querySelectorAll("[data-hop-cell]").forEach(function (el) {
        el.addEventListener("click", function () { openCell(el.getAttribute("data-hop-cell")); });
      });
    }

    renderPortMatrix(node, edges);
    renderCellInspector(node, edges, null);
  }

  function buildCellSvg(node, edges) {
    var W = 760, H = 560, cx = W / 2, cy = H / 2;
    var rMem = 176, rOuter = 236, rNuc = 66;
    var col = corpusColor(node.corpus);
    var visibleEdges = edges.slice(0, 18);
    var count = visibleEdges.length;

    var portsSvg = visibleEdges.map(function (ed, idx) {
      var angle = (idx / Math.max(1, count)) * Math.PI * 2 - Math.PI / 2;
      var mx = cx + Math.cos(angle) * rMem;
      var my = cy + Math.sin(angle) * rMem;
      var ox = cx + Math.cos(angle) * rOuter;
      var oy = cy + Math.sin(angle) * rOuter;
      var onRight = Math.cos(angle) >= -0.05;
      var tCol = TIER_COLORS[ed.tier] || "#8fa2c9";
      var cCol = corpusColor(ed.targetCorpus);
      return '<g class="cell-port" data-hop-cell="' + esc(ed.targetId) + '" tabindex="0" role="button">' +
        '<line class="cell-filament" x1="' + cx + '" y1="' + cy + '" x2="' + mx.toFixed(1) + '" y2="' + my.toFixed(1) + '" stroke="' + tCol + '" stroke-width="1.3" opacity=".42"/>' +
        '<line x1="' + mx.toFixed(1) + '" y1="' + my.toFixed(1) + '" x2="' + ox.toFixed(1) + '" y2="' + oy.toFixed(1) + '" stroke="' + tCol + '" stroke-width="2.2"/>' +
        '<circle cx="' + ox.toFixed(1) + '" cy="' + oy.toFixed(1) + '" r="8" fill="' + esc(cCol) + '" stroke="#0b1122" stroke-width="2"/>' +
        '<text x="' + (ox + (onRight ? 14 : -14)).toFixed(1) + '" y="' + (oy + 3).toFixed(1) + '" text-anchor="' + (onRight ? "start" : "end") + '" class="cell-port-name">' + esc(truncate(ed.targetName, 20)) + '</text>' +
      '</g>';
    }).join("");

    return '<svg class="cell-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="2D Living Cell Schematic">' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + rMem + '" fill="rgba(18,26,52,0.45)" stroke="' + esc(col) + '" stroke-opacity=".55" stroke-width="2.4" stroke-dasharray="10 5"/>' +
      portsSvg +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + rNuc + '" fill="' + esc(col) + '" fill-opacity=".22" stroke="' + esc(col) + '" stroke-width="2.4"/>' +
      '<text x="' + cx + '" y="' + (cy + 4) + '" text-anchor="middle" class="cell-nuc-name">' + esc(truncate(node.name || node.id, 18)) + '</text>' +
    '</svg>';
  }

  function buildCellBriefText(node, edges, strands) {
    var lines = [
      "CORPUS WEB — CELL BRIEF",
      "Cell: " + (node.name || node.id),
      "ID: " + node.id,
      "Corpus: " + corpusName(node.corpus) + " | Kind: " + (node.kind || "cell") + (node.grade ? " | Proof Tier: " + node.grade : ""),
      "Membrane Ports: " + edges.length + " (" + edges.filter(function (e) { return e.scope === "cross"; }).length + " cross-corpus)",
      "Strands Passing Through: " + strands.length
    ];
    if (node.summary || node.desc) lines.push("Summary: " + cleanPublicText(node.summary || node.desc));
    if (node.source_url) lines.push("Source URL: " + node.source_url);
    lines.push("Deep Link: https://corpusweb.org/map.html#cell=" + encodeURIComponent(node.id));
    return lines.join("\n");
  }

  function renderCellInspector(node, edges, focusedEdge) {
    $("insp-kicker").textContent = focusedEdge ? "MEMBRANE BOND PROVENANCE" : "LIVING CELL WORKBENCH";
    $("insp-close").hidden = true;
    $("insp-copy-link").hidden = false;

    var col = corpusColor(node.corpus);
    var strands = getStrandsForNode(node.id);
    var crossCount = edges.filter(function (e) { return e.scope === "cross"; }).length;

    var html =
      '<div class="cell-insp-head" style="--cell-col:' + esc(col) + '">' +
        '<span class="cell-insp-corpus">' + esc(corpusName(node.corpus)) + ' · ' + esc(node.kind || "cell") + (node.rail ? " · " + esc(node.rail) : "") + '</span>' +
        '<h2>' + esc(node.name || node.id) + '</h2>' +
        (node.subtitle ? '<p class="muted">' + esc(cleanPublicText(node.subtitle)) + '</p>' : "") +
      '</div>';

    if (focusedEdge) {
      html += '<div class="wb-focused-bond">' +
        '<div class="wb-fb-head"><strong>Selected Bond \u2192 ' + esc(focusedEdge.targetName) + '</strong>' + badge(focusedEdge.tier) + '</div>' +
        '<div class="prov-badges"><span class="meta-pill">' + esc(focusedEdge.bondType) + '</span><span class="meta-pill">' + esc(corpusName(focusedEdge.targetCorpus)) + '</span>' +
          (focusedEdge.score != null ? '<span class="score-pill big">Score ' + esc(focusedEdge.score) + '/100</span>' : '') +
        '</div>' +
        (focusedEdge.why ? '<p class="wb-quote">' + esc(cleanPublicText(focusedEdge.why)) + '</p>' : '<p class="muted">No additional rationale text recorded on this bond.</p>') +
        '<div class="dossier-actions">' +
          '<button type="button" class="btn-dive-big" data-cell-hop-btn="' + esc(focusedEdge.targetId) + '">Hop to ' + esc(truncate(focusedEdge.targetName, 22)) + ' \u2192</button>' +
        '</div>' +
      '</div>';
    }

    html += '<div class="prov-badges">' +
      (node.grade ? badge(node.grade) : "") +
      '<span class="meta-pill">' + edges.length + ' membrane ports</span>' +
      '<span class="meta-pill">' + crossCount + ' cross-corpus</span>' +
      '<span class="meta-pill">' + strands.length + ' strands</span>' +
    '</div>';

    html += '<div class="dossier-actions">' +
      '<button type="button" class="btn-dive-big" id="wb-copy-cell-brief">Copy Cell Brief</button>' +
      (node.source_url && isHttpUrl(node.source_url) ? '<a class="btn-outline" href="' + esc(node.source_url) + '" target="_blank" rel="noopener noreferrer">Open Source \u2197</a>' : '') +
      '<button type="button" class="btn-outline" data-cell-open-atlas="' + esc(node.id) + '">\u2726 Open on Atlas</button>' +
    '</div>';

    if (node.summary || node.desc || node.note) {
      html += '<div class="prov-section"><h3>Cell Summary</h3><p>' + esc(cleanPublicText(node.summary || node.desc || node.note)) + '</p></div>';
    }

    if (strands.length) {
      html += '<div class="prov-section"><h3>Strands Passing Through This Cell (' + strands.length + ')</h3>' +
        '<div class="cell-strand-list">' + strands.map(function (hit) {
          return '<button type="button" class="cell-strand-jump" data-jump-strand="' + esc(hit.strand.id) + '" data-jump-rung="' + esc(hit.rung.id) + '">' +
            '<strong>\ud83e\uddec ' + esc(hit.strand.name) + '</strong>' +
            '<small>Rung: ' + esc(truncate(hit.rung.left.label + " \u21c4 " + hit.rung.right.label, 42)) + '</small>' +
          '</button>';
        }).join("") + '</div></div>';
    }

    html += '<dl class="kv">' +
      '<dt>Cell ID</dt><dd><code>' + esc(node.id) + '</code></dd>' +
      '<dt>Corpus</dt><dd>' + esc(corpusName(node.corpus)) + '</dd>' +
      (node.cite ? '<dt>Citation</dt><dd>' + esc(cleanPublicText(node.cite)) + '</dd>' : "") +
    '</dl>';

    var body = $("insp-body");
    body.innerHTML = html;

    var copyBtn = $("wb-copy-cell-brief");
    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        copyToClipboard(buildCellBriefText(node, edges, strands), copyBtn);
      });
    }

    body.querySelectorAll("[data-cell-hop-btn]").forEach(function (btn) {
      btn.addEventListener("click", function () { openCell(btn.getAttribute("data-cell-hop-btn")); });
    });

    body.querySelectorAll("[data-jump-strand]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setMode("helix", {
          strandId: btn.getAttribute("data-jump-strand"),
          rungId: btn.getAttribute("data-jump-rung")
        });
      });
    });

    body.querySelectorAll("[data-cell-open-atlas]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var nid = btn.getAttribute("data-cell-open-atlas");
        setMode("atlas", { silent: true });
        if (FR() && FR().teleport) FR().teleport(nid);
      });
    });
  }

  // ------------------------------------------------------------- 5. BRIDGE & HASH INTEGRATION
  function openBridgeInHelix(bridgeId) {
    if (!MODEL) return;
    var strandId = "all-bridges";
    for (var i = 0; i < MODEL.allStrands.length; i++) {
      var st = MODEL.allStrands[i];
      if (st.rungs.some(function (r) { return r.bridgeId === bridgeId || r.id === bridgeId; })) {
        strandId = st.id;
        break;
      }
    }
    setMode("helix", { strandId: strandId, rungId: bridgeId });
  }

  function openNodeInHelix(nodeId) {
    var hits = getStrandsForNode(nodeId);
    if (hits.length) {
      setMode("helix", { strandId: hits[0].strand.id, rungId: hits[0].rung.id });
    } else {
      setMode("cell", { cellId: nodeId });
    }
  }

  function findBestCellForBridge(bridgeId) {
    if (!MODEL) return null;
    var all = MODEL.strandMap["all-bridges"];
    if (all) {
      var r = all.rungs.find(function (x) { return x.bridgeId === bridgeId || x.id === bridgeId; });
      if (r) return r.left.nodeId || r.right.nodeId || pickDefaultCellId();
    }
    return pickDefaultCellId();
  }

  function closeOverlays() {
    var closed = false;
    if (STATE.genomeBrowserOpen) {
      STATE.genomeBrowserOpen = false;
      var gbPanel = $("genome-browser-panel");
      if (gbPanel) gbPanel.hidden = true;
      var gbTrigger = $("btn-genome-browser");
      if (gbTrigger) {
        gbTrigger.setAttribute("aria-expanded", "false");
        var cnt = gbTrigger.querySelector(".helix-pill-count");
        if (cnt) cnt.textContent = "\u25be";
      }
      closed = true;
    }
    var picker = $("cell-picker-results");
    if (picker && !picker.hidden) { picker.hidden = true; closed = true; }
    return closed;
  }

  function wireModeSwitcher() {
    var sw = $("cw-mode-switcher");
    if (!sw) return;
    sw.querySelectorAll(".mode-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setMode(btn.getAttribute("data-mode"));
      });
    });
  }

  function boot(data) {
    if (!data) return;
    D = data;
    MODEL = buildModel(data);
    wireModeSwitcher();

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
    stepRung: stepRung,
    closeOverlays: closeOverlays,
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
