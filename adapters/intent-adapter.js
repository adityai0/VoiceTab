/**
 * Intent parsing adapter interface.
 * Implement this contract for local rule-based parsing (default) or future NLU engines.
 */
export class IntentAdapter {
  /**
   * Parses a spoken transcript into a structured tab intent.
   * @param {string} transcript
   * @param {{ tabs?: Array<{ id: number, title: string, url: string }> }} [context]
   * @returns {Promise<{ action: string, target?: string, raw: string, confidence: number }>}
   */
  async parse(transcript, context = {}) {
    throw new Error('IntentAdapter.parse() must be implemented.');
  }
}

