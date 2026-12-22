import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSteps, stepStatus } from '../web/task-planner.js';
import { DIST_TO_SRC } from '../scripts/browser-module-graph.js';

test('parseSteps：一行一步，去除編號與項目符號，濾掉空行', () => {
  assert.deepEqual(parseSteps('1. 登入\n\n- 資料庫\r\n2) Stripe 付款\n• E2E 測試\n  '), ['登入', '資料庫', 'Stripe 付款', 'E2E 測試']);
  assert.deepEqual(parseSteps(''), []);
  assert.deepEqual(parseSteps(null), []);
});

test('parseSteps：步驟數上限 20（與 /api/chain 一致）', () => {
  const raw = Array.from({ length: 30 }, (_, i) => `步驟${i}`).join('\n');
  assert.equal(parseSteps(raw).length, 20);
});

test('stepStatus：缺口優先於低信心，再來才是可採用', () => {
  assert.equal(stepStatus({ registryGap: true, lowConfidence: true }).key, 'gap');
  assert.equal(stepStatus({ registryGap: false, lowConfidence: true }).key, 'low');
  assert.equal(stepStatus({ registryGap: false, lowConfidence: false }).key, 'ok');
});

test('task-planner.js 已登記在 dist 對照表（漏登記會讓 Pages 白畫面）', () => {
  assert.equal(DIST_TO_SRC['task-planner.js'], 'web/task-planner.js');
});
