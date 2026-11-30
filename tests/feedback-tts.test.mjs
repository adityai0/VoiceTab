import test from 'node:test';
import assert from 'node:assert/strict';

import { WebSpeechTtsAdapter, selectVoiceForLang } from '../adapters/tts-webspeech.js';
import {
  formatAmbiguityFeedback,
  formatDestructiveFeedback,
  formatSuccessFeedback,
  shouldReopenMic
} from '../core/feedback.js';
import { resolveAmbiguityReply } from '../core/plan.js';

test('feedback templates match exact phrasing and stay under 20 words', () => {
  const success = formatSuccessFeedback({ closed: 3, grouped: 2, kept: 1 });
  assert.equal(success, 'Done. Closed 3, grouped 2, kept 1.');
  assert.ok(success.split(/\s+/).length < 20);

  const ambiguity = formatAmbiguityFeedback({ count: 4, query: 'react' });
  assert.equal(ambiguity, "Found 4 tabs matching 'react'. Close all, or only inactive?");
  assert.ok(ambiguity.split(/\s+/).length < 20);

  const destructive = formatDestructiveFeedback({ count: 12 });
  assert.equal(destructive, "This will close 12 tabs. Say 'confirm' to proceed.");
  assert.ok(destructive.split(/\s+/).length < 20);
});

test('shouldReopenMic triggers only on questions', () => {
  assert.equal(shouldReopenMic({ needs_confirmation: true }), true);
  assert.equal(shouldReopenMic({ ambiguity: { query: 'react' } }), true);
  assert.equal(shouldReopenMic({ expectReply: true }), true);
  assert.equal(shouldReopenMic({ ok: true, message: 'Done.' }), false);
});

test('WebSpeechTtsAdapter prefers en-IN voice, supports mute toggle, and caps duration under 2s', async () => {
  const voices = [
    { lang: 'en-US', name: 'US' },
    { lang: 'en-IN', name: 'India' }
  ];
  assert.equal(selectVoiceForLang(voices, 'en-IN')?.name, 'India');

  const spoken = [];
  let cancelledCount = 0;
  const fakeSynth = {
    getVoices: () => voices,
    speak: (u) => {
      spoken.push(u);
      // Simulate immediate finish for normal test
      setTimeout(() => u.onend?.(), 5);
    },
    cancel: () => {
      cancelledCount += 1;
    }
  };

  const tts = new WebSpeechTtsAdapter({
    lang: 'en-IN',
    maxDurationMs: 50,
    synth: fakeSynth,
    utteranceFactory: (text) => ({ text, lang: '', rate: 1, voice: null })
  });

  assert.equal(tts.isSupported(), true);
  await tts.speak('Done. Closed 2, grouped 0, kept 0.');
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].voice.name, 'India');
  assert.equal(spoken[0].lang, 'en-IN');

  // Mute toggle blocks speech
  assert.equal(tts.toggleMuted(), true);
  await tts.speak('Should not speak');
  assert.equal(spoken.length, 1);

  // Unmute and test < 2s maxDuration cap when synth never fires onend
  tts.setMuted(false);
  fakeSynth.speak = (u) => {
    spoken.push(u);
  };
  await tts.speak('Hanging utterance');
  assert.ok(cancelledCount >= 2);
});

test('resolveAmbiguityReply handles "close all" and "only inactive" follow-up replies', () => {
  const snapshot = [
    { id: 1, title: 'React A', url: 'https://react.dev/a', active: true, audible: false, pinned: false },
    { id: 2, title: 'React B', url: 'https://react.dev/b', active: false, audible: false, pinned: false },
    { id: 3, title: 'React C', url: 'https://react.dev/c', active: false, audible: false, pinned: false }
  ];
  const ambiguity = {
    action: 'close',
    query: 'react',
    candidates: snapshot.map((t) => ({ id: t.id }))
  };

  const inactiveRes = resolveAmbiguityReply('only inactive', ambiguity, snapshot);
  assert.equal(inactiveRes.handled, true);
  assert.deepEqual(inactiveRes.plan.close_tab_ids, [2, 3]);

  const allRes = resolveAmbiguityReply('close all', ambiguity, snapshot);
  assert.equal(allRes.handled, true);
  assert.deepEqual(allRes.plan.close_tab_ids, [1, 2, 3]);

  const cancelRes = resolveAmbiguityReply('cancel', ambiguity, snapshot);
  assert.equal(cancelRes.cancelled, true);
});

