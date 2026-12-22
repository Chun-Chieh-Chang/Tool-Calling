/**
 * l15-constraint-trigger.test.js — 語言／平台單字 trigger 不參與 L1.5（2026-12-22）
 *
 * 問題：評測 c28「用 Rust 寫的音樂播放程式，要很輕量那種」被 trigger `rust`
 * 以 L1.5 精確命中直接判給 herdr（終端多工器）。L1.5 命中會提前 return，
 * 「音樂播放」這個真正的需求完全沒進入 L2／L3 比對。
 * 查詢裡的語言／作業系統名稱是限制條件，不是工具身分；語言限制由重排層處理。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { search } from '../core/search-engine.js';

const mk = (id, triggers, extra = {}) => ({
  id,
  name: id,
  description: 'test tool',
  category: '測試',
  status: 'active',
  triggers,
  capabilities: [],
  ...extra,
});

const l15Ids = (tools, query) =>
  search(tools, query, { topK: 5 }).filter((r) => r.matchLevel === 'L1.5-trigger-exact').map((r) => r.tool.id);

test('L1.5：單字語言 trigger（rust）不應頂掉整條管線', () => {
  const tools = [mk('herdr', ['herdr', 'tmux', 'rust', 'terminal', 'multiplexer'])];
  const hits = l15Ids(tools, '用 Rust 寫的音樂播放程式，要很輕量那種');
  assert.deepEqual(hits, [], `'rust' 是限制條件，不該走 L1.5，實際命中：${hits.join(', ')}`);
});

test('L1.5：平台單字 trigger（linux／macos／windows）同樣不採計', () => {
  const tools = [mk('cmdline-guide', ['linux', 'macos', 'windows'])];
  assert.deepEqual(l15Ids(tools, '在 Linux 上把 PDF 轉成圖片'), []);
});

test('L1.5：工具本身就叫該語言名時照常命中（身分例外）', () => {
  const tools = [mk('python', ['python']), mk('other', ['python'])];
  const hits = l15Ids(tools, '想看 python 官方的語言文件');  // 只打 'python' 會先被 L1 精確命中，到不了 L1.5
  assert.ok(hits.includes('python'), `id=python 應命中，實際命中：${hits.join(', ')}`);
  assert.ok(!hits.includes('other'), `非身分的 python trigger 不該命中，實際命中：${hits.join(', ')}`);
});

test('L1.5：含語言詞的多詞 trigger 不受影響', () => {
  const tools = [mk('rtm', ['rust terminal multiplexer'])];
  assert.deepEqual(l15Ids(tools, '想找 rust terminal multiplexer'), ['rtm']);
});

test('語言 trigger 仍在 L2 召回（只是不再短路）', () => {
  const tools = [mk('rusty-cli', ['rust', 'cli helper'], { description: 'A rust command line helper' })];
  const ids = search(tools, '用 Rust 寫的命令列小工具', { topK: 5 }).map((r) => r.tool.id);
  assert.ok(ids.includes('rusty-cli'), `應仍由 L2 召回，實際：${ids.join(', ')}`);
});

test('L1.5：語言詞是工具名稱的完整詞時照常命中（c168 total-typescript-skills）', () => {
  const tools = [mk('total-typescript-skills', ['typescript']), mk('anti-slop', ['typescript'])];
  const hits = l15Ids(tools, '只想用 TypeScript 寫專案，要一本進階型別技巧的參考手冊。');
  assert.deepEqual(hits, ['total-typescript-skills']);
});

test('L1.5：身分豁免用整詞比對，java 不因 javascript-algorithms 而豁免', () => {
  const tools = [mk('javascript-algorithms', ['java'])];
  assert.deepEqual(l15Ids(tools, '用 Java 寫一個排程服務'), []);
});
