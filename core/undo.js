import { STORAGE_KEYS } from './constants.js';
import { getVault } from './execute.js';
import { formatShortFeedback } from './feedback.js';

/**
 * Checks whether a tab group ID still exists in Chrome.
 * @param {typeof chrome} chromeApi
 * @param {number} groupId
 * @returns {Promise<boolean>}
 */
async function groupExists(chromeApi, groupId) {
  if (!chromeApi?.tabGroups?.get || groupId <= 0) return false;
  try {
    await chromeApi.tabGroups.get(groupId);
    return true;
  } catch {
    return false;
  }
}

/**
 * Restores closed tabs from a vault entry (defaults to latest) via chrome.tabs.create:
 * inactive (active: false), in original order, and regrouped by original groupId.
 *
 * @param {{
 *   chromeApi?: typeof chrome,
 *   now?: () => number,
 *   sessionIndex?: number
 * }} [options={}]
 * @returns {Promise<{
 *   ok: boolean,
 *   restoredCount: number,
 *   regroupedCount: number,
 *   errors: string[],
 *   message: string
 * }>}
 */
export async function undoLast(options = {}) {
  const chromeApi = options.chromeApi ?? globalThis.chrome;
  const nowMs = typeof options.now === 'function' ? options.now() : Date.now();
  const errors = [];
  let restoredCount = 0;
  let regroupedCount = 0;

  try {
    const vault = await getVault(chromeApi, nowMs);
    if (vault.length === 0) {
      return {
        ok: false,
        restoredCount: 0,
        regroupedCount: 0,
        errors,
        message: formatShortFeedback('Nothing recent to undo.')
      };
    }

    const targetIdx =
      typeof options.sessionIndex === 'number' &&
      options.sessionIndex >= 0 &&
      options.sessionIndex < vault.length
        ? options.sessionIndex
        : vault.length - 1;

    const entry = vault[targetIdx];
    const remaining = vault.filter((_, idx) => idx !== targetIdx);
    await chromeApi.storage.local.set({ [STORAGE_KEYS.VAULT]: remaining });

    /** @type {Map<number, number[]>} */
    const groupBuckets = new Map();

    // Restore sequentially in original order, always inactive
    for (const tabInfo of entry.tabs) {
      if (!tabInfo?.url) continue;
      try {
        const created = await chromeApi.tabs.create({
          url: tabInfo.url,
          pinned: Boolean(tabInfo.pinned),
          active: false
        });
        restoredCount += 1;

        if (typeof tabInfo.groupId === 'number' && tabInfo.groupId > 0 && typeof created?.id === 'number') {
          if (!groupBuckets.has(tabInfo.groupId)) {
            groupBuckets.set(tabInfo.groupId, []);
          }
          groupBuckets.get(tabInfo.groupId).push(created.id);
        }
      } catch (err) {
        errors.push(err?.message || 'Failed to recreate closed tab.');
      }
    }

    // Regroup tabs that belonged to a tab group
    if (chromeApi?.tabs?.group) {
      for (const [oldGroupId, newTabIds] of groupBuckets.entries()) {
        if (newTabIds.length === 0) continue;
        try {
          const exists = await groupExists(chromeApi, oldGroupId);
          if (exists) {
            await chromeApi.tabs.group({ groupId: oldGroupId, tabIds: newTabIds });
          } else {
            await chromeApi.tabs.group({ tabIds: newTabIds });
          }
          regroupedCount += newTabIds.length;
        } catch (groupErr) {
          errors.push(groupErr?.message || 'Failed to regroup restored tabs.');
        }
      }
    }

    return {
      ok: restoredCount > 0 && errors.length === 0,
      restoredCount,
      regroupedCount,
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
      restoredCount,
      regroupedCount,
      errors,
      message: formatShortFeedback('Undo failed.')
    };
  }
}

/**
 * Returns non-expired vault entries ordered newest-first for UI display.
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @param {number} [now=Date.now()]
 */
export async function getRecentClosures(chromeApi = globalThis.chrome, now = Date.now()) {
  const vault = await getVault(chromeApi, now);
  return vault
    .map((entry, index) => ({ ...entry, sessionIndex: index }))
    .reverse();
}

