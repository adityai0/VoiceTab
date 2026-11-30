import test from 'node:test';
import assert from 'node:assert/strict';

import { parse } from '../core/parse.js';
import { buildPlan, isRiskyTab } from '../core/plan.js';

const EXPECTED_KEYS = [
  'ambiguity',
  'close_tab_ids',
  'group_color',
  'group_tab_ids',
  'group_title',
  'keep_tab_ids',
  'needs_confirmation',
  'voice_feedback'
];

const BASE_TABS = [
  { id: 1, title: 'Amazon Shopping', url: 'https://amazon.in/cart', domain: 'amazon.in', category: 'shopping', pinned: false, audible: false, active: false },
  { id: 2, title: 'Flipkart Electronics', url: 'https://flipkart.com/tv', domain: 'flipkart.com', category: 'shopping', pinned: true, audible: false, active: false },
  { id: 3, title: 'Myntra Sale', url: 'https://myntra.com/sale', domain: 'myntra.com', category: 'shopping', pinned: false, audible: false, active: true },
  { id: 4, title: 'Lofi Hip Hop', url: 'https://youtube.com/watch?v=lofi', domain: 'youtube.com', category: 'video', pinned: false, audible: true, active: false },
  { id: 5, title: 'YouTube Shorts', url: 'https://youtube.com/shorts/abc', domain: 'youtube.com', category: 'video', pinned: false, audible: false, active: false },
  { id: 6, title: 'Project Notes - Google Docs', url: 'https://docs.google.com/document/d/abc/edit', domain: 'docs.google.com', category: 'docs', pinned: false, audible: false, active: false },
  { id: 7, title: 'Notebook - Google Colab', url: 'https://colab.research.google.com/drive/xyz', domain: 'colab.research.google.com', category: 'dev', pinned: false, audible: false, active: false },
  { id: 8, title: 'Two Sum - LeetCode', url: 'https://leetcode.com/problems/two-sum/', domain: 'leetcode.com', category: 'dev', pinned: false, audible: false, active: false },
  { id: 9, title: 'New Issue · VoiceTab', url: 'https://github.com/aditya/voicetab/issues/new', domain: 'github.com', category: 'dev', pinned: false, audible: false, active: false },
  { id: 10, title: 'SQL Editor - Supabase', url: 'https://supabase.com/dashboard/project/abc/sql/1', domain: 'supabase.com', category: 'dev', pinned: false, audible: false, active: false }
];

test('buildPlan returns exact 8-key schema and voice_feedback under 20 words', () => {
  const plan = buildPlan(BASE_TABS, parse('close all shopping tabs'));
  assert.deepEqual(Object.keys(plan).sort(), EXPECTED_KEYS);
  assert.ok(plan.voice_feedback.split(/\s+/).filter(Boolean).length < 20);
});

test('keep always beats close', () => {
  const intent = parse('keep lofi and close youtube');
  const plan = buildPlan(BASE_TABS, intent);

  assert.deepEqual(plan.keep_tab_ids, [4]);
  assert.deepEqual(plan.close_tab_ids, [5]);
});

test('never closes pinned, audible, or active tabs unless explicitly named', () => {
  // Category close protects pinned (#2) and active (#3), closing only #1
  const catPlan = buildPlan(BASE_TABS, parse('close all shopping tabs'));
  assert.deepEqual(catPlan.close_tab_ids, [1]);

  // Category video protects audible (#4), closing only #5
  const videoPlan = buildPlan(BASE_TABS, parse('close all video tabs'));
  assert.deepEqual(videoPlan.close_tab_ids, [5]);

  // Explicitly naming "lofi" allows closing audible tab #4
  const explicitPlan = buildPlan(BASE_TABS, parse('close lofi'));
  assert.deepEqual(explicitPlan.close_tab_ids, [4]);
});

test('isRiskyTab flags Docs, Colab, LeetCode, GitHub new-issue, Supabase SQL, and form inputs', () => {
  assert.equal(isRiskyTab(BASE_TABS[5]), true); // Docs
  assert.equal(isRiskyTab(BASE_TABS[6]), true); // Colab
  assert.equal(isRiskyTab(BASE_TABS[7]), true); // LeetCode
  assert.equal(isRiskyTab(BASE_TABS[8]), true); // GitHub new-issue
  assert.equal(isRiskyTab(BASE_TABS[9]), true); // Supabase SQL
  assert.equal(isRiskyTab({ id: 99, url: 'https://example.com', title: 'Form', hasFormInput: true }), true);
  assert.equal(isRiskyTab(BASE_TABS[0]), false);
});

test('requires confirmation when closing any risky tab or more than 10 tabs', () => {
  const riskyPlan = buildPlan(BASE_TABS, parse('close docs.google.com'));
  assert.deepEqual(riskyPlan.close_tab_ids, [6]);
  assert.equal(riskyPlan.needs_confirmation, true);

  const manyTabs = Array.from({ length: 12 }, (_, idx) => ({
    id: 100 + idx,
    title: `Shop Item ${idx}`,
    url: `https://amazon.in/item-${idx}`,
    domain: 'amazon.in',
    category: 'shopping',
    pinned: false,
    audible: false,
    active: false
  }));

  const bulkPlan = buildPlan(manyTabs, parse('close all shopping tabs'));
  assert.equal(bulkPlan.close_tab_ids.length, 12);
  assert.equal(bulkPlan.needs_confirmation, true);

  const safePlan = buildPlan(manyTabs.slice(0, 10), parse('close all shopping tabs'));
  assert.equal(safePlan.close_tab_ids.length, 10);
  assert.equal(safePlan.needs_confirmation, false);
});

test('returns ambiguity instead of acting when a query matches multiple tabs ambiguously', () => {
  const dupTabs = [
    { id: 21, title: 'React Hooks Guide', url: 'https://react.dev/hooks', domain: 'react.dev', category: 'docs', pinned: false, audible: false, active: false },
    { id: 22, title: 'React Router Docs', url: 'https://reactrouter.com/docs', domain: 'reactrouter.com', category: 'docs', pinned: false, audible: false, active: false }
  ];

  const closeAmbiguous = buildPlan(dupTabs, parse('close react'));
  assert.deepEqual(closeAmbiguous.close_tab_ids, []);
  assert.ok(closeAmbiguous.ambiguity);
  assert.equal(closeAmbiguous.ambiguity.action, 'close');
  assert.equal(closeAmbiguous.ambiguity.candidates.length, 2);

  const focusAmbiguous = buildPlan(BASE_TABS, parse('switch to youtube'));
  assert.ok(focusAmbiguous.ambiguity);
  assert.equal(focusAmbiguous.ambiguity.action, 'focus');
  assert.equal(focusAmbiguous.ambiguity.candidates.length, 2);
});

test('builds group plan cleanly', () => {
  const groupPlan = buildPlan(BASE_TABS, parse('group dev tabs as coding in blue'));
  assert.deepEqual(groupPlan.group_tab_ids, [7, 8, 9, 10]);
  assert.equal(groupPlan.group_title, 'coding');
  assert.equal(groupPlan.group_color, 'blue');
  assert.equal(groupPlan.ambiguity, null);
});

