#!/usr/bin/env node
/**
 * tool-chain.js — 多工具組合規劃（走融合引擎版）
 *
 * 為什麼獨立一支檔案
 * ──────────────────
 * `planToolChain()` 位於 `core/search-engine.js`，預設用 L2 詞彙引擎找每一步的工具。
 * 但 L2 落後主檢索很多——知識編譯器 V5 上線後，融合路徑的 agent Hit@1 比 L2 高了
 * 40pp 以上（60.4% vs 12.6%）。工具鏈規劃若繼續用 L2，等於用最弱的那條引擎。
 *
 * 由於 `search-engine.js` 不能反過來 import `retrieval-fusion.js`（會形成循環，
 * 因為 fusion 本身就 import search），所以在這裡做一層薄包裝：
 * 把「融合引擎找工具」注入給 `planToolChain`。
 *
 * 使用
 * ────
 *   const plan = planToolSet(tools, '抓網頁資料然後做成簡報');
 *   plan.steps[i].recommendedTool  // 該步驟的主力工具
 *   plan.steps[i].alternatives     // 備選
 *   plan.asciiPipeline             // ASCII 流程圖
 */

import { retrieve } from './retrieval-fusion.js';
import { planToolChain } from './search-engine.js';
import { assessAdaptability } from './adaptability.js';
import { describeConfidence } from './calibration.js';

/**
 * 低信心門檻：融合引擎整體 confidence 低於此值，視為「這一步工具庫可能沒有好答案」。
 * 0.30 落在 retrieval-fusion 的中置信（0.20）與高置信（0.35）之間：
 * 低於中置信必然標記，介於兩者之間也標記——寧可多請 agent 覆核一次，
 * 也不讓勉強命中的工具被當成首選直接採用。
 */
export const LOW_CONFIDENCE = 0.30;

/**
 * 產生一個「單步驟描述 → 工具陣列」的對應函式，內部走融合引擎。
 *
 * @param {object[]} tools - 完整工具註冊表
 * @param {{topK?: number, onResult?: (seg: string, result: object) => void}} [options]
 *   onResult：每步檢索完成時回呼，讓呼叫端保留 decision／confidence 等誠實訊號
 *   （planToolChain 只收工具陣列，這些訊號原本在這裡被丟掉）。
 * @returns {(seg: string) => object[]}
 */
export function fusionToolFinder(tools, options = {}) {
  const { topK = 3, onResult } = options;
  const byId = new Map(tools.map((t) => [t.id, t]));
  return (seg) => {
    const r = retrieve(tools, seg, { topK });
    if (typeof onResult === 'function') onResult(seg, r);
    return r.results.map((x) => byId.get(x.id)).filter(Boolean);
  };
}

// ── 協作訊號（給 agent 的判讀依據）──────────────────────────────────────────

/** 優先繁中的禁用場景陣列。 */
function negativesOf(tool) {
  if (!tool) return [];
  if (Array.isArray(tool.negativeConstraints_zh) && tool.negativeConstraints_zh.length) {
    return tool.negativeConstraints_zh;
  }
  return Array.isArray(tool.negativeConstraints) ? tool.negativeConstraints : [];
}

/**
 * 偵測一步是否混了多個關注點（列舉）。只給建議，不自動切分：
 * 「、／與／和」在中文裡也常是詞的一部分（參與、和諧），自動切會靜默拆錯；
 * 拆步交給 agent 判斷，再以 options.steps 回傳。
 *
 * @param {string} action
 * @returns {string[]|null} 建議的子步驟；不像列舉時回 null
 */
export function suggestSubSteps(action) {
  if (typeof action !== 'string') return null;
  const parts = action
    .split(/、|以及|及|與|和|跟|\s+and\s+|\s*&\s*/i)
    .map((s) => s.trim().replace(/^(含|包含|包括|還有|並|且)/, '').trim())
    .filter((s) => s.length >= 2);
  return parts.length >= 2 ? parts : null;
}

/**
 * 禁用場景與任務文字的衝突：禁用場景裡出現的專有名詞（大寫開頭的英文詞，
 * 例如 Vue、Angular、Windows）若也出現在任務其他部分，請 agent 核對。
 * 只比對專有名詞，避免 data／file 這類通用字造成大量假警報。
 *
 * @returns {string[]} 命中的禁用場景原句
 */
export function findConstraintHits(tool, taskText) {
  if (!tool || typeof taskText !== 'string') return [];
  const ownName = `${tool.id || ''} ${tool.name || ''}`.toLowerCase();
  const task = taskText.toLowerCase();
  const sources = Array.isArray(tool.negativeConstraints) ? tool.negativeConstraints : [];
  const display = negativesOf(tool);
  const hits = [];
  sources.forEach((nc, i) => {
    if (typeof nc !== 'string') return;
    const nouns = nc.match(/\b[A-Z][A-Za-z0-9.+#]{2,}\b/g) || [];
    const hit = nouns.some((w) => {
      const lw = w.toLowerCase();
      return !ownName.includes(lw) && new RegExp(`(^|[^a-z0-9])${lw.replace(/[.+#]/g, '\\$&')}([^a-z0-9]|$)`).test(task);
    });
    if (hit) hits.push(display[i] || nc);
  });
  return hits;
}

/**
 * 為規劃結果加上協作訊號（純函式，回傳新物件，不改寫原有欄位）。
 *
 * 每步新增：confidence／decision／fallbackHint／lowConfidence／registryGap／
 * candidates（含 whenNotToUse 供快速淘汰）／needsDecomposition／suggestedSubSteps／
 * constraintHits／needsAdaptation（＋候選的 adaptation）。
 * 整份新增：decomposedBy／crossStepIssues／agentChecklist。
 *
 * 可改造候選（2026-12-22）：一步「不能直接採用」（缺口、低信心或禁用場景衝突）時，
 * 該步每個候選附 adaptation（授權能否改、維護狀態、允許的改造方式、要 agent 回答的問題）。
 * 能直接採用的步驟不附——那裡不需要改造，附了只是噪音。
 *
 * @param {object} plan - planToolChain 的回傳值
 * @param {object[]} tools
 * @param {Map<string, object>} retrievals - 步驟文字 → retrieve() 結果
 * @param {{decomposedBy: 'agent'|'heuristic', now?: number}} meta
 *   now：維護狀態的基準時間（測試注入；預設現在）
 */
export function annotatePlan(plan, tools, retrievals, meta = {}) {
  const byId = new Map(tools.map((t) => [t.id, t]));
  const taskText = Array.isArray(meta.segments) && meta.segments.length
    ? meta.segments.join('\n')
    : String(plan.task || '');
  const steps = plan.steps.map((s) => {
    const r = retrievals.get(s.action) || null;
    const confidence = r ? r.confidence : null;
    const decision = r ? r.decision : null;
    const calibration = describeConfidence(confidence);
    const registryGap = !s.recommendedTool || decision === 'no-match';
    const lowConfidence = registryGap || (typeof confidence === 'number' && confidence < LOW_CONFIDENCE);
    const ids = [s.recommendedTool && s.recommendedTool.id, ...(s.alternatives || []).map((a) => a.id)].filter(Boolean);
    const confById = new Map((r ? r.results : []).map((x) => [x.id, x.confidence]));
    const constraintHits = findConstraintHits(byId.get(s.recommendedTool && s.recommendedTool.id), taskText);
    const needsAdaptation = lowConfidence || constraintHits.length > 0;
    const candidates = ids.map((id) => {
      const t = byId.get(id) || {};
      const c = {
        id,
        name: t.name || id,
        confidence: typeof confById.get(id) === 'number' ? Number(confById.get(id).toFixed(3)) : null,
        whenNotToUse: negativesOf(t)[0] || null,
      };
      if (needsAdaptation) c.adaptation = assessAdaptability(t, { now: meta.now });
      return c;
    });
    // agent 已拆過的步驟不再建議拆（尊重 agent 的判斷，避免來回拉鋸）
    const sub = meta.decomposedBy === 'agent' ? null : suggestSubSteps(s.action);
    return {
      ...s,
      confidence,
      decision,
      calibration,
      fallbackHint: r ? r.fallbackHint || null : null,
      lowConfidence,
      registryGap,
      candidates,
      needsDecomposition: Boolean(sub),
      suggestedSubSteps: sub,
      constraintHits,
      needsAdaptation,
    };
  });

  // 跨步檢查：同一工具被選為多步首選——可能真的一工具涵蓋多步，也可能是
  // 某個詞（例如 SaaS）壓過了該步的真正需求。只標記、不自動替換。
  const crossStepIssues = [];
  const firstSeen = new Map();
  steps.forEach((s) => {
    const id = s.recommendedTool && s.recommendedTool.id;
    if (!id) return;
    if (!firstSeen.has(id)) firstSeen.set(id, []);
    firstSeen.get(id).push(s.stepIndex);
  });
  for (const [id, idxs] of firstSeen) {
    if (idxs.length > 1) {
      crossStepIssues.push({
        type: 'same-primary-tool',
        tool: id,
        steps: idxs,
        advice: `「${(byId.get(id) || {}).name || id}」同時是步驟 ${idxs.join('、')} 的首選：確認它真的涵蓋這些步驟，否則改採該步的備選或重寫該步描述`,
      });
    }
  }

  const agentChecklist = buildChecklist(steps, crossStepIssues);
  return {
    ...plan,
    steps,
    decomposedBy: meta.decomposedBy || 'heuristic',
    crossStepIssues,
    agentChecklist,
  };
}

/** 依各步訊號產生 agent 待辦（只列真的需要動作的項目）。 */
function buildChecklist(steps, crossStepIssues) {
  const list = [];
  const coarse = steps.filter((s) => s.needsDecomposition).map((s) => s.stepIndex);
  if (coarse.length) {
    list.push(`步驟 ${coarse.join('、')} 混有多個關注點：依 suggestedSubSteps 拆開，以 steps 陣列重新呼叫規劃`);
  }
  const gaps = steps.filter((s) => s.registryGap).map((s) => s.stepIndex);
  if (gaps.length) {
    list.push(`步驟 ${gaps.join('、')} 工具庫無可靠對應：先補上技術棧／動作／對象重寫描述再查一次；仍無則改用該領域的一般套件或官方 SDK。候選不要原樣硬套`);
  }
  const adaptSteps = steps
    .filter((s) => s.needsAdaptation && s.candidates.some((c) => c.adaptation && c.adaptation.verdict === 'adaptable'))
    .map((s) => s.stepIndex);
  if (adaptSteps.length) {
    list.push(`步驟 ${adaptSteps.join("、")} 有授權允許改造的候選：授權只是前提，不代表改了就能用；若要採用，先選定改造方式（設定擴充／組合補缺／參考實作／fork 改碼），寫明缺口、改動規模與授權義務；成本不低於一般套件就不要改`);
  }
  const low = steps.filter((s) => s.lowConfidence && !s.registryGap).map((s) => s.stepIndex);
  if (low.length) {
    list.push(`步驟 ${low.join('、')} 信心偏低：對 candidates 逐一 explain_tool，比對 whenNotToUse 後再選`);
  }
  if (crossStepIssues.length) {
    list.push('有工具被多步重複選為首選：見 crossStepIssues 逐項確認');
  }
  const conflicts = steps.filter((s) => s.constraintHits.length).map((s) => s.stepIndex);
  if (conflicts.length) {
    list.push(`步驟 ${conflicts.join('、')} 的首選工具禁用場景與任務內容可能衝突：見 constraintHits`);
  }
  list.push('執行前對選定工具跑 verify-environment 預檢');
  list.push('把每步 verify 的通過條件改寫成可執行檢查（測試指令、HTTP 檢查等），完成該步即執行並記錄結果');
  list.push('任務結束對不需保留的工具執行 cleanup');
  return list;
}

/**
 * 走融合引擎的工具鏈規劃（對外主要入口）
 *
 * @param {object[]} tools
 * @param {string} taskDescription - 多步驟任務描述（用「然後／接著」分隔）
 * @param {{topK?: number, steps?: string[]}} [options]
 *   steps：agent 已自行拆好的步驟（建議做法）。提供時不再做啟發式切分。
 * @returns {object} 與 planToolChain 同結構，外加 engine 與協作訊號欄位
 */
export function planToolSet(tools, taskDescription, options = {}) {
  const agentSteps = Array.isArray(options.steps)
    ? options.steps.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
    : [];
  const task = (typeof taskDescription === 'string' && taskDescription.trim())
    ? taskDescription
    : agentSteps.join(' 然後 ');
  const retrievals = new Map();
  const plan = planToolChain(tools, task, {
    ...options,
    segments: agentSteps,
    findTools: options.findTools
      || fusionToolFinder(tools, { ...options, onResult: (seg, r) => retrievals.set(seg, r) }),
  });
  if (!Array.isArray(plan.steps) || plan.steps.length === 0) {
    return { ...plan, engine: 'retrieval-fusion (V5)' };
  }
  const annotated = annotatePlan(plan, tools, retrievals, {
    decomposedBy: agentSteps.length ? 'agent' : 'heuristic',
    segments: agentSteps,
  });
  return { ...annotated, engine: 'retrieval-fusion (V5)' };
}
