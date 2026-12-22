/**
 * core/verification.js — 開發＋驗證雙軌（Dev／Verify Pair）
 *
 * 為什麼獨立一支
 * ──────────────────
 * 使用者把系統重新定位為「先讓 agent 擬定開發與驗證計畫，再接入本系統調度工具」。
 * 既有 planToolSet 只輸出開發工具鏈，沒有對應的驗證方式——做完一步不知道
 * 「怎麼確認這一步真的對」。本模組替每個開發步驟配對一個可執行的驗證設計，
 * 形成雙軌並列：每一步都同時回答「做什麼」與「怎麼證明做對了」。
 *
 * 設計守則
 * ────────
 * - 純函式、零 I/O、零 import：CLI / MCP / Web 共用。
 * - 不覆寫既有欄位：回傳新物件，plan.steps[i] 原有欄位完整保留，只**新增**
 *   `verify`；舊消費端忽略新欄位即可，完全向後相容。
 * - 驗證方式從工具既有欄位推導（negativeConstraints → 應該不出現的行為、
 *   useCase → 應該觀察到的結果、inputFormat/outputFormat → 契約面向），
 *   不憑空編造工具不具備的能力。
 *
 * 使用
 * ────
 *   const plan = planToolSet(tools, task);
 *   const withVerification = attachVerification(plan, tools);
 *   withVerification.steps[0].verify  // { method, check, passCriteria }
 */

/** 安全轉字串。 */
function text(value) {
  return typeof value === 'string' ? value : '';
}

/** 顯示優先繁中：useCase_zh 存在就用它，否則原文。 */
function localizedUseCase(tool) {
  if (!tool) return '';
  const zh = tool.useCase_zh;
  if (typeof zh === 'string' && zh.trim()) return zh;
  return text(tool.useCase);
}

/**
 * 從單一步驟的既有欄位推導驗證設計。
 *
 * @param {object} step - plan.steps[i]（含 action / recommendedTool / inputFormat / outputFormat）
 * @param {object[]} tools - 完整工具庫（用來查完整 tool 欄位）
 * @returns {{method: string, check: string, passCriteria: string, negativeCheck: string}}
 */
export function deriveVerification(step, tools = []) {
  const action = text(step && step.action) || '該步驟';
  const inputFormat = text(step && step.inputFormat) || '進一步確認的輸入';
  const outputFormat = text(step && step.outputFormat) || '可檢查的產出';
  const toolId = step && step.recommendedTool && step.recommendedTool.id;
  const full = (Array.isArray(tools) ? tools : []).find((t) => t && t.id === toolId) || {};

  const useCase = localizedUseCase(full);
  const negatives = Array.isArray(full.negativeConstraints_zh) && full.negativeConstraints_zh.length
    ? full.negativeConstraints_zh
    : (Array.isArray(full.negativeConstraints) ? full.negativeConstraints : []);

  // 驗證方法：以工具名稱與宣告的輸出格式給出可執行的檢查。
  // 不用安裝指令當動詞——安裝只是取得原始碼，不是驗證動作本身。
  const toolName = text(full.name) || text(step && step.recommendedTool && step.recommendedTool.name);
  const method = toolName
    ? `以「${toolName}」執行該步驟後，檢視產出是否符合格式（${outputFormat}）`
    : `檢視產出是否符合格式（${outputFormat}）`;

  const passCriteria = useCase
    ? `產出可用於「${useCase.slice(0, 90)}${useCase.length > 90 ? '…' : ''}」`
    : `產出符合宣告格式（${outputFormat}）且非空白`;

  return {
    method,
    check: `以「${action}」的輸出（${outputFormat}）回驗輸入（${inputFormat}）是否正確銜接`,
    passCriteria,
    negativeCheck: negatives.length
      ? `確認未落入禁用場景：${negatives[0]}`
      : '確認沒有把該工具用在它不支援的場景',
    // 上面四欄是從工具欄位推導的「驗證方向」，不是可直接執行的命令——
    // 本系統不知道目標專案的測試框架與路徑，硬給命令就是編造。
    // 明確標示，交給 agent 依目標專案改寫成可執行檢查。
    executable: false,
    concretize: `把「${action}」的通過條件改寫成目標專案可執行的檢查（測試指令、HTTP 請求、檔案比對等），完成此步即執行並記錄結果`,
  };
}

/**
 * 為整個工具鏈附加驗證軌，回傳新物件（不改寫傳入的 plan）。
 *
 * @param {object} plan - planToolSet 的回傳值
 * @param {object[]} tools - 完整工具庫
 * @returns {object} 與 plan 同形狀，steps[i] 多出 verify 欄位
 */
export function attachVerification(plan, tools = []) {
  if (!plan || !Array.isArray(plan.steps)) return plan;
  return {
    ...plan,
    steps: plan.steps.map((step) => ({
      ...step,
      verify: deriveVerification(step, tools),
    })),
    verificationMode: 'dev+verify paired',
  };
}
