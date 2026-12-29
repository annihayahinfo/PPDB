/* ============================================================
   gas-bridge.js — jembatan frontend (GitHub Pages) ke API GAS.
   Meniru google.script.run lewat fetch() JSON, sehingga app.js
   TIDAK perlu diubah: google.script.run.fn(...).withSuccessHandler(...)
   tetap berfungsi.
   ============================================================ */
(function () {
  var CFG = window.APP_CONFIG || {};
  var TTL = CFG.CACHE_TTL_MS || 60000;

  // Fungsi baca publik: boleh di-cache sebentar di klien
  var READ_ONLY = {
    getPublicBootstrapData: 1, getBeritaList: 1, getBeritaDetail: 1,
    getGaleriAlbums: 1, getGaleriItemsByAlbum: 1, getSiteContent: 1
  };

  var cache = new Map();
  var inflight = new Map();

  function post(fn, args) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 30000);
    return fetch(CFG.GAS_URL, {
      method: 'POST',
      // text/plain menghindari preflight CORS sehingga request lebih cepat
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ fn: fn, args: args }),
      signal: ctrl.signal,
      redirect: 'follow'
    }).then(function (r) {
      if (!r.ok) throw new Error('Server merespons HTTP ' + r.status);
      return r.json();
    }).finally(function () { clearTimeout(timer); });
  }

  function callApi(fn, args) {
    var isRead = !!READ_ONLY[fn];
    if (!isRead) cache.clear(); // tulis data = buang cache klien
    var k = fn + '|' + JSON.stringify(args);
    if (isRead) {
      var hit = cache.get(k);
      if (hit && Date.now() - hit.t < TTL) return Promise.resolve(hit.v);
      if (inflight.has(k)) return inflight.get(k);
    }
    var p = post(fn, args).then(function (v) {
      if (isRead) cache.set(k, { t: Date.now(), v: v });
      return v;
    }).finally(function () { inflight.delete(k); });
    if (isRead) inflight.set(k, p);
    return p;
  }

  function runner(ok, fail, user) {
    var chain = {
      withSuccessHandler: function (h) { return runner(h, fail, user); },
      withFailureHandler: function (h) { return runner(ok, h, user); },
      withUserObject: function (u) { return runner(ok, fail, u); }
    };
    return new Proxy(chain, {
      get: function (target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop !== 'string') return undefined;
        return function () {
          var args = Array.prototype.slice.call(arguments);
          callApi(prop, args).then(
            function (res) { if (ok) ok(res, user); },
            function (err) {
              if (fail) fail(err, user);
              else console.error('[API] ' + prop + ' gagal:', err);
            }
          );
        };
      }
    });
  }

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  window.google.script.run = runner(null, null, null);
})();
