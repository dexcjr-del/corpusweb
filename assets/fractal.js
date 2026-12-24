/* Corpus Web fractal micro-universes: L0 universe -> L1 topic cells -> L2 sub-nodes -> L3 node inspector + wormholes.
   Reads snapshot.fractal (real read-only rows). Never invents nodes or links. */
(function () {
  "use strict";
  var SVGNS = "http://www.w3.org/2000/svg";
  var TIERS = ["DOCUMENTED", "ATTESTED", "ASSERTED", "CANDIDATE"];
  var TIER_COLOR = { DOCUMENTED: "#f2c14e", ATTESTED: "#5ab0ff", ASSERTED: "#c39bff", CANDIDATE: "#aab4c8" };
  var TIER_LABEL = { DOCUMENTED: "Verified", ATTESTED: "Cited", ASSERTED: "Claimed", CANDIDATE: "New Lead", SOVEREIGN: "Core Anchor", CORPUS_FACT: "Fact", PROMOTED: "Approved" };
  var LEVEL_NAME = ["Universe", "Corpus", "Topic cell", "Sub-nodes", "Deep node"];
  var PAGE = 12;

  var D = null, N = {}, KIDS = {}, LINKS = [], CORPUS = {};
  var F = { path: [], focus: null, tier: "ALL", page: 0, highlight: null };

  function $(id) { return document.getElementById(id); }
  function el(name, attrs, text) {
    var n = document.createElementNS(SVGNS, name);
    if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text != null) n.textContent = text;
    return n;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function sanitizeCitation(s) {
    if (!s) return "";
    var parts = String(s).split(/\s*[·|]\s*/).map(function (p) { return p.trim(); }).filter(Boolean);
    var kept = parts.filter(function (p) {
      if (/\.(?:db|sqlite3?|jsonl)\b/i.test(p)) return false;
      if (/\/(?:home|Users)\//i.test(p)) return false;
      if (/\b(?:sqlite|\.ts\.net|100\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/i.test(p)) return false;
      if (/^(?:(?:subject|node):[a-z0-9_-]+:|(?:nodes|works|id\s+\d+|\d+\s+rows)$)/i.test(p)) return false;
      return true;
    });
    return kept.join(" · ");
  }
  function fmt(n) { return (typeof n === "number") ? n.toLocaleString("en-US") : (n == null ? "—" : String(n)); }
  function badge(t) { return t ? '<span class="badge ' + esc(t) + '">' + esc(TIER_LABEL[t] || t) + "</span>" : ""; }
  function color(corpus) { return (CORPUS[corpus] && CORPUS[corpus].color) || "#9fb3d9"; }
  function cname(corpus) { return (CORPUS[corpus] && CORPUS[corpus].name) || corpus; }
  function tierOf(x) { return x.tier || "CANDIDATE"; }
  function passTier(x) { return F.tier === "ALL" || tierOf(x) === F.tier; }
  function kids(id) { return (KIDS[id] || []).filter(function (c) { return N[c]; }); }
  function depthOf(id) { var d = 0, n = N[id]; while (n && n.parent && N[n.parent]) { d++; n = N[n.parent]; } return d; }
  function chain(id) { var out = [], n = N[id]; while (n) { out.unshift(n.id); n = n.parent ? N[n.parent] : null; } return out; }
  function inSubtree(id, root) { var n = N[id]; while (n) { if (n.id === root) return true; n = n.parent ? N[n.parent] : null; } return false; }
  function safeUrl(u) { return (typeof u === "string" && /^https:\/\//.test(u)) ? u : null; }
  function changedSet() {
    var g = (D && D.growth) || {};
    var s = {};
    (g.changed_ids || []).forEach(function (k) { s[k.replace(/^(node|bridge|link):/, "")] = true; });
    return s;
  }
  function promotedSet() {
    var g = (D && D.growth) || {};
    var s = {};
    (g.recent_mutations || []).forEach(function (m) { if (m.change === "PROMOTED") s[m.id.replace(/^(node|bridge|link):/, "")] = true; });
    return s;
  }

  function crossLinksFor(id) {
    return LINKS.filter(function (l) { return l.scope === "cross" && (l.a === id || l.b === id); });
  }
  function subtreeCrossLinks(root) {
    return LINKS.filter(function (l) {
      if (l.scope !== "cross") return false;
      var ain = inSubtree(l.a, root), bin = inSubtree(l.b, root);
      return (ain || bin) && !(ain && bin);
    });
  }
  function internalLinks(root) {
    return LINKS.filter(function (l) { return l.scope === "internal" && inSubtree(l.a, root) && inSubtree(l.b, root); });
  }
  function descendantWithCross(id) {
    // does this node or anything under it touch a cross-corpus link?
    var found = false;
    (function walk(x) {
      if (found) return;
      if (crossLinksFor(x).length) { found = true; return; }
      kids(x).forEach(walk);
    })(id);
    return found;
  }

  // ------------------------------------------------------------ layout
  function packCircles(items, cx, cy, R) {
    // items: [{id, w}] weight -> radius. Place on concentric rings, biggest first near centre.
    var n = items.length;
    if (!n) return [];
    var sorted = items.slice().sort(function (a, b) { return b.w - a.w; });
    var maxW = Math.max.apply(null, sorted.map(function (i) { return i.w; })) || 1;
    var base = Math.min(R * 0.95 / Math.sqrt(n) * 0.92, 120);
    var placed = [];
    sorted.forEach(function (it) {
      var r = Math.max(base * (0.55 + 0.45 * Math.sqrt(it.w / maxW)), 26);
      placed.push({ id: it.id, r: r });
    });
    // shrink until no overlap using ring placement
    function tryPlace(scale) {
      var res = [];
      var rings = [];
      var idx = 0;
      if (placed.length === 1) return [{ id: placed[0].id, r: placed[0].r * scale, x: cx, y: cy }];
      var remaining = placed.map(function (p) { return { id: p.id, r: p.r * scale }; });
      var center = remaining.shift();
      res.push({ id: center.id, r: center.r, x: cx, y: cy });
      var ringR = center.r;
      while (remaining.length) {
        var ring = [];
        var maxr = remaining[0].r;
        ringR += maxr + 10;
        var circumference = 2 * Math.PI * ringR;
        var used = 0;
        while (remaining.length && used + 2 * remaining[0].r + 14 <= circumference) {
          var p = remaining.shift();
          ring.push(p);
          used += 2 * p.r + 14;
        }
        if (!ring.length) { ring.push(remaining.shift()); }
        ring.forEach(function (p, i) {
          var ang = -Math.PI / 2 + (2 * Math.PI * i) / ring.length + (rings.length % 2) * 0.35;
          res.push({ id: p.id, r: p.r, x: cx + ringR * Math.cos(ang), y: cy + ringR * Math.sin(ang) * 0.78 });
        });
        rings.push(ring);
        if (ringR > R * 3) break;
      }
      return res;
    }
    var scale = 1, res = tryPlace(scale);
    for (var k = 0; k < 30; k++) {
      var maxExt = 0;
      res.forEach(function (p) {
        var dx = (p.x - cx), dy = (p.y - cy) / 0.78;
        maxExt = Math.max(maxExt, Math.sqrt(dx * dx + dy * dy) + p.r);
      });
      if (maxExt <= R) break;
      scale *= 0.92;
      res = tryPlace(scale);
    }
    return res;
  }

  function packGrid(items, paged) {
    // Non-overlapping grid inside the membrane. Radius scales with weight but never exceeds the cell.
    var n = items.length;
    if (!n) return [];
    var left = 128, right = 872, top = 100, bottom = paged ? 648 : 678;
    var cols = Math.ceil(Math.sqrt(n * 1.35));
    var rows = Math.ceil(n / cols);
    var cw = (right - left) / cols, ch = (bottom - top) / rows;
    var maxR = Math.max(16, Math.min(cw, ch) / 2 - 7);
    var maxW = Math.max.apply(null, items.map(function (i) { return i.w; })) || 1;
    var sorted = items.slice().sort(function (a, b) { return b.w - a.w; });
    var out = [];
    sorted.forEach(function (it, i) {
      var row = Math.floor(i / cols), col = i % cols;
      var inRow = Math.min(cols, n - row * cols);
      var rowLeft = left + ((cols - inRow) * cw) / 2;
      var x = rowLeft + col * cw + cw / 2;
      var y = top + row * ch + ch / 2;
      var r = Math.max(Math.min(maxR, 18), maxR * (0.62 + 0.38 * Math.sqrt(it.w / maxW)));
      r = Math.min(r, maxR);
      out.push({ id: it.id, r: r, x: x, y: y });
    });
    return out;
  }

/* DES-78 short node label: strip a leading The/A/An, never leave a bare article or
     stopword, prefer a readable 2-3 word label, " and " -> " & " when it helps fit,
     cut only at a word boundary + ellipsis. Full titles stay on hover (<title>) and click. */
  function cwShortLabel(raw, max) {
    max = max || 24;
    var full = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim();
    if (!full) return "";
    var ART = /^(the|a|an)$/i;
    var STOP = /^(the|a|an|and|or|of|to|in|on|for|with|by|at|from|into)$/i;
    var SMALL = /^(and|or|of|to|in|on|for|with|by|at|from|into|the|a|an)$/i;
    var src = full;
    if (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(src)) src = src.replace(/-/g, " ");
    var words = src.split(" ");
    var multi = words.length > 1;
    if (multi && ART.test(words[0])) words = words.slice(1);
    var cap = function (w, i) {
      if (i > 0 && SMALL.test(w)) return w.toLowerCase();
      return /^[a-z]/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w;
    };
    var build = function (ws, amp) {
      var out = ws.map(cap);
      if (amp) out = out.map(function (w) { return /^and$/i.test(w) ? "&" : w; });
      return out.join(" ");
    };
    var plain = build(words, false), amp = build(words, true);
    var label = (plain.length > max && amp.length < plain.length) || (amp.length <= max && amp.length < plain.length && words.length <= 3 && plain.length > 20) ? amp : plain;
    if (/ and /i.test(plain) && amp.length <= max && plain.length > max) label = amp;
    if (label.length <= max) return label;
    var content = words.filter(function (w) { return !STOP.test(w); });
    if (content.length < 2) content = words.filter(function (w) { return !ART.test(w); });
    if (!content.length) content = words;
    var pick = content.slice(0, 3);
    var cand = build(pick, false);
    while (pick.length > 2 && cand.length + 1 > max) { pick = pick.slice(0, -1); cand = build(pick, false); }
    if (cand.length + 1 <= max || cand.length <= max) return cand + (pick.length < content.length ? "\u2026" : "");
    var kept = [];
    for (var i = 0; i < pick.length; i++) {
      var trial = build(kept.concat([pick[i]]), false);
      if (trial.length + 1 > max && kept.length) break;
      kept.push(pick[i]);
    }
    if (kept.length < 2 && content.filter(function (w) { return w !== "&"; }).length >= 2) {
      var alt = content.slice(0, 2).filter(function (w) { return w !== "&"; });
      if (build(alt, true).length <= max) return build(alt, true);
      return build(alt, false);
    }
    var res = build(kept, false);
    if (res.length + 1 > max) {
      var room = Math.max(max - 1, build([kept[0]], false).length + 5);
      res = res.slice(0, room).replace(/\s+\S*$/, function (m) { return kept.length >= 2 && res.slice(0, room).length - m.length > build([kept[0]], false).length ? "" : m; });
    }
    return res.replace(/[\s,;:\-|&]+$/, "") + "\u2026";
  }

  function wrap(text, max) {
    var words = String(text || "").split(/\s+/), lines = [], cur = "";
    words.forEach(function (w) {
      if ((cur + " " + w).trim().length > max && cur) { lines.push(cur); cur = w; }
      else cur = (cur + " " + w).trim();
    });
    if (cur) lines.push(cur);
    if (lines.length > 3) { lines = lines.slice(0, 3); lines[2] = lines[2].slice(0, Math.max(3, max - 1)) + "…"; }
    return lines;
  }

  // ------------------------------------------------------------ rendering
  function svgRoot() { return $("map-svg"); }

  function clearFractal() {
    var g = $("fractal");
    if (g) g.innerHTML = "";
  }


  // ------------------------------------------------------------ pan & zoom camera (Pass 3)
  var CAM = { k: 1, x: 0, y: 0 };
  var CAM_ANIM = null;
  var REDUCED_MOTION = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function cameraGroup() {
    var svg = svgRoot();
    if (!svg) return null;
    var cam = $("map-camera");
    if (!cam) {
      cam = el("g", { id: "map-camera" });
      ["stars", "arcs", "lands"].forEach(function (id) { var n = $(id); if (n) cam.appendChild(n); });
      svg.appendChild(cam);
    }
    var fr = $("fractal");
    if (fr && fr.parentNode !== cam) cam.appendChild(fr);
    return cam;
  }

  function updateCameraUI() {
    var pct = Math.round(CAM.k * 100);
    var badgeEl = $("cam-zoom-badge");
    if (badgeEl) badgeEl.textContent = pct + "%";
    var resetBtn = document.querySelector('#map-camera-controls [data-cam="reset"]');
    var isMoved = Math.abs(CAM.k - 1) > 0.015 || Math.abs(CAM.x) > 2 || Math.abs(CAM.y) > 2;
    if (resetBtn) {
      resetBtn.classList.toggle("is-zoomed", isMoved);
      resetBtn.setAttribute("aria-disabled", isMoved ? "false" : "true");
    }
    var svg = svgRoot();
    if (svg) {
      // Allow vertical page scrolling on touch when at 100% zoom; capture drag when zoomed in
      svg.style.touchAction = CAM.k > 1.02 ? "none" : "pan-y pinch-zoom";
      svg.style.cursor = CAM.k > 1.02 ? "grab" : "default";
    }
    document.dispatchEvent(new CustomEvent("corpusweb:zoom", { detail: { k: CAM.k, percent: pct, isMoved: isMoved } }));
  }

  function applyCamera() {
    var cam = cameraGroup();
    if (cam) cam.setAttribute("transform", "translate(" + CAM.x.toFixed(2) + " " + CAM.y.toFixed(2) + ") scale(" + CAM.k.toFixed(4) + ")");
    updateCameraUI();
  }

  function cancelCameraAnim() {
    if (CAM_ANIM) { cancelAnimationFrame(CAM_ANIM); CAM_ANIM = null; }
  }

  function animateCameraTo(tk, tx, ty, duration) {
    cancelCameraAnim();
    if (REDUCED_MOTION || !duration) {
      CAM.k = tk; CAM.x = tx; CAM.y = ty;
      applyCamera();
      return;
    }
    var sk = CAM.k, sx = CAM.x, sy = CAM.y;
    var t0 = performance.now();
    function step(now) {
      var u = Math.min(1, (now - t0) / duration);
      var ease = 1 - Math.pow(1 - u, 3);
      CAM.k = sk + (tk - sk) * ease;
      CAM.x = sx + (tx - sx) * ease;
      CAM.y = sy + (ty - sy) * ease;
      applyCamera();
      if (u < 1) CAM_ANIM = requestAnimationFrame(step);
      else CAM_ANIM = null;
    }
    CAM_ANIM = requestAnimationFrame(step);
  }

  function resetCamera(instant) {
    if (instant) {
      cancelCameraAnim();
      CAM.k = 1; CAM.x = 0; CAM.y = 0;
      applyCamera();
    } else {
      animateCameraTo(1, 0, 0, 200);
    }
  }

  function svgPoint(evt) {
    var svg = svgRoot();
    var pt = svg.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    var m = svg.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : { x: 500, y: 360 };
  }

  function zoomAt(factor, p, animated) {
    var nk = Math.max(0.65, Math.min(6, CAM.k * factor));
    var nx = p.x - (p.x - CAM.x) * (nk / CAM.k);
    var ny = p.y - (p.y - CAM.y) * (nk / CAM.k);
    if (animated) {
      animateCameraTo(nk, nx, ny, 160);
    } else {
      cancelCameraAnim();
      CAM.k = nk; CAM.x = nx; CAM.y = ny;
      applyCamera();
    }
  }

  function zoomIn() { zoomAt(1.28, { x: 500, y: 360 }, true); }
  function zoomOut() { zoomAt(1 / 1.28, { x: 500, y: 360 }, true); }

  function wireCamera() {
    var svg = svgRoot();
    if (!svg || svg.dataset.camera === "1") return;
    svg.dataset.camera = "1";
    cameraGroup();
    updateCameraUI();

    // Wheel zoom ONLY on Ctrl/Meta + wheel (including trackpad pinch-to-zoom) so page scroll is never hijacked
    svg.addEventListener("wheel", function (e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      var step = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAt(step, svgPoint(e), false);
    }, { passive: false });

    var drag = null, moved = false;
    var pointers = new Map(), pinch = 0, pinchK = 1, pinchStartX = 0, pinchStartY = 0, pinchMid = null;
    var lastTapTime = 0, lastTapPos = null;

    svg.addEventListener("pointerdown", function (e) {
      if (e.button && e.button !== 0) return;
      cancelCameraAnim();
      var pt = svgPoint(e);
      pointers.set(e.pointerId, pt);
      if (pointers.size === 2) {
        var pts = Array.from(pointers.values());
        pinch = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        pinchK = CAM.k;
        pinchStartX = CAM.x;
        pinchStartY = CAM.y;
        pinchMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        drag = null;
        svg.style.touchAction = "none";
        return;
      }
      // Only initiate drag-to-pan on touch when zoomed in; on mouse allow pan anytime
      if (e.pointerType === "touch" && CAM.k <= 1.02) {
        drag = null;
        return;
      }
      drag = { x: pt.x, y: pt.y, cx: CAM.x, cy: CAM.y };
      moved = false;
    });

    svg.addEventListener("pointermove", function (e) {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, svgPoint(e));
      if (pointers.size === 2 && pinch > 2) {
        var pts = Array.from(pointers.values());
        var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        var mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        var targetK = Math.max(0.65, Math.min(6, pinchK * (d / pinch)));
        var ratio = targetK / pinchK;
        CAM.k = targetK;
        CAM.x = mid.x - (pinchMid.x - pinchStartX) * ratio;
        CAM.y = mid.y - (pinchMid.y - pinchStartY) * ratio;
        applyCamera();
        moved = true;
        return;
      }
      if (!drag) return;
      var p = svgPoint(e);
      var dx = p.x - drag.x, dy = p.y - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) { moved = true; svg.style.cursor = "grabbing"; }
      if (!moved) return;
      CAM.x = drag.cx + dx; CAM.y = drag.cy + dy;
      applyCamera();
    });

    function end(e) {
      var wasTouch = e.pointerType === "touch";
      var wasMoved = moved;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) { pinch = 0; }
      drag = null;
      svg.style.cursor = CAM.k > 1.02 ? "grab" : "default";
      if (wasMoved) {
        var stop = function (ce) { ce.stopPropagation(); ce.preventDefault(); svg.removeEventListener("click", stop, true); };
        svg.addEventListener("click", stop, true);
        setTimeout(function () { svg.removeEventListener("click", stop, true); }, 0);
      } else if (wasTouch && e.target === svg) {
        // Double-tap on SVG background toggles 1.85x zoom / Fit
        var now = Date.now();
        var pt = svgPoint(e);
        if (lastTapTime && (now - lastTapTime) < 320 && lastTapPos && Math.hypot(pt.x - lastTapPos.x, pt.y - lastTapPos.y) < 36) {
          if (CAM.k > 1.08) resetCamera(false);
          else zoomAt(1.85 / CAM.k, pt, true);
          lastTapTime = 0;
        } else {
          lastTapTime = now;
          lastTapPos = pt;
        }
      }
      moved = false;
      updateCameraUI();
    }

    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);

    // Double-click on SVG background: zoom in to 1.85x centered on cursor, or reset to 100% if zoomed
    svg.addEventListener("dblclick", function (e) {
      if (e.target !== svg) return;
      if (CAM.k > 1.08) resetCamera(false);
      else zoomAt(1.85 / CAM.k, svgPoint(e), true);
    });

    var wrap = document.querySelector(".map-canvas-wrap");
    if (wrap && !$("map-camera-controls")) {
      var box = document.createElement("div");
      box.id = "map-camera-controls";
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", "Map zoom and pan controls");
      box.innerHTML =
        '<button type="button" data-cam="out" title="Zoom out (-)" aria-label="Zoom out">−</button>' +
        '<span class="cam-zoom-badge" id="cam-zoom-badge" title="Current map zoom (Ctrl+scroll or pinch to zoom)">100%</span>' +
        '<button type="button" data-cam="in" title="Zoom in (+)" aria-label="Zoom in">+</button>' +
        '<button type="button" data-cam="reset" class="cam-reset-btn" title="Fit / Reset view (f)" aria-label="Reset view to 100%">Fit</button>';
      wrap.appendChild(box);
      box.addEventListener("click", function (e) {
        var b = e.target.closest("[data-cam]");
        if (!b) return;
        if (b.dataset.cam === "reset") resetCamera(false);
        else if (b.dataset.cam === "in") zoomIn();
        else if (b.dataset.cam === "out") zoomOut();
      });
      updateCameraUI();
    }
  }

  function ensureLayer() {
    var svg = svgRoot();
    var g = $("fractal");
    if (!g) {
      g = el("g", { id: "fractal" });
      svg.appendChild(g);
      var defs = $("map-defs");
      var f = el("filter", { id: "fr-glow", x: "-50%", y: "-50%", width: "200%", height: "200%" });
      f.appendChild(el("feGaussianBlur", { stdDeviation: "8" }));
      defs.appendChild(f);
    }
    return g;
  }

  function setL0Visible(v) {
    ["arcs", "lands"].forEach(function (id) { var g = $(id); if (g) g.style.display = v ? "" : "none"; });
    var ll = $("landmass-list"); if (ll) ll.style.display = v ? "" : "none";
    var me = $("map-empty"); if (me && !v) me.hidden = true;
    var wrapEl = document.querySelector(".map-canvas-wrap");
    if (wrapEl) wrapEl.classList.toggle("drilled", !v);
  }

  function current() { return F.path.length ? F.path[F.path.length - 1] : null; }

  function render() {
    document.dispatchEvent(new CustomEvent("corpusweb:fractal-render", { detail: { depth: F.path.length } }));
    renderCrumbs();
    wireCamera();
    resetCamera();
    if (!F.path.length) {
      setL0Visible(true);
      clearFractal();
      renderUniverseInspector();
      return;
    }
    setL0Visible(false);
    var g = ensureLayer();
    g.innerHTML = "";
    g.setAttribute("class", "fractal-enter");
    var cur = current();
    var node = N[cur];
    if (!node) { F.path = []; render(); return; }
    var children = kids(cur);
    if (F.focus && N[F.focus]) renderFocus(g, node, F.focus);
    else if (children.length) renderCell(g, node, children);
    else renderFocus(g, node, cur);
  }

  function membrane(g, node, label, sub) {
    var col = color(node.corpus);
    g.appendChild(el("ellipse", { cx: 500, cy: 372, rx: 470, ry: 330, fill: col, opacity: "0.10", filter: "url(#fr-glow)" }));
    g.appendChild(el("ellipse", { cx: 500, cy: 372, rx: 462, ry: 322, fill: "rgba(5,8,18,0.55)", stroke: col, "stroke-width": 3, "class": "membrane" }));
    g.appendChild(el("ellipse", { cx: 500, cy: 372, rx: 444, ry: 304, fill: "none", stroke: col, "stroke-width": 1, "stroke-dasharray": "2 8", opacity: "0.6" }));
    g.appendChild(el("text", { x: 500, y: 36, "text-anchor": "middle", "class": "fr-title", fill: "#fff" }, label));
    if (sub) g.appendChild(el("text", { x: 500, y: 62, "text-anchor": "middle", "class": "fr-sub" }, sub));
  }

  function drawCell(g, id, x, y, r, opts) {
    opts = opts || {};
    var n = N[id];
    var col = color(n.corpus);
    var grp = el("g", { "class": "fcell" + (opts.hl ? " hl" : ""), tabindex: "0", role: "button", "data-node": id });
    var hasKids = kids(id).length > 0;
    grp.appendChild(el("circle", { cx: x, cy: y, r: r + 6, fill: col, opacity: "0.28", filter: "url(#fr-glow)", "class": "fhalo" }));
    grp.appendChild(el("circle", { cx: x, cy: y, r: r, fill: col, "fill-opacity": hasKids ? "0.20" : "0.30", stroke: col, "stroke-width": opts.hl ? 4 : 2 }));
    if (hasKids) grp.appendChild(el("circle", { cx: x, cy: y, r: Math.max(r - 6, 4), fill: "none", stroke: col, "stroke-width": 1, "stroke-dasharray": "1 5", opacity: "0.8" }));
    // nucleus dots hint at inner content
    var kc = kids(id).length;
    var dots = Math.min(kc, 9);
    for (var i = 0; i < dots; i++) {
      var a = (2 * Math.PI * i) / dots;
      grp.appendChild(el("circle", { cx: x + Math.cos(a) * r * 0.72, cy: y + Math.sin(a) * r * 0.72, r: 2.2, fill: col, opacity: "0.75" }));
    }
    var maxChars = Math.max(8, Math.floor(r / 4.2));
    var lines = wrap(cwShortLabel(n.name, Math.max(24, maxChars * 3)), maxChars);
    var fs = Math.max(11, Math.min(17, r / 4.4));
    var startY = y - ((lines.length - 1) * (fs + 2)) / 2 - (n.count != null || kc ? fs * 0.45 : 0) + fs * 0.35;
    lines.forEach(function (ln, i) {
      grp.appendChild(el("text", { x: x, y: startY + i * (fs + 2), "text-anchor": "middle", "class": "fcell-name", "font-size": fs }, ln));
    });
    var meta = [];
    if (n.count != null) meta.push(fmt(n.count) + (n.kind === "theme" ? " verse links" : ""));
    else if (kc) meta.push(kc + " inside");
    if (n.store_grade) meta.push(n.store_grade);
    if (meta.length) grp.appendChild(el("text", { x: x, y: startY + lines.length * (fs + 2) + 1, "text-anchor": "middle", "class": "fcell-meta", "font-size": Math.max(12, fs - 2) }, meta.join(" · ")));
    if (n.tier && n.kind !== "corpus") {
      grp.appendChild(el("circle", { cx: x + r * 0.7, cy: y - r * 0.7, r: 6, fill: n.tier === "CANDIDATE" ? "rgba(5,8,18,0.9)" : TIER_COLOR[n.tier], stroke: TIER_COLOR[n.tier], "stroke-width": 2 }));
    }
    if (descendantWithCross(id)) {
      grp.appendChild(el("circle", { cx: x - r * 0.72, cy: y - r * 0.7, r: 6.5, fill: "#fff6df", stroke: "#f2c14e", "stroke-width": 2, "class": "portal-dot" }));
    }
    var ch = changedSet(), pr = promotedSet();
    if (ch[id] || pr[id]) {
      var bw = 84;
      grp.appendChild(el("rect", { x: x - bw / 2, y: y - r - 22, width: bw, height: 20, rx: 10, "class": "pulse-badge" }));
      grp.appendChild(el("text", { x: x, y: y - r - 8, "text-anchor": "middle", "class": "pulse-badge-text" }, pr[id] ? "Approved" : "New"));
    }
    grp.appendChild(el("title", null, n.name + (hasKids ? " — click to inspect, double-click to dive in" : " — click to inspect")));
    grp.setAttribute("aria-label", n.name + (hasKids ? ". Click to inspect, double-click to dive in." : ". Click to inspect."));
    grp.addEventListener("click", function () { inspect(id); });
    grp.addEventListener("dblclick", function (e) { e.stopPropagation(); if (hasKids) diveInto(id); else inspect(id); });
    grp.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); if (hasKids) diveInto(id); else inspect(id); }
      else if (e.key === " ") { e.preventDefault(); inspect(id); }
    });
    g.appendChild(grp);
  }

  function portalPositions(count) {
    // Keep portals on the left and right rim, vertically centred, so they do not cover the cell grid.
    var pts = [];
    var leftN = Math.ceil(count / 2), rightN = count - leftN;
    function side(n, left) {
      for (var i = 0; i < n; i++) {
        var t = n === 1 ? 0 : (i / (n - 1) - 0.5);
        var ang = left ? Math.PI + t * 0.9 : 0 + t * 0.9;
        pts.push({ x: 500 + 462 * Math.cos(ang), y: 372 + 322 * Math.sin(ang), ang: ang, left: left });
      }
    }
    side(leftN, true);
    side(rightN, false);
    return pts;
  }

  function drawPortals(g, root, links) {
    // group by destination corpus to keep the membrane readable
    var groups = {};
    links.filter(passTier).forEach(function (l) {
      var inside = inSubtree(l.a, root) ? l.a : l.b;
      var outside = inside === l.a ? l.b : l.a;
      var oc = N[outside] ? N[outside].corpus : "?";
      (groups[oc] = groups[oc] || []).push({ link: l, inside: inside, outside: outside });
    });
    var keys = Object.keys(groups);
    if (!keys.length) return;
    var pts = portalPositions(keys.length);
    keys.forEach(function (oc, i) {
      var list = groups[oc];
      var p = pts[i];
      var col = color(oc);
      var best = TIERS.find(function (t) { return list.some(function (x) { return tierOf(x.link) === t; }); }) || "CANDIDATE";
      var grp = el("g", { "class": "portal", tabindex: "0", role: "button" });
      // tether from membrane inward
      var ix = 500 + 400 * Math.cos(p.ang), iy = 372 + 270 * Math.sin(p.ang);
      var tether = el("line", { x1: p.x, y1: p.y, x2: ix, y2: iy, stroke: TIER_COLOR[best], "stroke-width": 2.5, opacity: "0.85" });
      if (best === "CANDIDATE") tether.setAttribute("stroke-dasharray", "5 6");
      grp.appendChild(tether);
      grp.appendChild(el("circle", { cx: p.x, cy: p.y, r: 20, fill: col, opacity: "0.35", filter: "url(#fr-glow)" }));
      grp.appendChild(el("circle", { cx: p.x, cy: p.y, r: 15, fill: "rgba(5,8,18,0.95)", stroke: col, "stroke-width": 2.5 }));
      grp.appendChild(el("text", { x: p.x, y: p.y + 4.5, "text-anchor": "middle", "class": "portal-count" }, String(list.length)));
      // Label sits outside the membrane, beyond the portal, so it never lands on a cell label.
      var tx = p.left ? p.x - 22 : p.x + 22;
      var ty = p.y + 4;
      grp.appendChild(el("text", { x: tx, y: ty, "text-anchor": p.left ? "end" : "start", "class": "portal-label", fill: col }, "→ " + cname(oc)));
      var label = list.length + " cross-corpus link" + (list.length === 1 ? "" : "s") + " to " + cname(oc);
      grp.appendChild(el("title", null, label));
      grp.setAttribute("aria-label", label + ". Open list.");
      grp.addEventListener("click", function () { inspectLinks(list, cname(oc)); });
      grp.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inspectLinks(list, cname(oc)); } });
      g.appendChild(grp);
    });
  }

  function pager(g, total) {
    var pages = Math.ceil(total / PAGE);
    if (pages <= 1) return;
    var y = 690;
    var mk = function (x, txt, fn, disabled) {
      var b = el("g", { "class": "pager-btn" + (disabled ? " disabled" : ""), tabindex: disabled ? "-1" : "0", role: "button" });
      b.appendChild(el("rect", { x: x, y: y - 16, width: 90, height: 28, rx: 14 }));
      b.appendChild(el("text", { x: x + 45, y: y + 3, "text-anchor": "middle" }, txt));
      if (!disabled) {
        b.addEventListener("click", fn);
        b.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } });
      }
      g.appendChild(b);
    };
    mk(330, "‹ Prev", function () { F.page--; render(); }, F.page <= 0);
    mk(580, "Next ›", function () { F.page++; render(); }, F.page >= pages - 1);
    g.appendChild(el("text", { x: 500, y: y + 3, "text-anchor": "middle", "class": "pager-text" }, "Page " + (F.page + 1) + " / " + pages + " · " + total + " items"));
  }

  function renderCell(g, node, children) {
    var d = depthOf(node.id);
    var lvl = node.kind === "corpus" ? "L1 · topic cells inside " + node.name : "L2 · inside " + node.name;
    membrane(g, node, node.name + (node.corpus === "silas" && node.kind === "corpus" ? "  ·  Core Anchor" : ""), lvl + (node.count != null && node.kind !== "corpus" ? " · " + fmt(node.count) + " items" : ""));
    var total = children.length;
    var pages = Math.ceil(total / PAGE);
    if (F.page >= pages) F.page = Math.max(0, pages - 1);
    var pageItems = children.slice(F.page * PAGE, F.page * PAGE + PAGE);
    var placed = packGrid(pageItems.map(function (c) {
      var n = N[c];
      return { id: c, w: Math.max(1, n.count || kids(c).length || 1) };
    }), total > PAGE);
    // internal links between visible children
    var vis = {};
    placed.forEach(function (p) { vis[p.id] = p; });
    internalLinks(node.id).forEach(function (l) {
      var A = placed.find(function (p) { return inSubtree(l.a, p.id); });
      var B = placed.find(function (p) { return inSubtree(l.b, p.id); });
      if (A && B && A !== B && passTier(l)) {
        g.appendChild(el("line", { x1: A.x, y1: A.y, x2: B.x, y2: B.y, stroke: TIER_COLOR[tierOf(l)], "stroke-width": 1.5, opacity: "0.55" }));
      }
    });
    placed.forEach(function (p) { drawCell(g, p.id, p.x, p.y, p.r, { hl: F.highlight === p.id }); });
    drawPortals(g, node.id, subtreeCrossLinks(node.id));
    pager(g, total);
    if (F.highlight && N[F.highlight]) renderNodeInspector(F.highlight, true);
    else renderCellInspector(node.id);
  }

  function renderFocus(g, container, fid) {
    var n = N[fid];
    var lvl = "L3 · node inspector";
    membrane(g, n, n.name.length > 70 ? n.name.slice(0, 68) + "…" : n.name, lvl + " · " + cname(n.corpus));
    var cx = 470, cy = 380;
    // internal neighbours
    var neigh = [];
    LINKS.forEach(function (l) {
      if (l.scope !== "internal") return;
      if (l.a === fid && N[l.b]) neigh.push({ id: l.b, link: l });
      else if (l.b === fid && N[l.a]) neigh.push({ id: l.a, link: l });
    });
    // siblings in same cell (same kind) as context, capped
    var sibs = n.parent ? kids(n.parent).filter(function (c) { return c !== fid; }) : [];
    var cross = crossLinksFor(fid);
    // also cross links attached to the episode_ref? no.
    var left = neigh.slice(0, 7);
    left.forEach(function (nb, i) {
      var y = 380 + (i - (left.length - 1) / 2) * 78;
      var x = 190;
      if (passTier(nb.link)) {
        g.appendChild(el("line", { x1: cx, y1: cy, x2: x, y2: y, stroke: TIER_COLOR[tierOf(nb.link)], "stroke-width": 2, opacity: "0.7" }));
        g.appendChild(el("text", { x: (cx + x) / 2, y: (cy + y) / 2 - 6, "text-anchor": "middle", "class": "fr-link-label" }, nb.link.label || ""));
      }
      drawCell(g, nb.id, x, y, 46, {});
    });
    if (!left.length && sibs.length) {
      var show = sibs.slice(0, 6);
      show.forEach(function (s, i) {
        var y = 380 + (i - (show.length - 1) / 2) * 78;
        var x = 190;
        g.appendChild(el("line", { x1: cx, y1: cy, x2: x, y2: y, stroke: color(n.corpus), "stroke-width": 1, opacity: "0.35", "stroke-dasharray": "3 5" }));
        drawCell(g, s, x, y, 40, {});
      });
      g.appendChild(el("text", { x: 190, y: 96, "text-anchor": "middle", "class": "fr-sub" }, "Same cell: " + (N[n.parent] ? N[n.parent].name : "") + (sibs.length > 6 ? " (" + sibs.length + " others)" : "")));
    } else if (left.length) {
      g.appendChild(el("text", { x: 190, y: 96, "text-anchor": "middle", "class": "fr-sub" }, "Internal neighbours"));
    }
    // the node itself
    drawCell(g, fid, cx, cy, 92, { hl: true });

    // wormholes to other corpora on the right
    var shown = cross.filter(passTier);
    if (shown.length) {
      g.appendChild(el("text", { x: 800, y: 96, "text-anchor": "middle", "class": "fr-sub" }, "Cross-corpus wormholes — tap to teleport"));
    }
    shown.slice(0, 6).forEach(function (l, i) {
      var other = l.a === fid ? l.b : l.a;
      var on = N[other];
      if (!on) return;
      var y = 380 + (i - (Math.min(shown.length, 6) - 1) / 2) * 92;
      var x = 800;
      var col = TIER_COLOR[tierOf(l)];
      var path = "M" + (cx + 92) + " " + cy + " C" + (cx + 200) + " " + cy + " " + (x - 200) + " " + y + " " + (x - 58) + " " + y;
      g.appendChild(el("path", { d: path, fill: "none", stroke: col, "stroke-width": 8, opacity: "0.18", filter: "url(#fr-glow)" }));
      var main = el("path", { d: path, fill: "none", stroke: col, "stroke-width": 3, "class": "wormhole" });
      if (tierOf(l) === "CANDIDATE") main.setAttribute("stroke-dasharray", "7 7");
      g.appendChild(main);
      g.appendChild(el("text", { x: (cx + x) / 2 + 20, y: (cy + y) / 2 - 8, "text-anchor": "middle", "class": "fr-link-label" }, (l.label || "") + " · " + TIER_LABEL[tierOf(l)]));
      // destination cell
      var grp = el("g", { "class": "worm-target", tabindex: "0", role: "button", "data-teleport": other, "data-link": l.id });
      var dcol = color(on.corpus);
      grp.appendChild(el("circle", { cx: x, cy: y, r: 62, fill: dcol, opacity: "0.25", filter: "url(#fr-glow)" }));
      grp.appendChild(el("circle", { cx: x, cy: y, r: 54, fill: dcol, "fill-opacity": "0.22", stroke: dcol, "stroke-width": 2.5 }));
      var lines = wrap(cwShortLabel(on.name, 26), 13);
      lines.forEach(function (ln, k) {
        grp.appendChild(el("text", { x: x, y: y - 6 + (k - (lines.length - 1) / 2) * 15, "text-anchor": "middle", "class": "fcell-name", "font-size": 13 }, ln));
      });
      grp.appendChild(el("text", { x: x, y: y + 36, "text-anchor": "middle", "class": "fcell-meta", "font-size": 12 }, cname(on.corpus)));
      grp.appendChild(el("title", null, "Teleport to " + on.name + " in " + cname(on.corpus)));
      grp.setAttribute("aria-label", "Teleport to " + on.name + " in " + cname(on.corpus));
      grp.addEventListener("click", function () { teleport(other); });
      grp.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); teleport(other); } });
      g.appendChild(grp);
    });
    renderNodeInspector(fid, false);
  }

  // ------------------------------------------------------------ navigation
  function updateUrl() {
    var u = new URL(window.location.href);
    if (F.path.length) u.searchParams.set("dive", F.path.join("/")); else u.searchParams.delete("dive");
    if (F.focus) u.searchParams.set("node", F.focus); else u.searchParams.delete("node");
    history.replaceState(null, "", u.toString());
  }

  function diveInto(id) {
    if (!N[id]) return;
    var ch = chain(id);
    F.path = ch;
    F.focus = kids(id).length ? null : id;
    F.page = 0;
    F.highlight = null;
    updateUrl();
    render();
  }

  function inspect(id) {
    if (!N[id]) return;
    if (kids(id).length) { F.highlight = id; render(); renderCellInspector(id, true); }
    else {
      // leaf: open L3 focus within its parent cell
      var par = N[id].parent;
      F.path = par ? chain(par) : chain(id);
      F.focus = id;
      F.highlight = null;
      updateUrl();
      render();
    }
  }

  function teleport(id) {
    if (!N[id]) return;
    var target = N[id].episode_ref && N[N[id].episode_ref] ? N[id].episode_ref : id;
    diveInto(target);
    var wrapEl = document.querySelector(".map-canvas-wrap");
    if (wrapEl) { wrapEl.classList.remove("teleport"); void wrapEl.offsetWidth; wrapEl.classList.add("teleport"); }
  }

  function goUp() {
    if (F.focus) { F.focus = null; updateUrl(); render(); return; }
    if (F.path.length) { F.path.pop(); F.page = 0; F.highlight = null; updateUrl(); render(); }
  }
  function goUniverse() { F.path = []; F.focus = null; F.page = 0; F.highlight = null; updateUrl(); render(); }

  function renderCrumbs() {
    var c = $("crumbs");
    if (!c) return;
    var html = '<button type="button" class="crumb" data-crumb="-1">Universe</button>';
    F.path.forEach(function (id, i) {
      html += '<span class="crumb-sep">›</span><button type="button" class="crumb' + (i === F.path.length - 1 && !F.focus ? " current" : "") + '" data-crumb="' + i + '">' + esc(N[id] ? N[id].name : id) + "</button>";
    });
    if (F.focus && N[F.focus] && F.path.indexOf(F.focus) === -1) {
      html += '<span class="crumb-sep">›</span><button type="button" class="crumb current" data-crumb="focus">' + esc(N[F.focus].name) + "</button>";
    }
    c.innerHTML = html;
    c.querySelectorAll("[data-crumb]").forEach(function (b) {
      b.addEventListener("click", function () {
        var v = b.getAttribute("data-crumb");
        if (v === "-1") return goUniverse();
        if (v === "focus") return;
        F.path = F.path.slice(0, parseInt(v, 10) + 1);
        F.focus = null; F.page = 0; F.highlight = null;
        updateUrl(); render();
      });
    });
    var depth = F.focus ? 3 : F.path.length === 0 ? 0 : Math.min(2, F.path.length);
    if (F.path.length > 2 && !F.focus) depth = 2;
    var pill = $("depth-pill");
    if (pill) pill.textContent = "L" + depth + " · " + (depth === 0 ? "Universe" : depth === 1 ? "Inside a corpus" : depth === 2 ? "Inside a topic cell" : "Node + wormholes");
    var up = $("btn-up"); if (up) up.disabled = !F.path.length && !F.focus;
  }

  // ------------------------------------------------------------ inspector
  function nodeLine(id) {
    var n = N[id];
    if (!n) return "";
    return '<li><button type="button" data-goto="' + esc(id) + '"><strong>' + esc(n.name) + '</strong><span class="bl-route">' + esc(cname(n.corpus)) + (n.count != null ? " · " + fmt(n.count) : "") + "</span></button></li>";
  }
  function linkRow(l, from) {
    var other = l.a === from ? l.b : l.a;
    var on = N[other] || {};
    return '<li class="worm-row"><div class="badge-row">' + badge(tierOf(l)) + (l.nemo_promoted ? '<span class="badge PROMOTED">Approved</span>' : "") + "</div>" +
      "<div><strong>" + esc(l.label || "") + "</strong> — " + esc(on.name || other) + ' <span class="muted">(' + esc(cname(on.corpus)) + ")</span></div>" +
      '<p class="muted">' + esc(l.why || "") + "</p>" +
      '<p class="muted">Source: ' + esc((l.sources || []).join(" · ")) + "</p>" +
      '<button type="button" class="drill-btn" data-teleport="' + esc(other) + '">Wormhole → ' + esc(cname(on.corpus)) + "</button></li>";
  }
  function bindInspector(root) {
    root.querySelectorAll("[data-goto]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-goto");
        if (kids(id).length) diveInto(id); else inspect(id);
      });
    });
    root.querySelectorAll("[data-dive]").forEach(function (b) {
      b.addEventListener("click", function () { diveInto(b.getAttribute("data-dive")); });
    });
    root.querySelectorAll("[data-teleport]").forEach(function (b) {
      b.addEventListener("click", function () { teleport(b.getAttribute("data-teleport")); });
    });
  }

  function renderUniverseInspector() {
    // add Dive in buttons to the L0 inspector when a landmass is selected
    var sel = window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.selected();
    var body = $("insp-body");
    if (sel && sel.type === "land" && N[sel.id] && body && !body.querySelector("[data-dive]") && !body.querySelector(".btn-dive-big")) {
      if (body && !body.querySelector("[data-dive]")) {
        var div = document.createElement("div");
        div.className = "dive-cta";
        var cnt = kids(sel.id).length;
        div.innerHTML = '<button type="button" class="btn-dive-big" data-dive="' + esc(sel.id) + '">⊕ Dive into ' + esc(N[sel.id].name) + "</button>" +
          '<p class="muted">' + cnt + " topic cells inside · " + subtreeCrossLinks(sel.id).length + " cross-corpus links from inside this corpus.</p>";
        body.insertBefore(div, body.firstChild);
        bindInspector(div);
      }
    }
  }

  function renderCellInspector(id, selected) {
    var n = N[id];
    if (!n) return;
    $("insp-kicker").textContent = n.kind === "corpus" ? "CORPUS MICRO-UNIVERSE" : "CELL · " + String(n.kind).toUpperCase();
    $("insp-close").hidden = false;
    var ch = kids(id);
    var html = "<h2>" + esc(n.name) + "</h2>";
    html += '<div class="badge-row">' + (n.corpus === "silas" && n.kind === "corpus" ? '<span class="badge SOVEREIGN">Core Anchor</span>' : "") + (n.tier ? badge(n.tier) : "") + '<span class="muted">' + esc(cname(n.corpus)) + "</span></div>";
    if (n.note) html += "<p>" + esc(n.note) + "</p>";
    html += '<dl class="kv">';
    if (n.count != null) html += "<dt>Items</dt><dd>" + fmt(n.count) + "</dd>";
    html += "<dt>Cells / nodes inside</dt><dd>" + ch.length + "</dd>";
    var safeCiteSrc = sanitizeCitation(n.cite); if (safeCiteSrc) html += "<dt>Source</dt><dd>" + esc(safeCiteSrc) + "</dd>";
    html += "</dl>";
    if (ch.length) html += '<p><button type="button" class="btn-dive-big" data-dive="' + esc(id) + '">⊕ Dive in</button></p>';
    if (selected && ch.length) {
      html += "<h3>Inside</h3><ul class=\"bridge-list\">" + ch.slice(0, 40).map(nodeLine).join("") + "</ul>";
      if (ch.length > 40) html += '<p class="muted">+' + (ch.length - 40) + " more inside — dive in to see all.</p>";
    }
    var xl = subtreeCrossLinks(id).filter(passTier);
    html += "<h3>Cross-corpus links from inside (" + xl.length + ")</h3>";
    if (xl.length) {
      html += '<ul class="worm-list">' + xl.slice(0, 30).map(function (l) {
        var inside = inSubtree(l.a, id) ? l.a : l.b;
        return '<li class="muted">' + esc(N[inside] ? N[inside].name : inside) + "</li>" + linkRow(l, inside);
      }).join("") + "</ul>";
    } else html += '<p class="muted">None at this tier.</p>';
    $("insp-body").innerHTML = html;
    bindInspector($("insp-body"));
  }

  function renderNodeInspector(id, highlightOnly) {
    var n = N[id];
    if (!n) return;
    $("insp-kicker").textContent = "L3 · DEEP NODE";
    $("insp-close").hidden = false;
    var cpBtn = $("insp-copy-link"); if (cpBtn) cpBtn.hidden = false;
    if (!highlightOnly) document.dispatchEvent(new CustomEvent("corpusweb:node", { detail: { id: id } }));
    var html = "<h2>" + esc(n.name) + "</h2>";
    html += '<div class="badge-row">' + badge(n.tier) + (n.nemo_promoted ? '<span class="badge PROMOTED">Approved</span>' : "") + '<span class="muted">' + esc(cname(n.corpus)) + " · " + esc(n.kind) + "</span></div>";
    if (n.note) html += "<p>" + esc(n.note) + "</p>";
    if (n.meaning) html += "<p>" + esc(n.meaning) + "</p>";
    if (n.desc) html += "<p>" + esc(n.desc) + "</p>";
    html += '<dl class="kv">';
    var safeCiteDet = sanitizeCitation(n.cite); if (safeCiteDet) html += "<dt>Citation</dt><dd>" + esc(safeCiteDet) + "</dd>";
    if (n.store_grade) html += "<dt>Store grade</dt><dd>" + esc(n.store_grade) + "</dd>";
    if (n.role) html += "<dt>Role</dt><dd>" + esc(n.role) + "</dd>";
    if (n.system) html += "<dt>System</dt><dd>" + esc(n.system) + "</dd>";
    if (n.medium) html += "<dt>Medium</dt><dd>" + esc(n.medium) + "</dd>";
    if (n.years) html += "<dt>Years</dt><dd>" + esc(n.years) + "</dd>";
    if (n.era) html += "<dt>Era</dt><dd>" + esc(n.era) + "</dd>";
    if (n.said_on) html += "<dt>Said on</dt><dd>" + esc(n.said_on) + "</dd>";
    if (n.target) html += "<dt>Target</dt><dd>" + esc(n.target) + "</dd>";
    if (n.published) html += "<dt>Published</dt><dd>" + esc(n.published) + "</dd>";
    if (n.account) html += "<dt>Account</dt><dd>" + esc(n.account) + "</dd>";
    if (n.phenomena) html += "<dt>Phenomena</dt><dd>" + esc(n.phenomena.map(function (p) { return p.replace(/-/g, " "); }).join(", ")) + "</dd>";
    if (n.weather_terms) html += "<dt>Weather terms</dt><dd>" + esc(n.weather_terms.join(", ")) + "</dd>";
    if (n.count != null) html += "<dt>Count</dt><dd>" + fmt(n.count) + "</dd>";
    if (n.verse_links) html += "<dt>Verse links</dt><dd>" + fmt(n.verse_links) + "</dd>";
    if (n.source_note) html += "<dt>Source note</dt><dd>" + esc(n.source_note) + "</dd>";
    html += "<dt>Path</dt><dd>" + chain(id).map(function (c) { return esc(N[c].name); }).join(" › ") + "</dd>";
    html += "</dl>";
    var u = safeUrl(n.url);
    html += '<div class="node-action-row">' +
      (u ? '<a class="btn-outline" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Public source ↗</a>' : "") +
      '<button type="button" class="btn-outline" data-trace-from="' + esc(id) + '">⇄ Trace path from here</button>' +
      '</div>';
    if (n.episode_ref && N[n.episode_ref]) html += '<p><button type="button" class="drill-btn" data-goto="' + esc(n.episode_ref) + '">Open this episode in its phenomenon cell</button></p>';
    var internal = LINKS.filter(function (l) { return l.scope === "internal" && (l.a === id || l.b === id); });
    html += "<h3>Internal neighbours (" + internal.length + ")</h3>";
    html += internal.length ? '<ul class="bridge-list">' + internal.map(function (l) { return nodeLine(l.a === id ? l.b : l.a); }).join("") + "</ul>" : '<p class="muted">No recorded internal links for this node.</p>';
    var cr = crossLinksFor(id);
    // include cross links on the same episode when viewed via place/weather copies
    if (n.episode_ref) cr = cr.concat(crossLinksFor(n.episode_ref));
    cr = cr.filter(passTier);
    html += "<h3>Cross-corpus wormholes (" + cr.length + ")</h3>";
    html += cr.length ? '<ul class="worm-list">' + cr.map(function (l) { return linkRow(l, (l.a === id || (n.episode_ref && l.a === n.episode_ref)) ? l.a : l.b); }).join("") + "</ul>" : '<p class="muted">No cross-corpus links touch this node at this tier.</p>';
    if (n.corpus === "silas") html += '<p class="callout">Silas keeps its own manuscript proof standard; a wormhole touching Silas never promotes anything inside Silas.</p>';
    $("insp-body").innerHTML = html;
    bindInspector($("insp-body"));
    if (window.__CORPUSWEB_DEPTH__ && window.__CORPUSWEB_DEPTH__.enhanceNodeInspector) {
      window.__CORPUSWEB_DEPTH__.enhanceNodeInspector(id, $("insp-body"));
    }
  }

  function inspectLinks(list, destName) {
    $("insp-kicker").textContent = "EXTERNAL TETHER PORTAL";
    $("insp-close").hidden = false;
    var html = "<h2>Links to " + esc(destName) + "</h2>";
    html += '<ul class="worm-list">' + list.map(function (x) {
      return '<li class="muted">From: ' + esc(N[x.inside] ? N[x.inside].name : x.inside) + "</li>" + linkRow(x.link, x.inside);
    }).join("") + "</ul>";
    $("insp-body").innerHTML = html;
    bindInspector($("insp-body"));
  }

  // ------------------------------------------------------------ growth pulse (public-safe "What changed")
  function cleanPulseLabel(raw) {
    var s = String(raw || "")
      .replace(/^Claim:\s*/i, "")
      .replace(/^bridge:/i, "")
      .replace(/\bweb_candidates\b/gi, "examination queue")
      .replace(/\bnemo\b/gi, "editorial review")
      .replace(/\bverdict\.json\b/gi, "review record")
      .replace(/(?:\/(?:home|Users)\/[^\s·,;)]+|\b[a-z0-9_.-]+\.(?:db|sqlite3?|jsonl)\b)/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    if (s.length > 130) {
      var cut = s.slice(0, 127).replace(/\s+\S*$/, "").replace(/[,;:\-—]+$/, "");
      s = (cut || s.slice(0, 127)) + "…";
    }
    return s;
  }

  function humanizeMutation(m) {
    var id = String(m.id || "");
    var rawLbl = String(m.label || m.id || "");
    var delta = (typeof m.to === "number" && typeof m.from === "number") ? (m.to - m.from) : null;
    if (/web_candidates/i.test(id) || /web_candidates/i.test(rawLbl)) {
      if (delta != null && delta > 0) return fmt(delta) + " new lead" + (delta === 1 ? "" : "s") + " added to the examination queue";
      if (delta != null && delta < 0) return fmt(Math.abs(delta)) + " lead" + (Math.abs(delta) === 1 ? "" : "s") + " cleared from the queue";
      return "Examination queue updated";
    }
    if (/scout_facts/i.test(id) || /scout_facts/i.test(rawLbl)) {
      if (delta != null && delta > 0) return fmt(delta) + " fact" + (delta === 1 ? "" : "s") + " graded";
      return "Graded facts updated";
    }
    if (m.kind === "cross-link" || /bridge|cross-corpus/i.test(id + " " + rawLbl)) {
      var clean = cleanPulseLabel(rawLbl);
      if (/^cross-corpus collision$/i.test(clean)) return "New cross-corpus link mapped";
      return "Cross-corpus link updated: " + clean;
    }
    var safeLbl = cleanPulseLabel(rawLbl);
    if (delta != null && delta !== 0) {
      return safeLbl + " (" + (delta > 0 ? "+" : "") + fmt(delta) + ")";
    }
    return safeLbl || "Archive record refreshed";
  }

  function renderGrowth() {
    var g = D.growth || {};
    var d = g.delta || {};
    var c = D.counters || {};
    var muts = g.recent_mutations || [];
    var newLeadsDelta = 0;
    muts.forEach(function (m) {
      if (/web_candidates/i.test(String(m.id || m.label || "")) && typeof m.to === "number" && typeof m.from === "number") {
        newLeadsDelta += Math.max(0, m.to - m.from);
      }
    });
    var gradedCount = d.nemo_promotions || 0;
    var sweepLinksCount = d.new_bridges || 0;
    var curatedBridgesTotal = (typeof c.cross_corpus_bridges === "number") ? c.cross_corpus_bridges : ((D.bridges || []).length);
    var subjectsCount = d.new_sub_nodes || 0;
    var removedCount = d.removed || 0;

    var parts = [];
    if (newLeadsDelta > 0) parts.push(fmt(newLeadsDelta) + " new lead" + (newLeadsDelta === 1 ? "" : "s") + " found");
    if (sweepLinksCount > 0) parts.push(fmt(sweepLinksCount) + " sweep link" + (sweepLinksCount === 1 ? "" : "s") + " added");
    if (gradedCount > 0) parts.push(fmt(gradedCount) + " item" + (gradedCount === 1 ? "" : "s") + " graded");
    if (subjectsCount > 0) parts.push(fmt(subjectsCount) + " subject" + (subjectsCount === 1 ? "" : "s") + " mapped");
    if (!parts.length) parts.push("No structural changes in latest sweep");
    parts.push(fmt(removedCount) + " removed");

    $("growth-summary").textContent = parts.join(" · ");

    var pulseTime = g.last_pulse_et || D.generated_at_et || "the latest snapshot";
    var humanSummary = "In the " + pulseTime + " sweep: " +
      (subjectsCount ? fmt(subjectsCount) + " new subject" + (subjectsCount === 1 ? "" : "s") + " mapped, " : "") +
      (sweepLinksCount ? fmt(sweepLinksCount) + " cross-corpus link" + (sweepLinksCount === 1 ? "" : "s") + " added, " : "") +
      (gradedCount ? fmt(gradedCount) + " item" + (gradedCount === 1 ? "" : "s") + " newly graded, " : "") +
      (newLeadsDelta ? fmt(newLeadsDelta) + " lead" + (newLeadsDelta === 1 ? "" : "s") + " queued, " : "") +
      fmt(removedCount) + " removed. The main map currently holds " + fmt(curatedBridgesTotal) + " curated cross-corpus bridges.";

    var html = '<p class="growth-headline">' + esc(parts.join(" · ")) + '</p>' +
      '<p class="growth-human-summary">' + esc(humanSummary) + '</p>' +
      '<dl class="kv">' +
      "<dt>Data as of</dt><dd>" + esc(g.last_pulse_et || D.generated_at_et || "—") + "</dd>" +
      "<dt>Next scheduled update</dt><dd>" + esc(g.next_scheduled_et || "Every 30 minutes") + "</dd>" +
      "<dt>Curated cross-corpus bridges</dt><dd>" + fmt(curatedBridgesTotal) + "</dd>" +
      "<dt>New links in latest sweep</dt><dd>" + fmt(sweepLinksCount) + "</dd>" +
      "<dt>New subjects mapped</dt><dd>" + fmt(subjectsCount) + "</dd>" +
      "<dt>Items newly graded</dt><dd>" + fmt(gradedCount) + "</dd>" +
      "<dt>New leads queued</dt><dd>" + fmt(newLeadsDelta) + "</dd>" +
      "<dt>Removed</dt><dd>" + fmt(removedCount) + "</dd>" +
      "</dl>";

    if (muts.length) {
      html += '<details class="cw-operator-details"><summary class="cw-operator-toggle">Operator detail (' + muts.length + ' sweep record' + (muts.length === 1 ? "" : "s") + ')</summary><ol class="growth-log">' +
        muts.map(function (m) {
          return "<li>" + esc(humanizeMutation(m)) + "</li>";
        }).join("") +
        "</ol></details>";
    }
    $("growth-body").innerHTML = html;
    var dot = document.querySelector(".growth-dot");
    if (dot) dot.classList.remove("active");
  }

  // ------------------------------------------------------------ init
  function boot(data) {
    D = data;
    if (!D.fractal) return;
    N = {}; KIDS = {};
    D.fractal.nodes.forEach(function (n) { N[n.id] = n; });
    D.fractal.nodes.forEach(function (n) { if (n.children) KIDS[n.id] = n.children.slice(); });
    // ensure children from parent pointers too
    D.fractal.nodes.forEach(function (n) {
      if (n.parent && N[n.parent]) {
        KIDS[n.parent] = KIDS[n.parent] || [];
        if (KIDS[n.parent].indexOf(n.id) === -1) KIDS[n.parent].push(n.id);
      }
    });
    LINKS = D.fractal.links || [];
    (D.landmasses || []).forEach(function (l) { CORPUS[l.id] = l; });
    F.tier = (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.tier()) || "ALL";
    renderGrowth();

    var q = new URLSearchParams(window.location.search);
    var dive = q.get("dive");
    if (dive) {
      var parts = dive.split("/").filter(function (p) { return N[p]; });
      if (parts.length) F.path = chain(parts[parts.length - 1]);
    }
    var node = q.get("node");
    if (node && N[node]) {
      if (kids(node).length) F.path = chain(node);
      else { F.path = N[node].parent ? chain(N[node].parent) : chain(node); F.focus = node; }
    }
    render();
  }

  document.addEventListener("corpusweb:snapshot", function (e) { boot(e.detail); wireCamera(); });
  document.addEventListener("corpusweb:dive", function (e) { if (e.detail && N[e.detail.id]) diveInto(e.detail.id); });
  document.addEventListener("corpusweb:tier", function (e) {
    F.tier = e.detail.tier;
    if (F.path.length) render(); else setTimeout(renderUniverseInspector, 0);
  });
  document.addEventListener("click", function (e) {
    // L0 landmass selection happens in map.js; add Dive-in afterwards
    if (!F.path.length) setTimeout(renderUniverseInspector, 0);
  });

  function wireControls() {
    var dive = $("btn-dive");
    if (dive) dive.addEventListener("click", function () {
      if (F.highlight && kids(F.highlight).length) { diveInto(F.highlight); return; }
      if (F.focus) return;
      if (F.path.length) {
        var c = kids(current()).find(function (k) { return kids(k).length; });
        if (c) diveInto(c);
        return;
      }
      var sel = window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.selected();
      diveInto(sel && sel.type === "land" ? sel.id : "silas");
    });
    var up = $("btn-up"); if (up) up.addEventListener("click", goUp);
    var un = $("btn-universe"); if (un) un.addEventListener("click", goUniverse);
    var gt = $("growth-toggle");
    if (gt) gt.addEventListener("click", function () {
      var body = $("growth-body");
      var open = body.hidden;
      body.hidden = !open;
      gt.setAttribute("aria-expanded", open ? "true" : "false");
    });
    /* Escape stack is unified in explorer.js */
  }
  wireControls();
  if (window.__CORPUSWEB_MAP__ && window.__CORPUSWEB_MAP__.data) boot(window.__CORPUSWEB_MAP__.data);

  window.__CORPUSWEB_FRACTAL__ = {
    state: function () { return { path: F.path.slice(), focus: F.focus, tier: F.tier }; },
    dive: diveInto,
    teleport: teleport,
    up: goUp,
    universe: goUniverse,
    nodes: function () { return N; },
    links: function () { return LINKS; },
    counts: function () { return D && D.fractal ? D.fractal.counts : null; },
    kids: function (id) { return kids(id); },
    zoomIn: zoomIn,
    zoomOut: zoomOut,
    resetCamera: resetCamera,
    getZoom: function () { return Math.round(CAM.k * 100); }
  };
})();
