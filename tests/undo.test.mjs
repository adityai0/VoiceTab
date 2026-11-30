import test from 'node:test';
import assert from 'node:assert/strict';

import { STORAGE_KEYS } from '../core/constants.js';
import { getRecentClosures, undoLast } from '../core/undo.js';

function createMockChrome(initialVault = [], existingGroupIds = []) {
  const store = { [STORAGE_KEYS.VAULT]: initialVault };
  const created = [];
  const grouped = [];
  let nextId = 100;

  return {
    store,
    created,
    grouped,
    storage: {
      local: {
        async get(key) {
          return key in store ? { [key]: store[key] } : {};
        },
        async set(obj) {
          Object.assign(store, obj);
        }
      }
    },
    tabs: {
      async create(props) {
        const tab = { id: ++nextId, ...props };
        created.push(tab);
        return tab;
      },
      async group(arg) {
        grouped.push(arg);
        return arg.groupId ?? 500;
      }
    },
    tabGroups: {
      async get(groupId) {
        if (!existingGroupIds.includes(groupId)) {
          throw new Error('Group not found');
        }
        return { id: groupId };
      }
    }
  };
}

test('undoLast restores tabs inactive, in original order, and regroups them', async () => {
  const now = 1_700_000_000_000;
  const mockChrome = createMockChrome(
    [
      {
        timestamp: now - 20000,
        tabs: [{ url: 'https://older.example', title: 'Older', groupId: -1, pinned: false }]
      },
      {
        timestamp: now - 5000,
        tabs: [
          { url: 'https://a.example', title: 'A', groupId: 10, pinned: true },
          { url: 'https://b.example', title: 'B', groupId: -1, pinned: false },
          { url: 'https://c.example', title: 'C', groupId: 10, pinned: false },
          { url: 'https://d.example', title: 'D', groupId: 20, pinned: false }
        ]
      }
    ],
    [10] // Group 10 still exists; group 20 does not
  );

  const res = await undoLast({ chromeApi: mockChrome, now: () => now });

  assert.equal(res.ok, true);
  assert.equal(res.restoredCount, 4);
  assert.equal(res.regroupedCount, 3);

  // All restored inactive and in exact original order
  assert.deepEqual(
    mockChrome.created.map((t) => ({ url: t.url, active: t.active, pinned: t.pinned })),
    [
      { url: 'https://a.example', active: false, pinned: true },
      { url: 'https://b.example', active: false, pinned: false },
      { url: 'https://c.example', active: false, pinned: false },
      { url: 'https://d.example', active: false, pinned: false }
    ]
  );

  // Regrouped: tabs 101 & 103 back into existing group 10; tab 104 into new group
  assert.deepEqual(mockChrome.grouped, [
    { groupId: 10, tabIds: [101, 103] },
    { tabIds: [104] }
  ]);

  // Latest entry popped, older entry preserved
  assert.equal(mockChrome.store[STORAGE_KEYS.VAULT].length, 1);
  assert.equal(mockChrome.store[STORAGE_KEYS.VAULT][0].tabs[0].title, 'Older');
});

test('getRecentClosures returns non-expired entries newest-first', async () => {
  const now = 1_700_000_000_000;
  const mockChrome = createMockChrome([
    { timestamp: now - 10000, tabs: [{ url: 'https://first.com', title: 'First', groupId: -1, pinned: false }] },
    { timestamp: now - 2000, tabs: [{ url: 'https://second.com', title: 'Second', groupId: -1, pinned: false }] }
  ]);

  const list = await getRecentClosures(mockChrome, now);
  assert.equal(list.length, 2);
  assert.equal(list[0].tabs[0].title, 'Second');
  assert.equal(list[0].sessionIndex, 1);
  assert.equal(list[1].tabs[0].title, 'First');
  assert.equal(list[1].sessionIndex, 0);
});

test('undoLast reports cleanly when vault is empty', async () => {
  const mockChrome = createMockChrome([]);
  const res = await undoLast({ chromeApi: mockChrome });
  assert.equal(res.ok, false);
  assert.equal(res.restoredCount, 0);
  assert.equal(res.message, 'Nothing recent to undo.');
});

