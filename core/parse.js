import { ALIASES, cleanQuery, fuseScore, matchTabs } from './match.js';
import { DEFAULT_DOMAIN_MAP, TAB_CATEGORIES, normalizeDomain } from './snapshot.js';

export { fuseScore };

const CATEGORY_SYNONYMS = Object.freeze({
  social: 'social',
  socials: 'social',
  'social media': 'social',
  shopping: 'shopping',
  shop: 'shopping',
  ecommerce: 'shopping',
  'e-commerce': 'shopping',
  video: 'video',
  videos: 'video',
  streaming: 'video',
  dev: 'dev',
  developer: 'dev',
  coding: 'dev',
  code: 'dev',
  programming: 'dev',
  docs: 'docs',
  doc: 'docs',
  documentation: 'docs',
  notes: 'docs',
  'research-pdf': 'research-pdf',
  research: 'research-pdf',
  pdf: 'research-pdf',
  pdfs: 'research-pdf',
  paper: 'research-pdf',
  papers: 'research-pdf',
  'research paper': 'research-pdf',
  'research papers': 'research-pdf',
  music: 'music',
  song: 'music',
  songs: 'music',
  audio: 'music',
  jobs: 'jobs',
  job: 'jobs',
  internship: 'jobs',
  internships: 'jobs',
  career: 'jobs',
  careers: 'jobs',
  placement: 'jobs',
  placements: 'jobs'
});

const NUMBER_WORDS = Object.freeze({
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20
});

const SCOPE_TOKENS = new Set([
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
  'audible',
  'everything'
]);

export const CHROME_GROUP_COLORS = Object.freeze([
  'grey',
  'blue',
  'red',
  'yellow',
  'green',
  'pink',
  'purple',
  'cyan',
  'orange'
]);

const CATEGORY_DEFAULT_COLORS = Object.freeze({
  dev: 'blue',
  docs: 'cyan',
  'research-pdf': 'purple',
  video: 'red',
  music: 'pink',
  shopping: 'orange',
  social: 'yellow',
  jobs: 'green'
});

const UNDO_PATTERNS = new Set([
  'undo',
  'undo close',
  'reopen',
  'reopen tab',
  'restore',
  'restore tab',
  'bring back'
]);

const CONFIRM_PATTERNS = new Set([
  'confirm',
  'yes',
  'haan',
  'ha',
  'ok',
  'okay',
  'proceed',
  'go ahead',
  'do it'
]);

const NON_DOMAIN_STEM_WORDS = new Set([
  'react',
  'python',
  'nodejs',
  'google',
  'local',
  'localhost'
]);

function getRegistrableStem(domain) {
  const parts = domain.split('.').filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';
  const last = parts[parts.length - 1];
  const secondLast = parts[parts.length - 2];
  // Handle ccTLDs like amazon.in, indeed.co.in, scholar.google.co.in
  if (parts.length >= 3 && secondLast === 'co' && last.length === 2) {
    return parts[parts.length - 3];
  }
  return secondLast;
}

// Build fast domain-stem lookup from DEFAULT_DOMAIN_MAP (e.g., "github" -> "github.com")
const KNOWN_DOMAIN_STEMS = (() => {
  const map = new Map();
  for (const domain of Object.keys(DEFAULT_DOMAIN_MAP)) {
    const stem = getRegistrableStem(domain);
    if (
      stem &&
      stem.length >= 3 &&
      !NON_DOMAIN_STEM_WORDS.has(stem) &&
      !CATEGORY_SYNONYMS[stem]
    ) {
      const existing = map.get(stem);
      if (!existing || domain.length < existing.length) {
        map.set(stem, domain);
      }
    }
  }
  return map;
})();

/**
 * Matches tabs using unified title/url/domain/alias/fuzzy scoring from core/match.js.
 * @param {string} queryText
 * @param {Array<{ id?: number, title?: string, url?: string, domain?: string, category?: string }>} tabs
 * @returns {Array<{ id: number | undefined, title: string, domain: string, score: number }>}
 */
export function fuzzyMatchTabs(queryText, tabs = []) {
  return matchTabs(queryText, tabs).map(({ id, title, domain, score }) => ({
    id,
    title,
    domain,
    score
  }));
}

const EXTRA_QUERY_STOP_WORDS = new Set(['the', 'a', 'an', 'my', 'those', 'these', 'close', 'keep', 'yaar', 'bhai', 'hatao']);

/**
 * Parses leading counts and scope modifiers from a raw target phrase.
 * E.g. "the three pdfs" -> { count: 3, all: false, scope: null, cleaned: "pdfs" }
 * @param {string} rawTarget
 */
function extractModifiers(rawTarget) {
  const tokens = rawTarget
    .toLowerCase()
    .replace(/[,;!?"]+/g, ' ')
    .replace(/\bband\s+karo\b/gi, ' ')
    .split(/\s+/)
    .map((tok) => tok.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean);

  let count = null;
  let all = false;
  let scope = null;
  const remaining = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (EXTRA_QUERY_STOP_WORDS.has(tok)) continue;

    if (tok === 'all') {
      all = true;
      continue;
    }

    if (count === null) {
      if (/^\d+$/.test(tok)) {
        count = Number.parseInt(tok, 10);
        continue;
      }
      if (tok in NUMBER_WORDS) {
        count = NUMBER_WORDS[tok];
        continue;
      }
    }

    if (SCOPE_TOKENS.has(tok) && !scope) {
      scope = tok;
      if (tok === 'everything') all = true;
      continue;
    }

    remaining.push(tok);
  }

  // Strip trailing "tab" / "tabs" if there is a specific noun/category/domain before it
  if (remaining.length >= 2) {
    const last = remaining[remaining.length - 1];
    if (last === 'tab' || last === 'tabs') {
      remaining.pop();
    }
  }

  const cleanedRaw = remaining.join(' ').trim();
  return {
    count,
    all,
    scope,
    cleaned: cleanQuery(cleanedRaw) || cleanedRaw
  };
}

/**
 * Resolves a single target phrase into a structured Query object and optional tab matches.
 * @param {string} rawTarget
 * @param {Array<any>} tabs
 */
export function buildQuery(rawTarget, tabs = []) {
  const { count, all, scope, cleaned } = extractModifiers(rawTarget);
  const queryText = cleaned || scope || (all ? 'all' : '');

  let type = 'fuzzy';
  let category = null;
  let domain = null;

  if (CATEGORY_SYNONYMS[queryText]) {
    type = 'category';
    category = CATEGORY_SYNONYMS[queryText];
  } else if (TAB_CATEGORIES.includes(queryText)) {
    type = 'category';
    category = queryText;
  } else if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(queryText) || queryText === 'localhost') {
    type = 'domain';
    domain = normalizeDomain(queryText);
  } else if (ALIASES[queryText] && queryText !== 'lofi') {
    type = 'domain';
    domain = ALIASES[queryText][0];
  } else if (KNOWN_DOMAIN_STEMS.has(queryText)) {
    type = 'domain';
    domain = KNOWN_DOMAIN_STEMS.get(queryText);
  } else if (!cleaned && (scope || all)) {
    type = 'scope';
  }

  let matches = [];
  if (Array.isArray(tabs) && tabs.length > 0) {
    if (type === 'category') {
      matches = tabs
        .filter((t) => t.category === category)
        .map((t) => ({ id: t.id, title: t.title || '', domain: t.domain || '', score: 0 }));
    } else if (type === 'scope') {
      matches = filterByScope(scope || (all ? 'all' : ''), tabs).map((t) => ({
        id: t.id,
        title: t.title || '',
        domain: t.domain || '',
        score: 0
      }));
    } else if (queryText) {
      matches = fuzzyMatchTabs(queryText, tabs);
      if (matches.length > 1) {
        matches = matches.filter((m) => m.score <= matches[0].score + 0.12);
      }
    }

    if (count !== null && count > 0) {
      matches = matches.slice(0, count);
    }
  }

  return {
    raw: queryText,
    type,
    category,
    domain,
    scope: scope || null,
    count,
    all,
    matchedTabIds: matches.map((m) => m.id).filter((id) => typeof id === 'number'),
    matches
  };
}

function filterByScope(scope, tabs) {
  switch (scope) {
    case 'this':
    case 'current':
      return tabs.filter((t) => t.active);
    case 'other':
    case 'others':
      return tabs.filter((t) => !t.active && !t.pinned);
    case 'inactive':
    case 'unused':
    case 'idle':
      return tabs.filter((t) => !t.active && !t.audible && !t.pinned);
    case 'audible':
      return tabs.filter((t) => t.audible);
    case 'duplicate':
    case 'duplicates': {
      const seen = new Set();
      const dupes = [];
      for (const tab of tabs) {
        if (!tab.url) continue;
        if (seen.has(tab.url)) dupes.push(tab);
        else seen.add(tab.url);
      }
      return dupes;
    }
    case 'all':
    case 'everything':
      return tabs.filter((t) => !t.pinned);
    default:
      return [];
  }
}

/**
 * Splits a multi-target expression like "amazon and flipkart" into individual target strings.
 * @param {string} targetExpr
 * @returns {string[]}
 */
function splitTargets(targetExpr) {
  return String(targetExpr ?? '')
    .split(/\s+\band\b\s+|,/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Parses group arguments such as "dev tabs as work in blue" or "the three pdfs into thesis".
 * @param {string} rest
 * @param {Array<any>} tabs
 */
function parseGroupClause(rest, tabs) {
  let working = rest.trim();
  let color = null;
  let title = '';

  const colorMatch = working.match(/\b(?:in|color)\s+(grey|gray|blue|red|yellow|green|pink|purple|cyan|orange)\b/i);
  if (colorMatch) {
    const rawColor = colorMatch[1].toLowerCase();
    color = rawColor === 'gray' ? 'grey' : rawColor;
    working = working.replace(colorMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }

  const titleMatch = working.match(/\b(?:as|into|named|called)\s+(.+)$/i);
  if (titleMatch) {
    title = titleMatch[1].trim();
    working = working.slice(0, titleMatch.index).trim();
  }

  const targets = splitTargets(working);
  const queries = targets.map((t) => buildQuery(t, tabs));

  const firstCategory = queries.find((q) => q.category)?.category;
  if (!title) {
    if (firstCategory) {
      title = firstCategory === 'research-pdf' ? 'Research' : firstCategory[0].toUpperCase() + firstCategory.slice(1);
    } else if (queries[0]?.raw) {
      title = queries[0].raw[0].toUpperCase() + queries[0].raw.slice(1);
    } else {
      title = 'Group';
    }
  }

  if (!color) {
    color = (firstCategory && CATEGORY_DEFAULT_COLORS[firstCategory]) || 'grey';
  }

  return { queries, title, color };
}

/**
 * Splits compound commands on clause boundaries like "keep lofi and close youtube".
 * Preserves "and" inside target lists like "close amazon and flipkart".
 * @param {string} text
 * @returns {string[]}
 */
function splitActionClauses(text) {
  return String(text ?? '')
    .split(/\s*(?:,|;|\bthen\b)\s*|\s+\band\s+(?=(?:keep|close|group|focus|switch|open|go|show|undo|confirm)\b)/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Converts normalized text into a structured tab execution plan:
 * { keep: [queries], close: [queries], group: [{ queries, title, color }], focus: query, undo: bool, confirm: bool }
 *
 * @param {string} normalizedText
 * @param {Array<any>} [tabs=[]]
 * @returns {{
 *   keep: Array<any>,
 *   close: Array<any>,
 *   group: Array<{ queries: Array<any>, title: string, color: string }>,
 *   focus: any | null,
 *   undo: boolean,
 *   confirm: boolean
 * }}
 */
export function parse(normalizedText, tabs = []) {
  const plan = {
    keep: [],
    close: [],
    group: [],
    focus: null,
    undo: false,
    confirm: false
  };

  const clean = String(normalizedText ?? '').toLowerCase().trim();
  if (!clean) return plan;

  const clauses = splitActionClauses(clean);

  for (const clause of clauses) {
    if (UNDO_PATTERNS.has(clause)) {
      plan.undo = true;
      continue;
    }

    if (CONFIRM_PATTERNS.has(clause)) {
      plan.confirm = true;
      continue;
    }

    const keepMatch = clause.match(/^keep\s+(.+)$/i);
    if (keepMatch) {
      for (const target of splitTargets(keepMatch[1])) {
        plan.keep.push(buildQuery(target, tabs));
      }
      continue;
    }

    const closeMatch = clause.match(/^close\s+(.+)$/i);
    if (closeMatch) {
      for (const target of splitTargets(closeMatch[1])) {
        plan.close.push(buildQuery(target, tabs));
      }
      continue;
    }

    const groupMatch = clause.match(/^group\s+(.+)$/i);
    if (groupMatch) {
      plan.group.push(parseGroupClause(groupMatch[1], tabs));
      continue;
    }

    const focusMatch = clause.match(/^(?:focus|switch|open|go|show)\s+(?:to\s+|on\s+)?(.+)$/i);
    if (focusMatch) {
      plan.focus = buildQuery(focusMatch[1], tabs);
      continue;
    }
  }

  return plan;
}
