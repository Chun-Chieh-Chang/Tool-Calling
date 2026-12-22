import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRepoMeta } from '../core/stars.js';

const AT = '2026-12-22T00:00:00.000Z';

test('extractRepoMeta：取 SPDX 授權、最後推送與封存狀態', () => {
  const meta = extractRepoMeta({
    full_name: 'microsoft/playwright',
    license: { key: 'apache-2.0', spdx_id: 'Apache-2.0' },
    pushed_at: '2026-12-20T10:00:00Z',
    archived: false,
  }, AT);
  assert.deepEqual(meta, { license: 'Apache-2.0', pushedAt: '2026-12-20T10:00:00Z', archived: false, checkedAt: AT });
});

test('extractRepoMeta：無授權檔為 null；認不出的授權保留 NOASSERTION（需人工看）', () => {
  assert.equal(extractRepoMeta({ full_name: 'a/b', license: null }, AT).license, null);
  assert.equal(extractRepoMeta({ full_name: 'a/b', license: { spdx_id: 'NOASSERTION' } }, AT).license, 'NOASSERTION');
});

test('extractRepoMeta：封存只接受明確 true；壞日期不寫入', () => {
  const meta = extractRepoMeta({ full_name: 'a/b', archived: 'yes', pushed_at: 'not-a-date' }, AT);
  assert.equal(meta.archived, false);
  assert.equal(meta.pushedAt, null);
  assert.equal(extractRepoMeta({ full_name: 'a/b', archived: true }, AT).archived, true);
});

test('extractRepoMeta：不像 repo 物件（錯誤回應、空值）回 null，不寫半套資料', () => {
  assert.equal(extractRepoMeta({ message: 'Not Found' }, AT), null);
  assert.equal(extractRepoMeta(null, AT), null);
  assert.equal(extractRepoMeta('x', AT), null);
});
