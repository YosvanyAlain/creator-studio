/* Lesson player: one step at a time, resumable progress, back/forward over
   seen steps, tappable step segments, and a celebration screen at the end.

   Scoring rule: the first checked attempt at each scored step is the one
   that counts (stored per step in the saved session). Going back, resuming
   or re-answering a counted step is review practice and never re-counts
   asked/right, so navigation cannot inflate or erase the score. */
'use strict';
(function () {
  const CS = globalThis.CS;
  const { h, ui, router } = CS;
  const t = (...a) => CS.t(...a);
  const L = (v) => CS.learn.L(v);

  let session = null;

  const PRAISE = ['ls_ok_1', 'ls_ok_2', 'ls_ok_3', 'ls_ok_4'];

  function render(params) {
    const lesson = CS.learn.lesson(params.id);
    if (!lesson) return ui.empty({ icon: 'learn', title: t('ls_missing'), action: ui.button({ label: t('tab_learn'), onClick: () => router.switchTab('learn') }) });
    const track = CS.learn.trackOf(lesson);
    const steps = lesson.steps;
    const saved = CS.learn.progress(lesson.id);
    const S = session = {
      lesson, idx: saved ? saved.idx : 0, max: saved ? saved.max : 0,
      ans: saved ? Object.assign({}, saved.ans) : {},
      right: saved ? saved.right : 0, asked: saved ? saved.asked : 0,
      finished: false, step: null, phase: 'answer'
    };
    const counted = (i) => Object.prototype.hasOwnProperty.call(S.ans, i);

    const segs = steps.map((def, i) => h('button', {
      type: 'button', class: 'ls-seg', dataset: { step: String(i) },
      onclick: () => goTo(i)
    }, h('i', {}, h('b'))));
    const bar = h('div', { class: 'ls-bar', role: 'group', 'aria-label': t('ls_steps_nav') }, segs);
    const counter = h('span', { class: 'ls-count', 'aria-hidden': 'true' });
    const restartBtn = ui.iconButton('rotate', t('ls_restart'), () => restart(), { class: 'ls-restart' });
    const top = h('header', { class: 'ls-top' },
      ui.iconButton('close', t('close'), () => router.back(), { class: 'ls-close' }),
      h('div', { class: 'ls-progress' }, bar),
      counter, restartBtn);
    const body = h('main', { class: 'ls-body' });
    const live = h('div', { class: 'sr-only', 'aria-live': 'polite', role: 'status' });
    const feedback = h('div', { class: 'ls-feedback', hidden: true, 'aria-live': 'polite', role: 'status' });
    const backBtn = ui.iconButton('chevronLeft', t('ls_prev'), () => goTo(S.idx - 1), { class: 'ls-back' });
    const primary = ui.button({ label: t('ls_continue'), variant: 'primary', size: 'lg', block: true, onClick: () => onPrimary() });
    const skip = ui.button({ label: t('ls_skip'), variant: 'ghost', onClick: () => advance() });
    const foot = h('footer', { class: 'ls-foot' }, feedback, h('div', { class: 'ls-foot-row' }, backBtn, skip, primary));
    const root = h('div', { class: ['ls', 'tscope-' + (track ? track.tint : 'indigo')] }, top, body, live, foot);

    /* Persist the session after every move/answer, so leaving at any point
       (close button, tab switch, app closed) resumes exactly here. */
    function save() {
      if (S.finished) return;
      const p = CS.learn.saveProgress(lesson.id, { idx: S.idx, max: S.max, ans: S.ans });
      S.right = p ? p.right : 0;
      S.asked = p ? p.asked : 0;
    }

    function paintBar() {
      segs.forEach((seg, i) => {
        const seen = S.finished || i <= S.max;
        seg.classList.toggle('done', seen && i !== S.idx);
        seg.classList.toggle('now', i === S.idx && !S.finished);
        seg.classList.toggle('seen-now', i === S.idx && i < S.max);
        seg.disabled = !seen || S.finished;
        if (i === S.idx && !S.finished) seg.setAttribute('aria-current', 'step');
        else seg.removeAttribute('aria-current');
        seg.setAttribute('aria-label', t('ls_step_of', { n: i + 1, total: steps.length }) +
          (i === S.idx && !S.finished ? ' · ' + t('ls_step_current') : seen ? ' · ' + t('ls_step_seen') : ''));
      });
      counter.textContent = S.finished ? '' : (S.idx + 1) + '/' + steps.length;
      backBtn.disabled = S.finished || S.idx === 0;
      restartBtn.hidden = S.finished || (S.max === 0 && S.asked === 0);
    }

    function setPrimary(label, enabled, kind) {
      primary.querySelector('.btn-label').textContent = label;
      primary.disabled = !enabled;
      primary.classList.toggle('btn-ok', kind === 'ok');
      primary.classList.toggle('btn-bad', kind === 'bad');
    }

    /* Ghost button: "Skip" at the frontier, plain "Next" when revisiting a
       seen step (moving forward without re-answering). */
    function paintSkip() {
      skip.querySelector('.btn-label').textContent = S.idx < S.max || counted(S.idx) ? t('ls_next_step') : t('ls_skip');
    }

    function onState() {
      if (S.phase !== 'answer' || !S.step.check) return;
      setPrimary(t('ls_check'), S.step.ready());
    }

    function showStep(dir) {
      if (S.step && S.step.destroy) S.step.destroy();
      const def = steps[S.idx];
      const make = CS.learnUi.STEPS[def.t] || CS.learnUi.STEPS.read;
      S.step = make(def, onState);
      S.phase = 'answer';
      feedback.hidden = true;
      foot.className = 'ls-foot';
      skip.hidden = !S.step.check;
      paintSkip();
      const review = S.step.check && counted(S.idx)
        ? h('div', { class: 'ls-review' }, CS.icon('checkCircle'), h('span', {}, t('ls_review')))
        : null;
      CS.mount(body, h('div', { class: ['ls-step', dir === 'back' ? 'ls-in-back' : 'ls-in'], dataset: { type: def.t } }, review, S.step.node));
      body.scrollTop = 0;
      live.textContent = t('ls_step_of', { n: S.idx + 1, total: steps.length });
      save();
      paintBar();
      if (S.step.check) setPrimary(t('ls_check'), S.step.ready());
      else setPrimary(S.idx === steps.length - 1 ? t('ls_finish') : t('ls_continue'), true);
    }

    function goTo(i) {
      if (S.finished || i < 0 || i > S.max || i === S.idx) return;
      const dir = i < S.idx ? 'back' : 'fwd';
      S.idx = i;
      CS.haptic();
      showStep(dir);
    }

    async function restart() {
      const ok = await ui.confirm({ title: t('ls_restart_title'), message: t('ls_restart_body'), okLabel: t('ls_restart_short') });
      if (!ok || S.finished) return;
      CS.learn.clearProgress(lesson.id); /* only this lesson's session */
      S.idx = 0;
      S.max = 0;
      S.ans = {};
      S.right = 0;
      S.asked = 0;
      showStep('back');
    }

    function onPrimary() {
      if (S.finished) return;
      if (S.phase === 'answer' && S.step.check) {
        const r = S.step.check();
        if (!counted(S.idx)) { S.ans[S.idx] = r.ok ? 1 : 0; save(); paintBar(); }
        showFeedback(r);
        return;
      }
      if (S.phase === 'retry') {
        S.step.reset();
        S.phase = 'answer';
        feedback.hidden = true;
        foot.className = 'ls-foot';
        skip.hidden = false;
        paintSkip();
        setPrimary(t('ls_check'), S.step.ready());
        return;
      }
      advance();
    }

    function showFeedback(r) {
      const ok = r.ok || r.soft;
      CS.haptic(ok ? 12 : [24, 50, 24]);
      foot.className = 'ls-foot ' + (r.ok ? 'is-ok' : ok ? 'is-soft' : 'is-bad');
      const title = r.ok ? t(PRAISE[(S.idx + S.right) % PRAISE.length]) : ok ? t('ls_soft') : t('ls_bad');
      CS.mount(feedback, h('div', { class: 'ls-fb-icon' }, CS.icon(r.ok ? 'check' : ok ? 'checkCircle' : 'close')),
        h('div', { class: 'ls-fb-main' }, h('div', { class: 'ls-fb-title' }, title), r.why ? CS.learnUi.rich(r.why, 'ls-fb-why') : null));
      feedback.hidden = false;
      skip.hidden = true;
      if (ok) { S.phase = 'next'; setPrimary(S.idx === steps.length - 1 ? t('ls_finish') : t('ls_continue'), true, 'ok'); }
      else { S.phase = 'retry'; setPrimary(t('ls_retry'), true, 'bad'); skip.hidden = false; paintSkip(); }
    }

    function advance() {
      if (S.finished) return;
      if (S.idx < steps.length - 1) {
        S.idx++;
        if (S.idx > S.max) S.max = S.idx;
        showStep('fwd');
        return;
      }
      finish();
    }

    function finish() {
      if (S.finished) return; /* footer handlers must never complete twice */
      if (S.step && S.step.destroy) S.step.destroy();
      S.finished = true;
      const res = CS.learn.complete(lesson.id, { right: S.right, asked: S.asked });
      paintBar();
      CS.mount(body, celebrate(lesson, track, res, S));
      body.scrollTop = 0;
      foot.className = 'ls-foot is-end';
      feedback.hidden = true;
      skip.hidden = true;
      const next = CS.learn.nextLesson();
      if (next && next.id !== lesson.id) {
        setPrimary(t('ls_next_lesson'), true);
        S.step = { check: null };
        S.phase = 'end';
        primary.onclick = () => { CS.haptic(); router.go('lesson', { id: next.id }, { replace: true }); };
        skip.hidden = false;
        skip.querySelector('.btn-label').textContent = t('ls_back_path');
        skip.onclick = () => router.back();
      } else {
        setPrimary(t('ls_back_path'), true);
        primary.onclick = () => router.back();
      }
    }

    requestAnimationFrame(() => showStep());
    return root;
  }

  function celebrate(lesson, track, res, S) {
    const pct = S.asked ? Math.round((S.right / S.asked) * 100) : 100;
    const confetti = h('div', { class: 'ls-confetti', 'aria-hidden': 'true' },
      Array.from({ length: 28 }, (_, i) => h('i', { style: { left: ((i * 37) % 100) + '%', animationDelay: ((i % 7) * 0.09) + 's', animationDuration: (1.6 + (i % 5) * 0.25) + 's' }, class: 'c' + (i % 5) })));
    const ring = h('div', { class: 'ls-ring', ref: (n) => n.style.setProperty('--p', String(pct)) },
      h('div', { class: 'ls-ring-in' }, h('b', {}, pct + '%'), h('span', {}, t('ls_score'))));
    const s = CS.learn.stats();
    const chips = [
      h('div', { class: 'ls-stat' }, CS.icon('bolt'), h('b', {}, '+' + (res ? res.xp : 0)), h('span', {}, 'XP')),
      h('div', { class: 'ls-stat' }, CS.icon('checkCircle'), h('b', {}, S.right + '/' + S.asked), h('span', {}, t('ls_correct'))),
      h('div', { class: 'ls-stat' }, CS.icon('flag'), h('b', {}, String(s.streak)), h('span', {}, t('lr_streak_short')))
    ];
    return h('div', { class: 'ls-end' }, confetti,
      ring,
      h('h2', { class: 'ls-end-title' }, res && res.perfect ? t('ls_end_perfect') : t('ls_end_title')),
      h('p', { class: 'ls-end-sub' }, t('ls_end_sub', { lesson: L(lesson.title) })),
      h('div', { class: 'ls-stats' }, chips),
      res && res.levelUp ? h('div', { class: 'ls-award level' }, ui.tile('trophy', 'amber'), h('div', {}, h('b', {}, t('lr_level_up')), h('span', {}, t('lr_level_n', { n: res.levelUp }) + ' · ' + t('lv_' + res.levelUp)))) : null,
      res ? res.medals.map((m) => h('div', { class: 'ls-award' }, ui.tile(m.icon, m.tint), h('div', {}, h('b', {}, t('lr_new_medal')), h('span', {}, medalName(m))))) : null);
  }

  function medalName(m) { return m.track ? t('md_track', { name: L(m.track.title) }) : t('md_' + m.id); }

  router.register('lesson', {
    tab: 'learn', noAppbar: true, immersive: true, flush: true,
    title: (p) => { const l = CS.learn.lesson(p.id); return l ? L(l.title) : t('tab_learn'); },
    render,
    /* Progress is saved on every step, so leaving never loses anything:
       no confirmation, just clean up the step (e.g. a live playground). */
    leave: async () => {
      const S = session;
      if (!S) return true;
      if (S.step && S.step.destroy) S.step.destroy();
      session = null;
      return true;
    }
  });

  CS.learnUi.medalName = medalName;
})();
