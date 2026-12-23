import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  planToolSet, annotatePlan, suggestSubSteps, findConstraintHits, LOW_CONFIDENCE,
} from '../core/tool-chain.js';
import { deriveVerification, classifyStepKind } from '../core/verification.js';
import { describeConfidence } from '../core/calibration.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const registry = JSON.parse(readFileSync(join(__dirname, '..', 'registry', 'tools.json'), 'utf-8'));

// ── 合成資料：不依賴工具庫內容，避免入庫變動讓測試漂移 ──────────────────────
const fakeTools = [
  { id: 'alpha', name: 'Alpha', category: '開發工具', negativeConstraints: ['Not suitable for Vue projects'], negativeConstraints_zh: ['不適合 Vue 專案'] },
  { id: 'beta', name: 'Beta', category: '開發工具', negativeConstraints: ['Requires a large dataset'] },
  { id: 'gamma', name: 'Gamma', category: '開發工具' },
];
function fakePlan(actions, primaryIds) {
  return {
    task: actions.join('，'),
    steps: actions.map((action, i) => ({
      stepIndex: i + 1,
      action,
      recommendedTool: primaryIds[i] ? { id: primaryIds[i], name: primaryIds[i] } : null,
      alternatives: [{ id: 'gamma', name: 'Gamma' }],
    })),
  };
}
function fakeRetrieval(decision, confidence, ids) {
  return { decision, confidence, fallbackHint: null, results: ids.map((id) => ({ id, confidence })) };
}

test('suggestSubSteps：列舉型步驟給出子步驟，單一關注點回 null', () => {
  assert.deepEqual(suggestSubSteps('含登入、資料庫、Stripe 付款與 E2E 測試'), ['登入', '資料庫', 'Stripe 付款', 'E2E 測試']);
  assert.equal(suggestSubSteps('抓取動態網頁內容'), null);
  // 「與」被當詞的一部分時，切出單字片段會被長度門檻濾掉
  assert.equal(suggestSubSteps('參與'), null);
  assert.equal(suggestSubSteps(null), null);
});

test('findConstraintHits：禁用場景專有名詞出現在任務中才命中，通用字與工具自身名稱不算', () => {
  const tool = fakeTools[0];
  assert.deepEqual(findConstraintHits(tool, '用 Vue 寫後台'), ['不適合 Vue 專案']);
  assert.deepEqual(findConstraintHits(tool, '用 React 寫後台'), []);
  // Vuetify 不應因為包含 vue 子字串而誤判
  assert.deepEqual(findConstraintHits(tool, '用 Vuetify 寫後台'), []);
  // 小寫通用字不參與比對
  assert.deepEqual(findConstraintHits(fakeTools[1], 'large dataset 分析'), []);
  const selfNamed = { id: 'vue-kit', name: 'Vue Kit', negativeConstraints: ['Only works with Vue 3'] };
  assert.deepEqual(findConstraintHits(selfNamed, '用 Vue 3 做元件'), []);
});

test('annotatePlan：no-match 標為工具庫缺口，低信心標記並列出候選淘汰線索', () => {
  const plan = fakePlan(['實作登入', '設計資料庫', '寫元件'], ['alpha', 'beta', 'gamma']);
  const retrievals = new Map([
    ['實作登入', fakeRetrieval('no-match', 0.22, ['alpha', 'gamma'])],
    ['設計資料庫', fakeRetrieval('adopt-with-warning', LOW_CONFIDENCE - 0.05, ['beta', 'gamma'])],
    ['寫元件', fakeRetrieval('adopt', 0.9, ['gamma'])],
  ]);
  const out = annotatePlan(plan, fakeTools, retrievals, { decomposedBy: 'agent' });
  const [s1, s2, s3] = out.steps;
  assert.equal(s1.registryGap, true);
  assert.equal(s1.lowConfidence, true);
  assert.equal(s2.registryGap, false);
  assert.equal(s2.lowConfidence, true);
  assert.equal(s3.lowConfidence, false);
  assert.equal(s1.candidates[0].whenNotToUse, '不適合 Vue 專案', '候選應優先帶繁中禁用場景');
  assert.equal(out.decomposedBy, 'agent');
  assert.ok(out.agentChecklist.some((x) => x.includes('步驟 1') && x.includes('工具庫無可靠對應')));
  assert.ok(out.agentChecklist.some((x) => x.includes('步驟 2') && x.includes('信心偏低')));
  // 原有欄位保留
  assert.equal(s1.action, '實作登入');
  assert.deepEqual(plan.steps[0].candidates, undefined, '不應改寫傳入的 plan');
});

test('annotatePlan：同一工具被多步選為首選時列入 crossStepIssues', () => {
  const plan = fakePlan(['做網站', '做付款'], ['alpha', 'alpha']);
  const retrievals = new Map([
    ['做網站', fakeRetrieval('adopt', 0.8, ['alpha'])],
    ['做付款', fakeRetrieval('adopt', 0.8, ['alpha'])],
  ]);
  const out = annotatePlan(plan, fakeTools, retrievals, { decomposedBy: 'heuristic' });
  assert.equal(out.crossStepIssues.length, 1);
  assert.deepEqual(out.crossStepIssues[0].steps, [1, 2]);
  assert.equal(out.crossStepIssues[0].tool, 'alpha');
});

test('annotatePlan：agent 已拆的步驟不再建議拆，啟發式拆的才建議', () => {
  const plan = fakePlan(['登入與付款'], ['gamma']);
  const retrievals = new Map([['登入與付款', fakeRetrieval('adopt', 0.8, ['gamma'])]]);
  assert.equal(annotatePlan(plan, fakeTools, retrievals, { decomposedBy: 'agent' }).steps[0].needsDecomposition, false);
  assert.equal(annotatePlan(plan, fakeTools, retrievals, { decomposedBy: 'heuristic' }).steps[0].needsDecomposition, true);
});

test('planToolSet：提供 steps 時逐步採用、不做標點切分，且附協作訊號', () => {
  const steps = ['抓取動態網頁內容，存成 Markdown', '把 Markdown 轉成簡報'];
  const plan = planToolSet(registry.tools, '', { steps });
  assert.equal(plan.decomposedBy, 'agent');
  assert.equal(plan.totalSteps, 2, '含逗號的步驟不應再被切開');
  assert.deepEqual(plan.steps.map((s) => s.action), steps);
  for (const s of plan.steps) {
    assert.equal(typeof s.confidence, 'number');
    assert.equal(typeof s.lowConfidence, 'boolean');
    assert.ok(Array.isArray(s.candidates));
    assert.equal(s.needsDecomposition, false);
  }
  assert.ok(Array.isArray(plan.agentChecklist) && plan.agentChecklist.length > 0);
});

test('planToolSet：未提供 steps 時維持啟發式切分（向後相容）', () => {
  const plan = planToolSet(registry.tools, '抓取網頁資料然後轉成簡報');
  assert.equal(plan.decomposedBy, 'heuristic');
  assert.ok(plan.steps.length >= 2);
  assert.ok(plan.steps[0].recommendedTool);
});

test('deriveVerification：標示為驗證方向（非可執行命令）並附改寫指示', () => {
  const v = deriveVerification({ action: '串接付款', recommendedTool: { id: 'alpha' } }, fakeTools);
  assert.equal(v.executable, false);
  assert.ok(v.concretize.includes('串接付款'));
  assert.ok(v.negativeCheck.includes('不適合 Vue 專案'));
});

// 2026-12-23：驗證設計改為「可觀察的成功結果＋失敗模式」，不再重述工具用途
test('classifyStepKind：先比意圖詞，工具名不搶判（實測反例）', () => {
  assert.equal(classifyStepKind('用 Playwright 或 Crawl4AI 爬取電商網站價格').key, 'crawl');
  assert.equal(classifyStepKind('價格異常時透過 Slack webhook 發通知').key, 'notify');
  assert.equal(classifyStepKind('用 cron 或 GitHub Actions 每日排程執行爬蟲').key, 'schedule');
  assert.equal(classifyStepKind('用 Playwright 寫 Next.js 的 E2E 測試').key, 'e2e');
  assert.equal(classifyStepKind('串接 Stripe 訂閱付款與 webhook').key, 'payment');
  assert.equal(classifyStepKind('設計多 agent 協作架構'), null);
});

test('deriveVerification：通過條件是可觀察結果，不重述工具 useCase；失敗模式取自禁用場景', () => {
  const tools = [{ id: 't', name: 'T', useCase_zh: '工具用途說明文字',
    negativeConstraints_zh: ['甲', '乙', '丙', '丁'] }];
  const v = deriveVerification({ action: '對程式碼做資安弱點掃描', recommendedTool: { id: 't' } }, tools);
  assert.equal(v.kind, 'security');
  assert.ok(!v.passCriteria.includes('工具用途說明文字'));
  assert.ok(v.passCriteria.includes('high'));
  assert.deepEqual(v.failureModes, ['甲', '乙', '丙']);
  assert.equal(v.executable, false);
  assert.ok(v.concretize.includes('回報實際執行的指令與結果'));
});

test('deriveVerification：未命中步驟類型時依 outputFormat 後備', () => {
  const v = deriveVerification({ action: '設計多 agent 協作架構', outputFormat: 'LLM 回應 / 結構化 JSON' }, []);
  assert.equal(v.kind, null);
  assert.ok(v.passCriteria.includes('解析'));
  assert.deepEqual(v.failureModes, []);
});

// 2026-12-23：信心分數附實測命中率（不改決策邏輯）
test('describeConfidence：依區間回傳評測集與真實專案的實測命中率', () => {
  assert.equal(describeConfidence(null), null);
  const hi = describeConfidence(0.4);
  assert.equal(hi.band, '≥ 0.35');
  assert.equal(hi.fieldHit1, '5/14');
  assert.ok(hi.note.includes('樣本外'));
  assert.equal(describeConfidence(0.1).band, '< 0.30');
  assert.equal(describeConfidence(0.32).band, '0.30–0.35');
});

test('planToolSet：每步附 calibration（有信心分數時）', () => {
  const plan = planToolSet(registry.tools, '抓取網頁資料然後轉成簡報');
  const withConf = plan.steps.filter((s) => typeof s.confidence === 'number');
  assert.ok(withConf.length > 0);
  for (const s of withConf) assert.ok(s.calibration && s.calibration.note);
});
