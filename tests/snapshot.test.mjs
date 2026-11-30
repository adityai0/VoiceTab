import test from 'node:test';
import assert from 'node:assert/strict';

import { STORAGE_KEYS } from '../core/constants.js';
import {
  categorizeTab,
  extractDomain,
  getDomainCategoryMap,
  getTabSnapshot,
  removeDomainCategory,
  resetDomainCategoryMap,
  setDomainCategory
} from '../core/snapshot.js';

function createMockChrome(tabs = [], initialStorage = {}) {
  const store = { ...initialStorage };
  const queryCalls = [];

  return {
    queryCalls,
    tabs: {
      async query(queryInfo) {
        queryCalls.push(queryInfo);
        return tabs;
      }
    },
    storage: {
      local: {
        async get(key) {
          if (typeof key === 'string') {
            return key in store ? { [key]: store[key] } : {};
          }
          return { ...store };
        },
        async set(obj) {
          Object.assign(store, obj);
        },
        async remove(key) {
          delete store[key];
        }
      }
    }
  };
}

test('extractDomain strips www and handles special URLs', () => {
  assert.equal(extractDomain('https://www.github.com/openai/repo'), 'github.com');
  assert.equal(extractDomain('https://music.youtube.com/watch?v=123'), 'music.youtube.com');
  assert.equal(extractDomain('http://localhost:3000/app'), 'localhost');
  assert.equal(extractDomain('file:///C:/notes/lecture.pdf'), 'local-file');
  assert.equal(extractDomain(''), '');
});

test('categorizeTab maps all 8 categories and detects PDFs', () => {
  assert.equal(categorizeTab({ url: 'https://www.reddit.com/r/developersIndia' }), 'social');
  assert.equal(categorizeTab({ url: 'https://www.flipkart.com/laptop' }), 'shopping');
  assert.equal(categorizeTab({ url: 'https://www.youtube.com/watch?v=1' }), 'video');
  assert.equal(categorizeTab({ url: 'https://github.com/user/project' }), 'dev');
  assert.equal(categorizeTab({ url: 'https://developer.mozilla.org/en-US/' }), 'docs');
  assert.equal(categorizeTab({ url: 'https://arxiv.org/abs/2401.00001' }), 'research-pdf');
  assert.equal(categorizeTab({ url: 'https://nptel.ac.in/notes/week1.pdf' }), 'research-pdf');
  assert.equal(categorizeTab({ url: 'https://music.youtube.com/' }), 'music');
  assert.equal(categorizeTab({ url: 'https://internshala.com/internships' }), 'jobs');
  assert.equal(categorizeTab({ url: 'https://example.org/page' }), 'other');
});

test('getTabSnapshot queries currentWindow and returns expected shape', async () => {
  const mockTabs = [
    {
      id: 11,
      title: 'GitHub - VoiceTab',
      url: 'https://github.com/aditya/voicetab',
      favIconUrl: 'https://github.com/favicon.ico',
      audible: false,
      pinned: true,
      active: true,
      groupId: 2,
      lastAccessed: 1732980000000
    },
    {
      id: 12,
      title: 'Attention Is All You Need',
      url: 'https://university.edu/papers/attention.pdf',
      audible: false,
      pinned: false,
      active: false,
      groupId: -1
    }
  ];

  const mockChrome = createMockChrome(mockTabs);
  const snapshot = await getTabSnapshot(mockChrome);

  assert.deepEqual(mockChrome.queryCalls, [{ currentWindow: true }]);
  assert.equal(snapshot.length, 2);

  assert.deepEqual(snapshot[0], {
    id: 11,
    title: 'GitHub - VoiceTab',
    url: 'https://github.com/aditya/voicetab',
    domain: 'github.com',
    favIconUrl: 'https://github.com/favicon.ico',
    audible: false,
    pinned: true,
    active: true,
    groupId: 2,
    lastAccessed: 1732980000000,
    category: 'dev'
  });

  assert.deepEqual(snapshot[1], {
    id: 12,
    title: 'Attention Is All You Need',
    url: 'https://university.edu/papers/attention.pdf',
    domain: 'university.edu',
    favIconUrl: '',
    audible: false,
    pinned: false,
    active: false,
    groupId: -1,
    lastAccessed: null,
    category: 'research-pdf'
  });
});

test('getTabSnapshot targets lastFocused normal windowId when popup listen window is focused', async () => {
  const windowQueryArgs = [];
  const lastFocusedCalls = [];
  const mockChrome = {
    windows: {
      async getLastFocused(opts) {
        lastFocusedCalls.push(opts);
        return { id: 42, type: 'normal' };
      }
    },
    tabs: {
      async query(arg) {
        windowQueryArgs.push(arg);
        return [
          {
            id: 7,
            title: 'voicetab/extension: Voice tab manager',
            url: 'https://github.com/voicetab/extension',
            active: true,
            pinned: false,
            audible: false,
            groupId: -1
          },
          {
            id: 8,
            title: 'Extensions',
            url: 'chrome://extensions',
            active: false,
            pinned: false,
            audible: false,
            groupId: -1
          }
        ];
      }
    },
    storage: {
      local: {
        async get() {
          return {};
        }
      }
    }
  };

  const snapshot = await getTabSnapshot(mockChrome);
  assert.deepEqual(lastFocusedCalls, [{ windowTypes: ['normal'] }]);
  assert.deepEqual(windowQueryArgs, [{ windowId: 42 }]);
  assert.equal(snapshot[0].domain, 'github.com');
  assert.equal(snapshot[1].domain, 'extensions');
});

test('domain map is editable via storage and overrides defaults', async () => {
  const mockChrome = createMockChrome([
    {
      id: 5,
      title: 'YouTube Study Lecture',
      url: 'https://www.youtube.com/watch?v=dsa',
      audible: true,
      pinned: false,
      active: true,
      groupId: -1,
      lastAccessed: 12345
    },
    {
      id: 6,
      title: 'Coursera Course',
      url: 'https://www.coursera.org/learn/ml',
      audible: false,
      pinned: false,
      active: false,
      groupId: -1,
      lastAccessed: 12340
    }
  ]);

  await setDomainCategory('youtube.com', 'docs', mockChrome);
  await setDomainCategory('www.coursera.org', 'docs', mockChrome);

  const merged = await getDomainCategoryMap(mockChrome);
  assert.equal(merged['youtube.com'], 'docs');
  assert.equal(merged['coursera.org'], 'docs');

  let snapshot = await getTabSnapshot(mockChrome);
  assert.equal(snapshot[0].category, 'docs');
  assert.equal(snapshot[1].category, 'docs');

  await removeDomainCategory('youtube.com', mockChrome);
  snapshot = await getTabSnapshot(mockChrome);
  assert.equal(snapshot[0].category, 'video');
  assert.equal(snapshot[1].category, 'docs');

  await resetDomainCategoryMap(mockChrome);
  snapshot = await getTabSnapshot(mockChrome);
  assert.equal(snapshot[1].category, 'other');
  assert.equal(mockChrome.storage.local.get(STORAGE_KEYS.DOMAIN_CATEGORIES) instanceof Promise, true);
});

