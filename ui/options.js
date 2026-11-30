import { isPromptApiAvailable } from '../adapters/intent-llm.js';
import { DEFAULT_SETTINGS, MSG, STORAGE_KEYS } from '../core/constants.js';
import { formatShortFeedback } from '../core/feedback.js';
import { getMetricsSummary, resetMetrics } from '../core/metrics.js';
import { getRecentClosures, undoLast } from '../core/undo.js';

const langSelect = document.getElementById('langSelect');
const speakReplies = document.getElementById('speakReplies');
const usePromptApi = document.getElementById('usePromptApi');
const promptApiStatus = document.getElementById('promptApiStatus');
const micCheckBtn = document.getElementById('micCheckBtn');
const saveBtn = document.getElementById('saveBtn');
const statusText = document.getElementById('statusText');
const recentClosedList = document.getElementById('recentClosedList');
const refreshVaultBtn = document.getElementById('refreshVaultBtn');
const clearVaultBtn = document.getElementById('clearVaultBtn');
const metricDuration = document.getElementById('metricDuration');
const metricCommandsDay = document.getElementById('metricCommandsDay');
const metricUndoRate = document.getElementById('metricUndoRate');
const resetMetricsBtn = document.getElementById('resetMetricsBtn');

function setStatus(message) {
  statusText.textContent = formatShortFeedback(message);
}

async function loadSettings() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const settings = { ...DEFAULT_SETTINGS, ...(stored[STORAGE_KEYS.SETTINGS] || {}) };
  langSelect.value = settings.lang;
  speakReplies.checked = Boolean(settings.speakReplies);
  usePromptApi.checked = Boolean(settings.useBuiltInPromptApi);

  const available = await isPromptApiAvailable();
  promptApiStatus.textContent = available
    ? 'On-device Prompt API detected and ready.'
    : 'On-device Prompt API unavailable here; rule-based parser active.';
}

function formatTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return 'Recently';
  }
}

async function renderRecentClosures() {
  const sessions = await getRecentClosures();
  recentClosedList.textContent = '';

  if (sessions.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No recently closed sessions.';
    recentClosedList.appendChild(empty);
    return;
  }

  for (const session of sessions) {
    const card = document.createElement('div');
    card.className = 'vault-entry';

    const head = document.createElement('div');
    head.className = 'vault-entry-head';

    const meta = document.createElement('span');
    meta.className = 'vault-meta';
    meta.textContent = `${formatTime(session.timestamp)} · ${session.tabs.length} tab${session.tabs.length > 1 ? 's' : ''}`;

    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.textContent = 'Restore';
    restoreBtn.addEventListener('click', async () => {
      restoreBtn.disabled = true;
      const res = await undoLast({ sessionIndex: session.sessionIndex });
      setStatus(res.message);
      await renderRecentClosures();
    });

    head.append(meta, restoreBtn);

    const list = document.createElement('ul');
    list.className = 'vault-tabs';
    const previewTabs = session.tabs.slice(0, 5);
    for (const tab of previewTabs) {
      const li = document.createElement('li');
      li.textContent = tab.title ? `${tab.title} — ${tab.url}` : tab.url;
      list.appendChild(li);
    }
    if (session.tabs.length > previewTabs.length) {
      const more = document.createElement('li');
      more.textContent = `+${session.tabs.length - previewTabs.length} more tabs`;
      list.appendChild(more);
    }

    card.append(head, list);
    recentClosedList.appendChild(card);
  }
}

saveBtn.addEventListener('click', async () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    lang: langSelect.value,
    speakReplies: speakReplies.checked,
    useBuiltInPromptApi: usePromptApi.checked
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
  setStatus('Settings saved.');
});

micCheckBtn.addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    setStatus('Microphone access granted.');
  } catch {
    setStatus('Microphone blocked. Allow mic in site settings.');
  }
});

refreshVaultBtn.addEventListener('click', () => {
  renderRecentClosures();
});

clearVaultBtn.addEventListener('click', async () => {
  await chrome.storage.local.remove(STORAGE_KEYS.VAULT);
  setStatus('Closed tab history cleared.');
  await renderRecentClosures();
});

async function renderMetrics() {
  const m = await getMetricsSummary();
  metricDuration.textContent = `${m.avgDurationMs} ms avg (${m.lastDurationMs} ms last)`;
  metricCommandsDay.textContent = `${m.commandsToday} today · ${m.commandsPerDay}/day`;
  metricUndoRate.textContent = `${m.undoRate}% (${m.totalUndoCount}/${m.totalCommands})`;
}

resetMetricsBtn.addEventListener('click', async () => {
  await resetMetrics();
  setStatus('Local metrics reset.');
  await renderMetrics();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes[STORAGE_KEYS.VAULT]) {
    renderRecentClosures();
  }
  if (changes[STORAGE_KEYS.METRICS]) {
    renderMetrics();
  }
});

// Keep MSG imported/available for future quick actions from options if needed.
void MSG;

loadSettings();
renderRecentClosures();
renderMetrics();
