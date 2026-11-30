import {
  formatAmbiguityFeedback,
  formatDestructiveFeedback,
  formatShortFeedback
} from './feedback.js';
import { cleanQuery, matchTabs } from './match.js';

const MAX_SAFE_CLOSE_COUNT = 10;
const AMBIGUITY_SCORE_GAP = 0.12;

const RISKY_RULES = [
  // Google Docs, Sheets, Slides, Forms
  (url, title) =>
    /docs\.google\.com\/(document|spreadsheets|presentation|forms)/i.test(url) ||
    /forms\.gle\//i.test(url) ||
    /typeform\.com/i.test(url) ||
    /\bgoogle (docs|sheets|slides|forms)\b/i.test(title),
  // Google Colab & Jupyter notebooks
  (url, title) =>
    /colab\.research\.google\.com/i.test(url) ||
    /\/(notebooks?|lab)\b/i.test(url) ||
    /kaggle\.com\/code/i.test(url) ||
    /\b(colab|jupyter)\b/i.test(title),
  // LeetCode & coding editors/sandboxes
  (url, title) =>
    /leetcode\.com\/problems/i.test(url) ||
    /leetcode\.com\/playground/i.test(url) ||
    /codeforces\.com\/.*\/submit/i.test(url) ||
    /hackerrank\.com\/challenges/i.test(url) ||
    /codepen\.io\/pen/i.test(url) ||
    /codesandbox\.io|stackblitz\.com|replit\.com/i.test(url) ||
    /\bleetcode\b/i.test(title),
  // GitHub new issue / PR / file edit
  (url, title) =>
    /github\.com\/.*\/(issues\/new|pull\/new|compare|edit\/|new\/)/i.test(url) ||
    /github\.com/i.test(url) && /\bnew issue\b/i.test(title),
  // Supabase SQL editor
  (url, title) =>
    (/supabase\.com/i.test(url) && /\/sql\b/i.test(url)) ||
    (/\bsupabase\b/i.test(url + ' ' + title) && /\bsql\b/i.test(url + ' ' + title)),
  // Notion / Overleaf / active editors
  (url) =>
    /notion\.(so|site)\//i.test(url) ||
    /overleaf\.com\/project/i.test(url)
];

/**
 * Checks whether a tab likely contains unsaved form inputs or an active editor.
 * @param {any} tab
 * @returns {boolean}
 */
export function isRiskyTab(tab) {
  if (!tab) return false;
  if (tab.hasFormInput || tab.isEditor || tab.risky) return true;

  const url = String(tab.url || '');
  const title = String(tab.title || '');
  return RISKY_RULES.some((rule) => rule(url, title));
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
      return [...tabs];
    default:
      return [];
  }
}

/**
 * Resolves a parsed query object against a live tab snapshot using core/match.js.
 * @param {any} query
 * @param {Array<any>} snapshot
 * @returns {{ cleaned: string, tabs: Array<any>, matches: Array<{ id: number, title: string, domain: string, score: number }>, explicitName: boolean }}
 */
function resolveQuery(query, snapshot) {
  if (!query) return { cleaned: '', tabs: [], matches: [], explicitName: false };

  const cleaned = cleanQuery(query.raw || query.category || query.domain || '');
  let matchedTabs = [];
  let matches = [];
  let explicitName = false;

  if (query.type === 'category' && query.category) {
    matchedTabs = snapshot.filter((t) => t.category === query.category);
    matches = matchedTabs.map((t) => ({ id: t.id, title: t.title || '', domain: t.domain || '', score: 0 }));
  } else if (query.type === 'scope') {
    const scope = query.scope || (query.all ? 'all' : '');
    explicitName = scope === 'this' || scope === 'current' || scope === 'audible';
    matchedTabs = filterByScope(scope, snapshot);
    matches = matchedTabs.map((t) => ({ id: t.id, title: t.title || '', domain: t.domain || '', score: 0 }));
  } else {
    const lookup = cleaned || cleanQuery(query.domain || '') || String(query.raw || '');
    if (lookup) {
      explicitName = true;
      const ranked = matchTabs(lookup, snapshot);
      const topScore = ranked[0]?.score ?? 1;
      const filtered =
        ranked.length > 1
          ? ranked.filter((m) => m.score <= topScore + AMBIGUITY_SCORE_GAP)
          : ranked;

      matches = filtered.map(({ id, title, domain, score }) => ({ id, title, domain, score }));
      matchedTabs = filtered.map((m) => m.tab);
    }
  }

  if (typeof query.count === 'number' && query.count > 0) {
    matchedTabs = matchedTabs.slice(0, query.count);
    matches = matches.slice(0, query.count);
  }

  return { cleaned: cleaned || String(query.raw || ''), tabs: matchedTabs, matches, explicitName };
}

/**
 * Determines whether a query's matches are ambiguous for the given action.
 * @param {'focus' | 'close' | 'keep' | 'group'} action
 * @param {any} query
 * @param {Array<{ id: number, title: string, domain: string, score: number }>} matches
 * @returns {boolean}
 */
function isAmbiguous(action, query, matches) {
  if (!matches || matches.length <= 1) return false;
  if (typeof query.count === 'number' && query.count > 0) return false;

  if (action === 'focus') {
    if (query.type === 'fuzzy') {
      return matches[1].score - matches[0].score < AMBIGUITY_SCORE_GAP;
    }
    return true;
  }

  if (query.all || query.type === 'category' || query.type === 'scope') {
    return false;
  }

  if (query.type === 'fuzzy') {
    return matches[1].score - matches[0].score < AMBIGUITY_SCORE_GAP;
  }

  return false;
}

function formatNoMatchFeedback(queryText, tabs) {
  const domains = [];
  for (const t of tabs || []) {
    const d = t?.domain || '';
    if (d && !domains.includes(d)) {
      domains.push(d);
      if (domains.length >= 5) break;
    }
  }
  const domainList = domains.length > 0 ? domains.join(', ') : 'none';
  return formatShortFeedback(`No tab matched '${queryText || 'query'}'. Open tabs: ${domainList}`);
}

function emptyPlan(voiceFeedback, extras = {}) {
  return {
    close_tab_ids: extras.close_tab_ids ?? [],
    group_tab_ids: extras.group_tab_ids ?? [],
    group_title: extras.group_title ?? null,
    group_color: extras.group_color ?? null,
    keep_tab_ids: extras.keep_tab_ids ?? [],
    voice_feedback: formatShortFeedback(voiceFeedback),
    needs_confirmation: Boolean(extras.needs_confirmation),
    ambiguity: extras.ambiguity ?? null
  };
}

/**
 * Determines whether a tab is protected from closing unless explicitly named.
 * @param {any} tab
 * @param {any} query
 * @param {boolean} explicitName
 */
function canCloseTab(tab, query, explicitName) {
  if (!tab) return false;
  if (query.type === 'scope' && (query.scope === 'this' || query.scope === 'current')) {
    return !tab.pinned;
  }
  if (query.type === 'scope' && query.scope === 'audible') {
    return !tab.pinned && !tab.active;
  }
  if (explicitName) {
    return true;
  }
  return !tab.pinned && !tab.audible && !tab.active;
}

/**
 * Converts a tab snapshot and parsed intent into a safe, unambiguous execution plan.
 * Output schema:
 * { close_tab_ids, group_tab_ids, group_title, group_color, keep_tab_ids, voice_feedback, needs_confirmation, ambiguity }
 *
 * @param {Array<any>} snapshot
 * @param {{
 *   keep?: Array<any>,
 *   close?: Array<any>,
 *   group?: Array<{ queries: Array<any>, title: string, color: string }>,
 *   focus?: any | null,
 *   undo?: boolean,
 *   confirm?: boolean
 * }} intent
 */
export function buildPlan(snapshot = [], intent = {}) {
  const tabs = Array.isArray(snapshot) ? snapshot : [];
  const tabById = new Map(tabs.map((t) => [t.id, t]));

  if (intent.undo) {
    return emptyPlan('Reopening last closed tab.');
  }

  if (
    intent.confirm &&
    (!intent.close?.length && !intent.keep?.length && !intent.group?.length && !intent.focus)
  ) {
    return emptyPlan('Confirmed.');
  }

  // 1. Focus check (single target; multiple close matches => ambiguity)
  if (intent.focus) {
    const resolved = resolveQuery(intent.focus, tabs);
    console.log('[VoiceTab plan]', {
      cleanedQuery: resolved.cleaned,
      snapshot: tabs.map((t) => ({ id: t.id, domain: t.domain, title: t.title })),
      matchedTabIds: resolved.tabs.map((t) => t.id)
    });
    if (resolved.tabs.length === 0) {
      return emptyPlan(formatNoMatchFeedback(resolved.cleaned || intent.focus.raw, tabs));
    }
    if (isAmbiguous('focus', intent.focus, resolved.matches)) {
      return emptyPlan(
        formatAmbiguityFeedback({ count: resolved.tabs.length, query: intent.focus.raw }),
        {
          ambiguity: {
            action: 'focus',
            query: intent.focus.raw || '',
            candidates: resolved.tabs.map((t) => ({ id: t.id, title: t.title, domain: t.domain }))
          }
        }
      );
    }
    const targetTab = resolved.tabs[0];
    return emptyPlan(`Switched to ${targetTab.title || targetTab.domain || 'tab'}.`);
  }

  // 2. Resolve keep IDs first ("keep always beats close")
  const keepSet = new Set();
  const debugQueries = [];
  for (const query of intent.keep || []) {
    const resolved = resolveQuery(query, tabs);
    debugQueries.push(resolved.cleaned);
    if (isAmbiguous('keep', query, resolved.matches)) {
      console.log('[VoiceTab plan]', {
        cleanedQuery: resolved.cleaned,
        snapshot: tabs.map((t) => ({ id: t.id, domain: t.domain, title: t.title })),
        matchedTabIds: resolved.tabs.map((t) => t.id)
      });
      return emptyPlan(
        formatAmbiguityFeedback({ count: resolved.tabs.length, query: query.raw }),
        {
          ambiguity: {
            action: 'keep',
            query: query.raw || '',
            candidates: resolved.tabs.map((t) => ({ id: t.id, title: t.title, domain: t.domain }))
          }
        }
      );
    }
    for (const tab of resolved.tabs) {
      if (typeof tab.id === 'number') keepSet.add(tab.id);
    }
  }

  // 3. Resolve close IDs with protection + keep override + explicit safety override
  const closeSet = new Set();
  const explicitPinnedOrAudibleIds = new Set();
  let protectedSkipped = 0;
  for (const query of intent.close || []) {
    const resolved = resolveQuery(query, tabs);
    debugQueries.push(resolved.cleaned);

    // Filter out keep tabs before checking fuzzy ambiguity (e.g. "keep lofi and close youtube")
    const candidatesAfterKeep = resolved.tabs.filter((t) => !keepSet.has(t.id));
    const matchesAfterKeep = resolved.matches.filter((m) => !keepSet.has(m.id));

    if (isAmbiguous('close', query, matchesAfterKeep)) {
      console.log('[VoiceTab plan]', {
        cleanedQuery: resolved.cleaned,
        snapshot: tabs.map((t) => ({ id: t.id, domain: t.domain, title: t.title })),
        matchedTabIds: candidatesAfterKeep.map((t) => t.id)
      });
      return emptyPlan(
        formatAmbiguityFeedback({ count: candidatesAfterKeep.length, query: query.raw }),
        {
          ambiguity: {
            action: 'close',
            query: query.raw || '',
            candidates: candidatesAfterKeep.map((t) => ({ id: t.id, title: t.title, domain: t.domain }))
          }
        }
      );
    }

    for (const tab of candidatesAfterKeep) {
      if (typeof tab.id !== 'number') continue;
      if (canCloseTab(tab, query, resolved.explicitName)) {
        closeSet.add(tab.id);
        if (resolved.explicitName && (tab.pinned || tab.audible)) {
          explicitPinnedOrAudibleIds.add(tab.id);
        }
      } else {
        protectedSkipped += 1;
      }
    }
  }

  // Enforce: keep always beats close
  for (const id of keepSet) {
    closeSet.delete(id);
  }

  // 4. Resolve group IDs
  let groupIds = [];
  let groupTitle = null;
  let groupColor = null;

  if (Array.isArray(intent.group) && intent.group.length > 0) {
    const groupSpec = intent.group[0];
    const groupSet = new Set();

    for (const query of groupSpec.queries || []) {
      const resolved = resolveQuery(query, tabs);
      debugQueries.push(resolved.cleaned);
      if (isAmbiguous('group', query, resolved.matches)) {
        console.log('[VoiceTab plan]', {
          cleanedQuery: resolved.cleaned,
          snapshot: tabs.map((t) => ({ id: t.id, domain: t.domain, title: t.title })),
          matchedTabIds: resolved.tabs.map((t) => t.id)
        });
        return emptyPlan(
          formatAmbiguityFeedback({ count: resolved.tabs.length, query: query.raw }),
          {
            ambiguity: {
              action: 'group',
              query: query.raw || '',
              candidates: resolved.tabs.map((t) => ({ id: t.id, title: t.title, domain: t.domain }))
            }
          }
        );
      }
      for (const tab of resolved.tabs) {
        if (typeof tab.id === 'number') groupSet.add(tab.id);
      }
    }

    groupIds = Array.from(groupSet);
    if (groupIds.length > 0) {
      groupTitle = groupSpec.title || 'Group';
      groupColor = groupSpec.color || 'grey';
    }
  }

  const keepIds = Array.from(keepSet);
  const closeIds = Array.from(closeSet);
  const allMatchedIds = Array.from(new Set([...keepIds, ...closeIds, ...groupIds]));

  console.log('[VoiceTab plan]', {
    cleanedQuery: debugQueries.filter(Boolean).join(', '),
    snapshot: tabs.map((t) => ({ id: t.id, domain: t.domain, title: t.title })),
    matchedTabIds: allMatchedIds
  });

  // 5. Confirmation checks (> 10 tabs, any risky tab, or explicitly named pinned/audible tab)
  const riskyTabs = closeIds.filter((id) => isRiskyTab(tabById.get(id)));
  const hasExplicitPinnedOrAudible = closeIds.some((id) => explicitPinnedOrAudibleIds.has(id));
  const needsConfirmation =
    closeIds.length > MAX_SAFE_CLOSE_COUNT || riskyTabs.length > 0 || hasExplicitPinnedOrAudible;

  // 6. Concise < 20-word voice feedback
  let feedback = formatNoMatchFeedback(debugQueries.find(Boolean) || '', tabs);

  if (closeIds.length > 0 && needsConfirmation) {
    feedback = formatDestructiveFeedback({ count: closeIds.length });
  } else if (closeIds.length > 0 && keepIds.length > 0) {
    feedback = `Kept ${keepIds.length} and closing ${closeIds.length} tab${closeIds.length > 1 ? 's' : ''}.`;
  } else if (closeIds.length > 0) {
    feedback = `Closing ${closeIds.length} tab${closeIds.length > 1 ? 's' : ''}.`;
  } else if (groupIds.length > 0) {
    feedback = `Grouped ${groupIds.length} tab${groupIds.length > 1 ? 's' : ''} into ${groupTitle}.`;
  } else if (keepIds.length > 0) {
    feedback = `Keeping ${keepIds.length} tab${keepIds.length > 1 ? 's' : ''}.`;
  } else if (protectedSkipped > 0) {
    feedback = 'Skipped pinned, active, or audible tabs.';
  }

  return emptyPlan(feedback, {
    close_tab_ids: closeIds,
    group_tab_ids: groupIds,
    group_title: groupTitle,
    group_color: groupColor,
    keep_tab_ids: keepIds,
    needs_confirmation: needsConfirmation,
    ambiguity: null
  });
}

/**
 * Formats a concise (< 20 words) plan preview string for the overlay UI.
 * @param {ReturnType<typeof buildPlan>} plan
 * @returns {string}
 */
export function formatPlanPreview(plan) {
  if (!plan) return '';
  if (plan.ambiguity) {
    const count = plan.ambiguity.candidates?.length ?? 0;
    return formatShortFeedback(`Ambiguous: ${count} matches for ${plan.ambiguity.query || 'query'}.`);
  }

  const parts = [];
  if (plan.keep_tab_ids?.length > 0) {
    parts.push(`Keep ${plan.keep_tab_ids.length}`);
  }
  if (plan.close_tab_ids?.length > 0) {
    const suffix = plan.needs_confirmation ? ' (confirm)' : '';
    parts.push(`Close ${plan.close_tab_ids.length}${suffix}`);
  }
  if (plan.group_tab_ids?.length > 0) {
    parts.push(`Group ${plan.group_tab_ids.length} → ${plan.group_title || 'Group'}`);
  }

  if (parts.length > 0) {
    return formatShortFeedback(parts.join(' · '));
  }
  return formatShortFeedback(plan.voice_feedback || '');
}

/**
 * Resolves a one-turn follow-up reply to an ambiguity question
 * ("Found {n} tabs matching '{q}'. Close all, or only inactive?").
 * @param {string} replyText
 * @param {{ action: string, query: string, candidates: Array<{ id: number }> }} ambiguity
 * @param {Array<any>} snapshot
 */
export function resolveAmbiguityReply(replyText, ambiguity, snapshot = []) {
  const clean = String(replyText ?? '').toLowerCase().trim();
  const candidateIds = new Set((ambiguity?.candidates || []).map((c) => c.id));
  const candidateTabs = (snapshot || []).filter((t) => candidateIds.has(t.id));

  if (!clean || /\b(cancel|stop|nevermind|never mind|leave it|rehne do|no)\b/.test(clean)) {
    return { handled: true, cancelled: true, plan: emptyPlan('Cancelled.'), focusTabId: null };
  }

  const onlyInactive = /\b(inactive|unused|idle|background)\b/.test(clean);
  const allFlag = /\b(all|sab|everything)\b/.test(clean);

  if (onlyInactive || allFlag) {
    const selected = onlyInactive
      ? candidateTabs.filter((t) => !t.active && !t.audible && !t.pinned)
      : candidateTabs.filter((t) => !t.pinned);

    const ids = selected.map((t) => t.id).filter((id) => typeof id === 'number');
    if (ids.length === 0) {
      return {
        handled: true,
        cancelled: false,
        plan: emptyPlan('No eligible tabs matched.'),
        focusTabId: null
      };
    }

    if (ambiguity.action === 'close') {
      const hasRisky = selected.some((t) => isRiskyTab(t));
      const needsConfirmation = ids.length > MAX_SAFE_CLOSE_COUNT || hasRisky;
      return {
        handled: true,
        cancelled: false,
        focusTabId: null,
        plan: emptyPlan(
          needsConfirmation
            ? formatDestructiveFeedback({ count: ids.length })
            : `Closing ${ids.length} tab${ids.length > 1 ? 's' : ''}.`,
          { close_tab_ids: ids, needs_confirmation: needsConfirmation }
        )
      };
    }

    if (ambiguity.action === 'keep') {
      return {
        handled: true,
        cancelled: false,
        focusTabId: null,
        plan: emptyPlan(`Keeping ${ids.length} tab${ids.length > 1 ? 's' : ''}.`, {
          keep_tab_ids: ids
        })
      };
    }

    if (ambiguity.action === 'group') {
      return {
        handled: true,
        cancelled: false,
        focusTabId: null,
        plan: emptyPlan(`Grouping ${ids.length} tabs.`, {
          group_tab_ids: ids,
          group_title: ambiguity.query || 'Group',
          group_color: 'grey'
        })
      };
    }
  }

  return { handled: false, cancelled: false, plan: null, focusTabId: null };
}

