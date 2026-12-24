/* Corpus Web — Pass 6: Interactive 3D Research Workbench Engine
   Zero-dependency Retina Canvas 3D renderer for:
   1. 3D Double-Helix DNA (generous rung spacing, vertical axis pan/scrubber,
      true focusRung() camera flight with spin-pause, synchronized filter dimming)
   2. 3D Living Cell & 2-Hop Tissue Network (1-hop Fresnel membrane + Fibonacci
      ports, and 2-hop multi-cell tissue graph with clickable 1-hop/2-hop cells).
   Zero fabricated data. */
(function () {
  "use strict";

  var TIER_COLORS = {
    DOCUMENTED: "#f2c14e",
    ATTESTED: "#5ab0ff",
    ASSERTED: "#c39bff",
    CANDIDATE: "#8d99b8",
    NEGATIVE: "#e06c75"
  };
  var TIER_PLAIN = {
    DOCUMENTED: "Verified",
    ATTESTED: "Cited",
    ASSERTED: "Claimed",
    CANDIDATE: "New Lead",
    SOVEREIGN: "Core Anchor",
    CORPUS_FACT: "Fact",
    PROMOTED: "Approved",
    NEGATIVE: "Counter-case"
  };
  function plainTier(t) {
    var k = String(t || "CANDIDATE").toUpperCase().replace(/\s*—\s*UNGRADED/i, "").trim();
    return TIER_PLAIN[k] || k;
  }


  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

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

  function truncate(s, max) {
    s = String(s == null ? "" : s).trim();
    return s.length > max ? s.slice(0, max - 1) + "\u2026" : s;
  }

  function hexToRgb(hex) {
    var h = String(hex || "#8fa2c9").replace("#", "").trim();
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (isNaN(n)) return [143, 162, 201];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgba(hex, a) {
    var c = hexToRgb(hex);
    return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + clamp(a, 0, 1).toFixed(3) + ")";
  }

  function lighten(hex, amt) {
    var c = hexToRgb(hex);
    var r = Math.min(255, Math.round(c[0] + (255 - c[0]) * amt));
    var g = Math.min(255, Math.round(c[1] + (255 - c[1]) * amt));
    var b = Math.min(255, Math.round(c[2] + (255 - c[2]) * amt));
    return "rgb(" + r + "," + g + "," + b + ")";
  }

  function darken(hex, amt) {
    var c = hexToRgb(hex);
    var r = Math.max(0, Math.round(c[0] * (1 - amt)));
    var g = Math.max(0, Math.round(c[1] * (1 - amt)));
    var b = Math.max(0, Math.round(c[2] * (1 - amt)));
    return "rgb(" + r + "," + g + "," + b + ")";
  }

  function angleDiff(from, to) {
    var d = (to - from) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawLitSphere(ctx, sx, sy, r, color, alpha, isHot) {
    if (r < 1.1 || alpha <= 0.02) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);

    if (isHot || r > 5) {
      var glowR = r * (isHot ? 2.8 : 1.9);
      var glow = ctx.createRadialGradient(sx, sy, r * 0.25, sx, sy, glowR);
      glow.addColorStop(0, rgba(color, isHot ? 0.55 : 0.22));
      glow.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    var grad = ctx.createRadialGradient(
      sx - r * 0.34, sy - r * 0.34, r * 0.08,
      sx, sy, r
    );
    grad.addColorStop(0, lighten(color, 0.72));
    grad.addColorStop(0.38, color);
    grad.addColorStop(1, darken(color, 0.62));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();

    if (isHot) {
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(sx, sy, r + 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function distPointToSeg(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(px - x1, py - y1);
    var t = clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function boxesOverlap(a, b) {
    return !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
  }

  // ---------------------------------------------------------------------
  // Shared 3D Stage Controller (orbit, momentum, zoom, camera flight, pan)
  // ---------------------------------------------------------------------
  function createStage3D(container, opts) {
    var cfg = opts || {};
    var defaultCam = {
      yaw: cfg.yaw != null ? cfg.yaw : 0.38,
      pitch: cfg.pitch != null ? cfg.pitch : 0.14,
      distance: cfg.distance != null ? cfg.distance : 660,
      targetY: cfg.targetY != null ? cfg.targetY : 0
    };
    var minDist = cfg.minDist || 280;
    var maxDist = cfg.maxDist || 1650;
    var minTargetY = cfg.minTargetY != null ? cfg.minTargetY : -2000;
    var maxTargetY = cfg.maxTargetY != null ? cfg.maxTargetY : 2000;
    var fov = cfg.fov || 640;

    var cam = {
      yaw: defaultCam.yaw,
      pitch: defaultCam.pitch,
      distance: defaultCam.distance,
      targetDistance: defaultCam.distance,
      targetY: defaultCam.targetY,
      goalTargetY: defaultCam.targetY,
      goalYaw: null,
      goalPitch: null,
      flying: false,
      velYaw: 0,
      velPitch: 0,
      autoSpin: cfg.autoSpin === true
    };

    var axisHtml = cfg.axisScrubber ? (
      '<div class="h3d-axis-rail" role="group" aria-label="Scroll along 3D helix axis">' +
        '<button type="button" class="h3d-axis-btn" data-h3d-axis="up" title="Pan up along helix (or Shift+Scroll)" aria-label="Pan up along helix">&#9650;</button>' +
        '<div class="h3d-axis-track-wrap">' +
          '<input type="range" class="h3d-axis-range" min="' + Math.round(minTargetY) + '" max="' + Math.round(maxTargetY) + '" value="' + Math.round(defaultCam.targetY) + '" step="1" aria-label="Helix vertical scroll position">' +
        '</div>' +
        '<button type="button" class="h3d-axis-btn" data-h3d-axis="down" title="Pan down along helix (or Shift+Scroll)" aria-label="Pan down along helix">&#9660;</button>' +
        '<span class="h3d-axis-readout" data-h3d-readout>' + (cfg.axisReadout || "") + '</span>' +
      '</div>'
    ) : "";

    container.innerHTML =
      '<div class="helix3d-viewport' + (cfg.axisScrubber ? " has-axis-rail" : "") + '">' +
        '<canvas class="helix3d-canvas" aria-label="' + (cfg.ariaLabel || "Interactive 3D model") + '"></canvas>' +
        (cfg.legendHtml ? '<div class="helix3d-legend">' + cfg.legendHtml + '</div>' : '') +
        '<div class="helix3d-hud" role="toolbar" aria-label="3D camera controls">' +
          '<button type="button" class="h3d-btn h3d-spin' + (cam.autoSpin ? " active" : "") + '" data-h3d="spin" aria-pressed="' + (cam.autoSpin ? "true" : "false") + '" title="Pause or resume gentle 3D rotation">' + (cam.autoSpin ? "\u23f8 Spin" : "\u25b6 Spin") + '</button>' +
          '<button type="button" class="h3d-btn" data-h3d="zoom-out" aria-label="Zoom out" title="Zoom out">\u2212</button>' +
          '<button type="button" class="h3d-btn" data-h3d="zoom-in" aria-label="Zoom in" title="Zoom in">+</button>' +
          '<button type="button" class="h3d-btn" data-h3d="reset" title="Reset 3D camera angle">Reset 3D</button>' +
          '<span class="h3d-sep" aria-hidden="true"></span>' +
          '<div class="h3d-dim-toggle" role="group" aria-label="Switch between 3D and 2D view">' +
            '<button type="button" class="h3d-dim-btn active" data-h3d-dim="3d" aria-pressed="true">3D</button>' +
            '<button type="button" class="h3d-dim-btn" data-h3d-dim="2d" aria-pressed="false">2D</button>' +
          '</div>' +
        '</div>' +
        axisHtml +
        '<div class="helix3d-hint">' + (cfg.hintText || "Drag to orbit · Scroll/Pinch to zoom · Click any item") + '</div>' +
        '<div class="helix3d-tooltip" hidden></div>' +
      '</div>';

    var viewport = container.querySelector(".helix3d-viewport");
    var canvas = container.querySelector(".helix3d-canvas");
    var tooltip = container.querySelector(".helix3d-tooltip");
    var spinBtn = container.querySelector('[data-h3d="spin"]');
    var axisRange = container.querySelector(".h3d-axis-range");
    var axisReadout = container.querySelector("[data-h3d-readout]");
    var ctx = canvas.getContext("2d");

    var W = 760;
    var H = 560;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var destroyed = false;
    var rafId = null;
    var frameTime = 0;

    // Subtle deterministic background stars
    var stars = [];
    for (var s = 0; s < 56; s++) {
      var seed = (s * 2654435761) >>> 0;
      stars.push({
        x: ((seed & 1023) / 1023),
        y: (((seed >> 10) & 1023) / 1023),
        r: 0.6 + ((seed >> 20) & 3) * 0.32,
        a: 0.10 + ((seed >> 22) & 7) * 0.04,
        phase: (s * 0.71) % (Math.PI * 2)
      });
    }

    var hitTargets = [];
    var hoverTarget = null;
    var pointerX = -9999;
    var pointerY = -9999;

    function resize() {
      if (destroyed) return;
      var rect = viewport.getBoundingClientRect();
      W = Math.max(300, Math.round(rect.width || 760));
      H = Math.max(400, Math.round(rect.height || 560));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    var ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(function () { resize(); });
      ro.observe(viewport);
    }
    window.addEventListener("resize", resize);
    resize();

    function project(x, y, z) {
      var cy = Math.cos(cam.yaw);
      var sy = Math.sin(cam.yaw);
      var cp = Math.cos(cam.pitch);
      var sp = Math.sin(cam.pitch);

      var ty = y - cam.targetY;
      var x1 = x * cy - z * sy;
      var z1 = x * sy + z * cy;
      var y2 = ty * cp - z1 * sp;
      var z2 = ty * sp + z1 * cp;

      var dz = z2 + cam.distance;
      if (dz < 45) return null;
      var scale = fov / dz;
      return {
        sx: W * 0.5 + x1 * scale,
        sy: H * 0.5 + y2 * scale,
        scale: scale,
        depth: z2,
        dz: dz
      };
    }

    function depthAlpha(depth, radiusRef) {
      var rr = radiusRef || 180;
      var norm = clamp((rr - depth) / (rr * 2.1), 0, 1);
      return 0.24 + norm * 0.76;
    }

    function updateSpinButton() {
      if (!spinBtn) return;
      spinBtn.classList.toggle("active", cam.autoSpin);
      spinBtn.setAttribute("aria-pressed", cam.autoSpin ? "true" : "false");
      spinBtn.textContent = cam.autoSpin ? "\u23f8 Spin" : "\u25b6 Spin";
    }

    function syncAxisRange() {
      if (axisRange) {
        axisRange.value = String(Math.round(clamp(cam.goalTargetY, minTargetY, maxTargetY)));
      }
    }

    function setAutoSpin(val) {
      cam.autoSpin = !!val;
      updateSpinButton();
    }

    function flyTo(goal) {
      if (!goal) return;
      if (goal.pauseSpin !== false) setAutoSpin(false);
      if (goal.yaw != null) cam.goalYaw = goal.yaw;
      if (goal.pitch != null) cam.goalPitch = clamp(goal.pitch, -1.18, 1.18);
      if (goal.distance != null) cam.targetDistance = clamp(goal.distance, minDist, maxDist);
      if (goal.targetY != null) {
        cam.goalTargetY = clamp(goal.targetY, minTargetY, maxTargetY);
        syncAxisRange();
      }
      cam.velYaw = 0;
      cam.velPitch = 0;
      cam.flying = true;
    }

    var dragging = false;
    var activePointerId = null;
    var lastX = 0;
    var lastY = 0;
    var downX = 0;
    var downY = 0;
    var downTime = 0;
    var moved = false;

    function findHit(x, y) {
      for (var i = 0; i < hitTargets.length; i++) {
        var h = hitTargets[i];
        if (h.kind === "sphere") {
          if (Math.hypot(x - h.sx, y - h.sy) <= h.r + 7) return h;
        } else if (h.kind === "segment") {
          if (distPointToSeg(x, y, h.x1, h.y1, h.x2, h.y2) <= (h.tol || 11)) return h;
        }
      }
      return null;
    }

    function updateTooltip(target, x, y) {
      if (!tooltip) return;
      if (!target || !target.tooltipHtml) {
        tooltip.hidden = true;
        return;
      }
      tooltip.innerHTML = target.tooltipHtml;
      tooltip.hidden = false;
      var tw = tooltip.offsetWidth || 210;
      var th = tooltip.offsetHeight || 54;
      var left = clamp(x + 14, 10, Math.max(10, W - tw - 12));
      var top = y - th - 12;
      if (top < 46) top = y + 16;
      tooltip.style.left = left + "px";
      tooltip.style.top = clamp(top, 10, Math.max(10, H - th - 10)) + "px";
    }

    function onPointerDown(e) {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (activePointerId !== null) return;
      activePointerId = e.pointerId;
      dragging = true;
      moved = false;
      cam.flying = false;
      cam.goalYaw = null;
      cam.goalPitch = null;
      lastX = downX = e.clientX;
      lastY = downY = e.clientY;
      downTime = performance.now();
      cam.velYaw = 0;
      cam.velPitch = 0;
      viewport.classList.add("is-dragging");
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    }

    function onPointerMove(e) {
      var rect = canvas.getBoundingClientRect();
      pointerX = e.clientX - rect.left;
      pointerY = e.clientY - rect.top;

      if (dragging && e.pointerId === activePointerId) {
        var dx = e.clientX - lastX;
        var dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) moved = true;
        if (e.shiftKey && cfg.axisScrubber) {
          cam.goalTargetY = clamp(cam.goalTargetY - dy * 1.4, minTargetY, maxTargetY);
          syncAxisRange();
        } else {
          cam.yaw += dx * 0.0085;
          cam.pitch = clamp(cam.pitch + dy * 0.0068, -1.22, 1.22);
          cam.velYaw = dx * 0.0042;
          cam.velPitch = dy * 0.0032;
        }
        tooltip.hidden = true;
        return;
      }

      var hit = findHit(pointerX, pointerY);
      hoverTarget = hit;
      canvas.style.cursor = hit ? "pointer" : "grab";
      updateTooltip(hit, pointerX, pointerY);
    }

    function onPointerUp(e) {
      if (e.pointerId !== activePointerId) return;
      dragging = false;
      activePointerId = null;
      viewport.classList.remove("is-dragging");
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

      if (!moved && performance.now() - downTime < 450) {
        var rect = canvas.getBoundingClientRect();
        var hit = findHit(e.clientX - rect.left, e.clientY - rect.top);
        if (hit && cfg.onSelect) {
          cfg.onSelect(hit);
        }
      }
    }

    function onPointerLeave() {
      if (!dragging) {
        hoverTarget = null;
        canvas.style.cursor = "grab";
        if (tooltip) tooltip.hidden = true;
      }
    }

    function onWheel(e) {
      if (cfg.axisScrubber && e.shiftKey) {
        e.preventDefault();
        cam.flying = false;
        cam.goalTargetY = clamp(cam.goalTargetY + e.deltaY * 0.85, minTargetY, maxTargetY);
        syncAxisRange();
        return;
      }
      if (e.ctrlKey || e.metaKey || cfg.directWheelZoom !== false) {
        e.preventDefault();
        var factor = e.deltaY > 0 ? 1.08 : 0.925;
        cam.targetDistance = clamp(cam.targetDistance * factor, minDist, maxDist);
      }
    }

    var pinchDist = 0;
    function onTouchStart(e) {
      if (e.touches.length === 2) {
        dragging = false;
        activePointerId = null;
        cam.flying = false;
        pinchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    }
    function onTouchMove(e) {
      if (e.touches.length === 2 && pinchDist > 0) {
        e.preventDefault();
        var d = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        var ratio = pinchDist / Math.max(10, d);
        cam.targetDistance = clamp(cam.targetDistance * ratio, minDist, maxDist);
        pinchDist = d;
      }
    }
    function onTouchEnd(e) {
      if (e.touches.length < 2) pinchDist = 0;
    }

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("touchstart", onTouchStart, { passive: true });
    canvas.addEventListener("touchmove", onTouchMove, { passive: false });
    canvas.addEventListener("touchend", onTouchEnd, { passive: true });

    // HUD controls
    viewport.querySelectorAll("[data-h3d]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var act = btn.getAttribute("data-h3d");
        if (act === "spin") {
          setAutoSpin(!cam.autoSpin);
          if (cam.autoSpin) cam.flying = false;
        } else if (act === "zoom-in") {
          cam.targetDistance = clamp(cam.targetDistance * 0.82, minDist, maxDist);
        } else if (act === "zoom-out") {
          cam.targetDistance = clamp(cam.targetDistance * 1.22, minDist, maxDist);
        } else if (act === "reset") {
          flyTo({
            yaw: defaultCam.yaw,
            pitch: defaultCam.pitch,
            distance: defaultCam.distance,
            targetY: defaultCam.targetY,
            pauseSpin: false
          });
          setAutoSpin(true);
        }
      });
    });

    viewport.querySelectorAll("[data-h3d-dim]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (btn.getAttribute("data-h3d-dim") === "2d" && cfg.onSwitch2D) {
          cfg.onSwitch2D();
        }
      });
    });

    if (axisRange) {
      axisRange.addEventListener("input", function () {
        cam.flying = false;
        cam.goalTargetY = clamp(Number(axisRange.value), minTargetY, maxTargetY);
      });
    }
    viewport.querySelectorAll("[data-h3d-axis]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var dir = btn.getAttribute("data-h3d-axis") === "up" ? -1 : 1;
        cam.flying = false;
        cam.goalTargetY = clamp(cam.goalTargetY + dir * (cfg.axisStep || 110), minTargetY, maxTargetY);
        syncAxisRange();
      });
    });

    function drawBackground() {
      ctx.clearRect(0, 0, W, H);
      var bg = ctx.createRadialGradient(W * 0.5, H * 0.45, 30, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
      bg.addColorStop(0, "rgba(22, 34, 68, 0.94)");
      bg.addColorStop(0.55, "rgba(10, 16, 36, 0.96)");
      bg.addColorStop(1, "rgba(5, 8, 20, 0.99)");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      for (var i = 0; i < stars.length; i++) {
        var st = stars[i];
        var tw = 0.65 + 0.35 * Math.sin(frameTime * 0.0011 + st.phase);
        ctx.fillStyle = "rgba(215, 228, 255, " + (st.a * tw).toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(st.x * W, st.y * H, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function tick(ts) {
      if (destroyed) return;
      frameTime = ts || performance.now();

      if (!dragging) {
        if (cam.flying) {
          var done = true;
          if (cam.goalYaw != null) {
            var dyaw = angleDiff(cam.yaw, cam.goalYaw);
            cam.yaw += dyaw * 0.14;
            if (Math.abs(dyaw) > 0.004) done = false;
            else { cam.yaw = cam.goalYaw; cam.goalYaw = null; }
          }
          if (cam.goalPitch != null) {
            var dpitch = cam.goalPitch - cam.pitch;
            cam.pitch += dpitch * 0.14;
            if (Math.abs(dpitch) > 0.004) done = false;
            else { cam.pitch = cam.goalPitch; cam.goalPitch = null; }
          }
          if (Math.abs(cam.goalTargetY - cam.targetY) > 0.8) done = false;
          if (Math.abs(cam.targetDistance - cam.distance) > 1.2) done = false;
          if (done) cam.flying = false;
        } else {
          if (cam.autoSpin) {
            cam.yaw += 0.0032;
          }
          cam.yaw += cam.velYaw;
          cam.pitch = clamp(cam.pitch + cam.velPitch, -1.22, 1.22);
          cam.velYaw *= 0.91;
          cam.velPitch *= 0.91;
          if (Math.abs(cam.velYaw) < 0.00008) cam.velYaw = 0;
          if (Math.abs(cam.velPitch) < 0.00008) cam.velPitch = 0;
        }
      }

      cam.distance += (cam.targetDistance - cam.distance) * 0.14;
      cam.targetY += (cam.goalTargetY - cam.targetY) * 0.14;

      drawBackground();
      hitTargets = [];

      if (cfg.renderFrame) {
        cfg.renderFrame({
          ctx: ctx,
          W: W,
          H: H,
          cam: cam,
          time: frameTime,
          project: project,
          depthAlpha: depthAlpha,
          hoverTarget: hoverTarget,
          pushHit: function (h) { hitTargets.push(h); }
        });
      }

      hitTargets.sort(function (a, b) { return a.depth - b.depth; });
      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);

    return {
      cam: cam,
      flyTo: flyTo,
      setAutoSpin: setAutoSpin,
      setGoalTargetY: function (y) {
        cam.goalTargetY = clamp(y, minTargetY, maxTargetY);
        syncAxisRange();
      },
      setAxisReadout: function (text) {
        if (axisReadout) axisReadout.textContent = text;
      },
      destroy: function () {
        destroyed = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (ro) ro.disconnect();
        window.removeEventListener("resize", resize);
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", onPointerUp);
        canvas.removeEventListener("pointercancel", onPointerUp);
        canvas.removeEventListener("pointerleave", onPointerLeave);
        canvas.removeEventListener("wheel", onWheel);
        canvas.removeEventListener("touchstart", onTouchStart);
        canvas.removeEventListener("touchmove", onTouchMove);
        canvas.removeEventListener("touchend", onTouchEnd);
      }
    };
  }

  // =====================================================================
  // 1. 3D DOUBLE-HELIX DNA WORKBENCH
  // =====================================================================
  function mountHelix3D(container, opts) {
    var rungs = opts.rungs || [];
    var activeRungId = opts.activeRungId || null;
    var visibleRungIds = opts.visibleRungIds || null; // Set-like map { id: true } or null
    var corpusColor = opts.corpusColor || function () { return "#c2cae0"; };
    var corpusName = opts.corpusName || function (c) { return c; };

    if (!rungs.length) {
      container.innerHTML = '<div class="helix-empty">No rungs match the active filter in this strand.</div>';
      return {
        setActiveRung: function () {},
        focusRung: function () {},
        setVisibleRungIds: function () {},
        destroy: function () {}
      };
    }

    // Generous, readable vertical spacing — never squash tall strands
    var N = rungs.length;
    var R = 136;
    var dy = N <= 8 ? 54 : 46;
    var dTheta = 0.48; // ~27.5 deg per base pair
    var totalH = Math.max(0, (N - 1) * dy);
    var y0 = -totalH * 0.5;
    var needsPan = totalH > 380;

    var initDist = N <= 8 ? clamp(totalH + 340, 500, 660) : 600;

    var rungPts = rungs.map(function (r, idx) {
      var theta = idx * dTheta - (N - 1) * dTheta * 0.5;
      var y = y0 + idx * dy;
      var ax = R * Math.cos(theta);
      var az = R * Math.sin(theta);
      var ex = R * Math.cos(theta + Math.PI);
      var ez = R * Math.sin(theta + Math.PI);
      return {
        rung: r,
        idx: idx,
        theta: theta,
        y: y,
        a: { x: ax, y: y, z: az },
        e: { x: ex, y: y, z: ez }
      };
    });

    var backboneSegs = [];
    var subs = 6;
    for (var i = 0; i < rungPts.length - 1; i++) {
      var p0 = rungPts[i];
      var p1 = rungPts[i + 1];
      for (var k = 0; k < subs; k++) {
        var t0 = k / subs;
        var t1 = (k + 1) / subs;
        var th0 = p0.theta + (p1.theta - p0.theta) * t0;
        var th1 = p0.theta + (p1.theta - p0.theta) * t1;
        var yy0 = p0.y + (p1.y - p0.y) * t0;
        var yy1 = p0.y + (p1.y - p0.y) * t1;
        backboneSegs.push({
          rail: "anchor",
          color: "#f2c14e",
          spec: "#fff7dc",
          x0: R * Math.cos(th0), y0: yy0, z0: R * Math.sin(th0),
          x1: R * Math.cos(th1), y1: yy1, z1: R * Math.sin(th1)
        });
        backboneSegs.push({
          rail: "echo",
          color: "#4cc9f0",
          spec: "#d9f7ff",
          x0: R * Math.cos(th0 + Math.PI), y0: yy0, z0: R * Math.sin(th0 + Math.PI),
          x1: R * Math.cos(th1 + Math.PI), y1: yy1, z1: R * Math.sin(th1 + Math.PI)
        });
      }
    }

    var legendHtml =
      '<span class="h3d-leg-item"><i style="background:#f2c14e"></i>Anchor Rail <small>Silas · History · Science</small></span>' +
      '<span class="h3d-leg-item"><i style="background:#4cc9f0"></i>Echo Rail <small>Confessionals · Music · Sigil</small></span>';

    var initTargetY = 0;
    if (activeRungId) {
      for (var fi = 0; fi < rungPts.length; fi++) {
        if (rungPts[fi].rung.id === activeRungId) { initTargetY = rungPts[fi].y; break; }
      }
    } else if (needsPan && rungPts.length) {
      initTargetY = rungPts[Math.min(3, rungPts.length - 1)].y;
    }

    var stage = createStage3D(container, {
      yaw: 0.42,
      pitch: 0.10,
      distance: initDist,
      targetY: initTargetY,
      minDist: 290,
      maxDist: 1650,
      minTargetY: y0 - 40,
      maxTargetY: -y0 + 40,
      axisScrubber: needsPan,
      axisStep: dy * 3,
      axisReadout: "1 / " + N,
      autoSpin: !activeRungId,
      legendHtml: legendHtml,
      hintText: needsPan
        ? "Drag to orbit · Scroll to zoom · Right rail or Shift+Scroll to pan · Click any rung"
        : "Drag to orbit 3D helix · Scroll/Pinch to zoom · Click any rung to lock & inspect",
      ariaLabel: "Interactive 3D double-helix DNA research workbench",
      onSwitch2D: opts.onSwitch2D,
      onSelect: function (hit) {
        if (hit && hit.rungId && opts.onSelectRung) {
          focusRung(hit.rungId, { pauseSpin: true });
          opts.onSelectRung(hit.rungId);
        }
      },
      renderFrame: function (f) {
        var ctx = f.ctx;
        var drawList = [];
        var labelCandidates = [];
        var hovRungId = f.hoverTarget ? f.hoverTarget.rungId : null;

        // 1. Backbone segments
        for (var b = 0; b < backboneSegs.length; b++) {
          var seg = backboneSegs[b];
          var pa = f.project(seg.x0, seg.y0, seg.z0);
          var pb = f.project(seg.x1, seg.y1, seg.z1);
          if (!pa || !pb) continue;
          if ((pa.sy < -40 && pb.sy < -40) || (pa.sy > f.H + 40 && pb.sy > f.H + 40)) continue;
          var md = (pa.depth + pb.depth) * 0.5;
          var ms = (pa.scale + pb.scale) * 0.5;
          drawList.push({
            depth: md,
            draw: (function (pA, pB, s, depth, sc) {
              return function () {
                var a = f.depthAlpha(depth, R + 40);
                var w = Math.max(2.2, 6.0 * sc);
                ctx.save();
                ctx.lineCap = "round";
                ctx.strokeStyle = rgba(s.color, a * 0.22);
                ctx.lineWidth = w * 2.5;
                ctx.beginPath();
                ctx.moveTo(pA.sx, pA.sy);
                ctx.lineTo(pB.sx, pB.sy);
                ctx.stroke();

                ctx.strokeStyle = rgba(s.color, a * 0.90);
                ctx.lineWidth = w;
                ctx.beginPath();
                ctx.moveTo(pA.sx, pA.sy);
                ctx.lineTo(pB.sx, pB.sy);
                ctx.stroke();

                ctx.strokeStyle = rgba(s.spec, a * 0.45);
                ctx.lineWidth = Math.max(0.8, w * 0.30);
                ctx.beginPath();
                ctx.moveTo(pA.sx, pA.sy);
                ctx.lineTo(pB.sx, pB.sy);
                ctx.stroke();
                ctx.restore();
              };
            })(pa, pb, seg, md, ms)
          });
        }

        // 2. Base-pair rungs & nucleotide spheres
        for (var i = 0; i < rungPts.length; i++) {
          var rp = rungPts[i];
          var r = rp.rung;
          var pA = f.project(rp.a.x, rp.a.y, rp.a.z);
          var pE = f.project(rp.e.x, rp.e.y, rp.e.z);
          if (!pA || !pE) continue;
          if ((pA.sy < -50 && pE.sy < -50) || (pA.sy > f.H + 50 && pE.sy > f.H + 50)) continue;

          var isAct = r.id === activeRungId;
          var isHov = r.id === hovRungId;
          var isHot = isAct || isHov;
          var isDimmed = !!(visibleRungIds && !visibleRungIds[r.id] && !isHot);
          var dimMult = isDimmed ? 0.17 : 1;

          var tierCol = TIER_COLORS[r.tier] || "#8fa2c9";
          var colL = corpusColor(r.left.corpus);
          var colR = corpusColor(r.right.corpus);
          var midDepth = (pA.depth + pE.depth) * 0.5;
          var midScale = (pA.scale + pE.scale) * 0.5;
          var mx = (pA.sx + pE.sx) * 0.5;
          var my = (pA.sy + pE.sy) * 0.5;

          var tipHtml =
            '<div class="h3d-tip-kicker" style="color:' + tierCol + '">RUNG #' + (rp.idx + 1) + ' · ' + r.tier + (r.score != null ? " · " + r.score + "/100" : "") + '</div>' +
            '<div class="h3d-tip-title">' + truncate(r.left.label, 34) + ' \u21c4 ' + truncate(r.right.label, 34) + '</div>' +
            '<div class="h3d-tip-sub">' + corpusName(r.left.corpus) + ' \u2194 ' + corpusName(r.right.corpus) + ' · ' + (r.bondType || "BOND") + '</div>';

          f.pushHit({
            kind: "segment",
            x1: pA.sx, y1: pA.sy, x2: pE.sx, y2: pE.sy,
            tol: 13,
            depth: midDepth - (isHot ? 30 : 0),
            rungId: r.id,
            tooltipHtml: tipHtml
          });
          f.pushHit({
            kind: "sphere",
            sx: pA.sx, sy: pA.sy, r: Math.max(9, 10 * pA.scale),
            depth: pA.depth - (isHot ? 30 : 0),
            rungId: r.id,
            tooltipHtml: tipHtml
          });
          f.pushHit({
            kind: "sphere",
            sx: pE.sx, sy: pE.sy, r: Math.max(9, 10 * pE.scale),
            depth: pE.depth - (isHot ? 30 : 0),
            rungId: r.id,
            tooltipHtml: tipHtml
          });

          // Rung bar
          drawList.push({
            depth: midDepth + (isHot ? -4 : 0.5),
            draw: (function (pa0, pe0, mx0, my0, rung, tCol, depth, sc, hot, act, dMult, num) {
              return function () {
                var a = (hot ? 1 : f.depthAlpha(depth, R + 30)) * dMult;
                ctx.save();
                ctx.lineCap = "round";

                if (act) {
                  // Luminous focus halo beam around active rung
                  ctx.strokeStyle = rgba(tCol, 0.34);
                  ctx.lineWidth = Math.max(14, 18 * sc);
                  ctx.beginPath();
                  ctx.moveTo(pa0.sx, pa0.sy);
                  ctx.lineTo(pe0.sx, pe0.sy);
                  ctx.stroke();

                  // Pulsing target rings around both endpoints
                  var pulse = 0.5 + 0.5 * Math.sin(f.time * 0.005);
                  ctx.strokeStyle = rgba("#ffffff", 0.55 + pulse * 0.35);
                  ctx.lineWidth = 1.6;
                  ctx.beginPath();
                  ctx.arc(pa0.sx, pa0.sy, Math.max(14, 15 * pa0.scale) + pulse * 3, 0, Math.PI * 2);
                  ctx.stroke();
                  ctx.beginPath();
                  ctx.arc(pe0.sx, pe0.sy, Math.max(14, 15 * pe0.scale) + pulse * 3, 0, Math.PI * 2);
                  ctx.stroke();
                } else if (hot) {
                  ctx.strokeStyle = rgba(tCol, 0.32);
                  ctx.lineWidth = Math.max(10, 12 * sc);
                  ctx.beginPath();
                  ctx.moveTo(pa0.sx, pa0.sy);
                  ctx.lineTo(pe0.sx, pe0.sy);
                  ctx.stroke();
                }

                var isDashed = rung.tier === "CANDIDATE" || rung.isNegative;
                if (isDashed) ctx.setLineDash(rung.isNegative ? [5, 5] : [7, 5]);
                ctx.strokeStyle = rgba(tCol, hot ? 1 : a * 0.90);
                ctx.lineWidth = Math.max(1.8, (hot ? 4.4 : 2.7) * sc);
                ctx.beginPath();
                ctx.moveTo(pa0.sx, pa0.sy);
                ctx.lineTo(pe0.sx, pe0.sy);
                ctx.stroke();
                ctx.setLineDash([]);

                // Center hydrogen-bond bead or score/index pill
                if (hot || (!dMult || dMult > 0.5) && (rung.score != null || rung.isNegative) && sc > 0.58) {
                  var txt = rung.isNegative ? "0 ROWS" : (rung.score != null ? (act ? "#" + num + " · " + rung.score : String(rung.score)) : "#" + num);
                  ctx.font = (hot ? "700 11px" : "600 9.5px") + " Inter, system-ui, sans-serif";
                  var tw = ctx.measureText(txt).width;
                  var pw = tw + 12;
                  var ph = hot ? 20 : 16;
                  ctx.globalAlpha = hot ? 0.98 : a * 0.92;
                  drawRoundedRect(ctx, mx0 - pw * 0.5, my0 - ph * 0.5, pw, ph, ph * 0.5);
                  ctx.fillStyle = act ? "rgba(18, 28, 56, 0.96)" : "rgba(10, 16, 34, 0.90)";
                  ctx.fill();
                  ctx.strokeStyle = rgba(tCol, hot ? 0.98 : 0.72);
                  ctx.lineWidth = hot ? 1.5 : 1.0;
                  ctx.stroke();
                  ctx.fillStyle = "#fff7e0";
                  ctx.textAlign = "center";
                  ctx.textBaseline = "middle";
                  ctx.fillText(txt, mx0, my0 + 0.5);
                } else {
                  ctx.fillStyle = rgba(tCol, a * 0.92);
                  ctx.beginPath();
                  ctx.arc(mx0, my0, Math.max(2.0, 3.2 * sc), 0, Math.PI * 2);
                  ctx.fill();
                }
                ctx.restore();
              };
            })(pA, pE, mx, my, r, tierCol, midDepth, midScale, isHot, isAct, dimMult, rp.idx + 1)
          });

          // Anchor nucleotide sphere
          var rA = Math.max(4.8, (isHot ? 10.6 : 7.6) * pA.scale);
          drawList.push({
            depth: pA.depth - (isHot ? 5 : 0),
            draw: (function (pt, rad, col, hot, dMult) {
              return function () {
                drawLitSphere(ctx, pt.sx, pt.sy, rad, col, (hot ? 1 : f.depthAlpha(pt.depth, R + 30)) * dMult, hot);
              };
            })(pA, rA, colL, isHot, dimMult)
          });

          // Echo nucleotide sphere
          var rE = Math.max(4.8, (isHot ? 10.6 : 7.6) * pE.scale);
          drawList.push({
            depth: pE.depth - (isHot ? 5 : 0),
            draw: (function (pt, rad, col, hot, dMult) {
              return function () {
                drawLitSphere(ctx, pt.sx, pt.sy, rad, col, (hot ? 1 : f.depthAlpha(pt.depth, R + 30)) * dMult, hot);
              };
            })(pE, rE, colR, isHot, dimMult)
          });

          // Restrained label candidates: active & hovered always prioritized, then front-most visible rungs
          if (!isDimmed && (isHot || Math.abs(pA.depth) < R * 0.72)) {
            if (isHot || pA.depth < R * 0.35) {
              labelCandidates.push({
                priority: isAct ? 3 : (isHov ? 2 : 0),
                depth: pA.depth,
                sx: pA.sx, sy: pA.sy, rad: rA,
                onLeft: pA.sx <= pE.sx,
                text: cwShortLabel(r.left.label, isHot ? 30 : 20),
                color: colL,
                hot: isHot,
                act: isAct
              });
            }
            if (isHot || pE.depth < R * 0.35) {
              labelCandidates.push({
                priority: isAct ? 3 : (isHov ? 2 : 0),
                depth: pE.depth,
                sx: pE.sx, sy: pE.sy, rad: rE,
                onLeft: pE.sx < pA.sx,
                text: cwShortLabel(r.right.label, isHot ? 30 : 20),
                color: colR,
                hot: isHot,
                act: isAct
              });
            }
          }
        }

        // Draw back-to-front
        drawList.sort(function (a, b) { return b.depth - a.depth; });
        for (var d = 0; d < drawList.length; d++) drawList[d].draw();

        // Draw clean, non-overlapping labels (strictly capped for visual restraint)
        labelCandidates.sort(function (a, b) {
          if (b.priority !== a.priority) return b.priority - a.priority;
          return a.depth - b.depth;
        });
        var usedBoxes = [];
        var rightMargin = needsPan ? 56 : 10;
        var maxLabels = Math.min(10, Math.max(6, Math.floor(f.H / 58)));
        var drawn = 0;
        for (var lc = 0; lc < labelCandidates.length && drawn < maxLabels; lc++) {
          var lb = labelCandidates[lc];
          var fs = lb.hot ? 12 : 10.5;
          ctx.font = (lb.hot ? "700 " : "600 ") + fs + "px Inter, system-ui, sans-serif";
          var tw = ctx.measureText(lb.text).width;
          var pw = tw + 14;
          var ph = fs + 8;
          var gap = lb.rad + 8;
          var bx = lb.onLeft ? (lb.sx - gap - pw) : (lb.sx + gap);
          var by = lb.sy - ph * 0.5;
          bx = clamp(bx, 10, f.W - rightMargin - pw);
          if (by < 48 || by + ph > f.H - 36) continue;
          var box = { x: bx - 4, y: by - 3, w: pw + 8, h: ph + 6 };
          var clash = false;
          for (var u = 0; u < usedBoxes.length; u++) {
            if (boxesOverlap(box, usedBoxes[u])) { clash = true; break; }
          }
          if (clash && !lb.hot) continue;
          usedBoxes.push(box);
          drawn++;

          var a = lb.hot ? 0.99 : clamp(f.depthAlpha(lb.depth, R + 30) * 0.90, 0.38, 0.90);
          ctx.save();
          ctx.globalAlpha = a;
          drawRoundedRect(ctx, bx, by, pw, ph, 6);
          ctx.fillStyle = lb.act ? "rgba(20, 32, 64, 0.96)" : (lb.hot ? "rgba(16, 24, 48, 0.94)" : "rgba(9, 14, 29, 0.80)");
          ctx.fill();
          ctx.strokeStyle = rgba(lb.color, lb.hot ? 0.92 : 0.42);
          ctx.lineWidth = lb.act ? 1.6 : (lb.hot ? 1.3 : 0.9);
          ctx.stroke();
          ctx.fillStyle = lb.hot ? "#ffffff" : "#e5ecff";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(lb.text, bx + 7, by + ph * 0.5 + 0.5);
          ctx.restore();
        }
      }
    });

    function focusRung(ridOrIdx, focusOpts) {
      focusOpts = focusOpts || {};
      var target = null;
      if (typeof ridOrIdx === "number") {
        target = rungPts[clamp(ridOrIdx, 0, rungPts.length - 1)] || null;
      } else {
        for (var i = 0; i < rungPts.length; i++) {
          if (rungPts[i].rung.id === ridOrIdx) { target = rungPts[i]; break; }
        }
      }
      if (!target) return;
      activeRungId = target.rung.id;
      stage.setAxisReadout((target.idx + 1) + " / " + N);
      // Orient Anchor to the LEFT (-R) and Echo to the RIGHT (+R) with a slight 3D depth angle
      var goalYaw = Math.PI - target.theta + 0.14;
      var goalDist = clamp(stage.cam.targetDistance, 460, 620);
      stage.flyTo({
        yaw: goalYaw,
        pitch: 0.08,
        distance: goalDist,
        targetY: target.y,
        pauseSpin: focusOpts.pauseSpin !== false
      });
    }

    if (activeRungId) {
      focusRung(activeRungId, { pauseSpin: true });
    }

    return {
      setActiveRung: function (rid) { focusRung(rid, { pauseSpin: true }); },
      focusRung: focusRung,
      setVisibleRungIds: function (idMapOrNull) { visibleRungIds = idMapOrNull || null; },
      destroy: function () { stage.destroy(); }
    };
  }

  // =====================================================================
  // 2. 3D LIVING CELL & 2-HOP TISSUE MODEL
  // =====================================================================
  function mountCell3D(container, opts) {
    var node = opts.node;
    var viewMode = opts.viewMode === "2hop" ? "2hop" : "1hop";
    var edges = (opts.edges || []).slice(0, 36);
    var tissue = opts.tissue || { hop1: [], hop2: [], links2: [] };
    var corpusColor = opts.corpusColor || function () { return "#c2cae0"; };
    var corpusName = opts.corpusName || function (c) { return c; };
    var nucColor = corpusColor(node.corpus);
    var highlightedTargetId = null;

    var golden = Math.PI * (3 - Math.sqrt(5));

    // ---- MODE A: 2-HOP TISSUE NETWORK ----
    if (viewMode === "2hop") {
      var hop1List = (tissue.hop1 || []).slice(0, 16);
      var hop2List = (tissue.hop2 || []).slice(0, 28);
      var links2 = tissue.links2 || [];

      var R1 = 168;
      var R2 = 296;
      var posMap = {};

      // Root cell at origin
      posMap[node.id] = { x: 0, y: 0, z: 0, hop: 0 };

      // 1-Hop neighbors on inner Fibonacci sphere
      var hop1Pts = hop1List.map(function (ed, idx) {
        var n = Math.max(1, hop1List.length);
        var y = n === 1 ? 0 : (1 - (2 * (idx + 0.5)) / n);
        var rad = Math.sqrt(Math.max(0, 1 - y * y));
        var theta = golden * idx;
        var ux = Math.cos(theta) * rad;
        var uy = y;
        var uz = Math.sin(theta) * rad;
        var pt = {
          edge: ed,
          id: ed.targetId,
          name: ed.targetName,
          corpus: ed.targetCorpus,
          tier: ed.tier,
          bondType: ed.bondType,
          x: ux * R1, y: uy * R1, z: uz * R1,
          ux: ux, uy: uy, uz: uz,
          hop: 1
        };
        posMap[ed.targetId] = pt;
        return pt;
      });

      // 2-Hop neighbors clustered outward from their primary 1-hop parent
      var parentFan = {};
      var hop2Pts = hop2List.map(function (item, idx) {
        var parentPt = posMap[item.viaId] || { ux: 1, uy: 0, uz: 0 };
        var fi = parentFan[item.viaId] || 0;
        parentFan[item.viaId] = fi + 1;
        // Build tangent basis around parent direction
        var px = parentPt.ux, py = parentPt.uy, pz = parentPt.uz;
        var refX = Math.abs(py) < 0.85 ? 0 : 1;
        var refY = Math.abs(py) < 0.85 ? 1 : 0;
        var refZ = 0;
        var tx = py * refZ - pz * refY;
        var ty = pz * refX - px * refZ;
        var tz = px * refY - py * refX;
        var tLen = Math.hypot(tx, ty, tz) || 1;
        tx /= tLen; ty /= tLen; tz /= tLen;
        var bx = py * tz - pz * ty;
        var by = pz * tx - px * tz;
        var bz = px * ty - py * tx;

        var ang = fi * 2.15 + idx * 0.4;
        var spread = 0.34 + (fi % 3) * 0.14;
        var dx = px + (Math.cos(ang) * tx + Math.sin(ang) * bx) * spread;
        var dy = py + (Math.cos(ang) * ty + Math.sin(ang) * by) * spread;
        var dz = pz + (Math.cos(ang) * tz + Math.sin(ang) * bz) * spread;
        var dLen = Math.hypot(dx, dy, dz) || 1;
        var rDist = R2 + (fi % 2) * 26;
        var pt = {
          id: item.id,
          name: item.name,
          corpus: item.corpus,
          tier: item.tier,
          bondType: item.bondType,
          viaId: item.viaId,
          viaName: item.viaName,
          x: (dx / dLen) * rDist,
          y: (dy / dLen) * rDist,
          z: (dz / dLen) * rDist,
          hop: 2
        };
        posMap[item.id] = pt;
        return pt;
      });

      var legendHtml =
        '<span class="h3d-leg-item"><i style="background:' + nucColor + '"></i>' +
          truncate(node.name || node.id, 24) + ' <small>Extended Web · ' + hop1Pts.length + ' direct · ' + hop2Pts.length + ' extended</small></span>';

      var stage2 = createStage3D(container, {
        yaw: 0.48,
        pitch: 0.24,
        distance: 780,
        minDist: 340,
        maxDist: 1600,
        legendHtml: legendHtml,
        hintText: "Extended Web · Drag to orbit · Scroll to zoom · Click any cell to center it",
        ariaLabel: "Interactive 3D 2-hop cellular tissue network",
        onSwitch2D: opts.onSwitch2D,
        onSelect: function (hit) {
          if (hit && hit.targetId && opts.onHopCell) {
            opts.onHopCell(hit.targetId);
          }
        },
        renderFrame: function (f) {
          var ctx = f.ctx;
          var drawList = [];
          var labelCandidates = [];
          var hovId = f.hoverTarget ? f.hoverTarget.targetId : null;
          var pRoot = f.project(0, 0, 0);
          if (!pRoot) return;

          // Root mini-membrane glow
          var rootMemR = Math.max(24, 52 * pRoot.scale);
          drawList.push({
            depth: pRoot.depth + 2,
            draw: function () {
              ctx.save();
              var g = ctx.createRadialGradient(pRoot.sx, pRoot.sy, rootMemR * 0.2, pRoot.sx, pRoot.sy, rootMemR);
              g.addColorStop(0, rgba(nucColor, 0.16));
              g.addColorStop(0.75, rgba(nucColor, 0.08));
              g.addColorStop(1, rgba(nucColor, 0.42));
              ctx.fillStyle = g;
              ctx.beginPath();
              ctx.arc(pRoot.sx, pRoot.sy, rootMemR, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = rgba(nucColor, 0.7);
              ctx.lineWidth = 1.4;
              ctx.stroke();
              ctx.restore();
            }
          });

          // Root nucleus
          var rootNucR = Math.max(12, 24 * pRoot.scale);
          drawList.push({
            depth: pRoot.depth,
            draw: function () {
              drawLitSphere(ctx, pRoot.sx, pRoot.sy, rootNucR, nucColor, 0.99, true);
            }
          });
          labelCandidates.push({
            priority: 4, depth: pRoot.depth - 50,
            sx: pRoot.sx, sy: pRoot.sy - rootMemR - 4, rad: 4, onLeft: false, centered: true,
            text: cwShortLabel(node.name || node.id, 28), color: nucColor, hot: true
          });

          // 2-Hop filaments first
          for (var l2 = 0; l2 < links2.length; l2++) {
            var lk = links2[l2];
            var pFrom = posMap[lk.from];
            var pTo = posMap[lk.to];
            if (!pFrom || !pTo) continue;
            var sA = f.project(pFrom.x, pFrom.y, pFrom.z);
            var sB = f.project(pTo.x, pTo.y, pTo.z);
            if (!sA || !sB) continue;
            var isRel = hovId && (hovId === lk.from || hovId === lk.to);
            var tCol2 = TIER_COLORS[lk.tier] || "#8fa2c9";
            drawList.push({
              depth: (sA.depth + sB.depth) * 0.5 + 4,
              draw: (function (a0, b0, col, hot) {
                return function () {
                  ctx.save();
                  ctx.strokeStyle = rgba(col, hot ? 0.78 : 0.28);
                  ctx.lineWidth = hot ? 2.0 : 1.05;
                  ctx.setLineDash([4, 4]);
                  ctx.beginPath();
                  ctx.moveTo(a0.sx, a0.sy);
                  ctx.lineTo(b0.sx, b0.sy);
                  ctx.stroke();
                  ctx.setLineDash([]);
                  ctx.restore();
                };
              })(sA, sB, tCol2, isRel)
            });
          }

          // 1-Hop cells & tethers to root
          for (var i = 0; i < hop1Pts.length; i++) {
            var h1 = hop1Pts[i];
            var p1 = f.project(h1.x, h1.y, h1.z);
            if (!p1) continue;
            var cCol1 = corpusColor(h1.corpus);
            var tCol1 = TIER_COLORS[h1.tier] || "#8fa2c9";
            var isHot1 = hovId === h1.id || highlightedTargetId === h1.id;
            var rCell1 = Math.max(7, (isHot1 ? 15 : 11.5) * p1.scale);

            var tip1 =
              '<div class="h3d-tip-kicker" style="color:' + tCol1 + '">1-HOP CELL · ' + h1.tier + ' · ' + (h1.bondType || "BOND") + '</div>' +
              '<div class="h3d-tip-title">' + truncate(h1.name, 40) + '</div>' +
              '<div class="h3d-tip-sub">' + corpusName(h1.corpus) + ' · Click to center this cell</div>';

            f.pushHit({ kind: "sphere", sx: p1.sx, sy: p1.sy, r: Math.max(12, rCell1 + 4), depth: p1.depth, targetId: h1.id, tooltipHtml: tip1 });

            // Tether to root
            drawList.push({
              depth: (pRoot.depth + p1.depth) * 0.5 + 1,
              draw: (function (a0, b0, col, hot) {
                return function () {
                  var al = hot ? 0.96 : f.depthAlpha(b0.depth, R1 + 60) * 0.68;
                  ctx.save();
                  ctx.strokeStyle = rgba(col, al);
                  ctx.lineWidth = hot ? 2.8 : 1.5;
                  ctx.beginPath();
                  ctx.moveTo(a0.sx, a0.sy);
                  ctx.lineTo(b0.sx, b0.sy);
                  ctx.stroke();
                  ctx.restore();
                };
              })(pRoot, p1, tCol1, isHot1)
            });

            // 1-Hop mini membrane + nucleus
            drawList.push({
              depth: p1.depth,
              draw: (function (pt, r0, col, hot) {
                return function () {
                  var al = hot ? 1 : f.depthAlpha(pt.depth, R1 + 80);
                  ctx.save();
                  ctx.strokeStyle = rgba(col, al * 0.52);
                  ctx.fillStyle = rgba(col, al * 0.14);
                  ctx.lineWidth = 1.1;
                  ctx.beginPath();
                  ctx.arc(pt.sx, pt.sy, r0 * 1.65, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.stroke();
                  ctx.restore();
                  drawLitSphere(ctx, pt.sx, pt.sy, r0, col, al, hot);
                };
              })(p1, rCell1, cCol1, isHot1)
            });

            if (isHot1 || p1.depth < R1 * 0.45) {
              labelCandidates.push({
                priority: isHot1 ? 3 : 1,
                depth: p1.depth,
                sx: p1.sx, sy: p1.sy, rad: rCell1 * 1.65,
                onLeft: p1.sx < pRoot.sx,
                text: cwShortLabel(h1.name, isHot1 ? 26 : 18),
                color: cCol1,
                hot: isHot1
              });
            }
          }

          // 2-Hop outer tissue cells
          for (var j = 0; j < hop2Pts.length; j++) {
            var h2 = hop2Pts[j];
            var p2 = f.project(h2.x, h2.y, h2.z);
            if (!p2) continue;
            var cCol2 = corpusColor(h2.corpus);
            var tCol2b = TIER_COLORS[h2.tier] || "#8fa2c9";
            var isHot2 = hovId === h2.id || highlightedTargetId === h2.id;
            var rCell2 = Math.max(4.5, (isHot2 ? 10.5 : 7.0) * p2.scale);

            var tip2 =
              '<div class="h3d-tip-kicker" style="color:' + tCol2b + '">EXTENDED WEB · ' + plainTier(h2.tier) + '</div>' +
              '<div class="h3d-tip-title">' + truncate(h2.name, 40) + '</div>' +
              '<div class="h3d-tip-sub">' + corpusName(h2.corpus) + ' · via ' + truncate(h2.viaName || "", 26) + ' · Click to hop</div>';

            f.pushHit({ kind: "sphere", sx: p2.sx, sy: p2.sy, r: Math.max(10, rCell2 + 4), depth: p2.depth, targetId: h2.id, tooltipHtml: tip2 });

            drawList.push({
              depth: p2.depth,
              draw: (function (pt, r0, col, hot) {
                return function () {
                  var al = hot ? 1 : f.depthAlpha(pt.depth, R2 + 60) * 0.85;
                  drawLitSphere(ctx, pt.sx, pt.sy, r0, col, al, hot);
                };
              })(p2, rCell2, cCol2, isHot2)
            });

            if (isHot2 || p2.depth < -40) {
              labelCandidates.push({
                priority: isHot2 ? 3 : 0,
                depth: p2.depth,
                sx: p2.sx, sy: p2.sy, rad: rCell2 + 2,
                onLeft: p2.sx < pRoot.sx,
                text: cwShortLabel(h2.name, isHot2 ? 36 : 20),
                color: cCol2,
                hot: isHot2
              });
            }
          }

          drawList.sort(function (a, b) { return b.depth - a.depth; });
          for (var d = 0; d < drawList.length; d++) drawList[d].draw();

          drawNonOverlappingLabels(ctx, labelCandidates, f, R2);
        }
      });

      return {
        highlightTarget: function (tid) { highlightedTargetId = tid || null; },
        destroy: function () { stage2.destroy(); }
      };
    }

    // ---- MODE B: NESTED LIVING CELL MICRO-UNIVERSE (L1 Corpus -> L2 Topic -> L3 Nucleus) ----
    var children = Array.isArray(opts.children) ? opts.children.slice(0, 28) : [];
    var scaleLabel = opts.scaleLabel || (children.length ? "Micro-Universe Cell" : "Nucleus Cell");
    var hasChildren = children.length > 0;
    var R_MEM = hasChildren ? 204 : 188;
    var R_EXT = hasChildren ? 256 : 236;
    var R_NUC = hasChildren ? 42 : 50;

    // Nested child sub-cells orbiting INSIDE the translucent cell membrane
    var maxDesc = 1;
    for (var ci0 = 0; ci0 < children.length; ci0++) {
      var dc0 = children[ci0].descendantCount || children[ci0].childCount || 0;
      if (dc0 > maxDesc) maxDesc = dc0;
    }
    var childPts = children.map(function (ch, idx) {
      var n = Math.max(1, children.length);
      var y = n === 1 ? 0 : (1 - (2 * (idx + 0.5)) / n);
      var rad = Math.sqrt(Math.max(0, 1 - y * y));
      var theta = golden * idx + 0.6;
      var ux = Math.cos(theta) * rad;
      var uy = y;
      var uz = Math.sin(theta) * rad;
      var weight = Math.log(1 + (ch.descendantCount || ch.childCount || 0)) / Math.log(1 + maxDesc);
      var orbitR = 104 + (idx % 3) * 18 + (1 - weight) * 18;
      var baseRad = 8.5 + weight * 11.5;
      return {
        child: ch,
        idx: idx,
        orbitR: orbitR,
        baseRad: baseRad,
        x: ux * orbitR,
        y: uy * orbitR,
        z: uz * orbitR,
        speed: 0.00009 + (idx % 4) * 0.000025
      };
    });

    // External membrane ports & cross-corpus wormholes
    var visibleEdges = edges.slice(0, hasChildren ? 22 : 34);
    var ports = visibleEdges.map(function (ed, idx) {
      var n = Math.max(1, visibleEdges.length);
      var y = n === 1 ? 0 : (1 - (2 * (idx + 0.5)) / n);
      var rad = Math.sqrt(Math.max(0, 1 - y * y));
      var theta = golden * idx;
      var ux = Math.cos(theta) * rad;
      var uy = y;
      var uz = Math.sin(theta) * rad;
      var isWormhole = ed.scope === "cross" || (ed.targetCorpus && ed.targetCorpus !== node.corpus);
      var extR = isWormhole ? (R_EXT + 14) : R_EXT;
      return {
        edge: ed,
        idx: idx,
        isWormhole: isWormhole,
        ux: ux, uy: uy, uz: uz,
        mx: ux * R_MEM, my: uy * R_MEM, mz: uz * R_MEM,
        ex: ux * extR, ey: uy * extR, ez: uz * extR
      };
    });

    var motes = [];
    for (var m = 0; m < 26; m++) {
      var s = (m * 1103515245 + 12345) >>> 0;
      motes.push({
        r: 68 + ((s & 255) / 255) * (R_MEM - 86),
        theta: (((s >> 8) & 1023) / 1023) * Math.PI * 2,
        phi: ((((s >> 18) & 511) / 511) - 0.5) * Math.PI * 0.85,
        speed: 0.00022 + (m % 5) * 0.00008,
        size: 1.4 + (m % 3) * 0.7
      });
    }

    var latRings = [-0.66, -0.34, 0, 0.34, 0.66];
    var lonCount = 8;
    var wormCount = ports.filter(function (p) { return p.isWormhole; }).length;

    var legendSub = hasChildren
      ? (scaleLabel + " · " + children.length + " nested sub-cells" + (wormCount ? " · " + wormCount + " wormholes" : ""))
      : (scaleLabel + " · " + corpusName(node.corpus) + " · " + visibleEdges.length + " links" + (wormCount ? " (" + wormCount + " wormholes)" : ""));

    var legendHtml1 =
      '<span class="h3d-leg-item"><i style="background:' + nucColor + '"></i>' +
        truncate(node.name || node.id, 34) + ' <small>' + legendSub + '</small></span>';

    var stage = createStage3D(container, {
      yaw: 0.45,
      pitch: 0.22,
      distance: hasChildren ? 700 : 650,
      minDist: 310,
      maxDist: 1420,
      legendHtml: legendHtml1,
      hintText: hasChildren
        ? "Drag to orbit · Scroll to zoom · Click any inner sub-cell to dive deeper · Click outer rings to jump wormholes"
        : "Drag to orbit · Scroll to zoom · Click any satellite or wormhole ring to jump to its cell",
      ariaLabel: "Interactive 3D nested living cell micro-universe",
      onSwitch2D: opts.onSwitch2D,
      onSelect: function (hit) {
        if (!hit) return;
        if (hit.childId && opts.onDiveChild) {
          opts.onDiveChild(hit.childId);
        } else if (hit.targetId && opts.onHopCell) {
          opts.onHopCell(hit.targetId);
        }
      },
      renderFrame: function (f) {
        var ctx = f.ctx;
        var drawList = [];
        var labelCandidates = [];
        var hovTargetId = f.hoverTarget ? (f.hoverTarget.childId || f.hoverTarget.targetId) : null;

        var pCenter = f.project(0, 0, 0);
        if (!pCenter) return;
        var memScreenR = R_MEM * pCenter.scale;

        // 1. Translucent outer membrane Fresnel sphere
        drawList.push({
          depth: R_MEM + 140,
          draw: function () {
            ctx.save();
            var g = ctx.createRadialGradient(
              pCenter.sx - memScreenR * 0.22, pCenter.sy - memScreenR * 0.25, memScreenR * 0.08,
              pCenter.sx, pCenter.sy, memScreenR
            );
            g.addColorStop(0, rgba(nucColor, 0.07));
            g.addColorStop(0.68, rgba(nucColor, 0.03));
            g.addColorStop(0.90, rgba(nucColor, 0.15));
            g.addColorStop(1, rgba(nucColor, 0.38));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(pCenter.sx, pCenter.sy, memScreenR, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = rgba(nucColor, 0.50);
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(pCenter.sx, pCenter.sy, memScreenR, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = rgba(nucColor, 0.14);
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.arc(pCenter.sx, pCenter.sy, memScreenR + 3, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        });

        // 2. Wireframe membrane latitude & longitude arcs
        for (var li = 0; li < latRings.length; li++) {
          var yFrac = latRings[li];
          var rLat = Math.sqrt(Math.max(0, 1 - yFrac * yFrac)) * R_MEM;
          var yLat = yFrac * R_MEM;
          var segs = 32;
          for (var si = 0; si < segs; si++) {
            var a1 = (si / segs) * Math.PI * 2;
            var a2 = ((si + 1) / segs) * Math.PI * 2;
            var p1 = f.project(Math.cos(a1) * rLat, yLat, Math.sin(a1) * rLat);
            var p2 = f.project(Math.cos(a2) * rLat, yLat, Math.sin(a2) * rLat);
            if (!p1 || !p2) continue;
            drawList.push({
              depth: (p1.depth + p2.depth) * 0.5 + 4,
              draw: (function (q1, q2) {
                return function () {
                  ctx.strokeStyle = rgba(nucColor, f.depthAlpha(q1.depth, R_MEM) * 0.14);
                  ctx.lineWidth = 0.8;
                  ctx.beginPath();
                  ctx.moveTo(q1.sx, q1.sy);
                  ctx.lineTo(q2.sx, q2.sy);
                  ctx.stroke();
                };
              })(p1, p2)
            });
          }
        }
        for (var lo = 0; lo < lonCount; lo++) {
          var phiL = (lo / lonCount) * Math.PI * 2;
          var steps = 20;
          for (var st = 0; st < steps; st++) {
            var b1 = -Math.PI * 0.5 + (st / steps) * Math.PI;
            var b2 = -Math.PI * 0.5 + ((st + 1) / steps) * Math.PI;
            var q1 = f.project(Math.cos(b1) * Math.cos(phiL) * R_MEM, Math.sin(b1) * R_MEM, Math.cos(b1) * Math.sin(phiL) * R_MEM);
            var q2 = f.project(Math.cos(b2) * Math.cos(phiL) * R_MEM, Math.sin(b2) * R_MEM, Math.cos(b2) * Math.sin(phiL) * R_MEM);
            if (!q1 || !q2) continue;
            drawList.push({
              depth: (q1.depth + q2.depth) * 0.5 + 4,
              draw: (function (u1, u2) {
                return function () {
                  ctx.strokeStyle = rgba(nucColor, f.depthAlpha(u1.depth, R_MEM) * 0.11);
                  ctx.lineWidth = 0.7;
                  ctx.beginPath();
                  ctx.moveTo(u1.sx, u1.sy);
                  ctx.lineTo(u2.sx, u2.sy);
                  ctx.stroke();
                };
              })(q1, q2)
            });
          }
        }

        // 3. Cytoplasm motes
        for (var mi = 0; mi < motes.length; mi++) {
          var mt = motes[mi];
          var th = mt.theta + f.time * mt.speed;
          var pm = f.project(
            mt.r * Math.cos(mt.phi) * Math.cos(th),
            mt.r * Math.sin(mt.phi),
            mt.r * Math.cos(mt.phi) * Math.sin(th)
          );
          if (!pm) continue;
          drawList.push({
            depth: pm.depth,
            draw: (function (pt, sz) {
              return function () {
                ctx.fillStyle = rgba(nucColor, f.depthAlpha(pt.depth, R_MEM) * 0.34);
                ctx.beginPath();
                ctx.arc(pt.sx, pt.sy, Math.max(1, sz * pt.scale), 0, Math.PI * 2);
                ctx.fill();
              };
            })(pm, mt.size)
          });
        }

        // 4. Central 3D Nucleus
        var nucScreenR = Math.max(16, R_NUC * pCenter.scale);
        drawList.push({
          depth: pCenter.depth,
          draw: function () {
            var pulse = 1 + 0.04 * Math.sin(f.time * 0.0026);
            ctx.save();
            var h = ctx.createRadialGradient(pCenter.sx, pCenter.sy, nucScreenR * 0.35, pCenter.sx, pCenter.sy, nucScreenR * 2.1 * pulse);
            h.addColorStop(0, rgba(nucColor, 0.38));
            h.addColorStop(1, rgba(nucColor, 0));
            ctx.fillStyle = h;
            ctx.beginPath();
            ctx.arc(pCenter.sx, pCenter.sy, nucScreenR * 2.1 * pulse, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            drawLitSphere(ctx, pCenter.sx, pCenter.sy, nucScreenR, nucColor, 0.98, false);
          }
        });

        // 4b. Nested Child Sub-Cells orbiting INSIDE the membrane (Micro-Universes!)
        for (var ci = 0; ci < childPts.length; ci++) {
          var cp = childPts[ci];
          var ch = cp.child;
          var ang = f.time * cp.speed;
          var cosA = Math.cos(ang), sinA = Math.sin(ang);
          var cx3 = cp.x * cosA - cp.z * sinA;
          var cz3 = cp.x * sinA + cp.z * cosA;
          var pCh = f.project(cx3, cp.y, cz3);
          if (!pCh) continue;

          var isHotCh = hovTargetId === ch.id || highlightedTargetId === ch.id;
          var chCol = ch.color || corpusColor(ch.corpus || node.corpus);
          var chRad = Math.max(5.5, (isHotCh ? cp.baseRad * 1.25 : cp.baseRad) * pCh.scale);
          var hasSub = (ch.childCount || 0) > 0;
          var subCount = ch.descendantCount || ch.childCount || 0;

          var chTip =
            '<div class="h3d-tip-kicker" style="color:' + chCol + '">' +
              (hasSub ? 'NESTED SUB-CELL · ' + subCount + ' INSIDE' : 'CELL ITEM · ' + plainTier(ch.tier || "CANDIDATE")) +
            '</div>' +
            '<div class="h3d-tip-title">' + truncate(ch.name, 64) + '</div>' +
            '<div class="h3d-tip-sub">' + (hasSub ? 'Click to dive inside this micro-universe →' : 'Click to inspect at nuclear level →') + '</div>';

          f.pushHit({ kind: "sphere", sx: pCh.sx, sy: pCh.sy, r: Math.max(12, chRad + (hasSub ? 6 : 3)), depth: pCh.depth, childId: ch.id, tooltipHtml: chTip });

          // Soft filament from nucleus to child sub-cell
          drawList.push({
            depth: (pCenter.depth + pCh.depth) * 0.5 + 2,
            draw: (function (c0, c1, col, hot) {
              return function () {
                var a = hot ? 0.78 : f.depthAlpha(c1.depth, R_MEM) * 0.28;
                ctx.save();
                ctx.strokeStyle = rgba(col, a);
                ctx.lineWidth = hot ? 2.0 : 0.9;
                ctx.beginPath();
                ctx.moveTo(c0.sx, c0.sy);
                ctx.lineTo(c1.sx, c1.sy);
                ctx.stroke();
                ctx.restore();
              };
            })(pCenter, pCh, chCol, isHotCh)
          });

          // Mini-membrane halo for budding sub-cells that contain their own children
          drawList.push({
            depth: pCh.depth - 0.5,
            draw: (function (pt0, rad0, col, hot, nested) {
              return function () {
                var al = hot ? 1 : f.depthAlpha(pt0.depth, R_MEM) * 0.94;
                if (nested) {
                  var haloR = rad0 * 1.62;
                  ctx.save();
                  var mg = ctx.createRadialGradient(pt0.sx, pt0.sy, rad0 * 0.4, pt0.sx, pt0.sy, haloR);
                  mg.addColorStop(0, rgba(col, 0.14 * al));
                  mg.addColorStop(0.75, rgba(col, 0.06 * al));
                  mg.addColorStop(1, rgba(col, 0.40 * al));
                  ctx.fillStyle = mg;
                  ctx.beginPath();
                  ctx.arc(pt0.sx, pt0.sy, haloR, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.strokeStyle = rgba(col, (hot ? 0.95 : 0.55) * al);
                  ctx.lineWidth = hot ? 1.6 : 1.0;
                  ctx.beginPath();
                  ctx.arc(pt0.sx, pt0.sy, haloR, 0, Math.PI * 2);
                  ctx.stroke();
                  ctx.restore();
                }
                drawLitSphere(ctx, pt0.sx, pt0.sy, rad0, col, al, hot);
              };
            })(pCh, chRad, chCol, isHotCh, hasSub)
          });

          if (isHotCh || pCh.depth < R_MEM * 0.35 || hasSub) {
            labelCandidates.push({
              priority: isHotCh ? 4 : (hasSub ? 2 : 1),
              depth: pCh.depth,
              sx: pCh.sx, sy: pCh.sy, rad: hasSub ? chRad * 1.55 : chRad,
              onLeft: pCh.sx < pCenter.sx,
              text: cwShortLabel(ch.name, isHotCh ? 42 : 24) + (hasSub && !isHotCh ? " (" + subCount + ")" : ""),
              color: chCol,
              hot: isHotCh
            });
          }
        }

        // 5. Membrane ports & Cross-Corpus Wormholes
        for (var pi = 0; pi < ports.length; pi++) {
          var pt = ports[pi];
          var ed = pt.edge;
          var pMem = f.project(pt.mx, pt.my, pt.mz);
          var pExt = f.project(pt.ex, pt.ey, pt.ez);
          if (!pMem || !pExt) continue;

          var isHot = hovTargetId === ed.targetId || highlightedTargetId === ed.targetId;
          var cCol = corpusColor(ed.targetCorpus);
          var tCol = TIER_COLORS[ed.tier] || "#8fa2c9";
          var extRad = Math.max(5.0, (isHot ? 11.5 : (pt.isWormhole ? 9.0 : 7.8)) * pExt.scale);

          var tipHtml =
            '<div class="h3d-tip-kicker" style="color:' + (pt.isWormhole ? cCol : tCol) + '">' +
              (pt.isWormhole ? 'WORMHOLE → ' + corpusName(ed.targetCorpus).toUpperCase() : 'DIRECT LINK') +
              ' · ' + plainTier(ed.tier) + (ed.score != null ? " · " + ed.score + "/100" : "") +
            '</div>' +
            '<div class="h3d-tip-title">' + truncate(ed.targetName, 58) + '</div>' +
            '<div class="h3d-tip-sub">' + corpusName(ed.targetCorpus) + ' · Click to jump into this cell →</div>';

          f.pushHit({ kind: "sphere", sx: pExt.sx, sy: pExt.sy, r: Math.max(12, extRad + (pt.isWormhole ? 6 : 3)), depth: pExt.depth, targetId: ed.targetId, tooltipHtml: tipHtml });
          f.pushHit({ kind: "segment", x1: pMem.sx, y1: pMem.sy, x2: pExt.sx, y2: pExt.sy, tol: 10, depth: (pMem.depth + pExt.depth) * 0.5, targetId: ed.targetId, tooltipHtml: tipHtml });

          // Internal cytoskeletal filament (skip clutter when inner sub-cells are shown unless hovered)
          if (!hasChildren || isHot) {
            drawList.push({
              depth: (pCenter.depth + pMem.depth) * 0.5 + 1,
              draw: (function (c0, m0, col, hot) {
                return function () {
                  var a = hot ? 0.90 : f.depthAlpha(m0.depth, R_MEM) * 0.40;
                  ctx.save();
                  ctx.strokeStyle = rgba(col, a);
                  ctx.lineWidth = hot ? 2.4 : 1.1;
                  ctx.beginPath();
                  ctx.moveTo(c0.sx, c0.sy);
                  ctx.lineTo(m0.sx, m0.sy);
                  ctx.stroke();
                  ctx.restore();
                };
              })(pCenter, pMem, pt.isWormhole ? cCol : tCol, isHot)
            });
          }

          // Port stalk / Wormhole beam
          drawList.push({
            depth: (pMem.depth + pExt.depth) * 0.5,
            draw: (function (m0, e0, col, hot, sc, worm) {
              return function () {
                var a = hot ? 1 : f.depthAlpha(e0.depth, R_EXT) * (worm ? 0.92 : 0.85);
                ctx.save();
                ctx.strokeStyle = rgba(col, a);
                ctx.lineWidth = Math.max(1.5, (hot ? 3.6 : (worm ? 2.4 : 1.9)) * sc);
                if (worm && !hot) ctx.setLineDash([5, 4]);
                ctx.beginPath();
                ctx.moveTo(m0.sx, m0.sy);
                ctx.lineTo(e0.sx, e0.sy);
                ctx.stroke();
                ctx.restore();
              };
            })(pMem, pExt, pt.isWormhole ? cCol : tCol, isHot, pExt.scale, pt.isWormhole)
          });

          // Membrane pore ring
          drawList.push({
            depth: pMem.depth - 0.5,
            draw: (function (m0, col, hot) {
              return function () {
                var a = hot ? 1 : f.depthAlpha(m0.depth, R_MEM);
                var r0 = Math.max(3, 5.2 * m0.scale);
                ctx.save();
                ctx.fillStyle = "rgba(8, 13, 28, 0.92)";
                ctx.strokeStyle = rgba(col, a);
                ctx.lineWidth = hot ? 2.2 : 1.4;
                ctx.beginPath();
                ctx.arc(m0.sx, m0.sy, r0, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.restore();
              };
            })(pMem, pt.isWormhole ? cCol : tCol, isHot)
          });

          // External receptor sphere + color-coded Wormhole Portal Ring for cross-corpus links
          drawList.push({
            depth: pExt.depth - 1,
            draw: (function (e0, rad, col, tierCol, hot, worm) {
              return function () {
                var al = hot ? 1 : f.depthAlpha(e0.depth, R_EXT);
                if (worm) {
                  var pulse = 1 + 0.08 * Math.sin(f.time * 0.004 + e0.sx * 0.02);
                  ctx.save();
                  ctx.strokeStyle = rgba(col, (hot ? 0.98 : 0.72) * al);
                  ctx.lineWidth = hot ? 2.2 : 1.4;
                  ctx.beginPath();
                  ctx.arc(e0.sx, e0.sy, rad * 1.65 * pulse, 0, Math.PI * 2);
                  ctx.stroke();
                  ctx.strokeStyle = rgba(tierCol, (hot ? 0.75 : 0.36) * al);
                  ctx.lineWidth = 1;
                  ctx.beginPath();
                  ctx.arc(e0.sx, e0.sy, rad * 2.15 * pulse, 0, Math.PI * 2);
                  ctx.stroke();
                  ctx.restore();
                }
                drawLitSphere(ctx, e0.sx, e0.sy, rad, col, al, hot);
              };
            })(pExt, extRad, cCol, tCol, isHot, pt.isWormhole)
          });

          if (isHot || pExt.depth < R_EXT * 0.32) {
            labelCandidates.push({
              priority: isHot ? 4 : (pt.isWormhole ? 2 : 0),
              depth: pExt.depth,
              sx: pExt.sx, sy: pExt.sy, rad: pt.isWormhole ? extRad * 1.7 : extRad,
              onLeft: pExt.sx < pCenter.sx,
              text: cwShortLabel(ed.targetName, isHot ? 42 : 24),
              color: cCol,
              hot: isHot
            });
          }
        }

        drawList.sort(function (a, b) { return b.depth - a.depth; });
        for (var d = 0; d < drawList.length; d++) drawList[d].draw();
        drawNonOverlappingLabels(ctx, labelCandidates, f, R_EXT);
      }
    });

    return {
      highlightTarget: function (tid) { highlightedTargetId = tid || null; },
      destroy: function () { stage.destroy(); }
    };
  }

  function drawNonOverlappingLabels(ctx, labelCandidates, f, radiusRef) {
    labelCandidates.sort(function (a, b) {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.depth - b.depth;
    });
    var usedBoxes = [];
    var maxLabels = Math.min(14, Math.max(7, Math.floor(f.H / 44)));
    var drawn = 0;
    for (var lc = 0; lc < labelCandidates.length && drawn < maxLabels; lc++) {
      var lb = labelCandidates[lc];
      var fs = lb.hot ? 12 : 10.5;
      ctx.font = (lb.hot ? "700 " : "600 ") + fs + "px Inter, system-ui, sans-serif";
      var tw = ctx.measureText(lb.text).width;
      var pw = tw + 14;
      var ph = fs + 8;
      var gap = lb.rad + 7;
      var bx = lb.centered ? (lb.sx - pw * 0.5) : (lb.onLeft ? (lb.sx - gap - pw) : (lb.sx + gap));
      var by = lb.sy - ph * 0.5;
      bx = clamp(bx, 10, f.W - pw - 10);
      if (by < 48 || by + ph > f.H - 36) continue;
      var box = { x: bx - 4, y: by - 3, w: pw + 8, h: ph + 6 };
      var clash = false;
      for (var u = 0; u < usedBoxes.length; u++) {
        if (boxesOverlap(box, usedBoxes[u])) { clash = true; break; }
      }
      if (clash && !lb.hot) continue;
      usedBoxes.push(box);
      drawn++;

      var a = lb.hot ? 0.99 : clamp(f.depthAlpha(lb.depth, radiusRef) * 0.90, 0.36, 0.90);
      ctx.save();
      ctx.globalAlpha = a;
      drawRoundedRect(ctx, bx, by, pw, ph, 6);
      ctx.fillStyle = lb.hot ? "rgba(18, 28, 56, 0.95)" : "rgba(9, 14, 29, 0.80)";
      ctx.fill();
      ctx.strokeStyle = rgba(lb.color, lb.hot ? 0.90 : 0.44);
      ctx.lineWidth = lb.hot ? 1.4 : 0.9;
      ctx.stroke();
      ctx.fillStyle = lb.hot ? "#ffffff" : "#e5ecff";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(lb.text, bx + 7, by + ph * 0.5 + 0.5);
      ctx.restore();
    }
  }


  /* ========================================================================
   * 3D ORBITAL BRAIN ATLAS (Pass 7 — folded into Atlas; Pass 7b — sole Atlas view, N corpora)
   * Renders all live fractal.nodes + dna.cells in concentric tilted orbital
   * ring-galaxies with live cross-corpus arcs, frosted cluster chips, and
   * Overview / Orbit / Pan camera controls.
   * ======================================================================== */
  function hashStr(s) {
    s = String(s || "");
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967295;
  }

  var DNA_CORPUS_TO_CLUSTER = {
    "silas": "silas",
    "religion": "silas",
    "apocrypha-myth": "silas",
    "sacred-geometry": "silas",
    "science": "science",
    "half-life": "science",
    "history": "history",
    "deep-history": "history",
    "ancient-history": "history",
    "music": "music",
    "sigil": "sigil",
    "occult": "sigil",
    "uap-strangeness": "sigil",
    "consciousness": "sigil",
    "confessionals": "confessionals",
    "unassigned": "confessionals"
  };

  function resolveClusterId(rawCorpus, validSet) {
    var k = String(rawCorpus || "").toLowerCase().trim();
    if (validSet[k]) return k;
    var mapped = DNA_CORPUS_TO_CLUSTER[k];
    if (mapped && validSet[mapped]) return mapped;
    return validSet["confessionals"] ? "confessionals" : Object.keys(validSet)[0] || "silas";
  }

  // Golden-angle distinct palette for corpora that arrive without a color or share one
  var ORBITAL_PALETTE = [
    "#f2c14e", "#3fd27a", "#ff9f43", "#ff6fb5", "#b28dff", "#4cc9f0",
    "#ff7a6b", "#9be15d", "#6ea8ff", "#f7e06e", "#e58cff", "#4fe0c4",
    "#ffb38a", "#c3d64a", "#8f9bff", "#ff8fd0", "#7fd8ff", "#d9b38c",
    "#b5f2a8", "#ffa3a3", "#a0c4ff", "#f4d35e", "#c77dff", "#80ed99"
  ];

  function ensureDistinctClusterColors(clusters) {
    var used = {};
    var pi = 0;
    clusters.forEach(function (c) {
      var col = String(c.color || "").toLowerCase();
      if (!col || used[col]) {
        while (pi < ORBITAL_PALETTE.length && used[ORBITAL_PALETTE[pi].toLowerCase()]) pi++;
        if (pi < ORBITAL_PALETTE.length) { col = ORBITAL_PALETTE[pi].toLowerCase(); pi++; }
        else {
          var hue = (c._idx * 137.508 + 20) % 360;
          col = "hsl(" + Math.round(hue) + ", 78%, 66%)";
        }
        c.color = col;
        c.particles.forEach(function (p) { if (p.isDna || !p.color) p.color = col; });
      }
      used[col] = true;
    });
  }

  // Concentric orbital layout for any number of corpora.
  // Largest corpora sit toward the middle; the rest fill successive rings whose
  // capacity grows with circumference, so clusters never overlap.
  function layoutOrbitalClusters(clusters) {
    var n = clusters.length;
    var order = clusters.map(function (c, i) { c._idx = i; return c; }).sort(function (a, b) {
      if (!!b.sovereign !== !!a.sovereign) return b.sovereign ? 1 : -1;
      if (b.count !== a.count) return b.count - a.count;
      return a._idx - b._idx;
    });
    var GAP = 26;
    order.forEach(function (c) {
      var k = Math.sqrt(Math.max(1, c.count));
      c.radius = clamp(30 + k * 2.6, 34, 120);
      c.dome = clamp(c.radius * 0.26, 10, 30);
    });
    if (n === 1) { order[0].cx = 0; order[0].cz = 0; return; }

    // Decide ring membership
    var rings = [];
    var idx = 0;
    // rings hold 5..8 clusters; first ring sized to count
    while (idx < n) {
      var ringNo = rings.length;
      var cap = ringNo === 0 ? Math.min(n, n <= 8 ? n : 6) : Math.min(n - idx, 6 + ringNo * 3);
      rings.push(order.slice(idx, idx + cap));
      idx += cap;
    }
    var prevOuter = 0;
    rings.forEach(function (ring, ri) {
      var maxR = 0;
      ring.forEach(function (c) { maxR = Math.max(maxR, c.radius); });
      var m = ring.length;
      var ringR;
      if (m === 1 && ri === 0) {
        ring[0].cx = 0; ring[0].cz = 0;
        prevOuter = ring[0].radius + GAP;
        return;
      }
      // radius needed so neighbours on this ring don't touch
      var needNeighbour = m > 1 ? (2 * maxR + GAP) / (2 * Math.sin(Math.PI / m)) : 0;
      ringR = Math.max(needNeighbour, prevOuter + maxR + (ri === 0 ? 0 : GAP));
      if (ri === 0) ringR = Math.max(ringR, maxR * 1.35);
      var phase = -Math.PI / 2 + ri * (Math.PI / Math.max(1, m)) * 0.5;
      ring.forEach(function (c, j) {
        var a = phase + (j / m) * Math.PI * 2;
        c.cx = Math.cos(a) * ringR;
        c.cz = Math.sin(a) * ringR;
      });
      prevOuter = ringR + maxR;
    });
  }

  function mountOrbitalBrain3D(container, opts) {
    opts = opts || {};
    var snap = opts.snapshot || {};
    var landmasses = Array.isArray(snap.landmasses) ? snap.landmasses : [];
    var bridges = Array.isArray(snap.bridges) ? snap.bridges : [];
    var fractalNodes = (snap.fractal && Array.isArray(snap.fractal.nodes)) ? snap.fractal.nodes : [];
    var fractalLinks = (snap.fractal && Array.isArray(snap.fractal.links)) ? snap.fractal.links : [];
    var dnaCells = (snap.dna && Array.isArray(snap.dna.cells)) ? snap.dna.cells : [];
    var dnaBonds = (snap.dna && Array.isArray(snap.dna.bonds)) ? snap.dna.bonds : [];

    // 1. Build canonical cluster anchors on the XZ orbital disc
    var validClusters = {};
    var clusterMap = {};
    var clusters = [];

    // Balanced organic layout on the orbital plane (y = 0)
    var PRESET_POS = {
      silas:         { x: -32,  z: -24,  r: 84,  dome: 26 },
      confessionals: { x: 112,  z: 74,   r: 142, dome: 32 },
      sigil:         { x: -168, z: 68,   r: 88,  dome: 24 },
      music:         { x: -152, z: -116, r: 72,  dome: 20 },
      history:       { x: 156,  z: -118, r: 62,  dome: 18 },
      science:       { x: 18,   z: -178, r: 64,  dome: 18 }
    };

    for (var li = 0; li < landmasses.length; li++) {
      var lm = landmasses[li];
      var lid = lm.id;
      validClusters[lid] = true;
      var preset = PRESET_POS[lid] || { x: 0, z: 0, r: 68, dome: 20 };
      var cl = {
        id: lid,
        name: lm.name || lid,
        subtitle: lm.subtitle || "",
        color: lm.color || "#8fa2c9",
        sovereign: !!lm.sovereign,
        cx: preset.x,
        cz: preset.z,
        radius: preset.r,
        dome: preset.dome,
        particles: [],
        count: 0,
        dnaCount: 0,
        bridgeCount: lm.bridge_count || 0
      };
      clusters.push(cl);
      clusterMap[lid] = cl;
    }

    // 2. Collect all live particles (fractal.nodes + dna.cells)
    var particles = [];
    var particleById = {};

    for (var fi = 0; fi < fractalNodes.length; fi++) {
      var fn = fractalNodes[fi];
      var cid = resolveClusterId(fn.corpus, validClusters);
      var clObj = clusterMap[cid];
      if (!clObj) continue;
      var p = {
        id: fn.id,
        source: "fractal",
        title: fn.name || fn.id,
        subtitle: fn.subtitle || "",
        corpus: fn.corpus || cid,
        clusterId: cid,
        kind: fn.kind || "node",
        tier: String(fn.tier || fn.proof_tier || "").toUpperCase(),
        isDna: false,
        isHub: fn.kind === "corpus" || fn.kind === "group" || fn.kind === "theme",
        color: fn.color || clObj.color,
        x: 0, y: 0, z: 0,
        size: 1.5,
        tintMode: 0,
        searchBlob: ((fn.name || "") + " " + (fn.subtitle || "") + " " + (fn.corpus || "") + " " + (fn.kind || "") + " " + (fn.tier || "")).toLowerCase(),
        matched: true,
        sx: 0, sy: 0, depth: 0, scale: 1
      };
      particles.push(p);
      particleById[p.id] = p;
      clObj.particles.push(p);
      clObj.count++;
    }

    for (var di = 0; di < dnaCells.length; di++) {
      var dc = dnaCells[di];
      var dcid = resolveClusterId(dc.corpus, validClusters);
      var dclObj = clusterMap[dcid];
      if (!dclObj) continue;
      var dp = {
        id: dc.id,
        source: "dna",
        title: dc.title || dc.id,
        subtitle: dc.summary || "",
        corpus: dc.corpus || dcid,
        clusterId: dcid,
        kind: "dna-cell",
        rail: dc.rail || "",
        tier: String(dc.proof_tier || "").toUpperCase(),
        sourceUrl: dc.source_url || "",
        isDna: true,
        isHub: dc.rail === "ANCHOR",
        color: dclObj.color,
        x: 0, y: 0, z: 0,
        size: 1.9,
        tintMode: 1,
        searchBlob: ((dc.title || "") + " " + (dc.summary || "") + " " + (dc.corpus || "") + " " + (dc.proof_tier || "") + " " + (dc.rail || "") + " dna cell").toLowerCase(),
        matched: true,
        sx: 0, sy: 0, depth: 0, scale: 1
      };
      particles.push(dp);
      particleById[dp.id] = dp;
      dclObj.particles.push(dp);
      dclObj.count++;
      dclObj.dnaCount++;
    }

    // 2b. Layout: keep the hand-tuned Pass 7 arrangement only for the exact original six;
    // any other corpus set (e.g. 12-18+ expanded topical corpora) gets a computed
    // concentric orbital layout sized by item count, with distinct colors.
    var ORIGINAL_SIX = ["silas", "science", "history", "music", "sigil", "confessionals"];
    var usePreset = clusters.length === 6 && ORIGINAL_SIX.every(function (k) { return !!validClusters[k]; });
    var sceneExtent = 360;
    if (!usePreset && clusters.length) {
      layoutOrbitalClusters(clusters);
    }
    ensureDistinctClusterColors(clusters);
    (function () {
      var ext = 0;
      clusters.forEach(function (c) {
        ext = Math.max(ext, Math.sqrt(c.cx * c.cx + c.cz * c.cz) + c.radius + 14);
      });
      sceneExtent = Math.max(360, ext);
    })();
    var fitFactor = 360 / sceneExtent;

    // 3. Position each cluster's particles in concentric terraced orbital rings (Company Brain signature!)
    var GOLDEN_ANGLE = 2.399963229728653;
    for (var ci = 0; ci < clusters.length; ci++) {
      var clu = clusters[ci];
      var list = clu.particles;
      // Sort hubs & DNA anchors toward inner rings, fractal items spiraling outward
      list.sort(function (a, b) {
        var sa = (a.isHub ? 0 : (a.isDna ? 1 : 2));
        var sb = (b.isHub ? 0 : (b.isDna ? 1 : 2));
        if (sa !== sb) return sa - sb;
        return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
      });
      var n = list.length;
      // Number of crisp concentric rings inside this cluster
      var ringCount = Math.max(4, Math.min(18, Math.round(Math.sqrt(n) * 0.52)));
      for (var pi = 0; pi < n; pi++) {
        var pt = list[pi];
        var h1 = hashStr(pt.id + ":r");
        var h2 = hashStr(pt.id + ":a");
        var h3 = hashStr(pt.id + ":t");

        if (pi === 0) {
          pt.x = clu.cx;
          pt.z = clu.cz;
          pt.y = clu.dome + 4;
          pt.size = 2.7;
        } else {
          // Quantize radius onto terraced concentric rings with subtle organic jitter
          var tNorm = Math.sqrt((pi + 0.5) / Math.max(1, n));
          var ringIdx = Math.min(ringCount - 1, Math.floor(tNorm * ringCount));
          var ringFrac = (ringIdx + 0.65) / ringCount;
          var jitterR = (h1 - 0.5) * (clu.radius / ringCount) * 0.34;
          var rad = clamp(ringFrac * clu.radius + jitterR, 5, clu.radius * 1.04);

          // Evenly distribute angle along each ring with slight deterministic phase
          var theta = pi * GOLDEN_ANGLE + (h2 - 0.5) * 0.14;
          pt.x = clu.cx + Math.cos(theta) * rad;
          pt.z = clu.cz + Math.sin(theta) * rad;

          // Subtle dome/amphitheater elevation + gentle DNA lift
          var domeY = Math.cos(ringFrac * Math.PI * 0.5) * clu.dome;
          pt.y = domeY + (pt.isDna ? (4 + h1 * 7) : ((h2 - 0.5) * 3.2));
          pt.size = pt.isHub ? 2.3 : (pt.isDna ? 1.85 : (1.18 + h1 * 0.72));
        }

        // Visual palette mix matching Company Brain:
        // 0 = crisp luminous warm white, 1 = soft rose-blush, 2 = corpus-tinted jewel
        if (pt.isDna) {
          pt.tintMode = h3 < 0.55 ? 1 : (h3 < 0.80 ? 0 : 2);
        } else {
          pt.tintMode = h3 < 0.54 ? 0 : (h3 < 0.78 ? 1 : 2);
        }
      }
    }

    // 4. Build all live links (bridges + fractal.links + dna.bonds)
    var links = [];
    var linksByNode = {};
    var linksByCluster = {};

    function registerLink(lk) {
      links.push(lk);
      if (lk.a) {
        if (!linksByNode[lk.a.id]) linksByNode[lk.a.id] = [];
        linksByNode[lk.a.id].push(lk);
      }
      if (lk.b) {
        if (!linksByNode[lk.b.id]) linksByNode[lk.b.id] = [];
        linksByNode[lk.b.id].push(lk);
      }
      if (lk.fromCluster) {
        if (!linksByCluster[lk.fromCluster]) linksByCluster[lk.fromCluster] = [];
        linksByCluster[lk.fromCluster].push(lk);
      }
      if (lk.toCluster && lk.toCluster !== lk.fromCluster) {
        if (!linksByCluster[lk.toCluster]) linksByCluster[lk.toCluster] = [];
        linksByCluster[lk.toCluster].push(lk);
      }
    }

    // 4a. Bridges
    for (var bi = 0; bi < bridges.length; bi++) {
      var br = bridges[bi];
      var fc = resolveClusterId(br.from_corpus, validClusters);
      var tc = resolveClusterId(br.to_corpus, validClusters);
      var clA = clusterMap[fc];
      var clB = clusterMap[tc];
      if (!clA || !clB) continue;
      // Pick deterministic representative particle near the inner ring of each cluster
      var pA = clA.particles[Math.min(clA.particles.length - 1, Math.floor(hashStr(br.id + ":a") * Math.min(24, clA.particles.length)))] || null;
      var pB = clB.particles[Math.min(clB.particles.length - 1, Math.floor(hashStr(br.id + ":b") * Math.min(24, clB.particles.length)))] || null;
      if (!pA || !pB) continue;
      registerLink({
        id: br.id,
        kind: "bridge",
        a: pA,
        b: pB,
        fromCluster: fc,
        toCluster: tc,
        crossCluster: fc !== tc,
        tier: String(br.tier || "CANDIDATE").toUpperCase(),
        label: (br.from_label || fc) + " ↔ " + (br.to_label || tc),
        priority: 3
      });
    }

    // 4b. Fractal links
    for (var fli = 0; fli < fractalLinks.length; fli++) {
      var fl = fractalLinks[fli];
      var fa = particleById[fl.a];
      var fb = particleById[fl.b];
      if (!fa || !fb) continue;
      registerLink({
        id: fl.id || ("fl-" + fli),
        kind: "fractal",
        a: fa,
        b: fb,
        fromCluster: fa.clusterId,
        toCluster: fb.clusterId,
        crossCluster: fa.clusterId !== fb.clusterId,
        tier: String(fl.tier || "CANDIDATE").toUpperCase(),
        label: fl.label || "",
        priority: fa.clusterId !== fb.clusterId ? 2 : 1
      });
    }

    // 4c. DNA bonds
    for (var dbi = 0; dbi < dnaBonds.length; dbi++) {
      var db = dnaBonds[dbi];
      var da = particleById[db.from_cell];
      var dbNode = particleById[db.to_cell];
      if (!da || !dbNode) continue;
      registerLink({
        id: db.id || ("db-" + dbi),
        kind: "dna",
        a: da,
        b: dbNode,
        fromCluster: da.clusterId,
        toCluster: dbNode.clusterId,
        crossCluster: da.clusterId !== dbNode.clusterId,
        tier: String(db.tier || "CANDIDATE").toUpperCase(),
        label: db.matched_term || db.bond_type || "",
        priority: da.clusterId !== dbNode.clusterId ? 2 : 1
      });
    }

    var totalItems = particles.length;
    var totalLinks = links.length;
    var matchedItems = totalItems;
    var filterActive = false;

    // Pre-select ambient resting arcs (all 21 bridges + up to 90 cross-cluster DNA/fractal arcs)
    var ambientArcs = [];
    for (var ai = 0; ai < links.length; ai++) {
      if (links[ai].kind === "bridge") ambientArcs.push(links[ai]);
    }
    var crossCount = 0;
    for (var ai2 = 0; ai2 < links.length && crossCount < 85; ai2++) {
      if (links[ai2].kind !== "bridge" && links[ai2].crossCluster) {
        ambientArcs.push(links[ai2]);
        crossCount++;
      }
    }

    // 5. DOM Structure (folded cleanly inside container — zero extra floating panels!)
    container.innerHTML = "";
    container.classList.add("orb3d-host");

    var canvas = document.createElement("canvas");
    canvas.className = "orb3d-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "3D Orbital Brain Atlas: " + totalItems + " live items and " + totalLinks + " live links across " + clusters.length + " corpus clusters");
    container.appendChild(canvas);

    // Top-right subtle live readout (Company Brain style: "2,884 items · 583 links")
    var readout = document.createElement("div");
    readout.className = "orb3d-readout";
    readout.textContent = totalItems.toLocaleString() + " items · " + totalLinks.toLocaleString() + " links";
    container.appendChild(readout);

    // Subtle top-center interaction hint (auto-fades on first interaction)
    var topHint = document.createElement("div");
    topHint.className = "orb3d-top-hint";
    topHint.textContent = "Drag to orbit · Shift+drag to pan · Scroll to zoom · Click cluster or particle";
    container.appendChild(topHint);

    // Collision Spotlight banner (shown when jumping from Collisions lens)
    var spotlightBar = document.createElement("div");
    spotlightBar.className = "orb3d-spotlight-bar";
    spotlightBar.hidden = true;
    container.appendChild(spotlightBar);

    // Bottom-left frosted camera pill (Overview | Orbit | Pan | Arcs | Spin | − +)
    var hud = document.createElement("div");
    hud.className = "orb3d-hud";
    hud.setAttribute("role", "toolbar");
    hud.setAttribute("aria-label", "Orbital Brain camera controls");
    hud.innerHTML =
      '<button type="button" class="h3d-btn active" data-orb-nav="overview" title="Reset to angled orbital overview">Overview</button>' +
      '<button type="button" class="h3d-btn" data-orb-nav="orbit" title="Drag to orbit in 3D">Orbit</button>' +
      '<button type="button" class="h3d-btn" data-orb-nav="pan" title="Drag to pan across the orbital disc">Pan</button>' +
      '<span class="h3d-sep" aria-hidden="true"></span>' +
      '<button type="button" class="h3d-btn active" data-orb-arcs="1" aria-pressed="true" title="Toggle cross-corpus collision arcs">⚡ Arcs</button>' +
      '<button type="button" class="h3d-btn" data-orb-spin="1" aria-pressed="false" title="Toggle optional gentle rotation">▶ Spin</button>' +
      '<span class="h3d-sep" aria-hidden="true"></span>' +
      '<button type="button" class="h3d-btn orb3d-zoom-btn" data-orb-zoom="out" title="Zoom out" aria-label="Zoom out">&minus;</button>' +
      '<button type="button" class="h3d-btn orb3d-zoom-btn" data-orb-zoom="in" title="Zoom in" aria-label="Zoom in">+</button>';
    container.appendChild(hud);

    // Hover tooltip (reuses existing .helix3d-tooltip)
    var tip = document.createElement("div");
    tip.className = "helix3d-tooltip";
    tip.hidden = true;
    container.appendChild(tip);

    // 6. Camera & Interaction State
    var ctx = canvas.getContext("2d");
    var W = 900, H = 600, DPR = Math.min(window.devicePixelRatio || 1, 2);
    var active = true;
    var destroyed = false;
    var rafId = 0;

    var cam = {
      yaw: -0.36,
      pitch: 0.64,
      zoom: 1.0,
      panX: 0,
      panY: 0,
      tYaw: -0.36,
      tPitch: 0.64,
      tZoom: 1.0,
      tPanX: 0,
      tPanY: 0,
      autoSpin: false,
      navMode: "overview"
    };

    var showCollisionArcs = true;
    var showUnexaminedLeads = false;
    var milkySkyImg = new Image();
    var milkySkyReady = false;
    milkySkyImg.onload = function () { milkySkyReady = true; };
    milkySkyImg.src = "assets/milky-way-sky.jpg";
    var spotlight = null; // { id, fromCorpus, toCorpus, fromLabel, toLabel, tier, color }
    var hoveredClusterId = null;
    var selectedClusterId = opts.selectedClusterId || null;
    var hoveredParticle = null;
    var selectedParticle = opts.selectedNodeId ? (particleById[opts.selectedNodeId] || null) : null;
    var chipRects = [];
    var pulsePhase = 0;
    var interacted = false;

    function updateNavButtons() {
      hud.querySelectorAll("[data-orb-nav]").forEach(function (b) {
        var m = b.getAttribute("data-orb-nav");
        var isOn = m === cam.navMode;
        b.classList.toggle("active", isOn);
        b.setAttribute("aria-pressed", isOn ? "true" : "false");
      });
    }

    function syncOrbToggles() {
      var aBtn = hud.querySelector("[data-orb-arcs]");
      if (aBtn) {
        aBtn.classList.toggle("active", showCollisionArcs);
        aBtn.setAttribute("aria-pressed", showCollisionArcs ? "true" : "false");
      }
      var sBtn = hud.querySelector("[data-orb-spin]");
      if (sBtn) {
        sBtn.classList.toggle("active", cam.autoSpin);
        sBtn.setAttribute("aria-pressed", cam.autoSpin ? "true" : "false");
        sBtn.textContent = cam.autoSpin ? "⏸ Spin" : "▶ Spin";
      }
    }

    function renderSpotlightBanner() {
      if (!spotlight) {
        spotlightBar.hidden = true;
        spotlightBar.innerHTML = "";
        return;
      }
      var cA = clusterMap[spotlight.fromCorpus];
      var cB = clusterMap[spotlight.toCorpus];
      var nA = cA ? cA.name : spotlight.fromCorpus;
      var nB = cB ? cB.name : spotlight.toCorpus;
      spotlightBar.hidden = false;
      spotlightBar.innerHTML =
        '<span>⚡ Spotlighting Collision: <strong>' + nA + '</strong> ↔ <strong>' + nB + '</strong></span>' +
        '<button type="button" class="orb3d-spot-clear" data-spot-clear="1">Clear</button>';
    }

    spotlightBar.addEventListener("click", function (ev) {
      if (ev.target.closest("[data-spot-clear]")) {
        spotlight = null;
        renderSpotlightBanner();
      }
    });

    hud.addEventListener("click", function (ev) {
      var arcsBtn = ev.target.closest("[data-orb-arcs]");
      if (arcsBtn) {
        showCollisionArcs = !showCollisionArcs;
        syncOrbToggles();
        return;
      }
      var spinBtnOrb = ev.target.closest("[data-orb-spin]");
      if (spinBtnOrb) {
        cam.autoSpin = !cam.autoSpin;
        syncOrbToggles();
        return;
      }
      var navBtn = ev.target.closest("[data-orb-nav]");
      if (navBtn) {
        var mode = navBtn.getAttribute("data-orb-nav");
        cam.navMode = mode;
        if (mode === "overview") {
          cam.tPitch = 0.64;
          cam.tZoom = 1.0;
          cam.tPanX = 0;
          cam.tPanY = 0;
        } else if (mode === "pan") {
          cam.autoSpin = false;
          syncOrbToggles();
        }
        updateNavButtons();
        return;
      }
      var zoomBtn = ev.target.closest("[data-orb-zoom]");
      if (zoomBtn) {
        markInteracted();
        var zf = zoomBtn.getAttribute("data-orb-zoom") === "in" ? 1.22 : 1 / 1.22;
        cam.tZoom = clamp(cam.tZoom * zf, 0.55, 2.65);
      }
    });

    function resize() {
      if (destroyed) return;
      var rect = container.getBoundingClientRect();
      W = Math.max(300, Math.round(rect.width || 900));
      H = Math.max(360, Math.round(rect.height || 580));
      DPR = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";
    }

    var ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(container);
    window.addEventListener("resize", resize);
    resize();

    // 3D Perspective projection
    function project(x, y, z, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale) {
      var rx = x * cosY - z * sinY;
      var rz = x * sinY + z * cosY;
      var ry = y * cosP - rz * sinP;
      var rz2 = y * sinP + rz * cosP;
      var depth = rz2 + fov;
      if (depth < 80) depth = 80;
      var sc = (fov / depth) * baseScale;
      return {
        sx: cx + rx * sc,
        sy: cy - ry * sc,
        depth: rz2,
        scale: sc
      };
    }

    function updateReadout() {
      if (filterActive) {
        readout.textContent = matchedItems.toLocaleString() + " / " + totalItems.toLocaleString() + " items · " + totalLinks.toLocaleString() + " links";
      } else {
        readout.textContent = totalItems.toLocaleString() + " items · " + totalLinks.toLocaleString() + " links";
      }
    }

    // Draw concentric architectural orbital guide rings on the XZ plane
    function drawGuideRing(radius, yPos, strokeStyle, lineWidth, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, dashed) {
      ctx.save();
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      if (dashed) ctx.setLineDash([4, 6]);
      ctx.beginPath();
      var steps = 84;
      for (var i = 0; i <= steps; i++) {
        var a = (i / steps) * Math.PI * 2;
        var p = project(Math.cos(a) * radius, yPos, Math.sin(a) * radius, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
        if (i === 0) ctx.moveTo(p.sx, p.sy); else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    function drawNebulaLandmass(clu, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, isHot) {
      var pCenter = project(clu.cx, 0, clu.cz, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
      if (pCenter.sx < -260 || pCenter.sx > W + 260 || pCenter.sy < -260 || pCenter.sy > H + 260) return;

      var radPx = clamp(clu.radius * pCenter.scale * 1.18, 22, 220);
      var weightBoost = clamp(Math.log1p(clu.count || 10) / 7, 0.72, 1.32);
      var baseAlpha = isHot ? 0.34 : 0.21;

      ctx.save();
      // Organic multi-lobe nebula density field (3-4 lobes per landmass with sky showing through gaps)
      var lobes = 4;
      for (var li = 0; li < lobes; li++) {
        var hAngle = hashStr(clu.id + ":la" + li) * Math.PI * 2;
        var hDist = (0.18 + hashStr(clu.id + ":ld" + li) * 0.42) * clu.radius;
        var hSize = (0.62 + hashStr(clu.id + ":ls" + li) * 0.55) * radPx * weightBoost;
        var lp = project(clu.cx + Math.cos(hAngle) * hDist, 0, clu.cz + Math.sin(hAngle) * hDist, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
        var grad = ctx.createRadialGradient(lp.sx, lp.sy, hSize * 0.06, lp.sx, lp.sy, hSize);
        grad.addColorStop(0, rgba(clu.color, baseAlpha * 1.05));
        grad.addColorStop(0.45, rgba(clu.color, baseAlpha * 0.44));
        grad.addColorStop(0.8, rgba(clu.color, baseAlpha * 0.12));
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(lp.sx, lp.sy, hSize * 1.12, hSize * 0.72, (hAngle * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }

      // Luminous inner core nebula
      var coreR = radPx * 0.62 * weightBoost;
      var coreGrad = ctx.createRadialGradient(pCenter.sx, pCenter.sy, 2, pCenter.sx, pCenter.sy, coreR);
      coreGrad.addColorStop(0, rgba(clu.sovereign ? "#ffe7a3" : clu.color, isHot ? 0.42 : 0.25));
      coreGrad.addColorStop(0.55, rgba(clu.color, isHot ? 0.18 : 0.09));
      coreGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.ellipse(pCenter.sx, pCenter.sy, coreR * 1.15, coreR * 0.74, 0, 0, Math.PI * 2);
      ctx.fill();

      // Organic scalloped coastal contour (replaces flat geometric circle)
      ctx.strokeStyle = isHot ? rgba(clu.color, 0.56) : rgba(clu.color, 0.20);
      ctx.lineWidth = isHot ? 1.45 : 0.85;
      ctx.beginPath();
      var steps = 48;
      var p1Seed = hashStr(clu.id + ":c1") * Math.PI * 2;
      var p2Seed = hashStr(clu.id + ":c2") * Math.PI * 2;
      for (var i = 0; i <= steps; i++) {
        var a = (i / steps) * Math.PI * 2;
        var coastMod = 1 + 0.13 * Math.sin(a * 3 + p1Seed) + 0.07 * Math.cos(a * 5 + p2Seed);
        var rC = (clu.radius + 4) * coastMod;
        var p = project(clu.cx + Math.cos(a) * rC, 0, clu.cz + Math.sin(a) * rC, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
        if (i === 0) ctx.moveTo(p.sx, p.sy); else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    function drawArc3D(lk, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, isHot, alphaMult) {
      var a = lk.a, b = lk.b;
      var mx = (a.x + b.x) * 0.5;
      var mz = (a.z + b.z) * 0.5;
      var dx = a.x - b.x, dz = a.z - b.z;
      var dist = Math.sqrt(dx * dx + dz * dz);
      var archY = Math.max(a.y, b.y) + clamp(dist * 0.26, 22, 118);

      var p0 = { sx: a.sx, sy: a.sy };
      var p1 = project(mx, archY, mz, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
      var p2 = { sx: b.sx, sy: b.sy };

      var tierKey = String(lk.tier || "CANDIDATE").toUpperCase();
      var col = TIER_COLORS[tierKey] || (lk.kind === "dna" ? "#f4b8cb" : "#8d99b8");
      var tierWeight = tierKey === "DOCUMENTED" ? 2.4 : (tierKey === "ATTESTED" ? 2.0 : (tierKey === "ASSERTED" ? 1.4 : 0.85));
      var baseAlpha = isHot
        ? 0.88
        : (tierKey === "DOCUMENTED" || tierKey === "ATTESTED" ? 0.54 : (lk.kind === "bridge" ? 0.24 : 0.11));
      var alpha = baseAlpha * alphaMult;
      if (alpha <= 0.015) return;

      ctx.save();
      if (tierKey === "CANDIDATE" && !isHot) ctx.setLineDash([4, 5]);
      // Soft luminous outer aura for weighted bridges
      if (isHot || tierKey === "DOCUMENTED" || tierKey === "ATTESTED" || lk.kind === "bridge") {
        ctx.strokeStyle = rgba(col, Math.min(0.32, alpha * 0.42));
        ctx.lineWidth = (isHot ? 5.2 : 3.2) * (tierWeight * 0.55);
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.quadraticCurveTo(p1.sx, p1.sy, p2.sx, p2.sy);
        ctx.stroke();
      }
      // Crisp luminous arc core
      ctx.strokeStyle = rgba(col, alpha);
      ctx.lineWidth = isHot ? Math.max(1.8, tierWeight * 1.15) : Math.max(0.75, tierWeight * 0.72);
      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      ctx.quadraticCurveTo(p1.sx, p1.sy, p2.sx, p2.sy);
      ctx.stroke();
      ctx.restore();
    }

    function render() {
      if (destroyed) return;
      if (!active) { rafId = 0; return; }

      // Smooth camera easing
      if (cam.autoSpin && !dragging) {
        cam.tYaw += 0.0014;
      }
      cam.yaw += (cam.tYaw - cam.yaw) * 0.12;
      cam.pitch += (cam.tPitch - cam.pitch) * 0.12;
      cam.zoom += (cam.tZoom - cam.zoom) * 0.14;
      cam.panX += (cam.tPanX - cam.panX) * 0.16;
      cam.panY += (cam.tPanY - cam.panY) * 0.16;
      pulsePhase = (pulsePhase + 0.0045) % 1;

      ctx.save();
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

      // 1. Milky Way cosmic sky backdrop showing through the gaps between nebula landmasses
      ctx.clearRect(0, 0, W, H);
      if (milkySkyReady && milkySkyImg.naturalWidth > 0) {
        var imgRatio = milkySkyImg.naturalWidth / milkySkyImg.naturalHeight;
        var canRatio = W / H;
        var dw = W, dh = H, dxImg = 0, dyImg = 0;
        if (canRatio > imgRatio) { dh = W / imgRatio; dyImg = (H - dh) * 0.5; }
        else { dw = H * imgRatio; dxImg = (W - dw) * 0.5; }
        ctx.save();
        ctx.globalAlpha = 0.62;
        ctx.drawImage(milkySkyImg, dxImg, dyImg, dw, dh);
        ctx.restore();
      }
      var bg = ctx.createRadialGradient(W * 0.5, H * 0.46, 30, W * 0.5, H * 0.5, Math.max(W, H) * 0.75);
      bg.addColorStop(0, "rgba(10, 14, 30, 0.34)");
      bg.addColorStop(0.6, "rgba(6, 9, 21, 0.52)");
      bg.addColorStop(1, "rgba(4, 6, 14, 0.76)");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle atmospheric rose-gold & indigo nebula haze behind the orbital disc
      var neb1 = ctx.createRadialGradient(W * 0.56, H * 0.52, 10, W * 0.56, H * 0.52, W * 0.38);
      neb1.addColorStop(0, "rgba(235, 168, 190, 0.085)");
      neb1.addColorStop(0.55, "rgba(178, 141, 255, 0.04)");
      neb1.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, W, H);

      var neb2 = ctx.createRadialGradient(W * 0.34, H * 0.46, 10, W * 0.34, H * 0.46, W * 0.32);
      neb2.addColorStop(0, "rgba(242, 193, 78, 0.065)");
      neb2.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, W, H);

      var sinY = Math.sin(cam.yaw), cosY = Math.cos(cam.yaw);
      var sinP = Math.sin(cam.pitch), cosP = Math.cos(cam.pitch);
      var fov = 920;
      // Scale down proportionally when expanded corpora push the disc past the original extent
      var baseScale = (Math.min(W, H) / 620) * cam.zoom * fitFactor;
      var cx = W * 0.5 + cam.panX;
      var cy = H * 0.53 + cam.panY;

      // 2. Architectural concentric orbital guide rings
      drawGuideRing(0.9861 * sceneExtent, -2, "rgba(255, 255, 255, 0.14)", 1.0, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, false);
      drawGuideRing(0.9444 * sceneExtent, -2, "rgba(255, 255, 255, 0.06)", 0.8, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, true);
      drawGuideRing(0.6528 * sceneExtent, -2, "rgba(255, 255, 255, 0.075)", 0.8, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, false);
      drawGuideRing(0.3389 * sceneExtent, -2, "rgba(242, 193, 78, 0.11)", 0.85, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, false);

      var activeCluster = hoveredClusterId || selectedClusterId;
      for (var cri = 0; cri < clusters.length; cri++) {
        drawNebulaLandmass(clusters[cri], sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, activeCluster === clusters[cri].id);
      }

      // 3. Project all live particles once
      for (var pi = 0; pi < particles.length; pi++) {
        var pt = particles[pi];
        var pr = project(pt.x, pt.y, pt.z, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
        pt.sx = pr.sx;
        pt.sy = pr.sy;
        pt.depth = pr.depth;
        pt.scale = pr.scale;
      }

      // 4. Draw live cross-corpus arcs (respecting Collision Arcs toggle & Spotlight)
      var focusNode = hoveredParticle || selectedParticle;
      if (spotlight && clusterMap[spotlight.fromCorpus] && clusterMap[spotlight.toCorpus]) {
        var cA = clusterMap[spotlight.fromCorpus];
        var cB = clusterMap[spotlight.toCorpus];
        var pSA = project(cA.cx, 12, cA.cz, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
        var pSB = project(cB.cx, 12, cB.cz, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
        var mxS = (cA.cx + cB.cx) * 0.5, mzS = (cA.cz + cB.cz) * 0.5;
        var distS = Math.hypot(cA.cx - cB.cx, cA.cz - cB.cz);
        var pMid = project(mxS, clamp(distS * 0.34, 48, 150), mzS, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
        var sCol = spotlight.color || TIER_COLORS[spotlight.tier] || "#f2c14e";
        ctx.save();
        ctx.strokeStyle = rgba(sCol, 0.28);
        ctx.lineWidth = 8.5;
        ctx.beginPath();
        ctx.moveTo(pSA.sx, pSA.sy);
        ctx.quadraticCurveTo(pMid.sx, pMid.sy, pSB.sx, pSB.sy);
        ctx.stroke();
        ctx.strokeStyle = rgba(sCol, 0.96);
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(pSA.sx, pSA.sy);
        ctx.quadraticCurveTo(pMid.sx, pMid.sy, pSB.sx, pSB.sy);
        ctx.stroke();
        ctx.fillStyle = "#fff6df";
        ctx.beginPath(); ctx.arc(pSA.sx, pSA.sy, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(pSB.sx, pSB.sy, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (showCollisionArcs) {
        if (focusNode) {
          for (var ai0 = 0; ai0 < ambientArcs.length; ai0++) {
            if (ambientArcs[ai0].kind === "bridge") {
              drawArc3D(ambientArcs[ai0], sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, false, 0.45);
            }
          }
          var nodeArcs = linksByNode[focusNode.id] || [];
          for (var na = 0; na < nodeArcs.length; na++) {
            drawArc3D(nodeArcs[na], sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, true, 1.0);
          }
        } else if (activeCluster) {
          for (var ai1 = 0; ai1 < ambientArcs.length; ai1++) {
            drawArc3D(ambientArcs[ai1], sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, false, 0.30);
          }
          var clArcs = linksByCluster[activeCluster] || [];
          var maxHot = Math.min(clArcs.length, 95);
          for (var ca = 0; ca < maxHot; ca++) {
            if (clArcs[ca].crossCluster || clArcs[ca].kind === "bridge") {
              drawArc3D(clArcs[ca], sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, true, 1.0);
            }
          }
        } else {
          for (var ai2 = 0; ai2 < ambientArcs.length; ai2++) {
            drawArc3D(ambientArcs[ai2], sinY, cosY, sinP, cosP, fov, cx, cy, baseScale, false, filterActive ? 0.42 : 1.0);
          }
        }
      }

      // 5. Render all 2,884 live particles in 3 blazing-fast passes (dimmed -> normal -> bright/focused)
      var dimList = [];
      var normList = [];
      var hotList = [];

      for (var p2 = 0; p2 < particles.length; p2++) {
        var item = particles[p2];
        if (item.sx < -20 || item.sx > W + 20 || item.sy < -20 || item.sy > H + 20) continue;
        var itemTier = String(item.tier || "CANDIDATE").toUpperCase();
        var isPicked = (item === hoveredParticle || item === selectedParticle);
        // Density control (I5): hide unexamined leads by default unless hub/DNA/picked/search-matched
        if (!showUnexaminedLeads && itemTier === "CANDIDATE" && !item.isHub && !item.isDna && !isPicked && !(filterActive && item.matched)) {
          continue;
        }
        var inActiveCluster = activeCluster ? (item.clusterId === activeCluster) : false;

        if (isPicked) {
          hotList.push(item);
        } else if (spotlight) {
          if (item.clusterId === spotlight.fromCorpus || item.clusterId === spotlight.toCorpus) {
            if (item.isHub) hotList.push(item); else normList.push(item);
          } else {
            dimList.push(item);
          }
        } else if (filterActive) {
          if (item.matched) hotList.push(item); else dimList.push(item);
        } else if (activeCluster) {
          if (inActiveCluster) normList.push(item); else dimList.push(item);
        } else {
          if (item.isHub || itemTier === "DOCUMENTED" || itemTier === "ATTESTED") hotList.push(item); else normList.push(item);
        }
      }

      // Pass A: dimmed particles
      for (var iA = 0; iA < dimList.length; iA++) {
        var pA = dimList[iA];
        var degA = (linksByNode[pA.id] && linksByNode[pA.id].length) || 0;
        var wScaleA = 1 + Math.min(1.2, Math.log1p(degA) * 0.35);
        var rA = Math.max(0.85, pA.size * pA.scale * 0.78 * wScaleA);
        ctx.fillStyle = "rgba(180, 194, 224, 0.14)";
        ctx.beginPath();
        ctx.arc(pA.sx, pA.sy, rA, 0, Math.PI * 2);
        ctx.fill();
      }

      // Pass B: normal particles — size encodes weight/connections, color encodes evidence grade
      for (var iB = 0; iB < normList.length; iB++) {
        var pB = normList[iB];
        var depthFade = clamp(1.08 - (pB.depth + 340) / 1150, 0.38, 1.0);
        var degB = (linksByNode[pB.id] && linksByNode[pB.id].length) || 0;
        var wScaleB = 1 + Math.min(1.5, Math.log1p(degB) * 0.42);
        var rB = Math.max(1.15, pB.size * pB.scale * 0.94 * wScaleB);
        var gradeColB = TIER_COLORS[String(pB.tier || "CANDIDATE").toUpperCase()] || pB.color;
        ctx.fillStyle = rgba(gradeColB, 0.86 * depthFade);
        ctx.beginPath();
        ctx.arc(pB.sx, pB.sy, rB, 0, Math.PI * 2);
        ctx.fill();
      }

      // Pass C: hubs, verified/cited facts, search matches, and hovered/selected particles
      for (var iC = 0; iC < hotList.length; iC++) {
        var pC = hotList[iC];
        var isExact = (pC === hoveredParticle || pC === selectedParticle);
        var degC = (linksByNode[pC.id] && linksByNode[pC.id].length) || 0;
        var wScaleC = 1 + Math.min(1.6, Math.log1p(degC) * 0.45);
        var rC = Math.max(1.8, pC.size * pC.scale * wScaleC * (isExact ? 1.7 : (filterActive ? 1.3 : 1.1)));
        var gradeColC = TIER_COLORS[String(pC.tier || "CANDIDATE").toUpperCase()] || pC.color;
        var colC = isExact ? "#ffffff" : gradeColC;

        ctx.fillStyle = rgba(isExact ? "#f2c14e" : gradeColC, isExact ? 0.38 : 0.24);
        ctx.beginPath();
        ctx.arc(pC.sx, pC.sy, rC * (isExact ? 3.2 : 2.2), 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = colC;
        ctx.beginPath();
        ctx.arc(pC.sx, pC.sy, rC, 0, Math.PI * 2);
        ctx.fill();

        if (isExact) {
          ctx.strokeStyle = "rgba(242, 193, 78, 0.94)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(pC.sx, pC.sy, rC * 2.1, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 6. Floating dark frosted cluster label chips (collision-resolved for any corpus count)
      chipRects = [];
      var placed = [];
      var dense = W < 560 && clusters.length > 8;
      var compact = clusters.length > 10 || W < 560;
      var chipFont = dense ? 9 : (compact ? (W < 560 ? 10 : 10.5) : 11.5);
      var chipH = dense ? 17 : (compact ? 20 : 24);
      ctx.font = "600 " + chipFont + "px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      var maxLabelW = dense ? 70 : (W < 560 ? 92 : 150);

      function chipHits(x, y, w, h) {
        for (var pl = 0; pl < placed.length; pl++) {
          var r0 = placed[pl];
          if (!(x + w + 4 < r0.x || x > r0.x + r0.w + 4 || y + h + 3 < r0.y || y > r0.y + r0.h + 3)) return true;
        }
        return false;
      }

      // Sort clusters front-to-back so front chips get priority
      var sortedClusters = clusters.map(function (c) {
        var pr = project(c.cx, c.dome + 26, c.cz, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
        return { clu: c, sx: pr.sx, sy: pr.sy, depth: pr.depth };
      }).sort(function (a, b) { return a.depth - b.depth; });

      for (var sci = 0; sci < sortedClusters.length; sci++) {
        var scItem = sortedClusters[sci];
        var c = scItem.clu;
        var isChipHot = (hoveredClusterId === c.id || selectedClusterId === c.id);
        // Q4: Do not pile off-screen cluster labels against the viewport edge when zoomed in
        if (!isChipHot && (scItem.sx < -28 || scItem.sx > W + 28 || scItem.sy < 12 || scItem.sy > H + 20)) continue;
        var edgeMargin = Math.min(scItem.sx, W - scItem.sx, scItem.sy - 28, H - scItem.sy - 30);
        var edgeAlpha = isChipHot ? 1.0 : clamp(edgeMargin / 34, 0.25, 1.0);
        var labelText = c.name;
        while (labelText.length > 3 && ctx.measureText(labelText).width > maxLabelW) labelText = labelText.slice(0, -1);
        if (labelText !== c.name) labelText = labelText.replace(/\s+$/, "") + "…";
        var countText = c.count.toLocaleString();
        var lw = ctx.measureText(labelText).width;
        var cw = ctx.measureText(countText).width;
        var pw = dense ? Math.round(9 + 5 + 5 + lw + 8) : Math.round(12 + 7 + 7 + lw + 10 + cw + 11);
        var ph = chipH;

        var x0 = clamp(Math.round(scItem.sx - pw * 0.5), 12, Math.max(12, W - pw - 12));
        var y0 = clamp(Math.round(scItem.sy - ph * 0.5), 36, H - ph - 50);
        var bx = x0, by = y0;
        if (chipHits(bx, by, pw, ph)) {
          // Spiral search for the nearest free slot (up, down, sideways)
          var found = false;
          var stepY = ph + 4;
          for (var ring = 1; ring <= 14 && !found; ring++) {
            var cands = [];
            for (var k = -ring; k <= ring; k++) {
              cands.push([0, -ring * stepY + 0]);
              cands.push([k * (pw * 0.35), -ring * stepY]);
              cands.push([k * (pw * 0.35), ring * stepY]);
            }
            cands.push([-ring * (pw * 0.3), 0]);
            cands.push([ring * (pw * 0.3), 0]);
            cands.sort(function (a, b2) { return (a[0] * a[0] + a[1] * a[1]) - (b2[0] * b2[0] + b2[1] * b2[1]); });
            for (var ci2 = 0; ci2 < cands.length; ci2++) {
              var tx = Math.round(x0 + cands[ci2][0]);
              var ty = Math.round(y0 + cands[ci2][1]);
              if (tx < 6 || tx + pw > W - 6 || ty < 36 || ty + ph > H - 50) continue;
              if (!chipHits(tx, ty, pw, ph)) { bx = tx; by = ty; found = true; break; }
            }
          }
        }

        placed.push({ x: bx, y: by, w: pw, h: ph });
        chipRects.push({ id: c.id, clu: c, x: bx, y: by, w: pw, h: ph });

        // Subtle stem line down to cluster crown
        var crown = project(c.cx, c.dome + 4, c.cz, sinY, cosY, sinP, cosP, fov, cx, cy, baseScale);
        ctx.save();
        ctx.globalAlpha = edgeAlpha;
        ctx.strokeStyle = isChipHot ? rgba(c.color, 0.72) : "rgba(255, 255, 255, 0.16)";
        ctx.lineWidth = isChipHot ? 1.2 : 0.8;
        ctx.beginPath();
        ctx.moveTo(bx + pw * 0.5, by + ph);
        ctx.lineTo(crown.sx, crown.sy);
        ctx.stroke();

        // Dark frosted pill chip
        drawRoundedRect(ctx, bx, by, pw, ph, 7);
        ctx.fillStyle = isChipHot ? "rgba(18, 24, 44, 0.94)" : "rgba(10, 14, 26, 0.82)";
        ctx.fill();
        ctx.strokeStyle = isChipHot ? rgba(c.color, 0.88) : "rgba(255, 255, 255, 0.17)";
        ctx.lineWidth = isChipHot ? 1.4 : 0.9;
        ctx.stroke();

        // Corpus color dot
        ctx.fillStyle = c.color;
        ctx.beginPath();
        ctx.arc(bx + (dense ? 9 : 12), by + ph * 0.5, dense ? 3 : 3.5, 0, Math.PI * 2);
        ctx.fill();

        // Label text
        ctx.fillStyle = isChipHot ? "#ffffff" : "#eef2ff";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(labelText, bx + (dense ? 16 : 21), by + ph * 0.5 + 0.5);

        // Muted live count
        if (!dense) {
          ctx.fillStyle = isChipHot ? rgba(c.color, 0.95) : "rgba(186, 199, 232, 0.72)";
          ctx.textAlign = "right";
          ctx.fillText(countText, bx + pw - 9, by + ph * 0.5 + 0.5);
        }
        ctx.restore();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    }

    // 7. Pointer Hit-Testing & Drag/Zoom Controls
    function hitTestChip(mx, my) {
      for (var i = chipRects.length - 1; i >= 0; i--) {
        var r = chipRects[i];
        if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h) {
          return r;
        }
      }
      return null;
    }

    function hitTestParticle(mx, my) {
      var best = null;
      var bestDist = 11 * 11;
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        if (filterActive && !p.matched) continue;
        var dx = p.sx - mx;
        var dy = p.sy - my;
        var d2 = dx * dx + dy * dy;
        if (d2 < bestDist) {
          bestDist = d2;
          best = p;
        }
      }
      return best;
    }

    function updateTooltip(mx, my) {
      if (hoveredClusterId) {
        var cl = clusterMap[hoveredClusterId];
        if (cl) {
          tip.innerHTML =
            '<div class="h3d-tip-kicker" style="color:' + cl.color + '">' + (cl.sovereign ? 'CORE ANCHOR CORPUS' : 'CORPUS') + '</div>' +
            '<div class="h3d-tip-title">' + truncate(cl.name, 48) + '</div>' +
            '<div class="h3d-tip-sub">' + cl.count.toLocaleString() + ' items' + (cl.dnaCount ? ' · ' + cl.dnaCount + ' DNA cells' : '') + ' · Click for Summary · Double-click to Dive Inside Cell</div>';
          tip.hidden = false;
          var tx = clamp(mx + 14, 10, W - 270);
          var ty = clamp(my - 14, 10, H - 90);
          tip.style.transform = "translate(" + Math.round(tx) + "px," + Math.round(ty) + "px)";
          return;
        }
      }
      if (hoveredParticle) {
        var hp = hoveredParticle;
        var lCount = (linksByNode[hp.id] || []).length;
        tip.innerHTML =
          '<div class="h3d-tip-kicker" style="color:' + hp.color + '">' +
            (hp.isDna ? ('DNA CELL · ' + hp.corpus.toUpperCase()) : (hp.corpus.toUpperCase() + ' · ' + hp.kind.toUpperCase())) +
            (hp.tier ? ' · ' + plainTier(hp.tier) : '') +
          '</div>' +
          '<div class="h3d-tip-title">' + truncate(hp.title, 72) + '</div>' +
          '<div class="h3d-tip-sub">' +
            (lCount ? (lCount + ' live link' + (lCount === 1 ? '' : 's') + ' · ') : '') +
            'Click to inspect' +
          '</div>';
        tip.hidden = false;
        var tx2 = clamp(mx + 14, 10, W - 270);
        var ty2 = clamp(my - 14, 10, H - 95);
        tip.style.transform = "translate(" + Math.round(tx2) + "px," + Math.round(ty2) + "px)";
        return;
      }
      tip.hidden = true;
    }

    var dragging = false;
    var dragMoved = false;
    var lastX = 0, lastY = 0;
    var pinchDist = 0;

    function markInteracted() {
      if (!interacted) {
        interacted = true;
        topHint.classList.add("faded");
      }
    }

    canvas.addEventListener("dblclick", function (ev) {
      var rect = canvas.getBoundingClientRect();
      var mx = ev.clientX - rect.left;
      var my = ev.clientY - rect.top;
      var chip = hitTestChip(mx, my);
      if (chip && opts.onDblClickCluster) {
        opts.onDblClickCluster(chip.id);
        return;
      }
      var part = hitTestParticle(mx, my);
      if (part && opts.onDblClickNode) {
        opts.onDblClickNode(part);
      }
    });

    canvas.addEventListener("pointerdown", function (ev) {
      if (ev.button !== 0) return;
      markInteracted();
      dragging = true;
      dragMoved = false;
      lastX = ev.clientX;
      lastY = ev.clientY;
      canvas.setPointerCapture(ev.pointerId);
      canvas.style.cursor = (cam.navMode === "pan" || ev.shiftKey) ? "grabbing" : "grabbing";
    });

    canvas.addEventListener("pointermove", function (ev) {
      var rect = canvas.getBoundingClientRect();
      var mx = ev.clientX - rect.left;
      var my = ev.clientY - rect.top;

      if (dragging) {
        var dx = ev.clientX - lastX;
        var dy = ev.clientY - lastY;
        if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
        lastX = ev.clientX;
        lastY = ev.clientY;

        if (cam.navMode === "pan" || ev.shiftKey) {
          cam.tPanX = clamp(cam.tPanX + dx, -380, 380);
          cam.tPanY = clamp(cam.tPanY + dy, -280, 280);
          cam.autoSpin = false;
        } else {
          cam.tYaw += dx * 0.0068;
          cam.tPitch = clamp(cam.tPitch + dy * 0.0055, 0.16, 1.38);
          cam.autoSpin = false;
          if (cam.navMode === "overview") {
            cam.navMode = "orbit";
            updateNavButtons();
          }
        }
        tip.hidden = true;
        return;
      }

      var chip = hitTestChip(mx, my);
      if (chip) {
        hoveredClusterId = chip.id;
        hoveredParticle = null;
        canvas.style.cursor = "pointer";
      } else {
        hoveredClusterId = null;
        hoveredParticle = hitTestParticle(mx, my);
        canvas.style.cursor = hoveredParticle ? "pointer" : (cam.navMode === "pan" ? "grab" : "grab");
      }
      updateTooltip(mx, my);
    });

    canvas.addEventListener("pointerup", function (ev) {
      if (!dragging) return;
      dragging = false;
      try { canvas.releasePointerCapture(ev.pointerId); } catch (e) {}
      canvas.style.cursor = "grab";

      if (!dragMoved) {
        var rect = canvas.getBoundingClientRect();
        var mx = ev.clientX - rect.left;
        var my = ev.clientY - rect.top;
        var chip = hitTestChip(mx, my);
        if (chip) {
          selectedClusterId = chip.id;
          selectedParticle = null;
          cam.autoSpin = false;
          if (typeof opts.onSelectCluster === "function") opts.onSelectCluster(chip.id);
          return;
        }
        var pt = hitTestParticle(mx, my);
        if (pt) {
          selectedParticle = pt;
          selectedClusterId = pt.clusterId;
          cam.autoSpin = false;
          if (typeof opts.onSelectNode === "function") {
            opts.onSelectNode(pt, linksByNode[pt.id] || []);
          }
          return;
        }
      }
    });

    canvas.addEventListener("pointerleave", function () {
      if (!dragging) {
        hoveredClusterId = null;
        hoveredParticle = null;
        tip.hidden = true;
      }
    });

    canvas.addEventListener("wheel", function (ev) {
      ev.preventDefault();
      markInteracted();
      var factor = ev.deltaY > 0 ? 0.91 : 1.10;
      cam.tZoom = clamp(cam.tZoom * factor, 0.55, 2.65);
    }, { passive: false });

    canvas.addEventListener("dblclick", function () {
      cam.navMode = "overview";
      cam.tPitch = 0.64;
      cam.tZoom = 1.0;
      cam.tPanX = 0;
      cam.tPanY = 0;
      cam.autoSpin = false;
      spotlight = null;
      renderSpotlightBanner();
      selectedClusterId = null;
      selectedParticle = null;
      updateNavButtons();
      syncOrbToggles();
    });

    // Two-finger touch pinch zoom
    canvas.addEventListener("touchstart", function (ev) {
      if (ev.touches.length === 2) {
        var dx = ev.touches[0].clientX - ev.touches[1].clientX;
        var dy = ev.touches[0].clientY - ev.touches[1].clientY;
        pinchDist = Math.sqrt(dx * dx + dy * dy);
      }
    }, { passive: true });
    canvas.addEventListener("touchmove", function (ev) {
      if (ev.touches.length === 2 && pinchDist > 0) {
        var dx = ev.touches[0].clientX - ev.touches[1].clientX;
        var dy = ev.touches[0].clientY - ev.touches[1].clientY;
        var nd = Math.sqrt(dx * dx + dy * dy);
        if (nd > 10) {
          cam.tZoom = clamp(cam.tZoom * (nd / pinchDist), 0.55, 2.65);
          pinchDist = nd;
        }
      }
    }, { passive: true });

    // Start RAF loop
    rafId = window.requestAnimationFrame(render);

    return {
      setFilter: function (f) {
        f = f || {};
        var q = String(f.query || "").trim().toLowerCase();
        var corpus = String(f.corpus || "ALL").toLowerCase();
        var kind = String(f.kind || "ALL").toLowerCase();
        var tier = String(f.tier || "ALL").toUpperCase();

        filterActive = !!(q || corpus !== "all" || kind !== "all" || tier !== "ALL");
        matchedItems = 0;
        for (var i = 0; i < particles.length; i++) {
          var p = particles[i];
          var ok = true;
          if (corpus !== "all" && p.corpus.toLowerCase() !== corpus && p.clusterId !== corpus) ok = false;
          if (ok && kind !== "all" && p.kind.toLowerCase() !== kind) ok = false;
          if (ok && tier !== "ALL" && p.tier !== tier) ok = false;
          if (ok && q && p.searchBlob.indexOf(q) === -1) ok = false;
          p.matched = ok;
          if (ok) matchedItems++;
        }
        updateReadout();
      },
      setSelectedCluster: function (cid) {
        selectedClusterId = cid || null;
        if (!cid) selectedParticle = null;
      },
      setSelectedNode: function (nid) {
        selectedParticle = nid ? (particleById[nid] || null) : null;
        if (selectedParticle) selectedClusterId = selectedParticle.clusterId;
      },
      setShowUnexamined: function (val) {
        showUnexaminedLeads = !!val;
      },
      setShowCollisionArcs: function (val) {
        showCollisionArcs = !!val;
        syncOrbToggles();
      },
      spotlightBridge: function (b) {
        if (!b || !b.fromCorpus || !b.toCorpus) return;
        spotlight = {
          id: b.id || "",
          fromCorpus: b.fromCorpus,
          toCorpus: b.toCorpus,
          fromLabel: b.fromLabel || "",
          toLabel: b.toLabel || "",
          tier: b.tier || "CANDIDATE",
          color: b.tierColor || TIER_COLORS[b.tier] || "#f2c14e"
        };
        showCollisionArcs = true;
        selectedClusterId = null;
        selectedParticle = null;
        cam.autoSpin = false;
        var cA = clusterMap[b.fromCorpus], cB = clusterMap[b.toCorpus];
        if (cA && cB) {
          var mx = (cA.cx + cB.cx) * 0.5, mz = (cA.cz + cB.cz) * 0.5;
          cam.tYaw = -Math.atan2(mx, mz) * 0.35 - 0.25;
          cam.tPitch = 0.68;
          cam.tZoom = 1.14;
          cam.tPanX = 0;
          cam.tPanY = 0;
        }
        syncOrbToggles();
        renderSpotlightBanner();
      },
      clearSpotlight: function () {
        spotlight = null;
        renderSpotlightBanner();
      },
      setActive: function (isOn) {
        active = !!isOn;
        if (active && !rafId && !destroyed) {
          resize();
          rafId = window.requestAnimationFrame(render);
        }
      },
      getStats: function () {
        return {
          totalItems: totalItems,
          totalLinks: totalLinks,
          matchedItems: matchedItems,
          clusters: clusters.map(function (c) { return { id: c.id, name: c.name, count: c.count, dnaCount: c.dnaCount }; })
        };
      },
      destroy: function () {
        destroyed = true;
        active = false;
        if (rafId) window.cancelAnimationFrame(rafId);
        if (ro) ro.disconnect();
        window.removeEventListener("resize", resize);
        container.innerHTML = "";
      }
    };
  }

  window.__CORPUSWEB_HELIX3D__ = {
    mountHelix3D: mountHelix3D,
    mountCell3D: mountCell3D,
    mountOrbitalBrain3D: mountOrbitalBrain3D
  };
})();
