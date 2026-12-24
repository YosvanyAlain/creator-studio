/* Simulator: runs a project in sandboxed iframes with a faithful webxdc stand-in for 1-4 people. */
'use strict';
(function () {
  const CS = globalThis.CS;
  const U = CS.util;
  const PEOPLE = [
    { name: 'Ana', addr: 'ana@sim.local', tint: 'violet' },
    { name: 'Beto', addr: 'beto@sim.local', tint: 'teal' },
    { name: 'Carla', addr: 'carla@sim.local', tint: 'orange' },
    { name: 'Dani', addr: 'dani@sim.local', tint: 'blue' }
  ];
  const MAX_UPDATE = 128000;
  const MAX_ASSET_INLINE = 2 * 1048576;
  /* Total inlined payload per frame, so a 24 MB project does not multiply into
     hundreds of MB of srcdoc across peers (A-17). */
  const MAX_INLINE_TOTAL = 10 * 1048576;
  /* No network out of the preview, like real webxdc (A-03). */
  const SIM_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
    'img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src \'none\'; ' +
    "form-action 'none'; base-uri 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; manifest-src 'none'";

  /* Code injected first into every simulated app. Plain ES5 so any app style works. */
  function runtime(cfg) {
    return '(' + function (CFG) {
      var TOK = CFG.tok;
      function up(msg) { msg.__sim = TOK; msg.peer = CFG.peer; try { parent.postMessage(msg, '*'); } catch (e) { /* closed */ } }
      function fmt(v) {
        try {
          if (typeof v === 'string') return v;
          if (v instanceof Error) return v.name + ': ' + v.message;
          if (typeof v === 'function') return 'function ' + (v.name || '') + '()';
          if (v && v.nodeType === 1) return '<' + v.tagName.toLowerCase() + (v.id ? '#' + v.id : '') + '>';
          var s = JSON.stringify(v);
          return s === undefined ? String(v) : s;
        } catch (e) { return String(v); }
      }
      function where(stack) {
        var m = /([\w./-]+\.(?:js|html)):(\d+):(\d+)/.exec(String(stack || ''));
        return m ? { file: m[1], line: +m[2], col: +m[3] } : null;
      }
      ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
        var orig = console[level] ? console[level].bind(console) : function () {};
        console[level] = function () {
          var parts = [];
          for (var i = 0; i < arguments.length; i++) parts.push(fmt(arguments[i]));
          var text = parts.join(' ');
          up({ type: 'console', level: level === 'debug' ? 'log' : level, text: text.length > 1200 ? text.slice(0, 1200) + '…' : text,
            at: level === 'error' ? where(new Error().stack.split('\n').slice(2).join('\n')) : null });
          orig.apply(null, arguments);
        };
      });
      window.addEventListener('error', function (e) {
        if (e.target && e.target !== window && e.target.tagName) {
          up({ type: 'console', level: 'error', code: 'missing-resource', text: (e.target.getAttribute('src') || e.target.getAttribute('href') || e.target.tagName) });
          return;
        }
        up({ type: 'console', level: 'error', code: 'runtime', text: String(e.message || 'Error'), at: where(e.error && e.error.stack) || (e.lineno ? { file: '', line: e.lineno, col: e.colno } : null) });
      }, true);
      window.addEventListener('unhandledrejection', function (e) {
        var r = e && e.reason;
        up({ type: 'console', level: 'error', code: 'promise', text: fmt(r), at: where(r && r.stack) });
      });

      /* Persistent localStorage per simulated person, with a realistic quota
         and a null-prototype store so keys like "__proto__" work (A-17). */
      function nullStore(from) {
        var o = Object.create(null);
        if (from) Object.keys(from).forEach(function (k) { o[k] = String(from[k]); });
        return o;
      }
      var QUOTA = 5 * 1024 * 1024;
      function quotaCheck(map, key, value) {
        var total = key.length + value.length;
        Object.keys(map).forEach(function (k) { if (k !== key) total += k.length + String(map[k]).length; });
        if (total > QUOTA) {
          var err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          err.code = 22;
          throw err;
        }
      }
      var store = nullStore(CFG.storage);
      var ls = {
        getItem: function (k) { k = String(k); return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { k = String(k); v = String(v); quotaCheck(store, k, v); store[k] = v; up({ type: 'storage', data: store }); },
        removeItem: function (k) { delete store[String(k)]; up({ type: 'storage', data: store }); },
        clear: function () { store = nullStore(null); up({ type: 'storage', data: store }); },
        key: function (i) { return Object.keys(store)[i] || null; }
      };
      Object.defineProperty(ls, 'length', { get: function () { return Object.keys(store).length; } });
      var mem = nullStore(null);
      var ss = {
        getItem: function (k) { k = String(k); return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
        setItem: function (k, v) { k = String(k); v = String(v); quotaCheck(mem, k, v); mem[k] = v; },
        removeItem: function (k) { delete mem[String(k)]; },
        clear: function () { mem = nullStore(null); }, key: function (i) { return Object.keys(mem)[i] || null; }
      };
      Object.defineProperty(ss, 'length', { get: function () { return Object.keys(mem).length; } });
      /* Same map fetch() uses: one serialized copy, not two (A-17). */
      window.__wcsAssets = CFG.files || {};
      try { Object.defineProperty(window, 'localStorage', { value: ls, configurable: true }); } catch (e) { /* locked */ }
      try { Object.defineProperty(window, 'sessionStorage', { value: ss, configurable: true }); } catch (e) { /* locked */ }

      /* Local files for fetch() and XHR-free loading. */
      var FILES = CFG.files;
      var realFetch = window.fetch;
      window.fetch = function (input, init) {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        if (/^(https?:|wss?:|\/\/)/i.test(url)) {
          up({ type: 'console', level: 'warn', code: 'network', text: url });
          return Promise.reject(new TypeError('Network access is not available in webxdc'));
        }
        var path = url.replace(/^\.\//, '').split('#')[0].split('?')[0];
        if (Object.prototype.hasOwnProperty.call(FILES, path)) return realFetch(FILES[path]);
        return Promise.resolve(new Response('Not found', { status: 404, statusText: 'Not Found' }));
      };
      /* Defence in depth behind the CSP: every network API is neutralized so an
         imported app cannot exfiltrate project files or storage (A-03). */
      function blocked(name) {
        return function () {
          up({ type: 'console', level: 'warn', code: 'network', text: name });
          throw new Error('Network access is not available in webxdc');
        };
      }
      window.WebSocket = blocked('WebSocket');
      window.XMLHttpRequest = blocked('XMLHttpRequest');
      window.EventSource = blocked('EventSource');
      window.Worker = blocked('Worker');
      window.SharedWorker = blocked('SharedWorker');
      if (window.RTCPeerConnection) window.RTCPeerConnection = blocked('RTCPeerConnection');
      if (window.webkitRTCPeerConnection) window.webkitRTCPeerConnection = blocked('RTCPeerConnection');
      try {
        Object.defineProperty(navigator, 'sendBeacon', {
          configurable: true,
          value: function (url) { up({ type: 'console', level: 'warn', code: 'network', text: String(url || 'sendBeacon') }); return false; }
        });
      } catch (e) { try { navigator.sendBeacon = function () { return false; }; } catch (e2) { /* locked */ } }
      try { Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: undefined }); } catch (e) { /* locked */ }

      var listener = null;
      var pendingAll = {};
      var pendingSeq = 0;
      var rtListener = null;
      var rtOpen = false;
      window.webxdc = {
        selfAddr: CFG.addr,
        selfName: CFG.name,
        sendUpdateInterval: 10000,
        sendUpdateMaxSize: CFG.max,
        sendUpdate: function (update, descr) {
          if (!update || typeof update !== 'object' || !('payload' in update)) {
            up({ type: 'console', level: 'error', code: 'no-payload', text: 'webxdc.sendUpdate()' });
            return;
          }
          var json;
          try { json = JSON.stringify(update); } catch (e) { json = undefined; }
          if (json === undefined) { up({ type: 'console', level: 'error', code: 'not-json', text: 'webxdc.sendUpdate()' }); return; }
          if (json.length > CFG.max) { up({ type: 'console', level: 'error', code: 'too-big', text: String(json.length) }); return; }
          up({ type: 'send', update: JSON.parse(json), descr: descr == null ? '' : String(descr), size: json.length });
        },
        setUpdateListener: function (cb, serial) {
          listener = cb;
          up({ type: 'listen', since: serial || 0 });
          return new Promise(function (resolve) { window.__simListenResolve = resolve; });
        },
        getAllUpdates: function () {
          return new Promise(function (resolve) {
            var req = ++pendingSeq;
            pendingAll[req] = resolve;
            up({ type: 'get-all', req: req });
            setTimeout(function () { if (pendingAll[req]) { delete pendingAll[req]; resolve([]); } }, 3000);
          });
        },
        sendToChat: function (message) {
          var info = { text: message && message.text ? String(message.text) : '' };
          var file = message && message.file;
          if (file) {
            info.name = file.name || '';
            var finish = function (b64, size) { info.base64 = b64; info.size = size; up({ type: 'chat', message: info }); };
            if (file.blob && file.blob.arrayBuffer) {
              file.blob.arrayBuffer().then(function (buf) {
                var bytes = new Uint8Array(buf), bin = '';
                for (var i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
                finish(btoa(bin), bytes.length);
              });
            } else if (file.base64 != null) finish(String(file.base64), Math.floor(String(file.base64).length * 3 / 4));
            else if (file.plainText != null) finish(btoa(unescape(encodeURIComponent(file.plainText))), file.plainText.length);
            else up({ type: 'chat', message: info });
          } else up({ type: 'chat', message: info });
          return Promise.resolve();
        },
        importFiles: function (filter) {
          return new Promise(function (resolve) {
            var input = document.createElement('input');
            input.type = 'file';
            input.multiple = !!(filter && filter.multiple);
            var ext = (filter && filter.extensions) || [];
            var mime = (filter && filter.mimeTypes) || [];
            input.accept = ext.concat(mime).join(',');
            input.style.display = 'none';
            var done = false;
            var finish = function (files) { if (!done) { done = true; resolve(files); input.remove(); } };
            input.onchange = function () { finish(Array.prototype.slice.call(input.files || [])); };
            input.addEventListener('cancel', function () { finish([]); });
            document.body.appendChild(input);
            input.click();
          });
        },
        joinRealtimeChannel: function () {
          rtOpen = true;
          up({ type: 'rt-join' });
          return {
            setListener: function (cb) { rtListener = cb; },
            send: function (data) {
              if (!rtOpen || !data || typeof data.length !== 'number') return;
              if (data.length > 128000) { up({ type: 'console', level: 'error', code: 'rt-too-big', text: String(data.length) }); return; }
              up({ type: 'rt', data: Array.prototype.slice.call(data) });
            },
            leave: function () { rtOpen = false; rtListener = null; up({ type: 'rt-leave' }); }
          };
        }
      };

      window.addEventListener('message', function (ev) {
        var d = ev.data;
        if (!d || d.__sim !== TOK) return;
        if (d.type === 'deliver') {
          for (var i = 0; i < d.updates.length; i++) {
            if (!listener) break;
            try { listener(d.updates[i]); } catch (err) { up({ type: 'console', level: 'error', code: 'listener', text: fmt(err), at: where(err && err.stack) }); }
          }
          if (d.initial && window.__simListenResolve) { window.__simListenResolve(); window.__simListenResolve = null; }
        } else if (d.type === 'all-updates') {
          var resolveAll = pendingAll[d.req];
          if (resolveAll) { delete pendingAll[d.req]; resolveAll(d.updates || []); }
        } else if (d.type === 'rt-deliver' && rtOpen && rtListener) {
          try { rtListener(new Uint8Array(d.data)); } catch (err) { up({ type: 'console', level: 'error', code: 'listener', text: fmt(err) }); }
        }
      });

      document.addEventListener('click', function (ev) {
        var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
        if (!a) return;
        var href = a.getAttribute('href') || '';
        if (/^(https?:|mailto:|tel:)/i.test(href)) { ev.preventDefault(); up({ type: 'console', level: 'warn', code: 'external-link', text: href }); }
        else if (href && href.charAt(0) !== '#' && /\.html?($|[?#])/i.test(href)) { ev.preventDefault(); up({ type: 'navigate', href: href.split('#')[0].split('?')[0] }); }
      }, true);
      up({ type: 'ready' });
    }.toString() + ')(' + JSON.stringify(cfg).replace(/</g, '\\u003c') + ');';
  }

  /* ---------- Document assembly ---------- */
  function resolve(base, ref) {
    if (/^(data:|https?:|blob:|#|\/\/)/i.test(ref)) return null;
    const parts = (base ? base.split('/') : []).concat(ref.split('#')[0].split('?')[0].split('/'));
    const out = [];
    for (const part of parts) {
      if (!part || part === '.') continue;
      if (part === '..') out.pop(); else out.push(part);
    }
    return out.join('/');
  }

  function assetUrls(p) {
    const map = {};
    let total = 0;
    for (const [path, f] of Object.entries(p.files)) {
      let url = null;
      if (f.kind === 'data') { if ((f.size || 0) <= MAX_ASSET_INLINE) url = f.dataUrl; }
      else url = 'data:' + U.mimeOf(path) + ';charset=utf-8,' + encodeURIComponent(f.content);
      if (url && total + url.length <= MAX_INLINE_TOTAL) { map[path] = url; total += url.length; }
    }
    return map;
  }

  function cssWithAssets(css, base, p) {
    return String(css).replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, ref) => {
      if (/^(https?:|\/\/)/i.test(ref.trim())) return 'url("data:,")';
      const path = resolve(base, ref);
      const f = path && p.files[path];
      return f && f.kind === 'data' ? 'url("' + f.dataUrl + '")' : m;
    }).replace(/@import\s+(?:url\()?["']?(?:https?:)?\/\/[^;"')]+["']?\)?\s*;/gi, '');
  }

  const inlineJs = (code, name) => String(code).replace(/<\/script/gi, '<\\/script') + '\n//# sourceURL=' + name;

  function buildDocument(p, entry, cfg) {
    const f = p.files[entry];
    if (!f || f.kind !== 'text') throw Object.assign(new Error('no entry'), { code: 'no-entry' });
    const doc = new DOMParser().parseFromString(f.content, 'text/html');
    const base = U.dirname(entry);
    const missing = [];
    const deferred = [];
    doc.querySelectorAll('script[src]').forEach((s) => {
      const src = s.getAttribute('src') || '';
      const path = resolve(base, src);
      if (path === 'webxdc.js') { s.remove(); return; }
      /* A modern webview skips nomodule scripts; the sim must too. */
      if (s.hasAttribute('nomodule')) { s.remove(); return; }
      const file = path && p.files[path];
      const inline = doc.createElement('script');
      if (s.hasAttribute('type')) inline.setAttribute('type', s.getAttribute('type'));
      if (file && file.kind === 'text') inline.textContent = inlineJs(file.content, path);
      else { missing.push(src); inline.textContent = 'console.error(' + JSON.stringify('missing:' + src) + ');'; }
      /* Inline scripts ignore defer, so deferred ones move to the end of body
         to keep their run-after-parse semantics and order (A-16). */
      if (s.hasAttribute('defer') && !s.hasAttribute('async')) { deferred.push(inline); s.remove(); }
      else s.replaceWith(inline);
    });
    if (deferred.length && doc.body) deferred.forEach((s) => doc.body.appendChild(s));
    doc.querySelectorAll('script:not([src])').forEach((s, i) => {
      if (!/sourceURL=/.test(s.textContent)) s.textContent = inlineJs(s.textContent, entry.replace(/\.html?$/, '') + '.inline' + (i + 1) + '.js');
    });
    doc.querySelectorAll('link[rel~="stylesheet"][href]').forEach((l) => {
      const href = l.getAttribute('href') || '';
      const path = resolve(base, href);
      const file = path && p.files[path];
      const style = doc.createElement('style');
      if (file && file.kind === 'text') style.textContent = cssWithAssets(file.content, U.dirname(path), p);
      else if (path) missing.push(href);
      l.replaceWith(style);
    });
    doc.querySelectorAll('style').forEach((s) => { s.textContent = cssWithAssets(s.textContent, base, p); });
    doc.querySelectorAll('[style]').forEach((el) => el.setAttribute('style', cssWithAssets(el.getAttribute('style'), base, p)));
    doc.querySelectorAll('img[src], audio[src], video[src], source[src], track[src], input[type="image"][src], link[rel~="icon"][href]').forEach((el) => {
      const attr = el.hasAttribute('src') ? 'src' : 'href';
      const ref = el.getAttribute(attr) || '';
      /* External resources never load in the preview (A-03); data:/blob: stay. */
      if (/^(https?:|\/\/)/i.test(ref.trim())) { el.removeAttribute(attr); el.removeAttribute('srcset'); return; }
      const path = resolve(base, ref);
      if (!path) return;
      const file = p.files[path];
      if (file && file.kind === 'data') el.setAttribute(attr, file.dataUrl);
      else if (file && file.kind === 'text') el.setAttribute(attr, 'data:' + U.mimeOf(path) + ';charset=utf-8,' + encodeURIComponent(file.content));
      else if (!file) missing.push(ref);
    });
    doc.querySelectorAll('[srcset]').forEach((el) => {
      if (/(^|,)\s*(https?:|\/\/)/i.test(el.getAttribute('srcset') || '')) el.removeAttribute('srcset');
    });
    /* Nested browsing contexts, plugins, refresh and base hijacking are removed
       outright; the CSP below is the second line (A-03). */
    doc.querySelectorAll('iframe, object, embed, frame, frameset, base, meta[http-equiv="refresh" i], meta[http-equiv="Content-Security-Policy" i]').forEach((el) => el.remove());
    doc.querySelectorAll('form[action]').forEach((el) => el.removeAttribute('action'));
    doc.querySelectorAll('a[ping], area[ping]').forEach((el) => el.removeAttribute('ping'));
    const head = doc.head || doc.documentElement;
    if (!doc.querySelector('meta[name="viewport"]')) {
      const meta = doc.createElement('meta');
      meta.setAttribute('name', 'viewport');
      meta.setAttribute('content', 'width=device-width, initial-scale=1');
      head.insertBefore(meta, head.firstChild);
    }
    const boot = doc.createElement('script');
    boot.textContent = runtime(Object.assign({ files: assetUrls(p), max: MAX_UPDATE }, cfg));
    head.insertBefore(boot, head.firstChild);
    /* CSP must be the very first thing in head to govern everything after it. */
    const csp = doc.createElement('meta');
    csp.setAttribute('http-equiv', 'Content-Security-Policy');
    csp.setAttribute('content', SIM_CSP);
    head.insertBefore(csp, head.firstChild);
    return { html: '<!DOCTYPE html>\n' + doc.documentElement.outerHTML, missing };
  }

  function entryOf(p, preferred) {
    if (preferred && p.files[preferred]) return preferred;
    if (p.files['index.html']) return 'index.html';
    return Object.keys(p.files).find((x) => /\.html?$/i.test(x)) || null;
  }

  /* ---------- Session ---------- */
  function create(options) {
    const o = Object.assign({ peers: 1, latency: 0, drop: 0, entry: null }, options);
    const project = o.project;
    /* One token per peer: a frame can read its own token from its document, so a
       shared token would let it impersonate the others (A-08). */
    const tokens = PEOPLE.map(() => 'sim' + U.uid());
    let peers = U.clamp(o.peers, 1, 4);
    let entry = entryOf(project, o.entry);
    const entries = PEOPLE.map(() => entry);
    let frames = [];
    let serial = 0;
    const updates = [];
    const storage = PEOPLE.map(() => ({}));
    const listening = new Set();
    const handlers = new Set();
    let rtMembers = new Set();
    let latency = o.latency;
    let drop = o.drop;
    let host = null;

    const emit = (event) => handlers.forEach((fn) => { try { fn(event); } catch (error) { console.error(error); } });
    const frameOf = (peer) => frames[peer - 1];
    const post = (peer, msg) => { const f = frameOf(peer); if (f && f.contentWindow) f.contentWindow.postMessage(Object.assign({ __sim: tokens[peer - 1] }, msg), '*'); };
    const later = (fn) => (latency > 0 ? setTimeout(fn, latency) : fn());
    const lost = () => drop > 0 && Math.random() < drop;

    function onMessage(ev) {
      const d = ev.data;
      if (!d || typeof d !== 'object') return;
      const peer = d.peer;
      /* Peer in range, its own token, and the message really coming from that
         peer's frame — all three before processing anything (A-08). */
      if (!Number.isInteger(peer) || peer < 1 || peer > peers) return;
      if (d.__sim !== tokens[peer - 1]) return;
      const frame = frameOf(peer);
      if (!frame || ev.source !== frame.contentWindow) return;
      if (d.type === 'send') {
        serial += 1;
        const u = Object.assign({}, d.update, { serial, max_serial: serial });
        updates.push({ u, from: peer, at: Date.now(), size: d.size, descr: d.descr });
        if (updates.length > 1000) updates.shift();
        emit({ type: 'update', peer, update: u, size: d.size, descr: d.descr });
        for (let target = 1; target <= peers; target++) {
          if (!listening.has(target)) continue;
          if (target !== peer && lost()) { emit({ type: 'dropped', peer: target, serial }); continue; }
          later(() => post(target, { type: 'deliver', updates: [u] }));
        }
      } else if (d.type === 'listen') {
        listening.add(peer);
        const backlog = updates.map((x) => x.u).filter((u) => u.serial > (d.since || 0)).map((u) => Object.assign({}, u, { max_serial: serial }));
        post(peer, { type: 'deliver', updates: backlog, initial: true });
      } else if (d.type === 'storage') {
        storage[peer - 1] = d.data || {};
        emit({ type: 'storage', peer });
      } else if (d.type === 'rt-join') { rtMembers.add(peer); emit({ type: 'rt', peer, joined: true });
      } else if (d.type === 'rt-leave') { rtMembers.delete(peer); emit({ type: 'rt', peer, joined: false });
      } else if (d.type === 'rt') {
        for (const target of rtMembers) if (target !== peer && !lost()) later(() => post(target, { type: 'rt-deliver', data: d.data }));
        emit({ type: 'rt-data', peer, size: d.data.length });
      } else if (d.type === 'get-all') {
        post(peer, { type: 'all-updates', req: d.req, updates: updates.map((x) => Object.assign({}, x.u, { max_serial: serial })) });
      } else if (d.type === 'navigate') {
        const path = resolve(U.dirname(entries[peer - 1] || entry), d.href);
        if (path && project.files[path]) {
          /* Only the navigating peer changes page; the others keep their state. */
          entries[peer - 1] = path;
          listening.delete(peer);
          rtMembers.delete(peer);
          try {
            const old = frameOf(peer);
            const next = frameFor(peer);
            frames[peer - 1] = next;
            if (old && old.parentNode) old.replaceWith(next);
          } catch (error) { emit({ type: 'console', peer, level: 'error', code: 'build', text: String(error && error.message || error) }); }
          emit({ type: 'navigate', peer, entry: path });
        } else emit({ type: 'console', peer, level: 'error', code: 'missing-page', text: d.href });
      } else {
        emit(Object.assign({}, d));
      }
    }

    function frameFor(peer) {
      const person = PEOPLE[peer - 1];
      const built = buildDocument(project, entries[peer - 1] || entry, { tok: tokens[peer - 1], peer, name: peers > 1 ? person.name : CS.t('sim_you'), addr: person.addr, storage: storage[peer - 1] });
      if (built.missing.length) emit({ type: 'missing', peer, files: built.missing });
      const frame = CS.h('iframe', { class: 'sim-frame', title: person.name, sandbox: 'allow-scripts allow-forms allow-modals allow-pointer-lock', allow: 'autoplay; fullscreen' });
      frame.srcdoc = built.html;
      return frame;
    }

    function reload() {
      if (!host) return;
      listening.clear();
      rtMembers = new Set();
      if (!entry) { emit({ type: 'no-entry' }); frames = []; CS.mount(host, null); return; }
      try {
        frames = [];
        for (let peer = 1; peer <= peers; peer++) {
          const frame = frameFor(peer);
          frames.push(frame);
        }
        emit({ type: 'reload', frames: frames.slice(), peers, entry });
      } catch (error) {
        emit({ type: 'console', peer: 1, level: 'error', code: 'build', text: String(error && error.message || error) });
      }
    }

    window.addEventListener('message', onMessage);
    return {
      PEOPLE,
      get peers() { return peers; },
      get entry() { return entry; },
      get frames() { return frames; },
      get updates() { return updates; },
      get serial() { return serial; },
      storage: (peer) => storage[peer - 1],
      on(fn) { handlers.add(fn); return () => handlers.delete(fn); },
      attach(el) { host = el; reload(); },
      reload,
      setPeers(n) { peers = U.clamp(n, 1, 4); reload(); },
      setEntry(path) { entry = entryOf(project, path); for (let i = 0; i < entries.length; i++) entries[i] = entry; reload(); },
      setNetwork(opts) { if (opts.latency != null) latency = opts.latency; if (opts.drop != null) drop = opts.drop; },
      resetData() { updates.length = 0; serial = 0; for (let i = 0; i < storage.length; i++) storage[i] = {}; reload(); },
      destroy() { window.removeEventListener('message', onMessage); handlers.clear(); frames = []; host = null; }
    };
  }

  CS.sim = { create, buildDocument, entryOf, PEOPLE, resolve };
})();
