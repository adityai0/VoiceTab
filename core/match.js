/**
 * Local tab matching engine for VoiceTab.
 * Checks title, URL, domain, category, and well-known domain aliases with Fuse-style fallback.
 */

export const ALIASES = Object.freeze({
  github: ['github.com', 'gist.github.com'],
  youtube: ['youtube.com', 'youtu.be'],
  flipkart: ['flipkart.com'],
  leetcode: ['leetcode.com'],
  supabase: ['supabase.com'],
  colab: ['colab.research.google.com'],
  lofi: ['music.youtube.com', 'spotify.com', 'youtube.com']
});

const BROAD_ALIASES = new Set(['lofi']);

const STOP_WORDS_REGEX = /\b(?:band\s+karo|band\s+kar|hatao|yaar|bhai|close|keep|tabs?|all|the|my|those|these)\b/gi;

/**
 * Strips leftover command/filler words from a query before matching.
 * E.g. "close github tab" -> "github".
 * @param {string} query
 * @returns {string}
 */
export function cleanQuery(query) {
  return String(query ?? '')
    .toLowerCase()
    .replace(/[,;!?"]+/g, ' ')
    .replace(STOP_WORDS_REGEX, ' ')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array(b.length + 1);
  const curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function orderedSubsequenceScore(pattern, text) {
  let pIdx = 0;
  let firstMatch = -1;
  let lastMatch = -1;

  for (let tIdx = 0; tIdx < text.length && pIdx < pattern.length; tIdx += 1) {
    if (text[tIdx] === pattern[pIdx]) {
      if (firstMatch === -1) firstMatch = tIdx;
      lastMatch = tIdx;
      pIdx += 1;
    }
  }

  if (pIdx < pattern.length) return 1;

  const span = lastMatch - firstMatch + 1;
  const spreadPenalty = Math.min(0.45, ((span - pattern.length) / Math.max(1, text.length)) * 0.6);
  const positionPenalty = Math.min(0.15, (firstMatch / Math.max(1, text.length)) * 0.15);
  return Math.min(0.85, 0.34 + spreadPenalty + positionPenalty);
}

/**
 * Hand-written Fuse-style fuzzy scorer returning normalized distance in [0, 1].
 * 0 = exact match, 1 = no match.
 * @param {string} query
 * @param {string} target
 * @returns {number}
 */
export function fuseScore(query, target) {
  const q = String(query ?? '').toLowerCase().trim();
  const t = String(target ?? '').toLowerCase().trim();
  if (!q || !t) return 1;
  if (q === t) return 0;

  const targetWords = t.split(/[^a-z0-9]+/).filter(Boolean);
  const queryTokens = q.split(/[^a-z0-9]+/).filter(Boolean);
  if (queryTokens.length === 0) return 1;

  const fullIdx = t.indexOf(q);
  if (fullIdx !== -1) {
    const atBoundary = fullIdx === 0 || /[^a-z0-9]/.test(t[fullIdx - 1]);
    return atBoundary ? 0.04 : 0.12;
  }

  let totalScore = 0;

  for (const token of queryTokens) {
    let bestTokenScore = 1;

    for (const word of targetWords) {
      if (word === token) {
        bestTokenScore = 0;
        break;
      }
      if (word.startsWith(token)) {
        bestTokenScore = Math.min(bestTokenScore, 0.08);
        continue;
      }
      if (word.includes(token)) {
        bestTokenScore = Math.min(bestTokenScore, 0.16);
        continue;
      }

      const maxLen = Math.max(token.length, word.length);
      const maxAllowedDist = Math.max(1, Math.floor(token.length * 0.35));
      if (Math.abs(token.length - word.length) <= maxAllowedDist + 1) {
        const dist = levenshtein(token, word);
        if (dist <= maxAllowedDist) {
          const editScore = 0.18 + 0.55 * (dist / maxLen);
          bestTokenScore = Math.min(bestTokenScore, editScore);
        }
      }
    }

    if (bestTokenScore > 0.45 && token.length >= 3) {
      const compactTarget = t.replace(/[^a-z0-9]/g, '');
      const subseq = orderedSubsequenceScore(token, compactTarget);
      bestTokenScore = Math.min(bestTokenScore, subseq);
    }

    totalScore += bestTokenScore;
  }

  return Number((totalScore / queryTokens.length).toFixed(4));
}

function getDomainFromTab(tab) {
  if (tab?.domain) return String(tab.domain).toLowerCase().replace(/^www\./, '');
  if (!tab?.url) return '';
  try {
    return new URL(tab.url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Computes match distance in [0, 1] for a tab against a query across
 * category, title, URL, domain, ALIASES, and Fuse-style fuzzy matching.
 * Returns 1 when there is no match.
 *
 * @param {{ title?: string, url?: string, domain?: string, category?: string }} tab
 * @param {string} query
 * @returns {number}
 */
export function scoreTabMatch(tab, query) {
  const q = cleanQuery(query);
  if (!tab || !q) return 1;

  const title = String(tab.title || '').toLowerCase();
  const url = String(tab.url || '').toLowerCase();
  const domain = getDomainFromTab(tab);
  const category = String(tab.category || '').toLowerCase();

  let best = 1;

  if (category && category === q) {
    best = Math.min(best, 0.06);
  }

  // Exact/substring checks on domain, title, and URL
  if (domain && (domain === q || domain.endsWith(`.${q}`) || domain.includes(q))) {
    best = Math.min(best, 0.04);
  }
  if (title && title.includes(q)) {
    best = Math.min(best, 0.05);
  }
  if (url && url.includes(q)) {
    best = Math.min(best, 0.08);
  }

  // Check alias domain mappings
  const aliasDomains = ALIASES[q];
  if (aliasDomains) {
    const matchedAlias = aliasDomains.some(
      (alias) => domain === alias || domain.endsWith(`.${alias}`) || url.includes(alias)
    );
    if (matchedAlias) {
      // Broad mood aliases (e.g. lofi -> youtube.com) rank below explicit title/url matches
      best = Math.min(best, BROAD_ALIASES.has(q) ? 0.28 : 0.06);
    }
  }

  if (best <= 0.12) return best;

  // Fuse-style fuzzy fallback across title, domain, and URL
  const combinedText = `${title} ${domain} ${url}`.trim();
  const titleScore = fuseScore(q, title);
  const domainScore = fuseScore(q, domain.replace(/\.[a-z.]+$/, ''));
  const combinedScore = fuseScore(q, combinedText);
  const fuzzyBest = Math.min(titleScore, domainScore + 0.02, combinedScore + 0.04);

  if (fuzzyBest <= 0.45) {
    best = Math.min(best, fuzzyBest);
  }

  return Number(best.toFixed(4));
}

/**
 * Returns true if the tab matches the query across title, URL, domain, aliases, or category.
 * @param {{ title?: string, url?: string, domain?: string, category?: string }} tab
 * @param {string} query
 * @returns {boolean}
 */
export function tabMatches(tab, query) {
  return scoreTabMatch(tab, query) <= 0.45;
}

/**
 * Matches and ranks tabs against a query using scoreTabMatch().
 * @param {string} query
 * @param {Array<any>} tabs
 * @returns {Array<{ tab: any, id: number | undefined, title: string, domain: string, score: number }>}
 */
export function matchTabs(query, tabs = []) {
  const matches = [];
  for (const tab of tabs) {
    const score = scoreTabMatch(tab, query);
    if (score <= 0.45) {
      matches.push({
        tab,
        id: tab.id,
        title: tab.title || '',
        domain: getDomainFromTab(tab),
        score
      });
    }
  }
  matches.sort((a, b) => a.score - b.score);
  return matches;
}

