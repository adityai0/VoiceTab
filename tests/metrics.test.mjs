import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getLocalDateKey,
  getMetricsSummary,
  recordCommandMetric,
  resetMetrics
} from '../core/metrics.js';

function createMockChrome() {
  const store = {};
  return {
    store,
    storage: {
      local: {
        async get(key) {
          return key in store ? { [key]: store[key] } : {};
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

test('local metrics track cleanup duration, commands per day, and undo rate', async () => {
  const mockChrome = createMockChrome();
  const day1 = new Date(2026, 10, 29, 10, 0, 0).getTime();
  const day2 = new Date(2026, 10, 30, 14, 30, 0).getTime();

  await recordCommandMetric({ durationMs: 20, isUndo: false }, mockChrome, day1);
  await recordCommandMetric({ durationMs: 40, isUndo: false }, mockChrome, day1);
  await recordCommandMetric({ durationMs: 30, isUndo: true }, mockChrome, day2);
  await recordCommandMetric({ durationMs: 10, isUndo: false }, mockChrome, day2);

  const summary = await getMetricsSummary(mockChrome, day2);
  assert.equal(summary.totalCommands, 4);
  assert.equal(summary.totalUndoCount, 1);
  assert.equal(summary.avgDurationMs, 25);
  assert.equal(summary.lastDurationMs, 10);
  assert.equal(summary.commandsToday, 2);
  assert.equal(summary.commandsPerDay, 2);
  assert.equal(summary.undoRate, 25);
  assert.equal(summary.dailyCounts[getLocalDateKey(day1)], 2);
  assert.equal(summary.dailyCounts[getLocalDateKey(day2)], 2);

  await resetMetrics(mockChrome);
  const afterReset = await getMetricsSummary(mockChrome, day2);
  assert.equal(afterReset.totalCommands, 0);
  assert.equal(afterReset.undoRate, 0);
});

