import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { syncReadmeStats } from '../core/readme-stats.js';

const README = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('syncReadmeStats：真實 README 的四處工具數與三處日期全部更新', () => {
  const out = syncReadmeStats(README, 98765, '2031-02-03');
  assert.equal(out.split('98765').length - 1, 4);
  assert.equal(out.split('截至 2031-02-03').length - 1, 3);
  const before = README.split('\n');
  const changed = out.split('\n').filter((l, i) => l !== before[i]);
  assert.equal(changed.length, 4, '不可動到其他行');
});

test('syncReadmeStats：重複執行結果不變；日期無效時只改數字', () => {
  const once = syncReadmeStats(README, 98765, '2031-02-03');
  assert.equal(syncReadmeStats(once, 98765, '2031-02-03'), once);
  const line = '收錄了 **1 個頂尖開源 AI 工具**（截至 2026-01-01）';
  assert.equal(syncReadmeStats(line, 2, ''), '收錄了 **2 個頂尖開源 AI 工具**（截至 2026-01-01）');
});
