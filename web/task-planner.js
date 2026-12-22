/**
 * task-planner.js — 「任務規劃」分頁：把工具鏈規劃的 Agent 協作訊號畫出來
 *
 * 為什麼是獨立分頁（2026-12-22 使用者裁決）
 * ──────────────────────────────────────────
 * 2026-10-24 方案 A 因主頁雜亂，移除了主搜尋區的「多工具鏈」面板；
 * 協作訊號（信心度、工具庫缺口、拆步建議、跨步檢查、Agent 待辦）需要介面，
 * 但不能推翻主頁精簡，所以放在獨立分頁。
 *
 * 為什麼 Pages 上不做瀏覽器端規劃（同日裁決）
 * ──────────────────────────────────────────
 * 協作訊號來自融合引擎（core/retrieval-fusion.js），它依賴 node:fs，只能在伺服器跑。
 * 瀏覽器端只有 L2 詞彙引擎，信心與缺口判斷會和 CLI／MCP 不一致。
 * 所以靜態站只顯示「需本機伺服器」與等價的 CLI／MCP 用法，不給降級結果。
 *
 * 安全：工具庫欄位是外部 README 衍生文字，一律以 textContent 寫入，不拼 HTML。
 */

const MAX_STEPS = 20;

/** 建立元素並以 textContent 填字（不解析 HTML）。 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/** 把「一行一步」的文字轉成步驟陣列。 */
export function parseSteps(raw) {
  if (typeof raw !== 'string') return [];
  return raw
    .split(/\r?\n/)
    .map((s) => s.replace(/^\s*(?:\d+[.、)]|[-*•])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, MAX_STEPS);
}

/** 每步的狀態判定：缺口 > 低信心 > 可採用。 */
export function stepStatus(step) {
  if (step.registryGap) return { key: 'gap', label: '工具庫無可靠對應' };
  if (step.lowConfidence) return { key: 'low', label: '信心偏低，請比對候選' };
  return { key: 'ok', label: '可採用' };
}

/** 可改造性的顯示文字與色調（文字本身即傳達結論，顏色只是輔助）。 */
export function adaptationInfo(a) {
  if (!a) return null;
  if (a.verdict === 'adaptable') return { label: '授權允許改造', tone: 'ok' };
  if (a.verdict === 'reference-only') return { label: '僅可參考思路', tone: 'low' };
  return { label: '授權待確認', tone: 'low' };
}

async function requestPlan(task, steps) {
  const res = await fetch('/api/chain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ task, steps, topK: 3 }),
  });
  if (!res.ok) {
    const err = new Error(`api ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/** 靜態站（無後端）時的說明：給出等價的本機與 agent 用法。 */
function renderStaticNotice(container) {
  container.replaceChildren();
  const box = el('div', 'tp-notice');
  box.append(
    el('h3', 'tp-notice-title', '這個分頁需要本機伺服器'),
    el('p', 'tp-notice-body',
      '協作訊號來自融合檢索引擎，只能在伺服器端執行；你現在瀏覽的是靜態展示版（GitHub Pages），沒有後端可呼叫。'
      + '請在專案目錄啟動本機伺服器後開啟 http://localhost:3000，或直接讓 agent 走 CLI／MCP，結果相同。'),
  );
  const cmds = [
    ['啟動本機伺服器', 'npm start'],
    ['CLI（agent 自行拆步）', 'node cli.js plan "<目標>" --steps="步驟一|步驟二" --json'],
    ['MCP', 'plan_tool_chain { task, steps: ["步驟一", "步驟二"] }'],
  ];
  const list = el('dl', 'tp-notice-cmds');
  for (const [label, cmd] of cmds) {
    const dd = el('dd');
    dd.append(el('code', null, cmd));
    list.append(el('dt', null, label), dd);
  }
  box.append(list);
  container.append(box);
}

function renderChecklist(plan) {
  const items = Array.isArray(plan.agentChecklist) ? plan.agentChecklist : [];
  if (!items.length) return null;
  const card = el('section', 'tp-card tp-checklist');
  card.append(el('h3', 'tp-card-title', 'Agent 待辦'));
  const ol = el('ol', 'tp-checklist-list');
  items.forEach((t) => ol.append(el('li', null, t)));
  card.append(ol);
  return card;
}

function renderCrossIssues(plan) {
  const issues = Array.isArray(plan.crossStepIssues) ? plan.crossStepIssues : [];
  if (!issues.length) return null;
  const card = el('section', 'tp-card tp-cross');
  card.append(el('h3', 'tp-card-title', '跨步檢查'));
  issues.forEach((i) => card.append(el('p', 'tp-warn-line', i.advice)));
  return card;
}

function renderStep(step, onApplySubSteps) {
  const status = stepStatus(step);
  const card = el('article', `tp-step tp-step--${status.key}`);

  const head = el('header', 'tp-step-head');
  head.append(el('span', 'tp-step-no', step.stepIndex));
  const titleWrap = el('div', 'tp-step-titles');
  titleWrap.append(el('div', 'tp-step-action', step.action));
  const tool = step.recommendedTool;
  const toolLine = el('div', 'tp-step-tool');
  if (tool) {
    toolLine.append(el('strong', null, tool.name), el('span', 'tp-muted', ` ${tool.id} · ${tool.category || ''}`));
  } else {
    toolLine.append(el('span', 'tp-muted', '尚無符合的工具'));
  }
  titleWrap.append(toolLine);
  head.append(titleWrap);

  const chip = el('span', `tp-chip tp-chip--${status.key}`, status.label);
  head.append(chip);
  card.append(head);

  // 信心度條：數值與文字並列，不只靠顏色傳達狀態
  if (typeof step.confidence === 'number') {
    const pct = Math.max(0, Math.min(100, Math.round(step.confidence * 100)));
    const meter = el('div', 'tp-meter');
    const bar = el('div', 'tp-meter-track');
    const fill = el('div', `tp-meter-fill tp-meter-fill--${status.key}`);
    fill.style.width = `${pct}%`;
    bar.append(fill);
    bar.setAttribute('role', 'meter');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', String(pct));
    bar.setAttribute('aria-label', '檢索信心度');
    meter.append(el('span', 'tp-meter-label', `信心度 ${pct}%`), bar, el('span', 'tp-muted', step.decision || ''));
    card.append(meter);
  }

  if (step.fallbackHint && status.key !== 'ok') {
    card.append(el('p', 'tp-hint', step.fallbackHint));
  }

  if (step.needsDecomposition && Array.isArray(step.suggestedSubSteps)) {
    const box = el('div', 'tp-split');
    box.append(el('span', 'tp-split-label', '混有多個關注點，建議拆為：'));
    const chips = el('span', 'tp-split-parts');
    step.suggestedSubSteps.forEach((p) => chips.append(el('span', 'tp-split-part', p)));
    box.append(chips);
    const btn = el('button', 'tp-btn tp-btn--ghost', '套用到步驟欄');
    btn.type = 'button';
    btn.addEventListener('click', () => onApplySubSteps(step));
    box.append(btn);
    card.append(box);
  }

  (step.constraintHits || []).forEach((h) => card.append(el('p', 'tp-warn-line', `禁用場景可能衝突：${h}`)));

  const cands = Array.isArray(step.candidates) ? step.candidates : [];
  if (cands.length) {
    const details = el('details', 'tp-details');
    if (status.key !== 'ok') details.open = true;
    details.append(el('summary', null, step.needsAdaptation
      ? `候選工具（${cands.length}）· 非現成可用，附可改造性`
      : `候選工具（${cands.length}）`));
    const ul = el('ul', 'tp-cands');
    cands.forEach((c) => {
      const li = el('li');
      const conf = typeof c.confidence === 'number' ? ` · ${Math.round(c.confidence * 100)}%` : '';
      li.append(el('strong', null, c.name), el('span', 'tp-muted', ` ${c.id}${conf}`));
      const a = c.adaptation;
      if (a) {
        const info = adaptationInfo(a);
        li.append(el('span', `tp-chip tp-chip--${info.tone} tp-adapt-chip`, info.label));
      }
      if (c.whenNotToUse) li.append(el('div', 'tp-cand-not', `不適用：${c.whenNotToUse}`));
      if (a) {
        li.append(el('div', 'tp-cand-not', `授權：${a.license.obligation}`));
        li.append(el('div', 'tp-cand-not', `維護：${a.maintenance.label}`));
      }
      ul.append(li);
    });
    details.append(ul);
    // 改造前要回答的問題對同一步的可改造候選都一樣，只列一次
    const adaptable = cands.find((c) => c.adaptation && c.adaptation.verdict === 'adaptable');
    if (adaptable) {
      const q = el('div', 'tp-adapt-questions');
      q.append(el('div', 'tp-split-label', '採用前要先回答（授權只是前提）：'));
      const ol = el('ol', 'tp-checklist-list');
      adaptable.adaptation.questions.forEach((t) => ol.append(el('li', null, t)));
      q.append(ol);
      details.append(q);
    }
    card.append(details);
  }

  if (step.verify) {
    const details = el('details', 'tp-details');
    details.append(el('summary', null, '驗證方向'));
    const dl = el('dl', 'tp-verify');
    [
      ['方法', step.verify.method],
      ['通過條件', step.verify.passCriteria],
      ['反向檢查', step.verify.negativeCheck],
      ['agent 要做', step.verify.concretize],
    ].forEach(([k, v]) => { if (v) dl.append(el('dt', null, k), el('dd', null, v)); });
    details.append(dl);
    card.append(details);
  }
  return card;
}

function renderPlan(container, plan, onApplySubSteps) {
  container.replaceChildren();
  if (plan.source === 'recipe-library' && plan.recipe) {
    const card = el('section', 'tp-card');
    card.append(
      el('h3', 'tp-card-title', `命中人工驗證配方：${plan.recipe.name}`),
      el('p', 'tp-muted', '配方是人工核對過的固定拆法，不附協作訊號；若要自訂拆步，請在步驟欄逐行填寫後重新規劃。'),
    );
    const ol = el('ol', 'tp-checklist-list');
    (plan.recipe.steps || []).forEach((s) => ol.append(el('li', null, `${s.action} → ${s.toolId}`)));
    card.append(ol);
    container.append(card);
    return;
  }
  const meta = el('p', 'tp-meta');
  meta.append(
    el('span', `tp-chip ${plan.decomposedBy === 'agent' ? 'tp-chip--ok' : 'tp-chip--low'}`,
      plan.decomposedBy === 'agent' ? '拆步來源：你提供' : '拆步來源：系統啟發式'),
    el('span', 'tp-muted', ` 共 ${plan.totalSteps} 步 · ${plan.engine || ''}`),
  );
  container.append(meta);
  const checklist = renderChecklist(plan);
  if (checklist) container.append(checklist);
  const cross = renderCrossIssues(plan);
  if (cross) container.append(cross);
  const list = el('div', 'tp-steps');
  (plan.steps || []).forEach((s) => list.append(renderStep(s, onApplySubSteps)));
  container.append(list);
}

/**
 * 綁定分頁互動。缺任一必要節點就靜默略過（例如舊版 index.html）。
 */
export function initTaskPlanner() {
  const form = document.getElementById('tpForm');
  const taskInput = document.getElementById('tpTask');
  const stepsInput = document.getElementById('tpSteps');
  const output = document.getElementById('tpOutput');
  const submit = document.getElementById('tpSubmit');
  if (!form || !taskInput || !stepsInput || !output || !submit) return;

  let lastPlan = null;
  const applySubSteps = (step) => {
    const current = parseSteps(stepsInput.value);
    const base = current.length ? current : (lastPlan?.steps || []).map((s) => s.action);
    const next = [];
    base.forEach((a) => {
      if (a === step.action) next.push(...step.suggestedSubSteps);
      else next.push(a);
    });
    if (!next.includes(step.suggestedSubSteps[0])) next.push(...step.suggestedSubSteps);
    stepsInput.value = next.join('\n');
    stepsInput.focus();
  };

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const task = taskInput.value.trim();
    const steps = parseSteps(stepsInput.value);
    if (!task && !steps.length) {
      output.replaceChildren(el('p', 'tp-warn-line', '請輸入任務目標，或在步驟欄逐行填寫步驟。'));
      return;
    }
    submit.disabled = true;
    output.replaceChildren(el('p', 'tp-muted', '規劃中…'));
    try {
      const plan = await requestPlan(task || steps.join('，'), steps);
      lastPlan = plan;
      renderPlan(output, plan, applySubSteps);
    } catch (err) {
      // 404／網路錯誤＝沒有後端（靜態站）；其他狀態碼是後端真的出錯，照實報
      if (!err.status || err.status === 404 || err.status === 405) renderStaticNotice(output);
      else output.replaceChildren(el('p', 'tp-warn-line', `規劃失敗（${err.message}），請查看伺服器日誌。`));
    } finally {
      submit.disabled = false;
    }
  });
}
