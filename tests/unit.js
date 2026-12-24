/* Unit tests for the pure engines (no browser): node tests/unit.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const SRC = path.join(__dirname, '..', 'src');
let passed = 0;
const failed = [];
let suite = '';

function ok(name, value, detail) {
  if (value) passed++;
  else { failed.push(suite + ' › ' + name + (detail !== undefined ? ' (' + detail + ')' : '')); console.log('  FAIL ' + name + (detail !== undefined ? ' — ' + detail : '')); }
}
const queue = [];
function describe(name, fn) { queue.push([name, fn]); }
async function run() {
  for (const [name, fn] of queue) {
    suite = name;
    const before = failed.length;
    try { await fn(); } catch (error) { failed.push(name + ' › crashed: ' + String(error.stack || error).split('\n').slice(0, 3).join(' | ')); }
    console.log((failed.length === before ? 'PASS ' : 'FAIL ') + name);
  }
}

/* Loads source files into a fresh context with only what the engines need. */
function load(files, extra) {
  const c = Object.assign({
    console, Math, Date, Object, Number, String, Array, JSON, Map, Set, Promise, RegExp, Error, TypeError,
    Uint8Array, Uint8ClampedArray, Uint16Array, Uint32Array, Int16Array, Float32Array, ArrayBuffer, DataView,
    TextEncoder, TextDecoder, setTimeout, clearTimeout,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'), atob: (s) => Buffer.from(s, 'base64').toString('binary')
  }, extra || {});
  c.globalThis = c;
  c.window = c;
  vm.createContext(c);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), c, { filename: f });
  return c.CS;
}

describe('color', () => {
  const C = load(['kernel/cs.js', 'engines/colorkit.js']).color;
  ok('parse hex short', C.hex('#abc') === '#aabbcc');
  ok('parse rgb', C.hex('rgb(229, 72, 77)') === '#e5484d');
  ok('hsl roundtrip', C.fromHsl(...Object.values(C.hsl('#5146e0'))).slice(0, 5) === '#5146' || C.contrast(C.fromHsl(...Object.values(C.hsl('#5146e0'))), '#5146e0') < 1.05);
  ok('contrast black/white = 21', C.contrast('#000', '#fff') === 21);
  ok('contrast same = 1', C.contrast('#777', '#777') === 1);
  const g = C.grade(4.6);
  ok('grade AA not AAA', g.aa && !g.aaa && g.aaLarge);
  ok('readable text', C.readableOn('#111111') === '#ffffff' && C.readableOn('#fefefe') === '#111111');
  ok('triad has 3', C.harmony('#ff0000', 'triad').length === 3);
  ok('complementary of red is cyan', C.harmony('#ff0000', 'complementary')[1] === '#00ffff');
  ok('scale 9 steps light to dark', (() => { const s = C.scale('#5146e0'); return s.length === 9 && C.luminance(s[0].hex) > C.luminance(s[8].hex); })());
  ok('invalid is null', C.hex('nope') === null);
});

describe('qr', () => {
  const Q = load(['kernel/cs.js', 'engines/qr.js']).qr;
  const a = Q.encode('HELLO', { level: 'M', boost: false });
  ok('version 1 for short text', a.version === 1 && a.size === 21);
  const m = a.modules;
  const finder = (x, y) => m[y][x] && m[y][x + 6] && m[y + 6][x] && m[y + 6][x + 6] && !m[y + 1][x + 1] && m[y + 3][x + 3];
  ok('three finder patterns', finder(0, 0) && finder(a.size - 7, 0) && finder(0, a.size - 7));
  ok('timing pattern', [8, 9, 10, 11, 12].every((i) => m[6][i] === (i % 2 === 0)));
  ok('dark module', m[a.size - 8][8] === true);
  ok('utf-8 picks bigger version', Q.encode('ñ'.repeat(40), { level: 'H', boost: false }).version > 1);
  ok('version 40 limit', (() => { try { Q.encode('x'.repeat(3000), { level: 'L' }); return false; } catch (e) { return e.code === 'too-long'; } })());
  ok('capacity v1-L = 17 bytes', Q.capacity(1, 'L') === 17 && Q.capacity(40, 'L') === 2953);
  ok('boost raises level when free', Q.encode('HI', { level: 'L' }).level === 'H');
  /* Matrices were decoded by real QR readers (OpenCV / ZXing) when this snapshot was taken. */
  const hash = crypto.createHash('sha1').update(Q.encode('https://webxdc.org ñ', { level: 'Q', boost: false }).modules.map((r) => r.map(Number).join('')).join('|')).digest('hex').slice(0, 12);
  ok('matrix snapshot', hash === QR_SNAPSHOT, hash);
});
var QR_SNAPSHOT = '528d8d397f45';

describe('raster', () => {
  const R = load(['kernel/cs.js', 'engines/raster.js']).raster;
  const d = R.create(16, 16);
  const cel = d.frames[0].cels[0];
  const red = R.hexToRgba('#ff0000');
  R.linePoints(0, 0, 15, 15).forEach(([x, y]) => R.set(cel, 16, 16, x, y, red));
  ok('line', R.get(cel, 16, 7, 7)[0] === 255 && R.get(cel, 16, 7, 8)[3] === 0);
  ok('flood fill', R.fill(cel, 16, 16, 0, 15, R.hexToRgba('#00ff00')) === 120);
  ok('rect outline', R.rectPoints(0, 0, 3, 3, false).length === 12);
  const enc = R.rleEncode(cel);
  ok('rle roundtrip', Buffer.compare(Buffer.from(R.rleDecode(enc, 16, 16)), Buffer.from(cel)) === 0);
  const d2 = R.deserialize(JSON.parse(JSON.stringify(R.serialize(d))));
  ok('serialize', d2.w === 16 && R.get(d2.frames[0].cels[0], 16, 0, 15)[1] === 255);
  R.addLayer(d, 1, 'Top');
  R.set(d.frames[0].cels[1], 16, 16, 15, 0, R.hexToRgba('#0000ff80'));
  ok('composite alpha', R.composite(d, 0)[15 * 4 + 3] === 128);
  ok('merge down', R.mergeDown(d, 1) && d.layers.length === 1);
  const r = R.create(4, 2);
  R.set(r.frames[0].cels[0], 4, 2, 3, 0, red);
  R.rotate(r, true);
  ok('rotate', r.w === 2 && r.h === 4 && R.get(r.frames[0].cels[0], 2, 1, 3)[0] === 255);
  R.addFrame(d, 1, 0);
  const gif = R.encodeGif(d.frames.map((f, i) => R.composite(d, i)), 16, 16, { scale: 4, delay: 10 });
  ok('gif header', String.fromCharCode(...gif.slice(0, 6)) === 'GIF89a');
  const up = new Uint8ClampedArray(8 * 8 * 4);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const i = (y * 8 + x) * 4; up[i] = (x >> 2) * 200; up[i + 3] = 255; }
  ok('detect pixel scale', R.detectScale(up, 8, 8) === 4);
});

describe('audio', () => {
  const A = load(['kernel/cs.js', 'engines/audio.js']).audio;
  ok('presets are finite', Object.values(A.PRESETS).every((p) => { const s = A.synth(p.opts); return s.length && s.every((v) => isFinite(v) && Math.abs(v) <= 1); }));
  const s = A.synth(A.PRESETS.coin.opts);
  const p = A.parseWav(A.toWav(s, false));
  ok('wav roundtrip', p.sr === A.SR && p.samples.length === s.length && Math.abs(p.samples[100] - s[100]) < 1e-3);
  ok('wav 8 bit', A.toWav(s, true).length === 44 + s.length);
  ok('edits', A.reverse(Float32Array.from([1, 2, 3]))[0] === 3 && A.cut(Float32Array.from([1, 2, 3, 4]), 1, 3).join() === '1,4');
  const song = A.emptySong(16);
  song.tracks[0].steps[0] = 'C4';
  song.tracks[3].steps[4] = 'C2';
  const mix = A.renderSong(song);
  ok('song renders', mix.length === Math.round(60 / 120 / 4 * A.SR) * 16 && mix.some((v) => Math.abs(v) > 0.1));
  const old = { bpm: 100, tracks: [{ wave: 'square', volume: 0.5, steps: ['C-4', '---', 'E-4'].concat(new Array(13).fill('---')) }] };
  ok('2.0 songs still play', A.renderSong(old).some((v) => Math.abs(v) > 0.1));
  ok('A4 = 440 Hz', Math.abs(A.freqOf('A4') - 440) < 1e-9);
});

describe('zip', async () => {
  const Z = load(['kernel/cs.js', 'engines/zip.js'], { CompressionStream, DecompressionStream, Blob, Response }).zip;
  const html = '<h1>hola</h1>' + ' webxdc'.repeat(40);
  const bytes = await Z.build([{ path: 'index.html', data: html }, { path: 'img/a.bin', data: new Uint8Array([0, 1, 2, 255]) }]);
  ok('zip signature', bytes[0] === 0x50 && bytes[1] === 0x4b);
  ok('deflate used for text', bytes.length < html.length);
  const back = await Z.read(bytes);
  const get = (name) => (back.find((e) => e.path === name) || {}).data;
  ok('zip roundtrip', new TextDecoder().decode(get('index.html')) === html && get('img/a.bin')[3] === 255);
  ok('crc32', Z.crc32(new TextEncoder().encode('123456789')) >>> 0 === 0xcbf43926);
  for (const bad of ['../evil.txt', 'a/../../evil.txt', '/abs.txt', 'a//b.txt', 'a\\b.txt', './x.txt']) {
    let rejected = false;
    try { await Z.build([{ path: bad, data: 'x' }]); } catch (error) { rejected = true; }
    ok('zip build rejects ' + JSON.stringify(bad), rejected);
  }
});

describe('blocks', () => {
  const CS = load(['kernel/cs.js', 'engines/blocks.js', 'engines/game-engine.js', 'engines/game-blocks.js']);
  const B = CS.blocks;
  ok('catalog is exactly 313 blocks', Object.keys(B.DEFS).length === 313, Object.keys(B.DEFS).length);
  ok('catalog is exactly 24 categories', B.CATS.length === 24, B.CATS.length);
  const model = B.newModel ? B.newModel() : { version: 1, vars: [], events: [] };
  const first = B.generate(model).code;
  ok('empty model generates', typeof first === 'string');
  ok('deterministic', B.generate(model).code === first);
  for (const st of (B.GAME && B.GAME.STARTERS) || []) {
    for (const lang of ['es', 'en']) {
      const res = B.generate(st.build(lang));
      ok('game starter ' + st.id + ' ' + lang, res.code && !res.problems.length, res.problems.map((x) => x.code || x).join(','));
      try { new vm.Script(res.code); } catch (error) { ok('game starter ' + st.id + ' ' + lang + ' parses', false, error.message); }
    }
  }
});

describe('templates', () => {
  const CS = load(['kernel/cs.js', 'engines/blocks.js', 'engines/game-engine.js', 'engines/game-blocks.js',
    'templates/registry.js', 'templates/starters.js', 'templates/games-a.js', 'templates/games-b.js', 'templates/games-c.js',
    'templates/group-a.js', 'templates/group-b.js', 'templates/organize-a.js', 'templates/organize-b.js', 'templates/tools.js', 'templates/creative.js'],
  { CS_LANG: 'es' });
  const TP = CS.templates;
  const all = TP.list('all');
  ok('20 templates', all.length === 20, all.length);
  ok('3 starters', TP.starters().length === 3);
  const SPANISH = /[áéíóúñ¿¡]/i;
  for (const def of all.concat(TP.starters())) {
    for (const lang of ['es', 'en']) {
      const id = def.id + ' ' + lang;
      let out;
      try { out = TP.build(def, lang, TP.defaults(def, lang)); } catch (error) { ok(id + ' builds', false, error.message); continue; }
      ok(id + ' has index.html', !!out.files['index.html']);
      const js = out.files['app.js'];
      const code = js && (js.content != null ? js.content : js);
      if (code) {
        try { new vm.Script(String(code)); } catch (error) { ok(id + ' app.js parses', false, error.message); }
      }
      /* Blocks/game starters are generated by the blocks engine, not the template kit. */
      if (lang === 'es' && code && String(code).includes('setUpdateListener') && (all.includes(def) || def.id === 'code')) {
        ok(id + ' listener ignores malformed payloads', String(code).includes("typeof p !== 'object'"));
      }
      if (lang === 'en') {
        const text = Object.values(out.files).map((f) => (f && f.content != null ? f.content : String(f))).join('\n')
          .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '');
        ok(id + ' has no Spanish text', !SPANISH.test(text), (text.match(/.{0,30}[áéíóúñ¿¡].{0,30}/i) || [''])[0]);
      }
    }
  }
});

describe('i18n parity', () => {
  const table = (file) => {
    let captured = null;
    const c = { CS: { i18n: { add: (lang, t) => { captured = t; } } } };
    c.globalThis = c;
    vm.createContext(c);
    vm.runInContext(fs.readFileSync(path.join(SRC, 'locales', file), 'utf8'), c, { filename: file });
    return captured;
  };
  const placeholders = (v) => [...String(v).matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]).sort().join(',');
  for (const base of ['', 'ws-', 'blocks-', 'create-', 'learn-', 'studio-', 'tools-']) {
    const en = table(base + 'en.js');
    const es = table(base + 'es.js');
    const name = base || 'core';
    ok(name + ' same keys EN/ES', JSON.stringify(Object.keys(en).sort()) === JSON.stringify(Object.keys(es).sort()),
      Object.keys(en).filter((k) => !(k in es)).concat(Object.keys(es).filter((k) => !(k in en))).join(','));
    const badPh = Object.keys(en).filter((k) => placeholders(en[k]) !== placeholders(es[k]));
    ok(name + ' same placeholders', badPh.length === 0, badPh.join(','));
    const empty = Object.keys(en).filter((k) => !String(en[k]).trim() || !String(es[k]).trim());
    ok(name + ' no empty strings', empty.length === 0, empty.join(','));
  }
});

describe('learn catalog', () => {
  const store = {};
  const CS = load(['kernel/cs.js', 'kernel/i18n.js', 'features/learn/learn.js',
    'features/learn/content-start.js', 'features/learn/content-blocks.js', 'features/learn/content-design.js',
    'features/learn/content-together.js', 'features/learn/content-code.js', 'features/learn/content-ref.js'],
  { localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } } });
  ok('exactly 20 lessons', CS.learn.allLessons().length === 20, CS.learn.allLessons().length);
  ok('exactly 5 tracks', CS.learn.tracks().length === 5, CS.learn.tracks().length);
  ok('every track has 4 lessons', CS.learn.tracks().every((tr) => tr.lessons.length === 4));
});

describe('checker', () => {
  const CS = load(['kernel/cs.js', 'engines/checker.js']);
  CS.projects = { totalSize: () => 0 };
  CS.sim = { resolve: (base, ref) => ref.replace(/^\.\//, '') };
  CS.exporter = { parseManifest: () => ({ name: 'x' }) };
  const text = (content) => ({ kind: 'text', content });
  const page = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Hi</title><script src="webxdc.js"></script></head><body><h1>Hi, this is a small but complete test page.</h1></body></html>';
  ok('complete project is ready', CS.checker.check({ name: 'Hi', files: { 'index.html': text(page) } }).ready);
  const malformed = [
    ['null project', null],
    ['project without files', {}],
    ['empty files', { name: 'x', files: {} }],
    ['no index.html', { name: 'x', files: { 'app.js': text('const a = 1;') } }],
    ['binary index.html', { name: 'x', files: { 'index.html': { kind: 'data', dataUrl: 'data:,', size: 1 } } }],
    ['syntax error', { name: 'x', files: { 'index.html': text(page), 'app.js': text('const = ;') } }],
    ['missing referenced file', { name: 'x', files: { 'index.html': text(page.replace('</body>', '<script src="nope.js"></script></body>')) } }]
  ];
  const originalError = console.error;
  console.error = () => {};
  try {
    for (const [name, project] of malformed) {
      let result = null;
      try { result = CS.checker.check(project); } catch (error) { /* throwing is also not ready */ }
      ok('malformed is not ready: ' + name, !result || result.ready === false, result && JSON.stringify(result.count));
    }
  } finally { console.error = originalError; }
});

describe('manifest name', () => {
  const CS = load(['kernel/cs.js', 'data/project.js']);
  const tricky = "A $& $' $` $$ B";
  const p = { settings: {}, files: { 'manifest.toml': { kind: 'text', content: 'name = "Old"\nsource_code_url = "https://example.org"\n' } } };
  CS.projects.setManifestName(p, tricky);
  ok('$& in name stays literal', p.files['manifest.toml'].content.includes('name = "' + tricky + '"'), p.files['manifest.toml'].content);
  ok('xdcName tracks the name', p.settings.xdcName === tricky);
  const bare = { settings: {}, files: {} };
  CS.projects.setManifestName(bare, tricky);
  ok('xdcName set without manifest.toml', bare.settings.xdcName === tricky);
});

describe('contrast tokens', () => {
  const C = load(['kernel/cs.js', 'engines/colorkit.js']).color;
  const css = fs.readFileSync(path.join(SRC, 'styles', 'tokens.css'), 'utf8');
  const [light, dark] = css.split('html[data-theme="dark"]');
  const token = (block, name) => (new RegExp('--' + name + ':\\s*(#[0-9a-f]{6})', 'i').exec(block) || [])[1];
  for (const [theme, block] of [['light', light], ['dark', dark]]) {
    for (const name of ['ok', 'warn', 'bad']) {
      const ratio = C.contrast(token(block, name + '-ink'), token(block, name));
      ok(theme + ' --' + name + '-ink on --' + name + ' >= 4.5', ratio >= 4.5, ratio.toFixed(2));
    }
    const ratio = C.contrast(token(block, 'text-3'), token(block, 'surface'));
    ok(theme + ' --text-3 on --surface >= 4.5', ratio >= 4.5, ratio.toFixed(2));
  }
});

describe('learn progress resume', () => {
  const FILES = ['kernel/cs.js', 'kernel/i18n.js', 'features/learn/learn.js',
    'features/learn/content-start.js', 'features/learn/content-blocks.js', 'features/learn/content-design.js',
    'features/learn/content-together.js', 'features/learn/content-code.js', 'features/learn/content-ref.js'];
  const boot = (store) => load(FILES, { localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } } });
  const scored = (l) => l.steps.map((s, i) => (s.t !== 'read' && s.t !== 'try' ? i : -1)).filter((i) => i >= 0);

  /* Legacy v1 save without prog loads untouched. */
  const legacy = { wcs3_learn: JSON.stringify({ v: 1, done: {}, xp: 42, days: [], last: null, perfect: 1, tries: 0, seen: { reference: 1 } }) };
  let CS = boot(legacy);
  const [a, b] = CS.learn.allLessons();
  legacy.wcs3_learn = JSON.stringify({ v: 1, done: { [a.id]: { at: 1, right: 2, asked: 2, best: true } }, xp: 42, days: [], last: a.id, perfect: 1, tries: 0, seen: {} });
  CS = boot(legacy);
  ok('legacy v1 keeps xp/done', CS.learn.stats().xp === 42 && CS.learn.isDone(a.id));
  ok('legacy v1 has no session to resume', CS.learn.progress(b.id) === null && CS.learn.inProgress() === null);
  ok('legacy v1 nextLesson still works', !!CS.learn.nextLesson());

  /* Save mid-lesson, reload from the same storage: resume exactly there. */
  const store = {};
  CS = boot(store);
  const lesson = CS.learn.allLessons().find((l) => scored(l).length >= 2 && l.steps.length >= 4);
  const [s1, s2] = scored(lesson);
  const ans = {}; ans[s1] = 1; ans[s2] = 0;
  CS.learn.saveProgress(lesson.id, { idx: 2, max: 3, ans });
  const savedRaw = JSON.parse(store.wcs3_learn);
  ok('session persisted under prog', savedRaw.prog[lesson.id].idx === 2 && savedRaw.prog[lesson.id].max === 3);
  CS = boot(store);
  const p = CS.learn.progress(lesson.id);
  ok('resume restores step/max', p && p.idx === 2 && p.max === 3, JSON.stringify(p));
  ok('resume restores right/asked from ans', p && p.right === 1 && p.asked === 2);
  const resume = CS.learn.inProgress();
  ok('inProgress points at the lesson', resume && resume.id === lesson.id && resume.prog.idx === 2 && resume.total === lesson.steps.length);
  /* Re-saving the same answers never re-counts. */
  CS.learn.saveProgress(lesson.id, { idx: 1, max: 3, ans });
  const p2 = CS.learn.progress(lesson.id);
  ok('re-save does not re-count', p2.right === 1 && p2.asked === 2 && p2.idx === 1);

  /* Nothing worth resuming is not stored. */
  const store2 = {};
  CS = boot(store2);
  ok('fresh step 1 is not a session', CS.learn.saveProgress(lesson.id, { idx: 0, max: 0, ans: {} }) === null && CS.learn.inProgress() === null);

  /* Corrupt/stale values are clamped and filtered, counters recomputed. */
  const readIdx = lesson.steps.findIndex((s) => s.t === 'read' || s.t === 'try');
  const badAns = {}; badAns[s1] = 1; badAns[readIdx] = 1; badAns[999] = 1;
  CS.learn.saveProgress(lesson.id, { idx: 999, max: -5, right: 99, asked: 99, ans: badAns });
  const pc = CS.learn.progress(lesson.id);
  ok('idx clamped to last step', pc.idx === lesson.steps.length - 1 && pc.max === pc.idx, JSON.stringify(pc));
  ok('ans filtered to scored steps, score recomputed', pc.asked === 1 && pc.right === 1);

  /* Restart clears only that lesson; done/xp and other sessions survive. */
  const other = CS.learn.allLessons().find((l) => l.id !== lesson.id);
  CS.learn.saveProgress(other.id, { idx: 1, max: 1, ans: {} });
  CS.learn.complete(other.id, { right: 1, asked: 1 });
  CS.learn.saveProgress(other.id, { idx: 1, max: 2, ans: {} });
  const xpBefore = CS.learn.stats().xp;
  ok('clearProgress reports removal', CS.learn.clearProgress(lesson.id) === true && CS.learn.clearProgress(lesson.id) === false);
  ok('clearProgress leaves other session', !!CS.learn.progress(other.id));
  ok('clearProgress leaves xp/done', CS.learn.stats().xp === xpBefore && CS.learn.isDone(other.id));
  ok('inProgress falls back to remaining session', CS.learn.inProgress().id === other.id);

  /* Completing clears the session; reviewing keeps best result, +3 XP. */
  const store3 = {};
  CS = boot(store3);
  CS.learn.saveProgress(lesson.id, { idx: 2, max: 3, ans });
  const first = CS.learn.complete(lesson.id, { right: 2, asked: 2 });
  ok('complete clears in-progress session', CS.learn.progress(lesson.id) === null && CS.learn.inProgress() === null);
  ok('first completion xp', first.xp === 10 + 4 + 5 && first.perfect === true, first.xp);
  CS.learn.saveProgress(lesson.id, { idx: 1, max: 1, ans: {} });
  const review = CS.learn.complete(lesson.id, { right: 0, asked: 0 });
  const result = CS.learn.result(lesson.id);
  ok('review gives +3 xp', review.xp === 3, review.xp);
  ok('review keeps best result', result.right === 2 && result.asked === 2 && result.best === true, JSON.stringify(result));
  ok('review completion clears its session', CS.learn.progress(lesson.id) === null);

  /* Corrupt prog shapes never break done/xp. */
  for (const prog of ['x', 7, { [lesson.id]: 'x' }, { [lesson.id]: { idx: 'a', ans: [] } }]) {
    const s = { wcs3_learn: JSON.stringify({ v: 1, done: { [lesson.id]: { at: 1, right: 1, asked: 1, best: false } }, xp: 9, days: [], last: null, perfect: 0, tries: 0, seen: {}, prog }) };
    const C2 = boot(s);
    ok('corrupt prog ignored: ' + JSON.stringify(prog).slice(0, 24), C2.learn.stats().xp === 9 && C2.learn.isDone(lesson.id) && C2.learn.inProgress() === null);
  }
});

describe('learn reference', () => {
  const glossary = [];
  const storage = {};
  const c = {
    console, Math, Date, JSON, Object, Array, String, Number, Map, Set, Promise, RegExp, Error,
    setTimeout, clearTimeout, navigator: {},
    localStorage: {
      getItem: (k) => (k in storage ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: (k) => { delete storage[k]; }
    }
  };
  c.globalThis = c;
  c.window = c;
  c.CS = {
    h: (tag, attrs, ...kids) => ({ tag, attrs, kids }),
    ui: {}, router: { register() {}, go() {} },
    t: (k) => k, i18n: { lang: 'es' }, icon: (n) => ({ icon: n }),
    learnUi: { codeView: () => ({}), rich: () => ({}), inline: (x) => x },
    learnArt: { scene: () => ({}) },
    blocks: { DEFS: { var_new: { cat: 'logic', params: [] } },
      CATS: [{ id: 'logic', es: 'Lógica', en: 'Logic', icon: 'fn' }],
      meta: () => ({ name: 'Nueva variable', desc: 'Crea una variable.' }) },
    learn: {
      L: (v) => (v == null ? '' : typeof v === 'string' ? v : (v.es != null ? v.es : v.en)),
      fold: (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
      glossary: () => glossary.slice(), problems: () => [],
      addGlossary: (r) => r.forEach((x) => glossary.push(x)), addProblems() {},
      searchLessons: () => [], markSeen() {}, lesson: () => null, trackOf: () => ({ title: 'x' })
    }
  };
  vm.createContext(c);
  for (const f of ['engines/dict-web.js', 'engines/dict-js.js', 'features/learn/reference.js', 'features/learn/content-ref.js']) {
    vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), c, { filename: f });
  }
  const CS = c.CS;
  const R = CS.learnRef;
  const byName = (n, lang) => CS.dict.all().find((e) => e.n === n && (!lang || e.lang === lang));

  const items = [{ name: 'descolorido', desc: 'x' }, { name: 'color', desc: 'x' },
    { name: 'color-fondo', desc: 'x' }, { name: 'fondo', desc: 'un color bonito' }, { name: 'nada', desc: 'sin relacion' }];
  ok('ranking exact>prefix>contains>desc',
    R.ranked(items, 'color').map((x) => x.name).join(',') === 'color,color-fondo,descolorido,fondo');
  ok('highlight is accent-insensitive',
    JSON.stringify(R.highlightParts('El botón rojo', 'boton')) ===
    JSON.stringify([['El ', false], ['botón', true], [' rojo', false]]));
  ok('highlight never invents markup',
    R.highlightParts('<b>color</b>', 'color').map((p) => p[0]).join('') === '<b>color</b>');

  const btn = byName('button', 'html');
  ok('favorite toggles and persists', R.toggleFav(R.dictId(btn)) === true &&
    JSON.parse(storage.wcs3_ref).fav.includes(R.dictId(btn)) && R.toggleFav(R.dictId(btn)) === false);
  const norm = R.normalizeState({ fav: ['b:a', 'b:a', 'junk', 3], recent: Array.from({ length: 30 }, (_, i) => 'b:x' + i), cat: 'nope' });
  ok('corrupt state is normalized', norm.fav.join() === 'b:a' && norm.recent.length === 12 && norm.cat === null);

  ok('webxdc example is not tryable', R.canTry(byName('sendUpdate')) === false);
  ok('external html example is not tryable', R.canTry(byName('link', 'html')) === false);
  ok('html/css/js examples are tryable',
    R.canTry(byName('button', 'html')) && R.canTry(byName('color', 'css')) && R.canTry(byName('console.log')));
  const doc = R.previewDoc(byName('img', 'html'), {});
  ok('preview blocks the network', doc.includes("default-src 'none'") && doc.includes("connect-src 'none'") && !/src\s*=/.test(doc));
  ok('preview escapes closing script',
    !R.previewDoc({ n: 'x', k: 'api', lang: 'js', s: 'const a = "</script>";' }, {}).includes('"</script>"'));

  ok('dict -> glossary', (R.glossaryFor('sendUpdate') || {}).id === 'update');
  ok('block -> glossary', (R.glossaryForBlock(R.blockEntries()[0]) || {}).id === 'variable');
  ok('glossary -> dict', (R.dictForGlossary(glossary.find((g) => g.id === 'update')) || {}).n === 'sendUpdate');
});

run().then(() => {
  console.log('\n' + passed + ' checks passed, ' + failed.length + ' failed');
  if (failed.length) { failed.forEach((f) => console.log(' - ' + f)); process.exit(1); }
});
