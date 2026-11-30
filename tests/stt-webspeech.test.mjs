import test from 'node:test';
import assert from 'node:assert/strict';

import { WebSpeechSttAdapter } from '../adapters/stt-webspeech.js';

function createFakeRecognition() {
  const instance = {
    lang: '',
    continuous: true,
    interimResults: false,
    maxAlternatives: 1,
    started: false,
    stopped: false,
    start() {
      this.started = true;
    },
    stop() {
      this.stopped = true;
      this.onend?.();
    },
    emitResult(results, resultIndex = 0) {
      this.onresult?.({ resultIndex, results });
    },
    emitError(error) {
      this.onerror?.({ error });
    }
  };
  return instance;
}

test('WebSpeechSttAdapter configures en-IN, continuous=false, interimResults=true', async () => {
  let rec;
  const stt = new WebSpeechSttAdapter({
    recognitionFactory: () => {
      rec = createFakeRecognition();
      return rec;
    }
  });

  await stt.start();
  assert.equal(rec.lang, 'en-IN');
  assert.equal(rec.continuous, false);
  assert.equal(rec.interimResults, true);
  assert.equal(stt.isListening(), true);
  stt.stop();
  assert.equal(stt.isListening(), false);
});

test('WebSpeechSttAdapter emits interim and high-confidence final results', async () => {
  let rec;
  const events = [];
  const stt = new WebSpeechSttAdapter({
    confidenceThreshold: 0.6,
    recognitionFactory: () => {
      rec = createFakeRecognition();
      return rec;
    },
    onResult: (text, isFinal, meta) => {
      events.push({ text, isFinal, confidence: meta.confidence });
    }
  });

  await stt.start();
  rec.emitResult([{ isFinal: false, 0: { transcript: 'close you', confidence: 0 } }]);
  rec.emitResult([{ isFinal: true, 0: { transcript: 'close youtube', confidence: 0.91 } }]);

  assert.deepEqual(events, [
    { text: 'close you', isFinal: false, confidence: 0 },
    { text: 'close youtube', isFinal: true, confidence: 0.91 }
  ]);
  stt.stop();
});

test('WebSpeechSttAdapter rejects final transcripts below confidenceThreshold', async () => {
  let rec;
  const results = [];
  const errors = [];
  const stt = new WebSpeechSttAdapter({
    confidenceThreshold: 0.7,
    recognitionFactory: () => {
      rec = createFakeRecognition();
      return rec;
    },
    onResult: (text) => results.push(text),
    onError: (err) => errors.push(err.message)
  });

  await stt.start();
  rec.emitResult([{ isFinal: true, 0: { transcript: 'mumble', confidence: 0.32 } }]);

  assert.equal(results.length, 0);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Low voice confidence/);
  stt.stop();
});

test('WebSpeechSttAdapter stops on silence timeout', async () => {
  let rec;
  const errors = [];
  const stt = new WebSpeechSttAdapter({
    silenceTimeoutMs: 40,
    recognitionFactory: () => {
      rec = createFakeRecognition();
      return rec;
    },
    onError: (err) => errors.push(err.message)
  });

  await stt.start();
  assert.equal(stt.isListening(), true);

  await new Promise((resolve) => setTimeout(resolve, 90));

  assert.equal(rec.stopped, true);
  assert.equal(stt.isListening(), false);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Silence timeout/);
});

