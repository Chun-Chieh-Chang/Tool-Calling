import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { summarizeRepo } from '../core/adaptability.js';
import { explainTool, formatExplainText, formatRepoLines } from '../core/explain.js';
import { formatToolForAgent } from '../mcp-server.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const registry = JSON.parse(readFileSync(join(__dirname, '..', 'registry', 'tools.json'), 'utf-8'));
const NOW = Date.parse('2026-12-22T00:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();
const mk = (license, extra = {}) => ({
  id: 'x', name: 'X', category: 'C',
  repoMeta: { license, pushedAt: daysAgo(10), archived: false, checkedAt: daysAgo(1), ...extra },
});

test('summarizeRepo：無倉庫資料回 null，不編造', () => {
  assert.equal(summarizeRepo({ id: 'a' }), null);
  assert.equal(summarizeRepo(null), null);
});

test('summarizeRepo：短標籤用 SPDX，判定不出時用分類名稱', () => {
  assert.equal(summarizeRepo(mk('MIT'), { now: NOW }).licenseShort, 'MIT');
  assert.equal(summarizeRepo(mk('NOASSERTION'), { now: NOW }).licenseShort, '授權待確認');
  assert.equal(summarizeRepo(mk(null), { now: NOW }).licenseShort, '無授權檔');
  assert.equal(summarizeRepo(mk('MIT'), { now: NOW }).maintenanceShort, '活躍');
});

test('summarizeRepo：caution 標出無授權檔、GPL／AGPL、封存、長期未更新', () => {
  assert.equal(summarizeRepo(mk('MIT'), { now: NOW }).caution, false);
  assert.equal(summarizeRepo(mk('Apache-2.0'), { now: NOW }).caution, false);
  assert.equal(summarizeRepo(mk(null), { now: NOW }).caution, true);
  assert.equal(summarizeRepo(mk('GPL-3.0'), { now: NOW }).caution, true);
  assert.equal(summarizeRepo(mk('AGPL-3.0'), { now: NOW }).caution, true);
  assert.equal(summarizeRepo(mk('MIT', { archived: true }), { now: NOW }).caution, true);
  assert.equal(summarizeRepo(mk('MIT', { pushedAt: daysAgo(500) }), { now: NOW }).caution, true);
  assert.equal(summarizeRepo(mk('MIT', { pushedAt: daysAgo(200) }), { now: NOW }).caution, false, '更新趨緩不算警示');
});

test('explainTool：適用與限制帶授權與維護，文字版列出兩行', () => {
  const ex = explainTool(mk('GPL-3.0'), [], { now: NOW });
  assert.equal(ex.boundaries.repo.licenseClass, 'strong-copyleft');
  const txt = formatExplainText(ex);
  assert.match(txt, /📜 授權：/);
  assert.match(txt, /🛠 維護：活躍/);
  assert.deepEqual(formatRepoLines(null), ['📜 授權與維護：尚無倉庫資料']);
});

test('explainTool：競品不列 deprecated／archived 工具', () => {
  const tools = [
    { id: 'me', name: 'Me', category: 'C', stars: 1 },
    { id: 'dead', name: 'Dead', category: 'C', stars: 999, status: 'deprecated' },
    { id: 'old', name: 'Old', category: 'C', stars: 998, status: 'archived' },
    { id: 'live', name: 'Live', category: 'C', stars: 5, status: 'active' },
  ];
  const ex = explainTool(tools[0], tools);
  assert.deepEqual(ex.comparison.peers.map((p) => p.id), ['live']);
});

test('MCP formatToolForAgent：帶出 repo 摘要；無倉庫資料為 null', () => {
  assert.equal(formatToolForAgent(mk('MIT')).repo.licenseShort, 'MIT');
  assert.equal(formatToolForAgent({ id: 'a', name: 'A' }).repo, null);
});

test('真實工具庫：可推薦工具的解說都不會把停用工具列為競品', () => {
  const dead = new Set(registry.tools.filter((t) => ['deprecated', 'archived'].includes(t.status)).map((t) => t.id));
  assert.ok(dead.size > 0);
  for (const t of registry.tools.filter((x) => !dead.has(x.id))) {
    const ex = explainTool(t, registry.tools);
    for (const p of ex.comparison.peers) assert.ok(!dead.has(p.id), `${t.id} 的競品含停用工具 ${p.id}`);
  }
});
