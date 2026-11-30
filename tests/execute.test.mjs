import test from 'node:test';
import assert from 'node:assert/strict';

import { STORAGE_KEYS } from '../core/constants.js';
import {
  MAX_VAULT_SESSIONS,
  VAULT_TTL_MS,
  executePlan,
  getVault,
  pruneVault,
  undoLastClose
} from '../core/execute.js';

function createMockChrome(options = {}) {
  const store = { ...(options.initialStorage || {}) };
  const calls = {
    remove: [],
    group: [],
    groupUpdate: [],
    tabUpdate: [],
    create: []
  };

  return {
    calls,
    store,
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
        }
      }
    },
    tabs: {
      async remove(ids) {
        calls.remove.push(ids);
        if (options.failBatchRemove && Array.isArray(ids)) {
          throw new Error('Batch remove failed');
        }
        if (options.failTabId && ids === options.failTabId) {
          throw new Error(`No tab ${ids}`);
        }
      },
      async group(arg) {
        calls.group.push(arg);
        if (options.failGroup) throw new Error('Group failed');
        return 77;
      },
      async update(tabId, props) {
        calls.tabUpdate.push({ tabId, props });
        if (options.failUpdate) throw new Error('Update failed');
        return { id: tabId, windowId: 1 };
      },
      async create(props) {
        calls.create.push(props);
        return { id: 900 + calls.create.length, ...props };
      },
      async get(id) {
        return { id, url: `https://example.com/${id}`, title: `Tab ${id}`, groupId: -1, pinned: false };
      }
    },
    tabGroups: {
      async update(groupId, props) {
        calls.groupUpdate.push({ groupId, props });
      }
    },
    windows: {
      async update() {}
    }
  };
}

const SAMPLE_SNAPSHOT = [
  { id: 1, url: 'https://amazon.in/a', title: 'Amazon', groupId: -1, pinned: false },
  { id: 2, url: 'https://flipkart.com/b', title: 'Flipkart', groupId: 3, pinned: false },
  { id: 4, url: 'https://github.com/a/b', title: 'GitHub', groupId: -1, pinned: true },
  { id: 5, url: 'https://arxiv.org/pdf/1.pdf', title: 'Paper 1', groupId: -1, pinned: false }
];

test('executePlan saves vault entry before tabs.remove and returns real counts', async () => {
  const mockChrome = createMockChrome();
  const now = 1_700_000_000_000;

  const result = await executePlan(
    {
      close_tab_ids: [1, 2],
      group_tab_ids: [4, 5],
      group_title: 'Work',
      group_color: 'blue',
      keep_tab_ids: []
    },
    SAMPLE_SNAPSHOT,
    { chromeApi: mockChrome, now: () => now, focusTabId: 4 }
  );

  assert.equal(result.ok, true);
  assert.equal(result.vaultSaved, true);
  assert.equal(result.closedCount, 2);
  assert.equal(result.groupedCount, 2);
  assert.equal(result.groupId, 77);
  assert.equal(result.focusedCount, 1);
  assert.deepEqual(mockChrome.calls.remove, [[1, 2]]);
  assert.deepEqual(mockChrome.calls.group, [{ tabIds: [4, 5] }]);
  assert.deepEqual(mockChrome.calls.groupUpdate, [{ groupId: 77, props: { title: 'Work', color: 'blue' } }]);
  assert.deepEqual(mockChrome.calls.tabUpdate, [{ tabId: 4, props: { active: true } }]);

  const vault = mockChrome.store[STORAGE_KEYS.VAULT];
  assert.equal(vault.length, 1);
  assert.deepEqual(vault[0], {
    timestamp: now,
    tabs: [
      { url: 'https://amazon.in/a', title: 'Amazon', groupId: -1, pinned: false },
      { url: 'https://flipkart.com/b', title: 'Flipkart', groupId: 3, pinned: false }
    ]
  });
});

test('vault prunes entries older than 24h and keeps only last 20 sessions', async () => {
  const now = 1_700_000_000_000;
  const expiredEntry = {
    timestamp: now - VAULT_TTL_MS - 1000,
    tabs: [{ url: 'https://old.example', title: 'Old', groupId: -1, pinned: false }]
  };
  const freshEntries = Array.from({ length: 24 }, (_, idx) => ({
    timestamp: now - (24 - idx) * 1000,
    tabs: [{ url: `https://site${idx}.com`, title: `Site ${idx}`, groupId: -1, pinned: false }]
  }));

  const pruned = pruneVault([expiredEntry, ...freshEntries], now);
  assert.equal(pruned.length, MAX_VAULT_SESSIONS);
  assert.equal(pruned[0].tabs[0].title, 'Site 4');
  assert.equal(pruned[19].tabs[0].title, 'Site 23');
});

test('undoLastClose restores tabs from the latest vault entry', async () => {
  const now = 1_700_000_000_000;
  const mockChrome = createMockChrome({
    initialStorage: {
      [STORAGE_KEYS.VAULT]: [
        {
          timestamp: now - 5000,
          tabs: [
            { url: 'https://amazon.in/a', title: 'Amazon', groupId: -1, pinned: false },
            { url: 'https://flipkart.com/b', title: 'Flipkart', groupId: 3, pinned: true }
          ]
        }
      ]
    }
  });

  const res = await undoLastClose(mockChrome, now);
  assert.equal(res.ok, true);
  assert.equal(res.restoredCount, 2);
  assert.deepEqual(mockChrome.calls.create, [
    { url: 'https://amazon.in/a', pinned: false, active: true },
    { url: 'https://flipkart.com/b', pinned: true, active: false }
  ]);

  const remaining = await getVault(mockChrome, now);
  assert.equal(remaining.length, 0);
});

test('executePlan skips execution when needs_confirmation is true and unconfirmed, or when ambiguous', async () => {
  const mockChrome = createMockChrome();

  const unconfirmed = await executePlan(
    { close_tab_ids: [1, 2], needs_confirmation: true, voice_feedback: 'Say confirm.' },
    SAMPLE_SNAPSHOT,
    { chromeApi: mockChrome }
  );
  assert.equal(unconfirmed.ok, false);
  assert.equal(unconfirmed.closedCount, 0);
  assert.equal(mockChrome.calls.remove.length, 0);

  const ambiguous = await executePlan(
    { close_tab_ids: [], ambiguity: { action: 'close', query: 'react', candidates: [] } },
    SAMPLE_SNAPSHOT,
    { chromeApi: mockChrome }
  );
  assert.equal(ambiguous.ok, false);
  assert.ok(ambiguous.ambiguity);
});

test('executePlan handles partial remove failures in try/catch and reports real closedCount', async () => {
  const mockChrome = createMockChrome({ failBatchRemove: true, failTabId: 2 });

  const res = await executePlan(
    { close_tab_ids: [1, 2] },
    SAMPLE_SNAPSHOT,
    { chromeApi: mockChrome }
  );

  assert.equal(res.ok, false);
  assert.equal(res.closedCount, 1);
  assert.equal(res.vaultSaved, true);
  assert.equal(res.errors.length, 1);
});

