/* Look-up views: reference (webxdc, HTML, CSS, JavaScript, blocks), glossary and troubleshooting.
   Reference extras: persistent favorites/recents (wcs3_ref), ranked search with highlighting,
   copy actions, a sandboxed "try it" preview and cross-links to lessons and the glossary. */
'use strict';
(function () {
  const CS = globalThis.CS;
  const { h, ui, router } = CS;
  const t = (...a) => CS.t(...a);
  const L = (v) => CS.learn.L(v);
  const fold = (s) => CS.learn.fold(s);

  const CATS = [
    { id: 'webxdc', icon: 'xdc', tint: 'indigo' },
    { id: 'html', icon: 'fileHtml', tint: 'orange' },
    { id: 'css', icon: 'fileCss', tint: 'blue' },
    { id: 'js', icon: 'fileJs', tint: 'amber' },
    { id: 'blocks', icon: 'blocks', tint: 'violet' }
  ];
  const PAGE = 60;
  const RECENT_CAP = 12;
  const FAV_CAP = 200;
  const sample = (s) => (s ? s.replace(/\$\{([^}]*)\}/g, '$1') : '');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /* ---------- Persistent state: favorites, recents, last category ----------
     Ids: "d:<lang>:<kind>:<name>" for dictionary entries, "b:<type>" for blocks.
     Anything unexpected in storage is dropped instead of breaking the view. */
  const KEY = 'wcs3_ref';
  const cleanIds = (v, cap) => {
    if (!Array.isArray(v)) return [];
    const out = [];
    for (const x of v) {
      if (typeof x === 'string' && /^(d:[^:]+:[^:]+:.+|b:.+)$/.test(x) && !out.includes(x)) out.push(x);
      if (out.length >= cap) break;
    }
    return out;
  };
  function normalizeState(raw) {
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return {
      v: 1,
      fav: cleanIds(o.fav, FAV_CAP),
      recent: cleanIds(o.recent, RECENT_CAP),
      cat: CATS.some((c) => c.id === o.cat) ? o.cat : null,
      bcat: typeof o.bcat === 'string' && o.bcat ? o.bcat : null
    };
  }
  let state = (() => {
    try { return normalizeState(JSON.parse(localStorage.getItem(KEY) || 'null')); }
    catch (error) { return normalizeState(null); }
  })();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (error) { /* storage full/blocked: keep in memory */ }
  }
  const dictId = (e) => 'd:' + e.lang + ':' + e.k + ':' + e.n;
  const blockId = (b) => 'b:' + b.type;
  const isFav = (id) => state.fav.includes(id);
  function toggleFav(id) {
    const on = !isFav(id);
    state.fav = on ? [id].concat(state.fav).slice(0, FAV_CAP) : state.fav.filter((x) => x !== id);
    save();
    return on;
  }
  function touchRecent(id) {
    state.recent = [id].concat(state.recent.filter((x) => x !== id)).slice(0, RECENT_CAP);
    save();
  }
  function clearRecent() { state.recent = []; save(); }

  /* ---------- Entries ---------- */
  function dictEntries(cat) {
    const all = CS.dict ? CS.dict.all() : [];
    if (cat === 'webxdc') return all.filter((e) => e.k === 'webxdc');
    return all.filter((e) => e.lang === cat && e.k !== 'webxdc');
  }

  function blockEntries() {
    const B = CS.blocks;
    if (!B) return [];
    return Object.keys(B.DEFS).map((type) => {
      const d = B.DEFS[type];
      const m = B.meta(type, CS.i18n.lang) || {};
      return { type, cat: d.cat, n: m.name || type, d: m.desc || '', params: d.params || [] };
    });
  }
  const blockCat = (id) => (CS.blocks ? CS.blocks.CATS.find((c) => c.id === id) : null);

  /* One row shape for every list (category, favorites, recents, search). */
  function dictItem(e) {
    return { id: dictId(e), kind: 'dict', e, name: e.n, desc: CS.dict.text(e), meta: t('kind_' + e.k) };
  }
  function blockItem(b) {
    const c = blockCat(b.cat);
    return { id: blockId(b), kind: 'block', b, name: b.n, desc: b.d, icon: c ? c.icon : 'blocks', tint: 'violet', meta: t('rf_kind_block') };
  }
  function resolveId(id) {
    if (id.startsWith('b:')) {
      const b = blockEntries().find((x) => x.type === id.slice(2));
      return b ? blockItem(b) : null;
    }
    const parts = id.split(':');
    const name = parts.slice(3).join(':');
    const e = CS.dict ? CS.dict.all().find((x) => x.lang === parts[1] && x.k === parts[2] && x.n === name) : null;
    return e ? dictItem(e) : null;
  }
  const resolveIds = (ids) => ids.map(resolveId).filter(Boolean);

  /* ---------- Ranked search + highlighting ---------- */
  /* exact > prefix > name contains > description contains; shorter names win ties. */
  function rankScore(name, body, q) {
    if (!q) return 0;
    const n = fold(name);
    return n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : body && fold(body).includes(q) ? 3 : -1;
  }
  function ranked(items, q) {
    if (!q) return items.slice();
    return items.map((x) => [rankScore(x.name, x.desc, q), x]).filter((x) => x[0] >= 0)
      .sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length || a[1].name.localeCompare(b[1].name, CS.i18n.lang))
      .map((x) => x[1]);
  }
  /* Splits text into [chunk, isMatch] pairs, accent-insensitive. Chunks stay plain
     strings and are rendered as text nodes, so nothing can inject markup. */
  function highlightParts(text, query) {
    const src = String(text == null ? '' : text);
    const q = fold(String(query || '').trim());
    if (!q || !src) return [[src, false]];
    let folded = '';
    const map = []; /* folded index -> original index */
    for (let i = 0; i < src.length; i++) {
      const f = fold(src[i]);
      for (const ch of f) { folded += ch; map.push(i); }
    }
    const parts = [];
    let at = 0;
    let pos = folded.indexOf(q);
    if (pos < 0) return [[src, false]];
    while (pos >= 0) {
      const start = map[pos];
      const end = map[pos + q.length - 1] + 1;
      if (start > at) parts.push([src.slice(at, start), false]);
      parts.push([src.slice(start, end), true]);
      at = end;
      pos = folded.indexOf(q, pos + q.length);
    }
    if (at < src.length) parts.push([src.slice(at), false]);
    return parts;
  }
  function highlight(text, query) {
    const parts = highlightParts(text, query);
    if (parts.length === 1 && !parts[0][1]) return parts[0][0];
    return parts.map(([chunk, hit]) => (hit ? h('mark', { class: 'ref-mark' }, chunk) : chunk));
  }

  /* ---------- Cross-links: lessons and glossary ---------- */
  const STOP = new Set('the and for with una uno los las del que con por para como este esta esto al el la de en un es se su tu'.split(' '));
  function relatedRows(terms, close) {
    const hits = new Map(); /* lesson id -> [score, lesson] */
    terms.filter(Boolean).forEach((term, ti) => {
      CS.learn.searchLessons(term).forEach((l, i) => {
        const score = ti * 10 + i;
        if (!hits.has(l.id) || hits.get(l.id)[0] > score) hits.set(l.id, [score, l]);
      });
    });
    return [...hits.values()].sort((a, b) => a[0] - b[0]).slice(0, 2).map(([, l]) =>
      ui.row({ icon: 'learn', tint: 'green', title: L(l.title), sub: L(CS.learn.trackOf(l).title),
        onClick: () => { close(); router.go('lesson', { id: l.id }); } }));
  }
  const wordsOf = (name) => fold(name).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w));

  const GLOSS_ALIAS = {
    sendupdate: 'update', setupdatelistener: 'listener', joinrealtimechannel: 'realtime',
    addeventlistener: 'event', display: 'flex', 'var(--': 'variable'
  };
  const termBase = (g) => fold(L(g.term)).replace(/\s*\(.*\)\s*$/, '').trim();
  function glossaryFor(name) {
    const terms = CS.learn.glossary();
    const key = fold(String(name || '').replace(/^webxdc\./, '').replace(/\(\)$/, '')).trim();
    if (!key) return null;
    if (GLOSS_ALIAS[key]) return terms.find((g) => g.id === GLOSS_ALIAS[key]) || null;
    return terms.find((g) => g.id === key || termBase(g) === key || fold(L(g.term)) === key) || null;
  }
  /* Blocks have phrase names: match a glossary term used as a whole word in the name. */
  function glossaryForBlock(b) {
    const exact = glossaryFor(b.n);
    if (exact) return exact;
    const words = new Set(wordsOf(b.n));
    const found = CS.learn.glossary()
      .map((g) => [termBase(g), g]).filter(([base]) => base.length >= 4 && words.has(base))
      .sort((a, b) => b[0].length - a[0].length);
    return found.length ? found[0][1] : null;
  }
  function glossaryChip(g, close) {
    if (!g) return null;
    return h('div', { class: 'ref-cross' },
      ui.chip(t('rf_glossary', { term: L(g.term) }), { icon: 'list', class: 'ref-cross-chip',
        onClick: () => { close(); router.go('glossary', { term: g.id }); } }));
  }
  /* Glossary -> reference: the dictionary entry behind a term, when there is one. */
  const REF_ALIAS = { update: 'sendUpdate', listener: 'setUpdateListener', realtime: 'joinRealtimeChannel', flex: 'display', event: 'addEventListener' };
  function dictForGlossary(g) {
    if (!CS.dict) return null;
    for (const cand of [REF_ALIAS[g.id], g.id, termBase(g)]) {
      if (!cand) continue;
      const e = CS.dict.lookup(cand);
      if (e && e.k !== 'snippet') return e;
    }
    return null;
  }

  /* ---------- Copy with fallback + visual confirmation ---------- */
  async function copyText(text, btn) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
      else {
        const area = h('textarea', { style: { position: 'fixed', opacity: '0' } });
        area.value = text;
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      CS.haptic && CS.haptic();
      ui.toast(t('copied'), 'ok');
      if (btn) {
        const label = btn.querySelector('.btn-label');
        const before = label ? label.textContent : '';
        if (label) label.textContent = t('copied');
        btn.classList.add('ref-copied');
        setTimeout(() => { if (label) label.textContent = before; btn.classList.remove('ref-copied'); }, 1600);
      }
      return true;
    } catch (error) {
      ui.toast(t('copy_failed'), 'error');
      return false;
    }
  }

  /* ---------- "Try it": sandboxed preview, no network, no parent access ---------- */
  const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
  const PREVIEW_CSS = 'body{margin:0;box-sizing:border-box;padding:16px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f5fb;color:#1d1f33;font-size:16px;line-height:1.45}' +
    'button{font:inherit;font-weight:700;border:0;border-radius:12px;padding:11px 18px;background:#5146e0;color:#fff;cursor:pointer}' +
    'input,textarea,select{font:inherit;padding:10px 12px;border:1px solid #cfd2e3;border-radius:12px;max-width:100%;box-sizing:border-box}' +
    'img{max-width:100%}canvas{max-width:100%;background:#fff;border:1px dashed #b9bde0;border-radius:12px}' +
    '.demo{border:1px dashed #b9bde0;border-radius:14px;padding:16px;background:#fff}.demo>*{margin:4px}' +
    '#out{white-space:pre-wrap;word-break:break-word;background:#141729;color:#e8eaf5;border-radius:12px;padding:12px;font:13px ui-monospace,Menlo,Consolas,monospace;min-height:20px;margin-top:14px}';
  /* Drop anything that could reach the network or navigate away; CSP is the second lock. */
  function cleanHtml(code) {
    return code
      .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script\s*>/gi, '')
      .replace(/<link\b[^>]*>/gi, '')
      .replace(/<(iframe|object|embed|base)\b[^>]*>/gi, '')
      .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, '')
      .replace(/\s(src|href|action|formaction|poster|background)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }
  function canTry(e) {
    if (!e || !e.s || e.k === 'webxdc') return false;
    const code = sample(e.s);
    if (/\bwebxdc\s*\./.test(code)) return false;
    if (e.lang === 'html') return /<[a-z]/i.test(cleanHtml(code));
    return e.lang === 'css' || e.lang === 'js';
  }
  function previewDoc(e, texts) {
    if (!canTry(e)) return null;
    const tx = Object.assign({ demo: 'Sample text', tap: 'Tap me', out: 'Output', none: 'No output yet.' }, texts || {});
    const code = sample(e.s);
    const head = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta http-equiv="Content-Security-Policy" content="' + CSP + '">';
    let body = '';
    if (e.lang === 'html') {
      body = /<!doctype|<html[\s>]/i.test(code)
        ? cleanHtml(code.replace(/<!doctype[^>]*>/i, '').replace(/<\/?(html|head|body)\b[^>]*>/gi, '')
            .replace(/<title>[\s\S]*?<\/title\s*>/gi, '').replace(/<meta\b[^>]*>/gi, ''))
        : cleanHtml(code);
    } else if (e.lang === 'css') {
      const css = code.replace(/<\/style/gi, '<\\/style');
      const demo = '<div class="demo tarjeta caja box"><h2>' + esc(tx.demo) + '</h2><p>' + esc(tx.demo) + '</p>' +
        '<button type="button">' + esc(tx.tap) + '</button><span>1</span><span>2</span><span>3</span></div>';
      body = '<style>' + (css.includes('{') ? css : '.demo{' + css + '}') + '</style>' + demo;
    } else {
      const js = code.replace(/<\/script/gi, '<\\/script');
      const trimmed = js.trim();
      const isExpr = !trimmed.includes('\n') && !trimmed.includes(';') &&
        !/^(let|const|var|function|if|else|for|while|do|try|class|return|switch|throw)\b/.test(trimmed) && !trimmed.endsWith('{');
      const run = isExpr ? '__show((' + trimmed + '));' : js;
      body = '<div class="demo clase"><h2 id="titulo">' + esc(tx.demo) + '</h2><p id="texto">' + esc(tx.demo) + '</p>' +
        '<button type="button" id="boton">' + esc(tx.tap) + '</button> <button type="button" id="button">' + esc(tx.tap) + '</button>' +
        '<p><input id="campo" value="' + esc(tx.demo) + '"> <input id="field" value="' + esc(tx.demo) + '"></p>' +
        '<ul id="lista"><li>1</li><li>2</li></ul><div id="caja"></div><div id="id"></div>' +
        '<canvas id="lienzo" width="220" height="110"></canvas></div>' +
        '<div id="out" aria-live="polite">' + esc(tx.out) + ': ' + esc(tx.none) + '</div>' +
        '<script>(function(){var out=document.getElementById("out"),lines=[];' +
        'function fmt(v){if(v&&v.nodeType===1)return "<"+v.tagName.toLowerCase()+">";' +
        'if(typeof v==="object"&&v!==null){try{return JSON.stringify(v)}catch(e){return String(v)}}return String(v)}' +
        'function show(){out.textContent=lines.join("\\n")}' +
        'function push(){lines.push([].map.call(arguments,fmt).join(" "));show()}' +
        'window.__show=function(){if(arguments.length===1&&arguments[0]===undefined)return;push.apply(null,arguments)};' +
        '["log","info","warn","error"].forEach(function(k){console[k]=function(){push.apply(null,arguments)}});' +
        'window.alert=function(m){window.__show(String(m))};' +
        'window.addEventListener("error",function(ev){lines.push("Error: "+ev.message);show()});' +
        'try{var mem={};Object.defineProperty(window,"localStorage",{value:{getItem:function(k){return k in mem?mem[k]:null},' +
        'setItem:function(k,v){mem[k]=String(v)},removeItem:function(k){delete mem[k]}}})}catch(e){}' +
        'var el=document.getElementById("boton"),lista=[1,2,3],datos={puntos:0},data=datos,valor=1,value=1,' +
        'mensaje="' + esc(tx.demo).replace(/"/g, '') + '",message=mensaje,texto=mensaje,condicion=true,condition=true,' +
        'classList=document.body.classList,getContext=function(kind){return document.getElementById("lienzo").getContext(kind)},' +
        'forEach=function(fn){[1,2,3].forEach(fn)};' +
        '(function(){try{\n' + run + '\n}catch(e){lines.push("Error: "+(e&&e.message||e));show()}})();})();<\/script>';
    }
    return '<!DOCTYPE html><html lang="' + esc(CS.i18n.lang || 'en') + '"><head>' + head +
      '<style>' + PREVIEW_CSS + '</style></head><body>' + body + '</body></html>';
  }
  function openTry(e) {
    const frame = h('iframe', { class: 'ref-frame', title: t('rf_try_title'), sandbox: 'allow-scripts', loading: 'lazy' });
    frame.srcdoc = previewDoc(e, { demo: t('rf_try_demo'), tap: t('rf_try_tap'), out: t('rf_try_out'), none: t('rf_try_none') });
    ui.sheet({
      title: t('rf_try_title'), subtitle: e.n, size: 'tall', class: 'ref-sheet',
      body: h('div', { class: 'ref-preview' }, frame, h('p', { class: 'ref-try-note' }, CS.icon('eye'), h('span', {}, t('rf_try_note'))))
    });
  }

  /* ---------- Detail sheets ---------- */
  function favButton(id, onChange) {
    const btn = ui.button({
      label: isFav(id) ? t('rf_fav_remove') : t('rf_fav_add'), icon: 'star', variant: 'soft',
      class: ['ref-act', 'ref-fav', isFav(id) && 'ref-fav-on'],
      onClick: () => {
        const on = toggleFav(id);
        btn.classList.toggle('ref-fav-on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.querySelector('.btn-label').textContent = on ? t('rf_fav_remove') : t('rf_fav_add');
        ui.toast(on ? t('rf_fav_added') : t('rf_fav_removed'), 'ok');
        if (onChange) onChange();
      }
    });
    btn.setAttribute('aria-pressed', isFav(id) ? 'true' : 'false');
    return btn;
  }
  function copyButton(label, text) {
    let btn;
    btn = ui.button({ label, icon: 'copy', variant: 'soft', class: 'ref-act', onClick: () => copyText(text, btn) });
    return btn;
  }

  function openDict(e, onChange) {
    touchRecent(dictId(e));
    let handle = null;
    const close = () => handle && handle.close();
    const rel = relatedRows([e.n], close);
    const actions = [favButton(dictId(e), onChange), copyButton(t('rf_copy_name'), e.n)];
    if (e.s) actions.push(copyButton(t('rf_copy_example'), sample(e.s)));
    if (canTry(e)) actions.push(ui.button({ label: t('rf_try'), icon: 'play', variant: 'primary', class: 'ref-act', onClick: () => openTry(e) }));
    handle = ui.sheet({
      title: e.n, subtitle: t('kind_' + e.k), class: 'ref-sheet', onClose: onChange || null,
      body: h('div', { class: 'ref-detail' },
        h('div', { class: 'ref-actions' }, actions),
        h('p', { class: 'ref-text' }, CS.dict.text(e)),
        e.s ? h('div', {}, h('div', { class: 'field-label' }, t('ed_example')), CS.learnUi.codeView(sample(e.s))) : null,
        glossaryChip(glossaryFor(e.n), close),
        rel.length ? h('div', {}, h('div', { class: 'field-label' }, t('rf_related')), ui.list(...rel)) : null)
    });
    return handle;
  }

  function openBlock(b, onChange) {
    touchRecent(blockId(b));
    const c = blockCat(b.cat);
    let handle = null;
    const close = () => handle && handle.close();
    const rel = relatedRows([b.n].concat(wordsOf(b.n)), close);
    handle = ui.sheet({
      title: b.n, subtitle: c ? L(c) : '', class: 'ref-sheet', onClose: onChange || null,
      body: h('div', { class: 'ref-detail' },
        h('div', { class: 'ref-actions' }, favButton(blockId(b), onChange), copyButton(t('rf_copy_name'), b.n)),
        h('p', { class: 'ref-text' }, b.d),
        b.params.length ? h('div', {}, h('div', { class: 'field-label' }, t('rf_fill')),
          h('div', { class: 'ref-params' }, b.params.map((p) => h('div', { class: 'ref-param' }, h('b', {}, L(p) || p.key), h('span', {}, t('rf_ptype_' + p.type) || p.type))))) : null,
        h('div', { class: 'callout ref-where' }, CS.icon('blocks'), h('span', {}, t('rf_where', { cat: c ? L(c) : '' }))),
        glossaryChip(glossaryForBlock(b), close),
        rel.length ? h('div', {}, h('div', { class: 'field-label' }, t('rf_related')), ui.list(...rel)) : null)
    });
    return handle;
  }

  /* ---------- Reference list ---------- */
  function renderReference(params) {
    const p = params || {};
    let cat = ['fav', 'recent'].concat(CATS.map((c) => c.id)).includes(p.cat) ? p.cat : (state.cat || 'webxdc');
    let query = p.q || '';
    let bcat = p.bcat !== undefined ? p.bcat : state.bcat;
    let shown = PAGE;
    CS.learn.markSeen('reference');
    const listHost = h('div', { class: 'ref-list' });
    const chipsHost = h('div', { class: 'ref-chips hscroll' });
    const segHost = h('div', { class: 'ref-cats hscroll' });
    const count = h('div', { class: 'ref-count' });

    function itemRow(item, q, withMeta) {
      const star = h('button', {
        type: 'button', class: ['ref-star', isFav(item.id) && 'ref-star-on'],
        'aria-pressed': isFav(item.id) ? 'true' : 'false',
        'aria-label': isFav(item.id) ? t('rf_fav_remove') : t('rf_fav_add'),
        title: isFav(item.id) ? t('rf_fav_remove') : t('rf_fav_add'),
        onclick: () => { toggleFav(item.id); draw(); }
      }, CS.icon('star'));
      const row = item.kind === 'block'
        ? ui.row({ icon: item.icon, tint: item.tint, title: highlight(item.name, q), sub: highlight(item.desc, q),
            meta: withMeta ? item.meta : null, chevron: false, onClick: () => openBlock(item.b, draw) })
        : ui.row({ title: h('code', { class: 'ref-name' }, highlight(item.name, q)), sub: highlight(item.desc, q),
            meta: withMeta ? item.meta : null, class: 'ref-row', chevron: false, onClick: () => openDict(item.e, draw) });
      return h('div', { class: 'ref-rowwrap' }, row, star);
    }

    function drawSeg() {
      const extra = [];
      if (state.fav.length) extra.push({ id: 'fav', icon: 'star', tint: 'amber', label: t('rf_favs') });
      if (state.recent.length) extra.push({ id: 'recent', icon: 'history', tint: 'teal', label: t('rf_recent') });
      const all = extra.concat(CATS.map((c) => ({ id: c.id, icon: c.icon, tint: c.tint, label: t('rf_cat_' + c.id) })));
      CS.mount(segHost, all.map((c) => h('button', {
        type: 'button', class: ['ref-cat', c.id === cat && 'on'], dataset: { cat: c.id },
        'aria-pressed': c.id === cat ? 'true' : 'false',
        onclick: () => {
          cat = c.id;
          shown = PAGE;
          if (CATS.some((x) => x.id === cat)) { state.cat = cat; save(); }
          draw();
        }
      }, ui.tile(c.icon, c.tint, 'sm'), h('span', {}, c.label))));
    }

    function draw() {
      if ((cat === 'fav' && !state.fav.length) || (cat === 'recent' && !state.recent.length)) cat = state.cat || 'webxdc';
      drawSeg();
      const q = fold(query.trim());
      let items = [];
      let grouped = false;
      if (cat === 'fav' || cat === 'recent') {
        chipsHost.hidden = cat !== 'recent';
        if (cat === 'recent') {
          CS.mount(chipsHost, ui.chip(t('rf_clear_recent'), { icon: 'trash', onClick: () => { clearRecent(); shown = PAGE; draw(); } }));
        }
        items = ranked(resolveIds(cat === 'fav' ? state.fav : state.recent), q);
      } else if (cat === 'blocks') {
        const all = blockEntries();
        if (bcat && !all.some((b) => b.cat === bcat)) bcat = null;
        CS.mount(chipsHost, [ui.chip(t('all'), { active: !bcat, onClick: () => { bcat = null; state.bcat = null; save(); shown = PAGE; draw(); } })].concat(
          CS.blocks.CATS.filter((c) => all.some((b) => b.cat === c.id)).map((c) => ui.chip(L(c), { icon: c.icon, active: bcat === c.id,
            onClick: () => { bcat = c.id; state.bcat = c.id; save(); shown = PAGE; draw(); } }))));
        chipsHost.hidden = false;
        items = ranked(all.filter((b) => !bcat || b.cat === bcat).map(blockItem), q);
      } else {
        chipsHost.hidden = true;
        items = ranked(dictEntries(cat).map(dictItem), q);
        grouped = !q;
      }
      const total = items.length;
      const page = items.slice(0, shown);
      count.textContent = total > page.length
        ? t('rf_count', { n: total }) + ' · ' + t('rf_showing', { shown: page.length, n: total })
        : t('rf_count', { n: total });
      let rows;
      if (!total) {
        rows = [ui.empty({ icon: 'search', title: t('search_none', { q: query }), body: t('search_none_body') })];
      } else if (grouped) {
        const groups = {};
        page.forEach((item) => { (groups[item.e.k] = groups[item.e.k] || []).push(item); });
        rows = Object.keys(groups).map((k) => h('div', { class: 'ref-group' },
          Object.keys(groups).length > 1 ? h('div', { class: 'ref-group-head' }, t('kind_' + k + '_pl')) : null,
          ui.list(...groups[k].map((item) => itemRow(item, query, false)))));
      } else {
        rows = [ui.list(...page.map((item) => itemRow(item, query, cat === 'fav' || cat === 'recent' || (item.kind === 'dict' && !!q))))];
      }
      if (total > page.length) {
        rows.push(ui.button({ label: t('rf_more', { n: total - page.length }), variant: 'ghost', class: 'ref-more',
          onClick: () => { shown += PAGE; draw(); } }));
      }
      CS.mount(listHost, rows);
    }

    const search = ui.searchBox({ placeholder: t('rf_search'), value: query, onInput: (v) => { query = v; shown = PAGE; draw(); } });
    requestAnimationFrame(draw);
    return h('div', { class: 'ref' }, h('div', { class: 'ref-sticky' }, search, segHost, chipsHost), count, listHost);
  }

  /* ---------- Glossary ---------- */
  function renderGlossary(params) {
    CS.learn.markSeen('glossary');
    let query = params.q || '';
    let open = params.term || null;
    const host = h('div', { class: 'gl-list' });
    function draw() {
      const q = fold(query.trim());
      const terms = CS.learn.glossary().map((g) => ({ g, term: L(g.term), def: L(g.def) }))
        .filter((x) => !q || fold(x.term).includes(q) || fold(x.def).includes(q))
        .sort((a, b) => a.term.localeCompare(b.term, CS.i18n.lang));
      if (!terms.length) return CS.mount(host, ui.empty({ icon: 'search', title: t('search_none', { q: query }) }));
      const out = [];
      let letter = '';
      for (const x of terms) {
        const first = fold(x.term[0]).toUpperCase();
        if (first !== letter) { letter = first; out.push(h('div', { class: 'gl-letter' }, letter)); }
        const isOpen = open === x.g.id;
        const refEntry = isOpen ? dictForGlossary(x.g) : null;
        out.push(h('div', { class: ['gl-item', isOpen && 'open'], dataset: { term: x.g.id } },
          h('button', { type: 'button', class: 'gl-head', 'aria-expanded': isOpen ? 'true' : 'false', onclick: () => { open = isOpen ? null : x.g.id; draw(); } },
            h('span', { class: 'gl-term' }, highlight(x.term, query)), h('span', { class: 'gl-peek' }, isOpen ? '' : highlight(x.def, query)), CS.icon(isOpen ? 'chevronUp' : 'chevronDown')),
          isOpen ? h('div', { class: 'gl-body' }, CS.learnUi.rich(x.g.def),
            x.g.code ? CS.learnUi.codeView(x.g.code, { copy: false }) : null,
            x.g.see || refEntry ? h('div', { class: 'gl-see ref-cross' }, h('span', {}, t('gl_see')),
              (x.g.see || []).map((id) => {
                const other = CS.learn.glossary().find((g) => g.id === id);
                return other ? ui.chip(L(other.term), { onClick: () => { open = id; query = ''; search.querySelector('input').value = ''; draw(); requestAnimationFrame(() => { const n = host.querySelector('[data-term="' + id + '"]'); if (n) n.scrollIntoView({ block: 'center', behavior: 'smooth' }); }); } }) : null;
              }),
              refEntry ? ui.chip(t('rf_in_ref', { name: refEntry.n }), { icon: 'book', class: 'ref-cross-chip', onClick: () => openDict(refEntry) }) : null) : null) : null));
      }
      CS.mount(host, out);
    }
    const search = ui.searchBox({ placeholder: t('gl_search'), value: query, onInput: (v) => { query = v; draw(); } });
    requestAnimationFrame(() => { draw(); if (open) { const n = host.querySelector('[data-term="' + open + '"]'); if (n) n.scrollIntoView({ block: 'center' }); } });
    return h('div', { class: 'gl' }, h('div', { class: 'ref-sticky' }, search), host);
  }

  /* ---------- Troubleshooting ---------- */
  function openProblem(p) {
    const lesson = p.lesson ? CS.learn.lesson(p.lesson) : null;
    const handle = ui.sheet({
      title: L(p.title), size: 'tall', class: 'ts-sheet',
      body: h('div', { class: 'ts-detail' },
        h('div', { class: 'ts-block' }, h('div', { class: 'ts-label' }, CS.icon('search'), t('ts_why')), h('ul', { class: 'ts-causes' }, L(p.why).map((c) => h('li', {}, CS.learnUi.inline(c))))),
        h('div', { class: 'ts-block' }, h('div', { class: 'ts-label' }, CS.icon('wand'), t('ts_fix')),
          h('ol', { class: 'ts-steps' }, L(p.fix).map((c, i) => h('li', {}, h('span', { class: 'ts-n' }, String(i + 1)), h('span', {}, CS.learnUi.inline(c)))))),
        p.code ? CS.learnUi.codeView(L(p.code)) : null),
      actions: lesson ? [ui.button({ label: t('ts_lesson', { title: L(lesson.title) }), icon: 'learn', variant: 'soft', onClick: () => { handle.close(); router.go('lesson', { id: lesson.id }); } })] : null
    });
  }

  function renderTrouble() {
    const groups = {};
    CS.learn.problems().forEach((p) => { (groups[p.area] = groups[p.area] || []).push(p); });
    return h('div', { class: 'ts' },
      h('div', { class: 'ts-hero' }, CS.learnArt.scene('bug'), h('p', {}, t('ts_intro'))),
      Object.keys(groups).map((area) => ui.section(t('ts_area_' + area), null,
        ui.list(...groups[area].map((p) => ui.row({ icon: p.icon || 'alertTriangle', tint: p.tint || 'red', title: L(p.title), sub: L(p.sub), dataset: { problem: p.id }, onClick: () => openProblem(p) }))))));
  }

  router.register('reference', { tab: 'learn', title: () => t('lr_look_reference'), render: renderReference });
  router.register('glossary', { tab: 'learn', title: () => t('lr_look_glossary'), render: renderGlossary });
  router.register('troubleshoot', { tab: 'learn', title: () => t('lr_look_trouble'), render: renderTrouble });

  CS.learnRef = {
    openDict, openBlock, openProblem, blockEntries, dictEntries,
    dictId, blockId, isFav, toggleFav, clearRecent,
    favIds: () => state.fav.slice(), recentIds: () => state.recent.slice(),
    rankScore, ranked, highlight, highlightParts, normalizeState,
    canTry, previewDoc, glossaryFor, glossaryForBlock, dictForGlossary
  };
})();
