import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { getRecommendableTools } from '../core/search-engine.js';
import { retrieve } from '../core/retrieval-fusion.js';
import { agentRetrieve } from '../core/agent-retrieval.js';
import { planToolSet } from '../core/tool-chain.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const registry = JSON.parse(readFileSync(join(__dirname, '..', 'registry', 'tools.json'), 'utf-8'));

const mk = (id, status) => ({
  id, name: id, status,
  description: 'zzqfilter capable tool', useCase: 'zzqfilter workflows',
  category: '開發工具', triggers: ['zzqfilter'], capabilities: [], negativeConstraints: [],
});

test('getRecommendableTools：排除 deprecated／archived，保留 active／experimental 與缺 status 的資料', () => {
  const tools = [mk('a', 'active'), mk('b', 'experimental'), mk('c', 'deprecated'), mk('d', 'archived'), mk('e', undefined)];
  assert.deepEqual(getRecommendableTools(tools).map((t) => t.id), ['a', 'b', 'e']);
});

test('getRecommendableTools：陣列身分記憶化；無可排除者沿用原陣列（不破下游快取）', () => {
  const mixed = [mk('a', 'active'), mk('c', 'deprecated')];
  assert.equal(getRecommendableTools(mixed), getRecommendableTools(mixed));
  const clean = [mk('a', 'active')];
  assert.equal(getRecommendableTools(clean), clean);
  assert.deepEqual(getRecommendableTools(null), []);
});

test('融合與 agent 引擎：deprecated 工具即使完全命中查詢也不得出現', () => {
  const tools = [mk('gone', 'deprecated'), mk('alive', 'active')];
  assert.deepEqual(retrieve(tools, 'zzqfilter', { topK: 5 }).results.map((r) => r.id), ['alive']);
  assert.deepEqual(agentRetrieve(tools, 'zzqfilter', { topK: 5, wiki: false }).topK.map((r) => r.id), ['alive']);
});

test('真實工具庫：依名稱查詢已停用工具，任何路徑都不得推薦', () => {
  const blocked = registry.tools.filter((t) => t.status === 'deprecated' || t.status === 'archived');
  assert.ok(blocked.length > 0, '工具庫應存在已停用工具才能驗證');
  const blockedIds = new Set(blocked.map((t) => t.id));
  for (const t of blocked) {
    const fused = retrieve(registry.tools, t.name, { topK: 10 }).results.map((r) => r.id);
    const plan = planToolSet(registry.tools, t.name).steps
      .flatMap((s) => [s.recommendedTool && s.recommendedTool.id, ...(s.alternatives || []).map((a) => a.id)]);
    const leaked = [...fused, ...plan].filter((id) => blockedIds.has(id));
    assert.deepEqual(leaked, [], `查「${t.name}」外洩：${leaked.join(', ')}`);
  }
});
