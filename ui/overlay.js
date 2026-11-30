(() => {
  if (window.__VOICETAB_OVERLAY_LOADED__) return;
  window.__VOICETAB_OVERLAY_LOADED__ = true;

  const MSG_TOGGLE = 'VOICETAB_TOGGLE_LISTENING';
  const MSG_START_CAPTURE = 'VOICETAB_START_CAPTURE';
  const MSG_OVERLAY_STATE = 'VOICETAB_OVERLAY_STATE';
  const MSG_FEEDBACK = 'VOICETAB_FEEDBACK';
  const MSG_CONFIRM_PENDING = 'VOICETAB_CONFIRM_PENDING';
  const MSG_CANCEL_ACTION = 'VOICETAB_CANCEL_ACTION';
  const MSG_UNDO_LAST = 'VOICETAB_UNDO_LAST';
  const MSG_OPEN_OPTIONS = 'VOICETAB_OPEN_OPTIONS';

  let isVisible = false;
  let currentState = 'idle';
  let previousFocusEl = null;

  let hostEl = null;
  let cardEl = null;
  let micBtn = null;
  let stateLabelEl = null;
  let transcriptEl = null;
  let planEl = null;
  let toastRowEl = null;
  let feedbackEl = null;
  let confirmBtn = null;
  let undoBtn = null;
  let closeBtn = null;

  let undoInterval = null;
  let hideTimer = null;
  let escBound = false;

  function clearTimers() {
    if (undoInterval) {
      clearInterval(undoInterval);
      undoInterval = null;
    }
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function onGlobalKeyDown(event) {
    if (event.key === 'Escape' && isVisible) {
      event.preventDefault();
      event.stopPropagation();
      cancelAndHide();
    }
  }

  function attachEscListener() {
    if (escBound) return;
    document.addEventListener('keydown', onGlobalKeyDown, true);
    escBound = true;
  }

  function detachEscListener() {
    if (!escBound) return;
    document.removeEventListener('keydown', onGlobalKeyDown, true);
    escBound = false;
  }

  function ensureOverlay() {
    if (hostEl) return;

    hostEl = document.createElement('div');
    hostEl.id = 'voicetab-overlay-host';
    const shadow = hostEl.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        color-scheme: light dark;
        --vt-bg: #111827;
        --vt-surface: #1f2937;
        --vt-border: #374151;
        --vt-text: #f9fafb;
        --vt-muted: #9ca3af;
        --vt-accent: #2563eb;
        --vt-listen: #ef4444;
        --vt-think: #f59e0b;
        --vt-done: #10b981;
        --vt-undo-bg: #f59e0b;
        --vt-undo-fg: #111827;
        --vt-focus: #60a5fa;
        --vt-shadow: 0 12px 30px rgba(0, 0, 0, 0.35);
      }

      @media (prefers-color-scheme: light) {
        :host {
          --vt-bg: #ffffff;
          --vt-surface: #f3f4f6;
          --vt-border: #d1d5db;
          --vt-text: #111827;
          --vt-muted: #4b5563;
          --vt-accent: #2563eb;
          --vt-listen: #dc2626;
          --vt-think: #d97706;
          --vt-done: #059669;
          --vt-undo-bg: #f59e0b;
          --vt-undo-fg: #111827;
          --vt-focus: #1d4ed8;
          --vt-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
        }
      }

      .vt-card {
        pointer-events: auto;
        display: none;
        flex-direction: column;
        gap: 8px;
        width: 320px;
        max-width: calc(100vw - 32px);
        padding: 12px;
        border-radius: 14px;
        background: var(--vt-bg);
        color: var(--vt-text);
        border: 1px solid var(--vt-border);
        box-shadow: var(--vt-shadow);
        font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        font-size: 13px;
        line-height: 1.35;
      }

      .vt-card.open {
        display: flex;
      }

      .vt-header {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .vt-mic {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: var(--vt-accent);
        color: #ffffff;
        cursor: pointer;
        flex-shrink: 0;
        font-size: 12px;
        font-weight: 700;
      }

      .vt-card[data-state="listening"] .vt-mic {
        background: var(--vt-listen);
        box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.25);
      }

      .vt-card[data-state="thinking"] .vt-mic {
        background: var(--vt-think);
        box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.25);
      }

      .vt-card[data-state="done"] .vt-mic {
        background: var(--vt-done);
      }

      @media (prefers-reduced-motion: no-preference) {
        .vt-card[data-state="listening"] .vt-mic {
          animation: vt-pulse 1.4s ease-in-out infinite;
        }
        @keyframes vt-pulse {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.06); }
        }
      }

      .vt-title-wrap {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }

      .vt-brand {
        font-weight: 700;
        font-size: 12px;
        letter-spacing: 0.02em;
      }

      .vt-state-label {
        font-size: 11px;
        color: var(--vt-muted);
      }

      .vt-icon-btn {
        border: 1px solid var(--vt-border);
        background: var(--vt-surface);
        color: var(--vt-text);
        border-radius: 6px;
        padding: 3px 7px;
        font-size: 11px;
        cursor: pointer;
      }

      .vt-transcript {
        padding: 7px 9px;
        border-radius: 8px;
        background: var(--vt-surface);
        color: var(--vt-text);
        font-size: 12.5px;
        word-break: break-word;
      }

      .vt-transcript.interim {
        color: var(--vt-muted);
        font-style: italic;
      }

      .vt-plan {
        font-size: 12px;
        color: var(--vt-muted);
        padding: 0 2px;
      }

      .vt-toast {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding-top: 6px;
        border-top: 1px solid var(--vt-border);
      }

      .vt-feedback {
        flex: 1;
        font-size: 12px;
        font-weight: 500;
      }

      .vt-actions {
        display: flex;
        gap: 6px;
        flex-shrink: 0;
      }

      .vt-btn {
        border: none;
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
      }

      .vt-btn-undo {
        background: var(--vt-undo-bg);
        color: var(--vt-undo-fg);
      }

      .vt-btn-confirm {
        background: var(--vt-accent);
        color: #ffffff;
      }

      .hidden {
        display: none;
      }

      button:focus-visible {
        outline: 2px solid var(--vt-focus);
        outline-offset: 2px;
      }
    `;

    cardEl = document.createElement('section');
    cardEl.className = 'vt-card';
    cardEl.setAttribute('role', 'dialog');
    cardEl.setAttribute('aria-label', 'VoiceTab assistant');
    cardEl.setAttribute('aria-modal', 'false');
    cardEl.dataset.state = 'idle';

    const header = document.createElement('div');
    header.className = 'vt-header';

    micBtn = document.createElement('button');
    micBtn.type = 'button';
    micBtn.className = 'vt-mic';
    micBtn.setAttribute('aria-label', 'Start VoiceTab capture');
    micBtn.textContent = 'Mic';
    micBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: MSG_START_CAPTURE });
    });

    const titleWrap = document.createElement('div');
    titleWrap.className = 'vt-title-wrap';

    const brandEl = document.createElement('span');
    brandEl.className = 'vt-brand';
    brandEl.textContent = 'VoiceTab · en-IN';

    stateLabelEl = document.createElement('span');
    stateLabelEl.className = 'vt-state-label';
    stateLabelEl.textContent = 'Ready (Alt+Shift+V)';

    titleWrap.append(brandEl, stateLabelEl);

    const optBtn = document.createElement('button');
    optBtn.type = 'button';
    optBtn.className = 'vt-icon-btn';
    optBtn.setAttribute('aria-label', 'VoiceTab settings');
    optBtn.textContent = 'Opts';
    optBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: MSG_OPEN_OPTIONS });
    });

    closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'vt-icon-btn';
    closeBtn.setAttribute('aria-label', 'Cancel and close VoiceTab (Escape)');
    closeBtn.textContent = 'Esc';
    closeBtn.addEventListener('click', () => {
      cancelAndHide();
    });

    header.append(micBtn, titleWrap, optBtn, closeBtn);

    transcriptEl = document.createElement('div');
    transcriptEl.className = 'vt-transcript hidden';
    transcriptEl.setAttribute('aria-live', 'polite');

    planEl = document.createElement('div');
    planEl.className = 'vt-plan hidden';

    toastRowEl = document.createElement('div');
    toastRowEl.className = 'vt-toast hidden';
    toastRowEl.setAttribute('role', 'status');
    toastRowEl.setAttribute('aria-live', 'polite');

    feedbackEl = document.createElement('span');
    feedbackEl.className = 'vt-feedback';

    const actionsEl = document.createElement('div');
    actionsEl.className = 'vt-actions';

    confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'vt-btn vt-btn-confirm hidden';
    confirmBtn.textContent = 'Confirm';
    confirmBtn.addEventListener('click', async () => {
      confirmBtn.classList.add('hidden');
      setState('thinking');
      try {
        await chrome.runtime.sendMessage({ type: MSG_CONFIRM_PENDING });
      } catch {
        feedbackEl.textContent = 'Confirm failed.';
      }
    });

    undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'vt-btn vt-btn-undo hidden';
    undoBtn.textContent = 'Undo (15s)';
    undoBtn.addEventListener('click', async () => {
      clearTimers();
      undoBtn.classList.add('hidden');
      feedbackEl.textContent = 'Restoring tabs...';
      try {
        const res = await chrome.runtime.sendMessage({ type: MSG_UNDO_LAST });
        feedbackEl.textContent = res?.message || 'Restored.';
      } catch {
        feedbackEl.textContent = 'Undo failed.';
      }
      hideTimer = setTimeout(() => setVisible(false), 3500);
    });

    actionsEl.append(confirmBtn, undoBtn);
    toastRowEl.append(feedbackEl, actionsEl);

    cardEl.append(header, transcriptEl, planEl, toastRowEl);
    shadow.append(style, cardEl);
    (document.documentElement || document.body).appendChild(hostEl);
  }

  function setState(nextState) {
    currentState = nextState || 'idle';
    cardEl.dataset.state = currentState;

    const labels = {
      idle: 'Ready (Alt+Shift+V)',
      listening: 'Listening (en-IN)...',
      thinking: 'Thinking...',
      done: 'Done'
    };
    stateLabelEl.textContent = labels[currentState] || 'Ready';
    micBtn.setAttribute('aria-label', `VoiceTab mic (${currentState})`);
  }

  function setVisible(next) {
    ensureOverlay();
    if (next && !isVisible) {
      previousFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      attachEscListener();
    } else if (!next && isVisible) {
      detachEscListener();
      if (previousFocusEl && previousFocusEl.isConnected && hostEl.shadowRoot?.activeElement) {
        previousFocusEl.focus();
      }
      previousFocusEl = null;
    }

    isVisible = next;
    cardEl.classList.toggle('open', isVisible);
  }

  function cancelAndHide() {
    clearTimers();
    undoBtn?.classList.add('hidden');
    confirmBtn?.classList.add('hidden');
    setVisible(false);
    chrome.runtime.sendMessage({ type: MSG_CANCEL_ACTION }).catch(() => {});
  }

  function startUndoCountdown(undoTimeoutMs = 15000) {
    let remainingSec = Math.max(1, Math.ceil(undoTimeoutMs / 1000));
    undoBtn.textContent = `Undo (${remainingSec}s)`;
    undoBtn.classList.remove('hidden');

    undoInterval = setInterval(() => {
      remainingSec -= 1;
      if (remainingSec <= 0) {
        clearTimers();
        undoBtn.classList.add('hidden');
        setVisible(false);
        return;
      }
      undoBtn.textContent = `Undo (${remainingSec}s)`;
    }, 1000);
  }

  function applyOverlayPayload(payload) {
    ensureOverlay();
    clearTimers();

    const state = payload.state || 'done';
    setState(state);

    if (payload.transcript) {
      transcriptEl.textContent = payload.transcript;
      transcriptEl.classList.toggle('interim', Boolean(payload.isInterim));
      transcriptEl.classList.remove('hidden');
    } else if (state === 'idle') {
      transcriptEl.classList.add('hidden');
    }

    if (payload.planPreview) {
      planEl.textContent = `Plan: ${payload.planPreview}`;
      planEl.classList.remove('hidden');
    } else {
      planEl.classList.add('hidden');
    }

    const hasMessage = Boolean(payload.message);
    confirmBtn.classList.toggle('hidden', !payload.needsConfirmation);
    undoBtn.classList.add('hidden');

    if (hasMessage || payload.needsConfirmation || payload.showUndo) {
      feedbackEl.textContent = payload.message || 'Done.';
      toastRowEl.classList.remove('hidden');
    } else {
      toastRowEl.classList.add('hidden');
    }

    setVisible(true);

    if (payload.showUndo) {
      startUndoCountdown(payload.undoTimeoutMs ?? 15000);
    } else if (state === 'done' && !payload.needsConfirmation && !payload.ambiguity) {
      hideTimer = setTimeout(() => setVisible(false), 5000);
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === MSG_TOGGLE) {
      ensureOverlay();
      if (isVisible) {
        cancelAndHide();
      } else {
        setState('idle');
        setVisible(true);
        micBtn.focus();
      }
      sendResponse({ ok: true, visible: isVisible });
      return false;
    }

    if (message?.type === MSG_OVERLAY_STATE) {
      applyOverlayPayload(message);
      sendResponse({ ok: true });
      return false;
    }

    if (message?.type === MSG_FEEDBACK) {
      applyOverlayPayload({
        state: 'done',
        message: message.message,
        showUndo: message.showUndo,
        undoTimeoutMs: message.undoTimeoutMs
      });
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();
