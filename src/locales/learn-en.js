/* English strings: learn hub, lessons, reference, glossary, troubleshooting and search. */
'use strict';
CS.i18n.add('en', {
  /* Hub */
  lr_eyebrow: 'Learn to build', lr_intro: 'Short, hands-on lessons to build your own mini apps. Learn by tapping, at your own pace.',
  lr_level_n: 'Level {n}', lr_xp_to: '{xp} of {next} XP', lr_xp_max: '{xp} XP · top level',
  lr_streak_one: 'day', lr_streak_other: 'days', lr_streak_short: 'streak', lr_lessons: 'lessons', lr_medals: 'medals',
  lr_continue: 'Continue', lr_start: 'Start here', lr_tracks: 'Tracks', lr_lookup: 'Look it up',
  lr_resume: 'Pick up where you left off', lr_resume_short: 'Resume', lr_doing: 'in progress',
  lr_step_of: 'Step {n} of {total}', lr_step_short: 'Step {n}/{total}',
  lr_track_n: '{done} of {total} lessons', lr_track_done: 'Track complete', lr_done: 'completed',
  lr_min: '{n} min', lr_steps: '{n} steps', lr_challenges_one: '{n} challenge', lr_challenges_other: '{n} challenges', lr_go: 'Start',
  lr_look_reference: 'Reference', lr_look_reference_sub: 'HTML, CSS, JS, webxdc and blocks',
  lr_look_glossary: 'Glossary', lr_look_glossary_sub: 'Words explained simply',
  lr_look_trouble: 'Something is wrong', lr_look_trouble_sub: 'Common problems and fixes',
  lr_look_medals: 'Medals', lr_look_medals_sub: 'Your achievements',
  lr_medals_title: 'Medals', lr_medals_sub: '{got} of {total} earned',
  lr_level_up: 'Level up!', lr_new_medal: 'New medal',
  lv_1: 'Seed', lv_2: 'Spark', lv_3: 'Apprentice', lv_4: 'Talent', lv_5: 'Mastery', lv_6: 'Legend', lv_7: 'Star',

  /* Medals */
  md_first: 'First step', md_first_how: 'Finish your first lesson',
  md_five: 'Good pace', md_five_how: 'Finish 5 lessons',
  md_ten: 'Unstoppable', md_ten_how: 'Finish 10 lessons',
  md_perfect: 'Sharpshooter', md_perfect_how: 'Get every challenge right first time in 3 lessons',
  md_streak3: 'Consistency', md_streak3_how: 'Learn 3 days in a row',
  md_streak7: 'Golden week', md_streak7_how: 'Learn 7 days in a row',
  md_curious: 'Curiosity', md_curious_how: 'Open the reference and the glossary',
  md_all: 'Graduation', md_all_how: 'Finish every lesson',
  md_track: 'Track: {name}', md_track_how: 'Finish every lesson in this track',

  /* Lesson player */
  ls_missing: 'This lesson does not exist', ls_continue: 'Continue', ls_check: 'Check', ls_finish: 'Finish', ls_retry: 'Try again', ls_skip: 'Skip',
  ls_ok_1: 'Correct!', ls_ok_2: 'Well done!', ls_ok_3: 'Exactly!', ls_ok_4: 'That\u2019s it!',
  ls_soft: 'You made it!', ls_bad: 'Almost. Try again',
  ls_order_hint: 'Tap the pieces below in the right order',
  ls_live: 'Live', ls_reload: 'Restart', ls_save_app: 'Save as app', ls_saved_app: 'Saved to My apps', ls_try_app: 'Lesson example',
  ls_score: 'correct', ls_correct: 'challenges', ls_end_title: 'Lesson complete!', ls_end_perfect: 'Perfect, no mistakes!',
  ls_end_sub: 'You finished \u201c{lesson}\u201d.', ls_next_lesson: 'Next lesson', ls_back_path: 'Back to the track',
  ls_prev: 'Previous step', ls_next_step: 'Next',
  ls_steps_nav: 'Lesson steps', ls_step_of: 'Step {n} of {total}', ls_step_seen: 'seen', ls_step_current: 'current',
  ls_review: 'Review · score unchanged',
  ls_restart: 'Restart lesson', ls_restart_short: 'Restart', ls_restart_title: 'Restart this lesson?',
  ls_restart_body: 'You will start again from step 1. Your XP and medals stay.',

  /* Reference */
  rf_search: 'Search the reference', rf_count_one: '{n} entry', rf_count_other: '{n} entries', rf_related: 'Learn more',
  rf_cat_webxdc: 'Webxdc', rf_cat_html: 'HTML', rf_cat_css: 'CSS', rf_cat_js: 'JavaScript', rf_cat_blocks: 'Blocks',
  rf_fill: 'What you fill in', rf_where: 'You will find it in the Blocks tab, category \u201c{cat}\u201d.',
  rf_ptype_element: 'an element of the page', rf_ptype_value: 'a value', rf_ptype_text: 'a text', rf_ptype_number: 'a number',
  rf_ptype_var: 'a variable', rf_ptype_select: 'an option', rf_ptype_expr: 'an expression', rf_ptype_color: 'a colour', rf_ptype_func: 'a function',
  kind_tag_pl: 'Tags', kind_attr_pl: 'Attributes', kind_prop_pl: 'Properties', kind_keyword_pl: 'Keywords', kind_api_pl: 'Functions and objects',
  kind_webxdc_pl: 'Webxdc API', kind_snippet_pl: 'Editor shortcuts',
  all: 'All', clear: 'Clear',
  search_none: 'Nothing for \u201c{q}\u201d', search_none_body: 'Try another word or check the spelling.',

  /* Glossary */
  gl_search: 'Search for a word', gl_see: 'See also',

  /* Troubleshooting */
  ts_intro: 'Pick what is happening and follow the steps. Most problems are fixed in a minute.',
  ts_why: 'Why it happens', ts_fix: 'How to fix it', ts_lesson: 'Lesson: {title}',
  ts_area_test: 'While testing', ts_area_sync: 'Sharing data', ts_area_look: 'Looks', ts_area_files: 'Files and publishing',

  /* Search */
  rf_favs: 'Favorites', rf_recent: 'Recent', rf_kind_block: 'Block',
  rf_fav_add: 'Add to favorites', rf_fav_remove: 'Remove from favorites',
  rf_fav_added: 'Saved to favorites', rf_fav_removed: 'Removed from favorites',
  rf_copy_name: 'Copy name', rf_copy_example: 'Copy example',
  rf_try: 'Try it', rf_try_title: 'Preview', rf_try_note: 'Runs here, with no internet.',
  rf_try_demo: 'Sample text', rf_try_tap: 'Tap me', rf_try_out: 'Output', rf_try_none: 'No output yet.',
  rf_glossary: 'In the glossary: {term}', rf_in_ref: 'See in the reference: {name}',
  rf_more_one: 'Show 1 more', rf_more_other: 'Show {n} more', rf_showing: '{shown} of {n}',
  rf_clear_recent: 'Clear recent',
  srch_ph: 'Search apps, lessons, code\u2026', srch_ph_learn: 'Search lessons, code, words\u2026', srch_title_learn: 'Search Learn',
  srch_recent: 'Recent searches', srch_try: 'Try',
  srch_hint: 'Find your apps, lessons, the reference, blocks and tools from here.',
  srch_hint_learn: 'Search lessons, the reference, blocks, the glossary and common problems.',
  srch_g_projects: 'My apps', srch_g_lessons: 'Lessons', srch_g_reference: 'Reference', srch_g_blocks: 'Blocks',
  srch_g_glossary: 'Glossary', srch_g_problems: 'Common problems', srch_g_studio: 'Studio', srch_g_tools: 'Tools',
  srch_more_one: 'Show {n} more', srch_more_other: 'Show {n} more', srch_less: 'Show less'
});
