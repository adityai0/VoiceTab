import { DEFAULT_SETTINGS } from './constants.js';

/**
 * Truncates feedback text so UI and TTS replies stay strictly under 20 words.
 * @param {string} text
 * @param {number} [maxWords=19]
 * @returns {string}
 */
export function formatShortFeedback(text, maxWords = DEFAULT_SETTINGS.maxFeedbackWords) {
  const cleaned = String(text ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'Ready.';

  const words = cleaned.split(' ');
  if (words.length <= maxWords) return cleaned;

  return `${words.slice(0, maxWords).join(' ').replace(/[.,;:!?]+$/, '')}.`;
}

/**
 * Success template:
 * "Done. Closed {n}, grouped {m}, kept {k}."
 * @param {{ closed?: number, grouped?: number, kept?: number }} [counts={}]
 * @returns {string}
 */
export function formatSuccessFeedback({ closed = 0, grouped = 0, kept = 0 } = {}) {
  return formatShortFeedback(`Done. Closed ${closed}, grouped ${grouped}, kept ${kept}.`);
}

/**
 * Ambiguity question template:
 * "Found {n} tabs matching '{q}'. Close all, or only inactive?"
 * @param {{ count: number, query: string }} params
 * @returns {string}
 */
export function formatAmbiguityFeedback({ count = 0, query = '' } = {}) {
  const safeQuery = String(query ?? '')
    .trim()
    .replace(/['"\s]+/g, ' ')
    .split(' ')
    .slice(0, 3)
    .join(' ') || 'query';
  return formatShortFeedback(
    `Found ${count} tabs matching '${safeQuery}'. Close all, or only inactive?`
  );
}

/**
 * Destructive confirmation question template:
 * "This will close {n} tabs. Say 'confirm' to proceed."
 * @param {{ count: number }} params
 * @returns {string}
 */
export function formatDestructiveFeedback({ count = 0 } = {}) {
  return formatShortFeedback(
    `This will close ${count} tab${count === 1 ? '' : 's'}. Say 'confirm' to proceed.`
  );
}

/**
 * Returns true when a response poses a question requiring a follow-up voice reply.
 * @param {{ needs_confirmation?: boolean, ambiguity?: any, expectReply?: boolean }} response
 * @returns {boolean}
 */
export function shouldReopenMic(response) {
  return Boolean(response?.expectReply || response?.needs_confirmation || response?.ambiguity);
}
