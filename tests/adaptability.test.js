import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { classifyLicense, classifyMaintenance, assessAdaptability } from '../core/adaptability.js';
import { annotatePlan } from '../core/tool-chain.js';
import { adaptationInfo } from '../web/task-planner.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const registry = JSON.parse(readFileSync(join(__dirname, '..', 'registry', 'tools.json'), 'utf-8'));
const NOW = Date.parse('2026-12-22T00:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();

test('classifyLicense：寬鬆授權可改、copyleft 可改但有開源義務', () => {
  for (const spdx of ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', 'Unlicense', 'CC0-1.0', 'UPL-1.0']) {
    assert.equal(classifyLicense(spdx).class, 'permissive', spdx);
    assert.equal(classifyLicense(spdx).modifiable, true, spdx);
  }
  assert.equal(classifyLicense('LGPL-2.1').class, 'weak-copyleft');
  assert.equal(classifyLicense('MPL-2.0').class, 'weak-copyleft');
  assert.equal(classifyLicense('GPL-3.0').class, 'strong-copyleft');
  assert.equal(classifyLicense('AGPL-3.0').class, 'network-copyleft');
  assert.match(classifyLicense('AGPL-3.0').obligation, /網路服務/);
});

test('classifyLicense：無授權檔不可改；NOASSERTION、內容授權、未收錄授權需人工確認', () => {
  assert.deepEqual([classifyLicense(null).class, classifyLicense(null).modifiable], ['none', false]);
  assert.match(classifyLicense(null).obligation, /不可複製程式碼/);
  for (const spdx of ['NOASSERTION', undefined, 'CC-BY-4.0', 'CC-BY-SA-4.0', 'ODbL-1.0', 'SSPL-1.0']) {
    assert.equal(classifyLicense(spdx).modifiable, null, String(spdx));
  }
  assert.match(classifyLicense('CC-BY-NC-4.0').obligation, /不可商用/);
});

test('classifyMaintenance：封存優先，其次依最後推送天數分級', () => {
  assert.equal(classifyMaintenance({ archived: true, pushedAt: daysAgo(1) }, NOW).class, 'archived');
  assert.equal(classifyMaintenance({ archived: false, pushedAt: daysAgo(30) }, NOW).class, 'active');
  assert.equal(classifyMaintenance({ archived: false, pushedAt: daysAgo(200) }, NOW).class, 'slow');
  assert.equal(classifyMaintenance({ archived: false, pushedAt: daysAgo(500) }, NOW).class, 'stale');
  assert.equal(classifyMaintenance(null, NOW).class, 'unknown');
  assert.equal(classifyMaintenance({ archived: false, pushedAt: 'bad' }, NOW).class, 'unknown');
});

test('assessAdaptability：三種判定與允許的改造方式', () => {
  const mk = (license) => ({ id: 'x', repoMeta: { license, pushedAt: daysAgo(10), archived: false } });
  const ok = assessAdaptability(mk('MIT'), { now: NOW });
  assert.equal(ok.verdict, 'adaptable');
  assert.deepEqual(ok.allowedKinds, ['configure', 'compose', 'reference', 'fork']);
  assert.ok(ok.questions.length >= 3);
  const ref = assessAdaptability(mk(null), { now: NOW });
  assert.equal(ref.verdict, 'reference-only');
  assert.deepEqual(ref.allowedKinds, ['reference']);
  const chk = assessAdaptability({ id: 'y' }, { now: NOW });
  assert.equal(chk.verdict, 'check-license');
  assert.deepEqual(chk.allowedKinds, []);
});

test('annotatePlan：只有非現成可用的步驟附可改造性，且待辦提示改造評估', () => {
  const tools = [
    { id: 'alpha', name: 'Alpha', repoMeta: { license: 'MIT', pushedAt: daysAgo(5), archived: false } },
    { id: 'beta', name: 'Beta', repoMeta: { license: null, pushedAt: daysAgo(5), archived: false } },
  ];
  const plan = {
    task: 't',
    steps: [
      { stepIndex: 1, action: '弱步驟', recommendedTool: { id: 'alpha', name: 'Alpha' }, alternatives: [{ id: 'beta', name: 'Beta' }] },
      { stepIndex: 2, action: '強步驟', recommendedTool: { id: 'alpha', name: 'Alpha' }, alternatives: [] },
    ],
  };
  const retrievals = new Map([
    ['弱步驟', { decision: 'no-match', confidence: 0.2, results: [{ id: 'alpha', confidence: 0.2 }] }],
    ['強步驟', { decision: 'adopt', confidence: 0.9, results: [{ id: 'alpha', confidence: 0.9 }] }],
  ]);
  const out = annotatePlan(plan, tools, retrievals, { decomposedBy: 'agent', now: NOW });
  const [weak, strong] = out.steps;
  assert.equal(weak.needsAdaptation, true);
  assert.equal(weak.candidates[0].adaptation.verdict, 'adaptable');
  assert.equal(weak.candidates[1].adaptation.verdict, 'reference-only');
  assert.equal(strong.needsAdaptation, false);
  assert.equal(strong.candidates[0].adaptation, undefined, '可直接採用的步驟不附可改造性');
  assert.ok(out.agentChecklist.some((x) => x.includes('步驟 1') && x.includes('授權允許改造的候選')));
});

test('真實工具庫：每支有倉庫資料的工具都能得到明確判定，沒有落到例外分支', () => {
  const withMeta = registry.tools.filter((t) => t.repoMeta);
  assert.ok(withMeta.length > 0);
  for (const t of withMeta) {
    const a = assessAdaptability(t, { now: NOW });
    assert.ok(['adaptable', 'reference-only', 'check-license'].includes(a.verdict), t.id);
    assert.ok(a.license.obligation.length > 0, t.id);
  }
});

test('adaptationInfo（Web 顯示）：文字即結論', () => {
  assert.equal(adaptationInfo({ verdict: 'adaptable' }).label, '授權允許改造');
  assert.equal(adaptationInfo({ verdict: 'reference-only' }).label, '僅可參考思路');
  assert.equal(adaptationInfo({ verdict: 'check-license' }).label, '授權待確認');
  assert.equal(adaptationInfo(null), null);
});
