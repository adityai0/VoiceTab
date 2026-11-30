import { TtsAdapter } from './tts-adapter.js';

export const TTS_DEFAULTS = Object.freeze({
  LANG: 'en-IN',
  RATE: 1.15,
  MAX_DURATION_MS: 2000
});

/**
 * Picks the best available voice for the requested locale (e.g. en-IN).
 * @param {Array<{ lang?: string, name?: string }>} voices
 * @param {string} lang
 */
export function selectVoiceForLang(voices = [], lang = TTS_DEFAULTS.LANG) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const target = lang.toLowerCase();
  const base = target.split('-')[0];

  return (
    voices.find((v) => v?.lang?.toLowerCase() === target) ||
    voices.find((v) => v?.lang?.toLowerCase().startsWith(target)) ||
    voices.find((v) => v?.lang?.toLowerCase().startsWith(`${base}-in`)) ||
    voices.find((v) => v?.lang?.toLowerCase().startsWith(base)) ||
    null
  );
}

/**
 * Local Web Speech API (window.speechSynthesis) TTS adapter.
 * Prefers an en-IN voice, enforces a < 2s utterance cap, and supports a mute toggle.
 */
export class WebSpeechTtsAdapter extends TtsAdapter {
  /**
   * @param {{
   *   lang?: string,
   *   rate?: number,
   *   maxDurationMs?: number,
   *   muted?: boolean,
   *   synth?: any,
   *   utteranceFactory?: (text: string) => any
   * }} [options]
   */
  constructor(options = {}) {
    super(options);
    this.lang = options.lang ?? TTS_DEFAULTS.LANG;
    this.rate = options.rate ?? TTS_DEFAULTS.RATE;
    this.maxDurationMs = options.maxDurationMs ?? TTS_DEFAULTS.MAX_DURATION_MS;
    this.muted = Boolean(options.muted);
    this.synth = options.synth ?? globalThis.speechSynthesis ?? null;
    this.utteranceFactory =
      options.utteranceFactory ??
      ((text) => new globalThis.SpeechSynthesisUtterance(text));

    this._activeTimer = null;
    this._resolveActive = null;
  }

  /** @returns {boolean} */
  isSupported() {
    if (!this.synth) return false;
    if (typeof this.utteranceFactory === 'function' && this.options.utteranceFactory) return true;
    return typeof globalThis.SpeechSynthesisUtterance === 'function';
  }

  /** @returns {boolean} */
  isMuted() {
    return this.muted;
  }

  /**
   * @param {boolean} muted
   * @returns {boolean}
   */
  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) {
      this.cancel();
    }
    return this.muted;
  }

  /** @returns {boolean} */
  toggleMuted() {
    return this.setMuted(!this.muted);
  }

  _clearActive() {
    if (this._activeTimer !== null) {
      clearTimeout(this._activeTimer);
      this._activeTimer = null;
    }
    if (this._resolveActive) {
      const resolve = this._resolveActive;
      this._resolveActive = null;
      resolve();
    }
  }

  /**
   * Speaks short feedback text using an en-IN voice, capped under maxDurationMs (2000ms).
   * @param {string} text
   * @returns {Promise<void>}
   */
  async speak(text) {
    const clean = String(text ?? '').trim();
    if (!clean || this.muted || !this.isSupported()) {
      return;
    }

    this.cancel();

    return new Promise((resolve) => {
      this._resolveActive = resolve;

      let utterance;
      try {
        utterance = this.utteranceFactory(clean);
      } catch {
        this._clearActive();
        return;
      }

      utterance.lang = this.lang;
      utterance.rate = this.rate;

      const voices = typeof this.synth.getVoices === 'function' ? this.synth.getVoices() : [];
      const voice = selectVoiceForLang(voices, this.lang);
      if (voice) {
        utterance.voice = voice;
      }

      const finish = () => {
        this._clearActive();
      };

      utterance.onend = finish;
      utterance.onerror = finish;

      this._activeTimer = setTimeout(() => {
        try {
          this.synth.cancel();
        } catch {
          // Ignore synth cancel errors.
        }
        finish();
      }, this.maxDurationMs);

      try {
        this.synth.speak(utterance);
      } catch {
        finish();
      }
    });
  }

  /** @returns {void} */
  cancel() {
    try {
      this.synth?.cancel?.();
    } catch {
      // Ignore synth cancel errors.
    }
    this._clearActive();
  }
}

