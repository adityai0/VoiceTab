/**
 * Text-to-Speech adapter interface.
 * Implement this contract to plug in speechSynthesis (default) or future TTS providers.
 */
export class TtsAdapter {
  /**
   * @param {{ lang?: string, rate?: number }} [options]
   */
  constructor(options = {}) {
    this.options = options;
  }

  /** @returns {boolean} */
  isSupported() {
    throw new Error('TtsAdapter.isSupported() must be implemented.');
  }

  /**
   * @param {string} text
   * @returns {Promise<void>}
   */
  async speak(text) {
    throw new Error('TtsAdapter.speak() must be implemented.');
  }

  /** @returns {void} */
  cancel() {
    throw new Error('TtsAdapter.cancel() must be implemented.');
  }
}

