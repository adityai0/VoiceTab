import { STT_DEFAULTS } from '../core/constants.js';
import { SttAdapter } from './stt-adapter.js';

/**
 * Local Web Speech API STT adapter configured for Indian English (en-IN).
 * Runs in extension window/document context with zero external network calls from VoiceTab.
 */
export class WebSpeechSttAdapter extends SttAdapter {
  /**
   * @param {{
   *   lang?: string,
   *   continuous?: boolean,
   *   interimResults?: boolean,
   *   silenceTimeoutMs?: number,
   *   confidenceThreshold?: number,
   *   recognitionFactory?: () => any,
   *   onResult?: (text: string, isFinal: boolean, meta?: { confidence: number }) => void,
   *   onError?: (err: Error) => void,
   *   onStateChange?: (listening: boolean) => void
   * }} [options]
   */
  constructor(options = {}) {
    super(options);
    this.lang = options.lang ?? STT_DEFAULTS.LANG;
    this.continuous = false; // Hard requirement: single-utterance capture.
    this.interimResults = options.interimResults ?? STT_DEFAULTS.INTERIM_RESULTS;
    this.silenceTimeoutMs = options.silenceTimeoutMs ?? STT_DEFAULTS.SILENCE_TIMEOUT_MS;
    this.confidenceThreshold = options.confidenceThreshold ?? STT_DEFAULTS.CONFIDENCE_THRESHOLD;
    this.recognitionFactory = options.recognitionFactory ?? null;

    this._recognition = null;
    this._silenceTimer = null;
    this._listening = false;
    this._stoppedManually = false;
  }

  /** @returns {boolean} */
  isSupported() {
    if (typeof this.recognitionFactory === 'function') return true;
    return Boolean(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);
  }

  /** @returns {boolean} */
  isListening() {
    return this._listening;
  }

  _createRecognition() {
    if (typeof this.recognitionFactory === 'function') {
      return this.recognitionFactory();
    }
    const Ctor = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!Ctor) {
      throw new Error('Speech recognition unavailable. Use typed input.');
    }
    return new Ctor();
  }

  _clearSilenceTimer() {
    if (this._silenceTimer !== null) {
      clearTimeout(this._silenceTimer);
      this._silenceTimer = null;
    }
  }

  _resetSilenceTimer() {
    this._clearSilenceTimer();
    this._silenceTimer = setTimeout(() => {
      if (!this._listening) return;
      this._stoppedManually = true;
      this._setListening(false);
      try {
        this._recognition?.stop();
      } catch {
        // Ignore stop errors if already ended.
      }
      this.options.onError?.(new Error('Silence timeout. Mic stopped.'));
    }, this.silenceTimeoutMs);
  }

  _setListening(next) {
    if (this._listening === next) return;
    this._listening = next;
    this.options.onStateChange?.(next);
  }

  /** @returns {Promise<void>} */
  async start() {
    if (this._listening) return;
    if (!this.isSupported()) {
      const err = new Error('Speech recognition unavailable. Use typed input.');
      this.options.onError?.(err);
      throw err;
    }

    const recognition = this._createRecognition();
    recognition.lang = this.lang;
    recognition.continuous = false;
    recognition.interimResults = this.interimResults;
    recognition.maxAlternatives = 1;

    this._recognition = recognition;
    this._stoppedManually = false;

    recognition.onspeechstart = () => {
      this._resetSilenceTimer();
    };

    recognition.onresult = (event) => {
      this._resetSilenceTimer();
      let interimTranscript = '';

      for (let i = event.resultIndex ?? 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const alt = result?.[0];
        const transcript = String(alt?.transcript ?? '').trim();
        const confidence = typeof alt?.confidence === 'number' ? alt.confidence : 1;

        if (!transcript) continue;

        if (result.isFinal) {
          this._clearSilenceTimer();
          if (confidence < this.confidenceThreshold) {
            this.options.onError?.(
              new Error('Low voice confidence. Repeat or type command.')
            );
            return;
          }
          this.options.onResult?.(transcript, true, { confidence });
        } else {
          interimTranscript += (interimTranscript ? ' ' : '') + transcript;
        }
      }

      if (interimTranscript) {
        this.options.onResult?.(interimTranscript, false, { confidence: 0 });
      }
    };

    recognition.onerror = (event) => {
      this._clearSilenceTimer();
      this._setListening(false);
      if (this._stoppedManually && event?.error === 'aborted') return;

      const msg = mapSpeechError(event?.error);
      this.options.onError?.(new Error(msg));
    };

    recognition.onend = () => {
      this._clearSilenceTimer();
      this._setListening(false);
    };

    this._setListening(true);
    this._resetSilenceTimer();

    try {
      recognition.start();
    } catch (err) {
      this._clearSilenceTimer();
      this._setListening(false);
      const wrapped = err instanceof Error ? err : new Error('Could not start microphone.');
      this.options.onError?.(wrapped);
      throw wrapped;
    }
  }

  /** @returns {void} */
  stop() {
    this._stoppedManually = true;
    this._clearSilenceTimer();
    this._setListening(false);
    try {
      this._recognition?.stop();
    } catch {
      // Ignore stop errors if recognition is already stopped.
    }
  }
}

/**
 * Maps Web Speech API error codes into short (< 20 words) actionable messages.
 * @param {string | undefined} code
 * @returns {string}
 */
function mapSpeechError(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Mic blocked. Allow mic once or type command below.';
    case 'no-speech':
      return 'No speech detected. Try again or type command.';
    case 'audio-capture':
      return 'No microphone found. Check input device or type command.';
    case 'network':
      return 'Speech service error. Use typed command below.';
    default:
      return 'Voice capture failed. Try again or type command.';
  }
}

