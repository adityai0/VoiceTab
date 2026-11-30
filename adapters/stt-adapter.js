/**
 * Speech-to-Text adapter interface.
 * Implement this contract to plug in Web Speech API (default) or future STT providers.
 */
export class SttAdapter {
  /**
   * @param {{ lang?: string, onResult?: (text: string, isFinal: boolean) => void, onError?: (err: Error) => void, onStateChange?: (listening: boolean) => void }} [options]
   */
  constructor(options = {}) {
    this.options = options;
  }

  /** @returns {boolean} */
  isSupported() {
    throw new Error('SttAdapter.isSupported() must be implemented.');
  }

  /** @returns {Promise<void>} */
  async start() {
    throw new Error('SttAdapter.start() must be implemented.');
  }

  /** @returns {void} */
  stop() {
    throw new Error('SttAdapter.stop() must be implemented.');
  }
}

