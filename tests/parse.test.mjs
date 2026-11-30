import test from 'node:test';
import assert from 'node:assert/strict';

import { fuseScore, fuzzyMatchTabs, parse } from '../core/parse.js';

const SAMPLE_TABS = [
  { id: 1, title: 'Amazon.in: Mechanical Keyboard', domain: 'amazon.in', category: 'shopping', url: 'https://amazon.in/kb', active: false, pinned: false, audible: false },
  { id: 2, title: 'Flipkart Deals', domain: 'flipkart.com', category: 'shopping', url: 'https://flipkart.com/deals', active: false, pinned: false, audible: false },
  { id: 3, title: 'Lofi Hip Hop Radio - Beats to Study', domain: 'youtube.com', category: 'video', url: 'https://youtube.com/watch?v=lofi', active: false, pinned: false, audible: true },
  { id: 4, title: 'Attention Is All You Need', domain: 'arxiv.org', category: 'research-pdf', url: 'https://arxiv.org/pdf/1706.03762.pdf', active: false, pinned: false, audible: false },
  { id: 5, title: 'LoRA: Low-Rank Adaptation', domain: 'arxiv.org', category: 'research-pdf', url: 'https://arxiv.org/pdf/2106.09685.pdf', active: false, pinned: false, audible: false },
  { id: 6, title: 'BERT Pre-training Paper', domain: 'arxiv.org', category: 'research-pdf', url: 'https://arxiv.org/pdf/1810.04805.pdf', active: false, pinned: false, audible: false },
  { id: 7, title: 'FlashAttention Paper', domain: 'arxiv.org', category: 'research-pdf', url: 'https://arxiv.org/pdf/2205.14135.pdf', active: false, pinned: false, audible: false },
  { id: 8, title: 'VoiceTab Repo', domain: 'github.com', category: 'dev', url: 'https://github.com/aditya/voicetab', active: true, pinned: false, audible: false }
];

test('parse handles category words like "close all shopping tabs"', () => {
  const plan = parse('close all shopping tabs', SAMPLE_TABS);
  assert.equal(plan.close.length, 1);
  assert.equal(plan.close[0].type, 'category');
  assert.equal(plan.close[0].category, 'shopping');
  assert.equal(plan.close[0].all, true);
  assert.deepEqual(plan.close[0].matchedTabIds, [1, 2]);
  assert.equal(plan.undo, false);
  assert.equal(plan.confirm, false);
});

test('parse handles domain names and bare known domain stems', () => {
  const planExplicit = parse('close flipkart.com', SAMPLE_TABS);
  assert.equal(planExplicit.close[0].type, 'domain');
  assert.equal(planExplicit.close[0].domain, 'flipkart.com');
  assert.deepEqual(planExplicit.close[0].matchedTabIds, [2]);

  const planStem = parse('switch to github', SAMPLE_TABS);
  assert.ok(planStem.focus);
  assert.equal(planStem.focus.type, 'domain');
  assert.equal(planStem.focus.domain, 'github.com');
  assert.deepEqual(planStem.focus.matchedTabIds, [8]);
});

test('parse handles counts like "the three PDFs"', () => {
  const plan = parse('group the three pdfs as thesis in purple', SAMPLE_TABS);
  assert.equal(plan.group.length, 1);
  assert.equal(plan.group[0].title, 'thesis');
  assert.equal(plan.group[0].color, 'purple');
  assert.equal(plan.group[0].queries[0].type, 'category');
  assert.equal(plan.group[0].queries[0].category, 'research-pdf');
  assert.equal(plan.group[0].queries[0].count, 3);
  assert.deepEqual(plan.group[0].queries[0].matchedTabIds, [4, 5, 6]);
});

test('fuseScore and fuzzyMatchTabs match typos and partial titles', () => {
  assert.equal(fuseScore('lofi', 'lofi'), 0);
  assert.ok(fuseScore('lofi', 'Lofi Hip Hop Radio - Beats to Study') < 0.2);
  assert.ok(fuseScore('attenton', 'Attention Is All You Need') <= 0.45);
  assert.ok(fuseScore('zzzzz', 'GitHub VoiceTab') > 0.7);

  const matches = fuzzyMatchTabs('attenton', SAMPLE_TABS);
  assert.equal(matches[0].id, 4);

  const keepPlan = parse('keep lofi and close amazon and flipkart', SAMPLE_TABS);
  assert.equal(keepPlan.keep.length, 1);
  assert.deepEqual(keepPlan.keep[0].matchedTabIds, [3]);
  assert.equal(keepPlan.close.length, 2);
  assert.deepEqual(keepPlan.close[0].matchedTabIds, [1]);
  assert.deepEqual(keepPlan.close[1].matchedTabIds, [2]);
});

test('parse handles undo and confirm flags', () => {
  const undoPlan = parse('undo');
  assert.equal(undoPlan.undo, true);
  assert.equal(undoPlan.confirm, false);

  const confirmPlan = parse('confirm');
  assert.equal(confirmPlan.confirm, true);
  assert.equal(confirmPlan.undo, false);
});

