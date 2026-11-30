import { formatShortFeedback } from './feedback.js';

/**
 * Executes local tab, group, and RAM-saving actions via Chrome MV3 APIs.
 * Full intent handlers will be wired in Step 3.
 */
export class TabManager {
  /**
   * @param {{ action: string, target?: string, raw?: string }} intent
   * @returns {Promise<{ ok: boolean, message: string }>}
   */
  async execute(intent) {
    if (!intent || !intent.action) {
      return { ok: false, message: formatShortFeedback('Did not catch a tab command.') };
    }

    // Step 3 will implement switch, close, group, discard, dedupe, mute, undo.
    return {
      ok: true,
      message: formatShortFeedback(`Received ${intent.action}. Tab actions ready in Step 3.`)
    };
  }
}

