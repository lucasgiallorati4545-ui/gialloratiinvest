/* LSX charts. Hand-written SVG, no libraries. Exposes window.LSXChart.
   - rangeSlice / rangeInfo / availableRanges: slice the REAL daily history for a range button (no resampling, no invented points).
   - create(host, opts): interactive chart (hover / touch crosshair + tooltip, drag-to-zoom, pinch-zoom, animated range changes). */
(function () {
  "use strict";
  var DAY = 86400000;
  var RANGES = ["1D", "1W", "1M", "3M", "YTD", "1Y", "All"];
  var MS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function ts(d) { return new Date(d + "T00:00:00Z").getTime(); }
  function iso(t) { return new Date(t).toISOString().slice(0, 10); }
  function n2(v) { return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function shortDate(d) { var p = d.split("-").map(Number); return MS[p[1] - 1] + " " + p[2] + ", " + p[0]; }
  function sgn(v, dg) { return (v > 0 ? "+" : v < 0 ? "\u2212" : "") + Math.abs(v).toFixed(dg == null ? 2 : dg); }
  function pctOf(a, b) { return a ? ((b - a) / a) * 100 : 0; }
  function reduced() { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); }

  // ---------- ranges ----------
  function shiftMonths(d, delta) {
    var p = d.split("-").map(Number), t = new Date(Date.UTC(p[0], p[1] - 1 + delta, 1));
    var dim = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    return iso(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(p[2], dim)));
  }
  function cutDate(lastD, tf) {
    if (tf === "1W") return iso(ts(lastD) - 7 * DAY);
    if (tf === "1M") return shiftMonths(lastD, -1);
    if (tf === "3M") return shiftMonths(lastD, -3);
    if (tf === "1Y") return shiftMonths(lastD, -12);
    if (tf === "YTD") return lastD.slice(0, 4) + "-01-01";
    return null;
  }
  // The window for a range button. Points are the stored daily closes, untouched.
  // A window starts at the first close on or after the cut date; if the close just before the cut is within 5 days
  // (weekend or market holiday) it is the baseline instead. Returns null when the history does not cover the window.
  function rangeSlice(s, tf) {
    if (!s || s.length < 2) return null;
    if (tf === "All") return s.slice();
    var lastD = s[s.length - 1].d;
    if (tf === "1D") {
      return (ts(lastD) - ts(s[s.length - 2].d)) / DAY <= 5 ? s.slice(-2) : null;
    }
    var cut = cutDate(lastD, tf);
    if (tf === "YTD") { if (s[0].d > lastD.slice(0, 4) + "-01-06") return null; }
    else if (s[0].d > cut) return null;
    var i = -1;
    for (var k = 0; k < s.length; k++) { if (s[k].d >= cut) { i = k; break; } }
    if (i < 0) return null;
    if (i > 0 && s[i].d !== cut && (ts(cut) - ts(s[i - 1].d)) / DAY <= 5) i--;
    var out = s.slice(i);
    return out.length >= 2 ? out : null;
  }
  function rangeInfo(s, tf) {
    var sl = rangeSlice(s, tf);
    if (!sl) return null;
    var a = sl[0], b = sl[sl.length - 1];
    return { tf: tf, slice: sl, from: a.d, to: b.d, start: a.c, end: b.c, chg: b.c - a.c, pct: pctOf(a.c, b.c) };
  }
  // Buttons to show: ranges the history really covers, without duplicates (YTD and All are always kept when valid).
  function availableRanges(s) {
    var out = [], seen = {};
    RANGES.forEach(function (tf) {
      var sl = rangeSlice(s, tf);
      if (!sl) return;
      var k = sl[0].d + "|" + sl.length;
      if (seen[k] && tf !== "YTD" && tf !== "All") return;
      seen[k] = 1; out.push(tf);
    });
    return out;
  }

  // ---------- chart ----------
  var uid = 0;
  function create(host, opt) {
    var id = "lc" + (++uid);
    var S = { s: opt.series || [], extra: opt.extra || null, color: opt.color, fmt: opt.fmt || n2, win: null, model: null, hoverIdx: -1, anim: 0, sel: null };
    var zoomable = opt.zoom !== false;
    var noMotion = reduced();
    var coarse = !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
    host.classList.add("lc");
    host.innerHTML = '<svg class="lc-svg" role="img" tabindex="0" aria-label="' + esc(opt.label || "Price chart") + '"></svg><div class="lc-tip" hidden></div>' +
      (zoomable ? '<button type="button" class="lc-reset" hidden>Reset zoom</button>' : "") +
      (zoomable ? '<div class="lc-hint">' + (coarse ? "Touch to inspect. Pinch to zoom." : "Hover to inspect. Drag to zoom, double-click to reset.") + "</div>" : "");
    var svg = host.querySelector(".lc-svg"), tip = host.querySelector(".lc-tip"), resetBtn = host.querySelector(".lc-reset");
    var W = 600, H = 300, L = 8, R = 56, T = 14, B = 26;
    var cs, col = {};
    function syncCol() {
      cs = getComputedStyle(document.documentElement);
      function v(n, d) { return (cs.getPropertyValue(n) || "").trim() || d; }
      col = { line: v("--line", "#e0e4e9"), dim: v("--dim", "#5b636a"), text: v("--text", "#1d2228"), bg: v("--bg", "#fff"), accent: v("--purple2", "#7e1fff") };
    }
    function size() {
      W = Math.max(240, Math.round(host.clientWidth || 600));
      H = opt.height || (W < 520 ? 250 : 340);
      R = W < 520 ? 54 : 60;
    }
    function vis() { return S.win ? S.s.slice(S.win[0], S.win[1] + 1) : S.s; }
    function visExtra() { return S.extra ? (S.win ? S.extra.slice(S.win[0], S.win[1] + 1) : S.extra) : null; }

    // Build the geometry for a list of points (real points only).
    function build(pts, extra) {
      var vs = pts.map(function (p) { return p.c; });
      if (extra) vs = vs.concat(extra);
      var mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs);
      var pad = (mx - mn || Math.abs(mx) * 0.02 || 1) * 0.1;
      return { pts: pts, extra: extra, lo: mn - pad, hi: mx + pad, t0: ts(pts[0].d), t1: ts(pts[pts.length - 1].d) };
    }
    function X(m, t) { return L + ((t - m.t0) / Math.max(1, m.t1 - m.t0)) * (W - L - R); }
    function Y(m, v) { return T + (1 - (v - m.lo) / (m.hi - m.lo)) * (H - T - B); }
    function xticks(m, labelsOn) {
      var pts = m.pts, n = pts.length, out = [], lastX = -1e9, span = (m.t1 - m.t0) / DAY;
      var cnt = W < 420 ? 3 : W < 700 ? 4 : 5;
      for (var k = 0; k < cnt; k++) {
        var tt = m.t0 + ((m.t1 - m.t0) * k) / (cnt - 1), best = 0, bd = Infinity;
        for (var i = 0; i < n; i++) { var dd = Math.abs(ts(pts[i].d) - tt); if (dd < bd) { bd = dd; best = i; } }
        var x = X(m, ts(pts[best].d));
        if (x - lastX < 62 && k < cnt - 1) continue;
        if (out.length && k === cnt - 1 && x - lastX < 62) out.pop();
        out.push({ x: x, d: pts[best].d, a: k === 0 ? "start" : k === cnt - 1 ? "end" : "middle" });
        lastX = x;
      }
      var long = span > 330;
      return out.map(function (o) {
        var p = o.d.split("-").map(Number), txt = long ? MS[p[1] - 1] + " '" + String(p[0]).slice(2) : MS[p[1] - 1] + " " + p[2];
        return '<text x="' + o.x.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + o.a + '" fill="' + col.dim + '" font-size="11">' + esc(txt) + "</text>";
      }).join("");
    }
    // Paint a model. xs/ys are pixel arrays; revealW clips the line for the draw-in.
    function paint(m, xs, ys, labels, revealW, color) {
      var line = xs.map(function (x, i) { return (i ? "L" : "M") + x.toFixed(1) + "," + ys[i].toFixed(1); }).join(" ");
      var area = line + " L" + xs[xs.length - 1].toFixed(1) + "," + (H - B) + " L" + xs[0].toFixed(1) + "," + (H - B) + " Z";
      var grid = [0, 1, 2, 3, 4].map(function (k) {
        var t = m.lo + ((m.hi - m.lo) * k) / 4, yy = Y(m, t).toFixed(1);
        return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="' + col.line + '"' + (k ? ' stroke-dasharray="2 3"' : "") + '/><text x="' + (W - R + 6) + '" y="' + (Number(yy) + 4) + '" fill="' + col.dim + '" font-size="11">' + n2(t) + "</text>";
      }).join("");
      var ex = "";
      if (m.extra) {
        var ep = xs.map(function (x, i) { return (i ? "L" : "M") + x.toFixed(1) + "," + Y(m, m.extra[Math.min(i, m.extra.length - 1)]).toFixed(1); }).join(" ");
        ex = '<path d="' + ep + '" fill="none" stroke="' + col.dim + '" stroke-width="1.5" stroke-dasharray="4 4"/>';
      }
      svg.setAttribute("viewBox", "0 0 " + W + " " + H);
      svg.setAttribute("width", W); svg.setAttribute("height", H);
      svg.innerHTML = '<defs><clipPath id="' + id + '"><rect x="0" y="0" width="' + (revealW == null ? W : revealW) + '" height="' + H + '"/></clipPath>' +
        '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + color + '" stop-opacity="0.22"/><stop offset="1" stop-color="' + color + '" stop-opacity="0.02"/></linearGradient></defs>' +
        grid + (labels || "") + '<g clip-path="url(#' + id + ')">' + ex + '<path d="' + area + '" fill="url(#' + id + 'g)"/><path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></g>' +
        '<g class="lc-sel"></g><g class="lc-hov" pointer-events="none"></g>';
    }
    function rest() {
      var pts = vis(); if (pts.length < 2) { svg.innerHTML = ""; return null; }
      var m = build(pts, visExtra());
      m.xs = pts.map(function (p) { return X(m, ts(p.d)); });
      m.ys = pts.map(function (p) { return Y(m, p.c); });
      S.model = m; return m;
    }
    function drawRest(revealW) { var m = rest(); if (m) paint(m, m.xs, m.ys, xticks(m), revealW, S.color); return m; }

    // Animations. Only the on-screen drawing is tweened; the stored data and the final frame are exact.
    function ease(t) { return 1 - Math.pow(1 - t, 3); }
    function cancel() { if (S.anim) { cancelAnimationFrame(S.anim); S.anim = 0; } }
    function drawIn() {
      cancel();
      var m = drawRest(noMotion ? W : 0);
      if (!m || noMotion) return;
      var rect = svg.querySelector("clipPath rect"), t0 = performance.now(), dur = 900;
      (function step(now) {
        var k = Math.max(0, Math.min(1, (now - t0) / dur));
        if (rect) rect.setAttribute("width", ((W - R + 8) * ease(k) + L).toFixed(1));
        if (k < 1) S.anim = requestAnimationFrame(step); else { S.anim = 0; if (rect) rect.setAttribute("width", W); }
      })(t0);
    }
    function valueAt(m, u) { // value of a series at fraction u of its time span (between its real neighbouring points)
      var t = m.t0 + u * (m.t1 - m.t0), p = m.pts, i = 0;
      while (i < p.length - 2 && ts(p[i + 1].d) < t) i++;
      var ta = ts(p[i].d), tb = ts(p[i + 1].d), f = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 1;
      return p[i].c + (p[i + 1].c - p[i].c) * f;
    }
    function morphTo(next) { // next(): applies the new series/window, returns when state is set
      var old = S.model;
      cancel();
      next();
      var m = rest();
      if (!m) return;
      if (noMotion || !old) { paint(m, m.xs, m.ys, xticks(m), W, S.color); return; }
      var N = 72, t0 = performance.now(), dur = 520, color = S.color;
      (function step(now) {
        var k = Math.max(0, Math.min(1, (now - t0) / dur)), e = ease(k);
        if (k >= 1) { S.anim = 0; paint(m, m.xs, m.ys, xticks(m), W, color); return; }
        var mid = { lo: old.lo + (m.lo - old.lo) * e, hi: old.hi + (m.hi - old.hi) * e, extra: null };
        var xs = [], ys = [];
        for (var i = 0; i < N; i++) {
          var u = i / (N - 1), v = valueAt(old, u) + (valueAt(m, u) - valueAt(old, u)) * e;
          xs.push(L + u * (W - L - R)); ys.push(T + (1 - (v - mid.lo) / (mid.hi - mid.lo)) * (H - T - B));
        }
        paint(mid, xs, ys, "", W, color);
        S.anim = requestAnimationFrame(step);
      })(t0);
    }

    // Hover / touch.
    function hide() { var g = svg.querySelector(".lc-hov"); if (g) g.innerHTML = ""; tip.hidden = true; S.hoverIdx = -1; }
    function nearest(px) {
      var m = S.model; if (!m) return -1;
      var best = 0, bd = Infinity;
      for (var i = 0; i < m.xs.length; i++) { var dd = Math.abs(m.xs[i] - px); if (dd < bd) { bd = dd; best = i; } }
      return best;
    }
    function show(i) {
      var m = S.model; if (!m || i < 0) return;
      S.hoverIdx = i;
      var p = m.pts[i], x = m.xs[i], y = m.ys[i], first = m.pts[0].c, chg = p.c - first, pc = pctOf(first, p.c);
      var g = svg.querySelector(".lc-hov"); if (!g) return;
      var c = chg > 0 ? "var(--green)" : chg < 0 ? "var(--red)" : "var(--dim)";
      g.innerHTML = '<line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + col.dim + '" stroke-dasharray="3 3"/>' +
        '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4.5" fill="' + S.color + '" stroke="' + col.bg + '" stroke-width="2"/>';
      var ex = m.extra ? '<div class="lc-t3">' + esc(opt.extraLabel || "Benchmark") + " " + S.fmt(m.extra[Math.min(i, m.extra.length - 1)]) + "</div>" : "";
      tip.innerHTML = '<div class="lc-t1">' + esc(shortDate(p.d)) + '</div><div class="lc-t2">' + esc(S.fmt(p.c)) + '</div><div class="lc-t3" style="color:' + c + '">' + sgn(chg) + " (" + sgn(pc) + "%)</div>" + ex;
      tip.hidden = false;
      var tw = tip.offsetWidth || 120, left = x + 14;
      if (left + tw > W - 4) left = x - 14 - tw;
      tip.style.left = Math.max(4, left).toFixed(0) + "px"; tip.style.top = (T + 2) + "px";
      if (opt.onHover) opt.onHover(p, i, m);
    }
    function localX(e) { var r = svg.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * W; }
    function inPlot(px) { return px >= L - 4 && px <= W - R + 8; }

    // Zoom (index window over the current series; always snaps to real points).
    function setWin(a, b, animate) {
      var n = S.s.length;
      a = Math.max(0, Math.round(a)); b = Math.min(n - 1, Math.round(b));
      if (b - a < 2) return;
      var full = a <= 0 && b >= n - 1;
      var apply = function () { S.win = full ? null : [a, b]; if (resetBtn) resetBtn.hidden = full; };
      if (animate) morphTo(apply); else { apply(); var m = drawRest(W); if (m && S.hoverIdx >= 0) show(Math.min(S.hoverIdx, m.pts.length - 1)); }
      if (opt.onZoom) opt.onZoom(vis());
    }
    function resetZoom() { if (S.win) setWin(0, S.s.length - 1, true); }
    function canZoom() { return zoomable && S.s.length >= 8; }

    var ptrs = {}, nptr = 0, drag = null, pinch = null;
    function pinchState() {
      var ids = Object.keys(ptrs), a = ptrs[ids[0]], b = ptrs[ids[1]];
      return { dist: Math.max(1, Math.abs(a.x - b.x)), mid: (a.x + b.x) / 2 };
    }
    svg.addEventListener("pointerdown", function (e) {
      ptrs[e.pointerId] = { x: localX(e), type: e.pointerType }; nptr = Object.keys(ptrs).length;
      try { svg.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      if (nptr === 2 && canZoom()) {
        hide(); drag = null;
        var ps = pinchState(), w = S.win || [0, S.s.length - 1], m = S.model;
        pinch = { d0: ps.dist, a: w[0], b: w[1], midFrac: Math.min(1, Math.max(0, (ps.mid - L) / (W - L - R))) };
        return;
      }
      var px = localX(e);
      if (e.pointerType === "mouse" && e.button === 0 && canZoom() && inPlot(px)) { drag = { x0: px, x1: px, on: false }; }
      if (e.pointerType !== "mouse" && inPlot(px)) show(nearest(px));
    });
    svg.addEventListener("pointermove", function (e) {
      var px = localX(e);
      if (ptrs[e.pointerId]) ptrs[e.pointerId].x = px;
      if (pinch && nptr === 2) {
        var ps = pinchState(), span0 = pinch.b - pinch.a, span = span0 * (pinch.d0 / ps.dist);
        var n = S.s.length; span = Math.max(3, Math.min(n - 1, span));
        var anchor = pinch.a + pinch.midFrac * span0, a = anchor - ((ps.mid - L) / (W - L - R)) * span;
        a = Math.max(0, Math.min(n - 1 - span, a));
        if (!pinch.raf) pinch.raf = requestAnimationFrame(function () { if (pinch) { pinch.raf = 0; setWin(a, a + span, false); } });
        return;
      }
      if (drag) {
        drag.x1 = px;
        if (!drag.on && Math.abs(drag.x1 - drag.x0) > 6) drag.on = true;
        if (drag.on) {
          var g = svg.querySelector(".lc-sel"), xa = Math.max(L, Math.min(drag.x0, drag.x1)), xb = Math.min(W - R, Math.max(drag.x0, drag.x1));
          if (g) g.innerHTML = '<rect x="' + xa.toFixed(1) + '" y="' + T + '" width="' + Math.max(0, xb - xa).toFixed(1) + '" height="' + (H - T - B) + '" fill="' + col.accent + '" fill-opacity="0.16" stroke="' + col.accent + '" stroke-opacity="0.5"/>';
          hide(); return;
        }
      }
      if (e.pointerType === "mouse" && nptr === 0 || e.pointerType !== "mouse" || (e.pointerType === "mouse" && drag && !drag.on)) {
        if (inPlot(px)) show(nearest(px)); else hide();
      }
    });
    function up(e) {
      var wasDrag = drag; delete ptrs[e.pointerId]; nptr = Object.keys(ptrs).length;
      if (nptr < 2) pinch = null;
      if (wasDrag && wasDrag.on && S.model) {
        var m = S.model, xa = Math.min(wasDrag.x0, wasDrag.x1), xb = Math.max(wasDrag.x0, wasDrag.x1), ia = -1, ib = -1;
        for (var i = 0; i < m.xs.length; i++) { if (m.xs[i] >= xa - 0.5 && ia < 0) ia = i; if (m.xs[i] <= xb + 0.5) ib = i; }
        var base = S.win ? S.win[0] : 0;
        if (ia >= 0 && ib - ia >= 2) setWin(base + ia, base + ib, true);
        else { var g = svg.querySelector(".lc-sel"); if (g) g.innerHTML = ""; }
      } else { var g2 = svg.querySelector(".lc-sel"); if (g2) g2.innerHTML = ""; }
      drag = null;
      if (e.pointerType !== "mouse") setTimeout(function () { if (!nptr) hide(); }, 1600);
    }
    svg.addEventListener("pointerup", up);
    svg.addEventListener("pointercancel", function (e) { drag = null; delete ptrs[e.pointerId]; nptr = Object.keys(ptrs).length; pinch = null; hide(); });
    svg.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse" && !drag) hide(); });
    svg.addEventListener("dblclick", resetZoom);
    svg.addEventListener("wheel", function (e) {
      if (!e.ctrlKey || !canZoom()) return; // only pinch gestures on a trackpad; normal scrolling stays untouched
      e.preventDefault();
      var w = S.win || [0, S.s.length - 1], span = w[1] - w[0], f = Math.exp(e.deltaY * 0.01), ns = Math.max(3, Math.min(S.s.length - 1, span * f));
      var frac = Math.min(1, Math.max(0, (localX(e) - L) / (W - L - R))), anchor = w[0] + frac * span, a = anchor - frac * ns;
      a = Math.max(0, Math.min(S.s.length - 1 - ns, a)); setWin(a, a + ns, false);
    }, { passive: false });
    svg.addEventListener("keydown", function (e) {
      var m = S.model; if (!m) return;
      var i = S.hoverIdx < 0 ? m.pts.length - 1 : S.hoverIdx;
      if (e.key === "ArrowLeft") i = Math.max(0, i - 1); else if (e.key === "ArrowRight") i = Math.min(m.pts.length - 1, i + 1); else if (e.key === "Escape") { hide(); return; } else return;
      e.preventDefault(); show(i);
    });
    if (resetBtn) resetBtn.addEventListener("click", resetZoom);
    svg.addEventListener("blur", function () { hide(); });

    var rzT = 0, lastW = 0;
    function onResize() {
      if (Math.round(host.clientWidth) === lastW) return;
      cancel(); size(); lastW = Math.round(host.clientWidth); drawRest(W); hide();
    }
    var ro = null;
    if (window.ResizeObserver) { ro = new ResizeObserver(function () { cancelAnimationFrame(rzT); rzT = requestAnimationFrame(onResize); }); ro.observe(host); }
    else window.addEventListener("resize", onResize);

    syncCol(); size(); lastW = Math.round(host.clientWidth);
    drawIn();
    return {
      // Switch to another range: animates between the two drawings; the data stays the real stored closes.
      setSeries: function (series, color, extra) {
        S.s = series; S.extra = extra || null; S.color = color || S.color; S.win = null; if (resetBtn) resetBtn.hidden = true;
        hide(); morphTo(function () {});
        if (opt.onZoom) opt.onZoom(series);
      },
      reset: resetZoom,
      current: function () { return vis(); },
      destroy: function () { cancel(); if (ro) ro.disconnect(); else window.removeEventListener("resize", onResize); }
    };
  }
  window.LSXChart = { RANGES: RANGES, rangeSlice: rangeSlice, rangeInfo: rangeInfo, availableRanges: availableRanges, create: create, cutDate: cutDate };
})();
