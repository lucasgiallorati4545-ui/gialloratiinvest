/* LSX accounts: Google sign-in and trading through Supabase, with plain fetch (no SDK).
   Turned off unless config.js has a Supabase URL and anon key. Exposes window.LSX_ACCT. */
(function () {
  "use strict";
  var CFG = window.LSX_CONFIG || {};
  var BASE = String(CFG.supabaseUrl || "").replace(/\/+$/, "");
  var KEY = String(CFG.supabaseAnonKey || "");
  var SKEY = "lsx.session", BACK = "lsx.back";
  var session = null, profile = null, refreshing = null, listeners = [], redirectError = "";

  function enabled() { return !!(BASE && KEY); }

  function jwtClaims(tok) {
    try {
      var p = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(decodeURIComponent(escape(atob(p + "===".slice((p.length + 3) % 4)))));
    } catch (e) { return {}; }
  }
  function setSession(s) {
    session = s;
    try { if (s) localStorage.setItem(SKEY, JSON.stringify(s)); else localStorage.removeItem(SKEY); } catch (e) { /* private mode */ }
    if (!s) profile = null;
    listeners.forEach(function (fn) { fn(); });
  }
  function fromTokens(access, refresh, expiresIn) {
    var c = jwtClaims(access);
    return { access_token: access, refresh_token: refresh, expires_at: Date.now() + (Number(expiresIn) || 3600) * 1000, user: { id: c.sub, email: c.email } };
  }

  // Google sends the player back to /#access_token=...; read it before the hash router runs.
  function captureRedirect() {
    var h = location.hash;
    if (h.indexOf("access_token=") === -1 && h.indexOf("error_description=") === -1) return;
    var p = new URLSearchParams(h.replace(/^#\/?/, ""));
    var back = "#/portfolio";
    try { back = sessionStorage.getItem(BACK) || back; sessionStorage.removeItem(BACK); } catch (e) { /* ignore */ }
    if (p.get("access_token")) setSession(fromTokens(p.get("access_token"), p.get("refresh_token"), p.get("expires_in")));
    else redirectError = p.get("error_description") || "Sign-in failed.";
    history.replaceState(null, "", location.pathname + location.search + back);
  }

  function refresh() {
    if (!refreshing) {
      refreshing = fetch(BASE + "/auth/v1/token?grant_type=refresh_token", {
        method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: session.refresh_token })
      }).then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok || !j.access_token) { setSession(null); throw new Error("Your sign-in expired. Sign in again."); }
          setSession(fromTokens(j.access_token, j.refresh_token, j.expires_in));
        });
      }).finally(function () { refreshing = null; });
    }
    return refreshing;
  }
  function token() {
    if (!session) return Promise.resolve(null);
    if (session.expires_at - Date.now() > 60000) return Promise.resolve(session.access_token);
    return refresh().then(function () { return session && session.access_token; });
  }

  function api(path, opts) {
    opts = opts || {};
    return token().then(function (tok) {
      // Publishable keys (sb_publishable_...) go only in apikey; Authorization carries a user's JWT when signed in.
      var headers = { apikey: KEY, "Content-Type": "application/json", Accept: "application/json" };
      if (tok) headers.Authorization = "Bearer " + tok;
      return fetch(BASE + path, {
        method: opts.method || "GET",
        headers: headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        if (!r.ok) {
          if (r.status === 401 && session) setSession(null);
          throw new Error((j && (j.message || j.error_description || j.msg)) || "Request failed (" + r.status + ").");
        }
        return j;
      });
    });
  }
  function rpc(fn, args) { return api("/rest/v1/rpc/" + fn, { method: "POST", body: args || {} }); }
  function uid() { return session && session.user && session.user.id; }
  function enc(v) { return encodeURIComponent(v); }

  var A = {
    enabled: enabled,
    user: function () { return session ? session.user : null; },
    takeRedirectError: function () { var e = redirectError; redirectError = ""; return e; },
    onChange: function (fn) { listeners.push(fn); },

    signIn: function () {
      try { sessionStorage.setItem(BACK, location.hash && location.hash !== "#" ? location.hash : "#/portfolio"); } catch (e) { /* ignore */ }
      location.href = BASE + "/auth/v1/authorize?provider=google&redirect_to=" + enc(location.origin + location.pathname);
    },
    signOut: function () {
      var tok = session && session.access_token;
      if (tok) fetch(BASE + "/auth/v1/logout", { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + tok } }).catch(function () {});
      setSession(null);
    },

    profile: function (force) {
      if (!uid()) return Promise.resolve(null);
      if (profile && !force) return Promise.resolve(profile);
      // ensure_profile recreates a missing profile, so a deleted row never leaves a player stuck.
      return rpc("ensure_profile").then(function (p) { profile = p && p.id ? p : null; return profile; }, function (e) {
        if (/no longer exists/.test(e.message)) setSession(null);
        throw e;
      });
    },
    cachedProfile: function () { return profile; },
    prices: function () { return api("/rest/v1/prices?select=symbol,name,price,price_date,updated_at"); },
    holdings: function (userId) { return api("/rest/v1/holdings?user_id=eq." + enc(userId || uid()) + "&select=symbol,shares,cost_basis&order=symbol"); },
    myOrders: function () { return api("/rest/v1/orders?user_id=eq." + enc(uid()) + "&select=*&order=placed_at.desc&limit=60"); },
    playerProfile: function (userId) { return api("/rest/v1/profiles?id=eq." + enc(userId) + "&select=id,display_name,avatar_url,cash,start_cash,created_at").then(function (r) { return r && r[0] || null; }); },
    playerTrades: function (userId) { return api("/rest/v1/orders?user_id=eq." + enc(userId) + "&status=eq.filled&select=symbol,side,filled_shares,fill_price,filled_at&order=filled_at.desc&limit=25"); },
    activity: function () { return api("/rest/v1/orders?status=eq.filled&select=symbol,side,filled_shares,fill_price,filled_at,user_id,profiles(display_name)&order=filled_at.desc&limit=25"); },
    leaderboard: function () { return rpc("leaderboard"); },
    placeOrder: function (symbol, side, shares) { return rpc("place_order", { p_symbol: symbol, p_side: side, p_shares: shares }); },
    cancelOrder: function (id) { return rpc("cancel_order", { p_id: id }); },
    setName: function (name) { return rpc("set_display_name", { p_name: name }).then(function () { return A.profile(true); }); }
  };

  if (enabled()) {
    try { session = JSON.parse(localStorage.getItem(SKEY)); } catch (e) { session = null; }
    captureRedirect();
  }
  window.LSX_ACCT = A;
})();
