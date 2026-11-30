import { LlmIntentAdapter } from './adapters/intent-llm.js';
import { DEFAULT_SETTINGS, LISTEN_PAGE_PATH, MSG, STORAGE_KEYS } from './core/constants.js';
import { executePlan } from './core/execute.js';
import { formatShortFeedback } from './core/feedback.js';
import { recordCommandMetric } from './core/metrics.js';
import { normalize } from './core/normalize.js';
import { parse } from './core/parse.js';
import { buildPlan, formatPlanPreview, resolveAmbiguityReply } from './core/plan.js';
import { getTabSnapshot } from './core/snapshot.js';
import { undoLast } from './core/undo.js';

const PENDING_CONFIRM_TTL_MS = 60 * 1000;
const UNDO_TOAST_MS = 15000;
const llmIntentAdapter = new LlmIntentAdapter();

let pendingConfirmation = null;
let pendingAmbiguity = null;

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  if (!stored[STORAGE_KEYS.SETTINGS]) {
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: DEFAULT_SETTINGS });
  }
});

/**
 * Checks whether Chrome permits content script injection on a given URL.
 * @param {string | undefined} url
 * @returns {boolean}
 */
function isScriptableUrl(url) {
  if (!url) return false;
  return /^(https?|file):/i.test(url);
}

/**
 * Pushes an overlay state update (listening/thinking/done, transcript, plan preview, toast)
 * to the active normal browser tab.
 * @param {Record<string, any>} payload
 */
async function sendToActiveTabOverlay(payload) {
  try {
    const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
    const focusedWin = windows.find((w) => w.focused) || windows[0];
    const activeTab = focusedWin?.tabs?.find((t) => t.active);
    if (!activeTab?.id || !isScriptableUrl(activeTab.url)) return;

    try {
      await chrome.tabs.sendMessage(activeTab.id, payload);
    } catch {
      await chrome.scripting.insertCSS({ target: { tabId: activeTab.id }, files: ['ui/overlay.css'] });
      await chrome.scripting.executeScript({ target: { tabId: activeTab.id }, files: ['ui/overlay.js'] });
      await chrome.tabs.sendMessage(activeTab.id, payload);
    }
  } catch {
    // Best-effort overlay update; ignore on restricted tabs.
  }
}

/**
 * Opens the dedicated extension listener window (with persistent mic permission)
 * or focuses it and toggles listening if already open.
 */
async function openOrToggleListenWindow() {
  const listenUrl = chrome.runtime.getURL(LISTEN_PAGE_PATH);
  const existing = await chrome.tabs.query({ url: listenUrl });

  if (existing.length > 0) {
    const target = existing[0];
    if (typeof target.windowId === 'number') {
      await chrome.windows.update(target.windowId, { focused: true });
    }
    if (typeof target.id === 'number') {
      try {
        await chrome.tabs.sendMessage(target.id, { type: MSG.TOGGLE_LISTENING });
      } catch {
        // Window may still be loading; ignore.
      }
    }
    return;
  }

  await chrome.windows.create({
    url: listenUrl,
    type: 'popup',
    width: 430,
    height: 290,
    focused: true
  });
}

/**
 * Runs a confirmed pending plan and notifies the overlay with the result toast.
 */
async function executePendingConfirmation() {
  if (!pendingConfirmation) {
    return {
      ok: false,
      closedCount: 0,
      showUndo: false,
      message: formatShortFeedback('Nothing pending to confirm.')
    };
  }

  const isFresh = Date.now() - pendingConfirmation.timestamp <= PENDING_CONFIRM_TTL_MS;
  const pending = pendingConfirmation;
  pendingConfirmation = null;

  if (!isFresh) {
    const msg = formatShortFeedback('Confirmation expired. Repeat command.');
    await sendToActiveTabOverlay({
      type: MSG.OVERLAY_STATE,
      state: 'done',
      transcript: '',
      planPreview: '',
      message: msg,
      showUndo: false
    });
    return { ok: false, closedCount: 0, showUndo: false, message: msg };
  }

  const res = await executePlan(pending.plan, pending.snapshot, { confirmed: true });
  const showUndo = res.closedCount > 0;
  await sendToActiveTabOverlay({
    type: MSG.OVERLAY_STATE,
    state: 'done',
    transcript: pending.transcript || '',
    planPreview: formatPlanPreview(pending.plan),
    message: res.message,
    showUndo,
    undoTimeoutMs: UNDO_TOAST_MS
  });
  return { ...res, showUndo };
}

/**
 * Runs the full local voice command pipeline:
 * normalize -> snapshot -> parse -> plan -> execute / undo.
 * @param {string} transcript
 */
async function handleTranscript(transcript) {
  const normalized = normalize(transcript);
  if (!normalized) {
    const msg = formatShortFeedback('Did not catch a command. Try again.');
    await sendToActiveTabOverlay({
      type: MSG.OVERLAY_STATE,
      state: 'done',
      transcript,
      planPreview: '',
      message: msg,
      showUndo: false
    });
    return { ok: false, closedCount: 0, showUndo: false, message: msg };
  }

  await sendToActiveTabOverlay({
    type: MSG.OVERLAY_STATE,
    state: 'thinking',
    transcript,
    isInterim: false,
    planPreview: 'Analyzing open tabs...'
  });

  const snapshot = await getTabSnapshot();

  // Check for one-turn follow-up reply to an ambiguity question
  if (pendingAmbiguity) {
    const isFresh = Date.now() - pendingAmbiguity.timestamp <= PENDING_CONFIRM_TTL_MS;
    const activeAmbiguity = pendingAmbiguity;
    pendingAmbiguity = null;

    if (isFresh) {
      const resolved = resolveAmbiguityReply(normalized, activeAmbiguity.ambiguity, snapshot);
      if (resolved.handled) {
        if (resolved.cancelled || !resolved.plan) {
          const msg = resolved.plan?.voice_feedback || 'Cancelled.';
          await sendToActiveTabOverlay({
            type: MSG.OVERLAY_STATE,
            state: 'done',
            transcript,
            planPreview: '',
            message: msg,
            showUndo: false
          });
          return { ok: false, closedCount: 0, showUndo: false, message: msg };
        }

        if (resolved.plan.needs_confirmation) {
          pendingConfirmation = {
            plan: resolved.plan,
            snapshot,
            transcript,
            timestamp: Date.now()
          };
          await sendToActiveTabOverlay({
            type: MSG.OVERLAY_STATE,
            state: 'done',
            transcript,
            planPreview: formatPlanPreview(resolved.plan),
            message: resolved.plan.voice_feedback,
            needsConfirmation: true,
            showUndo: false
          });
          return {
            ok: false,
            closedCount: 0,
            showUndo: false,
            needs_confirmation: true,
            expectReply: true,
            message: resolved.plan.voice_feedback
          };
        }

        const res = await executePlan(resolved.plan, snapshot, { focusTabId: resolved.focusTabId });
        const showUndo = res.closedCount > 0;
        await sendToActiveTabOverlay({
          type: MSG.OVERLAY_STATE,
          state: 'done',
          transcript,
          planPreview: formatPlanPreview(resolved.plan),
          message: res.message,
          showUndo,
          undoTimeoutMs: UNDO_TOAST_MS
        });
        return { ...res, showUndo };
      }
    }
  }

  const intent = parse(normalized, snapshot);

  if (intent.undo) {
    const startedAt = Date.now();
    pendingConfirmation = null;
    pendingAmbiguity = null;
    const undoRes = await undoLast();
    await recordCommandMetric({ durationMs: Date.now() - startedAt, isUndo: true }).catch(() => {});
    await sendToActiveTabOverlay({
      type: MSG.OVERLAY_STATE,
      state: 'done',
      transcript,
      planPreview: 'Undo last close',
      message: undoRes.message,
      showUndo: false
    });
    return { ...undoRes, showUndo: false };
  }

  if (intent.confirm && pendingConfirmation) {
    return executePendingConfirmation();
  }

  let plan;
  if (!intent.focus) {
    const storedSettings = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
    const settings = { ...DEFAULT_SETTINGS, ...(storedSettings?.[STORAGE_KEYS.SETTINGS] || {}) };
    if (settings.useBuiltInPromptApi) {
      const llmResult = await llmIntentAdapter.parse(transcript, {
        tabs: snapshot,
        enabled: true
      });
      plan = llmResult.plan;
    }
  }
  if (!plan) {
    plan = buildPlan(snapshot, intent);
  }
  const planPreview = formatPlanPreview(plan);

  if (plan.ambiguity) {
    pendingAmbiguity = { ambiguity: plan.ambiguity, timestamp: Date.now() };
    await sendToActiveTabOverlay({
      type: MSG.OVERLAY_STATE,
      state: 'done',
      transcript,
      planPreview,
      message: plan.voice_feedback,
      ambiguity: plan.ambiguity,
      showUndo: false
    });
    return {
      ok: false,
      closedCount: 0,
      showUndo: false,
      ambiguity: plan.ambiguity,
      expectReply: true,
      message: plan.voice_feedback
    };
  }

  if (plan.needs_confirmation) {
    pendingConfirmation = { plan, snapshot, transcript, timestamp: Date.now() };
    await sendToActiveTabOverlay({
      type: MSG.OVERLAY_STATE,
      state: 'done',
      transcript,
      planPreview,
      message: plan.voice_feedback,
      needsConfirmation: true,
      showUndo: false
    });
    return {
      ok: false,
      closedCount: 0,
      showUndo: false,
      needs_confirmation: true,
      expectReply: true,
      message: plan.voice_feedback
    };
  }

  const focusTabId =
    intent.focus?.matchedTabIds?.length === 1 ? intent.focus.matchedTabIds[0] : null;

  const execStartedAt = Date.now();
  const res = await executePlan(plan, snapshot, { focusTabId });
  await recordCommandMetric({ durationMs: Date.now() - execStartedAt, isUndo: false }).catch(() => {});
  const showUndo = res.closedCount > 0;
  await sendToActiveTabOverlay({
    type: MSG.OVERLAY_STATE,
    state: 'done',
    transcript,
    planPreview,
    message: res.message,
    showUndo,
    undoTimeoutMs: UNDO_TOAST_MS
  });
  return { ...res, showUndo };
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-listening') return;
  await openOrToggleListenWindow();
});

chrome.action.onClicked.addListener(async () => {
  await openOrToggleListenWindow();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message?.type) return false;

  if (message.type === MSG.OPEN_OPTIONS) {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === MSG.START_CAPTURE) {
    openOrToggleListenWindow().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === MSG.OVERLAY_STATE) {
    sendToActiveTabOverlay(message).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === MSG.CONFIRM_PENDING) {
    executePendingConfirmation().then(sendResponse);
    return true;
  }

  if (message.type === MSG.CANCEL_ACTION) {
    (async () => {
      pendingConfirmation = null;
      const listenUrl = chrome.runtime.getURL(LISTEN_PAGE_PATH);
      const listenTabs = await chrome.tabs.query({ url: listenUrl });
      for (const t of listenTabs) {
        if (typeof t.id === 'number') {
          try {
            await chrome.tabs.sendMessage(t.id, { type: MSG.CANCEL_ACTION });
          } catch {
            // Ignore if listen window already closed.
          }
        }
      }
      sendResponse({ ok: true, message: 'Cancelled.' });
    })();
    return true;
  }

  if (message.type === MSG.UNDO_LAST) {
    (async () => {
      const startedAt = Date.now();
      pendingConfirmation = null;
      const undoRes = await undoLast({ sessionIndex: message.sessionIndex });
      await recordCommandMetric({ durationMs: Date.now() - startedAt, isUndo: true }).catch(() => {});
      await sendToActiveTabOverlay({
        type: MSG.OVERLAY_STATE,
        state: 'done',
        planPreview: 'Undo last close',
        message: undoRes.message,
        showUndo: false
      });
      sendResponse({ ...undoRes, showUndo: false });
    })();
    return true;
  }

  if (message.type === MSG.RUN_TRANSCRIPT) {
    (async () => {
      const result = await handleTranscript(message.transcript || '');
      sendResponse(result);
    })();
    return true;
  }

  return false;
});
