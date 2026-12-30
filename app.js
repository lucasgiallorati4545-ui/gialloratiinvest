/* LSX home page. Vanilla JS port of the canvas. Data comes from data.js (window.LSX_DATA). */
(function () {
  "use strict";
  var D = window.LSX_DATA;
  var view = document.getElementById("view");
  var DAY = 86400000;
  var SECTOR_COLORS = {};
  // Chart colors follow the CSS theme variables, so charts redraw correctly in dark mode.
  var C = {};
  function syncColors() {
    var cs = getComputedStyle(document.documentElement);
    function v(n, d) { return (cs.getPropertyValue(n) || "").trim() || d; }
    C.line = v("--line", "#e0e4e9"); C.dim = v("--dim", "#5b636a"); C.text = v("--text", "#1d2228"); C.bg = v("--bg", "#ffffff");
    C.navy = v("--purple", "#6001d2"); C.walnut = v("--purple2", "#7e1fff"); C.green = v("--green", "#008a00"); C.red = v("--red", "#d60a22");
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    SECTOR_COLORS = dark ? { Business: "#b48cff", School: "#7c4dff", Scouts: "#9aa4ae", Hobbies: "#e2d4ff" }
                         : { Business: "#6001d2", School: "#a35cff", Scouts: "#5b636a", Hobbies: "#c9b6ea" };
  }
  syncColors();
  var ACCT = window.LSX_ACCT && window.LSX_ACCT.enabled() ? window.LSX_ACCT : null;
  var state = { tf: "YTD", news: 12, qtab: "summary", nf: "", nk: "", hl: "$LUCAS" };
  var chartCtx = null;

  // ---------- helpers ----------
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function ts(d) { return new Date(d + "T00:00:00Z").getTime(); }
  var MS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function shortDate(d) { var p = d.split("-").map(Number); return MS[p[1] - 1] + " " + p[2] + ", " + p[0]; }
  function noYear(s) { return s.replace(/, \d{4}$/, ""); }
  function longDate(d) {
    var W = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    var M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    var p = d.split("-").map(Number);
    return W[new Date(d + "T12:00:00Z").getUTCDay()] + ", " + M[p[1] - 1] + " " + p[2] + ", " + p[0];
  }
  function monDay(d) {
    var M = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
    var p = d.split("-").map(Number);
    return M[p[1] - 1] + " " + p[2];
  }
  function n2(v) { return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function sgn(v, dg) { dg = dg == null ? 2 : dg; return (v > 0 ? "+" : v < 0 ? "\u2212" : "") + Math.abs(v).toFixed(dg); }
  function pctStr(p) { return sgn(p) + "%"; }
  function cls(v) { return v > 0 ? "up" : v < 0 ? "down" : "flat"; }
  function col(v) { return v > 0 ? C.green : v < 0 ? C.red : C.dim; }
  function arrow(v) { return v > 0 ? "\u25B2" : v < 0 ? "\u25BC" : "\u2013"; }
  function pct(a, b) { return a ? ((b - a) / a) * 100 : 0; }
  function key(sym) { return sym.replace("$", ""); }
  function orderUrl(side, sym) { return "/order/?side=" + side + "&ticker=" + encodeURIComponent(key(sym).toUpperCase()); }
  var SIDE_LABEL = { buy: "Buy", sell: "Sell", short: "Short", cover: "Cover" };
  var SIDE_PAST = { buy: "bought", sell: "sold", short: "shorted", cover: "covered" };
  function isUp(side) { return side === "buy" || side === "cover"; }
  function obtn(side, sym, big) {
    var c = "obtn " + side + (big ? " big" : ""), label = SIDE_LABEL[side] || "Sell";
    if (ACCT) return '<button type="button" class="' + c + '" data-trade="' + side + '" data-sym="' + esc(sym) + '">' + label + "</button>";
    return '<a class="' + c + '" href="' + orderUrl(side, sym) + '">' + label + "</a>";
  }
  // Shares can be fractional (up to 4 decimals): show 2, 0.5, 1.2345.
  function shs(v) { return Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 }); }
  function money(v) { return (v < 0 ? "\u2212" : "") + "$" + n2(Math.abs(v)); }
  function smoney(v) { return (v > 0 ? "+" : v < 0 ? "\u2212" : "") + "$" + n2(Math.abs(v)); }
  function qhref(sym) { return "#/quote/" + key(sym); }

  // ---------- derived data ----------
  var stats = [];
  function computeStats() {
  stats = D.tickers.map(function (t) {
    var s = t.series, last = s[s.length - 1], prev = s.length > 1 ? s[s.length - 2] : last;
    return { t: t, last: last.c, prev: prev.c, chg: last.c - prev.c, chgp: pct(prev.c, last.c) };
  });
  setYtdLabel();
  }
  computeStats();
  function findT(k) { for (var i = 0; i < D.tickers.length; i++) { if (key(D.tickers[i].s).toUpperCase() === k.toUpperCase()) return D.tickers[i]; } return null; }
  function ytdUsd(v) { return (v > 0 ? "+" : v < 0 ? "\u2212" : "") + "$" + Math.abs(v).toFixed(0); }
  function ytdPct(v) { return (v > 0 ? "+" : v < 0 ? "\u2212" : "") + Math.abs(v).toFixed(2) + "%"; }
  var lucasYtdLabel;
  function setYtdLabel() { lucasYtdLabel = D.lucasYtd ? ytdUsd(D.lucasYtd.usd) + (D.lucasYtd.pct != null ? " \u00b7 " + ytdPct(D.lucasYtd.pct) : "") + " YTD" : ""; }
  setYtdLabel();
  function basisLabel(t, short) { return t.basis === "market" ? "Index close" : t.basis === "real" ? "Grade %" : short ? "Example" : "Example data"; }

  // ---------- charts ----------
  // Interactive charts live in charts.js (window.LSXChart). Here: sparklines, tile charts and the mount step.
  function spark(s, w, h, label) {
    if (s.length < 2) return '<svg width="' + w + '" height="' + h + '"></svg>';
    var vs = s.map(function (p) { return p.c; }), mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs), span = mx - mn || 1;
    var up = s[s.length - 1].c >= s[0].c, color = up ? C.green : C.red, pad = 2;
    var xy = s.map(function (p, i) { return [pad + (i / (s.length - 1)) * (w - 2 * pad), h - pad - ((p.c - mn) / span) * (h - 2 * pad)]; });
    var pts = xy.map(function (q) { return q[0].toFixed(1) + "," + q[1].toFixed(1); }).join(" ");
    var area = "M" + xy[0][0].toFixed(1) + "," + (h - pad) + " L" + pts.split(" ").join(" L") + " L" + xy[xy.length - 1][0].toFixed(1) + "," + (h - pad) + " Z";
    var end = xy[xy.length - 1];
    return '<svg class="spk" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="' + esc(label || "Trend") + '"><title>' + esc((label || "Trend") + ": " + n2(s[0].c) + " to " + n2(s[s.length - 1].c)) + '</title>' +
      '<path d="' + area + '" fill="' + color + '" fill-opacity="0.12"/><polyline points="' + pts + '" fill="none" stroke="' + color + '" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<circle cx="' + end[0].toFixed(1) + '" cy="' + end[1].toFixed(1) + '" r="2" fill="' + color + '"/></svg>';
  }
  function miniChart(s, color) {
    var W = 300, H = 96, P = 4;
    if (s.length < 2) return '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none"></svg>';
    var vs = s.map(function (p) { return p.c; }), mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs), span = mx - mn || 1;
    var pts = s.map(function (p, i) { return (P + (i / (s.length - 1)) * (W - 2 * P)).toFixed(1) + "," + (P + (1 - (p.c - mn) / span) * (H - 2 * P)).toFixed(1); });
    var line = "M" + pts.join(" L");
    var area = line + " L" + (W - P).toFixed(1) + "," + (H - P) + " L" + P + "," + (H - P) + " Z";
    return '<svg class="spk-wipe" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" aria-hidden="true"><path d="' + area + '" fill="' + color + '" fill-opacity="0.07"/><path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>';
  }
  function tileSeries(t) { var s = t.series; return t.s === "$LUCAS" && s.length > 1 && s[0].d < "2026-01-01" ? s.slice(1) : s; }

  var QC = null, NC = null, curQuote = null, activeInfo = null, activeTf = null;
  function destroyCharts() { if (QC) { QC.destroy(); QC = null; } if (NC) { NC.destroy(); NC = null; } }
  function chartFmt(t) { return t.unit === "pct" ? function (v) { return n2(v) + "%"; } : n2; }
  function mountAll() {
    var host = view.querySelector("[data-qchart]");
    if (host && curQuote && activeInfo) {
      QC = window.LSXChart.create(host, { series: activeInfo.slice, color: activeInfo.pct >= 0 ? C.green : C.red, fmt: chartFmt(curQuote), height: state.qtab === "chart" ? 420 : null,
        label: curQuote.name + " price chart", onZoom: function (pts) { updateRangeUI(pts); } });
      updateRangeUI(null);
    }
    var nh = view.querySelector("[data-navchart]");
    if (nh) {
      var nav = D.fund.nav, be = D.fund.benchmarkEndPct;
      NC = window.LSXChart.create(nh, { series: nav.map(function (p) { return { d: p.d, c: p.v }; }), extra: nav.map(function (p, i) { return nav[0].v * (1 + (be / 100) * (i / Math.max(1, nav.length - 1))); }),
        color: C.walnut, zoom: false, height: 280, label: "Fund value vs benchmark, index points", extraLabel: "Joke benchmark" });
    }
    animateCounts();
  }
  function wireChart() { mountAll(); }
  function navChart() { return '<div class="navhost" data-navchart></div>'; }

  // Range readouts: the percent is always the first point of the window against the last point of the window.
  function updateRangeUI(pts) {
    if (!activeInfo) return;
    var zoomed = pts && pts.length >= 2 && pts.length !== activeInfo.slice.length;
    var p = zoomed ? pts : activeInfo.slice, a = p[0], b = p[p.length - 1], chg = b.c - a.c, pc = pct(a.c, b.c);
    var el = document.getElementById("qrange"), bar = document.getElementById("rangebar");
    var ytdLbl = !zoomed && curQuote.s === "$LUCAS" && activeInfo.tf === "YTD" && D.lucasYtd;
    if (el) { el.style.color = col(ytdLbl ? D.lucasYtd.usd : pc); el.textContent = ytdLbl ? ytdUsd(D.lucasYtd.usd) + " YTD" : (zoomed ? "Zoom" : activeInfo.tf) + ": " + arrow(pc) + " " + pctStr(pc); }
    if (bar) bar.innerHTML = "<span>" + esc(shortDate(a.d)) + " \u2192 " + esc(shortDate(b.d)) + "</span><span>" + n2(a.c) + " \u2192 " + n2(b.c) + '</span><b style="color:' + col(pc) + '">' + arrow(pc) + " " + sgn(chg) + " (" + pctStr(pc) + ")</b>";
  }
  function setTf(tf) {
    if (!curQuote || !QC) return;
    var info = window.LSXChart.rangeInfo(curQuote.series, tf);
    if (!info) return;
    state.tf = tf; activeTf = tf; activeInfo = info;
    var bs = view.querySelectorAll(".tfs button");
    for (var i = 0; i < bs.length; i++) { var on = bs[i].getAttribute("data-tf") === tf; bs[i].classList.toggle("on", on); bs[i].setAttribute("aria-pressed", on ? "true" : "false"); }
    QC.setSeries(info.slice, info.pct >= 0 ? C.green : C.red);
    updateRangeUI(null);
  }

  // Prices count to their value and flash green/red: on page load (from the previous close) and on a live data refresh.
  var REDUCED = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var cntMode = "none", liveFrom = {};
  function prevOf(sym) { var st = statBy(sym); return st ? st.prev : null; }
  function cnt(sym, to, fmt) {
    fmt = fmt || "n2";
    var from = to;
    if (cntMode === "fresh") { var pv = prevOf(sym); from = fmt === "pct" ? 0 : (pv == null ? to : pv); }
    else if (cntMode === "live" && liveFrom[sym]) from = fmt === "pct" ? liveFrom[sym].p : liveFrom[sym].c;
    return '<span class="cnt" data-cnt data-fmt="' + fmt + '" data-to="' + to + '" data-from="' + from + '">' + (fmt === "pct" ? pctStr(to) : n2(to)) + "</span>";
  }
  function animateCounts() {
    var els = view.querySelectorAll("[data-cnt]"), jobs = [], i;
    for (i = 0; i < els.length; i++) {
      var el = els[i], to = Number(el.getAttribute("data-to")), from = Number(el.getAttribute("data-from"));
      if (!isFinite(to) || !isFinite(from) || from === to) continue;
      jobs.push({ el: el, to: to, from: from, f: el.getAttribute("data-fmt") === "pct" ? pctStr : n2 });
    }
    cntMode = "none";
    if (!jobs.length || REDUCED) return;
    var t0 = performance.now(), dur = 850;
    jobs.forEach(function (j) { j.el.textContent = j.f(j.from); j.el.classList.add(j.to > j.from ? "fl-up" : "fl-dn"); });
    (function step(now) {
      var k = Math.max(0, Math.min(1, (now - t0) / dur)), e = 1 - Math.pow(1 - k, 3);
      jobs.forEach(function (j) { j.el.textContent = j.f(k >= 1 ? j.to : j.from + (j.to - j.from) * e); });
      if (k < 1) requestAnimationFrame(step);
      else setTimeout(function () { jobs.forEach(function (j) { j.el.classList.remove("fl-up", "fl-dn"); }); }, 600);
    })(t0);
  }

  // ---------- pieces ----------
  var KIND = { headline: "Headline", index: "Index move", grade: "Graded work", quarter: "Quarter grade", category: "Class averages", ipo: "Listing", example: "Example data" };
  var KGROUPS = [["", "All"], ["headline", "Headlines"], ["grades", "Grades"], ["index", "Index"], ["example", "Example data"]];
  function inGroup(n, g) { if (!g) return true; if (g === "grades") return n.k === "grade" || n.k === "quarter" || n.k === "category" || n.k === "ipo"; return n.k === g; }
  function wireFor(sym) { return (D.wire || []).filter(function (n) { return n.s === sym; }); }
  function storyHtml(n) {
    return '<div class="story"><div class="meta"><a href="' + qhref(n.s) + '">' + esc(n.s) + '</a><span class="kind' + (n.ex ? " ex" : "") + '">' + esc(KIND[n.k] || "News") + "</span><span>" + esc(monDay(n.d)) + "</span></div>" +
      '<div class="hl"><span class="ar" style="color:' + col(n.dir) + '">' + arrow(n.dir) + "</span>" + esc(n.h) + '</div><div class="bd">' + esc(n.b) + "</div></div>";
  }
  // The home "Why it moved" feed: only the curated big headlines (D.news).
  function newsFeed(items, title) {
    var shown = items.slice(0, state.news);
    var h = '<div class="h2">' + esc(title) + "</div>";
    if (!items.length) h += '<div class="empty">No moves recorded for this ticker yet.</div>';
    h += shown.map(function (n) {
      return '<div class="story"><div class="meta"><a href="' + qhref(n.s) + '">' + esc(n.s) + "</a> &nbsp;&middot;&nbsp; " + esc(monDay(n.d)) + "</div>" +
        '<div class="hl"><span class="ar" style="color:' + col(n.dir) + '">' + arrow(n.dir) + "</span>" + esc(n.h) + '</div><div class="bd">' + esc(n.b) + "</div></div>";
    }).join("");
    if (items.length > state.news) h += '<button class="linkbtn" data-more="1">More stories</button>';
    if ((D.wire || []).length > items.length) h += '<a class="linkbtn newslink" href="#/news">All news and updates &rarr;</a>';
    return '<div id="news">' + h + "</div>";
  }
  // Paged list of wire items (News tab and News page).
  function wireList(items, empty) {
    var limit = Math.max(state.news, 20), shown = items.slice(0, limit), h = "", lastD = "";
    if (!items.length) return '<div class="empty">' + esc(empty) + "</div>";
    shown.forEach(function (n) {
      if (n.d !== lastD) { lastD = n.d; h += '<div class="dayhead">' + esc(shortDate(n.d)) + "</div>"; }
      h += storyHtml(n);
    });
    if (items.length > limit) h += '<button class="linkbtn" data-more="1">Show more (' + (items.length - limit) + " left)</button>";
    return h;
  }
  function renderNews() {
    var all = D.wire || [], syms = [];
    D.tickers.forEach(function (t) { if (all.some(function (n) { return n.s === t.s; })) syms.push(t.s); });
    var items = all.filter(function (n) { return (!state.nf || n.s === state.nf) && inGroup(n, state.nk); });
    var chips = '<div class="chips" role="group" aria-label="Filter by ticker"><button type="button" data-nf=""' + (!state.nf ? ' class="on"' : "") + ">All tickers</button>" +
      syms.map(function (s) { return '<button type="button" data-nf="' + esc(s) + '"' + (state.nf === s ? ' class="on"' : "") + ">" + esc(s) + "</button>"; }).join("") + "</div>";
    var kinds = '<div class="chips" role="group" aria-label="Filter by type">' + KGROUPS.map(function (g) { return '<button type="button" data-nk="' + g[0] + '"' + (state.nk === g[0] ? ' class="on"' : "") + ">" + g[1] + "</button>"; }).join("") + "</div>";
    return '<div class="stack"><div class="pagehead stacked"><h1>News</h1><p>Every update on the exchange: headlines, graded work, quarter grades and Lucas Portfolio Index moves, built from the real record. ' + items.length + ' stories. Example-data tickers are labeled.</p></div>' +
      chips + kinds + '<div class="newslist">' + wireList(items, "Nothing matches that filter yet.") + "</div></div>";
  }
  function moverList(title, rows) {
    var body = rows.length ? rows.map(function (x) {
      return '<tr class="click" data-href="' + qhref(x.t.s) + '"><td class="l"><b>' + esc(x.t.s) + '</b> <span class="serif" style="color:' + C.dim + ';font-family:var(--serif)">' + esc(x.t.name) + "</span></td><td>" + n2(x.last) + '</td><td style="color:' + col(x.chgp) + '"><span class="pcf ' + cls(x.chgp) + '">' + arrow(x.chgp) + " " + pctStr(x.chgp) + '</span></td></tr>';
    }).join("") : '<tr><td colspan="3" class="l serif flat" style="font-style:italic">None in the last session.</td></tr>';
    return '<div class="movers-col"><div class="h2">' + title + '</div><table><thead><tr><th class="l" style="border-top:none">Symbol</th><th style="border-top:none">Last</th><th style="border-top:none">Chg %</th></tr></thead><tbody>' + body + "</tbody></table></div>";
  }
  function quotesTable() {
    var rows = stats.map(function (x) {
      return '<tr class="click" data-href="' + qhref(x.t.s) + '"><td class="l" style="font-weight:700">' + esc(x.t.s) + '</td><td class="l serif">' + esc(x.t.name) +
        (x.t.s === "$LUCAS" && D.lucasYtd ? '<span class="' + cls(D.lucasYtd.usd) + '" style="font-size:11.5px;font-weight:700;margin-left:8px;white-space:nowrap">' + lucasYtdLabel + "</span>" : "") +
        '</td><td style="font-weight:700">' + cnt(x.t.s, x.last) + '</td><td class="flat">' + n2(x.prev) + '</td><td class="' + cls(x.chg) + '">' + sgn(x.chg) + '</td><td class="' + cls(x.chgp) + '"><span class="pcf ' + cls(x.chgp) + '">' + arrow(x.chgp) + " " + pctStr(x.chgp) + '</span>' +
        '</td><td class="c" style="padding:3px 8px">' + spark(x.t.series.slice(-30), 84, 24, x.t.s + " trend") + '</td><td class="l small">' + basisLabel(x.t, true) + '</td><td class="c" style="padding:3px 6px">' + obtn("buy", x.t.s) + " " + obtn("sell", x.t.s) + "</td></tr>";
    }).join("");
    rows += D.preIpo.map(function (p) {
      return '<tr><td class="l flat" style="font-weight:700">' + esc(p.s) + '</td><td class="l serif flat">' + esc(p.name) + '</td><td class="flat">&ndash;</td><td></td><td></td><td></td><td></td><td class="l small">Pre-IPO</td><td class="c" style="padding:3px 6px">' + obtn("buy", p.s) + "</td></tr>";
    }).join("");
    return '<table><thead><tr><th class="l">Symbol</th><th class="l">Name</th><th>Last</th><th>Prev</th><th>Chg</th><th>Chg %</th><th class="c">Trend</th><th class="l">Basis</th><th class="c">Order</th></tr></thead><tbody>' + rows + "</tbody></table>";
  }

  // ---------- views ----------
  function renderHome() {
    var byMove = stats.filter(function (x) { return x.t.s !== "$LUCAS"; }).sort(function (a, b) { return b.chgp - a.chgp; });
    var gainers = byMove.filter(function (x) { return x.chgp > 0; }).slice(0, 5);
    var losers = byMove.filter(function (x) { return x.chgp < 0; }).slice(-5).reverse();
    var tiles = stats.map(function (x) {
      var ser = x.t.series[0].d < "2026-01-01" && x.t.s === "$LUCAS" ? x.t.series.slice(1) : x.t.series;
      var up = x.t.series.length > 1 ? ser[ser.length - 1].c >= ser[0].c : true;
      return '<div class="tile"><div class="tile-head"><a class="sym" href="' + qhref(x.t.s) + '"><span class="sym-t">' + esc(x.t.s) + '</span><span class="sym-n">' + esc(x.t.name) + '</span></a><div class="btns">' + obtn("buy", x.t.s) + obtn("sell", x.t.s) + "</div></div>" +
        '<div class="price-row"><span class="p">' + cnt(x.t.s, x.last) + '</span><span class="c ' + cls(x.chgp) + '"><span class="pcf ' + cls(x.chgp) + '">' + arrow(x.chgp) + " " + sgn(x.chg) + " (" + pctStr(x.chgp) + ')</span></span>' +
        (x.t.s === "$LUCAS" && D.lucasYtd ? '<span class="ytd ' + cls(D.lucasYtd.usd) + '">' + lucasYtdLabel + "</span>" : "") + "</div>" +
        '<a class="tile-chart" href="' + qhref(x.t.s) + '" data-t="' + esc(x.t.s) + '" aria-label="Open ' + esc(x.t.s) + ' quote">' + miniChart(ser, up ? C.green : C.red) + '<span class="mini-ln" hidden></span><span class="mini-tip" hidden></span></a>' +
        '<div class="tile-foot"><span>' + shortDate(ser[0].d) + "</span><span>" + basisLabel(x.t) + "</span><span>" + shortDate(ser[ser.length - 1].d) + "</span></div></div>";
    }).join("");
    tiles += D.preIpo.map(function (p) {
      return '<div class="tile"><div class="tile-head"><div><span class="sym-t flat">' + esc(p.s) + '</span><span class="sym-n">' + esc(p.name) + "</span></div>" + obtn("buy", p.s) + '</div><div class="pre">Pre-IPO, orders open. Fills at the IPO price once grades post.</div></div>';
    }).join("");
    return '<div class="pagehead stacked"><h1>Markets</h1><p>Class tickers trade at the real course grade percent. $LUCAS is the Lucas Portfolio Index' + (D.indexLast ? " (last close " + shortDate(D.indexLast) + ")" : "") + ". $LGWW, $GOLF and $SNOW use example data.</p></div>" +
      '<div class="lsx-home"><div class="lsx-main"><div class="h2">All tickers</div><div class="lsx-charts">' + tiles + "</div>" +
      '<div style="margin-top:26px"><div class="h2">Market quotes</div><div class="tw">' + quotesTable() + '</div><div class="note">Click any row for the quote page.</div></div>' +
      '<div class="movers">' + moverList("Top gainers", gainers) + moverList("Top losers", losers) + "</div></div>" +
      '<aside class="lsx-side">' + newsFeed(D.news, "Why it moved") + "</aside></div>";
  }

  // ---------- quote stats (all computed from the stored daily closes) ----------
  function chgHtml(chg, p, dg) { return '<span class="' + cls(p) + '">' + arrow(p) + " " + pctStr(p) + '</span> <span class="sm">(' + sgn(chg, dg == null ? 2 : dg) + ")</span>"; }
  function dayMoves(s) {
    var out = [];
    for (var i = 1; i < s.length; i++) { if ((ts(s[i].d) - ts(s[i - 1].d)) / DAY <= 5) out.push({ d: s[i].d, p: pct(s[i - 1].c, s[i].c) }); }
    return out;
  }
  function marketRows(cur) {
    var s = cur.series, last = s[s.length - 1], prev = s.length > 1 ? s[s.length - 2] : last, rows = [], LC = window.LSXChart;
    rows.push(["Previous close", esc(n2(prev.c))]);
    rows.push(["Day change", chgHtml(last.c - prev.c, pct(prev.c, last.c))]);
    [["1W", "1-week change"], ["1M", "1-month change"], ["3M", "3-month change"], ["YTD", "Year to date"], ["1Y", "1-year change"]].forEach(function (r) {
      var inf = LC.rangeInfo(s, r[0]);
      if (inf) rows.push([r[1] + " (since " + noYear(shortDate(inf.from)) + ")", chgHtml(inf.chg, inf.pct)]);
    });
    var yr = LC.rangeSlice(s, "1Y"), win = yr || s, hi = win[0], lo = win[0];
    win.forEach(function (p) { if (p.c > hi.c) hi = p; if (p.c < lo.c) lo = p; });
    var since = yr ? "52-week" : "since " + noYear(shortDate(s[0].d));
    rows.push([yr ? "52-week high (close)" : "High " + since + " (close)", esc(n2(hi.c) + " \u00b7 " + noYear(shortDate(hi.d)))]);
    rows.push([yr ? "52-week low (close)" : "Low " + since + " (close)", esc(n2(lo.c) + " \u00b7 " + noYear(shortDate(lo.d)))]);
    rows.push(["Latest vs high", '<span class="' + cls(pct(hi.c, last.c)) + '">' + pctStr(pct(hi.c, last.c)) + "</span>"]);
    if (cur.s === "$LUCAS") rows.push(["Peak return since " + noYear(shortDate(s[0].d)), '<span class="up">' + pctStr(pct(s[0].c, hi.c)) + "</span>"]);
    var mv = dayMoves(s);
    if (mv.length >= 5) {
      var best = mv[0], worst = mv[0], ups = 0;
      mv.forEach(function (m) { if (m.p > best.p) best = m; if (m.p < worst.p) worst = m; if (m.p > 0) ups++; });
      rows.push(["Best day", '<span class="up">' + pctStr(best.p) + "</span> <span class=\"sm\">(" + esc(noYear(shortDate(best.d))) + ")</span>"]);
      rows.push(["Worst day", '<span class="down">' + pctStr(worst.p) + "</span> <span class=\"sm\">(" + esc(noYear(shortDate(worst.d))) + ")</span>"]);
      rows.push(["Up days", esc(ups + " of " + mv.length + " (" + Math.round((ups / mv.length) * 100) + "%)")]);
    }
    rows.push(["Sessions logged", esc(String(s.length))]);
    rows.push(["Sector", esc(cur.sector)]);
    rows.push(["First logged", esc(shortDate(s[0].d))]);
    return rows;
  }
  function classRows(cur) {
    var s = cur.series, last = s[s.length - 1], dt = cur.detail, q1 = dt.quarters[0].g, q2 = dt.quarters[1].g, tr = dt.trades, rows = [];
    rows.push(["Course grade (S1)", esc(n2(last.c) + "%")], ["Q1 grade", esc(n2(q1) + "%")], ["Q2 grade (current)", esc(n2(q2) + "%")]);
    rows.push(["Q2 vs Q1", '<span class="' + cls(q2 - q1) + '">' + sgn(q2 - q1, 1) + " pts</span>"]);
    rows.push(["Change since Q1", '<span class="' + cls(pct(s[0].c, last.c)) + '">' + pctStr(pct(s[0].c, last.c)) + "</span>"]);
    rows.push(["Sector", esc(cur.sector)], ["Graded items logged", esc(String(tr.length))]);
    if (tr.length) {
      var pcs = tr.map(function (t) { return { n: t.n, d: t.d, p: (t.s / t.m) * 100 }; }), sum = 0, got = 0, tot = 0, above = 0;
      tr.forEach(function (t) { got += t.s; tot += t.m; });
      pcs.forEach(function (x) { sum += x.p; if (x.p > last.c) above++; });
      var best = pcs[0], low = pcs[0];
      pcs.forEach(function (x) { if (x.p > best.p) best = x; if (x.p < low.p) low = x; });
      var l3 = pcs.slice(0, 3), a3 = l3.reduce(function (a, x) { return a + x.p; }, 0) / l3.length;
      rows.push(["Average of logged scores", esc((sum / pcs.length).toFixed(1) + "%")], ["Points earned", esc(((got / tot) * 100).toFixed(1) + "% (" + got + " of " + tot + ")")]);
      rows.push(["Best score", '<span class="up">' + esc(best.p.toFixed(1) + "%") + '</span> <span class="sm">(' + esc(best.n) + ")</span>"]);
      rows.push(["Lowest score", '<span class="down">' + esc(low.p.toFixed(1) + "%") + '</span> <span class="sm">(' + esc(low.n) + ")</span>"]);
      rows.push(["Latest 3 graded, average", esc(a3.toFixed(1) + "%")], ["Scores above course grade", esc(above + " of " + tr.length)]);
    }
    return rows;
  }

  function renderQuote(k) {
    var cur = findT(k);
    if (!cur) return '<div class="stack"><h1>Ticker not found</h1><p><a href="#/">Back to Markets</a></p></div>';
    var LC = window.LSXChart, cs = cur.series, cLast = cs[cs.length - 1], cPrev = cs.length > 1 ? cs[cs.length - 2] : cLast;
    var cChg = cLast.c - cPrev.c, cPct = pct(cPrev.c, cLast.c);
    var avail = LC.availableRanges(cs);
    var tf = avail.indexOf(state.tf) >= 0 ? state.tf : avail.indexOf("All") >= 0 ? "All" : avail[0] || null;
    var info = tf ? LC.rangeInfo(cs, tf) : null;
    curQuote = cur; activeInfo = info; activeTf = tf;
    var rows;
    if (cur.unit === "pct" && cur.detail) rows = classRows(cur);
    else if (cur.s === "$LGWW") {
      var yr = cs.filter(function (p) { return ts(p.d) >= ts(cLast.d) - 366 * DAY; });
      rows = [["Previous Close", esc(n2(cPrev.c))], ["Open", esc(n2(cLast.o))], ["Day's Range", esc(n2(cLast.l) + " \u2013 " + n2(cLast.h))],
        ["Range (period shown)", esc(n2(Math.min.apply(null, yr.map(function (p) { return p.l; }))) + " \u2013 " + n2(Math.max.apply(null, yr.map(function (p) { return p.h; }))))],
        ["Sessions logged", esc(String(cs.length))], ["Since first day", esc(pctStr(pct(cs[0].c, cLast.c)))], ["Sector", esc(cur.sector)], ["First logged", esc(shortDate(cs[0].d))]];
    } else rows = marketRows(cur);
    var h = '<div class="crumb"><a href="#/">Markets</a> &nbsp;/&nbsp; ' + esc(cur.sector) + " &nbsp;/&nbsp; " + esc(cur.s) + "</div>" +
      '<div class="qhead"><div><h1>' + esc(cur.name) + ' <span class="t">' + esc(cur.s) + '</span></h1><div class="qprice"><span class="p">' + cnt(cur.s, cLast.c) + '</span><span class="c ' + cls(cChg) + '"><span class="pcf ' + cls(cChg) + '">' + arrow(cChg) + " " + sgn(cChg) + " (" + pctStr(cPct) + ')</span></span></div>' +
      '<div class="qmeta">As of ' + shortDate(cLast.d) + ". " + (cur.unit === "pct" ? "Course grade percent." : cur.unit === "usd" ? "Lucas Portfolio Index." : "Index points.") + "</div>" +
      (cur.s === "$LUCAS" && D.lucasYtd ? '<div class="mono ' + cls(D.lucasYtd.usd) + '" style="font-size:13px;font-weight:700;margin-top:3px">' + ytdUsd(D.lucasYtd.usd) + " YTD</div>" : "") +
      '<div class="qmeta" style="margin-top:2px">' + esc(cur.note) + "</div></div>" +
      '<div class="qside"><div class="btns">' + obtn("buy", cur.s, true) + obtn("sell", cur.s, true) + '</div><div class="qrange" id="qrange"></div></div></div>';
    var qt = state.qtab;
    h += '<div class="qtabs" role="tablist">' + [["summary", "Summary"], ["chart", "Chart"], ["news", "News"]].map(function (t) { return '<button role="tab" data-qtab="' + t[0] + '"' + (qt === t[0] ? ' class="on" aria-selected="true"' : ' aria-selected="false"') + ">" + t[1] + "</button>"; }).join("") + "</div>";
    var tfsHtml = '<div class="tfs" role="group" aria-label="Chart range">' + avail.map(function (t) { return '<button data-tf="' + t + '" aria-pressed="' + (t === tf ? "true" : "false") + '"' + (t === tf ? ' class="on"' : "") + ">" + t + "</button>"; }).join("") + "</div>";
    var wf = wireFor(cur.s);
    if (qt === "news") {
      h += '<div class="qgrid one"><div class="qleft"><div class="h2">Latest news on ' + esc(cur.s) + ' <span class="h2-count">' + wf.length + " stories</span></div>" +
        '<div class="newslist">' + wireList(wf, cur.basis === "example" ? "No real updates logged for this ticker yet. Its prices are example data." : "No news recorded for this ticker yet.") + "</div></div></div>";
      return h;
    }
    h += '<div class="qgrid"><div class="qleft">' + (info ? tfsHtml + '<div class="rangebar" id="rangebar"></div><div class="lcwrap" data-qchart></div>' : '<div class="empty" style="padding:20px">Not enough history to draw a chart yet.</div>');
    if (qt === "summary") {
      h += '<div class="sechead">Summary</div><div class="kv-grid">' + rows.map(function (r) { return '<div class="kv"><span>' + esc(r[0]) + "</span><span>" + r[1] + "</span></div>"; }).join("") + "</div>";
      if (cur.basis === "example") h += '<div class="note" style="margin-top:8px">Example data. These stats describe the example series, not real results.</div>';
    }
    if (qt === "summary" && cur.detail) {
      var dt = cur.detail, cg = cLast.c;
      h += '<div style="margin-top:22px"><div class="sechead" style="margin-top:0">Recent graded work</div><div class="note" style="margin:2px 0 6px">Real scores as percents. Each row is one graded assignment; the bar is the score.</div>';
      if (dt.trades.length) {
        h += '<div class="tw"><table><thead><tr><th class="l">Date</th><th class="l">Assignment</th><th>Score</th><th>%</th><th class="l bh"></th></tr></thead><tbody>' +
          dt.trades.map(function (t) { var p = (t.s / t.m) * 100; return '<tr><td class="l">' + esc(noYear(shortDate(t.d))) + '</td><td class="l wrap-ok" style="font-family:var(--serif)">' + esc(t.n) + "</td><td>" + t.s + "/" + t.m + '</td><td style="color:' + col(p - 80) + '">' + p.toFixed(1) + '%</td><td class="l bcell"><span class="pbar" title="' + p.toFixed(1) + '%"><i style="width:' + Math.min(100, p).toFixed(1) + "%;background:" + col(p - cg) + '"></i></span></td></tr>'; }).join("") + "</tbody></table></div>";
      } else h += '<div class="empty">No graded work logged for this class yet.</div>';
      if (dt.cats.length) h += '<div style="margin-top:12px"><div style="font-size:13px;font-weight:700;margin-bottom:4px">Q2 category averages</div>' + dt.cats.map(function (c) { return '<div class="kv"><span>' + esc(c.k) + "</span><span>" + n2(c.g) + "%</span></div>"; }).join("") + "</div>";
      if (dt.pending.length) h += '<div style="margin-top:12px;font-size:13px;color:' + C.dim + '">Upcoming, not yet scored: ' + dt.pending.map(function (p) { return esc(p.n) + " (due " + esc(noYear(shortDate(p.due))) + ")"; }).join("; ") + ".</div>";
      h += "</div>";
    }
    h += '</div><div class="qright"><div class="h2">Latest news</div>' + (wf.length ? wf.slice(0, 5).map(storyHtml).join("") : '<div class="empty">No news recorded for this ticker yet.</div>') +
      (wf.length > 5 ? '<button class="linkbtn" data-qtab="news">All ' + wf.length + " stories</button>" : "") + "</div></div>";
    return h;
  }

  function renderShares() {
    var h = '<div class="stack"><div><h1>Request shares</h1><div class="dek">Own a piece of the Lucas Stock Exchange, for fun.</div></div>' +
      '<div class="notice"><b>Play money. No real money or real shares.</b><div>Nothing here can be bought, sold or cashed out. It is just a game of bragging rights.</div></div>' +
      '<div><a class="obtn buy solid" href="/order/">Place an order</a></div>' +
      '<div><div class="h2" style="margin-bottom:8px">How it works</div><div class="how"><p>1. Pick an open ticker from the list below and a number of shares.</p><p>2. Place your order on the order form, with your first name and the number of shares.</p><p>3. You will get a confirmation, and your stake is tracked on the Shareholders board at your buy-in price.</p></div></div>' +
      '<div><div class="h2">Open for buying</div><div class="tw"><table><thead><tr><th class="l">Symbol</th><th>Current price</th><th>Status</th></tr></thead><tbody>' +
      stats.map(function (x) { return '<tr class="click" data-href="' + qhref(x.t.s) + '"><td class="l"><b>' + esc(x.t.s) + '</b> <span style="color:' + C.dim + ';font-family:var(--serif)">' + esc(x.t.name) + "</span></td><td>" + n2(x.last) + '</td><td class="up serif">Open</td></tr>'; }).join("") +
      D.preIpo.map(function (p) { return '<tr><td class="l"><b>' + esc(p.s) + '</b> <span style="color:' + C.dim + ';font-family:var(--serif)">' + esc(p.name) + '</span></td><td class="flat">&ndash;</td><td class="flat serif">Pre-IPO, orders open; fills at the IPO price once grades post</td></tr>'; }).join("") +
      '</tbody></table></div><div class="note">Every ticker on the market is open to requests.</div></div>';
    if (D.shareholders.length) {
      var hs = D.shareholders.slice().sort(function (a, b) { return (b.gain == null ? -1e9 : b.gain) - (a.gain == null ? -1e9 : a.gain); });
      h += '<div><div class="h2">Shareholders board</div><div class="tw"><table><thead><tr><th class="l">Shareholder</th><th class="l">Ticker</th><th>Shares</th><th>Buy-in</th><th>Now</th><th>Value</th><th>Gain</th></tr></thead><tbody>' +
        hs.map(function (r) {
          return '<tr><td class="l serif">' + esc(r.n) + '</td><td class="l">' + esc(r.s) + "</td><td>" + r.sh + "</td>" + (r.pending ? '<td colspan="4" class="l serif flat" style="font-style:italic">Pending IPO. Fills at the IPO price once grades post.</td>' :
            "<td>" + (r.bp != null ? n2(r.bp) : "") + "</td><td>" + (r.cur != null ? n2(r.cur) : "") + "</td><td>" + (r.val != null ? n2(r.val) : "") + '</td><td style="color:' + col(r.gain || 0) + '">' + (r.gain != null ? pctStr(r.gain) : "") + "</td>") + "</tr>";
        }).join("") + '</tbody></table></div><div class="note">Play money. Values are shares times the current price.</div></div>';
    }
    return h + "</div>";
  }

  function renderCapital() {
    var f = D.fund, last = f.nav[f.nav.length - 1];
    var sectors = ["Business", "School", "Hobbies"].map(function (s) { return { label: s, value: f.positions.filter(function (p) { return p.sector === s; }).reduce(function (a, p) { return a + p.weight; }, 0) }; });
    var total = sectors.reduce(function (a, p) { return a + p.value; }, 0) || 1;
    var holdings = f.positions.map(function (p) {
      var st = stats.filter(function (x) { return x.t.s === p.s; })[0];
      return '<tr class="click" data-href="' + qhref(p.s) + '"><td class="l"><b>' + esc(p.s) + '</b> <span style="color:' + C.dim + ';font-family:var(--serif)">' + (st ? esc(st.t.name) : "") + '</span></td><td class="l serif">' + esc(p.sector) + "</td><td>" + (st ? n2(st.last) : "") + '</td><td class="' + cls(p.day) + '">' + pctStr(p.day) + "</td><td>" + p.weight.toFixed(1) + '%</td><td class="' + cls(p.pnl) + '">' + pctStr(p.pnl) + "</td></tr>";
    }).join("");
    return '<div class="stack2"><div class="cap-head"><div><h1>Lucas Capital</h1><div class="sub">Portfolio &middot; As of ' + esc(D.asOf) + '</div></div><div class="cap-stats"><div><div class="label">Fund value (index pts)</div><div class="v">' + n2(last.v) + '</div></div><div><div class="label">Total return</div><div class="v ' + cls(f.pnl) + '">' + pctStr(f.pnl) + "</div></div></div></div>" +
      '<div><div class="h2">Holdings</div><div class="tw"><table><thead><tr><th class="l">Symbol</th><th class="l">Sector</th><th>Price</th><th>Day %</th><th>Weight</th><th>Unrealized P&amp;L %</th></tr></thead><tbody>' + holdings + "</tbody></table></div></div>" +
      '<div class="three"><div><div class="h2">Allocation by sector</div>' + sectors.map(function (p) { return '<div class="alloc"><span>' + p.label + '</span><div class="b"><div style="width:' + ((p.value / total) * 100) + "%;background:" + (SECTOR_COLORS[p.label] || C.dim) + '"></div></div><span class="pc">' + ((p.value / total) * 100).toFixed(1) + "%</span></div>"; }).join("") + "</div>" +
      '<div><div class="h2">Risk stats</div><div class="risk"><span>Sharpe ratio</span><b>' + f.risk.sharpe.toFixed(2) + '</b></div><div class="risk"><span>Volatility (ann.)</span><b>' + f.risk.volatility.toFixed(1) + '%</b></div><div class="risk"><span>Max drawdown</span><b class="down">' + (f.risk.maxDrawdown < 0 ? "\u2212" : "") + Math.abs(f.risk.maxDrawdown).toFixed(1) + '%</b></div><div class="note">Illustrative figures.</div></div>' +
      '<div><div class="h2">Order book</div>' + D.orderBook.map(function (o) { return '<div class="book"><span>' + esc(o.k) + '</span><div class="b"><div style="width:' + o.w + "%;background:" + (o.k === "Confirmed" ? C.navy : o.k === "Pending" ? C.walnut : C.dim) + '"></div></div></div>'; }).join("") + '<div class="note">Relative size only.</div></div></div>' +
      '<div class="cap-bottom"><div class="cap-chart"><div class="h2">Fund value vs benchmark</div><div class="note cap-note">Index points, based at 100. The "Average 17-Year-Old Index" is a joke benchmark.</div>' + '<div class="legend"><span><i class="lg1"></i>Lucas Capital</span><span><i class="lg2"></i>Avg 17-Year-Old Index (joke benchmark)</span></div>' + navChart(f.nav, f.benchmarkEndPct) + "</div>" +
      '<div class="letter"><h2>Q4 2026 Investor Letter</h2><div class="by">Lucas Giallorati, Fund Manager</div><div class="body"><p>Dear shareholders (yes, that includes the family group chat),</p><p>Lucas Capital wrapped the quarter with its flagship business holding still doing the heavy lifting. The order book has a healthy mix of confirmed work and fresh interest, and management remains cautiously optimistic and fully caffeinated.</p><p style="margin:0">School holdings are holding steady. We\'ll report back when the next results come in. As always, past performance is no guarantee of future homework.</p></div></div></div></div>';
  }

  // ---------- accounts: portfolio, leaderboard, players ----------
  var GOOGLE_G = '<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.2-8.5 2.2-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';
  var SHORT_RULE = "Short sells shares you don't own: you get the cash, but it is locked as collateral (150% of what you owe). If the price falls you profit when you Cover; if it rises you lose. If your cash drops under 125% of what you owe, your shorts are covered automatically.";
  var FILL_RULE = "Orders fill at the next price update for that ticker or the 9:30 AM (Eastern) market open, whichever comes first.";
  var loadSeq = 0;

  function signInCard(title, msg) {
    return '<div class="signin-card"><div class="sc-badge" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17.5l5.5-5.5 4 4L20.5 8"/><path d="M14.5 8h6v6"/></svg></div>' +
      "<h1>" + esc(title) + '</h1><p class="sc-lede">' + esc(msg) + '</p><button type="button" class="gbtn" data-signin>' + GOOGLE_G + "<span>Sign in with Google</span></button>" +
      '<p class="sc-fine">Play money only. Other players see your first name and last initial, never your email.</p></div>';
  }
  function errorBox(msg) { return '<div class="notice"><b>Something went wrong.</b><div>' + esc(msg) + "</div></div>"; }
  function asyncView(loader) {
    var seq = loadSeq;
    loader().then(function (html) { if (seq === loadSeq) { view.innerHTML = html; wireChart(); } })
      .catch(function (e) { if (seq === loadSeq) view.innerHTML = errorBox(e.message); });
    return '<div class="loading" aria-busy="true">Loading…</div>';
  }
  function statBy(sym) { for (var i = 0; i < stats.length; i++) if (stats[i].t.s === sym) return stats[i]; return null; }
  function priceMap(rows) { var m = {}; (rows || []).forEach(function (p) { m[p.symbol] = p; }); return m; }
  function dateShort(iso) { return iso ? noYear(shortDate(String(iso).slice(0, 10))) : ""; }
  function symLink(sym) { return '<a class="symlink" href="' + qhref(sym) + '">' + esc(sym) + "</a>"; }
  // Google profile photo over the player's initial; the initial shows if there is no photo or it fails to load.
  function avatar(name, url, extra) {
    return '<span class="pav' + (extra ? " " + extra : "") + '" aria-hidden="true">' + esc((name || "?").charAt(0).toUpperCase()) +
      (url ? '<img src="' + esc(url) + '" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">' : "") + "</span>";
  }
  function rankChip(i) { return '<span class="rank r' + Math.min(i + 1, 4) + '">' + (i + 1) + "</span>"; }
  function card(label, value, extra, klass) { return '<div class="scard"><div class="slabel">' + label + '</div><div class="sval ' + (klass || "") + '">' + value + "</div>" + (extra ? '<div class="sext">' + extra + "</div>" : "") + "</div>"; }

  function holdingsTable(hs, pm, own, shorts) {
    if (!hs.length) return '<div class="empty">' + (own ? "No shares yet. Pick a ticker on <a href=\"#/\">Markets</a> and press Buy." : "No shares right now.") + "</div>";
    var rows = hs.map(function (h) {
      var sh = Number(h.shares), short = sh < 0;
      var px = pm[h.symbol] ? Number(pm[h.symbol].price) : 0, val = px * sh, cost = Number(h.cost_basis), gain = val - cost, st = statBy(h.symbol);
      var t = findT(key(h.symbol));
      return "<tr><td class=\"l\">" + symLink(h.symbol) + (short ? ' <span class="pill no">Short</span>' : "") + ' <span class="nm">' + esc(t ? t.name : (pm[h.symbol] || {}).name || "") + "</span></td><td>" + shs(sh) + "</td><td>" + n2(cost / sh) + "</td><td>" + n2(px) + "</td>" +
        '<td class="' + (st ? cls(st.chgp) : "flat") + '">' + (st ? pctStr(st.chgp) : "") + "</td><td>" + money(val) + '</td><td class="' + cls(gain) + '">' + smoney(gain) + '</td><td class="' + cls(gain) + '">' + pctStr(cost ? gain / Math.abs(cost) * 100 : 0) + "</td>" +
        (own ? '<td class="c">' + (short ? obtn("cover", h.symbol) + " " + obtn("short", h.symbol) : obtn("buy", h.symbol) + " " + obtn("sell", h.symbol)) + "</td>" : "") + "</tr>";
    }).join("");
    return '<div class="tw"><table><thead><tr><th class="l">Symbol</th><th>Shares</th><th>' + (shorts ? "Avg entry" : "Avg cost") + '</th><th>Last</th><th>Day %</th><th>Market value</th><th>Total gain</th><th>Gain %</th>' + (own ? '<th class="c">Trade</th>' : "") + "</tr></thead><tbody>" + rows + "</tbody></table></div>";
  }
  // Longs and shorts in two tables. A short is a negative number of shares: its market value is what the player owes.
  function positionsHtml(hs, pm, own) {
    var longs = hs.filter(function (h) { return Number(h.shares) > 0; }), shorts = hs.filter(function (h) { return Number(h.shares) < 0; });
    var h = "";
    if (longs.length || !shorts.length) h += '<div class="h2 mt">Holdings</div>' + holdingsTable(longs, pm, own);
    if (shorts.length) h += '<div class="h2 mt">Short positions</div>' + holdingsTable(shorts, pm, own, true) + '<div class="note">' + esc(SHORT_RULE) + "</div>";
    return h;
  }
  function orderRow(o, withCancel) {
    var verb = SIDE_LABEL[o.side] || "Sell";
    var status = o.status === "filled" ? '<span class="pill ok">Filled</span>' : o.status === "pending" ? '<span class="pill wait">Pending</span>' : '<span class="pill no">' + (o.status === "cancelled" ? "Cancelled" : "Rejected") + "</span>";
    var qty = o.status === "filled" ? o.filled_shares : o.shares, px = o.status === "filled" ? o.fill_price : o.placed_price;
    return '<tr><td class="l">' + dateShort(o.placed_at) + '</td><td class="l"><b class="' + (isUp(o.side) ? "up" : "down") + '">' + verb + "</b> " + symLink(o.symbol) + "</td><td>" + shs(qty) + "</td><td>" + (o.status === "filled" ? "" : "~") + n2(px) + "</td><td>" + money(qty * px) + '</td><td class="l">' + status + (o.note ? ' <span class="nm">' + esc(o.note) + "</span>" : "") + "</td>" +
      (withCancel ? '<td class="c"><button type="button" class="linkbtn sm" data-cancel="' + o.id + '">Cancel</button></td>' : "") + "</tr>";
  }

  // Day's gain: the last price move on the shares you held before it, plus what your trades
  // since then have made. A trade that filled when the newest price arrived (or later) was
  // already at the new price, so it did not earn the move. For each such fill, take back
  // shares x (fill price - previous close). Buys and covers add shares, sells and shorts remove them.
  function dayGain(hs, os, pm) {
    var held = {}, g = 0;
    hs.forEach(function (h) { held[h.symbol] = Number(h.shares); });
    // Include stocks sold out of completely since the last move: selling locked in part of it.
    os.forEach(function (o) { if (o.status === "filled" && !(o.symbol in held)) held[o.symbol] = 0; });
    Object.keys(held).forEach(function (sym) {
      var st = statBy(sym), pr = pm[sym];
      if (!st) return;
      g += st.chg * held[sym];
      if (!pr || !pr.updated_at) return;
      var since = Date.parse(pr.updated_at);
      os.forEach(function (o) {
        if (o.status !== "filled" || o.symbol !== sym || !o.filled_at || Date.parse(o.filled_at) < since) return;
        var q = Number(o.filled_shares) * (o.side === "buy" || o.side === "cover" ? 1 : -1);
        g -= q * (Number(o.fill_price) - st.prev);
      });
    });
    return Math.round(g * 100) / 100;
  }

  function renderPortfolio() {
    if (!ACCT.user()) return signInCard("Your portfolio", "Sign in to get your starting cash, trade every LSX ticker and race your friends up the leaderboard.");
    return asyncView(function () {
      return Promise.all([ACCT.profile(true), ACCT.holdings(), ACCT.myOrders(), ACCT.prices(), ACCT.leaderboard()]).then(function (r) {
        var p = r[0], hs = r[1] || [], os = r[2] || [], pm = priceMap(r[3]), lb = r[4] || [];
        renderAcctBtn();
        if (!p) return errorBox("No account was found for this sign-in. Sign out and sign in again.");
        var invested = hs.reduce(function (a, h) { return a + (pm[h.symbol] ? pm[h.symbol].price * h.shares : 0); }, 0);
        var owed = hs.reduce(function (a, h) { return a + (h.shares < 0 && pm[h.symbol] ? -pm[h.symbol].price * h.shares : 0); }, 0);
        var day = dayGain(hs, os, pm);
        var total = Number(p.cash) + invested, gain = total - Number(p.start_cash);
        var pending = os.filter(function (o) { return o.status === "pending"; });
        var reserved = pending.filter(function (o) { return o.side === "buy" || o.side === "short"; }).reduce(function (a, o) { return a + o.shares * o.placed_price * (o.side === "short" ? 0.5 : 1); }, 0);
        var power = Math.max(0, Number(p.cash) - 1.5 * owed - reserved);
        var rank = -1; lb.forEach(function (x, i) { if (x.user_id === p.id) rank = i; });
        var h = '<div class="pagehead"><div><h1>My portfolio</h1><div class="who">' + esc(p.display_name) + ' &middot; <button type="button" class="textbtn" data-rename>Change name</button></div>' +
          '<form class="rename" data-rename-form hidden><input name="n" maxlength="24" value="' + esc(p.display_name) + '" aria-label="Display name"><button class="obtn buy" type="submit">Save</button><button class="obtn sell" type="button" data-rename-cancel>Cancel</button></form></div>' +
          '<p>Everyone started with ' + money(Number(p.start_cash)) + ". " + esc(FILL_RULE) + "</p></div>" +
          '<div class="scards">' + card("Account value", money(total), rank >= 0 ? 'Rank <a href="#/leaderboard">#' + (rank + 1) + " of " + lb.length + "</a>" : "") +
          card("Total gain", smoney(gain), pctStr(pct(Number(p.start_cash), total)) + " since you joined", cls(gain)) +
          card("Day's gain", smoney(day), "Last session's move on your shares", cls(day)) +
          card("Buying power", money(power), owed > 0 ? money(1.5 * owed) + " locked behind shorts" : reserved > 0 ? money(reserved) + " held for pending orders" : "Cash ready to trade") + "</div>" +
          positionsHtml(hs, pm, true);
        if (pending.length) h += '<div class="h2 mt">Open orders</div><div class="tw"><table><thead><tr><th class="l">Placed</th><th class="l">Order</th><th>Shares</th><th>Price</th><th>Est. total</th><th class="l">Status</th><th class="c"></th></tr></thead><tbody>' + pending.map(function (o) { return orderRow(o, true); }).join("") + '</tbody></table></div><div class="note">' + esc(FILL_RULE) + "</div>";
        var done = os.filter(function (o) { return o.status !== "pending"; }).slice(0, 30);
        if (done.length) h += '<div class="h2 mt">Order history</div><div class="tw"><table><thead><tr><th class="l">Placed</th><th class="l">Order</th><th>Shares</th><th>Price</th><th>Total</th><th class="l">Status</th></tr></thead><tbody>' + done.map(function (o) { return orderRow(o, false); }).join("") + "</tbody></table></div>";
        return h;
      });
    });
  }

  function renderLeaderboard() {
    return asyncView(function () {
      var me = ACCT.user();
      return Promise.all([ACCT.leaderboard(), me ? ACCT.activity() : Promise.resolve(null)]).then(function (r) {
        var lb = r[0] || [], feed = r[1];
        var start = lb.length ? Number(lb[0].total) - Number(lb[0].gain) : 0;
        var rows = lb.map(function (x, i) {
          var mine = me && x.user_id === me.id;
          return "<tr" + (me ? ' class="click' + (mine ? " me" : "") + '" data-href="#/player/' + esc(x.user_id) + '"' : "") + '><td class="c">' + rankChip(i) + '</td><td class="l"><span class="pcell">' + avatar(x.display_name, x.avatar_url) + '<b class="pname">' + esc(x.display_name) + "</b>" + (mine ? '<span class="you">You</span>' : "") + "</span></td>" +
            "<td><b>" + money(Number(x.total)) + '</b></td><td class="' + cls(x.gain) + '">' + smoney(Number(x.gain)) + '</td><td class="' + cls(x.gain) + '">' + arrow(x.gain) + " " + pctStr(Number(x.gain_pct)) + "</td><td class=\"hide-sm\">" + money(Number(x.cash)) + "</td><td class=\"hide-sm\">" + x.positions + "</td><td>" + x.trades + "</td></tr>";
        }).join("");
        var table = lb.length ? '<div class="tw"><table class="lb"><thead><tr><th class="c">Rank</th><th class="l">Player</th><th>Account value</th><th>Gain</th><th>Gain %</th><th class="hide-sm">Cash</th><th class="hide-sm">Positions</th><th>Trades</th></tr></thead><tbody>' + rows + "</tbody></table></div>" :
          '<div class="empty-card"><div class="sc-badge" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3.5h8v5.5a4 4 0 0 1-8 0z"/><path d="M16 5h3v1.2a3.8 3.8 0 0 1-3.4 3.8M8 5H5v1.2A3.8 3.8 0 0 0 8.4 10"/><path d="M12 13v4M8.5 20.5h7M9.5 17h5"/></svg></div>' +
          '<div class="ec-title">No players yet</div><p>Be the first on the board. Sign in, place a trade, and everyone who joins after you has someone to beat.</p>' +
          (me ? '<a class="obtn buy solid" href="#/">Go to Markets</a>' : '<button type="button" class="gbtn" data-signin>' + GOOGLE_G + "<span>Sign in with Google</span></button>") + "</div>";
        var side = '<div class="h2">Recent trades</div>';
        // One sign-in button per page: the empty card already has one.
        if (!me) side += '<div class="empty">Sign in to see what your friends are buying and selling.</div>' + (lb.length ? '<button type="button" class="gbtn" data-signin>' + GOOGLE_G + "<span>Sign in with Google</span></button>" : "");
        else if (!feed || !feed.length) side += '<div class="empty">No trades have filled yet.</div>';
        else side += feed.map(function (f) {
          var who = f.profiles ? f.profiles.display_name : "Someone";
          return '<div class="story"><div class="meta">' + symLink(f.symbol) + " &nbsp;&middot;&nbsp; " + dateShort(f.filled_at) + '</div><div class="hl"><span class="ar" style="color:' + (isUp(f.side) ? C.green : C.red) + '">' + (isUp(f.side) ? "▲" : "▼") + "</span>" + esc(who) + " " + (SIDE_PAST[f.side] || "traded") + " " + shs(f.filled_shares) + " " + esc(f.symbol) + '</div><div class="bd">at ' + n2(f.fill_price) + " a share, " + money(f.filled_shares * f.fill_price) + " total.</div></div>";
        }).join("");
        return '<div class="pagehead stacked"><h1>Leaderboard</h1><p>' + (start ? "Everyone starts with " + money(start) + " in play money. " : "") + "Ranked by account value: cash plus shares at the latest LSX price, minus what is owed on shorts.</p></div>" +
          '<div class="lsx-home"><div class="lsx-main"><div class="h2">Standings' + (lb.length ? ' <span class="h2-count">' + lb.length + (lb.length === 1 ? " player" : " players") + "</span>" : "") + "</div>" + table + (me ? '<div class="note">Click a player to see their holdings.</div>' : "") + '</div><aside class="lsx-side">' + side + "</aside></div>";
      });
    });
  }

  function renderPlayer(id) {
    if (!ACCT.user()) return signInCard("Player portfolios", "Sign in to see what other players are holding.");
    return asyncView(function () {
      return Promise.all([ACCT.playerProfile(id), ACCT.holdings(id), ACCT.playerTrades(id), ACCT.prices()]).then(function (r) {
        var p = r[0], hs = r[1] || [], tr = r[2] || [], pm = priceMap(r[3]);
        if (!p) return '<div class="stack"><h1>Player not found</h1><p><a href="#/leaderboard">Back to the leaderboard</a></p></div>';
        var invested = hs.reduce(function (a, h) { return a + (pm[h.symbol] ? pm[h.symbol].price * h.shares : 0); }, 0), total = Number(p.cash) + invested, gain = total - Number(p.start_cash);
        var h = '<div class="crumb"><a href="#/leaderboard">Leaderboard</a> &nbsp;/&nbsp; ' + esc(p.display_name) + "</div>" +
          '<div class="pagehead"><h1 class="ph-name">' + avatar(p.display_name, p.avatar_url, "lg") + esc(p.display_name) + "</h1><p>Playing since " + esc(shortDate(String(p.created_at).slice(0, 10))) + ".</p></div>" +
          '<div class="scards">' + card("Account value", money(total)) + card("Total gain", smoney(gain), pctStr(pct(Number(p.start_cash), total)), cls(gain)) + card("Cash", money(Number(p.cash))) + card("Positions", String(hs.length)) + "</div>" +
          positionsHtml(hs, pm, false);
        if (tr.length) h += '<div class="h2 mt">Recent trades</div><div class="tw"><table><thead><tr><th class="l">Filled</th><th class="l">Trade</th><th>Shares</th><th>Price</th><th>Total</th></tr></thead><tbody>' +
          tr.map(function (o) { return '<tr><td class="l">' + dateShort(o.filled_at) + '</td><td class="l"><b class="' + (isUp(o.side) ? "up" : "down") + '">' + (({ buy: "Bought", sell: "Sold", short: "Shorted", cover: "Covered" })[o.side] || "Sold") + "</b> " + symLink(o.symbol) + "</td><td>" + shs(o.filled_shares) + "</td><td>" + n2(o.fill_price) + "</td><td>" + money(o.filled_shares * o.fill_price) + "</td></tr>"; }).join("") + "</tbody></table></div>";
        return h;
      });
    });
  }

  // ---------- live title, favicon flash and the 10-minute data refresh ----------
  var curRoute = "home", curSym = null, titleTimer = 0, favEl = document.querySelector('link[rel="icon"]'), favOrig = favEl ? favEl.getAttribute("href") : "";
  function liveTitle() {
    var sym = curRoute === "quote" ? curSym : curRoute === "home" ? state.hl : null, st = sym ? statBy(sym) : null;
    if (!st) return null;
    return { sym: sym, st: st, base: sym + " " + n2(st.last) + " " + arrow(st.chgp) + " " + pctStr(st.chgp) + " | LSX", flip: (st.chgp >= 0 ? "\u25B2 " : "\u25BC ") + sym + " " + n2(st.last) + " | LSX" };
  }
  function dotIcon(color) { return "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#6001d2"/><circle cx="16" cy="16" r="8" fill="' + color + '"/></svg>'); }
  function applyTitle(flash) {
    clearInterval(titleTimer);
    if (favEl && favOrig) favEl.setAttribute("href", favOrig);
    var lt = liveTitle();
    if (!lt) return;
    document.title = lt.base;
    if (!flash || REDUCED) return;
    var n = 0, up = flash > 0;
    lt.flip = (up ? "\u25B2 " : "\u25BC ") + lt.sym + " " + n2(lt.st.last) + " | LSX";
    if (favEl) favEl.setAttribute("href", dotIcon(up ? "#3ccf6a" : "#ff6b7d"));
    document.title = lt.flip;
    titleTimer = setInterval(function () {
      n++;
      document.title = n % 2 ? lt.base : lt.flip;
      if (n >= 7) { clearInterval(titleTimer); document.title = lt.base; if (favEl && favOrig) favEl.setAttribute("href", favOrig); }
    }, 650);
  }

  var POLL_MS = 600000, lastPoll = Date.now(), pollBusy = false;
  function sameData(a, b) { return JSON.stringify(a.tickers.map(function (t) { return [t.s, t.series.length, t.series[t.series.length - 1]]; })) === JSON.stringify(b.tickers.map(function (t) { return [t.s, t.series.length, t.series[t.series.length - 1]]; })) && (a.wire || []).length === (b.wire || []).length && a.asOf === b.asOf; }
  function applyData(nd) {
    if (!nd || !nd.tickers || !nd.tickers.length || sameData(D, nd)) return false;
    var moved = {}, was = {};
    stats.forEach(function (x) { was[x.t.s] = { c: x.last, p: x.chgp }; });
    Object.keys(nd).forEach(function (k) { D[k] = nd[k]; });
    computeStats();
    stats.forEach(function (x) { if (was[x.t.s] && Math.abs(was[x.t.s].c - x.last) > 0.004) { moved[x.t.s] = x.last > was[x.t.s].c ? 1 : -1; } });
    liveFrom = {};
    Object.keys(moved).forEach(function (s) { liveFrom[s] = was[s]; });
    buildTape();
    if (/^#\/?(portfolio|leaderboard|player|shares)/.test(location.hash)) return true;
    route({ live: true });
    var mine = liveTitle();
    if (mine && moved[mine.sym]) applyTitle(moved[mine.sym]);
    return true;
  }
  function refreshData() {
    if (pollBusy || (typeof dlg !== "undefined" && dlg && dlg.open)) return Promise.resolve(false);
    pollBusy = true; lastPoll = Date.now();
    return fetch("/data.js?t=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); }).then(function (txt) {
      var a = txt.indexOf("{"), b = txt.lastIndexOf("}");
      return applyData(JSON.parse(txt.slice(a, b + 1)));
    }).catch(function () { return false; }).then(function (v) { pollBusy = false; return v; });
  }
  setInterval(function () { if (!document.hidden) refreshData(); }, POLL_MS);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && Date.now() - lastPoll > POLL_MS) refreshData(); });
  window.__lsxRefresh = refreshData;
  // Keep My portfolio current: re-read orders, holdings and cash every minute and when the tab comes back,
  // so a filled or cancelled order never sits as "Pending" on a page left open.
  function refreshPortfolio() {
    if (curRoute !== "portfolio" || document.hidden || (typeof dlg !== "undefined" && dlg && dlg.open)) return;
    var f = view.querySelector("[data-rename-form]"); if (f && !f.hidden) return;
    renderPortfolio();
  }
  setInterval(refreshPortfolio, 60000);
  document.addEventListener("visibilitychange", refreshPortfolio);

  // ---------- tile charts: hover / touch crosshair ----------
  function miniHide(a) { var ln = a.querySelector(".mini-ln"), tp = a.querySelector(".mini-tip"); if (ln) ln.hidden = true; if (tp) tp.hidden = true; }
  function miniShow(a, e) {
    var t = findT(key(a.getAttribute("data-t") || "")); if (!t) return;
    var s = tileSeries(t), r = a.getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width)));
    var i = Math.round(f * (s.length - 1)), p = s[i], first = s[0], pc = pct(first.c, p.c);
    var ln = a.querySelector(".mini-ln"), tp = a.querySelector(".mini-tip"); if (!ln || !tp) return;
    var lp = ((4 + (i / Math.max(1, s.length - 1)) * 292) / 300) * 100;
    ln.style.left = lp.toFixed(2) + "%"; ln.hidden = false;
    tp.innerHTML = "<b>" + esc(noYear(shortDate(p.d))) + "</b> " + n2(p.c) + ' <span style="color:' + col(pc) + '">' + pctStr(pc) + "</span>"; tp.hidden = false;
    tp.style.left = (lp > 55 ? "auto" : (lp + 3).toFixed(1) + "%"); tp.style.right = (lp > 55 ? (100 - lp + 3).toFixed(1) + "%" : "auto");
  }
  var miniDown = null;
  view.addEventListener("pointerdown", function (e) { var a = e.target.closest && e.target.closest(".tile-chart"); if (a) { miniDown = { x: e.clientX, a: a, moved: false }; if (e.pointerType !== "mouse") miniShow(a, e); } });
  view.addEventListener("pointermove", function (e) {
    var a = e.target.closest && e.target.closest(".tile-chart"); if (!a) return;
    if (miniDown && Math.abs(e.clientX - miniDown.x) > 8) miniDown.moved = true;
    miniShow(a, e);
  });
  view.addEventListener("pointerout", function (e) { var a = e.target.closest && e.target.closest(".tile-chart"); if (a && !(e.relatedTarget && a.contains(e.relatedTarget))) miniHide(a); });
  view.addEventListener("pointerup", function (e) { if (e.pointerType !== "mouse") { var a = e.target.closest && e.target.closest(".tile-chart"); if (a) setTimeout(function () { miniHide(a); }, 1200); } });

  // ---------- router ----------
  var TITLES = { news: "News", capital: "Lucas Capital", shares: "Request shares", portfolio: "My portfolio", leaderboard: "Leaderboard", player: "Player" };
  function route(o) {
    o = o || {};
    loadSeq++;
    destroyCharts(); curQuote = null; activeInfo = null; activeTf = null;
    cntMode = o.fresh ? "fresh" : o.live ? "live" : "none";
    var hash = location.hash.replace(/^#\/?/, ""), parts = hash.split("/"), r = parts[0], html, nav = "markets";
    curRoute = "home"; curSym = null;
    if (r === "quote") { var qt0 = findT(decodeURIComponent(parts[1] || "")); curRoute = "quote"; curSym = qt0 ? qt0.s : null; html = renderQuote(decodeURIComponent(parts[1] || "")); }
    else if (r === "news") { curRoute = "news"; html = renderNews(); nav = "news"; }
    else if (r === "capital") { curRoute = "capital"; html = renderCapital(); nav = "capital"; }
    else if (r === "shares") { curRoute = "shares"; html = renderShares(); nav = "shares"; }
    else if (ACCT && r === "portfolio") { curRoute = "portfolio"; html = renderPortfolio(); nav = "portfolio"; }
    else if (ACCT && r === "leaderboard") { curRoute = "leaderboard"; html = renderLeaderboard(); nav = "leaderboard"; }
    else if (ACCT && r === "player") { curRoute = "player"; html = renderPlayer(decodeURIComponent(parts[1] || "")); nav = "leaderboard"; }
    else { html = renderHome(); }
    view.innerHTML = html;
    var links = document.querySelectorAll(".nav a");
    for (var i = 0; i < links.length; i++) { if (links[i].getAttribute("data-nav") === nav) links[i].setAttribute("aria-current", "page"); else links[i].removeAttribute("aria-current"); }
    var t = r === "quote" ? findT(decodeURIComponent(parts[1] || "")) : null;
    document.title = (t ? t.s + " " + t.name + " · " : TITLES[r] && (ACCT || !/portfolio|leaderboard|player/.test(r)) ? TITLES[r] + " · " : "") + "LSX · Lucas Stock Exchange";
    mountAll();
    if (!o.live) applyTitle();
  }
  window.addEventListener("hashchange", function () { state.news = 12; state.qtab = "summary"; route({ fresh: true }); window.scrollTo(0, 0); });

  view.addEventListener("click", function (e) {
    var el = e.target;
    var qtb = el.closest && el.closest("[data-qtab]");
    if (qtb) { state.qtab = qtb.getAttribute("data-qtab"); route(); return; }
    var tfb = el.closest && el.closest("[data-tf]");
    if (tfb) { setTf(tfb.getAttribute("data-tf")); return; }
    var nfb = el.closest && el.closest("[data-nf]");
    if (nfb) { state.nf = nfb.getAttribute("data-nf"); state.news = 20; route(); return; }
    var nkb = el.closest && el.closest("[data-nk]");
    if (nkb) { state.nk = nkb.getAttribute("data-nk"); state.news = 20; route(); return; }
    var tcl = el.closest && el.closest(".tile-chart");
    if (tcl && miniDown && miniDown.moved) { e.preventDefault(); miniDown = null; return; }
    if (el.closest && el.closest("[data-more]")) { state.news += 20; route(); return; }
    var cb = el.closest && el.closest("[data-cancel]");
    if (cb) {
      cb.disabled = true;
      ACCT.cancelOrder(Number(cb.getAttribute("data-cancel"))).then(function () { toast("Order cancelled."); route(); }, function (err) { cb.disabled = false; toast(err.message, true); });
      return;
    }
    if (el.closest && el.closest("[data-rename]")) { var f = view.querySelector("[data-rename-form]"); f.hidden = false; f.n.focus(); f.n.select(); return; }
    if (el.closest && el.closest("[data-rename-cancel]")) { view.querySelector("[data-rename-form]").hidden = true; return; }
    var row = el.closest && el.closest("tr[data-href]");
    if (row && !el.closest("a, button")) { location.hash = row.getAttribute("data-href"); }
  });
  view.addEventListener("submit", function (e) {
    var f = e.target;
    if (!f.hasAttribute("data-rename-form")) return;
    e.preventDefault();
    ACCT.setName(f.n.value).then(function () { toast("Name saved."); renderAcctBtn(); route(); }, function (err) { toast(err.message, true); });
  });

  // ---------- toast ----------
  var toastEl = document.getElementById("toast"), toastTimer = null;
  function toast(msg, bad) {
    toastEl.textContent = msg;
    toastEl.className = "toast" + (bad ? " bad" : "");
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 4200);
  }

  // ---------- trade ticket ----------
  var dlg = document.getElementById("trade"), ticket = null, closeTimer = null;
  // Closing plays the .closing animation first, then really closes the dialog.
  function finishClose() {
    clearTimeout(closeTimer); closeTimer = null;
    if (dlg.open) dlg.close();
    dlg.classList.remove("closing");
  }
  function closeTrade() {
    if (!dlg.open || closeTimer) return;
    dlg.classList.add("closing");
    var ms = parseFloat(getComputedStyle(dlg).animationDuration) * 1000 || 0;
    closeTimer = setTimeout(finishClose, ms + 20);
  }
  // Esc: animate out instead of the browser's instant close.
  dlg.addEventListener("cancel", function (e) { e.preventDefault(); closeTrade(); });
  // Only put the cursor in the Shares box on computers with a mouse. On phones, focusing it
  // pops the keyboard while the sheet is still sliding up from below the screen, so the
  // browser scrolls to chase the box and the page jumps.
  var FINE_POINTER = !!(window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches);
  function openTrade(side, sym) {
    ticket = { side: side, sym: sym, t: findT(key(sym)), shares: "", busy: false, err: "", done: null, info: null };
    drawTicket();
    if (closeTimer) finishClose();
    if (!dlg.open) dlg.showModal();
    if (ACCT.user() && ticket.t) loadTicketInfo();
  }
  function loadTicketInfo() {
    var tk = ticket;
    Promise.all([ACCT.profile(true), ACCT.holdings(), ACCT.myOrders(), ACCT.prices()]).then(function (r) {
      if (tk !== ticket) return;
      var p = r[0], hs = r[1] || [], pend = (r[2] || []).filter(function (o) { return o.status === "pending"; }), pm = priceMap(r[3]);
      var reserved = pend.filter(function (o) { return o.side === "buy" || o.side === "short"; }).reduce(function (a, o) { return a + o.shares * o.placed_price * (o.side === "short" ? 0.5 : 1); }, 0);
      var owed = hs.reduce(function (a, h) { return a + (h.shares < 0 && pm[h.symbol] ? -pm[h.symbol].price * h.shares : 0); }, 0);
      var held = 0; hs.forEach(function (h) { if (h.symbol === tk.sym) held = Number(h.shares); });
      var pendQty = function (side) { return pend.filter(function (o) { return o.side === side && o.symbol === tk.sym; }).reduce(function (a, o) { return a + o.shares; }, 0); };
      tk.info = { power: p ? Math.max(0, Number(p.cash) - 1.5 * owed - reserved) : 0, held: held,
        sellable: held > 0 ? Math.max(0, held - pendQty("sell")) : 0, coverable: held < 0 ? Math.max(0, -held - pendQty("cover")) : 0 };
      // Fill in the numbers below the Shares box without redrawing the box itself. Redrawing
      // the whole ticket here threw away the box someone was typing in, which closed the phone
      // keyboard and dropped the sheet back down: the second half of the jumpy scroll.
      if (!paintRest()) drawTicket();
    }, function (err) { if (tk === ticket) { tk.err = err.message; if (!paintRest()) drawTicket(); } });
  }
  function paintRest() {
    var rest = dlg.querySelector(".t-rest"), max = document.getElementById("t-max");
    if (!rest || !max || ticket.done) return false;
    rest.innerHTML = ticketRest();
    max.disabled = !ticket.info;
    updateEstimate();
    return true;
  }
  function ticketPrice() { var s = ticket.t.series; return s[s.length - 1].c; }
  function maxShares() {
    if (!ticket.info) return 0;
    var i = ticket.info, side = ticket.side, px = ticketPrice();
    if (side === "buy") return i.held < 0 ? 0 : Math.max(0, Math.floor((i.power / px) * 1e4) / 1e4);
    if (side === "short") return i.held > 0 ? 0 : Math.max(0, Math.floor((i.power * 2 / px) * 1e4) / 1e4);
    return side === "sell" ? i.sellable : i.coverable;
  }
  function drawTicket() {
    var tk = ticket, t = tk.t, h;
    var head = '<div class="trade-head"><div><div id="trade-title" class="tt">' + esc(tk.sym) + (t ? " <span>" + esc(t.name) + "</span>" : "") + "</div>";
    if (t) { var st = statBy(t.s); head += '<div class="tpx"><b>' + n2(ticketPrice()) + '</b> <span class="' + cls(st.chgp) + '">' + arrow(st.chgp) + " " + sgn(st.chg) + " (" + pctStr(st.chgp) + ")</span></div>"; }
    head += '</div><button type="button" class="x" data-close aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></div>';
    if (!t) h = '<p class="t-note">' + esc(tk.sym) + " is not trading yet. It opens once it has a price.</p>";
    else if (!ACCT.user()) h = '<p class="t-note">Sign in to trade with play money. ' + esc(FILL_RULE) + '</p><button type="button" class="gbtn full" data-signin autofocus>' + GOOGLE_G + "<span>Sign in with Google</span></button>";
    else if (tk.done) {
      h = '<div class="t-done"><div class="t-big">Order placed</div><p>' + (SIDE_LABEL[tk.done.side] || "Sell") + " " + shs(tk.done.shares) + " " + esc(tk.sym) + " at market.</p><p class=\"t-note\">" + esc(FILL_RULE) + ' The fill price can differ from ' + n2(tk.done.placed_price) + '.</p><div class="t-actions"><a class="obtn sell big" href="#/portfolio" data-close>View portfolio</a><button type="button" class="obtn buy big" data-close>Done</button></div></div>';
    } else {
      var seg = function (side) { var on = tk.side === side; return '<button type="button" data-side="' + side + '" class="' + (on ? "on" : "") + '" aria-pressed="' + on + '">' + SIDE_LABEL[side] + "</button>"; };
      // The Buy/Sell/Short/Cover switch stays in place when the side changes, so its pill can slide; only .t-body is redrawn.
      h = '<form class="t-form" novalidate><div class="seg2" role="group" aria-label="Order side" data-side="' + tk.side + '">' +
        seg("buy") + seg("sell") + seg("short") + seg("cover") + "</div>" +
        '<div class="t-body">' + ticketBody() + "</div></form>";
    }
    // Keep the cursor in the Shares box if it was there before the redraw.
    var had = document.activeElement && document.activeElement.id === "t-shares";
    dlg.innerHTML = '<div class="trade-in">' + head + h + "</div>";
    if (had) { var inp = document.getElementById("t-shares"); if (inp) inp.focus({ preventScroll: true }); }
    updateEstimate();
  }
  function ticketBody() {
    return '<label class="t-lbl" for="t-shares">Shares <span class="t-hint">Fractions OK</span></label><div class="t-row"><input id="t-shares" type="number" min="0" step="any" inputmode="decimal" placeholder="0"' + (FINE_POINTER ? " autofocus" : "") + ' value="' + esc(ticket.shares) + '"><button type="button" class="linkbtn sm" id="t-max" data-max' + (ticket.info ? "" : " disabled") + ">Max</button></div>" +
      '<div class="t-rest">' + ticketRest() + "</div>";
  }
  // Everything below the Shares box. It can be redrawn on its own when the account numbers load.
  function ticketRest() {
    var tk = ticket, info = tk.info, side = tk.side, buy = side === "buy", short = side === "short";
    var est = { buy: "Estimated cost", sell: "Estimated proceeds", short: "Estimated proceeds", cover: "Estimated cost" }[side];
    var avail = { buy: "Buying power", sell: "Shares you can sell", short: "Max shares you can short", cover: "Shares you can cover" }[side];
    var availVal = !info ? "\u2026" : buy ? money(info.power) : short ? shs(maxShares()) : side === "sell" ? shs(info.sellable) : shs(info.coverable);
    var hint = "";
    if (info && info.held < 0 && (buy || side === "sell")) hint = "You are short " + tk.sym + ". Use Cover to close it first.";
    else if (info && info.held > 0 && short) hint = "You own " + tk.sym + ". Sell it before shorting.";
    else if (info && info.held >= 0 && side === "cover") hint = "You have no short position in " + tk.sym + ".";
    return '<div class="kv"><span>Market price</span><span>' + n2(ticketPrice()) + "</span></div>" +
      '<div class="kv"><span>' + est + '</span><span id="t-est">\u2013</span></div>' +
      (short ? '<div class="kv"><span>Extra collateral (50%)</span><span id="t-margin">\u2013</span></div>' : "") +
      '<div class="kv"><span>' + avail + "</span><span>" + availVal + "</span></div>" +
      (hint ? '<p class="t-note t-hint2">' + esc(hint) + "</p>" : "") +
      '<p class="t-note">' + esc(short || side === "cover" ? SHORT_RULE : FILL_RULE) + "</p>" +
      '<p class="t-err" id="t-err" role="alert">' + esc(tk.err) + "</p>" +
      '<button type="submit" class="obtn ' + (isUp(side) ? "buy" : "sell") + ' solid full" id="t-go"' + (tk.busy ? " disabled" : "") + ">" + (tk.busy ? "Placing\u2026" : "Place " + side + " order") + "</button>";
  }
  function setSide(side) {
    var seg = dlg.querySelector(".seg2"), body = dlg.querySelector(".t-body");
    ticket.side = side; ticket.err = "";
    if (!seg || !body) { drawTicket(); return; }
    seg.setAttribute("data-side", side);
    seg.querySelectorAll("button").forEach(function (b) {
      var on = b.getAttribute("data-side") === side;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
    });
    body.innerHTML = ticketBody();
    updateEstimate();
  }
  function updateEstimate() {
    var est = document.getElementById("t-est"), inp = document.getElementById("t-shares");
    if (!est || !inp) return;
    var n = Number(inp.value);
    est.textContent = inp.value && n > 0 ? money(n * ticketPrice()) : "–";
    var mg = document.getElementById("t-margin");
    if (mg) mg.textContent = inp.value && n > 0 ? money(0.5 * n * ticketPrice()) : "–";
  }
  dlg.addEventListener("input", function (e) { if (e.target.id === "t-shares") { ticket.shares = e.target.value; ticket.err = ""; document.getElementById("t-err").textContent = ""; updateEstimate(); } });
  dlg.addEventListener("click", function (e) {
    if (e.target === dlg) { closeTrade(); return; }
    var el = e.target.closest("[data-side],[data-max],[data-close]");
    if (!el) return;
    if (el.hasAttribute("data-close")) { closeTrade(); return; }
    if (el.hasAttribute("data-side")) { if (el.getAttribute("data-side") !== ticket.side) setSide(el.getAttribute("data-side")); return; }
    if (el.hasAttribute("data-max")) { ticket.shares = String(maxShares() || ""); drawTicket(); }
  });
  dlg.addEventListener("submit", function (e) {
    e.preventDefault();
    var tk = ticket, n = Number(tk.shares);
    if (!tk.shares || !(n > 0) || Math.round(n * 1e4) / 1e4 !== n) { tk.err = "Enter more than 0 shares, with up to 4 decimal places."; drawTicket(); return; }
    if (tk.info && n > maxShares()) { tk.err = tk.side === "buy" ? "That costs more than your buying power of " + money(tk.info.power) + "." : tk.side === "short" ? "That needs more collateral than you have. You can short at most " + shs(maxShares()) + " shares." : tk.side === "cover" ? "You can cover at most " + shs(tk.info.coverable) + " shares." : "You can sell at most " + shs(tk.info.sellable) + " shares."; drawTicket(); return; }
    tk.busy = true; tk.err = ""; drawTicket();
    ACCT.placeOrder(tk.t.s, tk.side, n).then(function (o) {
      if (tk !== ticket) return;
      tk.busy = false; tk.done = Array.isArray(o) ? o[0] : o; drawTicket();
      if (/^#\/?portfolio/.test(location.hash)) route();
    }, function (err) { if (tk !== ticket) return; tk.busy = false; tk.err = err.message; drawTicket(); });
  });

  // ---------- header: theme, account, dateline, tape, search ----------
  var MOON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M21 14.6A9 9 0 0 1 9.4 3a.6.6 0 0 0-.8-.7A10 10 0 1 0 21.7 15.4a.6.6 0 0 0-.7-.8z"/></svg>';
  var SUN = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 1.5v2.5M12 20v2.5M1.5 12H4M20 12h2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8"/></g></svg>';
  var themeBtn = document.getElementById("theme");
  function isDark() { return document.documentElement.getAttribute("data-theme") === "dark"; }
  function paintTheme() {
    themeBtn.innerHTML = isDark() ? SUN : MOON;
    themeBtn.setAttribute("aria-label", isDark() ? "Switch to light mode" : "Switch to dark mode");
    themeBtn.title = isDark() ? "Light mode" : "Dark mode";
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", isDark() ? "#2a0a5e" : "#6001d2");
  }
  themeBtn.addEventListener("click", function () {
    var next = isDark() ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("lsx.theme", next); } catch (e) { /* ignore */ }
    syncColors(); paintTheme(); buildTape(); route();
  });
  paintTheme();

  document.body.classList.add(ACCT ? "acct-on" : "acct-off");
  var acctEl = document.getElementById("acct");
  function syncFoot() {
    var f = document.getElementById("foot-cta");
    if (!f) return;
    var onBoard = /^#\/?(leaderboard|player)/.test(location.hash);
    f.href = onBoard ? "#/" : "#/leaderboard";
    f.textContent = onBoard ? "Back to Markets" : "See the leaderboard";
  }
  function renderAcctBtn() {
    if (!ACCT) return;
    var u = ACCT.user();
    if (!u) { acctEl.innerHTML = '<button type="button" class="signin" data-signin>Sign in</button>'; return; }
    var p = ACCT.cachedProfile(), name = p ? p.display_name : "";
    acctEl.innerHTML = '<details class="menu"><summary aria-label="Account menu">' + avatar(name, p && p.avatar_url, "av") + "</summary>" +
      '<div class="menu-pop"><div class="menu-name">' + esc(name || "Signed in") + "</div>" + (p ? '<div class="menu-cash">Cash ' + money(Number(p.cash)) + "</div>" : "") +
      '<a href="#/portfolio">My portfolio</a><a href="#/leaderboard">Leaderboard</a><button type="button" data-signout>Sign out</button></div></details>';
  }
  if (ACCT) {
    var foot = document.getElementById("foot-cta");
    if (foot) { foot.href = "#/leaderboard"; foot.textContent = "See the leaderboard"; }
    // On the leaderboard itself, point the footer link back to Markets instead.
    window.addEventListener("hashchange", syncFoot);
    syncFoot();
    var wasIn = !!ACCT.user();
    ACCT.onChange(function () {
      renderAcctBtn();
      if (!!ACCT.user() !== wasIn) { wasIn = !wasIn; closeTrade(); route(); }
    });
    renderAcctBtn();
    if (ACCT.user()) ACCT.profile().then(renderAcctBtn, function () {});
    var redirErr = ACCT.takeRedirectError();
    if (redirErr) setTimeout(function () { toast(redirErr, true); }, 0);
    document.addEventListener("click", function (e) {
      var el = e.target;
      if (!el.closest) return;
      var tb = el.closest("[data-trade]");
      if (tb) { e.preventDefault(); openTrade(tb.getAttribute("data-trade"), tb.getAttribute("data-sym")); return; }
      if (el.closest("[data-signin]")) { ACCT.signIn(); return; }
      if (el.closest("[data-signout]")) { ACCT.signOut(); toast("Signed out."); return; }
      var open = document.querySelector("details.menu[open]");
      if (open && (!el.closest("details.menu") || el.closest(".menu-pop a"))) open.removeAttribute("open");
    });
  }

  document.getElementById("dl-left").innerHTML = "Powell, Ohio &nbsp;&middot;&nbsp; " + esc(longDate(D.lastDate));
  document.getElementById("dl-right").textContent = "As of " + D.asOf;

  // Scrolling ticker. The list is repeated so the loop has no gap on wide screens,
  // then doubled so translating by -50% wraps seamlessly.
  function buildTape() {
    var item = function (x, hidden) {
      return '<a href="' + qhref(x.t.s) + '"' + (hidden ? ' tabindex="-1" aria-hidden="true"' : "") + '><span class="ts">' + esc(x.t.s) + '</span><span class="tp">' + n2(x.last) + '</span><span class="tc ' + cls(x.chgp) + '"><span class="pcf ' + cls(x.chgp) + '">' + arrow(x.chgp) + " " + Math.abs(x.chgp).toFixed(2) + '%</span></span></a>';
    };
    var reps = Math.max(1, Math.ceil(2400 / (stats.length * 150)));
    var half = "";
    for (var r = 0; r < reps; r++) half += stats.map(function (x) { return item(x, r > 0); }).join("");
    var copy = "";
    for (var k = 0; k < reps; k++) copy += stats.map(function (x) { return item(x, true); }).join("");
    document.getElementById("tape").innerHTML = '<div class="tape-track" style="animation-duration:' + (stats.length * reps * 3.2).toFixed(0) + 's">' + half + '<span class="tape-copy">' + copy + "</span></div>";
  }
  buildTape();

  var q = document.getElementById("q"), results = document.getElementById("results");
  function matches() {
    var v = q.value.trim().toLowerCase();
    return v ? stats.filter(function (x) { return (x.t.s + " " + x.t.name).toLowerCase().indexOf(v) !== -1; }) : [];
  }
  q.addEventListener("input", function () {
    var m = matches();
    results.hidden = !m.length;
    results.innerHTML = m.map(function (x) { return '<a href="' + qhref(x.t.s) + '"><span><b class="mono">' + esc(x.t.s) + '</b> <span class="nm">' + esc(x.t.name) + '</span></span><span class="mono ' + cls(x.chgp) + '">' + pctStr(x.chgp) + "</span></a>"; }).join("");
  });
  q.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { var m = matches(); if (m.length) { location.hash = qhref(m[0].t.s); q.value = ""; results.hidden = true; } }
    if (e.key === "Escape") { q.value = ""; results.hidden = true; }
  });
  results.addEventListener("click", function () { q.value = ""; results.hidden = true; closeSearch(); });
  // Phones: the magnifier button opens the search box over the header bar.
  var searchBox = document.querySelector(".search");
  function closeSearch() { searchBox.classList.remove("open"); }
  document.getElementById("searchbtn").addEventListener("click", function () { searchBox.classList.add("open"); q.focus(); });
  q.addEventListener("blur", function () { setTimeout(function () { if (document.activeElement !== q && !q.value) closeSearch(); }, 250); });
  q.addEventListener("keydown", function (e) { if (e.key === "Escape" || e.key === "Enter") { closeSearch(); q.blur(); } });
  document.addEventListener("click", function (e) { if (!e.target.closest(".search")) results.hidden = true; });

  route({ fresh: true });

  // ---------- random percent flashes (TradingView-style pulse) ----------
  // Each percent chip briefly highlights in ITS OWN direction color at random times. Values never change; no fake ticks.
  // One timer loop for the whole page. Off for prefers-reduced-motion, paused while the tab is hidden.
  (function () {
    if (REDUCED) return;
    var STEP = 300, paused = false;
    setInterval(function () {
      if (document.hidden) { paused = true; return; }
      if (paused) { // coming back: give every chip a fresh random time so they don't all flash at once
        paused = false;
        document.querySelectorAll(".pcf").forEach(function (e2) { e2.__pcfDue = Date.now() + 500 + Math.random() * 4000; });
        return;
      }
      var els = document.querySelectorAll(".pcf"), now = Date.now(), i, el, due;
      for (i = 0; i < els.length; i++) {
        el = els[i];
        due = el.__pcfDue;
        if (due == null) { el.__pcfDue = now + 800 + Math.random() * 7000; continue; }
        if (now >= due) {
          var c = "pcf-f" + (el.classList.contains("up") ? "u" : el.classList.contains("down") ? "d" : "n");
          el.classList.remove("pcf-fu", "pcf-fd", "pcf-fn");
          void el.offsetWidth;
          el.classList.add(c);
          el.__pcfDue = now + 2000 + Math.random() * 6000;
        }
      }
    }, STEP);
  })();
})();
