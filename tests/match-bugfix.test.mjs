import test from 'node:test';
import assert from 'node:assert/strict';

import { ALIASES, cleanQuery, tabMatches } from '../core/match.js';
import { normalize } from '../core/normalize.js';
import { parse } from '../core/parse.js';
import { buildPlan } from '../core/plan.js';

function runPipeline(phrase, tabs) {
  const norm = normalize(phrase);
  const intent = parse(norm, tabs);
  return buildPlan(tabs, intent);
}

test('tabMatches checks title, url, domain, category, and ALIASES', () => {
  const ghTab = {
    id: 1,
    title: 'voicetab/extension: Voice tab manager',
    url: 'https://github.com/voicetab/extension',
    domain: 'github.com',
    category: 'dev'
  };
  const gistTab = {
    id: 2,
    title: 'Snippet',
    url: 'https://gist.github.com/user/123',
    domain: 'gist.github.com',
    category: 'dev'
  };

  assert.ok(ALIASES.github.includes('github.com'));
  assert.ok(ALIASES.github.includes('gist.github.com'));
  assert.equal(cleanQuery('close github tab'), 'github');
  assert.equal(cleanQuery('close my those github tabs yaar'), 'github');
  assert.equal(tabMatches(ghTab, 'github'), true);
  assert.equal(tabMatches(gistTab, 'github'), true);
  assert.equal(tabMatches(ghTab, 'dev'), true);
  assert.equal(tabMatches(ghTab, 'flipkart'), false);
});

test('"close github" matches tab titled "voicetab/extension: Voice tab manager" at github.com', () => {
  const tabs = [
    {
      id: 101,
      title: 'voicetab/extension: Voice tab manager',
      url: 'https://github.com/voicetab/extension',
      domain: 'github.com',
      category: 'dev',
      pinned: false,
      audible: false,
      active: false
    }
  ];

  const plan = runPipeline('close github', tabs);
  assert.deepEqual(plan.close_tab_ids, [101]);
  assert.equal(plan.ambiguity, null);
});

test('"close github tab" matches github.com tab', () => {
  const tabs = [
    {
      id: 102,
      title: 'voicetab/extension: Voice tab manager',
      url: 'https://github.com/voicetab/extension',
      domain: 'github.com',
      category: 'dev',
      pinned: false,
      audible: false,
      active: false
    }
  ];

  const plan = runPipeline('close github tab', tabs);
  assert.deepEqual(plan.close_tab_ids, [102]);
});

test('"github band karo" matches github.com tab', () => {
  const tabs = [
    {
      id: 103,
      title: 'voicetab/extension: Voice tab manager',
      url: 'https://github.com/voicetab/extension',
      domain: 'github.com',
      category: 'dev',
      pinned: false,
      audible: false,
      active: false
    }
  ];

  const plan = runPipeline('github band karo', tabs);
  assert.deepEqual(plan.close_tab_ids, [103]);
});

test('"close youtube, actually keep lofi" with two youtube.com tabs closes the non-lofi one only', () => {
  const tabs = [
    {
      id: 201,
      title: 'Lofi Hip Hop Radio - Beats to Relax/Study to',
      url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
      domain: 'youtube.com',
      category: 'video',
      pinned: false,
      audible: true,
      active: false
    },
    {
      id: 202,
      title: 'Binary Trees in C++ - Lecture 14',
      url: 'https://www.youtube.com/watch?v=abc123',
      domain: 'youtube.com',
      category: 'video',
      pinned: false,
      audible: false,
      active: false
    }
  ];

  const plan = runPipeline('close youtube, actually keep lofi', tabs);
  assert.deepEqual(plan.keep_tab_ids, [201]);
  assert.deepEqual(plan.close_tab_ids, [202]);
  assert.equal(plan.needs_confirmation, false);
});

test('"close the compiler tab" with 3 matches returns ambiguity', () => {
  const tabs = [
    { id: 301, title: 'Online C++ Compiler', url: 'https://programiz.com/cpp-compiler', domain: 'programiz.com', category: 'dev', pinned: false, audible: false, active: false },
    { id: 302, title: 'Rust Playground Compiler', url: 'https://play.rust-lang.org/', domain: 'play.rust-lang.org', category: 'dev', pinned: false, audible: false, active: false },
    { id: 303, title: 'Compiler Design Notes', url: 'https://geeksforgeeks.org/compiler-design', domain: 'geeksforgeeks.org', category: 'dev', pinned: false, audible: false, active: false }
  ];

  const plan = runPipeline('close the compiler tab', tabs);
  assert.deepEqual(plan.close_tab_ids, []);
  assert.ok(plan.ambiguity);
  assert.equal(plan.ambiguity.action, 'close');
  assert.equal(plan.ambiguity.candidates.length, 3);
});

test('active tab named explicitly closes it; pinned/audible named explicitly requires confirmation', () => {
  const tabs = [
    {
      id: 401,
      title: 'voicetab/extension: Voice tab manager',
      url: 'https://github.com/voicetab/extension',
      domain: 'github.com',
      category: 'dev',
      pinned: false,
      audible: false,
      active: true
    },
    {
      id: 402,
      title: 'Flipkart Big Billion',
      url: 'https://flipkart.com',
      domain: 'flipkart.com',
      category: 'shopping',
      pinned: true,
      audible: false,
      active: false
    }
  ];

  const activePlan = runPipeline('close github', tabs);
  assert.deepEqual(activePlan.close_tab_ids, [401]);
  assert.equal(activePlan.needs_confirmation, false);

  const pinnedPlan = runPipeline('close flipkart', tabs);
  assert.deepEqual(pinnedPlan.close_tab_ids, [402]);
  assert.equal(pinnedPlan.needs_confirmation, true);
});

test('no-match feedback lists up to top 5 open domains', () => {
  const tabs = [
    { id: 1, title: 'GitHub', url: 'https://github.com', domain: 'github.com', category: 'dev' },
    { id: 2, title: 'YouTube', url: 'https://youtube.com', domain: 'youtube.com', category: 'video' }
  ];

  const plan = runPipeline('close jira', tabs);
  assert.deepEqual(plan.close_tab_ids, []);
  assert.match(plan.voice_feedback, /No tab matched 'jira'\. Open tabs: github\.com, youtube\.com/);
});

