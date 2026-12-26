// Brings an old save over from the address the game used to live on. Load it as the first script in <head>:
// <script src="inherit.js" data-from="https://example.com https://www.example.com"></script>
// On the first visit to this address it stops the page, asks each old address for what the browser kept there,
// copies it in, and reloads. Later visits skip it. If an old address does not answer, it tries again next session.
// The source is game-portals/shared/inherit.js; the games keep a copy.
(function () {
  var DONE = 'inherit.done';
  var me = document.currentScript;
  try { if (localStorage.getItem(DONE) || sessionStorage.getItem(DONE)) return; } catch (e) { return; }
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var from = (me.getAttribute('data-from') || '').split(/\s+/).filter(Boolean);
  if (local) {
    var test = new URLSearchParams(location.search).get('inherit_from');
    if (!test) return;
    from = test.split(',');
  } else if (location.protocol !== 'https:') return;
  from = from.filter(function (o) { return o !== location.origin; });
  if (!from.length) return;

  window.stop();
  var html = document.documentElement;
  while (html.firstChild) html.removeChild(html.firstChild);
  var body = document.createElement('body');
  body.style.cssText = 'font:15px system-ui,sans-serif;padding:3em;text-align:center;color:#555';
  body.textContent = 'Loading…';
  html.appendChild(body);

  function ask(origin) {
    return new Promise(function (ok) {
      var frame = document.createElement('iframe');
      frame.style.display = 'none';
      var timer = setTimeout(function () { finish(null); }, 6000);
      function finish(data) { clearTimeout(timer); removeEventListener('message', on); frame.remove(); ok(data); }
      function on(e) {
        if (e.origin !== origin || e.source !== frame.contentWindow || !e.data) return;
        if (e.data.type === 'inherit-ready') frame.contentWindow.postMessage({ type: 'inherit-request' }, origin);
        else if (e.data.type === 'inherit-data') finish(e.data);
      }
      addEventListener('message', on);
      frame.src = origin + '/migrate.html';
      body.appendChild(frame);
    });
  }
  function size(d) {
    var n = 0, k;
    for (k in d.local) if (k !== DONE && k !== 'lm_pulse_off') n += d.local[k].length;
    d.idb.forEach(function (db) { db.stores.forEach(function (s) { n += s.records.length; }); });
    return n;
  }
  function req(r) { return new Promise(function (ok, no) { r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; }); }
  function putDb(db) {
    return new Promise(function (ok, no) {
      var r = indexedDB.open(db.name, db.version);
      r.onupgradeneeded = function () {
        db.stores.forEach(function (s) {
          if (r.result.objectStoreNames.contains(s.name)) return;
          var opts = { autoIncrement: s.autoIncrement };
          if (s.keyPath !== null) opts.keyPath = s.keyPath;
          var st = r.result.createObjectStore(s.name, opts);
          s.indexes.forEach(function (ix) { st.createIndex(ix.name, ix.keyPath, { unique: ix.unique, multiEntry: ix.multiEntry }); });
        });
      };
      r.onerror = function () { no(r.error); };
      r.onsuccess = function () {
        var h = r.result, names = db.stores.map(function (s) { return s.name; });
        if (!names.length) { h.close(); return ok(); }
        var t = h.transaction(names, 'readwrite');
        db.stores.forEach(function (s) {
          var st = t.objectStore(s.name);
          s.records.forEach(function (kv) { if (s.keyPath !== null) st.put(kv[1]); else st.put(kv[1], kv[0]); });
        });
        t.oncomplete = function () { h.close(); ok(); };
        t.onerror = function () { h.close(); no(t.error); };
      };
    });
  }

  (async function () {
    var got = [];
    for (var i = 0; i < from.length; i++) got.push(await ask(from[i]));
    // An address that took over an older save itself holds the newer one, so it goes before the others; then the largest.
    function rank(d) { return size(d) && d.local[DONE] ? 1 : 0; }
    var best = got.filter(Boolean).sort(function (a, b) { return rank(b) - rank(a) || size(b) - size(a); })[0];
    try {
      if (best && size(best)) {
        for (var k in best.local) if (k !== DONE) localStorage.setItem(k, best.local[k]);
        for (var j = 0; j < best.idb.length; j++) await putDb(best.idb[j]);
      }
      if ((best && size(best)) || got.every(Boolean)) localStorage.setItem(DONE, new Date().toISOString());
      else sessionStorage.setItem(DONE, 'retry next session');
    } catch (e) {
      sessionStorage.setItem(DONE, 'failed: ' + e);
    }
    location.reload();
  })();
})();
