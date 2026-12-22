/* Corpus Web — Pass 5: Zero-Dependency Retina 3D Engine for Double-Helix DNA & Living Cell Models.
   Pure HTML5 Canvas 2D with perspective camera projection, depth-sorted painter's algorithm,
   smooth drag-to-orbit with inertia, 2-finger pinch & wheel zoom, and front-most 3D hit-testing.
   Zero external dependencies; zero fabricated data. */
(function () {
  "use strict";

  var TIER_COLORS = {
    DOCUMENTED: "#f2c14e",
    ATTESTED: "#38d9c0",
    ASSERTED: "#b28dff",
    CANDIDATE: "#e0a458",
    NEGATIVE: "#e06c75"
  };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function truncate(s, max) {
    var str = String(s || "");
    return str.length > max ? str.slice(0, max - 1) + "…" : str;
  }

  function hexToRgb(hex) {
    var h = String(hex || "#c2cae0").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (isNaN(n)) return { r: 194, g: 202, b: 224 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function rgba(hex, a) {
    var c = hexToRgb(hex);
    return "rgba(" + c.r + "," + c.g + "," + c.b + "," + clamp(a, 0, 1).toFixed(3) + ")";
  }

  function lighten(hex, amt) {
    var c = hexToRgb(hex);
    var r = clamp(Math.round(c.r + (255 - c.r) * amt), 0, 255);
    var g = clamp(Math.round(c.g + (255 - c.g) * amt), 0, 255);
    var b = clamp(Math.round(c.b + (255 - c.b) * amt), 0, 255);
    return "rgb(" + r + "," + g + "," + b + ")";
  }

  function darken(hex, amt) {
    var c = hexToRgb(hex);
    var r = clamp(Math.round(c.r * (1 - amt)), 0, 255);
    var g = clamp(Math.round(c.g * (1 - amt)), 0, 255);
    var b = clamp(Math.round(c.b * (1 - amt)), 0, 255);
    return "rgb(" + r + "," + g + "," + b + ")";
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    var rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawLitSphere(ctx, sx, sy, r, color, alpha, isHot) {
    if (r < 0.8) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0.08, 1);

    // Soft outer bloom halo
    var haloR = r * (isHot ? 2.7 : 2.0);
    var halo = ctx.createRadialGradient(sx, sy, r * 0.35, sx, sy, haloR);
    halo.addColorStop(0, rgba(color, isHot ? 0.55 : 0.32));
    halo.addColorStop(0.55, rgba(color, isHot ? 0.18 : 0.08));
    halo.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sx, sy, haloR, 0, Math.PI * 2);
    ctx.fill();

    // 3D lit sphere body
    var lx = sx - r * 0.34;
    var ly = sy - r * 0.34;
    var grad = ctx.createRadialGradient(lx, ly, r * 0.08, sx, sy, r);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.22, lighten(color, 0.45));
    grad.addColorStop(0.68, color);
    grad.addColorStop(1, darken(color, 0.58));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();

    // Rim highlight when active/hovered
    if (isHot) {
      ctx.strokeStyle = "rgba(255,255,255,0.88)";
      ctx.lineWidth = Math.max(1.4, r * 0.16);
      ctx.stroke();
    }
    ctx.restore();
  }

  function distPointToSeg(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    if (len2 < 0.001) return Math.hypot(px - x1, py - y1);
    var t = clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function boxesOverlap(a, b) {
    return !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
  }

  // Shared 3D stage controller (orbit, inertia, pinch/wheel zoom, HUD, tooltip, hit-testing)
  function createStage3D(container, opts) {
    var cfg = opts || {};
    var defaultCam = {
      yaw: cfg.yaw != null ? cfg.yaw : 0.38,
      pitch: cfg.pitch != null ? cfg.pitch : 0.16,
      distance: cfg.distance != null ? cfg.distance : 720,
      targetY: cfg.targetY != null ? cfg.targetY : 0
    };
    var minDist = cfg.minDist || 280;
    var maxDist = cfg.maxDist || 1550;
    var fov = cfg.fov || 640;

    var cam = {
      yaw: defaultCam.yaw,
      pitch: defaultCam.pitch,
      distance: defaultCam.distance,
      targetDistance: defaultCam.distance,
      targetY: defaultCam.targetY,
      goalTargetY: defaultCam.targetY,
      velYaw: 0,
      velPitch: 0,
      autoSpin: cfg.autoSpin !== false
    };

    // Build stage DOM
    container.innerHTML =
      '<div class="helix3d-viewport">' +
        '<canvas class="helix3d-canvas" aria-label="' + (cfg.ariaLabel || "Interactive 3D model") + '"></canvas>' +
        (cfg.legendHtml ? '<div class="helix3d-legend">' + cfg.legendHtml + '</div>' : '') +
        '<div class="helix3d-hud" role="toolbar" aria-label="3D camera controls">' +
          '<button type="button" class="h3d-btn h3d-spin active" data-h3d="spin" aria-pressed="true" title="Pause or resume gentle 3D rotation">⏸ Spin</button>' +
          '<button type="button" class="h3d-btn" data-h3d="zoom-out" aria-label="Zoom out" title="Zoom out">−</button>' +
          '<button type="button" class="h3d-btn" data-h3d="zoom-in" aria-label="Zoom in" title="Zoom in">+</button>' +
          '<button type="button" class="h3d-btn" data-h3d="reset" title="Reset 3D camera angle">Reset 3D</button>' +
          '<span class="h3d-sep" aria-hidden="true"></span>' +
          '<div class="h3d-dim-toggle" role="group" aria-label="Switch between 3D and 2D view">' +
            '<button type="button" class="h3d-dim-btn active" data-h3d-dim="3d" aria-pressed="true">3D</button>' +
            '<button type="button" class="h3d-dim-btn" data-h3d-dim="2d" aria-pressed="false">2D</button>' +
          '</div>' +
        '</div>' +
        '<div class="helix3d-hint">' + (cfg.hintText || "Drag to orbit · Scroll/Pinch to zoom · Click any item") + '</div>' +
        '<div class="helix3d-tooltip" hidden></div>' +
      '</div>';

    var viewport = container.querySelector(".helix3d-viewport");
    var canvas = container.querySelector(".helix3d-canvas");
    var tooltip = container.querySelector(".helix3d-tooltip");
    var spinBtn = container.querySelector('[data-h3d="spin"]');
    var ctx = canvas.getContext("2d");

    var W = 760;
    var H = 620;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var destroyed = false;
    var rafId = null;
    var frameTime = 0;

    // Subtle deterministic background stars
    var stars = [];
    for (var s = 0; s < 58; s++) {
      var seed = (s * 2654435761) >>> 0;
      stars.push({
        x: ((seed & 1023) / 1023),
        y: (((seed >> 10) & 1023) / 1023),
        r: 0.6 + ((seed >> 20) & 3) * 0.35,
        a: 0.12 + ((seed >> 22) & 7) * 0.045,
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
      H = Math.max(420, Math.round(rect.height || 620));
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

    // Pointer drag & click handling
    var dragging = false;
    var activePointerId = null;
    var lastX = 0;
    var lastY = 0;
    var downX = 0;
    var downY = 0;
    var downAt = 0;
    var movedDist = 0;
    var pinchDist0 = 0;
    var pinchCamDist0 = 0;

    function updateSpinButton() {
      if (!spinBtn) return;
      spinBtn.classList.toggle("active", cam.autoSpin);
      spinBtn.setAttribute("aria-pressed", cam.autoSpin ? "true" : "false");
      spinBtn.textContent = cam.autoSpin ? "⏸ Spin" : "▶ Spin";
    }

    function findHit(x, y) {
      // hitTargets is sorted front-to-back (smallest depth first)
      for (var i = 0; i < hitTargets.length; i++) {
        var h = hitTargets[i];
        if (h.kind === "sphere") {
          if (Math.hypot(x - h.sx, y - h.sy) <= h.r + 7) return h;
        } else if (h.kind === "segment") {
          if (distPointToSeg(x, y, h.x1, h.y1, h.x2, h.y2) <= (h.pad || 11)) return h;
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
      var tw = tooltip.offsetWidth || 200;
      var th = tooltip.offsetHeight || 52;
      var tx = clamp(x + 16, 12, W - tw - 12);
      var ty = clamp(y - th - 14, 12, H - th - 12);
      tooltip.style.transform = "translate(" + Math.round(tx) + "px," + Math.round(ty) + "px)";
    }

    function onPointerDown(e) {
      if (e.button != null && e.button !== 0) return;
      dragging = true;
      activePointerId = e.pointerId;
      var rect = canvas.getBoundingClientRect();
      lastX = downX = e.clientX - rect.left;
      lastY = downY = e.clientY - rect.top;
      downAt = performance.now();
      movedDist = 0;
      cam.velYaw = 0;
      cam.velPitch = 0;
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      }
      viewport.classList.add("is-dragging");
    }

    function onPointerMove(e) {
      var rect = canvas.getBoundingClientRect();
      var x = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      pointerX = x;
      pointerY = y;

      if (dragging && e.pointerId === activePointerId) {
        var dx = x - lastX;
        var dy = y - lastY;
        movedDist += Math.hypot(dx, dy);
        lastX = x;
        lastY = y;

        var sens = 0.0072;
        cam.yaw += dx * sens;
        cam.pitch = clamp(cam.pitch + dy * sens, -1.22, 1.22);
        cam.velYaw = dx * sens * 0.65;
        cam.velPitch = dy * sens * 0.65;
        tooltip.hidden = true;
        return;
      }

      hoverTarget = findHit(x, y);
      canvas.style.cursor = hoverTarget ? "pointer" : "grab";
      updateTooltip(hoverTarget, x, y);
    }

    function onPointerUp(e) {
      if (!dragging || e.pointerId !== activePointerId) return;
      dragging = false;
      activePointerId = null;
      viewport.classList.remove("is-dragging");

      var rect = canvas.getBoundingClientRect();
      var x = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      var elapsed = performance.now() - downAt;
      if (movedDist < 7 && elapsed < 450) {
        var hit = findHit(x, y);
        if (hit && cfg.onSelect) {
          cfg.onSelect(hit);
        }
      }
    }

    function onPointerLeave() {
      if (!dragging) {
        hoverTarget = null;
        tooltip.hidden = true;
        canvas.style.cursor = "grab";
      }
    }

    function onWheel(e) {
      // Zoom smoothly on Ctrl/Meta+scroll or direct wheel over 3D canvas
      if (e.ctrlKey || e.metaKey || cfg.wheelZoom !== false) {
        e.preventDefault();
        var factor = e.deltaY > 0 ? 1.09 : 0.915;
        cam.targetDistance = clamp(cam.targetDistance * factor, minDist, maxDist);
      }
    }

    function onTouchStart(e) {
      if (e.touches && e.touches.length === 2) {
        dragging = false;
        var dx = e.touches[0].clientX - e.touches[1].clientX;
        var dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchDist0 = Math.hypot(dx, dy) || 1;
        pinchCamDist0 = cam.targetDistance;
      }
    }

    function onTouchMove(e) {
      if (e.touches && e.touches.length === 2 && pinchDist0 > 0) {
        e.preventDefault();
        var dx = e.touches[0].clientX - e.touches[1].clientX;
        var dy = e.touches[0].clientY - e.touches[1].clientY;
        var d = Math.hypot(dx, dy) || 1;
        var ratio = pinchDist0 / d;
        cam.targetDistance = clamp(pinchCamDist0 * ratio, minDist, maxDist);
      }
    }

    function onTouchEnd(e) {
      if (!e.touches || e.touches.length < 2) pinchDist0 = 0;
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

    // HUD buttons
    container.querySelectorAll("[data-h3d]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var act = btn.getAttribute("data-h3d");
        if (act === "spin") {
          cam.autoSpin = !cam.autoSpin;
          updateSpinButton();
        } else if (act === "zoom-in") {
          cam.targetDistance = clamp(cam.targetDistance * 0.82, minDist, maxDist);
        } else if (act === "zoom-out") {
          cam.targetDistance = clamp(cam.targetDistance * 1.22, minDist, maxDist);
        } else if (act === "reset") {
          cam.yaw = defaultCam.yaw;
          cam.pitch = defaultCam.pitch;
          cam.targetDistance = defaultCam.distance;
          cam.goalTargetY = defaultCam.targetY;
          cam.velYaw = 0;
          cam.velPitch = 0;
        }
      });
    });

    container.querySelectorAll("[data-h3d-dim]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var dim = btn.getAttribute("data-h3d-dim");
        if (dim === "2d" && cfg.onSwitch2D) cfg.onSwitch2D();
      });
    });

    function drawBackground() {
      var bg = ctx.createRadialGradient(W * 0.5, H * 0.45, 20, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
      bg.addColorStop(0, "#121a34");
      bg.addColorStop(0.58, "#0a0f21");
      bg.addColorStop(1, "#060914");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle star dust
      for (var i = 0; i < stars.length; i++) {
        var st = stars[i];
        var tw = 0.7 + 0.3 * Math.sin(frameTime * 0.0012 + st.phase);
        ctx.fillStyle = "rgba(210,224,255," + (st.a * tw).toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(st.x * W, st.y * H, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function tick(ts) {
      if (destroyed) return;
      frameTime = ts || performance.now();

      if (!dragging) {
        if (cam.autoSpin) {
          cam.yaw += 0.0036;
        }
        cam.yaw += cam.velYaw;
        cam.pitch = clamp(cam.pitch + cam.velPitch, -1.22, 1.22);
        cam.velYaw *= 0.91;
        cam.velPitch *= 0.91;
        if (Math.abs(cam.velYaw) < 0.00008) cam.velYaw = 0;
        if (Math.abs(cam.velPitch) < 0.00008) cam.velPitch = 0;
      }

      cam.distance += (cam.targetDistance - cam.distance) * 0.14;
      cam.targetY += (cam.goalTargetY - cam.targetY) * 0.12;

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

      // Sort hitTargets front-to-back (smallest depth first)
      hitTargets.sort(function (a, b) { return a.depth - b.depth; });

      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);

    return {
      cam: cam,
      setGoalTargetY: function (y) { cam.goalTargetY = y; },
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
  // 1. 3D DOUBLE-HELIX DNA MODEL
  // =====================================================================
  function mountHelix3D(container, opts) {
    var rungs = opts.rungs || [];
    var activeRungId = opts.activeRungId || null;
    var corpusColor = opts.corpusColor || function () { return "#c2cae0"; };
    var corpusName = opts.corpusName || function (c) { return c; };

    if (!rungs.length) {
      container.innerHTML = '<div class="helix-empty">No rungs match the active proof tier in this strand.</div>';
      return { setActiveRung: function () {}, destroy: function () {} };
    }

    // Limit visual helix height nicely while preserving all rungs
    var N = rungs.length;
    var R = 132;
    var dy = N <= 10 ? 48 : (N <= 24 ? 30 : 24);
    var dTheta = 0.50; // ~29 deg per base pair (authentic B-DNA proportions)
    var totalH = (N - 1) * dy;
    var y0 = -totalH * 0.5;

    // Fit camera distance cleanly so the full helix frames top-to-bottom in the 620px viewport
    var fitH = Math.min(totalH + 140, 840);
    var initDist = clamp(fitH * 1.05, 520, 980);

    // Precompute 3D rung coordinates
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

    // Precompute smooth helical backbone segments (6 subdivisions per rung step)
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

    var stage = createStage3D(container, {
      yaw: 0.42,
      pitch: 0.14,
      distance: initDist,
      minDist: 280,
      maxDist: 1650,
      legendHtml: legendHtml,
      hintText: "Drag to orbit 3D helix · Scroll/Pinch to zoom · Click any rung",
      ariaLabel: "Interactive 3D double-helix DNA model of cross-corpus evidence",
      onSwitch2D: opts.onSwitch2D,
      onSelect: function (hit) {
        if (hit && hit.rungId && opts.onSelectRung) {
          activeRungId = hit.rungId;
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
          var md = (pa.depth + pb.depth) * 0.5;
          var ms = (pa.scale + pb.scale) * 0.5;
          drawList.push({
            depth: md,
            draw: (function (pA, pB, s, depth, sc) {
              return function () {
                var a = f.depthAlpha(depth, R + 40);
                var w = Math.max(2.2, 6.2 * sc);
                ctx.save();
                ctx.lineCap = "round";
                // Soft outer glow
                ctx.strokeStyle = rgba(s.color, a * 0.24);
                ctx.lineWidth = w * 2.5;
                ctx.beginPath();
                ctx.moveTo(pA.sx, pA.sy);
                ctx.lineTo(pB.sx, pB.sy);
                ctx.stroke();
                // Core tube
                ctx.strokeStyle = rgba(s.color, a * 0.92);
                ctx.lineWidth = w;
                ctx.beginPath();
                ctx.moveTo(pA.sx, pA.sy);
                ctx.lineTo(pB.sx, pB.sy);
                ctx.stroke();
                // Specular highlight
                ctx.strokeStyle = rgba(s.spec, a * 0.65);
                ctx.lineWidth = Math.max(0.8, w * 0.26);
                ctx.beginPath();
                ctx.moveTo(pA.sx - w * 0.16, pA.sy - w * 0.16);
                ctx.lineTo(pB.sx - w * 0.16, pB.sy - w * 0.16);
                ctx.stroke();
                ctx.restore();
              };
            })(pa, pb, seg, md, ms)
          });
        }

        // 2. Rungs + Nucleotide Spheres
        for (var i = 0; i < rungPts.length; i++) {
          var rp = rungPts[i];
          var r = rp.rung;
          var pA = f.project(rp.a.x, rp.a.y, rp.a.z);
          var pE = f.project(rp.e.x, rp.e.y, rp.e.z);
          var pM = f.project(0, rp.y, 0);
          if (!pA || !pE || !pM) continue;

          var isActive = r.id === activeRungId;
          var isHover = r.id === hovRungId;
          var isHot = isActive || isHover;
          var tierCol = TIER_COLORS[r.tier] || "#c2cae0";
          var isNeg = r.tier === "NEGATIVE";
          var isCand = r.tier === "CANDIDATE";

          var tipHtml =
            '<div class="h3d-tip-kicker" style="color:' + tierCol + '">' +
              (isNeg ? "0 ROWS · NEGATIVE CHECK" : r.tier) +
              (r.score != null ? " · Score " + r.score + "/100" : "") +
            '</div>' +
            '<div class="h3d-tip-title">' + truncate(r.left.label, 34) + ' ↔ ' + truncate(r.right.label, 34) + '</div>' +
            '<div class="h3d-tip-sub">' + corpusName(r.left.corpus) + ' · ' + corpusName(r.right.corpus) + ' · ' + r.bondType + '</div>';

          // Register rung hit-test
          f.pushHit({
            kind: "segment",
            rungId: r.id,
            x1: pA.sx, y1: pA.sy, x2: pE.sx, y2: pE.sy,
            pad: 12,
            depth: pM.depth - (isHot ? 15 : 0),
            tooltipHtml: tipHtml
          });

          // Rung bond draw item
          drawList.push({
            depth: pM.depth,
            draw: (function (pa, pe, pm, rung, tCol, neg, cand, hot, act) {
              return function () {
                var a = hot ? 1 : f.depthAlpha(pm.depth, R + 50);
                var lw = Math.max(1.6, (hot ? 4.4 : 2.9) * pm.scale);
                ctx.save();
                ctx.lineCap = "round";

                if (neg) {
                  // Broken crimson honesty-check rung with central gap
                  var gx1 = pa.sx + (pe.sx - pa.sx) * 0.38;
                  var gy1 = pa.sy + (pe.sy - pa.sy) * 0.38;
                  var gx2 = pa.sx + (pe.sx - pa.sx) * 0.62;
                  var gy2 = pa.sy + (pe.sy - pa.sy) * 0.62;
                  ctx.strokeStyle = rgba(tCol, a * 0.9);
                  ctx.lineWidth = lw;
                  ctx.setLineDash([5, 4]);
                  ctx.beginPath();
                  ctx.moveTo(pa.sx, pa.sy);
                  ctx.lineTo(gx1, gy1);
                  ctx.moveTo(gx2, gy2);
                  ctx.lineTo(pe.sx, pe.sy);
                  ctx.stroke();
                  ctx.setLineDash([]);
                } else {
                  // Luminous outer glow
                  ctx.strokeStyle = rgba(tCol, a * (hot ? 0.44 : 0.2));
                  ctx.lineWidth = lw * (hot ? 3.2 : 2.3);
                  if (cand) ctx.setLineDash([7, 5]);
                  ctx.beginPath();
                  ctx.moveTo(pa.sx, pa.sy);
                  ctx.lineTo(pe.sx, pe.sy);
                  ctx.stroke();

                  // Crisp inner rung cylinder
                  ctx.strokeStyle = rgba(tCol, a * 0.95);
                  ctx.lineWidth = lw;
                  ctx.beginPath();
                  ctx.moveTo(pa.sx, pa.sy);
                  ctx.lineTo(pe.sx, pe.sy);
                  ctx.stroke();
                  ctx.setLineDash([]);
                }

                // Midpoint clasp / score pill or 0 ROWS badge
                var showMidPill = rung.score != null || neg || hot;
                if (showMidPill && pm.scale > 0.42) {
                  var txt = neg ? "0 ROWS" : (rung.score != null ? String(rung.score) : rung.tier.slice(0, 4));
                  var fs = Math.max(9.5, Math.min(12, 11 * pm.scale));
                  ctx.font = "700 " + fs.toFixed(1) + "px Inter, system-ui, sans-serif";
                  var tw = ctx.measureText(txt).width;
                  var pw = tw + 12;
                  var ph = fs + 7;
                  ctx.globalAlpha = clamp(a * (hot ? 1 : 0.94), 0.25, 1);
                  drawRoundedRect(ctx, pm.sx - pw * 0.5, pm.sy - ph * 0.5, pw, ph, ph * 0.5);
                  ctx.fillStyle = act ? "rgba(24, 30, 56, 0.96)" : "rgba(10, 15, 32, 0.88)";
                  ctx.fill();
                  ctx.strokeStyle = rgba(tCol, hot ? 0.95 : 0.65);
                  ctx.lineWidth = hot ? 1.5 : 1;
                  ctx.stroke();
                  ctx.fillStyle = act ? "#ffffff" : lighten(tCol, 0.35);
                  ctx.textAlign = "center";
                  ctx.textBaseline = "middle";
                  ctx.fillText(txt, pm.sx, pm.sy + 0.5);
                }
                ctx.restore();
              };
            })(pA, pE, pM, r, tierCol, isNeg, isCand, isHot, isActive)
          });

          // Anchor & Echo 3D Nucleotide Spheres
          var endpoints = [
            { pt: pA, ep: r.left, rail: "anchor" },
            { pt: pE, ep: r.right, rail: "echo" }
          ];
          for (var eIdx = 0; eIdx < endpoints.length; eIdx++) {
            var item = endpoints[eIdx];
            var col = corpusColor(item.ep.corpus);
            var rad = Math.max(4.5, (isHot ? 11.2 : 8.5) * item.pt.scale);
            var pulse = isActive ? (1 + 0.14 * Math.sin(f.time * 0.0055)) : 1;

            f.pushHit({
              kind: "sphere",
              rungId: r.id,
              nodeId: item.ep.nodeId || null,
              sx: item.pt.sx,
              sy: item.pt.sy,
              r: rad * 1.15,
              depth: item.pt.depth - (isHot ? 20 : 0),
              tooltipHtml: tipHtml
            });

            drawList.push({
              depth: item.pt.depth - 2,
              draw: (function (pt, radius, c, hot, mult) {
                return function () {
                  var a = hot ? 1 : f.depthAlpha(pt.depth, R + 35);
                  drawLitSphere(ctx, pt.sx, pt.sy, radius * mult, c, a, hot);
                };
              })(item.pt, rad, col, isHot, pulse)
            });

            // Collect front-facing or active/hovered label candidates
            if (isHot || item.pt.depth < 35) {
              var onLeft = item.pt.sx < pM.sx;
              labelCandidates.push({
                priority: isActive ? 3 : (isHover ? 2 : (r.score != null ? 1 + r.score / 200 : 0.5)),
                depth: item.pt.depth,
                sx: item.pt.sx,
                sy: item.pt.sy,
                rad: rad,
                onLeft: onLeft,
                text: truncate(item.ep.label, isHot ? 28 : 20),
                color: col,
                hot: isHot
              });
            }
          }
        }

        // Painter's algorithm: back-to-front (largest depth first)
        drawList.sort(function (a, b) { return b.depth - a.depth; });
        for (var d = 0; d < drawList.length; d++) drawList[d].draw();

        // Draw non-overlapping depth-aware labels on top
        labelCandidates.sort(function (a, b) {
          if (b.priority !== a.priority) return b.priority - a.priority;
          return a.depth - b.depth;
        });
        var usedBoxes = [];
        var maxLabels = Math.min(18, Math.max(8, Math.floor(f.H / 34)));
        var drawn = 0;
        for (var lc = 0; lc < labelCandidates.length && drawn < maxLabels; lc++) {
          var lb = labelCandidates[lc];
          var fs = lb.hot ? 12 : 11;
          ctx.font = (lb.hot ? "700 " : "600 ") + fs + "px Inter, system-ui, sans-serif";
          var tw = ctx.measureText(lb.text).width;
          var pw = tw + 14;
          var ph = fs + 8;
          var gap = lb.rad + 8;
          var bx = lb.onLeft ? (lb.sx - gap - pw) : (lb.sx + gap);
          var by = lb.sy - ph * 0.5;
          if (bx < 8 || bx + pw > f.W - 8 || by < 48 || by + ph > f.H - 36) continue;
          var box = { x: bx - 3, y: by - 2, w: pw + 6, h: ph + 4 };
          var clash = false;
          for (var u = 0; u < usedBoxes.length; u++) {
            if (boxesOverlap(box, usedBoxes[u])) { clash = true; break; }
          }
          if (clash && !lb.hot) continue;
          usedBoxes.push(box);
          drawn++;

          var a = lb.hot ? 0.98 : clamp(f.depthAlpha(lb.depth, R + 35) * 0.92, 0.32, 0.92);
          ctx.save();
          ctx.globalAlpha = a;
          drawRoundedRect(ctx, bx, by, pw, ph, 6);
          ctx.fillStyle = lb.hot ? "rgba(18, 26, 52, 0.94)" : "rgba(9, 14, 29, 0.78)";
          ctx.fill();
          ctx.strokeStyle = rgba(lb.color, lb.hot ? 0.85 : 0.4);
          ctx.lineWidth = lb.hot ? 1.3 : 0.9;
          ctx.stroke();
          ctx.fillStyle = lb.hot ? "#ffffff" : "#e5ecff";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(lb.text, bx + 7, by + ph * 0.5 + 0.5);
          ctx.restore();
        }
      }
    });

    // Center camera gently on active rung only for very long strands (>26 rungs)
    function focusRung(rid) {
      activeRungId = rid;
      if (N > 26 && totalH > 680) {
        for (var i = 0; i < rungPts.length; i++) {
          if (rungPts[i].rung.id === rid) {
            stage.setGoalTargetY(clamp(rungPts[i].y, -totalH * 0.28, totalH * 0.28));
            break;
          }
        }
      }
    }
    if (activeRungId) focusRung(activeRungId);

    return {
      setActiveRung: focusRung,
      destroy: function () { stage.destroy(); }
    };
  }

  // =====================================================================
  // 2. 3D LIVING CELL MODEL
  // =====================================================================
  function mountCell3D(container, opts) {
    var node = opts.node;
    var edges = (opts.edges || []).slice(0, 36);
    var corpusColor = opts.corpusColor || function () { return "#c2cae0"; };
    var corpusName = opts.corpusName || function (c) { return c; };
    var nucColor = corpusColor(node.corpus);

    var R_MEM = 192;
    var R_EXT = 232;
    var R_NUC = 52;

    // Distribute membrane ports on a Golden-Angle Fibonacci sphere lattice
    var golden = Math.PI * (3 - Math.sqrt(5));
    var ports = edges.map(function (ed, idx) {
      var n = Math.max(1, edges.length);
      var y = n === 1 ? 0 : (1 - (2 * (idx + 0.5)) / n);
      var rad = Math.sqrt(Math.max(0, 1 - y * y));
      var theta = golden * idx;
      var ux = Math.cos(theta) * rad;
      var uy = y;
      var uz = Math.sin(theta) * rad;
      return {
        edge: ed,
        idx: idx,
        ux: ux, uy: uy, uz: uz,
        mx: ux * R_MEM, my: uy * R_MEM, mz: uz * R_MEM,
        ex: ux * R_EXT, ey: uy * R_EXT, ez: uz * R_EXT
      };
    });

    // Gentle drifting cytoplasm motes inside the cell membrane
    var motes = [];
    for (var m = 0; m < 26; m++) {
      var s = (m * 1103515245 + 12345) >>> 0;
      var mr = 72 + ((s & 255) / 255) * 98;
      var mth = (((s >> 8) & 1023) / 1023) * Math.PI * 2;
      var mph = ((((s >> 18) & 511) / 511) - 0.5) * Math.PI * 0.85;
      motes.push({
        r: mr,
        theta: mth,
        phi: mph,
        speed: 0.00025 + (m % 5) * 0.00009,
        size: 1.5 + (m % 3) * 0.8
      });
    }

    // Geodesic membrane latitude & longitude rings (polylines of 3D points)
    var latRings = [-0.66, -0.34, 0, 0.34, 0.66];
    var lonCount = 8;

    var legendHtml =
      '<span class="h3d-leg-item"><i style="background:' + nucColor + '"></i>' +
        truncate(node.name || node.id, 28) + ' <small>' + corpusName(node.corpus) + ' · ' + edges.length + ' ports</small></span>';

    var stage = createStage3D(container, {
      yaw: 0.45,
      pitch: 0.22,
      distance: 660,
      minDist: 310,
      maxDist: 1350,
      legendHtml: legendHtml,
      hintText: "Drag to orbit 3D cell · Scroll/Pinch to zoom · Click any port to hop",
      ariaLabel: "Interactive 3D living cell model with membrane ports and nucleus",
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
        var hovTargetId = f.hoverTarget ? f.hoverTarget.targetId : null;
        var pCenter = f.project(0, 0, 0);
        if (!pCenter) return;

        // 1. Translucent Fresnel membrane shell (drawn behind interior + rim)
        var memRadiusScreen = R_MEM * pCenter.scale;
        var shellGrad = ctx.createRadialGradient(
          pCenter.sx - memRadiusScreen * 0.22,
          pCenter.sy - memRadiusScreen * 0.22,
          memRadiusScreen * 0.15,
          pCenter.sx,
          pCenter.sy,
          memRadiusScreen
        );
        shellGrad.addColorStop(0, rgba(nucColor, 0.03));
        shellGrad.addColorStop(0.72, rgba(nucColor, 0.06));
        shellGrad.addColorStop(0.92, rgba(nucColor, 0.18));
        shellGrad.addColorStop(1, rgba("#9ad5ff", 0.36));
        ctx.save();
        ctx.fillStyle = shellGrad;
        ctx.beginPath();
        ctx.arc(pCenter.sx, pCenter.sy, memRadiusScreen, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = rgba(nucColor, 0.38);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();

        // 2. Geodesic wireframe segments (depth-sorted so back sits behind nucleus, front sits in front)
        var steps = 28;
        for (var li = 0; li < latRings.length; li++) {
          var ly = latRings[li] * R_MEM;
          var lr = Math.sqrt(Math.max(0, R_MEM * R_MEM - ly * ly));
          for (var si = 0; si < steps; si++) {
            var a0 = (si / steps) * Math.PI * 2;
            var a1 = ((si + 1) / steps) * Math.PI * 2;
            var pa = f.project(Math.cos(a0) * lr, ly, Math.sin(a0) * lr);
            var pb = f.project(Math.cos(a1) * lr, ly, Math.sin(a1) * lr);
            if (!pa || !pb) continue;
            var md = (pa.depth + pb.depth) * 0.5;
            drawList.push({
              depth: md,
              draw: (function (pA, pB, depth) {
                return function () {
                  var front = depth < 0;
                  ctx.strokeStyle = rgba("#8db4ff", front ? 0.16 : 0.065);
                  ctx.lineWidth = front ? 1.0 : 0.7;
                  ctx.beginPath();
                  ctx.moveTo(pA.sx, pA.sy);
                  ctx.lineTo(pB.sx, pB.sy);
                  ctx.stroke();
                };
              })(pa, pb, md)
            });
          }
        }
        for (var lo = 0; lo < lonCount; lo++) {
          var phi = (lo / lonCount) * Math.PI;
          var cp = Math.cos(phi);
          var sp = Math.sin(phi);
          for (var sj = 0; sj < steps; sj++) {
            var b0 = (sj / steps) * Math.PI * 2;
            var b1 = ((sj + 1) / steps) * Math.PI * 2;
            var qa = f.project(Math.cos(b0) * R_MEM * cp, Math.sin(b0) * R_MEM, Math.cos(b0) * R_MEM * sp);
            var qb = f.project(Math.cos(b1) * R_MEM * cp, Math.sin(b1) * R_MEM, Math.cos(b1) * R_MEM * sp);
            if (!qa || !qb) continue;
            var qd = (qa.depth + qb.depth) * 0.5;
            drawList.push({
              depth: qd,
              draw: (function (pA, pB, depth) {
                return function () {
                  var front = depth < 0;
                  ctx.strokeStyle = rgba("#8db4ff", front ? 0.14 : 0.055);
                  ctx.lineWidth = front ? 0.95 : 0.65;
                  ctx.beginPath();
                  ctx.moveTo(pA.sx, pA.sy);
                  ctx.lineTo(pB.sx, pB.sy);
                  ctx.stroke();
                };
              })(qa, qb, qd)
            });
          }
        }

        // 3. Drifting cytoplasm motes
        for (var mi = 0; mi < motes.length; mi++) {
          var mt = motes[mi];
          var th = mt.theta + f.time * mt.speed;
          var mx = Math.cos(th) * Math.cos(mt.phi) * mt.r;
          var my = Math.sin(mt.phi) * mt.r;
          var mz = Math.sin(th) * Math.cos(mt.phi) * mt.r;
          var pm = f.project(mx, my, mz);
          if (!pm) continue;
          drawList.push({
            depth: pm.depth,
            draw: (function (p, sz) {
              return function () {
                var a = f.depthAlpha(p.depth, R_MEM) * 0.42;
                ctx.fillStyle = rgba(nucColor, a);
                ctx.beginPath();
                ctx.arc(p.sx, p.sy, Math.max(1, sz * p.scale), 0, Math.PI * 2);
                ctx.fill();
              };
            })(pm, mt.size)
          });
        }

        // 4. Central 3D Luminous Nucleus
        drawList.push({
          depth: pCenter.depth,
          draw: function () {
            var nr = Math.max(22, R_NUC * pCenter.scale);
            var pulse = 1 + 0.03 * Math.sin(f.time * 0.003);
            drawLitSphere(ctx, pCenter.sx, pCenter.sy, nr * pulse, nucColor, 0.98, false);

            // Inner nucleolus ring
            ctx.save();
            ctx.strokeStyle = "rgba(255,255,255,0.34)";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(pCenter.sx, pCenter.sy, nr * 0.62, 0, Math.PI * 2);
            ctx.stroke();

            // Center label pill
            var title = truncate(node.name || node.id, 20);
            var sub = corpusName(node.corpus).toUpperCase();
            ctx.font = "700 12px Inter, system-ui, sans-serif";
            var tw = Math.max(ctx.measureText(title).width, ctx.measureText(sub).width);
            var pw = tw + 18;
            var ph = 34;
            drawRoundedRect(ctx, pCenter.sx - pw * 0.5, pCenter.sy - ph * 0.5, pw, ph, 10);
            ctx.fillStyle = "rgba(7, 11, 24, 0.78)";
            ctx.fill();
            ctx.strokeStyle = rgba(nucColor, 0.65);
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.fillStyle = "#ffffff";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(title, pCenter.sx, pCenter.sy - 6);
            ctx.font = "700 9.5px Inter, system-ui, sans-serif";
            ctx.fillStyle = lighten(nucColor, 0.4);
            ctx.fillText(sub, pCenter.sx, pCenter.sy + 9);
            ctx.restore();
          }
        });

        // 5. 3D Membrane Ports + Tether Filaments + External Receptor Nodes
        for (var pi = 0; pi < ports.length; pi++) {
          var pt = ports[pi];
          var ed = pt.edge;
          var pMem = f.project(pt.mx, pt.my, pt.mz);
          var pExt = f.project(pt.ex, pt.ey, pt.ez);
          if (!pMem || !pExt) continue;

          var isHot = ed.targetId === hovTargetId;
          var tCol = TIER_COLORS[ed.tier] || "#c2cae0";
          var cCol = corpusColor(ed.targetCorpus);
          var isCand = ed.tier === "CANDIDATE";
          var tipHtml =
            '<div class="h3d-tip-kicker" style="color:' + tCol + '">' +
              ed.tier + ' · ' + ed.bondType + (ed.scope === "cross" ? " · CROSS-CORPUS" : "") +
            '</div>' +
            '<div class="h3d-tip-title">' + truncate(ed.targetName, 40) + '</div>' +
            '<div class="h3d-tip-sub">' + corpusName(ed.targetCorpus) + ' · Click port to hop into this cell</div>';

          // Internal tether filament (Nucleus -> Membrane Port)
          var filDepth = (pCenter.depth + pMem.depth) * 0.5;
          drawList.push({
            depth: filDepth,
            draw: (function (pc, pm, col, cand, hot, depth) {
              return function () {
                var a = hot ? 0.95 : f.depthAlpha(depth, R_MEM) * 0.62;
                ctx.save();
                ctx.strokeStyle = rgba(col, a);
                ctx.lineWidth = hot ? 2.8 : 1.5;
                if (cand) ctx.setLineDash([5, 4]);
                ctx.beginPath();
                ctx.moveTo(pc.sx, pc.sy);
                ctx.lineTo(pm.sx, pm.sy);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.restore();
              };
            })(pCenter, pMem, tCol, isCand, isHot, filDepth)
          });

          // Membrane Port + Outer Receptor Bridge
          var portRad = Math.max(4.5, (isHot ? 10.5 : 7.5) * pMem.scale);
          var extRad = Math.max(3.8, (isHot ? 8.5 : 6.0) * pExt.scale);

          f.pushHit({
            kind: "sphere",
            targetId: ed.targetId,
            sx: pMem.sx, sy: pMem.sy, r: portRad + 5,
            depth: pMem.depth - (isHot ? 20 : 0),
            tooltipHtml: tipHtml
          });
          f.pushHit({
            kind: "sphere",
            targetId: ed.targetId,
            sx: pExt.sx, sy: pExt.sy, r: extRad + 6,
            depth: pExt.depth - (isHot ? 20 : 0),
            tooltipHtml: tipHtml
          });

          drawList.push({
            depth: pMem.depth - 1,
            draw: (function (pm, pe, pr, er, cColor, tColor, hot) {
              return function () {
                var a = hot ? 1 : f.depthAlpha(pm.depth, R_EXT);
                // Short bridge to external receptor
                ctx.save();
                ctx.strokeStyle = rgba(tColor, a * 0.8);
                ctx.lineWidth = hot ? 2.4 : 1.4;
                ctx.beginPath();
                ctx.moveTo(pm.sx, pm.sy);
                ctx.lineTo(pe.sx, pe.sy);
                ctx.stroke();
                ctx.restore();

                // Membrane port sphere
                drawLitSphere(ctx, pm.sx, pm.sy, pr, tColor, a, hot);
                // Outer target corpus sphere
                drawLitSphere(ctx, pe.sx, pe.sy, er, cColor, a, hot);
              };
            })(pMem, pExt, portRad, extRad, cCol, tCol, isHot)
          });

          if (isHot || pExt.depth < 30) {
            labelCandidates.push({
              priority: isHot ? 3 : (ed.scope === "cross" ? 2 : 1),
              depth: pExt.depth,
              sx: pExt.sx,
              sy: pExt.sy,
              rad: extRad,
              onLeft: pExt.sx < pCenter.sx,
              text: truncate(ed.targetName, isHot ? 28 : 19),
              color: cCol,
              hot: isHot
            });
          }
        }

        // Draw back-to-front
        drawList.sort(function (a, b) { return b.depth - a.depth; });
        for (var d = 0; d < drawList.length; d++) drawList[d].draw();

        // Draw non-overlapping front labels
        labelCandidates.sort(function (a, b) {
          if (b.priority !== a.priority) return b.priority - a.priority;
          return a.depth - b.depth;
        });
        var usedBoxes = [];
        var maxLabels = Math.min(16, Math.max(7, Math.floor(f.H / 38)));
        var drawn = 0;
        for (var lc = 0; lc < labelCandidates.length && drawn < maxLabels; lc++) {
          var lb = labelCandidates[lc];
          var fs = lb.hot ? 12 : 10.5;
          ctx.font = (lb.hot ? "700 " : "600 ") + fs + "px Inter, system-ui, sans-serif";
          var tw = ctx.measureText(lb.text).width;
          var pw = tw + 14;
          var ph = fs + 8;
          var gap = lb.rad + 7;
          var bx = lb.onLeft ? (lb.sx - gap - pw) : (lb.sx + gap);
          var by = lb.sy - ph * 0.5;
          if (bx < 8 || bx + pw > f.W - 8 || by < 48 || by + ph > f.H - 36) continue;
          var box = { x: bx - 3, y: by - 2, w: pw + 6, h: ph + 4 };
          var clash = false;
          for (var u = 0; u < usedBoxes.length; u++) {
            if (boxesOverlap(box, usedBoxes[u])) { clash = true; break; }
          }
          if (clash && !lb.hot) continue;
          usedBoxes.push(box);
          drawn++;

          var a = lb.hot ? 0.98 : clamp(f.depthAlpha(lb.depth, R_EXT) * 0.92, 0.34, 0.92);
          ctx.save();
          ctx.globalAlpha = a;
          drawRoundedRect(ctx, bx, by, pw, ph, 6);
          ctx.fillStyle = lb.hot ? "rgba(18, 26, 52, 0.94)" : "rgba(9, 14, 29, 0.80)";
          ctx.fill();
          ctx.strokeStyle = rgba(lb.color, lb.hot ? 0.88 : 0.45);
          ctx.lineWidth = lb.hot ? 1.3 : 0.9;
          ctx.stroke();
          ctx.fillStyle = lb.hot ? "#ffffff" : "#e5ecff";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(lb.text, bx + 7, by + ph * 0.5 + 0.5);
          ctx.restore();
        }
      }
    });

    return {
      destroy: function () { stage.destroy(); }
    };
  }

  window.__CORPUSWEB_HELIX3D__ = {
    mountHelix3D: mountHelix3D,
    mountCell3D: mountCell3D
  };
})();
