/* LSX home page. Vanilla JS port of the canvas. Data comes from data.js (window.LSX_DATA). */
(function () {
  "use strict";
  var D = window.LSX_DATA;
  var view = document.getElementById("view");
  var DAY = 86400000;
  var TFS = ["1D", "5D", "1M", "6M", "YTD", "1Y"];
  var SECTOR_COLORS = { Business: "#6001d2", School: "#a35cff", Scouts: "#5b636a", Hobbies: "#c9b6ea" };
  var C = { line: "#e0e4e9", dim: "#5b636a", text: "#1d2228", navy: "#6001d2", walnut: "#7e1fff", green: "#008a00", red: "#d60a22" };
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
  function obtn(side, sym, big) { return '<a class="obtn ' + side + (big ? " big" : "") + '" href="' + orderUrl(side, sym) + '">' + (side === "buy" ? "Buy" : "Sell") + "</a>"; }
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
        '<circle cx="' + hx + '" cy="' + c.y(hp.c) + '" r="4" fill="' + c.color + '" stroke="#fff" stroke-width="2"/>' +
        '<rect x="' + bx + '" y="' + (c.T + 4) + '" width="146" height="38" rx="4" fill="#fff" stroke="' + C.line + '"/>' +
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
    return '<div class="pagehead"><h1>Markets</h1><p>Class tickers trade at the real course grade percent. $LUCAS is the Lucas Portfolio Index' + (D.indexLast ? " (last close " + shortDate(D.indexLast) + ")" : "") + ". $LGWW, $EGL, $GOLF and $SNOW use example data.</p></div>" +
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
      '<div class="qside"><div class="btns">' + obtn("buy", cur.s, true) + obtn("sell", cur.s, true) + '</div><div class="qrange" style="color:' + col(lucasYtdShown ? D.lucasYtd.usd : rp) + '">' + (lucasYtdShown ? ytdUsd(D.lucasYtd.usd) + " YTD" : state.tf + ": " + arrow(rp) + " " + pctStr(rp)) + "</div></div></div>";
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
      '<div class="tw"><div class="h2">Holdings</div><table><thead><tr><th class="l">Symbol</th><th class="l">Sector</th><th>Price</th><th>Day %</th><th>Weight</th><th>Unrealized P&amp;L %</th></tr></thead><tbody>' + holdings + "</tbody></table></div>" +
      '<div class="three"><div><div class="h2" style="margin-bottom:4px">Allocation by sector</div>' + sectors.map(function (p) { return '<div class="alloc"><span>' + p.label + '</span><div class="b"><div style="width:' + ((p.value / total) * 100) + "%;background:" + (SECTOR_COLORS[p.label] || C.dim) + '"></div></div><span class="pc">' + ((p.value / total) * 100).toFixed(1) + "%</span></div>"; }).join("") + "</div>" +
      '<div><div class="h2" style="margin-bottom:4px">Risk stats</div><div class="risk"><span>Sharpe ratio</span><b>' + f.risk.sharpe.toFixed(2) + '</b></div><div class="risk"><span>Volatility (ann.)</span><b>' + f.risk.volatility.toFixed(1) + '%</b></div><div class="risk"><span>Max drawdown</span><b class="down">' + f.risk.maxDrawdown.toFixed(1) + '%</b></div><div class="note" style="margin-top:6px">Illustrative figures.</div></div>' +
      '<div><div class="h2" style="margin-bottom:8px">Order book</div>' + D.orderBook.map(function (o) { return '<div class="book"><span>' + esc(o.k) + '</span><div class="b"><div style="width:' + o.w + "%;background:" + (o.k === "Confirmed" ? C.navy : o.k === "Pending" ? C.walnut : "#9a9486") + '"></div></div></div>'; }).join("") + '<div class="note" style="margin-top:8px">Relative size only.</div></div></div>' +
      '<div style="border-top:1px solid var(--rule);padding-top:12px"><div class="label" style="padding-bottom:4px">Fund value vs benchmark</div><div class="note" style="margin:0 0 6px">Index points, based at 100. The "Average 17-Year-Old Index" is a joke benchmark.</div>' + navChart(f.nav, f.benchmarkEndPct) + "</div>" +
      '<div class="letter"><h2>Q4 2026 Investor Letter</h2><div class="by">Lucas Giallorati, Fund Manager</div><div class="body"><p>Dear shareholders (yes, that includes the family group chat),</p><p>Lucas Capital wrapped the quarter with its flagship business holding still doing the heavy lifting. The order book has a healthy mix of confirmed work and fresh interest, and management remains cautiously optimistic and fully caffeinated.</p><p>On the Scouts front, the Eagle countdown is ticking, and management plans to use every remaining day wisely.</p><p style="margin:0">School holdings are holding steady. We\'ll report back when the next results come in. As always, past performance is no guarantee of future homework.</p></div></div></div>';
  }

  // ---------- router ----------
  function route() {
    var hash = location.hash.replace(/^#\/?/, ""), parts = hash.split("/"), r = parts[0], html, nav = "markets";
    if (r === "quote") { html = renderQuote(decodeURIComponent(parts[1] || "")); }
    else if (r === "capital") { html = renderCapital(); nav = "capital"; }
    else if (r === "shares") { html = renderShares(); nav = "shares"; }
    else { html = renderHome(); }
    view.innerHTML = html;
    var links = document.querySelectorAll(".nav a");
    for (var i = 0; i < links.length; i++) { if (links[i].getAttribute("data-nav") === nav) links[i].setAttribute("aria-current", "page"); else links[i].removeAttribute("aria-current"); }
    var t = r === "quote" ? findT(decodeURIComponent(parts[1] || "")) : null;
    document.title = (t ? t.s + " " + t.name + " \u00b7 " : r === "capital" ? "Lucas Capital \u00b7 " : r === "shares" ? "Request shares \u00b7 " : "") + "LSX \u00b7 Lucas Stock Exchange";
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
    var row = el.closest && el.closest("tr[data-href]");
    if (row && !el.closest("a")) { location.hash = row.getAttribute("data-href"); }
  });

  // ---------- header: dateline, tape, search ----------
  document.getElementById("dl-left").innerHTML = "Powell, Ohio &nbsp;&middot;&nbsp; " + esc(longDate(D.lastDate));
  document.getElementById("dl-right").textContent = "As of " + D.asOf;
  document.getElementById("tape").innerHTML = stats.map(function (x) {
    return '<a href="' + qhref(x.t.s) + '"><span class="ts">' + esc(x.t.s) + '</span><span class="tp">' + n2(x.last) + '</span><span class="tc ' + cls(x.chgp) + '">' + arrow(x.chgp) + " " + Math.abs(x.chgp).toFixed(2) + "%</span></a>";
  }).join("");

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
  results.addEventListener("click", function () { q.value = ""; results.hidden = true; });
  document.addEventListener("click", function (e) { if (!e.target.closest(".search")) results.hidden = true; });

  route();
})();
