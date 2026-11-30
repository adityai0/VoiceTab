/**
 * Local transcript normalizer for VoiceTab (en-IN + Hinglish).
 * Lowercases, strips spoken fillers, maps Hinglish tab verbs to canonical English verbs,
 * and resolves mid-utterance self-corrections ("actually", "no wait", "nahi").
 */

const FILLER_WORDS = [
  'um',
  'umm',
  'uh',
  'uhh',
  'er',
  'ah',
  'like',
  'yaar',
  'bhai',
  'bro',
  'arre',
  'arey',
  'please',
  'pls',
  'just',
  'basically',
  'matlab',
  'wala',
  'wali',
  'wale',
  'my',
  'those',
  'these'
];

const FILLER_REGEX = new RegExp(`\\b(?:${FILLER_WORDS.join('|')})\\b`, 'gi');

const HINGLISH_PHRASE_MAP = [
  [/\bband\s+kar\s+do\b/gi, 'close'],
  [/\bband\s+kardo\b/gi, 'close'],
  [/\bband\s+karo\b/gi, 'close'],
  [/\bband\s+kar\b/gi, 'close'],
  [/\bbandh\s+karo\b/gi, 'close'],
  [/\bhata\s+do\b/gi, 'close'],
  [/\bhatado\b/gi, 'close'],
  [/\bhatao\b/gi, 'close'],
  [/\bnikal\s+do\b/gi, 'close'],
  [/\bnikaldo\b/gi, 'close'],
  [/\bnikalo\b/gi, 'close'],
  [/\bdiscard\b/gi, 'close'],
  [/\brakh\s+lo\b/gi, 'keep'],
  [/\brakhlo\b/gi, 'keep'],
  [/\brakho\b/gi, 'keep'],
  [/\bbacha\s+lo\b/gi, 'keep'],
  [/\bbachao\b/gi, 'keep'],
  [/\bkhol\s+do\b/gi, 'open'],
  [/\bkholdo\b/gi, 'open'],
  [/\bkholo\b/gi, 'open'],
  [/\bdikhao\b/gi, 'switch'],
  [/\bsula\s+do\b/gi, 'sleep'],
  [/\bsulao\b/gi, 'sleep'],
  [/\bwapas\s+laao\b/gi, 'undo'],
  [/\bwapas\s+lao\b/gi, 'undo'],
  [/\bgroup\s+karo\b/gi, 'group'],
  [/\bmute\s+karo\b/gi, 'mute'],
  [/\bunmute\s+karo\b/gi, 'unmute'],
  [/\bpin\s+karo\b/gi, 'pin']
];

const CANONICAL_VERBS = new Set([
  'close',
  'keep',
  'open',
  'switch',
  'group',
  'sleep',
  'mute',
  'unmute',
  'pin',
  'unpin',
  'undo'
]);

const SCOPE_WORDS = new Set([
  'this',
  'current',
  'all',
  'other',
  'others',
  'inactive',
  'unused',
  'idle',
  'duplicate',
  'duplicates',
  'left',
  'right'
]);

const PRONOUN_TARGETS = new Set(['it', 'this', 'that', 'them']);

const CORRECTION_SPLIT_REGEX = /\b(actually|no\s+wait|nahi)\b/gi;

/**
 * Strips articles and redundant "tab"/"tabs" when paired with a specific target.
 * Preserves scope phrases like "this tab", "all tabs", "inactive tabs".
 * @param {string} text
 * @returns {string}
 */
function cleanArticlesAndTabNoun(text) {
  let out = text.replace(/\b(?:the|a|an)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const tokens = out.split(' ').filter(Boolean);
  if (tokens.length >= 2) {
    const last = tokens[tokens.length - 1];
    const prev = tokens[tokens.length - 2];
    if ((last === 'tab' || last === 'tabs') && !SCOPE_WORDS.has(prev) && !CANONICAL_VERBS.has(prev)) {
      tokens.pop();
    }
  }
  return tokens.join(' ');
}

/**
 * Normalizes a single clause: lowercase, strip fillers, map Hinglish verbs,
 * clean articles/redundant tab word, and normalize SOV trailing verb to front.
 * @param {string} clause
 * @returns {{ text: string, verb: string | null, target: string }}
 */
function normalizeSingleClause(clause) {
  let s = String(clause ?? '')
    .toLowerCase()
    .replace(/['’`]/g, "'")
    .replace(/[,;!?"]+/g, ' ')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .replace(FILLER_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s) return { text: '', verb: null, target: '' };

  for (const [pattern, replacement] of HINGLISH_PHRASE_MAP) {
    s = s.replace(pattern, replacement);
  }

  s = cleanArticlesAndTabNoun(s);
  if (!s) return { text: '', verb: null, target: '' };

  const tokens = s.split(' ').filter(Boolean);

  // Handle Hinglish SOV order: "youtube close" -> "close youtube", "lofi tab keep" -> "keep lofi"
  if (tokens.length >= 2 && !CANONICAL_VERBS.has(tokens[0]) && CANONICAL_VERBS.has(tokens[tokens.length - 1])) {
    const verb = tokens.pop();
    tokens.unshift(verb);
  }

  // Strip redundant "tab"/"tabs" again if reordering exposed "<target> tab"
  if (
    tokens.length >= 3 &&
    CANONICAL_VERBS.has(tokens[0]) &&
    (tokens[tokens.length - 1] === 'tab' || tokens[tokens.length - 1] === 'tabs') &&
    !SCOPE_WORDS.has(tokens[tokens.length - 2])
  ) {
    tokens.pop();
  }

  const verb = CANONICAL_VERBS.has(tokens[0]) ? tokens[0] : null;
  const target = verb ? tokens.slice(1).join(' ') : tokens.join(' ');

  return {
    text: tokens.join(' '),
    verb,
    target
  };
}

/**
 * Normalizes a spoken or typed command into a canonical intent string.
 * Later clauses after "actually", "no wait", or "nahi" override earlier conflicting clauses.
 * @param {string} input
 * @returns {string}
 */
export function normalize(input) {
  return normalizeWithMeta(input).normalized;
}

/**
 * Normalizes a command and returns resolution metadata.
 * @param {string} input
 * @returns {{ normalized: string, raw: string, corrected: boolean, clauses: string[] }}
 */
export function normalizeWithMeta(input) {
  const raw = String(input ?? '');
  const lower = raw.toLowerCase().trim();
  if (!lower) {
    return { normalized: '', raw, corrected: false, clauses: [] };
  }

  const parts = lower.split(CORRECTION_SPLIT_REGEX);
  const segments = [];
  let pendingTrigger = null;

  for (let i = 0; i < parts.length; i += 1) {
    const piece = parts[i].trim();
    if (!piece) continue;

    if (/^(?:actually|no\s+wait|nahi)$/i.test(piece)) {
      pendingTrigger = pendingTrigger
        ? `${pendingTrigger} ${piece.toLowerCase()}`
        : piece.toLowerCase();
      continue;
    }

    const normalizedClause = normalizeSingleClause(piece);
    if (normalizedClause.text.length > 0) {
      segments.push({ ...normalizedClause, trigger: pendingTrigger });
    }
    pendingTrigger = null;
  }

  if (segments.length === 0) {
    return { normalized: '', raw, corrected: parts.length > 1, clauses: [] };
  }

  let current = segments[0];
  for (let i = 1; i < segments.length; i += 1) {
    const next = segments[i];

    if (next.verb && next.target) {
      if (PRONOUN_TARGETS.has(next.target) && current.target) {
        current = {
          verb: next.verb,
          target: current.target,
          text: `${next.verb} ${current.target}`
        };
      } else if (
        next.trigger === 'actually' &&
        current.verb === 'close' &&
        next.verb === 'keep' &&
        current.target &&
        next.target !== current.target
      ) {
        // Exception clause: "close youtube, actually keep lofi" -> keep lofi and close youtube
        current = {
          verb: 'keep',
          target: next.target,
          text: `keep ${next.target} and close ${current.target}`
        };
      } else {
        current = next;
      }
    } else if (!next.verb && next.target && current.verb) {
      // Target-only correction, e.g. "close youtube actually instagram" -> "close instagram"
      current = {
        verb: current.verb,
        target: next.target,
        text: `${current.verb} ${next.target}`
      };
    } else if (next.verb && !next.target && current.target) {
      // Verb-only correction, e.g. "close youtube nahi keep" -> "keep youtube"
      current = {
        verb: next.verb,
        target: current.target,
        text: `${next.verb} ${current.target}`
      };
    } else {
      current = next;
    }
  }

  return {
    normalized: current.text,
    raw,
    corrected: segments.length > 1,
    clauses: segments.map((c) => c.text)
  };
}

