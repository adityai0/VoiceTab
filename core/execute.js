import { STORAGE_KEYS } from './constants.js';
import { formatShortFeedback, formatSuccessFeedback } from './feedback.js';

export const MAX_VAULT_SESSIONS = 20;
export const VAULT_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Filters expired (> 24h) vault entries and trims to the most recent 20 sessions.
 * @param {Array<any>} entries
 * @param {number} now
 * @returns {Array<{ timestamp: number, tabs: Array<{ url: string, title: string, groupId: number, pinned: boolean }> }>}
 */
export function pruneVault(entries, now = Date.now()) {
  if (!Array.isArray(entries)) return [];
  const valid = entries.filter(
    (entry) =>
      entry &&
      typeof entry.timestamp === 'number' &&
      now - entry.timestamp >= 0 &&
      now - entry.timestamp <= VAULT_TTL_MS &&
      Array.isArray(entry.tabs) &&
      entry.tabs.length > 0
  );
  return valid.slice(-MAX_VAULT_SESSIONS);
}

/**
 * Reads the pruned vault entries from chrome.storage.local.
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @param {number} [now=Date.now()]
 */
export async function getVault(chromeApi = globalThis.chrome, now = Date.now()) {
  const stored = await chromeApi.storage.local.get(STORAGE_KEYS.VAULT);
  return pruneVault(stored?.[STORAGE_KEYS.VAULT], now);
}

/**
 * Saves a closing-tabs snapshot entry into the vault (last 20 sessions, 24h TTL).
 * @param {Array<any>} closingTabs
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @param {number} [now=Date.now()]
 */
export async function saveToVault(closingTabs, chromeApi = globalThis.chrome, now = Date.now()) {
  if (!Array.isArray(closingTabs) || closingTabs.length === 0) return null;

  const entry = {
    timestamp: now,
    tabs: closingTabs.map((t) => ({
      url: String(t.url || ''),
      title: String(t.title || ''),
      groupId: typeof t.groupId === 'number' ? t.groupId : -1,
      pinned: Boolean(t.pinned)
    }))
  };

  const existing = await getVault(chromeApi, now);
  const next = pruneVault([...existing, entry], now);
  await chromeApi.storage.local.set({ [STORAGE_KEYS.VAULT]: next });
  return entry;
}

/**
 * Restores the most recent non-expired vault session using chrome.tabs.create.
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @param {number} [now=Date.now()]
 */
export async function undoLastClose(chromeApi = globalThis.chrome, now = Date.now()) {
  const errors = [];
  let restoredCount = 0;

  try {
    const vault = await getVault(chromeApi, now);
    if (vault.length === 0) {
      return {
        ok: false,
        closedCount: 0,
        groupedCount: 0,
        groupId: null,
        focusedCount: 0,
        restoredCount: 0,
        vaultSaved: false,
        needs_confirmation: false,
        ambiguity: null,
        errors,
        message: formatShortFeedback('Nothing recent to undo.')
      };
    }

    const latest = vault[vault.length - 1];
    const remaining = vault.slice(0, -1);
    await chromeApi.storage.local.set({ [STORAGE_KEYS.VAULT]: remaining });

    for (let i = 0; i < latest.tabs.length; i += 1) {
      const tabInfo = latest.tabs[i];
      if (!tabInfo?.url) continue;
      try {
        await chromeApi.tabs.create({
          url: tabInfo.url,
          pinned: Boolean(tabInfo.pinned),
          active: i === 0
        });
        restoredCount += 1;
      } catch (err) {
        errors.push(err?.message || 'Failed to restore a tab.');
      }
    }

    return {
      ok: restoredCount > 0 && errors.length === 0,
      closedCount: 0,
      groupedCount: 0,
      groupId: null,
      focusedCount: 0,
      restoredCount,
      vaultSaved: false,
      needs_confirmation: false,
      ambiguity: null,
      errors,
      message: formatShortFeedback(
        restoredCount > 0
          ? `Restored ${restoredCount} tab${restoredCount > 1 ? 's' : ''}.`
          : 'Could not restore tabs.'
      )
    };
  } catch (err) {
    errors.push(err?.message || 'Undo failed.');
    return {
      ok: false,
      closedCount: 0,
      groupedCount: 0,
      groupId: null,
      focusedCount: 0,
      restoredCount,
      vaultSaved: false,
      needs_confirmation: false,
      ambiguity: null,
      errors,
      message: formatShortFeedback('Undo failed.')
    };
  }
}

/**
 * Resolves metadata for tabs about to be closed from snapshot or chrome.tabs.get.
 * @param {number[]} closeIds
 * @param {Array<any>} snapshot
 * @param {typeof chrome} chromeApi
 */
async function collectClosingTabMetadata(closeIds, snapshot, chromeApi) {
  const byId = new Map((snapshot || []).map((t) => [t.id, t]));
  const result = [];

  for (const id of closeIds) {
    if (byId.has(id)) {
      result.push(byId.get(id));
      continue;
    }
    try {
      const tab = await chromeApi.tabs.get(id);
      if (tab) result.push(tab);
    } catch {
      result.push({ id, url: '', title: '', groupId: -1, pinned: false });
    }
  }

  return result;
}

/**
 * Executes a validated plan against Chrome MV3 tabs/tabGroups APIs.
 * Saves closed tabs to the local undo vault before removing them.
 *
 * @param {{
 *   close_tab_ids?: number[],
 *   group_tab_ids?: number[],
 *   group_title?: string | null,
 *   group_color?: string | null,
 *   keep_tab_ids?: number[],
 *   focus_tab_id?: number | null,
 *   voice_feedback?: string,
 *   needs_confirmation?: boolean,
 *   ambiguity?: any
 * }} plan
 * @param {Array<any>} [snapshot=[]]
 * @param {{
 *   chromeApi?: typeof chrome,
 *   now?: () => number,
 *   confirmed?: boolean,
 *   undo?: boolean,
 *   focusTabId?: number | null
 * }} [options={}]
 */
export async function executePlan(plan = {}, snapshot = [], options = {}) {
  const chromeApi = options.chromeApi ?? globalThis.chrome;
  const nowMs = typeof options.now === 'function' ? options.now() : Date.now();
  const errors = [];

  if (options.undo) {
    return undoLastClose(chromeApi, nowMs);
  }

  if (plan.ambiguity) {
    return {
      ok: false,
      closedCount: 0,
      groupedCount: 0,
      groupId: null,
      focusedCount: 0,
      restoredCount: 0,
      vaultSaved: false,
      needs_confirmation: false,
      ambiguity: plan.ambiguity,
      errors,
      message: formatShortFeedback(plan.voice_feedback || 'Multiple tabs matched. Which one?')
    };
  }

  if (plan.needs_confirmation && !options.confirmed) {
    return {
      ok: false,
      closedCount: 0,
      groupedCount: 0,
      groupId: null,
      focusedCount: 0,
      restoredCount: 0,
      vaultSaved: false,
      needs_confirmation: true,
      ambiguity: null,
      errors,
      message: formatShortFeedback(plan.voice_feedback || 'Say confirm to close tabs.')
    };
  }

  const keepSet = new Set(Array.isArray(plan.keep_tab_ids) ? plan.keep_tab_ids : []);
  const closeIds = (Array.isArray(plan.close_tab_ids) ? plan.close_tab_ids : []).filter(
    (id) => typeof id === 'number' && !keepSet.has(id)
  );
  const groupIds = (Array.isArray(plan.group_tab_ids) ? plan.group_tab_ids : []).filter(
    (id) => typeof id === 'number'
  );
  const focusTabId =
    typeof options.focusTabId === 'number'
      ? options.focusTabId
      : typeof plan.focus_tab_id === 'number'
        ? plan.focus_tab_id
        : null;

  let closedCount = 0;
  let groupedCount = 0;
  let groupId = null;
  let focusedCount = 0;
  let vaultSaved = false;

  // 1. Save vault entry before any close, then run tabs.remove
  if (closeIds.length > 0) {
    try {
      const closingMeta = await collectClosingTabMetadata(closeIds, snapshot, chromeApi);
      const saved = await saveToVault(closingMeta, chromeApi, nowMs);
      vaultSaved = Boolean(saved);
    } catch (err) {
      errors.push(err?.message || 'Vault save failed.');
    }

    if (vaultSaved) {
      try {
        await chromeApi.tabs.remove(closeIds);
        closedCount = closeIds.length;
      } catch {
        // Fallback per-tab to get real count if one tab was already closed.
        for (const id of closeIds) {
          try {
            await chromeApi.tabs.remove(id);
            closedCount += 1;
          } catch (innerErr) {
            errors.push(innerErr?.message || `Failed to close tab ${id}.`);
          }
        }
      }
    }
  }

  // 2. Run tabs.group + tabGroups.update
  if (groupIds.length > 0) {
    try {
      groupId = await chromeApi.tabs.group({ tabIds: groupIds });
      groupedCount = groupIds.length;

      try {
        await chromeApi.tabGroups.update(groupId, {
          title: plan.group_title || 'Group',
          color: plan.group_color || 'grey'
        });
      } catch (updateErr) {
        errors.push(updateErr?.message || 'Failed to update tab group metadata.');
      }
    } catch (groupErr) {
      errors.push(groupErr?.message || 'Failed to group tabs.');
    }
  }

  // 3. Run tabs.update to focus/activate a target tab
  if (typeof focusTabId === 'number') {
    try {
      const updated = await chromeApi.tabs.update(focusTabId, { active: true });
      focusedCount = 1;
      if (typeof updated?.windowId === 'number' && chromeApi.windows?.update) {
        try {
          await chromeApi.windows.update(updated.windowId, { focused: true });
        } catch {
          // Window focus is best-effort.
        }
      }
    } catch (focusErr) {
      errors.push(focusErr?.message || 'Failed to focus tab.');
    }
  }

  let summary;
  if (closedCount > 0 || groupedCount > 0 || keepSet.size > 0) {
    summary = formatSuccessFeedback({
      closed: closedCount,
      grouped: groupedCount,
      kept: keepSet.size
    });
  } else if (focusedCount > 0) {
    summary = 'Switched tab.';
  } else if (errors.length > 0) {
    summary = 'Action failed.';
  } else {
    summary = plan.voice_feedback || 'No changes made.';
  }

  return {
    ok: errors.length === 0,
    closedCount,
    groupedCount,
    groupId,
    focusedCount,
    restoredCount: 0,
    vaultSaved,
    needs_confirmation: false,
    ambiguity: null,
    errors,
    message: formatShortFeedback(summary)
  };
}

