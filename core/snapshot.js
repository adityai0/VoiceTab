import { STORAGE_KEYS } from './constants.js';

export const TAB_CATEGORIES = Object.freeze([
  'social',
  'shopping',
  'video',
  'dev',
  'docs',
  'research-pdf',
  'music',
  'jobs'
]);

/**
 * Default domain-to-category lookup tuned for Indian students and developers.
 * Keys are lowercase hostnames (without leading "www.").
 */
export const DEFAULT_DOMAIN_MAP = Object.freeze({
  // social
  'instagram.com': 'social',
  'x.com': 'social',
  'twitter.com': 'social',
  'reddit.com': 'social',
  'facebook.com': 'social',
  'threads.net': 'social',
  'discord.com': 'social',
  'web.whatsapp.com': 'social',
  't.me': 'social',
  'quora.com': 'social',

  // shopping
  'amazon.in': 'shopping',
  'amazon.com': 'shopping',
  'flipkart.com': 'shopping',
  'myntra.com': 'shopping',
  'ajio.com': 'shopping',
  'meesho.com': 'shopping',
  'nykaa.com': 'shopping',
  'blinkit.com': 'shopping',
  'zepto.com': 'shopping',
  'swiggy.com': 'shopping',
  'zomato.com': 'shopping',

  // video
  'youtube.com': 'video',
  'youtu.be': 'video',
  'netflix.com': 'video',
  'primevideo.com': 'video',
  'hotstar.com': 'video',
  'jiocinema.com': 'video',
  'sonyliv.com': 'video',
  'twitch.tv': 'video',
  'vimeo.com': 'video',

  // dev
  'github.com': 'dev',
  'gitlab.com': 'dev',
  'bitbucket.org': 'dev',
  'stackoverflow.com': 'dev',
  'stackexchange.com': 'dev',
  'localhost': 'dev',
  '127.0.0.1': 'dev',
  'npmjs.com': 'dev',
  'pypi.org': 'dev',
  'crates.io': 'dev',
  'codepen.io': 'dev',
  'codesandbox.io': 'dev',
  'replit.com': 'dev',
  'leetcode.com': 'dev',
  'codeforces.com': 'dev',
  'hackerrank.com': 'dev',
  'geeksforgeeks.org': 'dev',
  'vercel.com': 'dev',
  'netlify.com': 'dev',

  // docs
  'docs.google.com': 'docs',
  'drive.google.com': 'docs',
  'slides.google.com': 'docs',
  'sheets.google.com': 'docs',
  'notion.so': 'docs',
  'notion.site': 'docs',
  'developer.mozilla.org': 'docs',
  'devdocs.io': 'docs',
  'learn.microsoft.com': 'docs',
  'react.dev': 'docs',
  'nodejs.org': 'docs',
  'python.org': 'docs',
  'wikipedia.org': 'docs',
  'overleaf.com': 'docs',
  'medium.com': 'docs',

  // research-pdf
  'arxiv.org': 'research-pdf',
  'scholar.google.com': 'research-pdf',
  'scholar.google.co.in': 'research-pdf',
  'semanticscholar.org': 'research-pdf',
  'ieeexplore.ieee.org': 'research-pdf',
  'dl.acm.org': 'research-pdf',
  'link.springer.com': 'research-pdf',
  'sciencedirect.com': 'research-pdf',
  'researchgate.net': 'research-pdf',
  'pubmed.ncbi.nlm.nih.gov': 'research-pdf',
  'biorxiv.org': 'research-pdf',
  'medrxiv.org': 'research-pdf',
  'ssrn.com': 'research-pdf',
  'jstor.org': 'research-pdf',

  // music
  'open.spotify.com': 'music',
  'spotify.com': 'music',
  'music.youtube.com': 'music',
  'jiosaavn.com': 'music',
  'gaana.com': 'music',
  'wynk.in': 'music',
  'music.apple.com': 'music',
  'soundcloud.com': 'music',

  // jobs
  'linkedin.com': 'jobs',
  'naukri.com': 'jobs',
  'internshala.com': 'jobs',
  'wellfound.com': 'jobs',
  'unstop.com': 'jobs',
  'indeed.com': 'jobs',
  'indeed.co.in': 'jobs',
  'glassdoor.com': 'jobs',
  'glassdoor.co.in': 'jobs',
  'instahyre.com': 'jobs',
  'cutshort.io': 'jobs',
  'careers.google.com': 'jobs'
});

/**
 * Normalizes a domain string to lowercase without protocol, port, or leading "www.".
 * @param {string} domain
 * @returns {string}
 */
export function normalizeDomain(domain) {
  return String(domain ?? '')
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/:\d+$/, '');
}

/**
 * Extracts a normalized domain name from a tab URL.
 * @param {string} url
 * @returns {string}
 */
export function extractDomain(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') return 'local-file';
    return normalizeDomain(parsed.hostname);
  } catch {
    return '';
  }
}

/**
 * Checks whether a URL points to a PDF document.
 * @param {string} url
 * @returns {boolean}
 */
function isPdfUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.toLowerCase();
    return path.endsWith('.pdf') || path.includes('/pdf/');
  } catch {
    return /\.pdf($|\?)/i.test(url);
  }
}

/**
 * Matches a normalized domain against a domain->category map, preferring the most specific match.
 * @param {string} domain
 * @param {Record<string, string>} map
 * @returns {string | null}
 */
function matchDomainInMap(domain, map) {
  if (!domain || !map) return null;
  if (map[domain]) return map[domain];

  const entries = Object.entries(map)
    .filter(([pattern]) => domain === pattern || domain.endsWith(`.${pattern}`))
    .sort((a, b) => b[0].length - a[0].length);

  return entries.length > 0 ? entries[0][1] : null;
}

/**
 * Resolves a tab's category using custom overrides first, then PDF detection, then default map.
 * @param {{ url?: string, domain?: string }} tabInfo
 * @param {Record<string, string>} [customOverrides={}]
 * @param {Record<string, string>} [baseMap=DEFAULT_DOMAIN_MAP]
 * @returns {string}
 */
export function categorizeTab(tabInfo, customOverrides = {}, baseMap = DEFAULT_DOMAIN_MAP) {
  const domain = normalizeDomain(tabInfo?.domain || extractDomain(tabInfo?.url || ''));

  const customMatch = matchDomainInMap(domain, customOverrides);
  if (customMatch) return customMatch;

  if (isPdfUrl(tabInfo?.url || '')) return 'research-pdf';

  const defaultMatch = matchDomainInMap(domain, baseMap);
  if (defaultMatch) return defaultMatch;

  return 'other';
}

/**
 * Loads user-edited domain category overrides from chrome.storage.local.
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @returns {Promise<Record<string, string>>}
 */
export async function getCustomDomainMap(chromeApi = globalThis.chrome) {
  if (!chromeApi?.storage?.local) return {};
  const stored = await chromeApi.storage.local.get(STORAGE_KEYS.DOMAIN_CATEGORIES);
  const raw = stored?.[STORAGE_KEYS.DOMAIN_CATEGORIES];
  if (!raw || typeof raw !== 'object') return {};

  const normalized = {};
  for (const [key, val] of Object.entries(raw)) {
    const cleanDomain = normalizeDomain(key);
    if (cleanDomain && typeof val === 'string' && val.trim()) {
      normalized[cleanDomain] = val.trim();
    }
  }
  return normalized;
}

/**
 * Returns the effective merged domain-to-category map (defaults + storage overrides).
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @returns {Promise<Record<string, string>>}
 */
export async function getDomainCategoryMap(chromeApi = globalThis.chrome) {
  const overrides = await getCustomDomainMap(chromeApi);
  return { ...DEFAULT_DOMAIN_MAP, ...overrides };
}

/**
 * Adds or updates a domain->category mapping in chrome.storage.local.
 * @param {string} domain
 * @param {string} category
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @returns {Promise<Record<string, string>>}
 */
export async function setDomainCategory(domain, category, chromeApi = globalThis.chrome) {
  const cleanDomain = normalizeDomain(domain);
  const cleanCategory = String(category ?? '').trim();
  if (!cleanDomain) throw new Error('Domain is required.');
  if (!TAB_CATEGORIES.includes(cleanCategory)) {
    throw new Error(`Invalid category "${cleanCategory}". Allowed: ${TAB_CATEGORIES.join(', ')}`);
  }

  const overrides = await getCustomDomainMap(chromeApi);
  overrides[cleanDomain] = cleanCategory;
  await chromeApi.storage.local.set({ [STORAGE_KEYS.DOMAIN_CATEGORIES]: overrides });
  return { ...DEFAULT_DOMAIN_MAP, ...overrides };
}

/**
 * Removes a custom domain override from chrome.storage.local.
 * @param {string} domain
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @returns {Promise<Record<string, string>>}
 */
export async function removeDomainCategory(domain, chromeApi = globalThis.chrome) {
  const cleanDomain = normalizeDomain(domain);
  const overrides = await getCustomDomainMap(chromeApi);
  delete overrides[cleanDomain];
  await chromeApi.storage.local.set({ [STORAGE_KEYS.DOMAIN_CATEGORIES]: overrides });
  return { ...DEFAULT_DOMAIN_MAP, ...overrides };
}

/**
 * Clears all custom domain overrides, restoring the default map.
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @returns {Promise<Record<string, string>>}
 */
export async function resetDomainCategoryMap(chromeApi = globalThis.chrome) {
  await chromeApi.storage.local.remove(STORAGE_KEYS.DOMAIN_CATEGORIES);
  return { ...DEFAULT_DOMAIN_MAP };
}

/**
 * Queries tabs in the last-focused normal browser window (avoiding popup/listen.html windows)
 * and returns normalized tab snapshots with category metadata.
 * @param {typeof chrome} [chromeApi=globalThis.chrome]
 * @returns {Promise<Array<{
 *   id: number | undefined,
 *   title: string,
 *   url: string,
 *   domain: string,
 *   favIconUrl: string,
 *   audible: boolean,
 *   pinned: boolean,
 *   active: boolean,
 *   groupId: number,
 *   lastAccessed: number | null,
 *   category: string
 * }>>}
 */
export async function getTabSnapshot(chromeApi = globalThis.chrome) {
  let targetWindowId;
  if (chromeApi?.windows?.getLastFocused) {
    try {
      const win = await chromeApi.windows.getLastFocused({ windowTypes: ['normal'] });
      if (typeof win?.id === 'number') {
        targetWindowId = win.id;
      }
    } catch {
      // Fallback below if no normal window is focused.
    }
  }

  const queryOptions =
    typeof targetWindowId === 'number' ? { windowId: targetWindowId } : { currentWindow: true };

  const [tabs, customOverrides] = await Promise.all([
    chromeApi.tabs.query(queryOptions),
    getCustomDomainMap(chromeApi)
  ]);

  return tabs.map((tab) => {
    const url = tab.url || tab.pendingUrl || '';
    let domain = '';
    if (url) {
      try {
        domain = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
        if (!domain && url.startsWith('file:')) {
          domain = 'local-file';
        }
      } catch {
        domain = '';
      }
    }

    return {
      id: tab.id,
      title: tab.title || '',
      url,
      domain,
      favIconUrl: tab.favIconUrl || '',
      audible: Boolean(tab.audible),
      pinned: Boolean(tab.pinned),
      active: Boolean(tab.active),
      groupId: typeof tab.groupId === 'number' ? tab.groupId : -1,
      lastAccessed: typeof tab.lastAccessed === 'number' ? tab.lastAccessed : null,
      category: categorizeTab({ url, domain }, customOverrides)
    };
  });
}

