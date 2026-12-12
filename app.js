/* LSX home page. Vanilla JS port of the canvas. Data comes from data.js (window.LSX_DATA). */
(function () {
  "use strict";
  var D = window.LSX_DATA;
  var view = document.getElementById("view");
  var DAY = 86400000;
  var TFS = ["1D", "5D", "1M", "6M", "YTD", "1Y"];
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
  var state = { tf: "1Y", news: 12, qtab: "summary" };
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

  function sliceTF(s, tf) {
    if (!s.length) return s;
    if (tf === "1D") return s.slice(-2);
    if (tf === "5D") return s.slice(-6);
    var lastD = s[s.length - 1].d;
    var cut = tf === "YTD" ? ts(lastD.slice(0, 4) + "-01-01") : ts(lastD) - (tf === "1M" ? 31 : tf === "6M" ? 183 : 366) * DAY;
    var idx = -1;
    for (var i = 0; i < s.length; i++) { if (ts(s[i].d) >= cut) { idx = i; break; } }
    return s.slice(idx <= 0 ? 0 : idx - 1);
  }

  // ---------- derived data ----------
  var stats = D.tickers.map(function (t) {
    var s = t.series, last = s[s.length - 1], prev = s.length > 1 ? s[s.length - 2] : last;
    return { t: t, last: last.c, prev: prev.c, chg: last.c - prev.c, chgp: pct(prev.c, last.c) };
  });
  function findT(k) { for (var i = 0; i < D.tickers.length; i++) { if (key(D.tickers[i].s).toUpperCase() === k.toUpperCase()) return D.tickers[i]; } return null; }
  function ytdUsd(v) { return (v > 0 ? "+" : v < 0 ? "\u2212" : "") + "$" + Math.abs(v).toFixed(0); }
  function ytdPct(v) { return (v > 0 ? "+" : v < 0 ? "\u2212" : "") + Math.abs(v).toFixed(2) + "%"; }
  var lucasYtdLabel = D.lucasYtd ? ytdUsd(D.lucasYtd.usd) + (D.lucasYtd.pct != null ? " \u00b7 " + ytdPct(D.lucasYtd.pct) : "") + " YTD" : "";
  function basisLabel(t, short) { return t.basis === "market" ? "Index close" : t.basis === "real" ? "Grade %" : short ? "Example" : "Example data"; }

  // ---------- charts ----------
  function spark(s, w, h) {
    if (s.length < 2) return '<svg width="' + w + '" height="' + h + '"></svg>';
    var vs = s.map(function (p) { return p.c; }), mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs), span = mx - mn || 1;
    var pts = s.map(function (p, i) { return ((i / (s.length - 1)) * (w - 2) + 1).toFixed(1) + "," + (h - 2 - ((p.c - mn) / span) * (h - 4)).toFixed(1); }).join(" ");
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '" aria-hidden="true"><polyline points="' + pts + '" fill="none" stroke="' + C.navy + '" stroke-width="1.2"/></svg>';
  }
  function miniChart(s, color) {
    var W = 300, H = 96, P = 4;
    if (s.length < 2) return '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none"></svg>';
    var vs = s.map(function (p) { return p.c; }), mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs), span = mx - mn || 1;
    var pts = s.map(function (p, i) { return (P + (i / (s.length - 1)) * (W - 2 * P)).toFixed(1) + "," + (P + (1 - (p.c - mn) / span) * (H - 2 * P)).toFixed(1); });
    var line = "M" + pts.join(" L");
    var area = line + " L" + (W - P).toFixed(1) + "," + (H - P) + " L" + P + "," + (H - P) + " Z";
    return '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" aria-hidden="true"><path d="' + area + '" fill="' + color + '" fill-opacity="0.07"/><path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>';
  }
  function xTicks(arr, x, H, B, getD) {
    var n = arr.length - 1, idxs = [0, Math.round(n * 0.25), Math.round(n * 0.5), Math.round(n * 0.75), n].filter(function (v, i, a) { return a.indexOf(v) === i; });
    return idxs.map(function (i) {
      return '<text x="' + x(getD(arr[i])).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (i === 0 ? "start" : i === n ? "end" : "middle") + '" fill="' + C.dim + '" font-size="11">' + esc(noYear(shortDate(getD(arr[i])))) + "</text>";
    }).join("");
  }
  function areaChart(s, color) {
    var W = 820, H = 340, L = 8, R = 60, T = 14, B = 30;
    if (s.length < 2) { chartCtx = null; return '<div class="empty" style="padding:20px">Not enough sessions in this range.</div>'; }
    var vs = s.map(function (p) { return p.c; }), mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs);
    var pad = (mx - mn || Math.abs(mx) * 0.02 || 1) * 0.1; mn -= pad; mx += pad;
    var t0 = ts(s[0].d), t1 = ts(s[s.length - 1].d);
    function x(d) { return L + ((ts(d) - t0) / Math.max(1, t1 - t0)) * (W - L - R); }
    function y(v) { return T + (1 - (v - mn) / (mx - mn)) * (H - T - B); }
    var line = s.map(function (p, i) { return (i ? "L" : "M") + x(p.d).toFixed(1) + "," + y(p.c).toFixed(1); }).join(" ");
    var area = line + " L" + x(s[s.length - 1].d).toFixed(1) + "," + (H - B) + " L" + x(s[0].d).toFixed(1) + "," + (H - B) + " Z";
    var grid = [0, 1, 2, 3, 4].map(function (k) {
      var t = mn + ((mx - mn) * k) / 4;
      return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '" stroke="' + C.line + '"' + (k ? ' stroke-dasharray="2 3"' : "") + '/><text x="' + (W - R + 8) + '" y="' + (y(t) + 4).toFixed(1) + '" fill="' + C.dim + '" font-size="11">' + n2(t) + "</text>";
    }).join("");
    chartCtx = { s: s, x: x, y: y, W: W, H: H, T: T, B: B, R: R, color: color };
    return '<svg id="areachart" class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Price chart">' + grid +
      '<path d="' + area + '" fill="' + color + '" fill-opacity="0.08"/><path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="2"/>' +
      xTicks(s, x, H, B, function (p) { return p.d; }) + '<g id="hov" pointer-events="none"></g></svg>';
  }
  function wireChart() {
    var svg = document.getElementById("areachart");
    if (!svg || !chartCtx) return;
    var c = chartCtx, g = document.getElementById("hov");
    function move(e) {
      var r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * c.W, best = 0, bd = Infinity;
      c.s.forEach(function (p, i) { var dd = Math.abs(c.x(p.d) - px); if (dd < bd) { bd = dd; best = i; } });
      var hp = c.s[best], hx = c.x(hp.d), bx = Math.min(hx + 8, c.W - c.R - 150), tx = Math.min(hx + 16, c.W - c.R - 142);
      g.innerHTML = '<line x1="' + hx + '" x2="' + hx + '" y1="' + c.T + '" y2="' + (c.H - c.B) + '" stroke="' + C.dim + '" stroke-dasharray="3 3"/>' +
        '<circle cx="' + hx + '" cy="' + c.y(hp.c) + '" r="4" fill="' + c.color + '" stroke="' + C.bg + '" stroke-width="2"/>' +
        '<rect x="' + bx + '" y="' + (c.T + 4) + '" width="146" height="38" rx="4" fill="' + C.bg + '" stroke="' + C.line + '"/>' +
        '<text x="' + tx + '" y="' + (c.T + 20) + '" fill="' + C.dim + '" font-size="11">' + esc(shortDate(hp.d)) + "</text>" +
        '<text x="' + tx + '" y="' + (c.T + 35) + '" fill="' + C.text + '" font-size="12" font-weight="600">' + n2(hp.c) + "</text>";
    }
    svg.addEventListener("pointermove", move);
    svg.addEventListener("pointerdown", move);
    svg.addEventListener("pointerleave", function () { g.innerHTML = ""; });
  }
  function navChart(nav, benchEnd) {
    var W = 820, H = 280, L = 8, R = 60, T = 14, B = 30;
    var bench = nav.map(function (p, i) { return { d: p.d, v: nav[0].v * (1 + (benchEnd / 100) * (i / Math.max(1, nav.length - 1))) }; });
    var all = nav.map(function (p) { return p.v; }).concat(bench.map(function (p) { return p.v; }));
    var mn = Math.min.apply(null, all), mx = Math.max.apply(null, all), pad = (mx - mn || 1) * 0.08; mn -= pad; mx += pad;
    var t0 = ts(nav[0].d), t1 = ts(nav[nav.length - 1].d);
    function x(d) { return L + ((ts(d) - t0) / Math.max(1, t1 - t0)) * (W - L - R); }
    function y(v) { return T + (1 - (v - mn) / (mx - mn)) * (H - T - B); }
    function path(s) { return s.map(function (p, i) { return (i ? "L" : "M") + x(p.d).toFixed(1) + "," + y(p.v).toFixed(1); }).join(" "); }
    var grid = [0, 1, 2, 3, 4].map(function (k) { var t = mn + ((mx - mn) * k) / 4; return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '" stroke="' + C.line + '"/><text x="' + (W - R + 8) + '" y="' + (y(t) + 4).toFixed(1) + '" fill="' + C.dim + '" font-size="11">' + n2(t) + "</text>"; }).join("");
    var ln = nav[nav.length - 1], bn = bench[bench.length - 1];
    return '<svg class="chart" style="cursor:default" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Fund value vs benchmark, index points">' + grid +
      '<path d="' + path(bench) + '" fill="none" stroke="' + C.dim + '" stroke-width="1.5" stroke-dasharray="4 4"/><path d="' + path(nav) + '" fill="none" stroke="' + C.walnut + '" stroke-width="2"/>' +
      '<text x="' + (x(ln.d) - 4) + '" y="' + (y(ln.v) - 6) + '" text-anchor="end" fill="' + C.text + '" font-size="11">Lucas Capital</text>' +
      '<text x="' + (x(bn.d) - 4) + '" y="' + (y(bn.v) + 14) + '" text-anchor="end" fill="' + C.dim + '" font-size="11">Avg 17-Year-Old Index (joke benchmark)</text>' +
      xTicks(nav, x, H, B, function (p) { return p.d; }) + "</svg>";
  }

  // ---------- pieces ----------
  function newsFeed(items, title) {
    var shown = items.slice(0, state.news);
    var h = '<div class="h2">' + esc(title) + "</div>";
    if (!items.length) h += '<div class="empty">No moves recorded for this ticker yet.</div>';
    h += shown.map(function (n) {
      return '<div class="story"><div class="meta"><a href="' + qhref(n.s) + '">' + esc(n.s) + "</a> &nbsp;&middot;&nbsp; " + esc(monDay(n.d)) + "</div>" +
        '<div class="hl"><span class="ar" style="color:' + col(n.dir) + '">' + arrow(n.dir) + "</span>" + esc(n.h) + '</div><div class="bd">' + esc(n.b) + "</div></div>";
    }).join("");
    if (items.length > state.news) h += '<button class="linkbtn" data-more="1">More stories</button>';
    return '<div id="news">' + h + "</div>";
  }
  function moverList(title, rows) {
    var body = rows.length ? rows.map(function (x) {
      return '<tr class="click" data-href="' + qhref(x.t.s) + '"><td class="l"><b>' + esc(x.t.s) + '</b> <span class="serif" style="color:' + C.dim + ';font-family:var(--serif)">' + esc(x.t.name) + "</span></td><td>" + n2(x.last) + '</td><td style="color:' + col(x.chgp) + '">' + arrow(x.chgp) + " " + pctStr(x.chgp) + "</td></tr>";
    }).join("") : '<tr><td colspan="3" class="l serif flat" style="font-style:italic">None in the last session.</td></tr>';
    return '<div class="movers-col"><div class="h2">' + title + '</div><table><thead><tr><th class="l" style="border-top:none">Symbol</th><th style="border-top:none">Last</th><th style="border-top:none">Chg %</th></tr></thead><tbody>' + body + "</tbody></table></div>";
  }
  function quotesTable() {
    var rows = stats.map(function (x) {
      return '<tr class="click" data-href="' + qhref(x.t.s) + '"><td class="l" style="font-weight:700">' + esc(x.t.s) + '</td><td class="l serif">' + esc(x.t.name) +
        (x.t.s === "$LUCAS" && D.lucasYtd ? '<span class="' + cls(D.lucasYtd.usd) + '" style="font-size:11.5px;font-weight:700;margin-left:8px;white-space:nowrap">' + lucasYtdLabel + "</span>" : "") +
        '</td><td style="font-weight:700">' + n2(x.last) + '</td><td class="flat">' + n2(x.prev) + '</td><td class="' + cls(x.chg) + '">' + sgn(x.chg) + '</td><td class="' + cls(x.chgp) + '">' + arrow(x.chgp) + " " + pctStr(x.chgp) +
        '</td><td class="c" style="padding:3px 8px">' + spark(x.t.series.slice(-12), 70, 18) + '</td><td class="l small">' + basisLabel(x.t, true) + '</td><td class="c" style="padding:3px 6px">' + obtn("buy", x.t.s) + " " + obtn("sell", x.t.s) + "</td></tr>";
    }).join("");
    rows += D.preIpo.map(function (p) {
      return '<tr><td class="l flat" style="font-weight:700">' + esc(p.s) + '</td><td class="l serif flat">' + esc(p.name) + '</td><td class="flat">&ndash;</td><td></td><td></td><td></td><td></td><td class="l small">Pre-IPO</td><td class="c" style="padding:3px 6px">' + obtn("buy", p.s) + "</td></tr>";
    }).join("");
    return '<table><thead><tr><th class="l">Symbol</th><th class="l">Name</th><th>Last</th><th>Prev</th><th>Chg</th><th>Chg %</th><th class="c">12 sessions</th><th class="l">Basis</th><th class="c">Order</th></tr></thead><tbody>' + rows + "</tbody></table>";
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
        '<div class="price-row"><span class="p">' + n2(x.last) + '</span><span class="c ' + cls(x.chgp) + '">' + arrow(x.chgp) + " " + sgn(x.chg) + " (" + pctStr(x.chgp) + ")</span>" +
        (x.t.s === "$LUCAS" && D.lucasYtd ? '<span class="ytd ' + cls(D.lucasYtd.usd) + '">' + lucasYtdLabel + "</span>" : "") + "</div>" +
        '<a class="tile-chart" href="' + qhref(x.t.s) + '" aria-label="Open ' + esc(x.t.s) + ' quote">' + miniChart(ser, up ? C.green : C.red) + "</a>" +
        '<div class="tile-foot"><span>' + shortDate(ser[0].d) + "</span><span>" + basisLabel(x.t) + "</span><span>" + shortDate(ser[ser.length - 1].d) + "</span></div></div>";
    }).join("");
    tiles += D.preIpo.map(function (p) {
      return '<div class="tile"><div class="tile-head"><div><span class="sym-t flat">' + esc(p.s) + '</span><span class="sym-n">' + esc(p.name) + "</span></div>" + obtn("buy", p.s) + '</div><div class="pre">Pre-IPO, orders open. Fills at the IPO price once grades post.</div></div>';
    }).join("");
    return '<div class="pagehead stacked"><h1>Markets</h1><p>Class tickers trade at the real course grade percent. $LUCAS is the Lucas Portfolio Index' + (D.indexLast ? " (last close " + shortDate(D.indexLast) + ")" : "") + ". $LGWW, $EGL, $GOLF and $SNOW use example data.</p></div>" +
      '<div class="lsx-home"><div class="lsx-main"><div class="h2">All tickers</div><div class="lsx-charts">' + tiles + "</div>" +
      '<div style="margin-top:26px"><div class="h2">Market quotes</div><div class="tw">' + quotesTable() + '</div><div class="note">Click any row for the quote page.</div></div>' +
      '<div class="movers">' + moverList("Top gainers", gainers) + moverList("Top losers", losers) + "</div></div>" +
      '<aside class="lsx-side">' + newsFeed(D.news, "Why it moved") + "</aside></div>";
  }

  function renderQuote(k) {
    var cur = findT(k);
    if (!cur) return '<div class="stack"><h1>Ticker not found</h1><p><a href="#/">Back to Markets</a></p></div>';
    var cs = cur.series, cLast = cs[cs.length - 1], cPrev = cs.length > 1 ? cs[cs.length - 2] : cLast;
    var cChg = cLast.c - cPrev.c, cPct = pct(cPrev.c, cLast.c);
    var rs = sliceTF(cs, state.tf), rp = rs.length > 1 ? pct(rs[0].c, rs[rs.length - 1].c) : 0;
    var lucasYtdShown = cur.s === "$LUCAS" && state.tf === "YTD" && D.lucasYtd;
    var yr = cs.filter(function (p) { return ts(p.d) >= ts(cLast.d) - 366 * DAY; });
    var rows;
    if (cur.unit === "pct" && cur.detail) {
      rows = [["Course grade", n2(cLast.c) + "%"], ["Q1 grade", n2(cur.detail.quarters[0].g) + "%"], ["Q2 grade (current)", n2(cur.detail.quarters[1].g) + "%"],
        ["Change since Q1", pctStr(pct(cs[0].c, cLast.c))], ["Sector", cur.sector], ["Graded items logged", String(cur.detail.trades.length)]];
    } else {
      rows = [["Previous Close", n2(cPrev.c)], ["Open", n2(cLast.o)], ["Day's Range", n2(cLast.l) + " \u2013 " + n2(cLast.h)],
        ["Range (period shown)", n2(Math.min.apply(null, yr.map(function (p) { return p.l; }))) + " \u2013 " + n2(Math.max.apply(null, yr.map(function (p) { return p.h; })))],
        ["Sessions logged", String(cs.length)], ["Since first day", pctStr(pct(cs[0].c, cLast.c))], ["Sector", cur.sector], ["First logged", shortDate(cs[0].d)]];
    }
    var h = '<div class="crumb"><a href="#/">Markets</a> &nbsp;/&nbsp; ' + esc(cur.sector) + " &nbsp;/&nbsp; " + esc(cur.s) + "</div>" +
      '<div class="qhead"><div><h1>' + esc(cur.name) + ' <span class="t">' + esc(cur.s) + '</span></h1><div class="qprice"><span class="p">' + n2(cLast.c) + '</span><span class="c ' + cls(cChg) + '">' + arrow(cChg) + " " + sgn(cChg) + " (" + pctStr(cPct) + ")</span></div>" +
      '<div class="qmeta">As of ' + shortDate(cLast.d) + ". " + (cur.unit === "pct" ? "Course grade percent." : cur.unit === "usd" ? "Lucas Portfolio Index." : "Index points.") + "</div>" +
      (cur.s === "$LUCAS" && D.lucasYtd ? '<div class="mono ' + cls(D.lucasYtd.usd) + '" style="font-size:13px;font-weight:700;margin-top:3px">' + ytdUsd(D.lucasYtd.usd) + " YTD</div>" : "") +
      '<div class="qmeta" style="margin-top:2px">' + esc(cur.note) + "</div></div>" +
      '<div class="qside"><div class="btns">' + obtn("buy", cur.s, true) + obtn("sell", cur.s, true) + (ACCT ? obtn("short", cur.s, true) : "") + '</div><div class="qrange" style="color:' + col(lucasYtdShown ? D.lucasYtd.usd : rp) + '">' + (lucasYtdShown ? ytdUsd(D.lucasYtd.usd) + " YTD" : state.tf + ": " + arrow(rp) + " " + pctStr(rp)) + "</div></div></div>";
    var qt = state.qtab;
    h += '<div class="qtabs" role="tablist">' + [["summary", "Summary"], ["chart", "Chart"], ["news", "News"]].map(function (t) { return '<button role="tab" data-qtab="' + t[0] + '"' + (qt === t[0] ? ' class="on" aria-selected="true"' : ' aria-selected="false"') + ">" + t[1] + "</button>"; }).join("") + "</div>";
    var tfsHtml = '<div class="tfs">' + TFS.map(function (t) { return '<button data-tf="' + t + '"' + (t === state.tf ? ' class="on"' : "") + ">" + t + "</button>"; }).join("") + "</div>";
    if (qt === "news") {
      h += '<div class="qgrid one"><div class="qleft">' + newsFeed(D.news.filter(function (n) { return n.s === cur.s; }), "Latest news on " + cur.s) + "</div></div>";
      return h;
    }
    h += '<div class="qgrid"><div class="qleft">' + tfsHtml + areaChart(rs, rp >= 0 ? C.green : C.red);
    if (qt === "summary") h += '<div class="sechead">Summary</div><div class="kv-grid">' + rows.map(function (r) { return '<div class="kv"><span>' + esc(r[0]) + "</span><span>" + esc(r[1]) + "</span></div>"; }).join("") + "</div>";
    if (qt === "summary" && cur.detail) {
      h += '<div style="margin-top:22px"><div class="sechead" style="margin-top:0">Last trades (graded work)</div><div class="note" style="margin:2px 0 6px">Real scores. Each row is one graded assignment.</div><div class="tw"><table><thead><tr><th class="l">Date</th><th class="l">Assignment</th><th>Score</th><th>%</th></tr></thead><tbody>' +
        cur.detail.trades.map(function (t) { return '<tr><td class="l">' + esc(noYear(shortDate(t.d))) + '</td><td class="l wrap-ok" style="font-family:var(--serif)">' + esc(t.n) + "</td><td>" + t.s + "/" + t.m + '</td><td style="color:' + col(t.s / t.m - 0.8) + '">' + ((t.s / t.m) * 100).toFixed(1) + "%</td></tr>"; }).join("") + "</tbody></table></div>";
      if (cur.detail.cats.length) h += '<div style="margin-top:12px"><div style="font-size:13px;font-weight:700;margin-bottom:4px">Q2 category averages</div>' + cur.detail.cats.map(function (c) { return '<div class="kv"><span>' + esc(c.k) + "</span><span>" + n2(c.g) + "%</span></div>"; }).join("") + "</div>";
      if (cur.detail.pending.length) h += '<div style="margin-top:12px;font-size:13px;color:' + C.dim + '">Upcoming, not yet scored: ' + cur.detail.pending.map(function (p) { return esc(p.n) + " (due " + esc(noYear(shortDate(p.due))) + ")"; }).join("; ") + ".</div>";
      h += "</div>";
    }
    if (qt === "summary" && cur.s === "$EGL") {
      h += '<div class="eagle" style="margin-top:22px"><div class="sechead" style="margin-top:0">Road to Eagle</div><div class="big">' + D.eagle.daysLeft + ' <i>days left</i></div><div class="bar"><div style="width:' + ((D.eagle.sinceLife / D.eagle.window) * 100) + '%"></div></div><div class="ends"><span>Life Scout \u00b7 Nov 17, 2026</span><span>Deadline \u00b7 Jun 6, 2027</span></div></div>';
    }
    h += '</div><div class="qright">' + newsFeed(D.news.filter(function (n) { return n.s === cur.s; }), "Latest news") + "</div></div>";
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
    var sectors = ["Business", "School", "Scouts", "Hobbies"].map(function (s) { return { label: s, value: f.positions.filter(function (p) { return p.sector === s; }).reduce(function (a, p) { return a + p.weight; }, 0) }; });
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
      '<div class="cap-bottom"><div class="cap-chart"><div class="h2">Fund value vs benchmark</div><div class="note cap-note">Index points, based at 100. The "Average 17-Year-Old Index" is a joke benchmark.</div>' + navChart(f.nav, f.benchmarkEndPct) + "</div>" +
      '<div class="letter"><h2>Q4 2026 Investor Letter</h2><div class="by">Lucas Giallorati, Fund Manager</div><div class="body"><p>Dear shareholders (yes, that includes the family group chat),</p><p>Lucas Capital wrapped the quarter with its flagship business holding still doing the heavy lifting. The order book has a healthy mix of confirmed work and fresh interest, and management remains cautiously optimistic and fully caffeinated.</p><p>On the Scouts front, the Eagle countdown is ticking, and management plans to use every remaining day wisely.</p><p style="margin:0">School holdings are holding steady. We\'ll report back when the next results come in. As always, past performance is no guarantee of future homework.</p></div></div></div></div>';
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

  function renderPortfolio() {
    if (!ACCT.user()) return signInCard("Your portfolio", "Sign in to get your starting cash, trade every LSX ticker and race your friends up the leaderboard.");
    return asyncView(function () {
      return Promise.all([ACCT.profile(true), ACCT.holdings(), ACCT.myOrders(), ACCT.prices(), ACCT.leaderboard()]).then(function (r) {
        var p = r[0], hs = r[1] || [], os = r[2] || [], pm = priceMap(r[3]), lb = r[4] || [];
        renderAcctBtn();
        if (!p) return errorBox("No account was found for this sign-in. Sign out and sign in again.");
        var invested = hs.reduce(function (a, h) { return a + (pm[h.symbol] ? pm[h.symbol].price * h.shares : 0); }, 0);
        var owed = hs.reduce(function (a, h) { return a + (h.shares < 0 && pm[h.symbol] ? -pm[h.symbol].price * h.shares : 0); }, 0);
        var day = hs.reduce(function (a, h) { var st = statBy(h.symbol); return a + (st ? st.chg * h.shares : 0); }, 0);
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

  // ---------- router ----------
  var TITLES = { capital: "Lucas Capital", shares: "Request shares", portfolio: "My portfolio", leaderboard: "Leaderboard", player: "Player" };
  function route() {
    loadSeq++;
    var hash = location.hash.replace(/^#\/?/, ""), parts = hash.split("/"), r = parts[0], html, nav = "markets";
    if (r === "quote") { html = renderQuote(decodeURIComponent(parts[1] || "")); }
    else if (r === "capital") { html = renderCapital(); nav = "capital"; }
    else if (r === "shares") { html = renderShares(); nav = "shares"; }
    else if (ACCT && r === "portfolio") { html = renderPortfolio(); nav = "portfolio"; }
    else if (ACCT && r === "leaderboard") { html = renderLeaderboard(); nav = "leaderboard"; }
    else if (ACCT && r === "player") { html = renderPlayer(decodeURIComponent(parts[1] || "")); nav = "leaderboard"; }
    else { html = renderHome(); }
    view.innerHTML = html;
    var links = document.querySelectorAll(".nav a");
    for (var i = 0; i < links.length; i++) { if (links[i].getAttribute("data-nav") === nav) links[i].setAttribute("aria-current", "page"); else links[i].removeAttribute("aria-current"); }
    var t = r === "quote" ? findT(decodeURIComponent(parts[1] || "")) : null;
    document.title = (t ? t.s + " " + t.name + " · " : TITLES[r] && (ACCT || !/portfolio|leaderboard|player/.test(r)) ? TITLES[r] + " · " : "") + "LSX · Lucas Stock Exchange";
    wireChart();
  }
  window.addEventListener("hashchange", function () { state.news = 12; state.qtab = "summary"; route(); window.scrollTo(0, 0); });

  view.addEventListener("click", function (e) {
    var el = e.target;
    var qtb = el.closest && el.closest("[data-qtab]");
    if (qtb) { state.qtab = qtb.getAttribute("data-qtab"); route(); return; }
    var tfb = el.closest && el.closest("[data-tf]");
    if (tfb) { state.tf = tfb.getAttribute("data-tf"); route(); return; }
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
      drawTicket();
    }, function (err) { if (tk === ticket) { tk.err = err.message; drawTicket(); } });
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
    dlg.innerHTML = '<div class="trade-in">' + head + h + "</div>";
    updateEstimate();
  }
  function ticketBody() {
    var tk = ticket, info = tk.info, side = tk.side, buy = side === "buy", short = side === "short";
    var est = { buy: "Estimated cost", sell: "Estimated proceeds", short: "Estimated proceeds", cover: "Estimated cost" }[side];
    var avail = { buy: "Buying power", sell: "Shares you can sell", short: "Max shares you can short", cover: "Shares you can cover" }[side];
    var availVal = !info ? "\u2026" : buy ? money(info.power) : short ? shs(maxShares()) : side === "sell" ? shs(info.sellable) : shs(info.coverable);
    var hint = "";
    if (info && info.held < 0 && (buy || side === "sell")) hint = "You are short " + tk.sym + ". Use Cover to close it first.";
    else if (info && info.held > 0 && short) hint = "You own " + tk.sym + ". Sell it before shorting.";
    else if (info && info.held >= 0 && side === "cover") hint = "You have no short position in " + tk.sym + ".";
    return '<label class="t-lbl" for="t-shares">Shares <span class="t-hint">Fractions OK</span></label><div class="t-row"><input id="t-shares" type="number" min="0" step="any" inputmode="decimal" placeholder="0" autofocus value="' + esc(tk.shares) + '"><button type="button" class="linkbtn sm" data-max' + (info ? "" : " disabled") + ">Max</button></div>" +
      '<div class="kv"><span>Market price</span><span>' + n2(ticketPrice()) + "</span></div>" +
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
      return '<a href="' + qhref(x.t.s) + '"' + (hidden ? ' tabindex="-1" aria-hidden="true"' : "") + '><span class="ts">' + esc(x.t.s) + '</span><span class="tp">' + n2(x.last) + '</span><span class="tc ' + cls(x.chgp) + '">' + arrow(x.chgp) + " " + Math.abs(x.chgp).toFixed(2) + "%</span></a>";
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

  route();
})();
