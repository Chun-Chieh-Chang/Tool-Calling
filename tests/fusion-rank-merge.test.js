import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeByRank } from '../core/retrieval-fusion.js';

const list = (...ids) => ids.map((id) => ({ id }));
const ids = (xs) => xs.map((x) => x.id);

test('L2 回滿 5 筆時，agent 獨有的候選仍能進前 5 名', () => {
  const l2 = ['l1', 'l2', 'l3', 'l4', 'l5'];
  const agent = ['a1', 'a2', 'a3', 'a4', 'a5'];
  const top5 = ids(mergeByRank(list(...l2, ...agent), agent, l2)).slice(0, 5);
  assert.deepEqual(top5, ['l1', 'a1', 'a2', 'l2', 'a3']);
});

test('首位永遠不變，即使它在兩份排名都墊底', () => {
  const out = mergeByRank(list('z', 'l1', 'a1'), ['a1', 'z'], ['l1', 'z']);
  assert.equal(out[0].id, 'z');
});

test('兩個引擎都找到的候選排在單一引擎的候選之前', () => {
  const out = ids(mergeByRank(list('l1', 'l2', 'both', 'a1'), ['a1', 'both'], ['l1', 'l2', 'both']));
  assert.deepEqual(out, ['l1', 'both', 'a1', 'l2']);
});

test('不增減候選；少於 3 筆時原樣回傳', () => {
  const m = list('l1', 'l2', 'a1', 'a2');
  assert.deepEqual(ids(mergeByRank(m, ['a1', 'a2'], ['l1', 'l2'])).sort(), ['a1', 'a2', 'l1', 'l2']);
  const two = list('x', 'y');
  assert.deepEqual(ids(mergeByRank(two, ['y'], ['x'])), ['x', 'y']);
  assert.deepEqual(mergeByRank([], [], []), []);
});
