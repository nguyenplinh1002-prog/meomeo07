import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAp,
  formatCash,
  formatStress,
  getApPercent,
  normalizeHudSnapshot,
} from './hudRules';
import { DEFAULT_TAB, isValidTabId, resolveTabId, TAB_ORDER } from './navigationRules';
import { MOCK_PLAYER_HUD } from '../../data/mockPlayerState';

test('mock HUD defaults match SPOTLIGHT baseline', () => {
  assert.deepEqual(MOCK_PLAYER_HUD, {
    ap: 60,
    maxAp: 180,
    cash: 500,
    stress: 0,
  });
  assert.equal(formatAp(MOCK_PLAYER_HUD.ap, MOCK_PLAYER_HUD.maxAp), '60/180');
  assert.equal(formatCash(MOCK_PLAYER_HUD.cash), '500');
  assert.equal(formatStress(MOCK_PLAYER_HUD.stress), '0');
  assert.equal(getApPercent(MOCK_PLAYER_HUD.ap, MOCK_PLAYER_HUD.maxAp), 33);
});

test('HUD rules clamp out-of-range values safely', () => {
  assert.equal(getApPercent(-10, 180), 0);
  assert.equal(getApPercent(240, 180), 100);
  assert.equal(getApPercent(50, 0), 0);
  assert.equal(formatStress(-5), '0');
  assert.equal(formatStress(135), '100');
  assert.deepEqual(
    normalizeHudSnapshot({ ap: 999, maxAp: 180, cash: 500.4, stress: -12 }),
    { ap: 180, maxAp: 180, cash: 500, stress: 0 },
  );
});

test('navigation rules define all 5 SPOTLIGHT tabs in order', () => {
  assert.deepEqual(TAB_ORDER, ['home', 'activities', 'career', 'social', 'story']);
  assert.equal(DEFAULT_TAB, 'home');
  assert.equal(isValidTabId('career'), true);
  assert.equal(isValidTabId('unknown'), false);
  assert.equal(resolveTabId('story'), 'story');
  assert.equal(resolveTabId('invalid'), 'home');
  assert.equal(resolveTabId(undefined), 'home');
});
