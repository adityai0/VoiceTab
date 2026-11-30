/**
 * Shared constants, message types, and default settings for VoiceTab.
 * Zero external dependencies or network endpoints.
 */

export const MSG = Object.freeze({
  TOGGLE_LISTENING: 'VOICETAB_TOGGLE_LISTENING',
  START_CAPTURE: 'VOICETAB_START_CAPTURE',
  RUN_TRANSCRIPT: 'VOICETAB_RUN_TRANSCRIPT',
  OVERLAY_STATE: 'VOICETAB_OVERLAY_STATE',
  FEEDBACK: 'VOICETAB_FEEDBACK',
  CONFIRM_PENDING: 'VOICETAB_CONFIRM_PENDING',
  CANCEL_ACTION: 'VOICETAB_CANCEL_ACTION',
  UNDO_LAST: 'VOICETAB_UNDO_LAST',
  GET_STATE: 'VOICETAB_GET_STATE',
  OPEN_OPTIONS: 'VOICETAB_OPEN_OPTIONS'
});

export const STORAGE_KEYS = Object.freeze({
  SETTINGS: 'voicetab_settings',
  DOMAIN_CATEGORIES: 'voicetab_domain_categories',
  VAULT: 'voicetab_vault',
  METRICS: 'voicetab_metrics'
});

export const DEFAULT_SETTINGS = Object.freeze({
  lang: 'en-IN',
  speakReplies: true,
  useBuiltInPromptApi: false,
  autoDiscardIdleMinutes: 0,
  maxFeedbackWords: 19
});

export const OFFSCREEN_PATH = 'ui/offscreen.html';
export const LISTEN_PAGE_PATH = 'ui/listen.html';

export const STT_DEFAULTS = Object.freeze({
  LANG: 'en-IN',
  CONTINUOUS: false,
  INTERIM_RESULTS: true,
  SILENCE_TIMEOUT_MS: 6000,
  CONFIDENCE_THRESHOLD: 0.55
});

