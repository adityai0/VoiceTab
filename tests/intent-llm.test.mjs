import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LlmIntentAdapter,
  buildCompactTabList,
  detectPromptApi,
  isPromptApiAvailable,
  validatePlannerOutput
} from '../adapters/intent-llm.js';

const TABS = [
  {
    id: 1,
    title: 'Amazon Shopping Cart',
    url: 'https://amazon.in/cart',
    domain: 'amazon.in',
    category: 'shopping',
    active: false,
    pinned: false,
    audible: false
  },
  {
    id: 2,
    title: 'Lofi Hip Hop Radio',
    url: 'https://youtube.com/watch?v=lofi',
    domain: 'youtube.com',
    category: 'video',
    active: false,
    pinned: false,
    audible: true
  },
  {
    id: 3,
    title: 'Project Notes - Google Docs',
    url: 'https://docs.google.com/document/d/abc/edit',
    domain: 'docs.google.com',
    category: 'docs',
    active: false,
    pinned: false,
    audible: false
  }
];

test('detectPromptApi and isPromptApiAvailable check LanguageModel and ai.languageModel locally', async () => {
  assert.equal(detectPromptApi({}), null);
  assert.equal(await isPromptApiAvailable({}), false);

  const modern = {
    LanguageModel: {
      availability: async () => 'available',
      create: async () => ({})
    }
  };
  assert.equal(detectPromptApi(modern).kind, 'LanguageModel');
  assert.equal(await isPromptApiAvailable(modern), true);

  const downloadableOnly = {
    LanguageModel: {
      availability: async () => 'after-download',
      create: async () => ({})
    }
  };
  assert.equal(await isPromptApiAvailable(downloadableOnly), false);

  const legacy = {
    ai: {
      languageModel: {
        capabilities: async () => ({ available: 'readily' }),
        create: async () => ({})
      }
    }
  };
  assert.equal(detectPromptApi(legacy).kind, 'ai.languageModel');
  assert.equal(await isPromptApiAvailable(legacy), true);
});

test('buildCompactTabList keeps compact fields only', () => {
  const compact = buildCompactTabList(TABS);
  assert.equal(compact.length, 3);
  assert.deepEqual(Object.keys(compact[0]).sort(), [
    'active',
    'audible',
    'category',
    'domain',
    'id',
    'pinned',
    'title'
  ]);
});

test('validatePlannerOutput enforces schema, real tab IDs, keep-beats-close, and risky confirmation', () => {
  const valid = validatePlannerOutput(
    {
      close_tab_ids: [1, 2, 3],
      group_tab_ids: [],
      group_title: null,
      group_color: null,
      keep_tab_ids: [2],
      voice_feedback: 'Closing 2 tabs including editor.',
      needs_confirmation: false,
      ambiguity: null
    },
    TABS
  );

  // keep (2) beats close, and risky tab (3) forces needs_confirmation = true
  assert.deepEqual(valid.keep_tab_ids, [2]);
  assert.deepEqual(valid.close_tab_ids, [1, 3]);
  assert.equal(valid.needs_confirmation, true);

  // Reject hallucinated tab ID
  assert.throws(() => {
    validatePlannerOutput(
      {
        close_tab_ids: [999],
        group_tab_ids: [],
        group_title: null,
        group_color: null,
        keep_tab_ids: [],
        voice_feedback: 'Closing tab.',
        needs_confirmation: false,
        ambiguity: null
      },
      TABS
    );
  }, /unknown tab id/);
});

test('LlmIntentAdapter uses Prompt API when enabled & valid, and falls back to rule-based on failure', async () => {
  let destroyed = false;
  const mockGlobal = {
    LanguageModel: {
      availability: async () => 'available',
      create: async () => ({
        prompt: async () =>
          JSON.stringify({
            close_tab_ids: [1],
            group_tab_ids: [],
            group_title: null,
            group_color: null,
            keep_tab_ids: [],
            voice_feedback: 'Closing shopping tab.',
            needs_confirmation: false,
            ambiguity: null
          }),
        destroy: () => {
          destroyed = true;
        }
      })
    }
  };

  const adapter = new LlmIntentAdapter({ globalScope: mockGlobal });
  const okRes = await adapter.parse('get rid of shopping', { tabs: TABS, enabled: true });
  assert.equal(okRes.source, 'prompt-api');
  assert.deepEqual(okRes.plan.close_tab_ids, [1]);
  assert.equal(destroyed, true);

  // Disabled setting uses rule-based directly
  const disabledRes = await adapter.parse('close all shopping tabs', { tabs: TABS, enabled: false });
  assert.equal(disabledRes.source, 'rule-based');
  assert.deepEqual(disabledRes.plan.close_tab_ids, [1]);

  // Invalid JSON or hallucinated ID falls back to rule-based
  const brokenGlobal = {
    LanguageModel: {
      availability: async () => 'available',
      create: async () => ({
        prompt: async () => 'not valid json at all',
        destroy: () => {}
      })
    }
  };
  const fallbackAdapter = new LlmIntentAdapter({ globalScope: brokenGlobal });
  const fallbackRes = await fallbackAdapter.parse('close all shopping tabs', {
    tabs: TABS,
    enabled: true
  });
  assert.equal(fallbackRes.source, 'rule-based');
  assert.deepEqual(fallbackRes.plan.close_tab_ids, [1]);
});

