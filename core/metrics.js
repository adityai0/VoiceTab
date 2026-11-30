import { STORAGE_KEYS } from './constants.js';

const MAX_METRIC_DAYS = 30;

/**
 * Formats a timestamp into a local YYYY-MM-DD key.
 * @param {number} [nowMs=Date.now()]
 * @returns {string}
 */
export function getLocalDateKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function emptyMetricsState() {
  return {
    totalCommands: 0,
    totalUndoCount: 0,
    totalDurationMs: 0,
    lastDurationMs: 0,
    dailyCounts: {}
  };
}

function pruneDailyCounts(dailyCounts, maxDays = MAX_METRIC_DAYS) {
  if (!dailyCounts || typeof dailyCounts !== 'object') return {};
  const keys = Object.keys(dailyCounts).sort().slice(-maxDays);
  const pruned = {};
  for (const k of keys) {
    const val = Number(dailyCounts[k]);
    if (Number.isFinite(val) && val > 0) {
      pruned[k] = val;
    }
  }
  return pruned;
}

/**
 * Reads raw local metrics from chrome.storage.local.
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 */
export async function getRawMetrics(chromeApi = globalThis.chrome) {
  if (!chromeApi?.storage?.local) return emptyMetricsState();
  const stored = await chromeApi.storage.local.get(STORAGE_KEYS.METRICS);
  const raw = stored?.[STORAGE_KEYS.METRICS];
  if (!raw || typeof raw !== 'object') return emptyMetricsState();

  return {
    totalCommands: Number(raw.totalCommands) || 0,
    totalUndoCount: Number(raw.totalUndoCount) || 0,
    totalDurationMs: Number(raw.totalDurationMs) || 0,
    lastDurationMs: Number(raw.lastDurationMs) || 0,
    dailyCounts: pruneDailyCounts(raw.dailyCounts)
  };
}

/**
 * Records a local-only command or undo event in chrome.storage.local.
 * @param {{ durationMs?: number, isUndo?: boolean }} [event={}]
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @param {number} [nowMs=Date.now()]
 */
export async function recordCommandMetric(
  event = {},
  chromeApi = globalThis.chrome,
  nowMs = Date.now()
) {
  if (!chromeApi?.storage?.local) return null;

  const state = await getRawMetrics(chromeApi);
  const duration = Math.max(0, Math.round(Number(event.durationMs) || 0));
  const dateKey = getLocalDateKey(nowMs);

  state.totalCommands += 1;
  if (event.isUndo) {
    state.totalUndoCount += 1;
  }
  state.totalDurationMs += duration;
  state.lastDurationMs = duration;
  state.dailyCounts[dateKey] = (state.dailyCounts[dateKey] || 0) + 1;
  state.dailyCounts = pruneDailyCounts(state.dailyCounts);

  await chromeApi.storage.local.set({ [STORAGE_KEYS.METRICS]: state });
  return summarizeMetrics(state, nowMs);
}

/**
 * Computes human-readable local metrics summary (cleanup duration, commands/day, undo rate).
 * @param {ReturnType<typeof emptyMetricsState>} state
 * @param {number} [nowMs=Date.now()]
 */
export function summarizeMetrics(state, nowMs = Date.now()) {
  const totalCommands = state?.totalCommands || 0;
  const totalUndoCount = state?.totalUndoCount || 0;
  const totalDurationMs = state?.totalDurationMs || 0;
  const lastDurationMs = state?.lastDurationMs || 0;
  const dailyCounts = state?.dailyCounts || {};

  const todayKey = getLocalDateKey(nowMs);
  const commandsToday = dailyCounts[todayKey] || 0;
  const activeDays = Object.keys(dailyCounts).length;
  const totalInDays = Object.values(dailyCounts).reduce((sum, n) => sum + n, 0);

  const commandsPerDay =
    activeDays > 0 ? Number((totalInDays / activeDays).toFixed(1)) : 0;
  const avgDurationMs =
    totalCommands > 0 ? Math.round(totalDurationMs / totalCommands) : 0;
  const undoRate =
    totalCommands > 0 ? Number(((totalUndoCount / totalCommands) * 100).toFixed(1)) : 0;

  return {
    totalCommands,
    totalUndoCount,
    commandsToday,
    commandsPerDay,
    avgDurationMs,
    lastDurationMs,
    undoRate,
    dailyCounts
  };
}

/**
 * Loads and summarizes local-only metrics from chrome.storage.local.
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @param {number} [nowMs=Date.now()]
 */
export async function getMetricsSummary(chromeApi = globalThis.chrome, nowMs = Date.now()) {
  const state = await getRawMetrics(chromeApi);
  return summarizeMetrics(state, nowMs);
}

/**
 * Clears local metrics from chrome.storage.local.
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 */
export async function resetMetrics(chromeApi = globalThis.chrome) {
  if (!chromeApi?.storage?.local) return;
  await chromeApi.storage.local.remove(STORAGE_KEYS.METRICS);
}

