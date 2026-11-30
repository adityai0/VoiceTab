import test from 'node:test';
import assert from 'node:assert/strict';

import { normalize, normalizeWithMeta } from '../core/normalize.js';

const TEST_PHRASES = [
  // 1-6: Lowercasing & filler stripping (um, like, yaar, bhai)
  ['Close YouTube', 'close youtube'],
  ['UM close GitHub', 'close github'],
  ['like close reddit yaar', 'close reddit'],
  ['bhai um close twitter please', 'close twitter'],
  ['uhh like switch to stackoverflow bhai', 'switch to stackoverflow'],
  ['yaar um keep the music tab', 'keep music'],

  // 7-14: Hinglish verbs (band karo, hatao, rakho, discard, nikalo)
  ['youtube band karo', 'close youtube'],
  ['band karo amazon', 'close amazon'],
  ['bhai instagram hatao yaar', 'close instagram'],
  ['hatao the flipkart tab', 'close flipkart'],
  ['lofi tab rakho', 'keep lofi'],
  ['rakho the github tab bhai', 'keep github'],
  ['discard all twitter tabs', 'close all twitter'],
  ['netflix nikalo yaar', 'close netflix'],

  // 15-22: Self-corrections ("actually", "no wait", "nahi")
  ['close youtube, actually keep the lofi tab', 'keep lofi and close youtube'],
  ['close github no wait close gitlab', 'close gitlab'],
  ['close youtube nahi keep youtube', 'keep youtube'],
  ['band karo reddit, actually rakho reddit', 'keep reddit'],
  ['close amazon no wait actually keep flipkart', 'keep flipkart'],
  ['um close youtube yaar, nahi open leetcode', 'open leetcode'],
  ['close youtube actually instagram', 'close instagram'],
  ['close youtube, actually keep it', 'keep youtube'],

  // 23-30: Mixed dev/student commands & edge cases
  ['switch to docs', 'switch to docs'],
  ['github kholo bhai', 'open github'],
  ['inactive tabs sulao yaar', 'sleep inactive tabs'],
  ['close all social tabs', 'close all social'],
  ['mute this tab yaar', 'mute this tab'],
  ['group dev tabs bhai', 'group dev'],
  ['um like yaar bhai', ''],
  ['close youtube nahi keep', 'keep youtube']
];

test('normalize handles all 30 spoken English and Hinglish phrases', () => {
  assert.equal(TEST_PHRASES.length, 30);

  for (const [input, expected] of TEST_PHRASES) {
    assert.equal(
      normalize(input),
      expected,
      `Failed for phrase: "${input}"`
    );
  }
});

test('normalizeWithMeta marks self-corrected utterances', () => {
  const corrected = normalizeWithMeta('close youtube, actually keep the lofi tab');
  assert.equal(corrected.normalized, 'keep lofi and close youtube');
  assert.equal(corrected.corrected, true);
  assert.deepEqual(corrected.clauses, ['close youtube', 'keep lofi']);

  const plain = normalizeWithMeta('bhai youtube band karo');
  assert.equal(plain.normalized, 'close youtube');
  assert.equal(plain.corrected, false);
});
