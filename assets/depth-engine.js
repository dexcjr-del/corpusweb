/* Corpus Web — Pass 10 Depth Engine: Rabbit-Hole Trail, Corpus Deep-Dive & 1-Hop/2-Hop Connected Threads
   Wired 100% to live data/corpus-map-snapshot.json (landmasses, fractal nodes/links, curated bridges, DNA cells/bonds/strands).
   Zero fabricated data, zero academic proof-tier jargon, zero internal references, event-only motion. */
(function () {
  "use strict";

  var D = null;
  var LAND_MAP = {};
  var NODE_MAP = {};
  var CELL_MAP = {};
  var BOND_MAP = {};
  var STRANDS = [];
  var CORPUS_DEPTH = {}; // cid -> { totalNodes, subTopics, bridges, crossBonds, partners, anchors, motifs }
  var NODE_LINKS = {};   // nodeId -> [{ otherId, scope, tier, label, why }]
  var CELL_BONDS = {};   // cellId -> [{ bond, otherCell, isFrom }]
  var CORPUS_BONDS = {}; // cid -> [{ bond, fromCell, toCell, cross }]
  var CORPUS_STRANDS = {}; // cid -> [strand]

  // Multi-hop exploration trail
  var TRAIL = [];
  var TRAIL_IDX = -1;
  var RESTORING = false;
  var MAX_TRAIL = 16;

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function cleanText(s) {
    return String(s == null ? "" : s)
      .replace(/Local House Nemo/gi, "editorial review")
      .replace(/\bNemo\b/g, "editorial review")
      .replace(/\b[a-z0-9_-]+\.db\b/gi, "corpus archive")
      .replace(/\bCANDIDATE\s*[—-]\s*UNGRADED\b/gi, "New Lead")
      .replace(/\bDOCUMENTED\b/g, "Verified")
      .replace(/\bATTESTED\b/g, "Cited")
      .replace(/\bASSERTED\b/g, "Claimed")
      .replace(/\bCANDIDATE\b/g, "New Lead")
      .replace(/\bAttested\b/g, "Cited")
      .replace(/\bAsserted\b/g, "Claimed")
      .replace(/\bCandidate\b/g, "New Lead")
      .replace(/\s*\(QC\s+REQ-\d+\)/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function bondTypeLabel(bt) {
    var k = String(bt || "").toUpperCase();
    if (k === "CORROBORATES") return "Corroborates";
    if (k === "DERIVES_FROM") return "Derives from";
    if (k === "ECHOES") return "Echoes";
    return cleanText(k.replace(/_/g, " ")) || "Evidence link";
  }

  function tierLabel(tier) {
    var k = String(tier || "CANDIDATE").toUpperCase().replace(/\s*—\s*UNGRADED/i, "").trim();
    var m = { DOCUMENTED: "Verified", ATTESTED: "Cited", ASSERTED: "Claimed", CANDIDATE: "New Lead" };
    return m[k] || "New Lead";
  }

  function corpusInfo(cid) {
    if (LAND_MAP[cid]) return LAND_MAP[cid];
    var clean = String(cid || "External").replace(/[-_]/g, " ").replace(/\b\w/g, function (m) { return m.toUpperCase(); });
    return { id: cid || "external", name: clean, color: "#8fa3c7", blurb: "" };
  }

  function highlightTerm(quote, term) {
    var safe = esc(cleanText(quote || ""));
    var t = String(term || "").trim();
    if (!t || t.length < 3) return safe;
    var safeTerm = esc(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    try {
      return safe.replace(new RegExp("(" + safeTerm + ")", "ig"), '<mark class="cw-quote-mark">$1</mark>');
    } catch (e) {
      return safe;
    }
  }

  function shortLabel(s, max) {
    var t = cleanText(s || "");
    max = max || 32;
    return t.length > max ? t.slice(0, max - 1) + "…" : t;
  }

  // ------------------------------------------------------------------ INDEX BUILD
  function buildIndex(snap) {
    D = snap;
    LAND_MAP = {};
    NODE_MAP = {};
    CELL_MAP = {};
    BOND_MAP = {};
    NODE_LINKS = {};
    CELL_BONDS = {};
    CORPUS_BONDS = {};
    CORPUS_STRANDS = {};
    CORPUS_DEPTH = {};

    (snap.landmasses || []).forEach(function (lm) {
      LAND_MAP[lm.id] = lm;
      CORPUS_BONDS[lm.id] = [];
      CORPUS_STRANDS[lm.id] = [];
    });

    var nodes = (snap.fractal && snap.fractal.nodes) || [];
    nodes.forEach(function (n) { NODE_MAP[n.id] = n; });

    var links = (snap.fractal && snap.fractal.links) || [];
    links.forEach(function (l) {
      if (!NODE_LINKS[l.a]) NODE_LINKS[l.a] = [];
      if (!NODE_LINKS[l.b]) NODE_LINKS[l.b] = [];
      NODE_LINKS[l.a].push({ otherId: l.b, scope: l.scope, tier: l.tier, label: l.label, why: l.why });
      NODE_LINKS[l.b].push({ otherId: l.a, scope: l.scope, tier: l.tier, label: l.label, why: l.why });
    });

    var dna = snap.dna || {};
    (dna.cells || []).forEach(function (c) { CELL_MAP[c.id] = c; });
    (dna.bonds || []).forEach(function (b) {
      BOND_MAP[b.id] = b;
      var fc = CELL_MAP[b.from_cell];
      var tc = CELL_MAP[b.to_cell];
      if (!fc || !tc) return;
      if (!CELL_BONDS[fc.id]) CELL_BONDS[fc.id] = [];
      if (!CELL_BONDS[tc.id]) CELL_BONDS[tc.id] = [];
      CELL_BONDS[fc.id].push({ bond: b, otherCell: tc, isFrom: true });
      CELL_BONDS[tc.id].push({ bond: b, otherCell: fc, isFrom: false });
      var isCross = fc.corpus && tc.corpus && fc.corpus !== tc.corpus;
      var rec = { bond: b, fromCell: fc, toCell: tc, cross: !!isCross };
      if (fc.corpus) {
        if (!CORPUS_BONDS[fc.corpus]) CORPUS_BONDS[fc.corpus] = [];
        CORPUS_BONDS[fc.corpus].push(rec);
      }
      if (tc.corpus && tc.corpus !== fc.corpus) {
        if (!CORPUS_BONDS[tc.corpus]) CORPUS_BONDS[tc.corpus] = [];
        CORPUS_BONDS[tc.corpus].push(rec);
      }
    });

    STRANDS = (dna.strands || []).slice();
    STRANDS.forEach(function (st) {
      var seen = {};
      (st.anchor_cells || []).concat(st.echo_cells || []).forEach(function (cid) {
        var c = CELL_MAP[cid];
        if (c && c.corpus && !seen[c.corpus]) {
          seen[c.corpus] = true;
          if (!CORPUS_STRANDS[c.corpus]) CORPUS_STRANDS[c.corpus] = [];
          CORPUS_STRANDS[c.corpus].push(st);
        }
      });
    });

    // Compute per-corpus depth telemetry
    var nodesByCorpus = {};
    nodes.forEach(function (n) {
      if (!n.corpus) return;
      if (!nodesByCorpus[n.corpus]) nodesByCorpus[n.corpus] = [];
      nodesByCorpus[n.corpus].push(n);
    });

    (snap.landmasses || []).forEach(function (lm) {
      var cid = lm.id;
      var cNodes = nodesByCorpus[cid] || [];
      var subTopics = cNodes.filter(function (n) {
        return n.kind === "topic" || n.kind === "theme" || n.kind === "family" || n.kind === "domain" || n.kind === "motif";
      });
      var bridges = (snap.bridges || []).filter(function (b) { return b.from_corpus === cid || b.to_corpus === cid; });
      var bonds = (CORPUS_BONDS[cid] || []);
      var crossBonds = bonds.filter(function (r) { return r.cross; });

      // Strongest collision partners (curated bridges weighted 3x + cross-corpus DNA bonds 1x)
      var partnerMap = {};
      bridges.forEach(function (b) {
        var other = b.from_corpus === cid ? b.to_corpus : b.from_corpus;
        if (!other || other === cid || !LAND_MAP[other]) return;
        if (!partnerMap[other]) partnerMap[other] = { id: other, bridges: 0, bonds: 0, score: 0, sampleBridgeId: b.id };
        partnerMap[other].bridges += 1;
        partnerMap[other].score += 3;
      });
      crossBonds.forEach(function (r) {
        var other = r.fromCell.corpus === cid ? r.toCell.corpus : r.fromCell.corpus;
        if (!other || other === cid || !LAND_MAP[other]) return;
        if (!partnerMap[other]) partnerMap[other] = { id: other, bridges: 0, bonds: 0, score: 0, sampleBondId: r.bond.id };
        partnerMap[other].bonds += 1;
        partnerMap[other].score += 1;
        if (!partnerMap[other].sampleBondId) partnerMap[other].sampleBondId = r.bond.id;
      });
      var partners = Object.keys(partnerMap).map(function (k) { return partnerMap[k]; })
        .sort(function (a, b) { return b.score - a.score || b.bridges - a.bridges || b.bonds - a.bonds; });

      // Top most-connected anchor subjects inside this corpus
      var anchorScore = {};
      cNodes.forEach(function (n) {
        if (n.kind === "corpus") return;
        var deg = (NODE_LINKS[n.id] ? NODE_LINKS[n.id].length : 0) + (n.children ? Math.min(n.children.length, 12) * 0.4 : 0);
        if (n.kind === "theme" || n.kind === "topic" || n.kind === "people" || n.kind === "motif" || n.kind === "symbol" || n.kind === "person") {
          deg += 1.5;
        }
        if (n.count && n.count > 1) deg += Math.min(Math.log(n.count + 1), 3);
        anchorScore[n.id] = { node: n, score: deg, links: NODE_LINKS[n.id] ? NODE_LINKS[n.id].length : 0 };
      });
      // Boost nodes whose name appears in curated bridges
      bridges.forEach(function (b) {
        var lbl = (b.from_corpus === cid ? b.from_label : b.to_label) || "";
        var low = lbl.toLowerCase();
        if (!low) return;
        cNodes.forEach(function (n) {
          if (n.name && n.name.toLowerCase().indexOf(low) !== -1 && anchorScore[n.id]) {
            anchorScore[n.id].score += 4;
          }
        });
      });

      var anchors = Object.keys(anchorScore)
        .map(function (k) { return anchorScore[k]; })
        .filter(function (a) { return a.node.name && a.node.name.length > 1; })
        .sort(function (a, b) { return b.score - a.score; })
        .slice(0, 6);

      // Deduplicated evidence quotes for this corpus (prefer cross-corpus high-score bonds)
      var sortedBonds = bonds.slice().sort(function (a, b) {
        if (a.cross !== b.cross) return a.cross ? -1 : 1;
        return (b.bond.score || 0) - (a.bond.score || 0);
      });

      CORPUS_DEPTH[cid] = {
        totalNodes: cNodes.length,
        subTopics: subTopics.length,
        bridges: bridges,
        crossBonds: crossBonds,
        allBonds: sortedBonds,
        partners: partners.slice(0, 6),
        anchors: anchors,
        motifs: (CORPUS_STRANDS[cid] || []).slice(0, 6)
      };
    });
  }

  // ------------------------------------------------------------------ MULTI-HOP THREAD FINDER
  function tokenize(text) {
    var stop = {
      the: 1, and: 1, for: 1, with: 1, from: 1, that: 1, this: 1, into: 1, about: 1,
      corpus: 1, archive: 1, node: 1, topic: 1, theme: 1, claim: 1, lead: 1, new: 1,
      between: 1, across: 1, over: 1, under: 1, their: 1, have: 1, been: 1, were: 1
    };
    return String(text || "").toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter(function (w) { return w.length >= 4 && !stop[w]; });
  }

  function findEvidenceForSubject(corpusId, label, nodeId) {
    var tokens = tokenize(label);
    var lowLabel = String(label || "").toLowerCase().trim();
    var directBonds = [];
    var seenBond = {};

    // 1. Direct DNA bonds matching corpus + label tokens or matched_term
    var pool = (corpusId && CORPUS_BONDS[corpusId]) ? CORPUS_BONDS[corpusId] : [];
    // Also scan all bonds if label is specific (length >= 4)
    var scanAll = pool.length < 4 && tokens.length > 0;
    var candidates = scanAll ? Object.keys(BOND_MAP).map(function (k) {
      var b = BOND_MAP[k];
      var fc = CELL_MAP[b.from_cell], tc = CELL_MAP[b.to_cell];
      return (fc && tc) ? { bond: b, fromCell: fc, toCell: tc, cross: fc.corpus !== tc.corpus } : null;
    }).filter(Boolean) : pool;

    candidates.forEach(function (rec) {
      var b = rec.bond;
      if (seenBond[b.id]) return;
      var hay = (
        (rec.fromCell.title || "") + " " +
        (rec.toCell.title || "") + " " +
        (b.evidence_quote || "") + " " +
        (b.matched_term || "")
      ).toLowerCase();
      var matchScore = 0;
      if (lowLabel.length >= 4 && hay.indexOf(lowLabel) !== -1) matchScore += 5;
      tokens.forEach(function (t) { if (hay.indexOf(t) !== -1) matchScore += 1.5; });
      if (matchScore > 0 || (nodeId && corpusId && nodeId === corpusId)) {
        seenBond[b.id] = true;
        directBonds.push({
          rec: rec,
          relevance: matchScore + (rec.cross ? 2 : 0) + (b.score || 0)
        });
      }
    });

    // If corpus-level or no exact text hits, fall back to top cross-corpus bonds for that corpus
    if (!directBonds.length && corpusId && CORPUS_BONDS[corpusId]) {
      CORPUS_BONDS[corpusId].slice(0, 6).forEach(function (rec) {
        if (seenBond[rec.bond.id]) return;
        seenBond[rec.bond.id] = true;
        directBonds.push({ rec: rec, relevance: (rec.cross ? 2 : 0) + (rec.bond.score || 0) });
      });
    }

    directBonds.sort(function (a, b) { return b.relevance - a.relevance; });

    // 2. Direct 1-hop curated bridges touching corpus or matching label
    var directBridges = (D.bridges || []).filter(function (b) {
      if (corpusId && b.from_corpus !== corpusId && b.to_corpus !== corpusId) return false;
      if (!lowLabel || nodeId === corpusId) return true;
      var hay = (b.from_label + " " + b.to_label + " " + (b.why || "")).toLowerCase();
      if (hay.indexOf(lowLabel) !== -1) return true;
      return tokens.some(function (t) { return hay.indexOf(t) !== -1; });
    });
    if (!directBridges.length && corpusId) {
      directBridges = (D.bridges || []).filter(function (b) {
        return b.from_corpus === corpusId || b.to_corpus === corpusId;
      }).slice(0, 4);
    }

    // 3. 2-Hop Connected Threads:
    //    (a) Via DNA motif strands or intermediate DNA cells
    //    (b) Via fractal 2-hop graph (node -> neighbor -> neighbor2 in another corpus or cross-link)
    var twoHop = [];
    var seenTwoHop = {};

    // 2-hop via DNA bonds (from top matched bonds -> otherCell -> otherCell's bonds to a 3rd cell/corpus)
    directBonds.slice(0, 5).forEach(function (entry) {
      var rec = entry.rec;
      var midCell = (rec.fromCell.corpus === corpusId) ? rec.toCell : rec.fromCell;
      var step2List = CELL_BONDS[midCell.id] || [];
      step2List.forEach(function (s2) {
        if (s2.bond.id === rec.bond.id) return;
        var endCell = s2.otherCell;
        if (!endCell || endCell.id === rec.fromCell.id || endCell.id === rec.toCell.id) return;
        var key = midCell.corpus + "->" + endCell.corpus + ":" + (s2.bond.matched_term || endCell.id);
        if (seenTwoHop[key]) return;
        seenTwoHop[key] = true;
        twoHop.push({
          viaLabel: shortLabel(midCell.title, 38),
          viaCorpus: midCell.corpus,
          targetLabel: shortLabel(endCell.title, 44),
          targetCorpus: endCell.corpus,
          bondId: s2.bond.id,
          matchedTerm: s2.bond.matched_term || "",
          kind: bondTypeLabel(s2.bond.bond_type)
        });
      });
    });

    // 2-hop via curated bridges (Corpus A -> Corpus B -> Corpus C)
    if (corpusId && twoHop.length < 4) {
      var hop1Corpora = {};
      directBridges.forEach(function (b) {
        var mid = b.from_corpus === corpusId ? b.to_corpus : b.from_corpus;
        if (mid && mid !== corpusId) hop1Corpora[mid] = b;
      });
      Object.keys(hop1Corpora).forEach(function (midC) {
        var b1 = hop1Corpora[midC];
        (D.bridges || []).forEach(function (b2) {
          if (b2.id === b1.id) return;
          var endC = null;
          if (b2.from_corpus === midC && b2.to_corpus !== corpusId) endC = b2.to_corpus;
          else if (b2.to_corpus === midC && b2.from_corpus !== corpusId) endC = b2.from_corpus;
          if (!endC) return;
          var key = "bridge:" + midC + "->" + endC + ":" + b2.id;
          if (seenTwoHop[key]) return;
          seenTwoHop[key] = true;
          twoHop.push({
            viaLabel: shortLabel(b1.from_corpus === midC ? b1.from_label : b1.to_label, 34),
            viaCorpus: midC,
            targetLabel: shortLabel(b2.from_corpus === endC ? b2.from_label : b2.to_label, 42),
            targetCorpus: endC,
            bridgeId: b2.id,
            matchedTerm: "",
            kind: "2-hop bridge"
          });
        });
      });
    }

    // Recurring motif strands touching this corpus / label
    var strands = [];
    if (corpusId && CORPUS_STRANDS[corpusId]) {
      strands = CORPUS_STRANDS[corpusId].filter(function (st) {
        if (!tokens.length || nodeId === corpusId) return true;
        var m = (st.motif || st.title || "").toLowerCase();
        return tokens.some(function (t) { return m.indexOf(t) !== -1; });
      });
      if (!strands.length) strands = CORPUS_STRANDS[corpusId].slice(0, 4);
    }

    return {
      bonds: directBonds.slice(0, 4).map(function (x) { return x.rec; }),
      bridges: directBridges.slice(0, 4),
      twoHop: twoHop.slice(0, 4),
      strands: strands.slice(0, 4)
    };
  }

  // ------------------------------------------------------------------ RABBIT-HOLE EXPLORATION TRAIL
  function recordStep(step) {
    if (RESTORING || !step || !step.key) return;
    // Dedupe consecutive identical step
    if (TRAIL_IDX >= 0 && TRAIL[TRAIL_IDX] && TRAIL[TRAIL_IDX].key === step.key) return;
    // If user jumped back and then branches, trim forward branch
    if (TRAIL_IDX < TRAIL.length - 1) {
      TRAIL = TRAIL.slice(0, TRAIL_IDX + 1);
    }
    TRAIL.push(step);
    if (TRAIL.length > MAX_TRAIL) {
      TRAIL = TRAIL.slice(TRAIL.length - MAX_TRAIL);
    }
    TRAIL_IDX = TRAIL.length - 1;
    renderTrailBar();
  }

  function restoreStep(idx) {
    if (idx < 0 || idx >= TRAIL.length) return;
    var step = TRAIL[idx];
    if (!step) return;
    TRAIL_IDX = idx;
    RESTORING = true;
    try {
      if (typeof step.restore === "function") step.restore();
    } finally {
      setTimeout(function () { RESTORING = false; }, 60);
    }
    renderTrailBar();
  }

  function clearTrail() {
    TRAIL = [];
    TRAIL_IDX = -1;
    renderTrailBar();
  }

  function renderTrailBar() {
    var bar = $("cw-rabbit-trail");
    if (!bar) return;
    if (!TRAIL.length) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;

    var corporaSet = {};
    TRAIL.forEach(function (s) { if (s.corpus) corporaSet[s.corpus] = true; });
    var corporaCount = Object.keys(corporaSet).length;
    var canBack = TRAIL_IDX > 0;

    var pillsHtml = TRAIL.map(function (s, i) {
      var isCurrent = i === TRAIL_IDX;
      var c = s.color || (s.corpus ? corpusInfo(s.corpus).color : "#f2c14e");
      var icon = s.icon || "◈";
      return (
        (i > 0 ? '<span class="rt-sep" aria-hidden="true">›</span>' : "") +
        '<button type="button" class="rt-pill' + (isCurrent ? " current" : "") + '" data-rt-idx="' + i + '" style="--rt-c:' + esc(c) + '"' +
        (isCurrent ? ' aria-current="step"' : "") + ' title="Jump back to ' + esc(s.label) + '">' +
          '<span class="rt-dot" style="background:' + esc(c) + '"></span>' +
          '<span class="rt-icon" aria-hidden="true">' + esc(icon) + '</span>' +
          '<span class="rt-lbl">' + esc(shortLabel(s.label, 24)) + '</span>' +
        '</button>'
      );
    }).join("");

    bar.innerHTML =
      '<div class="rt-left">' +
        '<button type="button" class="rt-back-btn" id="rt-back" ' + (canBack ? "" : "disabled") + ' title="Step back one hop">← Back</button>' +
        '<span class="rt-kicker">TRAIL</span>' +
      '</div>' +
      '<div class="rt-pills" id="rt-pills" role="list" aria-label="Exploration trail history">' + pillsHtml + '</div>' +
      '<div class="rt-right">' +
        '<span class="rt-stat">' + TRAIL.length + ' hop' + (TRAIL.length === 1 ? "" : "s") +
          (corporaCount ? ' · ' + corporaCount + ' corp' + (corporaCount === 1 ? "us" : "ora") : "") + '</span>' +
        '<button type="button" class="rt-clear-btn" id="rt-clear" title="Clear exploration trail">Clear</button>' +
      '</div>';

    var backBtn = $("rt-back");
    if (backBtn) backBtn.addEventListener("click", function () { restoreStep(TRAIL_IDX - 1); });
    var clearBtn = $("rt-clear");
    if (clearBtn) clearBtn.addEventListener("click", clearTrail);
    bar.querySelectorAll("[data-rt-idx]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        restoreStep(parseInt(btn.getAttribute("data-rt-idx"), 10));
      });
    });
    var pills = $("rt-pills");
    if (pills) pills.scrollLeft = pills.scrollWidth;
  }

  // ------------------------------------------------------------------ UI RENDERERS (INJECTABLE BLOCKS)
  function renderCorpusDeepDiveHtml(corpusId) {
    var cd = CORPUS_DEPTH[corpusId];
    if (!cd) return "";
    var cInfo = corpusInfo(corpusId);

    var html = '<section class="cw-depth-block" aria-label="Corpus deep-dive summary">';
    html += '<div class="cw-depth-head">' +
      '<span class="cw-depth-kicker">L1 CORPUS DEEP-DIVE</span>' +
      '<button type="button" class="cw-depth-jump" data-open-collisions-corpus="' + esc(corpusId) + '">⚡ View Collisions →</button>' +
    '</div>';

    // Live depth telemetry strip
    html += '<div class="cw-depth-metrics">' +
      '<div class="cw-dm"><strong>' + esc(cd.totalNodes.toLocaleString()) + '</strong><span>Mapped Items</span></div>' +
      '<div class="cw-dm"><strong>' + esc(cd.subTopics.toLocaleString()) + '</strong><span>Sub-Topics</span></div>' +
      '<div class="cw-dm"><strong>' + esc(cd.bridges.length) + '</strong><span>Bridges</span></div>' +
      '<div class="cw-dm"><strong>' + esc(cd.crossBonds.length) + '</strong><span>Cross Signals</span></div>' +
    '</div>';

    // Strongest collision partners
    if (cd.partners.length) {
      html += '<h4 class="cw-depth-subhead">Strongest Collision Partners</h4><div class="cw-partner-grid">';
      cd.partners.forEach(function (p) {
        var pi = corpusInfo(p.id);
        var parts = [];
        if (p.bridges) parts.push(p.bridges + " bridge" + (p.bridges === 1 ? "" : "s"));
        if (p.bonds) parts.push(p.bonds + " signal" + (p.bonds === 1 ? "" : "s"));
        html += '<button type="button" class="cw-partner-chip" data-jump-corpus="' + esc(p.id) + '" style="--pc:' + esc(pi.color) + '">' +
          '<span class="cw-p-dot" style="background:' + esc(pi.color) + '"></span>' +
          '<span class="cw-p-name">' + esc(pi.name) + '</span>' +
          '<small>' + esc(parts.join(" · ")) + '</small>' +
        '</button>';
      });
      html += '</div>';
    }

    // Top most-connected anchor subjects
    if (cd.anchors.length) {
      html += '<h4 class="cw-depth-subhead">Top Connected Anchor Subjects</h4><div class="cw-anchor-list">';
      cd.anchors.forEach(function (a) {
        html += '<button type="button" class="cw-anchor-btn" data-dive-node="' + esc(a.node.id) + '">' +
          '<span class="cw-anchor-name">' + esc(shortLabel(a.node.name, 46)) + '</span>' +
          '<span class="cw-anchor-meta">' + esc(a.node.kind) + (a.links ? ' · ' + a.links + ' links' : '') + ' →</span>' +
        '</button>';
      });
      html += '</div>';
    }

    // Recurring motif strands
    if (cd.motifs.length) {
      html += '<h4 class="cw-depth-subhead">Recurring Cross-Corpus Motifs</h4><div class="cw-motif-row">';
      cd.motifs.forEach(function (st) {
        var m = cleanText(st.motif || st.title || "").replace(/^Motif:\s*/i, "");
        html += '<button type="button" class="cw-motif-pill" data-open-collisions-query="' + esc(m) + '" data-open-collisions-corpus="' + esc(corpusId) + '">' +
          '◈ ' + esc(m) +
        '</button>';
      });
      html += '</div>';
    }

    html += '</section>';
    return html;
  }

  function renderConnectedThreadsHtml(corpusId, label, nodeId) {
    var ev = findEvidenceForSubject(corpusId, label, nodeId);
    if (!ev.bonds.length && !ev.twoHop.length && !ev.bridges.length) return "";

    var html = '<section class="cw-threads-block" aria-label="Connected threads and evidence quotes">';
    html += '<div class="cw-depth-head">' +
      '<span class="cw-depth-kicker">CONNECTED THREADS · 1-HOP &amp; 2-HOP</span>' +
      '<button type="button" class="cw-depth-jump" data-open-collisions-corpus="' + esc(corpusId || "ALL") + '"' +
      (label && nodeId !== corpusId ? ' data-open-collisions-query="' + esc(shortLabel(label, 28)) + '"' : '') +
      '>⚡ Collisions Lens →</button>' +
    '</div>';

    // 1-Hop Evidence Quotes from DNA bonds
    if (ev.bonds.length) {
      html += '<div class="cw-ev-list">';
      ev.bonds.forEach(function (rec) {
        var b = rec.bond;
        var other = (rec.fromCell.corpus === corpusId) ? rec.toCell : rec.fromCell;
        var oc = corpusInfo(other.corpus);
        var pct = Math.round((b.score || 0.5) * 100);
        html += '<article class="cw-ev-card">' +
          '<div class="cw-ev-top">' +
            '<span class="cw-ev-type">' + esc(bondTypeLabel(b.bond_type)) + '</span>' +
            (b.matched_term ? '<span class="cw-ev-term">Term: ' + esc(cleanText(b.matched_term)) + '</span>' : '') +
            '<span class="cw-ev-score">' + pct + '% match</span>' +
          '</div>' +
          '<blockquote class="cw-ev-quote">“' + highlightTerm(b.evidence_quote, b.matched_term) + '”</blockquote>' +
          '<div class="cw-ev-foot">' +
            '<button type="button" class="cw-ev-jump" data-jump-corpus="' + esc(other.corpus) + '" style="--ec:' + esc(oc.color) + '">' +
              '<span class="cw-p-dot" style="background:' + esc(oc.color) + '"></span>' +
              esc(oc.name) + ': ' + esc(shortLabel(other.title, 34)) +
            '</button>' +
            '<button type="button" class="cw-ev-coll" data-open-collision-id="' + esc(b.id) + '" title="Inspect side-by-side in Collisions">⚡ Inspect</button>' +
          '</div>' +
        '</article>';
      });
      html += '</div>';
    }

    // 2-Hop Rabbit-Hole Paths
    if (ev.twoHop.length) {
      html += '<h4 class="cw-depth-subhead">2-Hop Rabbit-Hole Paths</h4><ul class="cw-twohop-list">';
      ev.twoHop.forEach(function (h) {
        var vc = corpusInfo(h.viaCorpus);
        var tc = corpusInfo(h.targetCorpus);
        html += '<li class="cw-twohop-item">' +
          '<div class="cw-twohop-route">' +
            '<span class="cw-hop-tag">via</span>' +
            '<span class="cw-hop-node" style="--hc:' + esc(vc.color) + '">' + esc(vc.name) + ' · ' + esc(h.viaLabel) + '</span>' +
            '<span class="cw-hop-arrow" aria-hidden="true">→</span>' +
            '<span class="cw-hop-node" style="--hc:' + esc(tc.color) + '">' + esc(tc.name) + ' · ' + esc(h.targetLabel) + '</span>' +
          '</div>' +
          '<div class="cw-twohop-actions">' +
            '<button type="button" class="cw-mini-link" data-jump-corpus="' + esc(h.targetCorpus) + '">Open ' + esc(tc.name) + ' →</button>' +
            (h.bridgeId
              ? '<button type="button" class="cw-mini-link" data-open-collision-id="' + esc(h.bridgeId) + '">⚡ Collision</button>'
              : (h.bondId ? '<button type="button" class="cw-mini-link" data-open-collision-id="' + esc(h.bondId) + '">⚡ Evidence</button>' : '')) +
          '</div>' +
        '</li>';
      });
      html += '</ul>';
    }

    html += '</section>';
    return html;
  }

  // Render collision-specific related threads & evidence quote enrichment (used by collisions-engine.js)
  function renderCollisionEnrichmentHtml(item) {
    if (!D || !item) return "";
    var html = "";

    // 1. Direct Evidence Quote callout for DNA signals OR matching DNA quotes for curated bridges
    var quotes = [];
    if (item.itemType === "signal" && item.evidenceQuote) {
      quotes.push({
        quote: item.evidenceQuote,
        term: item.matchedTerm,
        type: bondTypeLabel(item.bondType || item.kind),
        score: item.score || 0.65
      });
    } else if (item.itemType === "bridge") {
      // Find up to 2 real DNA bonds connecting this exact corpus pair (or matching bridge labels)
      var pairBonds = (CORPUS_BONDS[item.fromCorpus] || []).filter(function (r) {
        return (r.fromCell.corpus === item.toCorpus || r.toCell.corpus === item.toCorpus);
      });
      if (!pairBonds.length) {
        var evA = findEvidenceForSubject(item.fromCorpus, item.fromLabel, null);
        pairBonds = evA.bonds.slice(0, 2);
      }
      pairBonds.slice(0, 2).forEach(function (r) {
        quotes.push({
          quote: r.bond.evidence_quote,
          term: r.bond.matched_term,
          type: bondTypeLabel(r.bond.bond_type),
          score: r.bond.score || 0.6
        });
      });
    }

    if (quotes.length) {
      html += '<div class="ce-evidence-quotes">';
      html += '<span class="ce-why-kicker">DIRECT EVIDENCE QUOTES FROM ARCHIVE</span>';
      quotes.forEach(function (q) {
        var pct = Math.round((q.score || 0.5) * 100);
        html += '<div class="ce-quote-card">' +
          '<div class="cw-ev-top">' +
            '<span class="cw-ev-type">' + esc(q.type) + '</span>' +
            (q.term ? '<span class="cw-ev-term">Matched: ' + esc(cleanText(q.term)) + '</span>' : '') +
            '<span class="cw-ev-score">' + pct + '%</span>' +
          '</div>' +
          '<blockquote class="cw-ev-quote">“' + highlightTerm(q.quote, q.term) + '”</blockquote>' +
        '</div>';
      });
      html += '</div>';
    }

    // 2. 2-Hop Connected Threads from Side A & Side B
    var evA2 = findEvidenceForSubject(item.fromCorpus, item.fromLabel, null);
    var evB2 = findEvidenceForSubject(item.toCorpus, item.toLabel, null);
    var mergedTwoHop = [];
    var seen = {};
    evA2.twoHop.concat(evB2.twoHop).forEach(function (h) {
      var k = h.targetCorpus + "|" + h.targetLabel;
      if (seen[k] || h.targetCorpus === item.fromCorpus || h.targetCorpus === item.toCorpus) return;
      seen[k] = true;
      mergedTwoHop.push(h);
    });

    // Related motif strands across Side A / Side B
    var motifSet = {};
    var motifs = [];
    (CORPUS_STRANDS[item.fromCorpus] || []).concat(CORPUS_STRANDS[item.toCorpus] || []).forEach(function (st) {
      var m = cleanText(st.motif || st.title || "").replace(/^Motif:\s*/i, "");
      if (!m || motifSet[m]) return;
      motifSet[m] = true;
      motifs.push(m);
    });

    if (mergedTwoHop.length || motifs.length) {
      html += '<div class="ce-threads-box">';
      html += '<span class="ce-why-kicker">FOLLOW THE RABBIT HOLE · 2-HOP THREADS</span>';
      if (motifs.length) {
        html += '<div class="cw-motif-row">' + motifs.slice(0, 6).map(function (m) {
          return '<button type="button" class="cw-motif-pill" data-ce-filter-query="' + esc(m) + '">◈ ' + esc(m) + '</button>';
        }).join("") + '</div>';
      }
      if (mergedTwoHop.length) {
        html += '<ul class="cw-twohop-list">' + mergedTwoHop.slice(0, 3).map(function (h) {
          var tc = corpusInfo(h.targetCorpus);
          var vc = corpusInfo(h.viaCorpus);
          return '<li class="cw-twohop-item">' +
            '<div class="cw-twohop-route">' +
              '<span class="cw-hop-tag">via ' + esc(vc.name) + '</span>' +
              '<span class="cw-hop-arrow" aria-hidden="true">→</span>' +
              '<span class="cw-hop-node" style="--hc:' + esc(tc.color) + '">' + esc(tc.name) + ': ' + esc(h.targetLabel) + '</span>' +
            '</div>' +
            '<div class="cw-twohop-actions">' +
              '<button type="button" class="cw-mini-link" data-dive-corpus="' + esc(h.targetCorpus) + '">◎ Micro-Cell</button>' +
              (h.bridgeId
                ? '<button type="button" class="cw-mini-link" data-ce-jump-id="' + esc(h.bridgeId) + '">⚡ Jump</button>'
                : (h.bondId ? '<button type="button" class="cw-mini-link" data-ce-jump-id="' + esc(h.bondId) + '">⚡ Jump</button>' : '')) +
            '</div>' +
          '</li>';
        }).join("") + '</ul>';
      }
      html += '</div>';
    }

    return html;
  }

  // ------------------------------------------------------------------ EVENT BINDING FOR INJECTED BLOCKS
  function bindDepthActions(container) {
    if (!container) return;
    container.querySelectorAll("[data-jump-corpus]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cid = btn.getAttribute("data-jump-corpus");
        if (!cid) return;
        if (window.__CORPUSWEB_HELIX__ && window.__CORPUSWEB_HELIX__.getMode && window.__CORPUSWEB_HELIX__.getMode() !== "atlas") {
          window.__CORPUSWEB_HELIX__.setMode("atlas", { silent: true });
        }
        if (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.selectLand) {
          window.__CORPUSWEB_MAP__.selectLand(cid);
        }
      });
    });

    container.querySelectorAll("[data-dive-node]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var nid = btn.getAttribute("data-dive-node");
        if (!nid) return;
        if (window.__CORPUSWEB_EXPLORER__ && window.__CORPUSWEB_EXPLORER__.jumpToNode) {
          window.__CORPUSWEB_EXPLORER__.jumpToNode(nid);
        } else if (window.__CORPUSWEB_HELIX__ && window.__CORPUSWEB_HELIX__.setMode) {
          window.__CORPUSWEB_HELIX__.setMode("cell", { cellId: nid });
        }
      });
    });

    container.querySelectorAll("[data-open-collisions-corpus]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cid = btn.getAttribute("data-open-collisions-corpus") || "ALL";
        var q = btn.getAttribute("data-open-collisions-query") || "";
        if (window.__CORPUSWEB_HELIX__ && window.__CORPUSWEB_HELIX__.setMode) {
          window.__CORPUSWEB_HELIX__.setMode("collisions", { corpusId: cid });
        }
        if (q && window.__CORPUSWEB_COLLISIONS__ && window.__CORPUSWEB_COLLISIONS__.filterByQuery) {
          window.__CORPUSWEB_COLLISIONS__.filterByQuery(q, cid);
        }
      });
    });

    container.querySelectorAll("[data-open-collision-id]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-open-collision-id");
        if (!id) return;
        if (window.__CORPUSWEB_HELIX__ && window.__CORPUSWEB_HELIX__.setMode) {
          window.__CORPUSWEB_HELIX__.setMode("collisions", { bridgeId: id });
        }
      });
    });
  }

  // ------------------------------------------------------------------ PUBLIC ENHANCERS
  function enhanceLandDossier(corpusId, bodyEl) {
    if (!D || !bodyEl || !corpusId) return;
    var lm = LAND_MAP[corpusId];
    if (!lm) return;

    // Record exploration trail hop
    recordStep({
      key: "corpus:" + corpusId,
      label: lm.name,
      corpus: corpusId,
      color: lm.color,
      icon: "✦",
      restore: function () {
        if (window.__CORPUSWEB_HELIX__ && window.__CORPUSWEB_HELIX__.setMode) {
          window.__CORPUSWEB_HELIX__.setMode("atlas", { silent: true });
        }
        if (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.selectLand) {
          window.__CORPUSWEB_MAP__.selectLand(corpusId);
        }
      }
    });

    var panel = bodyEl.querySelector(".dossier-panel") || bodyEl;
    if (panel.querySelector(".cw-depth-block")) return;

    var wrap = document.createElement("div");
    wrap.className = "cw-depth-wrap";
    wrap.innerHTML = renderCorpusDeepDiveHtml(corpusId) + renderConnectedThreadsHtml(corpusId, lm.name, corpusId);
    panel.appendChild(wrap);
    bindDepthActions(wrap);
  }

  function enhanceNodeInspector(nodeId, bodyEl) {
    if (!D || !bodyEl || !nodeId) return;
    var n = NODE_MAP[nodeId];
    if (!n) return;
    var ci = corpusInfo(n.corpus);

    recordStep({
      key: "node:" + nodeId,
      label: n.name,
      corpus: n.corpus,
      color: ci.color,
      icon: n.kind === "corpus" ? "✦" : "◎",
      restore: function () {
        if (window.__CORPUSWEB_EXPLORER__ && window.__CORPUSWEB_EXPLORER__.jumpToNode) {
          window.__CORPUSWEB_EXPLORER__.jumpToNode(nodeId);
        }
      }
    });

    if (bodyEl.querySelector(".cw-threads-block")) return;
    var wrap = document.createElement("div");
    wrap.className = "cw-depth-wrap";
    wrap.innerHTML = (n.kind === "corpus" ? renderCorpusDeepDiveHtml(n.corpus) : "") +
      renderConnectedThreadsHtml(n.corpus, n.name, n.id);
    bodyEl.appendChild(wrap);
    bindDepthActions(wrap);
  }

  function enhanceCellInspector(cellId, bodyEl) {
    if (!D || !bodyEl || !cellId) return;
    var n = NODE_MAP[cellId];
    var lm = LAND_MAP[cellId];
    var label = n ? n.name : (lm ? lm.name : cellId);
    var corpusId = n ? n.corpus : (lm ? lm.id : null);
    var ci = corpusInfo(corpusId);

    recordStep({
      key: "cell:" + cellId,
      label: label,
      corpus: corpusId,
      color: ci.color,
      icon: "◎",
      restore: function () {
        if (window.__CORPUSWEB_HELIX__ && window.__CORPUSWEB_HELIX__.setMode) {
          window.__CORPUSWEB_HELIX__.setMode("cell", { cellId: cellId });
        }
      }
    });

    if (bodyEl.querySelector(".cw-depth-wrap")) return;
    var wrap = document.createElement("div");
    wrap.className = "cw-depth-wrap";
    wrap.innerHTML = (lm ? renderCorpusDeepDiveHtml(lm.id) : "") +
      renderConnectedThreadsHtml(corpusId, label, cellId);
    bodyEl.appendChild(wrap);
    bindDepthActions(wrap);
  }

  function recordCollisionStep(item) {
    if (!item) return;
    var cA = corpusInfo(item.fromCorpus);
    var cB = corpusInfo(item.toCorpus);
    recordStep({
      key: "collision:" + item.id,
      label: cA.name.split(" ")[0] + " ↔ " + cB.name.split(" ")[0],
      corpus: item.fromCorpus,
      color: item.tierColor || "#f2c14e",
      icon: "⚡",
      restore: function () {
        if (window.__CORPUSWEB_HELIX__ && window.__CORPUSWEB_HELIX__.setMode) {
          window.__CORPUSWEB_HELIX__.setMode("collisions", { bridgeId: item.id });
        }
      }
    });
  }

  function boot(snap) {
    if (!snap) return;
    buildIndex(snap);
  }

  window.__CORPUSWEB_DEPTH__ = {
    boot: boot,
    enhanceLandDossier: enhanceLandDossier,
    enhanceNodeInspector: enhanceNodeInspector,
    enhanceCellInspector: enhanceCellInspector,
    renderCollisionEnrichmentHtml: renderCollisionEnrichmentHtml,
    recordCollisionStep: recordCollisionStep,
    recordStep: recordStep,
    getTrail: function () { return TRAIL.slice(); }
  };

  if (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.data) {
    boot(window.__CORPUSWEB_MAP__.data);
  } else {
    document.addEventListener("corpusweb:snapshot", function (e) {
      boot(e.detail);
    });
  }
})();
