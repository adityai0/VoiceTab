import test from 'node:test';
import assert from 'node:assert/strict';

import { formatShortFeedback } from '../core/feedback.js';
import { SttAdapter } from '../adapters/stt-adapter.js';
import { TtsAdapter } from '../adapters/tts-adapter.js';
import { IntentAdapter } from '../adapters/intent-adapter.js';

test('formatShortFeedback enforces under 20 words', () => {
  const longText =
    'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone';
  const result = formatShortFeedback(longText);
  const words = result.split(/\s+/).filter(Boolean);
  assert.ok(words.length < 20, `Expected < 20 words, got ${words.length}`);
});

test('adapter base interfaces reject unimplemented calls', async () => {
  const stt = new SttAdapter();
  const tts = new TtsAdapter();
  const intent = new IntentAdapter();

  assert.throws(() => stt.isSupported(), /must be implemented/);
  assert.throws(() => tts.isSupported(), /must be implemented/);
  await assert.rejects(() => intent.parse('close youtube'), /must be implemented/);
});

