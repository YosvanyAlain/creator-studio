/* Learn core: content registry (tracks, lessons, glossary, problems), progress, XP, levels, streak and medals. */
'use strict';
(function () {
  const CS = globalThis.CS;
  const KEY = 'wcs3_learn';
  const LEVELS = [0, 60, 150, 280, 450, 680, 960];
  const tracks = [];
  const lessons = new Map();
  const glossary = [];
  const problems = [];

  /* Bilingual values are either plain strings or { es, en } objects. */
  function L(value) {
    if (value == null) return '';
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (Array.isArray(value)) return value.map(L);
    return value[CS.i18n.lang] != null ? value[CS.i18n.lang] : (value.en != null ? value.en : value.es);
  }

  function track(def) {
    const tr = Object.assign({ icon: 'learn', tint: 'indigo', lessons: [] }, def);
    tr.lessons.forEach((lesson, i) => {
      lesson.track = tr.id;
      lesson.index = i;
      lessons.set(lesson.id, lesson);
    });
    const at = tracks.findIndex((x) => (x.order || 0) > (tr.order || 0));
    if (at < 0) tracks.push(tr); else tracks.splice(at, 0, tr);
    return tr;
  }

  /* ---------- Progress ---------- */
  /* prog: in-progress lesson sessions, keyed by lesson id:
     { idx (step to resume at), max (furthest step seen), right, asked,
       ans: { stepIndex: 0|1 } first counted attempt per scored step, at }.
     Added inside the v1 state: old saves simply have no prog, and older
     builds ignore the extra field, so done/xp survive either way. */
  function blank() { return { v: 1, done: {}, xp: 0, days: [], last: null, perfect: 0, tries: 0, seen: {}, prog: {} }; }
  const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  let state = load();
  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!raw || raw.v !== 1) return blank();
      const s = Object.assign(blank(), raw);
      if (!plain(s.done)) s.done = {};
      if (!plain(s.seen)) s.seen = {};
      if (!plain(s.prog)) s.prog = {};
      if (!Array.isArray(s.days)) s.days = [];
      return s;
    } catch (error) { return blank(); }
  }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (error) { /* storage full: progress stays in memory */ }
    if (CS.bus) CS.bus.emit('learn-progress', stats());
  }

  const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  function streak() {
    const days = new Set(state.days);
    let d = today();
    if (!days.has(d)) d -= 1;
    let n = 0;
    while (days.has(d)) { n++; d--; }
    return n;
  }

  function level(xp) {
    let i = 0;
    while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1]) i++;
    const base = LEVELS[i];
    const next = LEVELS[i + 1];
    return { n: i + 1, base, next: next || null, frac: next ? (xp - base) / (next - base) : 1 };
  }

  function stats() {
    const total = lessons.size;
    const done = [...lessons.keys()].filter((id) => state.done[id]).length;
    return { total, done, xp: state.xp, level: level(state.xp), streak: streak(), perfect: state.perfect };
  }

  function isDone(id) { return !!state.done[id]; }
  function result(id) { return state.done[id] || null; }

  function trackStats(tr) {
    const done = tr.lessons.filter((l) => state.done[l.id]).length;
    return { done, total: tr.lessons.length, complete: done === tr.lessons.length && done > 0 };
  }

  function nextLesson() {
    const last = state.last && lessons.get(state.last);
    if (last) {
      const tr = tracks.find((x) => x.id === last.track);
      const after = tr && tr.lessons.slice(last.index + 1).find((l) => !state.done[l.id]);
      if (after) return view(after);
    }
    for (const tr of tracks) {
      const l = tr.lessons.find((x) => !state.done[x.id]);
      if (l) return view(l);
    }
    return null;
  }
  const view = (l) => ({ id: l.id, title: L(l.title), track: l.track, lesson: l });

  /* ---------- In-progress sessions (resume) ---------- */
  const scoredStep = (s) => s && s.t !== 'read' && s.t !== 'try';
  const clampStep = (n, total) => Math.max(0, Math.min(total - 1, Math.floor(Number(n)) || 0));

  /* Normalizes a stored/proposed session against the real lesson, or null
     when there is nothing worth resuming (never left step 1, nothing asked).
     right/asked are always recomputed from ans, so a tampered or stale
     counter can never inflate the score. */
  function cleanProg(lesson, raw) {
    if (!lesson || !plain(raw) || !lesson.steps.length) return null;
    const total = lesson.steps.length;
    const idx = clampStep(raw.idx, total);
    const max = Math.max(idx, clampStep(raw.max, total));
    const ans = {};
    if (plain(raw.ans)) {
      for (const key of Object.keys(raw.ans)) {
        const i = Number(key);
        if (Number.isInteger(i) && i >= 0 && i < total && scoredStep(lesson.steps[i])) ans[i] = raw.ans[key] ? 1 : 0;
      }
    }
    const asked = Object.keys(ans).length;
    const right = Object.values(ans).reduce((a, b) => a + b, 0);
    if (max === 0 && asked === 0) return null;
    return { idx, max, right, asked, ans, at: Number(raw.at) || 0 };
  }

  function progress(id) {
    const lesson = lessons.get(id);
    const p = lesson ? cleanProg(lesson, state.prog[id]) : null;
    if (!p && state.prog[id]) delete state.prog[id]; /* stale/corrupt entry: drop quietly */
    return p;
  }

  /* Saves (or, when meaningless, clears) one lesson's session. Only that
     lesson's entry is touched; done/xp and other lessons are untouched. */
  function saveProgress(id, raw) {
    const lesson = lessons.get(id);
    if (!lesson) return null;
    const p = cleanProg(lesson, Object.assign({}, raw, { at: Date.now() }));
    delete state.prog[id]; /* re-insert at the end: most recently touched */
    if (p) state.prog[id] = p;
    persist();
    return p;
  }

  function clearProgress(id) {
    if (!state.prog[id]) return false;
    delete state.prog[id];
    persist();
    return true;
  }

  /* The lesson to resume first: the most recently touched session. */
  function inProgress() {
    let best = null;
    for (const id of Object.keys(state.prog)) {
      const p = progress(id);
      if (p && (!best || p.at >= best.prog.at)) best = Object.assign(view(lessons.get(id)), { prog: p, total: lessons.get(id).steps.length });
    }
    return best;
  }

  /* Records a finished lesson and returns what was earned. */
  function complete(id, score) {
    const lesson = lessons.get(id);
    if (!lesson) return null;
    const before = medals().filter((m) => m.got).map((m) => m.id);
    const prev = state.done[id];
    const right = score.right || 0;
    const asked = score.asked || 0;
    const perfect = asked > 0 && right === asked;
    let xp = prev ? 3 : 10 + right * 2 + (perfect ? 5 : 0);
    const oldLevel = level(state.xp).n;
    state.xp += xp;
    /* Reviewing never lowers the stored result: keep whichever run scored
       better (more right; on a tie, the one that needed fewer questions,
       so skipping everything on a review cannot erase a perfect run). */
    const keepPrev = !!prev && (prev.right > right || (prev.right === right && prev.asked > 0 && prev.asked <= asked));
    state.done[id] = { at: Date.now(), right: keepPrev ? prev.right : right, asked: keepPrev ? prev.asked : asked, best: !!(perfect || (prev && prev.best)) };
    delete state.prog[id]; /* finished: no session left to resume */
    if (perfect && !(prev && prev.best)) state.perfect += 1;
    state.last = id;
    const d = today();
    if (!state.days.includes(d)) { state.days.push(d); state.days = state.days.slice(-120); }
    persist();
    const fresh = medals().filter((m) => m.got && !before.includes(m.id));
    return { xp, perfect, levelUp: level(state.xp).n > oldLevel ? level(state.xp).n : 0, medals: fresh, trackDone: trackStats(tracks.find((x) => x.id === lesson.track)).complete };
  }

  function markSeen(kind) { if (!state.seen[kind]) { state.seen[kind] = Date.now(); persist(); } }

  function reset() { state = blank(); persist(); }

  /* ---------- Medals ---------- */
  function medals() {
    const s = stats();
    const list = [
      { id: 'first', icon: 'flag', tint: 'green', got: s.done >= 1 },
      { id: 'five', icon: 'star', tint: 'amber', got: s.done >= 5 },
      { id: 'ten', icon: 'award', tint: 'violet', got: s.done >= 10 },
      { id: 'perfect', icon: 'target', tint: 'pink', got: s.perfect >= 3 },
      { id: 'streak3', icon: 'bolt', tint: 'orange', got: s.streak >= 3 },
      { id: 'streak7', icon: 'trophy', tint: 'red', got: s.streak >= 7 },
      { id: 'curious', icon: 'search', tint: 'cyan', got: !!(state.seen.reference && state.seen.glossary) },
      { id: 'all', icon: 'medal', tint: 'indigo', got: s.total > 0 && s.done === s.total }
    ];
    for (const tr of tracks) list.splice(list.length - 1, 0, { id: 'track_' + tr.id, icon: tr.icon, tint: tr.tint, track: tr, got: trackStats(tr).complete });
    return list;
  }

  /* ---------- Content helpers ---------- */
  const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  function addGlossary(rows) { rows.forEach((r) => glossary.push(r)); }
  function addProblems(rows) { rows.forEach((r) => problems.push(r)); }

  function searchLessons(q) {
    const f = fold(q);
    const out = [];
    for (const l of lessons.values()) {
      const title = fold(L(l.title));
      const body = fold(l.steps.map((s) => [L(s.title), L(s.body), L(s.q)].join(' ')).join(' '));
      const score = title.includes(f) ? 1 : body.includes(f) ? 3 : -1;
      if (score >= 0) out.push([score, l]);
    }
    return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }

  /* Demo pages for lesson playgrounds: a complete miniapp document per language. Fields may be { es, en }. */
  const DEMO_CSS = 'body{margin:0;min-height:100vh;box-sizing:border-box;padding:18px;display:grid;place-items:center;text-align:center;' +
    'font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f5fb;color:#1d1f33}' +
    'button{font:inherit;font-weight:700;border:0;border-radius:14px;padding:12px 20px;background:#5146e0;color:#fff;cursor:pointer}' +
    'button:active{transform:scale(.96)}input{font:inherit;padding:10px 12px;border:1px solid #cfd2e3;border-radius:12px;min-width:0}' +
    'h1{margin:0 0 8px;font-size:clamp(18px,7vw,26px);line-height:1.2}p{margin:6px 0}@media (max-width:220px){body{padding:10px}button{padding:9px 12px;font-size:14px;border-radius:12px}}';
  function page(o, lang) {
    const r = (v) => (v && typeof v === 'object' ? (v[lang] != null ? v[lang] : v.en) : (v || ''));
    return '<!DOCTYPE html>\n<html lang="' + lang + '">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + (r(o.title) || 'Demo') + '</title>\n<script src="webxdc.js"></script>\n<style>\n' + DEMO_CSS + '\n' + r(o.css) + '\n</style>\n</head>\n<body>\n' +
      r(o.body) + '\n' + (o.js ? '<script>\n' + r(o.js) + '\n</script>\n' : '') + '</body>\n</html>\n';
  }
  function demo(o) { return { es: page(o, 'es'), en: page(o, 'en') }; }

  CS.learn = {
    L, fold, track, demo, tracks: () => tracks.slice(), lesson: (id) => lessons.get(id) || null, allLessons: () => [...lessons.values()],
    trackOf: (l) => tracks.find((x) => x.id === l.track) || null,
    stats, trackStats, isDone, result, nextLesson, complete, reset, medals, markSeen, level, LEVELS,
    progress, saveProgress, clearProgress, inProgress,
    glossary: () => glossary.slice(), addGlossary, problems: () => problems.slice(), addProblems, searchLessons
  };
})();
