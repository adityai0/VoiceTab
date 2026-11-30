import { formatShortFeedback } from '../core/feedback.js';
import { normalize } from '../core/normalize.js';
import { CHROME_GROUP_COLORS, parse as ruleBasedParse } from '../core/parse.js';
import { buildPlan, isRiskyTab } from '../core/plan.js';
import { IntentAdapter } from './intent-adapter.js';

const MAX_COMPACT_TABS = 40;
const VALID_AMBIGUITY_ACTIONS = new Set(['focus', 'close', 'keep', 'group']);

const PLANNER_JSON_SCHEMA = Object.freeze({
  type: 'object',
  required: [
    'close_tab_ids',
    'group_tab_ids',
    'group_title',
    'group_color',
    'keep_tab_ids',
    'voice_feedback',
    'needs_confirmation',
    'ambiguity'
  ],
  properties: {
    close_tab_ids: { type: 'array', items: { type: 'integer' } },
    group_tab_ids: { type: 'array', items: { type: 'integer' } },
    group_title: { type: ['string', 'null'] },
    group_color: { type: ['string', 'null'] },
    keep_tab_ids: { type: 'array', items: { type: 'integer' } },
    voice_feedback: { type: 'string' },
    needs_confirmation: { type: 'boolean' },
    ambiguity: { type: ['object', 'null'] }
  }
});

/**
 * Resolves Chrome's built-in on-device Prompt API handle if present.
 * Never makes any off-device network requests.
 * @param {any} [customGlobal=globalThis]
 * @returns {{ kind: 'LanguageModel' | 'ai.languageModel', api: any } | null}
 */
export function detectPromptApi(customGlobal = globalThis) {
  if (customGlobal?.LanguageModel && typeof customGlobal.LanguageModel.create === 'function') {
    return { kind: 'LanguageModel', api: customGlobal.LanguageModel };
  }
  if (
    customGlobal?.ai?.languageModel &&
    typeof customGlobal.ai.languageModel.create === 'function'
  ) {
    return { kind: 'ai.languageModel', api: customGlobal.ai.languageModel };
  }
  return null;
}

/**
 * Checks whether the on-device Prompt API is already locally available without downloading.
 * @param {any} [customGlobal=globalThis]
 * @returns {Promise<boolean>}
 */
export async function isPromptApiAvailable(customGlobal = globalThis) {
  const detected = detectPromptApi(customGlobal);
  if (!detected) return false;

  try {
    if (detected.kind === 'LanguageModel') {
      if (typeof detected.api.availability === 'function') {
        const state = await detected.api.availability();
        return state === 'available' || state === 'readily';
      }
      return true;
    }

    if (typeof detected.api.capabilities === 'function') {
      const caps = await detected.api.capabilities();
      return caps?.available === 'readily' || caps?.available === 'available';
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Builds a compact, low-token tab list for the on-device Prompt API.
 * @param {Array<any>} tabs
 */
export function buildCompactTabList(tabs = []) {
  return (Array.isArray(tabs) ? tabs : []).slice(0, MAX_COMPACT_TABS).map((t) => ({
    id: t.id,
    title: String(t.title || '').slice(0, 60),
    domain: String(t.domain || ''),
    category: String(t.category || 'other'),
    active: Boolean(t.active),
    pinned: Boolean(t.pinned),
    audible: Boolean(t.audible)
  }));
}

/**
 * Validates and sanitizes raw JSON from the Prompt API against the planner schema
 * and live tab snapshot IDs. Throws on any structural or ID mismatch.
 * @param {any} raw
 * @param {Array<any>} snapshot
 */
export function validatePlannerOutput(raw, snapshot = []) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Planner output must be an object.');
  }

  const requiredKeys = [
    'close_tab_ids',
    'group_tab_ids',
    'group_title',
    'group_color',
    'keep_tab_ids',
    'voice_feedback',
    'needs_confirmation',
    'ambiguity'
  ];
  for (const key of requiredKeys) {
    if (!(key in raw)) {
      throw new Error(`Missing required planner key: ${key}`);
    }
  }

  const validTabMap = new Map(
    (snapshot || [])
      .filter((t) => typeof t?.id === 'number')
      .map((t) => [t.id, t])
  );

  const checkIdArray = (arr, field) => {
    if (!Array.isArray(arr)) {
      throw new Error(`${field} must be an array.`);
    }
    const clean = [];
    for (const id of arr) {
      if (!Number.isInteger(id) || !validTabMap.has(id)) {
        throw new Error(`${field} contains unknown tab id: ${id}`);
      }
      if (!clean.includes(id)) clean.push(id);
    }
    return clean;
  };

  const keepIds = checkIdArray(raw.keep_tab_ids, 'keep_tab_ids');
  const keepSet = new Set(keepIds);
  // Enforce invariant: keep always beats close
  const closeIds = checkIdArray(raw.close_tab_ids, 'close_tab_ids').filter(
    (id) => !keepSet.has(id)
  );
  const groupIds = checkIdArray(raw.group_tab_ids, 'group_tab_ids');

  let groupTitle = raw.group_title;
  if (groupTitle !== null && typeof groupTitle !== 'string') {
    throw new Error('group_title must be string or null.');
  }
  let groupColor = raw.group_color;
  if (groupColor !== null) {
    if (typeof groupColor !== 'string' || !CHROME_GROUP_COLORS.includes(groupColor)) {
      throw new Error(`Invalid group_color: ${groupColor}`);
    }
  }
  if (groupIds.length > 0) {
    if (!groupTitle || !groupTitle.trim()) groupTitle = 'Group';
    if (!groupColor) groupColor = 'grey';
  }

  if (typeof raw.needs_confirmation !== 'boolean') {
    throw new Error('needs_confirmation must be boolean.');
  }
  if (typeof raw.voice_feedback !== 'string' || !raw.voice_feedback.trim()) {
    throw new Error('voice_feedback must be a non-empty string.');
  }

  let ambiguity = raw.ambiguity;
  if (ambiguity !== null) {
    if (
      typeof ambiguity !== 'object' ||
      Array.isArray(ambiguity) ||
      !VALID_AMBIGUITY_ACTIONS.has(ambiguity.action) ||
      typeof ambiguity.query !== 'string' ||
      !Array.isArray(ambiguity.candidates)
    ) {
      throw new Error('Invalid ambiguity object.');
    }
    for (const cand of ambiguity.candidates) {
      if (!cand || !Number.isInteger(cand.id) || !validTabMap.has(cand.id)) {
        throw new Error('Ambiguity contains invalid candidate tab id.');
      }
    }
  }

  // Safety floor: closing > 10 tabs or any risky tab always requires confirmation
  const hasRiskyClose = closeIds.some((id) => isRiskyTab(validTabMap.get(id)));
  const needsConfirmation =
    raw.needs_confirmation || closeIds.length > 10 || hasRiskyClose;

  return {
    close_tab_ids: closeIds,
    group_tab_ids: groupIds,
    group_title: groupTitle,
    group_color: groupColor,
    keep_tab_ids: keepIds,
    voice_feedback: formatShortFeedback(raw.voice_feedback),
    needs_confirmation: needsConfirmation,
    ambiguity
  };
}

function extractJsonFromResponse(text) {
  const raw = String(text ?? '').trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  return JSON.parse(candidate);
}

/**
 * On-device Chrome Prompt API intent adapter with strict JSON schema validation
 * and automatic fallback to the local rule-based parser. Never sends data off-device.
 */
export class LlmIntentAdapter extends IntentAdapter {
  /**
   * @param {{
   *   globalScope?: any,
   *   fallbackPlanner?: (transcript: string, tabs: Array<any>) => any
   * }} [options={}]
   */
  constructor(options = {}) {
    super();
    this.globalScope = options.globalScope ?? globalThis;
    this.fallbackPlanner =
      options.fallbackPlanner ??
      ((transcript, tabs) => {
        const normalized = normalize(transcript);
        const intent = ruleBasedParse(normalized, tabs);
        return buildPlan(tabs, intent);
      });
  }

  /** @returns {Promise<boolean>} */
  async isAvailable() {
    return isPromptApiAvailable(this.globalScope);
  }

  /**
   * Parses transcript into the validated planner schema using Chrome's built-in
   * on-device Prompt API when enabled and available, falling back to rule-based parsing.
   *
   * @param {string} transcript
   * @param {{ tabs?: Array<any>, enabled?: boolean }} [context={}]
   */
  async parse(transcript, context = {}) {
    const tabs = Array.isArray(context.tabs) ? context.tabs : [];
    const enabled = context.enabled !== false;

    if (!enabled) {
      return { plan: this.fallbackPlanner(transcript, tabs), source: 'rule-based' };
    }

    const detected = detectPromptApi(this.globalScope);
    const available = detected ? await this.isAvailable() : false;
    if (!detected || !available) {
      return { plan: this.fallbackPlanner(transcript, tabs), source: 'rule-based' };
    }

    let session = null;
    try {
      const compactTabs = buildCompactTabList(tabs);
      const systemPrompt =
        'You are VoiceTab, an offline browser tab planner. Output ONLY valid JSON matching: ' +
        '{close_tab_ids:number[],group_tab_ids:number[],group_title:string|null,group_color:string|null,' +
        'keep_tab_ids:number[],voice_feedback:string,needs_confirmation:boolean,ambiguity:object|null}. ' +
        'Rules: keep always beats close; never close pinned/audible/active tabs unless explicitly named; ' +
        'needs_confirmation=true if closing >10 tabs; voice_feedback must be under 20 words.';

      const createOpts =
        detected.kind === 'LanguageModel'
          ? { initialPrompts: [{ role: 'system', content: systemPrompt }] }
          : { systemPrompt };

      session = await detected.api.create(createOpts);

      const userPrompt = JSON.stringify({
        transcript: String(transcript ?? ''),
        tabs: compactTabs
      });

      const promptOpts =
        detected.kind === 'LanguageModel' ? { responseConstraint: PLANNER_JSON_SCHEMA } : undefined;

      const rawText = promptOpts
        ? await session.prompt(userPrompt, promptOpts)
        : await session.prompt(userPrompt);

      const parsedJson = extractJsonFromResponse(rawText);
      const validatedPlan = validatePlannerOutput(parsedJson, tabs);
      return { plan: validatedPlan, source: 'prompt-api' };
    } catch {
      return { plan: this.fallbackPlanner(transcript, tabs), source: 'rule-based' };
    } finally {
      try {
        session?.destroy?.();
      } catch {
        // Ignore session cleanup errors.
      }
    }
  }
}

