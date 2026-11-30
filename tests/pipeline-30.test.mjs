import test from 'node:test';
import assert from 'node:assert/strict';

import { normalize } from '../core/normalize.js';
import { parse } from '../core/parse.js';
import { buildPlan } from '../core/plan.js';

const STUDENT_DEV_TABS = [
  { id: 1, title: 'Amazon.in: Laptop Stand', url: 'https://amazon.in/stand', domain: 'amazon.in', category: 'shopping', pinned: false, audible: false, active: false },
  { id: 2, title: 'Flipkart Big Sale', url: 'https://flipkart.com/sale', domain: 'flipkart.com', category: 'shopping', pinned: false, audible: false, active: false },
  { id: 3, title: 'Myntra Shoes', url: 'https://myntra.com/shoes', domain: 'myntra.com', category: 'shopping', pinned: false, audible: false, active: false },
  { id: 4, title: 'Lofi Beats Radio', url: 'https://youtube.com/watch?v=lofi', domain: 'youtube.com', category: 'video', pinned: false, audible: true, active: false },
  { id: 5, title: 'YouTube DSA Lecture', url: 'https://youtube.com/watch?v=dsa', domain: 'youtube.com', category: 'video', pinned: false, audible: false, active: false },
  { id: 6, title: 'Spotify Study Mix', url: 'https://open.spotify.com/playlist/1', domain: 'open.spotify.com', category: 'music', pinned: false, audible: true, active: false },
  { id: 7, title: 'Reddit r/developersIndia', url: 'https://reddit.com/r/developersIndia', domain: 'reddit.com', category: 'social', pinned: false, audible: false, active: false },
  { id: 8, title: 'Instagram Feed', url: 'https://instagram.com/', domain: 'instagram.com', category: 'social', pinned: false, audible: false, active: false },
  { id: 9, title: 'Attention Is All You Need', url: 'https://arxiv.org/pdf/1706.03762.pdf', domain: 'arxiv.org', category: 'research-pdf', pinned: false, audible: false, active: false },
  { id: 10, title: 'LoRA Paper PDF', url: 'https://arxiv.org/pdf/2106.09685.pdf', domain: 'arxiv.org', category: 'research-pdf', pinned: false, audible: false, active: false },
  { id: 11, title: 'BERT Paper PDF', url: 'https://arxiv.org/pdf/1810.04805.pdf', domain: 'arxiv.org', category: 'research-pdf', pinned: false, audible: false, active: false },
  { id: 12, title: 'FlashAttention PDF', url: 'https://arxiv.org/pdf/2205.14135.pdf', domain: 'arxiv.org', category: 'research-pdf', pinned: false, audible: false, active: false },
  { id: 13, title: 'VoiceTab Repo', url: 'https://github.com/aditya/voicetab', domain: 'github.com', category: 'dev', pinned: true, audible: false, active: true },
  { id: 14, title: 'Two Sum - LeetCode', url: 'https://leetcode.com/problems/two-sum/', domain: 'leetcode.com', category: 'dev', pinned: false, audible: false, active: false },
  { id: 15, title: 'Thesis Draft - Google Docs', url: 'https://docs.google.com/document/d/1/edit', domain: 'docs.google.com', category: 'docs', pinned: false, audible: false, active: false },
  { id: 16, title: 'Internshala Web Dev', url: 'https://internshala.com/internships', domain: 'internshala.com', category: 'jobs', pinned: false, audible: false, active: false },
  { id: 17, title: 'React Hooks Guide', url: 'https://react.dev/reference/react', domain: 'react.dev', category: 'docs', pinned: false, audible: false, active: false },
  { id: 18, title: 'React Router Docs', url: 'https://reactrouter.com/home', domain: 'reactrouter.com', category: 'docs', pinned: false, audible: false, active: false }
];

const THIRTY_PIPELINE_CASES = [
  // 1-6: Category & domain actions
  {
    phrase: 'close all shopping tabs',
    normalized: 'close all shopping',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [1, 2, 3])
  },
  {
    phrase: 'um close all social tabs yaar',
    normalized: 'close all social',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [7, 8])
  },
  {
    phrase: 'like close flipkart.com bhai',
    normalized: 'close flipkart.com',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [2])
  },
  {
    phrase: 'close amazon and myntra',
    normalized: 'close amazon and myntra',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [1, 3])
  },
  {
    phrase: 'close all video tabs',
    normalized: 'close all video',
    // Tab 4 is audible, so category close protects it and closes only tab 5
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [5])
  },
  {
    phrase: 'close jobs tabs please',
    normalized: 'close jobs',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [16])
  },

  // 7-14: Hinglish verbs (band karo, hatao, rakho, discard, nikalo, kholo)
  {
    phrase: 'instagram band karo yaar',
    normalized: 'close instagram',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [8])
  },
  {
    phrase: 'band karo reddit',
    normalized: 'close reddit',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [7])
  },
  {
    phrase: 'bhai amazon hatao',
    normalized: 'close amazon',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [1])
  },
  {
    phrase: 'hatao the myntra tab',
    normalized: 'close myntra',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [3])
  },
  {
    phrase: 'discard flipkart',
    normalized: 'close flipkart',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [2])
  },
  {
    phrase: 'internshala nikalo bhai',
    normalized: 'close internshala',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [16])
  },
  {
    phrase: 'spotify rakho yaar',
    normalized: 'keep spotify',
    check: (_intent, plan) => {
      assert.deepEqual(plan.keep_tab_ids, [6]);
      assert.deepEqual(plan.close_tab_ids, []);
    }
  },
  {
    phrase: 'github kholo',
    normalized: 'open github',
    check: (intent, plan) => {
      assert.deepEqual(intent.focus.matchedTabIds, [13]);
      assert.equal(plan.ambiguity, null);
    }
  },

  // 15-21: Self-corrections ("actually", "no wait", "nahi") including "actually keep the music"
  {
    phrase: 'close youtube, actually keep the music',
    normalized: 'keep music and close youtube',
    check: (_intent, plan) => {
      assert.deepEqual(plan.keep_tab_ids, [6]);
      assert.deepEqual(plan.close_tab_ids, [4, 5]);
      assert.equal(plan.needs_confirmation, true);
    }
  },
  {
    phrase: 'close youtube, actually keep the lofi tab',
    normalized: 'keep lofi and close youtube',
    check: (_intent, plan) => {
      assert.deepEqual(plan.keep_tab_ids, [4]);
      assert.deepEqual(plan.close_tab_ids, [5]);
      assert.equal(plan.needs_confirmation, false);
    }
  },
  {
    phrase: 'close amazon no wait close flipkart',
    normalized: 'close flipkart',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [2])
  },
  {
    phrase: 'reddit band karo nahi keep spotify',
    normalized: 'keep spotify',
    check: (_intent, plan) => {
      assert.deepEqual(plan.keep_tab_ids, [6]);
      assert.deepEqual(plan.close_tab_ids, []);
    }
  },
  {
    phrase: 'close amazon actually myntra',
    normalized: 'close myntra',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [3])
  },
  {
    phrase: 'close reddit, actually keep it',
    normalized: 'keep reddit',
    check: (_intent, plan) => {
      assert.deepEqual(plan.keep_tab_ids, [7]);
      assert.deepEqual(plan.close_tab_ids, []);
    }
  },
  {
    phrase: 'um close youtube, no wait actually close social',
    normalized: 'close social',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [7, 8])
  },

  // 22-26: Compound keep-beats-close, counts ("the three PDFs"), grouping, fuzzy typos
  {
    phrase: 'keep lofi and close youtube',
    normalized: 'keep lofi and close youtube',
    check: (_intent, plan) => {
      assert.deepEqual(plan.keep_tab_ids, [4]);
      assert.deepEqual(plan.close_tab_ids, [5]);
    }
  },
  {
    phrase: 'group the three pdfs as thesis in purple',
    normalized: 'group three pdfs as thesis in purple',
    check: (_intent, plan) => {
      assert.deepEqual(plan.group_tab_ids, [9, 10, 11]);
      assert.equal(plan.group_title, 'thesis');
      assert.equal(plan.group_color, 'purple');
    }
  },
  {
    phrase: 'group dev tabs as coding in blue',
    normalized: 'group dev tabs as coding in blue',
    check: (_intent, plan) => {
      assert.deepEqual(plan.group_tab_ids, [13, 14]);
      assert.equal(plan.group_title, 'coding');
      assert.equal(plan.group_color, 'blue');
    }
  },
  {
    phrase: 'close attenton',
    normalized: 'close attenton',
    check: (_intent, plan) => assert.deepEqual(plan.close_tab_ids, [9])
  },
  {
    phrase: 'switch to internshala',
    normalized: 'switch to internshala',
    check: (intent, plan) => {
      assert.deepEqual(intent.focus.matchedTabIds, [16]);
      assert.equal(plan.ambiguity, null);
    }
  },

  // 27-30: Safety rules (risky tabs, ambiguity, undo, confirm)
  {
    phrase: 'close docs.google.com',
    normalized: 'close docs.google.com',
    check: (_intent, plan) => {
      assert.deepEqual(plan.close_tab_ids, [15]);
      assert.equal(plan.needs_confirmation, true);
    }
  },
  {
    phrase: 'close leetcode',
    normalized: 'close leetcode',
    check: (_intent, plan) => {
      assert.deepEqual(plan.close_tab_ids, [14]);
      assert.equal(plan.needs_confirmation, true);
    }
  },
  {
    phrase: 'close react',
    normalized: 'close react',
    check: (_intent, plan) => {
      assert.deepEqual(plan.close_tab_ids, []);
      assert.ok(plan.ambiguity);
      assert.equal(plan.ambiguity.candidates.length, 2);
    }
  },
  {
    phrase: 'wapas lao bhai',
    normalized: 'undo',
    check: (intent, plan) => {
      assert.equal(intent.undo, true);
      assert.deepEqual(plan.close_tab_ids, []);
    }
  }
];

test('30-phrase end-to-end suite passes normalize -> parse -> plan', () => {
  assert.equal(THIRTY_PIPELINE_CASES.length, 30);

  for (const tc of THIRTY_PIPELINE_CASES) {
    const norm = normalize(tc.phrase);
    assert.equal(norm, tc.normalized, `Normalize failed for "${tc.phrase}"`);

    const intent = parse(norm, STUDENT_DEV_TABS);
    const plan = buildPlan(STUDENT_DEV_TABS, intent);

    assert.ok(
      plan.voice_feedback.split(/\s+/).filter(Boolean).length < 20,
      `Feedback exceeded 19 words for "${tc.phrase}": ${plan.voice_feedback}`
    );

    tc.check(intent, plan);
  }
});
