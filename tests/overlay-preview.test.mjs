import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parse } from '../core/parse.js';
import { buildPlan, formatPlanPreview } from '../core/plan.js';

const TABS = [
  { id: 1, title: 'Amazon Cart', url: 'https://amazon.in/cart', domain: 'amazon.in', category: 'shopping', pinned: false, audible: false, active: false },
  { id: 2, title: 'Flipkart Deals', url: 'https://flipkart.com/deals', domain: 'flipkart.com', category: 'shopping', pinned: false, audible: false, active: false },
  { id: 3, title: 'Project Notes - Google Docs', url: 'https://docs.google.com/document/d/1/edit', domain: 'docs.google.com', category: 'docs', pinned: false, audible: false, active: false }
];

test('formatPlanPreview summarizes actions under 20 words', () => {
  const closePreview = formatPlanPreview(buildPlan(TABS, parse('close all shopping tabs')));
  assert.equal(closePreview, 'Close 2');

  const riskyPreview = formatPlanPreview(buildPlan(TABS, parse('close docs.google.com')));
  assert.equal(riskyPreview, 'Close 1 (confirm)');

  const groupPreview = formatPlanPreview(buildPlan(TABS, parse('group shopping as shop in orange')));
  assert.equal(groupPreview, 'Group 2 → shop');
});

test('ui/overlay.js uses Shadow DOM, dark/light media query, mic states, and Esc cancel', () => {
  const src = readFileSync(new URL('../ui/overlay.js', import.meta.url), 'utf8');
  assert.match(src, /attachShadow\(\{\s*mode:\s*'open'\s*\}\)/);
  assert.match(src, /prefers-color-scheme:\s*light/);
  assert.match(src, /data-state="listening"/);
  assert.match(src, /data-state="thinking"/);
  assert.match(src, /data-state="done"/);
  assert.match(src, /event\.key === 'Escape'/);
  assert.match(src, /Undo \(/);
});

