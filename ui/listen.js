import { WebSpeechSttAdapter } from '../adapters/stt-webspeech.js';
import { WebSpeechTtsAdapter } from '../adapters/tts-webspeech.js';
import { DEFAULT_SETTINGS, MSG, STORAGE_KEYS } from '../core/constants.js';
import { formatShortFeedback, shouldReopenMic } from '../core/feedback.js';

const micDot = document.getElementById('micDot');
const langBadge = document.getElementById('langBadge');
const toggleMicBtn = document.getElementById('toggleMicBtn');
const muteBtn = document.getElementById('muteBtn');
const optionsBtn = document.getElementById('optionsBtn');
const transcriptText = document.getElementById('transcriptText');
const commandForm = document.getElementById('commandForm');
const commandInput = document.getElementById('commandInput');
const feedbackText = document.getElementById('feedbackText');
const undoBtn = document.getElementById('undoBtn');

let stt = null;
let tts = null;
let undoTimer = null;
let pendingFollowUpTurn = false;
let currentSettings = { ...DEFAULT_SETTINGS };

function clearUndoCountdown() {
  if (undoTimer) {
    clearInterval(undoTimer);
    undoTimer = null;
  }
  undoBtn.classList.add('hidden');
}

function showUndoCountdown(seconds = 15) {
  clearUndoCountdown();
  let remaining = seconds;
  undoBtn.textContent = `Undo (${remaining}s)`;
  undoBtn.classList.remove('hidden');

  undoTimer = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearUndoCountdown();
      return;
    }
    undoBtn.textContent = `Undo (${remaining}s)`;
  }, 1000);
}

function setFeedback(text) {
  feedbackText.textContent = formatShortFeedback(text);
}

function setTranscript(text, isInterim) {
  transcriptText.textContent = text || 'Listening...';
  transcriptText.classList.toggle('interim', Boolean(isInterim));
}

function updateMuteUi() {
  const muted = Boolean(tts?.isMuted());
  muteBtn.textContent = muted ? 'Muted' : 'Voice On';
  muteBtn.setAttribute('aria-pressed', String(muted));
  muteBtn.classList.toggle('muted', muted);
}

function pushOverlayState(payload) {
  chrome.runtime
    .sendMessage({ type: MSG.OVERLAY_STATE, ...payload })
    .catch(() => {});
}

function updateListeningUi(listening) {
  micDot.classList.toggle('listening', listening);
  toggleMicBtn.classList.toggle('listening', listening);
  toggleMicBtn.textContent = listening ? 'Stop' : 'Start';
  if (listening) {
    pushOverlayState({
      state: 'listening',
      transcript: pendingFollowUpTurn ? 'Listening for reply...' : 'Listening (en-IN)...',
      isInterim: true,
      planPreview: ''
    });
  }
}

async function dispatchTranscript(transcript, meta = {}) {
  const clean = String(transcript ?? '').trim();
  if (!clean) {
    setFeedback('Enter or say a command.');
    return;
  }

  const wasFollowUpTurn = Boolean(meta.isFollowUp);
  clearUndoCountdown();
  setFeedback('Running command...');

  try {
    const response = await chrome.runtime.sendMessage({
      type: MSG.RUN_TRANSCRIPT,
      transcript: clean,
      confidence: meta.confidence ?? 1,
      source: meta.source ?? 'voice'
    });

    const msg = response?.message || 'Done.';
    setFeedback(msg);

    if (response?.showUndo) {
      showUndoCountdown(15);
    }

    if (tts) {
      await tts.speak(msg);
    }

    // After a question (ambiguity or confirmation), auto-reopen mic once for one reply.
    if (shouldReopenMic(response) && !wasFollowUpTurn && stt?.isSupported()) {
      await startListening({ isFollowUp: true });
    }
  } catch {
    setFeedback('Could not reach VoiceTab worker.');
  }
}

async function ensureMicPermission() {
  if (!navigator.mediaDevices?.getUserMedia) return;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  for (const track of stream.getTracks()) track.stop();
}

async function startListening(opts = {}) {
  if (!stt) return;
  if (stt.isListening()) {
    pendingFollowUpTurn = false;
    stt.stop();
    setFeedback('Stopped listening.');
    return;
  }

  tts?.cancel();
  pendingFollowUpTurn = Boolean(opts.isFollowUp);

  try {
    await ensureMicPermission();
    setTranscript(pendingFollowUpTurn ? 'Listening for reply...' : 'Listening...', true);
    setFeedback(pendingFollowUpTurn ? 'Reply now (en-IN).' : 'Speak now (en-IN).');
    await stt.start();
  } catch (err) {
    pendingFollowUpTurn = false;
    setFeedback(err?.message || 'Mic blocked. Type command below.');
  }
}

async function init() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  currentSettings = { ...DEFAULT_SETTINGS, ...(stored?.[STORAGE_KEYS.SETTINGS] || {}) };
  const lang = currentSettings.lang || DEFAULT_SETTINGS.lang;
  langBadge.textContent = lang;

  tts = new WebSpeechTtsAdapter({
    lang,
    muted: !currentSettings.speakReplies
  });
  updateMuteUi();

  stt = new WebSpeechSttAdapter({
    lang,
    continuous: false,
    interimResults: true,
    onStateChange: updateListeningUi,
    onResult: async (text, isFinal, meta) => {
      setTranscript(text, !isFinal);
      if (!isFinal) {
        pushOverlayState({
          state: 'listening',
          transcript: text,
          isInterim: true
        });
      } else {
        const isFollowUp = pendingFollowUpTurn;
        pendingFollowUpTurn = false;
        await dispatchTranscript(text, { ...meta, source: 'voice', isFollowUp });
      }
    },
    onError: (err) => {
      pendingFollowUpTurn = false;
      setFeedback(err?.message || 'Voice error. Type command below.');
    }
  });

  if (!stt.isSupported()) {
    toggleMicBtn.disabled = true;
    setFeedback('Speech API unavailable. Type command below.');
    commandInput.focus();
    return;
  }

  // Attempt mic start immediately when permission was previously granted.
  if (navigator.permissions?.query) {
    try {
      const perm = await navigator.permissions.query({ name: 'microphone' });
      if (perm.state === 'granted') {
        await startListening();
      } else {
        setFeedback('Click Start to allow mic once.');
      }
    } catch {
      setFeedback('Click Start or type command below.');
    }
  }
}

toggleMicBtn.addEventListener('click', () => {
  startListening();
});

muteBtn.addEventListener('click', async () => {
  if (!tts) return;
  const muted = tts.toggleMuted();
  updateMuteUi();
  currentSettings = { ...currentSettings, speakReplies: !muted };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: currentSettings });
  setFeedback(muted ? 'Voice replies muted.' : 'Voice replies enabled.');
});

optionsBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: MSG.OPEN_OPTIONS });
});

undoBtn.addEventListener('click', async () => {
  clearUndoCountdown();
  setFeedback('Restoring tabs...');
  try {
    const res = await chrome.runtime.sendMessage({ type: MSG.UNDO_LAST });
    const msg = res?.message || 'Restored.';
    setFeedback(msg);
    await tts?.speak(msg);
  } catch {
    setFeedback('Undo failed.');
  }
});

commandForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = commandInput.value.trim();
  if (!text) return;

  const isFollowUp = pendingFollowUpTurn;
  pendingFollowUpTurn = false;
  setTranscript(text, false);
  commandInput.value = '';
  await dispatchTranscript(text, { source: 'typed', confidence: 1, isFollowUp });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === MSG.TOGGLE_LISTENING) {
    startListening();
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === MSG.CANCEL_ACTION) {
    pendingFollowUpTurn = false;
    if (stt?.isListening()) stt.stop();
    tts?.cancel();
    clearUndoCountdown();
    setFeedback('Cancelled.');
    sendResponse({ ok: true });
    return false;
  }
  return false;
});

init();
