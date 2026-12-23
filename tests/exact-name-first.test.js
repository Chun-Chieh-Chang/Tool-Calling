import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRegistry } from '../core/registry.js';
import { retrieve, retrieveWithRerank } from '../core/retrieval-fusion.js';

const { tools } = loadRegistry();
// 2026-12-23 修正前，這幾支搜自己的名稱都會被別的工具擠到第 2 名
const DEMOTED_BEFORE = ['remotion', 'memos', 'edge-tts', 'openclaw', 'goose'];

test('搜工具全名時該工具排第 1', () => {
  for (const id of DEMOTED_BEFORE) {
    assert.ok(tools.some((t) => t.id === id), `${id} 不在工具庫，請更換測試樣本`);
    assert.equal(retrieve(tools, id, { topK: 5 }).results[0].id, id);
  }
});

test('全名命中時不送 LLM rerank，首位不會被換掉', async () => {
  const realFetch = globalThis.fetch;
  const realKey = process.env.AGNES_API_KEY;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error('不應呼叫 LLM'); };
  process.env.AGNES_API_KEY = 'test-key';
  try {
    const r = await retrieveWithRerank(tools, 'remotion', { topK: 5 });
    assert.equal(r.results[0].id, 'remotion');
    assert.equal(r.rerank.applied, false);
    assert.equal(r.rerank.reason, 'exact name match');
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.AGNES_API_KEY; else process.env.AGNES_API_KEY = realKey;
  }
});
