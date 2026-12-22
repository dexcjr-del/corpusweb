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
    ATTESTED: "#38d9c0",
    ASSERTED: "#b28dff",
    CANDIDATE: "#e0a458",
    NEGATIVE: "#e06c75"
  };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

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
      autoSpin: cfg.autoSpin !== false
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
                text: truncate(r.left.label, isHot ? 30 : 20),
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
                text: truncate(r.right.label, isHot ? 30 : 20),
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
          truncate(node.name || node.id, 24) + ' <small>2-Hop Tissue · ' + hop1Pts.length + ' 1-hop · ' + hop2Pts.length + ' 2-hop cells</small></span>';

      var stage2 = createStage3D(container, {
        yaw: 0.48,
        pitch: 0.24,
        distance: 780,
        minDist: 340,
        maxDist: 1600,
        legendHtml: legendHtml,
        hintText: "2-Hop Tissue · Drag to orbit · Scroll to zoom · Click any 1-hop or 2-hop cell to center it",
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
            text: truncate(node.name || node.id, 28), color: nucColor, hot: true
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
                text: truncate(h1.name, isHot1 ? 26 : 18),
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
              '<div class="h3d-tip-kicker" style="color:' + tCol2b + '">2-HOP TISSUE CELL · ' + h2.tier + '</div>' +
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
                text: truncate(h2.name, isHot2 ? 24 : 15),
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

    // ---- MODE B: 1-HOP LIVING CELL MEMBRANE ----
    var R_MEM = 188;
    var R_EXT = 228;
    var R_NUC = 50;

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

    var motes = [];
    for (var m = 0; m < 24; m++) {
      var s = (m * 1103515245 + 12345) >>> 0;
      motes.push({
        r: 70 + ((s & 255) / 255) * 96,
        theta: (((s >> 8) & 1023) / 1023) * Math.PI * 2,
        phi: ((((s >> 18) & 511) / 511) - 0.5) * Math.PI * 0.85,
        speed: 0.00025 + (m % 5) * 0.00009,
        size: 1.5 + (m % 3) * 0.75
      });
    }

    var latRings = [-0.66, -0.34, 0, 0.34, 0.66];
    var lonCount = 8;

    var legendHtml1 =
      '<span class="h3d-leg-item"><i style="background:' + nucColor + '"></i>' +
        truncate(node.name || node.id, 28) + ' <small>1-Hop Cell · ' + corpusName(node.corpus) + ' · ' + edges.length + ' ports</small></span>';

    var stage = createStage3D(container, {
      yaw: 0.45,
      pitch: 0.22,
      distance: 650,
      minDist: 310,
      maxDist: 1350,
      legendHtml: legendHtml1,
      hintText: "1-Hop Cell · Drag to orbit · Scroll/Pinch to zoom · Click any membrane port to hop",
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
        var memScreenR = R_MEM * pCenter.scale;

        // 1. Translucent outer membrane Fresnel sphere
        drawList.push({
          depth: R_MEM + 120,
          draw: function () {
            ctx.save();
            var g = ctx.createRadialGradient(
              pCenter.sx - memScreenR * 0.22, pCenter.sy - memScreenR * 0.25, memScreenR * 0.08,
              pCenter.sx, pCenter.sy, memScreenR
            );
            g.addColorStop(0, rgba(nucColor, 0.06));
            g.addColorStop(0.68, rgba(nucColor, 0.03));
            g.addColorStop(0.90, rgba(nucColor, 0.14));
            g.addColorStop(1, rgba(nucColor, 0.36));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(pCenter.sx, pCenter.sy, memScreenR, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = rgba(nucColor, 0.48);
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(pCenter.sx, pCenter.sy, memScreenR, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = "rgba(255,255,255,0.16)";
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(pCenter.sx, pCenter.sy, memScreenR * 0.96, -Math.PI * 0.82, -Math.PI * 0.34);
            ctx.stroke();
            ctx.restore();
          }
        });

        // 2. Geodesic wireframe rings
        var segSteps = 28;
        for (var lr = 0; lr < latRings.length; lr++) {
          var sinPhi = latRings[lr];
          var cosPhi = Math.sqrt(Math.max(0, 1 - sinPhi * sinPhi));
          for (var sIdx = 0; sIdx < segSteps; sIdx++) {
            var a0 = (sIdx / segSteps) * Math.PI * 2;
            var a1 = ((sIdx + 1) / segSteps) * Math.PI * 2;
            var q0 = f.project(R_MEM * cosPhi * Math.cos(a0), R_MEM * sinPhi, R_MEM * cosPhi * Math.sin(a0));
            var q1 = f.project(R_MEM * cosPhi * Math.cos(a1), R_MEM * sinPhi, R_MEM * cosPhi * Math.sin(a1));
            if (!q0 || !q1) continue;
            var md = (q0.depth + q1.depth) * 0.5;
            drawList.push({
              depth: md + 4,
              draw: (function (p0, p1, dep) {
                return function () {
                  ctx.strokeStyle = rgba(nucColor, f.depthAlpha(dep, R_MEM) * 0.16);
                  ctx.lineWidth = 0.85;
                  ctx.beginPath();
                  ctx.moveTo(p0.sx, p0.sy);
                  ctx.lineTo(p1.sx, p1.sy);
                  ctx.stroke();
                };
              })(q0, q1, md)
            });
          }
        }
        for (var lo = 0; lo < lonCount; lo++) {
          var lonA = (lo / lonCount) * Math.PI;
          for (var lStep = 0; lStep < 22; lStep++) {
            var p0a = (lStep / 22) * Math.PI * 2;
            var p1a = ((lStep + 1) / 22) * Math.PI * 2;
            var v0 = f.project(R_MEM * Math.sin(p0a) * Math.cos(lonA), R_MEM * Math.cos(p0a), R_MEM * Math.sin(p0a) * Math.sin(lonA));
            var v1 = f.project(R_MEM * Math.sin(p1a) * Math.cos(lonA), R_MEM * Math.cos(p1a), R_MEM * Math.sin(p1a) * Math.sin(lonA));
            if (!v0 || !v1) continue;
            var mld = (v0.depth + v1.depth) * 0.5;
            drawList.push({
              depth: mld + 4,
              draw: (function (p0, p1, dep) {
                return function () {
                  ctx.strokeStyle = rgba(nucColor, f.depthAlpha(dep, R_MEM) * 0.12);
                  ctx.lineWidth = 0.75;
                  ctx.beginPath();
                  ctx.moveTo(p0.sx, p0.sy);
                  ctx.lineTo(p1.sx, p1.sy);
                  ctx.stroke();
                };
              })(v0, v1, mld)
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
                ctx.fillStyle = rgba(nucColor, f.depthAlpha(pt.depth, R_MEM) * 0.36);
                ctx.beginPath();
                ctx.arc(pt.sx, pt.sy, Math.max(1, sz * pt.scale), 0, Math.PI * 2);
                ctx.fill();
              };
            })(pm, mt.size)
          });
        }

        // 4. Central 3D Nucleus
        var nucScreenR = Math.max(18, R_NUC * pCenter.scale);
        drawList.push({
          depth: pCenter.depth,
          draw: function () {
            var pulse = 1 + 0.04 * Math.sin(f.time * 0.0026);
            ctx.save();
            var h = ctx.createRadialGradient(pCenter.sx, pCenter.sy, nucScreenR * 0.35, pCenter.sx, pCenter.sy, nucScreenR * 2.1 * pulse);
            h.addColorStop(0, rgba(nucColor, 0.36));
            h.addColorStop(1, rgba(nucColor, 0));
            ctx.fillStyle = h;
            ctx.beginPath();
            ctx.arc(pCenter.sx, pCenter.sy, nucScreenR * 2.1 * pulse, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            drawLitSphere(ctx, pCenter.sx, pCenter.sy, nucScreenR, nucColor, 0.98, false);
          }
        });

        // 5. Membrane ports & external receptors
        for (var pi = 0; pi < ports.length; pi++) {
          var pt = ports[pi];
          var ed = pt.edge;
          var pMem = f.project(pt.mx, pt.my, pt.mz);
          var pExt = f.project(pt.ex, pt.ey, pt.ez);
          if (!pMem || !pExt) continue;

          var isHot = hovTargetId === ed.targetId || highlightedTargetId === ed.targetId;
          var cCol = corpusColor(ed.targetCorpus);
          var tCol = TIER_COLORS[ed.tier] || "#8fa2c9";
          var extRad = Math.max(5.0, (isHot ? 11.2 : 8.0) * pExt.scale);

          var tipHtml =
            '<div class="h3d-tip-kicker" style="color:' + tCol + '">' + ed.tier + ' · ' + (ed.bondType || "BOND") + (ed.score != null ? " · " + ed.score + "/100" : "") + '</div>' +
            '<div class="h3d-tip-title">' + truncate(ed.targetName, 38) + '</div>' +
            '<div class="h3d-tip-sub">' + corpusName(ed.targetCorpus) + ' · Click to hop to cell</div>';

          f.pushHit({ kind: "sphere", sx: pExt.sx, sy: pExt.sy, r: Math.max(11, extRad + 3), depth: pExt.depth, targetId: ed.targetId, tooltipHtml: tipHtml });
          f.pushHit({ kind: "segment", x1: pMem.sx, y1: pMem.sy, x2: pExt.sx, y2: pExt.sy, tol: 10, depth: (pMem.depth + pExt.depth) * 0.5, targetId: ed.targetId, tooltipHtml: tipHtml });

          // Internal cytoskeletal filament
          drawList.push({
            depth: (pCenter.depth + pMem.depth) * 0.5 + 1,
            draw: (function (c0, m0, col, hot) {
              return function () {
                var a = hot ? 0.90 : f.depthAlpha(m0.depth, R_MEM) * 0.42;
                ctx.save();
                ctx.strokeStyle = rgba(col, a);
                ctx.lineWidth = hot ? 2.4 : 1.1;
                ctx.beginPath();
                ctx.moveTo(c0.sx, c0.sy);
                ctx.lineTo(m0.sx, m0.sy);
                ctx.stroke();
                ctx.restore();
              };
            })(pCenter, pMem, tCol, isHot)
          });

          // Port stalk
          drawList.push({
            depth: (pMem.depth + pExt.depth) * 0.5,
            draw: (function (m0, e0, col, hot, sc) {
              return function () {
                var a = hot ? 1 : f.depthAlpha(e0.depth, R_EXT) * 0.90;
                ctx.save();
                ctx.strokeStyle = rgba(col, a);
                ctx.lineWidth = Math.max(1.5, (hot ? 3.5 : 2.1) * sc);
                ctx.beginPath();
                ctx.moveTo(m0.sx, m0.sy);
                ctx.lineTo(e0.sx, e0.sy);
                ctx.stroke();
                ctx.restore();
              };
            })(pMem, pExt, tCol, isHot, pExt.scale)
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
            })(pMem, tCol, isHot)
          });

          // External receptor sphere
          drawList.push({
            depth: pExt.depth - 1,
            draw: (function (e0, rad, col, hot) {
              return function () {
                drawLitSphere(ctx, e0.sx, e0.sy, rad, col, hot ? 1 : f.depthAlpha(e0.depth, R_EXT), hot);
              };
            })(pExt, extRad, cCol, isHot)
          });

          if (isHot || pExt.depth < R_EXT * 0.35) {
            labelCandidates.push({
              priority: isHot ? 3 : 0,
              depth: pExt.depth,
              sx: pExt.sx, sy: pExt.sy, rad: extRad,
              onLeft: pExt.sx < pCenter.sx,
              text: truncate(ed.targetName, isHot ? 26 : 18),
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
    var maxLabels = Math.min(12, Math.max(6, Math.floor(f.H / 48)));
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

  window.__CORPUSWEB_HELIX3D__ = {
    mountHelix3D: mountHelix3D,
    mountCell3D: mountCell3D
  };
})();
