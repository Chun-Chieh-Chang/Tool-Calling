/**
 * cli.js search --json 單元測試
 * 確保 --json 旗標不會被當成查詢字串，且 stdout 輸出純淨可解析的 JSON。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_PATH = join(__dirname, '..', 'cli.js');

test('cli.js search --json：輸出純淨 JSON 且不把 --json 混入查詢字', () => {
  const stdout = execFileSync(
    process.execPath,
    [CLI_PATH, 'search', 'playwright', '--no-rerank', '--json'],
    { encoding: 'utf8', timeout: 30000 }
  );

  const parsed = JSON.parse(stdout);
  assert.equal(parsed.query, 'playwright');
  assert.equal(parsed.decision, 'adopt');
  assert.ok(Array.isArray(parsed.results) && parsed.results.length > 0);
  assert.equal(parsed.results[0].id, 'playwright');
});

test('cli.js search --json：json 查詢不再把 exercises-dataset 誤推到首位', () => {
  const stdout = execFileSync(
    process.execPath,
    [CLI_PATH, 'search', 'parse json schema', '--no-rerank', '--json'],
    { encoding: 'utf8', timeout: 30000 }
  );

  const parsed = JSON.parse(stdout);
  assert.notEqual(parsed.results[0]?.id, 'exercises-dataset');
});
